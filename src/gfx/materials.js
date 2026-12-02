import * as THREE from 'three';

// Ortak malzeme yamaları: sokak lambası ışık haritası, ıslaklık, yol/zemin yıpranması ve cephe gölgelendirici.
// Sahte oda (interior mapping) ve yıpranma fikirleri Earth Online rooms.wgsl / weathering.wgsl / facade_age.wgsl'den
// (Apache-2.0, (c) 2026 Duola) sadeleştirilerek GLSL'e uyarlandı.

export const G = {
  uLampMap: { value: null },
  uLampC: { value: new THREE.Vector3(0, 0, 1024) },
  uLampI: { value: 0 },
  uWet: { value: 0 },
  uNight: { value: 0 },
  uTime: { value: 0 },
  uSunW: { value: new THREE.Vector3(0, 1, 0) },
  uSunC: { value: new THREE.Color() },
  uWallA: { value: null },
  uWallN: { value: null },
  uAsphN: { value: null },
};

const NOISE = /* glsl */ `
  float gh(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float gn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y); }
  float gf(vec2 p) { return gn(p) * 0.55 + gn(p * 2.13 + 7.1) * 0.28 + gn(p * 4.37 + 3.3) * 0.17; }
`;

// Tüm ışıklandırılan malzemelere: lamba haritası
function lampPatch(shader) {
  if (!shader.fragmentShader.includes('#include <lights_fragment_end>')) return;
  for (const k of ['uLampMap', 'uLampC', 'uLampI']) shader.uniforms[k] = G[k];
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform sampler2D uLampMap; uniform vec3 uLampC; uniform float uLampI;\n')
    .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
      if (uLampI > 0.01) {
        vec3 gW = cameraPosition + (-vViewPosition) * mat3(viewMatrix);
        vec2 lu = (gW.xz - uLampC.xy) / uLampC.z + 0.5;
        if (lu.x > 0.0 && lu.x < 1.0 && lu.y > 0.0 && lu.y < 1.0) {
          vec4 lm = texture2D(uLampMap, lu);
          if (lm.r > 0.004) {
            float dy = gW.y - lm.g / max(lm.r, 1e-4);
            vec3 nW = normal * mat3(viewMatrix);
            float vf = exp(-max(dy - 4.5, 0.0) * 0.45) * smoothstep(-3.5, -1.0, dy + 0.5);
            reflectedLight.directDiffuse += BRDF_Lambert(diffuseColor.rgb) * vec3(1.0, 0.72, 0.44) * (lm.r / (1.0 + lm.r * 0.9)) * vf * (0.45 + 0.55 * clamp(nW.y, 0.0, 1.0)) * uLampI;
          }
        }
      }`);
}

export function installGlobalPatch() {
  THREE.Material.prototype.onBeforeCompile = function onBeforeCompile(shader) { lampPatch(shader); };
}

export const chain = (mat, fn, key) => {
  mat.onBeforeCompile = (shader, r) => { lampPatch(shader); fn(shader, r); };
  mat.customProgramCacheKey = () => key;
  return mat;
};

const worldVary = (shader) => {
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGW; varying vec3 vGN;')
    .replace('#include <project_vertex>', `#include <project_vertex>
      vec4 gwp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        gwp = instanceMatrix * gwp;
      #endif
      vGW = (modelMatrix * gwp).xyz; vGN = normalize(mat3(modelMatrix) * objectNormal);`);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vGW; varying vec3 vGN; uniform float uWet, uTime;\n${NOISE}`);
  shader.uniforms.uWet = G.uWet; shader.uniforms.uTime = G.uTime;
};

// ---------- Asfalt ----------
export function roadMaterial(mat) {
  return chain(mat, (s) => {
    worldVary(s);
    s.uniforms.uAsphN = G.uAsphN;
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uAsphN; float rdPuddle; float rdRough; vec3 rdN;')
      .replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
        vec2 rp = vGW.xz;
        vec3 nra = texture2D(uAsphN, rp / 3.1).rgb;
        rdN = vec3(nra.xy * 2.0 - 1.0, 0.0); rdRough = nra.z;
        float rdD = length(cameraPosition - vGW), kd = 1.0 - smoothstep(60.0, 220.0, rdD);
        // yama: dikdörtgen kazı-dolgu izleri
        vec2 pc = floor(rp / vec2(7.0, 5.0)), pf = fract(rp / vec2(7.0, 5.0)); float ph = gh(pc);
        vec2 ps = vec2(0.25 + 0.6 * gh(pc + 3.1), 0.2 + 0.55 * gh(pc + 9.7)), pq = abs(pf - 0.5) - ps * 0.5;
        float patchM = step(0.80, ph) * step(max(pq.x, pq.y), 0.0), seam = step(0.80, ph) * (1.0 - smoothstep(0.0, 0.012, abs(max(pq.x, pq.y))));
        diffuseColor.rgb *= mix(1.0, 0.70 + 0.5 * gh(pc + 5.0), patchM * 0.8);
        diffuseColor.rgb *= 1.0 - 0.5 * seam * kd;
        // geniş leke + lastik/yağ izi
        float big = gf(rp * 0.09), mid = gf(rp * 0.55);
        diffuseColor.rgb *= 0.78 + 0.36 * big; diffuseColor.rgb *= 0.9 + 0.2 * mid;
        float oil = smoothstep(0.72, 0.9, gn(rp * 0.42 + 31.0)) * smoothstep(0.5, 0.8, gn(rp * 1.7));
        diffuseColor.rgb *= 1.0 - 0.28 * oil;
        // ince çatlak ağı
        vec2 cq = rp * 0.35 + vec2(gn(rp * 0.8), gn(rp * 0.8 + 11.0)) * 1.6; float cr = abs(gn(cq) - 0.5), cr2 = abs(gn(cq * 2.7 + 5.0) - 0.5);
        float crack = (1.0 - smoothstep(0.0, 0.018, cr)) * smoothstep(0.45, 0.7, gn(rp * 0.07 + 3.0)) + (1.0 - smoothstep(0.0, 0.02, cr2)) * smoothstep(0.62, 0.8, gn(rp * 0.11 + 17.0)) * 0.7;
        diffuseColor.rgb *= 1.0 - 0.5 * clamp(crack, 0.0, 1.0) * kd;
        rdPuddle = uWet * smoothstep(0.50, 0.62, gf(rp * 0.23 + 40.0));
        diffuseColor.rgb *= mix(1.0, 0.45, uWet * 0.8) * mix(1.0, 0.7, rdPuddle);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor * (0.82 + 0.3 * rdRough), 0.0, 1.0);
        roughnessFactor = mix(roughnessFactor, 0.28, uWet * 0.75); roughnessFactor = mix(roughnessFactor, 0.03, rdPuddle);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float nk = (1.0 - smoothstep(25.0, 90.0, rdD)) * (1.0 - rdPuddle) * mix(1.0, 0.4, uWet); normal = normalize(normal + (viewMatrix * vec4(rdN.x * 0.7 * nk, 0.0, -rdN.y * 0.7 * nk, 0.0)).xyz); }`);
  }, 'yt-road');
}

// ---------- Kaldırım / arnavut kaldırımı ----------
export function paverMaterial(mat, key) {
  return chain(mat, (s) => {
    worldVary(s);
    s.fragmentShader = s.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        float pvD = length(cameraPosition - vGW);
        diffuseColor.rgb *= 0.74 + 0.42 * gf(vGW.xz * 0.16); diffuseColor.rgb *= 0.92 + 0.16 * gf(vGW.xz * 1.3);
        float gum = smoothstep(0.93, 0.96, gn(vGW.xz * 5.3)); diffuseColor.rgb *= 1.0 - 0.35 * gum * (1.0 - smoothstep(10.0, 40.0, pvD));
        diffuseColor.rgb *= mix(1.0, 0.55, uWet * 0.8);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.22, uWet * (0.5 + 0.5 * gf(vGW.xz * 0.4)));')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef USE_MAP
        { float k = (1.0 - smoothstep(12.0, 45.0, pvD)); vec2 tx = vec2(1.0 / 512.0); float l0 = dot(texture2D(map, vMapUv).rgb, vec3(0.33)), lx = dot(texture2D(map, vMapUv + vec2(tx.x, 0.0)).rgb, vec3(0.33)), ly = dot(texture2D(map, vMapUv + vec2(0.0, tx.y)).rgb, vec3(0.33));
          if (vGN.y > 0.5) normal = normalize(normal + (viewMatrix * vec4((l0 - lx) * 1.6 * k, 0.0, (l0 - ly) * 1.6 * k, 0.0)).xyz); }
        #endif`);
  }, 'yt-paver-' + key);
}

// ---------- Arazi ----------
export function terrainMaterial(mat) {
  return chain(mat, (s) => {
    worldVary(s);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aPave; varying float vPave;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPave = aPave;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vPave;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        float tD = length(cameraPosition - vGW);
        float green = smoothstep(0.02, 0.11, diffuseColor.g - max(diffuseColor.r, diffuseColor.b));
        vec2 tp = vGW.xz;
        float n1 = gf(tp * 0.05), n2 = gf(tp * 0.6), n3 = gn(tp * 6.0);
        vec3 grass = mix(vec3(0.055, 0.085, 0.022), vec3(0.125, 0.135, 0.045), n1) * (0.72 + 0.5 * n2) * (0.82 + 0.36 * n3);
        grass = mix(grass, vec3(0.15, 0.125, 0.075), smoothstep(0.62, 0.8, gf(tp * 0.11 + 9.0)) * 0.6);
        diffuseColor.rgb = mix(diffuseColor.rgb * (0.68 + 0.5 * n1) * (0.86 + 0.28 * n2), grass, green);
        float dirt = (1.0 - green) * smoothstep(0.55, 0.75, gf(tp * 0.07 + 21.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.165, 0.12) * (0.7 + 0.5 * n2), dirt * 0.55);
        // meydan taşı / otopark asfaltı
        float pv = smoothstep(0.70, 0.82, vPave), yd = smoothstep(0.22, 0.34, vPave) * (1.0 - pv), pk = 1.0 - smoothstep(30.0, 110.0, tD);
        if (pv > 0.01) {
          vec2 sb = vec2(tp.x / 0.8 + 0.5 * mod(floor(tp.y / 0.4), 2.0), tp.y / 0.4), sf = abs(fract(sb) - 0.5); float jt = max(smoothstep(0.478, 0.497, sf.x), smoothstep(0.455, 0.493, sf.y));
          vec3 st = vec3(0.335, 0.315, 0.285) * (0.78 + 0.44 * gh(floor(sb)) * pk + 0.22 * (1.0 - pk)) * (0.82 + 0.36 * n1) * (0.9 + 0.2 * n3);
          vec2 bd = abs(fract(tp / 9.6) - 0.5); st *= mix(1.0, 0.62, step(0.458, max(bd.x, bd.y)));
          diffuseColor.rgb = mix(diffuseColor.rgb, st * (1.0 - 0.5 * jt * pk), pv);
        }
        if (yd > 0.01) {
          vec3 as = vec3(0.135, 0.135, 0.138) * (0.75 + 0.5 * n1) * (0.85 + 0.3 * n3);
          diffuseColor.rgb = mix(diffuseColor.rgb, as, yd);
        }
        green *= 1.0 - max(pv, yd);
        diffuseColor.rgb *= mix(1.0, 0.6, uWet * 0.8);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.35, uWet * 0.6 * (1.0 - green));')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float k = 1.0 - smoothstep(15.0, 70.0, tD); float e = 0.12; float a = gn(tp * 3.0), b = gn((tp + vec2(e, 0)) * 3.0), c = gn((tp + vec2(0, e)) * 3.0); normal = normalize(normal + (viewMatrix * vec4((a - b) * 0.9 * k, 0.0, (a - c) * 0.9 * k, 0.0)).xyz); }`);
  }, 'yt-terrain');
}

// ---------- Kiremit / düz çatı ----------
export function roofMaterial(mat, key) {
  return chain(mat, (s) => {
    worldVary(s);
    s.fragmentShader = s.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        { float rl = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)); diffuseColor.rgb = mix(vec3(rl), diffuseColor.rgb, 0.62) * 0.92; }
        diffuseColor.rgb *= 0.62 + 0.55 * gf(vGW.xz * 0.35 + vGW.y); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.15, 0.12), smoothstep(0.58, 0.82, gf(vGW.xz * 0.9 + 13.0)) * 0.45);
        diffuseColor.rgb *= mix(1.0, 0.62, uWet * 0.8);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.3, uWet * 0.7);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef USE_MAP
        { float k = 1.0 - smoothstep(30.0, 120.0, length(cameraPosition - vGW)); vec2 tx = vec2(1.0 / 256.0); float l0 = texture2D(map, vMapUv).g, ly = texture2D(map, vMapUv + vec2(0.0, tx.y)).g, lx = texture2D(map, vMapUv + vec2(tx.x, 0.0)).g; normal = normalize(normal + (viewMatrix * vec4((l0 - lx) * 1.2 * k, 0.0, (l0 - ly) * 1.2 * k, 0.0)).xyz); }
        #endif`);
  }, 'yt-roof-' + key);
}

// ---------- Anıt taşı / sıvası / kurşunu ----------
// bw×bh: taş sırası (m), 0 = derzsiz; mott: leke gücü
export function masonryMaterial(mat, bw = 0, bh = 0, mott = 1, band = 0) {
  return chain(mat, (s) => {
    worldVary(s);
    s.fragmentShader = s.fragmentShader
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec3 mA = abs(vGN); vec2 mp = mA.y > 0.7 ? vGW.xz : mA.x > mA.z ? vec2(vGW.z, vGW.y) : vec2(vGW.x, vGW.y);
        float mD = length(cameraPosition - vGW), mk = 1.0 - smoothstep(60.0, 220.0, mD);
        { float g = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)); diffuseColor.rgb = mix(vec3(g), diffuseColor.rgb, 0.82); }
        float mBig = gf(mp * 0.13), mFine = gf(mp * 1.7);
        diffuseColor.rgb *= mix(1.0, (0.74 + 0.46 * mBig) * (0.88 + 0.24 * mFine), ${mott.toFixed(2)});
        float mRun = gn(vec2(mp.x * 1.6, mp.y * 0.09)) * gn(vec2(mp.x * 5.0, mp.y * 0.3));
        if (mA.y < 0.6) diffuseColor.rgb *= 1.0 - ${(0.2 * mott).toFixed(2)} * smoothstep(0.3, 0.7, mRun);
        ${bw > 0 ? `if (mA.y < 0.7) { vec2 bq = vec2(mp.x / ${bw.toFixed(2)} + 0.5 * mod(floor(mp.y / ${bh.toFixed(2)}), 2.0), mp.y / ${bh.toFixed(2)}); vec2 be = abs(fract(bq) - 0.5); float jt = max(smoothstep(0.5 - 0.02 / ${bw.toFixed(2)}, 0.5, be.x), smoothstep(0.5 - 0.02 / ${bh.toFixed(2)}, 0.5, be.y)); diffuseColor.rgb *= mix(1.0, (0.84 + 0.32 * gh(floor(bq))) * (1.0 - 0.45 * jt), mk); }` : ''}
        ${band ? 'if (mA.y < 0.7) { float hb = step(0.80, fract(mp.y / 2.5)); vec2 tq = vec2(mp.x / 0.34 + 0.5 * mod(floor(mp.y / 0.1), 2.0), mp.y / 0.1); vec2 te = abs(fract(tq) - 0.5); vec3 tc = vec3(0.34, 0.17, 0.11) * (0.7 + 0.6 * gh(floor(tq))) * (1.0 - 0.4 * step(0.42, max(te.x, te.y)) * mk); diffuseColor.rgb = mix(diffuseColor.rgb, tc, hb * 0.85 * smoothstep(0.2, 0.5, gf(mp * 0.2 + 5.0))); }' : ''}
        diffuseColor.rgb *= mix(1.0, 0.65, uWet * 0.7);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor * (0.85 + 0.3 * mFine), 0.05, 1.0); roughnessFactor = mix(roughnessFactor, min(roughnessFactor, 0.4), uWet * 0.6);');
  }, `yt-masonry-${bw}-${bh}-${mott}-${band}`);
}

// ---------- Cephe ----------
// uv: x bölme (kolon) koordinatı, y kat koordinatı (0..1 zemin kat). aF: tohum, stil, kolon genişliği (m), kat sayısı
const FACADE_PARS = /* glsl */ `
  precision highp sampler2DArray;
  // vF bina başına sabittir: enterpolasyon hatası hash'lerde büyüyüp piksel piksel farklı stil seçtiriyordu (karıncalanma)
  varying vec2 vFuv; flat varying vec4 vF; varying vec3 vGW; varying vec3 vGN;
  uniform float uNight, uWet, uTime; uniform sampler2DArray uWallA, uWallN; uniform vec3 uSunW; uniform vec3 uSunC;
  ${NOISE}
  float fRough, fMetal; vec3 fEmis; vec3 fNrm; float fAo;
  vec3 hue(float h) { return clamp(abs(fract(h + vec3(0.0, 0.667, 0.333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }
  float box2(vec2 p, vec2 lo, vec2 hi, vec2 fw) { vec2 a = smoothstep(lo - fw, lo + fw, p) * (1.0 - smoothstep(hi - fw, hi + fw, p)); return a.x * a.y; }

  // Pencerenin arkasındaki oda: p pencere düzleminde metre (oda köşesine göre), d içeri bakış yönü (z<0 içeri)
  vec3 room(vec2 p, vec3 d, vec2 sz, float depth, vec2 id, float kind, float lit, out float lamp) {
    vec3 inv = 1.0 / (abs(d) + 1e-4);
    float tx = (d.x > 0.0 ? sz.x - p.x : p.x) * inv.x, ty = (d.y > 0.0 ? sz.y - p.y : p.y) * inv.y, tz = depth * inv.z;
    float t = min(min(tx, ty), tz);
    vec3 h = vec3(p, 0.0) + d * t; float zz = -h.z / depth;
    float r1 = gh(id + 1.7), r2 = gh(id + 4.3), r3 = gh(id + 8.9);
    vec3 wall = mix(vec3(0.62, 0.56, 0.47), vec3(0.55, 0.58, 0.60), r1); wall = mix(wall, hue(r2) * 0.35 + 0.3, step(0.72, r3) * 0.55);
    vec3 col; lamp = 0.0;
    if (t == tz) { // arka duvar: dolap, tablo, kapı
      col = wall; vec2 q = h.xy / sz;
      if (kind < 0.5) {
        float door = box2(q, vec2(0.66, 0.0), vec2(0.86, 0.74), vec2(0.01)) * step(0.5, r1); col = mix(col, vec3(0.28, 0.19, 0.12), door);
        float art = box2(q, vec2(0.16 + 0.1 * r2, 0.46), vec2(0.4 + 0.14 * r2, 0.74), vec2(0.01)); col = mix(col, hue(r3) * 0.5 + 0.12, art);
        float sofa = box2(q, vec2(0.08, 0.0), vec2(0.58, 0.27 + 0.05 * r1), vec2(0.012)); col = mix(col, hue(r2 + 0.3) * 0.3 + 0.12, sofa);
        float shelf = box2(q, vec2(0.62, 0.05), vec2(0.96, 0.82), vec2(0.01)) * step(r1, 0.5); vec3 books = hue(gh(floor(q * vec2(40.0, 9.0)) + id)) * 0.42 + 0.1; col = mix(col, mix(vec3(0.25, 0.17, 0.11), books, step(0.18, fract(q.y * 9.0))), shelf);
      } else { // dükkân: raf ve ürün
        float row = fract(q.y * 5.0); float nx = 16.0 + 26.0 * gh(vec2(floor(q.y * 5.0), id.x)); vec2 c = floor(vec2(q.x * nx, q.y * 5.0)); float grp = gh(vec2(floor(q.x * 5.0), c.y) + id); vec3 goods = mix(vec3(0.44, 0.40, 0.35), hue(grp), 0.17) * (0.22 + 0.5 * gh(c + id + 4.0));
        col = mix(vec3(0.30, 0.27, 0.24), goods, step(0.14, row) * step(row, 0.5 + 0.4 * gh(c + 2.2)) * step(0.12, q.y) * step(q.y, 0.86) * step(0.12, fract(q.x * nx)));
      }
    } else if (t == ty) {
      if (d.y > 0.0) { col = vec3(0.72); vec2 c = vec2(h.x / sz.x - 0.5, zz - 0.45); float l = 1.0 - smoothstep(0.07, 0.11, length(c * vec2(1.0, 1.3))); if (kind > 0.5) { vec2 g = abs(fract(vec2(h.x * 0.8, zz * 3.0)) - 0.5); l = step(g.x, 0.32) * step(g.y, 0.18); } lamp = l; }
      else { col = mix(vec3(0.30, 0.20, 0.12), vec3(0.42, 0.40, 0.37), step(0.5, kind)); col *= 0.75 + 0.25 * step(0.06, fract(h.x * 5.0 + floor(zz * 6.0) * 0.4)); float rug = box2(vec2(h.x / sz.x, zz), vec2(0.2, 0.25), vec2(0.8, 0.8), vec2(0.01)) * step(0.4, r2) * (1.0 - step(0.5, kind)); col = mix(col, hue(r1 + 0.1) * 0.3 + 0.1, rug); }
    } else { col = wall * 0.85; float ws = h.y / sz.y; if (kind > 0.5) { vec2 c = floor(vec2(zz * 14.0, ws * 5.0)); c.x = floor(zz * 30.0); col = mix(col, mix(vec3(0.40, 0.37, 0.33), hue(gh(vec2(floor(c.x / 6.0), c.y) + id + 3.0)), 0.22) * (0.25 + 0.45 * gh(c + 1.0)), step(0.2, fract(ws * 5.0)) * step(ws, 0.8)); } }
    float ao = (1.0 - 0.45 * zz) * mix(0.75, 1.0, smoothstep(0.0, 0.25, h.y / sz.y));
    return col * ao;
  }
`;

const FACADE_MAIN = /* glsl */ `
  fRough = 0.86; fMetal = 0.0; fEmis = vec3(0.0); fAo = 1.0;
  vec3 gT = normalize(vec3(vGN.z, 0.0, -vGN.x)), gB = vec3(0.0, 1.0, 0.0), gNw = normalize(vGN);
  vec3 Vw = cameraPosition - vGW; float cd = length(Vw); Vw /= cd;
  vec3 Vt = vec3(dot(Vw, gT), dot(Vw, gB), max(dot(Vw, gNw), 0.02));
  float seed = vF.x, style = floor(vF.y + 0.5), bw = vF.z, nfl = vF.w;
  vec2 cell = floor(vFuv), fr = fract(vFuv);
  float gr = 1.0 - step(0.5, cell.y), fh = mix(3.1, 3.5, gr);
  float found = step(vFuv.y, 0.0);
  // gT yönü duvarda uv.x'in tersine bakabilir
  float sgn = dot(dFdx(vFuv), vec2(1.0, 0.0)) * dot(dFdx(vGW), gT) + dot(dFdy(vFuv), vec2(1.0, 0.0)) * dot(dFdy(vGW), gT) < 0.0 ? -1.0 : 1.0;
  Vt.x *= sgn; gT *= sgn;
  vec2 fw = clamp(fwidth(vFuv) * 0.7, vec2(0.0015), vec2(0.2));
  vec2 wm = vec2(vFuv.x * bw, vGW.y); // duvarda metre
  float lod = smoothstep(90.0, 260.0, cd), nearK = 1.0 - smoothstep(45.0, 110.0, cd);
  float bh = gh(vec2(seed * 91.7, 3.1)), bh2 = gh(vec2(seed * 37.3, 8.2)), bh3 = gh(vec2(seed * 53.9, 1.4));
  // ---- duvar malzemesi ----
  float layer = style < 0.5 ? (bh < 0.14 ? 1.0 : bh < 0.24 ? 2.0 : bh < 0.55 ? 3.0 : bh < 0.8 ? 4.0 : 5.0) : style < 1.5 ? (bh < 0.45 ? 4.0 : bh < 0.85 ? 5.0 : 3.0) : style < 2.5 ? 6.0 : style < 3.5 ? 7.0 : 6.0;
  float ts = layer < 2.5 ? 1.8 : 2.2; if (layer > 6.5) ts = 2.7;
  vec3 wa = texture(uWallA, vec3(wm / ts, layer)).rgb;
  vec4 wn = texture(uWallN, vec3(wm / ts, layer));
  float wl = dot(wa, vec3(0.33));
  vec3 tint = diffuseColor.rgb;
  vec3 wallC = (layer < 1.5 ? mix(wa * 1.25, wa * tint * 1.6, 0.35) : tint * mix(1.0, wl / 0.42, 0.85));
  fNrm = vec3(wn.xy * 2.0 - 1.0, 1.0) * vec3(0.9, 0.9, 1.0);
  fRough = clamp(wn.z * 0.35 + 0.62, 0.0, 1.0);
  // ---- yıpranma ----
  float rise = vFuv.y * 3.1;
  float mott = gf(wm * 0.22 + seed * 70.0), fine = gf(wm * 1.9);
  wallC *= 0.80 + 0.34 * mott; wallC *= 0.93 + 0.14 * fine;
  float streakX = gn(vec2(wm.x * 2.6 + seed * 31.0, floor(vFuv.y) * 0.3)) * gn(vec2(wm.x * 9.0, wm.y * 0.35));
  float underSill = (1.0 - fr.y) * smoothstep(0.35, 0.75, streakX) * (1.0 - gr);
  wallC *= 1.0 - 0.42 * underSill * (0.4 + 0.6 * bh2);
  float top = nfl - vFuv.y; wallC *= 1.0 - 0.30 * smoothstep(1.0, 0.0, top) * smoothstep(0.3, 0.7, gn(vec2(wm.x * 1.7, wm.y * 0.2)));
  float splash = smoothstep(1.3, 0.0, rise) * (0.35 + 0.65 * gf(vec2(wm.x * 1.1, 2.0))); wallC = mix(wallC, wallC * vec3(0.50, 0.47, 0.43), splash * 0.75);
  float peel = smoothstep(0.64, 0.70, gf(wm * 0.55 + seed * 17.0)) * step(0.55, bh3) * step(style, 1.5) * nearK; wallC = mix(wallC, vec3(0.42, 0.40, 0.37) * (0.7 + 0.5 * fine), peel * 0.6);
  float cr = abs(gn(wm * 0.7 + vec2(gn(wm * 2.0), gn(wm * 2.0 + 4.0)) * 0.8 + seed * 9.0) - 0.5); wallC *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.014, cr)) * step(0.4, bh2) * nearK;
  // kat silmesi
  if (style < 0.5 || style > 2.5) { float ledge = smoothstep(0.945, 0.955, fr.y) * (1.0 - found); wallC *= 1.0 + 0.14 * ledge; wallC *= 1.0 - 0.30 * smoothstep(0.90, 0.945, fr.y) * (1.0 - ledge); }
  if (style > 2.5 && style < 3.5) { vec2 bk = vec2(wm.x / 0.9 + 0.5 * mod(floor(wm.y / 0.45), 2.0), wm.y / 0.45); vec2 bf = abs(fract(bk) - 0.5); float jt = smoothstep(0.46, 0.49, max(bf.x, bf.y)); wallC *= (0.86 + 0.28 * gh(floor(bk))) * (1.0 - 0.45 * jt * nearK); }
  if (style > 3.5) { wallC *= 0.9 + 0.1 * step(0.08, fract(wm.x * 4.0)); fNrm.x += (fract(wm.x * 4.0) < 0.5 ? 0.35 : -0.35) * nearK; fRough = 0.55; }
  wallC *= mix(1.0, 0.68, uWet * 0.7);

  // ---- açıklık düzeni ----
  vec2 lo = vec2(2.0), hi = vec2(-1.0); float kind = 0.0, dep = 0.17, frameW = 0.05; bool door = false, shop = false, curtainwall = false;
  float cid = gh(vec2(cell.x * 1.0, seed * 61.0));
  if (found > 0.5) {}
  else if (style < 0.5) {
    if (gr > 0.5) { if (bh3 < 0.62) { shop = true; lo = vec2(0.05, 0.06); hi = vec2(0.95, 0.70); dep = 0.32; } else if (cid < 0.22) { door = true; lo = vec2(0.28, 0.0); hi = vec2(0.72, 0.78); dep = 0.3; } else { lo = vec2(0.27, 0.24); hi = vec2(0.73, 0.76); } }
    else { float ww = 0.19 + 0.06 * bh2; lo = vec2(0.5 - ww, 0.16); hi = vec2(0.5 + ww, 0.80); frameW = 0.045; }
  } else if (style < 1.5) {
    float ph = mod(cell.x + floor(seed * 4.0), 4.0);
    if (gr > 0.5) { if (bh3 < 0.55) { shop = true; lo = vec2(0.04, 0.05); hi = vec2(0.96, 0.72); dep = 0.4; } else if (cid < 0.2) { door = true; lo = vec2(0.22, 0.0); hi = vec2(0.78, 0.76); dep = 0.45; } else { lo = vec2(0.2, 0.3); hi = vec2(0.8, 0.74); } }
    else if (ph < 1.5 && ph > 0.5) { lo = vec2(0.10, 0.03); hi = vec2(0.90, 0.76); dep = 0.2; }
    else if (cid < 0.16) { lo = vec2(0.36, 0.48); hi = vec2(0.64, 0.74); }
    else { lo = vec2(0.17, 0.30); hi = vec2(0.83, 0.76); }
  } else if (style < 2.5) { lo = vec2(0.018, gr > 0.5 ? 0.02 : 0.20); hi = vec2(0.982, 0.985); dep = 0.06; curtainwall = true; frameW = 0.02; if (gr > 0.5) shop = true; }
  else if (style < 3.5) { lo = vec2(0.33, 0.14); hi = vec2(0.67, 0.80); dep = 0.42; }
  else { if (gr > 0.5) { if (cid < 0.35) { door = true; lo = vec2(0.1, 0.0); hi = vec2(0.9, 0.82); dep = 0.15; } } else if (mod(cell.y, 2.0) > 0.5) { lo = vec2(0.06, 0.52); hi = vec2(0.94, 0.80); dep = 0.1; } }

  vec2 cm = vec2(bw, fh);
  vec2 pm = fr * cm;                                   // bölme içinde metre
  float inW = hi.x > lo.x ? box2(fr, lo, hi, fw) : 0.0;
  if (style > 2.5 && style < 3.5 && inW > 0.0) { vec2 ac = vec2(0.5, 0.80 - 0.17 * bw / fh); float r = (hi.x - lo.x) * 0.5; vec2 q = (fr - ac) * cm; if (fr.y > ac.y) inW *= 1.0 - smoothstep(r * bw - fw.x * bw, r * bw + fw.x * bw, length(q)); }
  vec3 outC = wallC;
  // pervaz / denizlik
  if (hi.x > lo.x && !curtainwall && style < 3.5 && !shop) {
    vec2 m = vec2(0.10) / cm; float trim = box2(fr, lo - m, hi + m, fw) * (1.0 - inW);
    vec3 tc = style < 0.5 ? mix(wallC * 1.22, vec3(0.62, 0.59, 0.53), 0.5) : mix(wallC, vec3(0.66, 0.65, 0.62), 0.45);
    outC = mix(outC, tc * (0.85 + 0.2 * fine), trim * (style < 0.5 ? 0.9 : 0.35));
    float sill = box2(fr, vec2(lo.x - 0.16 / bw, lo.y - 0.13 / fh), vec2(hi.x + 0.16 / bw, lo.y), fw) * (1.0 - step(0.5, door ? 1.0 : 0.0)); outC = mix(outC, vec3(0.58, 0.56, 0.52) * (0.8 + 0.3 * fine), sill * 0.85);
    float shd = box2(fr, vec2(lo.x - 0.05, lo.y - 0.34 / fh), vec2(hi.x + 0.05, lo.y - 0.13 / fh), fw * 3.0); outC *= 1.0 - 0.28 * shd;
  }
  // dükkân tabelası
  if (shop && !curtainwall) {
    float band = box2(fr, vec2(0.02, 0.73), vec2(0.98, 0.93), fw); vec2 sid = vec2(floor(cell.x * 0.5 + seed * 7.0), seed * 44.0); float sh = gh(sid);
    vec3 sc = mix(hue(gh(sid + 2.0)) * 0.55 + 0.03, vec3(0.06), step(0.6, sh)); sc = mix(sc, vec3(0.75, 0.73, 0.68), step(0.86, sh));
    vec2 tq = vec2(fract(vFuv.x * 0.5) * 2.0 * bw, (fr.y - 0.73) / 0.20); float lx = tq.x * 4.2; float gl = gh(vec2(floor(lx), sid.x * 3.0)); vec2 lf = vec2(fract(lx), tq.y);
    float ink = step(0.22, lf.x) * step(lf.x, 0.78) * step(0.28, lf.y) * step(lf.y, 0.72) * step(0.7, lx) * step(lx, 3.0 + 5.0 * sh) * (1.0 - step(0.42, lf.x) * step(lf.x, 0.6) * step(0.4 + 0.2 * gl, lf.y) * step(lf.y, 0.6 + 0.12 * gl)) * step(0.12, gl);
    vec3 ic = sh > 0.86 ? hue(gh(sid + 5.0)) * 0.6 : vec3(0.9, 0.87, 0.8);
    vec3 sgn2 = mix(sc, ic, ink * (1.0 - lod)); outC = mix(outC, sgn2, band);
    float on = step(0.25, gh(sid + 9.0)) * uNight; fEmis += band * mix(sc * 0.35, ic * 2.6, ink * (1.0 - lod)) * on;
    float aw = box2(fr, vec2(0.02, 0.665), vec2(0.98, 0.74), fw) * step(0.55, gh(sid + 11.0)); vec3 ac2 = mix(hue(gh(sid + 4.0)) * 0.45 + 0.05, vec3(0.8, 0.77, 0.7), step(0.5, fract(vFuv.x * 5.0))); outC = mix(outC, ac2, aw);
  }
  diffuseColor.rgb = outC;

  // ---- derinlik: girinti yan yüzü + doğrama + cam + oda ----
  if (inW > 0.001) {
    vec2 off = Vt.xy / Vt.z * dep;                       // düzlemin dep kadar içine ışın
    vec2 ip = pm - off; vec2 a = lo * cm, b = hi * cm;
    float pk = 1.0 - smoothstep(70.0, 140.0, cd);
    vec2 ipu = mix(pm, ip, pk);
    vec3 col; float gl = 0.0; vec3 em = vec3(0.0); float ro = 0.8;
    bool side = any(lessThan(ipu, a)) || any(greaterThan(ipu, b));
    if (side) { float dd = 0.0; if (ipu.x < a.x) dd = (a.x - ipu.x); if (ipu.x > b.x) dd = ipu.x - b.x; if (ipu.y < a.y) dd = a.y - ipu.y; if (ipu.y > b.y) dd = ipu.y - b.y;
      float s = ipu.y > b.y ? 0.34 : ipu.y < a.y ? 0.95 : 0.58; col = mix(wallC, vec3(0.5), 0.15) * s; fRough = 0.85; }
    else {
      vec2 q = (ipu - a) / (b - a); vec2 sz = b - a; vec2 fq = fw * cm / sz;
      float mull = 0.0; float nV = curtainwall ? 2.0 : shop ? max(1.0, floor(bw / 1.5)) : door ? 2.0 : sz.x > 1.5 ? 3.0 : 2.0;
      float ex = frameW / sz.x, ey = frameW / sz.y;
      mull = 1.0 - box2(q, vec2(ex, ey), vec2(1.0 - ex, 1.0 - ey), fq);
      float vx = abs(fract(q.x * nV + 0.5) - 0.5) / nV; mull = max(mull, (1.0 - smoothstep(ex * 0.45, ex * 0.45 + fq.x * 1.5, vx)) * step(1.5, nV));
      if (style < 0.5 && !shop && !door) mull = max(mull, 1.0 - smoothstep(0.018, 0.018 + fq.y * 1.5, abs(q.y - 0.68)));
      if (curtainwall) mull = max(mull, 0.0);
      vec3 fc = style < 0.5 ? (bh2 < 0.6 ? vec3(0.62, 0.59, 0.53) : vec3(0.20, 0.13, 0.08)) : curtainwall ? vec3(0.09, 0.10, 0.11) : bh2 < 0.7 ? vec3(0.70, 0.70, 0.68) : vec3(0.12, 0.10, 0.09);
      if (shop) fc = vec3(0.10, 0.095, 0.09);
      if (door && style < 3.5) { float panel = box2(fract(q * vec2(2.0, 3.0)), vec2(0.12), vec2(0.88), fq * 3.0); vec3 dc = style < 0.5 ? mix(vec3(0.16, 0.09, 0.05), vec3(0.07, 0.13, 0.10), step(0.6, bh)) : vec3(0.10, 0.11, 0.12); col = dc * (0.75 + 0.3 * panel); ro = 0.45; float glz = style > 0.5 ? box2(fract(q * vec2(2.0, 1.0)), vec2(0.14, 0.15), vec2(0.86, 0.9), fq) : 0.0; gl = glz; }
      else if (door) { col = mix(vec3(0.24, 0.27, 0.30), vec3(0.30, 0.20, 0.15), step(0.6, bh)) * (0.75 + 0.25 * step(0.25, fract(q.y * 12.0))); ro = 0.5; }
      else { col = fc * (0.8 + 0.2 * fine); gl = 1.0 - mull; }
      // kapalı panjur
      float shut = (!shop && !door && !curtainwall && style < 1.5) ? step(gh(vec2(cell.x * 3.0 + 7.0, cell.y * 5.0 + seed * 80.0)), style < 0.5 ? 0.10 : 0.16) : 0.0;
      if (shut > 0.5) { float part = style < 0.5 ? 1.0 : 0.35 + 0.65 * gh(cell + seed); if (q.y > 1.0 - part) { float sl = fract(q.y * 26.0); col = (style < 0.5 ? mix(vec3(0.16, 0.24, 0.18), vec3(0.28, 0.17, 0.10), step(0.5, bh)) : vec3(0.60, 0.58, 0.54)) * (0.65 + 0.35 * sl); gl = 0.0; ro = 0.7; } }
      if (gl > 0.0) {
        vec2 rid = vec2(cell.x + seed * 113.0, cell.y * 7.0 + seed * 41.0);
        float rk = shop ? 1.0 : 0.0; if (curtainwall && !shop) rk = 2.0;
        // ofis katları birkaç bölmeyi paylaşır
        vec2 rsz = curtainwall ? vec2(bw * 3.0, fh) : vec2(bw, fh); vec2 rp = curtainwall ? vec2(mod(vFuv.x, 3.0) * bw - off.x * pk, ipu.y) : vec2(ipu.x, ipu.y);
        if (curtainwall) rid = vec2(floor(vFuv.x / 3.0) + seed * 113.0, cell.y * 7.0 + seed * 41.0);
        rp = clamp(rp, vec2(0.02), rsz - 0.02);
        float lit = step(gh(rid + 0.37), shop ? 0.82 : curtainwall ? 0.42 : 0.40);
        float lamp; vec3 rc = vec3(0.30, 0.27, 0.23);
        vec3 dirIn = vec3(-Vt.xy, -Vt.z);
        if (lod < 0.99) rc = mix(room(rp, dirIn, rsz, shop ? 6.0 : curtainwall ? 7.0 : 3.6 + 1.6 * gh(rid + 2.0), floor(rid), rk > 0.5 ? (rk > 1.5 ? 0.4 : 1.0) : 0.0, lit, lamp), rc, lod);
        else lamp = 0.0;
        // perde / stor
        float cu = (shop || door) ? 0.0 : gh(rid + 5.5); float ct = 0.0; vec3 cc = mix(vec3(0.66, 0.62, 0.54), hue(gh(rid + 6.1)) * 0.3 + 0.35, 0.35);
        if (cu > 0.28 && !curtainwall) { float op = 0.16 + 0.34 * gh(rid + 7.3); float fold = 0.82 + 0.18 * sin(q.x * 70.0); ct = step(q.x, op) + step(1.0 - op, q.x); if (cu > 0.80) { ct = 1.0; cc *= 0.95; } ct *= 0.92; cc *= fold; } else if (curtainwall && cu > 0.55) { ct = step(1.0 - 0.7 * gh(rid + 3.9), q.y) * 0.8; cc = vec3(0.55) * (0.8 + 0.2 * step(0.3, fract(q.y * 30.0))); }
        vec3 lampC = mix(vec3(1.0, 0.62, 0.30), vec3(1.0, 0.84, 0.62), gh(rid + 9.1)); if (shop || curtainwall) lampC = mix(vec3(1.0, 0.86, 0.68), vec3(0.86, 0.94, 1.0), gh(rid + 1.1));
        float I = lit * uNight * (shop ? 0.5 : curtainwall ? 0.3 : 0.34) * (0.55 + 0.9 * gh(rid + 12.0));
        vec3 day = uSunC * 0.010 + vec3(0.02, 0.024, 0.03) * length(uSunC) * 0.12;
        vec3 inside = rc * (day * (shop ? 1.6 : 1.0) + lampC * I * 1.25) + lampC * lamp * I * 5.0;
        vec3 curt = cc * (day * 2.4 + lampC * I * 0.75);
        inside = mix(inside, curt, ct);
        // cam: yansıma ana gölgelendiriciden (pürüz düşük), içerisi yayınım olarak
        vec3 gcol = curtainwall ? mix(vec3(0.012, 0.018, 0.022), vec3(0.02, 0.03, 0.03), bh) : vec3(0.014, 0.016, 0.018);
        float fres = 0.04 + 0.96 * pow(1.0 - Vt.z, 5.0);
        col = mix(col, gcol, gl); em = inside * (1.0 - fres) * (curtainwall ? 0.62 : 0.85) * gl; ro = mix(ro, curtainwall ? 0.04 : 0.07, gl);
        fMetal = mix(fMetal, curtainwall ? 0.55 : 0.0, gl); if (curtainwall) col = mix(col, vec3(0.30, 0.36, 0.40) * (0.75 + 0.35 * bh2), gl);
        // cam dalgası
        fNrm = mix(fNrm, vec3((gn(vFuv * vec2(2.3, 1.7) + seed * 9.0) - 0.5) * 0.06, (gn(vFuv * vec2(1.9, 2.9)) - 0.5) * 0.06, 1.0), gl);
      }
      fRough = mix(fRough, ro, inW);
      // girintinin iç gölgesi
      float sh = smoothstep(0.0, 0.16, q.y) * (1.0 - 0.45 * smoothstep(0.82, 1.0, q.y)); col *= mix(0.7, 1.0, sh);
    }
    diffuseColor.rgb = mix(diffuseColor.rgb, col, inW);
    fEmis = mix(fEmis, em, inW);
  }
`;

export function facadeMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });
  return chain(mat, (s) => {
    for (const k of ['uNight', 'uWet', 'uTime', 'uWallA', 'uWallN', 'uSunW', 'uSunC']) s.uniforms[k] = G[k];
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aF; attribute vec2 fuv; varying vec2 vFuv; flat varying vec4 vF; varying vec3 vGW; varying vec3 vGN;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvFuv = fuv; vF = aF; vGW = (modelMatrix * vec4(transformed, 1.0)).xyz; vGN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${FACADE_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FACADE_MAIN}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = fRough; roughnessFactor = mix(roughnessFactor, min(roughnessFactor, 0.45), uWet * 0.4);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = fMetal;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float nk = 1.0 - smoothstep(30.0, 110.0, cd); vec3 nw = normalize(gNw + gT * fNrm.x * 0.8 * nk + gB * fNrm.y * 0.8 * nk); normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz); }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += fEmis;');
  }, 'yt-facade');
}

// ---------- Doku yükleme ----------
export function loadMaterialTextures(renderer) {
  const base = import.meta.env.BASE_URL + 'textures/';
  const img = (f) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = base + f; });
  const arr = async (f, srgb) => {
    const i = await img(f), S = 512, n = 8;
    const c = document.createElement('canvas');
    c.width = S; c.height = S * n;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(i, 0, 0);
    const t = new THREE.DataArrayTexture(new Uint8Array(g.getImageData(0, 0, S, S * n).data.buffer), S, S, n);
    t.format = THREE.RGBAFormat;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  };
  return Promise.all([
    arr('wall-albedo.jpg', true).then((t) => { G.uWallA.value = t; }),
    arr('wall-nr.jpg', false).then((t) => { G.uWallN.value = t; }),
    img('asphalt-nra.jpg').then((i) => { const t = new THREE.Texture(i); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true; G.uAsphN.value = t; }),
  ]);
}

// ---------- Lamba ışık haritası (oyuncu çevresinde 1 km) ----------
export function createLampMap() {
  const S = 512, EXT = 1024, px = EXT / S;
  const data = new Float32Array(S * S * 4);
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  G.uLampMap.value = tex;
  G.uLampC.value.z = EXT;
  let cx = 1e9, cz = 1e9, ver = -1;
  return {
    update(x, z, tiles, version) {
      const nx = Math.round(x / 128) * 128, nz = Math.round(z / 128) * 128;
      if (nx === cx && nz === cz && version === ver) return;
      cx = nx; cz = nz; ver = version;
      data.fill(0);
      const R = 19;
      for (const t of tiles) {
        for (const l of t.lampPos || []) {
          const u = (l[0] - cx) / px + S / 2, v = (l[2] - cz) / px + S / 2, r = R / px;
          if (u < -r || v < -r || u > S + r || v > S + r) continue;
          for (let j = Math.max(0, Math.floor(v - r)); j <= Math.min(S - 1, Math.ceil(v + r)); j++) for (let i = Math.max(0, Math.floor(u - r)); i <= Math.min(S - 1, Math.ceil(u + r)); i++) {
            const d = Math.hypot(i + 0.5 - u, j + 0.5 - v) * px;
            if (d > R) continue;
            const k = (1 - (d / R) ** 2) ** 2 / (1 + d * d * 0.02), o = (j * S + i) * 4;
            data[o] += k; data[o + 1] += k * l[1];
          }
        }
      }
      G.uLampC.value.x = cx; G.uLampC.value.y = cz;
      tex.needsUpdate = true;
    },
  };
}
