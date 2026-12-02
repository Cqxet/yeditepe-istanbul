import * as THREE from 'three';
import { SKY_SAMPLE_GLSL, createAtmosphere } from './atmosphere.js';
import { createClouds } from './clouds.js';
import { createOcean } from './ocean.js';
import { G } from './materials.js';

// Gökyüzü kubbesi + atmosfer + bulut + FFT su + yağmur: tek yönetim noktası
export function createEnvironment(renderer, scene) {
  const atmo = createAtmosphere(renderer);
  const clouds = createClouds(renderer, atmo.sky);
  const ocean = createOcean(renderer, atmo.sky);

  const domeU = { ...atmo.sky, uDisc: { value: new THREE.Color() }, uStars: { value: 0 }, uMoon: { value: 0 }, uT: { value: 0 } };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(11000, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false, uniforms: domeU,
    vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: /* glsl */ `precision highp float; varying vec3 vD; uniform vec3 uDisc; uniform float uStars, uMoon, uT;
      ${SKY_SAMPLE_GLSL}
      float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      void main() {
        vec3 d = normalize(vD);
        vec3 c = skyClear(vec3(d.x, max(d.y, -0.04), d.z));
        float m = dot(d, uSkySun), ang = acos(clamp(m, -1.0, 1.0));
        float disc = 1.0 - smoothstep(0.0046, 0.0052, ang * (uMoon > 0.5 ? 0.62 : 1.0));
        float limb = uMoon > 0.5 ? 0.75 + 0.25 * h21(floor(d.xz * 900.0)) : 1.0 - 0.5 * smoothstep(0.0, 0.0048, ang);
        c += uDisc * disc * limb;
        if (uStars > 0.01 && d.y > 0.02) {
          vec3 a = abs(d); vec2 uv = a.y > a.x && a.y > a.z ? d.xz / d.y : a.x > a.z ? d.yz / d.x : d.xy / d.z; vec2 g = uv * 260.0, id = floor(g); float r = h21(id + floor(d.x * 2.0) * 13.0);
          if (r > 0.991) { float s = 1.0 - smoothstep(0.0, 0.32, length(fract(g) - 0.5)); c += mix(vec3(0.7, 0.8, 1.0), vec3(1.0, 0.85, 0.7), h21(id + 3.0)) * s * (0.4 + 2.6 * pow(h21(id + 7.0), 6.0)) * uStars * (0.8 + 0.2 * sin(uT * 3.0 + r * 900.0)) * smoothstep(0.02, 0.25, d.y); }
        }
        vec4 cl = skyCloud(d);
        c = c * cl.a + cl.rgb;
        gl_FragColor = vec4(min(c, vec3(900.0)), 1.0);
      }`,
  }));
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  scene.add(dome);

  const sea = new THREE.Mesh(new THREE.PlaneGeometry(26000, 26000, 8, 8).rotateX(-Math.PI / 2), ocean.waterMat);
  sea.frustumCulled = false;
  scene.add(sea);

  // Yağmur
  const RN = 5200, rp = new Float32Array(RN * 6), rk = new Float32Array(RN * 2);
  for (let i = 0; i < RN; i++) { const x = Math.random(), y = Math.random(), z = Math.random(); rp.set([x, y, z, x, y, z], i * 6); rk[i * 2 + 1] = 1; }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
  rg.setAttribute('k', new THREE.BufferAttribute(rk, 1));
  const rainU = { uT: { value: 0 }, uC: { value: new THREE.Vector3() }, uCol: { value: new THREE.Color() } };
  const rain = new THREE.LineSegments(rg, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false, uniforms: rainU,
    vertexShader: 'attribute float k; uniform float uT; uniform vec3 uC; varying float vA; void main() { vec3 b = vec3(34.0, 22.0, 34.0); vec3 p = position * b; p.y -= uT * 13.0; p = mod(p - uC, b) - b * 0.5 + uC; p.y += k * 0.55; p.x += k * 0.05; vA = k; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }',
    fragmentShader: 'uniform vec3 uCol; varying float vA; void main() { gl_FragColor = vec4(uCol, 0.16 * (1.0 - vA * 0.6)); }',
  }));
  rain.frustumCulled = false;
  rain.visible = false;
  scene.add(rain);

  // Ortam ışıması: gökyüzü tablosundan ortalama
  function skyAverage(p) {
    const rt = atmo.sky.uSkyView.value;
    const tex = rt, W = 256, H = 144;
    const target = atmoTarget(tex);
    const buf = new Uint16Array(W * H * 4);
    const out = [0, 0, 0];
    try {
      renderer.readRenderTargetPixels(target, 0, 0, W, H, buf);
      let wsum = 0;
      for (let j = H / 2; j < H; j += 2) {
        const c = ((j + 0.5) / H) * 2 - 1, el = c * c * 0.5 * Math.PI, w = Math.cos(el) * Math.sin(el) * c * 2;
        for (let i = 0; i < W; i += 4) { const o = (j * W + i) * 4; for (let k = 0; k < 3; k++) out[k] += THREE.DataUtils.fromHalfFloat(buf[o + k]) * w; wsum += w; }
      }
      for (let k = 0; k < 3; k++) out[k] = (out[k] / wsum) * p.E + p.night[k] + p.glow[k] * 0.25;
    } catch { out[0] = out[1] = out[2] = p.E * 0.03; }
    const l = out[0] * 0.2126 + out[1] * 0.7152 + out[2] * 0.0722, o = p.ovc || 0;
    for (let k = 0; k < 3; k++) out[k] += (l * [0.97, 1, 1.04][k] - out[k]) * o;
    return out;
  }
  let viewTarget = null;
  const atmoTarget = () => viewTarget;

  const tmp = new THREE.Color();
  return {
    atmo, clouds, ocean, sea, dome, rain, waterMat: ocean.waterMat,
    setViewTarget(t) { viewTarget = t; },
    // g: ön ayarın gfx bölümü; döndürür: güneş ışığı rengi/şiddeti ve ortam
    apply(sunDir, g, sun) {
      atmo.update(sunDir, g);
      viewTarget = atmo.viewRT;
      const T = atmo.sunTransmittance(sunDir.y);
      const direct = T.map((v) => v * g.E * g.sunScale);
      const amb = skyAverage(g);
      const m = Math.max(...direct, 1e-6);
      sun.color.setRGB(direct[0] / m, direct[1] / m, direct[2] / m);
      sun.intensity = m;
      G.uSunW.value.copy(sunDir);
      G.uSunC.value.setRGB(...direct);
      G.uCloudCover.value = g.cover;
      clouds.uniforms.uCover.value = g.cover;
      clouds.uniforms.uDens.value = g.cloudDens;
      clouds.uniforms.uSunCol.value.setRGB(T[0] * g.E, T[1] * g.E, T[2] * g.E);
      clouds.uniforms.uAmb.value.setRGB(amb[0] * 1.15, amb[1] * 1.15, amb[2] * 1.15);
      clouds.full();
      ocean.uniforms.uSunCol.value.setRGB(...direct);
      ocean.uniforms.uAmb.value.setRGB(...amb);
      ocean.wave.uChop.value = g.chop;
      domeU.uDisc.value.setRGB(T[0], T[1], T[2]).multiplyScalar(g.disc);
      domeU.uStars.value = g.stars;
      domeU.uMoon.value = g.moon ? 1 : 0;
      const cover = 1 - 0.35 * Math.max(0, g.cover - 0.45);
      tmp.setRGB(...[0, 1, 2].map((k) => [0.17, 0.16, 0.145][k] * ((direct[k] * Math.max(sunDir.y, 0)) / Math.PI + amb[k]) * cover));
      atmo.buildEnv(scene, tmp);
      rain.visible = g.wet > 0.4;
      rainU.uCol.value.setRGB(amb[0] * 2 + 0.02, amb[1] * 2 + 0.02, amb[2] * 2 + 0.02);
      G.uWet.value = g.wet;
      return { direct, amb };
    },
    update(t, dt, camPos) {
      domeU.uT.value = t;
      G.uTime.value = t;
      sea.position.set(Math.round(camPos.x / 500) * 500, 0, Math.round(camPos.z / 500) * 500);
      rainU.uT.value = t;
      rainU.uC.value.copy(camPos);
      clouds.update(dt);
      G.uCloudWind.value.copy(clouds.uniforms.uWind.value);
      ocean.update(t);
    },
  };
}
