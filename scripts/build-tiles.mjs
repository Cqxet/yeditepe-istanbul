// Yedi Tepe — İstanbul karo üretici v3
// Kaynak: .cache/osm/Istanbul.osm.pbf (OpenStreetMap / BBBike) + Terrarium DEM z14
// Çıktı : public/tiles/{tx}_{tz}.json, index.json, map_overview.json, overview.png,
//         far.bin (uzak arazi), farb/{sx}_{sz}.bin (uzak bina kütleleri), lines.json (tramvay/tren/vapur), bridges.json
// Kullanım: node --max-old-space-size=7000 scripts/build-tiles.mjs [--range x0,x1,z0,z1]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { PNG } from 'pngjs';
import { readPbf } from './osmpbf.mjs';

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : null; };
const PBF = '.cache/osm/Istanbul.osm.pbf';
const CACHE = '.cache';
const OUT = process.env.OUT || 'public/tiles';

const ORIGIN = { lat: 41.0054, lon: 28.9768 };
const MX = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);
const MZ = 110574;
const toXZ = (lat, lon) => [(lon - ORIGIN.lon) * MX, -(lat - ORIGIN.lat) * MZ];
const toLatLon = (x, z) => [ORIGIN.lat - z / MZ, ORIGIN.lon + x / MX];
const TILE = 500, N = 49, /* 10.4 m arazi ızgarası */ CELLS = N - 1, CELL = TILE / CELLS;

// Tüm veri alanı (Beylikdüzü–Kartal, Sarıyer–Marmara)
const [TX0, TX1, TZ0, TZ1] = (opt('range') || '-53,48,-58,22').split(',').map(Number);
const X0 = TX0 * TILE, Z0 = TZ0 * TILE, X1 = (TX1 + 1) * TILE, Z1 = (TZ1 + 1) * TILE;
const HW = (TX1 - TX0 + 1) * CELLS + 1, HH = (TZ1 - TZ0 + 1) * CELLS + 1;

const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const dm = (v) => Math.round(v * 10);
function hash(id) {
  let h = id | 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

// ---------- Yol sınıfları: [genişlik, görsel sınıf k, eğim sınırı] ----------
// k: 0 otoyol, 1 ana cadde, 2 sokak, 3 servis/yaşam, 4 yaya caddesi, 5 patika/merdiven, 6 ray, 7 tramvay
const ROAD = {
  motorway: [13.5, 0, 0.05], trunk: [11.5, 0, 0.06], primary: [10.5, 1, 0.07], secondary: [9.5, 1, 0.08], tertiary: [8.5, 2, 0.09],
  unclassified: [6.6, 2, 0.1], residential: [6.4, 2, 0.11], road: [6, 2, 0.1], living_street: [5.2, 3, 0.12], service: [4.4, 3, 0.12], pedestrian: [5.6, 4, 0.12],
  motorway_link: [6.5, 0, 0.06], trunk_link: [6.5, 0, 0.07], primary_link: [6.2, 1, 0.08], secondary_link: [6.2, 1, 0.08], tertiary_link: [6, 2, 0.09],
  footway: [2.2, 5, 0.5], steps: [2.6, 5, 0.8],
};
const RAILS = { rail: 6, light_rail: 6, subway: 6, tram: 7 };

// ---------- 1) PBF oku ----------
log('PBF okunuyor…');
let nIds = new Float64Array(5200000), nX = new Float32Array(5200000), nZ = new Float32Array(5200000), nCount = 0;
const rawRoads = [], rawBuildings = [], rawAreas = [], rawCoast = [], rawWater = [], rawPiers = [], rawWalls = [], rawFerries = [], poiNodes = [], rawBridges = [], rawTunnels = [];
const wayRefs = new Map(); // ilişki üyeleri için
const relations = [];
// 1a) önce ilişkileri tara: hangi yolların geometrisi lazım?
readPbf(PBF, {
  node() {}, way() {},
  relation(id, t, m) {
    const isB = t.building && t.building !== 'no';
    const isW = t.natural === 'water';
    const isG = ['park', 'garden'].includes(t.leisure) || ['forest', 'grass', 'cemetery'].includes(t.landuse) || t.natural === 'wood';
    if (!(isB || isW || isG) || (t.type !== 'multipolygon' && t.type !== 'building')) return;
    relations.push({ id, t, m: m.filter((q) => q.type === 1) });
    for (const q of m) if (q.type === 1) wayRefs.set(q.ref, null);
  },
});
const POI_A = /^(cafe|restaurant|fast_food|tea|pharmacy|bank|ferry_terminal|place_of_worship|theatre|cinema)$/;
readPbf(PBF, {
  node(id, la, lo, t) {
    const [x, z] = toXZ(la, lo);
    if (nCount >= nIds.length) throw new Error('node kapasitesi');
    nIds[nCount] = id; nX[nCount] = x; nZ[nCount] = z; nCount++;
    if (t && t.name) {
      if (t.railway === 'tram_stop' || POI_A.test(t.amenity || '') || /^(attraction|museum|hotel|viewpoint)$/.test(t.tourism || '') || /^(monument|memorial|tower|ruins|castle)$/.test(t.historic || '') || /^(station|halt)$/.test(t.railway || '')) poiNodes.push({ x, z, t });
    }
  },
  way(id, t, refs) {
    if (wayRefs.has(id)) wayRefs.set(id, refs);
    if (t.building && t.building !== 'no' && !wayRefs.has(id)) { if (refs.length >= 4) rawBuildings.push({ id, t, refs }); }
    else if (t.building && t.building !== 'no' && refs.length >= 4) rawBuildings.push({ id, t, refs, member: true });
    if (t.highway && ROAD[t.highway]) {
      if (t.area === 'yes') rawAreas.push({ c: 4, refs });
      else if (t.footway === 'sidewalk' || t.footway === 'crossing' || t.indoor === 'yes') { /* yol kenarıyla çakışır */ }
      else if (!(t.tunnel && t.tunnel !== 'no') && t.covered !== 'yes') rawRoads.push({ id, t, refs });
      // bina/kemer altı geçit: yol süreklidir (binadaki açıklık world.js'te kesilir)
      else if (ROAD[t.highway][1] <= 2 && (/^(building_passage|passage)$/.test(t.tunnel || '') || (t.covered === 'yes' && !(t.tunnel && t.tunnel !== 'no')))) rawRoads.push({ id, t: { ...t, tunnel: undefined }, refs });
      else if (t.tunnel === 'yes' && ROAD[t.highway][1] <= 2) rawTunnels.push({ t, refs });
    } else if (t.railway && RAILS[t.railway] && !(t.tunnel && t.tunnel !== 'no') && !(Number(t.layer) < 0) && !t.service) rawRoads.push({ id, t, refs });
    if (t.natural === 'coastline') rawCoast.push(refs);
    else if (t.natural === 'water' || t.waterway === 'riverbank') rawWater.push({ id, rings: [refs], t });
    if (['park', 'garden'].includes(t.leisure) || ['grass', 'meadow', 'village_green'].includes(t.landuse)) rawAreas.push({ c: 1, refs, name: t.leisure ? t.name : '' });
    else if (t.landuse === 'forest' || t.natural === 'wood') rawAreas.push({ c: 2, refs });
    else if (t.landuse === 'cemetery' || t.amenity === 'grave_yard') rawAreas.push({ c: 3, refs });
    else if (t.leisure === 'pitch') rawAreas.push({ c: 6, refs });
    else if (t.natural === 'beach') rawAreas.push({ c: 5, refs });
    else if (t.place === 'square') rawAreas.push({ c: 4, refs });
    else if (t.natural === 'scrub' || t.natural === 'heath' || t.landuse === 'farmland') rawAreas.push({ c: 7, refs });
    if (t.man_made === 'pier') rawPiers.push({ refs, w: parseFloat(t.width) || 0 });
    if (t.barrier === 'city_wall' || (t.historic === 'citywalls' && refs[0] !== refs[refs.length - 1])) rawWalls.push(refs);
    if (t.route === 'ferry') rawFerries.push({ refs, name: t.name || '' });
    if (t.man_made === 'bridge' && t.name) rawBridges.push({ id, refs, name: t.name });
  },
  relation() {},
});
log(`düğüm ${nCount}, yol ${rawRoads.length}, bina ${rawBuildings.length}, ilişki ${relations.length}, kıyı ${rawCoast.length}`);
function nodeIdx(id) {
  let a = 0, b = nCount - 1;
  while (a <= b) { const m = (a + b) >> 1; if (nIds[m] === id) return m; if (nIds[m] < id) a = m + 1; else b = m - 1; }
  return -1;
}
const ptsOf = (refs) => { const o = []; for (const r of refs) { const i = nodeIdx(r); if (i >= 0) o.push([nX[i], nZ[i]]); } return o; };
const inArea = (x, z, m = 0) => x >= X0 - m && x < X1 + m && z >= Z0 - m && z < Z1 + m;

// İlişki halkalarını birleştir
function assemble(members, role) {
  const parts = members.filter((q) => (q.role || 'outer') === role || (role === 'outer' && q.role === 'outline')).map((q) => wayRefs.get(q.ref)).filter((r) => r && r.length > 1).map((r) => r.slice());
  const rings = [];
  while (parts.length) {
    let ring = parts.pop(), grown = true;
    while (ring[0] !== ring[ring.length - 1] && grown) {
      grown = false;
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i], e = ring[ring.length - 1];
        if (p[0] === e) { ring = ring.concat(p.slice(1)); } else if (p[p.length - 1] === e) { ring = ring.concat(p.slice().reverse().slice(1)); } else continue;
        parts.splice(i, 1); grown = true; break;
      }
    }
    if (ring.length >= 4 && ring[0] === ring[ring.length - 1]) rings.push(ring);
  }
  return rings;
}
const memberOuter = new Set();
for (const r of relations) {
  const outer = assemble(r.m, 'outer'), inner = assemble(r.m, 'inner');
  if (!outer.length) continue;
  if (r.t.building && r.t.building !== 'no') {
    for (const q of r.m) if (q.role === 'outer' || q.role === 'outline' || !q.role) memberOuter.add(q.ref);
    outer.forEach((o, i) => rawBuildings.push({ id: r.id + i, t: r.t, refs: o, holes: outer.length === 1 ? inner : [] }));
  } else if (r.t.natural === 'water') outer.forEach((o) => rawWater.push({ id: r.id, rings: [o, ...(outer.length === 1 ? inner : [])], t: r.t }));
  else {
    const c = r.t.landuse === 'forest' || r.t.natural === 'wood' ? 2 : r.t.landuse === 'cemetery' ? 3 : 1;
    outer.forEach((o) => rawAreas.push({ c, refs: o }));
  }
}

// ---------- 2) DEM ----------
const DZ = 14, demCache = new Map();
function demTile(x, y) {
  const key = `${x}_${y}`;
  let p = demCache.get(key);
  if (p !== undefined) return p;
  const f = path.join(CACHE, `dem_${DZ}_${key}.png`);
  p = null;
  if (fs.existsSync(f)) {
    const png = PNG.sync.read(fs.readFileSync(f));
    p = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) p[i] = png.data[i * 4] * 256 + png.data[i * 4 + 1] + png.data[i * 4 + 2] / 256 - 32768;
  }
  demCache.set(key, p);
  return p;
}
function demPx(px, py) {
  const t = demTile(px >> 8, py >> 8);
  return t ? t[(py & 255) * 256 + (px & 255)] : 0;
}
function demAt(x, z) {
  const [lat, lon] = toLatLon(x, z);
  const n = 2 ** DZ * 256;
  const s = Math.sin((lat * Math.PI) / 180);
  const fx = ((lon + 180) / 360) * n - 0.5, fy = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - 0.5;
  const ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy;
  return (demPx(ix, iy) * (1 - u) + demPx(ix + 1, iy) * u) * (1 - v) + (demPx(ix, iy + 1) * (1 - u) + demPx(ix + 1, iy + 1) * u) * v;
}
log('DEM örnekleniyor…');
let H = new Float32Array(HW * HH);
for (let j = 0; j < HH; j++) for (let i = 0; i < HW; i++) H[j * HW + i] = demAt(X0 + i * CELL, Z0 + j * CELL);
demCache.clear();

// ---------- 3) Kıyı çizgisi -> deniz maskesi + işaretli mesafe alanı ----------
log('Kıyı maskesi…');
const MS = 72, MC = TILE / MS; // ~6.94 m
const MW = (TX1 - TX0 + 1) * MS + 1, MH = (TZ1 - TZ0 + 1) * MS + 1;
const mask = new Uint8Array(MW * MH); // 0 bilinmeyen/kara, 1 kıyı çizgisi, 2 deniz
const coastLines = rawCoast.map(ptsOf).filter((p) => p.length > 1);
const seeds = [];
for (const p of coastLines) {
  for (let i = 1; i < p.length; i++) {
    const [ax, az] = p[i - 1], [bx, bz] = p[i];
    if (!inArea(ax, az, 400) && !inArea(bx, bz, 400)) continue;
    const L = Math.hypot(bx - ax, bz - az) || 1;
    const st = Math.max(1, Math.ceil(L / (MC * 0.4)));
    for (let s = 0; s <= st; s++) {
      const x = ax + ((bx - ax) * s) / st, z = az + ((bz - az) * s) / st;
      const i0 = Math.round((x - X0) / MC), j0 = Math.round((z - Z0) / MC);
      if (i0 >= 0 && j0 >= 0 && i0 < MW && j0 < MH) mask[j0 * MW + i0] = 1;
    }
    // Deniz kıyının sağında: yön (dx,dz) için sağ = (-dz, dx) (z güney)
    const dx = (bx - ax) / L, dz = (bz - az) / L;
    const sx = (ax + bx) / 2 - dz * 18, sz = (az + bz) / 2 + dx * 18;
    if (L > 8) seeds.push([Math.round((sx - X0) / MC), Math.round((sz - Z0) / MC)]);
  }
}
{
  // Çoğunluk oyu: her bileşen yalnızca yeterli sayıda tohum içeriyorsa deniz olur (hatalı tek tohumlar karayı basmasın)
  const comp = new Int32Array(MW * MH).fill(-1);
  const compSeeds = [], compSize = [];
  const stack = new Int32Array(MW * MH);
  let nc = 0;
  for (const [si, sj] of seeds) {
    if (si < 0 || sj < 0 || si >= MW || sj >= MH) continue;
    const k0 = sj * MW + si;
    if (mask[k0] === 1) continue;
    if (comp[k0] >= 0) { compSeeds[comp[k0]]++; continue; }
    let sp = 0, size = 0;
    stack[sp++] = k0; comp[k0] = nc;
    while (sp) {
      const k = stack[--sp]; size++;
      const x = k % MW, y = (k / MW) | 0;
      if (x > 0 && comp[k - 1] < 0 && mask[k - 1] !== 1) { comp[k - 1] = nc; stack[sp++] = k - 1; }
      if (x < MW - 1 && comp[k + 1] < 0 && mask[k + 1] !== 1) { comp[k + 1] = nc; stack[sp++] = k + 1; }
      if (y > 0 && comp[k - MW] < 0 && mask[k - MW] !== 1) { comp[k - MW] = nc; stack[sp++] = k - MW; }
      if (y < MH - 1 && comp[k + MW] < 0 && mask[k + MW] !== 1) { comp[k + MW] = nc; stack[sp++] = k + MW; }
    }
    compSeeds.push(1); compSize.push(size); nc++;
  }
  const sea = compSeeds.map((s, i) => s >= 40 || (s >= 3 && compSize[i] < 2000));
  // Bir bileşenin içinde kıyıya bakan tohum yoğunluğu çok düşükse (kara içine düşen yanlış tohum) deniz sayma
  for (let i = 0; i < nc; i++) if (compSize[i] > 200000) log(`  bileşen ${i}: ${(compSize[i] * MC * MC / 1e6).toFixed(1)} km², tohum ${compSeeds[i]}`);
  for (let i = 0; i < nc; i++) if (compSize[i] > 200000 && compSeeds[i] < 400) sea[i] = false;
  for (let k = 0; k < comp.length; k++) if (comp[k] >= 0 && sea[comp[k]]) mask[k] = 2;
}
// Chamfer mesafe (kıyıya uzaklık)
const SD = new Float32Array(MW * MH).fill(80);
for (let k = 0; k < SD.length; k++) if (mask[k] === 1) SD[k] = 0;
const D1 = MC, D2 = MC * Math.SQRT2;
for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) {
  const k = j * MW + i; let d = SD[k];
  if (i > 0) d = Math.min(d, SD[k - 1] + D1);
  if (j > 0) { d = Math.min(d, SD[k - MW] + D1); if (i > 0) d = Math.min(d, SD[k - MW - 1] + D2); if (i < MW - 1) d = Math.min(d, SD[k - MW + 1] + D2); }
  SD[k] = d;
}
for (let j = MH - 1; j >= 0; j--) for (let i = MW - 1; i >= 0; i--) {
  const k = j * MW + i; let d = SD[k];
  if (i < MW - 1) d = Math.min(d, SD[k + 1] + D1);
  if (j < MH - 1) { d = Math.min(d, SD[k + MW] + D1); if (i > 0) d = Math.min(d, SD[k + MW - 1] + D2); if (i < MW - 1) d = Math.min(d, SD[k + MW + 1] + D2); }
  SD[k] = d;
}
for (let k = 0; k < SD.length; k++) if (mask[k] === 2) SD[k] = -SD[k];
function sdAt(x, z) {
  const fx = clamp((x - X0) / MC, 0, MW - 1.001), fz = clamp((z - Z0) / MC, 0, MH - 1.001);
  const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * MW + i;
  return (SD[k] * (1 - u) + SD[k + 1] * u) * (1 - v) + (SD[k + MW] * (1 - u) + SD[k + MW + 1] * u) * v;
}
log('Arazi yumuşatma…');
const vSD = new Float32Array(HW * HH);
for (let j = 0; j < HH; j++) for (let i = 0; i < HW; i++) vSD[j * HW + i] = sdAt(X0 + i * CELL, Z0 + j * CELL);
// Bina gürültüsünü (SRTM) bastır: yalnızca kara örnekleriyle 3 geçiş gauss
for (let k = 0; k < H.length; k++) H[k] = vSD[k] < -10 ? 0 : clamp(H[k], 0, 420);
(function smooth(h, sdv, w, hh, passes) {
  // ağırlıklı, ayrılabilir [1 2 1] bulanıklık (kara ağırlıklı)
  const n = h.length, num = new Float32Array(n), den = new Float32Array(n);
  for (let k = 0; k < n; k++) { const g = sdv[k] < -10 ? 0.25 : 1; num[k] = h[k] * g; den[k] = g; }
  const row = new Float32Array(Math.max(w, hh)), row2 = new Float32Array(Math.max(w, hh));
  for (let p = 0; p < passes; p++) {
    for (let j = 0; j < hh; j++) {
      const o = j * w;
      for (let i = 0; i < w; i++) { const l = i > 0 ? i - 1 : 0, r = i < w - 1 ? i + 1 : i; row[i] = (num[o + l] + 2 * num[o + i] + num[o + r]) * 0.25; row2[i] = (den[o + l] + 2 * den[o + i] + den[o + r]) * 0.25; }
      for (let i = 0; i < w; i++) { num[o + i] = row[i]; den[o + i] = row2[i]; }
    }
    let pn = num.slice(0, w), pd = den.slice(0, w);
    for (let j = 0; j < hh; j++) {
      const o = j * w, d = j < hh - 1 ? o + w : o;
      for (let i = 0; i < w; i++) {
        const cn = num[o + i], cd = den[o + i];
        num[o + i] = (pn[i] + 2 * cn + num[d + i]) * 0.25; den[o + i] = (pd[i] + 2 * cd + den[d + i]) * 0.25;
        pn[i] = cn; pd[i] = cd;
      }
    }
  }
  for (let k = 0; k < n; k++) h[k] = num[k] / den[k];
})(H, vSD, HW, HH, 8);
for (let k = 0; k < H.length; k++) {
  const sd = vSD[k];
  if (sd <= 0) H[k] = -0.25 - Math.min(4, -sd * 0.22);
  else {
    const land = Math.max(1.5, H[k]);
    H[k] = 0.15 + (land - 0.15) * Math.min(1, sd / 15);
  }
}
// Üçgen enterpolasyon (oyun içi arazi ile birebir aynı köşegen: (i+1,j)-(i,j+1))
function triAt(x, z) {
  const fx = clamp((x - X0) / CELL, 0, HW - 1.0001), fz = clamp((z - Z0) / CELL, 0, HH - 1.0001);
  const i = Math.min(HW - 2, fx | 0), j = Math.min(HH - 2, fz | 0), u = fx - i, v = fz - j, k = j * HW + i;
  if (u + v <= 1) return H[k] * (1 - u - v) + H[k + 1] * u + H[k + HW] * v;
  return H[k + HW + 1] * (u + v - 1) + H[k + 1] * (1 - v) + H[k + HW] * (1 - u);
}

// ---------- 4) Alan sınıfları (köşe ızgarasında) + göller ----------
log('Alanlar…');
const G = new Uint8Array(HW * HH);
function fillPoly(rings, fn) {
  let z0 = 1e9, z1 = -1e9;
  for (const r of rings) for (const p of r) { z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  const j0 = Math.max(0, Math.ceil((z0 - Z0) / CELL)), j1 = Math.min(HH - 1, Math.floor((z1 - Z0) / CELL));
  for (let j = j0; j <= j1; j++) {
    const z = Z0 + j * CELL, xs = [];
    for (const r of rings) for (let i = 0, q = r.length - 1; i < r.length; q = i++) {
      const a = r[i], b = r[q];
      if (a[1] > z !== b[1] > z) xs.push(a[0] + ((z - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    xs.sort((a, b) => a - b);
    for (let s = 0; s + 1 < xs.length; s += 2) {
      const i0 = Math.max(0, Math.ceil((xs[s] - X0) / CELL)), i1 = Math.min(HW - 1, Math.floor((xs[s + 1] - X0) / CELL));
      for (let i = i0; i <= i1; i++) fn(j * HW + i);
    }
  }
}
const polyArea = (p) => { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] - p[i][0]) * (p[j][1] + p[i][1]); return a / 2; };
const order = { 7: 0, 2: 1, 1: 2, 3: 3, 5: 4, 4: 5, 6: 6 };
rawAreas.sort((a, b) => order[a.c] - order[b.c]);
const ovParks = [];
for (const a of rawAreas) {
  const p = ptsOf(a.refs);
  if (p.length < 4) continue;
  fillPoly([p], (k) => { G[k] = a.c; });
  if (a.c >= 1 && a.c <= 3) {
    const ar = Math.abs(polyArea(p));
    if (ar > 4000 && inArea(p[0][0], p[0][1])) ovParks.push({ c: a.c, n: a.name || '', p });
  }
}
// Göl/baraj
const waters = [];
for (const w of rawWater) {
  const rings = w.rings.map(ptsOf).filter((r) => r.length >= 4);
  if (!rings.length) continue;
  const ar = Math.abs(polyArea(rings[0]));
  if (ar < 250) continue;
  const c = rings[0][0];
  if (!inArea(c[0], c[1])) continue;
  if (sdAt(c[0], c[1]) < -20 && rings[0].every((p) => sdAt(p[0], p[1]) < 2)) continue; // zaten deniz
  const hs = rings[0].map((p) => triAt(p[0], p[1])).sort((a, b) => a - b);
  let lev = hs[Math.floor(hs.length * 0.15)];
  if (ar > 2e6 && lev < 4) lev = 0.02;
  lev = Math.max(0.02, lev - 0.25);
  waters.push({ rings, lev, ar });
  fillPoly(rings, (k) => { if (vSD[k] > 0 || lev > 0.3) { H[k] = Math.min(H[k], lev - 1.6); G[k] = 8; } });
}

// ---------- 5) Yol ağı ----------
log('Yol ağı…');
let X = [], Z = [], Y = [];
const idxOf = new Map();
const newNode = (x, z) => { X.push(x); Z.push(z); Y.push(0); return X.length - 1; };
const ways = [];
for (const r of rawRoads) {
  const t = r.t;
  const rail = !t.highway ? RAILS[t.railway] : 0;
  let nd = [];
  for (const ref of r.refs) {
    const i = nodeIdx(ref);
    if (i < 0) continue;
    if (!inArea(nX[i], nZ[i], 30)) { if (nd.length > 1) push(nd); nd = []; continue; }
    // ray ve karayolu düğümleri ayrı kotlanır
    const key = rail ? -ref : ref;
    let q = idxOf.get(key);
    if (q === undefined) { q = newNode(nX[i], nZ[i]); idxOf.set(key, q); }
    if (nd[nd.length - 1] !== q) nd.push(q);
  }
  if (nd.length > 1) push(nd);
  function push(list) {
    let w, k, slope;
    if (rail) { k = rail; w = rail === 7 ? 2.4 : 4.2; slope = 0.035; } else {
      [w, k, slope] = ROAD[t.highway];
      const lanes = parseInt(t.lanes, 10);
      const tw = parseFloat(t.width);
      if (k <= 2 && lanes > 0 && lanes < 9) w = Math.max(k === 2 ? 5.4 : 6, lanes * (k === 0 ? 3.5 : 3.2) + (k === 0 ? 1.6 : 0.8));
      else if (tw > 2 && tw < 30 && k >= 2) w = tw;
      w = Math.min(w, 24);
    }
    let ow = t.oneway === 'yes' || t.oneway === '1' || t.oneway === 'true' || t.junction === 'roundabout' || t.junction === 'circular' || t.highway === 'motorway' || t.highway === 'motorway_link' ? 1 : 0;
    if (t.oneway === 'no') ow = 0;
    let nodes = list;
    if (t.oneway === '-1') { nodes = list.slice().reverse(); ow = 1; }
    const br = Boolean(t.bridge && t.bridge !== 'no');
    ways.push({ n: nodes, w: Math.round(w * 10) / 10, k, slope, ow, br, layer: parseInt(t.layer, 10) || (br ? 1 : 0), name: t.name || '', bname: t['bridge:name'] || '', rail });
  }
}
// Kavşak dereceleri (yalnız karayolu)
function degrees() {
  const deg = new Uint8Array(X.length);
  for (const w of ways) if (!w.rail) for (let i = 1; i < w.n.length; i++) { deg[w.n[i - 1]]++; deg[w.n[i]]++; }
  return deg;
}
let deg = degrees();
// Kavşak başına en geniş iki yol (kırpma mesafesi için)
const jw = new Map();
ways.forEach((w, wi) => {
  if (w.rail) return;
  for (const n of w.n) if (deg[n] >= 3) { let a = jw.get(n); if (!a) jw.set(n, (a = [])); a.push(wi); }
});
const trimAt = (n, wi) => {
  if (deg[n] < 3) return 0;
  let m = 0;
  for (const q of jw.get(n)) if (q !== wi || jw.get(n).length === 1) { if (ways[q].k <= 4) m = Math.max(m, ways[q].w / 2); }
  return m ? Math.min(14, m + 1.6) : 0;
};
// Kavşak kırpma noktaları + sıklaştırma (≤13 m)
ways.forEach((w, wi) => {
  const out = [w.n[0]];
  for (let i = 1; i < w.n.length; i++) {
    const a = w.n[i - 1], b = w.n[i];
    const L = Math.hypot(X[b] - X[a], Z[b] - Z[a]);
    const cuts = [];
    if (!w.rail) {
      const ta = trimAt(a, wi), tb = trimAt(b, wi);
      if (ta && L > ta + 2) cuts.push(ta);
      if (tb && L > tb + 2 && (!cuts.length || L - tb > cuts[0] + 1.5)) cuts.push(L - tb);
    }
    const marks = [0, ...cuts, L];
    const ds = [];
    for (let q = 1; q < marks.length; q++) {
      const s0 = marks[q - 1], s1 = marks[q], st = Math.max(1, Math.ceil((s1 - s0) / 13));
      for (let s = 1; s <= st; s++) ds.push(s0 + ((s1 - s0) * s) / st);
    }
    ds.pop();
    for (const d of ds) out.push(newNode(X[a] + ((X[b] - X[a]) * d) / L, Z[a] + ((Z[b] - Z[a]) * d) / L));
    out.push(b);
  }
  w.n = out;
});
deg = degrees();
const NN = X.length;
// Segmentler
let sa = [], sb = [], sw = [];
ways.forEach((w, wi) => { w.s0 = sa.length; for (let i = 1; i < w.n.length; i++) { sa.push(w.n[i - 1]); sb.push(w.n[i]); sw.push(wi); } });
const NS = sa.length;
X = Float64Array.from(X); Y = Float64Array.from(Y); Z = Float64Array.from(Z);
sa = Uint32Array.from(sa); sb = Uint32Array.from(sb); sw = Uint32Array.from(sw);
const sHw = new Float32Array(NS), sRoad = new Uint8Array(NS); // yarı genişlik, zemin karayolu mu
for (let s = 0; s < NS; s++) { const w = ways[sw[s]]; sHw[s] = w.w / 2; sRoad[s] = !w.rail && !w.br && w.k <= 3 ? 1 : 0; }
log(`düğüm ${NN}, segment ${NS}`);
// Komşuluk (CSR)
const adjS = new Uint32Array(NN + 1);
for (let s = 0; s < NS; s++) { adjS[sa[s] + 1]++; adjS[sb[s] + 1]++; }
for (let i = 0; i < NN; i++) adjS[i + 1] += adjS[i];
const adj = new Uint32Array(NS * 2), fillP = adjS.slice();
for (let s = 0; s < NS; s++) { adj[fillP[sa[s]]++] = s; adj[fillP[sb[s]]++] = s; }
const other = (s, n) => (sa[s] === n ? sb[s] : sa[s]);
const slen = new Float32Array(NS);
for (let s = 0; s < NS; s++) slen[s] = Math.max(0.5, Math.hypot(X[sa[s]] - X[sb[s]], Z[sa[s]] - Z[sb[s]]));

// Taban kotları
const free = new Uint8Array(NN);   // yalnız köprü segmentlerine bağlı
const onBr = new Uint8Array(NN);
for (let n = 0; n < NN; n++) {
  let all = true, any = false;
  for (let q = adjS[n]; q < adjS[n + 1]; q++) { if (ways[sw[adj[q]]].br) any = true; else all = false; }
  free[n] = any && all && adjS[n + 1] - adjS[n] > 1 ? 1 : 0;
  onBr[n] = any ? 1 : 0;
  const sd = sdAt(X[n], Z[n]);
  Y[n] = sd < 4 ? Math.max(1.6, triAt(X[n], Z[n])) : Math.max(1.5, triAt(X[n], Z[n]));
}
// Yol profilini yumuşat (DEM gürültüsü): 10 geçiş
for (let pass = 0; pass < 10; pass++) {
  const nyA = new Float32Array(NN);
  for (let n = 0; n < NN; n++) {
    let s = Y[n] * 0.06, w = 0.06;
    for (let q = adjS[n]; q < adjS[n + 1]; q++) { const e = adj[q], m = other(e, n), g = 1 / slen[e]; s += Y[m] * g; w += g; }
    nyA[n] = free[n] ? Y[n] : 0.4 * Y[n] + 0.6 * (s / w);
  }
  for (let n = 0; n < NN; n++) Y[n] = nyA[n];
}
// Köprü iç düğümleri: uçlar arasında doğrusal (Laplace)
const freeList = [];
for (let n = 0; n < NN; n++) if (free[n]) freeList.push(n);
log(`köprü iç düğümü ${freeList.length}`);
function solveFree(iter) {
  for (let it = 0; it < iter; it++) {
    for (const n of it & 1 ? freeList : freeList.slice().reverse()) {
      let s = 0, w = 0;
      for (let q = adjS[n]; q < adjS[n + 1]; q++) { const e = adj[q], g = 1 / slen[e]; s += Y[other(e, n)] * g; w += g; }
      Y[n] += 1.75 * (s / w - Y[n]);
    }
  }
}
{
  // ilk tahmin: uzun köprülerde hızlı yakınsama için zincir boyu ağırlıklı BFS
  const rev = freeList.slice().reverse();
  for (let it = 0; it < 1200; it++) for (const n of it & 1 ? freeList : rev) {
    let s = 0, w = 0;
    for (let q = adjS[n]; q < adjS[n + 1]; q++) { const e = adj[q], g = 1 / slen[e]; s += Y[other(e, n)] * g; w += g; }
    Y[n] += 1.7 * (s / w - Y[n]);
  }
}
// Su üstü açıklık kısıtları
const BIG = [ // [lat, lon, yarıçap, tabliye kotu]
  [41.0455, 29.0340, 1100, 62], [41.0911, 29.0615, 1100, 62], [41.2027, 29.1125, 1500, 64],
  [41.0440, 28.9425, 800, 21], [41.0227, 28.9663, 450, 12.5], [41.0242, 28.9650, 260, 6.2], [41.0202, 28.9733, 330, 4.6],
];
const bigXZ = BIG.map(([la, lo, r, h]) => [...toXZ(la, lo), r, h]);
const need = new Float32Array(NN).fill(-1);
for (let s = 0; s < NS; s++) {
  if (!ways[sw[s]].br) continue;
  for (const n of [sa[s], sb[s]]) {
    const sd = sdAt(X[n], Z[n]);
    if (sd > -3) continue;
    let h = 3.6;
    for (const [bx, bz, r, hh] of bigXZ) if (Math.hypot(X[n] - bx, Z[n] - bz) < r) { if (hh > 7 && sd > -25 && hh < 30) continue; h = hh === 12.5 && ways[sw[s]].rail !== 6 ? h : hh; if (h === hh) break; }
    need[n] = Math.max(need[n], h);
  }
}
// Kaldırma: hedef kottan eğim sınırıyla grafikte yay
class Heap {
  constructor() { this.a = []; }
  push(v, n) { const a = this.a; a.push([v, n]); let i = a.length - 1; while (i) { const p = (i - 1) >> 1; if (a[p][0] >= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() { const a = this.a, r = a[0], l = a.pop(); if (a.length) { a[0] = l; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= a.length) break; if (c + 1 < a.length && a[c + 1][0] > a[c][0]) c++; if (a[i][0] >= a[c][0]) break; [a[c], a[i]] = [a[i], a[c]]; i = c; } } return r; }
}
function liftFrom(list) {
  const hp = new Heap(), best = new Map();
  for (const [n, v] of list) if (v > Y[n] + 0.02) { hp.push(v, n); best.set(n, Math.max(best.get(n) ?? -1, v)); }
  let cnt = 0;
  while (hp.a.length) {
    const [v, n] = hp.pop();
    if (v < (best.get(n) ?? -1) - 1e-6) continue;
    if (v <= Y[n] + 0.01) continue;
    Y[n] = v; cnt++;
    for (let q = adjS[n]; q < adjS[n + 1]; q++) {
      const e = adj[q], m = other(e, n), w = ways[sw[e]];
      const nv = v - slen[e] * (w.br ? w.slope * 0.6 : w.slope);
      if (nv > Y[m] + 0.02 && nv > (best.get(m) ?? -1)) { best.set(m, nv); hp.push(nv, m); }
    }
  }
  return cnt;
}
{
  const l = [];
  for (let n = 0; n < NN; n++) if (need[n] > 0) l.push([n, need[n]]);
  log(`su üstü köprü düğümü ${l.length}, kaldırılan ${liftFrom(l)}`);
}
// Kesişim kısıtları (üst geçit)
const SC = 40;
const gkey = (i, j) => (i + 5000) * 20011 + (j + 5000);
const GX0 = Math.floor(X0 / SC) - 2, GZ0 = Math.floor(Z0 / SC) - 2, GW = Math.ceil((X1 - X0) / SC) + 5, GH = Math.ceil((Z1 - Z0) / SC) + 5;
const gStart = new Uint32Array(GW * GH + 1);
let gItems;
{
  const each = (fn) => {
    for (let s = 0; s < NS; s++) {
      const x0 = Math.min(X[sa[s]], X[sb[s]]), x1 = Math.max(X[sa[s]], X[sb[s]]), z0 = Math.min(Z[sa[s]], Z[sb[s]]), z1 = Math.max(Z[sa[s]], Z[sb[s]]);
      for (let i = Math.floor(x0 / SC); i <= Math.floor(x1 / SC); i++) for (let j = Math.floor(z0 / SC); j <= Math.floor(z1 / SC); j++) {
        const a = i - GX0, b = j - GZ0;
        if (a >= 0 && b >= 0 && a < GW && b < GH) fn(b * GW + a, s);
      }
    }
  };
  each((c) => gStart[c + 1]++);
  for (let i = 0; i < GW * GH; i++) gStart[i + 1] += gStart[i];
  gItems = new Uint32Array(gStart[GW * GH]);
  const p = gStart.slice();
  each((c, s) => { gItems[p[c]++] = s; });
}
const NOSEG = new Uint32Array(0);
const segCell = (i, j) => { const a = i - GX0, b = j - GZ0; if (a < 0 || b < 0 || a >= GW || b >= GH) return NOSEG; const c = b * GW + a; return gStart[c] === gStart[c + 1] ? NOSEG : gItems.subarray(gStart[c], gStart[c + 1]); };
function crossT(s, q) {
  const ax = X[sa[s]], az = Z[sa[s]], bx = X[sb[s]] - ax, bz = Z[sb[s]] - az, cx = X[sa[q]], cz = Z[sa[q]], dx = X[sb[q]] - cx, dz = Z[sb[q]] - cz;
  const den = bx * dz - bz * dx;
  if (Math.abs(den) < 1e-6) return null;
  const t = ((cx - ax) * dz - (cz - az) * dx) / den, u = ((cx - ax) * bz - (cz - az) * bx) / den;
  return t >= -0.02 && t <= 1.02 && u >= -0.02 && u <= 1.02 ? [t, u] : null;
}
const crossings = [];
for (let s = 0; s < NS; s++) {
  const w = ways[sw[s]];
  if (!w.br) continue;
  const seen = new Set();
  const mx = (X[sa[s]] + X[sb[s]]) / 2, mz = (Z[sa[s]] + Z[sb[s]]) / 2;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of segCell(Math.floor(mx / SC) + i, Math.floor(mz / SC) + j)) {
    if (seen.has(q) || sw[q] === sw[s]) continue;
    seen.add(q);
    const wq = ways[sw[q]];
    if (wq.layer >= w.layer && wq.br) continue;
    if (wq.layer >= w.layer) continue;
    if (sa[q] === sa[s] || sa[q] === sb[s] || sb[q] === sa[s] || sb[q] === sb[s]) continue;
    const c = crossT(s, q);
    if (c) crossings.push([w.layer, s, q, c[1]]);
  }
}
crossings.sort((a, b) => a[0] - b[0]);
log(`üst geçit kesişimi ${crossings.length}`);
for (const L of [...new Set(crossings.map((c) => c[0]))]) {
  for (let rep = 0; rep < 2; rep++) {
    const l = [];
    for (const [lay, s, q, u] of crossings) {
      if (lay !== L) continue;
      const yb = Y[sa[q]] + (Y[sb[q]] - Y[sa[q]]) * u;
      const clear = ways[sw[q]].rail ? 6.4 : ways[sw[q]].k >= 5 ? 3.2 : 5.6;
      l.push([sa[s], yb + clear], [sb[s], yb + clear]);
    }
    liftFrom(l);
  }
}
// Eğim yumuşatma: kaldırılmış bölgelerde hafif
for (let pass = 0; pass < 3; pass++) for (let n = 0; n < NN; n++) {
  if (adjS[n + 1] - adjS[n] !== 2) continue;
  const e1 = adj[adjS[n]], e2 = adj[adjS[n] + 1], a = other(e1, n), b = other(e2, n);
  const mid = (Y[a] * slen[e2] + Y[b] * slen[e1]) / (slen[e1] + slen[e2]);
  Y[n] = 0.6 * Y[n] + 0.4 * Math.max(mid, need[n]);
}

// Yan yana/üst üste binen paralel yolların (bölünmüş cadde vb.) kotlarını eşitle
log('Paralel yol kotları…');
const seenS = new Uint32Array(NS);
let stampS = 0;
for (let pass = 0; pass < 3; pass++) {
  const ny2 = new Float32Array(NN).fill(NaN);
  for (let n = 0; n < NN; n++) {
    if (onBr[n]) continue;
    let hw = 0;
    for (let q = adjS[n]; q < adjS[n + 1]; q++) if (sRoad[adj[q]]) hw = Math.max(hw, sHw[adj[q]]);
    if (!hw) continue;
    const ci = Math.floor(X[n] / SC), cj = Math.floor(Z[n] / SC);
    let sum = 0, wt = 0;
    stampS++;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of segCell(ci + i, cj + j)) {
      if (!sRoad[q] || seenS[q] === stampS || sa[q] === n || sb[q] === n) continue;
      seenS[q] = stampS;
      const ax = X[sa[q]], az = Z[sa[q]], dx = X[sb[q]] - ax, dz = Z[sb[q]] - az, t = clamp(((X[n] - ax) * dx + (Z[n] - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const d = Math.hypot(X[n] - ax - dx * t, Z[n] - az - dz * t), lim = hw + sHw[q] + 0.8;
      if (d > lim) continue;
      const y = Y[sa[q]] + (Y[sb[q]] - Y[sa[q]]) * t;
      if (Math.abs(y - Y[n]) > 2.6) continue;
      const g = 1.15 - d / lim;
      sum += y * g; wt += g;
    }
    if (wt > 0) ny2[n] = 0.5 * Y[n] + 0.5 * (sum / wt);
  }
  for (let n = 0; n < NN; n++) if (ny2[n] === ny2[n]) Y[n] = ny2[n];
  for (let n = 0; n < NN; n++) {
    if (onBr[n] || adjS[n + 1] - adjS[n] !== 2) continue;
    const e1 = adj[adjS[n]], e2 = adj[adjS[n] + 1], a = other(e1, n), b = other(e2, n);
    Y[n] = 0.6 * Y[n] + 0.4 * ((Y[a] * slen[e2] + Y[b] * slen[e1]) / (slen[e1] + slen[e2]));
  }
}

// ---------- 6) Araziyi yollara uydur ----------
log('Arazi yollara uyduruluyor…');
function fit(x, z, target, lower, raise) {
  const fx = (x - X0) / CELL, fz = (z - Z0) / CELL;
  if (fx < 0 || fz < 0 || fx >= HW - 1 || fz >= HH - 1) return;
  const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * HW + i;
  let ks, w;
  if (u + v <= 1) { ks = [k, k + 1, k + HW]; w = [1 - u - v, u, v]; } else { ks = [k + HW + 1, k + 1, k + HW]; w = [u + v - 1, 1 - v, 1 - u]; }
  const t = H[ks[0]] * w[0] + H[ks[1]] * w[1] + H[ks[2]] * w[2];
  let d = target - t;
  if (d < 0 ? !lower : !raise) return;
  if (d > 0) d *= 0.6;
  const sum = w[0] * w[0] + w[1] * w[1] + w[2] * w[2];
  for (let q = 0; q < 3; q++) {
    if (vSD[ks[q]] < 8 && (d > 0 || vSD[ks[q]] <= 0)) continue;
    H[ks[q]] += (d * w[q]) / sum;
    if (vSD[ks[q]] > 5 && H[ks[q]] < 0.75) H[ks[q]] = 0.75;
  }
}
for (let it = 0; it < 7; it++) {
  const raise = it < 3;
  for (let s = 0; s < NS; s++) {
    const w = ways[sw[s]], a = sa[s], b = sb[s], hw = w.w / 2 + (w.k <= 2 ? 3.2 : 1);
    if ((w.k === 4 || w.k === 5) && !w.br) continue;
    const dx = (X[b] - X[a]) / slen[s], dz = (Z[b] - Z[a]) / slen[s];
    const st = Math.max(1, Math.ceil(slen[s] / 5));
    for (let q = 0; q < st; q++) {
      const f = (q + 0.5) / st, x = X[a] + (X[b] - X[a]) * f, z = Z[a] + (Z[b] - Z[a]) * f, y = Y[a] + (Y[b] - Y[a]) * f;
      if (w.br) { for (const o of [-hw, 0, hw]) fit(x - dz * o, z + dx * o, y - 0.9, true, false); continue; }
      for (const o of [-hw, 0, hw]) {
        const px = x - dz * o, pz = z + dx * o;
        const t = raise ? triAt(px, pz) : 0;
        fit(px, pz, y - 0.16, true, raise && y - t < 3.5);
      }
    }
  }
}

for (let k = 0; k < H.length; k++) if (vSD[k] > 9 && G[k] !== 8 && H[k] < 1.25) H[k] = 1.25;
// Kıyı bandında suya batmış çukur kalmasın
for (let k = 0; k < H.length; k++) if (vSD[k] > 3 && G[k] !== 8 && H[k] < 0.6) H[k] = 0.6;
// Yaya yolları ve patikalar araziye örtülür (duvar gibi yükselmesin)
for (let n = 0; n < NN; n++) {
  let soft = true, any = false;
  for (let q = adjS[n]; q < adjS[n + 1]; q++) { const w = ways[sw[adj[q]]]; any = true; if (w.br || w.k < 4 || w.rail) soft = false; }
  if (any && soft) Y[n] = Math.max(1.35, triAt(X[n], Z[n]) + 0.07);
}

// ---------- 7) Binalar ----------
log('Binalar…');
const buildings = [];
const mosques = [];
const HIST = (x, z) => (x > -4900 && x < 1300 && z > -3300 && z < 1500) || Math.hypot(x - 250, z + 2700) < 1300 || Math.hypot(x - 3300, z + 2300) < 900 || Math.hypot(x - 4300, z - 1500) < 900;
function defaultHeight(ar, hist, r) {
  if (ar < 35) return 2.9 + r * 0.8;
  if (ar < 70) return hist ? 8 + Math.floor(r * 3) * 3 : 4.2 + Math.floor(r * 3) * 3;
  if (ar < 700) return hist ? 9.8 + Math.floor(r * 3.6) * 3.1 : 9.6 + Math.floor(r * 4.2) * 3.1;
  if (ar < 2500) return 7 + Math.floor(r * 4) * 3.1;
  return 8 + r * 5;
}
const churchRe = /church|cathedral|chapel|synagogue|monastery/;
const ringClean = (p) => { const o = []; for (const q of p) { const l = o[o.length - 1]; if (!l || Math.hypot(l[0] - q[0], l[1] - q[1]) > 0.25) o.push(q); } if (o.length > 1 && Math.hypot(o[0][0] - o[o.length - 1][0], o[0][1] - o[o.length - 1][1]) < 0.25) o.pop(); return o; };
function obb(p) {
  let best = null;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1.2) continue;
    const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const q of p) { const u = q[0] * ux + q[1] * uz, v = -q[0] * uz + q[1] * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const ar = (u1 - u0) * (v1 - v0);
    if (!best || ar < best.ar) best = { ar, ux, uz, u0, u1, v0, v1 };
  }
  if (!best) return null;
  const { ux, uz, u0, u1, v0, v1 } = best, uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
  return { x: uc * ux - vc * uz, z: uc * uz + vc * ux, ang: Math.atan2(uz, ux), hu: (u1 - u0) / 2, hv: (v1 - v0) / 2, ar: best.ar };
}
const MINARETS = [[/Süleymaniye Cam/, 4], [/Çamlıca Camii/, 6], [/Sultan ?[Aa]hmet Cam/, 6], [/^(Fatih|Yavuz Sultan Selim|Şehzadebaşı|Beyazıt|Eyüp Sultan|Büyük Mecidiye|Mihrimah|Nuruosmaniye|Yeni Cami|Taksim|Barbaros|Ataşehir Mimar)/, 2]];
const seenB = new Set();
for (const b of rawBuildings) {
  if (b.member && memberOuter.has(b.id)) continue;
  if (seenB.has(b.id)) continue;
  seenB.add(b.id);
  const t = b.t;
  if (t.building === 'roof' || t.building === 'bridge' || t.location === 'underground' || Number(t.layer) < 0) continue;
  const p = ringClean(ptsOf(b.refs));
  if (p.length < 3) continue;
  let cx = 0, cz = 0;
  for (const q of p) { cx += q[0]; cz += q[1]; }
  cx /= p.length; cz /= p.length;
  if (!inArea(cx, cz)) continue;
  const ar = Math.abs(polyArea(p));
  if (ar < 12) continue;
  // dalgakıran/mendirek: OSM'de bazen bina etiketli olur
  if (ar > 800) {
    const o = obb(p);
    if (o && Math.max(o.hu, o.hv) > 100 && ar / (2 * Math.max(o.hu, o.hv)) < 26 && p.filter((q) => sdAt(q[0], q[1]) < 14).length > p.length * 0.6) continue;
  }
  const worship = t.amenity === 'place_of_worship' || t.building === 'mosque';
  const isMosque = t.building === 'mosque' || (worship && (t.religion === 'muslim' || /[Cc]ami|[Mm]escid/.test(t.name || '')));
  let h = parseFloat(t.height), lv = parseFloat(t['building:levels']);
  const r = hash(b.id % 2147483647), r2 = hash((b.id * 7 + 13) % 2147483647);
  const hist = HIST(cx, cz);
  if (!(h > 1.5)) h = lv > 0 ? lv * 3.15 + 0.9 : defaultHeight(ar, hist, r);
  h = clamp(h, 2.6, 290);
  let style = hist ? 0 : 1;
  if (t.historic || churchRe.test(t.building + (t.amenity || '') + (t.religion === 'christian' ? 'church' : '')) || /castle|palace|ruins|tower/.test(t.building) || worship) style = 3;
  else if (h > 36 || (/office|commercial|hotel/.test(t.building) && h > 20)) style = 2;
  else if (/industrial|warehouse|hangar|depot|retail|stadium|supermarket/.test(t.building) || ar > 3500) style = 4;
  else if (!hist && r2 < 0.16 && h > 12) style = 2 + (r > 0.6 ? 0 : -1);
  // yan yana üst düşen küçük kulübeler
  if (t.building === 'shed' || t.building === 'hut' || t.building === 'kiosk' || t.building === 'garage') { h = Math.min(h, 3.2); style = 4; }
  if (isMosque && ar > 110 && !/apartments|school|yes_no/.test(t.building)) {
    const o = obb(p);
    if (o && o.hu > 4 && o.hv > 4 && ar / o.ar > 0.42) {
      let mn = ar < 900 ? 1 : 2;
      for (const [re, c] of MINARETS) if (re.test(t.name || '')) { mn = c; if (c > 2 || ar > 300) break; }
      let base = Infinity;
      for (const q of p) base = Math.min(base, triAt(q[0], q[1]));
      mosques.push({ x: o.x, z: o.z, ang: o.ang, hu: o.hu, hv: o.hv, y: Math.max(1.2, base), mn, ar, n: t.name || '', r });
      buildings.push({ p, ar, cx, cz, mosque: true });
      continue;
    }
  }
  const holes = (b.holes || []).map((q) => ringClean(ptsOf(q))).filter((q) => q.length >= 3 && Math.abs(polyArea(q)) > 20);
  buildings.push({ p, ar, cx, cz, h, style, holes, r, mosque: false });
}
rawBuildings.length = 0; rawAreas.length = 0; rawRoads.length = 0;
// bina ızgarası
const BC = 30, bGrid = new Map();
function indexBuilding(b, i) {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const q of b.p) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); }
  b.bb = [x0, x1, z0, z1];
  for (let a = Math.floor(x0 / BC); a <= Math.floor(x1 / BC); a++) for (let c = Math.floor(z0 / BC); c <= Math.floor(z1 / BC); c++) {
    const k = gkey(a, c); let l = bGrid.get(k); if (!l) bGrid.set(k, (l = [])); l.push(i);
  }
}
buildings.forEach(indexBuilding);
function inRing(x, z, p) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
function buildingAt(x, z) {
  for (const i of bGrid.get(gkey(Math.floor(x / BC), Math.floor(z / BC))) || []) {
    const b = buildings[i];
    if (b.drop || x < b.bb[0] || x > b.bb[1] || z < b.bb[2] || z > b.bb[3]) continue;
    if (inRing(x, z, b.p) && !(b.holes || []).some((h) => inRing(x, z, h))) return i;
  }
  return -1;
}
log(`bina ${buildings.length}, cami ${mosques.length}`);
// OSM'de çizilmemiş binalar: Microsoft Global ML Building Footprints (ODbL)
{
  const dir = path.join(CACHE, 'msb');
  let added = 0, seen = 0;
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter((q) => q.endsWith('.gz')) : []) {
    const buf = zlib.gunzipSync(fs.readFileSync(path.join(dir, f)));
    let o = 0;
    while (o < buf.length) {
      let e = buf.indexOf(10, o);
      if (e < 0) e = buf.length;
      const line = buf.toString('latin1', o, e);
      o = e + 1;
      const ci = line.indexOf('[[[');
      if (ci < 0) continue;
      const m0 = line.substr(ci + 3, 60).split(/[,\]]/), lon0 = +m0[0], lat0 = +m0[1];
      const [fx, fz] = toXZ(lat0, lon0);
      if (!inArea(fx, fz)) continue;
      seen++;
      const hm = /"height":\s*(-?[\d.]+)/.exec(line);
      const ring = line.slice(ci + 2, line.indexOf(']]', ci) + 1).match(/-?[\d.]+/g);
      let p = [];
      for (let i = 0; i + 1 < ring.length; i += 2) p.push(toXZ(+ring[i + 1], +ring[i]));
      p = ringClean(p);
      if (p.length < 3 || p.length > 60) continue;
      const ar = Math.abs(polyArea(p));
      if (ar < 28 || ar > 16000) continue;
      let cx = 0, cz = 0;
      for (const q of p) { cx += q[0]; cz += q[1]; }
      cx /= p.length; cz /= p.length;
      if (sdAt(cx, cz) < 4 || !inArea(cx, cz)) continue;
      // OSM (ya da önceki) bina ile çakışıyorsa atla
      let hit = buildingAt(cx, cz) >= 0;
      for (let i = 0; i < p.length && !hit; i++) {
        const a = p[i], b = p[(i + 1) % p.length];
        hit = buildingAt(a[0] * 0.92 + cx * 0.08, a[1] * 0.92 + cz * 0.08) >= 0 || buildingAt((a[0] + b[0]) * 0.46 + cx * 0.08, (a[1] + b[1]) * 0.46 + cz * 0.08) >= 0;
      }
      if (!hit) for (const i of bGrid.get(gkey(Math.floor(cx / BC), Math.floor(cz / BC))) || []) { const b = buildings[i]; if (inRing(b.cx, b.cz, p)) { hit = true; break; } }
      if (hit) continue;
      const id = Math.round(cx * 7 + cz * 13), r = hash(id), r2 = hash(id * 31 + 7), hist = HIST(cx, cz);
      let h = hm ? +hm[1] : -1;
      if (!(h > 2)) h = defaultHeight(ar, hist, r);
      let style = hist ? 0 : 1;
      if (h > 36) style = 2; else if (ar > 2200) style = 4; else if (!hist && r2 < 0.1 && h > 12) style = 2;
      buildings.push({ p, ar, cx, cz, h: clamp(h, 2.6, 200), style, holes: [], r, mosque: false, ms: true });
      indexBuilding(buildings[buildings.length - 1], buildings.length - 1);
      added++;
    }
    log(`  ${f}: aday ${seen}, eklenen ${added}`);
  }
}

// Yol-bina çakışmaları: küçük bina yolu kesiyorsa bina, servis yolu binadan geçiyorsa segment atılır
const segDrop = new Uint8Array(NS);
let bd = 0, sd0 = 0;
for (let s = 0; s < NS; s++) {
  const w = ways[sw[s]];
  if (w.br) {
    // köprü/viyadük altındaki binalar tabliyeyi delmesin (OSM'de köprü ayakları da "bina" olabiliyor)
    const dx = (X[sb[s]] - X[sa[s]]) / slen[s], dz = (Z[sb[s]] - Z[sa[s]]) / slen[s];
    for (const f of [0, 0.35, 0.7]) for (const o of [-w.w / 2 - 1.5, -w.w / 4, w.w / 4, w.w / 2 + 1.5]) {
      const i = buildingAt(X[sa[s]] + dx * slen[s] * f - dz * o, Z[sa[s]] + dz * slen[s] * f + dx * o);
      if (i < 0) continue;
      const b = buildings[i], lim = Y[sa[s]] + (Y[sb[s]] - Y[sa[s]]) * f - 1.8;
      let base = Infinity;
      for (const q of b.p) base = Math.min(base, triAt(q[0], q[1]));
      base += 2.4;
      if (b.mosque) continue;
      if (base + 3 > lim) { b.drop = true; bd++; } else if (base + b.h > lim) b.h = lim - base;
    }
    continue;
  }
  if (w.rail) continue;
  if (w.k <= 4) {
    // uydu kaynaklı bina yola taşıyorsa bina atılır (yol kesilmez/daralmaz)
    const dx = (X[sb[s]] - X[sa[s]]) / slen[s], dz = (Z[sb[s]] - Z[sa[s]]) / slen[s];
    for (const f of [0.15, 0.5, 0.85]) for (const o of [-w.w * 0.5, 0, w.w * 0.5]) {
      const i = buildingAt(X[sa[s]] + dx * slen[s] * f - dz * o, Z[sa[s]] + dz * slen[s] * f + dx * o);
      if (i >= 0 && buildings[i].ms) { buildings[i].drop = true; bd++; }
    }
  }
  for (const f of [0.1, 0.5, 0.9]) {
    const i = buildingAt(X[sa[s]] + (X[sb[s]] - X[sa[s]]) * f, Z[sa[s]] + (Z[sb[s]] - Z[sa[s]]) * f);
    if (i < 0) continue;
    if (w.k <= 2 && buildings[i].ar < 2500) { buildings[i].drop = true; bd++; } else { segDrop[s] = 1; sd0++; break; }
  }
}
log(`yolu kesen bina ${bd} atıldı, binaya giren segment ${sd0} atıldı`);

// Dar tarihî sokaklar: binaya taşan yolu gerçek boşluğa göre daralt
let narrowed = 0;
for (const w of ways) {
  if (w.rail || w.br || w.k === 0 || w.k > 4) continue;
  const free = [];
  for (let i = 1; i < w.n.length; i++) {
    const s = w.s0 + i - 1, a = sa[s], b = sb[s];
    if (segDrop[s]) continue;
    const dx = (X[b] - X[a]) / slen[s], dz = (Z[b] - Z[a]) / slen[s];
    for (const f of [0.25, 0.75]) {
      const x = X[a] + (X[b] - X[a]) * f, z = Z[a] + (Z[b] - Z[a]) * f;
      let c = w.w / 2;
      for (const g of [1, -1]) {
        let o = w.w / 2;
        while (o > 1.3 && buildingAt(x + dz * g * o, z - dx * g * o) >= 0) o -= 0.4;
        c = Math.min(c, o);
      }
      free.push(c);
    }
  }
  if (!free.length) continue;
  free.sort((p, q) => p - q);
  const c = free[Math.floor(free.length * 0.06)] * 2;
  if (c < w.w - 0.3) { w.w = Math.max(2.8, Math.round((c - 0.2) * 10) / 10); narrowed++; }
}
log(`daraltılan yol ${narrowed}`);

// ---------- 8) Segment bayrakları: 1 sol kaldırım, 2 sağ kaldırım, 4 şerit çizgisi, 8 kavşak içi ----------
log('Kaldırım bayrakları…');
const flags = new Uint8Array(NS);
function nearOther(x, z, y, s, pad) {
  const ci = Math.floor(x / SC), cj = Math.floor(z / SC);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const list = segCell(ci + i, cj + j);
    if (!list) continue;
    for (const q of list) {
      if (q === s || segDrop[q]) continue;
      const w = ways[sw[q]];
      if (w.k === 5 || w.k === 7) continue;
      if (sw[q] === sw[s]) { if (Math.abs(q - s) < 6) continue; } else {
        // derece-2 bağlantı (aynı yolun devamı)
        const sh = sa[q] === sa[s] || sa[q] === sb[s] ? sa[q] : sb[q] === sa[s] || sb[q] === sb[s] ? sb[q] : -1;
        if (sh >= 0 && deg[sh] === 2) continue;
      }
      const ax = X[sa[q]], az = Z[sa[q]], dx = X[sb[q]] - ax, dz = Z[sb[q]] - az;
      const L2 = dx * dx + dz * dz || 1;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / L2, 0, 1);
      const ex = x - ax - dx * t, ez = z - az - dz * t, r = w.w / 2 + pad;
      if (ex * ex + ez * ez < r * r && Math.abs(Y[sa[q]] + (Y[sb[q]] - Y[sa[q]]) * t - y) < 3) return true;
    }
  }
  return false;
}
for (let s = 0; s < NS; s++) {
  const w = ways[sw[s]];
  if (w.rail || w.k > 4 || segDrop[s]) continue;
  const a = sa[s], b = sb[s], dx = (X[b] - X[a]) / slen[s], dz = (Z[b] - Z[a]) / slen[s];
  let f = 0;
  const mx = (X[a] + X[b]) / 2, mz = (Z[a] + Z[b]) / 2, my = (Y[a] + Y[b]) / 2;
  if (!nearOther(mx, mz, my, s, 0.8)) f |= 4;
  // sol = yönün solu: (dz, -dx)
  for (const [bit, sg] of [[1, 1], [2, -1]]) {
    let ok = true;
    for (const o of [w.w / 2 + 0.5, w.w / 2 + 1.5]) {
      for (const t of [0.12, 0.5, 0.88]) {
        const x = X[a] + (X[b] - X[a]) * t + dz * sg * o, z = Z[a] + (Z[b] - Z[a]) * t - dx * sg * o;
        if ((!w.br && (sdAt(x, z) < 0.5 || buildingAt(x, z) >= 0)) || nearOther(x, z, my, s, 0.1)) { ok = false; break; }
      }
      if (!ok) break;
    }
    if (ok) f |= bit;
  }
  if (deg[a] >= 3 || deg[b] >= 3) f |= 8;
  flags[s] = f;
}

// ---------- 9) Karolara dağıt ----------
log('Karolar…');
const tiles = new Map();
const tkey = (x, z) => `${Math.floor(x / TILE)}_${Math.floor(z / TILE)}`;
function tileAt(x, z) {
  const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE);
  if (tx < TX0 || tx > TX1 || tz < TZ0 || tz > TZ1) return null;
  const k = `${tx}_${tz}`;
  let t = tiles.get(k);
  if (!t) tiles.set(k, (t = { tx, tz, b: [], r: [], j: [], rl: [], m: [], wa: [], pi: [], cl: [], wl: [], poi: [] }));
  return t;
}
const rel = (t, pts) => { const o = []; for (const q of pts) o.push(dm(q[0] - t.tx * TILE), dm(q[1] - t.tz * TILE)); return o; };
for (const b of buildings) {
  if (b.mosque || b.drop) continue;
  const t = tileAt(b.cx, b.cz);
  if (!t) continue;
  let base = Infinity, mean = 0;
  for (const q of b.p) { const y = triAt(q[0], q[1]); base = Math.min(base, y); mean += y; }
  b.y = Math.max(0.8, Math.min(mean / b.p.length, base + 2.4));
  const o = { s: b.style, y: dm(b.y), h: dm(b.h), p: rel(t, b.p) };
  if (b.holes.length) o.i = b.holes.map((h) => rel(t, h));
  t.b.push(o);
}
for (const m of mosques) {
  const t = tileAt(m.x, m.z);
  if (t) t.m.push([dm(m.x - t.tx * TILE), dm(m.z - t.tz * TILE), dm(m.y), Math.round(m.ang * 1000), dm(m.hu), dm(m.hv), m.mn, Math.round(m.r * 1000)]);
}
const ovRoads = [];
// Kavşak düğümlerinde yüzey eğimi (komşulardan en küçük kareler düzlemi)
const gradCache = new Map();
function gradAt(n) {
  let g = gradCache.get(n);
  if (g) return g;
  let xx = 1e-3, zz = 1e-3, xz = 0, xy = 0, zy = 0;
  for (let q = adjS[n]; q < adjS[n + 1]; q++) {
    const e = adj[q], w = ways[sw[e]];
    if (w.rail || w.k > 4) continue;
    const m = other(e, n), dx = X[m] - X[n], dz = Z[m] - Z[n], dy = Y[m] - Y[n], i = w.w / (slen[e] * slen[e]);
    xx += dx * dx * i; zz += dz * dz * i; xz += dx * dz * i; xy += dx * dy * i; zy += dz * dy * i;
  }
  const r = 0.05 * (xx + zz); xx += r; zz += r;
  const det = xx * zz - xz * xz;
  g = [clamp((xy * zz - zy * xz) / det, -0.14, 0.14), clamp((zy * xx - xy * xz) / det, -0.14, 0.14)];
  gradCache.set(n, g);
  return g;
}
for (const w of ways) {
  let run = null, curT = null;
  const flush = () => { if (run && run.n.length > 1) emit(w, run, curT); run = null; };
  for (let i = 1; i < w.n.length; i++) {
    const s = w.s0 + i - 1, a = w.n[i - 1], b = w.n[i];
    if (segDrop[s]) { flush(); continue; }
    const t = tileAt((X[a] + X[b]) / 2, (Z[a] + Z[b]) / 2);
    if (t !== curT) flush();
    curT = t;
    if (!t) continue;
    if (!run) run = { n: [a], f: [], prev: i > 1 ? w.n[i - 2] : -1 };
    run.n.push(b); run.f.push(flags[s]); run.next = i + 1 < w.n.length ? w.n[i + 1] : -1;
  }
  flush();
}
function emit(w, run, t) {
  const p = [];
  for (const n of run.n) p.push(dm(X[n] - t.tx * TILE), dm(Y[n]), dm(Z[n] - t.tz * TILE));
  const ox = t.tx * TILE, oz = t.tz * TILE;
  const o = { w: w.w, k: w.k, p };
  if (w.br) o.br = 1;
  if (w.rail) { t.rl.push(o); return; }
  if (w.ow) o.ow = 1;
  if (w.name) o.n = w.name;
  o.f = run.f.join('');
  if (run.f.some((q) => q > 9)) o.f = run.f.map((q) => q.toString(16)).join('');
  const gr = [];
  run.n.forEach((n, i) => { if (deg[n] >= 3) { const [gx, gz] = gradAt(n); gr.push(i, Math.round(gx * 1000), Math.round(gz * 1000)); } });
  if (gr.length) o.g = gr;
  if (run.prev >= 0) o.a = [dm(X[run.prev] - ox), dm(Z[run.prev] - oz)];
  if (run.next >= 0) o.z = [dm(X[run.next] - ox), dm(Z[run.next] - oz)];
  t.r.push(o);
}
// Kavşak diskleri
{
  const mw = new Float32Array(NN);
  for (let s = 0; s < NS; s++) {
    const w = ways[sw[s]];
    if (w.rail || w.k > 4 || segDrop[s]) continue;
    for (const n of [sa[s], sb[s]]) { if (w.w > mw[n]) mw[n] = w.w; }
  }
  for (let n = 0; n < NN; n++) {
    if (!mw[n]) continue;
    let need2 = deg[n] !== 2;
    if (!need2) {
      // farklı yolların birleştiği derece-2 köşe (açı varsa)
      const e1 = adj[adjS[n]], e2 = adj[adjS[n] + 1];
      if (e2 !== undefined && sw[e1] !== sw[e2]) need2 = true;
    }
    if (!need2) continue;
    // ikinci en geniş yol yarıçapı: disk ana yoldan taşmasın
    const ws = [];
    for (let q = adjS[n]; q < adjS[n + 1]; q++) { const w = ways[sw[adj[q]]]; if (!w.rail && w.k <= 4 && !segDrop[adj[q]]) ws.push([w.w, w.k]); }
    ws.sort((a, b) => b[0] - a[0]);
    if (!ws.length) continue;
    const [rw, rk] = ws.length >= 2 ? ws[1] : ws[0];
    const rad = rw / 2;
    const t = tileAt(X[n], Z[n]);
    const [gx, gz] = gradAt(n);
    if (t) t.j.push(dm(X[n] - t.tx * TILE), dm(Y[n]), dm(Z[n] - t.tz * TILE), dm(rad), rk, Math.round(gx * 1000), Math.round(gz * 1000));
  }
}
// Göller
const bigWater = [];
for (const w of waters) {
  if (w.ar > 150000) { bigWater.push({ y: dm(w.lev), r: w.rings.map((r) => r.flatMap((q) => [Math.round(q[0]), Math.round(q[1])])) }); continue; }
  let cx = 0, cz = 0; for (const q of w.rings[0]) { cx += q[0]; cz += q[1]; }
  const t = tileAt(cx / w.rings[0].length, cz / w.rings[0].length);
  if (t) t.wa.push({ y: dm(w.lev), r: w.rings.map((r) => rel(t, r)) });
}
// İskele/rıhtım
for (const pr of rawPiers) {
  const p = ptsOf(pr.refs);
  if (p.length < 2) continue;
  const closed = pr.refs[0] === pr.refs[pr.refs.length - 1] && p.length > 3;
  const t = tileAt(p[0][0], p[0][1]);
  if (t) t.pi.push({ c: closed ? 1 : 0, w: pr.w || 3, p: rel(t, p) });
}
// Kıyı duvarı parçaları
for (const p of coastLines) {
  let run = null, cur = null;
  const flush = () => { if (run && run.length > 1 && cur) cur.cl.push(rel(cur, run)); run = null; };
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const st = Math.max(1, Math.ceil(L / 60));
    for (let q = 0; q < st; q++) {
      const c = [a[0] + ((b[0] - a[0]) * q) / st, a[1] + ((b[1] - a[1]) * q) / st], d = [a[0] + ((b[0] - a[0]) * (q + 1)) / st, a[1] + ((b[1] - a[1]) * (q + 1)) / st];
      const t = tileAt((c[0] + d[0]) / 2, (c[1] + d[1]) / 2);
      if (t !== cur) flush();
      cur = t;
      if (!t) continue;
      if (!run) run = [c];
      run.push(d);
    }
  }
  flush();
}
// Surlar
for (const refs of rawWalls) {
  const p = ptsOf(refs);
  for (let i = 1; i < p.length; i++) {
    const t = tileAt((p[i - 1][0] + p[i][0]) / 2, (p[i - 1][1] + p[i][1]) / 2);
    if (t) t.wl.push(rel(t, [p[i - 1], p[i]]));
  }
}
// POI
function poiCategory(t) {
  if (t.railway === 'tram_stop' || t.railway === 'station' || t.railway === 'halt') return 'tram';
  if (t.amenity === 'ferry_terminal') return 'ferry';
  if (t.historic || t.tourism === 'attraction' || t.tourism === 'viewpoint') return 'landmark';
  if (t.tourism === 'museum' || /theatre|cinema|place_of_worship/.test(t.amenity || '')) return 'culture';
  if (t.tourism === 'hotel') return 'hotel';
  if (/cafe|restaurant|fast_food|tea/.test(t.amenity || '')) return 'food';
  return 'service';
}
const pois = [];
for (const q of poiNodes) {
  if (!inArea(q.x, q.z)) continue;
  pois.push({ x: Math.round(q.x), z: Math.round(q.z), n: q.t.name, c: poiCategory(q.t) });
}

// ---------- 10) Tramvay / tren hatları ----------
log('Raylı hatlar…');
function stitch(kind, minLen) {
  const segsW = ways.filter((w) => w.rail === kind).map((w) => ({ n: w.n.slice(), ow: w.ow }));
  const ends = new Map();
  const addEnd = (n, i) => { let a = ends.get(n); if (!a) ends.set(n, (a = new Set())); a.add(i); };
  segsW.forEach((s, i) => { addEnd(s.n[0], i); addEnd(s.n[s.n.length - 1], i); });
  const used = new Set(), lines = [];
  const dirAt = (list, end) => { const L = list.length; const [a, b] = end ? [list[L - 2], list[L - 1]] : [list[1], list[0]]; const l = Math.hypot(X[b] - X[a], Z[b] - Z[a]) || 1; return [(X[b] - X[a]) / l, (Z[b] - Z[a]) / l]; };
  const idx = segsW.map((_, i) => i).sort((a, b) => segsW[b].n.length - segsW[a].n.length);
  for (const i0 of idx) {
    if (used.has(i0)) continue;
    used.add(i0);
    let line = segsW[i0].n.slice();
    for (const atEnd of [true, false]) {
      for (;;) {
        const e = atEnd ? line[line.length - 1] : line[0];
        const d = dirAt(line, atEnd);
        let best = -1, bs = 0.55, bl = null;
        for (const j of ends.get(e) || []) {
          if (used.has(j)) continue;
          let l = segsW[j].n; if (l[0] !== e) l = l.slice().reverse();
          if (l[0] !== e) continue;
          const g = [X[l[1]] - X[l[0]], Z[l[1]] - Z[l[0]]], gl = Math.hypot(g[0], g[1]) || 1;
          const c = (d[0] * g[0] + d[1] * g[1]) / gl;
          if (c > bs) { bs = c; best = j; bl = l; }
        }
        if (best < 0) break;
        used.add(best);
        line = atEnd ? line.concat(bl.slice(1)) : bl.slice(1).reverse().concat(line);
      }
    }
    let L = 0;
    for (let i = 1; i < line.length; i++) L += Math.hypot(X[line[i]] - X[line[i - 1]], Z[line[i]] - Z[line[i - 1]]);
    if (L >= minLen) lines.push({ n: line, L });
  }
  return lines.sort((a, b) => b.L - a.L);
}
// Tramvay kotu: yol üstündeyse yol kotu
function roadYNear(x, z, r, preferBridge) {
  let best = null, bd2 = 1e9;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of segCell(Math.floor(x / SC) + i, Math.floor(z / SC) + j)) {
    const w = ways[sw[q]];
    if (w.rail || w.k > 4 || (preferBridge && !w.br)) continue;
    const ax = X[sa[q]], az = Z[sa[q]], dx = X[sb[q]] - ax, dz = Z[sb[q]] - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t) - w.w / 2;
    if (d < r && d < bd2) { bd2 = d; best = Y[sa[q]] + (Y[sb[q]] - Y[sa[q]]) * t; }
  }
  return best;
}
for (const w of ways) if (w.rail === 7) for (const n of w.n) {
  const ry = roadYNear(X[n], Z[n], w.br ? 16 : 3, w.br);
  if (ry !== null) Y[n] = ry + 0.03;
}
for (let pass = 0; pass < 2; pass++) for (const w of ways) if (w.rail === 7) for (let i = 1; i < w.n.length - 1; i++) Y[w.n[i]] = 0.5 * Y[w.n[i]] + 0.25 * (Y[w.n[i - 1]] + Y[w.n[i + 1]]);
// ray karo verisini güncel kotla yeniden yaz
for (const t of tiles.values()) t.rl = [];
for (const w of ways) if (w.rail) {
  let run = null, curT = null;
  const flush = () => { if (run && run.n.length > 1) emit(w, run, curT); run = null; };
  for (let i = 1; i < w.n.length; i++) {
    const a = w.n[i - 1], b = w.n[i], t = tileAt((X[a] + X[b]) / 2, (Z[a] + Z[b]) / 2);
    if (t !== curT) flush();
    curT = t;
    if (!t) continue;
    if (!run) run = { n: [a], f: [], prev: -1 };
    run.n.push(b); run.f.push(0); run.next = -1;
  }
  flush();
}
const stops = poiNodes.filter((q) => q.t.railway === 'tram_stop' || q.t.railway === 'station' || q.t.railway === 'halt');
const lineOut = [];
for (const [kind, minLen, max] of [[7, 500, 24], [6, 2500, 16]]) {
  for (const l of stitch(kind, minLen).slice(0, max)) {
    const p = [], st = [];
    let acc = 0;
    const cum = [];
    l.n.forEach((n, i) => { if (i) acc += Math.hypot(X[n] - X[l.n[i - 1]], Z[n] - Z[l.n[i - 1]]); cum.push(acc); p.push(dm(X[n]), dm(Y[n]), dm(Z[n])); });
    for (const s of stops) {
      let bi = -1, b2 = 28;
      for (let i = 0; i < l.n.length; i++) { const d = Math.hypot(X[l.n[i]] - s.x, Z[l.n[i]] - s.z); if (d < b2) { b2 = d; bi = i; } }
      if (bi >= 0 && !st.some((q) => Math.abs(q[0] - cum[bi]) < 120)) st.push([Math.round(cum[bi]), s.t.name]);
    }
    const mid = l.n[l.n.length >> 1];
    // T2 Nostaljik (Taksim–Tünel) ve Kadıköy–Moda
    const inIst = l.n.every((n) => X[n] > -450 && X[n] < 1000 && Z[n] < -2400 && Z[n] > -3700);
    const inModa = l.n.every((n) => Math.hypot(X[n] - 4250, Z[n] - 1900) < 1500);
    lineOut.push({ kind, nost: kind === 7 && (inIst || inModa) ? 1 : 0, p, stops: st.sort((a, b) => a[0] - b[0]), L: Math.round(l.L), mid: [Math.round(X[mid]), Math.round(Z[mid])] });
  }
}
log('hatlar:', lineOut.map((l) => `${l.kind === 7 ? 'T' : 'R'}${l.nost ? 'n' : ''}:${(l.L / 1000).toFixed(1)}km/${l.stops.length}durak`).join(' '));
// Vapur hatları
const ferries = [];
for (const f of rawFerries) {
  const p = ptsOf(f.refs);
  if (p.length < 2) continue;
  let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  if (L < 700 || !p.every((q) => inArea(q[0], q[1]))) continue;
  // karadan geçen hat olmasın (uçlar hariç)
  let bad = 0, tot = 0, s = 0;
  for (let i = 1; i < p.length; i++) { const sl = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); for (let q = 0; q < sl; q += 20) { const f1 = q / sl; s = sdAt(p[i - 1][0] + (p[i][0] - p[i - 1][0]) * f1, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * f1); tot++; if (s > 12) bad++; } }
  if (bad / tot > 0.03) continue;
  ferries.push({ n: f.name, L: Math.round(L), p: p.flatMap((q) => [Math.round(q[0]), Math.round(q[1])]) });
}
log(`vapur hattı ${ferries.length}`);

// ---------- 11) Yaz ----------
log('Yazılıyor…');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'farb'), { recursive: true });
const written = [];
let bytes = 0;
for (let tx = TX0; tx <= TX1; tx++) for (let tz = TZ0; tz <= TZ1; tz++) {
  const i0 = (tx - TX0) * CELLS, j0 = (tz - TZ0) * CELLS;
  let land = false;
  const h = Buffer.alloc(N * N * 2), g = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = (j0 + j) * HW + i0 + i; const v = H[k]; if (vSD[k] > 0) land = true; h.writeInt16LE(Math.round(v * 20), (j * N + i) * 2); g.push(G[k]); }
  const t = tiles.get(`${tx}_${tz}`);
  if (!land && !(t && (t.r.length || t.b.length || t.pi.length))) continue;
  let rle = '';
  for (let i = 0; i < g.length;) { let q = i; while (q < g.length && g[q] === g[i]) q++; rle += `${q - i}${'abcdefghij'[g[i]]}`; i = q; }
  const o = { tx, tz, h: h.toString('base64'), g: rle };
  if (t) for (const k of ['b', 'r', 'j', 'rl', 'm', 'wa', 'pi', 'cl', 'wl']) if (t[k].length) o[k] = t[k];
  const s = JSON.stringify(o);
  bytes += s.length;
  fs.writeFileSync(path.join(OUT, `${tx}_${tz}.json`), s);
  written.push(`${tx}_${tz}`);
}
log(`${written.length} karo, ${(bytes / 1e6).toFixed(1)} MB`);
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ origin: ORIGIN, tile: TILE, n: N, range: [TX0, TX1, TZ0, TZ1], tiles: written }));

// Uzak arazi: 125 m ızgara
{
  const ST = 12, w = Math.floor((HW - 1) / ST) + 1, hh = Math.floor((HH - 1) / ST) + 1;
  const buf = Buffer.alloc(8 + w * hh * 3);
  buf.writeUInt16LE(w, 0); buf.writeUInt16LE(hh, 2); buf.writeInt16LE(X0 / 10, 4); buf.writeInt16LE(Z0 / 10, 6);
  for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) {
    const k = j * ST * HW + i * ST, q = j * w + i;
    let mn = H[k];
    buf.writeInt16LE(dm(mn), 8 + q * 2);
    buf[8 + w * hh * 2 + q] = vSD[k] <= 0 ? 9 : G[k];
  }
  fs.writeFileSync(path.join(OUT, 'far.bin'), buf);
}
// Uzak bina kütleleri: 2 km sektör; kayıt: x,z (dm/2?) int16 (sektöre göre, 0.1 m → 20000), y dm, hu, hv (dm), ang (mrad), h (dm), renk
{
  const sec = new Map();
  for (const b of buildings) {
    if (b.drop || b.mosque) continue;
    if (b.ar < 85 && b.h < 22) continue;
    const o = obb(b.p);
    if (!o) continue;
    const f = Math.sqrt(clamp(b.ar / o.ar, 0.3, 1));
    const k = `${Math.floor(b.cx / 2000)}_${Math.floor(b.cz / 2000)}`;
    let a = sec.get(k); if (!a) sec.set(k, (a = []));
    a.push([b, o, f]);
  }
  for (const [k, a] of sec) {
    const [sx, sz] = k.split('_').map(Number);
    // karo sırasına göre diz (oyunda 500 m'lik parça olarak gizlenebilsin)
    a.sort((p, q) => (Math.floor(p[0].cx / 500) - Math.floor(q[0].cx / 500)) || (Math.floor(p[0].cz / 500) - Math.floor(q[0].cz / 500)));
    const buf = Buffer.alloc(a.length * 16);
    a.forEach(([b, o, f], i) => {
      const q = i * 16;
      buf.writeInt16LE(clamp(dm(o.x - sx * 2000), -32000, 32000), q); buf.writeInt16LE(clamp(dm(o.z - sz * 2000), -32000, 32000), q + 2);
      buf.writeInt16LE(dm(b.y), q + 4); buf.writeUInt16LE(dm(b.h), q + 6);
      buf.writeUInt16LE(Math.min(65000, dm(o.hu * f)), q + 8); buf.writeUInt16LE(Math.min(65000, dm(o.hv * f)), q + 10);
      buf.writeInt16LE(Math.round(o.ang * 1000), q + 12); buf[q + 14] = b.style; buf[q + 15] = Math.floor(b.r * 255);
    });
    fs.writeFileSync(path.join(OUT, 'farb', `${k}.bin`), buf);
  }
  fs.writeFileSync(path.join(OUT, 'farb', 'index.json'), JSON.stringify([...sec.keys()]));
}
// Tüneller: aynı gövdedeki parçaları birleştir, iki ağzın konum/yönünü ver
const tunnels = [];
{
  const segs = rawTunnels.map((q) => { const rev = q.t.oneway === '-1'; const ow = q.t.oneway === 'yes' || rev || q.t.highway.startsWith('motorway') ? 1 : 0; return { refs: rev ? q.refs.slice().reverse() : q.refs.slice(), ow, name: q.t['tunnel:name'] || q.t.name || '', k: ROAD[q.t.highway][1] }; });
  const st = new Map(), en = new Map();
  segs.forEach((q, i) => { const a = q.refs[0], b = q.refs[q.refs.length - 1]; (st.get(a) || st.set(a, []).get(a)).push(i); (en.get(b) || en.set(b, []).get(b)).push(i); });
  const used = new Set();
  segs.forEach((q, i) => {
    if (used.has(i)) return;
    used.add(i);
    let refs = q.refs, name = q.name;
    for (let g = 0; g < 60; g++) { const nx = (st.get(refs[refs.length - 1]) || []).filter((j) => !used.has(j)); if (nx.length !== 1) break; used.add(nx[0]); refs = refs.concat(segs[nx[0]].refs.slice(1)); name = name || segs[nx[0]].name; }
    for (let g = 0; g < 60; g++) { const pv = (en.get(refs[0]) || []).filter((j) => !used.has(j)); if (pv.length !== 1) break; used.add(pv[0]); refs = segs[pv[0]].refs.concat(refs.slice(1)); name = name || segs[pv[0]].name; }
    const p = ptsOf(refs);
    if (p.length < 2) return;
    let L = 0;
    for (let j = 1; j < p.length; j++) L += Math.hypot(p[j][0] - p[j - 1][0], p[j][1] - p[j - 1][1]);
    if (L < 60) return;
    const A = idxOf.get(refs[0]), B = idxOf.get(refs[refs.length - 1]);
    if (A === undefined || B === undefined) return; // iki ucu da açık yola bağlanmalı
    const mk = (n, a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [dm(X[n]), dm(Y[n]), dm(Z[n]), Math.round(((b[0] - a[0]) / l) * 1000), Math.round(((b[1] - a[1]) / l) * 1000)]; };
    const n = p.length;
    tunnels.push({ n: name, L: Math.round(L), ow: q.ow, k: q.k, a: mk(A, p[0], p[1]), b: mk(B, p[n - 1], p[n - 2]) });
  });
  log(`tünel ${tunnels.length}`);
}
fs.writeFileSync(path.join(OUT, 'lines.json'), JSON.stringify({ lines: lineOut, ferries, water: bigWater, tunnels }));
// Köprü gövdeleri (asma köprüler ve Galata için eksen)
{
  const want = { 403255158: '15temmuz', 403376607: 'fsm', 1011426485: 'yss', 280961352: 'galata', 619249707: 'ataturk' };
  const o = {};
  for (const b of rawBridges) {
    if (!want[b.id]) continue;
    const p = ringClean(ptsOf(b.refs)), q = obb(p);
    const u = q.hu >= q.hv;
    o[want[b.id]] = { x: Math.round(q.x * 10) / 10, z: Math.round(q.z * 10) / 10, ang: u ? q.ang : q.ang + Math.PI / 2, half: Math.round(Math.max(q.hu, q.hv)), wid: Math.round(Math.min(q.hu, q.hv) * 2) };
  }
  fs.writeFileSync(path.join(OUT, 'bridges.json'), JSON.stringify(o));
  log('köprüler', JSON.stringify(o));
}
// Harita özeti
{
  const simp = (p, eps) => { // Douglas-Peucker
    if (p.length < 3) return p;
    const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1;
    const st = [[0, p.length - 1]];
    while (st.length) {
      const [a, b] = st.pop(); let m = -1, md = eps;
      const dx = p[b][0] - p[a][0], dz = p[b][1] - p[a][1], L = Math.hypot(dx, dz) || 1;
      for (let i = a + 1; i < b; i++) { const d = Math.abs((p[i][0] - p[a][0]) * dz - (p[i][1] - p[a][1]) * dx) / L; if (d > md) { md = d; m = i; } }
      if (m > 0) { keep[m] = 1; st.push([a, m], [m, b]); }
    }
    return p.filter((_, i) => keep[i]);
  };
  for (const w of ways) {
    if (w.rail || w.k > 2) continue;
    const isMinor = w.k === 2 && w.w < 8;
    if (isMinor) continue;
    const p = simp(w.n.map((n) => [X[n], Z[n]]), 6);
    ovRoads.push({ k: w.k, ...(w.br ? { br: 1 } : {}), p: p.flatMap((q) => [Math.round(q[0]), Math.round(q[1])]) });
  }
  const trams = lineOut.filter((l) => l.kind === 7).map((l) => { const p = []; for (let i = 0; i < l.p.length; i += 3) p.push([l.p[i] / 10, l.p[i + 2] / 10]); return simp(p, 4).flatMap((q) => [Math.round(q[0]), Math.round(q[1])]); });
  const rank = { landmark: 0, ferry: 1, culture: 2, tram: 3, hotel: 5, food: 6, service: 7 };
  const hot = pois.filter((p) => rank[p.c] <= 3).slice(0, 3000).concat(pois.filter((p) => rank[p.c] > 3 && Math.hypot(p.x, p.z + 1500) < 5000).slice(0, 2500));
  fs.writeFileSync(path.join(OUT, 'map_overview.json'), JSON.stringify({ origin: ORIGIN, range: [X0, Z0, X1, Z1], roads: ovRoads, trams, pois: hot }));
  // Harita altlığı (1 px = 41.7 m… sokak dokusu dahil 20.8 m)
  const PW = (HW - 1) / 2 + 1, PH = (HH - 1) / 2 + 1, PC = CELL * 2;
  const png = new PNG({ width: PW, height: PH });
  const dens = new Uint8Array(PW * PH);
  for (const b of buildings) { if (b.drop) continue; const i = Math.round((b.cx - X0) / PC), j = Math.round((b.cz - Z0) / PC); if (i >= 0 && j >= 0 && i < PW && j < PH) dens[j * PW + i] = Math.min(255, dens[j * PW + i] + 60); }
  for (let q = 0; q < PW * PH; q++) {
    const pi = q % PW, pj = (q / PW) | 0, i = pi * 2, j = pj * 2, k = j * HW + i;
    let c;
    if (vSD[k] <= 0 || G[k] === 8) c = [16, 42, 72];
    else {
      const sh = i > 1 && j > 1 ? clamp((H[k] - H[k - 2 * HW - 2]) * 2.2, -14, 14) : 0;
      c = G[k] === 2 ? [38, 66, 50] : G[k] === 1 || G[k] === 6 ? [46, 82, 56] : G[k] === 3 ? [44, 70, 60] : G[k] === 7 ? [52, 66, 58] : [44, 52, 68];
      if (dens[q]) c = c.map((v) => v + dens[q] * 0.14);
      c = c.map((v) => clamp(v - sh, 0, 255));
    }
    png.data.set([c[0], c[1], c[2], 255], q * 4);
  }
  fs.writeFileSync(path.join(OUT, 'overview.png'), PNG.sync.write(png));
}
log('Bitti.');
