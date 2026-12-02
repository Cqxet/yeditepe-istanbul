import * as THREE from 'three';
import { QUAD_VS, SKY_SAMPLE_GLSL } from './atmosphere.js';

// Hacimli bulutlar: 3B gürültü dokusu GPU'da bir kez üretilir, gök kubbe haritası her karede
// birkaç şerit ışın yürütmeyle güncellenir (tam tur 24 kare) ve eskiyle çapraz geçer.
const SIZE = 1024, STRIPS = 24;

export function createClouds(renderer, sky) {
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const sc = new THREE.Scene();
  sc.add(quad);

  // ---- 3B gürültü ----
  const N = 96;
  const noise = new THREE.WebGL3DRenderTarget(N, N, N, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false });
  noise.texture.minFilter = noise.texture.magFilter = THREE.LinearFilter;
  noise.texture.wrapS = noise.texture.wrapT = noise.texture.wrapR = THREE.RepeatWrapping;
  const noiseMat = new THREE.ShaderMaterial({
    vertexShader: QUAD_VS, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { uZ: { value: 0 } },
    fragmentShader: /* glsl */ `precision highp float; varying vec2 vUv; uniform float uZ;
      vec3 h33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
      vec3 wr(vec3 p, float n) { return mod(p, n); }
      float worley(vec3 p, float n) { p *= n; vec3 i = floor(p), f = fract(p); float d = 1.0; for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) { vec3 o = vec3(x, y, z); vec3 q = o + h33(wr(i + o, n)) - f; d = min(d, dot(q, q)); } return 1.0 - sqrt(d); }
      float gn(vec3 p, float n) { p *= n; vec3 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        #define G(o) dot(h33(wr(i + o, n)) * 2.0 - 1.0, f - o)
        return mix(mix(mix(G(vec3(0,0,0)), G(vec3(1,0,0)), u.x), mix(G(vec3(0,1,0)), G(vec3(1,1,0)), u.x), u.y), mix(mix(G(vec3(0,0,1)), G(vec3(1,0,1)), u.x), mix(G(vec3(0,1,1)), G(vec3(1,1,1)), u.x), u.y), u.z); }
      void main() {
        vec3 p = vec3(vUv, uZ);
        float pf = 0.0, a = 1.0, w = 0.0, n = 4.0;
        for (int i = 0; i < 5; i++) { pf += gn(p, n) * a; w += a; a *= 0.55; n *= 2.0; }
        pf = clamp(pf / w * 0.9 + 0.5, 0.0, 1.0);
        float w1 = worley(p, 4.0), w2 = worley(p, 8.0), w3 = worley(p, 16.0), w4 = worley(p, 32.0);
        float wf = w1 * 0.625 + w2 * 0.25 + w3 * 0.125;
        float pw = clamp((pf - (1.0 - wf)) / max(wf, 1e-3) * 0.6 + wf * 0.5, 0.0, 1.0);
        gl_FragColor = vec4(pw, w2 * 0.625 + w3 * 0.25 + w4 * 0.125, pf, w1);
      }`,
  });
  {
    const prev = renderer.getRenderTarget();
    quad.material = noiseMat;
    for (let z = 0; z < N; z++) { noiseMat.uniforms.uZ.value = (z + 0.5) / N; renderer.setRenderTarget(noise, z); renderer.render(sc, cam); }
    renderer.setRenderTarget(prev);
  }

  const mk = () => new THREE.WebGLRenderTarget(SIZE, SIZE, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const rts = [mk(), mk()], out = mk();
  out.texture.generateMipmaps = false;
  let cur = 0, strip = 0, fade = 1, ready = 0;

  const u = {
    ...sky, uNoise: { value: noise.texture }, uWind: { value: new THREE.Vector2() }, uCover: { value: 0.4 }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uAmb: { value: new THREE.Color(0.3, 0.4, 0.5) }, uDens: { value: 1 },
  };
  const mat = new THREE.ShaderMaterial({
    vertexShader: QUAD_VS, depthTest: false, depthWrite: false, toneMapped: false, uniforms: u, glslVersion: THREE.GLSL3,
    fragmentShader: /* glsl */ `precision highp float; precision highp sampler3D;
      in vec2 vUv; out vec4 o;
      uniform sampler3D uNoise; uniform vec2 uWind; uniform float uCover, uDens; uniform vec3 uSunCol, uAmb, uSkySun;
      const float B0 = 1300.0, B1 = 3100.0;
      float remap(float v, float a, float b, float c, float d) { return c + clamp((v - a) / (b - a), 0.0, 1.0) * (d - c); }
      float density(vec3 p, bool hi) {
        float h = (p.y - B0) / (B1 - B0);
        if (h < 0.0 || h > 1.0) return 0.0;
        vec3 q = vec3(p.xz + uWind, p.y).xzy;
        float wm = texture(uNoise, vec3(q.xz / 21000.0, 0.37)).b * 0.65 + texture(uNoise, vec3(q.xz / 8200.0, 0.71)).b * 0.35;
        float cov = smoothstep(1.0 - uCover - 0.17, 1.0 - uCover + 0.22, wm);
        float prof = smoothstep(0.0, 0.12, h) * (1.0 - smoothstep(0.45, 1.0, h));
        float b = texture(uNoise, q / vec3(5200.0, 4000.0, 5200.0)).r;
        float ovc = smoothstep(0.7, 0.95, uCover);
        float d = remap(mix(b * prof, b, ovc), 1.0 - cov * 0.92 - ovc * 0.55, 1.0, 0.0, 1.0) * cov * mix(1.0, prof, ovc);
        if (d <= 0.0) return 0.0;
        if (hi) { float e = texture(uNoise, q / 840.0).g; d = remap(d, e * 0.32 * (1.0 - h * 0.4) * (1.0 - 0.7 * ovc), 1.0, 0.0, 1.0); }
        return d * 0.055 * uDens;
      }
      float hg(float c, float g) { return (1.0 - g * g) / (12.566 * pow(1.0 + g * g - 2.0 * g * c, 1.5)); }
      float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      void main() {
        vec2 s = vUv * 2.0 - 1.0; float r2 = dot(s, s);
        o = vec4(0.0, 0.0, 0.0, 1.0);
        if (r2 > 1.02) return;
        vec3 d = normalize(vec3(2.0 * s.x, 1.0 - r2, 2.0 * s.y));
        if (d.y < 0.02) return;
        float t0 = B0 / d.y, t1 = min(B1 / d.y, t0 + 14000.0);
        if (t0 > 60000.0) return;
        int n = d.y > 0.25 ? 56 : 80;
        float dt = (t1 - t0) / float(n), t = t0 + dt * ign(gl_FragCoord.xy);
        float T = 1.0, ph = 0.0; vec3 L = vec3(0.0);
        float c = dot(d, uSkySun);
        ph = mix(hg(c, 0.75), hg(c, -0.18), 0.35) + 0.04;
        for (int i = 0; i < n; i++) {
          vec3 p = d * t;
          float den = density(p, true);
          if (den > 0.0001) {
            float tau = 0.0, ls = 60.0; vec3 lp = p;
            for (int j = 0; j < 6; j++) { lp += uSkySun * ls; tau += density(lp, j < 2) * ls; ls *= 1.7; }
            float beer = max(exp(-tau), 0.55 * exp(-tau * 0.22));
            float pw = 1.0 - 0.6 * exp(-den * 160.0);
            float h = (p.y - B0) / (B1 - B0);
            vec3 sct = uSunCol * beer * ph * 12.566 * 0.32 * pw + uAmb * (0.42 + 0.58 * h);
            float st = exp(-den * dt);
            L += T * sct * (1.0 - st);
            T *= st;
            if (T < 0.015) break;
          }
          t += dt;
        }
        float dist = t0;
        float fog = exp(-dist / 34000.0);
        o = vec4(L * fog, mix(1.0, T, fog));
      }`,
  });
  const blend = new THREE.ShaderMaterial({
    vertexShader: QUAD_VS, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { a: { value: null }, b: { value: null }, k: { value: 0 } },
    fragmentShader: 'varying vec2 vUv; uniform sampler2D a, b; uniform float k; void main() { gl_FragColor = mix(texture2D(a, vUv), texture2D(b, vUv), k); }',
  });
  sky.uCloudMap.value = out.texture;

  function drawStrip(rt, i) {
    const prev = renderer.getRenderTarget(), ac = renderer.autoClear;
    renderer.autoClear = false;
    quad.material = mat;
    const y = Math.floor((i * SIZE) / STRIPS), h = Math.ceil(SIZE / STRIPS) + 1;
    rt.scissorTest = true;
    rt.scissor.set(0, y, SIZE, h);
    renderer.setRenderTarget(rt);
    renderer.render(sc, cam);
    rt.scissorTest = false;
    renderer.setRenderTarget(prev);
    renderer.autoClear = ac;
  }
  function doBlend(k) {
    const prev = renderer.getRenderTarget();
    blend.uniforms.a.value = rts[1 - cur].texture;
    blend.uniforms.b.value = rts[cur].texture;
    blend.uniforms.k.value = k;
    quad.material = blend;
    renderer.setRenderTarget(out);
    renderer.render(sc, cam);
    renderer.setRenderTarget(prev);
  }
  return {
    uniforms: u,
    // ön ayar değişince tamamını hemen çiz
    full() { for (let k = 0; k < 2; k++) { cur = k; for (let i = 0; i < STRIPS; i++) drawStrip(rts[k], i); } doBlend(1); strip = 0; fade = 1; ready = 1; },
    update(dt) {
      u.uWind.value.x += dt * 9;
      u.uWind.value.y += dt * 4;
      if (!ready) return;
      // arka tampona çiz, bitince yumuşak geçir
      if (fade >= 1) {
        drawStrip(rts[1 - cur], strip++);
        if (strip >= STRIPS) { strip = 0; cur = 1 - cur; fade = 0; }
      } else {
        fade = Math.min(1, fade + 1 / 30);
        doBlend(fade);
      }
    },
  };
}
