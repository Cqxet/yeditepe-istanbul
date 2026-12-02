import * as THREE from 'three';

// Fizik tabanlı atmosfer (Hillaire 2020). Tablo geçişleri ve aerosol sabitleri Earth Online'ın
// sky_atmo.wgsl / sky_atmo_luts.wgsl dosyalarından GLSL'e uyarlandı (Apache-2.0, (c) 2026 Duola; değiştirildi).

export const ATMO_GLSL = /* glsl */ `
  #define AT_PI 3.14159265
  const float AT_R = 6360.0;
  const float AT_TOP = 6460.0;
  const vec3 AT_RAY = vec3(5.802e-3, 13.558e-3, 33.1e-3);
  const vec3 AT_OZONE = vec3(1.881e-3, 1.881e-3, 0.085e-3);
  const vec3 AT_MIE_ANG = vec3(0.76, 1.0, 1.34);
  uniform float uMie;
  void atMedium(float h, out vec3 ray, out vec3 mie, out vec3 ext) {
    float hh = max(h, 0.0);
    ray = AT_RAY * exp(-hh / 8.0);
    float dm = exp(-hh / 1.2);
    mie = 3.996e-3 * uMie * dm * AT_MIE_ANG;
    ext = ray + (3.996e-3 + 4.4e-4) * uMie * dm * AT_MIE_ANG + AT_OZONE * max(0.0, 1.0 - abs(hh - 25.0) / 15.0);
  }
  float atSphere(float r, float mu, float rs) {
    float b = r * mu, c = r * r - rs * rs, d = b * b - c;
    if (d < 0.0) return -1.0;
    float s = sqrt(d), t0 = -b - s;
    return t0 > 0.0 ? t0 : -b + s;
  }
  bool atGround(float r, float mu) { return mu < 0.0 && r * r * (mu * mu - 1.0) + AT_R * AT_R >= 0.0; }
  vec2 atTransUv(float r, float mu) {
    float hh = sqrt(AT_TOP * AT_TOP - AT_R * AT_R), rho = sqrt(max(r * r - AT_R * AT_R, 0.0));
    float d = max(0.0, -r * mu + sqrt(max(r * r * (mu * mu - 1.0) + AT_TOP * AT_TOP, 0.0)));
    return vec2((d - (AT_TOP - r)) / max(rho + hh - AT_TOP + r, 1e-4), rho / hh);
  }
  float atRayPhase(float c) { return 3.0 / (16.0 * AT_PI) * (1.0 + c * c); }
  float atMiePhase(float c) {
    float g = 0.6, k = 3.0 / (8.0 * AT_PI) * (1.0 - g * g) / (2.0 + g * g);
    float cs = k * (1.0 + c * c) / pow(max(1.0 + g * g - 2.0 * g * c, 1e-4), 1.5);
    float h = 0.9, hg = (1.0 - h * h) / (4.0 * AT_PI * pow(max(1.0 + h * h - 2.0 * h * c, 1e-5), 1.5));
    return 0.62 * cs + 0.38 * hg;
  }
  vec2 atViewUv(vec3 d, vec3 sun) {
    float el = asin(clamp(d.y, -1.0, 1.0));
    float v = 0.5 + 0.5 * sign(el) * sqrt(abs(el) / (0.5 * AT_PI));
    float a = atan(d.z, d.x) - atan(sun.z, sun.x);
    return vec2(fract(a / (2.0 * AT_PI) + 0.5), v);
  }
  vec3 atViewDir(vec2 uv, vec3 sun) {
    float c = uv.y * 2.0 - 1.0, el = sign(c) * c * c * 0.5 * AT_PI;
    float a = (uv.x - 0.5) * 2.0 * AT_PI + atan(sun.z, sun.x);
    return vec3(cos(el) * cos(a), sin(el), cos(el) * sin(a));
  }
`;

// Gökyüzü ışıması: tablo + bulut haritası + gece parıltısı. Su, sis ve yansıma da bunu kullanır.
export const SKY_SAMPLE_GLSL = /* glsl */ `
  uniform sampler2D uSkyView;
  uniform sampler2D uCloudMap;
  uniform vec3 uSkySun;      // güneş/ay yönü
  uniform float uSkyE;       // atmosfer dışı aydınlık
  uniform vec3 uNightBase;   // gece zemini (şehir parıltısı)
  uniform vec3 uGlow;        // ufuktaki şehir parıltısı
  uniform float uOvc;        // kapalılık: gök grileşir
  #ifndef AT_PI
  #define AT_PI 3.14159265
  #endif
  vec2 skUv(vec3 d) {
    float el = asin(clamp(d.y, -1.0, 1.0));
    float v = 0.5 + 0.5 * sign(el) * sqrt(abs(el) / (0.5 * AT_PI));
    float a = atan(d.z, d.x) - atan(uSkySun.z, uSkySun.x);
    float u = fract(a / (2.0 * AT_PI) + 0.5);
    return vec2(clamp(u, 0.004, 0.996), v);
  }
  vec3 skyClear(vec3 d) {
    vec3 c = textureLod(uSkyView, skUv(d), 0.0).rgb * uSkyE;
    float h = exp(-max(d.y, 0.0) * 7.0);
    c = mix(c, vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))) * vec3(0.97, 1.0, 1.04), uOvc);
    return c + uNightBase + uGlow * h;
  }
  vec4 skyCloud(vec3 d) {
    if (d.y < 0.005) return vec4(0.0, 0.0, 0.0, 1.0);
    vec2 uv = 0.5 + 0.5 * d.xz / (1.0 + d.y);
    vec4 c = textureLod(uCloudMap, uv, 0.0);
    float f = smoothstep(0.015, 0.11, d.y);
    return vec4(c.rgb * f, mix(1.0, c.a, f));
  }
  vec3 skyFull(vec3 d) {
    vec3 s = skyClear(vec3(d.x, max(d.y, 0.002), d.z));
    vec4 c = skyCloud(d);
    return s * c.a + c.rgb;
  }
`;

const QUAD_VS = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
export { QUAD_VS };

export function createAtmosphere(renderer) {
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const sc = new THREE.Scene();
  sc.add(quad);
  const mkRT = (w, h) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.ClampToEdgeWrapping });
  const trans = mkRT(256, 64), ms = mkRT(32, 32), view = mkRT(256, 144);

  const uMie = { value: 1 }, uSun = { value: new THREE.Vector3(0, 1, 0) };
  const mk = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: `precision highp float;\nvarying vec2 vUv;\n${ATMO_GLSL}\n${frag}`, uniforms: { uMie, ...uniforms }, depthTest: false, depthWrite: false, toneMapped: false });

  const READ = /* glsl */ `
    uniform sampler2D uTrans; uniform sampler2D uMs;
    vec3 atT(float r, float mu) { if (atGround(r, mu)) return vec3(0.0); return textureLod(uTrans, atTransUv(r, mu), 0.0).rgb; }
    vec3 atM(float r, float mus) { return textureLod(uMs, vec2(mus * 0.5 + 0.5, (r - AT_R) / (AT_TOP - AT_R)), 0.0).rgb; }
  `;
  const mTrans = mk(/* glsl */ `
    void main() {
      float hh = sqrt(AT_TOP * AT_TOP - AT_R * AT_R), rho = hh * vUv.y, r = sqrt(rho * rho + AT_R * AT_R);
      float dMin = AT_TOP - r, d = dMin + vUv.x * (rho + hh - dMin), mu = 1.0;
      if (d > 0.0) mu = clamp((hh * hh - rho * rho - d * d) / (2.0 * r * d), -1.0, 1.0);
      float len = max(atSphere(r, mu, AT_TOP), 0.0), dt = len / 40.0;
      vec3 tau = vec3(0.0), a, b, e;
      for (int i = 0; i < 40; i++) { float t = (float(i) + 0.5) * dt; atMedium(sqrt(r * r + t * t + 2.0 * r * mu * t) - AT_R, a, b, e); tau += e * dt; }
      gl_FragColor = vec4(exp(-tau), 1.0);
    }`, {});
  const mMs = mk(/* glsl */ `
    ${READ}
    void main() {
      float muS = vUv.x * 2.0 - 1.0, r = AT_R + max(vUv.y, 0.002) * (AT_TOP - AT_R);
      vec3 sun = vec3(sqrt(max(1.0 - muS * muS, 0.0)), muS, 0.0), l2 = vec3(0.0), fms = vec3(0.0);
      for (int k = 0; k < 64; k++) {
        float z = 1.0 - (float(k) + 0.5) / 32.0, rr = sqrt(max(1.0 - z * z, 0.0)), ph = float(k) * 2.39996323;
        vec3 dir = vec3(rr * cos(ph), z, rr * sin(ph));
        float len = atSphere(r, dir.y, AT_TOP), g = atSphere(r, dir.y, AT_R);
        if (g > 0.0) len = g;
        len = max(len, 0.0);
        float dt = len / 20.0;
        vec3 tr = vec3(1.0);
        for (int i = 0; i < 20; i++) {
          vec3 p = vec3(0.0, r, 0.0) + dir * ((float(i) + 0.5) * dt);
          float pr = length(p);
          vec3 ray, mie, ext; atMedium(pr - AT_R, ray, mie, ext);
          vec3 sct = ray + mie, st = exp(-ext * dt), kk = (1.0 - st) / max(ext, vec3(1e-7));
          l2 += tr * sct * atT(pr, dot(p / pr, sun)) / (4.0 * AT_PI) * kk;
          fms += tr * sct * kk;
          tr *= st;
        }
        if (g > 0.0) { vec3 pg = vec3(0.0, r, 0.0) + dir * len; float rg = length(pg), mg = dot(pg / rg, sun); l2 += tr * atT(rg + 1e-3, mg) * max(mg, 0.0) * 0.18 / AT_PI; }
      }
      l2 /= 64.0; fms /= 64.0;
      gl_FragColor = vec4(l2 / max(1.0 - fms, vec3(1e-3)), 1.0);
    }`, { uTrans: { value: trans.texture }, uMs: { value: null } });
  const mView = mk(/* glsl */ `
    ${READ}
    uniform vec3 uSun;
    void main() {
      vec3 dir = atViewDir(vUv, uSun);
      float r = AT_R + 0.06, len = atSphere(r, dir.y, AT_TOP), g = atSphere(r, dir.y, AT_R);
      if (g > 0.0) len = g;
      len = min(max(len, 0.0), 1200.0);
      float cth = dot(dir, uSun), pr0 = atRayPhase(cth), pm = atMiePhase(cth), tp = 0.0;
      vec3 lum = vec3(0.0), tr = vec3(1.0);
      for (int i = 0; i < 40; i++) {
        float f = (float(i) + 0.5) / 40.0, f1 = (float(i) + 1.0) / 40.0, t = len * f * f, tn = len * f1 * f1, dt = tn - tp;
        tp = tn;
        vec3 p = vec3(0.0, r, 0.0) + dir * t;
        float pr = length(p), mus = dot(p / pr, uSun);
        vec3 ray, mie, ext; atMedium(pr - AT_R, ray, mie, ext);
        vec3 s = (ray * pr0 + mie * pm) * atT(pr, mus) + (ray + mie) * atM(pr, mus);
        vec3 st = exp(-ext * dt);
        lum += tr * s * (1.0 - st) / max(ext, vec3(1e-7));
        tr *= st;
      }
      gl_FragColor = vec4(lum, 1.0);
    }`, { uTrans: { value: trans.texture }, uMs: { value: ms.texture }, uSun });

  function pass(mat, rt) {
    const prev = renderer.getRenderTarget();
    const ac = renderer.autoClear;
    quad.material = mat;
    renderer.autoClear = true;
    renderer.setRenderTarget(rt);
    renderer.render(sc, cam);
    renderer.setRenderTarget(prev);
    renderer.autoClear = ac;
  }

  // Ortak gökyüzü uniform'ları (aynı nesneler her yerde paylaşılır)
  const sky = {
    uSkyView: { value: view.texture },
    uCloudMap: { value: null },
    uSkySun: uSun,
    uSkyE: { value: 10 },
    uOvc: { value: 0 },
    uNightBase: { value: new THREE.Color(0, 0, 0) },
    uGlow: { value: new THREE.Color(0, 0, 0) },
  };

  // Güneşin yerdeki rengi (geçirgenlik) — CPU'da aynı ortam modeliyle
  function sunTransmittance(y) {
    const R = 6360, TOP = 6460, r = R + 0.06;
    const b = r * y, c = r * r - TOP * TOP, len = -b + Math.sqrt(Math.max(0, b * b - c));
    if (y < -0.02) return [0, 0, 0];
    const ray = [5.802e-3, 13.558e-3, 33.1e-3], ang = [0.76, 1, 1.34], oz = [1.881e-3, 1.881e-3, 0.085e-3], tau = [0, 0, 0], n = 60;
    for (let i = 0; i < n; i++) {
      const t = ((i + 0.5) / n) ** 2 * len, dt = (((i + 1) / n) ** 2 - (i / n) ** 2) * len;
      const h = Math.sqrt(r * r + t * t + 2 * r * y * t) - R;
      const dr = Math.exp(-Math.max(h, 0) / 8), dm = Math.exp(-Math.max(h, 0) / 1.2), dz = Math.max(0, 1 - Math.abs(h - 25) / 15);
      for (let k = 0; k < 3; k++) tau[k] += (ray[k] * dr + 4.436e-3 * uMie.value * dm * ang[k] + oz[k] * dz) * dt;
    }
    return tau.map((v) => Math.exp(-v));
  }

  // Çevre aydınlatması (yansıma + dolaylı ışık) için gökyüzü küpü
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, toneMapped: false,
    uniforms: { ...sky, uGround: { value: new THREE.Color() } },
    vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `precision highp float; varying vec3 vD; uniform vec3 uGround; ${SKY_SAMPLE_GLSL}
      void main() { vec3 d = normalize(vD); vec3 s = skyFull(vec3(d.x, max(d.y, 0.01), d.z)); s = min(s, vec3(uSkyE * 0.9 + 1.0)); gl_FragColor = vec4(mix(uGround, s, smoothstep(-0.06, 0.04, d.y)), 1.0); }`,
  });
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(5, 48, 24), envMat));
  let envRT = null;
  function buildEnv(scene, ground) {
    envMat.uniforms.uGround.value.copy(ground);
    const rt = pm.fromScene(envScene, 0, 0.1, 20);
    scene.environment = rt.texture;
    if (envRT) envRT.dispose();
    envRT = rt;
  }

  mMs.uniforms.uMs.value = null;
  return {
    sky,
    // p: { mie, E, night:[..], glow:[..] }
    update(sunDir, p) {
      uMie.value = p.mie;
      uSun.value.copy(sunDir);
      sky.uSkyE.value = p.E;
      sky.uOvc.value = p.ovc || 0;
      sky.uNightBase.value.setRGB(...p.night);
      sky.uGlow.value.setRGB(...p.glow);
      pass(mTrans, trans);
      pass(mMs, ms);
      pass(mView, view);
    },
    viewRT: view,
    sunTransmittance,
    buildEnv,
    quadPass: pass,
  };
}
