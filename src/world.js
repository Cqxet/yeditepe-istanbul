import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LANDMARKS, inClear, footPolys, makeLandmark } from './landmarks.js';
import { buildMosques } from './mosques.js';
import { CATALOG, pickType, boatModels } from './vehicleModels.js';
import { vehicleGeometries } from './vehicles.js';
import { createFarCity } from './farCity.js';
import { createSquareKit, fillOpenAreas, themeAt, SQUARE_ZONES, zoneAt } from './squares.js';
import { G, CITY_PBR, facadeMaterial, roadMaterial, lineMaterial, shoulderMaterial, signalLensMaterial, paverMaterial, terrainMaterial, roofMaterial, masonryMaterial } from './gfx/materials.js';
import { META, isLink, roadsHash, applyNet, section, saneLanes, unpackJunc, parseTurns, T_LEFT, T_RIGHT, T_THROUGH, T_SLIGHT_L, T_SLIGHT_R, signalEntry, signalAxis, signalShift } from './roadnet.js';

const TILE = 500;
const SEG_CELL = 16;
const POLY_CELL = 24;
const SIDEWALK_W = 1.8;
const SIDEWALK_H = 0.14;
const hkey = (cx, cz) => (cx + 100000) * 200003 + (cz + 100000);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sRand = (a, b) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const C = (h) => new THREE.Color(h);

// ---------- Palet (0..8 mimari stiller) ----------
const WALLS = [
  // 0: Tarihi kâgir / Beyoğlu apartmanı
  [0xefe3cd, 0xe2cca9, 0xe8d0be, 0xd9d4ca, 0xf3efe6, 0xd69f7c, 0xd4be97, 0xc9b7a4, 0xeddba8, 0xdfb9ae, 0xc7d2c4, 0xb9c6cf].map(C),
  // 1: Klasik 80–90'lar apartman
  [0xf2eee6, 0xe9e2d4, 0xe3d7c2, 0xdcd9d3, 0xf0e2c8, 0xd9c3a5, 0xe6d0c2, 0xcfd6d8, 0xe9d9b0, 0xd7b9a0].map(C),
  // 2: Gökdelen / cam plaza (spandrel / kolon çerçeve tonu)
  [0xcfd9e0, 0x9aa6b0, 0xb8b2a8, 0x6f7a84, 0xd8dce0].map(C),
  // 3: Tarihi taş yapı / han / kilise
  [0xe5d2b4, 0xdcc7a3, 0xe9dfc9, 0xd2c0a1, 0xe2cfae].map(C),
  // 4: Sanayi / depo / AVM
  [0xd2d4d4, 0xc3c7c8, 0xd9d3c5, 0xb7bfc4, 0xcfc6b4].map(C),
  // 5: Cumbalı ahşap Osmanlı / İstanbul evi
  [0xb85842, 0xd7a855, 0x6f8fa8, 0x8ea386, 0x7b563c, 0xe7dcc6, 0xc97b68, 0x9e6b43, 0xd4be8b, 0x5c7285].map(C),
  // 6: 70'ler betonarme / mozaik apartman
  [0xd8d1c2, 0xc9c2b2, 0xd7c19e, 0xc5aa8f, 0xc8cdc0, 0xbab4a8, 0xd4c8b4, 0xbfb6a4].map(C),
  // 7: Yeni nesil rezidans / mantolama
  [0xf4f3ef, 0xe6e4de, 0xdcd8cf, 0xc8ccd0, 0xede6da, 0xd4cec4].map(C),
  // 8: Gecekondu / müstakil küçük ev
  [0xd5cfc2, 0xc8d2cf, 0xe1d7b8, 0xc9a896, 0xbcb7ad, 0xd8c3b8, 0xe6e2d8].map(C),
];
const TILES_RED = [0xb9583a, 0xa54d34, 0xc4694a, 0x96483a, 0xc7744c, 0x8f4c3c, 0xb56644].map(C);
const FLAT_ROOF = [0x9b9893, 0x85827d, 0xaaa59d, 0x7a7774, 0xa8745f, 0x666a70, 0x8e8980].map(C);
const CLASS_COL = [0x9f9a8e, 0x718c52, 0x50703c, 0x647d50, 0xbdb5a6, 0xd6c8a2, 0x5c8f50, 0x8a8c5c, 0x6a6a58].map(C);
const cUrb2 = C(0x8f8c80);
const cRock = C(0x9a917f);
const cPave = C(0xa39c90), cYard = C(0x77787a);
const cSea = C(0x24475e);
const cConc = C(0xa7a49d);
const cConcD = C(0x8c8983);
const cStone = C(0xb8ab95);
const cCurb = C(0xd0ccc3);
const cCurbS = C(0x8f8c86); // bordür taşı (eskimiş beton)
const ROAD_TINT = [0xb8bac0, 0xc2c4c9, 0xcdced1, 0xd6cfc3, 0xe4dccd, 0xdcd3c2].map(C);

function inPoly(x, z, p) {
  let c = false;
  for (let i = 0, n = p.length / 2, j = n - 1; i < n; j = i++) {
    const zi = p[i * 2 + 1], zj = p[j * 2 + 1];
    if (zi > z !== zj > z && x < ((p[j * 2] - p[i * 2]) * (z - zi)) / (zj - zi) + p[i * 2]) c = !c;
  }
  return c;
}

// ---------- Geometri biriktirici ----------
// Büyüyen türlü dizi. Karo kurarken her köşe sıradan diziye push ediliyor, sonra Float32'ye çevriliyordu: çöp toplamanın ve
// kurma süresinin büyük kısmıydı. Depo, ağ kurulunca havuza döner ve sonraki karoda yeniden kullanılır.
const POOL = { f: [], i: [] };
class Vec {
  constructor(k) { this.k = k; this.a = POOL[k].pop() || (k === 'f' ? new Float32Array(3072) : new Uint32Array(1536)); this.length = 0; }
  need(n) { // n eleman daha sığsın
    const L = this.length + n;
    if (L <= this.a.length) return;
    const b = new this.a.constructor(Math.max(L, this.a.length * 2));
    b.set(this.a.subarray(0, this.length));
    this.a = b;
  }
  push(...v) { this.need(v.length); for (const q of v) this.a[this.length++] = q; }
  take(T = this.a.constructor) { // tam boy kopya; depo havuza döner
    const o = T === this.a.constructor ? this.a.slice(0, this.length) : new T(this.a.subarray(0, this.length));
    if (POOL[this.k].length < 24) POOL[this.k].push(this.a);
    this.a = null;
    return o;
  }
}
class Buf {
  constructor(uv = true) { this.p = new Vec('f'); this.n = new Vec('f'); this.u = uv ? new Vec('f') : null; this.c = new Vec('f'); this.i = new Vec('i'); this.f = null; this.fv = null; this.r = null; this.rv = null; }
  extra(k) { this[k] = new Vec('f'); this[k + 'v'] = [0, 0, 0, 0]; return this; } // köşe başına 4 ek değer: f (cephe) ya da r (yol)
  v(x, y, z, nx, ny, nz, u, w, c) {
    const P = this.p, N = this.n, C = this.c, j = P.length;
    if (j + 3 > P.a.length) P.need(3);
    if (j + 3 > N.a.length) N.need(3);
    if (j + 3 > C.a.length) C.need(3);
    let A = P.a; A[j] = x; A[j + 1] = y; A[j + 2] = z; P.length = j + 3;
    A = N.a; A[j] = nx; A[j + 1] = ny; A[j + 2] = nz; N.length = j + 3;
    A = C.a; A[j] = c.r; A[j + 1] = c.g; A[j + 2] = c.b; C.length = j + 3;
    if (this.u) { const U = this.u, k = U.length; if (k + 2 > U.a.length) U.need(2); U.a[k] = u; U.a[k + 1] = w; U.length = k + 2; }
    if (this.f) this.four(this.f, this.fv);
    if (this.r) this.four(this.r, this.rv);
    return j / 3;
  }
  four(V, q) { const k = V.length; if (k + 4 > V.a.length) V.need(4); const A = V.a; A[k] = q[0]; A[k + 1] = q[1]; A[k + 2] = q[2]; A[k + 3] = q[3]; V.length = k + 4; }
  idx3(a, b, c) { const I = this.i, k = I.length; if (k + 3 > I.a.length) I.need(3); I.a[k] = a; I.a[k + 1] = b; I.a[k + 2] = c; I.length = k + 3; }
  // a,b,c,d saat yönünün tersine (dışarıdan bakınca) dörtgen; düz normal
  quad(a, b, c, d, col, uv) {
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2], e2x = d[0] - a[0], e2y = d[1] - a[1], e2z = d[2] - a[2];
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const i = this.p.length / 3;
    this.v(a[0], a[1], a[2], nx, ny, nz, uv ? uv[0] : a[0] / 4, uv ? uv[1] : a[2] / 4, col);
    this.v(b[0], b[1], b[2], nx, ny, nz, uv ? uv[2] : b[0] / 4, uv ? uv[3] : b[2] / 4, col);
    this.v(c[0], c[1], c[2], nx, ny, nz, uv ? uv[4] : c[0] / 4, uv ? uv[5] : c[2] / 4, col);
    this.v(d[0], d[1], d[2], nx, ny, nz, uv ? uv[6] : d[0] / 4, uv ? uv[7] : d[2] / 4, col);
    this.idx3(i, i + 1, i + 2); this.idx3(i, i + 2, i + 3);
  }
  tri(a, b, c, col, uv) {
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2], e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const i = this.p.length / 3;
    this.v(a[0], a[1], a[2], nx, ny, nz, uv ? uv[0] : a[0] / 4, uv ? uv[1] : a[2] / 4, col);
    this.v(b[0], b[1], b[2], nx, ny, nz, uv ? uv[2] : b[0] / 4, uv ? uv[3] : b[2] / 4, col);
    this.v(c[0], c[1], c[2], nx, ny, nz, uv ? uv[4] : c[0] / 4, uv ? uv[5] : c[2] / 4, col);
    this.idx3(i, i + 1, i + 2);
  }
  // eksen hizalı olmayan kutu: merkez (x,z), yarı boy hu/hv, yön (ux,uz)
  box(x, z, ux, uz, hu, hv, y0, y1, col, top = col) {
    const P = (a, b, y) => [x + ux * hu * a - uz * hv * b, y, z + uz * hu * a + ux * hv * b];
    const k = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let i = 0; i < 4; i++) {
      const [a, b] = k[i], [c, d] = k[(i + 1) % 4];
      this.quad(P(a, b, y0), P(a, b, y1), P(c, d, y1), P(c, d, y0), col, [0, 0, 0, 1, 1, 1, 1, 0]);
    }
    this.quad(P(-1, -1, y1), P(-1, 1, y1), P(1, 1, y1), P(1, -1, y1), top);
  }
  mesh(mat, cast = false, receive = true) {
    if (!this.i.length) return null;
    const g = new THREE.BufferGeometry(), big = this.p.length / 3 > 65535, A = (v, k) => new THREE.BufferAttribute(v.take(), k);
    g.setAttribute('position', A(this.p, 3));
    g.setAttribute('normal', A(this.n, 3));
    if (this.u) g.setAttribute(this.f ? 'fuv' : 'uv', A(this.u, 2));
    if (this.f) g.setAttribute('aF', A(this.f, 4));
    if (this.r) g.setAttribute('aRd', A(this.r, 4));
    g.setAttribute('color', A(this.c, 3));
    g.setIndex(new THREE.BufferAttribute(this.i.take(big ? Uint32Array : Uint16Array), 1));
    const m = new THREE.Mesh(g, mat);
    m.castShadow = cast;
    m.userData.cast = cast;
    m.receiveShadow = receive;
    return m;
  }
}

// Paylaşılan instanced prop geometrileri
function buildPropGeometries() {
  const pole = new THREE.CylinderGeometry(0.06, 0.11, 6.2, 6); pole.translate(0, 3.1, 0);
  const lampHead = new THREE.SphereGeometry(0.24, 8, 6); lampHead.scale(1, 0.75, 1); lampHead.translate(0, 6.3, 0);
  const trunk = new THREE.CylinderGeometry(0.14, 0.26, 3.6, 5); trunk.translate(0, 1.8, 0);
  // çınar: birkaç blobdan oluşan taç
  const blob = (r, x, y, z, sy) => { const g = new THREE.IcosahedronGeometry(r, 1); g.scale(1, sy, 1); g.translate(x, y, z); return g; };
  const merge = (arr) => {
    const pos = [], nor = [];
    for (const g of arr) {
      const p = g.attributes.position, n = g.attributes.normal;
      for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); }
    }
    const o = new THREE.BufferGeometry();
    o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    o.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    return o;
  };
  const crown = merge([blob(1.9, 0, 5.2, 0, 0.85), blob(1.35, 1.25, 4.5, 0.4, 0.8), blob(1.3, -1.0, 4.6, 0.8, 0.8), blob(1.2, 0.1, 4.4, -1.3, 0.8)]);
  const crownFar = blob(2.5, 0, 4.9, 0, 0.8);
  const cypress = new THREE.ConeGeometry(0.95, 8.4, 7); cypress.translate(0, 4.8, 0);
  const pine = merge([blob(2.1, 0, 6.6, 0, 0.42), blob(1.5, 0.8, 6.1, 0.6, 0.4)]);
  return { pole, lampHead, trunk, crown, crownFar, cypress, pine };
}

// Karo klasörü. Geliştirme modunda ?tiles=<klasör> ile başka bir karo seti denenebilir (ör. tiles-ghsl).
const TILE_DIR = (import.meta.env.DEV && /^[a-z0-9-]+$/i.test(new URLSearchParams(location.search).get('tiles') || '') && new URLSearchParams(location.search).get('tiles')) || 'tiles';
const TILE_BASE = `${import.meta.env.BASE_URL}${TILE_DIR}/`;
// Yol ağı v2 (public/tiles/net, src/roadnet.js). false: oyun yalnız eski yol verisini okur. Geliştirmede ?net=0 aynı işi yapar.
const KEEP_ARRAYS = import.meta.env.DEV && new URLSearchParams(location.search).get('dizi') === '1'; // test: çizilen geometriyi okuyan testler (mapTest.walls)
const NET_V2 = !(import.meta.env.DEV && new URLSearchParams(location.search).get('net') === '0');

// ---- GHSL yükseklik düzeltmesi (0.9d) ----
// Binaların ~%93'ünün yüksekliği tahmin. scripts/ghsl-factors.py her 100 m kare için bir oran üretir (ghsl.bin):
// o karedeki tahmini-yükseklikli konut binaları uydudan ölçülen ortalama bina yüksekliğine (GHSL) doğru çekilir.
// Dosya yoksa ya da ?ghsl=0 ise düzeltme yapılmaz.
let ghsl = null;
async function loadGhsl(base) {
  if (import.meta.env.DEV && new URLSearchParams(location.search).get('ghsl') === '0') return;
  try {
    const meta = await (await fetch(`${base}ghsl.json`)).json();
    const data = new Uint8Array(await (await fetch(`${base}ghsl.bin`)).arrayBuffer());
    if (data.length === meta.w * meta.h) ghsl = { ...meta, data };
  } catch { /* yoksa düzeltme yok */ }
}
// scripts/ghsl-factors.py'deki adjustable() ile aynı kural: konut/tarihi doku (stil 0/1), < 36 m, OSM kat bilgisinden gelmemiş
export function ghslHeight(style, h, x, z) {
  if (!ghsl || (style !== 0 && style !== 1) || h >= 36) return h;
  const k = (h - 0.9) / 3.15;
  if (k >= 1 && Math.abs(k - Math.round(k)) < 0.02) return h;
  const cx = Math.floor((x - ghsl.x0) / ghsl.cell), cz = Math.floor((z - ghsl.z0) / ghsl.cell);
  if (cx < 0 || cz < 0 || cx >= ghsl.w || cz >= ghsl.h) return h;
  return Math.max(3.2, h * ghsl.data[cz * ghsl.w + cx] / ghsl.scale);
}

export function createWorld(scene, textures, waterMat, treeKit) {
  // gerçekçi grafik pilotu bölgesi (gölgelendiricilerde fotoğraf tabanlı malzemeler yalnızca burada)
  const pilot = SQUARE_ZONES.find((q) => q.pilot);
  if (pilot) G.uPilot.value.set(pilot.x0, pilot.z0, pilot.x1, pilot.z1);
  const LOAD_R = 2; // 5×5 detaylı karo; ötesi farCity
  const N = 49, CELLS = 48, CELL = TILE / CELLS;

  const available = new Set();
  const loaded = new Map();
  const loading = new Set();
  const failed = new Map();
  const queue = [];
  let building = null; // { it, d }
  let stage = ''; const stepLog = []; // geliştirme: uzun karo adımları (aşama, ms)
  // Karo inşası kare bütçesine bağlı: döngüler bütçe dolunca (over) bir sonraki kareye bırakır
  let sliceEnd = 0, removeWait = 0;
  const over = () => performance.now() > sliceEnd;
  let warmR = null, warmCam = null, asyncWarm = false; // açılışta (yükleme ekranı arkasında) beklemeden derlenir // yeni karonun gölgelendiricilerini göstermeden önce derlemek için (main.js setWarmup)
  const segHash = new Map();
  const netTiles = new Set(); // v2 kaydı olan karolar
  const sigs = new Map(); // ışıklı kavşak kimliği → [program, eksen°]
  const juncs = new Map(), juncHash = new Map(), juncSegs = new Map(); // v2 kavşak poligonları: kimlik → kavşak; hücre → [kavşak]; kimlik → içindeki yol parçaları
  let roadVer = 0; // yol parçası eklendi / silindi
  const polyHash = new Map();
  const navNodes = new Map();
  const takenParked = new Set();
  let overviewData = null;
  let overviewImg = null;
  let lines = { lines: [], ferries: [], water: [] };
  let range = [-53, 48, -58, 22];
  let far = null;
  let lightState = { win: 0.6, lamp: 0.7, halos: true };

  // ---------- Materyaller ----------
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.03, vertexColors: true, ...o });
  const facadeMat = facadeMaterial();
  const roofTileMat = roofMaterial(std({ map: textures.roofTileTex, side: THREE.DoubleSide }), 'tile');
  const roofFlatMat = roofMaterial(std({ map: textures.roofFlatTex }), 'flat');
  const roofDetMat = std({ roughness: 0.6, metalness: 0.15, side: THREE.DoubleSide }); // çatı eklentileri (0.9c)
  const facadeDetMat = masonryMaterial(std({ roughness: 0.82 }), 0, 0, 0.55); // pilot: korniş, silme, denizlik, pervaz (taş/sıva)
  const terrainMat = terrainMaterial(std({ map: textures.groundTex, roughness: 0.96, metalness: 0 }));
  const po = (f) => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f });
  const asphaltMat = roadMaterial(std({ map: textures.roadAsphalt, roughness: 0.9, ...po(-2) }));
  const cobbleMat = paverMaterial(std({ map: textures.roadCobble, roughness: 0.9, ...po(-1) }), 'cob');
  const sidewalkMat = paverMaterial(std({ map: textures.sidewalkTex, roughness: 0.92, ...po(-3) }), 'side');
  const lineMat = lineMaterial(std({ roughness: 0.7, ...po(-6) }));
  const shoulderMat = shoulderMaterial(std({ roughness: 0.97, metalness: 0, side: THREE.DoubleSide, ...po(-1) }));
  const structMat = masonryMaterial(std({ roughness: 0.85, side: THREE.DoubleSide }), 0, 0, 0.75);
  const cityWallMat = masonryMaterial(std({ roughness: 0.92 }), 0.8, 0.36, 1, 1);
  const tramTrackMat = new THREE.MeshStandardMaterial({ map: textures.tramTrackTex, vertexColors: true, transparent: true, roughness: 0.5, metalness: 0.35, depthWrite: false, ...po(-8) });
  const railTrackMat = std({ map: textures.railTrackTex, ...po(-4) });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.55, metalness: 0.5 });
  const tunnelLightMat = new THREE.MeshBasicMaterial({ color: 0xfff1d6 });
  const lampBulbMat = new THREE.MeshStandardMaterial({ color: 0xfff0cf, emissive: C(0xffc062), emissiveIntensity: 0.8, roughness: 0.3 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6a5442, roughness: 0.95 });
  const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true });
  const haloMat = new THREE.PointsMaterial({ map: textures.haloTex, color: 0xffc970, size: 7, sizeAttenuation: true, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
  const carPaintMat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.3 });
  const carDetailMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.25 });
  const sqKit = createSquareKit();
  const sigLens = { R: signalLensMaterial('R'), A: signalLensMaterial('A'), G: signalLensMaterial('G') };
  const propGeos = buildPropGeometries();
  const sharedGeos = new Set([...Object.values(propGeos), ...Object.values(sqKit.geo)]);
  let lampVersion = 0;
  const balcGeo = (() => {
    const parts = [];
    const bx = (w, h, dp, x, y, z, col) => { const g = new THREE.BoxGeometry(w, h, dp).toNonIndexed(); g.translate(x, y, z); g.deleteAttribute('uv'); const c = C(col), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); parts.push(g); };
    bx(1, 0.16, 1.15, 0, -0.06, 0.575, 0xb9b3a8);
    bx(1, 0.05, 0.05, 0, 1.02, 1.12, 0x3a3d40);
    for (const x of [-0.485, 0.485]) bx(0.02, 0.05, 1.1, x, 1.02, 0.57, 0x3a3d40);
    bx(0.98, 0.72, 0.03, 0, 0.5, 1.12, 0x8f9aa0);
    for (const x of [-0.485, 0.485]) bx(0.015, 0.72, 1.06, x, 0.5, 0.57, 0x8f9aa0);
    for (const x of [-0.49, -0.16, 0.16, 0.49]) bx(0.02, 1.0, 0.05, x, 0.5, 1.12, 0x3a3d40);
    return mergeGeometries(parts, false);
  })();
  const balcMat = std({ roughness: 0.55, metalness: 0.15 });
  // balkon parça boyu ve kaliteye göre dinamik görünürlük / gölge mesafesi (m)
  // Parça küçüldükçe gölge azalır ama çizim çağrısı artar: 250 m dengeli (en fazla 36)
  const BALC_CELL = 250;
  const Q_WORLD = {
    // facR: 3D cephe detayının kurulup göründüğü yarıçap (m), facShadowR: gölge düşürdüğü yarıçap (Ortaköy pilotunun şehre yayılması)
    high: { balcR: Infinity, balcShadowR: 200, parkR: Infinity, lampDd: 2, sqDd: 1, roofDd: 1, facR: 180, facShadowR: 80 },
    medium: { balcR: 280, balcShadowR: 0, parkR: 480, lampDd: 1, sqDd: 1, roofDd: 1, facR: 120, facShadowR: 0 },
    low: { balcR: 160, balcShadowR: 0, parkR: 300, lampDd: 1, sqDd: 0, roofDd: 0, facR: 0, facShadowR: 0 },
  };
  let quality = 'high';
  let lastPos = [0, 0];
  // her karede: kaliteye göre yakın balkon parçaları görünür/gölge düşürür, park araçları mesafeye göre gizlenir
  function updateDynamicLOD(x, z) {
    lastPos = [x, z];
    const cfg = Q_WORLD[quality];
    for (const t of loaded.values()) {
      if (!t.done) continue;
      const dd = Math.max(Math.abs(t.tx - lodC[0]), Math.abs(t.tz - lodC[1]));
      if (t.balcMeshes) {
        const inRing = dd <= 1;
        for (const m of t.balcMeshes) {
          if (!inRing) { m.visible = false; m.castShadow = false; continue; }
          const c = m.boundingSphere.center;
          const dist = Math.hypot(c.x - x, c.z - z) - m.boundingSphere.radius;
          m.visible = dist < cfg.balcR;
          m.castShadow = m.visible && dist < cfg.balcShadowR;
        }
      }
      if (t.facCells && dd <= 1) updateFacadeCells(t, x, z, cfg);
      if (t.parkMesh) {
        const pVis = cfg.parkR === Infinity || Math.hypot(t.ox + TILE / 2 - x, t.oz + TILE / 2 - z) < cfg.parkR;
        for (const pair of Object.values(t.parkMesh)) { pair[0].visible = pVis; pair[1].visible = pVis; }
      }
    }
  }
  sharedGeos.add(balcGeo);
  const veh = vehicleGeometries(); // uzak park araçları için düşük poligon
  for (const t of Object.values(veh)) for (const k of ['paint', 'detail', 'head', 'tail']) sharedGeos.add(t[k]);

  for (const lm of LANDMARKS) if (lm.alwaysMount) scene.add(makeLandmark(lm, lm.baseY || 0));

  // ---------- Arazi ----------
  const triH = (h, u, v) => {
    const i = u >= CELLS ? CELLS - 1 : u | 0, j = v >= CELLS ? CELLS - 1 : v | 0;
    const fu = u - i, fv = v - j, k = j * N + i;
    if (fu + fv <= 1) return h[k] * (1 - fu - fv) + h[k + 1] * fu + h[k + N] * fv;
    return h[k + N + 1] * (fu + fv - 1) + h[k + 1] * (1 - fv) + h[k + N] * (1 - fu);
  };
  function terrainHeightAt(x, z) {
    const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE);
    const t = loaded.get(`${tx}_${tz}`);
    if (!t) return null;
    return triH(t.h, (x - tx * TILE) / CELL, (z - tz * TILE) / CELL);
  }
  // Karo inşası sırasında: komşu yüklü değilse kendi kenarına sıkıştır
  function localH(d, x, z) {
    const t = terrainHeightAt(x, z);
    if (t !== null) return t;
    return triH(d.h, clamp((x - d.ox) / CELL, 0, CELLS - 0.001), clamp((z - d.oz) / CELL, 0, CELLS - 0.001));
  }
  function classAt(x, z) {
    const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE);
    const t = loaded.get(`${tx}_${tz}`);
    if (!t) return 0;
    return t.g.charCodeAt(Math.round((z - tz * TILE) / CELL) * N + Math.round((x - tx * TILE) / CELL)) - 48;
  }

  function buildTerrain(d) {
    const pos = new Float32Array(N * N * 3), nor = new Float32Array(N * N * 3), col = new Float32Array(N * N * 3), uv = new Float32Array(N * N * 2), pave = new Float32Array(N * N);
    const c = new THREE.Color();
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, h = d.h[k], x = d.ox + i * CELL, z = d.oz + j * CELL;
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
      uv[k * 2] = x / 9; uv[k * 2 + 1] = z / 9;
      const hl = localH(d, x - CELL, z), hr = localH(d, x + CELL, z), hu = localH(d, x, z - CELL), hd = localH(d, x, z + CELL);
      let nx = hl - hr, ny = 2 * CELL, nz = hu - hd;
      if (i === 0 && !loaded.has(`${d.tx - 1}_${d.tz}`)) nx *= 2;
      if (i === N - 1 && !loaded.has(`${d.tx + 1}_${d.tz}`)) nx *= 2;
      if (j === 0 && !loaded.has(`${d.tx}_${d.tz - 1}`)) nz *= 2;
      if (j === N - 1 && !loaded.has(`${d.tx}_${d.tz + 1}`)) nz *= 2;
      const l = Math.hypot(nx, ny, nz);
      nor[k * 3] = nx / l; nor[k * 3 + 1] = ny / l; nor[k * 3 + 2] = nz / l;
      const cls = d.g.charCodeAt(k) - 48;
      const r = sRand(x * 0.13, z * 0.17);
      if (h < -0.05) c.copy(cSea);
      else {
        c.copy(CLASS_COL[cls] || CLASS_COL[0]);
        if (cls === 0) {
          const th = themeAt(x, z);
          if (th === 1) c.lerp(CLASS_COL[1], 0.9);
          else if (th === 2) { c.copy(cYard); pave[k] = 0.5; } else if (th === 3) { c.copy(cPave); pave[k] = 1; } else { c.lerp(cUrb2, r); if (r > 0.6) c.lerp(CLASS_COL[1], 0.5); }
        } else if (cls === 4) { c.copy(cPave); pave[k] = 1; }
        const steep = 1 - ny / l;
        if (steep > 0.09 && cls !== 4) { pave[k] = 0; c.lerp(cls === 0 ? CLASS_COL[1] : cRock, Math.min(0.6, (steep - 0.09) * 4)); }
        c.multiplyScalar(0.9 + 0.2 * r);
      }
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
    const idx = [], cut = d.cut, SUB = 5;
    const pp = [], pn = [], pc = [], pu = [], pa = [], pi = [];
    for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) {
      const a = j * N + i, b = a + 1, e = a + N, f = e + 1;
      if (d.h[a] < -1.4 && d.h[b] < -1.4 && d.h[e] < -1.4 && d.h[f] < -1.4) continue;
      if (cut && cut.near(d.ox + (i + 0.5) * CELL, d.oz + (j + 0.5) * CELL, CELL * 0.75)) {
        // yarma / tünel gövdesi bu hücreye giriyor: hücreyi 5×5 alt parçayla aynı yüzeyde yeniden ör, kesime girenleri at
        const S1 = SUB + 1, ks = new Uint8Array(S1 * S1), base = pp.length / 3;
        let anyCut = false;
        for (let sb = 0; sb <= SUB; sb++) for (let sa = 0; sa <= SUB; sa++) {
          const fu = sa / SUB, fv = sb / SUB, x = d.ox + (i + fu) * CELL, z = d.oz + (j + fv) * CELL, h = triH(d.h, i + fu, j + fv);
          if (cut.test(x, z, h)) { ks[sb * S1 + sa] = 1; anyCut = true; }
          const w00 = (1 - fu) * (1 - fv), w10 = fu * (1 - fv), w01 = (1 - fu) * fv, w11 = fu * fv;
          const mixA = (arr, c, k) => arr[a * k + c] * w00 + arr[b * k + c] * w10 + arr[e * k + c] * w01 + arr[f * k + c] * w11;
          pp.push(x, h, z); pu.push(x / 9, z / 9); pa.push(mixA(pave, 0, 1));
          pn.push(mixA(nor, 0, 3), mixA(nor, 1, 3), mixA(nor, 2, 3)); pc.push(mixA(col, 0, 3), mixA(col, 1, 3), mixA(col, 2, 3));
        }
        if (!anyCut) { pp.length = pn.length = pc.length = base * 3; pu.length = base * 2; pa.length = base; idx.push(a, e, b, b, e, f); continue; }
        const gone = (sa, sb) => { const q = sb * S1 + sa; return ks[q] || ks[q + 1] || ks[q + S1] || ks[q + S1 + 1]; };
        for (let sb = 0; sb < SUB; sb++) for (let sa = 0; sa < SUB; sa++) {
          const q = sb * S1 + sa;
          const A = base + q, B = A + 1, E = A + S1, F = E + 1;
          if (gone(sa, sb)) {
            // atılan parçanın yerine yarma yolunun altında taban ve duran araziye kadar yan yüz: duvarla arazi arasında
            // kalan aralıktan (çatal, refüj) deniz görünmesin
            let y = Infinity;
            for (const v of [A, B, E, F]) { const g = cut.floor(pp[v * 3], pp[v * 3 + 2]); if (g !== null) y = Math.min(y, g, pp[v * 3 + 1] - 0.05); }
            if (y === Infinity) continue;
            const o = pp.length / 3;
            for (const v of [A, B, E, F]) { pp.push(pp[v * 3], y, pp[v * 3 + 2]); pn.push(0, 1, 0); pc.push(pc[v * 3], pc[v * 3 + 1], pc[v * 3 + 2]); pu.push(pu[v * 2], pu[v * 2 + 1]); pa.push(pa[v]); }
            pi.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
            for (const [u, v, na, nb] of [[A, B, sa, sb - 1], [F, E, sa, sb + 1], [E, A, sa - 1, sb], [B, F, sa + 1, sb]]) { // içeri bakan kenarlar
              if (ks[u - base] || ks[v - base] || (na >= 0 && na < SUB && nb >= 0 && nb < SUB && gone(na, nb))) continue;
              if (cut.inside(pp[u * 3], pp[u * 3 + 2]) || cut.inside(pp[v * 3], pp[v * 3 + 2])) continue;
              const w = pp.length / 3;
              for (const [m, low] of [[u, 0], [v, 0], [u, 1], [v, 1]]) { pp.push(pp[m * 3], low ? y : pp[m * 3 + 1], pp[m * 3 + 2]); pn.push(0, 1, 0); pc.push(pc[m * 3], pc[m * 3 + 1], pc[m * 3 + 2]); pu.push(pu[m * 2], pu[m * 2 + 1]); pa.push(pa[m]); }
              pi.push(w, w + 2, w + 1, w + 1, w + 2, w + 3);
            }
            continue;
          }
          pi.push(A, E, B, B, E, F); // arazi üçgenleriyle aynı köşegen: yüzey birebir örtüşür
        }
        continue;
      }
      idx.push(a, e, b, b, e, f);
    }
    if (cut) { d.tcol = col; d.tnor = nor; d.tpave = pave; } // rampa kenarı toprak şeridi aynı rengi alsın
    if (!idx.length && !pi.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aPave', new THREE.BufferAttribute(pave, 1));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, terrainMat);
    m.receiveShadow = true;
    if (!pi.length) return [m];
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3));
    pg.setAttribute('normal', new THREE.Float32BufferAttribute(pn, 3));
    pg.setAttribute('uv', new THREE.Float32BufferAttribute(pu, 2));
    pg.setAttribute('color', new THREE.Float32BufferAttribute(pc, 3));
    pg.setAttribute('aPave', new THREE.Float32BufferAttribute(pa, 1));
    pg.setIndex(pi);
    const pm = new THREE.Mesh(pg, terrainMat);
    pm.receiveShadow = true;
    return [m, pm];
  }

  // ---------- Yollar ----------
  function addSegHash(seg) {
    const pad = Math.max(seg.l0, seg.l1, seg.r0, seg.r1) + SIDEWALK_W + 0.4;
    const x0 = Math.floor((Math.min(seg.ax, seg.bx) - pad) / SEG_CELL), x1 = Math.floor((Math.max(seg.ax, seg.bx) + pad) / SEG_CELL);
    const z0 = Math.floor((Math.min(seg.az, seg.bz) - pad) / SEG_CELL), z1 = Math.floor((Math.max(seg.az, seg.bz) + pad) / SEG_CELL);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const k = hkey(i, j);
      let a = segHash.get(k);
      if (!a) segHash.set(k, (a = []));
      a.push(seg);
      seg.tile.cells.push(k);
    }
  }
  const navKey = (x, z, y) => ((Math.round(x * 10) + 1048576) * 2097152 + Math.round(z * 10) + 1048576) * 1024 + Math.round(y / 2) + 64; // 2^53'e sığar (±104 km, −128..1900 m)
  function navNode(x, y, z) {
    // y yuvarlama sınırına takılmasın diye komşu kovaya da bak
    for (const dy of [0, 1.2, -1.2]) { const n = navNodes.get(navKey(x, z, y + dy)); if (n && Math.abs(n.y - y) < 1) return n; }
    const n = { x, y, z, nb: [], ref: 0, key: navKey(x, z, y) };
    navNodes.set(n.key, n);
    return n;
  }

  function prepareRoads(d) {
    d.roads = [];
    const net = d.net || null, nR = (d.r || []).length;
    // v2'de eski kavşak diski kalkan düğümlerde yanal eğim de kalkar (poligon ve gore kotu eksene göre)
    const keepJ = net && net.g ? new Set() : null;
    if (keepJ) { const jd = new Set(net.jd || []); for (let q = 0; q < (d.j || []).length; q += 7) if (!jd.has(q / 7)) keepJ.add(`${d.j[q]}_${d.j[q + 2]}`); }
    let ri = -1;
    for (const r of [...(d.r || []), ...tubeRoads(d)]) {
      ri++;
      let n = r.p.length / 3;
      if (n < 2) continue;
      let P = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { P[i * 3] = d.ox + r.p[i * 3] / 10; P[i * 3 + 1] = r.p[i * 3 + 1] / 10; P[i * 3 + 2] = d.oz + r.p[i * 3 + 2] / 10; }
      let f = new Uint8Array(n - 1);
      for (let i = 0; i < n - 1; i++) f[i] = parseInt(r.f[i], 16) || 0;
      // v2: istasyonlar, değişken kenarlar, kavşak/gizli parçalar (kayıt yoksa yol v1 ile aynı)
      const M = net && ri < nR ? net.m.slice(ri * META, ri * META + META) : null;
      const V = M && net.g && net.g[ri] ? applyNet(P, f, r.w, net.g[ri], d.ox, d.oz) : null;
      if (V) { ({ P, f } = V); n = P.length / 3; netFlags(V, f); }
      // tünel rampası: yolu sık böl, ağza doğru alçalt (kenar duvarları ve fizik bu kotu kullanır)
      let dep = null, gmap = null;
      let lift = deckLift(r, P);
      if (ramps.length && !r.br && !r.tn && r.k <= 4) {
        const lo = lowerRamp(P, f);
        if (lo) { ({ P, f, dep, map: gmap } = lo); n = P.length / 3; lift = null; if (V) netRemap(V, gmap, n); }
      }
      // sol-normal + gönye
      const L = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        let px = 0, pz = 0, qx = 0, qz = 0;
        if (i > 0) { px = P[i * 3] - P[i * 3 - 3]; pz = P[i * 3 + 2] - P[i * 3 - 1]; } else if (V && V.a) { px = P[0] - V.a[0]; pz = P[2] - V.a[1]; } else if (r.a) { px = P[0] - (d.ox + r.a[0] / 10); pz = P[2] - (d.oz + r.a[1] / 10); }
        if (i < n - 1) { qx = P[i * 3 + 3] - P[i * 3]; qz = P[i * 3 + 5] - P[i * 3 + 2]; } else if (V && V.z) { qx = V.z[0] - P[i * 3]; qz = V.z[1] - P[i * 3 + 2]; } else if (r.z) { qx = d.ox + r.z[0] / 10 - P[i * 3]; qz = d.oz + r.z[1] / 10 - P[i * 3 + 2]; }
        const pl = Math.hypot(px, pz), ql = Math.hypot(qx, qz);
        if (pl > 0.01) { px /= pl; pz /= pl; } else { px = qx / (ql || 1); pz = qz / (ql || 1); }
        if (ql > 0.01) { qx /= ql; qz /= ql; } else { qx = px; qz = pz; }
        let tx = px + qx, tz = pz + qz;
        const tl = Math.hypot(tx, tz);
        if (tl < 0.2) { tx = qx; tz = qz; } else { tx /= tl; tz /= tl; }
        const m = 1 / Math.max(0.62, tx * qx + tz * qz);
        L[i * 2] = tz * m; L[i * 2 + 1] = -tx * m;
      }
      // kavşak eğimi (yanal)
      const gr = new Float32Array(n * 2);
      if (r.g) for (let q = 0; q < r.g.length; q += 3) { const o = r.g[q], gv = V && V.map ? V.map[o] : o, gi = gmap ? gmap[gv] : gv; if (keepJ && ri < nR && !keepJ.has(`${r.p[o * 3]}_${r.p[o * 3 + 2]}`)) continue; gr[gi * 2] = r.g[q + 1] / 1000; gr[gi * 2 + 1] = r.g[q + 2] / 1000; }
      const road = { w: r.w, k: r.k, br: r.br || 0, ow: r.ow || 0, n: r.n || '', P, f, L, gr, dep, lift, tn: r.tn || 0, net: !!M, hl: null, hr: null, jn: null, hid: null, sh: null, gore: null, wide: null };
      if (M) { // kimlik, katman, şerit: fizik, trafik ve çizim aynı kaydı kullanır
        road.way = M[0]; road.cls = M[1]; road.link = isLink(M[1]); road.layer = M[2];
        [road.nF, road.nB] = saneLanes(r.w, road.ow, r.k, M[3], M[4], road.link);
        road.tF = M[5] ? parseTurns(net.t[M[5] - 1], road.nF) : null; road.tB = M[6] ? parseTurns(net.t[M[6] - 1], road.nB) : null;
      }
      if (V) for (const q of ['hl', 'hr', 'jn', 'hid', 'sh', 'gore', 'wide']) road[q] = V[q];
      d.roads.push(road);
    }
    weldRoadEnds(d.roads);
    for (const road of d.roads) {
      const { P, f } = road, n = P.length / 3, r = road;
      // katılma / ayrılma: kolun kaplaması ana yola karışarak 2,6 m'nin altına iniyorsa bütün daralma "tap"tır (trafik incelen şeridi değil, katılma çizgisini izler)
      let tap = null;
      if (road.hl && r.w >= 4) {
        const W = (i) => road.hl[i] + road.hr[i];
        for (let i = 0; i < n; i++) if (W(i) < 2.6) {
          tap ||= new Uint8Array(n - 1);
          for (let q = i - 1; q >= 0 && (tap[q] = 1) && W(q) < r.w - 0.3; q--);
          for (let q = i; q < n - 1 && (tap[q] = 1) && W(q + 1) < r.w - 0.3; q++);
        }
      }
      for (let i = 0; i < n - 1; i++) {
        const ax = P[i * 3], ay = P[i * 3 + 1], az = P[i * 3 + 2], bx = P[i * 3 + 3], by = P[i * 3 + 4], bz = P[i * 3 + 5];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.05) continue;
        const seg = { ax, ay, az, bx, by, bz, len, dx: (bx - ax) / len, dz: (bz - az) / len, hw: r.w / 2, w: r.w, k: r.k, f: f[i], br: road.br, tn: road.tn, ow: road.ow, name: road.n, tile: d, a: null, b: null,
          l0: r.w / 2, l1: r.w / 2, r0: r.w / 2, r1: r.w / 2, rd: road, i, j: 0, hid: 0, tap: 0, ma: 0, mb: 0 }; // l/r: sol / sağ kenar uzaklığı (a ve b ucunda); j: kavşak poligonu, hid: ana yolun içinde kalan bağlantı parçası, tap: sıfıra inen daralma
        if (road.hl) {
          seg.l0 = road.hl[i]; seg.l1 = road.hl[i + 1]; seg.r0 = road.hr[i]; seg.r1 = road.hr[i + 1]; seg.hw = Math.max(0, (seg.l0 + seg.l1 + seg.r0 + seg.r1) / 4);
          seg.j = road.jn ? road.jn[i] : 0; seg.hid = road.hid ? road.hid[i] : 0; seg.tap = tap ? tap[i] : 0;
        }
        if (road.net) { // uçlardaki gönye: yanal 1 m için kesit çizgisinin yol boyunca kayması. Fizik, çizilen gönyeli parçayla aynı kotu versin
          const N = road.L, g = (q) => { const x = N[q * 2], z = N[q * 2 + 1], c = x * seg.dz - z * seg.dx; return c > 0.3 ? (x * seg.dx + z * seg.dz) / c : 0; };
          seg.ma = g(i); seg.mb = g(i + 1);
        }
        seg.wm = Math.max(seg.l0, seg.l1, seg.r0, seg.r1); seg.nr = 0;
        const na = navNode(ax, ay, az), nb = navNode(bx, by, bz);
        if (road.hl && na === nb) continue;
        d.segs.push(seg);
        if (!seg.hid) addSegHash(seg);
        if (seg.j) (juncSegs.get(seg.j) || juncSegs.set(seg.j, []).get(seg.j)).push(seg);
        seg.a = na; seg.b = nb;
        na.nb.push(seg); nb.nb.push(seg);
      }
    }
    roadVer++;
    if (net && net.S) for (let q = 0; q < net.S.length; q += 3) sigs.set(net.S[q], [net.S[q + 1], net.S[q + 2]]);
    if (net && net.J) for (const J0 of net.J) { const J = unpackJunc(J0); // kavşak poligonları: çizim ve fizik aynı üçgenleri kullanır
      const n = J.p.length / 3, p = new Float32Array(n * 3);
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (let i = 0; i < n; i++) { const x = p[i * 3] = d.ox + J.p[i * 3] / 100, z = p[i * 3 + 2] = d.oz + J.p[i * 3 + 2] / 100; p[i * 3 + 1] = J.p[i * 3 + 1] / 100; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      const j = { id: J.i, k: J.k, p, t: Uint16Array.from(J.t), b: J.b, x0, x1, z0, z1, tile: d };
      d.junc.push(j); juncs.set(j.id, j);
      for (let a = Math.floor(x0 / SEG_CELL); a <= Math.floor(x1 / SEG_CELL); a++) for (let b = Math.floor(z0 / SEG_CELL); b <= Math.floor(z1 / SEG_CELL); b++) { const k = hkey(a, b); (juncHash.get(k) || juncHash.set(k, []).get(k)).push(j); d.jcells.push(k); }
    }
  }
  // v2 parça bayrakları: kavşak içi (8) artık poligonun içidir; dışında kalan parçalar normal yoldur (çizgi açık).
  // Poligon ve gizli parçalarda kaldırım/çizgi yok; komşu kaplamayla ortak kenarda kaldırım yok.
  function netFlags(V, f) {
    const n = f.length, jn = V.jn;
    if (jn) for (let i = 0; i < n;) {
      if (!(f[i] & 8) && !jn[i]) { i++; continue; }
      let e = i, any = false;
      for (; e < n && (f[e] & 8 || jn[e]); e++) if (jn[e]) any = true;
      if (any) for (let q = i; q < e; q++) f[q] = jn[q] ? 8 : f[q] & ~8;
      i = e;
    }
    for (let i = 0; i < n; i++) {
      if (V.hid && V.hid[i]) { f[i] = 0; continue; }
      if (!(jn && jn[i])) f[i] |= 4;
      if (V.sh && V.sh[i]) f[i] &= ~V.sh[i];
    }
  }
  // lowerRamp yolu sıklaştırdıysa v2 dizilerini yeni köşelere taşı (map: eski köşe → yeni köşe)
  function netRemap(V, map, n) {
    const m = map.length;
    const vert = (a) => { const o = new Float32Array(n); for (let i = 0; i < m; i++) { const s0 = map[i], e = i + 1 < m ? map[i + 1] : s0; o[s0] = a[i]; for (let q = s0 + 1; q < e; q++) o[q] = a[i] + ((a[i + 1] - a[i]) * (q - s0)) / (e - s0); } return o; };
    const part = (a) => { const o = new a.constructor(n - 1); for (let i = 0; i + 1 < m; i++) o.fill(a[i], map[i], map[i + 1]); return o; };
    V.hl = vert(V.hl); V.hr = vert(V.hr);
    for (const q of ['jn', 'hid', 'sh', 'gore', 'wide']) if (V[q]) V[q] = part(V[q]);
  }
  // nokta poligonun içindeyse yüzey kotu, değilse NaN. Üçgenler 3 m'lik ızgaraya dağıtılır (ilk sorguda): her sorguda hepsini taramak pahalıydı.
  const JG = 3;
  function juncGrid(j) {
    const p = j.p, t = j.t, gw = Math.floor((j.x1 - j.x0) / JG) + 1, gh = Math.floor((j.z1 - j.z0) / JG) + 1, c = Array(gw * gh);
    for (let i = 0; i < t.length; i += 3) {
      const a = t[i] * 3, b = t[i + 1] * 3, e = t[i + 2] * 3, pad = 0.03;
      const i0 = Math.max(0, Math.floor((Math.min(p[a], p[b], p[e]) - pad - j.x0) / JG)), i1 = Math.min(gw - 1, Math.floor((Math.max(p[a], p[b], p[e]) + pad - j.x0) / JG));
      const k0 = Math.max(0, Math.floor((Math.min(p[a + 2], p[b + 2], p[e + 2]) - pad - j.z0) / JG)), k1 = Math.min(gh - 1, Math.floor((Math.max(p[a + 2], p[b + 2], p[e + 2]) + pad - j.z0) / JG));
      for (let k = k0; k <= k1; k++) for (let q = i0; q <= i1; q++) (c[k * gw + q] ||= []).push(i);
    }
    j.gw = gw; j.gc = c;
  }
  function juncY(j, x, z) {
    if (x < j.x0 || x > j.x1 || z < j.z0 || z > j.z1) return NaN;
    if (!j.gc) juncGrid(j);
    const L = j.gc[Math.floor((z - j.z0) / JG) * j.gw + Math.floor((x - j.x0) / JG)];
    if (!L) return NaN;
    const p = j.p, t = j.t;
    for (let q = 0; q < L.length; q++) {
      const i = L[q], a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3, ax = p[a], az = p[a + 2], e1 = p[b] - ax, f1 = p[b + 2] - az, e2 = p[c] - ax, f2 = p[c + 2] - az, det = e1 * f2 - f1 * e2;
      const u = ((x - ax) * f2 - (z - az) * e2) / det, v = (e1 * (z - az) - f1 * (x - ax)) / det;
      if (u >= -1e-4 && v >= -1e-4 && u + v <= 1.0002) return p[a + 1] + (p[b + 1] - p[a + 1]) * u + (p[c + 1] - p[a + 1]) * v;
    }
    return NaN;
  }
  function juncSegAt(id, x, z) { // poligon içinde: ekseni en yakın yol parçası
    let best = null, bd = 1e18;
    for (const s of juncSegs.get(id) || []) {
      const t = clamp((x - s.ax) * s.dx + (z - s.az) * s.dz, 0, s.len), ex = x - s.ax - s.dx * t, ez = z - s.az - s.dz * t, dd = ex * ex + ez * ez;
      if (dd < bd) { bd = dd; best = s; }
    }
    return best;
  }

  // Asma köprü tabliyesi: OSM kotu kule dibinde çöküyordu, model kirişi yolun üstüne çıkıyordu.
  // scripts/build-decks.mjs her yaka ve yön için yolun üst zarfını çıkarır; burada köşeler o zarfa
  // kadar yükseltilir (ana açıklıkta tabliye kotu). Döner: köşe başına yükseltme ya da null.
  let decks = [];
  function deckLift(r, P) {
    if (!decks.length || r.k > 1) return null;
    const n = P.length / 3;
    let lift = null;
    for (const b of decks) {
      if (Math.hypot(P[0] - b.x, P[2] - b.z) > b.U + 800) continue; // parça bir karo içinde: hepsi uzak
      for (let i = 0; i < n; i++) {
        const rx = P[i * 3] - b.x, rz = P[i * 3 + 2] - b.z;
        const u = rx * b.dx + rz * b.dz, v = rx * b.vx + rz * b.vz, au = Math.abs(u);
        if (Math.abs(v) > b.V || au > b.U) continue;
        const j = i === n - 1 ? i - 1 : i + 1, sx = P[j * 3] - P[i * 3], sz = P[j * 3 + 2] - P[i * 3 + 2], sl = Math.hypot(sx, sz);
        if (sl < 0.05 || Math.abs((sx * b.dx + sz * b.dz) / sl) < b.par) continue;
        let y;
        if (au < b.half) { if (!r.br) continue; y = b.deck; } else {
          const h = b.prof[`${Math.sign(u)}${Math.sign(v) || 1}`];
          if (!h || au > h[h.length - 1][0]) continue;
          let q = 1;
          while (q < h.length - 1 && h[q][0] < au) q++;
          const a = h[q - 1], c = h[q], t = (au - a[0]) / (c[0] - a[0] || 1);
          y = a[1] + (c[1] - a[1]) * t;
        }
        const e = y - P[i * 3 + 1];
        if (e <= 0.02 || e > 15) continue;
        P[i * 3 + 1] = y;
        (lift ||= new Float32Array(n))[i] = e;
      }
    }
    return lift;
  }

  // Rampa üstündeki yolu ≤4 m parçalara böl ve her köşeyi rampa eğrisine göre alçalt; dokunmuyorsa null
  function lowerRamp(P, f) {
    const n = P.length / 3, d0 = new Float32Array(n);
    let any = false;
    for (let i = 0; i < n; i++) { d0[i] = rampDepthAt(P[i * 3], P[i * 3 + 2], P[i * 3 + 1]); if (d0[i] > 0.005) any = true; }
    if (!any) for (let i = 0; i < n - 1 && !any; i++) any = rampDepthAt((P[i * 3] + P[i * 3 + 3]) / 2, (P[i * 3 + 2] + P[i * 3 + 5]) / 2, (P[i * 3 + 1] + P[i * 3 + 4]) / 2) > 0.005;
    if (!any) return null;
    const NP = [], NF = [], ND = [], map = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      map[i] = ND.length;
      NP.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); ND.push(d0[i]);
      if (i === n - 1) break;
      const len = Math.hypot(P[i * 3 + 3] - P[i * 3], P[i * 3 + 5] - P[i * 3 + 2]);
      const mx = (P[i * 3] + P[i * 3 + 3]) / 2, mz = (P[i * 3 + 2] + P[i * 3 + 5]) / 2, my = (P[i * 3 + 1] + P[i * 3 + 4]) / 2;
      const k = len > 4 && (d0[i] > 0.005 || d0[i + 1] > 0.005 || rampDepthAt(mx, mz, my) > 0.005) ? Math.ceil(len / 4) : 1;
      for (let q = 1; q < k; q++) {
        const t = q / k, x = P[i * 3] + (P[i * 3 + 3] - P[i * 3]) * t, y = P[i * 3 + 1] + (P[i * 3 + 4] - P[i * 3 + 1]) * t, z = P[i * 3 + 2] + (P[i * 3 + 5] - P[i * 3 + 2]) * t;
        NP.push(x, y, z); ND.push(rampDepthAt(x, z, y));
      }
      for (let q = 0; q < k; q++) NF.push(f[i]);
    }
    for (let i = 0; i < ND.length; i++) NP[i * 3 + 1] -= ND[i];
    return { P: Float32Array.from(NP), f: Uint8Array.from(NF), dep: Float32Array.from(ND), map };
  }

  // Veri dikişi: uç uca bağlanan iki yol (ör. yaklaşım yolu → viyadük) farklı kotta başlayabiliyor; aradaki basamak
  // yolda havada duran bir levha gibi görünür. Yatayda 0,6 m içindeki uçlar ortak kota çekilir, fark 20 m'ye yayılır.
  function weldRoadEnds(roads) {
    const ends = [];
    for (const r of roads) { const n = r.P.length / 3; if (r.k <= 2) for (const e of [0, n - 1]) { const q = e ? n - 2 : 0; if (!((r.jn && r.jn[q]) || (r.hid && r.hid[q]))) ends.push([r, e]); } }
    const shift = new Map();
    for (const e of ends) {
      const [r, ie] = e, x = r.P[ie * 3], y = r.P[ie * 3 + 1], z = r.P[ie * 3 + 2];
      let sum = y, cnt = 1, far = false;
      for (const o of ends) {
        if (o === e || o[0] === r) continue;
        const q = o[1] * 3, P = o[0].P;
        if (Math.hypot(P[q] - x, P[q + 2] - z) > 0.6) continue;
        const dy = P[q + 1] - y;
        if (Math.abs(dy) > 2.2) continue; // üst/alt geçit: ayrı kotlar doğru
        if (Math.abs(dy) >= 0.15) far = true;
        sum += P[q + 1]; cnt++;
      }
      if (far) shift.set(e, sum / cnt - y);
    }
    for (const [[r, ie], dy] of shift) {
      const P = r.P, n = P.length / 3, st = ie === 0 ? 1 : -1;
      let dist = 0;
      for (let i = ie; i >= 0 && i < n; i += st) {
        if (i !== ie) dist += Math.hypot(P[i * 3] - P[(i - st) * 3], P[i * 3 + 2] - P[(i - st) * 3 + 2]);
        if (dist >= 20) break;
        const t = dist / 20;
        P[i * 3 + 1] += dy * (1 - t * t * (3 - 2 * t));
      }
    }
  }

  function* buildRoads(d) {
    const asp = new Buf(), cob = new Buf(), side = d.sideB, line = new Buf(false), str = d.strB;
    d.shB = new Buf(false).extra('r');
    // asfalt köşe verisi aRd: (yol boyunca m, yanal m (+ sol), yarı genişlik, şerit sayısı + 0,5 tek yön); kavşak dolgusu 0
    asp.extra('r');
    const white = C(0xe9e6dc), yellow = C(0xd8b24a);
    const sk = (x, z) => localH(d, x, z);
    // tramvay hattı (karo ve 40 m çevresi; bütün ağdan, karo sınırında kesilmesin): korkuluk ve kaldırım tramvayın geçtiği yere çizilmez
    const tramSegs = [];
    for (const q of lines.lines) if (q.kind === 7) for (let k = 3; k < q.p.length; k += 3) {
      const ax = q.p[k - 3] / 10, az = q.p[k - 1] / 10, bx = q.p[k] / 10, bz = q.p[k + 2] / 10;
      if (Math.max(ax, bx) < d.ox - 40 || Math.min(ax, bx) > d.ox + TILE + 40 || Math.max(az, bz) < d.oz - 40 || Math.min(az, bz) > d.oz + TILE + 40) continue;
      tramSegs.push([ax, q.p[k - 2] / 10, az, bx, q.p[k + 1] / 10, bz]);
    }
    // noktanın en yakın tramvay eksenine uzaklığı (yön gözetmeksizin)
    const tramDist = (x, z, y) => {
      let best = Infinity;
      for (const [ax, ay, az, bx, by, bz] of tramSegs) {
        const dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        if (Math.abs(ay + (by - ay) * t - y) < 4) best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
      }
      return best;
    };
    const nearTram = (x, z, y, R) => tramSegs.some(([ax, ay, az, bx, by, bz]) => {
      const dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      return Math.hypot(x - ax - dx * t, z - az - dz * t) < R && Math.abs(ay + (by - ay) * t - y) < 4;
    });
    // (x, z) noktasından n yönünde (yola dik, dışa), yola paralel giden tramvay hattının eksenine uzaklık; yoksa Infinity
    const tramGap = (x, z, y, nx, nz) => {
      let best = Infinity;
      for (const [ax, ay, az, bx, by, bz] of tramSegs) {
        const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1;
        if (Math.abs((dx * nx + dz * nz) / L) > 0.4) continue; // hat yolu kesiyor (hemzemin geçit): paralel değil
        const t = clamp(((x - ax) * dx + (z - az) * dz) / (L * L), 0, 1), px = ax + dx * t - x, pz = az + dz * t - z;
        if (Math.abs(ay + (by - ay) * t - y) > 4) continue;
        const along = px * nx + pz * nz; // dışa doğru uzaklık
        if (along > -0.5 && Math.hypot(px, pz) < along + 1.5) best = Math.min(best, along);
      }
      return best;
    };
    const cRail = C(0x9aa1a8);
    const ap = { p: [], n: [], c: [], u: [], a: [], i: [] }; // rampa duvarı arkasındaki arazi şeridi

    // nokta, kotu yakın başka bir alçaltılmış yolun (kaldırımı dahil) içinde mi
    const low = d.roads.filter((r) => r.dep && !r.tn);
    const inOtherLane = (self, x, z, y) => {
      for (const r of low) if (r !== self) for (let i = 0, P = r.P; i < P.length / 3 - 1; i++) {
        const ex = x - P[i * 3], ez = z - P[i * 3 + 2];
        if (Math.abs(ex) > 40 || Math.abs(ez) > 40) continue;
        const dx = P[i * 3 + 3] - P[i * 3], dz = P[i * 3 + 5] - P[i * 3 + 2], l = Math.hypot(dx, dz) || 1, t0 = (ex * dx + ez * dz) / (l * l), t = clamp(t0, 0, 1);
        if ((t0 < -0.5 / l && i === 0) || (t0 > 1 + 0.5 / l && i === P.length / 3 - 2)) continue; // yolun ucundan öte (ara köşelerde virajın dışı dahil)
        const o = ex * dz - ez * dx, walk = r.k >= 1 && r.k <= 2 && r.f[i] & (o > 0 ? 1 : 2);
        if (Math.hypot(ex - dx * t, ez - dz * t) < r.w / 2 + (walk ? SIDEWALK_W : 0) - 0.1 && Math.abs(P[i * 3 + 1] + (P[i * 3 + 4] - P[i * 3 + 1]) * t - y) < 1.5) return true;
      }
      return false;
    };
    let rc = 0;
    for (const r of d.roads) {
      if ((++rc & 3) === 0 && over()) yield;
      const { P, L, f, gr } = r, n = P.length / 3, hw = r.w / 2;
      const HL = r.hl, HR = r.hr, jn = r.jn, hid = r.hid, gone = (i) => (jn && jn[i]) || (hid && hid[i]); // gone: yüzeyi başka bir kaplama çizer
      const eo = (i, sg) => (HL ? (sg > 0 ? HL[i] : -HR[i]) : sg * hw); // kenar uzaklığı (+ sol)
      const cobble = r.k >= 3;
      const buf = cobble ? cob : asp, S = cobble ? 5 : 7;
      const col = ROAD_TINT[r.k].clone();
      const baseCol = ROAD_TINT[r.k];
      const lift = cobble ? 0.0 : 0.02;
      const at = (i, o, dy = 0) => {
        const lx = L[i * 2] * o, lz = L[i * 2 + 1] * o;
        return [P[i * 3] + lx, P[i * 3 + 1] + gr[i * 2] * lx + gr[i * 2 + 1] * lz + dy, P[i * 3 + 2] + lz];
      };
      const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
      const strip = (b, i, t0, t1, o0, o1, dy, c) => {
        // o0 > o1 : soldan sağa
        const l0 = at(i, o0, dy), r0 = at(i, o1, dy), l1 = at(i + 1, o0, dy), r1 = at(i + 1, o1, dy);
        b.quad(mix(l0, l1, t0), mix(r0, r1, t0), mix(r0, r1, t1), mix(l0, l1, t1), c);
      };

      // yüzey
      const base = buf.p.length / 3;
      const lanesR = Math.max(1, Math.round((r.w - 0.8) / 3.3)) + (r.ow ? 0.5 : 0);
      let along = sRand(P[0], P[2]) * 40;
      const AL = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        if (i) along += Math.hypot(P[i * 3] - P[i * 3 - 3], P[i * 3 + 2] - P[i * 3 - 1]);
        AL[i] = along;
        const l = at(i, eo(i, 1), lift), q = at(i, eo(i, -1), lift), vh = HL ? Math.max(0, (HL[i] + HR[i]) / 2) : hw;
        col.copy(baseCol).multiplyScalar(0.9 + 0.16 * sRand(Math.round(P[i * 3] / 9), Math.round(P[i * 3 + 2] / 9)));
        buf.rv = [along, vh, vh, lanesR];
        buf.v(l[0], l[1], l[2], 0, 1, 0, l[0] / S, l[2] / S, col);
        buf.rv = [along, -vh, vh, lanesR];
        buf.v(q[0], q[1], q[2], 0, 1, 0, q[0] / S, q[2] / S, col);
        if (i && !gone(i - 1)) { const a = base + (i - 1) * 2; buf.i.push(a, a + 1, a + 3, a, a + 3, a + 2); }
      }

      const lanesTot = Math.max(1, Math.round((r.w - 0.8) / 3.3));
      let run = 0;
      for (let i = 0; i < n - 1; i++) {
        const fl = f[i];
        const segL = Math.hypot(P[i * 3 + 3] - P[i * 3], P[i * 3 + 5] - P[i * 3 + 2]);
        run += segL;
        if (gone(i)) continue;
        // ---- kaldırım / etek / korkuluk ---- (tünel tüpünün yolunda kenarı tüp gövdesi çizer)
        if (!r.tn) for (const [bit, sg] of [[1, 1], [2, -1]]) {
          if (r.sh && r.sh[i] & bit) continue; // komşu kaplamayla ortak kenar
          const on = fl & bit;
          const E0 = eo(i, sg) * sg, E1 = eo(i + 1, sg) * sg; // sg yanındaki kenar uzaklığı
          // yola paralel tramvay hattı kenara yakınsa (Galata Köprüsü'nün ortası gibi): kaldırım çizilmez (ray üstünden geçerdi),
          // yerine araçların hatta girmesini önleyen bordür + korkuluk konur
          let tGap = Infinity, tM = null, tN = null;
          let tG0 = Infinity, tG1 = Infinity;
          if (on && r.k <= 2 && tramSegs.length) {
            const m0 = at(i, sg * E0), m1 = at(i + 1, sg * E1), q0 = at(i, sg * (E0 + 1)), q1 = at(i + 1, sg * (E1 + 1));
            tM = mix(m0, m1, 0.5);
            const nx = (q0[0] - m0[0] + q1[0] - m1[0]) / 2, nz = (q0[2] - m0[2] + q1[2] - m1[2]) / 2, nl = Math.hypot(nx, nz) || 1;
            tN = [nx / nl, nz / nl];
            tGap = tramGap(tM[0], tM[2], tM[1], tN[0], tN[1]);
            if (tGap < Infinity) { tG0 = tramGap(m0[0], m0[2], m0[1], tN[0], tN[1]); tG1 = tramGap(m1[0], m1[2], m1[1], tN[0], tN[1]); }
          }
          const tramBar = tGap < SIDEWALK_W + 1.45 + 0.6;
          const walk = on && r.k >= 1 && r.k <= 2 && !tramBar;
          // korkuluk tramvayın gövdesine (yarı en 1,25 m) değmesin: iki uçta ayrı ölçülür; hat kaplamanın içindeyse (karışık trafik) konmaz
          const bo0 = Math.min(0.25, Math.min(tG0, tGap + 1) - 1.65), bo1 = Math.min(0.25, Math.min(tG1, tGap + 1) - 1.65);
          const b0 = tramBar ? at(i, sg * (E0 + bo0)) : null, b1 = tramBar ? at(i + 1, sg * (E1 + bo1)) : null;
          const barOk = tramBar && segL > 0.3 && bo0 > -0.6 && bo1 > -0.6 && [0, 0.25, 0.5, 0.75, 1].every((u) => { const q = mix(b0, b1, u); return tramDist(q[0], q[2], q[1]) > 1.5; });
          if (barOk) {
            const bm = mix(b0, b1, 0.5);
            const ux = (b1[0] - b0[0]) / segL, uz = (b1[2] - b0[2]) / segL, hu = segL / 2 + 0.02, y = Math.min(b0[1], b1[1]);
            str.box(bm[0], bm[2], ux, uz, hu, 0.14, y - 0.05, y + 0.28, cConc); // bordür
            for (const [y0, y1] of [[0.82, 0.92], [0.5, 0.57]]) str.box(bm[0], bm[2], ux, uz, hu, 0.03, y + y0, y + y1, cRail); // lata
            const steps = Math.max(1, Math.round(segL / 2.5));
            for (let q = 0; q < steps; q++) { const pm = mix(b0, b1, q / steps); str.box(pm[0], pm[2], ux, uz, 0.04, 0.04, pm[1] + 0.2, pm[1] + 0.92, cRail); } // dikme
            const vx = -uz * 0.2, vz = ux * 0.2;
            const poly = addPoly(d, new Float32Array([b0[0] - vx, b0[2] - vz, b1[0] - vx, b1[2] - vz, b1[0] + vx, b1[2] + vz, b0[0] + vx, b0[2] + vz]), y + 1.2);
            poly.prop = true; // araç fiziği engel sayar (yola taşan bina istisnası buna uygulanmaz)
            (d.tbar || (d.tbar = [])).push([b0[0], b0[2], b1[0], b1[2], y]); // denetim için (src/dev)
          }
          let edge0 = E0, edge1 = E1;
          let h0 = 0, h1 = 0;
          if (walk) {
            // uçlarda yola doğru alçalan rampa (basamak/çıkıntı kalmasın)
            h0 = i > 0 && f[i - 1] & bit ? SIDEWALK_H : 0.025;
            h1 = i < n - 2 && f[i + 1] & bit ? SIDEWALK_H : 0.025;
            if (h0 < 0.1 && h1 < 0.1) { if (segL < 5) h0 = h1 = 0.03; else h0 = h1 = 0.06; }
            const a0 = at(i, sg * E0, lift - 0.02), a1 = at(i + 1, sg * E1, lift - 0.02);
            const c0 = at(i, sg * (E0 + SIDEWALK_W), h0), c1 = at(i + 1, sg * (E1 + SIDEWALK_W), h1);
            const uv = (p, q, r2, t) => [p[0] / 3, p[2] / 3, q[0] / 3, q[2] / 3, r2[0] / 3, r2[2] / 3, t[0] / 3, t[2] / 3];
            // bordür taşı (16 cm, pahlı üst kenar) ayrı beton parça; kaldırım taşı bordürün arkasından başlar
            const CW = 0.16, cc = h0 > 0.1 || h1 > 0.1 ? cCurbS : cCurb;
            const bp0 = at(i, sg * (E0 + 0.025), h0), bp1 = at(i + 1, sg * (E1 + 0.025), h1);
            const bf0 = at(i, sg * E0, h0 - 0.022), bf1 = at(i + 1, sg * E1, h1 - 0.022);
            const k0 = at(i, sg * (E0 + CW), h0), k1 = at(i + 1, sg * (E1 + CW), h1);
            const sv = side.p.length / 3, LW = SIDEWALK_W - CW, kc = r.k;
            if (sg > 0) { str.quad(a0, a1, bf1, bf0, cc); str.quad(bf0, bf1, bp1, bp0, cc); str.quad(k0, bp0, bp1, k1, cc); side.quad(c0, k0, k1, c1, cCurb, uv(c0, k0, k1, c1)); } else { str.quad(a1, a0, bf0, bf1, cc); str.quad(bf1, bf0, bp0, bp1, cc); str.quad(bp0, k0, k1, bp1, cc); side.quad(k0, c0, c1, k1, cCurb, uv(k0, c0, c1, k1)); }
            // kaldırım köşe verisi: yol boyunca konum ve bordürden uzaklık (taş deseni yola hizalı olsun)
            const rvs = sg > 0 ? [[AL[i], LW], [AL[i], 0], [AL[i + 1], 0], [AL[i + 1], LW]] : [[AL[i], 0], [AL[i], LW], [AL[i + 1], LW], [AL[i + 1], 0]];
            for (let q = 0; q < 4; q++) side.r.a.set([rvs[q][0], rvs[q][1], 1, kc], (sv + q) * 4);
            edge0 = E0 + SIDEWALK_W; edge1 = E1 + SIDEWALK_W;
          }
          const e0 = at(i, sg * edge0, walk ? h0 : 0), e1 = at(i + 1, sg * edge1, walk ? h1 : 0);
          if (r.br) {
            // tabliye yanağı + korkuluk
            const d0 = [e0[0], e0[1] - 1.15, e0[2]], d1 = [e1[0], e1[1] - 1.15, e1[2]];
            // kenarın dışı başka bir taşıt yolunun şeridiyse (köprüde yan yana iki kaplama) korkuluk ve yanak çizilmez: yolun içinde kalırdı
            const o0 = at(i, sg * (edge0 + 0.6), 0), o1 = at(i + 1, sg * (edge1 + 0.6), 0), om = mix(o0, o1, 0.5);
            const shared = [o0, om, o1].filter((p) => onCarriageway(p[0], p[2], p[1], null, 0.1)).length >= 2 || tramBar || [e0, mix(e0, e1, 0.5), e1].some((p) => nearTram(p[0], p[2], p[1], 2.2));
            if ((on || r.k >= 3) && !shared) {
              str.quad(d0, d1, e1, e0, cConc);
              const ry = r.k <= 1 ? 0.95 : 1.05;
              if (r.k === 0) str.quad(e0, e1, [e1[0], e1[1] + ry, e1[2]], [e0[0], e0[1] + ry, e0[2]], cConcD);
              else {
                for (const [y0, y1] of [[ry - 0.1, ry], [ry * 0.5 - 0.04, ry * 0.5 + 0.04]]) str.quad([e0[0], e0[1] + y0, e0[2]], [e1[0], e1[1] + y0, e1[2]], [e1[0], e1[1] + y1, e1[2]], [e0[0], e0[1] + y1, e0[2]], cConcD);
                const steps = Math.max(1, Math.round(segL / 2));
                for (let q = 0; q < steps; q++) { const m = mix(e0, e1, q / steps); str.box(m[0], m[2], 1, 0, 0.05, 0.05, m[1], m[1] + ry, cConcD); }
              }
            }
          } else {
            const t0 = sk(e0[0], e0[2]), t1 = sk(e1[0], e1[2]);
            // tünel rampası yarması: istinat duvarı (başlıklı) + üstünde arazi renginde şerit; kesilen arazi parçalarının kenarını örter
            if (r.dep && (r.dep[i] > 0.02 || r.dep[i + 1] > 0.02) && (t0 - e0[1] > 0.12 || t1 - e1[1] > 0.12)) {
              const w0 = Math.max(t0 + 0.35, e0[1] + 0.5), w1 = Math.max(t1 + 0.35, e1[1] + 0.5);
              const o0 = at(i, sg * (edge0 + 0.35)), o1 = at(i + 1, sg * (edge1 + 0.35));
              const b0 = [e0[0], e0[1] - 0.3, e0[2]], b1 = [e1[0], e1[1] - 0.3, e1[2]], c0 = [e0[0], w0, e0[2]], c1 = [e1[0], w1, e1[2]], g0 = [o0[0], w0, o0[2]], g1 = [o1[0], w1, o1[2]];
              const s0 = [o0[0], sk(o0[0], o0[2]) - 0.2, o0[2]], s1 = [o1[0], sk(o1[0], o1[2]) - 0.2, o1[2]];
              // çatal: aynı ağza inen öteki kolun şeridine giren duvar parçası çizilmez
              const K = Math.max(1, Math.ceil(segL)), open = [];
              for (let q = 0; q < K; q++) { const m = mix(e0, e1, (q + 0.5) / K); open.push(!inOtherLane(r, m[0], m[2], e0[1] + (e1[1] - e0[1]) * (q + 0.5) / K)); }
              for (let q = 0; q < K;) {
                if (!open[q]) { q++; continue; }
                let z = q + 1;
                while (z < K && open[z]) z++;
                const u = q / K, v = z / K, qd = (a0, a1, d1, d0, c) => str.quad(mix(a0, a1, u), mix(a0, a1, v), mix(d0, d1, v), mix(d0, d1, u), c);
                qd(b0, b1, c1, c0, cConc); qd(c0, c1, g1, g0, cConcD); qd(g0, g1, s1, s0, cConcD);
                q = z;
              }
              if (open.includes(true)) apronStrip(d, ap, at(i, sg * (edge0 + 0.3)), at(i + 1, sg * (edge1 + 0.3)), at(i + 1, sg * (edge1 + 4.8)), at(i, sg * (edge0 + 4.8)), rampAt(P[i * 3], P[i * 3 + 2], 3)?.r);
              continue;
            }
            // banket: kaldırımsız asfalt yolun kenarında araziye yayılan toprak/çakıl şeridi (dış kenarı düzensiz)
            if (!walk && r.k <= 2 && !(fl & 8) && segL > 1 && e0[1] - t0 > -0.4 && e0[1] - t0 < 0.7 && e1[1] - t1 > -0.4 && e1[1] - t1 < 0.7) {
              const SW = r.k <= 1 ? 1.5 : 1.0;
              const o0 = at(i, sg * (E0 + SW), 0), o1 = at(i + 1, sg * (E1 + SW), 0);
              if (!onCarriageway(o0[0], o0[2], e0[1], null, -0.2) && !onCarriageway(o1[0], o1[2], e1[1], null, -0.2)) {
                const g0 = [o0[0], sk(o0[0], o0[2]) + 0.04, o0[2]], g1 = [o1[0], sk(o1[0], o1[2]) + 0.04, o1[2]];
                const i0 = [e0[0], e0[1] - 0.006, e0[2]], i1 = [e1[0], e1[1] - 0.006, e1[2]];
                const sh = d.shB, bi = sh.p.length / 3;
                for (const [pp, ac] of [[i0, 0], [g0, 1], [i1, 0], [g1, 1]]) { sh.rv = [ac, 0, 0, 0]; sh.v(pp[0], pp[1], pp[2], 0, 1, 0, 0, 0, cConc); }
                if (sg > 0) sh.i.push(bi, bi + 2, bi + 3, bi, bi + 3, bi + 1); else sh.i.push(bi, bi + 1, bi + 3, bi, bi + 3, bi + 2);
              }
            }
            if (r.k >= 4 && e0[1] - t0 < 0.5 && e1[1] - t1 < 0.5) continue;
            const y0 = Math.min(e0[1] - 0.35, t0 - 0.3), y1 = Math.min(e1[1] - 0.35, t1 - 0.3);
            const c = e0[1] - t0 > 0.9 || e1[1] - t1 > 0.9 ? cStone : cConcD;
            str.quad([e0[0], y0, e0[2]], [e1[0], y1, e1[2]], e1, e0, c);
            // istinat/yüksek dolgu kenarına korkuluk, otoyola bariyer
            if (on && (r.k === 0 || (e0[1] - t0 > 1.6 && e1[1] - t1 > 1.6 && r.k <= 2))) str.quad(e0, e1, [e1[0], e1[1] + 0.8, e1[2]], [e0[0], e0[1] + 0.8, e0[2]], cConc);
          }
        }
        if (r.br) {
          // alt yüz
          const l0 = at(i, eo(i, 1), -1.15), q0 = at(i, eo(i, -1), -1.15), l1 = at(i + 1, eo(i + 1, 1), -1.15), q1 = at(i + 1, eo(i + 1, -1), -1.15);
          str.quad(l1, q1, q0, l0, cConcD);
        }
        // ---- çizgiler ----
        if (r.net && r.k <= 2 && r.w >= 5.6 && fl & 4) laneLines(r, i, segL, at, mix, line, white, yellow);
        if (!r.net && r.k <= 2 && r.w >= 5.6 && fl & 4) {
          if (r.ow) {
            for (let q = 1; q < lanesTot; q++) { const o = -hw + (r.w * q) / lanesTot; strip(line, i, 0.2, 0.2 + Math.min(0.55, 4 / segL), o + 0.07, o - 0.07, 0.035, white); }
          } else if (r.w >= 12) {
            for (const o of [0.14, -0.14]) strip(line, i, 0, 1, o + 0.06, o - 0.06, 0.035, yellow);
            const per = Math.max(1, Math.floor(lanesTot / 2));
            for (let q = 1; q < per; q++) for (const s2 of [1, -1]) { const o = (s2 * hw * q) / per; strip(line, i, 0.2, 0.2 + Math.min(0.55, 4 / segL), o + 0.07, o - 0.07, 0.035, white); }
          } else strip(line, i, 0.15, 0.15 + Math.min(0.6, 4.5 / segL), 0.07, -0.07, 0.035, white);
          if (r.k <= 1) for (const s2 of [1, -1]) { const o = s2 * (hw - 0.35); strip(line, i, 0, 1, o + 0.07, o - 0.07, 0.035, white); }
        }
        // ---- yaya geçidi ----
        if (!r.net && r.k >= 1 && r.k <= 2 && r.w >= 6 && !r.br && fl & 4 && !(fl & 8) && segL > 5) {
          const before = i > 0 && f[i - 1] & 8, after = i < n - 2 && f[i + 1] & 8;
          if ((before || after) && sRand(P[i * 3], P[i * 3 + 2]) > (r.k === 1 ? 0.25 : 0.7)) {
            const t0 = before ? 0.4 / segL : 1 - 3.4 / segL, t1 = before ? 3.4 / segL : 1 - 0.4 / segL;
            for (let o = -hw + 0.5; o < hw - 0.6; o += 1.05) strip(line, i, t0, t1, o + 0.55, o, 0.04, white);
          }
        }
        // ---- dur çizgisi + yön okları (kavşağa giren şeritlerde; sağdan trafik: a→b yönü o < 0 tarafında) ----
        if (!r.net && (r.k <= 1 || (r.k === 2 && r.w >= 8)) && r.w >= 5.6 && !r.br && fl & 4 && !(fl & 8) && segL > 7) {
          const before = i > 0 && f[i - 1] & 8, after = i < n - 2 && f[i + 1] & 8;
          const pt = (t, o) => mix(at(i, o, 0.04), at(i + 1, o, 0.04), t);
          const upQ = (a, b, c, d) => { const ny = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]); if (ny >= 0) line.quad(a, b, c, d, white); else line.quad(a, d, c, b, white); };
          const upT = (a, b, c) => { const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]); if (ny >= 0) line.tri(a, b, c, white); else line.tri(a, c, b, white); };
          for (const end of after ? (before && !r.ow ? [1, 0] : [1]) : before && !r.ow ? [0] : []) {
            // end 1: kavşak b ucunda, giriş a→b (o < 0; tek yönde tüm genişlik). end 0: kavşak a ucunda, giriş b→a (o > 0)
            const tw = !r.ow, oA = end ? (tw ? -hw + 0.25 : -hw + 0.25) : 0.15, oB = end ? (tw ? -0.15 : hw - 0.25) : hw - 0.25;
            const T = (m) => (end ? 1 - m / segL : m / segL); // kavşak ucundan m metre
            upQ(pt(T(4.0), oA), pt(T(4.0), oB), pt(T(4.5), oB), pt(T(4.5), oA));
            if (r.k <= 1 && segL > 10.5) {
              const per = tw ? Math.max(1, Math.floor(lanesTot / 2)) : lanesTot, lw2 = (oB - oA) / per;
              for (let q = 0; q < per; q++) {
                const o = oA + (q + 0.5) * lw2;
                upQ(pt(T(7.0), o - 0.08), pt(T(7.0), o + 0.08), pt(T(10.2), o + 0.08), pt(T(10.2), o - 0.08));
                upT(pt(T(7.05), o - 0.36), pt(T(7.05), o + 0.36), pt(T(5.8), o));
              }
            }
          }
        }
        // ---- köprü ayağı ----
        if (r.br && run > 26) {
          run = 0;
          const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
          const g = sk(x, z);
          if (y - Math.max(g, 0) > 3.4 && !(y > 45 && g < 0) && !roadBelow(x, z, y)) {
            const tl = Math.hypot(L[i * 2], L[i * 2 + 1]) || 1, ux = L[i * 2] / tl, uz = L[i * 2 + 1] / tl;
            const yt = y - 1.1;
            str.box(x, z, ux, uz, hw * 0.92, 0.75, yt - 1.2, yt, cConc);
            if (r.w > 9) for (const o of [-hw * 0.55, hw * 0.55]) str.box(x + ux * o, z + uz * o, ux, uz, 0.8, 0.8, Math.min(g, -2) - 1, yt - 1.2, cConc);
            else str.box(x, z, ux, uz, 0.9, 0.8, Math.min(g, -2) - 1, yt - 1.2, cConc);
          }
        }
      }
    }
    // kavşak dolguları
    const j = d.j || [], jd = d.net && d.net.jd ? new Set(d.net.jd) : null;
    if (d.net) { // v2: kavşak ağzı işaretleri ve kavşak poligonları
      for (const r of d.roads) { if (r.net && r.k <= 2) mouthMarks(r, line, white); if ((++rc & 3) === 0 && over()) yield; }
      for (const J of d.junc) { if ((++rc & 3) === 0 && over()) yield; junctionMesh(d, J, asp, cob, str); }
    }
    for (let q = 0; q < j.length; q += 7) {
      if (jd && jd.has(q / 7)) continue; // düğüm v2'de poligon ya da gore ile çözüldü
      if ((++rc & 15) === 0 && over()) yield;
      const x = d.ox + j[q] / 10, z = d.oz + j[q + 2] / 10, rad = j[q + 3] / 10, k = j[q + 4], gx = j[q + 5] / 1000, gz = j[q + 6] / 1000;
      const y = j[q + 1] / 10 - (ramps.length ? rampDepthAt(x, z, j[q + 1] / 10) : 0); // rampa üstündeki kavşak yolla birlikte iner
      const cobble = k >= 3, buf = cobble ? cob : asp, S = cobble ? 5 : 7, col = ROAD_TINT[Math.min(5, k)], dy = cobble ? -0.004 : 0.016;
      if (buf.r) buf.rv = [0, 0, 0, 0];
      // veri hatası: rampa birleşiminde dolgu, altından geçen yoldan belirgin yüksekse havada disk gibi kalır → çizme
      const arr = segHash.get(hkey(Math.floor(x / SEG_CELL), Math.floor(z / SEG_CELL)));
      if (arr && arr.some((s) => { const t = clamp((x - s.ax) * s.dx + (z - s.az) * s.dz, 0, s.len); const yy = s.ay + ((s.by - s.ay) * t) / s.len; return Math.hypot(x - s.ax - s.dx * t, z - s.az - s.dz * t) < s.hw && yy < y - 0.2 && yy > y - 3; })) continue;
      const c0 = buf.v(x, y + dy, z, 0, 1, 0, x / S, z / S, col);
      for (let a = 0; a <= 24; a++) {
        const t = (a / 24) * Math.PI * 2, ex = Math.cos(t) * rad, ez = Math.sin(t) * rad;
        buf.v(x + ex, y + dy + gx * ex + gz * ez, z + ez, 0, 1, 0, (x + ex) / S, (z + ez) / S, col);
        if (a) buf.i.push(c0, c0 + a + 1, c0 + a);
      }
    }
    if (over()) yield;
    const lm = line.mesh(lineMat);
    d.lineMesh = lm;
    const shm = d.shB.mesh(shoulderMat);
    d.shB = null;
    let apm = null;
    if (ap.i.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(ap.p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(ap.n, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(ap.u, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(ap.c, 3));
      g.setAttribute('aPave', new THREE.Float32BufferAttribute(ap.a, 1));
      g.setIndex(ap.i);
      apm = new THREE.Mesh(g, terrainMat);
      apm.receiveShadow = true;
    }
    return [asp.mesh(asphaltMat), cob.mesh(cobbleMat), lm, shm, apm];
  }

  // ---------- v2 çizgiler ----------
  const _s0 = [0, 0, 0, 0], _s1 = [0, 0, 0, 0], SHO = [0.8, 0.4, 0.3, 0.2]; // SHO: roadnet.js SHOULDER
  const secAt = (r, i, si, out) => section(r.hl ? r.hl[i] : r.w / 2, r.hr ? r.hr[i] : r.w / 2, r.w, r.nF, r.nB, r.k, r.wide ? r.wide[si] : 0, r.link, 0, out);
  function laneLines(r, i, segL, at, mix, line, white, yellow) {
    const A = secAt(r, i, i, _s0), B = secAt(r, i + 1, i, _s1);
    if (A[0] + A[1] < 2 || B[0] + B[1] < 2) return;
    const st = (t0, t1, oa, ob, hw, c) => { const l0 = at(i, oa + hw, 0.035), r0 = at(i, oa - hw, 0.035), l1 = at(i + 1, ob + hw, 0.035), r1 = at(i + 1, ob - hw, 0.035); line.quad(mix(l0, l1, t0), mix(r0, r1, t0), mix(r0, r1, t1), mix(l0, l1, t1), c); };
    const n = A[2] + A[3], sh = SHO[r.k];
    if (n === B[2] + B[3] && A[2] === B[2]) { // şerit sayısı değişen parçada kesikli çizgi yok: katılma alanı
      const wa = (A[0] + A[1] - 2 * sh) / n, wb = (B[0] + B[1] - 2 * sh) / n, dash = 0.2 + Math.min(0.55, 4 / segL);
      for (let q = 1; q < n; q++) {
        const oa = A[0] - sh - q * wa, ob = B[0] - sh - q * wb;
        if (q !== A[3]) st(0.2, dash, oa, ob, 0.07, white);
        else if (r.w >= 12) for (const e of [0.14, -0.14]) st(0, 1, oa + e, ob + e, 0.06, yellow);
        else st(0.15, 0.15 + Math.min(0.6, 4.5 / segL), oa, ob, 0.07, white);
      }
    }
    if (r.k > 1) return;
    for (const sg of [1, -1]) { // kenar çizgisi: bağlantının açıldığı yerde ana yolda kesikli, bağlantıda yok
      const bit = sg > 0 ? 1 : 2, oa = sg > 0 ? A[0] - 0.35 : -A[1] + 0.35, ob = sg > 0 ? B[0] - 0.35 : -B[1] + 0.35;
      if (r.link && r.sh && r.sh[i] & bit && !(r.gore && r.gore[i] & bit)) continue;
      const m = sg > 0 ? (A[0] + B[0]) / 2 : -(A[1] + B[1]) / 2, mx = (r.P[i * 3] + r.P[i * 3 + 3]) / 2 + (r.L[i * 2] + r.L[i * 2 + 2]) / 2 * (m + sg * 0.7), mz = (r.P[i * 3 + 2] + r.P[i * 3 + 5]) / 2 + (r.L[i * 2 + 1] + r.L[i * 2 + 3]) / 2 * (m + sg * 0.7);
      if (!r.link && linkAt(r, mx, mz, r.P[i * 3 + 1])) st(0.15, 0.15 + Math.min(0.5, 2 / segL), oa, ob, 0.1, white); else st(0, 1, oa, ob, 0.07, white);
    }
    if (r.gore && r.gore[i]) { // gore: bağlantı şeridi ile ana yol arasındaki dolu üçgen taranır
      const sg = r.gore[i] & 1 ? 1 : -1, ea = sg > 0 ? r.hl[i] : r.hr[i], eb = sg > 0 ? r.hl[i + 1] : r.hr[i + 1], na = sg > 0 ? A[0] : A[1], nb = sg > 0 ? B[0] : B[1];
      if (ea - na > 0.35 && eb - nb > 0.35) {
        const p = (t, u) => mix(at(i, sg * (na + (ea - na) * u), 0.035), at(i + 1, sg * (nb + (eb - nb) * u), 0.035), t);
        upQuad(line, p(0.1, 0), p(0.35, 0), p(0.85, 1), p(0.6, 1), white);
      }
    }
  }
  function upQuad(b, p, q, s, t, c) { const ny = (q[2] - p[2]) * (t[0] - p[0]) - (q[0] - p[0]) * (t[2] - p[2]); if (ny >= 0) b.quad(p, q, s, t, c); else b.quad(p, t, s, q, c); }
  function upTri(b, p, q, s, c) { const ny = (q[2] - p[2]) * (s[0] - p[0]) - (q[0] - p[0]) * (s[2] - p[2]); if (ny >= 0) b.tri(p, q, s, c); else b.tri(p, s, q, c); }
  function linkAt(r, x, z, y) { // noktada başka bir yolun bağlantı kaplaması var mı
    for (const s of segHash.get(hkey(Math.floor(x / SEG_CELL), Math.floor(z / SEG_CELL))) || []) {
      if (s.rd === r || !s.rd.link || s.j) continue;
      const t = (x - s.ax) * s.dx + (z - s.az) * s.dz;
      if (t < 0 || t > s.len) continue;
      const u = t / s.len, o = (x - s.ax) * s.dz - (z - s.az) * s.dx;
      if (o < s.l0 + (s.l1 - s.l0) * u && o > -s.r0 - (s.r1 - s.r0) * u && Math.abs(s.ay + (s.by - s.ay) * u - y) < 1.5) return true;
    }
    return false;
  }
  // Kavşak ağzından dışarı doğru uzaklığa göre işaretler: yaya geçidi 0,4–3,4 m, dur çizgisi 4–4,5 m, oklar 5,8–10,2 m
  function mouthMarks(r, line, white) {
    if (!r.jn || r.br || r.w < 5.6) return;
    const { P, L, jn } = r, n = P.length / 3, sec = [0, 0, 0, 0];
    for (let m = 1; m < n - 1; m++) {
      if (!jn[m - 1] === !jn[m]) continue;
      const d = jn[m - 1] ? 1 : -1, S = [0]; // d: ağızdan dışarı yön
      for (let i = m + d; i >= 0 && i < n && S[S.length - 1] < 12; i += d) { const si = d > 0 ? i - 1 : i; if (jn[si] || (r.hid && r.hid[si])) break; S.push(S[S.length - 1] + Math.hypot(P[i * 3] - P[(i - d) * 3], P[i * 3 + 2] - P[(i - d) * 3 + 2])); }
      const free = S[S.length - 1];
      if (free < 5) continue;
      // pt(uzaklık, fn): fn kesitten yanal konumu verir (yol yönüne göre + sol)
      const pt = (s, fn) => {
        let q = 1; while (q < S.length - 1 && S[q] < s) q++;
        const t = (s - S[q - 1]) / (S[q] - S[q - 1] || 1), i0 = m + d * (q - 1), i1 = m + d * q, si = Math.min(i0, i1);
        const a = fn(secAt(r, i0, si, sec)), b = fn(secAt(r, i1, si, sec)), x0 = P[i0 * 3] + L[i0 * 2] * a, z0 = P[i0 * 3 + 2] + L[i0 * 2 + 1] * a;
        return [x0 + (P[i1 * 3] + L[i1 * 2] * b - x0) * t, P[i0 * 3 + 1] + (P[i1 * 3 + 1] - P[i0 * 3 + 1]) * t + 0.04, z0 + (P[i1 * 3 + 2] + L[i1 * 2 + 1] * b - z0) * t];
      };
      const rect = (s0, s1, f0, f1) => upQuad(line, pt(s0, f0), pt(s0, f1), pt(s1, f1), pt(s1, f0), white);
      if (r.k >= 1 && r.w >= 6 && sRand(P[m * 3], P[m * 3 + 2]) > (r.k === 1 ? 0.25 : 0.7)) {
        secAt(r, m, d > 0 ? m : m - 1, sec);
        const W = sec[0] + sec[1];
        for (let o = 0.5; o < W - 0.6; o += 1.05) rect(0.4, 3.4, (e) => -e[1] + o, (e) => -e[1] + o + 0.55);
      }
      // kavşağa giren yön: d −1 ise a→b (ileri şeritler), +1 ise b→a (geri şeritler)
      const inF = d < 0;
      if (!(inF ? r.nF : r.nB) || !(r.k <= 1 || r.w >= 8) || free < 7) continue;
      const cntOf = (e) => (inF ? e[2] : e[3]);
      const lo = (e, q) => { const sh = SHO[r.k], w = (e[0] + e[1] - 2 * sh) / (e[2] + e[3]); return inF ? -e[1] + sh + q * w : e[0] - sh - q * w; }; // sürüş yönünün sağ kenarından q şerit içeride
      rect(4, 4.5, (e) => lo(e, 0), (e) => lo(e, cntOf(e)));
      const T = inF ? r.tF : r.tB;
      if (free < 10.5 || (r.k > 1 && !T)) continue;
      const cnt = cntOf(secAt(r, m, d > 0 ? m : m - 1, sec)), lf = inF ? 1 : -1; // lf: sürüş yönünün solu, yol yanalında
      for (let q = 0; q < cnt; q++) {
        const c = (e) => lo(e, q + 0.5), mk = T && T.length === cnt ? T[cnt - 1 - q] : T_THROUGH; // T soldan sağa, q sağdan sola
        const sides = [mk & (T_LEFT | T_SLIGHT_L) ? lf : 0, mk & (T_RIGHT | T_SLIGHT_R) ? -lf : 0].filter(Boolean), thru = mk & T_THROUGH || !sides.length;
        rect(thru ? 7 : 7.4, 10.2, (e) => c(e) - 0.08, (e) => c(e) + 0.08);
        if (thru) upTri(line, pt(7.05, (e) => c(e) - 0.36), pt(7.05, (e) => c(e) + 0.36), pt(5.8, c), white);
        for (const g of sides) {
          const b = thru ? 8.6 : 7.4;
          rect(b, b + 0.18, c, (e) => c(e) + g * 0.5);
          upTri(line, pt(b - 0.3, (e) => c(e) + g * 0.45), pt(b + 0.48, (e) => c(e) + g * 0.45), pt(b + 0.09, (e) => c(e) + g * 1.05), white);
        }
      }
    }
  }
  // Kavşak poligonu: üst yüz + etek (köprüde tabliye yanağı, korkuluk ve alt yüz). Kol ağızlarında etek yok.
  function junctionMesh(d, J, asp, cob, str) {
    const cobble = J.k >= 3, buf = cobble ? cob : asp, S = cobble ? 5 : 7, col = ROAD_TINT[Math.min(5, J.k)], dy = cobble ? 0 : 0.02, p = J.p, base = buf.p.length / 3;
    if (buf.r) buf.rv = [0, 0, 0, 0];
    for (let i = 0; i < p.length; i += 3) buf.v(p[i], p[i + 1] + dy, p[i + 2], 0, 1, 0, p[i] / S, p[i + 2] / S, col);
    for (let i = 0; i < J.t.length; i++) buf.i.push(base + J.t[i]);
    const br = (juncSegs.get(J.id) || []).some((s) => s.br), v = (i, o = 0) => [p[i * 3], p[i * 3 + 1] + o, p[i * 3 + 2]];
    if (br) for (let i = 0; i < J.t.length; i += 3) str.tri(v(J.t[i], -1.15), v(J.t[i + 2], -1.15), v(J.t[i + 1], -1.15), cConcD);
    for (const ring of J.b) for (let i = 0; i < ring.length; i++) {
      if (ring[i] & 1) continue;
      let e0 = v(ring[i] >> 1), e1 = v(ring[(i + 1) % ring.length] >> 1);
      const l = Math.hypot(e1[0] - e0[0], e1[2] - e0[2]);
      if (l < 0.02) continue;
      const mx = (e0[0] + e1[0]) / 2, mz = (e0[2] + e1[2]) / 2;
      let nx = (e1[2] - e0[2]) / l, nz = -(e1[0] - e0[0]) / l; // dış yön
      const inn = juncY(J, mx + nx * 0.06, mz + nz * 0.06);
      if (inn === inn) { [e0, e1] = [e1, e0]; nx = -nx; nz = -nz; }
      const t0 = localH(d, e0[0], e0[2]), t1 = localH(d, e1[0], e1[2]);
      if (br && e0[1] - t0 > 1.2) {
        str.quad([e1[0], e1[1] - 1.15, e1[2]], [e0[0], e0[1] - 1.15, e0[2]], e0, e1, cConc);
        if (!onCarriageway(mx + nx * 0.6, mz + nz * 0.6, e0[1], null, 0)) str.quad(e1, e0, [e0[0], e0[1] + 0.95, e0[2]], [e1[0], e1[1] + 0.95, e1[2]], cConcD);
      } else str.quad([e1[0], Math.min(e1[1] - 0.35, t1 - 0.3), e1[2]], [e0[0], Math.min(e0[1] - 0.35, t0 - 0.3), e0[2]], e0, e1, e0[1] - t0 > 0.9 ? cStone : cConcD);
    }
  }

  // Arazi renk/normal verisinden çift doğrusal örnek (karo içine sıkıştırılmış)
  function tSample(d, arr, k, x, z, out) {
    const u = clamp((x - d.ox) / CELL, 0, CELLS - 0.001), v = clamp((z - d.oz) / CELL, 0, CELLS - 0.001), i = u | 0, j = v | 0, a = u - i, b = v - j, q = j * N + i;
    for (let c = 0; c < k; c++) out[c] = (arr[q * k + c] * (1 - a) + arr[(q + 1) * k + c] * a) * (1 - b) + (arr[(q + N) * k + c] * (1 - a) + arr[(q + N + 1) * k + c] * a) * b;
    return out;
  }
  // a→b yol kenarı, c/e dış kenar; boyunca 3 dilim, arazinin 3 cm altında (kesilmemiş arazi parçası üstte kalır)
  const _tc = [0, 0, 0], _tn = [0, 0, 0], _tp = [0];
  function apronStrip(d, ap, A, B, Cc, Dd, own) {
    const base = ap.p.length / 3, K = 3;
    // dar orta refüjde / çatalda şerit komşu yarmanın kenarında biter (üstüne taşmaz, arada boşluk kalmaz)
    const reach = (p0, p1) => {
      for (let q = 1; q <= 12; q++) {
        const t = q / 12, o = rampAt(p0[0] + (p1[0] - p0[0]) * t, p0[2] + (p1[2] - p0[2]) * t, 30);
        if (o && o.r !== own && o.dep > 0.1 && o.lat <= o.r.hw + 0.1) return (q - 1) / 12;
      }
      return 1;
    };
    const ra = reach(A, Dd), rb = reach(B, Cc);
    if (ra + rb === 0) return;
    for (let q = 0; q <= K; q++) for (const [p0, p1, rr] of [[A, Dd, ra], [B, Cc, rb]]) {
      const t = (q / K) * rr, x = p0[0] + (p1[0] - p0[0]) * t, z = p0[2] + (p1[2] - p0[2]) * t;
      ap.p.push(x, localH(d, x, z) - 0.03, z); ap.u.push(x / 9, z / 9);
      if (d.tcol) {
        tSample(d, d.tcol, 3, x, z, _tc); tSample(d, d.tnor, 3, x, z, _tn); tSample(d, d.tpave, 1, x, z, _tp);
        ap.c.push(..._tc); ap.n.push(..._tn); ap.a.push(_tp[0]);
      } else { const g = CLASS_COL[1]; ap.c.push(g.r, g.g, g.b); ap.n.push(0, 1, 0); ap.a.push(0); }
    }
    // üstten bakınca saat yönünün tersine sar (arazi malzemesi tek yüzlü)
    const ny = (B[2] - A[2]) * (Dd[0] - A[0]) - (B[0] - A[0]) * (Dd[2] - A[2]);
    for (let q = 0; q < K; q++) {
      const a = base + q * 2, b = a + 1, c = a + 3, e = a + 2;
      if (ny > 0) ap.i.push(a, b, c, a, c, e); else ap.i.push(a, c, b, a, e, c);
    }
  }
  function roadBelow(x, z, y) {
    const arr = segHash.get(hkey(Math.floor(x / SEG_CELL), Math.floor(z / SEG_CELL)));
    if (!arr) return false;
    for (const s of arr) {
      const t = clamp((x - s.ax) * s.dx + (z - s.az) * s.dz, 0, s.len);
      const ex = x - s.ax - s.dx * t, ez = z - s.az - s.dz * t;
      if (ex * ex + ez * ez < (s.hw + 1.2) ** 2 && s.ay + ((s.by - s.ay) * t) / s.len < y - 2.5) return true;
    }
    return false;
  }

  // ---------- Raylar ----------
  function buildRails(d) {
    const tr = new Buf(), rl = new Buf(), str = d.strB;
    d.trams = [];
    for (const r of d.rl || []) {
      const n = r.p.length / 3;
      if (n < 2) continue;
      const tram = r.k === 7, b = tram ? tr : rl, hw = tram ? 1.25 : 2.0, dy = tram ? 0.05 : 0.22;
      const P = [];
      for (let i = 0; i < n; i++) P.push([d.ox + r.p[i * 3] / 10, r.p[i * 3 + 1] / 10 + dy, d.oz + r.p[i * 3 + 2] / 10]);
      if (tram) d.trams.push(P);
      const base = b.p.length / 3;
      let dist = 0, run = 0;
      const E = [];
      for (let i = 0; i < n; i++) {
        const a = P[Math.max(0, i - 1)], c = P[Math.min(n - 1, i + 1)];
        let dx = c[0] - a[0], dz = c[2] - a[2];
        const l = Math.hypot(dx, dz) || 1;
        dx /= l; dz /= l;
        if (i) dist += Math.hypot(P[i][0] - P[i - 1][0], P[i][2] - P[i - 1][2]);
        const lx = P[i][0] + dz * hw, lz = P[i][2] - dx * hw, qx = P[i][0] - dz * hw, qz = P[i][2] + dx * hw;
        const v = dist / (tram ? 2 : 4);
        b.v(lx, P[i][1], lz, 0, 1, 0, 0, v, cCurb);
        b.v(qx, P[i][1], qz, 0, 1, 0, 1, v, cCurb);
        E.push([lx, lz, qx, qz, dx, dz]);
        if (i) {
          const k = base + (i - 1) * 2;
          b.i.push(k, k + 1, k + 3, k, k + 3, k + 2);
          if (!tram) {
            const p = E[i - 1], q = E[i], y0 = P[i - 1][1], y1 = P[i][1];
            for (const [u, w] of [[0, 1], [2, 3]]) {
              const b0 = r.br ? y0 - 1.4 : Math.min(y0 - 0.6, localH(d, p[u], p[w]) - 0.3), b1 = r.br ? y1 - 1.4 : Math.min(y1 - 0.6, localH(d, q[u], q[w]) - 0.3);
              str.quad([p[u], b0, p[w]], [q[u], b1, q[w]], [q[u], y1, q[w]], [p[u], y0, p[w]], cConcD);
            }
            if (r.br) {
              str.quad([q[0], y1 - 1.4, q[1]], [q[2], y1 - 1.4, q[3]], [p[2], y0 - 1.4, p[3]], [p[0], y0 - 1.4, p[1]], cConcD);
              run += Math.hypot(P[i][0] - P[i - 1][0], P[i][2] - P[i - 1][2]);
              const g = localH(d, P[i][0], P[i][2]);
              if (run > 28 && y1 - Math.max(0, g) > 3.2 && !roadBelow(P[i][0], P[i][2], y1)) { run = 0; str.box(P[i][0], P[i][2], q[4], q[5], 0.8, 1.2, Math.min(g, -2) - 1, y1 - 1.3, cConc); }
            }
          }
        }
      }
    }
    return [tr.mesh(tramTrackMat), rl.mesh(railTrackMat)];
  }

  // ---------- Binalar ----------
  function addPoly(d, p, top) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
    const poly = { p, x0, x1, z0, z1, top, tile: d };
    for (let i = Math.floor(x0 / POLY_CELL); i <= Math.floor(x1 / POLY_CELL); i++) for (let j = Math.floor(z0 / POLY_CELL); j <= Math.floor(z1 / POLY_CELL); j++) {
      const k = hkey(i, j);
      let a = polyHash.get(k);
      if (!a) polyHash.set(k, (a = []));
      a.push(poly);
      d.pcells.push(k);
    }
    return poly;
  }

  // Karoya bağlı olmayan (bırakılmış araç vb.) çarpışma kutusu
  function addLoosePoly(p, top) {
    const holder = { pcells: [] };
    const poly = addPoly(holder, p, top);
    poly.prop = true;
    poly.holder = holder;
    return poly;
  }
  function removePoly(poly) {
    poly.dead = true;
    const cells = poly.holder ? poly.holder.pcells : poly.tile.pcells;
    for (const k of new Set(cells)) { const a = polyHash.get(k); if (!a) continue; const i = a.indexOf(poly); if (i >= 0) a.splice(i, 1); }
  }

  // Binanın altından geçen araç yolları (geçit): ekseni poligonun içine giren k<=2 parçalar
  const PASS_H = 5;
  // list: v2'de üreticinin yazdığı geçit yolları (net.G); karoların yüklenme sırasına bağlı değildir
  function passagesOf(p, n, y, top, list0 = null) {
    if (list0) return passSpans(list0, p);
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < n; i++) { x0 = Math.min(x0, p[i * 2]); x1 = Math.max(x1, p[i * 2]); z0 = Math.min(z0, p[i * 2 + 1]); z1 = Math.max(z1, p[i * 2 + 1]); }
    let list = null;
    const seen = new Set();
    for (let i = Math.floor(x0 / SEG_CELL); i <= Math.floor(x1 / SEG_CELL); i++) for (let j = Math.floor(z0 / SEG_CELL); j <= Math.floor(z1 / SEG_CELL); j++) {
      for (const s of segHash.get(hkey(i, j)) || []) {
        if (s.k > 2 || s.w < 4 || s.br || seen.has(s)) continue;
        seen.add(s);
        const ry = (s.ay + s.by) / 2;
        if (ry < y - 4 || ry > top - 1.5) continue;
        (list ||= []).push(s);
      }
    }
    return list && passSpans(list, p);
  }
  function passSpans(list, p) {
    let out = null;
    for (const s of list) {
      let t0 = 2, t1 = -1;
      for (let q = 0; q <= 8; q++) { const t = q / 8; if (inPoly(s.ax + (s.bx - s.ax) * t, s.az + (s.bz - s.az) * t, p)) { t0 = Math.min(t0, t); t1 = Math.max(t1, t); } }
      if (t1 >= 0) (out ||= []).push({ s, t0: Math.max(0, t0 - 0.125), t1: Math.min(1, t1 + 0.125) });
    }
    return out;
  }

  // Duvarın tüpün üstüne gelen kısmı: [başlangıç, bitiş, üst kot, alt kot] açıklıkları (yoksa null). Bina eteği
  // (taban − 5 m) ve ağzın üstündeki binaların zemin katı tüpün içinden görünüyordu; duvar yalnız burada, tüp
  // tavanının hemen üstüne kadar açılır. Tüp bina tabanından yüksekse (yamaç) altındaki duvar kalır.
  function tubeGaps(ax, az, bx, bz, len, y, top) {
    const k = Math.max(1, Math.ceil(len / 0.75));
    let out = null, g = null;
    for (let i = 0; i <= k; i++) {
      const f = i / k, q = tubeAt(ax + (bx - ax) * f, az + (bz - az) * f, 0.3);
      if (q && y - 5 < q.top && top > q.y) {
        if (!g) (out ||= []).push(g = [Math.max(0, (i - 1) * len / k), 0, -Infinity, Infinity]);
        g[1] = Math.min(len, (i + 1) * len / k); g[2] = Math.max(g[2], q.top + 0.15); g[3] = Math.min(g[3], q.y - 0.4);
      } else g = null;
    }
    if (out) for (const q of out) if (q[3] < y + 0.5) q[3] = -Infinity;
    return out;
  }

  function* buildBuildings(d, out) {
    const wb = new Buf(), pas = new Buf(false);
    wb.extra('f');
    d.balc = [];
    const tileR = new Buf(), flatR = new Buf(), rd = new Buf(false);
    const fd = new Buf(false), sg = new Buf(); // pilot: 3D cephe detayları ve tabelalar
    d.bl = [];
    let cnt = 0;
    const tbs = tubes.filter((t) => tubeNear(t, d, t.Wmax + 1));
    // yol – kaldırım – bina kuralı (scripts/net/bina.mjs): kaplamaya taşan taban kırpılmış hâliyle, geçitler hazır listeyle gelir
    const net = d.net && d.net.nb === (d.b || []).length ? d.net : null, cut = new Map(net?.B || []), gec = net ? new Map() : null;
    for (const q of net?.G || []) {
      const ax = d.ox + q[1] / 100, ay = q[2] / 100, az = d.oz + q[3] / 100, bx = d.ox + q[4] / 100, by = q[5] / 100, bz = d.oz + q[6] / 100, len = Math.hypot(bx - ax, bz - az) || 1;
      (gec.get(q[0]) || gec.set(q[0], []).get(q[0])).push({ ax, ay, az, bx, by, bz, len, dx: (bx - ax) / len, dz: (bz - az) / len, hw: Math.max(q[7], q[8]) / 100 });
    }
    for (const b of d.b || []) {
      if ((++cnt & 3) === 0 && over()) yield;
      let p = new Float32Array(b.p.length);
      for (let i = 0; i < p.length; i += 2) { p[i] = d.ox + b.p[i] / 10; p[i + 1] = d.oz + b.p[i + 1] / 10; }
      let n = p.length / 2;
      if (n < 3) continue;
      let mx = 0, mz = 0, ar = 0;
      for (let i = 0, j = n - 1; i < n; j = i++) { mx += p[i * 2]; mz += p[i * 2 + 1]; ar += p[j * 2] * p[i * 2 + 1] - p[i * 2] * p[j * 2 + 1]; }
      mx /= n; mz /= n;
      if (inClear(mx, mz)) continue;
      if (cut.get(cnt - 1)?.length === 0) continue; // üretici boş taban yazdı: otoyol şeridindeki taşıt izi (bina değil)
      if (ar < 0) { // dış yüz sola baksın
        const q = new Float32Array(p.length);
        for (let i = 0; i < n; i++) { q[i * 2] = p[(n - 1 - i) * 2]; q[i * 2 + 1] = p[(n - 1 - i) * 2 + 1]; }
        p = q;
      }
      const rev = ar < 0;
      ar = Math.abs(ar) / 2;
      const y = b.y / 10, h = ghslHeight(b.s, b.h / 10, mx, mz), top = y + h;
      const r = sRand(p[0], p[1]), r2 = sRand(p[1], p[0] + 3.3), r3 = sRand(mx, mz);
      // biçim, renk ve stil özgün tabandan; duvar, çatı ve çarpışma kırpılmış tabandan
      let arN = ar;
      const ct = cut.get(cnt - 1);
      if (ct) {
        n = ct.length / 2; p = new Float32Array(ct.length); arN = 0;
        for (let i = 0; i < n; i++) { const q = rev ? n - 1 - i : i; p[i * 2] = d.ox + ct[q * 2] / 100; p[i * 2 + 1] = d.oz + ct[q * 2 + 1] / 100; }
        for (let i = 0, j = n - 1; i < n; j = i++) arN += p[j * 2] * p[i * 2 + 1] - p[i * 2] * p[j * 2 + 1];
        arN = Math.abs(arN) / 2;
      }
      // Karo stilini (0..4) yükseklik, taban alanı ve konuma göre 9 İstanbul mimari stiline (0..8) dağıt
      let st = b.s;
      if (st === 0) {
        if (h <= 14.5 && ar < 280 && r3 < 0.36) st = 5; // cumbalı ahşap ev
        else if (h > 10 && r3 > 0.86) st = 3; // tarihi taş yapı / han
      } else if (st === 1) {
        if (h <= 8.5 && ar < 175 && r3 < 0.42) st = 8; // gecekondu / müstakil
        else if (h >= 15 && r3 > 0.72) st = 7; // yeni nesil rezidans / mantolama
        else if (h >= 9 && h <= 24 && r3 >= 0.30 && r3 <= 0.62) st = 6; // 70'ler betonarme / mozaik
      } else if (st === 2) {
        if (h < 28 && r3 < 0.58) st = 7; // alçak ticari/konut → iki tonlu modern rezidans
      }
      const pal = WALLS[st] || WALLS[1];
      const wallC = pal[Math.floor(r * pal.length)].clone().multiplyScalar(0.9 + 0.16 * r2);
      const gh = h > 4.6 ? (st === 5 || st === 8 ? 3.2 : 3.5) : h;
      const floorH = st === 5 ? 2.95 : st === 2 ? 3.35 : st === 7 ? 3.2 : 3.1;
      const floors = h > 4.6 ? Math.max(1, Math.round((h - gh) / floorH)) : 0;
      // Stile ve binaya göre değişen kolon genişliği: yan yana binalar aynı ritimde görünmesin
      const colW = (st === 0 || st === 5) ? (2.6 + r2 * 0.65)
        : (st === 2 || st === 7) ? (3.2 + r2 * 1.15)
        : (st === 3 || st === 4) ? (3.3 + r2 * 1.1)
        : (2.9 + r2 * 0.95);
      const colOff = Math.floor(r2 * 8);
      const seed = (Math.floor(r * 251) + 0.5) / 256;
      const balcK = Math.floor(seed * 4);
      const pass = passagesOf(p, n, y, top, gec ? gec.get(cnt - 1) || [] : null);
      if (pass) for (const { s: g, t0, t1 } of pass) { // geçidin yan duvarları ve tavanı
        const A = [g.ax + (g.bx - g.ax) * t0, g.ay + (g.by - g.ay) * t0, g.az + (g.bz - g.az) * t0], B = [g.ax + (g.bx - g.ax) * t1, g.ay + (g.by - g.ay) * t1, g.az + (g.bz - g.az) * t1], o = g.hw + 1.2;
        const P = (e, sd, h) => [e[0] + g.dz * o * sd, e[1] + h, e[2] - g.dx * o * sd];
        for (const sd of [1, -1]) pas.quad(P(A, sd, -0.6), P(B, sd, -0.6), P(B, sd, PASS_H), P(A, sd, PASS_H), cConcD);
        pas.quad(P(A, 1, PASS_H), P(B, 1, PASS_H), P(B, -1, PASS_H), P(A, -1, PASS_H), cConcD);
      }
      // gerçekçi grafik pilotu bölgesine değen bina (gölgelendirici piksel konumuna baktığı için merkez yetmez)
      let pilotB = false;
      for (let i = 0; i < n && !pilotB; i++) pilotB = !!zoneAt(p[i * 2], p[i * 2 + 1])?.pilot;
      let bx0 = 1e9, bx1 = -1e9, bz0 = 1e9, bz1 = -1e9;
      if (tbs.length) for (let i = 0; i < n; i++) { bx0 = Math.min(bx0, p[i * 2]); bx1 = Math.max(bx1, p[i * 2]); bz0 = Math.min(bz0, p[i * 2 + 1]); bz1 = Math.max(bz1, p[i * 2 + 1]); }
      const overTube = tbs.some((t) => bx1 > t.x0 - t.Wmax && bx0 < t.x1 + t.Wmax && bz1 > t.z0 - t.Wmax && bz0 < t.z1 + t.Wmax);
      const wallRing = (ring, outward) => {
        const m = ring.length / 2;
        for (let i = 0; i < m; i++) {
          const j = (i + 1) % m;
          const a = outward ? i : j, e = outward ? j : i;
          const ax = ring[a * 2], az = ring[a * 2 + 1], bx = ring[e * 2], bz = ring[e * 2 + 1];
          const len = Math.hypot(bx - ax, bz - az);
          if (len < 0.15) continue;
          const cols = Math.round(len / colW);
          let u0, u1;
          if (cols < 1) { u0 = colOff; u1 = colOff + 0.012; } else { u0 = colOff + i * 3; u1 = u0 + cols; }
          wb.fv = [seed, st, cols < 1 ? colW : len / cols, floors + 1];
          // geçit açıklıkları: [başlangıç, bitiş, üst kot]
          let gaps = null;
          if (pass) for (const { s: g } of pass) {
            const ex = (bx - ax) / len, ez = (bz - az) / len, det = ex * g.dz - ez * g.dx;
            if (Math.abs(det) < 0.2) continue;
            const qx = g.ax - ax, qz = g.az - az, u = (qx * g.dz - qz * g.dx) / det, t = (qx * ez - qz * ex) / det;
            if (t < -1.5 || t > g.len + 1.5) continue;
            const half = Math.min(14, (g.hw + 1.2) / Math.abs(det)), g0 = Math.max(0, u - half), g1 = Math.min(len, u + half);
            if (g1 - g0 > 0.4) (gaps ||= []).push([g0, g1, g.ay + ((g.by - g.ay) * clamp(t, 0, g.len)) / g.len + PASS_H]);
          }
          if (overTube) { const tg = tubeGaps(ax, az, bx, bz, len, y, top); if (tg) gaps = gaps ? [...gaps, ...tg] : tg; }
          if (gaps) { gaps.sort((m, q) => m[0] - q[0]); for (let k = 1; k < gaps.length;) if (gaps[k][0] <= gaps[k - 1][1] + 0.3) { gaps[k - 1][1] = Math.max(gaps[k - 1][1], gaps[k][1]); gaps[k - 1][2] = Math.max(gaps[k - 1][2], gaps[k][2]); gaps[k - 1][3] = Math.min(gaps[k - 1][3] ?? -Infinity, gaps[k][3] ?? -Infinity); gaps.splice(k, 1); } else k++; }
          const part = (f0, f1, y0, y1, v0, v1) => { const X = (f) => [ax + (bx - ax) * f, az + (bz - az) * f], a0 = X(f0), a1 = X(f1), p0 = u0 + (u1 - u0) * f0, p1 = u0 + (u1 - u0) * f1; wb.quad([a0[0], y0, a0[1]], [a0[0], y1, a0[1]], [a1[0], y1, a1[1]], [a1[0], y0, a1[1]], wallC, [p0, v0, p0, v1, p1, v1, p1, v0]); };
          const w = (y0, y1, v0, v1) => {
            if (!gaps) { part(0, 1, y0, y1, v0, v1); return; }
            let at = 0;
            for (const [g0, g1, yc, yf = -Infinity] of gaps) {
              if (g0 / len > at + 0.001) part(at, g0 / len, y0, y1, v0, v1);
              if (yf > y0) { const ye = Math.min(y1, yf), k = (ye - y0) / (y1 - y0); part(g0 / len, g1 / len, y0, ye, v0, v0 + (v1 - v0) * k); } // tüpün altında kalan duvar
              if (yc < y1) { const yb = Math.max(y0, yc), k = (yb - y0) / (y1 - y0); part(g0 / len, g1 / len, yb, y1, v0 + (v1 - v0) * k, v1); }
              at = g1 / len;
            }
            if (at < 0.999) part(at, 1, y0, y1, v0, v1);
          };
          const fh = floors ? (h - gh) / floors : 0;
          w(y - 5, y, -1.6, -0.0005);
          w(y, y + gh, 0.0005, 0.9995);
          if (floors) w(y + gh, top, 1.0005, 1 + floors - 0.0005);
          if (outward && (pilotB || CITY_PBR) && st !== 2 && st !== 4 && len >= 1.2) {
            const e = { ax, az, bx, bz, len, cols, u0, y, gh, fh, floors, st, seed, top, wallC };
            if (CITY_PBR) addFacadeEdge(d, e); // şehir geneli: oyuncuya yakın hücrelerde sonradan kurulur
            else facadeDetails(fd, sg, e);
          }
          // balkonlar: gölgelendiricideki "mod(kolon+tohum,4)==1" ile aynı kolonlar (klasik ve 70'ler apartman)
          if (outward && (st === 1 || st === 6) && floors >= 2 && cols >= 2 && len > 6.4 && d.balc.length < 2600) {
            for (let c = 0; c < cols; c++) {
              if ((u0 + c + balcK) % 4 !== 1) continue;
              const t = (c + 0.5) / cols, dx = (bx - ax) / len, dz = (bz - az) / len;
              d.balc.push([ax + (bx - ax) * t, az + (bz - az) * t, dz, -dx, len / cols, y + gh, fh, floors]);
            }
          }
        }
      };
      wallRing(p, true);
      const holes = [];
      for (const hr of b.i || []) {
        let q = new Float32Array(hr.length), a2 = 0;
        for (let i = 0; i < q.length; i += 2) { q[i] = d.ox + hr[i] / 10; q[i + 1] = d.oz + hr[i + 1] / 10; }
        for (let i = 0, m = q.length / 2, j = m - 1; i < m; j = i++) a2 += q[j * 2] * q[i * 2 + 1] - q[i * 2] * q[j * 2 + 1];
        if (a2 < 0) { const t = new Float32Array(q.length), m = q.length / 2; for (let i = 0; i < m; i++) { t[i * 2] = q[(m - 1 - i) * 2]; t[i * 2 + 1] = q[(m - 1 - i) * 2 + 1]; } q = t; }
        wallRing(q, false);
        holes.push(q);
      }
      // ---- çatı (stile ve yüksekliğe göre kiremit / düz / teras oranı) ----
      const pitchProb = st === 5 ? 0.92 : st === 0 ? 0.78 : st === 3 ? 0.62 : st === 8 ? 0.58 : st === 1 ? (h < 16 ? 0.55 : 0.35) : st === 6 ? 0.30 : st === 7 ? 0.15 : st === 4 ? 0.18 : 0;
      const pitched = h < 30 && st !== 2 && !holes.length && r3 < pitchProb;
      const roofC = TILES_RED[Math.floor(r * TILES_RED.length)].clone().multiplyScalar(0.88 + 0.22 * r3);
      const rr = (k) => sRand(mx + k * 1.37, mz - k * 2.11); // bina başına sabit rastgele
      const hip = pitched && hipRoof(tileR, p, n, arN, top, roofC);
      if (hip) pitchedRoofDetails(rd, hip, rr);
      else {
        const contour = [];
        for (let i = 0; i < n; i++) contour.push(new THREE.Vector2(p[i * 2], p[i * 2 + 1]));
        const hv = holes.map((q) => { const o = []; for (let i = 0; i < q.length; i += 2) o.push(new THREE.Vector2(q[i], q[i + 1])); return o.reverse(); });
        const flatC = FLAT_ROOF[Math.floor(r2 * FLAT_ROOF.length)];
        let faces = [];
        try { faces = THREE.ShapeUtils.triangulateShape(contour, hv); } catch { /* bozuk poligon */ }
        const all = contour.concat(...hv);
        const i0 = flatR.p.length / 3;
        for (const q of all) flatR.v(q.x, top, q.y, 0, 1, 0, q.x / 6, q.y / 6, flatC);
        for (const [a, e, c] of faces) flatR.i.push(i0 + a, i0 + c, i0 + e);
        // çatı katı / su deposu
        if (ar > 90 && h > 8 && r3 > 0.35 && inPoly(mx, mz, p)) {
          const L0 = Math.hypot(p[2] - p[0], p[3] - p[1]) || 1, ux = (p[2] - p[0]) / L0, uz = (p[3] - p[1]) / L0;
          flatR.box(mx, mz, ux, uz, 1.5, 1.2, top, top + 2.1, wallC, flatC);
          if (r2 > 0.5) flatR.box(mx + ux * 3 * (r - 0.5), mz + uz * 3 * (r - 0.5) + 1.8, ux, uz, 0.5, 0.5, top, top + 1.1, cCurb);
        }
        if (!holes.length && n <= 40) flatRoofDetails(rd, p, n, mx, mz, ar, h, st, top, wallC, rr);
      }
      const poly = addPoly(d, p, top);
      if (pass) poly.pass = pass;
      d.bl.push(p);
    }
    if (over()) yield;
    out.push(wb.mesh(facadeMat, true), pas.mesh(structMat, true));
    if (over()) yield;
    out.push(tileR.mesh(roofTileMat, true), flatR.mesh(roofFlatMat, true));
    d.roofDet = rd.mesh(roofDetMat, false);
    if (d.roofDet) { d.roofDet.userData.roofDet = true; out.push(d.roofDet); }
    // pilot: 3D cephe detayları (gölge düşürür) ve tabelalar
    const fdm = fd.mesh(facadeDetMat, true), sgm = sg.i.length ? sg.mesh(getSignMat(), false) : null;
    if (fdm) out.push(fdm);
    if (sgm) { sgm.userData.signs = true; out.push(sgm); }
  }
  function hipRoof(buf, p, n, ar, top, col) {
    if (n > 12 || ar > 900 || ar < 20) return false;
    let best = null;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const dx = p[j * 2] - p[i * 2], dz = p[j * 2 + 1] - p[i * 2 + 1], L = Math.hypot(dx, dz);
      if (L < 2) continue;
      const ux = dx / L, uz = dz / L;
      let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
      for (let k = 0; k < n; k++) { const u = p[k * 2] * ux + p[k * 2 + 1] * uz, v = -p[k * 2] * uz + p[k * 2 + 1] * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      const A = (u1 - u0) * (v1 - v0);
      if (!best || A < best.A) best = { A, ux, uz, u0, u1, v0, v1 };
    }
    if (!best || ar / best.A < 0.8) return false;
    let { ux, uz, u0, u1, v0, v1 } = best;
    if (v1 - v0 > u1 - u0) { [ux, uz] = [-uz, ux]; [u0, u1, v0, v1] = [v0, v1, -u1, -u0]; }
    const o = 0.4; u0 -= o; u1 += o; v0 -= o; v1 += o;
    const vm = (v0 + v1) / 2, hv = (v1 - v0) / 2, rh = clamp(hv * 0.5, 1.1, 3.4), inset = Math.min(hv * 0.95, (u1 - u0) / 2 - 0.05);
    const info = { ux, uz, u0, u1, vm, hv, rh, top }; // çatı eklentileri (baca, anten) için
    const P = (u, v, y) => [u * ux - v * uz, y, u * uz + v * ux];
    const y0 = top - 0.05;
    const A = P(u0, v0, y0), B = P(u1, v0, y0), Cc = P(u1, v1, y0), D = P(u0, v1, y0), R1 = P(u0 + inset, vm, top + rh), R2 = P(u1 - inset, vm, top + rh);
    const sl = Math.hypot(hv, rh) / 2.4, W = (u1 - u0) / 2.4, I = inset / 2.4, V = (v1 - v0) / 2.4;
    buf.quad(A, R1, R2, B, col, [0, 0, I, sl, W - I, sl, W, 0]);
    buf.quad(Cc, R2, R1, D, col, [0, 0, I, sl, W - I, sl, W, 0]);
    buf.tri(D, R1, A, col, [0, 0, V / 2, sl, V, 0]);
    buf.tri(B, R2, Cc, col, [0, 0, V / 2, sl, V, 0]);
    return info;
  }

  // ---------- Çatı eklentileri (0.9c): parapet, klima, su deposu, uydu anteni, güneş enerjili şofben, baca ----------
  // Hepsi karo başına tek birleşik nesne (çizim çağrısı artmaz), yalnızca yakın 3×3 karoda görünür, gölge düşürmez.
  const cAC = C(0xe2e0da), cACdark = C(0x3a3d42), cDish = C(0xe9e8e4), cMetal = C(0x8d9196), cSolar = C(0x1f3550), cChim = C(0x8a4f3c);
  const TANKS = [0xe8e6e0, 0x2f5d8a, 0x2b2c2e, 0xb9bdc1, 0x3f78b0].map(C);
  // n kenarlı dik prizma (su deposu)
  function prism(buf, x, z, r, y0, y1, sides, col) {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
      const A = [x + Math.cos(a0) * r, y0, z + Math.sin(a0) * r], B = [x + Math.cos(a1) * r, y0, z + Math.sin(a1) * r];
      buf.quad(A, [A[0], y1, A[2]], [B[0], y1, B[2]], B, col);
      buf.tri([x, y1, z], [B[0], y1, B[2]], [A[0], y1, A[2]], col);
    }
  }
  // eğik disk (uydu anteni): merkez c, bakış yönü (nx,ny,nz)
  function disk(buf, c, nx, ny, nz, r, col) {
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    let ax = -nz, az = nx; const al = Math.hypot(ax, az) || 1; ax /= al; az /= al; // yatay eksen
    const bx = ny * az, by = nz * ax - nx * az, bz = -ny * ax; // ikinci eksen
    const S = 8, rim = [], back = [c[0] - nx * 0.12, c[1] - ny * 0.12, c[2] - nz * 0.12];
    for (let i = 0; i < S; i++) { const t = (i / S) * Math.PI * 2, cs = Math.cos(t) * r, sn = Math.sin(t) * r; rim.push([c[0] + ax * cs + bx * sn, c[1] + by * sn, c[2] + az * cs + bz * sn]); }
    for (let i = 0; i < S; i++) { const a = rim[i], b = rim[(i + 1) % S]; buf.tri(back, a, b, col); buf.tri(back, b, a, col); }
  }
  // poligon içinde, kenarlardan en az m metre içeride rastgele nokta (bulamazsa null)
  function roofSpot(p, mx, mz, rad, seed, m) {
    for (let k = 0; k < 7; k++) {
      const a = sRand(seed + k * 3.1, mz) * Math.PI * 2, d = Math.sqrt(sRand(mx, seed + k * 7.7)) * rad;
      const x = mx + Math.cos(a) * d, z = mz + Math.sin(a) * d;
      if (inPoly(x, z, p) && inPoly(x + m, z, p) && inPoly(x - m, z, p) && inPoly(x, z + m, p) && inPoly(x, z - m, p)) return [x, z];
    }
    return null;
  }
  function flatRoofDetails(rd, p, n, mx, mz, ar, h, st, top, wallC, rr) {
    const L0 = Math.hypot(p[2] - p[0], p[3] - p[1]) || 1, ux = (p[2] - p[0]) / L0, uz = (p[3] - p[1]) / L0;
    let rad = 0; for (let i = 0; i < n; i++) rad = Math.max(rad, Math.hypot(p[i * 2] - mx, p[i * 2 + 1] - mz));
    rad *= 0.75;
    // parapet: dış yüz duvarla aynı düzlemde, iç yüz 0,2 m içeride, üstte başlık
    const parP = st === 8 ? 0.35 : st === 3 ? 0.6 : 0.88;
    if (h >= 6 && rr(1) < parP) {
      const ph = st === 2 || st === 7 ? 1.1 : 0.9, t = 0.2, pc = wallC.clone().multiplyScalar(0.92);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1], L = Math.hypot(bx - ax, bz - az);
        if (L < 0.5) continue;
        const ix = -(bz - az) / L * t, iz = (bx - ax) / L * t; // içeri
        rd.quad([ax, top, az], [ax, top + ph, az], [bx, top + ph, bz], [bx, top, bz], pc);
        rd.quad([bx + ix, top, bz + iz], [bx + ix, top + ph, bz + iz], [ax + ix, top + ph, az + iz], [ax + ix, top, az + iz], pc);
        rd.quad([ax, top + ph, az], [ax + ix, top + ph, az + iz], [bx + ix, top + ph, bz + iz], [bx, top + ph, bz], cCurb);
      }
    }
    if (ar < 40) return;
    // klima dış üniteleri (beyaz kasa, koyu fan yüzü)
    const nAC = ar < 120 ? 1 + Math.floor(rr(2) * 2) : 2 + Math.floor(rr(2) * 4);
    for (let k = 0; k < nAC; k++) {
      const s = roofSpot(p, mx, mz, rad, 11 + k, 1.0);
      if (!s) continue;
      rd.box(s[0], s[1], ux, uz, 0.43, 0.17, top, top + 0.62, cAC);
      rd.box(s[0] + uz * 0.18, s[1] - ux * 0.18, ux, uz, 0.24, 0.01, top + 0.12, top + 0.5, cACdark);
    }
    // su depoları (çoğu bina), ayaklı kaide üstünde
    const nT = rr(3) < 0.75 ? 1 + Math.floor(rr(4) * (ar > 200 ? 3 : 2)) : 0;
    for (let k = 0; k < nT; k++) {
      const s = roofSpot(p, mx, mz, rad, 31 + k, 1.3);
      if (!s) continue;
      const r0 = 0.5 + rr(5 + k) * 0.25, th = 1.0 + rr(6 + k) * 0.6;
      rd.box(s[0], s[1], ux, uz, r0 * 0.9, r0 * 0.9, top, top + 0.3, cMetal);
      prism(rd, s[0], s[1], r0, top + 0.3, top + 0.3 + th, 8, TANKS[Math.floor(rr(7 + k) * TANKS.length)]);
    }
    // güneş enerjili şofben (apartman/gecekondu): güneye (+z) eğik panel + üstünde yatay depo
    if ((st === 1 || st === 6 || st === 8) && h < 26 && rr(8) < 0.3) {
      const s = roofSpot(p, mx, mz, rad, 51, 1.6);
      if (s) {
        const [x, z] = s, y = top + 0.25, w = 1.0, dz = 0.75, rise = 0.9;
        rd.quad([x - w, y, z + dz], [x - w, y + rise, z - dz], [x + w, y + rise, z - dz], [x + w, y, z + dz], cMetal); // arka (kuzey)
        rd.quad([x + w, y, z + dz], [x + w, y + rise, z - dz], [x - w, y + rise, z - dz], [x - w, y, z + dz], cSolar); // panel yüzü (güney, yukarı)
        rd.box(x, z - dz - 0.25, 1, 0, w * 1.05, 0.26, y + rise - 0.05, y + rise + 0.45, cAC);
        rd.box(x - w * 0.8, z - dz, 1, 0, 0.05, 0.05, top, y + rise, cMetal);
        rd.box(x + w * 0.8, z - dz, 1, 0, 0.05, 0.05, top, y + rise, cMetal);
      }
    }
    // uydu antenleri: güneye, 35° yukarı
    const nD = rr(9) < 0.65 ? 1 + Math.floor(rr(10) * (ar > 250 ? 3 : 2)) : 0;
    for (let k = 0; k < nD; k++) {
      const s = roofSpot(p, mx, mz, rad, 71 + k, 0.6);
      if (!s) continue;
      rd.box(s[0], s[1], 1, 0, 0.03, 0.03, top, top + 0.85, cMetal);
      disk(rd, [s[0], top + 0.95, s[1] + 0.05], (rr(11 + k) - 0.5) * 0.6, 0.57, 0.82, 0.36 + rr(12 + k) * 0.1, cDish);
    }
  }
  // ---------- Gerçekçi grafik pilotu: cephe derinliği (0.9e adım 3) ----------
  // Gölgelendiricinin (materials.js FACADE_MAIN) pencere yerleşimi JS'te kopyalanır; 3D denizlik/pervaz boyalı pencerelerle hizalanır.
  // gh(): GLSL'deki hash'in 32 bit kopyası (GPU ile birkaç sınır değer dışında aynı sonucu verir).
  const f32 = Math.fround;
  function ghF(x, y) {
    let px = f32(f32(x) * f32(123.34)), py = f32(f32(y) * f32(456.21));
    px = f32(px - Math.floor(px)); py = f32(py - Math.floor(py));
    const dd = f32(f32(px * f32(px + f32(45.32))) + f32(py * f32(py + f32(45.32))));
    px = f32(px + dd); py = f32(py + dd);
    const v = f32(px * py);
    return v - Math.floor(v);
  }
  // Pilot bölgesinde gölgelendirici dükkân/pencere tipi kararlarını bu tam sayı formülleriyle verir (materials.js ile aynı):
  // değerler (k+0,5)/13, eşik değerlerinden uzak, GPU ile birebir aynı.
  const frac = (v) => v - Math.floor(v);
  const pilotBh3 = (seed) => frac((Math.floor(seed * 256) * 7 + 0.5) / 13);
  const pilotCid = (seed, cx) => frac((cx * 5 + Math.floor(seed * 256) * 3 + 0.5) / 13);
  // pencere dikdörtgeni [lo.x, lo.y, hi.x, hi.y, tür] (tür: 0 pencere, 1 balkon kapısı); yoksa null. Üst katlar (gölgelendiricideki dallarla aynı).
  function upperWindow(st, seed, cx, bh2) {
    const cid = pilotCid(seed, cx);
    const ph = (((cx + Math.floor(seed * 4)) % 4) + 4) % 4;
    if (st === 0) { const ww = 0.18 + 0.06 * bh2; return [0.5 - ww, 0.16, 0.5 + ww, 0.80, 0]; }
    if (st === 1) return ph === 1 ? [0.10, 0.03, 0.90, 0.76, 1] : cid < 0.16 ? [0.36, 0.48, 0.64, 0.74, 0] : [0.17, 0.30, 0.83, 0.76, 0];
    if (st === 3) return [0.33, 0.14, 0.67, 0.80, 0];
    if (st === 5) return [0.24, 0.14, 0.76, 0.84, 0];
    if (st === 6) return ph === 1 ? [0.08, 0.04, 0.92, 0.78, 1] : [0.06, 0.32, 0.94, 0.76, 0];
    if (st === 7) return [0.12, 0.10, 0.88, 0.82, 0];
    if (st === 8) { if (cid <= 0.18) return null; const sx = (cid - 0.5) * 0.10; return [0.26 + sx, 0.32, 0.74 + sx, 0.72, 0]; }
    return null;
  }
  // zemin kat dükkân mı (gölgelendiricideki bina başına eşikler)
  function groundShop(st, bh3, seed, cx) {
    if (st === 0) return bh3 < 0.56;
    if (st === 1) return bh3 < 0.48;
    if (st === 6) return bh3 < 0.52;
    if (st === 7) return bh3 < 0.60;
    if (st === 5) return pilotCid(seed, cx) >= 0.28 && bh3 < 0.30;
    return false;
  }
  // Tabela atlası: 16 genel İstanbul esnafı (marka yok), 2×8 hücre, her biri 1024×224
  const SIGNS = [
    ['KUMPİR', '#7a1c14', '#f5e9d6'], ['WAFFLE', '#3b2414', '#f2d38a'], ['ECZANE', '#b3131b', '#ffffff'], ['ÇAY BAHÇESİ', '#1f4d32', '#f1ead8'],
    ['BALIK EKMEK', '#123a5c', '#f4f1e8'], ['KUYUMCU', '#1b1b1d', '#d9b45a'], ['BÜFE', '#c9a227', '#1e1a14'], ['TEKEL BAYİİ', '#202833', '#e8e3d6'],
    ['BERBER', '#f0ebe0', '#8a1c1c'], ['FIRIN', '#6b3a17', '#f6e7c8'], ['LOKANTA', '#5a1f24', '#f3e6cf'], ['KAFE', '#2c2c2e', '#f2efe8'],
    ['TATLICI', '#7d2a5a', '#fbeef4'], ['HEDİYELİK EŞYA', '#0f5257', '#f3efe6'], ['MARKET', '#1d5a2b', '#ffffff'], ['DÖNER', '#8c2a10', '#fff3dc'],
  ];
  let signMat = null;
  function getSignMat() {
    if (signMat) return signMat;
    const W = 1024, H = 224, cv = document.createElement('canvas'); cv.width = 2 * W; cv.height = 8 * H;
    const g = cv.getContext('2d');
    SIGNS.forEach(([txt, bg, fg], k) => {
      const x = (k % 2) * W, y = Math.floor(k / 2) * H;
      g.fillStyle = bg; g.fillRect(x, y, W, H);
      g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 6; g.strokeRect(x + 10, y + 10, W - 20, H - 20);
      g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
      let fs = 132; g.font = `bold ${fs}px "Segoe UI", Arial, sans-serif`;
      while (g.measureText(txt).width > W - 90 && fs > 60) { fs -= 6; g.font = `bold ${fs}px "Segoe UI", Arial, sans-serif`; }
      g.fillText(txt, x + W / 2, y + H / 2 + 6);
    });
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    signMat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.04, roughness: 0.45, metalness: 0.05 });
    return signMat;
  }
  const signUV = (k) => { const c = k % 2, r = Math.floor(k / 2); return [c * 0.5, 1 - (r + 1) / 8, c * 0.5 + 0.5, 1 - r / 8]; };
  const cTrimStone = C(0xcfc5b2), cTrimDark = C(0x5a4636), cSignBody = C(0x26272a);
  // ---------- Pilotun şehre yayılması: yakın 3D cephe detayı ----------
  // Bütün şehirde kurmak karo başına 1–2 milyon üçgen eder; bu yüzden kenarlar 100 m'lik hücrelere ayrılıp yalnızca oyuncuya
  // yakın hücreler (kaliteye göre 120–180 m) zaman dilimli olarak kurulur, uzaklaşınca bırakılır. Gölgeyi en yakın hücreler düşürür.
  const FAC_CELL = 100, FAC_HALF = FAC_CELL * 0.7072; // hücre merkezinden köşeye
  const facQueue = new Set(); // kurulmayı bekleyen hücreler
  let facJob = null;
  function addFacadeEdge(d, e) {
    const cx = Math.floor((e.ax + e.bx) / 2 / FAC_CELL), cz = Math.floor((e.az + e.bz) / 2 / FAC_CELL), k = cx + '_' + cz;
    d.facCells ||= new Map();
    let c = d.facCells.get(k);
    if (!c) d.facCells.set(k, (c = { tile: d, x: (cx + 0.5) * FAC_CELL, z: (cz + 0.5) * FAC_CELL, edges: [], group: null, det: null }));
    c.edges.push(e);
  }
  function dropFacadeCell(c) {
    facQueue.delete(c);
    if (!c.group) return;
    c.tile.group.remove(c.group);
    c.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    c.group = c.det = null;
  }
  function dropFacadeCells(t) { if (t.facCells) for (const c of t.facCells.values()) dropFacadeCell(c); }
  function updateFacadeCells(t, x, z, cfg) {
    for (const c of t.facCells.values()) {
      const dist = Math.hypot(c.x - x, c.z - z) - FAC_HALF;
      if (dist > cfg.facR + 60) { if (c.group || facQueue.has(c)) dropFacadeCell(c); continue; }
      if (!c.group) { if (dist < cfg.facR && !c.empty) facQueue.add(c); continue; }
      c.group.visible = dist < cfg.facR;
      if (c.det) {
        const bs = c.det.geometry.boundingSphere, sd = bs ? Math.hypot(bs.center.x - x, bs.center.z - z) - bs.radius : dist;
        c.det.castShadow = c.group.visible && sd < cfg.facShadowR;
      }
    }
  }
  // En yakın bekleyen hücreyi zaman dilimli kurar (updateTiles içinden, karo kurulumu boştayken ya da yalnız uzak karolar bekliyorken)
  function nextFacadeJob() {
    let best = null, bd = Infinity;
    const [x, z] = lastPos;
    for (const c of facQueue) {
      if (loaded.get(c.tile.key) !== c.tile || !c.tile.done) { facQueue.delete(c); continue; }
      const dd = Math.hypot(c.x - x, c.z - z);
      if (dd < bd) { bd = dd; best = c; }
    }
    if (!best) return null;
    facQueue.delete(best);
    return buildFacadeCell(best);
  }
  function* buildFacadeCell(c) {
    const fd = new Buf(false), sg = new Buf();
    for (let i = 0; i < c.edges.length; i++) {
      facadeDetails(fd, sg, c.edges[i]);
      if ((i & 15) === 15 && over()) {
        yield;
        if (loaded.get(c.tile.key) !== c.tile) return; // karo bu arada silindi
      }
    }
    const det = fd.mesh(facadeDetMat, false), sgm = sg.i.length ? sg.mesh(getSignMat(), false) : null;
    const grp = new THREE.Group();
    grp.matrixAutoUpdate = false;
    for (const m of [det, sgm]) if (m) { m.matrixAutoUpdate = false; m.updateMatrix(); grp.add(m); }
    if (sgm) sgm.userData.signs = true;
    if (!grp.children.length) { c.empty = true; return; }
    releaseArrays(grp); // sınır küresi hesaplanır, kopya ekran kartına gidince bırakılır
    c.group = grp; c.det = det;
    c.tile.group.add(grp);
    guard(grp);
    updateFacadeCells(c.tile, lastPos[0], lastPos[1], Q_WORLD[quality]);
  }

  // Bir dış duvar kenarı için 3D cephe detayları
  function facadeDetails(fd, sg, e) {
    const { ax, az, bx, bz, len, cols, u0, y, gh, fh, floors, st, seed, top, wallC } = e;
    if (st === 2 || st === 4 || len < 1.2) return;
    const ex = (bx - ax) / len, ez = (bz - az) / len, nx = ez, nz = -ex; // dışa normal
    const at = (t, off) => [ax + ex * t + nx * off, az + ez * t + nz * off];
    // kenar boyunca, duvardan dışa 'dep' çıkıntılı kutu: [t0,t1] × [y0,y1]
    const slab = (t0, t1, y0, y1, dep, col) => { const [cx, cz] = at((t0 + t1) / 2, dep / 2); fd.box(cx, cz, ex, ez, (t1 - t0) / 2, dep / 2, y0, y1, col); };
    const trim = st === 0 || st === 3 ? cTrimStone : st === 5 ? (seed > 0.5 ? cTrimDark : C(0xd8d1c2)) : wallC.clone().lerp(C(0xe2ddd2), 0.45);
    // saçak kornişi (modern rezidans hariç): iki kademe
    if (st !== 7) { slab(-0.18, len + 0.18, top - 0.42, top - 0.22, 0.16, trim); slab(-0.34, len + 0.34, top - 0.22, top + 0.03, 0.32, trim); }
    // kat silmeleri: tarihi kâgir, taş, ahşap
    if (st === 0 || st === 3 || st === 5) for (let f = 0; f < floors; f++) { const yl = y + gh + f * fh; slab(0, len, yl - 0.09, yl + 0.07, 0.07, trim); }
    if (cols < 1) return;
    const cw = len / cols, bh2 = ghF(f32(seed * f32(37.3)), 8.2), bh3 = pilotBh3(seed); // bh2 yalnız pencere genişliği (sürekli, küçük fark önemsiz)
    // üst kat pencereleri: denizlik + pervaz (+ tarihi binada alınlık)
    for (let f = 1; f <= floors; f++) {
      const by = y + gh + (f - 1) * fh;
      for (let c = 0; c < cols; c++) {
        const wnd = upperWindow(st, seed, u0 + c, bh2);
        if (!wnd) continue;
        const t0 = (c + wnd[0]) * cw, t1 = (c + wnd[2]) * cw, yb = by + wnd[1] * fh, yt = by + wnd[3] * fh;
        if (wnd[4] === 0) slab(t0 - 0.16, t1 + 0.16, yb - 0.12, yb - 0.01, 0.13, trim); // denizlik
        if (st === 0 || st === 1 || st === 5 || st === 3) { // pervaz
          slab(t0 - 0.10, t0, yb, yt, 0.045, trim); slab(t1, t1 + 0.10, yb, yt, 0.045, trim);
          slab(t0 - 0.10, t1 + 0.10, yt, yt + 0.10, 0.045, trim);
        }
        if (st === 0) slab(t0 - 0.2, t1 + 0.2, yt + 0.10, yt + 0.24, 0.11, trim); // alınlık
      }
    }
    // zemin kat dükkân tabelaları (okunur Türkçe yazı)
    for (let c = 0; c < cols; c++) {
      if (!groundShop(st, bh3, seed, u0 + c)) continue;
      const t0 = (c + 0.02) * cw, t1 = (c + 0.98) * cw, y0 = y + gh * 0.72, y1 = y + gh * 0.94, dep = 0.09;
      slab(t0, t1, y0, y1, dep - 0.005, cSignBody);
      const sid = Math.floor((u0 + c) * 0.5 + seed * 7), k = Math.floor(sRand(sid * 3.7 + seed * 11, seed * 5.3) * SIGNS.length);
      const [u_0, v_0, u_1, v_1] = signUV(k);
      const A = at(t0, dep), B = at(t1, dep);
      // dışarıdan bakınca kenar yönü sola akar: t0 sağda (u büyük), t1 solda
      sg.quad([A[0], y0, A[1]], [A[0], y1, A[1]], [B[0], y1, B[1]], [B[0], y0, B[1]], cSignBody, [u_1, v_0, u_1, v_1, u_0, v_1, u_0, v_0]);
    }
  }

  function pitchedRoofDetails(rd, info, rr) {
    const { ux, uz, u0, u1, vm, hv, rh, top } = info;
    const P = (u, v) => [u * ux - v * uz, u * uz + v * ux];
    const roofY = (v) => top + rh * (1 - Math.min(1, Math.abs(v - vm) / hv));
    // baca: sırta yakın, tuğla
    if (rr(13) < 0.55) {
      const u = u0 + (u1 - u0) * (0.25 + rr(14) * 0.5), v = vm + hv * (rr(15) < 0.5 ? -0.35 : 0.35), [x, z] = P(u, v);
      rd.box(x, z, ux, uz, 0.28, 0.24, roofY(v) - 0.4, top + rh + 0.7, cChim);
    }
    // anten (eğim üstünde direk + çanak)
    if (rr(16) < 0.35) {
      const u = u0 + (u1 - u0) * (0.2 + rr(17) * 0.6), v = vm + hv * 0.5, [x, z] = P(u, v), y = roofY(v);
      rd.box(x, z, 1, 0, 0.03, 0.03, y - 0.2, y + 0.7, cMetal);
      disk(rd, [x, y + 0.8, z + 0.05], 0, 0.57, 0.82, 0.36, cDish);
    }
  }

  // ---------- Kıyı, iskele, sur, göl ----------
  function buildShore(d) {
    const str = d.strB, pav = d.sideB;
    for (const q of d.cl || []) {
      const n = q.length / 2;
      const P = [];
      for (let i = 0; i < n; i++) P.push([d.ox + q[i * 2] / 10, d.oz + q[i * 2 + 1] / 10]);
      const inn = [], wid = [], nat = [];
      for (let i = 0; i < n; i++) {
        const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)];
        let dx = b[0] - a[0], dz = b[1] - a[1];
        const l = Math.hypot(dx, dz) || 1;
        dx /= l; dz /= l;
        // kara solda: (dz, -dx)
        let w = 0;
        for (const t of [13, 9, 5, 2.5]) {
          const hx = P[i][0] + dz * t, hz = P[i][1] - dx * t, h = localH(d, hx, hz);
          if (h > 0.3 && h < 4.5) { w = t; break; }
        }
        wid.push(w);
        inn.push([P[i][0] + dz * w, P[i][1] - dx * w]);
        const c = classAt(P[i][0] + dz * 16, P[i][1] - dx * 16);
        nat.push(c === 5 || c === 2 || c === 7);
      }
      for (let i = 1; i < n; i++) {
        if (nat[i] || nat[i - 1]) continue;
        const a = P[i - 1], b = P[i];
        str.quad([a[0], -2.5, a[1]], [b[0], -2.5, b[1]], [b[0], 1.32, b[1]], [a[0], 1.32, a[1]], cStone);
        if (wid[i] && wid[i - 1]) {
          const c = inn[i], e = inn[i - 1];
          pav.quad([a[0], 1.32, a[1]], [b[0], 1.32, b[1]], [c[0], 1.34, c[1]], [e[0], 1.34, e[1]], cCurb);
        }
      }
    }
    for (const pr of d.pi || []) {
      const p = [];
      for (let i = 0; i < pr.p.length; i += 2) p.push([d.ox + pr.p[i] / 10, d.oz + pr.p[i + 1] / 10]);
      if (pr.c) {
        const ct = p.slice(0, -1).map((q) => new THREE.Vector2(q[0], q[1]));
        let faces = [];
        try { faces = THREE.ShapeUtils.triangulateShape(ct, []); } catch { /* yok say */ }
        for (const f of faces) { const [a, b, c] = f.map((k) => [ct[k].x, 1.36, ct[k].y]); pav.tri(a, c, b, cCurb); pav.tri(a, b, c, cCurb); }
        for (let i = 1; i < p.length; i++) str.quad([p[i - 1][0], -2.5, p[i - 1][1]], [p[i][0], -2.5, p[i][1]], [p[i][0], 1.36, p[i][1]], [p[i - 1][0], 1.36, p[i - 1][1]], cConc);
        d.decks.push(new Float32Array(p.flat()));
      } else {
        for (let i = 1; i < p.length; i++) {
          const L = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
          if (L < 0.5) continue;
          const ux = (p[i][0] - p[i - 1][0]) / L, uz = (p[i][1] - p[i - 1][1]) / L;
          str.box((p[i][0] + p[i - 1][0]) / 2, (p[i][1] + p[i - 1][1]) / 2, ux, uz, L / 2, pr.w / 2, -2, 1.36, cConc, cCurb);
          const hw = pr.w / 2;
          d.decks.push(new Float32Array([p[i - 1][0] - uz * hw, p[i - 1][1] + ux * hw, p[i][0] - uz * hw, p[i][1] + ux * hw, p[i][0] + uz * hw, p[i][1] - ux * hw, p[i - 1][0] + uz * hw, p[i - 1][1] - ux * hw]));
        }
      }
    }
    // surlar
    const wal = new Buf(false);
    for (const w of d.wl || []) {
      const ax = d.ox + w[0] / 10, az = d.oz + w[1] / 10, bx = d.ox + w[2] / 10, bz = d.oz + w[3] / 10;
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 1) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L;
      const st = Math.max(1, Math.ceil(L / 14));
      for (let q = 0; q < st; q++) {
        const f = (q + 0.5) / st, x = ax + (bx - ax) * f, z = az + (bz - az) * f, hl = L / st / 2;
        // yolun geçtiği yerde sur açıklığı
        if (nearestRoadDist(x, z, 14) < hl + 1) continue;
        const g = Math.min(localH(d, x - ux * hl, z - uz * hl), localH(d, x + ux * hl, z + uz * hl), localH(d, x, z));
        const hh = 7.5 + sRand(x, z) * 1.6;
        const c = cStone.clone().multiplyScalar(0.8 + sRand(z, x) * 0.25);
        wal.box(x, z, ux, uz, hl + 0.2, 1.3, g - 2, g + hh, c);
        for (let m = -hl + 0.8; m < hl; m += 2.2) wal.box(x + ux * m, z + uz * m, ux, uz, 0.65, 1.3, g + hh, g + hh + 1.1, c);
        if (sRand(x * 0.3, z * 0.7) > 0.72) { wal.box(x, z, ux, uz, 4, 4, g - 2, g + hh + 4.5, c); for (let a = -3.3; a <= 3.4; a += 2.2) for (const b of [-3.55, 3.55]) { wal.box(x + ux * a - uz * b, z + uz * a + ux * b, ux, uz, 0.6, 0.45, g + hh + 4.5, g + hh + 5.6, c); wal.box(x + ux * b - uz * a, z + uz * b + ux * a, ux, uz, 0.45, 0.6, g + hh + 4.5, g + hh + 5.6, c); } }
        addPoly(d, new Float32Array([x - ux * hl - uz * 1.3, z - uz * hl + ux * 1.3, x + ux * hl - uz * 1.3, z + uz * hl + ux * 1.3, x + ux * hl + uz * 1.3, z + uz * hl - ux * 1.3, x - ux * hl + uz * 1.3, z - uz * hl - ux * 1.3]), g + hh);
      }
    }
    const out = [str.mesh(structMat, true), wal.mesh(cityWallMat, true), pav.mesh(sidewalkMat)];
    d.strB = d.sideB = null;
    for (const w of d.wa || []) out.push(waterPoly(w.r.map((r) => r.map((v, i) => (i % 2 ? d.oz : d.ox) + v / 10)), Math.max(0.08, w.y / 10)));
    return out;
  }
  function waterPoly(rings, y) {
    const toV = (r) => { const o = []; for (let i = 0; i + 1 < r.length; i += 2) o.push(new THREE.Vector2(r[i], r[i + 1])); if (o.length > 1 && o[0].distanceTo(o[o.length - 1]) < 0.3) o.pop(); return o; };
    const c = toV(rings[0]), h = rings.slice(1).map(toV).filter((q) => q.length > 2);
    if (c.length < 3) return null;
    let faces = [];
    try { faces = THREE.ShapeUtils.triangulateShape(c, h); } catch { return null; }
    const all = c.concat(...h), pos = new Float32Array(all.length * 3), idx = [];
    all.forEach((v, i) => { pos[i * 3] = v.x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = v.y; });
    for (const [a, b, e] of faces) {
      const A = all[a], B = all[b], E = all[e];
      const up = (B.y - A.y) * (E.x - A.x) - (B.x - A.x) * (E.y - A.y) > 0;
      idx.push(a, up ? b : e, up ? e : b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    return new THREE.Mesh(g, waterMat);
  }

  // ---------- Sokak eşyaları ----------
  // En yakın yol kenarına uzaklık (en çok max). Hücreler içten dışa halka halka gezilir; kalan halkalar eldekinden uzaksa biter.
  let nrStamp = 0;
  function nearestRoadDist(x, z, max = 20) {
    let best = max;
    const R = Math.ceil(max / SEG_CELL), cx = Math.floor(x / SEG_CELL), cz = Math.floor(z / SEG_CELL), st = ++nrStamp;
    const fx = x - cx * SEG_CELL, fz = z - cz * SEG_CELL, edge = Math.min(fx, fz, SEG_CELL - fx, SEG_CELL - fz);
    for (let q = 0; q <= R; q++) {
      if (q && (q - 1) * SEG_CELL + edge >= best) break;
      for (let a = -q; a <= q; a++) for (let b = -q; b <= q; b += a === -q || a === q ? 1 : 2 * q || 1) {
        const arr = segHash.get(hkey(cx + a, cz + b));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const s = arr[i];
          if (s.nr === st) continue;
          s.nr = st;
          const t = clamp((x - s.ax) * s.dx + (z - s.az) * s.dz, 0, s.len), ex = x - s.ax - s.dx * t, ez = z - s.az - s.dz * t, lim = best + s.wm;
          if (lim <= 0 || ex * ex + ez * ez >= lim * lim) continue;
          const dd = Math.hypot(ex, ez) - s.wm;
          if (dd < best) best = dd;
        }
      }
    }
    return best;
  }
  const sigShiftOf = (c, e) => { c.r = e[6] || 0; c.g = c.b = 0; }; // lamba camının çevrim kayması (signalLensMaterial)
  function instanced(geo, mat, list, colorFn, cast = true) {
    const m = new THREE.InstancedMesh(geo, mat, list.length);
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    list.forEach((e, i) => {
      p.set(e[0], e[1], e[2]);
      q.setFromAxisAngle(up, e[3] || 0);
      const k = e[4] || 1;
      s.set(k, k * (e[5] || 1), k);
      m.setMatrixAt(i, M.compose(p, q, s));
      if (colorFn) { colorFn(c, e); m.setColorAt(i, c); }
    });
    m.castShadow = cast;
    m.userData.cast = cast;
    m.receiveShadow = true;
    m.computeBoundingSphere();
    return m;
  }

  function* buildProps(d) {
    const lamps = [], trees = [], cyp = [], pines = [], simits = [], parked = { sedan: [], hatch: [], suv: [] };
    d.parked = [];
    const grid = new Set();
    const place = (x, z, cell) => { const k = `${cell}:${Math.floor(x / cell)}_${Math.floor(z / cell)}`; if (grid.has(k)) return false; grid.add(k); return true; };
    // nokta, aynı yükseklikteki bir yolun ya da kavşağın kaplaması içinde mi
    const onRoad = (x, y, z) => {
      for (const q of segHash.get(hkey(Math.floor(x / SEG_CELL), Math.floor(z / SEG_CELL))) || []) {
        if (q.k > 3 || q.w < 3) continue;
        const t = (x - q.ax) * q.dx + (z - q.az) * q.dz;
        if (t < 0 || t > q.len) continue;
        const f = t / q.len, o = (x - q.ax) * q.dz - (z - q.az) * q.dx, yy = q.ay + (q.by - q.ay) * f;
        if (Math.abs(yy - y) < 2 && o < q.l0 + (q.l1 - q.l0) * f + 0.15 && -o < q.r0 + (q.r1 - q.r0) * f + 0.15) return true;
      }
      for (const j of juncHash.get(hkey(Math.floor(x / SEG_CELL), Math.floor(z / SEG_CELL))) || []) if (Math.abs(juncY(j, x, z) - y) < 2) return true; // dışarıdaysa NaN
      return false;
    };
    const free = (x, z, r = 0.6) => !hitsBuilding(x, z, -99) && !hitsBuilding(x + r, z, -99) && !hitsBuilding(x - r, z, -99) && !hitsBuilding(x, z + r, -99) && !hitsBuilding(x, z - r, -99);

    // noktayı kapsayan tek şey aynı caddenin devamı mı (hafif kırıklıkta komşu parça)?
    const sameWay = (s, x, z, y) => {
      const arr = segHash.get(hkey(Math.floor(x / SEG_CELL), Math.floor(z / SEG_CELL))) || [];
      return !arr.some((q) => {
        if (q === s || q.k > 3 || q.w < 4) return false;
        const t = (x - q.ax) * q.dx + (z - q.az) * q.dz;
        if (t < 0 || t > q.len) return false;
        const ex = x - q.ax - q.dx * t, ez = z - q.az - q.dz * t;
        if (ex * ex + ez * ez > (q.hw + 0.3) ** 2 || Math.abs(q.ay + ((q.by - q.ay) * t) / q.len - y) > 2) return false;
        return Math.abs(q.dx * s.dx + q.dz * s.dz) < 0.94 || (q.a !== s.a && q.a !== s.b && q.b !== s.a && q.b !== s.b);
      });
    };
    const park = (cx, cy, cz, h, t) => {
      const type = pickType(t);
      const kind = /duster|togg|doblo|ranger|transit|qashqai|captur|tucson|range|vito|siyahtaksi|polissuv|ambulans/.test(type) ? 'suv' : /leon|clio|octavia|golf|focus|i20/.test(type) ? 'hatch' : 'sedan';
      const key = `${cx.toFixed(0)}_${cz.toFixed(0)}`;
      if (takenParked.has(key)) return;
      const cols = CATALOG[type].colors, color = cols[Math.floor(sRand(cz, cx) * cols.length) % cols.length];
      const rec = { x: cx, y: cy, z: cz, h, type, color, kind, key, idx: parked[kind].length, tile: d, near: false, gone: false };
      parked[kind].push([cx, cy, cz, h, 1, 1, color]);
      d.parked.push(rec);
      const ux = Math.sin(h) * 2.2, uz = Math.cos(h) * 2.2, vx = Math.cos(h) * 0.95, vz = -Math.sin(h) * 0.95;
      const poly = addPoly(d, new Float32Array([cx - ux - vx, cz - uz - vz, cx + ux - vx, cz + uz - vz, cx + ux + vx, cz + uz + vz, cx - ux + vx, cz - uz + vz]), cy + 1.4);
      poly.prop = true;
      rec.poly = poly;
    };
    let cnt = 0;
    stage = 'donati-yol';
    for (const s of d.segs) {
      if ((++cnt & 31) === 0 && over()) yield;
      if (s.k > 4 || s.len < 3 || s.j || s.hid) continue;
      const mx = (s.ax + s.bx) / 2, mz = (s.az + s.bz) / 2, my = (s.ay + s.by) / 2;
      const rr = sRand(mx, mz);
      const prefer = rr > 0.5 ? 1 : -1;
      for (const sg of [prefer, -prefer]) {
        const bit = sg > 0 ? 1 : 2;
        if (!(s.f & bit)) continue;
        const walk = s.k >= 1 && s.k <= 2;
        const y = walk ? my + SIDEWALK_H : my;
        const lx = s.dz * sg, lz = -s.dx * sg, eh = sg > 0 ? (s.l0 + s.l1) / 2 : (s.r0 + s.r1) / 2; // bu yandaki kenar
        const px = mx + lx * (eh + (walk ? 0.42 : 0.55)), pz = mz + lz * (eh + (walk ? 0.42 : 0.55));
        if (sg === prefer && place(px, pz, s.k <= 1 ? 30 : 26) && free(px, pz, 0.3)) lamps.push([px, y, pz, Math.atan2(-lx, -lz)]);
        else if (walk && !s.br && s.k >= 1 && s.w >= 8 && place(px, pz, 15) && sRand(mz, mx) > 0.45 && free(px + lx * 0.8, pz + lz * 0.8, 1.6)) trees.push([px + lx * 0.5, y - 0.1, pz + lz * 0.5, rr * 6.28, 0.62 + sRand(px, pz) * 0.35]);
        // park etmiş araçlar
        if (s.k === 2 && !s.br && s.len > 6.5 && s.f & 4 && !(s.f & 8) && s.w >= (s.ow ? 5.6 : 8) && sg === prefer && sRand(mx * 1.3, mz * 0.7) > 0.5) {
          if ([-3, -1.5, 0, 1.5, 3].some((e) => [0.2, 1.8].some((q) => onCarriageway(mx + s.dx * e + lx * (eh - q), mz + s.dz * e + lz * (eh - q), my, s, -0.3) && !sameWay(s, mx + s.dx * e + lx * (eh - q), mz + s.dz * e + lz * (eh - q), my)))) continue;
          const o = eh - 0.8; // kaldırıma yaslı; şerit payı entities.js laneOffset ile aynı (1.7 m)
          park(mx + lx * o, my + 0.02, mz + lz * o, Math.atan2(s.dx, s.dz) + (s.ow ? 0 : sg > 0 ? Math.PI : 0), sRand(mz * 3.1, mx));
        }
      }
      if (s.k === 4 && rr > 0.86 && place(mx, mz, 60)) {
        const sg = rr > 0.93 ? 1 : -1;
        const px = mx + s.dz * sg * (s.hw - 0.8), pz = mz - s.dx * sg * (s.hw - 0.8);
        simits.push([px, my, pz, Math.atan2(s.dx, s.dz) + Math.PI / 2]);
      }
    }
    // yeşil alan ağaçları
    stage = 'donati-agac';
    for (let j = 0; j < CELLS; j += 2) {
      if (over()) yield;
      for (let i = 0; i < CELLS; i += 2) {
        const cls = d.g.charCodeAt(j * N + i) - 48;
        const cnt2 = cls === 2 ? 1.15 : cls === 3 ? 0.9 : cls === 1 ? 0.42 : cls === 7 ? 0.1 : cls === 0 ? 0.13 : 0;
        if (!cnt2) continue;
        for (let q = 0; q < 2; q++) {
          const a = sRand(i * 1.85 + d.tx * 11 + q * 5, j * 0.95 + d.tz * 7), b = sRand(j * 1.15 + d.tz * 3 + q, i * 2.05 + d.tx * 13);
          if (sRand(a * 91, b * 57 + q) > cnt2 / (1 + q * 0.6)) continue;
          if (q === 1 && cnt2 < 1) continue;
          const x = d.ox + (i + a * 2) * CELL, z = d.oz + (j + b * 2) * CELL;
          const y = localH(d, x, z);
          if (y < 1.2 || inClear(x, z) || (d.cut && d.cut.test(x, z, y))) continue;
          if (nearestRoadDist(x, z, 4) < 2.4 || !free(x, z, 2)) continue;
          const e = [x, y - 0.15, z, a * 6.28, (cls === 2 ? 1.05 : 0.8) + b * 0.6];
          if (cls === 3 && a < 0.75) { e[4] = 0.8 + b * 0.5; cyp.push(e); } else if (cls === 2 && b < 0.35) pines.push(e); else if (cls === 1 && b < 0.14) pines.push(e); else trees.push(e);
        }
      }
    }
    stage = 'donati-meydan';
    const sq = yield* fillOpenAreas(d, TILE, { over, classAt, localH, free, nearestRoadDist, inClear, place, sRand, addPoly, trees, lamps, park });
    stage = 'donati-sokak';
    // ---- trafik ışığı (v2): yalnız programı olan kavşağın giriş kollarında. Lamba ile araç aynı kaydı (sigs) ve aynı saati (signalClock) okur ----
    const nearAny = (list, x, z, r) => list.some((q) => (q[0] - x) ** 2 + (q[2] - z) ** 2 < r * r);
    const sigNear = [];
    d.sigArm = 0; d.sigMiss = [];
    if (NET_V2 && sigs.size) for (let i = 0; i < d.segs.length; i++) {
      if ((++cnt & 63) === 0 && over()) yield;
      const s = d.segs[i];
      for (const end of [1, -1]) {
        if (!signalEntry(s, end)) continue;
        const q = (end > 0 ? s.b : s.a).nb.find((o) => o !== s && o.j && sigs.has(o.j));
        if (!q) continue;
        const sg = sigs.get(q.j), sh = signalShift(sg[0], signalAxis(sg, s.dx, s.dz));
        d.sigArm++;
        // ağızdan geriye doğru t metredeki yol parçası ve o noktada (yan, kaldırım yüksekliği) direk yeri
        const at = (t, right) => {
          let p = s, j = i, l = t;
          while (l > p.len && d.segs[j - end] && d.segs[j - end].rd === s.rd && !d.segs[j - end].j) { l -= p.len; j -= end; p = d.segs[j]; }
          l = Math.min(l, p.len - 0.05);
          const u = end > 0 ? p.len - l : l, f = u / p.len, sd = right ? -end : end, lx = p.dz * sd, lz = -p.dx * sd; // sd 1: a→b yönünün solu
          const walk = p.f & (sd > 0 ? 1 : 2), eh = sd > 0 ? p.l0 + (p.l1 - p.l0) * f : p.r0 + (p.r1 - p.r0) * f, o = eh + (walk ? 0.35 : 0.5);
          return [p.ax + p.dx * u + lx * o, p.ay + (p.by - p.ay) * f + (walk ? SIDEWALK_H : 0), p.az + p.dz * u + lz * o, Math.atan2(-p.dx * end, -p.dz * end), p];
        };
        let best = null;
        for (const right of [true, false]) for (const t of [4.9, 3.6, 6.4, 2.2, 8.5, 0.9, 11]) {
          if (best) break;
          const c = at(t, right);
          if (free(c[0], c[2], 0.3) && !nearAny(lamps, c[0], c[2], 1.2) && !nearAny(sigNear, c[0], c[2], 0.7) && !onRoad(c[0], c[1], c[2])) best = [...c.slice(0, 4), right];
        }
        if (!best) { d.sigMiss.push([+s.bx.toFixed(1), +s.bz.toFixed(1), s.k]); continue; }
        sigNear.push(best);
        const big = best[4] && s.w >= 9 ? 'sigL' : 'sigS';
        for (const k of [big, big + '_R', big + '_A', big + '_G']) (sq[k] ||= []).push([best[0], best[1], best[2], best[3], 1, 1, sh]);
      }
    }
    // ---- sokak eşyası: kavşak dubaları, trafik ışığı, otobüs durağı, çöp kutusu (kaldırımlı caddeler) ----
    {
      const add2 = (k, e) => (sq[k] ||= []).push(e);
      for (const s of d.segs) {
        if ((++cnt & 31) === 0 && over()) yield;
        if (s.k < 1 || s.k > 2 || s.br || s.len < 3 || s.f & 8 || s.hid) continue;
        const juncA = s.a.nb.some((q) => q !== s && q.f & 8), juncB = s.b.nb.some((q) => q !== s && q.f & 8);
        for (const [bit, sg] of [[1, 1], [2, -1]]) {
          if (!(s.f & bit)) continue;
          const lx = s.dz * sg, lz = -s.dx * sg, eh = sg > 0 ? (s.l0 + s.l1) / 2 : (s.r0 + s.r1) / 2;
          const P = (t, o) => [s.ax + s.dx * t + lx * o, s.ay + ((s.by - s.ay) * t) / s.len + SIDEWALK_H, s.az + s.dz * t + lz * o];
          // dubalar: kavşağa bakan uçta, bordürden 0,3 m içeride, 1,5 m arayla (ana caddede ve geniş sokakta)
          if (s.k === 1 || s.w >= 7) for (const [jn, fromB] of [[juncA, false], [juncB, true]]) {
            if (!jn) continue;
            for (let m = 1.4; m < Math.min(s.len - 0.3, 9.5); m += 1.5) {
              const p = P(fromB ? s.len - m : m, eh + 0.3);
              if (free(p[0], p[2], 0.15) && !nearAny(lamps, p[0], p[2], 0.6)) add2('bollard', [p[0], p[1], p[2], 0, 1]);
            }
          }
          // trafik ışığı (eski ağ, yalnız görüntü): giriş yönünün sağındaki kaldırımda, dur çizgisinin hemen gerisinde
          if (!NET_V2 && s.k === 1 && s.f & 4 && s.w >= 5.6 && s.len > 5.5) {
            const inB = juncB && sg < 0, inA = juncA && sg > 0 && !s.ow;
            if (inB || inA) {
              const p = P(inB ? Math.max(0.5, s.len - 4.9) : Math.min(s.len - 0.5, 4.9), eh + 0.35);
              const h = inB ? Math.atan2(-s.dx, -s.dz) : Math.atan2(s.dx, s.dz), big = s.w >= 9 ? 'sigL' : 'sigS';
              if (free(p[0], p[2], 0.3) && !nearAny(lamps, p[0], p[2], 1.2)) for (const k of [big, big + '_R', big + '_A', big + '_G']) add2(k, [p[0], p[1], p[2], h, 1, 1, (sRand(Math.floor(p[0] / 40), Math.floor(p[2] / 40)) + (Math.abs(s.dz) < 0.7071 ? 0.5 : 0)) % 1]);
            }
          }
          // otobüs durağı: ana caddede ~300 m'de bir, kavşaktan uzakta, arkası binalara
          if (s.k === 1 && s.len >= 7 && !juncA && !juncB) {
            const p = P(s.len / 2, eh + 0.95);
            if (place(p[0], p[2], 300) && free(p[0], p[2], 2.0) && !nearAny(trees, p[0], p[2], 2.4) && !nearAny(lamps, p[0], p[2], 2.2)) {
              const h = Math.atan2(-lx, -lz);
              add2('busStop', [p[0], p[1], p[2], h, 1]);
              const ux = Math.cos(h) * 1.95, uz = -Math.sin(h) * 1.95, vx = Math.sin(h) * 0.8, vz = Math.cos(h) * 0.8;
              addPoly(d, new Float32Array([p[0] - ux - vx, p[2] - uz - vz, p[0] + ux - vx, p[2] + uz - vz, p[0] + ux + vx, p[2] + uz + vz, p[0] - ux + vx, p[2] - uz + vz]), p[1] + 2.5).prop = true;
            }
          }
          // çöp kutusu
          if (s.len > 4) {
            const p = P(s.len * (0.3 + 0.4 * sRand(s.ax, s.az)), eh + 0.45);
            if (place(p[0], p[2], s.k === 1 ? 45 : 70) && free(p[0], p[2], 0.4) && !nearAny(lamps, p[0], p[2], 1) && !nearAny(trees, p[0], p[2], 1)) add2('bin', [p[0], p[1], p[2], sRand(p[2], p[0]) * 6.28, 1]);
          }
        }
      }
    }
    if (over()) yield;
    stage = 'donati-lamba';
    const g = new THREE.Group();
    const add = (m) => m && g.add(m);
    const green = (h0, l0) => (c, e) => c.setHSL(h0 + (sRand(e[0], e[2]) - 0.5) * 0.05, 0.38, l0 + sRand(e[2], e[0]) * 0.1, THREE.SRGBColorSpace);
    if (lamps.length) {
      const poleM = instanced(propGeos.pole, poleMat, lamps, null, false);
      const headM = instanced(propGeos.lampHead, lampBulbMat, lamps, null, false);
      d.lampMeshes = [poleM, headM];
      add(poleM);
      add(headM);
      const pg = new THREE.BufferGeometry();
      pg.setAttribute('position', new THREE.Float32BufferAttribute(lamps.flatMap((l) => [l[0], l[1] + 6.3, l[2]]), 3));
      const pts = new THREE.Points(pg, haloMat);
      pts.userData.halo = true;
      pts.visible = lightState.halos && lightState.lamp > 0.08;
      add(pts);
    }
    // meydan/rıhtım klasik lambaları: zemini aydınlatır (lamba haritası) + her fenerde hale
    const sqL = d.sqLights || [];
    if (sqL.length) {
      const hp = [];
      for (const [x, y, z, h] of sqL) for (const s of [-0.7, 0.7]) hp.push(x + s * Math.cos(h), y + 3.95, z - s * Math.sin(h));
      const pg = new THREE.BufferGeometry();
      pg.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3));
      const pts = new THREE.Points(pg, haloMat);
      pts.userData.halo = true;
      pts.visible = lightState.halos && lightState.lamp > 0.08;
      add(pts);
    }
    d.lampPos = sqL.length ? lamps.concat(sqL) : lamps;
    lampVersion++;
    if (over()) yield;
    stage = 'donati-agacmesh';
    const hi = new THREE.Group(), lo = new THREE.Group();
    const byKind = { plane: [], oak: [], ash: [], pine: pines, cypress: cyp };
    for (const e of trees) { const q = sRand(e[0] * 0.7, e[2] * 1.3); byKind[q < 0.5 ? 'plane' : q < 0.78 ? 'oak' : 'ash'].push(e); }
    const leafCol = (c, e) => c.setHSL(0.22 + sRand(e[0], e[2]) * 0.08, 0.12, 0.8 + sRand(e[2], e[0]) * 0.18, THREE.SRGBColorSpace);
    for (const [k, list] of Object.entries(byKind)) if (list.length) {
      const K = treeKit.kinds[k];
      for (const [grp, G2] of [[hi, K.hi], [lo, K.lo]]) {
        sharedGeos.add(G2.bark); sharedGeos.add(G2.leaf);
        grp.add(instanced(G2.bark, treeKit.barkMat, list, null, true), instanced(G2.leaf, K.mat, list, leafCol, true));
      }
    }
    for (const q of [hi, lo]) for (const o of q.children) { o.matrixAutoUpdate = false; o.updateMatrix(); }
    d.treeHi = hi; d.treeLo = lo;
    g.add(hi, lo);
    for (const q of simits) { (sq.simit ||= []).push([q[0], q[1], q[2], q[3], 1]); d.seats.push([q[0] - Math.sin(q[3]) * 0.75, q[1], q[2] - Math.cos(q[3]) * 0.75, q[3], 1, 0.02 + sRand(q[0], q[2]) * 0.4]); }
    if (over()) yield;
    stage = 'donati-meydanmesh';
    const sqg = new THREE.Group();
    for (const [k, list] of Object.entries(sq)) { const glass = k === 'lampOldGlass', lens = sigLens[k.slice(-1)] && k.startsWith('sig') && k.includes('_') ? sigLens[k.slice(-1)] : null; const m = instanced(sqKit.geo[k], glass ? lampBulbMat : lens || sqKit.mat, list, lens ? sigShiftOf : null, !glass && !lens); m.name = "sq:" + k; sqg.add(m); }
    for (const o of sqg.children) { o.matrixAutoUpdate = false; o.updateMatrix(); }
    d.sqProps = sqg;
    g.add(sqg);
    // balkonlar
    if (over()) yield;
    stage = 'donati-balkon';
    if (d.balc && d.balc.length) {
      const list = [];
      let bc = 0;
      for (const [bx, bz, nx, nz, bw, y0, fh, nf] of d.balc) {
        if ((++bc & 15) === 0 && over()) yield;
        if (hitsBuilding(bx + nx * 1.5, bz + nz * 1.5, -99, true) || nearestRoadDist(bx, bz, 18) > 15) continue;
        for (let f = 0; f < nf && list.length < 2400; f++) list.push([bx, y0 + f * fh, bz, Math.atan2(nx, nz), bw * 0.94]);
      }
      if (list.length) {
        // Karo 250 m'lik parçalara bölünür: ekran dışı parçalar çizilmez, gölgeyi yalnızca yakın parçalar düşürür
        // (tek parça hâlinde 3×3 karodaki ~20 bin balkonun tamamı gölge haritasına giriyordu)
        const cells = new Map();
        for (const e of list) {
          const ck = Math.floor((e[0] - d.ox) / BALC_CELL) * 64 + Math.floor((e[2] - d.oz) / BALC_CELL);
          (cells.get(ck) || cells.set(ck, []).get(ck)).push(e);
        }
        const M = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
        d.balcMeshes = [];
        for (const part of cells.values()) {
          const m = new THREE.InstancedMesh(balcGeo, balcMat, part.length);
          part.forEach((e, i) => m.setMatrixAt(i, M.compose(p.set(e[0], e[1], e[2]), q.setFromAxisAngle(up, e[3]), s.set(e[4], 1, 1))));
          m.castShadow = false; m.receiveShadow = true;
          m.computeBoundingSphere();
          d.balcMeshes.push(m);
          add(m);
        }
      }
      d.balc = null;
    }
    d.parkMesh = {};
    for (const k of Object.keys(parked)) if (parked[k].length) {
      const p = instanced(veh[k].paint, carPaintMat, parked[k], (c, e) => c.setHex(e[6]), false), q = instanced(veh[k].detail, carDetailMat, parked[k], null, false);
      d.parkMesh[k] = [p, q];
      add(p); add(q);
    }
    // iskelelere bağlı tekneler
    if (over()) yield;
    stage = 'donati-tekne';
    if (boatModels.length && d.pi) {
      const by = boatModels.map(() => []);
      for (const pr of d.pi) {
        const p = pr.p;
        for (let i = 2; i < p.length; i += 2) {
          const ax = d.ox + p[i - 2] / 10, az = d.oz + p[i - 1] / 10, bx = d.ox + p[i] / 10, bz = d.oz + p[i + 1] / 10, L = Math.hypot(bx - ax, bz - az);
          if (L < 14) continue;
          const ux = (bx - ax) / L, uz = (bz - az) / L;
          for (let t = 7; t < L - 5; t += 8.5) for (const sg of pr.c ? [1] : [1, -1]) {
            const r = sRand(ax + t, bz - sg);
            if (r < 0.35) continue;
            const m = Math.floor(sRand(bz + t, ax) * boatModels.length) % boatModels.length, B = boatModels[m], o = (pr.c ? 0 : pr.w / 2) + B.L / 2 + 0.8;
            for (const side2 of pr.c ? [1, -1] : [sg]) {
              const x = ax + ux * t - uz * o * side2, z = az + uz * t + ux * o * side2;
              if (localH(d, x, z) > -0.5 || localH(d, x - uz * 5 * side2, z + ux * 5 * side2) > -0.5) continue;
              if (!place(x, z, 7)) continue;
              by[m].push([x, 0.05, z, Math.atan2(-uz * side2, ux * side2)]);
              break;
            }
          }
        }
      }
      by.forEach((list, m) => { if (list.length) { sharedGeos.add(boatModels[m].geo); add(instanced(boatModels[m].geo, boatModels[m].mat, list, null, true)); } });
    }
    return g;
  }

  // Simge yapı zemini: `pad` tanımlı yapıların ayak izinde arazi o kota düzlenir, 14 m'de yumuşakça eski haline döner.
  // Kaba yükseklik verisi (≈10 m hücre) eğimli olduğunda yapının bir yanı gömülüp öbür yanı havada kalmasın diye.
  function flattenPads(d) {
    const PADM = 14;
    for (const lm of LANDMARKS) {
      if (lm.pad == null) continue;
      const [u0, u1, v0, v1] = lm.clear;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const rx = d.ox + i * CELL - lm.x, rz = d.oz + j * CELL - lm.z;
        if (Math.abs(rx) > 90 || Math.abs(rz) > 90) continue;
        const u = rx * lm.dir[0] + rz * lm.dir[1], v = rx * lm.vdir[0] + rz * lm.vdir[1];
        const dist = Math.hypot(Math.max(u0 - u, 0, u - u1), Math.max(v0 - v, 0, v - v1));
        const k = j * N + i;
        if (dist >= PADM || d.h[k] <= 0) continue; // deniz hücrelerine dokunma
        const t = dist / PADM;
        d.h[k] = lm.pad + (d.h[k] - lm.pad) * t * t * (3 - 2 * t);
      }
    }
  }

  // Arazi ızgarası 10,4 m; rampa aralarında ve yamaçta üçgenler yolun/kaldırımın üstüne taşabiliyor.
  // Yol (ve kaldırım) üzerinde örnek noktalar alınır; arazi yolun 12 cm altına inene kadar o üçgenin köşeleri alçaltılır.
  // Karo kenarındaki köşelere dokunulmaz (komşu karoyla dikiş açılmasın); 2,5 m'den derin taşma tünel/alt geçit sayılır.
  function* conformTerrain(d) {
    const h = d.h;
    let rc = 0;
    for (let pass = 0; pass < 2; pass++) for (const r of d.roads) {
      if ((++rc & 7) === 0 && over()) yield;
      if (r.br || r.tn || r.k > 4) continue;
      const { P, f } = r, n = P.length / 3, hw = r.w / 2;
      for (let i = 0; i < n - 1; i++) {
        if (r.dep && (r.dep[i] > 0.05 || r.dep[i + 1] > 0.05)) continue; // rampa yarması: arazi kesilmez, duvar örer
        const ax = P[i * 3], ay = P[i * 3 + 1], az = P[i * 3 + 2], bx = P[i * 3 + 3], by = P[i * 3 + 4], bz = P[i * 3 + 5];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.05) continue;
        const lx = (bz - az) / len, lz = -(bx - ax) / len;
        const lifted = r.lift && (r.lift[i] > 0.3 || r.lift[i + 1] > 0.3);
        const sw = r.k >= 1 && r.k <= 2;
        const eL = (r.hl ? Math.max(0, r.hl[i], r.hl[i + 1]) : hw) + (sw && f[i] & 1 ? SIDEWALK_W : 0.3), eR = (r.hr ? Math.max(0, r.hr[i], r.hr[i + 1]) : hw) + (sw && f[i] & 2 ? SIDEWALK_W : 0.3);
        const steps = Math.max(1, Math.ceil(len / 2.5)), oc = Math.max(2, Math.ceil((eL + eR) / 1.6));
        for (let q = 0; q <= steps; q++) {
          const t = q / steps, cx = ax + (bx - ax) * t, cy = ay + (by - ay) * t, cz = az + (bz - az) * t;
          for (let w = 0; w <= oc; w++) {
            const o = -eR + ((eL + eR) * w) / oc, x = cx + lx * o, z = cz + lz * o;
            const u = (x - d.ox) / CELL, v = (z - d.oz) / CELL;
            if (u < 0 || v < 0 || u >= CELLS || v >= CELLS) continue;
            const e = triH(h, u, v) - (cy - 0.12);
            if (lifted && e < -0.3 && e > -8) { // tabliyeye yükseltilen yaklaşım yolu: altına dolgu
              const i0 = u | 0, j0 = v | 0, k = j0 * N + i0, fu = u - i0, fv = v - j0;
              for (const kk of fu + fv <= 1 ? [k, k + 1, k + N] : [k + N + 1, k + 1, k + N]) {
                const ii = kk % N, jj = (kk / N) | 0;
                if (ii === 0 || jj === 0 || ii === N - 1 || jj === N - 1 || h[kk] <= 0) continue;
                h[kk] = Math.max(h[kk], cy - 0.35);
              }
              continue;
            }
            if (e <= 0 || e > 2.5) continue;
            const i0 = u | 0, j0 = v | 0, k = j0 * N + i0, fu = u - i0, fv = v - j0;
            for (const kk of fu + fv <= 1 ? [k, k + 1, k + N] : [k + N + 1, k + 1, k + N]) {
              const ii = kk % N, jj = (kk / N) | 0;
              if (ii === 0 || jj === 0 || ii === N - 1 || jj === N - 1 || h[kk] <= 0) continue;
              h[kk] = Math.max(h[kk] - e, Math.min(h[kk], cy - 0.6));
            }
          }
        }
      }
    }
    // v2 kavşak poligonları: köşe yuvarlamaları yolların şeridinin dışına taşar. Yüzey kotu bir kez örneklenir (S: u, v, kot), iki geçiş de onu kullanır.
    const S = [], E4 = [[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]];
    for (const J of d.junc) {
      if ((++rc & 7) === 0 && over()) yield;
      if ((juncSegs.get(J.id) || []).some((s) => s.br || s.tn)) continue;
      for (let x = J.x0; x <= J.x1 + 1.5; x += 1.5) for (let z = J.z0; z <= J.z1 + 1.5; z += 1.5) {
        const u = (x - d.ox) / CELL, v = (z - d.oz) / CELL;
        if (u < 0 || v < 0 || u >= CELLS || v >= CELLS) continue;
        let cy = juncY(J, x, z);
        for (let q = 0; q < 4 && cy !== cy; q++) cy = juncY(J, x + E4[q][0], z + E4[q][1]);
        if (cy === cy) S.push(u, v, cy);
      }
    }
    for (let pass = 0; pass < 2; pass++) for (let q = 0; q < S.length; q += 3) {
      const u = S[q], v = S[q + 1], cy = S[q + 2], e = triH(h, u, v) - (cy - 0.12);
      if (e <= 0 || e > 2.5) continue;
      const i0 = u | 0, j0 = v | 0, k = j0 * N + i0, fu = u - i0, fv = v - j0;
      for (const kk of fu + fv <= 1 ? [k, k + 1, k + N] : [k + N + 1, k + 1, k + N]) {
        const ii = kk % N, jj = (kk / N) | 0;
        if (ii === 0 || jj === 0 || ii === N - 1 || jj === N - 1 || h[kk] <= 0) continue;
        h[kk] = Math.max(h[kk] - e, Math.min(h[kk], cy - 0.6));
      }
    }
  }

  // ---------- Karo yaşam döngüsü ----------
  function* tileBuilder(d) {
    d.key = `${d.tx}_${d.tz}`;
    d.ox = d.tx * TILE; d.oz = d.tz * TILE;
    {
      const bin = atob(d.h), u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      d.h = Float32Array.from(new Int16Array(u.buffer), (v) => v / 20);
      let g = '';
      for (const m of d.g.matchAll(/(\d+)([a-j])/g)) g += String(m[2].charCodeAt(0) - 97).repeat(+m[1]);
      d.g = g;
    }
    flattenPads(d);
    d.strB = new Buf(false); d.sideB = new Buf();
    d.sideB.extra('r'); // kaldırım: (yol boyunca m, bordürden uzaklık m, 1, yol sınıfı); diğer yüzeyler 0
    d.segs = []; d.cells = []; d.pcells = []; d.decks = []; d.trams = []; d.tbar = []; d.bl = []; d.roads = []; d.junc = []; d.jcells = [];
    const group = new THREE.Group();
    group.matrixAutoUpdate = false;
    d.group = group;
    loaded.set(d.key, d);
    const add = (list) => list.forEach((m) => { if (m) { m.matrixAutoUpdate = false; m.updateMatrix(); group.add(m); guard(m); } });
    stage = 'yol-hazirlik';
    prepareRoads(d);
    yield;
    stage = 'arazi-uyum';
    yield* conformTerrain(d);
    d.cut = cutTester(d);
    yield;
    stage = 'arazi';
    add(buildTerrain(d) || []);
    scene.add(group);
    yield;
    stage = 'yollar';
    add(yield* buildRoads(d));
    yield;
    stage = 'raylar';
    add(buildRails(d));
    yield;
    stage = 'kiyi';
    add(buildShore(d));
    yield;
    stage = 'binalar';
    const bm = [];
    yield* buildBuildings(d, bm);
    add(bm);
    yield;
    stage = 'tunel';
    add(yield* buildPortals(d));
    add(yield* buildTubes(d));
    yield;
    stage = 'cami-simge';
    if (d.m) {
      const cm = new Map((d.net?.M || []).map((q) => [q[0], q])), { mesh, feet } = buildMosques(cm.size ? d.m.map((r, i) => { const q = cm.get(i); return q ? [q[1], q[2], r[2], r[3], q[3], q[4], ...r.slice(6)] : r; }) : d.m, d.ox, d.oz, inClear);
      add([mesh]);
      for (const f of feet) addPoly(d, new Float32Array(f.p), f.top);
    }
    for (const lm of LANDMARKS) {
      if (lm.alwaysMount || Math.floor(lm.x / TILE) !== d.tx || Math.floor(lm.z / TILE) !== d.tz) continue;
      if (over()) yield;
      stage = 'simge:' + (lm.name || lm.id || '?');
      let base = 1e9;
      const bo = lm.baseR || 26;
      for (const [ox, oz] of [[0, 0], [bo, 0], [-bo, 0], [0, bo], [0, -bo]]) base = Math.min(base, localH(d, lm.x + ox, lm.z + oz));
      const by = lm.pad ?? Math.max(0.2, base);
      const g = makeLandmark(lm, by);
      group.add(g);
      guard(g);
      for (const f of footPolys(lm, by)) addPoly(d, new Float32Array(f.p), f.top);
    }
    yield;
    stage = 'donati';
    d.props = yield* buildProps(d);
    d.props.matrixAutoUpdate = false;
    for (const o of d.props.children) { o.matrixAutoUpdate = false; o.updateMatrix(); }
    group.add(d.props);
    guard(d.props);
    d.b = d.r = d.j = d.net = d.rl = d.cl = d.wl = d.wa = d.pi = null; // ham veriyi bırak
    releaseArrays(group);
    if (far) far.setTileLoaded(d.tx, d.tz, true);
    d.done = true;
    applyLOD(d);
  }

  // Karo geometrisi yüklendikten sonra işlemcide okunmaz: kopyası ekran kartına gider gitmez bırakılır (kesişim küresi önceden hesaplanır).
  // Bağlam kaybında üç boyutlu kütüphane kopyadan yeniden yükleyemez; o durumda karolar baştan kurulur (contextRestored).
  function sphereOf(p) { // BufferGeometry.computeBoundingSphere ile aynı sonuç (kutu ortası + en uzak köşe), dizi üstünde doğrudan
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, r = 0;
    for (let i = 0; i < p.length; i += 3) { const x = p[i], y = p[i + 1], z = p[i + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
    for (let i = 0; i < p.length; i += 3) { const a = p[i] - cx, b = p[i + 1] - cy, c = p[i + 2] - cz, q = a * a + b * b + c * c; if (q > r) r = q; }
    return new THREE.Sphere(new THREE.Vector3(cx, cy, cz), Math.sqrt(r));
  }
  function dropArray() { this.array = new this.array.constructor(0); }
  function releaseArrays(group) {
    if (KEEP_ARRAYS) return;
    group.traverse((o) => {
      const g = o.geometry;
      if (!g || sharedGeos.has(g) || o.userData.shared || o.isInstancedMesh || g.userData.freed) return;
      g.userData.freed = true;
      if (!g.boundingSphere && g.attributes.position) g.boundingSphere = sphereOf(g.attributes.position.array);
      for (const k in g.attributes) if (g.attributes[k].isBufferAttribute) g.attributes[k].onUpload(dropArray);
      if (g.index) g.index.onUpload(dropArray);
    });
  }
  function contextRestored() { for (const k of [...loaded.keys()]) if (loaded.get(k).done) removeTile(k); }

  // Henüz derlenmemiş malzemeli nesne ilk çizildiği karede gölgelendirici derlemesiyle takılma yapıyordu.
  // Böyle nesneler derleme bitene kadar çizilmez (katman 1; ana ve gölge geçişleri yalnız katman 0'ı çizer),
  // arka planda derlenir (KHR_parallel_shader_compile) ve hazır olunca katman 0'a döner. Görünürlüğe (LOD) dokunulmaz.
  function guard(obj) {
    if (!warmR || !asyncWarm) return;
    obj.traverse((o) => {
      if (!o.material || o.layers.mask !== 1) return;
      let need = false;
      for (const m of [].concat(o.material)) if (!warmR.properties.get(m).currentProgram) { need = true; break; }
      if (!need) return;
      o.layers.set(1);
      let p;
      try { p = warmR.compileAsync(o, warmCam, scene); } catch { p = Promise.resolve(); }
      p.catch(() => {}).then(() => o.layers.set(0));
    });
  }

  let lodC = [0, 0];
  function applyLOD(d, force = true) {
    const cfg = Q_WORLD[quality];
    const dd = Math.max(Math.abs(d.tx - lodC[0]), Math.abs(d.tz - lodC[1]));
    if (!force && d.lodDd === dd) return; // uzaklık sınıfı değişmediyse dokunma (karo sınırı geçişinde tarama hafiflesin)
    d.lodDd = dd;
    if (d.props) d.props.visible = dd <= 2;
    if (d.lampMeshes) for (const m of d.lampMeshes) m.visible = dd <= cfg.lampDd;
    if (d.lineMesh) d.lineMesh.visible = dd <= 1;
    if (d.treeHi) { d.treeHi.visible = dd <= 0; d.treeLo.visible = dd > 0; }
    if (d.sqProps) d.sqProps.visible = dd <= cfg.sqDd;
    if (d.roofDet) d.roofDet.visible = dd <= cfg.roofDd;
    if (dd > 1 || !cfg.facR) dropFacadeCells(d);
    if (d.balcMeshes) for (const m of d.balcMeshes) m.visible = dd <= 1;
    const sh = dd <= 1;
    d.group.traverse((o) => { if (o.userData.cast) o.castShadow = sh; });
  }

  function dropFrom(hash, keys, tile) {
    for (const k of new Set(keys)) {
      const a = hash.get(k);
      if (!a) continue;
      const f = a.filter((e) => e.tile !== tile);
      if (f.length) hash.set(k, f); else hash.delete(k);
    }
  }
  function removeTile(key) {
    const t = loaded.get(key);
    if (!t) return;
    dropFacadeCells(t);
    scene.remove(t.group);
    t.group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      if (o.geometry && !sharedGeos.has(o.geometry) && !o.userData.shared) o.geometry.dispose();
    });
    dropFrom(segHash, t.cells, t);
    dropFrom(polyHash, t.pcells, t);
    dropFrom(juncHash, t.jcells, t);
    for (const j of t.junc) if (juncs.get(j.id) === j) juncs.delete(j.id);
    for (const id of new Set(t.segs.map((s) => s.j))) if (id) { const a = (juncSegs.get(id) || []).filter((s) => s.tile !== t); if (a.length) juncSegs.set(id, a); else juncSegs.delete(id); }
    roadVer++;
    for (const s of t.segs) for (const n of [s.a, s.b]) {
      const i = n.nb.indexOf(s);
      if (i >= 0) n.nb.splice(i, 1);
      if (!n.nb.length) navNodes.delete(n.key);
    }
    if (far) far.setTileLoaded(t.tx, t.tz, false);
    loaded.delete(key);
  }

  async function fetchTile(key) {
    loading.add(key);
    try {
      const res = await fetch(`${TILE_BASE}${key}.json`);
      if (!res.ok) throw new Error(res.status);
      // v2 kaydı karoya ait değilse (karolar yeniden üretilmiş) ya da okunamazsa karo v1 ile kurulur
      const nr = netTiles.has(key) ? fetch(`${TILE_BASE}net/${key}.json`).then((q) => (q.ok ? q.json() : null)).catch(() => null) : null;
      const d = await res.json(), net = await nr;
      if (net && net.v === 2 && net.n === (d.r || []).length && net.h === roadsHash(d.r || [])) d.net = net;
      else if (nr) console.warn('Yol ağı v2 kaydı kullanılamadı, karo eski modelle kuruluyor:', key);
      queue.push(d);
    } catch (e) {
      console.warn('Karo yüklenemedi:', key, e);
      loading.delete(key);
      failed.set(key, performance.now());
    }
  }

  function updateTiles(x, z, budgetMs = 5) {
    const ctx = Math.floor(x / TILE), ctz = Math.floor(z / TILE);
    const l0 = performance.now();
    if (ctx !== lodC[0] || ctz !== lodC[1]) {
      lodC = [ctx, ctz];
      for (const t of loaded.values()) if (t.done) applyLOD(t, false);
      const lm = performance.now() - l0;
      if (lm > 3 && stepLog.length < 2000) stepLog.push(['lod-tarama', +lm.toFixed(1)]);
    }
    // yakından uzağa iste
    if (loading.size < 8) {
      const want = [];
      for (let dx = -LOAD_R; dx <= LOAD_R; dx++) for (let dz = -LOAD_R; dz <= LOAD_R; dz++) {
        const k = `${ctx + dx}_${ctz + dz}`;
        if (available.has(k) && !loaded.has(k) && !loading.has(k) && !(performance.now() - (failed.get(k) ?? -1e9) < 4000)) want.push([dx * dx + dz * dz, k]);
      }
      want.sort((a, b) => a[0] - b[0]);
      for (const [, k] of want) { if (loading.size >= 8) break; fetchTile(k); }
    }
    const t0 = performance.now();
    sliceEnd = t0 + budgetMs;
    while (performance.now() - t0 < budgetMs) {
      // yakın cephe detayı: kurulacak karo yoksa ya da bekleyenler uzaksa önce o (oyuncunun gözünün önündeki eksik daha belirgin)
      if (!building && (facJob || facQueue.size) && (!queue.length || Math.min(...queue.map((q) => Math.max(Math.abs(q.tx - ctx), Math.abs(q.tz - ctz)))) > 1)) {
        if (!facJob) facJob = nextFacadeJob();
        if (facJob) {
          const s0 = performance.now();
          if (facJob.next().done) facJob = null;
          const sm = performance.now() - s0;
          if (sm > 6 && stepLog.length < 2000) stepLog.push(['cephe-detay', +sm.toFixed(1)]);
          continue;
        }
      }
      if (!building) {
        if (!queue.length) break;
        queue.sort((a, b) => (a.tx - ctx) ** 2 + (a.tz - ctz) ** 2 - (b.tx - ctx) ** 2 - (b.tz - ctz) ** 2);
        const d = queue.shift();
        loading.delete(`${d.tx}_${d.tz}`);
        if (loaded.has(`${d.tx}_${d.tz}`) || Math.abs(d.tx - ctx) > LOAD_R + 1 || Math.abs(d.tz - ctz) > LOAD_R + 1) continue;
        building = tileBuilder(d);
      }
      const s0 = performance.now(), st = stage;
      if (building.next().done) building = null;
      const sm = performance.now() - s0;
      if (sm > 6 && stepLog.length < 2000) stepLog.push([st === stage ? st : st + '>' + stage, +sm.toFixed(1)]);
    }
    // uzaklaşan karolar: karede en fazla bir tane; kare doluysa ertelenir ama en geç 15 karede bir (6'dan fazla birikmişse her kare) silinir
    // (toplu silme tek karede takılma yapıyordu; hiç silmemek de karoları biriktirir)
    let stale = null, nStale = 0;
    for (const t of loaded.values()) if (t.done && (Math.abs(t.tx - ctx) > LOAD_R + 1 || Math.abs(t.tz - ctz) > LOAD_R + 1)) { stale ||= t; nStale++; }
    if (!stale) removeWait = 0;
    else if (nStale > 6 || performance.now() - t0 < budgetMs * 0.5 || (!building && !queue.length) || ++removeWait > 15) {
      removeWait = 0;
      const r0 = performance.now();
      removeTile(stale.key);
      const rm = performance.now() - r0;
      if (rm > 3 && stepLog.length < 2000) stepLog.push(['karo-silme', +rm.toFixed(1)]);
    }
    updateDynamicLOD(x, z);
    if (far) far.update(x, z);
  }

  // ---------- Çim öbekleri (oyuncu çevresi) ----------
  let gx = 1e9, gz = 1e9, grassVer = -1;
  scene.add(treeKit.grass);
  function updateGrass(x, z, on) {
    const mesh = treeKit.grass;
    mesh.visible = on;
    if (!on || (Math.hypot(x - gx, z - gz) < 3.5 && grassVer === loaded.size)) return;
    gx = x; gz = z; grassVer = loaded.size;
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    const ST = 0.85, R = 27, ci = Math.round(x / ST), cj = Math.round(z / ST), n = Math.ceil(R / ST);
    let k = 0;
    for (let a = -n; a <= n && k < treeKit.GMAX; a++) for (let b = -n; b <= n && k < treeKit.GMAX; b++) {
      const i = ci + a, j = cj + b, r1 = sRand(i * 1.37, j * 2.11), r2 = sRand(j * 1.71, i * 0.93);
      const gxp = (i + r1 - 0.5) * ST, gzp = (j + r2 - 0.5) * ST;
      const dd = Math.hypot(gxp - x, gzp - z);
      if (dd > R || r1 * r2 > 1.15 - (dd / R) * 0.7) continue;
      const cls = classAt(gxp, gzp);
      if (!(cls === 1 || cls === 2 || cls === 3 || cls === 7 || (cls === 0 && themeAt(gxp, gzp) === 1))) continue;
      const y = terrainHeightAt(gxp, gzp);
      if (y === null || y < 1) continue;
      const tl = loaded.get(`${Math.floor(gxp / TILE)}_${Math.floor(gzp / TILE)}`);
      if (tl && tl.cut && tl.cut.test(gxp, gzp, y)) continue; // rampa yarması / tünel gövdesi
      if (roadProbe(gxp, gzp, y + 1.5, null) !== null || hitsBuilding(gxp, gzp, -99, true)) continue;
      const sc = (0.42 + r2 * 0.5) * (cls === 1 ? 0.62 : 1) * Math.min(1, (R - dd) / 6);
      mesh.setMatrixAt(k, M.compose(p.set(gxp, y, gzp), q.setFromAxisAngle(up, r1 * 6.28), s.set(sc, sc * (0.8 + r1 * 0.5), sc)));
      mesh.setColorAt(k, c.setHSL(0.2 + r2 * 0.07, 0.35, 0.5 + r1 * 0.25, THREE.SRGBColorSpace));
      k++;
    }
    mesh.count = k;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  // ---------- Sorgular ----------
  const probe = { y: 0, road: false, water: false, seg: null, walk: false, foreign: false };
  // İç (parçanın üstünde) adaylar, uç kapaklarından önce gelir: dik yolda kapak sahte basamak yaratmasın
  const cIn = { y: 0, s: null, w: false }, cCap = { y: 0, s: null, w: false }, cHigh = { y: 0, s: null, w: false };
  function offer(c, y, s, walk) {
    // önce araç yolu, sonra kaldırım ve yaya yolu (k ≥ 4); farklı kotlarda en yükseği. Yaya yolunun ucu araç kaplamasının içine
    // kendi kotuyla girebilir (15 Temmuz, 1106158076: 0,3 m yukarıda): aynı kottaysa araç yolu seçilir
    const lo = walk || s.k >= 4, cLo = c.s && (c.w || c.s.k >= 4);
    if (!c.s || y > c.y + 0.35 || (cLo && !lo && y > c.y - 0.35)) { c.y = y; c.s = s; c.w = walk; }
  }
  // prefer: aracın bir önceki adımda üstünde olduğu segment (yalnız oyuncu aracı verir). Üst üste binen iki yol
  // (ayrılan rampa, bitişik paralel yol) farklı kottaysa eski kural en yükseğini seçiyordu: araç kendi yolundan
  // komşu yola tırmanıyor ya da ona düşüyordu (tüp 9/10, Topkapı). Süreklilik: aynı segment ya da ona düğümden
  // bağlı bir segmentin şeridi içindeysek ve kotu araca yakınsa o seçilir; birden çoksa ekseni en yakın olan.
  const cPref = { y: 0, s: null, d: 0 };
  // Tercih adayları döngü sonunda seçilir: nokta bir yolun parçasının boyu içindeyken kaplamasının yanında kalıyorsa (gore'da daralan bağlantı),
  // aynı yolun uç kapakları o noktada tercih edilemez; yoksa araç biten kaplamanın uç kotunda asılı kalır.
  const prefC = [], latOut = new Set();
  let prefN = 0;
  // v2: aracın yolundan bağlantılarla 45 m içinde varılabilen parçalar. Bunların dışındaki, farklı kottaki yol "yabancı"dır:
  // başka aday varken seçilmez; tek adaysa foreign işaretlenir (main.js o kenarı bariyer sayar).
  const cFor = { y: 0, s: null, w: false };
  let rSeg = null, rVer = -1;
  const rSet = new Set(), REACH = 45;
  function reachOf(s) {
    if (rSeg === s && rVer === roadVer) return rSet;
    rSeg = s; rVer = roadVer; rSet.clear(); rSet.add(s);
    const D = new Map([[s.a, 0], [s.b, 0]]), Q = [s.a, s.b];
    for (let i = 0; i < Q.length; i++) {
      const n = Q[i], l = D.get(n);
      for (const e of n.nb) { rSet.add(e); const m = e.a === n ? e.b : e.a, q = l + e.len; if (q < REACH && !(D.get(m) <= q)) { D.set(m, q); Q.push(m); } }
    }
    return rSet;
  }
  // Oyuncu aracının yönü (main.js her adımda yazar): düz giderken yanından ayrılan yokuş yola, dönerken de geride kalan yola takılmasın
  const carDir = { x: 0, z: 0 };
  const EDGE_TOL = 0.1;
  function roadProbe(x, z, curY, out, prefer = null) {
    const arr = segHash.get(hkey(Math.floor(x / SEG_CELL), Math.floor(z / SEG_CELL)));
    cIn.s = cCap.s = cHigh.s = cPref.s = cFor.s = null; prefN = 0; latOut.clear();
    const pa = prefer && prefer.a, pb = prefer && prefer.b;
    const RS = prefer && prefer.rd.net ? reachOf(prefer) : null;
    if (arr) for (const s of arr) {
      if (s.j && juncs.has(s.j)) continue; // yüzeyi kavşak poligonu verir
      const t = (x - s.ax) * s.dx + (z - s.az) * s.dz;
      let tc = t < 0 ? 0 : t > s.len ? s.len : t, u = tc / s.len, over = Math.abs(t - tc);
      const ex = x - s.ax - s.dx * tc, ez = z - s.az - s.dz * tc;
      let dd = Math.sqrt(ex * ex + ez * ez);
      if (s.ma || s.mb) { // virajda parça dikdörtgen değil, iki gönye çizgisi arasındaki yamuktur: kot da o çizgiler arasında değişir
        const lat = (x - s.ax) * s.dz - (z - s.az) * s.dx, m0 = lat * s.ma, m1 = s.len + lat * s.mb, W = m1 - m0;
        if (W > 0.05) {
          if (t >= m0 && t <= m1) { u = (t - m0) / W; over = 0; dd = Math.abs(lat); } else { u = t < m0 ? 0 : 1; over = Math.max(over, t < m0 ? m0 - t : t - m1); }
        } else over = Math.max(over, 0.1); // dönemecin iç ucunda bu parçaya yer kalmıyor
      }
      let y = s.ay + (s.by - s.ay) * u, walk = false;
      const left = ex * s.dz - ez * s.dx > 0, L = s.l0 + (s.l1 - s.l0) * u, R = s.r0 + (s.r1 - s.r0) * u, lim = left ? L : R;
      if (dd < (left ? -R : -L)) { if (over < 0.05) latOut.add(s.rd); continue; } // kaplama eksenin öbür yanında başlıyor (gore'da kırpılmış bağlantı)
      // EDGE_TOL: kenar payı (yalnız sorgu, çizim değil). Yan yana iki kaplama aradaki çizgide buluşurken köşeleri farklı yerde olduğundan arada
      // 2–5 cm'lik yarık kalabiliyor; araç 7 m/sn'de karede 12 cm ilerlerken yarığa denk gelip alttaki araziye (0,4 m) düşüyordu (Mahmutbey, −12262; −5634)
      if (dd > lim + EDGE_TOL) {
        if (dd > lim + SIDEWALK_W || s.k < 1 || s.k > 2 || !(s.f & (left ? 1 : 2))) { if (over < 0.05) latOut.add(s.rd); continue; }
        y += SIDEWALK_H; walk = true;
      }
      if (y > curY + 1.7) continue;
      if (RS && Math.abs(y - curY) > 0.35 && !RS.has(s)) { offer(cFor, y, s, walk); continue; }
      offer(y > curY + 1 ? cHigh : over > 0.05 ? cCap : cIn, y, s, walk);
      // uç kapakları da aday: virajın dışında iki parça arasında kalan noktada tercih kopmasın
      // kot farkı da uzaklık sayılır (10 cm = 60 cm): yokuş yan yol ana kaplamanın içinden çıkarken ekseni daha yakın diye ona atlanmaz.
      // Ucunu geçmiş parça ayrıca pahalı: dik yokuşta bir sonraki parça alçak diye öncekinin ucunda asılı kalınmaz
      // araç yolundaki araç için yaya yolu (k ≥ 4) süreklilik adayı değildir: ekseni yakın diye geniş caddeden yaya yolunun kaplamaya giren ucuna
      // geçilmez (15 Temmuz, 1106158076: 0,4 m yukarıda). Tek yüzey oysa aşağıdaki genel seçim onu yine verir.
      if (prefer && !walk && Math.abs(y - curY) < 1 && !(s.k >= 4 && prefer.k < 4) && (s === prefer || s.a === pa || s.a === pb || s.b === pa || s.b === pb || (s.rd === prefer.rd && Math.abs(s.i - prefer.i) < 4))) {
        const c = dd + 6 * Math.max(0, Math.abs(y - curY) - 0.1) + 3 * over + (s.k > prefer.k ? 0.5 : 0) + 2.5 * Math.abs(s.dx * carDir.z - s.dz * carDir.x);
        const e = prefC[prefN] || (prefC[prefN] = { s: null, y: 0, c: 0, o: 0 }); prefN++; e.s = s; e.y = y; e.c = c; e.o = over;
      }
    }
    // Araç kendi yolunun kaplaması içindeyse, ondan alt sınıf başka bir yolun bu kaplamanın 25 cm'den çok altında kalan yüzeyi seçilmez: görünmez
    // (üstünü ana yol örter). Ekseni yakın diye seçiliyordu: 15 Temmuz, Muallim Naci Caddesi'nin sağ şeridinde ağzı v1'de kalan Sahil Çıkmazı
    // Sokağı 0,6 m aşağıdaydı. Yukarıda kalan (görünen) yüzey ve aynı sınıf kollar (ayrılan rampa, Y ayrımı) eski kuralla seçilir.
    let ownY = NaN, ownC = 1e9;
    if (prefer) for (let k = 0; k < prefN; k++) { const e = prefC[k]; if (e.s.rd === prefer.rd && e.o <= 0.05 && e.c < ownC) { ownC = e.c; ownY = e.y; } }
    for (let k = 0; k < prefN; k++) {
      const e = prefC[k];
      if (e.o > 0.05 && latOut.has(e.s.rd)) continue;
      if (e.y < ownY - 0.25 && e.s.rd !== prefer.rd && e.s.k > prefer.k) continue;
      if (!cPref.s || e.c < cPref.d) { cPref.s = e.s; cPref.y = e.y; cPref.d = e.c; }
    }
    const ja = juncHash.size ? juncHash.get(hkey(Math.floor(x / SEG_CELL), Math.floor(z / SEG_CELL))) : null;
    if (ja) for (const j of ja) {
      const y = juncY(j, x, z);
      if (y !== y || y > curY + 1.7) continue;
      const s = juncSegAt(j.id, x, z);
      if (!s) continue;
      if (RS && Math.abs(y - curY) > 0.35 && !juncSegs.get(j.id).some((q) => RS.has(q))) { offer(cFor, y, s, false); continue; }
      offer(y > curY + 1 ? cHigh : cIn, y, s, false);
      if (RS && Math.abs(y - curY) < 1 && (prefer.j === j.id || RS.has(s))) { // kavşak yüzeyi önce gelir; ama araç kendi yolunda, kavşak 10 cm'den fazla başka kottaysa yolunda kalır
        const c = 6 * Math.max(0, Math.abs(y - curY) - 0.1);
        if (!cPref.s || c < 0.01 || c < cPref.d) { cPref.s = s; cPref.y = y; cPref.d = c; }
      }
    }
    const near = (c) => c.s && c.y > curY - 1.5;
    let c = near(cIn) ? cIn : near(cCap) ? cCap : cIn.s && cCap.s ? (cIn.y >= cCap.y ? cIn : cCap) : cIn.s ? cIn : cCap.s ? cCap : null;
    if (c === cIn && cIn.w && cCap.s && !cCap.w && Math.abs(cCap.y - cIn.y) < 0.35) c = cCap;
    if (cHigh.s && (!c || c.y < curY - 1.5)) c = cHigh;
    // küçük farkta da: kollar ayrılırken aradaki fark önce birkaç cm'dir, o sırada öteki kola geçilirse kenarından düşülür
    if (cPref.s && c && c.s !== cPref.s) { cIn.s = cPref.s; cIn.y = cPref.y; cIn.w = false; c = cIn; }
    let foreign = false;
    if (!c && cFor.s) { c = cFor; foreign = true; }
    if (out) { out.seg = c ? c.s : null; out.walk = c ? c.w : false; out.foreign = foreign; }
    return c ? c.y : null;
  }
  // Nokta, ortası binasız bir araç yolunun şeridi içinde mi? (yola taşan bina köşeleri aracı durdurmasın)
  function hitsProp(x, z, y) {
    const arr = polyHash.get(hkey(Math.floor(x / POLY_CELL), Math.floor(z / POLY_CELL)));
    if (arr) for (const q of arr) if (q.prop && !q.dead && x >= q.x0 && x <= q.x1 && z >= q.z0 && z <= q.z1 && y <= q.top && inPoly(x, z, q.p)) return true;
    return false;
  }
  function onCarriageway(x, z, y, skip = null, inset = 0.25, wMin = 4) {
    const arr = segHash.get(hkey(Math.floor(x / SEG_CELL), Math.floor(z / SEG_CELL)));
    if (arr) for (const s of arr) {
      if (s.k > 3 || s.w < wMin || s === skip) continue;
      const t = (x - s.ax) * s.dx + (z - s.az) * s.dz;
      if (t < 0 || t > s.len) continue;
      const ex = x - s.ax - s.dx * t, ez = z - s.az - s.dz * t;
      if (s.rd.hl) { // v2: iki yanda ayrı kenar; kavşak içindeki parçalar aşağıda poligonla
        if (s.j && juncs.has(s.j)) continue;
        const o = ex * s.dz - ez * s.dx, u = t / s.len;
        if (o > s.l0 + (s.l1 - s.l0) * u - inset || o < -s.r0 - (s.r1 - s.r0) * u + inset || Math.abs(s.ay + ((s.by - s.ay) * t) / s.len - y) > 2) continue;
      } else if (ex * ex + ez * ez > (s.hw - inset) ** 2 || Math.abs(s.ay + ((s.by - s.ay) * t) / s.len - y) > 2) continue;
      if (skip || s.k <= 2 || !hitsBuilding(s.ax + s.dx * t, s.az + s.dz * t, y + 1, true)) return true;
    }
    const ja = juncHash.size ? juncHash.get(hkey(Math.floor(x / SEG_CELL), Math.floor(z / SEG_CELL))) : null;
    if (ja) for (const j of ja) { if (skip && skip.j === j.id) continue; const q = juncY(j, x, z); if (Math.abs(q - y) <= 2) return true; }
    return false;
  }
  const roadAt = (x, z, curY) => roadProbe(x, z, curY, null);
  function segAt(x, z, curY) { roadProbe(x, z, curY, probe); return probe.seg; }

  function groundAt(x, z, curY, prefer = null) {
    const r = roadProbe(x, z, curY, probe, prefer);
    const h = terrainHeightAt(x, z);
    if (r !== null) {
      // yol araziye gömülüyse yol, köprü altındaysa arazi/yol en yükseği
      if (h === null || h - r < 1.2 || inTrench(x, z, 0.3) || ((probe.seg.tn || (tubes.length && tubeAt(x, z, 0, 8))) && curY < h - 0.8)) return { y: r, road: true, water: false, walk: probe.walk, br: probe.seg.br, seg: probe.seg, foreign: probe.foreign }; // yarmada yol, üstteki arazi değil
      return { y: h, road: false, water: false };
    }
    if (h === null) return null;
    const cls = classAt(x, z);
    if (cls === 8 && h < 1e3) {
      const w = h + 1.5;
      if (w > 0.2 || h < -0.2) return { y: Math.max(0, w), water: true, road: false };
    }
    if (h < 0.12) {
      const t = loaded.get(`${Math.floor(x / TILE)}_${Math.floor(z / TILE)}`);
      if (t) for (const p of t.decks) if (inPoly(x, z, p)) return { y: 1.36, water: false, road: false };
      return { y: 0, water: true, road: false };
    }
    return { y: Math.max(h, 1.28), water: false, road: false };
  }

  function streetNameAt(x, z) {
    const cx = Math.floor(x / SEG_CELL), cz = Math.floor(z / SEG_CELL);
    let best = '', bd = 30;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const arr = segHash.get(hkey(cx + a, cz + b));
      if (!arr) continue;
      for (const s of arr) {
        if (!s.name) continue;
        const t = clamp((x - s.ax) * s.dx + (z - s.az) * s.dz, 0, s.len);
        const dd = Math.hypot(x - s.ax - s.dx * t, z - s.az - s.dz * t);
        if (dd < bd) { bd = dd; best = s.name; }
      }
    }
    return best;
  }

  function hitsBuilding(x, z, y, ignoreProps = false) {
    const arr = polyHash.get(hkey(Math.floor(x / POLY_CELL), Math.floor(z / POLY_CELL)));
    if (!arr) return false;
    for (const q of arr) {
      if (q.dead || x < q.x0 || x > q.x1 || z < q.z0 || z > q.z1 || y > q.top || (ignoreProps && q.prop)) continue;
      if (inPoly(x, z, q.p)) return !(tubes.length && tubeAt(x, z, 0.5) && y < TI.y + PT.Hc + 1);
    }
    return false;
  }

  // Binanın altındaki geçidin içinde mi (çizilen açıklıkla aynı ölçü)
  function inPassage(x, z, y) {
    const arr = polyHash.get(hkey(Math.floor(x / POLY_CELL), Math.floor(z / POLY_CELL)));
    if (arr) for (const q of arr) if (q.pass && !q.dead) for (const { s } of q.pass) {
      const t = clamp((x - s.ax) * s.dx + (z - s.az) * s.dz, 0, s.len), g = s.ay + ((s.by - s.ay) * t) / s.len;
      if (Math.hypot(x - s.ax - s.dx * t, z - s.az - s.dz * t) < s.hw + 1.1 && y > g - 1 && y < g + PASS_H) return true;
    }
    return false;
  }

  // En yakın sürülebilir yol noktası -> [x, y, z, heading, seg]
  function findNearestRoad(x, z, maxDist = 300, kMax = 3) {
    let best = null, bd = maxDist;
    for (const t of loaded.values()) {
      if (Math.abs(t.ox + TILE / 2 - x) > TILE / 2 + bd || Math.abs(t.oz + TILE / 2 - z) > TILE / 2 + bd) continue;
      for (const s of t.segs) {
        if (s.k > kMax) continue;
        const tt = clamp((x - s.ax) * s.dx + (z - s.az) * s.dz, 0, s.len);
        const dd = Math.hypot(x - s.ax - s.dx * tt, z - s.az - s.dz * tt);
        if (dd < bd) { bd = dd; best = [s.ax + s.dx * tt, s.ay + ((s.by - s.ay) * tt) / s.len, s.az + s.dz * tt, Math.atan2(s.dx, s.dz), s]; }
      }
    }
    return best;
  }

  // Hızlı seyahat için yol seç: en yakın değil, en uygun olan. Puan = uzaklık (m) + ceza.
  // Servis yolu, dar yol ve iki yanı binayla kapalı yerler cezalandırılır; yaya yolları hiç seçilmez.
  // Otoyol cezasız: köprü gibi noktalar (15 Temmuz) zaten otoyolun kendisi.
  const SPAWN_PEN_K = [0, 0, 0, 150];
  // s parçasında, node ucuna doğru (ucuna kalan mesafe d0) kaç metre sürülebilir yol var (en fazla max)
  // 4 m'den dar devamlar sayılmaz (ör. Galata'da merdivenli Zürafa Sokağı)
  function runLength(s, node, d0, max = 60) {
    let len = d0, prev = s;
    while (node && len < max) {
      const next = node.nb.find((q) => q !== prev && q.k <= 3 && q.w >= 4);
      if (!next) break;
      len += next.len;
      node = next.a === node ? next.b : next.a;
      prev = next;
    }
    return len;
  }
  function findSpawnRoad(x, z, maxDist = 420) {
    let best = null, bc = Infinity;
    for (const t of loaded.values()) {
      if (Math.abs(t.ox + TILE / 2 - x) > TILE / 2 + maxDist || Math.abs(t.oz + TILE / 2 - z) > TILE / 2 + maxDist) continue;
      for (const s of t.segs) {
        if (s.k > 3) continue;
        const tt = clamp((x - s.ax) * s.dx + (z - s.az) * s.dz, Math.min(2, s.len / 2), Math.max(s.len - 2, s.len / 2));
        const px = s.ax + s.dx * tt, pz = s.az + s.dz * tt;
        const dd = Math.hypot(x - px, z - pz);
        if (dd > maxDist) continue;
        let cost = dd + SPAWN_PEN_K[s.k] + (s.w < 4 ? 200 : s.w < 5.5 ? 80 : 0);
        if (cost >= bc) continue;
        // yanlarda bina: yol kenarının 1,5 m dışı (sağ: (dz, -dx))
        const py = s.ay + ((s.by - s.ay) * tt) / s.len, o = s.hw + 1.5;
        if (hitsBuilding(px + s.dz * o, pz - s.dx * o, py + 1, true) && hitsBuilding(px - s.dz * o, pz + s.dx * o, py + 1, true)) cost += 60;
        // iki yönde de kısa (kısa çıkmaz parça)
        const fwd = runLength(s, s.b, s.len - tt), back = runLength(s, s.a, tt);
        if (Math.max(fwd, back) < 40) cost += 100;
        if (cost < bc) { bc = cost; best = [px, py, pz, Math.atan2(s.dx, s.dz), s, fwd, back]; }
      }
    }
    return best;
  }

  function collectSegments(x, z, radius, test) {
    const out = [];
    for (const t of loaded.values()) {
      if (Math.abs(t.ox + TILE / 2 - x) > TILE / 2 + radius || Math.abs(t.oz + TILE / 2 - z) > TILE / 2 + radius) continue;
      for (const s of t.segs) {
        const dx = (s.ax + s.bx) / 2 - x, dz = (s.az + s.bz) / 2 - z;
        if (dx * dx + dz * dz < radius * radius && test(s)) out.push(s);
      }
    }
    return out;
  }

  // ---------- Tünel ağızları ve rampaları ----------
  // Kısa tünellerden sürerek geçilir (aşağıda: tüp); uzunlarda geçiş main.js'te ışınlamayla yapılır. Ağza inen yaklaşım yolu (rampa), scripts/build-ramps.mjs'in karo
  // verisinden çıkardığı yolu izleyerek ağza doğru alçaltılır: yol istinat duvarlı bir yarmada iner, ağzın
  // döşemesi arazi seviyesine gelir. Arazi oyulmaz; yarmaya / tünel gövdesine giren arazi parçaları çizilmez.
  const portals = [], portalGroups = [];
  // Ağız ölçüleri (m): açıklık yüksekliği, lento, yan ayak, toprak şevi
  const PT = { Hc: 5.4, lintel: 1.3, pier: 2.4, slope: 0.5, capSlope: 0.85, step: 2 };
  const PSPAN = (PT.Hc + PT.lintel - 0.35) / PT.slope + 2;
  const portalLp = (L) => clamp(L * 0.5 - PSPAN, 6, 18); // toprak örtünün düz kısmı (ağız düzleminden)
  const portalDepth = (L) => portalLp(L) + 2.4; // iç kısım: tavan örtünün içinde kalsın
  const RAMP_CELL = 32, ramps = [], rampHash = new Map();
  const rampD = (r, s) => { const t = clamp(1 - s / r.L, 0, 1); return r.D * t * t * (3 - 2 * t); }; // ağızda D, başta 0, iki uçta eğimsiz
  function setupRamps(list) {
    for (const q of list) {
      const n = q.p.length / 3, P = new Float32Array(q.p.length), S = new Float32Array(n);
      for (let i = 0; i < q.p.length; i++) P[i] = q.p[i] / 10;
      for (let i = 1; i < n; i++) S[i] = S[i - 1] + Math.hypot(P[i * 3] - P[i * 3 - 3], P[i * 3 + 2] - P[i * 3 - 1]);
      const r = { i: q.i, D: q.D, L: q.L, hw: q.w, P, S, n };
      ramps.push(r);
      const R = r.hw + 4;
      for (let k = 0; k < n - 1; k++) {
        const x0 = Math.floor((Math.min(P[k * 3], P[k * 3 + 3]) - R) / RAMP_CELL), x1 = Math.floor((Math.max(P[k * 3], P[k * 3 + 3]) + R) / RAMP_CELL);
        const z0 = Math.floor((Math.min(P[k * 3 + 2], P[k * 3 + 5]) - R) / RAMP_CELL), z1 = Math.floor((Math.max(P[k * 3 + 2], P[k * 3 + 5]) + R) / RAMP_CELL);
        for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
          const key = hkey(cx, cz);
          let a = rampHash.get(key);
          if (!a) rampHash.set(key, (a = []));
          a.push({ r, k });
        }
      }
    }
  }
  // en yakın rampa yolu: yanal uzaklık, ağızdan uzaklık, özgün yol kotu, alçaltma
  const RI = { r: null, lat: 0, s: 0, y: 0, dep: 0 };
  function rampAt(x, z, maxLat) {
    const arr = rampHash.get(hkey(Math.floor(x / RAMP_CELL), Math.floor(z / RAMP_CELL)));
    if (!arr) return null;
    let best = maxLat, hit = null;
    for (const { r, k } of arr) {
      const P = r.P, ax = P[k * 3], az = P[k * 3 + 2], dx = P[k * 3 + 3] - ax, dz = P[k * 3 + 5] - az, l2 = dx * dx + dz * dz || 1;
      let t = ((x - ax) * dx + (z - az) * dz) / l2;
      if ((t < 0 && k === 0) || (t > 1 && k === r.n - 2)) continue; // ağzın içi / rampanın başından öte
      t = clamp(t, 0, 1);
      const lat = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (lat >= best) continue;
      best = lat; hit = r;
      RI.r = r; RI.lat = lat; RI.s = r.S[k] + t * Math.sqrt(l2); RI.y = P[k * 3 + 1] + (P[k * 3 + 4] - P[k * 3 + 1]) * t;
    }
    if (!hit) return null;
    RI.dep = rampD(hit, RI.s);
    // Karşılıklı iki ağız (iki tünel arası kısa açık kesim) aynı yolu paylaşır: biri ağzından uzaklaştıkça
    // sığlaşırken öteki derinleşir. Yalnız en yakını alınırsa yol bir uçta D kadar yüksekte kalıyordu (tüp 117,
    // Topkapı). İki rampanın alçaltması toplanır, en derin D ile sınırlanır; eşit boylarda smoothstep simetrisi
    // yüzünden toplam sabittir. Aynı rampanın kayıtları hücrede ardışıktır.
    let sum = RI.dep, dmax = hit.D, prev = null, pb = Infinity, pd = 0;
    for (const { r, k } of arr) {
      if (r !== prev) { if (prev && prev !== hit && pb < 1e9) { sum += pd; dmax = Math.max(dmax, prev.D); } prev = r; pb = Infinity; pd = 0; }
      if (r === hit) continue;
      const P = r.P, ax = P[k * 3], az = P[k * 3 + 2], dx = P[k * 3 + 3] - ax, dz = P[k * 3 + 5] - az, l2 = dx * dx + dz * dz || 1;
      let t = ((x - ax) * dx + (z - az) * dz) / l2;
      if ((t < 0 && k === 0) || (t > 1 && k === r.n - 2)) continue;
      t = clamp(t, 0, 1);
      const lat = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (lat > RI.lat + 0.75 || lat >= pb) continue;
      const y = P[k * 3 + 1] + (P[k * 3 + 4] - P[k * 3 + 1]) * t;
      if (Math.abs(y - RI.y) > 1) continue;
      pb = lat; pd = rampD(r, r.S[k] + t * Math.sqrt(l2));
    }
    if (prev && prev !== hit && pb < 1e9) { sum += pd; dmax = Math.max(dmax, prev.D); }
    if (sum > RI.dep) RI.dep = Math.min(dmax, sum);
    return RI;
  }
  // yol köşesinin alçaltması (rampa yolunun üstünde ve aynı kottaysa)
  function rampDepthAt(x, z, y) { const q = rampAt(x, z, 1.0); return q && Math.abs(y - q.y) < 1.5 ? q.dep : 0; }
  // yarmanın içinde mi (yol arazinin altında): fizik ve donatı için
  function inTrench(x, z, extra = 0) { const q = rampAt(x, z, 30); return !!q && q.dep > 0.1 && q.lat <= q.r.hw + extra; }

  // ---------- Geçilebilir tüneller (tüp) ----------
  // Karo verisinde tünelin güzergâhı yok, yalnız iki ağzın konumu ve içeri yönü var. scripts/build-ramps.mjs
  // kısa ve az kıvrımlı tünellerde iki ağız arasına tünelin uzunluğunu tutan yumuşak bir eğri kurar; karşılıklı
  // iki tek yönlü tünel iç içeyse ortak bir eksenin iki yanında tek gövde yapar; yolun kotunu üstten geçen
  // yolların ve arazinin altında kalacak şekilde çukurlaştırır. Burada bu yollar karolara gerçek yol olarak
  // eklenir (fizik, trafik ağı, şerit çizgisi), üstüne duvar–tavan–ışıklı gövde kurulur ve bu ağızlarda
  // ışınlama kapanır. Uzun / denizaltı / eğrisi tutmayan tüneller ışınlamayla kalır.
  const TUBE = { cell: 48, walk: 1.2 }; // walk: yol kenarıyla duvar arası bakım yolu (m)
  const tubes = [], tubeHash = new Map();
  function setupTubes(list) {
    for (const q of list || []) {
      const n = q.sp.length / 2, SP = new Float32Array(q.sp.length), Sn = new Float32Array(n * 2), S = new Float32Array(n);
      for (let i = 0; i < q.sp.length; i++) SP[i] = q.sp[i] / 10;
      for (let i = 0; i < n; i++) {
        if (i) S[i] = S[i - 1] + Math.hypot(SP[i * 2] - SP[i * 2 - 2], SP[i * 2 + 1] - SP[i * 2 - 1]);
        const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = SP[b * 2] - SP[a * 2], dz = SP[b * 2 + 1] - SP[a * 2 + 1], l = Math.hypot(dx, dz) || 1;
        Sn[i * 2] = dz / l; Sn[i * 2 + 1] = -dx / l;
      }
      const roads = [];
      for (const r of q.roads) {
        const t = lines.tunnels[r.ti], P = new Float32Array(r.p.length), O = new Float32Array(n);
        for (let i = 0; i < r.p.length; i++) P[i] = r.p[i] / 10;
        for (let i = 0; i < n; i++) { const j = r.rev ? n - 1 - i : i; O[j] = (P[j * 3] - SP[i * 2]) * Sn[i * 2] + (P[j * 3 + 2] - SP[i * 2 + 1]) * Sn[i * 2 + 1]; }
        roads.push({ P, O, rev: r.rev, hw: r.hw, k: t.k, ow: t.ow, name: t.n, ti: r.ti });
        portals[r.ti * 2].thru = portals[r.ti * 2 + 1].thru = true;
      }
      // duvarlar eksenden (sol +, sağ -); taban / tavan en alçak / en yüksek yola göre
      const WL = new Float32Array(n), WR = new Float32Array(n), Ylo = new Float32Array(n), Yhi = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let l = -1e9, rr = 1e9, lo = 1e9, hi = -1e9;
        for (const rd of roads) {
          const j = rd.rev ? n - 1 - i : i, o = rd.O[j], y = rd.P[j * 3 + 1];
          l = Math.max(l, o + rd.hw + TUBE.walk); rr = Math.min(rr, o - rd.hw - TUBE.walk);
          lo = Math.min(lo, y); hi = Math.max(hi, y);
        }
        WL[i] = l; WR[i] = -rr; Ylo[i] = lo; Yhi[i] = hi;
      }
      const tb = { SP, Sn, S, n, WL, WR, Ylo, Yhi, roads, Wmax: Math.max(...WL, ...WR), x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 };
      for (let i = 0; i < n; i++) { tb.x0 = Math.min(tb.x0, SP[i * 2]); tb.x1 = Math.max(tb.x1, SP[i * 2]); tb.z0 = Math.min(tb.z0, SP[i * 2 + 1]); tb.z1 = Math.max(tb.z1, SP[i * 2 + 1]); }
      tubes.push(tb);
      for (const rd of roads) portals[rd.ti * 2].tube = portals[rd.ti * 2 + 1].tube = tb;
      const R = tb.Wmax + 4;
      for (let k = 0; k < n - 1; k++) {
        const cx0 = Math.floor((Math.min(SP[k * 2], SP[k * 2 + 2]) - R) / TUBE.cell), cx1 = Math.floor((Math.max(SP[k * 2], SP[k * 2 + 2]) + R) / TUBE.cell);
        const cz0 = Math.floor((Math.min(SP[k * 2 + 1], SP[k * 2 + 3]) - R) / TUBE.cell), cz1 = Math.floor((Math.max(SP[k * 2 + 1], SP[k * 2 + 3]) + R) / TUBE.cell);
        for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) {
          const key = hkey(cx, cz);
          let arr = tubeHash.get(key);
          if (!arr) tubeHash.set(key, (arr = []));
          arr.push({ tb, k });
        }
      }
    }
  }
  // en yakın tüp ekseni (yanal uzaklık ≤ duvar + extra; ağızların mouth m önü dahil): TI'ya yazar (y: tüpün tabanı, top: tavanı)
  const TI = { tb: null, lat: 0, s: 0, y: 0, top: 0 };
  function tubeAt(x, z, extra, mouth = 0) {
    const arr = tubeHash.get(hkey(Math.floor(x / TUBE.cell), Math.floor(z / TUBE.cell)));
    if (!arr) return null;
    let best = 1e9, hit = null;
    for (const { tb, k } of arr) {
      const P = tb.SP, ax = P[k * 2], az = P[k * 2 + 1], dx = P[k * 2 + 2] - ax, dz = P[k * 2 + 3] - az, l2 = dx * dx + dz * dz || 1;
      let t = ((x - ax) * dx + (z - az) * dz) / l2;
      if ((k === 0 && -t * Math.sqrt(l2) > mouth) || (k === tb.n - 2 && (t - 1) * Math.sqrt(l2) > mouth)) continue; // ağızların dışı
      t = clamp(t, 0, 1);
      const lat = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (lat > tb.Wmax + extra || lat >= best) continue;
      best = lat; hit = tb;
      TI.tb = tb; TI.lat = lat; TI.s = tb.S[k] + t * Math.sqrt(l2); TI.y = tb.Ylo[k] + (tb.Ylo[k + 1] - tb.Ylo[k]) * t; TI.top = tb.Yhi[k] + (tb.Yhi[k + 1] - tb.Yhi[k]) * t + PT.Hc;
    }
    return hit ? TI : null;
  }
  const tubeNear = (tb, d, pad) => !(tb.x1 < d.ox - pad || tb.x0 > d.ox + TILE + pad || tb.z1 < d.oz - pad || tb.z0 > d.oz + TILE + pad);
  // karoya düşen tüp yolu parçaları, karo verisi biçiminde (yerel desimetre)
  function tubeRoads(d) {
    const out = [];
    for (const tb of tubes) {
      if (!tubeNear(tb, d, 10)) continue;
      for (const rd of tb.roads) {
        const P = rd.P, n = tb.n, mine = (k) => { const mx = (P[k * 3] + P[k * 3 + 3]) / 2, mz = (P[k * 3 + 2] + P[k * 3 + 5]) / 2; return mx >= d.ox && mx < d.ox + TILE && mz >= d.oz && mz < d.oz + TILE; };
        const loc = (i) => [(P[i * 3] - d.ox) * 10, P[i * 3 + 1] * 10, (P[i * 3 + 2] - d.oz) * 10];
        for (let k = 0; k < n - 1; k++) {
          if (!mine(k)) continue;
          let e = k;
          while (e + 1 < n - 1 && mine(e + 1)) e++;
          const p = [];
          for (let i = k; i <= e + 1; i++) p.push(...loc(i));
          const r = { p, f: (rd.k <= 2 ? '4' : '0').repeat(e - k + 1), k: rd.k, w: rd.hw * 2, n: rd.name, ow: rd.ow, tn: 1 };
          if (k > 0) { const q = loc(k - 1); r.a = [q[0], q[2]]; }
          if (e + 2 < n) { const q = loc(e + 2); r.z = [q[0], q[2]]; }
          out.push(r);
          k = e;
        }
      }
    }
    return out;
  }
  const cTubeWall = C(0x8f8b83), cTubeCeil = C(0x55534f), cTubeWalk = C(0x77746e);
  // tüp gövdesi: karoya ortası düşen parçalar; duvar, tavan, dış kenarlarda bakım yolu, tavanda ışık bandı
  function* buildTubes(d) {
    const str = new Buf(false), lit = new Buf(false), H = PT.Hc;
    for (const tb of tubes) {
      if (!tubeNear(tb, d, 10)) continue;
      if (over()) yield;
      const { SP, Sn, n, WL, WR, Ylo, Yhi } = tb;
      const at = (i, o, y) => [SP[i * 2] + Sn[i * 2] * o, y, SP[i * 2 + 1] + Sn[i * 2 + 1] * o];
      // en soldaki / en sağdaki yolun dış kenarı (ikiz gövdede yollar ortada birleşir)
      const edge = (i, sg) => {
        let best = null;
        for (const rd of tb.roads) {
          const j = rd.rev ? n - 1 - i : i, o = rd.O[j] + sg * rd.hw;
          if (best === null || o * sg > best[0] * sg) best = [o, rd.P[j * 3 + 1]];
        }
        return best;
      };
      let run = 0;
      for (let i = 0; i < n - 1; i++) {
        const sl = Math.hypot(SP[i * 2 + 2] - SP[i * 2], SP[i * 2 + 3] - SP[i * 2 + 1]);
        run += sl;
        const mx = (SP[i * 2] + SP[i * 2 + 2]) / 2, mz = (SP[i * 2 + 1] + SP[i * 2 + 3]) / 2;
        if (mx < d.ox || mx >= d.ox + TILE || mz < d.oz || mz >= d.oz + TILE) continue;
        for (const sg of [1, -1]) {
          const w0 = sg > 0 ? WL[i] : -WR[i], w1 = sg > 0 ? WL[i + 1] : -WR[i + 1];
          str.quad(at(i, w0, Ylo[i] - 0.4), at(i + 1, w1, Ylo[i + 1] - 0.4), at(i + 1, w1, Yhi[i + 1] + H), at(i, w0, Yhi[i] + H), cTubeWall);
          const [e0, y0] = edge(i, sg), [e1, y1] = edge(i + 1, sg);
          str.quad(at(i, e0, y0 + 0.25), at(i + 1, e1, y1 + 0.25), at(i + 1, w1, y1 + 0.25), at(i, w0, y0 + 0.25), cTubeWalk);
          str.quad(at(i, e0, y0 - 0.1), at(i + 1, e1, y1 - 0.1), at(i + 1, e1, y1 + 0.25), at(i, e0, y0 + 0.25), cConc);
        }
        str.quad(at(i, -WR[i], Yhi[i] + H), at(i + 1, -WR[i + 1], Yhi[i + 1] + H), at(i + 1, WL[i + 1], Yhi[i + 1] + H), at(i, WL[i], Yhi[i] + H), cTubeCeil);
        if (run > 7) { // ışık: tavanda kısa bant (genişte iki sıra)
          run = 0;
          const dx = (SP[i * 2 + 2] - SP[i * 2]) / (sl || 1), dz = (SP[i * 2 + 3] - SP[i * 2 + 1]) / (sl || 1), wd = WL[i] + WR[i], mid = (WL[i] - WR[i]) / 2;
          for (const o of wd > 14 ? [mid - wd * 0.2, mid + wd * 0.2] : [mid]) {
            const c = at(i, o, Yhi[i] + H);
            lit.box(c[0], c[2], dx, dz, 1.3, 0.16, c[1] - 0.09, c[1] - 0.01, cConc);
          }
        }
      }
    }
    if (!str.i.length) return [];
    return [str.mesh(structMat, true), lit.mesh(tunnelLightMat)];
  }

  function collectTunnelPortals(data) {
    if (data.ramps) setupRamps(data.ramps);
    const clear = data.clear || [], drop = new Map(ramps.map((r) => [r.i, r.D]));
    for (const t of lines.tunnels || []) {
      for (const k of ['a', 'b']) {
        const e = t[k], i = portals.length;
        const x = e[0] / 10, y = e[1] / 10 - (drop.get(i) || 0), z = e[2] / 10, dx = e[3] / 1000, dz = e[4] / 1000; // içeri yön
        const hw = t.k === 0 ? 7.2 : t.ow ? 5.6 : 6.2;
        portals.push({ x, y, z, dx, dz, hw, name: t.n, L: t.L, open: !(t.ow && k === 'b'), clear: clear[i] ?? 99, exit: null });
      }
    }
    for (let i = 0; i < portals.length; i++) { const f = portals[i ^ 1]; portals[i].exit = { x: f.x, y: f.y, z: f.z, dx: -f.dx, dz: -f.dz }; }
    setupTubes(data.tubes);
    // yan yana tüpler (çift yönlü yolun iki ağzı, biri geride olabilir) tek alın duvarında birleşir;
    // grup, ilk ağzın karosunda kurulur (komşu karoya düşen ikiz de dahil)
    const used = new Set();
    for (const p0 of portals) {
      if (used.has(p0)) continue;
      used.add(p0);
      const fx = p0.dx, fz = p0.dz, lx = -fz, lz = fx;
      const ops = [{ c: 0, v: 0, hw: p0.hw + 0.3, y: p0.y, L: p0.L, clear: p0.clear, thru: !!p0.thru, tube: p0.tube }];
      for (const q of portals) {
        if (used.has(q) || q.dx * fx + q.dz * fz < 0.9 || Math.abs(q.y - p0.y) > 7) continue; // ikizler farklı derinliğe inebilir
        const rx = q.x - p0.x, rz = q.z - p0.z, u = rx * lx + rz * lz, v = rx * fx + rz * fz;
        if (Math.abs(v) > 24 || Math.abs(u) > p0.hw + q.hw + 8) continue;
        used.add(q);
        ops.push({ c: u, v, hw: q.hw + 0.3, y: q.y, L: q.L, clear: q.clear, thru: !!q.thru, tube: q.tube });
      }
      ops.sort((a, b) => a.c - b.c);
      for (const o of ops) { o.u0 = o.c - o.hw; o.u1 = o.c + o.hw; }
      for (let i = ops.length - 1; i > 0; i--) { // ortak gövdeli ikiz tüp: tek açıklık (arada ayak yok)
        const a = ops[i - 1], b = ops[i];
        if (!a.tube || a.tube !== b.tube) continue;
        const tb = a.tube, e = Math.hypot(tb.SP[0] - p0.x, tb.SP[1] - p0.z) < Math.hypot(tb.SP[(tb.n - 1) * 2] - p0.x, tb.SP[(tb.n - 1) * 2 + 1] - p0.z) ? 0 : tb.n - 1;
        const wu = (o) => (tb.SP[e * 2] + tb.Sn[e * 2] * o - p0.x) * lx + (tb.SP[e * 2 + 1] + tb.Sn[e * 2 + 1] * o - p0.z) * lz; // tüp duvarının ağız düzlemindeki yeri
        const ua = wu(tb.WL[e]), ub = wu(-tb.WR[e]);
        a.u0 = Math.min(ua, ub); a.u1 = Math.max(ua, ub); a.c = (a.u0 + a.u1) / 2; a.hw = (a.u1 - a.u0) / 2;
        a.y = Math.min(a.y, b.y); a.v = Math.min(a.v, b.v); a.clear = Math.min(a.clear, b.clear);
        ops.splice(i, 1);
      }
      for (let i = 1; i < ops.length; i++) { // üst üste binen açıklıklar arasında en az 1.2 m ayak
        const a = ops[i - 1], b = ops[i];
        if (b.u0 < a.u1 + 1.2) { const m = (a.u1 + b.u0) / 2; a.u1 = m - 0.6; b.u0 = m + 0.6; }
      }
      const vf = Math.min(...ops.map((o) => o.v)), minL = Math.min(...ops.map((o) => o.L));
      // iç derinlik: üstten eş seviyede geçen ilk yoldan önce biter (karo yükleme sırasından bağımsız)
      const depth = clamp(Math.min(...ops.map((o) => o.clear + o.v - vf)) - 1.5, 3, portalDepth(minL));
      portalGroups.push({ p0, ops, vf, minL, depth, fx, fz, lx, lz, yb: Math.min(...ops.map((o) => o.y)), yt: Math.max(...ops.map((o) => o.y)), tx: Math.floor(p0.x / TILE), tz: Math.floor(p0.z / TILE) });
    }
  }
  // Karo için arazi kesme sınaması: yarmaya ya da tünel gövdesine (taban–tavan arası) giren nokta
  function cutTester(d) {
    const M = 70;
    const gs = portalGroups.filter((g) => g.p0.x > d.ox - M && g.p0.x < d.ox + TILE + M && g.p0.z > d.oz - M && g.p0.z < d.oz + TILE + M);
    let rmp = false;
    for (let cx = Math.floor(d.ox / RAMP_CELL); cx <= Math.floor((d.ox + TILE) / RAMP_CELL) && !rmp; cx++)
      for (let cz = Math.floor(d.oz / RAMP_CELL); cz <= Math.floor((d.oz + TILE) / RAMP_CELL); cz++) if (rampHash.has(hkey(cx, cz))) { rmp = true; break; }
    const tbs = tubes.filter((tb) => tubeNear(tb, d, 20));
    if (!gs.length && !rmp && !tbs.length) return null;
    const bore = (g, x, z, h, pad) => {
      const rx = x - g.p0.x, rz = z - g.p0.z, v = rx * g.fx + rz * g.fz;
      if (v < g.vf - pad || v > g.vf + g.depth + 0.3 + pad) return false;
      const u = rx * g.lx + rz * g.lz;
      for (const o of g.ops) if (u > o.u0 - 0.2 - pad && u < o.u1 + 0.2 + pad && (h === null || (h > o.y + 0.05 && h < o.y + PT.Hc + 0.3))) return true;
      return false;
    };
    return {
      test(x, z, h) {
        if (rmp) { const q = rampAt(x, z, 30); if (q && q.dep > 0.1 && q.lat <= q.r.hw + 0.1 && h > q.y - q.dep + 0.15) return true; }
        for (const g of gs) if (bore(g, x, z, h, 0)) return true;
        if (tbs.length && tubeAt(x, z, 0.2) && h > TI.y + 0.05 && h < TI.y + PT.Hc + 0.3) return true; // sığ tüp: arazi tüpün içinden geçmesin
        return false;
      },
      floor(x, z) { // yarmanın / gövdenin tabanı (yolun 0,5 m altı)
        for (const g of gs) if (bore(g, x, z, null, 0)) return g.yb - 0.5;
        if (tbs.length && tubeAt(x, z, 0.2)) return TI.y - 0.5;
        const q = rmp && rampAt(x, z, 30);
        return q ? q.y - q.dep - 0.5 : null;
      },
      inside: (x, z) => gs.some((g) => bore(g, x, z, null, 0.3)) || !!(tbs.length && tubeAt(x, z, 0.5)), // gövdenin içi (kottan bağımsız)
      near(x, z, rad) { // hücre ön elemesi: bu çevrede kesim olabilir mi
        if (rmp) { const q = rampAt(x, z, 30); if (q && q.dep > 0.05 && q.lat <= q.r.hw + rad) return true; }
        for (const g of gs) if (bore(g, x, z, null, rad)) return true;
        if (tbs.length && tubeAt(x, z, rad)) return true;
        return false;
      },
    };
  }
  const cTunWall = C(0xb4b0a6), cTunCeil = C(0x8e8b85), cTunFloor = C(0x2a2a2c), cTunBlack = C(0x030304);
  function* buildPortals(d) {
    const mine = portalGroups.filter((g) => g.tx === d.tx && g.tz === d.tz);
    if (!mine.length) return [];
    const str = new Buf(false), lit = new Buf(false);
    const mp = [], mc = [], mi = [];
    const mu = [];
    const tint = (c, k) => new THREE.Color(c.r * k, c.g * k, c.b * k);
    for (const grp of mine) {
      if (over()) yield;
      const { p0, ops, vf, yb, yt, minL, depth, fx, fz, lx, lz } = grp;
      const W = (u, v) => [p0.x + fx * v + lx * u, p0.z + fz * v + lz * u];
      const gAt = (u, v) => { const [x, z] = W(u, v); return localH(d, x, z); };
      // döşeme üstü: rampa ağzı arazinin altına indirdiyse alın duvarı yerden ~1 m korkuluk kadar çıkar
      const gm = Math.max(...ops.map((o) => gAt(o.c, vf + 1.5)));
      const top0 = Math.max(yt + PT.Hc + PT.lintel, gm + 0.9), soil = top0 - 0.35;
      const pu0 = ops[0].u0 - PT.pier, pu1 = ops[ops.length - 1].u1 + PT.pier;
      const span = Math.max(0, (soil - yb) / PT.slope) + 2;
      const lp = portalLp(minL), pv1 = vf + 0.6 + lp;
      // ---- toprak örtü: ızgara, yollara/binalara doğru dik şevle iner ----
      const st = PT.step, gu0 = pu0 - span - CELL, gv0 = vf + 0.6;
      const nu = Math.ceil((pu1 + span + CELL - gu0) / st) + 1, nv = Math.ceil((pv1 + span + CELL - gv0) / st) + 1;
      const gH = new Float32Array(nu * nv), gG = new Float32Array(nu * nv), gO = new Float32Array(nu * nv), cap = new Float32Array(nu * nv);
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        if (i === 0 && j % 6 === 5 && over()) yield;
        const k = j * nu + i, u = gu0 + i * st, v = gv0 + j * st, [x, z] = W(u, v), g = localH(d, x, z);
        gG[k] = g; gO[k] = g;
        const inBore = ops.some((o) => v <= o.v + 2 && u > o.u0 - 1 && u < o.u1 + 1); // geride kalan ikizin yaklaşım yolu örtüyü delmesin
        cap[k] = !inBore && (onCarriageway(x, z, g, null, -1.5) || hitsBuilding(x, z, -99) || g < 0.3 || inTrench(x, z, 1.5)) ? g - 0.3 : Infinity;
      }
      if (over()) yield;
      const cs = PT.capSlope * st, cd = cs * Math.SQRT2;
      for (let pass = 0; pass < 2; pass++) { // iki geçişli uzaklık dönüşümü: engelden uzaklaştıkça yükselebilir
        const r = pass === 0;
        for (let jj = 0; jj < nv; jj++) for (let ii = 0; ii < nu; ii++) {
          const j = r ? jj : nv - 1 - jj, i = r ? ii : nu - 1 - ii, s = r ? -1 : 1, k = j * nu + i;
          let m = cap[k];
          if (i + s >= 0 && i + s < nu) m = Math.min(m, cap[k + s] + cs);
          if (j + s >= 0 && j + s < nv) {
            const kk = k + s * nu;
            m = Math.min(m, cap[kk] + cs);
            if (i - s >= 0 && i - s < nu) m = Math.min(m, cap[kk - s] + cd);
            if (i + s >= 0 && i + s < nu) m = Math.min(m, cap[kk + s] + cd);
          }
          cap[k] = m;
        }
      }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const k = j * nu + i, u = gu0 + i * st, v = gv0 + j * st;
        const out = Math.hypot(Math.max(0, pu0 - u, u - pu1), Math.max(0, v - pv1));
        gH[k] = Math.max(gO[k] - 0.3, Math.min(soil - PT.slope * out, cap[k]));
      }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { // tünel gövdesinin üstü (ve arazideki deliği) her durumda örtülü
        const u = gu0 + i * st, v = gv0 + j * st;
        for (const o of ops) if (v <= vf + depth + 2.4 + st && u > o.u0 - 2.6 && u < o.u1 + 2.6) gH[j * nu + i] = Math.max(gH[j * nu + i], o.y + PT.Hc + 0.5);
      }
      const rowH = (u) => { // ön sıranın (duvar arkası) yüksekliği, u boyunca doğrusal
        const f = clamp((u - gu0) / st, 0, nu - 1.001), i = f | 0, t = f - i;
        return gH[i] * (1 - t) + gH[i + 1] * t;
      };
      const base = mp.length / 3, cGr = CLASS_COL[1];
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const k = j * nu + i, [x, z] = W(gu0 + i * st, gv0 + j * st), r = sRand(x * 0.13, z * 0.17) * 0.2 + 0.9;
        mp.push(x, gH[k], z); mu.push(x / 9, z / 9); mc.push(cGr.r * r, cGr.g * r, cGr.b * r);
      }
      for (let j = 0; j < nv - 1; j++) for (let i = 0; i < nu - 1; i++) {
        const a = j * nu + i, b = a + 1, e = a + nu, f = e + 1;
        if (gH[a] - gG[a] < 0.05 && gH[b] - gG[b] < 0.05 && gH[e] - gG[e] < 0.05 && gH[f] - gG[f] < 0.05) continue;
        mi.push(base + a, base + b, base + e, base + b, base + f, base + e); // (u,v) çerçevesi aynalı: sarım ters
      }
      if (over()) yield;
      // ---- alın duvarı + kanatlar: şerit şerit, üstü toprağın ön kesitini izler ----
      const P = (u, v, y) => { const [x, z] = W(u, v); return [x, y, z]; };
      const cuts = new Set([pu0, pu1]);
      for (const o of ops) { cuts.add(o.u0); cuts.add(o.u1); }
      for (let i = 0; i < nu; i++) cuts.add(gu0 + i * st);
      const us = [...cuts].sort((a, b) => a - b);
      const vF = vf - 0.15, vB = vf + 0.9;
      const topAt = (u) => {
        const h = rowH(u) + 0.35;
        return u >= pu0 - 1e-3 && u <= pu1 + 1e-3 ? Math.max(top0, h) : h;
      };
      const opAt = (u) => ops.find((o) => u > o.u0 && u < o.u1);
      let prev = false;
      for (let n = 0; n < us.length - 1; n++) {
        const ua = us[n], ub = us[n + 1];
        const ta = topAt(ua), tb = topAt(ub), ga = gAt(ua, vf), gb = gAt(ub, vf);
        const on = ta > ga + 0.45 || tb > gb + 0.45;
        const o = opAt((ua + ub) / 2);
        const ba = o ? o.y + PT.Hc : Math.min(ga, yb) - 0.6, bb = o ? o.y + PT.Hc : Math.min(gb, yb) - 0.6;
        if (on) {
          str.quad(P(ua, vF, ba), P(ub, vF, bb), P(ub, vF, tb), P(ua, vF, ta), cConc);
          str.quad(P(ub, vB, bb), P(ua, vB, ba), P(ua, vB, ta), P(ub, vB, tb), cConcD);
          if (o) str.quad(P(ua, vF, ba), P(ua, vB, ba), P(ub, vB, bb), P(ub, vF, bb), tint(cConcD, 0.8)); // lento altı
          // başlık (harpuşta): hafif taşkın, koyu
          str.quad(P(ua, vF - 0.18, ta), P(ub, vF - 0.18, tb), P(ub, vF - 0.18, tb + 0.28), P(ua, vF - 0.18, ta + 0.28), cConcD);
          str.quad(P(ua, vF - 0.18, ta + 0.28), P(ub, vF - 0.18, tb + 0.28), P(ub, vB + 0.12, tb + 0.28), P(ua, vB + 0.12, ta + 0.28), cConcD);
          if (!prev) str.quad(P(ua, vF - 0.18, ba), P(ua, vB + 0.12, ba), P(ua, vB + 0.12, ta + 0.28), P(ua, vF - 0.18, ta + 0.28), cConcD);
        } else if (prev) {
          const tp = topAt(ua);
          str.quad(P(ua, vF - 0.18, Math.min(ga, yb) - 0.6), P(ua, vB + 0.12, Math.min(ga, yb) - 0.6), P(ua, vB + 0.12, tp + 0.28), P(ua, vF - 0.18, tp + 0.28), cConcD);
        }
        prev = on;
      }
      if (prev) { const ue = us[us.length - 1], tp = topAt(ue), g = gAt(ue, vf); str.quad(P(ue, vB + 0.12, Math.min(g, yb) - 0.6), P(ue, vF - 0.18, Math.min(g, yb) - 0.6), P(ue, vF - 0.18, tp + 0.28), P(ue, vB + 0.12, tp + 0.28), cConcD); }
      if (over()) yield;
      // ---- iç kısım: duvar, tavan, zemin derine doğru kararır; tavanda ışık bandı; dipte siyah ----
      for (const o of ops) {
        const y0 = o.y + 0.01, y1 = o.y + PT.Hc;
        for (const ua of [o.u0, o.u1]) str.quad(P(ua, vF, o.y - 0.6), P(ua, vf + 0.05, o.y - 0.6), P(ua, vf + 0.05, y1), P(ua, vF, y1), cConc); // ağız yanakları
        if (o.thru) continue; // geçilebilir tünel: içini tüp çizer
        for (let v = vf; v < vf + depth - 1e-3; v += 3) {
          const v2 = Math.min(v + 3, vf + depth), k1 = Math.max(0.04, Math.exp(-(v - vf) / 7)), k2 = Math.max(0.04, Math.exp(-(v2 - vf) / 7));
          const L0 = tint(cTunWall, k1), L1 = tint(cTunWall, k2);
          const seg = (a, b, c, e, c1, c2) => { const i = str.p.length / 3; str.quad(a, b, c, e, c1); str.c.a.set([c2.r, c2.g, c2.b, c2.r, c2.g, c2.b], i * 3 + 3); };
          seg(P(o.u0, v, y0), P(o.u0, v2, y0), P(o.u0, v2, y1), P(o.u0, v, y1), L0, L1);
          seg(P(o.u1, v2, y0), P(o.u1, v, y0), P(o.u1, v, y1), P(o.u1, v2, y1), L1, L0);
          seg(P(o.u0, v, y1), P(o.u0, v2, y1), P(o.u1, v2, y1), P(o.u1, v, y1), tint(cTunCeil, k1), tint(cTunCeil, k2));
          if (v2 > o.v + 0.05) { const va = Math.max(v, o.v + 0.05); seg(P(o.u1, va, y0), P(o.u1, v2, y0), P(o.u0, v2, y0), P(o.u0, va, y0), tint(cTunFloor, k1), tint(cTunFloor, k2)); }
        }
        str.quad(P(o.u0, vf + depth, y0), P(o.u1, vf + depth, y0), P(o.u1, vf + depth, y1), P(o.u0, vf + depth, y1), cTunBlack);
        const rows = o.u1 - o.u0 > 10 ? [o.u0 + (o.u1 - o.u0) * 0.3, o.u0 + (o.u1 - o.u0) * 0.7] : [(o.u0 + o.u1) / 2];
        for (const ru of rows) for (let v = vf + 2.5; v < vf + depth - 1.5; v += 5) {
          const [x, z] = W(ru, v + 0.8);
          lit.box(x, z, fx, fz, 0.8, 0.14, y1 - 0.08, y1 - 0.01, cConc);
        }
      }
    }
    const out = [str.mesh(structMat, true), lit.mesh(tunnelLightMat)];
    if (mi.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(mp, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(mu, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(mc, 3));
      g.setAttribute('aPave', new THREE.Float32BufferAttribute(new Float32Array(mp.length / 3), 1));
      g.setIndex(mi);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, terrainMat);
      m.castShadow = true; m.userData.cast = true; m.receiveShadow = true;
      out.push(m);
    }
    return out;
  }

  async function init(x, z, onProgress) {
    const base = TILE_BASE;
    const idx = await (await fetch(`${base}index.json`)).json();
    if (NET_V2) await fetch(`${base}net/index.json`).then((r) => (r.ok ? r.json() : null)).then((q) => { if (q && q.v === 2) q.tiles.forEach((k) => netTiles.add(k)); }).catch(() => {});
    await loadGhsl(base);
    range = idx.range;
    idx.tiles.forEach((k) => available.add(k));
    fetch(`${base}map_overview.json`).then((r) => r.json()).then((d) => { overviewData = d; }).catch(() => {});
    const img = new Image();
    img.onload = () => { overviewImg = img; };
    img.src = `${base}overview.png`;
    lines = await (await fetch(`${base}lines.json`)).json();
    for (const w of lines.water) { const m = waterPoly(w.r, Math.max(0.08, w.y / 10)); if (m) scene.add(m); }
    far = createFarCity(scene, range, base);
    far.setQuality(quality);
    await far.init();
    decks = ((await fetch(`${base}decks.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}))).decks || []).map((b) => ({ ...b, dx: Math.cos(b.ang), dz: Math.sin(b.ang), vx: -Math.sin(b.ang), vz: Math.cos(b.ang) }));
    const rampData = await fetch(`${base}ramps.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    if (import.meta.env.DEV) { // ölçüm için: ?rampa=0 rampa+tüp yok (0.9j hâli), ?tup=0 yalnız tüp yok
      const q = new URLSearchParams(location.search);
      if (q.get('rampa') === '0') { delete rampData.ramps; delete rampData.tubes; }
      if (q.get('tup') === '0') delete rampData.tubes;
    }
    collectTunnelPortals(rampData);
    const ctx = Math.floor(x / TILE), ctz = Math.floor(z / TILE);
    const target = [...available].filter((k) => { const [tx, tz] = k.split('_').map(Number); return Math.abs(tx - ctx) <= 1 && Math.abs(tz - ctz) <= 1; });
    const t0 = performance.now();
    while (performance.now() - t0 < 60000) {
      updateTiles(x, z, 24);
      const done = target.filter((k) => loaded.get(k)?.done).length;
      if (onProgress) onProgress(done, target.length, loaded.size);
      if (done >= target.length) break;
      await new Promise((r) => setTimeout(r, 4));
    }
    asyncWarm = true;
  }

  function isReadyAt(x, z) {
    const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE);
    if (!available.has(`${tx}_${tz}`)) return true;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = `${tx + a}_${tz + b}`; if (available.has(k) && !loaded.get(k)?.done) return false; }
    return true;
  }

  return {
    init, updateTiles, terrainHeightAt, roadAt, segAt, groundAt, streetNameAt, hitsBuilding, findNearestRoad, findSpawnRoad, collectSegments, isReadyAt, nearestRoadDist,
    updateGrass, getLampVersion: () => lampVersion,
    addLoosePoly, removePoly, portals, tubes, onCarriageway, inPassage, carDir, netV2: NET_V2, hitsProp,
    juncs, juncSegs, sigs, juncY, netTiles, reachOf, // v2 yol ağı (salt okunur)
    ramps, getDecks: () => decks, // salt okunur: src/dev/maptest.js (harita doğrulama testleri)
    takeParked(rec) { rec.gone = true; takenParked.add(rec.key); if (rec.poly) removePoly(rec.poly); },
    getLines: () => lines,
    getLoadedCount: () => loaded.size,
    getTotalCount: () => available.size,
    getOverview: () => overviewData,
    getOverviewImage: () => overviewImg,
    getLoadedTiles: () => loaded,
    setWarmup(r, cam) { warmR = r; warmCam = cam; },
    stepLog,
    contextRestored, keepsArrays: KEEP_ARRAYS,
    isPending: () => Boolean(building || queue.length || loading.size || facJob || facQueue.size),
    setQuality(q) {
      quality = Q_WORLD[q] ? q : 'high';
      for (const t of loaded.values()) if (t.done) applyLOD(t);
      updateDynamicLOD(lastPos[0], lastPos[1]);
      if (far) far.setQuality(quality);
    },
    setLightingState(win, lamp, halos) {
      lightState = { win, lamp, halos };
      G.uNight.value = win;
      if (signMat) signMat.emissiveIntensity = 0.04 + win * 0.85; // pilot tabelaları gece ışıklı
      G.uLampI.value = lamp * 8;
      lampBulbMat.emissiveIntensity = 0.02 + lamp * 9;
      haloMat.opacity = halos ? Math.min(0.35, lamp * 0.22) : 0;
      const vis = halos && lamp > 0.08;
      for (const t of loaded.values()) if (t.props) for (const o of t.props.children) if (o.userData.halo) o.visible = vis;
      if (far) far.setNight(win);
    },
  };
}
