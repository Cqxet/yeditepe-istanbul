import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toXZ } from './config.js';

// Meydan ve boş alan dolgusu: bank, kafe, çiçeklik, büfe, çeşme, bahçe, otopark, oyun alanı.

// Gerçek meydanlar: bu bölgelerde boş zemin rastgele seçilmez, taş döşeme meydan olur.
// ll = [[güney enlem, batı boylam], [kuzey enlem, doğu boylam]]. pilot: gerçekçi grafik pilotu (fotoğraf tabanlı malzemeler).
export const SQUARE_ZONES = [
  // pilot: gerçekçi grafik denemesi; geliştirmede ?pilot=0 ile kapatılıp karşılaştırılabilir
  { ad: 'Ortaköy Meydanı', ll: [[41.0468, 29.0254], [41.0483, 29.0278]], pilot: !(import.meta.env.DEV && new URLSearchParams(location.search).get('pilot') === '0') },
].map((zn) => {
  const [xa, za] = toXZ(zn.ll[0][0], zn.ll[0][1]), [xb, zb] = toXZ(zn.ll[1][0], zn.ll[1][1]);
  return { ...zn, x0: Math.min(xa, xb), x1: Math.max(xa, xb), z0: Math.min(za, zb), z1: Math.max(za, zb) };
});
export const zoneAt = (x, z) => SQUARE_ZONES.find((q) => x >= q.x0 && x <= q.x1 && z >= q.z0 && z <= q.z1) || null;

// Boş kentsel zeminin kullanımı (dünya koordinatından belirlenir): 0 avlu, 1 bahçe, 2 otopark, 3 meydan
const h2 = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
export function themeAt(x, z, cls = 0) {
  if (cls === 4 || zoneAt(x, z)) return 3;
  const wx = x + Math.sin(z * 0.043) * 11 + Math.sin(z * 0.017 + 2) * 9, wz = z + Math.sin(x * 0.039 + 1) * 11 + Math.sin(x * 0.015) * 9;
  const r = h2(Math.floor(wx / 52), Math.floor(wz / 52));
  return r < 0.42 ? 1 : r < 0.58 ? 2 : r < 0.78 ? 3 : 0;
}

const C = (hex) => new THREE.Color(hex);
function kit() {
  let parts = [];
  const paint = (g, hex) => {
    g = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    const c = C(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    parts.push(g);
    return g;
  };
  return {
    box(w, h, d, x, y, z, hex, ry = 0, rx = 0) { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); g.translate(x, y, z); return paint(g, hex); },
    cyl(r0, r1, h, x, y, z, hex, seg = 10) { const g = new THREE.CylinderGeometry(r0, r1, h, seg); g.translate(x, y, z); return paint(g, hex); },
    cone(r, h, x, y, z, hex, seg = 8) { const g = new THREE.ConeGeometry(r, h, seg); g.translate(x, y, z); return paint(g, hex); },
    raw: paint,
    done() { const g = mergeGeometries(parts, false); parts = []; return g; },
  };
}

export function createSquareKit() {
  const k = kit(), geo = {};
  // bank: ahşap lata + dökme ayak
  for (let i = 0; i < 4; i++) k.box(1.7, 0.035, 0.085, 0, 0.45, -0.16 + i * 0.105, 0x7d5533);
  for (let i = 0; i < 3; i++) k.box(1.7, 0.085, 0.03, 0, 0.6 + i * 0.11, -0.26 - i * 0.025, 0x7d5533, 0, -0.2);
  for (const x of [-0.7, 0.7]) { k.box(0.05, 0.44, 0.06, x, 0.22, 0.14, 0x22252a); k.box(0.05, 0.9, 0.06, x, 0.42, -0.25, 0x22252a, 0, -0.16); k.box(0.05, 0.04, 0.46, x, 0.42, -0.03, 0x22252a); k.box(0.05, 0.04, 0.4, x, 0.64, -0.04, 0x22252a); }
  geo.bench = k.done();
  // çiçeklik: beton saksı + toprak + çiçek
  k.box(1.5, 0.55, 1.5, 0, 0.275, 0, 0xa9a49a); k.box(1.58, 0.08, 1.58, 0, 0.55, 0, 0xb8b3a8); k.box(1.36, 0.06, 1.36, 0, 0.58, 0, 0x3d2e20);
  for (let i = 0; i < 40; i++) { const x = (h2(i, 1) - 0.5) * 1.2, z = (h2(i, 2) - 0.5) * 1.2, r = h2(i, 3); const g = new THREE.IcosahedronGeometry(0.1 + r * 0.08, 0); g.translate(x, 0.66 + r * 0.14, z); k.raw(g, i % 3 ? [0x3f6a2c, 0x4c7a34, 0x365c28][i % 3] : [0xc9304a, 0xe2b12f, 0xd67ab0, 0xe8e4da][i % 4]); }
  geo.planter = k.done();
  // kafe takımı: şemsiye + masa + 4 sandalye
  for (const [name, a, b] of [['cafeA', 0xa8352d, 0xe9e2d2], ['cafeB', 0x2f5f56, 0xe9e2d2]]) {
    k.cyl(0.03, 0.035, 2.5, 0, 1.25, 0, 0xd5d0c6, 6); k.cyl(0.28, 0.32, 0.08, 0, 0.04, 0, 0x3a3d40, 12);
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * 6.2832, a1 = ((i + 1) / 8) * 6.2832, R = 1.55, g = new THREE.BufferGeometry();
      const p = [0, 2.66, 0, Math.sin(a0) * R, 2.2, Math.cos(a0) * R, Math.sin(a1) * R, 2.2, Math.cos(a1) * R, 0, 2.62, 0, Math.sin(a1) * R, 2.16, Math.cos(a1) * R, Math.sin(a0) * R, 2.16, Math.cos(a0) * R, Math.sin(a0) * R, 2.2, Math.cos(a0) * R, Math.sin(a0) * R, 2.02, Math.cos(a0) * R, Math.sin(a1) * R, 2.02, Math.cos(a1) * R, Math.sin(a0) * R, 2.2, Math.cos(a0) * R, Math.sin(a1) * R, 2.02, Math.cos(a1) * R, Math.sin(a1) * R, 2.2, Math.cos(a1) * R];
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); k.raw(g, i % 2 ? a : b);
    }
    k.cyl(0.4, 0.4, 0.03, 0, 0.73, 0, 0xc9c3b6, 14); k.cyl(0.035, 0.035, 0.7, 0, 0.37, 0, 0x33363a, 6);
    for (let i = 0; i < 4; i++) {
      const an = (i * Math.PI) / 2, x = Math.sin(an) * 0.78, z = Math.cos(an) * 0.78;
      k.box(0.42, 0.04, 0.42, x, 0.45, z, 0x8a6238, an); k.box(0.42, 0.42, 0.04, x + Math.sin(an) * 0.2, 0.7, z + Math.cos(an) * 0.2, 0x8a6238, an);
      for (const [u, v] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) k.box(0.03, 0.45, 0.03, x + u * Math.cos(an) + v * Math.sin(an), 0.225, z - u * Math.sin(an) + v * Math.cos(an), 0x2c2f33);
    }
    geo[name] = k.done();
  }
  // çöp kutusu
  k.cyl(0.24, 0.2, 0.75, 0, 0.45, 0, 0x2f4a3c, 12); k.cyl(0.26, 0.26, 0.06, 0, 0.85, 0, 0x22252a, 12); k.cyl(0.03, 0.03, 0.2, 0, 0.1, 0, 0x22252a, 6);
  geo.bin = k.done();
  // büfe
  k.box(3.0, 2.5, 2.2, 0, 1.25, 0, 0xf0ece2); k.box(3.02, 0.9, 2.22, 0, 0.45, 0, 0xa8281f); k.box(2.4, 1.0, 0.06, 0, 1.6, 1.1, 0x16202a); k.box(2.6, 0.08, 0.5, 0, 1.05, 1.3, 0xc9c3b6);
  k.box(3.3, 0.5, 2.5, 0, 2.75, 0, 0xa8281f); k.box(3.5, 0.05, 1.1, 0, 2.5, 1.55, 0xd9402f, 0, 0.16);
  for (let i = 0; i < 12; i++) k.box(0.16, 0.22, 0.12, -1.0 + (i % 6) * 0.4, 1.25 + Math.floor(i / 6) * 0.35, 1.14, [0xd9402f, 0xe9b52c, 0x2f7d4a, 0x2a5fa8][i % 4]);
  geo.kiosk = k.done();
  // çeşme: sekizgen havuz + iki kase
  k.cyl(3.2, 3.3, 0.6, 0, 0.3, 0, 0xc3bcae, 8); k.cyl(2.9, 2.9, 0.02, 0, 0.56, 0, 0x2f6b78, 8); k.cyl(0.35, 0.5, 1.6, 0, 1.2, 0, 0xcfc8ba, 10); k.cyl(1.2, 0.4, 0.3, 0, 1.75, 0, 0xcfc8ba, 16); k.cyl(1.1, 1.1, 0.02, 0, 1.91, 0, 0x3d7d8a, 16); k.cyl(0.14, 0.2, 0.9, 0, 2.3, 0, 0xcfc8ba, 8); k.cyl(0.55, 0.15, 0.2, 0, 2.75, 0, 0xcfc8ba, 12);
  geo.fountain = k.done();
  // bayrak direği (ay-yıldız)
  k.cyl(0.05, 0.08, 10, 0, 5, 0, 0xdadde0, 8); k.cyl(0.5, 0.6, 0.4, 0, 0.2, 0, 0xb8b3a8, 12);
  k.box(2.7, 1.8, 0.02, 1.42, 8.9, 0, 0xd0121f);
  for (const s of [-1, 1]) {
    const d1 = new THREE.CircleGeometry(0.45, 20), d2 = new THREE.CircleGeometry(0.36, 20);
    if (s < 0) { d1.rotateY(Math.PI); d2.rotateY(Math.PI); }
    d1.translate(0.98, 8.9, s * 0.013); d2.translate(1.1, 8.9, s * 0.016); k.raw(d1, 0xffffff); k.raw(d2, 0xd0121f);
    const st = new THREE.Shape(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.087 : 0.225, a = (i / 10) * 6.2832 + Math.PI; const x = Math.cos(a) * r, y = Math.sin(a) * r; if (i) st.lineTo(x, y); else st.moveTo(x, y); }
    const sg = new THREE.ShapeGeometry(st); if (s < 0) sg.rotateY(Math.PI); sg.translate(1.62, 8.9, s * 0.016); k.raw(sg, 0xffffff);
  }
  geo.flag = k.done();
  // ağaç çukuru çerçevesi
  for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2; k.box(1.7, 0.16, 0.14, Math.sin(a) * 0.78, 0.06, Math.cos(a) * 0.78, 0xb8b3a8, a); }
  k.box(1.42, 0.06, 1.42, 0, 0.03, 0, 0x4a3a2a);
  geo.pit = k.done();
  // çit (bahçe kenarı) 2.4 m
  for (let i = 0; i < 9; i++) k.box(0.04, 0.95, 0.04, -1.1 + i * 0.275, 0.5, 0, 0x2b3a30); k.box(2.4, 0.05, 0.05, 0, 0.9, 0, 0x2b3a30); k.box(2.4, 0.05, 0.05, 0, 0.15, 0, 0x2b3a30);
  geo.fence = k.done();
  // çocuk parkı: kaydırak + salıncak + zemin
  k.box(7, 0.05, 6, 0, 0.03, 0, 0x9c4a38); k.box(1.2, 0.1, 1.2, -1.8, 1.5, 0, 0x2a6db0);
  for (const [x, z] of [[-2.3, -0.5], [-2.3, 0.5], [-1.3, -0.5], [-1.3, 0.5]]) k.box(0.1, 2.6, 0.1, x, 1.3, z, 0xe9b52c);
  k.cone(1.1, 0.8, -1.8, 2.95, 0, 0xc9302c, 4); k.box(0.6, 0.06, 2.4, -1.8, 0.82, 1.55, 0xe04a2f, 0, 0.62); for (let i = 0; i < 5; i++) k.box(0.6, 0.05, 0.08, -2.55, 0.3 + i * 0.28, 0, 0xe9b52c, Math.PI / 2);
  for (const z of [-1.6, 1.6]) { k.box(0.08, 2.5, 0.08, 1.8 - 0.5, 1.2, z, 0x2a6db0, 0, 0); k.box(0.08, 2.5, 0.08, 1.8 + 0.5, 1.2, z, 0x2a6db0); } k.box(0.1, 0.1, 3.4, 1.8, 2.4, 0, 0x2a6db0);
  for (const z of [-0.7, 0.7]) { k.box(0.42, 0.04, 0.2, 1.8, 0.5, z, 0x22252a); for (const x of [-0.18, 0.18]) k.box(0.015, 1.9, 0.015, 1.8 + x, 1.45, z, 0x777b80); }
  geo.play = k.done();
  // çöp konteyneri
  k.box(1.5, 1.0, 1.0, 0, 0.65, 0, 0x2f6b45); k.box(1.54, 0.1, 1.04, 0, 1.2, 0, 0x27573a); for (const [x, z] of [[-0.6, -0.4], [0.6, -0.4], [-0.6, 0.4], [0.6, 0.4]]) k.cyl(0.08, 0.08, 0.12, x, 0.1, z, 0x1b1d20, 8);
  geo.dumpster = k.done();
  // simit arabası: kırmızı gövde, camlı tezgâh, simitler, tekerlek, çatı
  k.box(1.5, 0.62, 0.8, 0, 0.82, 0, 0xb3201f); k.box(1.54, 0.05, 0.84, 0, 1.15, 0, 0xd8b04a); k.box(1.54, 0.05, 0.84, 0, 0.52, 0, 0xd8b04a);
  for (const [x, z] of [[-0.72, -0.36], [0.72, -0.36], [-0.72, 0.36], [0.72, 0.36]]) k.box(0.04, 1.0, 0.04, x, 1.65, z, 0xd8b04a);
  k.box(1.75, 0.06, 1.05, 0, 2.17, 0, 0xb3201f); k.box(1.75, 0.2, 0.03, 0, 2.06, 0.52, 0xf3ead6); k.box(1.75, 0.2, 0.03, 0, 2.06, -0.52, 0xf3ead6);
  for (const x of [-0.5, 0.5]) for (const z of [-0.42, 0.42]) { const g = new THREE.TorusGeometry(0.28, 0.035, 6, 18); g.translate(x, 0.3, z); k.raw(g, 0x22252a); for (let i = 0; i < 4; i++) { const b = new THREE.BoxGeometry(0.52, 0.025, 0.02); b.rotateZ((i * Math.PI) / 4); b.translate(x, 0.3, z); k.raw(b, 0xd8b04a); } }
  for (let i = 0; i < 18; i++) { const g = new THREE.TorusGeometry(0.1, 0.032, 5, 10); g.rotateX(Math.PI / 2 - 0.25); g.translate(-0.55 + (i % 6) * 0.22, 1.22 + Math.floor(i / 12) * 0.06, -0.2 + (Math.floor(i / 6) % 2) * 0.28); k.raw(g, 0x9a5a22); }
  geo.simit = k.done();

  // ---- Gerçekçi grafik pilotu (Ortaköy) eşyaları ----
  // rıhtım korkuluğu, 2 m (yerel x boyunca): siyah dökme demir, dikey parmaklıklar
  k.box(2.0, 0.06, 0.07, 0, 1.0, 0, 0x1c1f1d); k.box(2.0, 0.035, 0.035, 0, 0.18, 0, 0x1c1f1d); k.box(2.0, 0.03, 0.03, 0, 0.82, 0, 0x1c1f1d);
  for (let i = 0; i < 16; i++) k.box(0.018, 0.64, 0.018, -0.94 + i * 0.125, 0.5, 0, 0x1c1f1d);
  k.box(0.07, 1.05, 0.07, -1.0, 0.52, 0, 0x1c1f1d); k.cyl(0.06, 0.05, 0.08, -1.0, 1.08, 0, 0x1c1f1d, 8);
  geo.rail = k.done();
  // klasik lamba: dökme demir taban, yivli direk, kollu çift fener
  k.cyl(0.22, 0.28, 0.5, 0, 0.25, 0, 0x1f2a24, 10); k.cyl(0.16, 0.2, 0.25, 0, 0.62, 0, 0x1f2a24, 10);
  k.cyl(0.06, 0.08, 3.4, 0, 2.4, 0, 0x1f2a24, 8); k.cyl(0.1, 0.07, 0.25, 0, 4.15, 0, 0x1f2a24, 8);
  for (const s of [-1, 1]) {
    k.box(0.7, 0.04, 0.04, s * 0.35, 4.2, 0, 0x1f2a24);
    for (const [u, v] of [[-0.13, -0.13], [0.13, -0.13], [-0.13, 0.13], [0.13, 0.13]]) k.box(0.025, 0.44, 0.025, s * 0.7 + u, 3.95, v, 0x1f2a24);
    k.cone(0.22, 0.2, s * 0.7, 4.26, 0, 0x1f2a24, 4);
  }
  geo.lampOld = k.done();
  // fener camları ayrı: gece yanan ampul malzemesiyle çizilir (world.js → lampBulbMat)
  for (const s of [-1, 1]) k.box(0.24, 0.4, 0.24, s * 0.7, 3.95, 0, 0xffffff);
  geo.lampOldGlass = k.done();
  // tezgâh (bijuteri / hediyelik): örtülü masa, çizgili tente, renkli ürünler
  for (const [name, c1, c2] of [['stallA', 0xb4322a, 0xf1ead8], ['stallB', 0x2b5f8a, 0xf1ead8], ['stallC', 0x2f6a45, 0xe8d9a8]]) {
    k.box(2.0, 0.06, 0.9, 0, 0.85, 0, 0x6b4a2e); k.box(2.04, 0.5, 0.94, 0, 0.6, 0, c1);
    for (const [x, z] of [[-0.95, -0.42], [0.95, -0.42], [-0.95, 0.42], [0.95, 0.42]]) k.box(0.04, 2.2, 0.04, x, 1.1, z, 0x7d7f80);
    for (let i = 0; i < 6; i++) k.box(0.37, 0.04, 1.2, -0.92 + i * 0.37 + 0.185, 2.22 - 0.0, -0.05, i % 2 ? c1 : c2, 0, 0.12);
    for (let i = 0; i < 14; i++) k.box(0.18, 0.05 + h2(i, 7) * 0.1, 0.16, -0.8 + (i % 7) * 0.26, 0.92, -0.2 + Math.floor(i / 7) * 0.32, [0xe0b23a, 0x9a3b8c, 0x2e8fb3, 0xd9532f, 0xeeeeee, 0x3a9a5a][i % 6]);
    geo[name] = k.done();
  }
  // kumpir tezgâhı: beyaz-kırmızı gövde, camlı vitrin, patatesler, tente
  k.box(1.8, 0.95, 0.85, 0, 0.475, 0, 0xf2eee6); k.box(1.82, 0.2, 0.87, 0, 0.1, 0, 0xa8231d); k.box(1.86, 0.05, 0.9, 0, 0.97, 0, 0xc9c3b6);
  k.box(1.7, 0.45, 0.6, 0, 1.22, -0.05, 0xcfe3ea); // cam vitrin
  for (let i = 0; i < 10; i++) { const g = new THREE.SphereGeometry(0.075, 6, 4); g.scale(1.3, 0.8, 1); g.translate(-0.66 + (i % 5) * 0.33, 1.05, -0.2 + Math.floor(i / 5) * 0.28); k.raw(g, 0x9a6a33); }
  for (const x of [-0.85, 0.85]) k.box(0.04, 1.3, 0.04, x, 1.65, 0.4, 0x8a8c8e);
  k.box(2.0, 0.05, 1.1, 0, 2.3, 0.1, 0xb3261f, 0, 0.15);
  geo.kumpir = k.done();
  // kayık: beyaz gövde, mavi şerit, ahşap küpeşte, sivri baş/kıç (yerel x boyunca ~5 m)
  {
    const hull = (y0, y1, w0, col) => { // baş ve kıçta sivrilen gövde katmanı
      const g = new THREE.BufferGeometry(), L = 2.5, B = 1.4, pts = [];
      const prof = [[-L, 0], [-L * 0.62, w0 * 0.86], [0, w0], [L * 0.6, w0 * 0.86], [L, 0]];
      const ring = (y, s) => prof.map(([x, w]) => [x * (y < 0 ? 0.92 : 1), y, w * s]);
      const A = ring(y0, 0.78), Bt = ring(y1, 1);
      for (const sd of [1, -1]) for (let i = 0; i < prof.length - 1; i++) {
        const a = [A[i][0], A[i][1], A[i][2] * sd], b = [A[i + 1][0], A[i + 1][1], A[i + 1][2] * sd], c = [Bt[i + 1][0], Bt[i + 1][1], Bt[i + 1][2] * sd], d2 = [Bt[i][0], Bt[i][1], Bt[i][2] * sd];
        // iki yönde de (malzeme tek taraflı): gövde içten ve dıştan görünsün
        pts.push(...a, ...c, ...b, ...a, ...d2, ...c, ...a, ...b, ...c, ...a, ...c, ...d2);
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.computeVertexNormals(); k.raw(g, col); return B;
    };
    hull(-0.28, 0.12, 0.72, 0xf0ede6); hull(0.12, 0.26, 0.75, 0x2c5f9e); hull(0.26, 0.4, 0.76, 0xf0ede6);
    k.box(3.0, 0.04, 0.95, 0, 0.05, 0, 0x5a3e28); // döşeme
    k.box(0.5, 0.06, 1.3, -0.5, 0.38, 0, 0x7a5434); k.box(0.5, 0.06, 1.3, 0.9, 0.38, 0, 0x7a5434); // oturaklar
    { // küpeşte: gövdenin sivri hattını izler
      const pr = [[-2.5, 0.02], [-1.55, 0.66], [0, 0.76], [1.5, 0.66], [2.5, 0.02]];
      for (const sd of [1, -1]) for (let i = 0; i < pr.length - 1; i++) {
        const [x0, w0] = pr[i], [x1, w1] = pr[i + 1], z0 = w0 * sd, z1 = w1 * sd, L = Math.hypot(x1 - x0, z1 - z0);
        k.box(L + 0.04, 0.05, 0.06, (x0 + x1) / 2, 0.42, (z0 + z1) / 2, 0x6b4a2e, Math.atan2(-(z1 - z0), x1 - x0));
      }
    }
    k.box(0.5, 0.45, 0.6, -1.7, 0.55, 0, 0xe6e2da); // motor kapağı
  }
  geo.kayik = k.done();

  // ---- Sokak eşyası (kaldırım) ----
  // duba: siyah döküm direk, beyaz yansıtıcı bant
  k.cyl(0.065, 0.075, 0.82, 0, 0.41, 0, 0x22262a, 10); k.cyl(0.075, 0.065, 0.06, 0, 0.85, 0, 0x22262a, 10);
  k.cyl(0.071, 0.071, 0.06, 0, 0.68, 0, 0xe8e6df, 10); k.cyl(0.09, 0.1, 0.04, 0, 0.02, 0, 0x22262a, 10);
  geo.bollard = k.done();
  // trafik ışığı: yerel +z karşıdan gelen trafiğe bakar; yolun ortası yerel −x yönünde
  const head = (x, y) => { k.box(0.34, 0.98, 0.24, x, y, 0, 0x1d2023); k.box(0.5, 1.12, 0.03, x, y, -0.13, 0x16181a); for (const yy of [0.3, 0, -0.3]) k.box(0.3, 0.05, 0.16, x, y + yy + 0.14, 0.19, 0x1d2023); };
  const lensGeo = (pts, hex) => { for (const [x, y] of pts) { const g = new THREE.CircleGeometry(0.105, 14); g.translate(x, y, 0.125); k.raw(g, hex); } return k.done(); };
  k.cyl(0.07, 0.09, 3.3, 0, 1.65, 0, 0x2b2f33, 8); k.cyl(0.16, 0.18, 0.3, 0, 0.15, 0, 0x2b2f33, 8); head(0, 2.75);
  k.box(0.22, 0.32, 0.06, 0, 1.45, 0.12, 0x1d2023); // yaya butonu kutusu
  geo.sigS = k.done();
  k.cyl(0.09, 0.12, 5.6, 0, 2.8, 0, 0x2b2f33, 8); k.cyl(0.2, 0.22, 0.3, 0, 0.15, 0, 0x2b2f33, 8); k.box(4.6, 0.12, 0.12, -2.3, 5.45, 0, 0x2b2f33); head(0, 2.75); head(-3.6, 4.85);
  k.box(0.22, 0.32, 0.06, 0, 1.45, 0.12, 0x1d2023);
  geo.sigL = k.done();
  for (const [nm, dy] of [['R', 0.3], ['A', 0], ['G', -0.3]]) {
    geo['sigS_' + nm] = lensGeo([[0, 2.75 + dy]], 0xffffff);
    geo['sigL_' + nm] = lensGeo([[0, 2.75 + dy], [-3.6, 4.85 + dy]], 0xffffff);
  }
  // otobüs durağı: yerel +z yola bakar; arka cam z = −0,68
  for (const [x, z] of [[-1.75, -0.68], [1.75, -0.68], [-1.75, 0.55], [1.75, 0.55]]) k.box(0.07, 2.45, 0.07, x, 1.225, z, 0x3a3f44);
  k.box(3.9, 0.09, 1.75, 0, 2.5, -0.05, 0x3a3f44, 0, -0.05); k.box(3.9, 0.16, 0.05, 0, 2.47, 0.83, 0xc8ccd0);
  k.box(3.4, 1.85, 0.025, 0, 1.25, -0.68, 0x8ea6ae); k.box(3.5, 0.08, 0.05, 0, 0.27, -0.68, 0x3a3f44); k.box(3.5, 0.06, 0.05, 0, 2.2, -0.68, 0x3a3f44);
  k.box(0.025, 1.85, 1.1, -1.75, 1.25, -0.1, 0x8ea6ae);
  k.box(0.16, 1.85, 1.2, 1.78, 1.25, -0.05, 0x2f3437); k.box(0.17, 1.6, 1.0, 1.78, 1.27, -0.05, 0xe9e4d6); // ilan panosu (gece ışıklı değil)
  k.box(2.3, 0.05, 0.4, -0.25, 0.46, -0.42, 0xb7bcc0); k.box(2.3, 0.4, 0.04, -0.25, 0.68, -0.62, 0xb7bcc0);
  for (const x of [-1.2, 0.7]) k.box(0.06, 0.45, 0.35, x, 0.23, -0.42, 0x3a3f44);
  k.cyl(0.04, 0.05, 2.9, 2.35, 1.45, 0.65, 0x9aa0a6, 8); k.box(0.62, 0.45, 0.04, 2.35, 2.75, 0.65, 0x1f5fa6); k.box(0.5, 0.12, 0.045, 2.35, 2.85, 0.65, 0xf2f2ee);
  geo.busStop = k.done();
  for (const g of Object.values(geo)) g.computeBoundingSphere();
  return { geo, mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.04 }) };
}

// ctx: { classAt, localH, free, nearestRoadDist, inClear, place, sRand, addPoly, trees, lamps, park }
export function* fillOpenAreas(d, TILE, ctx) {
  const { classAt, localH, free, nearestRoadDist, inClear, place, sRand, addPoly, trees, lamps, park } = ctx;
  const out = {}, seats = (d.seats = []);
  const add = (type, x, y, z, h, s = 1) => (out[type] ||= []).push([x, y, z, h, s]);
  // klasik lamba: gövde + yanan cam + zemini aydınlatan ışık kaydı (d.sqLights → lamba haritası ve hale)
  const lights = (d.sqLights = []);
  const oldLamp = (x, y, z, h) => { add('lampOld', x, y, z, h); add('lampOldGlass', x, y, z, h); lights.push([x, y, z, h]); };
  const poly = (x, z, h, w, l, top) => { const c = Math.cos(h), s = Math.sin(h), p = []; for (const [u, v] of [[-w, -l], [w, -l], [w, l], [-w, l]]) p.push(x + u * c + v * s, z - u * s + v * c); const q = addPoly(d, new Float32Array(p), top); q.prop = true; };
  const flat = (x, z, r) => { const y = localH(d, x, z); return Math.abs(localH(d, x + r, z) - y) < r * 0.09 + 0.1 && Math.abs(localH(d, x - r, z) - y) < r * 0.09 + 0.1 && Math.abs(localH(d, x, z + r) - y) < r * 0.09 + 0.1 && Math.abs(localH(d, x, z - r) - y) < r * 0.09 + 0.1; };
  const bench = (x, z, h, y = localH(d, x, z)) => {
    add('bench', x, y, z, h);
    poly(x, z, h, 0.85, 0.3, y + 0.8);
    for (const o of [-0.45, 0.45]) { const r = sRand(x * 3.1 + o, z * 2.7); if (r < 0.62) seats.push([x + Math.cos(h) * o + Math.sin(h) * 0.02, y, z - Math.sin(h) * o + Math.cos(h) * 0.02, h, 0, r / 0.62 * 0.999]); }
  };
  // ---- Gerçekçi grafik pilotu: rıhtım şeridi (korkuluk, klasik lamba, denize bakan bank, demirli kayıklar) ----
  // Kıyı, buildShore'daki kıyı çizgisi (d.cl) üzerinde 1,32 m yüksekliğinde taş rıhtım duvarıdır; eşyalar bu çizgiye göre dizilir.
  const pzn = SQUARE_ZONES.find((q) => q.pilot && q.x1 > d.ox && q.x0 < d.ox + TILE && q.z1 > d.oz && q.z0 < d.oz + TILE);
  if (pzn && d.cl) {
    const inZ = (x, z) => x >= pzn.x0 && x <= pzn.x1 && z >= pzn.z0 && z <= pzn.z1;
    const near = (list, x, z, r) => list.some((p) => (p[0] - x) ** 2 + (p[1] - z) ** 2 < r * r);
    const lampsP = [], benchesP = [], boats = [];
    const QY = 1.33;
    for (const q of d.cl) {
      const n = q.length / 2;
      const P = [];
      for (let i = 0; i < n; i++) P.push([d.ox + q[i * 2] / 10, d.oz + q[i * 2 + 1] / 10]);
      let carry = 0;
      for (let i = 1; i < n; i++) {
        const a = P[i - 1], b = P[i];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 0.01) continue;
        const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
        const lx0 = uz, lz0 = -ux; // kara solda: (uz, −ux); deniz: (−uz, ux)
        const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
        const cm = classAt(mx + lx0 * 16, mz + lz0 * 16);
        if (cm === 5 || cm === 2 || cm === 7) { carry = 0; continue; } // doğal kıyı: rıhtım yok
        let w = 0;
        for (const t of [13, 9, 5, 2.5]) { const h = localH(d, mx + lx0 * t, mz + lz0 * t); if (h > 0.3 && h < 4.5) { w = t; break; } }
        const yAt = (x, z, t) => (t <= w ? Math.max(QY, localH(d, x, z)) : localH(d, x, z));
        // korkuluğun yerel x ekseni kıyıya paralel: r = atan2(denizX, denizZ)
        const rot = Math.atan2(-uz, ux);
        for (let s = carry; s < L; s += 1.85) {
          const px = a[0] + ux * s, pz = a[1] + uz * s;
          if (!inZ(px, pz)) continue;
          const rx = px + lx0 * 0.35, rz = pz + lz0 * 0.35;
          const ry = Math.max(QY, localH(d, rx, rz));
          add('rail', rx, ry, rz, rot); poly(rx, rz, rot, 1.0, 0.06, ry + 1.05);
          const lx = px + lx0 * 0.9, lz = pz + lz0 * 0.9;
          if (w >= 1.5 && !near(lampsP, lx, lz, 14) && free(lx, lz, 0.6)) { const ly = yAt(lx, lz, 0.9); lampsP.push([lx, lz]); oldLamp(lx, ly, lz, rot); poly(lx, lz, 0, 0.3, 0.3, ly + 4.4); }
          const bx = px + lx0 * 2.4, bz = pz + lz0 * 2.4;
          if (w >= 3.5 && !near(benchesP, bx, bz, 7) && !near(lampsP, bx, bz, 2.5) && free(bx, bz, 1.2)) { benchesP.push([bx, bz]); bench(bx, bz, rot, yAt(bx, bz, 2.4)); }
          // demirli kayık: kıyıdan 6–10 m açıkta, derin suda
          const off = 6 + sRand(px * 0.7, pz * 0.3) * 4, kx = px - lx0 * off, kz = pz - lz0 * off;
          if (boats.length < 6 && !near(boats, kx, kz, 8) && localH(d, kx, kz) < -0.8 && localH(d, kx - lx0 * 2.5, kz - lz0 * 2.5) < -0.8 && sRand(kx * 1.3, kz) < 0.35) { boats.push([kx, kz]); add('kayik', kx, 0.02, kz, rot + Math.PI / 2 * (sRand(kz, kx) < 0.5 ? 1 : -1) + (sRand(kx, kz) - 0.5) * 0.4); }
        }
        carry = (carry + Math.ceil(Math.max(0, L - carry) / 1.85) * 1.85) - L;
      }
    }
  }

  const STEP = 11;
  const n = Math.floor(TILE / STEP);
  let cnt = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    if ((++cnt & 15) === 0 && (ctx.over ? ctx.over() : cnt % 90 === 0)) yield;
    const gx = d.ox + (i + 0.5) * STEP, gz = d.oz + (j + 0.5) * STEP;
    const r = sRand(gx * 0.31, gz * 0.47), r2 = sRand(gz * 0.53, gx * 0.29), r3 = sRand(gx * 0.71 + 3, gz * 0.19);
    const x = gx + (r - 0.5) * 3, z = gz + (r2 - 0.5) * 3;
    const cls = classAt(x, z);
    if (cls !== 0 && cls !== 4 && cls !== 1) continue;
    const y = localH(d, x, z);
    if (y < 1.3 || inClear(x, z)) continue;
    const rd = nearestRoadDist(x, z, 24);
    if (rd < 4.2 || !free(x, z, 2.4)) continue;
    if (cls === 1) { // park: bank ve çiçeklik serpiştir
      if (r3 < 0.16 && flat(x, z, 2)) bench(x, z, r * 6.28);
      else if (r3 < 0.2 && flat(x, z, 4) && free(x, z, 4.5) && place(x, z, 90)) { add('play', x, y, z, r * 6.28); poly(x, z, 0, 0.1, 0.1, y); }
      else if (r3 < 0.36) trees.push([x, y - 0.15, z, r * 6.28, 0.8 + r2 * 0.5]);
      continue;
    }
    const th = themeAt(x, z, cls);
    if (th === 1) { // bahçe: ağaç + çalı + bank
      if (r3 < 0.5) trees.push([x, y - 0.15, z, r * 6.28, 0.62 + r2 * 0.5]);
      for (let q = 0; q < 3; q++) { const bx = x + (sRand(x + q, z) - 0.5) * 8, bz = z + (sRand(z, x + q) - 0.5) * 8; if (nearestRoadDist(bx, bz, 6) > 3 && free(bx, bz, 0.8)) trees.push([bx, localH(d, bx, bz) - 0.95, bz, r * 6.28 + q, 0.26 + sRand(bx, bz) * 0.12]); }
      if (r3 > 0.8 && flat(x, z, 2)) bench(x, z, r * 6.28);
    } else if (th === 2) { // otopark
      const hd = Math.floor(sRand(Math.floor(gx / 52), Math.floor(gz / 52)) * 4) * 0.4;
      if (!flat(x, z, 4)) { if (r3 < 0.5) trees.push([x, y - 0.15, z, r * 6.28, 0.7 + r2 * 0.4]); continue; }
      for (let q = -1; q <= 1; q++) {
        const cx = gx + Math.cos(hd) * q * 2.9, cz = gz - Math.sin(hd) * q * 2.9;
        if (sRand(cx, cz) > 0.72 || nearestRoadDist(cx, cz, 8) < 3.6 || !free(cx, cz, 2.6)) continue;
        park(cx, localH(d, cx, cz) + 0.02, cz, hd + (sRand(cz, cx) > 0.5 ? Math.PI : 0), sRand(cx * 1.7, cz));
      }
    } else if (th === 3) { // meydan
      const k = (i + j * 2) % 6;
      const fl = flat(x, z, 2.5);
      if (!fl) { if (r3 < 0.6) trees.push([x, y - 0.15, z, r * 6.28, 0.7 + r2 * 0.4]); continue; }
      // pilot (Ortaköy): fıskiye/büfe/bayrak yerine tezgâh sıraları, kumpir tezgâhları, ağaç + bank
      if (zoneAt(x, z)?.pilot) {
        const k2 = (i * 3 + j * 5) % 7, hd = Math.round(r * 4) * (Math.PI / 2), ch = Math.cos(hd), sh = Math.sin(hd);
        if (k2 === 0 || k2 === 3 || k2 === 5) { // tezgâh sırası (2–3 tezgâh), arkasında satıcı
          for (let q = -1; q <= 1; q++) {
            const cx = x + ch * q * 2.25, cz = z - sh * q * 2.25;
            if (!free(cx, cz, 1.3) || sRand(cx * 1.3, cz) > 0.85) continue;
            const cy = localH(d, cx, cz);
            add(['stallA', 'stallB', 'stallC'][(i + j + q + 3) % 3], cx, cy, cz, hd); poly(cx, cz, hd, 1.05, 0.6, cy + 2.3);
            if (sRand(cz, cx * 2.1) < 0.7) seats.push([cx - sh * 0.95, cy, cz - ch * 0.95, hd, 1, sRand(cx * 5, cz * 7)]);
          }
        } else if (k2 === 1 && free(x, z, 1.6)) { // kumpir tezgâhı + satıcı
          add('kumpir', x, y, z, hd); poly(x, z, hd, 0.95, 0.5, y + 2.3);
          seats.push([x - sh * 0.9, y, z - ch * 0.9, hd, 1, r2]);
        } else if (k2 === 2 || k2 === 6) { // ağaç + iki bank
          add('pit', x, y, z, 0); trees.push([x, y - 0.1, z, r * 6.28, 0.8 + r2 * 0.35]);
          bench(x + 1.7, z, Math.PI / 2); bench(x - 1.7, z, -Math.PI / 2);
        } else if (free(x, z, 0.8)) { oldLamp(x, y, z, hd); poly(x, z, 0, 0.3, 0.3, y + 4.4); add('bin', x + 0.9, y, z, 0); }
        continue;
      }
      const near = rd < 14;
      if (place(x, z, 120) && rd > 9 && free(x, z, 5)) { add('fountain', x, y, z, 0); poly(x, z, 0, 2.6, 2.6, y + 0.7); for (let q = 0; q < 4; q++) { const a = q * 1.5708 + 0.78; bench(x + Math.sin(a) * 5.4, z + Math.cos(a) * 5.4, a + Math.PI); } } else if (place(x, z, 150) && near) { add('kiosk', x, y, z, r * 6.28); poly(x, z, r * 6.28, 1.5, 1.1, y + 2.6); seats.push([x + Math.sin(r * 6.28) * 2.4, y, z + Math.cos(r * 6.28) * 2.4, r * 6.28 + Math.PI, 1, r2]); } else if (place(x, z, 200)) add('flag', x, y, z, r * 6.28); else if (k === 0 || k === 3 || (k === 1 && !near)) {
        add('pit', x, y, z, 0); trees.push([x, y - 0.1, z, r * 6.28, 0.75 + r2 * 0.4]);
        if (r3 < 0.5) bench(x + 1.7, z, Math.PI / 2); if (r3 > 0.4) bench(x - 1.7, z, -Math.PI / 2);
      } else if (k === 1 && near && r3 < 0.75) {
        for (const [u, v] of [[-1.9, 0], [1.9, 0.6]]) {
          const cx = x + u, cz = z + v, cy = localH(d, cx, cz);
          if (!free(cx, cz, 1.4)) continue;
          add(r2 < 0.5 ? 'cafeA' : 'cafeB', cx, cy, cz, 0);
          poly(cx, cz, 0, 0.35, 0.35, cy + 0.8);
          for (let q = 0; q < 4; q++) { const s = sRand(cx * 5 + q, cz * 3); if (s < 0.6) { const a = q * 1.5708; seats.push([cx + Math.sin(a) * 0.78, cy, cz + Math.cos(a) * 0.78, a + Math.PI, 0, s / 0.6 * 0.999]); } }
        }
      } else if (k === 2) { add('planter', x, y, z, r * 0.3); poly(x, z, 0, 0.75, 0.75, y + 0.6); if (r3 < 0.6) bench(x, z + 1.7, 0); add('bin', x + 1.5, localH(d, x + 1.5, z + 1), z + 1, 0); } else if (k === 4 && r3 < 0.7) { // ayakta sohbet
        const a = r * 6.28, m = r2 < 0.4 ? 3 : 2;
        for (let q = 0; q < m; q++) { const b = a + (q / m) * 6.283, px = x + Math.sin(b) * 0.62, pz = z + Math.cos(b) * 0.62; seats.push([px, localH(d, px, pz), pz, b + Math.PI, 1, sRand(px * 7, pz * 3)]); }
      } else if (place(x, z, 24)) lamps.push([x, y, z, r * 6.28]);
      else if (r3 < 0.55) { add('planter', x, y, z, 0.4); poly(x, z, 0, 0.75, 0.75, y + 0.6); bench(x + 1.8, z, Math.PI / 2); bench(x - 1.8, z, -Math.PI / 2); }
    } else { // avlu
      if (r3 < 0.22) trees.push([x, y - 0.15, z, r * 6.28, 0.55 + r2 * 0.4]);
      else if (r3 < 0.28 && rd < 12 && flat(x, z, 1.5)) { add('dumpster', x, y, z, r * 6.28); poly(x, z, r * 6.28, 0.75, 0.5, y + 1.2); } else if (r3 < 0.5) trees.push([x, y - 0.95, z, r * 6.28, 0.26 + r2 * 0.14]);
      else if (r3 > 0.94 && flat(x, z, 2)) bench(x, z, r * 6.28);
    }
  }
  return out;
}
