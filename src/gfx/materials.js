import * as THREE from 'three';
import { SIGNAL, SIGNAL_T } from '../roadnet.js';

// Ortak malzeme yamaları: sokak lambası ışık haritası, ıslaklık, yol/zemin yıpranması ve cephe gölgelendirici.
// Sahte oda (interior mapping) ve yıpranma fikirleri Earth Online rooms.wgsl / weathering.wgsl / facade_age.wgsl'den
// (Apache-2.0, (c) 2026 Duola) sadeleştirilerek GLSL'e uyarlandı.

export const CITY_PBR = !(import.meta.env.DEV && new URLSearchParams(location.search).get('sehir') === '0');

export const G = {
  uLampMap: { value: null },
  uLampC: { value: new THREE.Vector3(0, 0, 1024) },
  uLampI: { value: 0 },
  uWet: { value: 0 },
  uNight: { value: 0 },
  uTime: { value: 0 },
  uSig: { value: 0 }, // trafik ışığı çevrimi 0…1
  uSunW: { value: new THREE.Vector3(0, 1, 0) },
  uSunC: { value: new THREE.Color() },
  uCloudWind: { value: new THREE.Vector2(9000, 4000) },
  uCloudCover: { value: 0.4 },
  uHeadPos: { value: new THREE.Vector3() },
  uHeadDir: { value: new THREE.Vector3(0, 0, 1) },
  uHeadPow: { value: 0 },
  uWallA: { value: null },
  uWallN: { value: null },
  uAsphN: { value: null },
  // Gerçekçi grafik pilotu (Ortaköy): fotoğraf tabanlı taş döşeme. uPilot = bölge (x0, z0, x1, z1), dışında eski prosedürel taş.
  uPaveA: { value: null },
  uPaveNRA: { value: null },
  uPilot: { value: new THREE.Vector4(1e9, 1e9, -1e9, -1e9) },
  // pilot cephe malzemeleri (5 katman): 0 boyalı sıva, 1 eski sıva, 2 kesme taş, 3 beton, 4 tuğla
  uPilotWallA: { value: null },
  uPilotWallN: { value: null },
  // Ortaköy pilotunun şehre yayılması: fotoğraf tabanlı cephe ve meydan taşı, bina dibi AO, güçlü temas gölgesi her yerde.
  // 1 = açık. Geliştirmede ?sehir=0 ile kapatılıp aynı derlemede önce/sonra karşılaştırılabilir (Ortaköy pilotu ayrıca ?pilot=0).
  uCity: { value: CITY_PBR ? 1 : 0 },
};
// Poly Haven (CC0): katman sırası ve gerçek boyutu (m)
export const PILOT_WALLS = [
  ['painted_plaster_wall', 2.0], ['grey_plaster_02', 1.0], ['medieval_blocks_03', 2.0], ['concrete_wall_008', 2.71], ['brick_wall_02', 2.0],
];

// Pilot bölgesinde taş döşeme: Poly Haven "cobblestone_square" (Rob Tuytel, CC0), 1 m × 1 m.
// Tekrar belli olmasın diye iki yönde (0° ve 90°) örneklenip düşük frekanslı gürültüyle karıştırılır.
const PILOT_PAVE = /* glsl */ `
  uniform sampler2D uPaveA, uPaveNRA; uniform vec4 uPilot; uniform float uCity;
  float pilotIn(vec2 p) { return step(uPilot.x, p.x) * step(p.x, uPilot.z) * step(uPilot.y, p.y) * step(p.y, uPilot.w); }
  void pilotPave(vec2 p, out vec3 alb, out vec3 nW, out float rough, out float ao) {
    vec2 u1 = p, u2 = vec2(p.y, -p.x) + vec2(0.37, 0.61);
    float m = smoothstep(0.44, 0.56, gn(p * 0.21 + 4.1));
    vec4 q1 = texture2D(uPaveNRA, u1), q2 = texture2D(uPaveNRA, u2);
    alb = mix(texture2D(uPaveA, u1).rgb, texture2D(uPaveA, u2).rgb, m);
    vec2 a = q1.xy * 2.0 - 1.0, b = q2.xy * 2.0 - 1.0;
    // teğet uzayından dünyaya: 1. örnek u=x, v=z; 2. örnek (90° dönük) u=z, v=-x
    vec3 w1 = vec3(a.x, sqrt(max(0.0, 1.0 - dot(a, a))), a.y), w2 = vec3(-b.y, sqrt(max(0.0, 1.0 - dot(b, b))), b.x);
    nW = normalize(mix(w1, w2, m));
    rough = mix(q1.z, q2.z, m); ao = mix(q1.w, q2.w, m);
    // büyük ölçekli renk ve kir değişimi (karo tekrarını kırar)
    alb *= (0.84 + 0.3 * gf(p * 0.12 + 7.0)) * mix(1.0, 0.72, smoothstep(0.6, 0.78, gf(p * 0.05 + 13.0)));
  }
`;

const NOISE = /* glsl */ `
  float gh(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float gn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y); }
  float gf(vec2 p) { return gn(p) * 0.55 + gn(p * 2.13 + 7.1) * 0.28 + gn(p * 4.37 + 3.3) * 0.17; }
`;

// Tüm ışıklandırılan malzemelere: kayan bulut gölgesi + sıcak şehir sıçrama ışığı (GI) + lamba haritası + çift araç farı
function lampPatch(shader) {
  if (!shader.fragmentShader.includes('#include <lights_fragment_end>')) return;
  for (const k of ['uLampMap', 'uLampC', 'uLampI', 'uCloudWind', 'uCloudCover', 'uHeadPos', 'uHeadDir', 'uHeadPow']) shader.uniforms[k] = G[k];
  shader.uniforms.uLpSunW = G.uSunW;
  shader.uniforms.uLpSunC = G.uSunC;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', /* glsl */ `#include <common>
      uniform sampler2D uLampMap; uniform vec3 uLampC; uniform float uLampI;
      uniform vec3 uLpSunW; uniform vec3 uLpSunC; uniform vec2 uCloudWind; uniform float uCloudCover;
      uniform vec3 uHeadPos; uniform vec3 uHeadDir; uniform float uHeadPow;
      float yt_ch(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float yt_cn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(yt_ch(i), yt_ch(i + vec2(1.0, 0.0)), f.x), mix(yt_ch(i + vec2(0.0, 1.0)), yt_ch(i + vec2(1.0, 1.0)), f.x), f.y); }
`)
    .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
      {
        vec3 gW = cameraPosition + (-vViewPosition) * mat3(viewMatrix);
        vec3 nW = normalize(normal * mat3(viewMatrix));
        // 1) Şehrin üzerinden kayan hacimsel bulut gölgeleri
        if (uLpSunW.y > 0.04 && uCloudCover > 0.08) {
          float hAlt = max(1300.0 - gW.y, 100.0);
          vec2 cp = gW.xz + uLpSunW.xz * (hAlt / max(uLpSunW.y, 0.24)) + uCloudWind * 0.45;
          float c1 = yt_cn(cp * 0.00055);
          float c2 = yt_cn(cp * 0.00145 + vec2(17.3, 9.1));
          float cm = c1 * 0.68 + c2 * 0.32;
          float cov = smoothstep(0.86 - uCloudCover * 0.62, 1.02 - uCloudCover * 0.36, cm);
          float sh = 1.0 - cov * 0.44 * smoothstep(0.04, 0.20, uLpSunW.y);
          reflectedLight.directDiffuse *= sh;
          reflectedLight.directSpecular *= sh;
        }
        // 2) Sıcak yer/cepheden seken çoklu sıçrama dolgu ışığı (multi-bounce GI hissi)
        if (uLpSunW.y > 0.02) {
          float sideW = 1.0 - abs(nW.y);
          float groundBounce = clamp(-nW.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 bounceCol = uLpSunC * vec3(0.032, 0.025, 0.018) * max(uLpSunW.y, 0.08);
          reflectedLight.indirectDiffuse += BRDF_Lambert(diffuseColor.rgb) * bounceCol * (sideW * 0.75 + groundBounce * 0.45);
        }
        // 3) Sokak lambası 2B ışık haritası
        if (uLampI > 0.01) {
          vec2 lu = (gW.xz - uLampC.xy) / uLampC.z + 0.5;
          if (lu.x > 0.0 && lu.x < 1.0 && lu.y > 0.0 && lu.y < 1.0) {
            vec4 lm = texture2D(uLampMap, lu);
            if (lm.r > 0.004) {
              float dy = gW.y - lm.g / max(lm.r, 1e-4);
              float vf = exp(-max(dy - 4.5, 0.0) * 0.45) * smoothstep(-3.5, -1.0, dy + 0.5);
              reflectedLight.directDiffuse += BRDF_Lambert(diffuseColor.rgb) * vec3(1.0, 0.72, 0.44) * (lm.r / (1.0 + lm.r * 0.9)) * vf * (0.45 + 0.55 * clamp(nW.y, 0.0, 1.0)) * uLampI;
            }
          }
        }
        // 4) Oyuncu aracı dinamik çift LED far huzmesi (gece ve yağmurda yolları & binaları aydınlatır)
        if (uHeadPow > 0.01) {
          vec3 toP = gW - uHeadPos;
          float d2 = dot(toP, toP);
          if (d2 < 3200.0 && d2 > 0.25) {
            float d = sqrt(d2);
            vec3 dir = toP / d;
            float fwd = dot(dir, uHeadDir);
            if (fwd > 0.62) {
              vec3 hRight = normalize(vec3(uHeadDir.z, 0.0, -uHeadDir.x));
              float beam = 0.0;
              for (int hi = 0; hi < 2; hi++) {
                float sg = hi == 0 ? -0.72 : 0.72;
                vec3 lp = uHeadPos + hRight * sg;
                vec3 v = gW - lp;
                float ld = length(v) + 1e-4;
                vec3 ldN = v / ld;
                float cA = dot(ldN, normalize(uHeadDir + vec3(0.0, -0.06, 0.0)));
                float cone = smoothstep(0.74, 0.96, cA);
                float atten = 1.0 / (1.0 + ld * ld * 0.014);
                float ndl = max(dot(nW, -ldN), 0.14);
                beam += cone * atten * ndl;
              }
              reflectedLight.directDiffuse += BRDF_Lambert(diffuseColor.rgb) * vec3(1.0, 0.94, 0.84) * beam * uHeadPow * 10.5;
            }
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
    // aRd (world.js buildRoads): x yol boyunca m, y yanal m (+ sol), z yarı genişlik, w şerit sayısı (+0,5 tek yön). Kavşak dolgusunda 0.
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aRd; varying vec4 vRd;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRd = aRd;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uAsphN; varying vec4 vRd; float rdPuddle; float rdRough; vec3 rdN; float rdTrack; float rdTar; float rdPatch; float rdMetal;')
      .replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
        vec2 rp = vGW.xz;
        float rdD = length(cameraPosition - vGW), kd = 1.0 - smoothstep(60.0, 220.0, rdD), kn = 1.0 - smoothstep(8.0, 45.0, rdD);
        // tekrar kırıcı: aynı fotoğraf dokusu döndürülmüş ve farklı ölçekte, gürültüyle karışır
        { vec3 t2 = texture2D(map, mat2(0.8, -0.6, 0.6, 0.8) * rp / 11.3 + 0.37).rgb; diffuseColor.rgb = mix(diffuseColor.rgb, t2 * diffuse, smoothstep(0.35, 0.65, gn(rp * 0.045)) * 0.6); }
        vec3 nra = texture2D(uAsphN, rp / 3.1).rgb;
        rdN = vec3(nra.xy * 2.0 - 1.0, 0.0); rdRough = nra.z;
        rdTrack = 0.0; rdTar = 0.0; rdPatch = 0.0; rdMetal = 0.0;
        float hwR = vRd.z, gut = 0.0;
        if (hwR > 0.5) {
          // ---- yola hizalı koordinatlar ----
          float al = vRd.x, lat = vRd.y, nL = max(1.0, floor(vRd.w + 0.01)), lw = 2.0 * hwR / nL;
          float lu = (lat + hwR) / lw, lid = floor(lu), lf = (fract(lu) - 0.5) * lw, edge = hwR - abs(lat);
          // tekerlek izleri: şerit ortasının ±0,85 m'sinde koyu ve cilalı iki bant; yoğunluğu yol boyunca değişir
          float tv = 0.65 + 0.35 * gn(vec2(al * 0.045, lid * 3.7));
          rdTrack = exp(-pow((abs(lf) - 0.85) / 0.32, 2.0)) * tv * smoothstep(0.4, 1.0, edge);
          diffuseColor.rgb *= 1.0 - 0.21 * rdTrack;
          // şerit ortasında yağ damlası izi (kesik kesik)
          float drip = exp(-pow(lf / 0.3, 2.0)) * smoothstep(0.45, 0.8, gn(vec2(al * 0.8, lid * 5.3))) * smoothstep(0.6, 1.4, edge);
          diffuseColor.rgb *= 1.0 - 0.22 * drip * (0.5 + 0.5 * kd);
          // kenar: bordür dibinde koyu oluk, biraz içeride toz ve döküntü
          gut = 1.0 - smoothstep(0.0, 0.38, edge);
          float dust = (1.0 - smoothstep(0.15, 1.25, edge)) * (0.55 + 0.45 * gn(rp * 0.6));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.38, 1.32, 1.2), dust * 0.8);
          float speck = step(0.9, gh(floor(rp * 13.0))) * dust * kn;
          diffuseColor.rgb *= 1.0 + speck * (gh(floor(rp * 13.0) + 2.0) > 0.5 ? 0.5 : -0.45);
          diffuseColor.rgb *= 1.0 - 0.42 * gut;
          // yola hizalı onarım yamaları: şerit genişliğinde enine kazı dolgusu (daha koyu, daha düzgün) ve katran derzi
          float cL = 26.0, ca = mod(al, cL); vec2 pc = vec2(floor(al / cL), lid);
          float pa0 = gh(pc + 3.1) * (cL - 5.0), pl = 1.1 + 3.4 * gh(pc + 7.7);
          float lx0 = 0.04 + 0.3 * gh(pc + 1.3), lx1 = 0.66 + 0.3 * gh(pc + 5.9), fu = fract(lu);
          float inP = step(0.66, gh(pc + 0.37)) * step(pa0, ca) * step(ca, pa0 + pl) * step(lx0, fu) * step(fu, lx1);
          float pd = min(min(ca - pa0, pa0 + pl - ca), min((fu - lx0) * lw, (lx1 - fu) * lw));
          rdPatch = inP;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.333))) * (0.68 + 0.14 * gh(pc + 9.0)), inP * 0.85);
          // boyuna kanal kazısı: bazı yollarda kenara yakın uzun dolgu şeridi
          float tC = 90.0, ta = mod(al, tC); vec2 tc = vec2(floor(al / tC), sign(lat));
          float t0 = gh(tc + 4.4) * 40.0, tl = 18.0 + 30.0 * gh(tc + 8.1), te0 = 0.5 + 0.8 * gh(tc + 2.2);
          float inT = step(0.8, gh(tc + 6.6)) * step(t0, ta) * step(ta, t0 + tl) * step(te0, edge) * step(edge, te0 + 0.75);
          float td = min(min(ta - t0, t0 + tl - ta), min(edge - te0, te0 + 0.75 - edge));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.333))) * 0.74, inT * 0.85);
          rdPatch = max(rdPatch, inT);
          float seamD = min(inP > 0.5 ? pd : 9.0, inT > 0.5 ? td : 9.0);
          float seam = 1.0 - smoothstep(0.025, 0.07, seamD);
          // çatlak dolgusu (katran yılanı): şerit sınırlarında dalgalı, parlak siyah
          float jd = abs((fract(lu + 0.5) - 0.5) * lw + 0.1 * sin(al * 0.65 + gh(vec2(lid, 1.0)) * 6.28) + 0.05 * sin(al * 2.3));
          float snake = (1.0 - smoothstep(0.018, 0.045, jd)) * smoothstep(0.52, 0.62, gn(vec2(al * 0.035, lid + 0.5))) * step(0.6, edge);
          // enine çatlaklar (bazıları katranla doldurulmuş)
          float xC = 17.0, xa = mod(al, xC); vec2 xc = vec2(floor(al / xC), 0.0);
          float xd = abs(xa - gh(xc + 1.7) * xC + 0.18 * sin(lat * 1.9 + gh(xc) * 6.28) + 0.05 * sin(lat * 7.0));
          float xs = step(0.84, gh(xc + 2.9));
          float xcr = step(0.55, gh(xc + 0.9)) * (1.0 - smoothstep(xs > 0.5 ? 0.02 : 0.006, xs > 0.5 ? 0.05 : 0.02, xd)) * smoothstep(0.25, 0.6, gn(vec2(lat * 0.8, al * 0.1)));
          rdTar = clamp(seam + snake + xcr * xs, 0.0, 1.0) * kd;
          diffuseColor.rgb *= 1.0 - 0.6 * rdTar - 0.45 * xcr * (1.0 - xs) * kd;
          diffuseColor.rgb *= vec3(1.045, 1.0, 0.93);
          // ---- bordür dibinde yağmur ızgarası (90×48 cm, çerçeve + yol boyunca yarıklar) ----
          float dC = 34.0, da = mod(al, dC); vec2 dc = vec2(floor(al / dC), sign(lat));
          vec2 gq = vec2(da - (4.0 + gh(dc + 5.5) * (dC - 8.0)), edge - 0.29);
          float inG = step(0.3, gh(dc + 9.1)) * step(abs(gq.x), 0.45) * step(abs(gq.y), 0.24) * step(2.2, hwR);
          if (inG > 0.0) {
            float frame = 1.0 - step(abs(gq.x), 0.41) * step(abs(gq.y), 0.2);
            float slot = (1.0 - frame) * step(0.42, fract(gq.y / 0.062)) * step(abs(gq.x), 0.38);
            vec3 iron = mix(vec3(0.075, 0.07, 0.065), vec3(0.17, 0.1, 0.055), smoothstep(0.45, 0.8, gn(rp * 6.0))) * (0.8 + 0.4 * gn(rp * 25.0));
            diffuseColor.rgb = mix(iron * (frame > 0.5 ? 1.35 : 1.0), vec3(0.012), slot);
            rdMetal = 1.0 - slot;
          }
          // ---- döküm rögar kapağı (Ø 66 cm, kabartma desen, etrafında onarım halkası) ----
          float mC = 47.0, ma = mod(al, mC); vec2 mc = vec2(floor(al / mC), lid);
          vec2 mq = vec2(ma - (6.0 + gh(mc + 2.3) * (mC - 12.0)), lf - (gh(mc + 4.4) - 0.5) * min(1.0, lw - 1.6));
          float mr = length(mq), hasM = step(0.5, gh(mc + 8.8)) * step(1.1, edge - abs(mq.y) * 0.0) * step(0.7, edge);
          diffuseColor.rgb *= 1.0 - 0.22 * hasM * step(mr, 0.5) * step(0.33, mr) * (0.7 + 0.3 * gn(rp * 4.0));
          if (hasM > 0.0 && mr < 0.33) {
            float ring = step(0.285, mr);
            vec2 rq = mat2(0.7071, -0.7071, 0.7071, 0.7071) * mq;
            float boss = (1.0 - ring) * step(0.55, fract(rq.x / 0.055)) * step(0.55, fract(rq.y / 0.055)) * step(mr, 0.25);
            float band = (1.0 - ring) * step(0.25, mr);
            vec3 iron = mix(vec3(0.07, 0.066, 0.062), vec3(0.15, 0.09, 0.05), smoothstep(0.5, 0.85, gn(rp * 5.0 + 3.0)) * 0.7) * (0.8 + 0.4 * gn(rp * 30.0));
            diffuseColor.rgb = iron * (1.0 + 0.55 * boss + 0.3 * band + 0.45 * ring);
            rdMetal = 1.0;
            rdTar = 0.0; rdPatch = 0.0;
          }
        } else {
          // kavşak dolgusu: dünya eksenli eski yama deseni
          vec2 pc = floor(rp / vec2(7.0, 5.0)), pf = fract(rp / vec2(7.0, 5.0)); float ph = gh(pc);
          vec2 ps = vec2(0.25 + 0.6 * gh(pc + 3.1), 0.2 + 0.55 * gh(pc + 9.7)), pq = abs(pf - 0.5) - ps * 0.5;
          float patchM = step(0.86, ph) * step(max(pq.x, pq.y), 0.0), seam = step(0.86, ph) * (1.0 - smoothstep(0.0, 0.012, abs(max(pq.x, pq.y))));
          diffuseColor.rgb *= mix(1.0, 0.72 + 0.3 * gh(pc + 5.0), patchM * 0.8);
          diffuseColor.rgb *= 1.0 - 0.5 * seam * kd;
          diffuseColor.rgb *= vec3(1.045, 1.0, 0.93);
        }
        // geniş leke + ince ton farkı
        float big = gf(rp * 0.09), mid = gf(rp * 0.55);
        diffuseColor.rgb *= 0.85 + 0.24 * big; diffuseColor.rgb *= 0.93 + 0.14 * mid;
        float oil = smoothstep(0.74, 0.9, gn(rp * 0.42 + 31.0)) * smoothstep(0.5, 0.8, gn(rp * 1.7));
        diffuseColor.rgb *= 1.0 - 0.2 * oil;
        // ince yaşlanma çatlağı ağı (seyrek ve hafif; yamada yok)
        vec2 cq = rp * 0.35 + vec2(gn(rp * 0.8), gn(rp * 0.8 + 11.0)) * 1.6; float cr = abs(gn(cq) - 0.5);
        float crack = (1.0 - smoothstep(0.0, 0.012, cr)) * smoothstep(0.6, 0.8, gn(rp * 0.05 + 3.0)) * (1.0 - rdPatch);
        diffuseColor.rgb *= 1.0 - 0.4 * crack * kd;
        rdPuddle = uWet * max(smoothstep(0.50, 0.62, gf(rp * 0.23 + 40.0)), gut * 0.9);
        diffuseColor.rgb *= mix(1.0, 0.45, uWet * 0.8) * mix(1.0, 0.7, rdPuddle);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor * (0.82 + 0.3 * rdRough), 0.0, 1.0);
        roughnessFactor = mix(roughnessFactor, 0.48, rdMetal);
        roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.8, rdTrack); roughnessFactor = mix(roughnessFactor, 0.97, rdPatch * 0.5); roughnessFactor = mix(roughnessFactor, 0.55, rdTar);
        roughnessFactor = mix(roughnessFactor, 0.24, uWet * 0.8); roughnessFactor = mix(roughnessFactor, 0.025, rdPuddle);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          float nk = (1.0 - smoothstep(25.0, 90.0, rdD)) * (1.0 - rdPuddle) * mix(1.0, 0.4, uWet) * (1.0 - 0.55 * rdTrack) * (1.0 - 0.5 * rdPatch) * (1.0 - 0.85 * rdMetal);
          vec2 rRip = vec2(0.0);
          // Yağmurda su birikintisinde mikro damla halkaları
          if (rdPuddle > 0.12 && rdD < 55.0) {
            vec2 rc = floor(rp * 2.2), rf = fract(rp * 2.2) - 0.5;
            float ph = fract(uTime * 1.6 + gh(rc) * 6.28);
            float d = length(rf);
            float w = sin((d - ph * 0.45) * 34.0) * exp(-abs(d - ph * 0.45) * 14.0) * (1.0 - ph) * (1.0 - smoothstep(18.0, 55.0, rdD));
            rRip = normalize(rf + 1e-4) * w * 0.14 * rdPuddle;
          }
          normal = normalize(normal + (viewMatrix * vec4(rdN.x * 0.7 * nk + rRip.x, 0.0, -rdN.y * 0.7 * nk + rRip.y, 0.0)).xyz);
        }`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        // Alpha kanalında ıslak yol SSR maskesi (0.55..0.95 -> post.js ıslak asfalt yansıması; deniz 0.0)
        if (uWet > 0.05) {
          float wetRefl = clamp(rdPuddle * 0.36 + uWet * 0.08, 0.0, 0.42);
          gl_FragColor.a = 1.0 - wetRefl;
        }`);
  }, 'yt-road');
}

// ---------- Yol çizgisi boyası: aşınma, sararma, kir; gece far ışığında geri yansıma ----------
export function lineMaterial(mat) {
  return chain(mat, (s) => {
    worldVary(s);
    s.fragmentShader = s.fragmentShader
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec2 lp = vGW.xz; float lD = length(cameraPosition - vGW);
        // aşınma: geniş bölgelerde boya seyrelir, ince gürültüyle kırık kenarlar (yakında delik delik)
        float worn = smoothstep(0.42, 0.85, gf(lp * 0.11 + 7.0));
        float grain = gn(lp * 2.1) * 0.55 + gn(lp * 11.0) * 0.45;
        if (lD < 140.0 && grain < worn * 0.8 - 0.06) discard;
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.95, 0.91, 0.79), 0.75 * gn(lp * 0.27 + 3.0)); // sararma
        diffuseColor.rgb *= (0.8 + 0.2 * gn(lp * 17.0)) * mix(1.0, 0.72, worn * 0.7);          // kir, eskime
        diffuseColor.rgb *= mix(1.0, 0.55, uWet * 0.5);`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        // cam boncuklu boya: farın aydınlattığı çizgi sürücüye parlak döner
        if (uHeadPow > 0.01) {
          vec3 hp = vGW - uHeadPos; float hd = length(hp);
          float fw = dot(hp / max(hd, 0.01), uHeadDir);
          totalEmissiveRadiance += diffuseColor.rgb * uHeadPow * 0.55 * smoothstep(0.8, 0.95, fw) * (1.0 - smoothstep(12.0, 75.0, hd)) * (1.0 - smoothstep(4.0, 40.0, length(cameraPosition - uHeadPos)));
        }`);
  }, 'yt-line');
}

// ---------- Banket: kaldırımsız yol kenarında toprak + çakıl; dış kenar düzensiz (aRd.x: 0 yol kenarı → 1 dış) ----------
export function shoulderMaterial(mat) {
  return chain(mat, (s) => {
    worldVary(s);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aRd; varying float vAc;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAc = aRd.x;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vAc;')
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec2 bp = vGW.xz;
        float rag = 0.5 + 0.4 * gf(bp * 0.9) + 0.1 * gn(bp * 6.0);
        if (vAc > rag) discard;
        float gv = gn(bp * 9.0), gs = step(0.62, gh(floor(bp * 22.0)));
        vec3 dirt = mix(vec3(0.21, 0.175, 0.13), vec3(0.3, 0.27, 0.22), gf(bp * 0.35));
        vec3 grav = vec3(0.36, 0.35, 0.33) * (0.75 + 0.5 * gh(floor(bp * 22.0) + 1.0));
        diffuseColor.rgb = mix(dirt, grav, gs * (1.0 - vAc * 0.7)) * (0.85 + 0.3 * gv);
        // dış kenara doğru seyrek ot
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.1, 0.12, 0.04) * (0.8 + 0.4 * gv), smoothstep(0.35, 0.9, vAc) * smoothstep(0.45, 0.7, gn(bp * 1.7)) * 0.8);
        diffuseColor.rgb *= mix(1.0, 0.55, uWet * 0.8);`);
  }, 'yt-shoulder');
}

// ---------- Trafik ışığı camı: evre = uSig + örneğin kayması (instanceColor.r, roadnet.js signalShift). uSig trafiğin saatidir; araçlar aynı saatten signalState okur ----------
export function signalLensMaterial(kind) {
  const col = { R: 0xff2a1c, A: 0xffa21a, G: 0x26ff7a }[kind], gEnd = (SIGNAL.green / SIGNAL_T).toFixed(6), aEnd = ((SIGNAL.green + SIGNAL.amber) / SIGNAL_T).toFixed(6);
  const mat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: col, emissiveIntensity: 1, roughness: 0.25 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uSig = G.uSig;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uSig; varying float vSig;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vSig = uSig;
        #ifdef USE_INSTANCING_COLOR
          vSig += instanceColor.r;
        #endif`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSig;')
      .replace('#include <color_fragment>', '')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float sph = fract(vSig), on = ${kind === 'G' ? `1.0 - step(${gEnd}, sph)` : kind === 'A' ? `step(${gEnd}, sph) * (1.0 - step(${aEnd}, sph))` : `step(${aEnd}, sph)`};
        totalEmissiveRadiance *= mix(0.025, 7.0, on);`);
  };
  mat.customProgramCacheKey = () => 'yt-sig-' + kind;
  return mat;
}

// ---------- Kaldırım / arnavut kaldırımı ----------
export function paverMaterial(mat, key) {
  return chain(mat, (s) => {
    worldVary(s);
    for (const k of ['uPaveA', 'uPaveNRA', 'uPilot', 'uCity']) s.uniforms[k] = G[k];
    // kaldırım: aRd (world.js buildRoads) = (yol boyunca m, bordürden uzaklık m, 1, yol sınıfı); 0 ise eski dünya eksenli doku
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aRd; varying vec4 vRd;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRd = aRd;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vRd;');
    s.fragmentShader = s.fragmentShader
      .replace('void main() {', `${PILOT_PAVE}\n#define PAVE_ALL ${key === 'cob' ? 'true' : 'false'}
float pz = 0.0; vec3 pA, pN; float pR, pAO;\nvoid main() {`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        // pilot bölgesi: üst yüzeylerde fotoğraf tabanlı taş
        pz = (PAVE_ALL ? 1.0 - smoothstep(90.0, 160.0, length(cameraPosition - vGW)) : pilotIn(vGW.xz)) * step(0.5, vGN.y);
        if (pz > 0.0) { pilotPave(vGW.xz, pA, pN, pR, pAO); diffuseColor.rgb = mix(diffuseColor.rgb, pA * mix(1.0, pAO, 0.75), pz); }
        float pvD = length(cameraPosition - vGW);
        float sAl = step(0.5, vRd.z) * (1.0 - pz) * step(0.5, vGN.y); vec2 sTilt = vec2(0.0);
        if (sAl > 0.0) {
          // yola hizalı kilit parke: 20×10 cm, sıralar kaydırmalı; ana caddede 30 cm sarı hissedilebilir yüzey (bordürden ~0,8 m)
          float al = vRd.x, la = vRd.y, fw = max(fwidth(al), fwidth(la)) + 1e-4, det = 1.0 - smoothstep(0.015, 0.05, fw);
          float tac = step(vRd.w, 1.5) * step(abs(la - 0.8), 0.15);
          vec2 sz = tac > 0.5 ? vec2(0.3, 0.3) : vec2(0.2, 0.1);
          float lq = tac > 0.5 ? la - 0.65 : la, row = floor(lq / sz.y);
          float u = al / sz.x + (tac > 0.5 ? 0.0 : 0.5 * mod(row, 2.0));
          vec2 cell = vec2(floor(u), row), fm = vec2(fract(u) * sz.x, fract(lq / sz.y) * sz.y);
          float dj = min(min(fm.x, sz.x - fm.x), min(fm.y, sz.y - fm.y));
          float joint = (1.0 - smoothstep(0.004, 0.004 + fw * 1.5, dj)) * det;
          float h1 = gh(cell + 17.0 + tac * 40.0), h2 = gh(cell + 3.3);
          vec3 pc = vec3(0.53, 0.515, 0.49) * (0.84 + 0.28 * h1);
          pc = mix(pc, vec3(0.56, 0.4, 0.33) * (0.85 + 0.25 * h1), step(0.94, h2) * 0.7); // ara ara kiremit renkli taş
          pc *= 1.0 - 0.3 * step(0.985, gh(cell + 9.1)); // kırık / değişmiş taş
          if (tac > 0.5) {
            float rib = 1.0 - smoothstep(0.012, 0.02 + fw, abs(fract(fm.y / 0.075) - 0.5) * 0.075); // yürüme yönünde nervürler
            pc = vec3(0.66, 0.5, 0.1) * (0.82 + 0.22 * h1) * (1.0 - 0.25 * rib * det);
          }
          pc = mix(pc, vec3(0.5, 0.49, 0.47), 1.0 - det); // uzakta desen ortalamaya döner
          diffuseColor.rgb = pc * (1.0 - 0.55 * joint);
          // bina dibinde ve bordür yanında kir
          diffuseColor.rgb *= 1.0 - 0.2 * smoothstep(1.1, 1.64, la) * (0.6 + 0.4 * gn(vGW.xz * 0.8)) - 0.1 * (1.0 - smoothstep(0.0, 0.22, la));
          sTilt = (vec2(h1, h2) - 0.5) * 0.09 * det;
        }
        diffuseColor.rgb *= 0.74 + 0.42 * gf(vGW.xz * 0.16); diffuseColor.rgb *= 0.92 + 0.16 * gf(vGW.xz * 1.3);
        float gum = smoothstep(0.93, 0.96, gn(vGW.xz * 5.3)); diffuseColor.rgb *= 1.0 - 0.35 * gum * (1.0 - smoothstep(10.0, 40.0, pvD));
        diffuseColor.rgb *= mix(1.0, 0.55, uWet * 0.8);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, pR, pz); roughnessFactor = mix(roughnessFactor, 0.22, uWet * (0.5 + 0.5 * gf(vGW.xz * 0.4)));')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef USE_MAP
        { float k = (1.0 - smoothstep(12.0, 45.0, pvD)) * (1.0 - pz) * (1.0 - sAl); vec2 tx = vec2(1.0 / 512.0); float l0 = dot(texture2D(map, vMapUv).rgb, vec3(0.33)), lx = dot(texture2D(map, vMapUv + vec2(tx.x, 0.0)).rgb, vec3(0.33)), ly = dot(texture2D(map, vMapUv + vec2(0.0, tx.y)).rgb, vec3(0.33));
          if (vGN.y > 0.5) normal = normalize(normal + (viewMatrix * vec4((l0 - lx) * 1.6 * k, 0.0, (l0 - ly) * 1.6 * k, 0.0)).xyz); }
        #endif
        if (pz > 0.0) normal = normalize(mix(normal, (viewMatrix * vec4(pN, 0.0)).xyz, pz));
        if (sAl > 0.0) normal = normalize(normal + (viewMatrix * vec4(sTilt.x, 0.0, sTilt.y, 0.0)).xyz); // taş başına hafif eğiklik`);
  }, 'yt-paver-' + key);
}

// ---------- Arazi ----------
export function terrainMaterial(mat) {
  return chain(mat, (s) => {
    worldVary(s);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aPave; varying float vPave;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPave = aPave;');
    for (const k of ['uPaveA', 'uPaveNRA', 'uPilot', 'uCity']) s.uniforms[k] = G[k];
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vPave;')
      .replace('void main() {', `${PILOT_PAVE}\nfloat pz = 0.0; vec3 pA, pN; float pR, pAO;\nvoid main() {`);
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
        // Dik eğimlerde doğal kireçtaşı / toprak yamaç geçişi (düz yeşil halı hissini kırar)
        float slope = 1.0 - smoothstep(0.74, 0.91, vGN.y);
        if (slope > 0.01) {
          vec3 rock = mix(vec3(0.22, 0.20, 0.17), vec3(0.35, 0.31, 0.26), gf(tp * 0.28 + vGW.y * 0.4)) * (0.75 + 0.45 * n2);
          diffuseColor.rgb = mix(diffuseColor.rgb, rock, slope * 0.85);
        }
        // meydan taşı / otopark asfaltı
        float pv = smoothstep(0.70, 0.82, vPave), yd = smoothstep(0.22, 0.34, vPave) * (1.0 - pv), pk = 1.0 - smoothstep(30.0, 110.0, tD);
        if (pv > 0.01) {
          vec2 sb = vec2(tp.x / 0.8 + 0.5 * mod(floor(tp.y / 0.4), 2.0), tp.y / 0.4), sf = abs(fract(sb) - 0.5); float jt = max(smoothstep(0.478, 0.497, sf.x), smoothstep(0.455, 0.493, sf.y));
          vec3 st = vec3(0.335, 0.315, 0.285) * (0.78 + 0.44 * gh(floor(sb)) * pk + 0.22 * (1.0 - pk)) * (0.82 + 0.36 * n1) * (0.9 + 0.2 * n3);
          vec2 bd = abs(fract(tp / 9.6) - 0.5); st *= mix(1.0, 0.62, step(0.458, max(bd.x, bd.y)));
          diffuseColor.rgb = mix(diffuseColor.rgb, st * (1.0 - 0.5 * jt * pk), pv);
          // pilot bölgesi: fotoğraf tabanlı taş
          // şehir geneli: yakında fotoğraf tabanlı taş, uzakta prosedürel taşa yumuşak geçiş (uzak tekrar görünmesin)
          pz = max(pilotIn(tp), uCity * (1.0 - smoothstep(140.0, 260.0, tD))) * pv;
          if (pz > 0.0) { pilotPave(tp, pA, pN, pR, pAO); diffuseColor.rgb = mix(diffuseColor.rgb, pA * mix(1.0, pAO, 0.75), pz); }
        }
        if (yd > 0.01) {
          vec3 as = vec3(0.135, 0.135, 0.138) * (0.75 + 0.5 * n1) * (0.85 + 0.3 * n3);
          diffuseColor.rgb = mix(diffuseColor.rgb, as, yd);
        }
        green *= 1.0 - max(pv, yd);
        diffuseColor.rgb *= mix(1.0, 0.6, uWet * 0.8);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, pR, pz); roughnessFactor = mix(roughnessFactor, 0.35, uWet * 0.6 * (1.0 - green));')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float k = 1.0 - smoothstep(15.0, 70.0, tD) * (1.0 - pz); float e = 0.12; float a = gn(tp * 3.0), b = gn((tp + vec2(e, 0)) * 3.0), c = gn((tp + vec2(0, e)) * 3.0); normal = normalize(normal + (viewMatrix * vec4((a - b) * 0.9 * k * (1.0 - pz), 0.0, (a - c) * 0.9 * k * (1.0 - pz), 0.0)).xyz); }
        if (pz > 0.0) normal = normalize(mix(normal, (viewMatrix * vec4(pN, 0.0)).xyz, pz));`);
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
  uniform sampler2DArray uPilotWallA, uPilotWallN; uniform vec4 uPilot; uniform float uCity;
  float pilotInF(vec2 p) { return step(uPilot.x, p.x) * step(p.x, uPilot.z) * step(uPilot.y, p.y) * step(p.y, uPilot.w); }
  // vF bina başına sabittir: enterpolasyon hatası hash'lerde büyüyüp piksel piksel farklı stil seçtiriyordu (karıncalanma)
  varying vec2 vFuv; flat varying vec4 vF; varying vec3 vGW; varying vec3 vGN;
  uniform float uNight, uWet, uTime; uniform sampler2DArray uWallA, uWallN; uniform vec3 uSunW; uniform vec3 uSunC;
  ${NOISE}
  float fRough, fMetal; vec3 fEmis; vec3 fNrm; float fAo;
  vec3 hue(float h) { return clamp(abs(fract(h + vec3(0.0, 0.667, 0.333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }
  float box2(vec2 p, vec2 lo, vec2 hi, vec2 fw) { vec2 a = smoothstep(lo - fw, lo + fw, p) * (1.0 - smoothstep(hi - fw, hi + fw, p)); return a.x * a.y; }
  // Yüksek frekanslı şerit/çizgi desenini piksel büyüklüğüne göre ortalamasına eritir (moiré önleme)
  float stripAA(float coord, float freq, float thresh, float avg) {
    float fw = fwidth(coord * freq);
    float fade = 1.0 - smoothstep(0.25, 0.75, fw);
    float f = fract(coord * freq);
    float edge = clamp(fw * 0.7, 0.01, 0.25);
    float v = smoothstep(thresh - edge, thresh + edge, f) * (1.0 - smoothstep(1.0 - edge, 1.0, f));
    return mix(avg, v, fade);
  }

  // Pencerenin arkasındaki oda: p pencere düzleminde metre (oda köşesine göre), d içeri bakış yönü (z<0 içeri)
  vec3 room(vec2 p, vec3 d, vec2 sz, float depth, vec2 id, float kind, float lit, float detK, out float lamp) {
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
        float door = box2(q, vec2(0.66, 0.0), vec2(0.86, 0.74), vec2(0.015)) * step(0.5, r1); col = mix(col, vec3(0.28, 0.19, 0.12), door);
        float art = box2(q, vec2(0.16 + 0.1 * r2, 0.46), vec2(0.4 + 0.14 * r2, 0.74), vec2(0.015)); col = mix(col, hue(r3) * 0.5 + 0.12, art);
        float sofa = box2(q, vec2(0.08, 0.0), vec2(0.58, 0.27 + 0.05 * r1), vec2(0.015)); col = mix(col, hue(r2 + 0.3) * 0.3 + 0.12, sofa);
        float shelf = box2(q, vec2(0.62, 0.05), vec2(0.96, 0.82), vec2(0.015)) * step(r1, 0.5);
        vec3 books = mix(vec3(0.32, 0.27, 0.22), hue(gh(floor(q * vec2(40.0, 9.0)) + id)) * 0.42 + 0.1, detK);
        col = mix(col, mix(vec3(0.25, 0.17, 0.11), books, mix(0.7, step(0.18, fract(q.y * 9.0)), detK)), shelf);
      } else { // dükkân: raf ve ürün
        float row = fract(q.y * 5.0); float nx = 16.0 + 26.0 * gh(vec2(floor(q.y * 5.0), id.x)); vec2 c = floor(vec2(q.x * nx, q.y * 5.0)); float grp = gh(vec2(floor(q.x * 5.0), c.y) + id);
        vec3 goods = mix(vec3(0.44, 0.40, 0.35), hue(grp), 0.17) * mix(0.47, 0.22 + 0.5 * gh(c + id + 4.0), detK);
        float prodM = mix(0.45, step(0.14, row) * step(row, 0.5 + 0.4 * gh(c + 2.2)) * step(0.12, fract(q.x * nx)), detK) * step(0.12, q.y) * step(q.y, 0.86);
        col = mix(vec3(0.30, 0.27, 0.24), goods, prodM);
      }
    } else if (t == ty) {
      if (d.y > 0.0) { col = vec3(0.72); vec2 c = vec2(h.x / sz.x - 0.5, zz - 0.45); float l = 1.0 - smoothstep(0.07, 0.11, length(c * vec2(1.0, 1.3))); if (kind > 0.5) { vec2 g = abs(fract(vec2(h.x * 0.8, zz * 3.0)) - 0.5); l = mix(0.22, step(g.x, 0.32) * step(g.y, 0.18), detK); } lamp = l; }
      else { col = mix(vec3(0.30, 0.20, 0.12), vec3(0.42, 0.40, 0.37), step(0.5, kind)); col *= 0.75 + 0.25 * mix(0.85, step(0.06, fract(h.x * 5.0 + floor(zz * 6.0) * 0.4)), detK); float rug = box2(vec2(h.x / sz.x, zz), vec2(0.2, 0.25), vec2(0.8, 0.8), vec2(0.015)) * step(0.4, r2) * (1.0 - step(0.5, kind)); col = mix(col, hue(r1 + 0.1) * 0.3 + 0.1, rug); }
    } else { col = wall * 0.85; float ws = h.y / sz.y; if (kind > 0.5) { vec2 c = floor(vec2(zz * 14.0, ws * 5.0)); c.x = floor(zz * 30.0); vec3 shv = mix(vec3(0.40, 0.37, 0.33), hue(gh(vec2(floor(c.x / 6.0), c.y) + id + 3.0)), 0.22) * mix(0.47, 0.25 + 0.45 * gh(c + 1.0), detK); col = mix(col, shv, mix(0.55, step(0.2, fract(ws * 5.0)), detK) * step(ws, 0.8)); } }
    float ao = (1.0 - 0.45 * zz) * mix(0.75, 1.0, smoothstep(0.0, 0.25, h.y / sz.y));
    return col * ao;
  }
`;

// Stiller:
// 0: Tarihi kâgir / Beyoğlu apartmanı | 1: Klasik 80-90'lar apartman | 2: Gökdelen / cam plaza (3 alt-tip)
// 3: Tarihi taş anıt / han           | 4: Sanayi / depo / AVM        | 5: Cumbalı ahşap Osmanlı evi
// 6: 70'ler betonarme / mozaik apt.  | 7: Modern rezidans / mantolama| 8: Gecekondu / müstakil küçük ev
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
  vec2 rawFw = fwidth(vFuv);
  float maxFw = max(rawFw.x, rawFw.y);
  // Ekran pikseli başına düşen hücre yoğunluğuna göre kademeli anti-aliasing (gökdelen ve uzak bina karıncalanmasını önler)
  float cellAA = 1.0 - smoothstep(0.16, 0.50, maxFw);
  float detAA = 1.0 - smoothstep(0.04, 0.18, maxFw);
  vec2 fw = clamp(rawFw * 0.85, vec2(0.002), vec2(0.32));
  vec2 wm = vec2(vFuv.x * bw, vGW.y); // duvarda metre
  float lod = smoothstep(75.0, 220.0, cd), nearK = (1.0 - smoothstep(40.0, 100.0, cd)) * detAA;
  float bh = gh(vec2(seed * 91.7, 3.1)), bh2 = gh(vec2(seed * 37.3, 8.2)), bh3 = gh(vec2(seed * 53.9, 1.4));
  // pilot bölgesi: dükkân kararı JS'teki 3D tabelalarla birebir aynı olsun diye tam sayı formülü (world.js pilotBh3)
  float seedI = floor(seed * 256.0);
  bool pilotW = uCity > 0.5 || pilotInF(vGW.xz) > 0.5; // şehir geneli ya da Ortaköy pilotu
  if (pilotW) bh3 = fract((seedI * 7.0 + 0.5) / 13.0);

  // ---- duvar malzemesi (wall-albedo katmanları: 0..2 tuğla, 3..5 sıva, 6..7 beton) ----
  float layer = 4.0;
  if (style < 0.5) layer = bh < 0.18 ? 1.0 : bh < 0.30 ? 2.0 : bh < 0.55 ? 3.0 : bh < 0.8 ? 4.0 : 5.0;
  else if (style < 1.5) layer = bh < 0.42 ? 4.0 : bh < 0.82 ? 5.0 : 3.0;
  else if (style < 2.5) layer = 6.0;
  else if (style < 3.5) layer = 7.0;
  else if (style < 4.5) layer = 6.0;
  else if (style < 5.5) layer = 5.0; // ahşap ev: ince taban + prosedürel yalı baskısı
  else if (style < 6.5) layer = bh < 0.55 ? 6.0 : 3.0; // 70'ler mozaik/betonarme
  else if (style < 7.5) layer = 5.0; // modern mantolama (temiz düz)
  else layer = bh < 0.35 ? 0.0 : bh < 0.68 ? 3.0 : 4.0; // gecekondu: tuğla veya kaba sıva

  float ts = layer < 2.5 ? 1.8 : 2.2; if (layer > 6.5) ts = 2.7;
  vec3 wa = texture(uWallA, vec3(wm / ts, layer)).rgb;
  vec4 wn = texture(uWallN, vec3(wm / ts, layer));
  float wl = dot(wa, vec3(0.33));
  vec3 tint = diffuseColor.rgb;
  vec3 wallC = (layer < 1.5 ? mix(wa * 1.22, wa * tint * 1.55, 0.35) : tint * mix(1.0, wl / 0.42, style > 6.5 && style < 7.5 ? 0.45 : 0.85));
  fNrm = vec3(wn.xy * 2.0 - 1.0, 1.0) * vec3(0.9, 0.9, 1.0);
  fRough = clamp(wn.z * 0.35 + 0.62, 0.0, 1.0);

  // ---- gerçekçi grafik pilotu: fotoğraf tabanlı cephe malzemesi (Poly Haven, CC0) ----
  // eski katman → pilot katmanı: tuğla → tuğla, kaba sıva → eski sıva, sıva → boyalı sıva, beton → beton, taş → kesme taş
  if (pilotW) {
    float pl = layer < 2.5 ? 4.0 : layer < 3.5 ? 1.0 : layer < 5.5 ? 0.0 : layer < 6.5 ? 3.0 : 2.0;
    if (style < 0.5 && bh > 0.86) pl = 2.0; // tarihi kâgir binaların bir kısmı çıplak kesme taş
    float pts = pl < 0.5 ? 2.0 : pl < 1.5 ? 1.0 : pl < 2.5 ? 2.0 : pl < 3.5 ? 2.71 : 2.0;
    vec3 uvw = vec3(wm / pts, pl);
    vec3 pa = texture(uPilotWallA, uvw).rgb;
    vec4 pn = texture(uPilotWallN, uvw);
    vec3 pavg = textureLod(uPilotWallA, vec3(0.5, 0.5, pl), 12.0).rgb; // malzemenin ortalama rengi (en küçük mip)
    float plum = dot(pa, vec3(0.333)) / max(0.02, dot(pavg, vec3(0.333)));
    // sıva: binanın kendi rengi × fotoğrafın yüzey deseni; taş/beton/tuğla: fotoğrafın rengi, binaya doğru hafif
    // modern mantolama (stil 7) temiz kalsın: sıva deseni yarı şiddette
    wallC = pl < 1.5 ? tint * mix(1.0, plum, style > 6.5 && style < 7.5 ? 0.5 : 0.95) : mix(pa, tint * plum, 0.18);
    wallC *= mix(1.0, pn.w, 0.85); // AO: derz ve oyuklar
    fNrm = vec3(pn.xy * 2.0 - 1.0, 1.0);
    fRough = pn.z;
  }

  // ---- yıpranma ----
  float rise = vFuv.y * 3.1;
  float mott = gf(wm * 0.22 + seed * 70.0), fine = mix(0.5, gf(wm * 1.9), detAA);
  float ageK = (style > 6.5 && style < 7.5) ? 0.35 : (style > 7.5 ? 1.35 : 1.0);
  wallC *= mix(1.0, 0.80 + 0.34 * mott, ageK);
  wallC *= mix(1.0, 0.93 + 0.14 * fine, ageK);
  float streakX = gn(vec2(wm.x * 2.6 + seed * 31.0, floor(vFuv.y) * 0.3)) * gn(vec2(wm.x * 9.0, wm.y * 0.35));
  float underSill = (1.0 - fr.y) * smoothstep(0.35, 0.75, streakX) * (1.0 - gr) * detAA;
  wallC *= 1.0 - 0.40 * underSill * (0.4 + 0.6 * bh2) * ageK;
  float top = nfl - vFuv.y; wallC *= 1.0 - 0.28 * smoothstep(1.0, 0.0, top) * smoothstep(0.3, 0.7, gn(vec2(wm.x * 1.7, wm.y * 0.2))) * ageK;
  float splash = smoothstep(1.3, 0.0, rise) * (0.35 + 0.65 * gf(vec2(wm.x * 1.1, 2.0))); wallC = mix(wallC, wallC * vec3(0.50, 0.47, 0.43), splash * 0.70 * ageK);
  float peel = smoothstep(0.64, 0.70, gf(wm * 0.55 + seed * 17.0)) * step(0.55, bh3) * step(style, 1.5) * nearK; wallC = mix(wallC, vec3(0.42, 0.40, 0.37) * (0.7 + 0.5 * fine), peel * 0.6);
  float cr = abs(gn(wm * 0.7 + vec2(gn(wm * 2.0), gn(wm * 2.0 + 4.0)) * 0.8 + seed * 9.0) - 0.5); wallC *= 1.0 - 0.32 * (1.0 - smoothstep(0.0, 0.014, cr)) * step(0.4, bh2) * nearK * ageK;

  // pilot: bina dibinde ortam gölgelemesi (zemin ve kaldırımla birleşim çizgisi; dolaylı ışığı keser) ve hafif dip kiri
  if (pilotW) {
    float hb = max(rise, 0.0);
    fAo = mix(0.42, 1.0, smoothstep(0.0, 1.9, hb));
    wallC *= mix(0.80, 1.0, smoothstep(0.0, 0.8, hb));
  }

  // ---- stile özel cephe mimari detayları ----
  // kat silmesi (tarihi kâgir ve taş yapılar)
  if (style < 0.5 || (style > 2.5 && style < 3.5)) {
    float ledge = smoothstep(0.945 - fw.y, 0.955 + fw.y, fr.y) * (1.0 - found) * cellAA;
    wallC *= 1.0 + 0.14 * ledge;
    wallC *= 1.0 - 0.28 * smoothstep(0.90, 0.945, fr.y) * (1.0 - ledge) * cellAA;
  }
  // taş blok derzi (style 3); pilot bölgesinde fotoğraftaki gerçek bloklar var
  if (style > 2.5 && style < 3.5 && !pilotW) {
    vec2 bk = vec2(wm.x / 0.9 + 0.5 * mod(floor(wm.y / 0.45), 2.0), wm.y / 0.45);
    vec2 bf = abs(fract(bk) - 0.5);
    float jt = smoothstep(0.46, 0.49, max(bf.x, bf.y));
    wallC *= mix(1.0, (0.86 + 0.28 * gh(floor(bk))) * (1.0 - 0.45 * jt), nearK);
  }
  // oluklu metal / sanayi (style 4) — anti-aliased
  if (style > 3.5 && style < 4.5) {
    float rib = stripAA(wm.x, 4.0, 0.08, 0.92);
    wallC *= 0.90 + 0.10 * rib;
    float ribN = (fract(wm.x * 4.0) < 0.5 ? 0.35 : -0.35) * (1.0 - smoothstep(0.2, 0.6, fwidth(wm.x * 4.0))) * nearK;
    fNrm.x += ribN; fRough = 0.58;
  }
  // cumbalı ahşap ev (style 5): yatay yalı baskısı tahtalar + zemin taş kaide + cumba altı gölge + köşe ahşap pervaz
  if (style > 4.5 && style < 5.5) {
    if (gr > 0.5 || found > 0.5) {
      vec3 stoneC = mix(vec3(0.48, 0.45, 0.40), wallC * 0.65, 0.35);
      wallC = stoneC * (0.88 + 0.22 * mott);
    } else {
      float plank = stripAA(wm.y, 4.5, 0.14, 0.86);
      wallC *= 0.87 + 0.15 * plank;
      // 1. katta cumba altı destek gölgesi
      float cumbaShd = (1.0 - smoothstep(0.0, 0.16, fr.y)) * step(cell.y, 1.5) * cellAA;
      wallC *= 1.0 - 0.34 * cumbaShd;
      // dikey ahşap köşe / çerçeve çıtası
      float trimV = (1.0 - smoothstep(0.04, 0.06 + fw.x, min(fr.x, 1.0 - fr.x))) * cellAA;
      vec3 trimCol = mix(vec3(0.84, 0.80, 0.72), vec3(0.24, 0.16, 0.10), step(0.55, bh2));
      wallC = mix(wallC, trimCol, trimV * 0.65);
    }
    fRough = 0.78;
  }
  // 70'ler betonarme / mozaik apartman (style 6): belirgin yatay döşeme / parapet bantları
  if (style > 5.5 && style < 6.5) {
    float band = (1.0 - smoothstep(0.22, 0.26 + fw.y, fr.y)) * (1.0 - gr) * (1.0 - found) * cellAA;
    vec3 bandCol = mix(wallC * 0.78, vec3(0.52, 0.50, 0.47), 0.35);
    wallC = mix(wallC, bandCol, band * 0.75);
    float slab = smoothstep(0.92 - fw.y, 0.94 + fw.y, fr.y) * (1.0 - found) * cellAA;
    wallC *= 1.0 - 0.22 * slab;
  }
  // modern rezidans / mantolama (style 7): iki tonlu çağdaş cephe panelleri (dikey antrasit veya sıcak ahşap/kompozit vurgu)
  if (style > 6.5 && style < 7.5) {
    float accCol = step(0.5, mod(cell.x + floor(seed * 3.0), 3.0) < 0.5 ? 1.0 : 0.0);
    vec3 accent = bh2 < 0.45 ? vec3(0.18, 0.20, 0.23) : bh2 < 0.78 ? vec3(0.46, 0.30, 0.18) : vec3(0.32, 0.36, 0.39);
    float horiz = step(0.5, bh) * smoothstep(0.78 - fw.y, 0.80 + fw.y, fr.y) * (1.0 - gr);
    wallC = mix(wallC, accent, max(accCol * (1.0 - gr), horiz) * 0.82);
    // zemin kat koyu taş / alüminyum kaplama
    if (gr > 0.5) wallC = mix(wallC, vec3(0.20, 0.21, 0.23), 0.75);
    fRough = 0.66;
  }
  // gecekondu / müstakil (style 8): yarı sıvalı veya alt/üst farklı ton
  if (style > 7.5) {
    if (cell.y >= 1.5 && bh2 > 0.45) {
      vec3 rawBrick = vec3(0.58, 0.31, 0.22) * (0.85 + 0.3 * mott);
      wallC = mix(wallC, rawBrick, 0.75);
    }
    fRough = 0.92;
  }
  wallC *= mix(1.0, 0.68, uWet * 0.7);

  // ---- açıklık düzeni ----
  vec2 lo = vec2(2.0), hi = vec2(-1.0); float kind = 0.0, dep = 0.17, frameW = 0.05; bool door = false, shop = false, curtainwall = false;
  float cid = gh(vec2(cell.x * 1.0, seed * 61.0));
  if (pilotW) cid = fract((cell.x * 5.0 + seedI * 3.0 + 0.5) / 13.0); // world.js pilotCid ile aynı
  float cwVariant = bh < 0.36 ? 0.0 : bh < 0.70 ? 1.0 : 2.0; // gökdelen alt tipi: 0 bantlı, 1 dikey kolonlu, 2 bronz/kafes
  bool mechFloor = (style > 1.5 && style < 2.5) && cell.y > 4.5 && mod(cell.y, 10.0) > 8.5;
  if (found > 0.5) {}
  else if (style < 0.5) {
    if (gr > 0.5) { if (bh3 < 0.56) { shop = true; lo = vec2(0.05, 0.06); hi = vec2(0.95, 0.70); dep = 0.32; } else if (cid < 0.22) { door = true; lo = vec2(0.28, 0.0); hi = vec2(0.72, 0.78); dep = 0.3; } else { lo = vec2(0.27, 0.24); hi = vec2(0.73, 0.76); } }
    else { float ww = 0.18 + 0.06 * bh2; lo = vec2(0.5 - ww, 0.16); hi = vec2(0.5 + ww, 0.80); frameW = 0.045; }
  } else if (style < 1.5) {
    float ph = mod(cell.x + floor(seed * 4.0), 4.0);
    if (gr > 0.5) { if (bh3 < 0.48) { shop = true; lo = vec2(0.04, 0.05); hi = vec2(0.96, 0.72); dep = 0.4; } else if (cid < 0.2) { door = true; lo = vec2(0.22, 0.0); hi = vec2(0.78, 0.76); dep = 0.45; } else { lo = vec2(0.2, 0.3); hi = vec2(0.8, 0.74); } }
    else if (ph < 1.5 && ph > 0.5) { lo = vec2(0.10, 0.03); hi = vec2(0.90, 0.76); dep = 0.2; }
    else if (cid < 0.16) { lo = vec2(0.36, 0.48); hi = vec2(0.64, 0.74); }
    else { lo = vec2(0.17, 0.30); hi = vec2(0.83, 0.76); }
  } else if (style < 2.5) {
    curtainwall = true; dep = 0.08;
    if (gr > 0.5) { shop = true; lo = vec2(0.04, 0.02); hi = vec2(0.96, 0.92); frameW = 0.04; }
    else if (mechFloor) { lo = vec2(0.08, 0.16); hi = vec2(0.92, 0.84); frameW = 0.03; }
    else if (cwVariant < 0.5) { lo = vec2(0.02, 0.26); hi = vec2(0.98, 0.90); frameW = 0.03; } // yatay spandrel bantlı
    else if (cwVariant < 1.5) { lo = vec2(0.13, 0.08); hi = vec2(0.87, 0.94); frameW = 0.035; } // dikey kolonlu kule
    else { lo = vec2(0.05, 0.16); hi = vec2(0.95, 0.94); frameW = 0.03; } // tam kafes bronz/füme
  } else if (style < 3.5) { lo = vec2(0.33, 0.14); hi = vec2(0.67, 0.80); dep = 0.42; }
  else if (style < 4.5) { if (gr > 0.5) { if (cid < 0.35) { door = true; lo = vec2(0.1, 0.0); hi = vec2(0.9, 0.82); dep = 0.15; } } else if (mod(cell.y, 2.0) > 0.5) { lo = vec2(0.06, 0.52); hi = vec2(0.94, 0.80); dep = 0.1; } }
  else if (style < 5.5) {
    // cumbalı ahşap ev: dar, yüksek geleneksel pencereler
    if (gr > 0.5) { if (cid < 0.28) { door = true; lo = vec2(0.28, 0.0); hi = vec2(0.72, 0.78); dep = 0.26; } else if (bh3 < 0.30) { shop = true; lo = vec2(0.08, 0.08); hi = vec2(0.92, 0.72); dep = 0.28; } else { lo = vec2(0.28, 0.28); hi = vec2(0.72, 0.76); dep = 0.22; } }
    else { lo = vec2(0.24, 0.14); hi = vec2(0.76, 0.84); dep = 0.14; frameW = 0.045; }
  } else if (style < 6.5) {
    // 70'ler betonarme: geniş yatay şerit pencereler + balkon kapısı
    float ph = mod(cell.x + floor(seed * 4.0), 4.0);
    if (gr > 0.5) { if (bh3 < 0.52) { shop = true; lo = vec2(0.04, 0.05); hi = vec2(0.96, 0.72); dep = 0.38; } else if (cid < 0.22) { door = true; lo = vec2(0.24, 0.0); hi = vec2(0.76, 0.76); dep = 0.38; } else { lo = vec2(0.12, 0.34); hi = vec2(0.88, 0.76); } }
    else if (ph < 1.5 && ph > 0.5) { lo = vec2(0.08, 0.04); hi = vec2(0.92, 0.78); dep = 0.22; }
    else { lo = vec2(0.06, 0.32); hi = vec2(0.94, 0.76); dep = 0.18; frameW = 0.04; }
  } else if (style < 7.5) {
    // modern rezidans: büyük Fransız camlar
    if (gr > 0.5) { if (bh3 < 0.60) { shop = true; lo = vec2(0.04, 0.04); hi = vec2(0.96, 0.82); dep = 0.35; } else { door = true; lo = vec2(0.20, 0.0); hi = vec2(0.80, 0.84); dep = 0.35; } }
    else { lo = vec2(0.12, 0.10); hi = vec2(0.88, 0.82); dep = 0.15; frameW = 0.035; }
  } else {
    // gecekondu / müstakil: daha küçük, düzensiz pencereler
    if (gr > 0.5 && cid < 0.26) { door = true; lo = vec2(0.30, 0.0); hi = vec2(0.70, 0.74); dep = 0.20; }
    else if (cid > 0.18) { float sx = (cid - 0.5) * 0.10; lo = vec2(0.26 + sx, 0.32); hi = vec2(0.74 + sx, 0.72); dep = 0.15; }
  }

  vec2 cm = vec2(bw, fh);
  vec2 pm = fr * cm;                                   // bölme içinde metre
  float hasOpen = hi.x > lo.x ? 1.0 : 0.0;
  float openFrac = hasOpen * clamp((hi.x - lo.x) * (hi.y - lo.y), 0.0, 1.0);
  float inW = hasOpen > 0.5 ? mix(openFrac, box2(fr, lo, hi, fw), cellAA) : 0.0;
  if (style > 2.5 && style < 3.5 && inW > 0.0 && cellAA > 0.05) { vec2 ac = vec2(0.5, 0.80 - 0.17 * bw / fh); float r = (hi.x - lo.x) * 0.5; vec2 q = (fr - ac) * cm; if (fr.y > ac.y) inW *= mix(1.0, 1.0 - smoothstep(r * bw - fw.x * bw, r * bw + fw.x * bw, length(q)), cellAA); }
  vec3 outC = wallC;
  // pervaz / denizlik
  if (hi.x > lo.x && !curtainwall && style < 3.5 && !shop && cellAA > 0.05) {
    vec2 m = vec2(0.10) / cm; float trim = box2(fr, lo - m, hi + m, fw) * (1.0 - inW) * cellAA;
    vec3 tc = style < 0.5 ? mix(wallC * 1.22, vec3(0.62, 0.59, 0.53), 0.5) : mix(wallC, vec3(0.66, 0.65, 0.62), 0.45);
    outC = mix(outC, tc * (0.85 + 0.2 * fine), trim * (style < 0.5 ? 0.9 : 0.35));
    float sill = box2(fr, vec2(lo.x - 0.16 / bw, lo.y - 0.13 / fh), vec2(hi.x + 0.16 / bw, lo.y), fw) * (1.0 - step(0.5, door ? 1.0 : 0.0)) * cellAA; outC = mix(outC, vec3(0.58, 0.56, 0.52) * (0.8 + 0.3 * fine), sill * 0.85);
    float shd = box2(fr, vec2(lo.x - 0.05, lo.y - 0.34 / fh), vec2(hi.x + 0.05, lo.y - 0.13 / fh), fw * 3.0) * cellAA; outC *= 1.0 - 0.28 * shd;
  }
  // ahşap ev pencere sövesi (style 5)
  if (hi.x > lo.x && style > 4.5 && style < 5.5 && !shop && !door && cellAA > 0.05) {
    vec2 m = vec2(0.08) / cm; float trim = box2(fr, lo - m, hi + m, fw) * (1.0 - inW) * cellAA;
    vec3 tc = mix(vec3(0.85, 0.82, 0.74), vec3(0.28, 0.18, 0.11), step(0.5, bh2));
    outC = mix(outC, tc, trim * 0.85);
  }
  // dükkân tabelası (daha gerçekçi İstanbul esnaf renkleri + anti-aliased harfler)
  if (shop && !curtainwall && cellAA > 0.05) {
    float band = box2(fr, vec2(0.02, 0.73), vec2(0.98, 0.93), fw) * cellAA;
    vec2 sid = vec2(floor(cell.x * 0.5 + seed * 7.0), seed * 44.0); float sh = gh(sid);
    vec3 sc = sh < 0.20 ? vec3(0.07, 0.08, 0.10) : sh < 0.38 ? vec3(0.42, 0.09, 0.08) : sh < 0.54 ? vec3(0.09, 0.17, 0.30) : sh < 0.68 ? vec3(0.09, 0.24, 0.16) : sh < 0.82 ? vec3(0.76, 0.73, 0.66) : vec3(0.58, 0.38, 0.10);
    vec2 tq = vec2(fract(vFuv.x * 0.5) * 2.0 * bw, (fr.y - 0.73) / 0.20); float lx = tq.x * 4.2; float gl = gh(vec2(floor(lx), sid.x * 3.0)); vec2 lf = vec2(fract(lx), tq.y);
    float textAA = (1.0 - smoothstep(0.18, 0.55, fwidth(lx))) * (1.0 - lod);
    float ink = step(0.22, lf.x) * step(lf.x, 0.78) * step(0.28, lf.y) * step(lf.y, 0.72) * step(0.7, lx) * step(lx, 3.0 + 5.0 * sh) * (1.0 - step(0.42, lf.x) * step(lf.x, 0.6) * step(0.4 + 0.2 * gl, lf.y) * step(lf.y, 0.6 + 0.12 * gl)) * step(0.12, gl);
    vec3 ic = sh >= 0.68 && sh < 0.82 ? vec3(0.15, 0.13, 0.12) : vec3(0.92, 0.89, 0.82);
    vec3 sgn2 = mix(sc, ic, ink * textAA); outC = mix(outC, sgn2, band);
    float on = step(0.28, gh(sid + 9.0)) * uNight; fEmis += band * mix(sc * 0.32, ic * 2.2, ink * textAA) * on;
    float aw = box2(fr, vec2(0.02, 0.665), vec2(0.98, 0.74), fw) * step(0.58, gh(sid + 11.0)) * cellAA;
    float awStrip = stripAA(vFuv.x, 5.0, 0.5, 0.5);
    vec3 ac2 = mix(sc * 1.15, vec3(0.84, 0.81, 0.75), awStrip); outC = mix(outC, ac2, aw);
  }
  diffuseColor.rgb = outC;

  // ---- derinlik: girinti yan yüzü + doğrama + cam + oda ----
  if (inW > 0.001) {
    vec2 off = Vt.xy / Vt.z * dep;                       // düzlemin dep kadar içine ışın
    vec2 ip = pm - off; vec2 a = lo * cm, b = hi * cm;
    float pk = (1.0 - smoothstep(65.0, 130.0, cd)) * cellAA;
    vec2 ipu = mix(pm, ip, pk);
    vec3 col; float gl = 0.0; vec3 em = vec3(0.0); float ro = 0.8;
    bool side = cellAA > 0.2 && (any(lessThan(ipu, a)) || any(greaterThan(ipu, b)));
    if (side) {
      float s = ipu.y > b.y ? 0.34 : ipu.y < a.y ? 0.95 : 0.58; col = mix(wallC, vec3(0.5), 0.15) * s; fRough = 0.85;
    } else {
      vec2 q = clamp((ipu - a) / max(b - a, vec2(0.05)), vec2(0.0), vec2(1.0)); vec2 sz = max(b - a, vec2(0.1)); vec2 fq = fw * cm / sz;
      float mull = 0.0; float nV = curtainwall ? (cwVariant < 0.5 ? 2.0 : 3.0) : shop ? max(1.0, floor(bw / 1.5)) : door ? 2.0 : (style > 5.5 && style < 6.5) ? 3.0 : sz.x > 1.5 ? 3.0 : 2.0;
      float ex = frameW / sz.x, ey = frameW / sz.y;
      mull = 1.0 - box2(q, vec2(ex, ey), vec2(1.0 - ex, 1.0 - ey), fq);
      float vx = abs(fract(q.x * nV + 0.5) - 0.5) / nV;
      float mullV = (1.0 - smoothstep(ex * 0.45, ex * 0.45 + fq.x * 1.5, vx)) * step(1.5, nV);
      mull = max(mull, mullV * detAA);
      if ((style < 0.5 || (style > 4.5 && style < 5.5)) && !shop && !door) mull = max(mull, (1.0 - smoothstep(0.018, 0.018 + fq.y * 1.5, abs(q.y - 0.65))) * detAA);
      // uzaklaştıkça ince doğrama/cam karışımını ortalama orana erit (karıncalanma yok)
      float avgMull = clamp(2.0 * (ex + ey) + ex * max(0.0, nV - 1.0) * 0.5, 0.08, 0.35);
      mull = mix(avgMull, mull, cellAA);
      vec3 fc = (style < 0.5 || (style > 4.5 && style < 5.5)) ? (bh2 < 0.55 ? vec3(0.68, 0.64, 0.56) : vec3(0.22, 0.14, 0.08))
        : curtainwall ? (cwVariant > 1.5 ? vec3(0.24, 0.19, 0.14) : cwVariant > 0.5 ? vec3(0.62, 0.64, 0.66) : vec3(0.11, 0.13, 0.15))
        : (style > 6.5 && style < 7.5) ? vec3(0.10, 0.11, 0.13)
        : (style > 5.5 && style < 6.5) ? (bh2 < 0.5 ? vec3(0.26, 0.18, 0.12) : vec3(0.55, 0.55, 0.53))
        : bh2 < 0.65 ? vec3(0.72, 0.72, 0.70) : vec3(0.14, 0.12, 0.10);
      if (shop) fc = vec3(0.10, 0.095, 0.09);
      if (mechFloor) {
        // gökdelen mekanik / havalandırma katı
        float louv = stripAA(q.y, 14.0, 0.35, 0.55);
        col = mix(fc * 0.7, fc * 1.15, louv); ro = 0.65; gl = 0.0;
      } else if (door && (style < 3.5 || style > 4.5)) {
        float panel = box2(fract(q * vec2(2.0, 3.0)), vec2(0.12), vec2(0.88), fq * 3.0);
        vec3 dc = (style < 0.5 || (style > 4.5 && style < 5.5)) ? mix(vec3(0.18, 0.10, 0.05), vec3(0.07, 0.14, 0.10), step(0.6, bh)) : vec3(0.10, 0.11, 0.12);
        col = dc * (0.75 + 0.3 * mix(0.6, panel, detAA)); ro = 0.45;
        float glz = style > 0.5 && !(style > 4.5 && style < 5.5) ? box2(fract(q * vec2(2.0, 1.0)), vec2(0.14, 0.15), vec2(0.86, 0.9), fq) * cellAA : 0.0; gl = glz;
      } else if (door) {
        col = mix(vec3(0.24, 0.27, 0.30), vec3(0.30, 0.20, 0.15), step(0.6, bh)) * (0.75 + 0.25 * stripAA(q.y, 12.0, 0.25, 0.75)); ro = 0.5;
      } else { col = fc * (0.8 + 0.2 * fine); gl = 1.0 - mull; }
      // kapalı panjur / ahşap kepenk — anti-aliased
      float shutProb = style < 0.5 ? 0.12 : (style > 4.5 && style < 5.5) ? 0.24 : style < 1.5 ? 0.14 : (style > 5.5 && style < 6.5) ? 0.18 : 0.0;
      float shut = (!shop && !door && !curtainwall && shutProb > 0.0) ? step(gh(vec2(cell.x * 3.0 + 7.0, cell.y * 5.0 + seed * 80.0)), shutProb) : 0.0;
      if (shut > 0.5 && cellAA > 0.1) {
        float part = (style < 0.5 || (style > 4.5 && style < 5.5)) ? 1.0 : 0.35 + 0.65 * gh(cell + seed);
        if (q.y > 1.0 - part) {
          float sl = stripAA(q.y, 20.0, 0.35, 0.5);
          vec3 shCol = (style < 0.5 || (style > 4.5 && style < 5.5)) ? mix(vec3(0.16, 0.26, 0.19), vec3(0.30, 0.17, 0.09), step(0.5, bh)) : vec3(0.60, 0.58, 0.54);
          col = mix(col, shCol * (0.72 + 0.28 * sl), cellAA); gl *= (1.0 - cellAA); ro = mix(ro, 0.72, cellAA);
        }
      }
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
        if (lod < 0.99 && cellAA > 0.1) rc = mix(room(rp, dirIn, rsz, shop ? 6.0 : curtainwall ? 7.0 : 3.6 + 1.6 * gh(rid + 2.0), floor(rid), rk > 0.5 ? (rk > 1.5 ? 0.4 : 1.0) : 0.0, lit, detAA, lamp), rc, max(lod, 1.0 - cellAA));
        else lamp = 0.0;
        // perde / stor — yüksek frekans fwidth ile yumuşatılmış
        float cu = (shop || door) ? 0.0 : gh(rid + 5.5); float ct = 0.0; vec3 cc = mix(vec3(0.66, 0.62, 0.54), hue(gh(rid + 6.1)) * 0.25 + 0.38, 0.32);
        if (cu > 0.28 && !curtainwall) {
          float op = 0.16 + 0.34 * gh(rid + 7.3);
          float fold = 0.88 + 0.12 * sin(q.x * 48.0) * detAA;
          ct = (1.0 - smoothstep(op - fq.x, op + fq.x, q.x)) + smoothstep(1.0 - op - fq.x, 1.0 - op + fq.x, q.x);
          if (cu > 0.80) { ct = 1.0; cc *= 0.95; }
          ct = min(ct, 1.0) * 0.90 * cellAA; cc *= fold;
        } else if (curtainwall && cu > 0.55) {
          ct = smoothstep(1.0 - 0.7 * gh(rid + 3.9) - fq.y, 1.0 - 0.7 * gh(rid + 3.9) + fq.y, q.y) * 0.75 * cellAA;
          cc = vec3(0.55) * (0.85 + 0.15 * stripAA(q.y, 24.0, 0.3, 0.5));
        }
        vec3 lampC = mix(vec3(1.0, 0.62, 0.30), vec3(1.0, 0.84, 0.62), gh(rid + 9.1)); if (shop || curtainwall) lampC = mix(vec3(1.0, 0.86, 0.68), vec3(0.86, 0.94, 1.0), gh(rid + 1.1));
        float I = lit * uNight * (shop ? 0.5 : curtainwall ? 0.3 : 0.34) * (0.55 + 0.9 * gh(rid + 12.0));
        vec3 day = uSunC * 0.010 + vec3(0.02, 0.024, 0.03) * length(uSunC) * 0.12;
        vec3 inside = rc * (day * (shop ? 1.6 : 1.0) + lampC * I * 1.25) + lampC * lamp * I * 5.0;
        vec3 curt = cc * (day * 2.4 + lampC * I * 0.75);
        inside = mix(inside, curt, ct);
        // cam: gökdelen alt tipine göre lacivert/gümüş/bronz/yeşilimsi cam tonları
        vec3 cwGlass = cwVariant < 0.5 ? mix(vec3(0.16, 0.24, 0.32), vec3(0.14, 0.26, 0.26), bh2)
          : cwVariant < 1.5 ? mix(vec3(0.24, 0.28, 0.32), vec3(0.18, 0.22, 0.28), bh2)
          : mix(vec3(0.24, 0.19, 0.15), vec3(0.17, 0.18, 0.20), bh2);
        vec3 gcol = curtainwall ? cwGlass * (0.82 + 0.28 * bh3) : vec3(0.016, 0.020, 0.024);
        float fres = 0.04 + 0.96 * pow(1.0 - Vt.z, 5.0);
        col = mix(col, gcol, gl);
        em = inside * (1.0 - fres) * (curtainwall ? 0.58 : 0.85) * gl;
        // Specular anti-aliasing: uzaktaki camların pürüzünü artır ki parıltı karıncalanması olmasın
        float glassRo = mix(curtainwall ? 0.08 : 0.10, 0.42, smoothstep(0.06, 0.38, maxFw));
        ro = mix(ro, glassRo, gl);
        fMetal = mix(fMetal, curtainwall ? mix(0.45, 0.22, smoothstep(0.08, 0.42, maxFw)) : 0.0, gl);
        // cam dalgası sadece yakında
        fNrm = mix(fNrm, vec3((gn(vFuv * vec2(2.3, 1.7) + seed * 9.0) - 0.5) * 0.05 * detAA, (gn(vFuv * vec2(1.9, 2.9)) - 0.5) * 0.05 * detAA, 1.0), gl);
      }
      fRough = mix(fRough, ro, inW);
      // girintinin iç gölgesi
      float sh = smoothstep(0.0, 0.16, q.y) * (1.0 - 0.45 * smoothstep(0.82, 1.0, q.y)); col *= mix(1.0, mix(0.72, 1.0, sh), cellAA);
    }
    diffuseColor.rgb = mix(diffuseColor.rgb, col, inW);
    fEmis = mix(fEmis, em, inW);
  }
  // Genel specular anti-aliasing + uzakta normal sönümleme
  fRough = max(fRough, smoothstep(0.10, 0.48, maxFw) * 0.55);
`;

export function facadeMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });
  return chain(mat, (s) => {
    for (const k of ['uNight', 'uWet', 'uTime', 'uWallA', 'uWallN', 'uSunW', 'uSunC', 'uPilotWallA', 'uPilotWallN', 'uPilot', 'uCity']) s.uniforms[k] = G[k];
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aF; attribute vec2 fuv; varying vec2 vFuv; flat varying vec4 vF; varying vec3 vGW; varying vec3 vGN;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvFuv = fuv; vF = aF; vGW = (modelMatrix * vec4(transformed, 1.0)).xyz; vGN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${FACADE_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FACADE_MAIN}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = fRough; roughnessFactor = mix(roughnessFactor, min(roughnessFactor, 0.45), uWet * 0.4);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = fMetal;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float nk = 1.0 - smoothstep(30.0, 110.0, cd); vec3 nw = normalize(gNw + gT * fNrm.x * 0.8 * nk + gB * fNrm.y * 0.8 * nk); normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz); }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += fEmis;')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= fAo; reflectedLight.indirectSpecular *= mix(1.0, fAo, 0.7);');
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
    // pilot cephe malzemeleri: iki doku dizisi (renk sRGB; R,G normal, B pürüzlülük, A AO)
    (async () => {
      const S = 1024, n = PILOT_WALLS.length, c = document.createElement('canvas'); c.width = c.height = S;
      const g = c.getContext('2d', { willReadFrequently: true });
      const px = (im) => { g.clearRect(0, 0, S, S); g.drawImage(im, 0, 0, S, S); return g.getImageData(0, 0, S, S).data; };
      const A = new Uint8Array(S * S * 4 * n), N = new Uint8Array(S * S * 4 * n);
      for (let l = 0; l < n; l++) {
        const id = PILOT_WALLS[l][0];
        const [dif, nor, rough, ao] = await Promise.all(['diff', 'nor', 'rough', 'ao'].map((m) => img(`pbr/${id}_${m}.jpg`)));
        const d = px(dif), nn = px(nor), r = px(rough), a = px(ao), base = l * S * S * 4;
        // satırlar ters: görüntünün üstü duvarda yukarıda (v = yükseklik)
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
          const i = (y * S + x) * 4, o = base + ((S - 1 - y) * S + x) * 4;
          A[o] = d[i]; A[o + 1] = d[i + 1]; A[o + 2] = d[i + 2]; A[o + 3] = 255;
          N[o] = nn[i]; N[o + 1] = nn[i + 1]; N[o + 2] = r[i]; N[o + 3] = a[i];
        }
      }
      const mk = (data, srgb) => {
        const t = new THREE.DataArrayTexture(data, S, S, n);
        t.format = THREE.RGBAFormat; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
        t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
        return t;
      };
      G.uPilotWallA.value = mk(A, true); G.uPilotWallN.value = mk(N, false);
    })(),
    // pilot taş döşeme: renk (sRGB) + normal/pürüzlülük/AO tek dokuda (R,G = normal, B = pürüzlülük, A = AO)
    img('pbr/cobblestone_square_diff.jpg').then((i) => { const t = new THREE.Texture(i); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true; G.uPaveA.value = t; }),
    Promise.all(['nor', 'rough', 'ao'].map((m) => img(`pbr/cobblestone_square_${m}.jpg`))).then(([nor, rough, ao]) => {
      const S = nor.width, c = document.createElement('canvas'); c.width = c.height = S;
      const g = c.getContext('2d', { willReadFrequently: true });
      const px = (im) => { g.clearRect(0, 0, S, S); g.drawImage(im, 0, 0, S, S); return g.getImageData(0, 0, S, S).data; };
      const n = px(nor), r = px(rough), a = px(ao), out = new Uint8Array(S * S * 4);
      // satırları ters çevir: renk dokusu (Image, flipY) ile aynı yönde olsun
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const i = (y * S + x) * 4, o = ((S - 1 - y) * S + x) * 4;
        out[o] = n[i]; out[o + 1] = n[i + 1]; out[o + 2] = r[i]; out[o + 3] = a[i];
      }
      const t = new THREE.DataTexture(out, S, S, THREE.RGBAFormat);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
      t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
      G.uPaveNRA.value = t;
    }),
  ]);
}

// ---------- Lamba ışık haritası (oyuncu çevresinde 1 km) ----------
// Her lamba ekran kartında toplamalı bir kare olarak çizilir (eskiden işlemcide 512×512 tabloya tek tek basılıp 4 MB
// doku olarak yükleniyordu: her yenilemede 7–9 ms takılma). Düşüş formülü ve piksel merkezleri aynı: sonuç birebir.
// R: Σk, G: Σk·lamba yüksekliği (gölgelendirici ağırlıklı ortalama yüksekliği G/R ile bulur).
export function createLampMap(renderer) {
  const S = 512, EXT = 1024, R = 19;
  const floatBlend = renderer.extensions.has('EXT_float_blend');
  const rt = new THREE.WebGLRenderTarget(S, S, {
    type: floatBlend ? THREE.FloatType : THREE.HalfFloatType, format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false,
  });
  G.uLampMap.value = rt.texture;
  G.uLampC.value.z = EXT;

  // Kapasite aşılınca geometri baştan kurulur: three.js örnekli geometrinin ilk tamponunu (ve örnek sayısı sınırını)
  // önbelleğe alıyor; aynı geometride tamponu değiştirmek haritayı boş bırakıyordu.
  let geo = null, cap = 0, inst = null, mesh = null;
  const grow = (n) => {
    cap = Math.max(n, cap * 2, 16384);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    inst = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    inst.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aLamp', inst);
    if (geo) geo.dispose();
    geo = g;
    if (mesh) mesh.geometry = g;
  };
  grow(0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uC: { value: new THREE.Vector2() } },
    vertexShader: `
      attribute vec3 aLamp; uniform vec2 uC; varying vec2 vOff; flat varying float vH;
      void main() {
        vH = aLamp.y;
        vOff = position.xy * ${R.toFixed(1)};
        gl_Position = vec4((aLamp.xz + vOff - uC) / ${(EXT / 2).toFixed(1)}, 0.0, 1.0);
      }`,
    fragmentShader: `
      varying vec2 vOff; flat varying float vH;
      void main() {
        float d = length(vOff);
        if (d > ${R.toFixed(1)}) discard;
        float q = 1.0 - (d / ${R.toFixed(1)}) * (d / ${R.toFixed(1)});
        float k = q * q / (1.0 + d * d * 0.02);
        gl_FragColor = vec4(k, k * vH, 0.0, 0.0);
      }`,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.AddEquation, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
    depthTest: false, depthWrite: false,
  });
  mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  const cam = new THREE.Camera();
  const clear = new THREE.Color();

  let cx = 1e9, cz = 1e9, ver = -1, nLamps = 0;
  return {
    rt, getGeometry: () => geo, // geliştirme: içerik okumak için
    update(x, z, tiles, version) {
      const nx = Math.round(x / 128) * 128, nz = Math.round(z / 128) * 128;
      if (nx === cx && nz === cz && version === ver) return;
      cx = nx; cz = nz;
      if (version !== ver) {
        ver = version;
        const all = [];
        for (const t of tiles) if (t.lampPos) all.push(t.lampPos);
        let n = 0;
        for (const a of all) n += a.length;
        if (n > cap) grow(n);
        const arr = inst.array;
        let o = 0;
        for (const a of all) for (const l of a) { arr[o++] = l[0]; arr[o++] = l[1]; arr[o++] = l[2]; }
        inst.needsUpdate = true;
        nLamps = n;
      }
      geo.instanceCount = nLamps;
      mat.uniforms.uC.value.set(cx, cz);
      const prevRT = renderer.getRenderTarget(), prevA = renderer.getClearAlpha(), prevAuto = renderer.autoClear;
      renderer.getClearColor(clear);
      renderer.setRenderTarget(rt);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, false, false);
      renderer.autoClear = false;
      if (nLamps) renderer.render(scene, cam);
      renderer.autoClear = prevAuto;
      renderer.setClearColor(clear, prevA);
      renderer.setRenderTarget(prevRT);
      G.uLampC.value.x = cx; G.uLampC.value.y = cz;
    },
  };
}
