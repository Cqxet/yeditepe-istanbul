import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Araç geometrileri: yandan profil ekstrüzyonu. +z ileri yön, y=0 zemin.
// Her tip dört parçaya ayrılır: paint (örnek renkli), detail (köşe renkli), head (far), tail (stop)

const COL = { glass: 0x18222e, tire: 0x141518, rim: 0xb9c0c8, trim: 0x24282e, chrome: 0xc9d0d8, white: 0xf1f1ee, plate: 0xf4f4f4 };

function colored(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}

// profile: [z, y] noktaları; genişlik w; üst kenarlar içe daralır (taper)
function extrudeProfile(profile, w, bevel = 0.07, taperFrom = 9, taper = 0) {
  const s = new THREE.Shape();
  profile.forEach(([z, y], i) => (i ? s.lineTo(z, y) : s.moveTo(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: w - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -(w - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2); // profil x'i -> dünya z
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y > taperFrom) p.setX(i, p.getX(i) * (1 - taper * (y - taperFrom)));
  }
  g.computeVertexNormals();
  return g;
}
const box = (w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; };
function wheelSet(r, tw, hx, zs) {
  const out = [];
  for (const z of zs) for (const sx of [-1, 1]) {
    const t = new THREE.CylinderGeometry(r, r, tw, 14); t.rotateZ(Math.PI / 2); t.translate(sx * hx, r, z);
    const m = new THREE.CylinderGeometry(r * 0.6, r * 0.6, tw + 0.03, 10); m.rotateZ(Math.PI / 2); m.translate(sx * hx, r, z);
    out.push(colored(t, COL.tire), colored(m, COL.rim));
  }
  return out;
}
const join = (arr) => mergeGeometries(arr.map((g) => { const q = g.index ? g.toNonIndexed() : g; if (q.attributes.uv) q.deleteAttribute('uv'); return q; }), false);

function carType(o) {
  const { L, W, H, hood, body, cabF, cabR, roofF, roofR, wheelR, wz } = o;
  const h2 = L / 2;
  const gc = 0.3;
  // alt gövde
  const lower = extrudeProfile([
    [-h2, gc + 0.1], [-h2 + 0.1, body * 0.95], [cabR - 0.25, body + 0.02], [cabF, body], [cabF + 0.12, hood + 0.02], [h2 - 0.3, hood - 0.08], [h2, hood - 0.3], [h2 - 0.02, gc + 0.05], [h2 - 0.25, gc - 0.06], [-h2 + 0.22, gc - 0.06],
  ], W, 0.08, 0.62, 0.1);
  // kabin camı
  const glass = extrudeProfile([[cabR - 0.2, body - 0.05], [roofR, H - 0.05], [roofF, H - 0.05], [cabF, body - 0.05]], W * 0.9, 0.05, body, 0.22);
  // tavan + direkler (boya)
  const roof = extrudeProfile([[roofR - 0.06, H - 0.11], [roofR + 0.05, H], [roofF - 0.05, H], [roofF + 0.06, H - 0.11]], W * 0.82, 0.05, 9, 0);
  const paint = [lower, roof];
  for (const sx of [-1, 1]) {
    const p = box(0.06, H - body - 0.04, 0.1, sx * W * 0.405, (H + body) / 2 - 0.03, (roofF + roofR) / 2 - 0.05);
    paint.push(p);
    paint.push(box(0.18, 0.12, 0.12, sx * (W / 2 + 0.08), body + 0.06, cabF - 0.35));
  }
  const detail = [
    colored(glass, COL.glass),
    colored(box(W * 0.98, 0.2, 0.14, 0, gc + 0.08, h2 - 0.02), COL.trim),
    colored(box(W * 0.98, 0.2, 0.14, 0, gc + 0.1, -h2 + 0.02), COL.trim),
    colored(box(W * 0.5, 0.16, 0.06, 0, hood - 0.38, h2 + 0.02), COL.trim),
    colored(box(0.5, 0.12, 0.05, 0, gc + 0.16, h2 + 0.06), COL.plate),
    colored(box(0.5, 0.12, 0.05, 0, gc + 0.3, -h2 - 0.03), COL.plate),
    ...(o.noWheels ? [] : wheelSet(wheelR, 0.24, W / 2 - 0.1, wz)),
  ];
  const head = [], tail = [];
  for (const sx of [-1, 1]) {
    head.push(box(0.4, 0.16, 0.12, sx * (W / 2 - 0.3), hood - 0.22, h2 - 0.04));
    tail.push(box(0.36, 0.17, 0.1, sx * (W / 2 - 0.27), body - 0.16, -h2 + 0.02));
  }
  return { paint: join(paint), detail: mergeGeometries(detail, false), head: join(head), tail: join(tail), L, W, H };
}

function boxVan(o) {
  const { L, W, H, winY0, winY1, wheelR, wz, slope = 0.35, front = 0.9 } = o;
  const h2 = L / 2, gc = 0.34;
  const body = extrudeProfile([
    [-h2, gc], [-h2 + 0.04, H - 0.12], [-h2 + 0.2, H], [h2 - slope - 0.3, H], [h2 - slope, H - 0.12], [h2 - 0.04, winY0 + 0.02], [h2, gc + front * 0.5], [h2 - 0.08, gc - 0.05], [-h2 + 0.1, gc - 0.05],
  ], W, 0.07, 1.2, 0.02);
  const detail = [];
  const n = Math.max(2, Math.round((L - 1.6) / 1.5));
  const z0 = -h2 + 0.35, z1 = h2 - slope - 0.55, step = (z1 - z0) / n;
  for (let i = 0; i < n; i++) for (const sx of [-1, 1]) {
    detail.push(colored(box(0.05, winY1 - winY0, step * 0.88, sx * (W / 2 - 0.0), (winY0 + winY1) / 2, z0 + step * (i + 0.5)), COL.glass));
  }
  const ws = new THREE.BoxGeometry(W * 0.86, Math.hypot(H - 0.25 - winY0, slope), 0.06);
  ws.rotateX(-Math.atan2(slope, H - 0.25 - winY0));
  ws.translate(0, (H - 0.2 + winY0) / 2, h2 - slope / 2 - 0.0);
  detail.push(colored(ws, COL.glass));
  detail.push(colored(box(W * 0.8, winY1 - winY0, 0.05, 0, (winY0 + winY1) / 2, -h2 - 0.04), COL.glass));
  detail.push(colored(box(W, 0.22, 0.14, 0, gc + 0.06, h2 - 0.02), COL.trim), colored(box(W, 0.22, 0.14, 0, gc + 0.06, -h2 + 0.02), COL.trim));
  detail.push(colored(box(0.52, 0.13, 0.05, 0, gc + 0.12, h2 + 0.07), COL.plate), colored(box(0.52, 0.13, 0.05, 0, gc + 0.3, -h2 - 0.08), COL.plate));
  detail.push(...wheelSet(wheelR, 0.28, W / 2 - 0.12, wz));
  if (o.sign) detail.push(colored(box(W * 0.62, 0.26, 0.06, 0, H - 0.02, h2 - slope - 0.22), 0xffb52e));
  if (o.ac) detail.push(colored(box(W * 0.6, 0.24, 1.8, 0, H + 0.1, -0.6), COL.white));
  const head = [], tail = [];
  for (const sx of [-1, 1]) {
    head.push(box(0.42, 0.2, 0.1, sx * (W / 2 - 0.36), gc + 0.42, h2 - 0.01));
    tail.push(box(0.2, 0.42, 0.08, sx * (W / 2 - 0.2), gc + 0.62, -h2 - 0.05));
  }
  return { paint: join([body]), detail: mergeGeometries(detail, false), head: join(head), tail: join(tail), L, W, H };
}

function truck() {
  const cab = extrudeProfile([[0.9, 0.5], [0.9, 2.3], [2.0, 2.3], [2.6, 1.45], [2.7, 0.5]], 2.0, 0.06, 1.3, 0.04);
  const cargo = box(2.15, 1.9, 3.9, 0, 1.72, -1.15);
  const detail = [
    colored(cargo, 0xe9e7e1),
    colored(box(1.9, 0.3, 5.0, 0, 0.6, -0.2), COL.trim),
    colored((() => { const g = new THREE.BoxGeometry(1.78, 0.98, 0.06); g.rotateX(-0.62); g.translate(0, 1.86, 2.33); return g; })(), COL.glass),
    colored(box(2.02, 0.5, 0.75, 0, 1.75, 1.55), COL.glass),
    colored(box(0.5, 0.13, 0.05, 0, 0.62, 2.76), COL.plate),
    ...wheelSet(0.42, 0.3, 0.92, [1.75, -1.9]),
  ];
  return {
    paint: join([cab]), detail: mergeGeometries(detail, false),
    head: join([box(0.36, 0.18, 0.08, -0.72, 0.85, 2.72), box(0.36, 0.18, 0.08, 0.72, 0.85, 2.72)]),
    tail: join([box(0.22, 0.16, 0.08, -0.8, 0.7, -3.1), box(0.22, 0.16, 0.08, 0.8, 0.7, -3.1)]),
    L: 5.9, W: 2.15, H: 2.7,
  };
}

let cache = null;
export function vehicleGeometries() {
  if (cache) return cache;
  const sedan = carType({ L: 4.5, W: 1.82, H: 1.46, hood: 0.96, body: 0.98, cabF: 0.92, cabR: -1.45, roofF: 0.15, roofR: -0.95, wheelR: 0.33, wz: [1.4, -1.38] });
  const hatch = carType({ L: 4.0, W: 1.78, H: 1.5, hood: 0.98, body: 1.0, cabF: 0.95, cabR: -1.62, roofF: 0.2, roofR: -1.45, wheelR: 0.32, wz: [1.28, -1.22] });
  const suv = carType({ L: 4.55, W: 1.9, H: 1.72, hood: 1.1, body: 1.12, cabF: 0.85, cabR: -1.95, roofF: 0.15, roofR: -1.7, wheelR: 0.38, wz: [1.42, -1.38] });
  // Taksi: sedan + tavan tabelası + dama şerit
  const taxi = { ...sedan };
  taxi.detail = mergeGeometries([
    sedan.detail,
    ...[-1, 1].flatMap((sx) => Array.from({ length: 9 }, (_, i) => colored(box(0.03, 0.1, 0.2, sx * 0.915, 0.74 + (i % 2) * 0.1, -1.5 + i * 0.36), COL.trim))),
  ], false);
  taxi.head = join([sedan.head, box(0.62, 0.2, 0.22, 0, 1.58, -0.3)]);
  cache = {
    sedan, hatch, suv, taxi,
    dolmus: boxVan({ L: 5.6, W: 2.0, H: 2.35, winY0: 1.22, winY1: 1.95, wheelR: 0.37, wz: [1.75, -1.6], slope: 0.75, front: 1.1, sign: true }),
    bus: boxVan({ L: 11.6, W: 2.5, H: 3.05, winY0: 1.3, winY1: 2.5, wheelR: 0.48, wz: [3.7, -3.0], slope: 0.22, sign: true, ac: true }),
    truck: truck(),
  };
  return cache;
}

export const PAINTS = {
  taxi: [0xf2b01e],
  dolmus: [0xf0bb2a],
  bus: [0xf2c11e, 0xf2c11e, 0x6b3f8e, 0xd7263d, 0x2a6db0],
  truck: [0xdedbd2, 0x2b4d7c, 0xa8322a],
  car: [0xf0f0ee, 0xf0f0ee, 0xe2e4e7, 0x1c1f24, 0x2c3440, 0x8b939c, 0x9aa1a8, 0xa82e2a, 0x264b7c, 0x31586b, 0x5d2b2b, 0xc4b294],
};

// Oyuncu aracı: tekerlekler ayrı (dönebilsin diye)
const PLAYER = {
  taxi: { L: 4.5, W: 1.82, H: 1.46, hood: 0.96, body: 0.98, cabF: 0.92, cabR: -1.45, roofF: 0.15, roofR: -0.95, wheelR: 0.33, wz: [1.4, -1.38] },
  hatchback: { L: 4.0, W: 1.78, H: 1.5, hood: 0.98, body: 1.0, cabF: 0.95, cabR: -1.62, roofF: 0.2, roofR: -1.45, wheelR: 0.32, wz: [1.28, -1.22] },
  sport: { L: 4.45, W: 1.92, H: 1.26, hood: 0.82, body: 0.86, cabF: 0.8, cabR: -1.75, roofF: -0.05, roofR: -0.75, wheelR: 0.35, wz: [1.42, -1.36] },
};
export function playerGeometry(style) {
  const o = PLAYER[style] || PLAYER.taxi;
  return { ...carType({ ...o, noWheels: true }), wheelR: o.wheelR, wz: o.wz };
}
