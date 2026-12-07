// Kavşak poligonu: kolların kaplamaları birleştirilir, iç bükey köşeler R yarıçapıyla yuvarlanır (bordür dönüşü).
// Yöntem: kaplama dörtgenlerinin işaretli uzaklık alanı (ızgara) → R kadar genişlet, R kadar daralt (kapama) → sıfır konturu.
// Her topoloji (T, Y, dört kol, göbekli, bölünmüş yol kesişimi) aynı yolla çözülür; kol uçları tam köşelere oturtulur.
import { ShapeUtils, Vector2 } from 'three';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Alan ızgarası: f (<0 içeride), arm: en yakın kaplamanın kolu (−1: iç parça)
function field(c, R, h, { quadsOf, sdQuad }) {
  const Q = [];
  c.arms.forEach((A, i) => { for (const q of quadsOf(A.W, A.max)) Q.push([q, i]); });
  for (const A of c.inner) for (const q of quadsOf(A.W)) Q.push([q, -1]);
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const [q] of Q) for (const p of q) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  const pad = R + 1.2; x0 -= pad; z0 -= pad; x1 += pad; z1 += pad;
  const nx = Math.ceil((x1 - x0) / h) + 1, nz = Math.ceil((z1 - z0) / h) + 1;
  if (nx * nz > 600000) return null;
  const d0 = new Float32Array(nx * nz).fill(1e3), arm = new Int16Array(nx * nz).fill(-2);
  for (const [q, ai] of Q) {
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
    for (const p of q) { a0 = Math.min(a0, p[0]); a1 = Math.max(a1, p[0]); b0 = Math.min(b0, p[1]); b1 = Math.max(b1, p[1]); }
    const i0 = Math.max(0, Math.floor((a0 - pad - x0) / h)), i1 = Math.min(nx - 1, Math.ceil((a1 + pad - x0) / h)), j0 = Math.max(0, Math.floor((b0 - pad - z0) / h)), j1 = Math.min(nz - 1, Math.ceil((b1 + pad - z0) / h));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = sdQuad(x0 + i * h, z0 + j * h, q), k = j * nx + i;
      if (d < d0[k]) { d0[k] = d; arm[k] = ai; }
    }
  }
  const G = { x0, z0, nx, nz, h, f: d0, arm };
  if (R <= 0.05) return G;
  // kapama
  const seg = contourSegs(G, R), H = new Map(), C = Math.max(1, R);
  for (const s of seg) { const k = `${Math.floor((s[0] + s[2]) / 2 / C)}_${Math.floor((s[1] + s[3]) / 2 / C)}`; (H.get(k) || H.set(k, []).get(k)).push(s); }
  const f = d0.slice();
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    if (d0[k] < 0 || d0[k] > R + h) continue;
    const x = x0 + i * h, z = z0 + j * h, cx = Math.floor(x / C), cz = Math.floor(z / C);
    let m = 1e9;
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const s of H.get(`${cx + a}_${cz + b}`) || []) {
      const ex = s[2] - s[0], ez = s[3] - s[1], t = clamp(((x - s[0]) * ex + (z - s[1]) * ez) / (ex * ex + ez * ez || 1), 0, 1), wx = x - s[0] - ex * t, wz = z - s[1] - ez * t;
      m = Math.min(m, wx * wx + wz * wz);
    }
    if (d0[k] < R && m < 1e8) f[k] = Math.min(d0[k], R - Math.sqrt(m));
  }
  G.f = f; G.d0 = d0;
  return G;
}

function cellSegs(G, L, fn) {
  const { x0, z0, nx, nz, h, f } = G, E = [];
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const k = j * nx + i, a = f[k] - L, b = f[k + 1] - L, c = f[k + nx + 1] - L, d = f[k + nx] - L;
    const m = (a < 0 ? 1 : 0) | (b < 0 ? 2 : 0) | (c < 0 ? 4 : 0) | (d < 0 ? 8 : 0);
    if (!m || m === 15) continue;
    const x = x0 + i * h, z = z0 + j * h;
    // kenar kimlikleri: yatay (i,j) çift, düşey tek
    const e = [[k * 2, x + (h * a) / (a - b), z], [(k + 1) * 2 + 1, x + h, z + (h * b) / (b - c)], [(k + nx) * 2, x + (h * d) / (d - c), z + h], [k * 2 + 1, x, z + (h * a) / (a - d)]];
    // içerisi solda kalacak yönde
    const T = { 1: [[3, 0]], 2: [[0, 1]], 3: [[3, 1]], 4: [[1, 2]], 6: [[0, 2]], 7: [[3, 2]], 8: [[2, 3]], 9: [[2, 0]], 11: [[2, 1]], 12: [[1, 3]], 13: [[1, 0]], 14: [[0, 3]] };
    let P = T[m];
    if (m === 5) P = a + b + c + d < 0 ? [[3, 2], [1, 0]] : [[3, 0], [1, 2]];
    if (m === 10) P = a + b + c + d < 0 ? [[0, 3], [2, 1]] : [[0, 1], [2, 3]];
    for (const [p, q] of P) fn(e[p], e[q], E);
  }
  return E;
}
const contourSegs = (G, L) => cellSegs(G, L, (p, q, E) => E.push([p[1], p[2], q[1], q[2]]));
function contourLoops(G) {
  const next = new Map(), pos = new Map();
  cellSegs(G, 0, (p, q) => { next.set(p[0], q[0]); pos.set(p[0], [p[1], p[2]]); pos.set(q[0], [q[1], q[2]]); });
  const loops = [];
  while (next.size) {
    const s = next.keys().next().value, L = [];
    let k = s;
    while (next.has(k)) { L.push(pos.get(k)); const q = next.get(k); next.delete(k); k = q; }
    if (k === s && L.length > 3) loops.push(L);
  }
  return loops;
}
const area = (p) => { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return a / 2; };
function sample(G, x, z) {
  const u = clamp((x - G.x0) / G.h, 0, G.nx - 1.001), v = clamp((z - G.z0) / G.h, 0, G.nz - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * G.nx + i, f = G.f;
  return (f[k] * (1 - a) + f[k + 1] * a) * (1 - b) + (f[k + G.nx] * (1 - a) + f[k + G.nx + 1] * a) * b;
}

// Kolların kesim uzaklığı (A.trim): köşe yuvarlaması bittiği yer. Kol kısaysa yarıçap küçültülür.
export function junctionShape(c, K) {
  let G = null, R = c.Rad;
  for (let it = 0; it < 4; it++, R = it === 3 ? 0 : R * 0.55) {
    G = field(c, R, 0.4, K);
    if (!G) return { fail: 'izgara' };
    let short = 0;
    for (const A of c.arms) {
      const W = A.W, end = Math.min(A.max, W[W.length - 1].s - 0.1);
      let last = A.hard, s = A.hard;
      for (; s < end; s += 0.25) {
        const [x, z] = K.ptAt(W, s), [x2, z2] = K.ptAt(W, Math.min(s + 0.3, W[W.length - 1].s)), l = Math.hypot(x2 - x, z2 - z) || 1, nx = (z2 - z) / l, nz = -(x2 - x) / l;
        let q = 1; while (q < W.length - 1 && W[q].s < s) q++;
        const t = clamp((s - W[q - 1].s) / (W[q].s - W[q - 1].s || 1), 0, 1), pr = W[q - 1].next || W[q - 1], hl = pr.l + (W[q].l - pr.l) * t, hr = pr.r + (W[q].r - pr.r) * t;
        const fill = sample(G, x + nx * (hl + 0.5), z + nz * (hl + 0.5)) < 0.3 || sample(G, x - nx * (hr + 0.5), z - nz * (hr + 0.5)) < 0.3;
        if (fill) last = s + 0.25; else if (s - last > 1.2) break;
      }
      A.trim = clamp(last + 0.15, 0.3, Math.max(0.3, end));
      if (s >= end - 0.3 && last > end - 0.6) short++;
    }
    if (!short) break;
  }
  return { G, R };
}

// ends: [{ A, R, i, l:[x,y,z], r:[x,y,z], y }] — kolların gerçek (istasyon eklenmiş) uçları
export function finishShape(c, ends, { NX, NY, NZ }) {
  const { G } = c.shape;
  for (const e of ends) {
    const ax = e.l[0] - e.r[0], az = e.l[2] - e.r[2], w = Math.hypot(ax, az);
    if (w < 0.5) return { fail: 'kol_dar' };
    e.cx = (e.l[0] + e.r[0]) / 2; e.cz = (e.l[2] + e.r[2]) / 2; e.w = w; e.tx = ax / w; e.tz = az / w;
    const W = e.A.W, p = at(W, e.A.trim - 1), q = at(W, e.A.trim + 1);
    e.ux = -e.tz; e.uz = e.tx;
    if (e.ux * (q[0] - p[0]) + e.uz * (q[1] - p[1]) < 0) { e.ux = -e.ux; e.uz = -e.uz; }
  }
  const F = { ...G, f: G.f.slice() };
  for (let j = 0; j < G.nz; j++) for (let i = 0; i < G.nx; i++) {
    const k = j * G.nx + i, a = G.arm[k];
    if (a < 0 || F.f[k] > 2) continue;
    const e = ends[a], u = (G.x0 + i * G.h - e.cx) * e.ux + (G.z0 + j * G.h - e.cz) * e.uz;
    if (u > F.f[k]) F.f[k] = u;
  }
  let loops = contourLoops(F).map((p) => ({ p, a: area(p) })).filter((q) => Math.abs(q.a) > 3);
  if (!loops.length) return { fail: 'bos' };
  loops.sort((p, q) => Math.abs(q.a) - Math.abs(p.a));
  const sgn = Math.sign(loops[0].a), outer = loops.filter((q) => Math.sign(q.a) === sgn);
  if (outer.length > 1 && outer[1].a / outer[0].a > 0.02) return { fail: 'parcali' };
  loops = [outer[0], ...loops.filter((q) => Math.sign(q.a) !== sgn)];
  // kol uçlarını oturt
  const rings = loops.map((q) => q.p.map((p) => ({ x: p[0], z: p[1], arm: -1 })));
  for (let ai = 0; ai < ends.length; ai++) {
    const e = ends[ai];
    let best = null;
    rings.forEach((ring, ri) => {
      const hit = ring.map((p) => { if (p.fix) return false; const dx = p.x - e.cx, dz = p.z - e.cz; return Math.abs(dx * e.ux + dz * e.uz) < 0.3 && Math.abs(dx * e.tx + dz * e.tz) < e.w / 2 + 0.25; });
      const n = hit.filter(Boolean).length;
      if (n && (!best || n > best.n)) best = { ring, ri, hit, n };
    });
    if (!best) return { fail: 'kol_ucu' };
    const { ring, hit } = best, N = ring.length;
    if (best.n > N - 2) return { fail: 'kol_ucu' };
    let s = 0; while (!(hit[s] && !hit[(s + N - 1) % N])) s++; // bir dizinin başı
    // en uzun ardışık dizi (2 noktaya kadar kopukluk köprülenir)
    let bs = -1, bl = 0;
    for (let q = 0; q < N; q++) {
      const a = (s + q) % N;
      if (!hit[a] || hit[(a + N - 1) % N]) continue;
      let l = 0, gap = 0, last = 0;
      while (l < N && gap <= 2) { if (hit[(a + l) % N]) { last = l; gap = 0; } else gap++; l++; }
      if (last + 1 > bl) { bl = last + 1; bs = a; }
    }
    const f = ring[bs], lat = (f.x - e.cx) * e.tx + (f.z - e.cz) * e.tz;
    const pl = { x: e.l[0], z: e.l[2], y: e.y, fix: 1 }, pr = { x: e.r[0], z: e.r[2], y: e.y, fix: 1 };
    const ins = lat > 0 ? [pl, pr] : [pr, pl];
    ins[0].edge = ai; // bu köşeden sonrakine giden kenar kol ağzıdır
    const keep = [];
    for (let q = 0; q < N - bl; q++) keep.push(ring[(bs + bl + q) % N]);
    best.ring.length = 0; best.ring.push(...ins, ...keep);
  }
  // sadeleştir (sabit köşeler arasında Douglas–Peucker, 2,5 cm)
  const out = rings.map((ring) => {
    const fx = ring.map((p, i) => (p.fix ? i : -1)).filter((i) => i >= 0);
    if (!fx.length) { fx.push(0, ring.length >> 1); }
    const res = [];
    for (let q = 0; q < fx.length; q++) {
      const a = fx[q], b = fx[(q + 1) % fx.length], L = [];
      for (let i = a; ; i = (i + 1) % ring.length) { L.push(ring[i]); if (i === b && L.length > 1) break; }
      res.push(...dp(L, 0.025).slice(0, -1));
    }
    return res.filter((p, i) => { const o = res[(i + 1) % res.length]; return p.fix || Math.hypot(p.x - o.x, p.z - o.z) > 0.03; });
  }).filter((r) => r.length >= 3);
  // kot: her kol ve iç parça, noktanın kendi eksenine dik izdüşümündeki kotu önerir (yol enine düzdür); öneriler noktanın o yolun
  // kaplama kenarına uzaklığıyla ağırlıklanır. Aşama 4'e dek eksen örneklerinin uzaklık ağırlıklı ortalamasıydı: dik kolun köşesi karşı yolun
  // kotunu da alıyor, kolun 0,5 m üstünde kalıyordu (Hakim Sokağı: araç şeridi köşe ile kesim kenarı arasındaki eğik üçgenden geçip havalanıyordu).
  const AX = [];
  for (const A of c.arms) AX.push(A.W.filter((p) => p.s <= A.trim + 0.01).concat([{ ...at3(A.W, A.trim), s: A.trim }]));
  for (const A of c.inner) AX.push(A.W);
  let y0 = 1e9, y1 = -1e9; for (const L of AX) for (const p of L) { y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  const yAt = (x, z) => {
    let a = 0, b = 0;
    for (const L of AX) {
      let bd = 1e18, h = 0, hw = 0;
      for (let i = 1; i < L.length; i++) {
        const p = L[i - 1], q = L[i], dx = q.x - p.x, dz = q.z - p.z, l2 = dx * dx + dz * dz;
        const t = l2 > 1e-6 ? clamp(((x - p.x) * dx + (z - p.z) * dz) / l2, 0, 1) : 0, ex = x - p.x - dx * t, ez = z - p.z - dz * t, d = ex * ex + ez * ez;
        if (d < bd) { bd = d; h = p.y + (q.y - p.y) * t; const left = ex * dz - ez * dx > 0; hw = left ? p.l + (q.l - p.l) * t : p.r + (q.r - p.r) * t; }
      }
      if (L.length === 1) { bd = (x - L[0].x) ** 2 + (z - L[0].z) ** 2; h = L[0].y; hw = 0; }
      const de = Math.max(0, Math.sqrt(bd) - hw), w = 1 / (de * de + 0.05) ** 2;
      a += h * w; b += w;
    }
    return a / b;
  };
  const pts = [], idx = [];
  for (const r of out) idx.push(r.map((p) => { pts.push([p.x, p.y ?? yAt(p.x, p.z), p.z]); return pts.length - 1; }));
  const V = (r) => r.map((i) => new Vector2(pts[i][0], pts[i][2]));
  const o2 = V(idx[0]), h2 = idx.slice(1).map(V);
  const flat = idx.flat(); // triangulateShape dizini: dış + delikler sırayla
  let tri = ShapeUtils.triangulateShape(o2.slice(), h2.map((q) => q.slice())).map((t) => t.map((i) => flat[i]));
  const cross = (a, b, d) => (pts[b][0] - pts[a][0]) * (pts[d][2] - pts[a][2]) - (pts[b][2] - pts[a][2]) * (pts[d][0] - pts[a][0]);
  let sum = 0; for (const t of tri) sum += Math.abs(cross(...t)) / 2;
  const want = Math.abs(area(out[0].map((p) => [p.x, p.z]))) - out.slice(1).reduce((s, r) => s + Math.abs(area(r.map((p) => [p.x, p.z]))), 0);
  if (Math.abs(sum - want) > 0.02 * want + 0.3) return { fail: 'ucgen' };
  // düğümler iç nokta olarak: yol ekseninin kotu poligonda da tutsun
  const inner = [...c.N].map((n) => [NX[n], NY[n], NZ[n]]);
  if (c.warp > 0.12) for (const A of [...c.arms, ...c.inner]) { const e = c.arms.includes(A) ? A.trim : A.W[A.W.length - 1].s, k = Math.floor(e / 3); for (let q = 1; q <= k; q++) { const p = at(A.W, (e * q) / (k + 1)); if (!inner.some((o) => Math.hypot(o[0] - p[0], o[2] - p[1]) < 1.2)) inner.push([p[0], p[2], p[1]]); } } // eğri yüzeyde eksen boyunca ara noktalar
  // eğimli kol (kesimden düğüme ≥ 25 cm ve %6): kaplamanın iki yanında 3 m arayla ara nokta; köşe üçgeni kolun sürüş alanına eğik girmesin
  for (const A of c.arms) {
    const e = A.trim, ya = at(A.W, 0)[2], yb = at(A.W, e)[2];
    if (e < 2.5 || Math.abs(yb - ya) < Math.max(0.25, e * 0.06)) continue;
    for (let s = e - 0.8; s > 0.5; s -= 3) {
      const p = at(A.W, s), p2 = at(A.W, Math.min(e, s + 0.5)), p1 = at(A.W, Math.max(0, s - 0.5)), tx = p2[0] - p1[0], tz = p2[1] - p1[1], tl = Math.hypot(tx, tz) || 1, nx = -tz / tl, nz = tx / tl;
      const q = at3(A.W, s);
      for (const o of [q.l - 0.6, -(q.r - 0.6)]) {
        if (Math.abs(o) < 0.8) continue;
        const x = p[0] + nx * o, z = p[1] + nz * o;
        if (!inner.some((v) => Math.hypot(v[0] - x, v[2] - z) < 1.2)) inner.push([x, yAt(x, z), z]);
      }
    }
  }
  for (const p of inner) {
    const e = pts.length;
    for (let q = 0; q < tri.length; q++) {
      const [a, b, d] = tri[q];
      pts.push(p);
      const A = cross(a, b, e), B = cross(b, d, e), D = cross(d, a, e), T = cross(a, b, d);
      pts.pop();
      if (!T || A / T < 0.02 || B / T < 0.02 || D / T < 0.02) continue;
      pts.push(p); tri.splice(q, 1, [a, b, e], [b, d, e], [d, a, e]);
      break;
    }
  }
  // iç noktalar yalnız içine düştükleri üçgeni böler; kulak kırpmanın uzun kenarları kalır. Eğimli kolun alçak köşesinden karşı köşeye uzanan
  // ince üçgen, kenarı boyunca kotu doğrusal indirip iç noktaların arasında oluk açar (Levent, Hakim Sokağı kavşağı: 0,4 m). İç kenarları
  // Delaunay ölçütüyle çevir: sınır kenarı tek üçgene ait olduğundan değişmez, alan ve kapsam aynı kalır.
  flipDelaunay(tri, pts);
  tri = tri.filter((t) => Math.abs(cross(...t)) > 1e-4).map((t) => (cross(...t) < 0 ? t : [t[0], t[2], t[1]])); // yukarı bakan sarım (world.js disk ile aynı)
  let cx = 0, cz = 0; for (const n of c.N) { cx += NX[n] / c.N.size; cz += NZ[n] / c.N.size; }
  return { pts, tri: tri.flat(), rings: out.map((r, ri) => r.map((p, i) => idx[ri][i] * 2 + (p.edge !== undefined ? 1 : 0))), cx, cz, area: want, k: Math.min(...c.arms.map((A) => A.a.R.k), 3), dy: y1 - y0 };
}
function flipDelaunay(tri, pts) {
  const X = (i) => pts[i][0], Z = (i) => pts[i][2];
  const orient = (a, b, c) => (X(b) - X(a)) * (Z(c) - Z(a)) - (Z(b) - Z(a)) * (X(c) - X(a));
  const inCirc = (a, b, c, d) => {
    const ax = X(a) - X(d), az = Z(a) - Z(d), bx = X(b) - X(d), bz = Z(b) - Z(d), cx = X(c) - X(d), cz = Z(c) - Z(d);
    const det = (ax * ax + az * az) * (bx * cz - cx * bz) - (bx * bx + bz * bz) * (ax * cz - cx * az) + (cx * cx + cz * cz) * (ax * bz - bx * az);
    return orient(a, b, c) > 0 ? det : -det;
  };
  let flips = 0;
  for (let it = 0; it < 60; it++) {
    const E = new Map();
    tri.forEach((t, q) => { for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3], key = a < b ? a * 65536 + b : b * 65536 + a; (E.get(key) || E.set(key, []).get(key)).push(q); } });
    const used = new Set(); let n = 0;
    for (const [key, L] of E) {
      if (L.length !== 2 || used.has(L[0]) || used.has(L[1])) continue;
      const a = Math.floor(key / 65536), b = key % 65536, c = tri[L[0]].find((v) => v !== a && v !== b), d = tri[L[1]].find((v) => v !== a && v !== b);
      if (c === undefined || d === undefined || c === d) continue;
      if (orient(a, b, c) * orient(a, b, d) >= 0 || orient(c, d, a) * orient(c, d, b) >= 0) continue; // dışbükey değil
      if (inCirc(a, b, c, d) <= 1e-6) continue;
      tri[L[0]] = [a, c, d]; tri[L[1]] = [b, d, c]; used.add(L[0]); used.add(L[1]); n++;
    }
    flips += n; if (!n) break;
  }
  return flips;
}
function at3(W, s) { let q = 1; while (q < W.length - 1 && W[q].s < s) q++; const a = W[q - 1], b = W[q] || a, t = clamp((s - a.s) / (b.s - a.s || 1), 0, 1); return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: a.y + (b.y - a.y) * t, l: a.l + (b.l - a.l) * t, r: a.r + (b.r - a.r) * t }; }
function at(W, s) { let q = 1; while (q < W.length - 1 && W[q].s < s) q++; const a = W[q - 1], b = W[q] || a, t = clamp((s - a.s) / (b.s - a.s || 1), 0, 1); return [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, a.y + (b.y - a.y) * t]; }
function dp(L, eps) {
  if (L.length < 3) return L;
  const a = L[0], b = L[L.length - 1], ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez || 1;
  let m = 0, mi = 0;
  for (let i = 1; i < L.length - 1; i++) { const t = clamp(((L[i].x - a.x) * ex + (L[i].z - a.z) * ez) / l2, 0, 1), d = Math.hypot(L[i].x - a.x - ex * t, L[i].z - a.z - ez * t); if (d > m) { m = d; mi = i; } }
  if (m < eps) return [a, b];
  return [...dp(L.slice(0, mi + 1), eps).slice(0, -1), ...dp(L.slice(mi), eps)];
}
