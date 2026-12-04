import * as THREE from 'three';
import { masonryMaterial } from './gfx/materials.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Yerel çerçeve: +x = ana eksen (u), +z = enine (v), y = yukarı. Taban y=0 arazi seviyesi.
// Konumlar ORIGIN (41.0054, 28.9768)'e göre metre cinsinden (x doğu, z güney).

const M = {
  ocher: new THREE.MeshStandardMaterial({ color: 0xc98967, roughness: 0.85, metalness: 0.04 }),
  ocherDark: new THREE.MeshStandardMaterial({ color: 0xb17355, roughness: 0.88, metalness: 0.04 }),
  cream: new THREE.MeshStandardMaterial({ color: 0xeee4d2, roughness: 0.82, metalness: 0.04 }),
  stone: new THREE.MeshStandardMaterial({ color: 0xd6cebf, roughness: 0.84, metalness: 0.04 }),
  stoneDark: new THREE.MeshStandardMaterial({ color: 0xb6aa95, roughness: 0.88, metalness: 0.04 }),
  lead: new THREE.MeshStandardMaterial({ color: 0x9aa2a6, roughness: 0.55, metalness: 0.35 }),
  leadDark: new THREE.MeshStandardMaterial({ color: 0x5c6670, roughness: 0.52, metalness: 0.4 }),
  galata: new THREE.MeshStandardMaterial({ color: 0xc8b191, roughness: 0.88, metalness: 0.04 }),
  granite: new THREE.MeshStandardMaterial({ color: 0xc49582, roughness: 0.72, metalness: 0.08 }),
  marble: new THREE.MeshStandardMaterial({ color: 0xe9e4da, roughness: 0.65, metalness: 0.06 }),
  greenDome: new THREE.MeshStandardMaterial({ color: 0x4c7a6b, roughness: 0.5, metalness: 0.3 }),
  window: new THREE.MeshStandardMaterial({ color: 0x2f2a24, roughness: 0.35, metalness: 0.2, emissive: 0xffb85c, emissiveIntensity: 0.25 }),
  gold: new THREE.MeshStandardMaterial({ color: 0xe6be53, roughness: 0.3, metalness: 0.75, emissive: 0x5c3e08, emissiveIntensity: 0.4 }),
  uplight: new THREE.MeshStandardMaterial({ color: 0xffe4aa, emissive: 0xffc66e, emissiveIntensity: 1.0, roughness: 0.4 }),
  bridgeCable: new THREE.MeshStandardMaterial({ color: 0xd8dde4, roughness: 0.5, metalness: 0.5, emissive: 0xff8c5a, emissiveIntensity: 0.4 }),
  bridgeTower: new THREE.MeshStandardMaterial({ color: 0xced6e0, roughness: 0.6, metalness: 0.35, emissive: 0x4466cc, emissiveIntensity: 0.2 }),
  glassTower: new THREE.MeshStandardMaterial({ color: 0x9fb4c4, roughness: 0.25, metalness: 0.5, side: THREE.DoubleSide }),
  bronze: new THREE.MeshStandardMaterial({ color: 0x4f5a45, roughness: 0.5, metalness: 0.6 }),
  concrete: new THREE.MeshStandardMaterial({ color: 0xbdbab3, roughness: 0.9 }),
  pitch: new THREE.MeshStandardMaterial({ color: 0x3f8a3a, roughness: 0.95 }),
  seatRed: new THREE.MeshStandardMaterial({ color: 0xa3222b, roughness: 0.85 }),
  seatBlack: new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.85 }),
  seatNavy: new THREE.MeshStandardMaterial({ color: 0x1c2f66, roughness: 0.85 }),
  seatGrey: new THREE.MeshStandardMaterial({ color: 0x8c939b, roughness: 0.85 }),
  rock: new THREE.MeshStandardMaterial({ color: 0x7d7870, roughness: 0.95 }),
  // Ortaköy Camii taşı: gece projektörle aydınlatılan beyaz cephe (yalnızca bu yapıda)
  floodStone: new THREE.MeshStandardMaterial({ color: 0xe9e4da, roughness: 0.65, metalness: 0.06, emissive: 0xffe9c8, emissiveIntensity: 0 }),
};

for (const [k, bw, bh, m] of [['ocher', 0, 0, 1], ['ocherDark', 0, 0, 1], ['cream', 0, 0, 0.8], ['stone', 0.95, 0.42, 0.9], ['stoneDark', 0.95, 0.42, 1], ['lead', 0, 0, 0.7], ['leadDark', 0, 0, 0.7], ['galata', 0.6, 0.32, 1], ['granite', 0.9, 0.5, 0.8], ['marble', 1.1, 0.5, 0.5], ['floodStone', 1.1, 0.5, 0.5], ['greenDome', 0, 0, 0.8], ['concrete', 0, 0, 0.9], ['rock', 0, 0, 1], ['bridgeTower', 0, 0, 0.35]]) masonryMaterial(M[k], bw, bh, m);

export function setLandmarkNightGlow(v) {
  const intensity = v * v * v; // gün batımında ışıklar henüz soluk
  M.window.emissiveIntensity = 0.08 + intensity * 1.1;
  M.uplight.emissiveIntensity = 0.1 + intensity * 2.2;
  M.gold.emissiveIntensity = 0.15 + intensity * 0.85;
  M.bridgeCable.emissiveIntensity = 0.05 + intensity * 1.8;
  M.bridgeTower.emissiveIntensity = 0.05 + intensity * 1.1;
  M.floodStone.emissiveIntensity = intensity * 0.045;
}

function add(g, mesh, x, y, z) {
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  g.add(mesh);
  return mesh;
}
const box = (g, w, h, d, x, y, z, mat) => add(g, new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat), x, y + h / 2, z);
const cyl = (g, rTop, rBot, h, x, y, z, mat, seg = 24) => add(g, new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), mat), x, y + h / 2, z);
function dome(g, r, x, y, z, mat, sy = 1) {
  const m = add(g, new THREE.Mesh(new THREE.SphereGeometry(r, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2), mat), x, y, z);
  m.scale.y = sy;
  return m;
}
const cone = (g, r, h, x, y, z, mat, seg = 18) => add(g, new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), mat), x, y + h / 2, z);

function minaret(g, x, z, height, balconies, shaftMat, capMat, r = 1.5) {
  box(g, r * 3.4, 9.5, r * 3.4, x, 0, z, shaftMat);
  cyl(g, r, r * 1.25, height - 9.5, x, 9.5, z, shaftMat, 16);
  for (const by of balconies) {
    cyl(g, r * 2.0, r * 1.65, 1.0, x, by, z, shaftMat, 16);
    cyl(g, r * 1.95, r * 1.95, 0.2, x, by + 1.0, z, M.uplight, 16);
  }
  cyl(g, r * 1.22, r * 1.22, 2.8, x, height - 2.8, z, shaftMat, 16);
  cone(g, r * 1.35, 8.2, x, height, z, capMat, 16);
  cyl(g, 0.14, 0.14, 2.6, x, height + 8.2, z, M.gold, 8);
}

// ---------- 1. Ayasofya-i Kebir Cami-i Şerifi ----------
function ayasofya() {
  const g = new THREE.Group();
  box(g, 92, 14, 78, 0, -14, 0, M.ocherDark);
  box(g, 76, 22, 66, 0, 0, 0, M.ocher);
  box(g, 68, 36, 42, 0, 0, 0, M.ocher);
  for (const z of [-33.1, 33.1]) for (const y of [10, 20]) box(g, 76.4, 1.2, 0.4, 0, y, z, M.cream);
  for (const z of [-21.1, 21.1]) {
    box(g, 68.4, 1.4, 0.4, 0, 27, z, M.cream);
    for (let i = -4; i <= 4; i++) box(g, 3, 5, 0.4, i * 7, 29.5, z, M.window);
  }
  for (const z of [-33.1, 33.1]) for (let i = -5; i <= 5; i++) box(g, 2.4, 4.5, 0.4, i * 6.5, 13, z, M.window);
  box(g, 14, 17, 62, -45, 0, 0, M.ocherDark);
  box(g, 42, 40, 42, 0, 0, 0, M.ocher);
  for (const [x, z] of [[-20, -38], [20, -38], [-20, 38], [20, 38], [0, -37], [0, 37]]) box(g, 10, 30, 8, x, 0, z, M.ocherDark);
  for (const z of [-24, 24]) { box(g, 12, 32, 12, -33, 0, z, M.ocherDark); box(g, 12, 32, 12, 33, 0, z, M.ocherDark); }
  cyl(g, 12, 12, 20, 38, 0, 0, M.ocher);
  dome(g, 12, 38, 20, 0, M.lead, 0.85);
  cyl(g, 15.5, 16.5, 6.2, 0, 40, 0, M.cream, 36);
  cyl(g, 15.7, 15.7, 1.6, 0, 42.2, 0, M.window, 36);
  dome(g, 15.5, 0, 46.2, 0, M.lead, 0.82);
  cyl(g, 0.25, 0.25, 4.5, 0, 58.6, 0, M.gold, 8);
  for (const x of [-24, 24]) { cyl(g, 15.4, 15.6, 36, x, 0, 0, M.ocher, 32); cyl(g, 15.7, 15.7, 2.2, x, 30.5, 0, M.window, 32); cyl(g, 15.9, 15.9, 0.9, x, 35.4, 0, M.cream, 32); dome(g, 15.5, x, 36.2, 0, M.lead, 0.72); }
  for (const [x, z] of [[-33, -24], [-33, 24], [33, -24], [33, 24]]) dome(g, 7, x, 32, z, M.lead, 0.75);
  minaret(g, 50, -43, 58, [38], M.ocher, M.leadDark, 2.2);
  minaret(g, 50, 43, 58, [38], M.ocher, M.leadDark, 2.2);
  minaret(g, -52, -43, 62, [42], M.cream, M.leadDark, 1.7);
  minaret(g, -52, 43, 62, [42], M.cream, M.leadDark, 1.7);
  return g;
}

// ---------- 2. Sultanahmet Camii (Mavi Cami — 6 Minare) ----------
function sultanahmet() {
  const g = new THREE.Group();
  box(g, 64, 12, 64, 0, -12, 0, M.stoneDark);
  box(g, 58, 17, 58, 0, 0, 0, M.stone);
  for (const s of [-1, 1]) {
    for (let i = -3; i <= 3; i++) {
      box(g, 3.2, 5, 0.4, i * 7.5, 3, s * 29.1, M.window);
      box(g, 3.2, 5, 0.4, i * 7.5, 10, s * 29.1, M.window);
      box(g, 0.4, 5, 3.2, s * 29.1, 3, i * 7.5, M.window);
      box(g, 0.4, 5, 3.2, s * 29.1, 10, i * 7.5, M.window);
    }
    box(g, 58.6, 0.9, 0.4, 0, 7.8, s * 29.1, M.cream);
    box(g, 0.4, 0.9, 58.6, s * 29.1, 7.8, 0, M.cream);
  }
  for (const [x, z] of [[-23, -23], [-23, 23], [23, -23], [23, 23]]) {
    cyl(g, 5.2, 5.6, 9, x, 17, z, M.stone, 20);
    dome(g, 5.4, x, 26, z, M.lead, 0.9);
  }
  for (const [x, z] of [[-20, 0], [20, 0], [0, -20], [0, 20]]) dome(g, 13.5, x, 17, z, M.lead, 0.9);
  cyl(g, 13.6, 14.2, 8, 0, 17, 0, M.stone, 36);
  cyl(g, 13.8, 13.8, 1.8, 0, 20.2, 0, M.window, 36);
  dome(g, 13.6, 0, 25, 0, M.lead, 1.15);
  cyl(g, 0.24, 0.24, 4.5, 0, 40.5, 0, M.gold, 8);

  const cx = -58;
  box(g, 6, 8, 66, cx - 27, 0, 0, M.stone);
  box(g, 54, 8, 6, cx, 0, -30, M.stone);
  box(g, 54, 8, 6, cx, 0, 30, M.stone);
  for (let i = 0; i < 9; i++) {
    const t = -30 + i * 7.5;
    dome(g, 3.2, cx - 27, 8, t, M.lead, 0.8);
    if (i < 7) {
      dome(g, 3.2, cx - 24 + i * 7.5, 8, -30, M.lead, 0.8);
      dome(g, 3.2, cx - 24 + i * 7.5, 8, 30, M.lead, 0.8);
    }
  }
  box(g, 54, 0.5, 54, cx, 0, 0, M.stoneDark);
  cyl(g, 3.4, 3.6, 3, cx, 0, 0, M.stone, 8);
  dome(g, 3.6, cx, 3, 0, M.lead, 0.9);

  const B = [30, 40, 48];
  minaret(g, 31, -31, 62, B, M.stone, M.leadDark, 1.6);
  minaret(g, 31, 31, 62, B, M.stone, M.leadDark, 1.6);
  minaret(g, -31, -31, 62, B, M.stone, M.leadDark, 1.6);
  minaret(g, -31, 31, 62, B, M.stone, M.leadDark, 1.6);
  minaret(g, cx - 27, -33, 50, [28, 38], M.stone, M.leadDark, 1.5);
  minaret(g, cx - 27, 33, 50, [28, 38], M.stone, M.leadDark, 1.5);
  return g;
}

// ---------- 3. Galata Kulesi ----------
function galata() {
  const g = new THREE.Group();
  cyl(g, 9.2, 10.2, 14, 0, -14, 0, M.galata, 36);
  cyl(g, 8.6, 9.2, 44, 0, 0, 0, M.galata, 36);
  for (const y of [8, 17, 26, 35]) cyl(g, 8.75, 8.75, 0.55, 0, y, 0, M.stoneDark, 36);
  // Kemerli taş pencere girintileri
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const m = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.8, 0.4), M.window);
    m.position.set(Math.cos(a) * 8.65, 31, Math.sin(a) * 8.65);
    m.rotation.y = -a + Math.PI / 2;
    g.add(m);
  }
  cyl(g, 10.5, 9.0, 2.3, 0, 44, 0, M.stone, 36);
  cyl(g, 10.7, 10.7, 0.85, 0, 46.3, 0, M.stoneDark, 36);
  cyl(g, 10.75, 10.75, 0.25, 0, 47.15, 0, M.uplight, 36); // gece seyir balkonu ışığı
  cyl(g, 7.4, 7.6, 13, 0, 46.3, 0, M.galata, 36);
  cyl(g, 7.75, 7.75, 2.6, 0, 51, 0, M.window, 36);
  cyl(g, 8.2, 7.6, 1.2, 0, 59.3, 0, M.stone, 36);
  cone(g, 8.5, 12.5, 0, 60.5, 0, M.leadDark, 36);
  cyl(g, 0.18, 0.18, 3.6, 0, 73, 0, M.gold, 8);
  return g;
}

// ---------- 4. Yeni Cami (Eminönü Meydanı) ----------
function yeniCami() {
  const g = new THREE.Group();
  box(g, 46, 10, 46, 0, -10, 0, M.stoneDark);
  box(g, 42, 15, 42, 0, 0, 0, M.stone);
  for (const s of [-1, 1]) {
    for (let i = -2; i <= 2; i++) {
      box(g, 2.8, 4.2, 0.35, i * 6.5, 3.5, s * 21.1, M.window);
      box(g, 0.35, 4.2, 2.8, s * 21.1, 3.5, i * 6.5, M.window);
    }
  }
  for (const [x, z] of [[-15, 0], [15, 0], [0, -15], [0, 15]]) dome(g, 10.2, x, 15, z, M.lead, 0.92);
  for (const [x, z] of [[-16, -16], [-16, 16], [16, -16], [16, 16]]) dome(g, 4.8, x, 15, z, M.lead, 0.9);
  cyl(g, 10.2, 10.8, 6.5, 0, 15, 0, M.stone, 32);
  cyl(g, 10.4, 10.4, 1.5, 0, 17.5, 0, M.window, 32);
  dome(g, 10.2, 0, 21.5, 0, M.lead, 1.12);
  cyl(g, 0.2, 0.2, 3.5, 0, 32.8, 0, M.gold, 8);
  minaret(g, 23, -22, 52, [24, 34, 42], M.stone, M.leadDark, 1.35);
  minaret(g, 23, 22, 52, [24, 34, 42], M.stone, M.leadDark, 1.35);
  return g;
}

// ---------- Ortaköy (Büyük Mecidiye) Camii — gerçekçi grafik pilotu ----------
// Plan (TDV İslâm Ansiklopedisi): ~12,25 m kare harim, pandantifli sağır kasnak üzerinde tek kubbe; kuzeyde (kara yanı)
// iki katlı hünkâr kasrı; kasrın harime bitiştiği köşelerde iki ince tek şerefeli minare. Neo-barok cephelerde iki sıra
// kemerli pencere ve her cephenin büyük kemerinde yelpaze biçimli dev pencere. Yerel +x (u) kıbleye/denize bakar.
// Parçalar malzemeye göre tek meshte birleştirilir (yapı başına ~5 çizim çağrısı).
function ortakoyCami() {
  const g = new THREE.Group();
  const parts = new Map();
  const put = (geo, mat) => {
    const q = geo.index ? geo.toNonIndexed() : geo;
    if (q !== geo) geo.dispose();
    (parts.get(mat) || parts.set(mat, []).get(mat)).push(q);
    return q;
  };
  const B = (w, h, d, x, y, z, mat, ry = 0) => { const q = new THREE.BoxGeometry(w, h, d); if (ry) q.rotateY(ry); q.translate(x, y + h / 2, z); put(q, mat); };
  const C = (r0, r1, h, x, y, z, mat, seg = 16) => { const q = new THREE.CylinderGeometry(r0, r1, h, seg); q.translate(x, y + h / 2, z); put(q, mat); };
  const S = (r, x, y, z, mat, sy = 1, seg = 12) => { const q = new THREE.SphereGeometry(r, seg, Math.max(4, seg >> 1)); q.scale(1, sy, 1); q.translate(x, y, z); put(q, mat); };
  const ST = M.floodStone, SD = M.stoneDark, LD = M.lead, GL = M.window, AU = M.gold;

  // kemerli şekil: taban y0, genişlik w, toplam yükseklik h (üst yarım daire)
  const arch = (w, h, y0 = 0, P = new THREE.Shape()) => { const r = w / 2; P.moveTo(-r, y0); P.lineTo(r, y0); P.lineTo(r, y0 + h - r); P.absarc(0, y0 + h - r, r, 0, Math.PI, false); P.lineTo(-r, y0); return P; };
  // cephe çerçevesi: X cephe boyunca, Y yukarı, Z dışarı. side = [nx, nz, merkezX, merkezZ]
  const onFace = (geo, side, x, y, z) => {
    geo.translate(x, y, z);
    geo.rotateY(Math.atan2(side[0], side[1]));
    geo.translate(side[2], 0, side[3]);
    return geo;
  };
  const fBox = (side, w, h, d, x, y, z, mat) => put(onFace(new THREE.BoxGeometry(w, h, d), side, x, y + h / 2, z), mat);
  const fCyl = (side, r, h, x, y, z, mat, seg = 10) => put(onFace(new THREE.CylinderGeometry(r, r * 1.05, h, seg), side, x, y + h / 2, z), mat);
  // kemerli pencere: cam + çıkıntılı söve + kayıt + denizlik + kilit taşı
  const win = (side, x, y, w, h, opt = {}) => {
    put(onFace(new THREE.ShapeGeometry(arch(w, h), 8), side, x, y, 0.03), GL);
    const fr = arch(w + 0.42, h + 0.33, -0.12);
    fr.holes.push(arch(w, h, 0, new THREE.Path()));
    put(onFace(new THREE.ExtrudeGeometry(fr, { depth: 0.16, bevelEnabled: false, curveSegments: 8 }), side, x, y, 0), ST);
    fBox(side, 0.07, h - w / 2, 0.07, x, y, 0.06, ST);
    fBox(side, w, 0.07, 0.07, x, y + h - w / 2, 0.06, ST);
    if (opt.mid) fBox(side, w, 0.06, 0.07, x, y + (h - w / 2) * 0.45, 0.06, ST);
    fBox(side, w + 0.8, 0.16, 0.36, x, y - 0.16, 0.05, ST);
    fBox(side, 0.36, 0.5, 0.26, x, y + h - 0.12, 0.05, ST);
  };
  // dikdörtgen pencere (kasr): söve + alınlık kornişi
  const rwin = (side, x, y, w, h) => {
    fBox(side, w, h, 0.05, x, y, 0.02, GL);
    fBox(side, w + 0.36, 0.16, 0.18, x, y + h, 0.04, ST); fBox(side, w + 0.36, 0.14, 0.3, x, y - 0.14, 0.04, ST);
    for (const s of [-1, 1]) fBox(side, 0.18, h, 0.16, x + s * (w / 2 + 0.09), y, 0.03, ST);
    fBox(side, w + 0.7, 0.2, 0.34, x, y + h + 0.42, 0.04, ST); // alınlık
    fBox(side, 0.07, h, 0.06, x, y, 0.05, ST);
  };
  // sütun: kaide + gövde + başlık
  const column = (side, x, y0, h, z = 0.35, r = 0.32) => {
    fBox(side, 0.9, 1.4, 0.9, x, y0, z - 0.1, ST);
    fCyl(side, r, h - 2.0, x, y0 + 1.4, z, ST, 12);
    fBox(side, 0.95, 0.6, 0.95, x, y0 + h - 0.6, z - 0.1, ST);
  };

  // ---- harim: dış ölçü 16 × 16 m, u ∈ [2, 18]
  const HU = 10, HH = 12.5, W2 = 8;
  B(17.2, 4.0, 17.2, HU, -3, 0, SD); // kaide
  B(16, HH + 3, 16, HU, -3, 0, ST);
  B(16.5, 0.32, 16.5, HU, 6.4, 0, ST); // kat silmesi
  B(16.7, 0.55, 16.7, HU, HH, 0, ST); B(17.3, 0.35, 17.3, HU, HH + 0.55, 0, ST); // saçak kornişi
  B(15.9, 0.2, 15.9, HU, HH + 0.9, 0, LD); // dam
  const hallSides = [[1, 0, HU + W2, 0], [0, 1, HU, W2], [0, -1, HU, -W2], [-1, 0, HU - W2, 0]];
  for (const sd of hallSides) {
    const back = sd[0] === -1; // kasr tarafı: alt kısım kasrın içinde
    if (!back) {
      for (const x of [-4.3, 0, 4.3]) { win(sd, x, 1.6, 1.9, 4.0, { mid: true }); win(sd, x, 7.4, 1.7, 3.6); }
      for (const x of [-2.15, 2.15]) column(sd, x, 0.6, HH - 0.6);
      fBox(sd, 3.0, 0.9, 0.3, 0, 11.4, 0.05, ST); // kitabe panosu
    }
    // büyük kemer: kalkan duvarı + kemer silmesi + yelpaze pencere
    const R = 6.2, y0 = HH + 0.9;
    const tym = new THREE.Shape(); tym.moveTo(-R, 0); tym.absarc(0, 0, R, 0, Math.PI, false); tym.lineTo(-R, 0);
    put(onFace(new THREE.ExtrudeGeometry(tym, { depth: 0.9, bevelEnabled: false, curveSegments: 20 }), sd, 0, y0, -0.9), ST);
    const ring = new THREE.Shape(); ring.moveTo(-R - 0.7, 0); ring.absarc(0, 0, R + 0.7, Math.PI, 0, true); ring.lineTo(R, 0); ring.absarc(0, 0, R, 0, Math.PI, false); ring.lineTo(-R - 0.7, 0);
    put(onFace(new THREE.ExtrudeGeometry(ring, { depth: 0.35, bevelEnabled: false, curveSegments: 20 }), sd, 0, y0, -0.1), ST);
    const fan = new THREE.Shape(); const r2 = 4.4; fan.moveTo(-r2, 0); fan.absarc(0, 0, r2, 0, Math.PI, false); fan.lineTo(-r2, 0);
    put(onFace(new THREE.ShapeGeometry(fan, 16), sd, 0, y0 + 0.35, 0.03), GL);
    for (let i = 1; i < 6; i++) { const a = (i / 6) * Math.PI, q = new THREE.BoxGeometry(0.12, r2, 0.1); q.translate(0, r2 / 2, 0); q.rotateZ(a - Math.PI / 2); put(onFace(q, sd, 0, y0 + 0.35, 0.06), ST); }
    const inner = new THREE.Shape(); inner.moveTo(2.0, 0); inner.absarc(0, 0, 2.0, 0, Math.PI, false); inner.lineTo(-1.88, 0); inner.absarc(0, 0, 1.88, Math.PI, 0, true); inner.lineTo(2.0, 0);
    put(onFace(new THREE.ExtrudeGeometry(inner, { depth: 0.1, bevelEnabled: false, curveSegments: 12 }), sd, 0, y0 + 0.35, 0.04), ST);
    fBox(sd, 2 * r2 + 0.4, 0.3, 0.3, 0, y0 + 0.1, 0.05, ST);
  }
  // köşe payeleri ve tepelerinde fenerli kuleler
  for (const u of [HU - W2, HU + W2]) for (const v of [-W2, W2]) {
    B(2.3, HH + 4, 2.3, u, -3, v, ST);
    B(2.6, 0.45, 2.6, u, HH + 0.4, v, ST);
    B(1.9, 5.2, 1.9, u, HH + 0.85, v, ST);
    B(2.2, 0.35, 2.2, u, HH + 6.05, v, ST);
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) C(0.13, 0.13, 2.0, u + a * 0.62, HH + 6.4, v + b * 0.62, ST, 6);
    C(1.0, 1.0, 0.3, u, HH + 8.4, v, ST, 12);
    S(0.85, u, HH + 8.7, v, LD, 0.9, 12);
    C(0.06, 0.06, 0.9, u, HH + 9.4, v, AU, 6);
  }
  // sağır kasnak + kubbe
  const DY = HH + 0.9;
  C(7.3, 7.4, 8.4, HU, DY, 0, ST, 32);
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; B(0.45, 2.2, 0.35, HU + Math.cos(a) * 7.38, DY + 5.8, Math.sin(a) * 7.38, ST, -a); }
  C(7.75, 7.6, 0.45, HU, DY + 8.4, 0, ST, 32);
  { const q = new THREE.SphereGeometry(7.15, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2); q.scale(1, 0.96, 1); q.translate(HU, DY + 8.85, 0); put(q, LD); }
  C(0.55, 0.75, 0.6, HU, DY + 8.85 + 6.85, 0, LD, 10);
  C(0.07, 0.07, 2.6, HU, DY + 8.85 + 7.4, 0, AU, 6); S(0.32, HU, DY + 8.85 + 8.4, 0, AU, 1, 8);

  // ---- hünkâr kasrı: iki kat, u ∈ [-12, 2], v ∈ [-14, 14]
  const KU = -5, KL = 14, KW = 28, KH = 10.4;
  B(KL + 0.8, 3.9, KW + 0.8, KU, -3, 0, SD);
  B(KL, KH + 3, KW, KU, -3, 0, ST);
  B(KL + 0.4, 0.3, KW + 0.4, KU, 5.0, 0, ST);
  B(KL + 0.6, 0.45, KW + 0.6, KU, KH, 0, ST); B(KL + 1.0, 0.3, KW + 1.0, KU, KH + 0.45, 0, ST);
  for (const s of [-1, 1]) { B(KL, 0.9, 0.35, KU, KH + 0.75, s * (KW / 2 - 0.2), ST); B(0.35, 0.9, KW, KU + s * (KL / 2 - 0.2), KH + 0.75, 0, ST); } // korkuluklu parapet
  B(KL - 1.2, 1.1, KW - 1.2, KU, KH + 0.75, 0, LD); // basık kurşun çatı
  const kN = [-1, 0, KU - KL / 2, 0], kL = [0, 1, KU, KW / 2], kR = [0, -1, KU, -KW / 2];
  for (const x of [-11, -8, -5, 5, 8, 11]) { rwin(kN, x, 1.4, 1.3, 2.5); rwin(kN, x, 6.3, 1.3, 2.4); }
  for (const sd of [kL, kR]) for (const x of [-4.5, -1.5, 1.5, 4.5]) { rwin(sd, x, 1.4, 1.3, 2.5); rwin(sd, x, 6.3, 1.3, 2.4); }
  for (const sd of [kN, kL, kR]) for (const x of [-1, 1]) fBox(sd, 0.9, KH, 0.3, x * (sd === kN ? KW / 2 - 0.45 : KL / 2 - 0.45), 0, 0.05, ST); // köşe pilastrları
  // taçkapı (giriş) — kasrın kuzey cephesinde
  win(kN, 0, 0, 2.6, 4.8);
  for (const x of [-2.4, -1.5, 1.5, 2.4]) column(kN, x, 0, 6.0, 0.45, 0.28);
  fBox(kN, 6.2, 0.5, 1.0, 0, 6.0, 0.25, ST);
  { const t = new THREE.Shape(); t.moveTo(-3.2, 0); t.lineTo(3.2, 0); t.lineTo(0, 1.5); t.lineTo(-3.2, 0); put(onFace(new THREE.ExtrudeGeometry(t, { depth: 0.9, bevelEnabled: false }), kN, 0, 6.5, -0.15), ST); }
  B(3.2, 0.18, 7.0, KU - KL / 2 - 1.2, -0.05, 0, SD); B(2.2, 0.18, 6.0, KU - KL / 2 - 0.9, 0.13, 0, SD); // basamaklar

  // ---- minareler: kasrın harime bitiştiği köşelerde
  for (const v of [-10.6, 10.6]) {
    const u = 0.4;
    B(2.7, KH + 5.4, 2.7, u, -3, v, ST);
    B(3.0, 0.4, 3.0, u, KH + 2.4, v, ST);
    C(1.25, 1.25, 1.1, u, KH + 2.8, v, ST, 16);
    C(0.98, 1.08, 15.5, u, KH + 3.9, v, ST, 16);
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; B(0.12, 15.0, 0.12, u + Math.cos(a) * 1.04, KH + 4.1, v + Math.sin(a) * 1.04, ST, -a); } // yivler
    const sy = KH + 19.4;
    C(1.85, 1.1, 1.3, u, sy - 1.3, v, ST, 16); // şerefe altı mukarnas yerine kademeli konsol
    C(1.9, 1.9, 0.2, u, sy, v, ST, 16);
    for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; C(0.06, 0.06, 0.85, u + Math.cos(a) * 1.78, sy + 0.2, v + Math.sin(a) * 1.78, ST, 5); }
    C(1.85, 1.85, 0.12, u, sy + 1.05, v, ST, 16);
    C(0.82, 0.86, 4.6, u, sy, v, ST, 14);
    C(1.0, 1.0, 0.3, u, sy + 4.6, v, ST, 14);
    { const q = new THREE.ConeGeometry(0.98, 5.0, 14); q.translate(u, sy + 4.9 + 2.5, v); put(q, LD); }
    C(0.05, 0.05, 1.6, u, sy + 9.9, v, AU, 6); S(0.2, u, sy + 10.9, v, AU, 1, 8);
  }

  for (const [mat, list] of parts) {
    const geo = mergeGeometries(list, false);
    list.forEach((q) => q.dispose());
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true; m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

// ---------- 5. Dikilitaş & Alman Çeşmesi (Sultanahmet Hipodrom) ----------
function hipodrom() {
  const g = new THREE.Group();
  // Theodosius Dikilitaşı
  box(g, 5.2, 3.6, 5.2, 0, 0, 0, M.marble);
  box(g, 3.6, 1.2, 3.6, 0, 3.6, 0, M.stoneDark);
  cyl(g, 0.85, 1.55, 18.5, 0, 4.8, 0, M.granite, 4);
  cone(g, 1.0, 2.2, 0, 23.3, 0, M.granite, 4);
  // Alman Çeşmesi (kuzeydoğu tarafında)
  const fx = 65, fz = -75;
  cyl(g, 6.2, 6.6, 1.6, fx, 0, fz, M.marble, 8);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    cyl(g, 0.35, 0.38, 4.8, fx + Math.cos(a) * 4.5, 1.6, fz + Math.sin(a) * 4.5, M.stoneDark, 10);
  }
  cyl(g, 5.2, 5.2, 1.2, fx, 6.4, fz, M.marble, 8);
  dome(g, 5.1, fx, 7.6, fz, M.greenDome, 0.85);
  cyl(g, 0.14, 0.14, 1.8, fx, 11.9, fz, M.gold, 6);
  return g;
}

// ---------- 6. Topkapı Sarayı — Adalet Kulesi ----------
function topkapi() {
  const g = new THREE.Group();
  box(g, 34, 14, 28, 0, -4, 0, M.cream);
  box(g, 10, 26, 10, 0, 10, 0, M.cream);
  for (const y of [16, 24, 32]) box(g, 10.6, 0.6, 10.6, 0, y, 0, M.stoneDark);
  box(g, 10.4, 2.2, 10.4, 0, 31, 0, M.window);
  cone(g, 6.2, 14, 0, 36, 0, M.leadDark, 8);
  cyl(g, 0.16, 0.16, 3.0, 0, 50, 0, M.gold, 6);
  // Babüssaade kubbeleri
  for (const [x, z] of [[-12, 8], [12, 8], [-12, -8], [12, -8]]) dome(g, 4.5, x, 10, z, M.lead, 0.85);
  return g;
}

// ---------- 7. Kız Kulesi (Boğaz Adacığı — uzaktan panoramik) ----------
function kizKulesi() {
  const g = new THREE.Group();
  cyl(g, 24, 30, 3.5, 0, -1, 0, M.rock, 14);
  box(g, 22, 6, 22, 0, 2.2, 0, M.cream);
  box(g, 11, 18, 11, 0, 8.2, 0, M.cream);
  box(g, 11.4, 2.4, 11.4, 0, 20, 0, M.window);
  cyl(g, 6.2, 6.4, 1.4, 0, 26.2, 0, M.uplight, 16);
  dome(g, 5.2, 0, 27.6, 0, M.leadDark, 1.15);
  cyl(g, 0.15, 0.15, 5, 0, 33.5, 0, M.gold, 8);
  return g;
}

// ---------- 7b. Galata Köprüsü (yol tabliyesi OSM'den gelir; burada alt kat, orta dolgu, ayak ve lambalar) ----------
function galataBridge() {
  const g = new THREE.Group();
  const len = 436;
  box(g, len, 0.5, 33, 0, 3.95, 0, M.stone);          // iki taşıt yolu arasını kapatan tabliye
  box(g, len, 0.35, 31, 0, 0.75, 0, M.stoneDark);      // alt kat döşemesi
  for (const z of [-13.6, 13.6]) box(g, len - 70, 2.2, 3.2, 0, 1.1, z, M.cream);
  for (let x = -len / 2 + 46; x <= len / 2 - 46; x += 9) for (const z of [-15.3, 15.3]) box(g, 6.6, 1.5, 0.2, x, 1.4, z, M.window);
  for (let x = -len / 2 + 10; x <= len / 2 - 10; x += 34) for (const z of [-12, 0, 12]) cyl(g, 1.6, 2.0, 6, x, -5, z, M.stone, 10);
  for (const z of [-16.6, 16.6]) for (let x = -len / 2 + 14; x <= len / 2 - 14; x += 31) {
    cyl(g, 0.11, 0.14, 6.2, x, 4.5, z, M.leadDark, 6);
    cyl(g, 0.3, 0.3, 0.5, x, 10.6, z, M.uplight, 8);
  }
  // dört köşedeki köprü kuleleri
  for (const x of [-42, 42]) for (const z of [-17.5, 17.5]) { box(g, 5, 9.5, 4, x, -2, z, M.stone); box(g, 5.6, 0.6, 4.6, x, 7.5, z, M.stoneDark); }
  return g;
}

// ---------- 8. Boğaz köprüleri ----------
function lineSet(pts, color) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.75 }));
}
function tube(g, pts, r, mat) {
  const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  g.add(new THREE.Mesh(new THREE.TubeGeometry(c, pts.length * 3, r, 6, false), mat));
}
function suspension({ half, shift = 0, towerH, deckY, legZ, width, side, anchorY, sag = 4 }) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    const x = shift + s * half;
    for (const z of [-legZ, legZ]) box(g, 5.2, towerH + 14, 4.2, x, -14, z, M.bridgeTower);
    for (const y of [deckY - 7, deckY + (towerH - deckY) * 0.52, towerH - 6]) box(g, 4.2, 5, legZ * 2, x, y, 0, M.bridgeTower);
  }
  box(g, half * 2 + 4, 2.2, width, shift, deckY - 3.4, 0, M.leadDark);
  const hang = [];
  for (const z of [-legZ, legZ]) {
    const pts = [];
    for (let i = 0; i <= 24; i++) {
      const t = (i / 24) * 2 - 1;
      pts.push([shift + t * half, deckY + sag + t * t * (towerH - deckY - sag), z]);
    }
    tube(g, pts, 0.55, M.bridgeCable);
    for (const s of [-1, 1]) tube(g, [[shift + s * half, towerH, z], [shift + s * (half + side * 0.5), (towerH + anchorY) / 2 - 3, z], [shift + s * (half + side), anchorY, z]], 0.5, M.bridgeCable);
    for (let x = -half + 18; x < half; x += 18) {
      const t = x / half;
      hang.push(shift + x, deckY + sag + t * t * (towerH - deckY - sag), z, shift + x, deckY - 1.4, z);
    }
  }
  g.add(lineSet(hang, 0xcfd6dd));
  return g;
}
const bogazici = () => suspension({ half: 537, shift: 0, towerH: 165, deckY: 62, legZ: 14.6, width: 28, side: 228, anchorY: 60 });
const fsm = () => suspension({ half: 545, towerH: 160, deckY: 62, legZ: 18.5, width: 35, side: 190, anchorY: 66 });
function yss() {
  const g = new THREE.Group();
  const H = 320, half = 704, deckY = 64;
  for (const s of [-1, 1]) {
    for (const z of [-30, 30]) {
      const m = add(g, new THREE.Mesh(new THREE.BoxGeometry(9, H + 20, 9), M.bridgeTower), s * half, H / 2 - 10, z * 0.78);
      m.rotation.x = (z > 0 ? -1 : 1) * 0.04;
    }
    for (const y of [deckY - 9, H * 0.62, H - 14]) box(g, 7, 7, 44, s * half, y, 0, M.bridgeTower);
  }
  box(g, half * 2, 4, 56, 0, deckY - 5.4, 0, M.leadDark);
  const stays = [];
  for (const z of [-27, 27]) {
    const pts = [];
    for (let i = 0; i <= 24; i++) { const t = (i / 24) * 2 - 1; pts.push([t * half, deckY + 8 + t * t * (H - deckY - 14), z * 0.8]); }
    tube(g, pts, 0.8, M.bridgeCable);
    for (const s of [-1, 1]) for (let i = 1; i <= 22; i++) {
      const y = H - 20 - i * 4.2;
      stays.push(s * half, y, z * 0.8, s * (half - i * 20), deckY - 1, z);
      if (i < 15) stays.push(s * half, y, z * 0.8, s * (half + i * 18), deckY + 1, z);
    }
    for (let x = -240; x <= 240; x += 20) { const t = x / half; stays.push(x, deckY + 8 + t * t * (H - deckY - 14), z * 0.8, x, deckY - 1, z); }
  }
  g.add(lineSet(stays, 0xe1e6ea));
  return g;
}

// ---------- 9. Diğer simge yapılar ----------
function camlicaKulesi() {
  const g = new THREE.Group();
  cyl(g, 7, 11, 60, 0, -8, 0, M.marble, 24);
  cyl(g, 6, 7, 160, 0, 52, 0, M.marble, 24);
  const prof = [[6, 0], [13, 10], [16.5, 34], [16, 60], [12.5, 84], [8, 100]].map(([r, y]) => new THREE.Vector2(r, y));
  const bulb = new THREE.Mesh(new THREE.LatheGeometry(prof, 28), M.glassTower);
  add(g, bulb, 0, 150, 0);
  for (const y of [165, 184, 204, 224]) cyl(g, 15.4, 15.4, 0.6, 0, y, 0, M.uplight, 28);
  cyl(g, 3.4, 7, 22, 0, 249, 0, M.marble, 18);
  cyl(g, 0.8, 2.6, 96, 0, 270, 0, M.leadDark, 10);
  return g;
}
function beyazitKulesi() {
  const g = new THREE.Group();
  box(g, 14, 8, 14, 0, -3, 0, M.marble);
  cyl(g, 3.6, 5.2, 48, 0, 5, 0, M.marble, 20);
  for (const [y, r, h] of [[52, 5.2, 4], [57, 4.4, 8], [66, 3.8, 6], [73, 3.0, 5]]) { cyl(g, r, r * 0.92, h, 0, y, 0, M.cream, 16); cyl(g, r + 0.3, r + 0.3, 0.5, 0, y + h, 0, M.uplight, 16); }
  cyl(g, 0.2, 0.4, 8, 0, 78, 0, M.leadDark, 8);
  return g;
}
function saatKulesi() {
  const g = new THREE.Group();
  box(g, 8.5, 4, 8.5, 0, -1, 0, M.marble);
  for (const [w, h, y] of [[6.4, 8, 3], [5.2, 7, 11], [4.2, 6, 18]]) { box(g, w, h, w, 0, y, 0, M.cream); box(g, w + 0.8, 0.5, w + 0.8, 0, y + h - 0.2, 0, M.stone); }
  for (const s of [-1, 1]) { cyl(g, 1.1, 1.1, 0.2, 0, 20.5, s * 2.15, M.window, 16).rotation.x = Math.PI / 2; }
  dome(g, 2, 0, 24.2, 0, M.lead, 1.1);
  cyl(g, 0.1, 0.1, 2.4, 0, 26.2, 0, M.gold, 6);
  return g;
}
function taksimAniti() {
  const g = new THREE.Group();
  cyl(g, 9, 9.4, 0.6, 0, -0.1, 0, M.marble, 32);
  for (const r of [0, Math.PI / 2]) { const m = box(g, 5.4, 9.5, 1.5, 0, 0.5, 0, M.granite); m.rotation.y = r; }
  box(g, 5.6, 1.2, 5.6, 0, 0.5, 0, M.granite);
  cyl(g, 1.8, 2.4, 1.6, 0, 9.6, 0, M.granite, 4);
  for (const [x, z] of [[1.6, 2.4], [-1.6, 2.4], [1.6, -2.4], [-1.6, -2.4], [0, 2.8], [0, -2.8]]) { cyl(g, 0.22, 0.3, 1.5, x, 1.6, z, M.bronze, 8); add(g, new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), M.bronze), x, 3.3, z); }
  return g;
}
function valens() {
  const g = new THREE.Group();
  const L = 590, top = 27;
  box(g, L, 1.4, 5, 0, top - 1.4, 0, M.stoneDark);
  box(g, L, 1.0, 5.2, 0, top * 0.5, 0, M.stoneDark);
  const n = 64, step = L / n;
  for (let i = 0; i <= n; i++) box(g, 2.6, top + 6, 4.6, -L / 2 + i * step, -8, 0, M.stone);
  for (const y0 of [top * 0.5 - 3, top - 1.4 - 3]) for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
    const m = box(g, 2.4, 1.6, 4.6, -L / 2 + (i + 0.5) * step + s * step * 0.26, y0 + 1.4, 0, M.stone);
    m.rotation.z = s * -0.7;
  }
  return g;
}
function haydarpasa() {
  const g = new THREE.Group();
  box(g, 72, 22, 16, 0, -2, 26, M.stone);
  box(g, 16, 22, 70, -28, -2, 0, M.stone);
  box(g, 16, 22, 70, 28, -2, 0, M.stone);
  for (const [x, z, w, d] of [[0, 26, 72, 16], [-28, 0, 16, 70], [28, 0, 16, 70]]) {
    const m = add(g, new THREE.Mesh(new THREE.CylinderGeometry(0.2, 1, 1, 4), M.leadDark), x, 20 + 5, z);
    m.scale.set(w * 0.74, 10, d * 0.74); m.rotation.y = 0; m.geometry.rotateY(Math.PI / 4);
  }
  for (const y of [3, 8.5, 14]) {
    for (let i = -5; i <= 5; i++) box(g, 2.6, 3.4, 0.3, i * 6, y, 34.1, M.window);
    for (let i = -4; i <= 4; i++) for (const s of [-1, 1]) box(g, 0.3, 3.4, 2.4, s * 36.1, y, i * 7, M.window);
  }
  for (const x of [-34, 34]) { cyl(g, 5, 5.4, 27, x, -2, 33, M.stone, 20); cone(g, 6, 13, x, 25, 33, M.leadDark, 20); cyl(g, 5.1, 5.1, 2, x, 20, 33, M.window, 20); }
  return g;
}
function rumeliHisari() {
  const g = new THREE.Group();
  const tower = (x, z, r, h) => {
    cyl(g, r, r * 1.04, h + 30, x, -30, z, M.stoneDark, 26);
    for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; box(g, 1.6, 1.8, 1.6, x + Math.cos(a) * (r - 0.8), h, z + Math.sin(a) * (r - 0.8), M.stoneDark); }
    cyl(g, r * 0.6, r * 0.6, 4, x, h, z, M.stone, 20); cone(g, r * 0.7, 7, x, h + 4, z, M.leadDark, 20);
  };
  // yerel: +x güney, +z doğu (Boğaz)
  const pts = [[-95, -38, 11.5, 44], [98, -30, 11.5, 40], [4, 40, 11.5, 22]];
  pts.forEach((p) => tower(...p));
  const wall = (ax, az, ah, bx, bz, bh) => {
    const n = 9;
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n, x = ax + (bx - ax) * f, z = az + (bz - az) * f, h = ah + (bh - ah) * f, l = Math.hypot(bx - ax, bz - az) / n;
      const m = box(g, l + 0.6, h + 30, 4.6, x, -30, z, M.stone);
      m.rotation.y = -Math.atan2(bz - az, bx - ax);
    }
  };
  wall(-95, -38, 30, -78, 34, 11); wall(-78, 34, 11, 4, 40, 11); wall(4, 40, 11, 84, 34, 11); wall(84, 34, 11, 98, -30, 28); wall(-95, -38, 30, 0, -52, 34); wall(0, -52, 34, 98, -30, 28);
  for (const [x, z, h] of [[-78, 34, 16], [84, 34, 16], [0, -52, 40], [-40, 40, 15], [46, 40, 15]]) cyl(g, 4.6, 4.8, h + 30, x, -30, z, M.stoneDark, 14);
  return g;
}
const stadium = (rx, rz, h, accent) => () => {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  shape.absellipse(0, 0, rx, rz, 0, Math.PI * 2);
  const hole = new THREE.Path();
  hole.absellipse(0, 0, rx * 0.63, rz * 0.58, 0, Math.PI * 2);
  shape.holes.push(hole);
  const ring = new THREE.ExtrudeGeometry(shape, { depth: h * 0.62, bevelEnabled: false, curveSegments: 40 });
  ring.rotateX(-Math.PI / 2);
  add(g, new THREE.Mesh(ring, M.concrete), 0, -3, 0);
  // tribün eğimi
  const p = [[0.63, 1], [0.99, h * 0.82]].map(([r, y]) => new THREE.Vector2(r, y));
  const seats = add(g, new THREE.Mesh(new THREE.LatheGeometry(p, 48), accent), 0, 0, 0);
  seats.scale.set(rx, 1, rz);
  seats.material.side = THREE.DoubleSide;
  const roof = new THREE.Shape();
  roof.absellipse(0, 0, rx * 1.03, rz * 1.03, 0, Math.PI * 2);
  const rh = new THREE.Path();
  rh.absellipse(0, 0, rx * 0.7, rz * 0.66, 0, Math.PI * 2);
  roof.holes.push(rh);
  const rg = new THREE.ExtrudeGeometry(roof, { depth: 1.4, bevelEnabled: false, curveSegments: 40 });
  rg.rotateX(-Math.PI / 2);
  add(g, new THREE.Mesh(rg, M.marble), 0, h, 0);
  for (let i = 0; i < 28; i++) { const a = (i / 28) * Math.PI * 2; cyl(g, 0.5, 0.5, h, Math.cos(a) * rx * 1.0, 0, Math.sin(a) * rz * 1.0, M.bridgeTower, 6); }
  box(g, 105, 0.4, 68, 0, 0.1, 0, M.pitch);
  for (const x of [-52, 0, 52]) box(g, 0.4, 0.06, 66, x, 0.5, 0, M.marble);
  for (const z of [-33, 33]) box(g, 104, 0.06, 0.4, 0, 0.5, z, M.marble);
  return g;
};

export const LANDMARKS = [
  {
    id: 'ayasofya',
    name: 'Ayasofya Camii',
    subtitle: '537 · Tarihî Yarımada',
    x: 268, z: -355, bearing: 124,
    build: ayasofya,
    clear: [-60, 60, -52, 52],
    foot: [[-52, 56, -40, 40, 40]],
    alwaysMount: false,
  },
  {
    id: 'sultanahmet',
    name: 'Sultanahmet Camii',
    subtitle: '1616 · Mavi Cami',
    x: 15, z: 25, bearing: 140,
    build: sultanahmet,
    clear: [-96, 36, -42, 42],
    foot: [[-30, 30, -30, 30, 18], [-87, -31, -34, 34, 8]],
    alwaysMount: false,
  },
  {
    id: 'hipodrom',
    name: 'Sultanahmet Meydanı',
    subtitle: 'Dikilitaş & Alman Çeşmesi',
    x: -118, z: -55, bearing: 20,
    build: hipodrom,
    clear: [-10, 10, -10, 10],
    foot: [[-4, 4, -4, 4, 24]],
    alwaysMount: false,
  },
  {
    id: 'topkapi',
    name: 'Topkapı Sarayı',
    subtitle: 'Adalet Kulesi · Sarayburnu',
    x: 554, z: -675, bearing: 30,
    build: topkapi,
    clear: [-24, 24, -22, 22],
    foot: [[-18, 18, -15, 15, 16]],
    alwaysMount: false,
  },
  {
    id: 'yenicami',
    name: 'Yeni Cami',
    subtitle: '1665 · Eminönü',
    x: -420, z: -1227, bearing: 155,
    build: yeniCami,
    clear: [-32, 32, -32, 32],
    foot: [[-22, 22, -22, 22, 24]],
    alwaysMount: false,
  },
  {
    id: 'galatakoprusu',
    name: 'Galata Köprüsü',
    subtitle: 'Haliç · Eminönü–Karaköy',
    x: -303.5, z: -1619.1, ang: -1.0682,
    build: galataBridge,
    clear: [0, 0, 0, 0],
    foot: [],
    alwaysMount: true,
  },
  {
    id: 'galata',
    name: 'Galata Kulesi',
    subtitle: '1348 · Beyoğlu',
    x: -221, z: -2237, bearing: 0,
    build: galata,
    clear: [-16, 16, -16, 16],
    foot: [[-10, 10, -10, 10, 60]],
    alwaysMount: false,
  },
  {
    id: 'kizkulesi',
    name: 'Kız Kulesi',
    subtitle: 'Boğaz · Üsküdar Açıkları',
    x: 2293, z: -1736, bearing: 0,
    build: kizKulesi,
    clear: [-40, 40, -40, 40],
    foot: [[-13, 13, -13, 13, 26]],
    alwaysMount: true, // Boğaz'da her zaman görünür!
  },
  { id: 'ortakoycami', name: 'Ortaköy Camii', subtitle: '1854 · Büyük Mecidiye Camii', x: 4202.1, z: -4632, ang: 0.896, build: ortakoyCami, clear: [-21, 21, -18, 18], foot: [[0.9, 19.1, -9.1, 9.1, 28], [-12, 2, -14, 14, 11.5]], alwaysMount: false, pad: 1.6, orbit: 110 },
  { id: '15temmuz', name: '15 Temmuz Şehitler Köprüsü', subtitle: '1973 · Boğaz’ın ilk köprüsü', x: 4839.1, z: -4433.7, ang: 0.9009, build: bogazici, clear: [0, 0, 0, 0], foot: [], alwaysMount: true, orbit: 620 },
  { id: 'fsm', name: 'Fatih Sultan Mehmet Köprüsü', subtitle: '1988 · Hisarüstü–Kavacık', x: 7087.5, z: -9498.5, ang: -0.0601, build: fsm, clear: [0, 0, 0, 0], foot: [], alwaysMount: true, orbit: 620 },
  { id: 'yss', name: 'Yavuz Sultan Selim Köprüsü', subtitle: '2016 · Garipçe–Poyrazköy', x: 11337.7, z: -21858.5, ang: 0.5399, build: yss, clear: [0, 0, 0, 0], foot: [], alwaysMount: true, orbit: 780 },
  { id: 'camlicakulesi', name: 'Çamlıca Kulesi', subtitle: '369 m · Küçük Çamlıca', x: 7455, z: -1213, ang: 0, build: camlicaKulesi, clear: [-26, 26, -26, 26], foot: [[-9, 9, -9, 9, 300]], alwaysMount: true, baseY: 218, orbit: 420 },
  { id: 'beyazitkulesi', name: 'Beyazıt Kulesi', subtitle: '1828 · Yangın kulesi', x: -1000, z: -817, ang: 0, build: beyazitKulesi, clear: [-9, 9, -9, 9], foot: [[-7, 7, -7, 7, 70]], alwaysMount: false, baseR: 6 },
  { id: 'saatkulesi', name: 'Dolmabahçe Saat Kulesi', subtitle: '1895', x: 1643, z: -3567, ang: 2.597, build: saatKulesi, clear: [-7, 7, -7, 7], foot: [[-4.3, 4.3, -4.3, 4.3, 26]], alwaysMount: false, baseR: 5 },
  { id: 'taksim', name: 'Taksim Cumhuriyet Anıtı', subtitle: '1928 · Taksim Meydanı', x: 698, z: -3494, ang: 0.5, build: taksimAniti, clear: [-5, 5, -5, 5], foot: [[-3, 3, -3, 3, 11]], alwaysMount: false, baseR: 5 },
  { id: 'valens', name: 'Bozdoğan Kemeri', subtitle: '378 · Valens Su Kemeri', x: -1817, z: -1190, ang: -2.532, build: valens, clear: [-296, 296, -4, 4], foot: [], alwaysMount: false, baseR: 4 },
  { id: 'haydarpasa', name: 'Haydarpaşa Garı', subtitle: '1908', x: 3531, z: 1008, ang: 0.937, build: haydarpasa, clear: [-40, 40, -40, 40], foot: [[-36, 36, 18, 34, 20], [-36, -20, -35, 20, 20], [20, 36, -35, 20, 20]], alwaysMount: false, baseR: 30 },
  { id: 'rumelihisari', name: 'Rumeli Hisarı', subtitle: '1452 · Boğazkesen', x: 6669, z: -8788, ang: 1.64, build: rumeliHisari, clear: [-112, 112, -60, 60], foot: [[-104, -84, -48, -28, 40], [88, 108, -40, -20, 40], [-6, 14, 30, 50, 20]], alwaysMount: false, baseR: 90 },
  { id: 'tupras', name: 'Tüpraş Stadyumu', subtitle: 'Beşiktaş JK · Dolmabahçe', x: 1475, z: -3763, ang: -2.172, build: stadium(108, 88, 30, M.seatBlack), clear: [-112, 112, -92, 92], foot: [[-104, -70, -60, 60, 22], [70, 104, -60, 60, 22], [-80, 80, -84, -52, 22], [-80, 80, 52, 84, 22]], alwaysMount: false, baseR: 90 },
  { id: 'ramspark', name: 'RAMS Park', subtitle: 'Galatasaray SK · Seyrantepe', x: 1190, z: -10834, ang: -0.935, build: stadium(114, 98, 38, M.seatRed), clear: [-118, 118, -104, 104], foot: [[-110, -74, -66, 66, 26], [74, 110, -66, 66, 26], [-84, 84, -94, -58, 26], [-84, 84, 58, 94, 26]], alwaysMount: false, baseR: 90 },
  { id: 'saracoglu', name: 'Şükrü Saracoğlu Stadyumu', subtitle: 'Fenerbahçe SK · Kadıköy', x: 5053, z: 1965, ang: 1.123, build: stadium(98, 80, 30, M.seatNavy), clear: [-102, 102, -84, 84], foot: [[-95, -64, -54, 54, 22], [64, 95, -54, 54, 22], [-72, 72, -77, -48, 22], [-72, 72, 48, 77, 22]], alwaysMount: false, baseR: 80 },
  { id: 'olimpiyat', name: 'Atatürk Olimpiyat Stadı', subtitle: 'İkitelli', x: -17737, z: -7638, ang: -1.974, build: stadium(132, 118, 34, M.seatGrey), clear: [-137, 137, -137, 137], foot: [[-128, -86, -80, 80, 24], [86, 128, -80, 80, 24], [-96, 96, -114, -70, 24], [-96, 96, 70, 114, 24]], alwaysMount: false, baseR: 100 },
];

// Haritada hızlı ışınlanma noktaları (simge yapılar + ikonik semtler)
export const FAST_TRAVEL_SPOTS = [
  { id: 'sultanahmet', name: 'Sultanahmet', x: -67, z: -133, viewX: 0, viewZ: 0 },
  { id: 'ayasofya', name: 'Ayasofya', x: 143, z: -265, viewX: 269, viewZ: -354 },
  { id: 'gulhane', name: 'Gülhane', x: 185, z: -807, viewX: 554, viewZ: -675 },
  { id: 'kapalicarsi', name: 'Kapalıçarşı', x: -655, z: -542, viewX: -739, viewZ: -586 },
  { id: 'suleymaniye', name: 'Süleymaniye', x: -1243, z: -1062, viewX: -1075, viewZ: -1183 },
  { id: 'eminonu', name: 'Eminönü', x: -277, z: -1305, viewX: -420, viewZ: -1227 },
  { id: 'galata_bridge', name: 'Galata Köprüsü', x: -336, z: -1559, viewX: -218, viewZ: -2234 },
  { id: 'karakoy', name: 'Karaköy', x: -92, z: -1968, viewX: -218, viewZ: -2234 },
  { id: 'galata', name: 'Galata Kulesi', x: -193, z: -2145, viewX: -218, viewZ: -2234 },
  { id: 'istiklal', name: 'İstiklal', x: -109, z: -2720, viewX: 185, viewZ: -3162 },
  { id: 'taksim', name: 'Taksim', x: 664, z: -3417, viewX: 697, viewZ: -3494 },
  { id: 'dolmabahce', name: 'Dolmabahçe', x: 1714, z: -3660, viewX: 1949, viewZ: -3726 },
  { id: 'besiktas', name: 'Beşiktaş', x: 2579, z: -4047, viewX: 2789, viewZ: -3881 },
  { id: 'ortakoy', name: 'Ortaköy', x: 4007, z: -4688, viewX: 4217, viewZ: -4644 },
  { id: 'bogazkopru', name: '15 Temmuz Köprüsü', x: 4469, z: -4788, viewX: 5183, viewZ: -4047 },
  { id: 'bebek', name: 'Bebek', x: 5645, z: -7917, viewX: 6149, viewZ: -8249 },
  { id: 'rumelihisari', name: 'Rumeli Hisarı', x: 6721, z: -8669, viewX: 6653, viewZ: -8802 },
  { id: 'levent', name: 'Levent', x: 2915, z: -8249, viewX: 2453, viewZ: -8802 },
  { id: 'maslak', name: 'Maslak', x: 3629, z: -11621, viewX: 3545, viewZ: -11898 },
  { id: 'sariyer', name: 'Sarıyer', x: 6737, z: -17813, viewX: 6989, viewZ: -18200 },
  { id: 'yss', name: 'Yavuz Sultan Selim Köprüsü', x: 10350, z: -22071, viewX: 11400, viewZ: -21816 },
  { id: 'fatih', name: 'Fatih Camii', x: -2209, z: -1449, viewX: -2268, viewZ: -1581 },
  { id: 'eyup', name: 'Eyüpsultan', x: -3554, z: -4600, viewX: -3621, viewZ: -4710 },
  { id: 'yedikule', name: 'Yedikule', x: -4436, z: 1316, viewX: -4520, viewZ: 1382 },
  { id: 'uskudar', name: 'Üsküdar', x: 3251, z: -2300, viewX: 2293, viewZ: -1736 },
  { id: 'kizkulesi', name: 'Salacak / Kız Kulesi', x: 2579, z: -1670, viewX: 2293, viewZ: -1736 },
  { id: 'camlica', name: 'Çamlıca', x: 7745, z: -2333, viewX: 7880, viewZ: -3173 },
  { id: 'kadikoy', name: 'Kadıköy', x: 3923, z: 1648, viewX: 4217, viewZ: 2035 },
  { id: 'haydarpasa', name: 'Haydarpaşa', x: 3629, z: 874, viewX: 3503, viewZ: 1028 },
  { id: 'moda', name: 'Moda', x: 4133, z: 2919, viewX: 3629, viewZ: 3914 },
  { id: 'bagdat', name: 'Bağdat Caddesi', x: 7325, z: 4135, viewX: 8250, viewZ: 4688 },
  { id: 'bostanci', name: 'Bostancı', x: 9930, z: 5794, viewX: 9762, viewZ: 6126 },
  { id: 'atasehir', name: 'Ataşehir', x: 11862, z: 1648, viewX: 12030, viewZ: 1150 },
  { id: 'maltepe', name: 'Maltepe Sahil', x: 12870, z: 9222, viewX: 12450, viewZ: 9996 },
  { id: 'bakirkoy', name: 'Bakırköy', x: -8804, z: 2809, viewX: -8552, viewZ: 3361 },
  { id: 'yesilkoy', name: 'Yeşilköy', x: -12668, z: 5020, viewX: -12752, viewZ: 5573 },
  { id: 'basaksehir', name: 'Başakşehir', x: -14684, z: -9686, viewX: -17742, viewZ: -7641 },
  { id: 'avcilar', name: 'Avcılar', x: -21573, z: 2809, viewX: -21573, viewZ: 3361 },
];

for (const lm of LANDMARKS) {
  if (lm.ang !== undefined) lm.dir = [Math.cos(lm.ang), Math.sin(lm.ang)];
  else {
    const d = (lm.bearing * Math.PI) / 180;
    lm.dir = [Math.sin(d), -Math.cos(d)];
  }
  lm.rotY = Math.atan2(-lm.dir[1], lm.dir[0]);
  lm.vdir = [-lm.dir[1], lm.dir[0]];
}

function toLocal(lm, x, z) {
  const rx = x - lm.x, rz = z - lm.z;
  return [rx * lm.dir[0] + rz * lm.dir[1], rx * lm.vdir[0] + rz * lm.vdir[1]];
}

export function inClear(x, z) {
  for (const lm of LANDMARKS) {
    if (lm.clear[1] <= lm.clear[0]) continue;
    const [u, v] = toLocal(lm, x, z);
    if (u >= lm.clear[0] && u <= lm.clear[1] && v >= lm.clear[2] && v <= lm.clear[3]) return true;
  }
  return false;
}

export function footPolys(lm, baseY) {
  return lm.foot.map(([u0, u1, v0, v1, h]) => {
    const c = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => [
      lm.x + u * lm.dir[0] + v * lm.vdir[0],
      lm.z + u * lm.dir[1] + v * lm.vdir[1],
    ]);
    const p = c.flat();
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of c) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    return { p, n: 4, x0, x1, z0, z1, top: baseY + h };
  });
}

export function makeLandmark(lm, baseY) {
  const g = lm.build();
  g.rotation.y = lm.rotY;
  g.position.set(lm.x, baseY, lm.z);
  return g;
}
