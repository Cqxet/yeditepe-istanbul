import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createHQBodyMaterial } from './hqVehicle.js';

// GLB araç kataloğu: sokak sürümü (tek parça, instanced) + oyuncu sürümü (kapı/tekerlek ayrı)

export { P, CATALOG, LEGACY, typeOf } from './vehicleCatalog.js';
import { P, CATALOG, typeOf } from './vehicleCatalog.js';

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
