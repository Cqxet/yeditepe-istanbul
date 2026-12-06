// Kaplama sürekliliği (oyun açılmaz): yol ekseninin ve eksenin 1,2 m iki yanının altında kaplama var mı?
//   node --max-old-space-size=6000 src/dev/net-bosluk.mjs [x0,x1,z0,z1|hepsi] [veri klasörü]
// net-kot.mjs yalnız kavşak poligonlarının içine bakar. Bu denetim kırpılmış kolların (katılma / ayrılma) ana yolla birleşimini de görür:
// kol kırpıldığı yerde altındaki kaplamayı başka bir yol ya da poligon vermek zorundadır. 0,5 m'de bir örnek (ADIM), kot farkı en çok 1 m.
import fs from 'node:fs';
import { applyNet, normals, unpackJunc } from '../roadnet.js';
const T = 500, DIR = 'public/tiles', NET = process.argv[3] || `${DIR}/net`, arg = process.argv[2] || 'hepsi', C = 10;
const keys = fs.readdirSync(NET).filter((f) => /^-?\d+_-?\d+\.json$/.test(f)).map((f) => f.slice(0, -5).split('_').map(Number));
const [X0, X1, Z0, Z1] = arg === 'hepsi' ? [-1e9, 1e9, -1e9, 1e9] : arg.split(',').map(Number), r1 = (v) => Math.round(v * 10) / 10;
const blocks = new Map(), B = 12, STEP = +(process.env.ADIM || 0.5); // örnek aralığı (m); kısa boşluklar için ADIM=0.1
for (const [a, b] of keys) if (a >= X0 && a <= X1 && b >= Z0 && b <= Z1) { const k = `${Math.floor(a / B)}_${Math.floor(b / B)}`; (blocks.get(k) || blocks.set(k, new Set()).get(k)).add(`${a}_${b}`); }
const have = new Set(keys.map((k) => k.join('_'))), spots = []; let km = 0, miss = 0;
for (const set of blocks.values()) {
  const load = new Set();
  for (const k of set) { const [a, b] = k.split('_').map(Number); for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) if (have.has(`${a + p}_${b + q}`)) load.add(`${a + p}_${b + q}`); }
  const grid = new Map(), tri = [], roads = [];
  const put = (A, B2, D) => { const i = tri.length; tri.push(A, B2, D); const x0 = Math.min(A[0], B2[0], D[0]), x1 = Math.max(A[0], B2[0], D[0]), z0 = Math.min(A[2], B2[2], D[2]), z1 = Math.max(A[2], B2[2], D[2]); for (let a = Math.floor(x0 / C); a <= Math.floor(x1 / C); a++) for (let b = Math.floor(z0 / C); b <= Math.floor(z1 / C); b++) { const k = a * 1e6 + b, g = grid.get(k); if (g) g.push(i); else grid.set(k, [i]); } };
  for (const k of load) {
    const [a, b] = k.split('_').map(Number), ox = a * T, oz = b * T, net = JSON.parse(fs.readFileSync(`${NET}/${k}.json`)), d = JSON.parse(fs.readFileSync(`${DIR}/${k}.json`)), mine = set.has(k);
    for (const q of net.J || []) { const J = unpackJunc(q), v = []; for (let i = 0; i < J.p.length; i += 3) v.push([ox + J.p[i] / 100, J.p[i + 1] / 100, oz + J.p[i + 2] / 100]); for (let i = 0; i < J.t.length; i += 3) put(v[J.t[i]], v[J.t[i + 1]], v[J.t[i + 2]]); }
    (d.r || []).forEach((r, ri) => {
      if (r.k > 3) return;
      const P = new Float32Array(r.p.length);
      for (let i = 0; i < P.length; i += 3) { P[i] = ox + r.p[i] / 10; P[i + 1] = r.p[i + 1] / 10; P[i + 2] = oz + r.p[i + 2] / 10; }
      const g = net.g?.[ri], q = applyNet(P, new Uint8Array(P.length / 3 - 1), r.w, g, ox, oz), m = (e, o) => e || (o ? [ox + o[0] / 10, oz + o[1] / 10] : null), N = normals(q.P, m(q.a, r.a), m(q.z, r.z)), n = q.P.length / 3;
      const E = (i, o) => [q.P[i * 3] + N[i * 2] * o, q.P[i * 3 + 1], q.P[i * 3 + 2] + N[i * 2 + 1] * o];
      for (let i = 0; i < n - 1; i++) {
        const gap = q.gore && q.gore[i] ? 2.2 : 0.05, L0 = q.hl[i] + (q.gore?.[i] & 1 ? gap : 0.03), L1 = q.hl[i + 1] + (q.gore?.[i] & 1 ? gap : 0.03), R0 = q.hr[i] + (q.gore?.[i] & 2 ? gap : 0.03), R1 = q.hr[i + 1] + (q.gore?.[i] & 2 ? gap : 0.03);
        if (q.hid && q.hid[i]) continue;
        const a0 = E(i, L0), b0 = E(i, -R0), a1 = E(i + 1, L1), b1 = E(i + 1, -R1);
        put(a0, b0, b1); put(a0, b1, a1);
      }
      if (mine && r.w >= 4) roads.push({ p: q.P, w: r.w, k: r.k, way: net.m?.[ri * 7], changed: !!g, br: r.br || r.tn });
    });
  }
  const cover = (x, y, z) => { const L = grid.get(Math.floor(x / C) * 1e6 + Math.floor(z / C)); if (L) for (const i of L) { const A = tri[i], D = tri[i + 1], F = tri[i + 2], e1 = D[0] - A[0], f1 = D[2] - A[2], e2 = F[0] - A[0], f2 = F[2] - A[2], det = e1 * f2 - f1 * e2; if (Math.abs(det) < 1e-9) continue; const u = ((x - A[0]) * f2 - (z - A[2]) * e2) / det, v = (e1 * (z - A[2]) - f1 * (x - A[0])) / det; if (u >= -0.004 && v >= -0.004 && u + v <= 1.008 && Math.abs(A[1] + (D[1] - A[1]) * u + (F[1] - A[1]) * v - y) < 1) return true; } return false; };
  for (const R of roads) {
    let run = 0, at = null, off = 0;
    const end = () => { if (run > 0.3) spots.push([r1(run), r1(at[0]), r1(at[1]), `k${R.k}`, R.w, R.way, off]); run = 0; at = null; off = 0; };
    for (let i = 0; i < R.p.length / 3 - 1; i++) {
      const j = i * 3, ux = R.p[j + 3] - R.p[j], uy = R.p[j + 4] - R.p[j + 1], uz = R.p[j + 5] - R.p[j + 2], L = Math.hypot(ux, uz); if (L < 0.02) continue;
      km += L / 1000;
      const m = Math.max(1, Math.round(L / STEP)), o = Math.min(1.2, R.w / 2 - 0.6);
      for (let q = 0; q < m; q++) {
        const t = (q + 0.5) / m, x = R.p[j] + ux * t, y = R.p[j + 1] + uy * t, z = R.p[j + 2] + uz * t; let bad = 0;
        for (const s of [0, o, -o]) if (!cover(x + (uz / L) * s, y, z - (ux / L) * s)) bad++;
        if (bad) { run += L / m; miss += L / m; at ||= [x, z]; off = Math.max(off, bad); } else end();
      }
    }
    end();
  }
}
spots.sort((a, b) => b[0] - a[0]);
console.log(JSON.stringify({ veri: NET, aralik: arg, km: Math.round(km), bosluk: spots.length, uzunluk_m: Math.round(spots.reduce((s, q) => s + q[0], 0)), birMetreUstu: spots.filter((q) => q[0] > 1).length, ucMetreUstu: spots.filter((q) => q[0] > 3).length }));
if (process.env.LISTE) fs.writeFileSync(process.env.LISTE, JSON.stringify(spots));
for (const s of spots.slice(0, +process.env.N || 15)) console.log(' ', s.join(' '));
