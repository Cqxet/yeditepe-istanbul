import * as THREE from 'three';

// Şehir Hatları vapuru, yolcu motoru ve arabalı vapur: kodla kurulan gemi modelleri (pruva +z).
const C = (h) => new THREE.Color(h);

export function builder() {
  const pos = [], col = [], win = [];
  const extra = [];
  const tri = (a, b, c, hex, out = pos) => { out.push(...a, ...b, ...c); if (out === pos) { const k = C(hex); for (let i = 0; i < 3; i++) col.push(k.r, k.g, k.b); } };
  const quad = (a, b, c, d, hex, out) => { tri(a, b, c, hex, out); tri(a, c, d, hex, out); };
  const B = {
    tri, quad,
    raw(g, hex) { g = g.index ? g.toNonIndexed() : g; const p = g.attributes.position; for (let i = 0; i < p.count; i += 3) tri([p.getX(i), p.getY(i), p.getZ(i)], [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)], [p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)], hex); },
    box(w, h, d, x, y, z, hex, rx = 0, ry = 0) { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); g.translate(x, y, z); B.raw(g, hex); },
    cyl(r0, r1, h, x, y, z, hex, seg = 14, sx = 1, sz = 1, rx = 0) { const g = new THREE.CylinderGeometry(r0, r1, h, seg); g.scale(sx, 1, sz); if (rx) g.rotateX(rx); g.translate(x, y, z); B.raw(g, hex); },
    // plan: [[x,z]...] (saat yönü tersi) duvar + tavan
    prism(plan, y0, y1, hex, roof, roofOut = 0) {
      const n = plan.length;
      for (let i = 0; i < n; i++) { const a = plan[i], b = plan[(i + 1) % n]; quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], hex); }
      B.slab(plan.map(([x, z]) => { const l = Math.hypot(x, z * 0.2) || 1; return [x + (x / l) * roofOut, z + Math.sign(z) * roofOut * 0.6]; }), y1, y1 + 0.14, roof);
    },
    slab(plan, y0, y1, hex) {
      const ct = plan.map((p) => new THREE.Vector2(p[0], p[1])), f = THREE.ShapeUtils.triangulateShape(ct, []);
      for (const [a, b, c] of f) { tri([plan[a][0], y1, plan[a][1]], [plan[c][0], y1, plan[c][1]], [plan[b][0], y1, plan[b][1]], hex); tri([plan[a][0], y0, plan[a][1]], [plan[b][0], y0, plan[b][1]], [plan[c][0], y0, plan[c][1]], hex); }
      const n = plan.length;
      for (let i = 0; i < n; i++) { const a = plan[i], b = plan[(i + 1) % n]; quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], hex); }
    },
    // duvar boyunca pencere dizisi: plan kenarlarına, dışa doğru 2 cm
    windows(plan, y0, y1, step, w, frame = 0x3b2a1c) {
      const n = plan.length;
      for (let i = 0; i < n; i++) {
        const a = plan[i], b = plan[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < w + 0.4) continue;
        const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, nx = -uz, nz = ux, k = Math.max(1, Math.floor(L / step));
        for (let q = 0; q < k; q++) {
          const m = ((q + 0.5) * L) / k, P = (t, y, o) => [a[0] + ux * t + nx * o, y, a[1] + uz * t + nz * o];
          quad(P(m - w / 2 - 0.07, y0 - 0.07, 0.015), P(m + w / 2 + 0.07, y0 - 0.07, 0.015), P(m + w / 2 + 0.07, y1 + 0.07, 0.015), P(m - w / 2 - 0.07, y1 + 0.07, 0.015), frame);
          quad(P(m - w / 2, y0, 0.03), P(m + w / 2, y0, 0.03), P(m + w / 2, y1, 0.03), P(m - w / 2, y1, 0.03), 0, win);
        }
      }
    },
    // plan çevresinde şerit (cam kuşağı ya da renk bandı)
    ring(plan, y0, y1, off, hex, glass) {
      const n = plan.length, o = plan.map((p, i) => { const a = plan[(i + n - 1) % n], b = plan[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return [p[0] - (dz / l) * off, p[1] + (dx / l) * off]; });
      for (let i = 0; i < n; i++) { const a = o[i], b = o[(i + 1) % n]; quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], hex, glass ? win : pos); }
    },
    rail(line, y, hex = 0xf2efe8, close = false) {
      const n = line.length - (close ? 0 : 1);
      for (let i = 0; i < n; i++) {
        const a = line[i], b = line[(i + 1) % line.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 0.3) continue;
        const ry = Math.atan2(b[0] - a[0], b[1] - a[1]), mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
        for (const h of [0.35, 0.68, 1.02]) B.box(0.045, 0.045, L, mx, y + h, mz, hex, 0, ry);
        const k = Math.max(1, Math.round(L / 1.6));
        for (let q = 0; q <= k; q++) B.box(0.05, 1.02, 0.05, a[0] + ((b[0] - a[0]) * q) / k, y + 0.51, a[1] + ((b[1] - a[1]) * q) / k, hex);
      }
    },
    // st: [z, yarı genişlik güverte, yarı genişlik su hattı, güverte yüksekliği]
    hull(st, colors) {
      const lv = (s) => [[s[2] * 0.55, -1.3], [s[2], -0.1], [s[2] + (s[1] - s[2]) * 0.18, 0.42], [s[2] + (s[1] - s[2]) * 0.26, 0.6], [s[1], s[3]], [s[1] + 0.05, s[3] + 0.02]];
      const ch = [colors[0], colors[0], colors[1], colors[2], colors[2]];
      for (let i = 1; i < st.length; i++) {
        const A = lv(st[i - 1]), D = lv(st[i]), za = st[i - 1][0], zb = st[i][0];
        for (let k = 0; k < 5; k++) for (const s of [1, -1]) {
          const p = [[A[k][0] * s, A[k][1], za], [D[k][0] * s, D[k][1], zb], [D[k + 1][0] * s, D[k + 1][1], zb], [A[k + 1][0] * s, A[k + 1][1], za]];
          if (s > 0) quad(p[0], p[3], p[2], p[1], ch[k]); else quad(p[0], p[1], p[2], p[3], ch[k]);
        }
        quad([-st[i - 1][1], st[i - 1][3], za], [-st[i][1], st[i][3], zb], [st[i][1], st[i][3], zb], [st[i - 1][1], st[i - 1][3], za], colors[3]);
      }
      const T = lv(st[0]), z = st[0][0];
      for (let k = 0; k < 4; k++) quad([-T[k][0], T[k][1], z], [-T[k + 1][0], T[k + 1][1], z], [T[k + 1][0], T[k + 1][1], z], [T[k][0], T[k][1], z], ch[k]);
    },
    done() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.computeVertexNormals();
      const w = new THREE.BufferGeometry();
      w.setAttribute('position', new THREE.Float32BufferAttribute(win, 3));
      w.computeVertexNormals();
      for (const q of [g, w, ...extra]) q.computeBoundingSphere();
      return { body: g, win: w };
    },
  };
  return B;
}
// yuvarlak burunlu plan: yarı genişlik w, kıç z0, pruva z1
export const capsule = (w, z0, z1, nose, tail = 0.4) => {
  const p = [];
  for (let i = 0; i <= 6; i++) { const a = (i / 6) * Math.PI; p.push([w * Math.cos(a), z1 - nose + Math.sin(a) * nose]); }
  if (tail > 0.2) for (let i = 0; i <= 2; i++) { const a = Math.PI + (i / 2) * Math.PI; p.push([w * Math.cos(a), z0 + tail + Math.sin(a) * tail]); } else p.push([-w, z0], [w, z0]);
  return p.reverse();
};
const WHITE = 0xf1eee6, WOOD = 0x8a5a32, DECK = 0x9c7a52, BLACK = 0x14181d, RED = 0x7a1d18, YEL = 0xf0b323;

function vapur() {
  const B = builder(), L = 52;
  const st = [[-25, 4.2, 3.4, 2.6], [-22, 5.1, 4.5, 2.5], [-14, 5.6, 5.2, 2.4], [0, 5.7, 5.4, 2.4], [10, 5.5, 5.0, 2.5], [17, 4.6, 3.6, 2.8], [22, 2.8, 1.6, 3.2], [25.2, 0.9, 0.25, 3.6], [26, 0.1, 0.02, 3.7]];
  B.hull(st, [RED, 0xe9e5da, BLACK, DECK]);
  // lumboz + borda çizgisi
  const main = capsule(4.75, -21, 15.5, 4.5, 2.2), upper = capsule(4.1, -12, 13.5, 4.2, 1.6);
  B.prism(main, 2.45, 5.15, WHITE, WHITE, 0.75);
  B.windows(main, 3.35, 4.5, 1.55, 1.1);
  B.box(9.55, 0.12, 30, 0, 2.95, -3, WOOD);
  B.prism(upper, 5.3, 7.85, WHITE, WHITE, 0.55);
  B.windows(upper, 6.1, 7.2, 1.5, 1.05);
  // üst güverte (kıçta açık) + tente
  const deck = capsule(5.2, -22.5, 16.4, 4.8, 2.4);
  B.slab(deck, 5.15, 5.3, DECK);
  B.rail(deck, 5.3, WHITE, true);
  B.rail([[-5.2, -21], [-4.4, -24.4], [4.4, -24.4], [5.2, -21]], 2.5, WHITE);
  B.rail([[4.6, 16], [3.0, 20.5], [0.6, 24], [-0.6, 24], [-3.0, 20.5], [-4.6, 16]], 3.0, WHITE);
  for (const z of [-20, -16.5, -13]) for (const x of [-4.4, 4.4]) B.cyl(0.07, 0.07, 2.5, x, 6.5, z, WHITE, 8);
  B.box(9.6, 0.1, 9.5, 0, 7.8, -16.8, WHITE);
  // açık güverte bankları
  for (const z of [-20.5, -18.6, -16.7, -14.8]) for (const x of [-2.2, 2.2]) { B.box(3.2, 0.06, 0.42, x, 5.75, z, WOOD); B.box(3.2, 0.45, 0.06, x, 6.02, z - 0.22, WOOD); for (const q of [-1.4, 1.4]) B.box(0.06, 0.45, 0.36, x + q, 5.52, z, 0x2a2d31); }
  for (const s of [-1, 1]) for (let z = -8; z < 10; z += 3.2) { B.box(0.42, 0.06, 2.4, s * 4.75, 5.75, z, WOOD); B.box(0.06, 0.4, 2.4, s * 4.55, 6.0, z, WOOD); }
  // kaptan köşkü
  const br = capsule(2.7, 7.2, 12.2, 2.0, 0.6);
  B.prism(br, 8.0, 10.3, WHITE, WHITE, 0.45);
  B.windows(br, 8.9, 9.8, 0.95, 0.8, 0x22262b);
  B.slab(capsule(4.2, 5.8, 13.4, 3.4, 0.4), 7.95, 8.05, DECK);
  B.rail(capsule(4.2, 5.8, 13.4, 3.4, 0.4), 8.05, WHITE, true);
  for (const s of [-1, 1]) { B.box(1.6, 1.1, 1.5, s * 3.5, 8.6, 9.6, WHITE); B.box(0.1, 0.5, 1.2, s * 4.32, 8.85, 9.6, 0x16202a); }
  // baca: sarı, siyah tepe, çapa amblemi
  B.cyl(1.15, 1.45, 4.6, 0, 10.2, -1.5, YEL, 20, 0.85, 1.25); B.cyl(1.16, 1.17, 0.9, 0, 12.4, -1.5, BLACK, 20, 0.86, 1.26); B.cyl(0.9, 0.9, 0.1, 0, 12.9, -1.5, 0x050505, 20, 0.86, 1.26);
  for (const s of [-1, 1]) { const d = new THREE.CircleGeometry(0.62, 18); d.rotateY((s * Math.PI) / 2); d.translate(s * 1.16, 10.6, -1.5); B.raw(d, 0xb3201f); B.box(0.03, 0.75, 0.1, s * 1.18, 10.6, -1.5, WHITE, 0.7); B.box(0.03, 0.75, 0.1, s * 1.18, 10.6, -1.5, WHITE, -0.7); }
  // direk, radar, bayrak, can filikası, simitler
  B.cyl(0.09, 0.14, 6.5, 0, 13.2, 6.6, WHITE, 8); B.box(2.6, 0.08, 0.1, 0, 14.6, 6.6, WHITE); B.box(1.5, 0.14, 0.2, 0, 12.4, 6.9, 0xdadde0);
  B.cyl(0.05, 0.05, 3.2, 0, 6.8, -24, WHITE, 6, 1, 1, -0.25); B.box(0.03, 0.9, 1.35, 0, 7.8, -25.2, 0xd0121f);
  for (const s of [-1, 1]) for (const z of [-7.5, 2.2]) { const g = new THREE.CapsuleGeometry(0.75, 3.2, 4, 10); g.rotateX(Math.PI / 2); g.scale(0.85, 0.8, 1); g.translate(s * 3.4, 8.9, z - 2); B.raw(g, 0xe8662a); for (const q of [-1.2, 1.2]) B.box(0.1, 1.5, 0.1, s * 4.2, 8.7, z - 2 + q, WHITE); }
  for (const s of [-1, 1]) for (const z of [-18, -9, 0, 8]) { const g = new THREE.TorusGeometry(0.34, 0.09, 6, 14); g.rotateY(Math.PI / 2); g.translate(s * 4.82, 4.9, z); B.raw(g, 0xe8662a); }
  for (const z of [-16, -8, 0, 8]) for (const s of [-1, 1]) B.cyl(0.42, 0.42, 0.5, s * 5.75, 1.6, z, 0x0c0d0f, 10, 1, 1, 0);
  return { ...B.done(), L, W: 11.4, deckY: 5.3, spots: [[-2.6, -20.4, 0], [1.4, -18.5, 0], [2.9, -16.6, 0], [-1.2, -14.7, 0], [-4.9, -10, 1], [4.9, 4, 1], [4.9, -19, 1], [0.6, -22, 1], [-4.9, 9, 1], [2, 14.6, 1]] };
}
function motor() {
  const B = builder(), L = 30;
  const st = [[-14.5, 3.0, 2.5, 1.7], [-11, 3.3, 3.0, 1.6], [0, 3.5, 3.2, 1.6], [7, 3.2, 2.6, 1.8], [11.5, 2.0, 1.0, 2.2], [14.6, 0.4, 0.05, 2.6], [15, 0.05, 0.01, 2.65]];
  B.hull(st, [0x18466e, WHITE, WHITE, 0x7d8a8f]);
  const cab = capsule(2.9, -12, 9.5, 2.6, 0.6);
  B.prism(cab, 1.65, 4.0, WHITE, WHITE, 0.4);
  B.windows(cab, 2.45, 3.45, 1.35, 1.1, 0x2b3138);
  B.box(5.86, 0.35, 20, 0, 1.95, -2, 0x1f5f9c);
  const dk = capsule(3.15, -13.2, 9.8, 2.8, 0.4);
  B.slab(dk, 4.0, 4.12, 0x8d9498); B.rail(dk, 4.12, 0xe6e4de, true);
  for (let z = -11; z < 4; z += 2.5) for (const x of [-2.5, 2.5]) B.cyl(0.05, 0.05, 2.3, x, 5.25, z, WHITE, 6);
  B.box(6.0, 0.1, 16, 0, 6.4, -3.6, 0x1f5f9c);
  for (let z = -10.5; z < 3; z += 1.5) for (const x of [-1.55, 1.55]) { B.box(2.1, 0.05, 0.4, x, 4.55, z, 0x2a6db0); B.box(2.1, 0.4, 0.05, x, 4.8, z - 0.2, 0x2a6db0); B.box(0.05, 0.42, 0.3, x, 4.33, z, 0x2a2d31); }
  const br = capsule(1.7, 4.6, 8.4, 1.3, 0.3);
  B.prism(br, 4.12, 6.1, WHITE, WHITE, 0.3); B.windows(br, 4.9, 5.6, 0.85, 0.7, 0x22262b);
  B.cyl(0.06, 0.09, 3.6, 0, 8, 4.6, WHITE, 6); B.box(1.2, 0.1, 0.15, 0, 8.2, 4.8, 0xdadde0); B.box(0.03, 0.7, 1.0, 0, 5.3, -14.6, 0xd0121f); B.cyl(0.04, 0.04, 2.2, 0, 4.6, -14, WHITE, 6);
  for (const s of [-1, 1]) for (const z of [-9, -3, 3]) { const g = new THREE.TorusGeometry(0.3, 0.08, 6, 12); g.rotateY(Math.PI / 2); g.translate(s * 2.96, 3.75, z); B.raw(g, 0xe8662a); B.cyl(0.3, 0.3, 0.6, s * 3.45, 1.0, z, 0x0c0d0f, 8); }
  return { ...B.done(), L, W: 7, deckY: 4.12, spots: [[-1.4, -10.4, 0], [1.2, -8.9, 0], [-1.8, -5.9, 0], [1.6, -2.9, 0], [0, -12.4, 1], [2.8, 2, 1]] };
}
function feribot() {
  const B = builder(), L = 66, st = [];
  for (const z of [-33, -31, -26, -18, 0, 18, 26, 31, 33]) { const t = Math.abs(z) / 33, w = 8.2 * (1 - Math.pow(t, 6) * 0.35); st.push([z, w, w - 0.5 - t * 0.6, 2.2]); }
  B.hull(st, [RED, WHITE, 0x1d3f66, 0x55585c]);
  // yan galeriler
  for (const s of [-1, 1]) {
    const pl = [[s * 5.6, -22], [s * 8.0, -22], [s * 8.0, 22], [s * 5.6, 22]];
    const plan = s > 0 ? pl.slice().reverse() : pl;
    B.prism(plan, 2.2, 6.2, WHITE, WHITE, 0); B.windows(plan, 3.6, 4.7, 2.0, 1.4, 0x22262b);
  }
  B.slab([[-8.2, -23], [8.2, -23], [8.2, 23], [-8.2, 23]].reverse(), 6.2, 6.4, 0x8d9498);
  B.rail([[-8.2, -23], [8.2, -23], [8.2, 23], [-8.2, 23]], 6.4, WHITE, true);
  const sal = capsule(5.4, -15, 15, 3, 3); B.prism(sal, 6.4, 9.0, WHITE, WHITE, 0.5); B.windows(sal, 7.2, 8.3, 1.6, 1.2, 0x2b3138);
  const br = capsule(2.6, -3.5, 3.5, 1.6, 1.6); B.prism(br, 9.15, 11.5, WHITE, WHITE, 0.4); B.windows(br, 10.0, 10.9, 0.95, 0.8, 0x22262b);
  for (const s of [-1, 1]) { B.cyl(0.8, 0.95, 4, s * 4.2, 10.8, 0, YEL, 16); B.cyl(0.81, 0.82, 0.8, s * 4.2, 12.6, 0, BLACK, 16); }
  B.cyl(0.1, 0.14, 5, 0, 14, 0, WHITE, 8); B.box(2, 0.1, 0.12, 0, 15, 0, WHITE);
  for (const s of [-1, 1]) { B.box(9, 0.25, 5, 0, 3.2, s * 35, 0x55585c, s * -0.42); B.box(0.4, 1.0, 10, -6.2, 2.7, s * 28, WHITE); B.box(0.4, 1.0, 10, 6.2, 2.7, s * 28, WHITE); }
  // güvertede araçlar
  const cc = [0xf0f0ee, 0x21497a, 0x9c2823, 0x2b3038, 0xa7adb4, 0xf2b01e];
  for (let z = -26; z <= 26; z += 5.6) for (const x of [-3.6, 0, 3.6]) { const k = Math.abs(Math.round(z * 3 + x * 7)); if (k % 5 === 0) continue; const c = cc[k % 6]; B.box(1.75, 0.6, 4.3, x, 2.75, z, c); B.box(1.5, 0.5, 2.2, x, 3.25, z - 0.2, 0x12181f); B.box(1.45, 0.06, 1.9, x, 3.52, z - 0.2, c); }
  return { ...B.done(), L, W: 16.4, deckY: 6.4, spots: [[7.4, -16, 1], [-7.4, 8, 1], [6.8, 18, 1], [-7, -10, 1], [0, 18, 1]] };
}

export function createFerryKit() {
  const kinds = { vapur: vapur(), motor: motor(), feribot: feribot() };
  const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.05, side: THREE.DoubleSide });
  const winMat = new THREE.MeshStandardMaterial({ color: 0x0e1620, roughness: 0.08, metalness: 0.4, emissive: 0xffcf8a, emissiveIntensity: 0.1, side: THREE.DoubleSide });
  const wakeU = { uT: { value: 0 }, uLight: { value: 1 } };
  const mkWake = (L, W) => {
    const g = new THREE.PlaneGeometry(W * 5, L * 3.2, 1, 1);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0.14, -L * 1.25);
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...wakeU, uV: { value: 1 }, uHull: { value: 1 / 5 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vUv; uniform float uT, uV, uHull, uLight;
        float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          float back = vUv.y, x = abs(vUv.x - 0.5) * 2.0; // back: 0 uzak kıç, 1 pruva
          float t = clamp((0.92 - back) / 0.92, 0.0, 1.0);
          float foam = n(vec2(vUv.x * 46.0, back * 70.0 + uT * 2.2 * uV)) * 0.6 + n(vec2(vUv.x * 110.0, back * 160.0 + uT * 3.0 * uV)) * 0.4;
          float w = uHull * (1.05 + t * 0.5);
          float stern = (1.0 - smoothstep(w * 0.55, w, x)) * smoothstep(0.80, 0.62, back) * smoothstep(0.0, 0.5, back);
          float arm = uHull * 0.95 + t * 0.72;
          float vee = (1.0 - smoothstep(0.0, 0.05 + 0.10 * t, abs(x - arm))) * (1.0 - t) * smoothstep(1.0, 0.9, back);
          float a = (stern * smoothstep(0.30, 0.72, foam) * 0.75 + vee * smoothstep(0.35, 0.7, foam) * 0.55) * uV;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vec3(0.82, 0.88, 0.9) * uLight, a);
        }`,
    });
    const q = new THREE.Mesh(g, m);
    q.renderOrder = 2;
    return q;
  };
  return {
    kinds, winMat, wakeU,
    kindOf(name) { return /Turyol|Dentur|Mavi Marmara|Avrasya/i.test(name || '') ? 'motor' : /Harem|Tren|Araba|Feribot|Topçular|Eskihisar|İstinye/i.test(name || '') ? 'feribot' : 'vapur'; },
    make(scene, kind) {
      const k = kinds[kind], g = new THREE.Group();
      for (const [geo, mat, cast] of [[k.body, bodyMat, true], [k.win, winMat, false]]) { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; g.add(m); }
      const wake = mkWake(k.L, k.W);
      g.add(wake);
      scene.add(g);
      return { g, wake, spec: k };
    },
  };
}
