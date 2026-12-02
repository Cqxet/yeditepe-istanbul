import * as THREE from 'three';
import { QUAD_VS, SKY_SAMPLE_GLSL } from './atmosphere.js';

// GPU FFT su yüzeyi (Tessendorf; fikir Earth Online water_fft.wgsl, burada WebGL2 fragment geçişleriyle
// sıfırdan yazıldı). Üç ölçek (260/61/16 m) tek 3×1 atlasta yürür; çıktı eğim + köpük dokusu.
const N = 128, LEN = [263, 61, 15.7], STAGES = 7;

export const WAVE_GLSL = /* glsl */ `
  uniform sampler2D uW0, uW1, uW2;
  uniform float uChop;
  // xy eğim, z köpük, w yükseklik
  vec4 waveAt(vec2 p, float dist) {
    vec4 a = texture2D(uW0, p / 263.0), b = texture2D(uW1, p / 61.0), c = texture2D(uW2, p / 15.7);
    float k0 = 1.0 / (1.0 + dist * 0.0011), k1 = 1.0 / (1.0 + dist * 0.0028), k2 = 1.0 / (1.0 + dist * 0.014);
    vec4 s;
    s.xy = (a.yz * k0 + b.yz * k1 + c.yz * k2) * uChop;
    s.z = max(0.0, -(a.w + b.w * 0.8 * k1 + c.w * 0.5 * k2)) * uChop;
    s.w = (a.x + b.x + c.x) * uChop;
    return s;
  }
      float wHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float wVn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wHash(i), wHash(i + vec2(1, 0)), f.x), mix(wHash(i + vec2(0, 1)), wHash(i + vec2(1, 1)), f.x), f.y); }
  float waterGust(vec2 p) { return 0.62 + 0.55 * wVn(p * 0.006) + 0.25 * wVn(p * 0.021); }
  // V yüzeyden göze; göze ters bakan yüzeyin normali bakışa yaslanır
  vec3 waterN(vec4 w, float gust, vec3 V) { vec3 N = normalize(vec3(-w.x * gust, 1.0, -w.y * gust)); return normalize(N + V * max(0.05 - dot(N, V), 0.0) * 1.1); }
  float waterF(vec3 N, vec3 V) { return 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.02), 4.2) / 1.75; } // dalgalı yüzey ortalaması (Bruneton)
`;

export function createOcean(renderer, sky) {
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const sc = new THREE.Scene();
  sc.add(quad);
  const mkF = () => new THREE.WebGLRenderTarget(N * 3, N, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  let A = mkF(), B = mkF();

  // Başlangıç spektrumu
  let seed = 20261202;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(6.2831853 * rnd());
  const h0 = new Float32Array(N * 3 * N * 4);
  const wd = [0.5, -0.87], V = 8.5, g = 9.81, Lw = (V * V) / g;
  const P = (kx, kz, c) => {
    const k2 = kx * kx + kz * kz;
    if (k2 < 1e-8) return 0;
    const k = Math.sqrt(k2), kd = (kx * wd[0] + kz * wd[1]) / k;
    // ölçekler arası çakışmayı önle
    const kmin = c === 0 ? 0 : (6.2831853 / LEN[c]) * 2.2, kmax = c === 2 ? 1e9 : (6.2831853 / LEN[c + 1]) * 2.2;
    if (k < kmin || k >= kmax) return 0;
    const dir = kd * kd * (kd < 0 ? 0.35 : 1) + 0.08;
    return (0.00034 * Math.exp(-1 / (k2 * Lw * Lw)) / (k2 * k2)) * dir * Math.exp(-k2 * 0.0012);
  };
  const amp = new Float32Array(N * 3 * N * 2);
  for (let c = 0; c < 3; c++) for (let m = 0; m < N; m++) for (let n = 0; n < N; n++) {
    const kx = (6.2831853 * (n - N / 2)) / LEN[c], kz = (6.2831853 * (m - N / 2)) / LEN[c];
    const s = Math.sqrt(P(kx, kz, c) / 2) * (6.2831853 / LEN[c]);
    const o = (m * N * 3 + c * N + n) * 2;
    amp[o] = gauss() * s; amp[o + 1] = gauss() * s;
  }
  for (let c = 0; c < 3; c++) for (let m = 0; m < N; m++) for (let n = 0; n < N; n++) {
    const i = m * N * 3 + c * N + n, j = ((N - m) % N) * N * 3 + c * N + ((N - n) % N);
    h0[i * 4] = amp[i * 2]; h0[i * 4 + 1] = amp[i * 2 + 1]; h0[i * 4 + 2] = amp[j * 2]; h0[i * 4 + 3] = -amp[j * 2 + 1];
  }
  const h0tex = new THREE.DataTexture(h0, N * 3, N, THREE.RGBAFormat, THREE.FloatType);
  h0tex.needsUpdate = true;

  const mk = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: `precision highp float; precision highp sampler2D; varying vec2 vUv;\n${frag}`, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
  const evolve = mk(/* glsl */ `
    uniform sampler2D h0; uniform float t; uniform vec3 L;
    void main() {
      ivec2 p = ivec2(gl_FragCoord.xy); int c = p.x / ${N}; vec2 nm = vec2(float(p.x - c * ${N}), float(p.y)) - ${N / 2}.0;
      vec2 k = 6.2831853 * nm / (c == 0 ? L.x : c == 1 ? L.y : L.z); float kl = length(k);
      float w = sqrt(9.81 * kl), cs = cos(w * t), sn = sin(w * t);
      vec4 h = texelFetch(h0, p, 0);
      vec2 a = vec2(h.x * cs - h.y * sn, h.x * sn + h.y * cs), b = vec2(h.z * cs + h.w * sn, h.w * cs - h.z * sn);
      vec2 H = a + b; vec2 iH = vec2(-H.y, H.x);
      // C1 = h + i·sx, C2 = sz + i·div  (sx = i kx H, sz = i kz H, div = -|k| H)
      vec2 c1 = H * (1.0 - k.x), c2 = iH * k.y + iH * (-kl);
      gl_FragColor = vec4(c1, c2);
    }`, { h0: { value: h0tex }, t: { value: 0 }, L: { value: new THREE.Vector3(...LEN) } });
  const fft = mk(/* glsl */ `
    uniform sampler2D src; uniform float sub; uniform int horiz;
    void main() {
      ivec2 p = ivec2(gl_FragCoord.xy); int c = p.x / ${N}; int lx = p.x - c * ${N};
      float idx = float(horiz == 1 ? lx : p.y), hs = sub * 0.5;
      int ei = int(floor(idx / sub) * hs + mod(idx, hs)), oi = ei + ${N / 2};
      vec4 e = texelFetch(src, horiz == 1 ? ivec2(c * ${N} + ei, p.y) : ivec2(p.x, ei), 0), o = texelFetch(src, horiz == 1 ? ivec2(c * ${N} + oi, p.y) : ivec2(p.x, oi), 0);
      float a = 6.2831853 * (idx / sub); vec2 tw = vec2(cos(a), sin(a));
      gl_FragColor = e + vec4(tw.x * o.x - tw.y * o.y, tw.x * o.y + tw.y * o.x, tw.x * o.z - tw.y * o.w, tw.x * o.w + tw.y * o.z);
    }`, { src: { value: null }, sub: { value: 2 }, horiz: { value: 1 } });
  const fin = mk(/* glsl */ `
    uniform sampler2D src; uniform int c;
    void main() { ivec2 p = ivec2(gl_FragCoord.xy); float s = ((p.x + p.y) & 1) == 1 ? -1.0 : 1.0; gl_FragColor = texelFetch(src, ivec2(p.x + c * ${N}, p.y), 0) * s; }`, { src: { value: null }, c: { value: 0 } });
  const maps = LEN.map(() => {
    const rt = new THREE.WebGLRenderTarget(N, N, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true });
    rt.texture.anisotropy = 8;
    return rt;
  });

  const wave = { uW0: { value: maps[0].texture }, uW1: { value: maps[1].texture }, uW2: { value: maps[2].texture }, uChop: { value: 1 } };
  const uniforms = { ...sky, ...wave, uTime: { value: 0 }, uSunCol: { value: new THREE.Color() }, uSunDir: sky.uSkySun, uDeep: { value: new THREE.Color(0x0c2833) }, uScat: { value: new THREE.Color(0x25565c) }, uAmb: { value: new THREE.Color() } };

  const waterMat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vP;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vP;
      uniform vec3 uSunCol, uSunDir, uDeep, uScat, uAmb;
      ${SKY_SAMPLE_GLSL}
      ${WAVE_GLSL}
      void main() {
        float dist = length(cameraPosition - vP);
        vec4 w = waveAt(vP.xz, dist);
        // rüzgâr lekeleri
        float gust = waterGust(vP.xz);
        vec3 V = normalize(cameraPosition - vP);
        vec3 N = waterN(w, gust, V);
        float ndv = max(dot(N, V), 0.02), F = waterF(N, V);
        vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.01; R = normalize(R);
        vec3 refl = skyFull(R);
        // su gövdesi: koyu taban + dalga sırtında geçirgen saçılma
        float crest = clamp(w.w * 0.9 + 0.35, 0.0, 1.2);
        float sss = pow(max(dot(V, -uSunDir), 0.0), 3.0) * 0.6 + 0.22;
        vec3 body = uDeep * (uAmb + uSunCol * max(uSunDir.y, 0.0) * 0.32) + uScat * crest * (uAmb * 0.35 + uSunCol * sss * 0.22) * gust;
        vec3 col = mix(body, refl, F);
        // güneş/ay yakamozu (GGX, pürüz mesafeyle artar)
        float rough = 0.055 + 0.16 * smoothstep(20.0, 1800.0, dist), a2 = rough * rough * rough * rough;
        vec3 Hh = normalize(uSunDir + V); float nh = max(dot(N, Hh), 0.0), d = nh * nh * (a2 - 1.0) + 1.0;
        float spec = a2 / (3.14159 * d * d) * (0.02 + 0.98 * pow(1.0 - max(dot(V, Hh), 0.0), 5.0)) * max(dot(N, uSunDir), 0.0) / (4.0 * max(ndv * max(dot(N, uSunDir), 0.05), 0.04));
        col += uSunCol * min(spec, 60.0);
        // köpük
        float foam = smoothstep(0.42, 1.15, w.z * gust) * (0.45 + 0.55 * wVn(vP.xz * 1.9)) * exp(-dist * 0.0011);
        col = mix(col, vec3(0.75) * (uAmb + uSunCol * max(uSunDir.y, 0.0) * 0.3), foam * 0.55);
        gl_FragColor = vec4(col, 0.0); // alfa 0: son işlemde ekran uzayı yansıması alır
      }`,
  });

  const run = (mat, rt) => { quad.material = mat; renderer.setRenderTarget(rt); renderer.render(sc, cam); };
  return {
    waterMat, uniforms, wave,
    update(t) {
      uniforms.uTime.value = t;
      const prev = renderer.getRenderTarget();
      evolve.uniforms.t.value = t * 0.9;
      run(evolve, A);
      for (const h of [1, 0]) for (let s = 0; s < STAGES; s++) {
        fft.uniforms.src.value = A.texture;
        fft.uniforms.sub.value = 2 << s;
        fft.uniforms.horiz.value = h;
        run(fft, B);
        [A, B] = [B, A];
      }
      fin.uniforms.src.value = A.texture;
      for (let c = 0; c < 3; c++) { fin.uniforms.c.value = c; run(fin, maps[c]); }
      renderer.setRenderTarget(prev);
    },
  };
}
