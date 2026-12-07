// Yol ağı v2 üretici. Mevcut karolara (public/tiles) dokunmaz; yanlarına public/tiles/net/{karo}.json yazar.
//   node --max-old-space-size=6000 scripts/build-net.mjs --range x0,x1,z0,z1   → yalnız bu karolar (pilot)
//   node scripts/build-net-all.mjs                                              → bütün harita (paralel bloklar; bunu --pad 2 ile çağırır)
//   --pad n                                                                    → çevredeki n karo da hesaplanır ama yazılmaz (blok sınırı v1 kalmasın)
//   --meta                                                                     → yalnız kimlik/katman/şerit, geometri yok
// Önce build-tiles, build-decks ve build-ramps çalışmış olmalı (rampaya inen yolların geometrisi değiştirilmez).
// Kaynak: .cache/osm/Istanbul.osm.pbf (karolarla aynı veri). Biçim: src/roadnet.js başı, YEDI_TEPE_ASAMA_3_RAPOR.md.
import fs from 'node:fs';
import path from 'node:path';
import { readRoads, makeMatcher, listTiles, TILE } from './net/osm.mjs';
import { junctionShape, finishShape } from './net/shape.mjs';
import { makeIndex, tileBuildings, footprints } from './net/bina.mjs';
import { CLASSES, isLink, roadsHash, normals, insertStations, guessLanes, packJunc } from '../src/roadnet.js';

const argv = process.argv.slice(2), opt = (k) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] ?? true : null; };
const DIR = 'public/tiles', OUT = process.env.OUT || path.join(DIR, 'net'), PBF = '.cache/osm/Istanbul.osm.pbf';
const metaOnly = argv.includes('--meta');
const t0 = Date.now(), log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const cm = (v) => Math.round(v * 100);
const ST = {}; // istatistik
const inc = (k, v = 1) => { ST[k] = (ST[k] || 0) + v; };

const all = listTiles(DIR), have = new Set(all);
let target;
if (argv.includes('--all')) target = all;
else {
  const [a, b, c, d] = String(opt('range') || '').split(',').map(Number);
  if (![a, b, c, d].every(Number.isFinite)) { console.error('Kullanım: --range x0,x1,z0,z1 ya da --all'); process.exit(1); }
  target = all.filter((k) => { const [x, z] = k.split('_').map(Number); return x >= a && x <= b && z >= c && z <= d; });
}
const around = (list, n) => { const o = new Set(list); for (const k of list) { const [x, z] = k.split('_').map(Number); for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) if (have.has(`${x + i}_${z + j}`)) o.add(`${x + i}_${z + j}`); } return o; };
const targetSet = around(target, Number(opt('pad')) || 0); // v2 hesaplanan karolar; yazılanlar yalnız target
// Komşu karolar da okunur: sınırdaki kavşak ve şerit geçişleri eksiksiz hesaplansın. Yalnız hedef karolar yazılır;
// hedef dışına uzanan değişiklik o karoda uygulanamayacağı için sınıra değen öğeler v1'de bırakılır (inTarget).
// Sıra hep karo listesinin sırası: komşu bloklar aynı kavşağı aynı sonuçla üretir.
const near1 = around([...targetSet], 1), load = all.filter((k) => near1.has(k));

log('OSM okunuyor…');
const osm = readRoads(PBF), match = makeMatcher(osm);
log(`OSM yol ${osm.ways.length}`);

// ---------- 1) Karo yolları + etiketler ----------
const roads = [], tiles = new Map();
const num = (s) => { const v = parseInt(s, 10); return v > 0 && v < 13 ? v : 0; };
function lanesOf(t, ow, dir, w) {
  const n = num(t.lanes), rev = dir < 0;
  let f = num(t['lanes:forward']), b = num(t['lanes:backward']);
  if (ow) return n ? [n, 0] : guessLanes(w, 1);
  if (!n && !f && !b) return guessLanes(w, 0);
  if (n && !f && !b) { if (n === 1) return [1, 1]; f = Math.ceil(n / 2); b = n - f; } else if (!f) f = Math.max(1, n - b); else if (!b) b = Math.max(1, n - f);
  return rev ? [b, f] : [f, b];
}
for (const key of load) {
  const d = JSON.parse(fs.readFileSync(path.join(DIR, `${key}.json`), 'utf8'));
  const ox = d.tx * TILE, oz = d.tz * TILE, T = { key, ox, oz, list: d.r || [], j: d.j || [], R: [], turns: [], meta: [] };
  tiles.set(key, T);
  if (!metaOnly) T.b = (d.b || []).filter((b) => b.p.length >= 6);
  const tIdx = (s) => { if (!s) return 0; let i = T.turns.indexOf(s); if (i < 0) i = T.turns.push(s) - 1; return i + 1; };
  T.list.forEach((r, ri) => {
    const n = r.p.length / 3, P = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) { P[i * 3] = ox + r.p[i * 3] / 10; P[i * 3 + 1] = r.p[i * 3 + 1] / 10; P[i * 3 + 2] = oz + r.p[i * 3 + 2] / 10; }
    // parçaların çoğunluğuna göre OSM yolu
    const vote = new Map();
    for (let i = 0; i < n - 1; i++) {
      const q = match(P[i * 3], P[i * 3 + 2], P[i * 3 + 3], P[i * 3 + 5], r.k), L = Math.hypot(P[i * 3 + 3] - P[i * 3], P[i * 3 + 5] - P[i * 3 + 2]);
      if (!q) { inc('eslesmeyen_m', L); continue; }
      const k = q.wi * 2 + (q.dir > 0 ? 0 : 1);
      vote.set(k, (vote.get(k) || 0) + L);
    }
    let bk = -1, bv = 0;
    for (const [k, v] of vote) if (v > bv) { bv = v; bk = k; }
    const w = bk >= 0 ? osm.ways[bk >> 1] : null, dir = bk & 1 ? -1 : 1, t = w ? w.t : {};
    const layer = parseInt(t.layer, 10) || (t.bridge && t.bridge !== 'no' ? 1 : 0);
    const [nF, nB] = lanesOf(t, r.ow, dir, r.w);
    const tf = r.ow ? t['turn:lanes'] || t['turn:lanes:forward'] : dir > 0 ? t['turn:lanes:forward'] : t['turn:lanes:backward'], tb = r.ow ? '' : dir > 0 ? t['turn:lanes:backward'] : t['turn:lanes:forward'];
    const cls = Math.max(0, CLASSES.indexOf(t.highway || 'road'));
    const row = [w ? w.id : 0, cls, layer, nF, nB, tIdx(tf), tIdx(tb)];
    T.meta.push(row);
    inc('yol');
    if (!w) inc('eslesmeyen_yol');
    if (num(t.lanes)) inc('serit_etiketli'); if (tf || tb) inc('donus_etiketli'); if (layer) inc('katmanli'); if (isLink(cls)) inc('baglanti_yolu');
    if (r.k > 3) return;
    const R = { key, ri, k: r.k, w: r.w, ow: r.ow || 0, br: r.br || 0, tn: r.tn || 0, P, f: Uint8Array.from(r.f || '', (c) => parseInt(c, 16) || 0), cls, link: isLink(cls), layer, nF, nB, v: new Int32Array(n), hl: new Float64Array(n).fill(r.w / 2), hr: new Float64Array(n).fill(r.w / 2),
      dy: null, x: [], jn: null, hid: null, sh: null, a: r.a ? [ox + r.a[0] / 10, oz + r.a[1] / 10] : null, z: r.z ? [ox + r.z[0] / 10, oz + r.z[1] / 10] : null, changed: false, inT: targetSet.has(key) };
    if (R.f.length !== n - 1) R.f = new Uint8Array(n - 1);
    R.id = roads.length; roads.push(R); T.R[ri] = R;
  });
}
const houses = metaOnly ? () => false : footprints(tiles);
log(`karo ${load.size} (hedef ${target.length}), yol ${ST.yol}, araç yolu ${roads.length}, eşleşmeyen yol ${ST.eslesmeyen_yol || 0}`);

// ---------- Rampaya inen yollar: geometriye dokunma ----------
// world.js rampDepthAt ile aynı ölçüt: eksen rampa çizgisine ≤ 1 m, aynı kotta ve alçaltma > 2 cm. Çevresinde pay bırakılır.
const rampCell = 32, rampGrid = new Map();
for (const r of JSON.parse(fs.readFileSync(path.join(DIR, 'ramps.json'), 'utf8')).ramps) {
  let s = 0;
  for (let i = 3; i + 2 < r.p.length; i += 3) {
    const a = r.p.slice(i - 3, i).map((v) => v / 10), b = r.p.slice(i, i + 3).map((v) => v / 10), l = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const e = { a, b, l, s, D: r.D, L: r.L }; s += l;
    for (let x = Math.floor((Math.min(a[0], b[0]) - 12) / rampCell); x <= Math.floor((Math.max(a[0], b[0]) + 12) / rampCell); x++) for (let z = Math.floor((Math.min(a[2], b[2]) - 12) / rampCell); z <= Math.floor((Math.max(a[2], b[2]) + 12) / rampCell); z++) { const k = x * 100003 + z; (rampGrid.get(k) || rampGrid.set(k, []).get(k)).push(e); }
  }
}
// asma köprü yaklaşımları: oyun tabliye kotunu çalışırken yükseltir (world.js deckLift), kavşak kotu tutmaz → v1'de bırak
const deckList = JSON.parse(fs.readFileSync(path.join(DIR, 'decks.json'), 'utf8')).decks;
function nearRamp(x, y, z, lat = 1.5) {
  for (const b of deckList) { const rx = x - b.x, rz = z - b.z, c = Math.cos(b.ang), s = Math.sin(b.ang); if (Math.abs(rx * c + rz * s) < b.U + 25 && Math.abs(rz * c - rx * s) < b.V + 12) return true; }
  for (const e of rampGrid.get(Math.floor(x / rampCell) * 100003 + Math.floor(z / rampCell)) || []) {
    const dx = e.b[0] - e.a[0], dz = e.b[2] - e.a[2], t = clamp(((x - e.a[0]) * dx + (z - e.a[2]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    if (Math.hypot(x - e.a[0] - dx * t, z - e.a[2] - dz * t) > lat || Math.abs(e.a[1] + (e.b[1] - e.a[1]) * t - y) > 1.6) continue;
    const u = clamp(1 - (e.s + e.l * t) / e.L, 0, 1);
    if (e.D * u * u * (3 - 2 * u) > 0.02) return true;
  }
  return false;
}

// ---------- 2) Düğümler ----------
let NX, NY, NZ, INC;
const nodeMap = new Map();
function buildNodes() {
  NX = []; NY = []; NZ = []; INC = []; nodeMap.clear();
  for (const R of roads) for (let i = 0; i < R.P.length / 3; i++) {
    const x = R.P[i * 3], y = R.P[i * 3 + 1], z = R.P[i * 3 + 2], k = `${Math.round(x * 100)}_${Math.round(z * 100)}`;
    let a = nodeMap.get(k), n = -1;
    if (!a) nodeMap.set(k, (a = []));
    for (const q of a) if (Math.abs(NY[q] - y) < 1) { n = q; break; } // world.js navNode ile aynı: aynı yerde farklı kot ayrı düğüm
    if (n < 0) { n = NX.length; NX.push(x); NY.push(y); NZ.push(z); INC.push([]); a.push(n); }
    R.v[i] = n; INC[n].push(R, i);
  }
}
const deg = (n) => { let c = 0; const a = INC[n]; for (let q = 0; q < a.length; q += 2) { if (a[q + 1] > 0) c++; if (a[q + 1] < a[q].v.length - 1) c++; } return c; };
const armsOf = (n) => { const o = [], a = INC[n]; for (let q = 0; q < a.length; q += 2) { const R = a[q], i = a[q + 1]; if (i > 0) o.push({ R, i, d: -1 }); if (i < R.v.length - 1) o.push({ R, i, d: 1 }); } return o; };
// Koldan yürü: noktalar yürüyüş yönüne göre { x, y, z, s, l, r (sol / sağ yarı genişlik), R, i, n }. Derece-2 düğümlerden sonraki yola geçer.
// thru: kavşak/ayrım düğümlerinden de en düz devamla geçer (ana yol kenarını izlemek için).
function walk(arm, maxL, thru = false) {
  const out = [], seen = new Set();
  let { R, i, d } = arm, s = 0;
  const put = () => out.push({ x: R.P[i * 3], y: R.P[i * 3 + 1], z: R.P[i * 3 + 2], s, l: d > 0 ? R.hl[i] : R.hr[i], r: d > 0 ? R.hr[i] : R.hl[i], R, i, d, n: R.v[i] });
  put();
  for (;;) {
    const j = i + d;
    if (j < 0 || j >= R.v.length) break;
    const L = Math.hypot(R.P[j * 3] - R.P[i * 3], R.P[j * 3 + 2] - R.P[i * 3 + 2]);
    i = j; s += L; put();
    const n = R.v[i], g = deg(n);
    if (s >= maxL || seen.has(n)) { out.endNode = g !== 2 ? n : -1; return out; }
    seen.add(n);
    if (g === 2 && i + d >= 0 && i + d < R.v.length) continue;
    if (g !== 2 && !thru) { out.endNode = n; return out; }
    const p = out[out.length - 2], ux = R.P[i * 3] - p.x, uz = R.P[i * 3 + 2] - p.z, ul = Math.hypot(ux, uz) || 1;
    let best = null, bc = g === 2 ? -2 : 0.85;
    for (const a of armsOf(n)) {
      if (a.R === R && a.d === -d && a.i === i) continue;
      if (g !== 2 && a.R.link && !R.link) continue;
      const q = a.i + a.d, vx = a.R.P[q * 3] - NX[n], vz = a.R.P[q * 3 + 2] - NZ[n], c = (ux * vx + uz * vz) / ul / (Math.hypot(vx, vz) || 1) + (a.R === R ? 0.02 : 0);
      if (c > bc) { bc = c; best = a; }
    }
    if (!best) { out.endNode = n; return out; }
    if (best.R !== R || best.d !== d) { ({ R, i, d } = best); out[out.length - 1].next = { l: d > 0 ? R.hl[i] : R.hr[i], r: d > 0 ? R.hr[i] : R.hl[i], R, i, d }; }
  }
  out.endNode = deg(R.v[i]) === 2 ? -1 : R.v[i];
  return out;
}
const ptAt = (W, s) => { let q = 1; while (q < W.length - 1 && W[q].s < s) q++; const a = W[q - 1], b = W[q] || a, t = clamp((s - a.s) / (b.s - a.s || 1), 0, 1); return [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, a.y + (b.y - a.y) * t]; };
const armDir = (a, D = 12) => { const W = walk(a, D), p = ptAt(W, D), l = Math.hypot(p[0] - W[0].x, p[1] - W[0].z) || 1; return [(p[0] - W[0].x) / l, (p[1] - W[0].z) / l]; };

buildNodes();
// Hedef bölgenin dışına değiyor mu (o karo v1 çizileceği için orada değişiklik yapılamaz)
const outside = (R) => !R.inT;

// ---------- 3) Düğüm sınıfları ----------
const forks = [], juncs = new Map(); // n → küme kimliği
if (!metaOnly) {
  for (let n = 0; n < NX.length; n++) {
    if (deg(n) < 3) continue;
    const A = armsOf(n);
    for (const a of A) a.u = armDir(a);
    // en düz ana çift (bağlantı yolu olmayanlar önce)
    let main = null, bs = -1e9;
    for (let i = 0; i < A.length; i++) for (let j = i + 1; j < A.length; j++) {
      const c = A[i].u[0] * A[j].u[0] + A[i].u[1] * A[j].u[1];
      if (c > -0.86) continue;
      const s = -c * 4 + (A[i].R.link ? 0 : 1.5) + (A[j].R.link ? 0 : 1.5) + Math.min(A[i].R.w, A[j].R.w) * 0.06;
      if (s > bs) { bs = s; main = [A[i], A[j]]; }
    }
    let fork = !!main && A.length <= 5 && main.every((a) => a.R.k <= 2);
    if (fork) for (const a of A) {
      if (main.includes(a)) continue;
      const c = Math.max(...main.map((m) => m.u[0] * a.u[0] + m.u[1] * a.u[1]));
      if (c < 0.74 || !(a.R.link || (a.R.ow && a.R.k <= 1))) fork = false; // dar açıyla ayrılan bağlantı / tek yön kol
    }
    if (fork) forks.push({ n, A, main }); else juncs.set(n, n);
  }
  inc('ayrim_dugumu', forks.length); inc('kavsak_dugumu', juncs.size);
}
const forkAt = new Set(forks.map((f) => f.n));

// ---------- 4) Genişlik geçişleri (taper) ----------
// Geçiş geniş yolun içinde, düğüme doğru yapılır: dar yol değişmez, düğümde iki kenar aynı noktada buluşur.
// Ayrılma / katılmada (fark bağlantı yolundan geliyorsa) dar ana yol düğümden sonra genişletilir: bağlantı kaplaması onun kenarına yaslanır.
const tapers = [];
function taper(arm, from, to, kind, side = 0) { // side: bağlantı, koldan uzaklaşırken solda 1 / sağda 2
  const d = to - from; // düğümde toplam genişlik farkı (from → to), L boyunca 0'a iner
  const W = walk(arm, 70), avail = W[W.length - 1].s;
  const L = Math.min(avail * 0.95, clamp(Math.abs(d) * (arm.R.k <= 1 ? 12 : 6), arm.R.k <= 1 ? 25 : 8, 60));
  if (L < 3) { inc('gecis_kisa'); return false; }
  if (W.some((p) => p.s < L + 1 && outside(p.R))) { inc('gecis_v1_sinir'); return false; }
  if (W.some((p) => p.s < L + 1 && nearRamp(p.x, p.y, p.z))) { inc('gecis_v1_rampa'); return false; }
  const done = new Set();
  for (const p of W) for (const q of p.next ? [p, p.next] : [p]) {
    if (p.s > L) break;
    const id = q.R.id * 4096 + q.i;
    if (done.has(id)) continue;
    done.add(id);
    const e = (d / 2) * (1 - smooth(p.s / L));
    q.R.hl[q.i] += e; q.R.hr[q.i] += e; q.R.changed = true;
    const b = (q.R.tb ||= new Map()), o = b.get(q.i) || b.set(q.i, [q.R.w, q.R.w]).get(q.i); // üst üste binen geçişler: en dar / en geniş hedef
    o[0] = Math.min(o[0], to); o[1] = Math.max(o[1], to);
    if (side) (q.R.side ||= new Uint8Array(q.R.v.length))[q.i] = q.d > 0 || side === 3 ? side : 3 - side;
  }
  tapers.push({ n: arm.R.v[arm.i], L, d, kind });
  return true;
}
if (!metaOnly) {
  for (let n = 0; n < NX.length; n++) {
    const A = INC[n].length === 4 && deg(n) === 2 ? armsOf(n) : null;
    if (!A || A[0].R === A[1].R) continue;
    const [p, q] = A, dw = p.R.w - q.R.w;
    if (Math.abs(dw) < 0.15) continue;
    const u = armDir(p), v = armDir(q);
    if (u[0] * v[0] + u[1] * v[1] > -0.5) continue; // sert köşe: kavşak gibi, geçiş yok
    const wide = dw > 0 ? p : q, nar = dw > 0 ? q : p;
    inc(taper(wide, wide.R.w, nar.R.w, 'daralma') ? 'gecis_duz' : 'gecis_yapilamayan');
  }
  for (const f of forks) {
    const [p, q] = f.main, dw = p.R.w - q.R.w;
    if (Math.abs(dw) < 0.15) continue;
    const wide = dw > 0 ? p : q, nar = dw > 0 ? q : p;
    // bağlantı dar yolun tarafında mı (aynı yöne gidiyor)
    const side = f.A.filter((a) => !f.main.includes(a) && a.u[0] * nar.u[0] + a.u[1] * nar.u[1] > 0);
    if (side.length) {
      const grow = Math.min(Math.abs(dw), Math.max(...side.map((a) => a.R.w)) + 0.5);
      const sd = side.reduce((m, a) => m | (a.u[0] * nar.u[1] - a.u[1] * nar.u[0] > 0 ? 1 : 2), 0);
      const ok = taper(nar, nar.R.w, nar.R.w + grow, 'ayrim', sd);
      inc(ok ? 'gecis_ayrim' : 'gecis_yapilamayan');
      if (ok && Math.abs(dw) - grow > 0.15) taper(wide, wide.R.w, nar.R.w + grow, 'daralma');
    } else inc(taper(wide, wide.R.w, nar.R.w, 'daralma') ? 'gecis_duz' : 'gecis_yapilamayan');
  }
  // kısa yolda iki uçtan gelen geçişler toplanıp genişliği sıfıra indirebiliyordu (12 m yol 1,6 m'ye): hiçbir kesit hedeflerin dışına çıkmaz
  for (const R of roads) if (R.tb) for (const [i, [lo, hi]] of R.tb) { const w = R.hl[i] + R.hr[i], v = clamp(w, lo, hi); if (Math.abs(v - w) > 0.01) { R.hl[i] = R.hr[i] = v / 2; inc('gecis_sinirlanan'); } }
  log(`geçiş ${tapers.length}, ayrım ${forks.length}, kavşak düğümü ${juncs.size}`);
}

// ---------- 4b) Karşı yönlü komşu kaplamalar: üst üste biniyorsa aradaki çizgide buluşurlar ----------
const SG = 25;
function segGrid(test) {
  const g = new Map();
  for (const R of roads) for (let i = 0; i < R.v.length - 1; i++) {
    if (!test(R, i)) continue;
    const m = Math.max(R.hl[i], R.hr[i], R.hl[i + 1], R.hr[i + 1]) + 1, p = R.P, j = i * 3;
    for (let a = Math.floor((Math.min(p[j], p[j + 3]) - m) / SG); a <= Math.floor((Math.max(p[j], p[j + 3]) + m) / SG); a++) for (let b = Math.floor((Math.min(p[j + 2], p[j + 5]) - m) / SG); b <= Math.floor((Math.max(p[j + 2], p[j + 5]) + m) / SG); b++) { const k = a * 100003 + b; (g.get(k) || g.set(k, []).get(k)).push(R, i); }
  }
  return (x, z) => g.get(Math.floor(x / SG) * 100003 + Math.floor(z / SG)) || [];
}
if (!metaOnly) {
  const at = segGrid((R) => R.ow && R.k <= 2), cut = [];
  for (const R of roads) {
    if (!R.ow || R.k > 2 || outside(R)) continue;
    const n = R.v.length;
    for (let i = 0; i < n; i++) {
      const x = R.P[i * 3], y = R.P[i * 3 + 1], z = R.P[i * 3 + 2], j = Math.min(i, n - 2), dx = R.P[j * 3 + 3] - R.P[j * 3], dz = R.P[j * 3 + 5] - R.P[j * 3 + 2], l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
      let L = R.hl[i], Rr = R.hr[i], gL = 0, gR = 0;
      if (nearRamp(x, y, z)) continue;
      const c = at(x, z);
      for (let q = 0; q < c.length; q += 2) {
        const Q = c[q], s = c[q + 1];
        if (Q === R || outside(Q)) continue;
        const ax = Q.P[s * 3], az = Q.P[s * 3 + 2], ex = Q.P[s * 3 + 3] - ax, ez = Q.P[s * 3 + 5] - az, e2 = ex * ex + ez * ez || 1, el = Math.sqrt(e2);
        if ((ex * ux + ez * uz) / el > -0.9) continue;
        const t = ((x - ax) * ex + (z - az) * ez) / e2;
        if (t < -0.02 || t > 1.02) continue;
        const qx = ax + ex * t - x, qz = az + ez * t - z, d = Math.hypot(qx, qz);
        if (Math.abs(Q.P[s * 3 + 1] + (Q.P[s * 3 + 4] - Q.P[s * 3 + 1]) * t - y) > 2) continue;
        // karşı yön: ikisi de aynı yanından bakar. Pay genişlikle orantılı; düğüme yaklaşırken (d → 0) yol yarı genişliğinin %45'inden dar kalmaz
        const left = qx * uz - qz * ux > 0, A = left ? Q.hl : Q.hr, qh = A[s] + (A[s + 1] - A[s]) * clamp(t, 0, 1), h = left ? R.hl[i] : R.hr[i];
        if (d >= h + qh + 1.0) continue;
        const v = Math.max((d * h) / (h + qh) - 0.01, h * 0.45);
        if (d > h + qh) { if (left) gL = Math.max(gL, v); else gR = Math.max(gR, v); continue; } // ≤ 1 m orta boşluk: iki kaplama birleşir
        if (left) L = Math.min(L, v); else Rr = Math.min(Rr, v);
      }
      if (L >= R.hl[i] && gL > L) L = gL;
      if (Rr >= R.hr[i] && gR > Rr) Rr = gR;
      if (Math.abs(L - R.hl[i]) > 0.02 || Math.abs(Rr - R.hr[i]) > 0.02) cut.push(R, i, L, Rr);
    }
  }
  for (let q = 0; q < cut.length; q += 4) { const R = cut[q]; R.hl[cut[q + 1]] = cut[q + 2]; R.hr[cut[q + 1]] = cut[q + 3]; R.changed = true; }
  inc('karsi_yon_kirpilan_kose', cut.length / 4);
}

// ---------- 4bb) Yerel kot düzeltmesi: elle onaylanan liste (scripts/net/yerel-kot.json) ----------
// Bütün şehre uygulanan kurallar bazı yerleri güvenle çözemiyor (kısa bağlantı iki kavşak arasında 2–3 m tırmanıyor). Listedeki her kayıt
// (x, z) noktasına en yakın düğümü dy kadar oynatır; düzeltme o düğümden çıkan her kol boyunca söner: kol r metreden önce başka bir
// kavşağa ulaşıyorsa o kavşakta sıfırdır (öteki kavşaklar ve ana yol yerinde kalır), ulaşmıyorsa r metrede.
// Köprü ve tünel yolları değişmez. Karo kotuna eklenir; istasyonlar eklendikten sonra aynı uzaklıklarla yeniden uygulanır.
const LOCAL = metaOnly || !fs.existsSync('scripts/net/yerel-kot.json') ? [] : JSON.parse(fs.readFileSync('scripts/net/yerel-kot.json', 'utf8')).duzeltmeler;
function applyLocal(count) {
  for (const L of LOCAL) {
    let n0 = -1, bd = 3;
    for (let n = 0; n < NX.length; n++) { const d = Math.hypot(NX[n] - L.x, NZ[n] - L.z); if (d < bd && (L.y === undefined || Math.abs(NY[n] - L.y) < 1.5)) { bd = d; n0 = n; } }
    if (n0 < 0) { if (count) inc('yerel_kot_bulunamadi'); continue; }
    const done = new Set(), put = (R, i, c) => {
      const k = R.id * 1e5 + i; if (done.has(k)) return; done.add(k);
      if (R.br || R.tn) { if (count) inc('yerel_kot_kopru_atlandi'); return; }
      if (!R.y0) R.y0 = Float64Array.from({ length: R.v.length }, (_, q) => R.P[q * 3 + 1]);
      R.P[i * 3 + 1] += c; R.changed = true;
    };
    for (let q = 0; q < INC[n0].length; q += 2) put(INC[n0][q], INC[n0][q + 1], L.dy);
    const arms = armsOf(n0).map((a) => walk(a, L.r));
    for (const W of arms) {
      const e = W[W.length - 1], La = W.endNode >= 0 ? e.s : Math.max(L.r, 1); // öteki kavşakta sıfır
      for (const p of W) if (p.s > 0) for (const v of p.next ? [p, p.next] : [p]) put(v.R, v.i, L.dy * (1 - smooth(p.s / La)));
    }
    for (const W of arms) for (const p of W) NY[p.n] = p.R.P[p.i * 3 + 1];
    if (count) { inc('yerel_kot_kayit'); inc('yerel_kot_nokta', done.size); }
  }
}
applyLocal(true);

// ---------- 4c) Yan kol ağzı: yan yol, ana kaplamanın içinde onun kotunda kalır ----------
// Aşama 6 ayrıştırma anahtarları (ölçüm için): KENAR_RAMPA=0 sığmayan / dik ağızda kenar rampası yerine v1 (Aşama 5), EGIMLI_BAS=0 yalnız düz başlangıç
const KENAR_RAMPA = process.env.KENAR_RAMPA !== '0', EGIMLI_BAS = process.env.EGIMLI_BAS !== '0', KENAR_MAX = +(process.env.KENAR_MAX || 0.45);
// Yol ekseni düğümden (ana yolun ekseninden) kendi eğimiyle başlar; ana kaplama ise enine düzdür. Yokuş yan yolun ilk 3–7 metresi ana kaplamanın içinde
// 0,5–3 m yukarıda / aşağıda kalıyordu: araç düz giderken iki yüzey arasında atlıyor, kavşak da "kot farkı" diye çözülemiyordu.
// Kol, ana kaplamanın kenarına (köşe payıyla) kadar ana yolun kotunu izler, sonra Lb metrede kendi profiline döner. Öteki uçtaki düğümün kotu değişmez.
// Dönüş eğrisi kübik (Hermite): kenarda eğimi 0, sonunda yolun kendi kotu ve kendi eğimi. Lb sabit değil: eğim yol sınıfının sınırını ya da yolun kendi
// en dik eğimini, eğim değişimi metre başına sınırı aşmayacak en kısa uzunluk (Aşama 4'te en kısa %20'lik geçiş seçiliyordu: dik yol ve kırılma arttı).
// Geçiş köprüye, tünele ve rampaya girmez; kolun öteki ucu da düzeltilecekse yolun yarısını kullanır.
const mouths = [], mouthWhy = new Map();
if (!metaOnly) {
  const L = [], pair = (A) => {
    let best = null, bs = -1e9;
    for (let i = 0; i < A.length; i++) for (let j = i + 1; j < A.length; j++) {
      const c = A[i].u[0] * A[j].u[0] + A[i].u[1] * A[j].u[1];
      if (c > -0.75) continue;
      const s = -Math.max(A[i].R.k, A[j].R.k) * 100 + Math.min(A[i].R.w, A[j].R.w) * 3 - c * 10 - (A[i].R.link ? 20 : 0) - (A[j].R.link ? 20 : 0) + (A[i].R === A[j].R ? 4 : 0);
      if (s > bs) { bs = s; best = [A[i], A[j], s]; }
    }
    return best;
  };
  for (const n of juncs.keys()) { const A = armsOf(n); for (const a of A) { a.u = armDir(a); a.W = walk(a, 70); } const m = pair(A); if (m) L.push({ n, A, m }); else { inc('agiz_ana_yok'); mouthWhy.set(`${NX[n].toFixed(1)}_${NZ[n].toFixed(1)}`, 'ana_yok'); } }
  L.sort((p, q) => q.m[2] - p.m[2] || p.n - q.n);
  const armKey = (R, i, d) => `${R.id}_${i}_${d}`, reserve = new Map(), S = [];
  for (const { n, A, m } of L) {
    const line = [...m[0].W.slice(1).reverse().map((p) => ({ x: p.x, y: p.y, z: p.z, l: p.r, r: p.l })), ...m[1].W.map((p, i) => (i ? p : { ...p, l: Math.max(p.l, m[0].W[0].r), r: Math.max(p.r, m[0].W[0].l) }))]; // m0 ucundan m1 ucuna
    const proj = (x, z) => { let bd = 1e18, o = null; for (let i = 1; i < line.length; i++) { const a = line[i - 1], b = line[i], dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz; if (l2 < 1e-4) continue; const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / l2, 0, 1), ex = x - a.x - dx * t, ez = z - a.z - dz * t, d = ex * ex + ez * ez; if (d < bd) { bd = d; const left = ex * dz - ez * dx > 0; o = { d: Math.sqrt(d), y: () => a.y + (b.y - a.y) * t, h: left ? a.l + (b.l - a.l) * t : a.r + (b.r - a.r) * t }; } } return o; };
    for (const a of A) {
      if (a === m[0] || a === m[1] || a.R.k < Math.max(m[0].R.k, m[1].R.k)) continue;
      const W = a.W, len = W[W.length - 1].s;
      let sIn = 0;
      for (let s = 0.25; s <= Math.min(len, 32); s += 0.25) { const p = ptAt(W, s), q = proj(p[0], p[1]); if (q && q.d > q.h + 0.2) { sIn = s; break; } }
      if (!sIn) { inc('agiz_paralel'); continue; }
      const c = Math.abs(a.u[0] * m[1].u[0] + a.u[1] * m[1].u[1]), sP = sIn + 0.8 + Math.min(5, (Math.max(W[0].l, W[0].r) * c) / Math.sqrt(Math.max(0.04, 1 - c * c)));
      reserve.set(armKey(a.R, a.i, a.d), sP);
      const W2 = walk(a, 110); // geçiş, eğime göre 70 m'yi aşabilir
      S.push({ n, a, W: W2, len: W2[W2.length - 1].s, sIn, sP, proj });
    }
  }
  for (const g of S) {
    const { a, W, len, sIn, sP, proj } = g, e = W[W.length - 1];
    const need = (s) => { const p = ptAt(W, s), q = proj(p[0], p[1]); return q.y() - p[2]; };
    const K = []; let worst = 0;
    for (let s = 0; s < sIn; s += 0.5) { const v = need(s); K.push([s, v]); worst = Math.max(worst, Math.abs(v)); }
    K[0][1] = 0; // düğümün kotu ortaktır
    const D = need(sIn); K.push([sIn, D]); worst = Math.max(worst, Math.abs(D));
    // sIn ile sP arası (köşe payı) düz: ana yolun kenar kotu
    for (let s = sIn + 0.5; s <= sP; s += 0.5) K.push([s, D + ptAt(W, sIn)[2] - ptAt(W, Math.min(s, len))[2]]);
    const Dp = K[K.length - 1][1]; worst = Math.max(worst, Math.abs(Dp));
    if (worst <= 0.2) { inc('agiz_uygun'); continue; }
    const skip = (w) => { if (process.env.AGIZ_IZ) { const [ix, iz] = process.env.AGIZ_IZ.split(',').map(Number); if (Math.hypot(W[0].x - ix, W[0].z - iz) < 40) console.error('AGIZ_V1', w, W[0].x.toFixed(1), W[0].z.toFixed(1), a.R.key + '/' + a.R.ri, 'k' + a.R.k, 'Dp', Dp.toFixed(2), 'sIn', sIn.toFixed(1), 'sP', sP.toFixed(1), 'len', len.toFixed(1)); } inc('agiz_v1_' + w); mouthWhy.set(`${NX[g.n].toFixed(1)}_${NZ[g.n].toFixed(1)}`, w); };
    const why = W.some((p) => p.s < sP + 30 && outside(p.R)) ? 'sinir' : W.some((p) => p.s < sP + 8 && (p.R.br || nearRamp(p.x, p.y, p.z))) ? 'kopru_rampa' : null;
    if (why) { skip(why); continue; }
    const otherRes = e.n >= 0 && deg(e.n) !== 2 ? reserve.get(armKey(e.R, e.i, -e.d)) : 0, other = otherRes || 0.5;
    const sStop = W.find((p) => p.s > sP && (p.R.br || p.R.tn || nearRamp(p.x, p.y, p.z))), lenOk = sStop ? sStop.s - 2 : W.endNode >= 0 || len < 109 ? len : 110;
    const room = Math.min(lenOk - sP - other, otherRes ? (len - sP - other) / 2 : 1e9);
    // özgün profil kopyalanır: düzeltme uygulanınca W.y değişir, eğri yine özgün kota göre kalmalı
    const W0 = W.map((p) => ({ x: p.x, z: p.z, y: p.y, s: p.s })), yo = (s) => ptAt(W0, clamp(s, 0, len))[2], gAt = (s) => (yo(s + 1) - yo(s - 1)) / 2;
    const Kf = (s) => { let q = 1; while (q < K.length - 1 && K[q][0] < s) q++; const p0 = K[q - 1], p1 = K[q]; return p0[1] + (p1[1] - p0[1]) * clamp((s - p0[0]) / (p1[0] - p0[0] || 1), 0, 1); };
    const apply = (f, Lb) => {
      mouths.push({ W, f, sP, Lb, K });
      for (const p of W) for (const v of p.next ? [p, p.next] : [p]) { const h = f(p.s); if (!v.R.y0) v.R.y0 = Float64Array.from({ length: v.R.v.length }, (_, i) => v.R.P[i * 3 + 1]); if (Math.abs(h) < 1e-4) continue; v.R.P[v.i * 3 + 1] += h; NY[v.R.v[v.i]] = v.R.P[v.i * 3 + 1]; v.R.changed = true; }
      for (const p of W) p.y = p.R.P[p.i * 3 + 1];
      inc('agiz_duzeltilen'); inc('agiz_kot_m', Math.abs(Dp));
    };
    // Kenar rampası: yumuşak geçiş sığmayınca (dik / yer yok) yan yol yine de ana kaplamanın içinde ana yolun kotunda kalır; fark kaplamanın
    // kenarından sonra doğrusal bir rampayla alınır. Ana yolun şeridinde yan yolun yokuşu kalmaz (15 Temmuz, Muallim Naci: yan yol 229738029
    // 7 m'de 3 m tırmanıyor, kaplamanın içinde şeride 2 m'lik kama giriyordu). Rampa yolun kendi en dik eğiminden dik olabilir: sayılır;
    // duvar (%60'tan dik) olacaksa ağız v1'de kalır
    const edge = (w) => {
      const y0 = yo(sP) + Dp, top = Math.min(lenOk - other, sP + Math.max(room, 0)), lim = Math.max(0.32, Array.from({ length: 21 }, (_, i) => Math.abs(yo(sP + i) - yo(sP + i - 1))).reduce((m, v) => Math.max(m, v), 0) * 1.1 + 0.02);
      let pick = null;
      for (let s1 = sP + 1; s1 <= top + 1e-6; s1 += 1) { const g = Math.abs(yo(s1) - y0) / (s1 - sP), own = s1 + 1 <= len ? Math.abs(gAt(s1 + 0.5)) : 0, m = Math.max(g, own); if (!pick || m < pick.m - 1e-3) pick = { s1, m }; if (m <= lim) break; }
      if (!pick || pick.m > KENAR_MAX) { skip(w); return; } // araç fiziği %45'ten dik eğimi yol saymaz (main.js, süspansiyon): daha dik rampa yapılmaz
      const { s1 } = pick, f = (s) => (s >= s1 ? 0 : s < sP ? Kf(s) : y0 + ((yo(s1) - y0) * (s - sP)) / (s1 - sP) - yo(s));
      inc('agiz_kenar_rampa'); if (pick.m > lim) inc('agiz_kenar_rampa_dik'); if (pick.m > 0.45) inc('agiz_kenar_rampa_45ustu');
      if (process.env.AGIZ_IZ || process.env.KENAR_IZ) console.error('KENAR', w, W[0].x.toFixed(1), W[0].z.toFixed(1), a.R.key + '/' + a.R.ri, 'k' + a.R.k, 'Dp', Dp.toFixed(2), 'egim', pick.m.toFixed(2), 'sinir', lim.toFixed(2), 's1', (s1 - sP).toFixed(0));
      apply(f, s1 - sP);
    };
    if (room < 3) { if (KENAR_RAMPA) edge('yer_yok'); else skip('yer_yok'); continue; }
    // g0: kenardaki başlangıç eğimi (yolun oradaki kendi eğimi yönünde, ondan dik değil). 0 = düz başlar (yumuşak, ama yokuşta uzun geçiş ister
    // ve gerçek kottan sapar); 0,08 / 0,15 = kenarda küçük kırık. Aşama 4'ün doğrusal geçişi Sahil Çıkmazı'nda böyle 0,8 m sapmayla sığıyordu;
    // yalnız düz başlangıç denenince ağız v1'de kaldı ve yol ana kaplamanın içinde 0,9 m alçaldı (trafik 0,6 m havada göründü)
    const F = (Lb, g0 = 0) => {
      const s1 = sP + Lb, y0 = yo(sP) + Dp, y1 = yo(s1), m1 = gAt(s1) * Lb, g = gAt(sP + 1), m0 = Math.sign(g) * Math.min(Math.abs(g), g0) * Lb;
      return (s) => {
        if (s >= s1) return 0;
        if (s >= sP) { const t = (s - sP) / Lb, t2 = t * t, t3 = t2 * t; return y0 * (2 * t3 - 3 * t2 + 1) + m0 * (t3 - 2 * t2 + t) + y1 * (3 * t2 - 2 * t3) + m1 * (t3 - t2) - yo(s); }
        return Kf(s);
      };
    };
    // eğim ve metre başına eğim değişimi (1 m adım), kenardan geçiş sonunun 10 m ötesine dek
    const grade = (f, Lb) => { let mx = 0, mc = 0, dv = 0, py = null, pg = null; for (let s = sP - 1; s <= Math.min(len, sP + Lb + 10); s += 1) { const v = f(s), y = yo(s) + v; if (s >= sP) dv = Math.max(dv, Math.abs(v) - Math.abs(Dp)); if (py !== null) { const g = y - py; mx = Math.max(mx, Math.abs(g)); if (pg !== null) mc = Math.max(mc, Math.abs(g - pg)); pg = g; } py = y; } return { gr: mx, gc: mc, dv }; };
    const Gk = a.R.k <= 1 ? 0.08 : a.R.k === 2 ? 0.12 : 0.15, Ck = a.R.k <= 1 ? 0.015 : 0.025;
    // gerçek kot korunur: yokuşta düz başlayan geçiş uzadıkça özgün profilin altına sarkar (Sarıbal Arkası Sokağı, 55 m'de 2,4 m).
    // Ağız farkının (Dp) ötesindeki sapma DV'yi aşan uzunluk seçilmez; hiçbiri sığmıyorsa sapması en küçük olan
    const DV = 0.35;
    const dik = (b) => b.gr > Math.max(0.32, b.own * 1.1 + 0.02);
    let best = null, low = null, soft = null;
    for (let Lb = Math.min(room, 6); ; Lb = Math.min(room, Lb + 2)) {
      const o = grade(() => 0, Lb), own = o.gr, lim = Math.max(Gk, own + 0.01);
      let done = false;
      for (const g0 of EGIMLI_BAS ? [0, 0.08, 0.15] : [0]) { // düz başlangıç önce: eşit maliyette o kalır. Kenardaki kırık en çok %15 (kırılma eşiği %18'in altında)
        const q = grade(F(Lb, g0), Lb), cost = Math.max(0, q.gr - lim) * 4 + Math.max(0, q.gc - Math.max(Ck, o.gc + 0.005)); // yolun kendi kırığı sınırı aşıyorsa ölçü o
        if (!low || q.dv < low.dv) low = { Lb, g0, ...q, own, cost };
        if (!dik({ ...q, own }) && (!soft || q.dv < soft.dv - 1e-4)) soft = { Lb, g0, ...q, own, cost };
        if (q.dv <= DV && (!best || cost < best.cost - 1e-4)) best = { Lb, g0, ...q, own, cost };
        if (best && cost <= 0) { done = true; break; }
      }
      if (done || Lb >= room || Lb >= 100) break;
    }
    if (!best) { best = low; inc('agiz_sapma_siniri_asilan'); }
    // sınıra uyan geçiş çok dikse ağız v1'de kalırdı (ana kaplamanın içinde 8 m'de 1,6 m: 15 Temmuz servis yolları); dik olmayanlardan
    // sapması en küçük olan alınır (en ucuzu değil: Sahil Çıkmazı Sokağı'nı gerçek kotunun 3,6 m üstüne kaldırıyordu). O da 1 m'yi aşıyorsa
    // ağız v1'de kalır; kavşak yüzeyinin ana şeride rampa taşımasını şerit güvencesi önler
    if (dik(best) && soft) { if (soft.dv <= 1) { best = soft; inc('agiz_sapma_siniri_asilan'); } else inc('agiz_gevsek_sapma_1m_ustu'); }
    if (best.gr > Math.max(0.32, best.own * 1.1 + 0.02)) { if (KENAR_RAMPA) edge('dik'); else skip('dik'); continue; }
    if (best.cost > 0) inc('agiz_sinir_asilan');
    inc('agiz_gecis_m', best.Lb);
    if (process.env.AGIZ_IZ) { const [ix, iz] = process.env.AGIZ_IZ.split(',').map(Number); if (Math.hypot(W[0].x - ix, W[0].z - iz) < 40) console.error('AGIZ', JSON.stringify({ n: [W[0].x, W[0].z], R: a.R.key + '/' + a.R.ri, sIn, sP, Dp, room, len, lenOk, otherRes, best, K: K.map((k) => k.map((v) => +v.toFixed(2))), prof: Array.from({ length: Math.ceil(best.Lb + 12) }, (_, i) => +(F(best.Lb, best.g0)(sP - 2 + i)).toFixed(2)) })); }
    if (best.g0) inc('agiz_egimli_baslangic');
    apply(F(best.Lb, best.g0), best.Lb);
  }
}

// ---------- 4d) Keskin virajda kot dengelemesi ----------
// Eksen keskin virajı tek köşede (yarıçap 0) yapar; her parça enine düzdür. Kısa parçada iç kenarın gönyeli uçları birbirini geçer
// (kenar geri katlanır): parçanın yüzeyi orada yoktur, iki komşu parça farklı kotta buluşur ve parçanın kot farkı iç kenarda basamak
// olur (0,1–0,3 m; özgün karo köşelerinde). Eksen oynamaz (rampalar, tüpler ona göre kurulu); yalnız kot: katlanan parçanın kot farkı
// kenarın gerçek ilerlemesi üzerinden %25'le sınırlanır (yol tasarımındaki "virajda eğim azaltma"), fark virajın öncesindeki ve
// sonrasındaki parçalara uzunluklarıyla orantılı dağıtılır. Kot istasyonlarının yarattığı katlanma 7. bölümde önlenir. Pencere kavşakta, köprüde,
// tünelde ve rampada durur; iki ucun kotu değişmez. Kot düzeltmesi yol başına saklanır, istasyonlar eklenince yeniden uygulanır.
const bendDY = new Map();
if (!metaOnly) {
  const GE = 0.25, done = new Set();
  // zincir noktalarında gönyeli kenar ilerlemesi (sol / sağ ayrı): parça başına en küçüğü
  const edgeProg = (C) => {
    const m = C.length, N = [];
    for (let k = 0; k < m; k++) {
      const p = C[Math.max(0, k - 1)], q = C[Math.min(m - 1, k + 1)], c = C[k];
      let ux = c.x - p.x, uz = c.z - p.z, vx = q.x - c.x, vz = q.z - c.z; const ul = Math.hypot(ux, uz), vl = Math.hypot(vx, vz);
      if (ul < 0.01) { ux = vx; uz = vz; } if (vl < 0.01) { vx = ux; vz = uz; }
      const a = Math.hypot(ux, uz) || 1, b = Math.hypot(vx, vz) || 1; let tx = ux / a + vx / b, tz = uz / a + vz / b; const tl = Math.hypot(tx, tz);
      if (tl < 0.2) { tx = vx / b; tz = vz / b; } else { tx /= tl; tz /= tl; }
      const mi = 1 / Math.max(0.62, (tx * vx + tz * vz) / b);
      N.push([tz * mi, -tx * mi]);
    }
    const E = [];
    for (let k = 0; k + 1 < m; k++) {
      const a = C[k], b = C[k + 1], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
      const eL = ((b.x + N[k + 1][0] * b.l) - (a.x + N[k][0] * a.l)) * ux + ((b.z + N[k + 1][1] * b.l) - (a.z + N[k][1] * a.l)) * uz;
      const eR = ((b.x - N[k + 1][0] * b.r) - (a.x - N[k][0] * a.r)) * ux + ((b.z - N[k + 1][1] * b.r) - (a.z - N[k][1] * a.r)) * uz;
      E.push({ len: l, e: Math.min(eL, eR) });
    }
    return E;
  };
  for (const R of roads) {
    if (outside(R) || R.br || R.tn || R.k > 3) continue;
    for (let i = 1; i + 1 < R.v.length; i++) {
      if (done.has(R.id * 1e5 + i)) continue;
      if (deg(R.v[i]) !== 2) continue;
      // köşenin iki yanında 40 m: zincir (derece-2 düğümlerden geçer)
      const Wb = walk({ R, i, d: -1 }, 40), Wf = walk({ R, i, d: 1 }, 40);
      const C = [...Wb.slice(1).reverse().map((p) => ({ ...p, s: -p.s, l: p.r, r: p.l, back: true })), ...Wf];
      if (C.some((p) => Math.abs(p.s) < 12 && (p.R.br || p.R.tn || outside(p.R)))) continue;
      const E = edgeProg(C), k0 = Wb.length - 1; // köşe C[k0]
      const cap = (k) => Math.max(0, E[k].e) * GE + 0.03, dyOf = (k) => C[k + 1].y - C[k].y;
      // köşeye değen sıkışan parçalar (en çok 8 m içinde)
      const bad = []; for (let k = 0; k < E.length; k++) if (Math.abs(dyOf(k)) > cap(k) + 0.02 && Math.min(Math.abs(C[k].s), Math.abs(C[k + 1].s)) < 8 && E[k].e < 0.3) bad.push(k); // yalnız katlanan (kenarı ilerlemeyen) parça: sürekli ama dik iç kenar basamak değildir
      if (!bad.length) continue;
      const r0 = Math.min(...bad), r1 = Math.max(...bad);
      for (let k = r0; k <= r1 + 1; k++) if (!C[k].back && C[k].R === R) done.add(R.id * 1e5 + C[k].i); else if (C[k].R === R) done.add(R.id * 1e5 + C[k].i);
      const ownMax = E.reduce((m, e, k) => (e.len > 0.5 ? Math.max(m, Math.abs(dyOf(k)) / e.len) : m), 0), GL = Math.max(0.15, Math.min(0.32, ownMax * 1.1 + 0.02));
      let sol = null;
      for (let Dw = 6; Dw <= 30 && !sol; Dw += 4) {
        let a = r0, b = r1 + 1;
        while (a > 0 && C[a].s > C[r0].s - Dw && !(C[a - 1].n >= 0 && deg(C[a - 1].n) !== 2) && !C[a - 1].R.br && !C[a - 1].R.tn && !nearRamp(C[a - 1].x, C[a - 1].y, C[a - 1].z)) a--;
        while (b < C.length - 1 && C[b].s < C[r1 + 1].s + Dw && !(C[b + 1].n >= 0 && deg(C[b + 1].n) !== 2) && !C[b + 1].R.br && !C[b + 1].R.tn && !nearRamp(C[b + 1].x, C[b + 1].y, C[b + 1].z)) b++;
        const T = C[b].y - C[a].y, D = [];
        let fixed = 0, free = 0;
        for (let k = a; k < b; k++) { const d = dyOf(k), c = cap(k), cl = Math.abs(d) > c ? Math.sign(d) * c : null; D.push({ k, d, cl }); if (cl !== null) fixed += cl; else free += E[k].len; }
        if (free < 2) continue;
        let rest = T - fixed - D.reduce((m, q) => (q.cl === null ? m + q.d : m), 0);
        const ok = D.every((q) => q.cl !== null || Math.abs(q.d + (rest * E[q.k].len) / free) <= Math.max(GL * E[q.k].len, cap(q.k)) + 1e-6);
        if (ok || Dw + 4 > 30) sol = { a, b, D, rest, free, ok, Dw };
      }
      if (!sol) { inc('viraj_yer_yok'); continue; }
      if (!sol.ok) { inc('viraj_sigmadi'); continue; }
      let y = C[sol.a].y, worst = 0; const ny = [y];
      for (const q of sol.D) { y += q.cl !== null ? q.cl : q.d + (sol.rest * E[q.k].len) / sol.free; ny.push(y); }
      for (let k = sol.a; k <= sol.b; k++) {
        const h = ny[k - sol.a] - C[k].y; if (Math.abs(h) < 1e-4) continue; worst = Math.max(worst, Math.abs(h));
        for (const v of C[k].next ? [C[k], C[k].next] : [C[k]]) {
          if (!v.R.y0) v.R.y0 = Float64Array.from({ length: v.R.v.length }, (_, q) => v.R.P[q * 3 + 1]);
          let A = bendDY.get(v.R); if (!A) bendDY.set(v.R, (A = new Float64Array(v.R.v.length)));
          A[v.i] += h; v.R.P[v.i * 3 + 1] += h; NY[v.R.v[v.i]] = v.R.P[v.i * 3 + 1]; v.R.changed = true;
        }
      }
      inc('viraj_dengelenen'); inc('viraj_pencere_m', C[sol.b].s - C[sol.a].s); inc('viraj_kot_m', worst);
      if (process.env.VIRAJ_IZ) { const [ix, iz] = process.env.VIRAJ_IZ.split(',').map(Number); if (process.env.VIRAJ_IZ === 'hepsi' || Math.hypot(C[k0].x - ix, C[k0].z - iz) < 30) console.error('VIRAJ', R.key + '/' + R.ri, C[k0].x.toFixed(1), C[k0].z.toFixed(1), 'bad', bad.map((k) => `${C[k].s.toFixed(1)}:${dyOf(k).toFixed(2)}/${E[k].e.toFixed(2)}`).join(' '), 'pencere', (C[sol.a].s).toFixed(1), (C[sol.b].s).toFixed(1), 'yeni', ny.map((v) => v.toFixed(2)).join(' ')); }
    }
  }
}

// ---------- 5) Kavşak kümeleri ----------
// Kol: kavşak düğümünden çıkan kaplama. Sert kesim: kolun kesitinin öteki kolların kaplamasından çıktığı uzaklık.
const quadsOf = (W, s1 = 1e9) => { // yürüyüş çizgisi → dörtgenler [[x,z]×4]
  const P = [], out = [];
  for (const p of W) P.push(p.x, p.y, p.z);
  const L = normals(P, null, null);
  for (let q = 0; q < W.length - 1; q++) {
    const a = W[q], b = W[q + 1], na = a.next || a;
    if (a.s >= s1) break;
    if (b.s - a.s < 0.01) continue;
    const t = b.s > s1 ? (s1 - a.s) / (b.s - a.s) : 1;
    const A = [a.x + L[q * 2] * na.l, a.z + L[q * 2 + 1] * na.l], B = [a.x - L[q * 2] * na.r, a.z - L[q * 2 + 1] * na.r];
    let C = [b.x - L[q * 2 + 2] * b.r, b.z - L[q * 2 + 3] * b.r], D = [b.x + L[q * 2 + 2] * b.l, b.z + L[q * 2 + 3] * b.l];
    if (t < 1) { C = [B[0] + (C[0] - B[0]) * t, B[1] + (C[1] - B[1]) * t]; D = [A[0] + (D[0] - A[0]) * t, A[1] + (D[1] - A[1]) * t]; }
    const Q = [A, B, C, D];
    Q.h = [a.x, a.z, b.x, b.z, a.y, b.y];
    out.push(Q);
  }
  return out;
};
const sdQuad = (x, z, Q) => { // işaretli uzaklık (içeride −)
  let d = 1e18, ins = false;
  for (let i = 0, j = 3; i < 4; j = i++) {
    const a = Q[i], b = Q[j], ex = b[0] - a[0], ez = b[1] - a[1], wx = x - a[0], wz = z - a[1], t = clamp((wx * ex + wz * ez) / (ex * ex + ez * ez || 1), 0, 1), bx = wx - ex * t, bz = wz - ez * t;
    d = Math.min(d, bx * bx + bz * bz);
    if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) ins = !ins;
  }
  return ins ? -Math.sqrt(d) : Math.sqrt(d);
};
const yQuad = (x, z, [ax, az, bx, bz, ya, yb]) => ya + (yb - ya) * clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2 || 1), 0, 1);
const CAP = (k) => (k <= 1 ? 30 : 20);
const bbox = (Q) => { if (!Q.b) Q.b = [Math.min(Q[0][0], Q[1][0], Q[2][0], Q[3][0]) - 0.2, Math.max(Q[0][0], Q[1][0], Q[2][0], Q[3][0]) + 0.2, Math.min(Q[0][1], Q[1][1], Q[2][1], Q[3][1]) - 0.2, Math.max(Q[0][1], Q[1][1], Q[2][1], Q[3][1]) + 0.2]; return Q.b; };
function hardTrim(W, others, cap) {
  let last = 0;
  const p0 = W[0], reach = cap + 20;
  others = others.filter((Q) => { const b = bbox(Q); return b[0] < p0.x + reach && b[1] > p0.x - reach && b[2] < p0.z + reach && b[3] > p0.z - reach; });
  for (let s = 0.4; s < Math.min(cap, W[W.length - 1].s); s += 0.4) {
    const [x, z, y] = ptAt(W, s), [x2, z2] = ptAt(W, Math.min(s + 0.4, W[W.length - 1].s)), l = Math.hypot(x2 - x, z2 - z) || 1, nx = (z2 - z) / l, nz = -(x2 - x) / l;
    let q = 1; while (q < W.length - 1 && W[q].s < s) q++;
    const hl = W[q].l, hr = W[q].r;
    let hit = false;
    for (const o of [hl, hl / 2, 0, -hr / 2, -hr]) { const px = x + nx * o, pz = z + nz * o; for (const Q of others) if (px > Q.b[0] && px < Q.b[1] && pz > Q.b[2] && pz < Q.b[3] && sdQuad(px, pz, Q) < 0.12 && Math.abs(yQuad(px, pz, Q.h) - y) < 1.2) { hit = true; break; } if (hit) break; }
    if (hit) last = s + 0.4; else if (s - last > 2.5) break;
  }
  return last;
}
const clusters = new Map(); // kimlik → { id, nodes:Set, arms:[], inner:[] }
if (!metaOnly) {
  const find = (n) => { while (juncs.get(n) !== n) { juncs.set(n, juncs.get(juncs.get(n))); n = juncs.get(n); } return n; };
  const armW = new Map();
  for (const n of juncs.keys()) armW.set(n, armsOf(n).map((a) => ({ a, n, W: walk(a, 60) })));
  const tq = (A) => quadsOf(A.W, 45);
  for (const L of armW.values()) { for (const A of L) A.Q = tq(A); for (const A of L) A.hard = hardTrim(A.W, L.filter((b) => b !== A).flatMap((b) => b.Q), CAP(A.a.R.k)); }
  for (let pass = 0; pass < 3; pass++) {
    let merged = 0;
    for (const L of armW.values()) for (const A of L) {
      const e = A.W.endNode;
      if (e < 0 || !juncs.has(e) || e === A.n || find(e) === find(A.n)) continue;
      const len = A.W[A.W.length - 1].s, last = A.W[A.W.length - 1];
      const B = armW.get(e).find((b) => b.a.R === last.R && b.a.d === -last.d && b.a.i === last.i);
      if (!B || A.hard + B.hard + 1.2 <= len) continue;
      juncs.set(find(A.n), find(e)); merged++;
    }
    // birleşen kümede dış kolların sert kesimi bütün kümeye göre yeniden
    if (!merged) break;
    const G = new Map();
    for (const n of juncs.keys()) { const r = find(n); (G.get(r) || G.set(r, []).get(r)).push(...armW.get(n)); }
    for (const L of G.values()) { if (new Set(L.map((q) => q.n)).size < 2 || L.length > 60) continue; for (const A of L) { const inside = A.W.endNode >= 0 && juncs.has(A.W.endNode) && find(A.W.endNode) === find(A.n) && A.W[A.W.length - 1].s < 45; if (!inside) A.hard = hardTrim(A.W, L.filter((b) => b !== A).flatMap((b) => b.Q), CAP(A.a.R.k)); } }
  }
  const cache = new Map();
  for (let round = 0; round < 4; round++) {
    clusters.clear();
    for (const n of juncs.keys()) {
      const r = find(n);
      let c = clusters.get(r);
      if (!c) clusters.set(r, (c = { id: r, nodes: new Set(), arms: [], inner: [] }));
      c.nodes.add(n);
    }
    for (const [r, c] of clusters) {
      const key = [...c.nodes].sort((p, q) => p - q).join();
      if (cache.has(key)) { clusters.set(r, cache.get(key)); continue; }
      cache.set(key, c); c.fresh = true;
      for (const n of c.nodes) for (const A0 of armW.get(n)) {
        const A = { ...A0 }, e = A.W.endNode, len = A.W[A.W.length - 1].s;
        (e >= 0 && e !== n && c.nodes.has(e) && len < 45 ? c.inner : c.arms).push(A);
      }
    }
    for (const c of clusters.values()) if (c.fresh) { c.fresh = false; shapeOf(c); }
    // aynı kotta üst üste binen iki kavşak tek kavşaktır
    const G = new Map(), K = (x, z) => Math.floor(x / 60) * 100003 + Math.floor(z / 60);
    for (const c of clusters.values()) if (c.shape) { const g = c.shape.G; c.bb = [g.x0, g.x0 + g.nx * g.h, g.z0, g.z0 + g.nz * g.h]; for (let i = Math.floor(c.bb[0] / 60); i <= Math.floor(c.bb[1] / 60); i++) for (let j = Math.floor(c.bb[2] / 60); j <= Math.floor(c.bb[3] / 60); j++) { const k = i * 100003 + j; (G.get(k) || G.set(k, []).get(k)).push(c); } }
    let merged = 0;
    for (const c of clusters.values()) {
      if (!c.shape) continue;
      const P = [];
      for (const n of c.nodes) P.push([NX[n], NZ[n], NY[n]]);
      for (const A of c.arms) { for (const t of [0.5, 1]) { const p = ptAt(A.W, A.trim * t), q = ptAt(A.W, A.trim * t + 0.3), l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; for (const o of [-0.8, 0, 0.8]) P.push([p[0] + ((q[1] - p[1]) / l) * o * A.W[0].l, p[1] - ((q[0] - p[0]) / l) * o * A.W[0].l, p[2]]); } }
      for (const [x, z, y] of P) for (const o of G.get(K(x, z)) || []) {
        if (o === c || find(o.id) === find(c.id) || x < o.bb[0] || x > o.bb[1] || z < o.bb[2] || z > o.bb[3]) continue;
        const ext = Math.max(Math.max(o.bb[1], c.bb[1]) - Math.min(o.bb[0], c.bb[0]), Math.max(o.bb[3], c.bb[3]) - Math.min(o.bb[2], c.bb[2]));
        if (insideTrimmed(o, x, z) && [...o.nodes].some((n) => Math.abs(NY[n] - y) < 1.5) && o.nodes.size + c.nodes.size <= 10 && ext < 130) { juncs.set(find(o.id), find(c.id)); merged++; }
      }
    }
    inc('cakisma_birlesen', merged);
    if (!merged) break;
  }
  inc('kume', clusters.size);
  for (const c of clusters.values()) { inc(`kume_${c.nodes.size >= 5 ? '5+' : c.nodes.size}_dugum`); if (c.fail && c.fail !== 'disarida') inc('kavsak_v1_' + c.fail); }
  // ---------- 6) Kavşak şekli: kolların birleşimi + köşe yarıçapı; kesim uzaklıkları ----------
  function shapeOf(c) {
    const bad = (why) => { c.fail = why; };
    if (c.nodes.size > 14) return bad('buyuk');
    const every = [...c.arms, ...c.inner];
    if (c.nodes.size > 1) for (const A of c.arms) A.hard = hardTrim(A.W, every.filter((b) => b !== A && !(b.a.R === A.W[A.W.length - 1].R && b.a.i === A.W[A.W.length - 1].i)).flatMap((b) => b.Q), CAP(A.a.R.k));
    if (!every.some((A) => A.a.R.inT)) { c.fail = 'disarida'; return; } // yalnız komşu karoların kavşağı
    if (every.some((A) => A.W.some((p) => p.s < A.hard + 14 && outside(p.R)))) return bad('sinir');
    if (every.some((A) => A.W.some((p) => p.s < A.hard + 14 && nearRamp(p.x, p.y, p.z)))) return bad('rampa');
    const kMin = Math.min(...every.map((A) => A.a.R.k));
    c.Rad = kMin <= 1 ? 6 : kMin === 2 ? 4 : 2.5;
    for (const A of c.arms) {
      const len = A.W[A.W.length - 1].s, e = A.W.endNode;
      // öteki uç da kesiliyorsa yolun yarısı paylaşılır
      const o = e >= 0 && juncs.has(e) ? armW.get(e)?.find((b) => { const l = A.W[A.W.length - 1]; return b.a.R === l.R && b.a.i === l.i && b.a.d === -l.d; }) : null;
      A.max = o ? A.hard + Math.max(0.2, (len - A.hard - o.hard - 0.6) / 2) : e >= 0 && forkAt.has(e) ? len * 0.8 : Math.max(0.5, len - 0.5);
      if (A.max < A.hard) A.max = Math.min(len - 0.3, A.hard);
      A.max = Math.min(A.max, 55);
    }
    // düzlemden sapma: yokuş kollar poligonun içine uzadıkça yüzey eğrilir; 20 cm'yi aşarsa köşe yarıçapı küçültülür (poligon ana kaplamaya yaklaşır)
    const warp = () => {
      let n = 0, sx = 0, sz = 0, sy = 0; const P = [];
      for (const A of every) { const e = c.arms.includes(A) ? A.trim : A.W[A.W.length - 1].s; for (let s = 0; s <= e + 0.01; s += Math.max(1, e / 10)) { const p = ptAt(A.W, s); P.push(p); n++; sx += p[0]; sz += p[1]; sy += p[2]; } }
      sx /= n; sz /= n; sy /= n; let a = 1e-3, b = 0, d = 1e-3, u = 0, v = 0;
      for (const [x, z, y] of P) { a += (x - sx) ** 2; b += (x - sx) * (z - sz); d += (z - sz) ** 2; u += (x - sx) * (y - sy); v += (z - sz) * (y - sy); }
      const D = a * d - b * b, gx = D ? (u * d - v * b) / D : 0, gz = D ? (v * a - u * b) / D : 0;
      return Math.max(...P.map(([x, z, y]) => Math.abs(y - sy - gx * (x - sx) - gz * (z - sz))));
    };
    // köşe yuvarlaması binanın içine giriyorsa köşe binaya yer verir: dar dokuda kavşak köşesi zaten yuvarlak değildir (net/bina.mjs kuralıyla birlikte)
    const yc = [...c.nodes].reduce((a, n) => a + NY[n], 0) / c.nodes.size, inB = ({ x0, z0, nx, h, f, d0 }) => { let m = 0; if (!d0) return 0; for (let k = 0; k < f.length; k++) if (f[k] < 0 && d0[k] > 0.1 && houses(x0 + (k % nx) * h, yc, z0 + Math.floor(k / nx) * h)) m++; return m * h * h; };
    let sh = null, w0 = 1e9, b0 = 1e9; const R0 = c.Rad;
    for (const q of [1, 0.45, 0.12]) {
      c.Rad = R0 * q;
      const t = junctionShape(c, { quadsOf, sdQuad, ptAt });
      if (t.fail) { sh ||= t; break; }
      const w = warp(), b = inB(t.G);
      if (sh && !sh.fail && !(w < w0 - 0.05 || (b < b0 * 0.6 && w < w0 + 0.05))) { for (const A of c.arms) A.trim = A.trim0; break; } // küçültmek düzeltmedi: büyük köşe kalsın
      sh = t; w0 = w; b0 = b; for (const A of c.arms) A.trim0 = A.trim;
      if (w <= 0.2 && b <= 0.4) break;
      if (q === 1) inc(w > 0.2 ? 'kavsak_egri' : 'kavsak_kosede_bina');
    }
    if (sh.fail) return bad(sh.fail);
    c.warp = w0; c.shape = sh;
  }
  function insideTrimmed(c, x, z) { // kesilmiş poligonun içinde mi (0,4 m pay)
    const g = c.shape.G, i = Math.round((x - g.x0) / g.h), j = Math.round((z - g.z0) / g.h), k = j * g.nx + i;
    if (i < 0 || j < 0 || i >= g.nx || j >= g.nz || g.f[k] > -0.4) return false;
    const a = g.arm[k];
    if (a < 0) return true;
    const A = c.arms[a], p = ptAt(A.W, A.trim), q = ptAt(A.W, A.trim + 0.4);
    return (x - p[0]) * (q[0] - p[0]) + (z - p[1]) * (q[1] - p[1]) < -0.1;
  }
  log('kavşak şekilleri hazır');
}

// ---------- 7) İstasyon ekleme: kavşak kesimleri + ayrım bölgesi sıklaştırması ----------
const addX = (R, i, t) => { const q = Math.round(t * 1000); if (q > 4 && q < 996) R.x.push([i, q]); };
function stationAt(W, s) { // → yol, parça, t (yol yönünde)
  let q = 1; while (q < W.length - 1 && W[q].s < s) q++;
  const a = W[q - 1].next ? { ...W[q - 1], ...W[q - 1].next } : W[q - 1], b = W[q], t = clamp((s - W[q - 1].s) / (b.s - W[q - 1].s || 1), 0, 1);
  return a.d > 0 ? { R: b.R, i: b.i - 1, t } : { R: b.R, i: b.i, t: 1 - t };
}
if (!metaOnly) {
  for (const c of clusters.values()) if (c.shape) for (const A of c.arms) {
    const q = stationAt(A.W, A.trim);
    // kesim var olan bir köşeye çok yakınsa köşeye oturt
    const segL = Math.hypot(q.R.P[q.i * 3 + 3] - q.R.P[q.i * 3], q.R.P[q.i * 3 + 5] - q.R.P[q.i * 3 + 2]), t = Math.round(q.t * 1000) / 1000;
    if (t * segL < 0.12 || t <= 0.004) A.cut = { R: q.R, i: q.i, t: 0 }; else if ((1 - t) * segL < 0.12 || t >= 0.996) A.cut = { R: q.R, i: q.i + 1, t: 0 }; else { A.cut = { R: q.R, i: q.i, t }; addX(q.R, q.i, t); }
  }
  for (const f of forks) {
    f.B = [];
    for (const b of f.A) {
      if (f.main.includes(b)) continue;
      const m = f.main.reduce((x, y) => (x.u[0] * b.u[0] + x.u[1] * b.u[1] > y.u[0] * b.u[0] + y.u[1] * b.u[1] ? x : y));
      const B = walk(b, 160), M = walk(m, 200, true);
      if (B.some((p) => p.s < 70 && outside(p.R))) { inc('ayrim_v1_sinir'); continue; }
      if (B.some((p) => p.s < 70 && nearRamp(p.x, p.y, p.z)) || M.some((p) => p.s < 70 && nearRamp(p.x, p.y, p.z))) { inc('ayrim_v1_rampa'); continue; }
      f.B.push({ b, m });
      // kol, ana yolun devamıyla aynı yolun parçasıysa (katılma o yolun ortasında): düğümdeki tek kesit hem kolun sıfırı hem ana yolun tam genişliği olamaz.
      // Ana yol yanına 5 cm sonra bir kesit: genişlik orada hemen tamamlanır (yoksa bir sonraki köşeye kadar üçgen boşluk kalıyordu).
      for (const a of f.main) if (a.R === b.R && a.i === b.i) {
        const j = a.i + a.d, L = Math.hypot(a.R.P[j * 3] - a.R.P[a.i * 3], a.R.P[j * 3 + 2] - a.R.P[a.i * 3 + 2]), t = Math.max(0.006, 0.05 / Math.max(L, 0.2));
        if (L > 0.3) { addX(a.R, Math.min(a.i, j), a.d > 0 ? t : 1 - t); inc('katilma_kesiti'); }
      }
      // ayrılana kadar ≤ 3 m istasyon
      const need = m.R.w / 2 + b.R.w / 2 + 5;
      for (let q = 1; q < B.length; q++) {
        const p = B[q - 1].next ? { ...B[q - 1], ...B[q - 1].next } : B[q - 1], e = B[q], L = e.s - B[q - 1].s;
        let far = 1e9; for (let w = 1; w < M.length; w++) { const a = M[w - 1], g = M[w], dx = g.x - a.x, dz = g.z - a.z, t = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1); far = Math.min(far, Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t)); }
        if (far > need) break;
        const k = Math.ceil(L / 3), lo = p.d > 0 ? e.i - 1 : e.i;
        for (let w = 1; w < k; w++) addX(e.R, lo, w / k);
      }
    }
  }
  // Keskin köşenin yakınına kot istasyonu konmaz: köşede gönyeli kenar noktası iç yanda tan(θ/2) × yarı genişlik geri çekilir; daha yakın bir
  // istasyonun kenarı düz kaldığı için iç kenar geri katlanır ve istasyonla köşe arasındaki kot farkı basamak olur (Leylekyuvası Sokağı'na
  // çıkan yol, 65° dönüş: köşenin 2,2 ve 1,7 m yanındaki istasyonlar, iç kenarda 0,54 m)
  const cornerZone = (R, v) => {
    if (v <= 0 || v >= R.v.length - 1) return 0;
    const ux = R.P[v * 3] - R.P[v * 3 - 3], uz = R.P[v * 3 + 2] - R.P[v * 3 - 1], wx = R.P[v * 3 + 3] - R.P[v * 3], wz = R.P[v * 3 + 5] - R.P[v * 3 + 2];
    const c = (ux * wx + uz * wz) / ((Math.hypot(ux, uz) * Math.hypot(wx, wz)) || 1), th = Math.acos(clamp(c, -1, 1));
    return th < 0.2 ? 0 : Math.max(R.hl[v], R.hr[v]) * Math.min(1.27, Math.tan(th / 2)) + 0.5;
  };
  // yan kol ağzı: kotun kırıldığı yerlerde kesit (ana kaplamanın kenarı, köşe payının sonu, dönüş eğrisi 3–5 m arayla)
  for (const g of mouths) {
    const e = g.W[g.W.length - 1].s, at = [g.sP]; for (let s = 2; s < g.sP - 0.8; s += 2) at.push(s);
    const k = Math.max(2, Math.ceil(g.Lb / 4)); for (let q = 1; q <= k; q++) at.push(g.sP + (g.Lb * q) / k);
    for (const s of at) if (s < e - 0.3) { const q = stationAt(g.W, s), j = q.i * 3, l = Math.hypot(q.R.P[j + 3] - q.R.P[j], q.R.P[j + 5] - q.R.P[j + 2]); if (q.t * l > 0.6 && (1 - q.t) * l > 0.6 && (q.t * l > cornerZone(q.R, q.i) && (1 - q.t) * l > cornerZone(q.R, q.i + 1) || (inc('istasyon_kose_atlandi'), false)) && !q.R.x.some(([i, t]) => i === q.i && Math.abs(t / 1000 - q.t) * l < 0.6)) addX(q.R, q.i, q.t); }
  }
  // uygula
  for (const R of roads) {
    if (R.y0) R.yb = R.y0;
    if (!R.x.length) continue;
    R.x.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const x = [];
    for (const [i, t] of R.x) { const L = x.length; if (L && x[L - 2] === i && t - x[L - 1] < 6) { if (t !== x[L - 1]) R.snap = [...(R.snap || []), [i, t, x[L - 1]]]; continue; } x.push(i, t); }
    R.x = x; R.changed = true;
    if (R.y0) { const b = Float64Array.from(R.P); for (let i = 0; i < R.y0.length; i++) b[i * 3 + 1] = R.y0[i]; const q = insertStations(b, R.f, x).P; R.yb = Float64Array.from({ length: q.length / 3 }, (_, i) => q[i * 3 + 1]); }
    const n0 = R.v.length, r = insertStations(Float64Array.from(R.P), R.f, x), n = r.P.length / 3;
    const hl = new Float64Array(n), hr = new Float64Array(n), sd = R.side && new Uint8Array(n);
    let q = 0, w = 0;
    for (let i = 0; i < n0; i++) {
      if (sd) sd[w] = R.side[i];
      hl[w] = R.hl[i]; hr[w] = R.hr[i]; w++;
      for (; q < x.length && x[q] === i; q += 2) { const t = x[q + 1] / 1000; hl[w] = R.hl[i] + (R.hl[i + 1] - R.hl[i]) * t; hr[w] = R.hr[i] + (R.hr[i + 1] - R.hr[i]) * t; if (sd) sd[w] = R.side[i] || R.side[i + 1]; w++; }
    }
    R.P = Float64Array.from(r.P); R.f = r.f; R.map = r.map; R.hl = hl; R.hr = hr; if (sd) R.side = sd; R.v = new Int32Array(n);
  }
  // kesim köşelerinin yeni sıra numarası
  const newIdx = (R, i, t) => {
    if (!R.map) return i;
    let k = R.map[i];
    if (!t) return k;
    let m = Math.round(t * 1000);
    for (const [si, a, b] of R.snap || []) if (si === i && a === m) m = b;
    for (let q = 0; q < R.x.length; q += 2) if (R.x[q] === i) { k++; if (R.x[q + 1] === m) return k; }
    throw new Error('istasyon bulunamadı');
  };
  for (const c of clusters.values()) if (c.shape) for (const A of c.arms) { A.cv = newIdx(A.cut.R, A.cut.i, A.cut.t); A.cR = A.cut.R; }
  for (const f of forks) for (const a of new Set(f.B.flatMap((b) => [b.b, b.m]))) a.i = a.R.map ? a.R.map[a.i] : a.i; // kol nesneleri paylaşılabilir: bir kez
  for (const c of clusters.values()) for (const A of [...c.arms, ...c.inner]) A.i1 = A.a.R.map ? A.a.R.map[A.a.i] : A.a.i;
  // yan kol ağzı: yeni kesitlerle birlikte kesin kot = karodaki kot + düzeltmelerin toplamı (kolun iki ucu da düzeltilmiş olabilir)
  for (const R of roads) if (R.yb) for (let i = 0; i < R.v.length; i++) R.P[i * 3 + 1] = R.yb[i];
  buildNodes();
  applyLocal(false);
  // keskin viraj kot dengelemesi: eski köşelerdeki düzeltme, araya giren istasyonlara doğrusal
  for (const [R, A] of bendDY) {
    if (!R.yb) continue;
    const n0 = A.length, M = R.map;
    for (let i = 0; i < n0; i++) {
      const k0 = M ? M[i] : i; R.P[k0 * 3 + 1] += A[i];
      if (i + 1 < n0 && M) { const k1 = M[i + 1], L = Math.hypot(R.P[k1 * 3] - R.P[k0 * 3], R.P[k1 * 3 + 2] - R.P[k0 * 3 + 2]) || 1; for (let k = k0 + 1; k < k1; k++) R.P[k * 3 + 1] += A[i] + ((A[i + 1] - A[i]) * Math.hypot(R.P[k * 3] - R.P[k0 * 3], R.P[k * 3 + 2] - R.P[k0 * 3 + 2])) / L; }
    }
  }
  for (const g of mouths) {
    const p0 = g.W[0], done = new Set();
    for (const p of walk({ R: p0.R, i: p0.R.map ? p0.R.map[p0.i] : p0.i, d: p0.d }, g.W[g.W.length - 1].s + 0.5)) for (const v of p.next ? [p, p.next] : [p]) { const k = v.R.id * 1e5 + v.i; if (done.has(k) || !v.R.yb) continue; done.add(k); v.R.P[v.i * 3 + 1] += g.f(p.s); }
  }
  buildNodes();
  // eski düğüm numaraları değişti: kümelerin düğümlerini kollardan yeniden al
  for (const c of clusters.values()) { c.N = new Set([...c.arms, ...c.inner].map((A) => A.a.R.v[A.i1])); }
}

// ---------- 8) Uç gönyeleri: yol değişse de kenar sürekli ----------
const hairpin = (p, q) => { // iki kolun düğümden çıkış yönleri: düz devamda zıt (cos ≈ -1), U dönüşünde aynı yön
  const n = p.R.v[p.i], d = (a) => { const x = a.R.P[(a.i + a.d) * 3] - NX[n], z = a.R.P[(a.i + a.d) * 3 + 2] - NZ[n], l = Math.hypot(x, z) || 1; return [x / l, z / l]; };
  const u = d(p), v = d(q); return -(u[0] * v[0] + u[1] * v[1]) < -0.17;
};
if (!metaOnly) {
  for (let n = 0; n < NX.length; n++) {
    if (INC[n].length !== 4 || deg(n) !== 2) continue;
    const [p, q] = armsOf(n);
    if (p.R === q.R && p.d !== q.d && p.i === q.i) continue;
    if (outside(p.R) || outside(q.R)) continue;
    // 100°'den keskin dönüşte (U dönüşü) gönye yok: yön ortalaması tersine döner, son dörtgen kendi üstüne bükülüp boşluk bırakıyordu
    if (hairpin(p, q)) { inc('uc_gonye_keskin_donus'); continue; }
    for (const [a, b] of [[p, q], [q, p]]) {
      const o = [b.R.P[(b.i + b.d) * 3], b.R.P[(b.i + b.d) * 3 + 2]];
      const end = a.i === 0 ? 'a' : a.i === a.R.v.length - 1 ? 'z' : null;
      if (!end) continue;
      if (!a.R[end]) { a.R[end] = o; (a.R.mit ||= {})[end] = 1; a.R.changed = true; }
    }
  }
}
if (!metaOnly) for (const f of forks) { // ayrım düğümünde ana yolun iki parçası da ortak gönyeyle buluşur
  if (!f.B.length) continue;
  const n = f.B[0].b.R.v[f.B[0].b.i], A = armsOf(n), M = f.main.map((m) => A.find((a) => a.R === m.R && a.d === m.d));
  if (!M[0] || !M[1] || M.some((a) => outside(a.R)) || hairpin(M[0], M[1])) continue;
  for (const [a, b] of [[M[0], M[1]], [M[1], M[0]]]) {
    const end = a.i === 0 ? 'a' : a.i === a.R.v.length - 1 ? 'z' : null;
    if (!end || a.R[end]) continue;
    a.R[end] = [b.R.P[(b.i + b.d) * 3], b.R.P[(b.i + b.d) * 3 + 2]]; (a.R.mit ||= {})[end] = 1; a.R.changed = true;
  }
}
for (const R of roads) R.N = normals(R.P, R.a, R.z);
const edge = (R, i, sg) => { const o = sg > 0 ? R.hl[i] : -R.hr[i]; return [R.P[i * 3] + R.N[i * 2] * o, R.P[i * 3 + 1], R.P[i * 3 + 2] + R.N[i * 2 + 1] * o]; };

// ---------- 9) Ayrılma / katılma: bağlantı kaplaması ana yolun kenarına yaslanır ----------
// Bağlantının her istasyonunda ana yol kenarının yeri (c) bulunur. Kenar bağlantının içindeyse kaplama o kenardan başlar;
// tamamen ana yolun içindeyse parça çizilmez; ayrıldıktan sonra aradaki boşluk 2 m'yi geçene dek (gore) dolu kalır.
const GORE = 2.0;
const gores = [], plans = [];
// Ayrım sınıfı (Aşama 6 raporu): 3 katman (köprü / tünel / farklı katman / rampa yakını), 4 katılma–ayrılma (bağlantı yolu ana yoldan),
// 1 / 2 Y ayrımı (eş türden iki yol) ortak kenarda kot farkı ≤ 0,3 / > 0,3 m. Sonuç: v2 ya da v1 nedeni. Yalnız sayılır.
const forkLog = [], forkClass = (b, m, maxDy) => (b.R.br || b.R.tn || m.R.br || m.R.tn || b.R.layer !== m.R.layer ? 3 : b.R.link && !m.R.link ? 4 : maxDy <= 0.3 ? 1 : 2);
const keepV1 = (set) => { for (const q of set) (q.R.keep ||= new Set()).add(q.i); }; // v1'de kalan ayrımın bağlantısı kırpılmaz: araç kendi yolunu kaybetmesin
const planOf = (f, b, m) => {
  const LIM = 420, B = walk(b, LIM), M = walk(m, LIM + 60, true);
  // ana yol, bağlantının hangi yanında (yürüyüş yönünde + sol)
  let sd = 0;
  for (const s of [8, 15, 25, 40]) { const p = ptAt(B, s), g = ptAt(M, s), p2 = ptAt(B, s + 3), l = Math.hypot(p2[0] - p[0], p2[1] - p[1]) || 1; sd += ((g[0] - p[0]) * (p2[1] - p[1]) - (g[1] - p[1]) * (p2[0] - p[0])) / l; if (Math.abs(sd) > 2) break; }
  const side = sd > 0 ? 1 : -1; // ana yol bağlantının solunda (+) / sağında (−)
  // ana yolun bağlantıya bakan kenarı
  const ME = M.map((p, q) => { const o = M[q].next || p, R = o.R, i = o.i, sg = (side > 0 ? -1 : 1) * o.d, e = edge(R, i, sg); return { x: e[0], y: e[1], z: e[2], s: p.s }; });
  const rec = { n: f.n, pts: [], x: NX[b.R.v[b.i]], z: NZ[b.R.v[b.i]] };
  let prevS = 0, ended = false, maxDy = 0, shareEnd = 0, ok = true;
  const set = [];
  for (let q = 0; q < B.length && !ended; q++) {
    const p = B[q];
    for (const v of p.next ? [p, p.next] : [p]) {
      const R = v.R, i = v.i, nx = R.N[i * 2] * v.d * side, nz = R.N[i * 2 + 1] * v.d * side; // ana yola doğru birim (gönyeli)
      let c = null, cy = 0, cs = 0, bd = 1e9;
      for (let w = 1; w < ME.length; w++) {
        const a = ME[w - 1], e = ME[w];
        if (e.s < prevS - 12 || a.s > p.s + 30) continue;
        const ex = e.x - a.x, ez = e.z - a.z, den = nx * ez - nz * ex;
        if (Math.abs(den) < 1e-6) continue;
        const t = ((a.x - p.x) * ez - (a.z - p.z) * ex) / den, u = ((a.x - p.x) * nz - (a.z - p.z) * nx) / den;
        if (u < -0.001 || u > 1.001 || Math.abs(t) > 45) continue;
        const s = a.s + (e.s - a.s) * u, dd = Math.abs(s - p.s) + Math.abs(t) * 0.2;
        if (dd < bd) { bd = dd; c = t; cy = a.y + (e.y - a.y) * u; cs = s; }
      }
      if (c === null) { if (p.s > 3) ended = true; if (p.s <= 3) set.push({ R, i, d: v.d, c: -1e3, y: p.y, s: p.s }); continue; }
      prevS = cs;
      set.push({ R, i, d: v.d, c, y: cy, s: p.s });
      const hn = side > 0 ? v.l : v.r;
      if (c > hn + GORE) { ended = true; break; }
      shareEnd = p.s; maxDy = Math.max(maxDy, Math.abs(cy - p.y));
    }
  }
  // yürüyüş sınırında hâlâ ana yola yaslıysa kaplama orada birden tam genişliğe dönerdi → v1
  let why = null;
  if (!ended && B[B.length - 1].s >= LIM - 0.5) { inc('gore_bitmeyen'); ok = false; why = 'bitmeyen'; }
  const main = new Set(); // sınır alınan ana yol kesitleri
  for (const p of M) if (p.s <= shareEnd + 3) for (const v of p.next ? [p, p.next] : [p]) main.add(v.R.id * 4096 + v.i);
  if (maxDy > (m.R.k === 0 ? 1.6 : 2.2)) { inc('gore_kot_uyusmaz'); ok = false; why = 'uyusmaz'; }
  if (process.env.AYRIM_IZ) { const [ix, iz] = process.env.AYRIM_IZ.split(',').map(Number); if (Math.hypot(rec.x - ix, rec.z - iz) < 60) console.error('AYRIM', rec.x.toFixed(1), rec.z.toFixed(1), b.R.key + '/' + b.R.ri, 'k' + b.R.k, 'ana', m.R.key + '/' + m.R.ri, 'ok', ok, 'set', set.length, 'paylasim', shareEnd.toFixed(1), 'maxDy', maxDy.toFixed(2), 'bitti', ended); }
  return { f, b, m, ok: ok && set.length >= 3, why: why || (set.length < 3 ? 'kisa' : null), set, B, side, shareEnd, maxDy, rec, main, cls: forkClass(b, m, maxDy) };
};
if (!metaOnly) {
  for (const f of forks) for (const { b, m } of f.B) { const g = planOf(f, b, m); forkLog.push(g); g.out = g.ok ? 'v2' : g.why; if (g.ok) plans.push(g); else { inc('gore_v1'); keepV1(g.set); } }
  // Bölünmüş yolun iki ucunda kollar farklı seçilmişse her yön ötekine göre kırpılır ve ortada hiç kaplama kalmaz: ikisi aynı yolu kırpsın
  const cut = (g) => g.set.filter((q) => q.s <= g.shareEnd && q.c > -900).map((q) => q.R.id * 4096 + q.i);
  const byMain = new Map();
  for (const g of plans) for (const k of g.main) (byMain.get(k) || byMain.set(k, []).get(k)).push(g);
  for (const g of plans.slice().sort((p, q) => p.shareEnd - q.shareEnd || p.rec.x - q.rec.x)) {
    if (!plans.includes(g)) continue;
    const mine = cut(g), hit = new Set();
    for (const k of mine) for (const h of byMain.get(k) || []) if (h !== g && plans.includes(h)) hit.add(h);
    const h = [...hit].find((q) => cut(q).some((k) => g.main.has(k)));
    if (!h) continue;
    const s = planOf(g.f, g.m, g.b), i = plans.indexOf(g);
    if (s.ok && s.m.R !== s.b.R) { plans[i] = s; g.out = 'cevrildi'; forkLog.push(s); s.out = 'v2'; for (const k of s.main) (byMain.get(k) || byMain.set(k, []).get(k)).push(s); inc('karsilikli_cevrilen'); } else { plans.splice(i, 1); keepV1(g.set); g.out = 'karsilikli'; inc('karsilikli_v1'); }
  }
}
// kot: ortak kenar boyunca bağlantı ana yolun kotunda (sabit); sonra 35 m'de kendi profiline döner. Aynı bağlantının öteki ucu da
// yaslıysa iki sabit bölge arasında yumuşak geçilir; geçişe yer yoksa (otoyolda %12'den, öteki yollarda %17'den dik) kısa olan v1'de kalır.
// ---------- 9a) Dikişli ayrım (Aşama 6 prototipi, DIKIS=1) ----------
// Y ayrımında kol, ana yolun kenarı boyunca onun kotuna zorlanınca başka bir kısıtla çelişiyordu (kot çelişkisi: bütün haritada 944); ayrım
// v1'e dönüyor, iki kaplama farklı kotta üst üste biniyordu (kama, yanlış zemin). Dikişte iki yüzey ayrı kalır: kol kendi kotunda, kenarı
// ana yolun kenarından |Δ| / GS kadar geri çekilir; aradaki şerit iki kenarın kotunu bağlayan bir poligondur (dikiş). Δ ≤ 0,05 m'de dikiş
// yoktur (kaplamalar buluşur, en çok 5 cm'lik kenar). Ortak kenarda kot farkı 1,5 m'yi aşan ya da kolu 3 m'den daraltacak ayrım dikişlenmez.
const DIKIS = !!process.env.DIKIS, DIKIS_EN = +(process.env.DIKIS_EN || 3), GS = 0.8, seams = [];
const seamW = (dy) => Math.max(0, Math.abs(dy) - 0.05) / GS;
const seamOk = (g) => {
  if (g.maxDy > 1.5) return inc('dikis_red_kot'), false;
  for (const q of g.set) { // kolun görünen kısmı 3 m'den daralmasın (zaten ana yolun içinde kalıp gizlenen istasyonlar sayılmaz)
    if (q.s > g.shareEnd || q.c <= -900) continue;
    const R = q.R, nearL = g.side * q.d > 0, hf = nearL ? R.hr[q.i] : R.hl[q.i], yb = R.P[q.i * 3 + 1], w = seamW(q.y - yb);
    if (q.c > -hf + 0.5 && q.c - w < -hf + DIKIS_EN) return inc('dikis_red_dar'), false;
  }
  return true;
};
if (!metaOnly) for (;;) {
  for (const R of roads) if (R.dyH) { R.dyH = null; R.dyW = null; }
  let bad = null;
  for (const g of plans) for (const q of g.set) {
    if (g.seam || q.s > g.shareEnd || q.c <= -900) continue;
    const R = q.R, h = q.y - R.P[q.i * 3 + 1], o = (R.dyW ||= new Map()).get(q.i);
    R.dyH ||= new Float64Array(R.v.length).fill(NaN);
    if (!o) { R.dyH[q.i] = h; R.dyW.set(q.i, g); } else if (o !== g && Math.abs(R.dyH[q.i] - h) > 0.15) bad ||= g.shareEnd < o.shareEnd ? g : o; // iki yanındaki yollar farklı kotta
  }
  if (!bad) for (const g of plans) {
    g.dy = [];
    if (g.seam) continue;
    let last = 0, ls = 0, to = null;
    for (const p of g.B) for (const v of p.next ? [p, p.next] : [p]) {
      const h = v.R.dyH ? v.R.dyH[v.i] : NaN, mine = v.R.dyW && v.R.dyW.get(v.i);
      if (p.s <= g.shareEnd) { if (h === h) { last = h; ls = p.s; } g.dy.push([v, h === h ? h : last, true]); continue; }
      if (h === h && mine !== g) { if (!to) to = [p.s, h, mine]; continue; }
      if (!to) g.dy.push([v, NaN, false, p.s]);
    }
    // kavşak düğümü sabittir: oradaki öteki yollar kendi kotunda kalır, bağlantı da düğüme farksız girer
    const W = g.B, e0 = W[0], e1 = W[W.length - 1], hAt = (p) => { const v = p.next || p, h = v.R.dyH ? v.R.dyH[v.i] : NaN; return h === h ? h : 0; };
    if (Math.abs(hAt(e0)) > 0.12 || (W.endNode >= 0 && Math.abs(hAt(e1)) > 0.12)) { bad = g; break; }
    if (!to && W.endNode >= 0 && e1.s > g.shareEnd) to = [e1.s, 0, g];
    const D = to ? to[0] - ls : 1e9;
    if (to && Math.abs(to[1] - last) > 0.2 && Math.abs(to[1] - last) / Math.max(D, 0.5) > (g.m.R.k === 0 ? 0.12 : 0.17)) { bad = g.shareEnd <= to[2].shareEnd ? g : to[2]; break; }
    for (const e of g.dy) if (!e[2]) e[1] = D < 70 ? last + (to[1] - last) * smooth((e[3] - ls) / D) : last * (1 - smooth((e[3] - ls) / 35));
  }
  if (!bad) break;
  if (process.env.AYRIM_IZ) { const [ix, iz] = process.env.AYRIM_IZ.split(',').map(Number); if (Math.hypot(bad.rec.x - ix, bad.rec.z - iz) < 60) console.error('AYRIM_KOT', bad.rec.x.toFixed(1), bad.rec.z.toFixed(1), bad.b.R.key + '/' + bad.b.R.ri); }
  // Dikiş (prototip, DIKIS=1): kot çelişkisinde ayrım v1'e dönmez; kol kendi kotunda kalır, ana yolla arası dikişle bağlanır (aşağıda)
  if (DIKIS && seamOk(bad)) { bad.seam = true; bad.out = 'dikis'; inc('ayrim_dikis'); continue; }
  plans.splice(plans.indexOf(bad), 1); keepV1(bad.set); bad.out = 'celiski'; inc('gore_kot_celiski'); inc('gore_v1');
}
for (const g of forkLog) if (g.out !== 'cevrildi') inc(`ayrim_sinif${g.cls}_${g.out}`);
if (process.env.AYRIM_LISTE) fs.writeFileSync(process.env.AYRIM_LISTE, JSON.stringify(forkLog.filter((g) => g.out !== 'cevrildi').map((g) => [g.cls, g.out, +g.rec.x.toFixed(1), +g.rec.z.toFixed(1), +g.maxDy.toFixed(2), g.b.R.key + '/' + g.b.R.ri, g.m.R.key + '/' + g.m.R.ri])));
for (const { set, side, shareEnd, maxDy, rec, dy, seam } of plans) {
  for (const [v, d] of dy) if (Math.abs(d) >= 0.005) { (v.R.dy ||= new Float64Array(v.R.v.length))[v.i] = d; v.R.changed = true; }
  const S = seam ? [] : null;
  for (const q of set) {
    const { R, i, d, c } = q, nearL = side * d > 0; // yol yönünde: yakın kenar sol mu
    const hn = nearL ? R.hl[i] : R.hr[i], hf = nearL ? R.hr[i] : R.hl[i];
    let v = c > hn + GORE ? hn : c;
    if (S && c > -900) { // dikiş: kenar geri çekilir (gore boyunca da); ana kenar ve kol kenarı noktaları kaydedilir
      const yb = R.P[i * 3 + 1], w = seamW(q.y - yb), sg = nearL ? 1 : -1, nx = R.N[i * 2] * sg, nz = R.N[i * 2 + 1] * sg; // yakın yana (gönyeli)
      v = Math.min(v, c - w);
      const X = R.P[i * 3], Z = R.P[i * 3 + 2];
      S.push({ s: q.s, w, m: [X + nx * c, q.y, Z + nz * c], b: [X + nx * v, yb, Z + nz * v] });
    }
    q.gap = c - hn; q.hide = false;
    if (v < -hf) { v = -hf; q.hide = true; }
    if (nearL) R.hl[i] = v; else R.hr[i] = v;
    R.changed = true;
  }
  for (let w = 1; w < set.length; w++) {
    const a = set[w - 1], e = set[w];
    if (a.R !== e.R || Math.abs(a.i - e.i) !== 1) continue;
    const R = a.R, s = Math.min(a.i, e.i);
    R.hid ||= new Uint8Array(R.v.length - 1); R.sh ||= new Uint8Array(R.v.length - 1); R.gore ||= new Uint8Array(R.v.length - 1);
    if (a.hide && e.hide) R.hid[s] = 1;
    const nearBit = side * a.d > 0 ? 1 : 2;
    if (a.gap <= GORE && e.gap <= GORE + 1.2) R.sh[s] |= nearBit;
    if (a.gap > 0.05 && e.gap > 0 && a.gap <= GORE) R.gore[s] |= nearBit;
  }
  if (S && S.length > 1) {
    S.sort((a, b) => a.s - b.s);
    const P = [], T = [];
    for (let k = 0; k + 1 < S.length; k++) {
      const a = S[k], b = S[k + 1];
      if (a.w < 0.05 && b.w < 0.05) continue;
      const o = P.length / 3; P.push(...a.m, ...a.b, ...b.b, ...b.m); T.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    if (T.length) { seams.push({ P, T, x: S[0].m[0], z: S[0].m[2], k: set[0].R.k }); inc('dikis_m', S[S.length - 1].s - S[0].s); }
  }
  rec.len = shareEnd; rec.dy = maxDy; gores.push(rec);
  inc('gore');
}
log(`gore ${ST.gore || 0}, v1'de kalan ${(ST.gore_v1 || 0) + (ST.ayrim_v1_sinir || 0) + (ST.ayrim_v1_rampa || 0)}`);

// ---------- 9b) Kalan çakışma: başka bir kaplamanın içinde kalan bağlantı kenarı dışarı çekilir ----------
// Yalnız gerçekten aynı yüzeyse: kot farkı 30 cm'yi geçerse iki kat da tam kalır. Kendi eksenini kaybedecekse sınır 10 cm,
// yoksa yoldan giden araç öteki yola geçer ve kotlar ayrılınca yanlış katta kalır.
if (!metaOnly) {
  const at = segGrid((R, i) => R.k <= 2 && !(R.hid && R.hid[i]));
  const rank = (R) => (R.link ? 0 : 1000) + (R.k === 0 ? 100 : 0) + R.w + R.id * 1e-7;
  const inside = (x, y, z, R, ux, uz, pr, node, lim) => {
    const c = at(x, z);
    for (let q = 0; q < c.length; q += 2) {
      const Q = c[q], s = c[q + 1];
      if (Q === R || rank(Q) <= pr || Q.v[s] === node || Q.v[s + 1] === node) continue; // düğümde kendi devamı engel değil
      const ax = Q.P[s * 3], az = Q.P[s * 3 + 2], ex = Q.P[s * 3 + 3] - ax, ez = Q.P[s * 3 + 5] - az, e2 = ex * ex + ez * ez || 1, el = Math.sqrt(e2);
      if (Math.abs(ex * ux + ez * uz) / el < 0.8) continue;
      const t = ((x - ax) * ex + (z - az) * ez) / e2;
      if (t < 0 || t > 1) continue;
      const o = ((x - ax) * ez - (z - az) * ex) / el, hl = Q.hl[s] + (Q.hl[s + 1] - Q.hl[s]) * t, hr = Q.hr[s] + (Q.hr[s + 1] - Q.hr[s]) * t;
      const yy = Q.P[s * 3 + 1] + (Q.P[s * 3 + 4] - Q.P[s * 3 + 1]) * t + (Q.dy ? Q.dy[s] + (Q.dy[s + 1] - Q.dy[s]) * t : 0);
      if (o < hl - 0.04 && o > -hr + 0.04 && Math.abs(yy - y) < lim) return true;
    }
    return false;
  };
  // nokta R'den başka bir yolun kaplamasında mı (sınıf, yön, sıra fark etmez; kot farkı 1 m'den az)
  const atAll = segGrid((R, i) => R.k <= 3 && !(R.hid && R.hid[i]));
  const covered = (R, x, y, z) => { const c = atAll(x, z); for (let q = 0; q < c.length; q += 2) { const Q = c[q], s = c[q + 1]; if (Q === R) continue; const ax = Q.P[s * 3], az = Q.P[s * 3 + 2], ex = Q.P[s * 3 + 3] - ax, ez = Q.P[s * 3 + 5] - az, e2 = ex * ex + ez * ez; if (e2 < 1e-4) continue; const t = ((x - ax) * ex + (z - az) * ez) / e2; if (t < 0 || t > 1) continue; const el = Math.sqrt(e2), o = ((x - ax) * ez - (z - az) * ex) / el, hl = Q.hl[s] + (Q.hl[s + 1] - Q.hl[s]) * t, hr = Q.hr[s] + (Q.hr[s + 1] - Q.hr[s]) * t, yy = Q.P[s * 3 + 1] + (Q.P[s * 3 + 4] - Q.P[s * 3 + 1]) * t; if (o < hl && o > -hr && Math.abs(yy - y) < 1) return true; } return false; };
  const out = [];
  for (const R of roads) {
    if (!(R.link || (R.ow && R.k <= 1)) || outside(R)) continue;
    const n = R.v.length, pr = rank(R);
    for (let i = 0; i < n; i++) {
      const x = R.P[i * 3], y = R.P[i * 3 + 1] + (R.dy ? R.dy[i] : 0), z = R.P[i * 3 + 2];
      if (nearRamp(x, y, z) || (R.keep && R.keep.has(i))) continue;
      const nx = R.N[i * 2], nz = R.N[i * 2 + 1], nl = Math.hypot(nx, nz) || 1, ux = -nz / nl, uz = nx / nl;
      let L = R.hl[i], r = R.hr[i];
      if (L + r < 0.05) continue;
      const lim = inside(x, y, z, R, ux, uz, pr, R.v[i], 0.3) ? 0.1 : 0.3;
      const T = (o) => inside(x + nx * o, y, z + nz * o, R, ux, uz, pr, R.v[i], lim);
      const iL = T(L), iR = T(-r);
      if (!iL && !iR) continue;
      if (iL && iR) { let any = false; for (let q = 1; q < 6; q++) if (!T(L - ((L + r) * q) / 6)) any = true; if (!any) { out.push(R, i, -r, r); continue; } if (any) continue; } // iki yan da kapalı, orta açık: dokunma
      let a = iL ? L : -r, b = iL ? -r : L; // a içeride, b dışarıda
      for (let q = 0; q < 12; q++) { const m = (a + b) / 2; if (T(m)) a = m; else b = m; }
      // bindirme payı: kenar köşede komşunun kenarına değil 0,5 m içine; komşunun kenarı parça boyunca bükülürse arada şerit açılmasın
      b = iL ? Math.min(L, b + 0.5) : Math.max(-r, b - 0.5);
      if (iL) out.push(R, i, b, r); else out.push(R, i, L, -b);
    }
  }
  // Kırpılan kenar komşu köşeye dek doğrusal ilerler; komşu yolun kenarı bükülürse ya da iki köşe birlikte kırpılırsa arada kaplamasız şerit
  // kalır. Bütün kırpmalar bilindikten sonra her parçada eski ve yeni kenar arasındaki şerit taranır: başka yolun örtmediği nokta varsa
  // parçanın iki ucundaki kırpma geri alınır (çakışma boşluktan iyidir). Taşköprü Caddesi'nin katıldığı yolda 6,6 m'lik üçgen; 1245643561'de
  // 11 m'lik parçada 1,8 m'lik şerit
  {
    const nwL = new Map(); for (let q = 0; q < out.length; q += 4) { const R = out[q]; let m = nwL.get(R); if (!m) nwL.set(R, (m = new Map())); m.set(out[q + 1], q); }
    const drop = new Set();
    for (const [R, m] of nwL) {
      const eL = (i) => (m.has(i) ? out[m.get(i) + 2] : R.hl[i]), eR = (i) => (m.has(i) ? out[m.get(i) + 3] : R.hr[i]);
      for (let i = 0; i + 1 < R.v.length; i++) {
        if (!m.has(i) && !m.has(i + 1)) continue;
        if (R.hid && R.hid[i]) continue;
        const x0 = R.P[i * 3], z0 = R.P[i * 3 + 2], x1 = R.P[i * 3 + 3], z1 = R.P[i * 3 + 5], y = R.P[i * 3 + 1] + (R.dy ? R.dy[i] : 0); if (Math.hypot(x1 - x0, z1 - z0) < 0.8) continue;
        let hole = false;
        for (const t of [0.15, 0.35, 0.5, 0.65, 0.85]) {
          const px = x0 + (x1 - x0) * t, pz = z0 + (z1 - z0) * t, nnx = R.N[i * 2] + (R.N[i * 2 + 2] - R.N[i * 2]) * t, nnz = R.N[i * 2 + 1] + (R.N[i * 2 + 3] - R.N[i * 2 + 1]) * t;
          const oL = R.hl[i] + (R.hl[i + 1] - R.hl[i]) * t, nL = eL(i) + (eL(i + 1) - eL(i)) * t, oR = -(R.hr[i] + (R.hr[i + 1] - R.hr[i]) * t), nR = -(eR(i) + (eR(i + 1) - eR(i)) * t);
          for (const [o, n2] of [[oL, nL], [oR, nR]]) if (Math.abs(o - n2) > 0.2) for (const f of [0.05, 0.15, 0.3, 0.1 * Math.abs(o - n2), 0.3 * Math.abs(o - n2), 0.5 * Math.abs(o - n2), 0.8 * Math.abs(o - n2)]) { if (f >= Math.abs(o - n2)) continue; const mo = n2 + Math.sign(o - n2) * f; if (!covered(R, px + nnx * mo, y, pz + nnz * mo)) { hole = true; break; } }
          if (hole) break;
        }
        if (hole) { if (m.has(i)) drop.add(m.get(i)); if (m.has(i + 1)) drop.add(m.get(i + 1)); }
      }
    }
    if (process.env.ARTIK_IZ) { const [ix, iz] = process.env.ARTIK_IZ.split(',').map(Number); for (let q = 0; q < out.length; q += 4) { const R = out[q], i = out[q + 1]; if (Math.hypot(R.P[i * 3] - ix, R.P[i * 3 + 2] - iz) < 15) console.error('ARTIK', R.key + '/' + R.ri, i, R.P[i * 3].toFixed(1), R.P[i * 3 + 2].toFixed(1), 'l', R.hl[i].toFixed(2), '→', out[q + 2].toFixed(2), 'r', R.hr[i].toFixed(2), '→', out[q + 3].toFixed(2), drop.has(q) ? 'GERİ' : ''); } }
    if (drop.size) { const keep = []; for (let q = 0; q < out.length; q += 4) if (!drop.has(q)) keep.push(out[q], out[q + 1], out[q + 2], out[q + 3]); inc('artik_kirpma_bosluk_atlandi', drop.size); out.length = 0; out.push(...keep); }
  }
  const touched = new Set();
  for (let q = 0; q < out.length; q += 4) { const R = out[q], i = out[q + 1]; (R.cl ||= new Uint8Array(R.v.length))[i] = out[q + 2] < R.hl[i] - 1e-6 && out[q + 3] < R.hr[i] - 1e-6 ? 3 : out[q + 2] < R.hl[i] - 1e-6 ? 1 : 2; R.hl[i] = out[q + 2]; R.hr[i] = out[q + 3]; R.changed = true; touched.add(R); }
  for (const R of touched) {
    R.hid ||= new Uint8Array(R.v.length - 1); R.sh ||= new Uint8Array(R.v.length - 1);
    for (let i = 0; i < R.v.length - 1; i++) { if (R.hl[i] + R.hr[i] < 0.06 && R.hl[i + 1] + R.hr[i + 1] < 0.06) R.hid[i] = 1; R.sh[i] |= R.cl[i] & R.cl[i + 1]; }
  }
  inc('artik_kirpilan_kose', out.length / 4);
}

// ---------- 10) Kavşak poligonları ----------
const yTri = (res, x, z) => { for (let t = 0; t < res.tri.length; t += 3) { const [a, b, d] = [0, 1, 2].map((k) => res.pts[res.tri[t + k]]), D = (b[0] - a[0]) * (d[2] - a[2]) - (d[0] - a[0]) * (b[2] - a[2]), u = ((x - a[0]) * (d[2] - a[2]) - (d[0] - a[0]) * (z - a[2])) / D, v = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / D; if (u >= -1e-3 && v >= -1e-3 && u + v <= 1.002) return a[1] + (b[1] - a[1]) * u + (d[1] - a[1]) * v; } return NaN; };
if (!metaOnly) {
  // ayrım bölgeleri kotu değiştirdi: kol çizgileri çözülen kotla yeniden (yüzey ve güvenceler bunu kullanır)
  const lift = (A) => {
    const W2 = walk({ R: A.a.R, i: A.i1, d: A.a.d }, A.W[A.W.length - 1].s + 0.01);
    if (!W2.some((p) => p.R.dy || p.R.yb)) return;
    for (const p of W2) if (p.R.dy) p.y += p.R.dy[p.i];
    W2.endNode = A.W.endNode; A.W = W2;
  };
  for (const c of clusters.values()) {
    if (!c.shape) continue;
    for (const A of [...c.arms, ...c.inner]) lift(A);
    const ends = c.arms.map((A) => {
      const R = A.cR, i = A.cv, l = edge(R, i, 1), r = edge(R, i, -1), dir = A.W.length && A.cut ? null : null;
      return { A, R, i, l, r, y: R.P[i * 3 + 1] + (R.dy ? R.dy[i] : 0), dir };
    });
    const res = finishShape(c, ends, { NX, NY, NZ });
    if (res.fail) { c.fail = res.fail; c.shape = null; inc('kavsak_v1_' + res.fail); continue; }
    // güvence: poligon, içinde kalan yol eksenlerinin tamamını örtmeli (kıvrılıp geri dönen kollarda kesim düzlemi yanlış yeri kesebilir)
    const inT = (x, z) => { for (let t = 0; t < res.tri.length; t += 3) { const [a, b, d] = [0, 1, 2].map((k) => res.pts[res.tri[t + k]]), s1 = (b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0]), s2 = (d[0] - b[0]) * (z - b[2]) - (d[2] - b[2]) * (x - b[0]), s3 = (a[0] - d[0]) * (z - d[2]) - (a[2] - d[2]) * (x - d[0]); if ((s1 >= -0.02 && s2 >= -0.02 && s3 >= -0.02) || (s1 <= 0.02 && s2 <= 0.02 && s3 <= 0.02)) return true; } return false; };
    let hole = false;
    for (const A of [...c.arms, ...c.inner]) { const e = A.cut ? A.trim : A.W[A.W.length - 1].s; for (let s = 0.3; s < e - 0.3 && !hole; s += 0.12) { const q = ptAt(A.W, s); hole = !inT(q[0], q[1]); } if (hole) break; }
    if (hole) { c.fail = 'eksen_disi'; c.shape = null; inc('kavsak_v1_eksen_disi'); continue; }
    // güvence: yüzey, kollarının kotunda olmalı (kolları farklı katlara giden düğümde tek yüzey olmaz)
    let gap = 0;
    for (const A of [...c.arms, ...c.inner]) { const e = A.cut ? A.trim : A.W[A.W.length - 1].s; for (let s = 0.5; s < e; s += 1) { const q = ptAt(A.W, s), y = yTri(res, q[0], q[1]); if (y === y) gap = Math.max(gap, Math.abs(y - q[2])); } }
    // güvence: kümenin en üst sınıf yolunun şeritleri kendi kotunda kalmalı. Bir kolun ağzı dik diye v1'de kalınca tırmanışı ana kaplamanın
    // içinde başlar, yüzey de bu rampayı ana yolun şeridine taşır (Muallim Naci Caddesi, 15 Temmuz: şeritte 2 m, araç havalanıyordu)
    const kMin = Math.min(...c.arms.map((A) => A.a.R.k));
    // aynı sınıftan kesişen başka kolun kaplaması üstündeki nokta sayılmaz: eğimli iki eş yolun kesişiminde şerit öbür yolun eğimini taşır.
    // ve Y ayrımında öbür kolun. Karşı yöndeki kol (yolun devamı) sayılır
    const dirOf = (A) => { const q = ptAt(A.W, Math.min(4, A.W[A.W.length - 1].s)), dx = q[0] - A.W[0].x, dz = q[1] - A.W[0].z, l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
    const onPeer = (A, x, z) => c.arms.some((B) => {
      if (B === A || B.a.R.k !== kMin) return false;
      const ua = dirOf(A), ub = dirOf(B); if (ua[0] * ub[0] + ua[1] * ub[1] < -0.8) return false;
      const e = B.cut ? B.trim : B.W[B.W.length - 1].s;
      for (let i = 1; i < B.W.length && B.W[i - 1].s < e; i++) { const a = B.W[i - 1], b = B.W[i], dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1e-9, t = clamp(((x - a.x) * dx + (z - a.z) * dz) / l2, 0, 1); if (Math.hypot(x - a.x - dx * t, z - a.z - dz * t) < Math.min(a.l, a.r) - 0.3) return true; }
      return false;
    });
    let gapS = 0;
    for (const A of c.arms) {
      if (A.a.R.k !== kMin) continue;
      const e = A.cut ? A.trim : A.W[A.W.length - 1].s;
      for (let s = 0.5; s < e; s += 1) {
        const q = ptAt(A.W, s), q1 = ptAt(A.W, Math.max(0, s - 0.5)), q2 = ptAt(A.W, Math.min(e, s + 0.5)), tx = q2[0] - q1[0], tz = q2[1] - q1[1], tl = Math.hypot(tx, tz) || 1;
        let k = 1; while (k < A.W.length - 1 && A.W[k].s < s) k++; const w = Math.min(A.W[k - 1].l, A.W[k - 1].r) - 1;
        if (w < 0.8) continue;
        for (const o of [w, w / 2, -w / 2, -w]) { const x = q[0] - (tz / tl) * o, z = q[1] + (tx / tl) * o, y = yTri(res, x, z); if (y === y && Math.abs(y - q[2]) > gapS && !onPeer(A, x, z)) gapS = Math.abs(y - q[2]); }
      }
    }
    if (gapS > 0.25) inc('kavsak_serit_sapma_25cm');
    if (gapS > 0.5) { if (process.env.KAVSAK_IZ) { let cx = 0, cz = 0; for (const n of c.N) { cx += NX[n] / c.N.size; cz += NZ[n] / c.N.size; } console.error('KS', cx.toFixed(1), cz.toFixed(1), gapS.toFixed(2), c.arms.length); } c.fail = 'serit_kotu'; c.shape = null; inc('kavsak_v1_serit_kotu'); continue; }
    // ölçü (yalnız sayılır): kesim kenarında basamak. Kolun ucundan 0,3 m içeride, eksende ve şerit yerlerinde (kaplama kenarından 1 m içeride)
    // yüzey ile kolun kotu (yol enine düz) farkı; araç kavşaktan yola geçerken bunu basamak olarak hisseder. Düğüm yanında kollar üst üste
    // bindiğinden orada tek doğru kot yoktur, ölçülmez.
    let gapL = 0;
    for (const A of c.arms) {
      const e = A.trim, s = Math.max(0, e - 0.3); if (e < 1) continue;
      const q = ptAt(A.W, s), q2 = ptAt(A.W, e), q1 = ptAt(A.W, Math.max(0, s - 0.5)), tx = q2[0] - q1[0], tz = q2[1] - q1[1], tl = Math.hypot(tx, tz) || 1;
      let k = 1; while (k < A.W.length - 1 && A.W[k].s < s) k++; const w = Math.min(A.W[k - 1].l, A.W[k - 1].r);
      for (const o of w < 1.6 ? [0] : [w - 1, 0, 1 - w]) { const y = yTri(res, q[0] - (tz / tl) * o, q[1] + (tx / tl) * o); if (y === y) gapL = Math.max(gapL, Math.abs(y - q[2])); }
    }
    if (process.env.KAVSAK_IZ && gapL > 0.1) { let cx = 0, cz = 0; for (const n of c.N) { cx += NX[n] / c.N.size; cz += NZ[n] / c.N.size; } console.error('KV', cx.toFixed(1), cz.toFixed(1), gapL.toFixed(2), c.arms.length); }
    if (gapL > 0.1) inc('kavsak_kesim_basamak_10cm'); if (gapL > 0.2) inc('kavsak_kesim_basamak_20cm'); if (gapL > 0.35) inc('kavsak_kesim_basamak_35cm');
    if (gap > 0.5 && argv.includes('--debug')) console.log('KOT', ends[0].l.map((v) => v.toFixed(0)).join(), 'gap', gap.toFixed(2), 'eğri', (c.warp || 0).toFixed(2), 'Rad', c.Rad.toFixed(1), c.arms.map((A) => `k${A.a.R.k}w${A.a.R.w} sert${A.hard.toFixed(1)} kes${A.trim.toFixed(1)} y${[0, 0.25, 0.5, 0.75, 1].map((q) => ptAt(A.W, A.trim * q)[2].toFixed(1)).join('/')}`).join(' | '));
    if (gap > 0.5) { c.fail = 'kot_farki'; c.shape = null; inc('kavsak_v1_kot_farki'); inc('kot_farki_' + ([...c.N].map((n) => mouthWhy.get(`${NX[n].toFixed(1)}_${NZ[n].toFixed(1)}`)).find(Boolean) || 'duzeltildi')); continue; }
    c.out = res;
    inc('kavsak_poligon'); inc('poligon_ucgen', res.tri.length / 3);
  }
  // kavşak içindeki yol parçaları
  for (const c of clusters.values()) {
    if (!c.out) continue;
    const mark = (R, a, b) => { R.jn ||= new Int32Array(R.v.length - 1).fill(-1); for (let i = Math.min(a, b); i < Math.max(a, b); i++) R.jn[i] = c.id; R.changed = true; };
    for (const A of c.arms) { // düğümden kesime yürü
      let R = A.a.R, i = A.i1, d = A.a.d, guard = 0;
      while (guard++ < 400) {
        if (R === A.cR && i === A.cv) break;
        const j = i + d;
        if (j < 0 || j >= R.v.length) { const nx = armsOf(R.v[i]).find((q) => !(q.R === R && q.d === -d && q.i === i)); if (!nx) break; ({ R, i, d } = nx); continue; }
        mark(R, i, j); i = j;
      }
      if (guard >= 400) throw new Error('kol yürüyüşü');
    }
    for (const A of c.inner) {
      let R = A.a.R, i = A.i1, d = A.a.d, guard = 0;
      while (guard++ < 400) {
        const j = i + d;
        if (j < 0 || j >= R.v.length) { if (deg(R.v[i]) !== 2) break; const nx = armsOf(R.v[i]).find((q) => !(q.R === R && q.d === -d && q.i === i)); if (!nx) break; ({ R, i, d } = nx); continue; }
        mark(R, i, j); i = j;
        if (deg(R.v[i]) !== 2) break;
      }
    }
  }
}

// ---------- 10b) Güvence: hiçbir yolun altı boş kalmaz ----------
// Kolun kırpılan yarısını başka bir kaplama (ana yol, karşı yön, poligon) örtmek zorunda. Eksende ya da 1,2 m yanında boşluk varsa o kesitin kırpması geri alınır
// (aynı kotta üst üste binen iki kaplama, yoldaki delikten iyidir). Poligona bağlanan kesim kesitleri değişmez. Denetimi: src/dev/net-bosluk.mjs
if (!metaOnly) {
  const tri = [], G = new Map(), CS = 10;
  const put = (A, B, D) => { const i = tri.length; tri.push(A, B, D); for (let a = Math.floor(Math.min(A[0], B[0], D[0]) / CS); a <= Math.floor(Math.max(A[0], B[0], D[0]) / CS); a++) for (let b = Math.floor(Math.min(A[2], B[2], D[2]) / CS); b <= Math.floor(Math.max(A[2], B[2], D[2]) / CS); b++) { const k = a * 1e6 + b, g = G.get(k); if (g) g.push(i); else G.set(k, [i]); } };
  for (const c of clusters.values()) if (c.out) { const q = c.out; for (let t = 0; t < q.tri.length; t += 3) put(q.pts[q.tri[t]], q.pts[q.tri[t + 1]], q.pts[q.tri[t + 2]]); }
  for (const R of roads) for (let i = 0; i < R.v.length - 1; i++) {
    if (R.hid && R.hid[i]) continue;
    const g = R.gore ? R.gore[i] : 0, E = (q, l, r) => [1, -1].map((s) => { const o = s > 0 ? R.hl[q] + (g & 1 ? 2.2 : 0.03) : -R.hr[q] - (g & 2 ? 2.2 : 0.03); return [R.P[q * 3] + R.N[q * 2] * o, R.P[q * 3 + 1] + (R.dy ? R.dy[q] : 0), R.P[q * 3 + 2] + R.N[q * 2 + 1] * o]; });
    const [a0, b0] = E(i), [a1, b1] = E(i + 1);
    put(a0, b0, b1); put(a0, b1, a1);
  }
  const cover = (x, y, z) => { const L = G.get(Math.floor(x / CS) * 1e6 + Math.floor(z / CS)); if (L) for (const i of L) { const A = tri[i], D = tri[i + 1], F = tri[i + 2], e1 = D[0] - A[0], f1 = D[2] - A[2], e2 = F[0] - A[0], f2 = F[2] - A[2], det = e1 * f2 - f1 * e2; if (Math.abs(det) < 1e-9) continue; const u = ((x - A[0]) * f2 - (z - A[2]) * e2) / det, v = (e1 * (z - A[2]) - f1 * (x - A[0])) / det; if (u >= -0.004 && v >= -0.004 && u + v <= 1.008 && Math.abs(A[1] + (D[1] - A[1]) * u + (F[1] - A[1]) * v - y) < 1) return true; } return false; };
  const fix = [];
  for (const R of roads) {
    if (R.k > 3 || R.w < 2.4 || outside(R) || !R.changed) continue;
    const half = R.w / 2, Y = (q) => R.P[q * 3 + 1] + (R.dy ? R.dy[q] : 0), J = (q) => R.jn && q >= 0 && q < R.jn.length && R.jn[q] >= 0;
    for (let i = 0; i < R.v.length - 1; i++) {
      if (J(i) || Math.min(R.hl[i], R.hl[i + 1], R.hr[i], R.hr[i + 1]) > Math.min(1.3, half - 0.1)) continue;
      const j = i * 3, ux = R.P[j + 3] - R.P[j], uz = R.P[j + 5] - R.P[j + 2], L = Math.hypot(ux, uz), m = Math.max(1, Math.round(L / 0.4)), o = Math.min(1.2, half - 0.6);
      if (L < 0.02) continue;
      let l = false, r = false;
      for (let q = 0; q < m; q++) {
        const t = (q + 0.5) / m, x = R.P[j] + ux * t, z = R.P[j + 2] + uz * t, y = Y(i) + (Y(i + 1) - Y(i)) * t, T = (s) => !cover(x + (uz / L) * s, y, z - (ux / L) * s);
        const c = T(0), a = T(o), b = T(-o); // + sol
        if (a || c) l = true;
        if (b || c) r = true;
      }
      if (l || r) fix.push([R, i, l, r]);
    }
  }
  for (const [R, i, l, r] of fix) {
    for (const q of [i, i + 1]) {
      if (R.jn && (R.jn[q - 1] >= 0 || R.jn[q] >= 0)) continue; // kesim kesiti poligonla ortak
      if (l && R.hl[q] < R.w / 2) R.hl[q] = R.w / 2;
      if (r && R.hr[q] < R.w / 2) R.hr[q] = R.w / 2;
    }
    if (R.hid) R.hid[i] = 0;
    inc('bosluk_onarilan');
  }
}

// Işıklı kavşaklar: poligonun 15 m yakınında OSM trafik ışığı düğümü
const sigGrid = new Map();
for (const n of osm.sig) { const k = `${Math.floor(osm.X[n] / 60)}_${Math.floor(osm.Z[n] / 60)}`; (sigGrid.get(k) || sigGrid.set(k, []).get(k)).push([osm.X[n], osm.Z[n]]); }
for (const c of clusters.values()) if (c.out) {
  const i = Math.floor(c.out.cx / 60), j = Math.floor(c.out.cz / 60);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const q of sigGrid.get(`${i + a}_${j + b}`) || []) if (c.out.pts.some((p) => Math.hypot(p[0] - q[0], p[2] - q[1]) < 15)) c.out.sig = 1;
  if (c.out.sig) inc('isikli_osm');
}
// Işık programı: J.s = [program, eksen açısı°]. Birbirine yakın poligonlar (bölünmüş yol kavşağı) tek programı paylaşır. Eksen, en büyük giriş kolunun doğrultusudur:
// ona 45°'den yakın girişler birinci evrede, ötekiler ikinci evrede geçer (roadnet.js signalAxis / signalState). Lamba ve trafik aynı kaydı okur.
if (!metaOnly) {
  const L = [];
  for (const c of clusters.values()) if (c.out) {
    const q = c.out, In = [];
    for (const A of c.arms) { const R = A.a.R, d = A.a.d; if (R.k > 2 || R.w < 4 || (R.ow && d > 0)) continue; const p = ptAt(A.W, Math.min(A.W[A.W.length - 1].s, A.trim + 8)), e = ptAt(A.W, A.trim), l = Math.hypot(p[0] - e[0], p[1] - e[1]) || 1; In.push({ ux: (p[0] - e[0]) / l, uz: (p[1] - e[1]) / l, k: R.k, w: R.w, link: R.link, r: (R.link ? 0 : 50) - R.k * 20 + R.w }); }
    if (!In.length) continue;
    const big = In.filter((a) => a.k <= 1 && !a.link);
    let cross = false;
    for (const a of big) for (const b of big) if (Math.abs(a.ux * b.ux + a.uz * b.uz) < 0.7) cross = true;
    L.push({ c, In, x: q.cx, z: q.cz, y: q.pts[0][1], big: big.length, on: Boolean(q.sig || (cross && In.length >= 3)) });
  }
  const G = new Map(), key = (x, z) => Math.floor(x / 50) * 1e5 + Math.floor(z / 50);
  for (const q of L) { const k = key(q.x, q.z); (G.get(k) || G.set(k, []).get(k)).push(q); }
  const near = (q, r) => { const o = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const p of G.get(key(q.x + a * 50, q.z + b * 50)) || []) if (p !== q && Math.hypot(p.x - q.x, p.z - q.z) < r && Math.abs(p.y - q.y) < 2.5) o.push(p); return o; };
  for (const q of L.filter((p) => p.on)) for (const p of near(q, 28)) if (p.big) p.on = true; // aynı kavşağın OSM'de işaretlenmemiş öteki poligonu
  const seen = new Set();
  for (const q of L) {
    if (!q.on || seen.has(q)) continue;
    const grp = [q]; seen.add(q);
    for (let i = 0; i < grp.length; i++) for (const p of near(grp[i], 45)) if (p.on && !seen.has(p) && Math.hypot(p.x - q.x, p.z - q.z) < 110) { seen.add(p); grp.push(p); }
    const In = grp.flatMap((g) => g.In), m = In.reduce((a, b) => (b.r > a.r || (b.r === a.r && b.ux > a.ux) ? b : a));
    if (!In.some((a) => Math.abs(a.ux * m.ux + a.uz * m.uz) < 0.7071)) { for (const g of grp) g.c.out.sig = 0; inc('isik_tek_eksen'); continue; } // kesişen giriş yok: ışık gereksiz
    const id = Math.min(...grp.map((g) => (Math.imul(Math.round(g.x), 73856093) ^ Math.imul(Math.round(g.z), 19349663)) >>> 1)) % 97, ang = ((Math.round((Math.atan2(m.ux, m.uz) * 180) / Math.PI) % 180) + 180) % 180;
    for (const g of grp) g.c.out.sig = [id, ang];
    inc('isik_programi'); inc('isikli_kavsak', grp.length);
  }
}

// ---------- 11) Yaz ----------
const forkDone = new Set(); // bütün kolları çözülen ayrım düğümleri
for (const f of forks) if (f.B && f.B.length && f.B.length === f.A.length - 2) forkDone.add(f.B[0].b.R.v[f.B[0].b.i]);
fs.mkdirSync(OUT, { recursive: true });
let bytes = 0, files = 0;
const cByTile = new Map();
for (const c of clusters.values()) if (c.out) { const k = `${Math.floor(c.out.cx / TILE)}_${Math.floor(c.out.cz / TILE)}`; (cByTile.get(k) || cByTile.set(k, []).get(k)).push(c); }
const cid = new Map(); // kalıcı kavşak kimliği: konumdan (karo üretiminden bağımsız)
for (const c of clusters.values()) if (c.out) cid.set(c.id, (Math.imul(Math.round(c.out.cx), 73856093) ^ Math.imul(Math.round(c.out.cz), 19349663)) >>> 1);
const runs = (arr, test) => { const o = []; for (let i = 0; i < arr.length; i++) { if (!test(arr[i])) continue; let j = i; while (j + 1 < arr.length && arr[j + 1] === arr[i]) j++; o.push(i, j + 1, arr[i]); i = j; } return o; };
const sigOf = new Map();
for (const c of clusters.values()) if (c.out && Array.isArray(c.out.sig)) sigOf.set(cid.get(c.id), c.out.sig);
const netTiles = [];
const bIndex = metaOnly ? null : makeIndex(roads, clusters); // 12) yol – kaldırım – bina kuralı (net/bina.mjs)
for (const key of target) {
  const T = tiles.get(key);
  if (!T.list.length) continue;
  const o = { v: 2, h: roadsHash(T.list), n: T.list.length, t: T.turns, m: T.meta.flat() };
  const g = {};
  for (const R of T.R) {
    if (!R || !R.changed) continue;
    const e = {}, half = R.w / 2;
    if (R.x.length) e.x = R.x;
    if (R.hl.some((v) => Math.abs(v - half) > 0.005)) e.l = Array.from(R.hl, cm);
    if (R.hr.some((v) => Math.abs(v - half) > 0.005)) e.r = Array.from(R.hr, cm);
    if (R.yb || R.dy) { const h = Array.from(R.v, (_, i) => (R.yb ? R.P[i * 3 + 1] - R.yb[i] : 0) + (R.dy ? R.dy[i] : 0)); if (h.some((v) => Math.abs(v) > 0.004)) e.y = h.map(cm); }
    if (R.jn) e.j = runs(R.jn, (v) => v >= 0).map((v, i) => (i % 3 === 2 ? cid.get(v) : v));
    if (R.hid && R.hid.some(Boolean)) e.h = runs(R.hid, Boolean);
    if (R.sh && R.sh.some(Boolean)) e.s = runs(R.sh, Boolean);
    if (R.gore && R.gore.some(Boolean)) e.g = runs(R.gore, Boolean);
    if (R.side) { const u = new Uint8Array(R.v.length - 1); for (let i = 0; i < u.length; i++) u[i] = R.side[i] || R.side[i + 1]; e.u = runs(u, Boolean); }
    for (const q of ['a', 'z']) if (R.mit && R.mit[q]) e[q] = [cm(R[q][0] - T.ox), cm(R[q][1] - T.oz)];
    if (Object.keys(e).length) g[R.ri] = e;
  }
  if (Object.keys(g).length) o.g = g;
  // eski kavşak diskleri: düğüm v2'de çözüldüyse çizilmez
  if (!metaOnly) {
    const jd = [];
    for (let q = 0; q < T.j.length; q += 7) {
      const x = T.ox + T.j[q] / 10, y = T.j[q + 1] / 10, z = T.oz + T.j[q + 2] / 10;
      const n = (nodeMap.get(`${Math.round(x * 100)}_${Math.round(z * 100)}`) || []).find((k) => Math.abs(NY[k] - y) < 1);
      if (n === undefined) continue;
      const A = armsOf(n), inJ = A.some((a) => a.R.jn && a.R.jn[a.d > 0 ? a.i : a.i - 1] >= 0);
      if (inJ) { jd.push(q / 7); continue; }
      if (A.length >= 3 && forkDone.has(n)) { jd.push(q / 7); continue; }
      if (A.length === 2) { const u = armDir(A[0], 4), v = armDir(A[1], 4); if (u[0] * v[0] + u[1] * v[1] < 0.2 && A.every((a) => !outside(a.R))) jd.push(q / 7); }
    }
    if (jd.length) o.jd = jd;
    inc('disk', T.j.length / 7); inc('disk_kalkan', jd.length);
  }
  const J = [];
  for (const c of cByTile.get(key) || []) {
    const q = c.out, p = [];
    for (let i = 0; i < q.pts.length; i++) p.push(cm(q.pts[i][0] - T.ox), cm(q.pts[i][1]), cm(q.pts[i][2] - T.oz));
    const e = { i: cid.get(c.id), k: q.k, p, t: q.tri, b: q.rings };
    J.push(packJunc(e));
  }
  // dikiş poligonları: kavşak poligonuyla aynı biçim, d: 1 (oyun yüzeyi en yakın yola bağlar), kenar halkası yok
  for (const m of seams) {
    if (`${Math.floor(m.x / TILE)}_${Math.floor(m.z / TILE)}` !== key) continue;
    const p = []; for (let q = 0; q < m.P.length; q += 3) p.push(cm(m.P[q] - T.ox), cm(m.P[q + 1]), cm(m.P[q + 2] - T.oz));
    J.push(packJunc({ i: ((Math.imul(Math.round(m.x * 10), 83492791) ^ Math.imul(Math.round(m.z * 10), 2654435761)) >>> 1) | 0x40000000, k: m.k, p, t: m.T, b: [], d: 1 }));
  }
  if (J.length) o.J = J;
  // karodaki yolların değdiği ışıklı kavşaklar: [kimlik, program, eksen°]… (poligon komşu karoda olabilir, kayıt yolun karosunda da durur)
  const S = [];
  for (const c of cByTile.get(key) || []) if (Array.isArray(c.out.sig)) S.push(cid.get(c.id), ...c.out.sig);
  for (const r of Object.values(g)) if (r.j) for (let q = 2; q < r.j.length; q += 3) { const sg = sigOf.get(r.j[q]); if (sg && !S.some((v, i) => i % 3 === 0 && v === r.j[q])) S.push(r.j[q], ...sg); }
  if (S.length) o.S = S;
  if (bIndex) { const q = tileBuildings(JSON.parse(fs.readFileSync(path.join(DIR, `${key}.json`), 'utf8')), T.ox, T.oz, bIndex, inc); if (q.B.length) o.B = q.B; if (q.G.length) o.G = q.G; if (q.M.length) o.M = q.M; if (q.n) o.nb = q.n; }
  const s = JSON.stringify(o);
  bytes += s.length; files++;
  fs.writeFileSync(path.join(OUT, `${key}.json`), s);
  netTiles.push(key);
}
// hangi karolarda v2 var
if (!argv.includes('--no-index')) {
const idxF = path.join(OUT, 'index.json'), old = fs.existsSync(idxF) && !argv.includes('--all') ? JSON.parse(fs.readFileSync(idxF, 'utf8')).tiles : [];
fs.writeFileSync(idxF, JSON.stringify({ v: 2, tiles: [...new Set([...old, ...netTiles])].sort() }));
}
for (const k in ST) ST[k] = Math.round(ST[k] * 10) / 10;
log(`${files} dosya, ${(bytes / 1e6).toFixed(2)} MB, bellek ${(process.memoryUsage().rss / 1e6).toFixed(0)} MB`);
if (argv.includes('--json')) console.log('JSON ' + JSON.stringify({ ...ST, dosya: files, bayt: bytes, rssMB: Math.round(process.memoryUsage().rss / 1e6) })); else console.log(ST);
if (argv.includes('--debug')) fs.writeFileSync(path.join('.shots', 'net-debug.json'), JSON.stringify({ gores, tapers: tapers.length, fails: [...clusters.values()].filter((c) => c.fail && c.fail !== 'disarida').map((c) => [c.fail, c.nodes.size, c.arms[0] && Math.round(c.arms[0].W[0].x), c.arms[0] && Math.round(c.arms[0].W[0].z)]) }));
