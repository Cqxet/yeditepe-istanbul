import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createHQBodyMaterial } from './hqVehicle.js';

// GLB araç kataloğu: sokak sürümü (tek parça, instanced) + oyuncu sürümü (kapı/tekerlek ayrı)

const P = {
  common: [0xf2f2f0, 0xf2f2f0, 0xe3e5e8, 0x17191d, 0x2b3038, 0x8d949c, 0xa7adb4, 0x9c2823, 0x21497a, 0x4d6577, 0x5b2a28, 0xbfb19a],
  yellow: [0xf2b01e],
};

// geo: eski sokak/ticari model kimliği, hq: oyuncu gerçek PBR GLB, thq: hafif trafik PBR GLB
export const CATALOG = {
  taxi: { geo: 'egea', hq: 'egea_real', thq: 'sedan', name: 'İstanbul Taksi (Fiat Egea)', colors: P.yellow, w: 0.2, p: 0.03, kw: 85, kg: 1350, vmax: 180, grip: 0.86, sign: true },
  egea: { geo: 'egea', hq: 'egea_real', thq: 'sedan', name: 'Fiat Egea (Gerçek)', colors: P.common, w: 0.13, p: 0.17, kw: 70, kg: 1260, vmax: 185, grip: 0.86 },
  leon: { geo: 'leon', hq: 'leon_real', thq: 'hatchback', name: 'Seat Leon FR (2022)', colors: [0xb3201f, 0x1d4f9c, 0xf0f0ee, 0x3b4047, 0x15171a, 0x2f7d8c], w: 0.07, p: 0.1, kw: 150, kg: 1460, vmax: 225, grip: 0.96 },
  polo: { geo: 'golf', hq: 'polo_real', thq: 'compact', name: 'VW Polo Plus (2021)', colors: [0x1f5aa6, 0xf0f0ee, 0xb3201f, 0x17191d, 0xd8a21a], w: 0.05, p: 0.08, kw: 85, kg: 1180, vmax: 195, grip: 0.90 },
  astra: { geo: 'focus', hq: 'astra_real', thq: 'hatchback', name: 'Opel Astra GTC', colors: [0xc41e24, 0xf0f0ee, 0x15171a, 0x1f4f8c, 0xd8b218], w: 0.04, p: 0.06, kw: 132, kg: 1390, vmax: 220, grip: 0.95 },
  ds3: { geo: 'i20', hq: 'ds3_real', thq: 'compact', name: 'Citroën DS3 Racing', colors: [0xf2f2f0, 0x17191d, 0x6f7780, 0x1f4f8c, 0xb3201f], w: 0, p: 0, kw: 152, kg: 1240, vmax: 235, grip: 1.0 }, // yalnız garajdan
  crafter: { geo: 'transit', hq: 'crafter_real', thq: 'minivan', name: 'VW Crafter', colors: [0xf2f2f0, 0x1f3f78, 0x2b3038, 0xb3201f], w: 0.03, p: 0.02, kw: 130, kg: 2500, vmax: 165, grip: 0.78, rwd: true },
  clio: { geo: 'clio', hq: 'compact', name: 'Renault Clio', colors: P.common, w: 0.11, p: 0.17, kw: 67, kg: 1150, vmax: 180, grip: 0.86 },
  corolla: { geo: 'corolla', hq: 'sedan', name: 'Toyota Corolla', colors: P.common, w: 0.08, p: 0.11, kw: 97, kg: 1370, vmax: 190, grip: 0.88 },
  passat: { geo: 'passat', hq: 'sedan', name: 'VW Passat', colors: P.common, w: 0.07, p: 0.08, kw: 110, kg: 1480, vmax: 220, grip: 0.92 },
  bmw3: { geo: 'bmw3', hq: 'sedan', name: 'BMW 3 Serisi', colors: [0x15171a, 0xf0f0ee, 0x1f3f78, 0x6f7780], w: 0.04, p: 0.05, kw: 140, kg: 1500, vmax: 240, grip: 1.0, rwd: true },
  duster: { geo: 'duster', hq: 'offroad', name: 'Dacia Duster', colors: P.common, w: 0.05, p: 0.07, kw: 85, kg: 1300, vmax: 175, grip: 0.82 },
  togg: { geo: 'togg', hq: 'suv', name: 'Togg T10X', colors: [0x30597e, 0xf0f0ee, 0x8e1c26, 0x3d4549, 0xc6bfb0], w: 0.04, p: 0.05, kw: 160, kg: 2100, vmax: 185, grip: 0.95, rwd: true, ev: true },
  octavia: { geo: 'octavia', hq: 'wagon', name: 'Skoda Octavia Combi', colors: P.common, w: 0.03, p: 0.05, kw: 110, kg: 1400, vmax: 215, grip: 0.9 },
  doblo: { geo: 'doblo', hq: 'minivan', name: 'Fiat Doblo', colors: [0xf0f0ee, 0xf0f0ee, 0xd8dadd, 0x1f3f78], w: 0.05, p: 0.07, kw: 77, kg: 1450, vmax: 165, grip: 0.8 },
  ranger: { geo: 'ranger', hq: 'pickup', name: 'Ford Ranger', colors: P.common, w: 0.02, p: 0.02, kw: 125, kg: 2100, vmax: 175, grip: 0.8, rwd: true },
  turkuaz: { geo: 'corolla', hq: 'sedan', name: 'Turkuaz Taksi', colors: [0x1f9ea8], w: 0.05, p: 0.01, kw: 97, kg: 1400, vmax: 185, grip: 0.87, sign: true },
  siyahtaksi: { geo: 'vito', hq: 'minivan', name: 'Siyah Taksi (Vito)', colors: [0x111214], w: 0.02, p: 0.01, kw: 120, kg: 2100, vmax: 190, grip: 0.82, rwd: true, sign: true },
  golf: { geo: 'golf', hq: 'hatchback', name: 'VW Golf', colors: P.common, w: 0.06, p: 0.09, kw: 110, kg: 1310, vmax: 220, grip: 0.94 },
  focus: { geo: 'focus', hq: 'hatchback', name: 'Ford Focus', colors: P.common, w: 0.05, p: 0.07, kw: 92, kg: 1320, vmax: 200, grip: 0.92 },
  i20: { geo: 'i20', hq: 'compact', name: 'Hyundai i20', colors: P.common, w: 0.06, p: 0.09, kw: 74, kg: 1120, vmax: 185, grip: 0.86 },
  megane: { geo: 'megane', hq: 'sedan', name: 'Renault Megane', colors: P.common, w: 0.08, p: 0.1, kw: 85, kg: 1330, vmax: 190, grip: 0.88 },
  civic: { geo: 'civic', hq: 'sedan', name: 'Honda Civic', colors: P.common, w: 0.06, p: 0.07, kw: 95, kg: 1320, vmax: 205, grip: 0.92 },
  mercedes: { geo: 'mercedes', hq: 'sedan', name: 'Mercedes E Serisi', colors: [0x111214, 0x111214, 0xe9eaec, 0x5c636b], w: 0.04, p: 0.04, kw: 145, kg: 1720, vmax: 240, grip: 0.98, rwd: true },
  qashqai: { geo: 'qashqai', hq: 'suv', name: 'Nissan Qashqai', colors: P.common, w: 0.05, p: 0.07, kw: 103, kg: 1420, vmax: 195, grip: 0.86 },
  captur: { geo: 'captur', hq: 'suv', name: 'Renault Captur', colors: [0xd9822b, 0xf2f2f0, 0x21497a, 0x3b4047, 0x9c2823], w: 0.04, p: 0.06, kw: 74, kg: 1240, vmax: 175, grip: 0.84 },
  tucson: { geo: 'tucson', hq: 'suv', name: 'Hyundai Tucson', colors: P.common, w: 0.05, p: 0.06, kw: 132, kg: 1600, vmax: 200, grip: 0.87 },
  range: { geo: 'range', hq: 'offroad', name: 'Range Rover', colors: [0x111214, 0xf2f2f0, 0x3a4a3f, 0x6f7780], w: 0.015, p: 0.02, kw: 260, kg: 2450, vmax: 225, grip: 0.9, rwd: true },
  vito: { geo: 'vito', hq: 'minivan', name: 'Mercedes Vito', colors: [0x111214, 0xf0f0ee, 0x6f7780], w: 0.03, p: 0.03, kw: 120, kg: 2100, vmax: 190, grip: 0.82, rwd: true },
  polis: { geo: 'polis', hq: 'egea_real', thq: 'sedan', name: 'Polis Aracı (Egea)', colors: [0xf4f5f7], w: 0.02, p: 0.006, kw: 125, kg: 1500, vmax: 215, grip: 0.95 },
  polissuv: { geo: 'polissuv', hq: 'suv', name: 'Polis SUV', colors: [0xf4f5f7], w: 0.01, p: 0.004, kw: 140, kg: 1900, vmax: 200, grip: 0.9 },
  ambulans: { geo: 'ambulans', name: 'Ambulans', colors: [0xf6f6f4], w: 0.012, p: 0.003, kw: 125, kg: 2900, vmax: 165, grip: 0.76, rwd: true },
  super: { geo: 'super', hq: 'sport', name: 'Süper Spor', colors: [0xc01f24, 0xf2c21a, 0xe8742a, 0x1b1d21], w: 0.005, p: 0.004, kw: 450, kg: 1480, vmax: 325, grip: 1.2, rwd: true },
  coupe: { geo: 'coupe', hq: 'coupe', name: 'Spor Kupe', colors: [0x1f4e8c, 0xc01f24, 0x1b1d21, 0xe9c21c], w: 0.01, p: 0.01, kw: 220, kg: 1420, vmax: 270, grip: 1.1, rwd: true },
  transit: { geo: 'transit', hq: 'crafter_real', thq: 'minivan', name: 'Ford Transit', colors: [0xf0f0ee, 0xf0f0ee, 0xe0e2e5, 0x1f3f78], w: 0.04, p: 0.02, kw: 96, kg: 2300, vmax: 160, grip: 0.76, rwd: true },
  dolmus: { geo: 'transit', hq: 'crafter_real', thq: 'minivan', name: 'Sarı Dolmuş (Crafter)', colors: P.yellow, w: 0.04, p: 0, kw: 110, kg: 2600, vmax: 155, grip: 0.76, rwd: true },
  bus: { geo: 'bus', name: 'İETT Otobüsü', colors: [0xf2c11e, 0xd7263d, 0x2a6db0, 0x6b3f8e], w: 0.05, p: 0, kw: 220, kg: 12500, vmax: 100, grip: 0.62, rwd: true },
  truck: { geo: 'truck', name: 'Kamyonet', colors: [0xf0f0ee, 0x2b4d7c, 0xa8322a], w: 0.03, p: 0, kw: 130, kg: 6000, vmax: 120, grip: 0.66, rwd: true },
};
export const LEGACY = { hatchback: 'clio', sport: 'coupe' };
export const typeOf = (t) => (CATALOG[t] ? t : LEGACY[t] || 'taxi');

const base = `${import.meta.env.BASE_URL}models/`;
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const load = (f) => loader.loadAsync(base + f);
let specs = null;
let hqSpecs = null;
const street = {};       // geo -> { paint, body, head, tail }
const hqStreet = {};     // hqId -> { body, bodyMat, glass, glassMat, optics, opticsMat, wheel, wheelMat }
const hqOpticsMats = [];
const fullCache = new Map();
export const boatModels = [];

function vertexColor(g, r, gr, b) {
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = r; a[i * 3 + 1] = gr; a[i * 3 + 2] = b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
}
function plain(g) {
  // quantize edilmiş niteliği düz float'a çevir (merge için)
  const o = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'color']) {
    const a = g.attributes[k];
    if (!a) continue;
    const f = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) { f[i * 3] = a.getX(i); f[i * 3 + 1] = a.getY(i); f[i * 3 + 2] = a.getZ(i); }
    o.setAttribute(k, new THREE.BufferAttribute(f, 3));
  }
  o.setIndex(g.index);
  return o;
}

export async function loadVehicles() {
  [specs, hqSpecs] = await Promise.all([
    fetch(`${base}index.json`).then((r) => r.json()),
    fetch(`${base}hq/index.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
  ]);
  await Promise.all(Object.keys(specs).map(async (id) => {
    const g = await load(`${id}-lod.glb`);
    const part = {};
    g.scene.traverse((o) => { if (o.isMesh) part[o.name.split('_').pop()] = plain(o.geometry); });
    const glass = part.glass;
    if (glass) vertexColor(glass, 0.018, 0.024, 0.032);
    street[id] = { paint: part.paint, body: glass ? mergeGeometries([part.detail, glass], false) : part.detail, head: part.head, tail: part.tail };
    for (const k of Object.keys(street[id])) if (!street[id][k]) delete street[id][k];
  }));
  // Taksiler: gövde + tavan tabelası
  const flat = (g) => { const q = g.index ? g.toNonIndexed() : g.clone(); if (q.attributes.color) q.deleteAttribute('color'); return q; };
  for (const [t, c] of Object.entries(CATALOG)) if (c.sign) {
    const sp = specs[c.geo], sign = new THREE.BoxGeometry(0.62, 0.2, 0.24).toNonIndexed();
    sign.translate(0, sp.H + 0.08, -0.15);
    sign.deleteAttribute('uv');
    street[`s:${t}`] = { ...street[c.geo], head: mergeGeometries([flat(street[c.geo].head), sign], false) };
  }
  // 10 gerçek yüksek kaliteli PBR sanatçı aracını sokak trafiği + anında oyuncu geçişi için paralel yükle
  const normGeo = (g, mat4) => {
    const q = g.index ? g.toNonIndexed() : g.clone();
    if (mat4) q.applyMatrix4(mat4);
    for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k);
    return q;
  };
  const sharedHQGlassMat = new THREE.MeshPhysicalMaterial({ color: 0x070d14, roughness: 0.04, metalness: 0.18, clearcoat: 1.0, transparent: true, opacity: 0.65, envMapIntensity: 1.9, side: THREE.DoubleSide });
  await Promise.all(Object.entries(hqSpecs || {}).filter(([, v]) => !v.hero).map(async ([hqId]) => {
    try {
      const key = `hq/${hqId}.glb`;
      const p = load(key);
      fullCache.set(key, p);
      const gltf = await p;
      gltf.scene.updateMatrixWorld(true);
      const bodyGeos = [], glassGeos = [], opticsGeos = [], wheelGeos = [];
      let origBodyMat = null, origOpticsMat = null, origWheelMat = null;
      gltf.scene.traverse((o) => {
        if (!o.isMesh || !o.geometry) return;
        const mn = (o.material?.name || o.name || '').toLowerCase();
        const g = normGeo(o.geometry, o.matrixWorld);
        if (mn.includes('body')) { bodyGeos.push(g); origBodyMat ||= o.material; }
        else if (mn.includes('glass')) { glassGeos.push(g); }
        else if (mn.includes('optics')) { opticsGeos.push(g); origOpticsMat ||= o.material; }
        else { wheelGeos.push(g); origWheelMat ||= o.material; }
      });
      const opticsMat = new THREE.MeshStandardMaterial({
        map: origOpticsMat?.map || null,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: origOpticsMat?.map || null,
        emissiveIntensity: 0.25,
        roughness: 0.08,
        metalness: 0.2,
        side: THREE.DoubleSide,
      });
      if (opticsMat.map) { opticsMat.map.anisotropy = 4; opticsMat.map.colorSpace = THREE.SRGBColorSpace; }
      hqOpticsMats.push(opticsMat);
      const wheelMat = new THREE.MeshStandardMaterial({
        map: origWheelMat?.map || null,
        roughnessMap: origWheelMat?.roughnessMap || null,
        metalnessMap: origWheelMat?.metalnessMap || null,
        roughness: 0.85,
        metalness: 0.8,
        envMapIntensity: 1.4,
      });
      if (wheelMat.map) { wheelMat.map.anisotropy = 4; wheelMat.map.colorSpace = THREE.SRGBColorSpace; }
      hqStreet[hqId] = {
        body: bodyGeos.length ? mergeGeometries(bodyGeos, false) : null,
        bodyMat: origBodyMat ? createHQBodyMaterial(origBodyMat, 0xffffff, true) : null,
        glass: glassGeos.length ? mergeGeometries(glassGeos, false) : null,
        glassMat: sharedHQGlassMat,
        optics: opticsGeos.length ? mergeGeometries(opticsGeos, false) : null,
        opticsMat,
        wheel: wheelGeos.length ? mergeGeometries(wheelGeos, false) : null,
        wheelMat,
      };
    } catch (e) { console.warn('hq araç yüklenemedi', hqId, e); }
  }));

  for (const f of ['sailYacht-a', 'sailYacht-b', 'motorYacht-a', 'fishingBoat-a']) {
    try {
      const g = await load(`${f}.glb`);
      const geos = [];
      let mat = null;
      g.scene.updateMatrixWorld(true);
      g.scene.traverse((o) => { if (o.isMesh) { const q = o.geometry.clone(); q.applyMatrix4(o.matrixWorld); for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k); geos.push(q.index ? q.toNonIndexed() : q); mat = o.material; } });
      const m = mergeGeometries(geos, false);
      m.computeBoundingBox();
      boatModels.push({ geo: m, mat, L: m.boundingBox.max.z - m.boundingBox.min.z, W: m.boundingBox.max.x - m.boundingBox.min.x });
    } catch (e) { console.warn('tekne yüklenemedi', f, e); }
  }
}
export const geoKey = (type) => (CATALOG[type].sign ? `s:${type}` : CATALOG[type].geo);
export const streetGeo = (type) => street[geoKey(type)];
export const hqStreetGeo = (type) => { const c = CATALOG[type]; const id = c?.thq || c?.hq; return id ? hqStreet[id] || null : null; };
export const setHQTrafficNight = (k) => { const v = 0.18 + k * 1.1; for (const m of hqOpticsMats) m.emissiveIntensity = v; };
export function specOf(type) {
  const t = typeOf(type), c = CATALOG[t];
  const s = (c.hq && hqSpecs?.[c.hq]) ? hqSpecs[c.hq] : specs[c.geo];
  return { ...s, ...c, type: t };
}
export const isLoaded = () => Boolean(specs);

export function pickType(rnd, key = 'p') {
  let tot = 0;
  for (const c of Object.values(CATALOG)) tot += c[key];
  let r = rnd * tot;
  for (const [t, c] of Object.entries(CATALOG)) { r -= c[key]; if (r <= 0 && c[key] > 0) return t; }
  return 'egea';
}

// Oyuncu için ayrıntılı model (hq varsa gerçek PBR sanatçı GLB'si!)
export async function loadFull(type) {
  const c = CATALOG[typeOf(type)];
  const key = c.hq ? `hq/${c.hq}.glb` : `${c.geo}.glb`;
  if (!fullCache.has(key)) fullCache.set(key, load(key));
  return (await fullCache.get(key)).scene.clone(true);
}
