import * as THREE from 'three';
import { masonryMaterial } from './gfx/materials.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// OSM'deki tüm camiler için ayak izine göre ölçeklenen kubbeli model üretir (karo başına tek mesh).

const STONES = [0xe3d9c6, 0xd9cdb6, 0xe9e2d4, 0xcfc4af, 0xdcd2c2].map((c) => new THREE.Color(c));
const LEAD = new THREE.Color(0x8f989d);
const LEAD_D = new THREE.Color(0x636d75);
const WIN = new THREE.Color(0x35312b);
const GOLD = new THREE.Color(0xd9b04a);

const stoneMat = masonryMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.06 }), 0.9, 0.42, 0.8);

const unit = {
  box: new THREE.BoxGeometry(1, 1, 1).toNonIndexed(),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 18).toNonIndexed(),
  thin: new THREE.CylinderGeometry(1, 1, 1, 10).toNonIndexed(),
  cone: new THREE.ConeGeometry(1, 1, 10).toNonIndexed(),
  dome: new THREE.SphereGeometry(1, 22, 9, 0, Math.PI * 2, 0, Math.PI / 2).toNonIndexed(),
  sdome: new THREE.SphereGeometry(1, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2).toNonIndexed(),
};
for (const g of Object.values(unit)) g.deleteAttribute('uv');

export function buildMosques(list, ox, oz, isCleared) {
  const parts = [];
  const feet = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  for (const r of list) {
    const x = ox + r[0] / 10, z = oz + r[1] / 10, y = r[2] / 10;
    if (isCleared(x, z)) continue;
    let ang = r[3] / 1000, hu = r[4] / 10, hv = r[5] / 10;
    const mn = r[6], rnd = r[7] / 1000;
    if (hv > hu) { [hu, hv] = [hv, hu]; ang += Math.PI / 2; }
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const stone = STONES[Math.floor(rnd * STONES.length) % STONES.length];
    const put = (geo, lx, ly, lz, sx, sy, sz, col) => {
      const g = geo.clone();
      p.set(x + lx * ca - lz * sa, y + ly, z + lx * sa + lz * ca);
      q.setFromAxisAngle(up, -ang);
      s.set(sx, sy, sz);
      g.applyMatrix4(m4.compose(p, q, s));
      const n = g.attributes.position.count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b; }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      parts.push(g);
    };
    const bx = (lx, y0, lz, w, h, d, col = stone) => put(unit.box, lx, y0 + h / 2, lz, w, h, d, col);

    // Avlu: uzun planlı büyük camilerde arka yarı revaklı avlu olur
    const courtyard = hu / hv > 1.45 && hv > 13;
    const hallU = courtyard ? hv : hu;
    const cu = courtyard ? hu - hallU : 0;
    const S = Math.min(hallU, hv);
    const big = S > 11;
    const bodyH = Math.max(4.2, S * (big ? 0.82 : 0.7));
    bx(cu, -3, 0, hallU * 2, bodyH + 3, hv * 2);
    bx(cu, bodyH, 0, hallU * 1.98 + 0.6, 0.5, hv * 2 + 0.6, LEAD_D);
    // pencereler
    const nW = Math.max(2, Math.round(hallU / 3));
    for (let i = 0; i < nW; i++) for (const row of big ? [0.22, 0.6] : [0.35]) {
      const u = cu - hallU + ((i + 0.5) * hallU * 2) / nW;
      for (const sg of [-1, 1]) bx(u, bodyH * row, sg * hv, 1.2, bodyH * 0.22, 0.16, WIN);
      const v = -hv + ((i + 0.5) * hv * 2) / nW;
      for (const sg of [-1, 1]) bx(cu + sg * hallU, bodyH * row, v, 0.16, bodyH * 0.22, 1.2, WIN);
    }
    // ana kubbe
    const R = S * (big ? 0.56 : 0.74);
    const drumH = Math.max(1.2, S * 0.2);
    let topY = bodyH + 0.5;
    if (big) {
      const s2 = S * 0.74;
      bx(cu, topY, 0, s2 * 2, S * 0.24, s2 * 2);
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) put(unit.dome, cu + a * R * 0.86, topY, b * R * 0.86, R * 0.8, R * 0.62, R * 0.8, LEAD);
      for (const [a, b] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        put(unit.cyl, cu + a * s2 * 0.96, topY + S * 0.06, b * s2 * 0.96, S * 0.15, S * 0.5, S * 0.15, stone);
        put(unit.sdome, cu + a * s2 * 0.96, topY + S * 0.31, b * s2 * 0.96, S * 0.17, S * 0.15, S * 0.17, LEAD);
      }
      topY += S * 0.24;
    }
    put(unit.cyl, cu, topY + drumH / 2, 0, R * 1.02, drumH, R * 1.02, stone);
    put(unit.cyl, cu, topY + drumH * 0.55, 0, R * 1.035, drumH * 0.45, R * 1.035, WIN);
    put(unit.dome, cu, topY + drumH, 0, R, R * 0.88, R, LEAD);
    put(unit.thin, cu, topY + drumH + R * 0.88 + 0.7, 0, 0.12, 1.8, 0.12, GOLD);

    // son cemaat yeri / avlu revakları
    if (courtyard) {
      const aw = 3.4, aH = Math.min(6.5, bodyH * 0.55), u0 = -hu, u1 = cu - hallU;
      bx(u0 + aw / 2, -3, 0, aw, aH + 3, hv * 2);
      for (const sg of [-1, 1]) bx((u0 + u1) / 2, -3, sg * (hv - aw / 2), u1 - u0, aH + 3, aw);
      bx((u0 + u1) / 2, -2.6, 0, u1 - u0, 2.8, hv * 2 - aw * 2, new THREE.Color(0xc9c1b2));
      const nd = Math.max(2, Math.round((hv * 2) / 4.4));
      for (let i = 0; i < nd; i++) put(unit.sdome, u0 + aw / 2, aH, -hv + ((i + 0.5) * hv * 2) / nd, 1.75, 1.25, 1.75, LEAD);
      const nu = Math.max(1, Math.round((u1 - u0) / 4.4));
      for (let i = 1; i < nu; i++) for (const sg of [-1, 1]) put(unit.sdome, u0 + ((i + 0.5) * (u1 - u0)) / nu, aH, sg * (hv - aw / 2), 1.75, 1.25, 1.75, LEAD);
      put(unit.cyl, (u0 + u1) / 2, 1.2, 0, 2.4, 2.4, 2.4, stone);
      put(unit.sdome, (u0 + u1) / 2, 2.4, 0, 2.7, 1.5, 2.7, LEAD);
    } else if (S > 6) {
      const aw = Math.min(3.2, S * 0.35);
      for (let i = 0; i < 3; i++) put(unit.sdome, cu - hallU + aw * 0.4, bodyH * 0.62, (i - 1) * hv * 0.62, hv * 0.28, hv * 0.22, hv * 0.28, LEAD);
    }
    // minareler
    const mh = Math.min(74, 16 + S * (big ? 2.1 : 1.5));
    const mr = Math.min(1.9, 0.75 + S * 0.035);
    const spots = [];
    if (mn >= 4) { spots.push([cu - hallU, -hv], [cu - hallU, hv], [cu + hallU, -hv], [cu + hallU, hv]); if (mn >= 6) spots.push([-hu - 1, -hv], [-hu - 1, hv]); } else if (mn >= 2) spots.push([cu - hallU, -hv], [cu - hallU, hv]);
    else spots.push([cu - hallU, rnd > 0.5 ? hv : -hv]);
    spots.forEach(([lx, lz], i) => {
      const h = mn >= 6 && i >= 4 ? mh * 0.82 : mh;
      const ex = lx + Math.sign(lx - cu || 1) * mr * 0.6, ez = lz + Math.sign(lz) * mr * 0.6;
      put(unit.box, ex, h * 0.09 - 1.5, ez, mr * 2.6, h * 0.18 + 3, mr * 2.6, stone);
      put(unit.thin, ex, h * 0.47, ez, mr, h * 0.62, mr, stone);
      const balc = big ? [0.5, 0.66] : [0.62];
      for (const b of balc) { put(unit.thin, ex, h * b, ez, mr * 1.75, 0.9, mr * 1.75, stone); put(unit.thin, ex, h * b - 0.9, ez, mr * 1.4, 1, mr * 1.4, stone); }
      put(unit.thin, ex, h * 0.72, ez, mr * 0.82, h * 0.14, mr * 0.82, stone);
      put(unit.cone, ex, h * 0.79 + h * 0.085, ez, mr * 1.15, h * 0.17, mr * 1.15, LEAD_D);
      put(unit.thin, ex, h * 0.96 + 0.6, ez, 0.1, 1.6, 0.1, GOLD);
    });

    // çarpışma ayak izi
    const c = [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]].flatMap(([u, v]) => [x + u * ca - v * sa, z + u * sa + v * ca]);
    feet.push({ p: c, top: y + bodyH });
  }
  if (!parts.length) return { mesh: null, feet };
  const mesh = new THREE.Mesh(mergeGeometries(parts, false), stoneMat);
  parts.forEach((g) => g.dispose());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return { mesh, feet };
}
