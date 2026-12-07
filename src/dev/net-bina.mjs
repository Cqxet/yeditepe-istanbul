// Yol, kaldırım ve bina çakışması (oyun açılmaz): node --max-old-space-size=7000 src/dev/net-bina.mjs [x0,x1,z0,z1|hepsi] [veri klasörü]
// 1 m'de bir kesit; kesitte kaplama (k ≤ 3) ve kaldırım şeridi (k 1-2, karo bayrağı) 0,25 m adımla taranır.
//   eksen: yolun ekseni binanın içinde · kenar: eksen dışarıda, kaplamanın bir kısmı binanın içinde · kaldirim: yalnız kaldırım şeridi binanın içinde
// Net dosyasındaki B (kırpılmış taban) ve G (geçit) kayıtları varsa onlarla ölçer; HAM=1 karodaki tabanla ölçer.
import fs from 'node:fs';
import { applyNet, normals } from '../roadnet.js';
const T = 500, DIR = 'public/tiles', NET = process.argv[3] || `${DIR}/net`, arg = process.argv[2] || 'hepsi', C = 25, HAM = process.env.HAM === '1';
const keys = fs.readdirSync(NET).filter((f) => /^-?\d+_-?\d+\.json$/.test(f)).map((f) => f.slice(0, -5).split('_').map(Number));
const [X0, X1, Z0, Z1] = arg === 'hepsi' ? [-1e9, 1e9, -1e9, 1e9] : arg.split(',').map(Number), r1 = (v) => Math.round(v * 10) / 10;
const have = new Set(keys.map((k) => k.join('_'))), want = keys.filter(([a, b]) => a >= X0 && a <= X1 && b >= Z0 && b <= Z1);
const cache = new Map(), read = (k) => { let v = cache.get(k); if (!v) { if (cache.size > 900) cache.clear(); const d = JSON.parse(fs.readFileSync(`${DIR}/${k}.json`)), net = have.has(k) ? JSON.parse(fs.readFileSync(`${NET}/${k}.json`)) : {}; const [a, b] = k.split('_').map(Number), ox = a * T, oz = b * T;
  const cut = new Map(); if (!HAM) for (const q of net.B || []) cut.set(q[0], q[1]);
  const B = (d.b || []).map((b2, i) => { const c = cut.get(i), p = new Float64Array((c || b2.p).length); for (let j = 0; j < p.length; j += 2) { p[j] = ox + (c ? c[j] / 100 : b2.p[j] / 10); p[j + 1] = oz + (c ? c[j + 1] / 100 : b2.p[j + 1] / 10); } let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let j = 0; j < p.length; j += 2) { x0 = Math.min(x0, p[j]); x1 = Math.max(x1, p[j]); z0 = Math.min(z0, p[j + 1]); z1 = Math.max(z1, p[j + 1]); } return { id: `${k}#${i}`, p, y: b2.y / 10, top: b2.y / 10 + b2.h / 10, x0, x1, z0, z1, i: (b2.i || []).map((h) => Float64Array.from(h, (v, j) => (j & 1 ? oz : ox) + v / 10)) }; }).filter((q) => q.p.length >= 6);
  // camiler karoda yalnız dikdörtgen olarak durur: [x, z, kot, açı, yarı boy, yarı en, …]; net.M kırpılmış dikdörtgeni verir
  const mc = new Map(); if (!HAM) for (const q of net.M || []) mc.set(q[0], q);
  (d.m || []).forEach((r, i) => { const c = mc.get(i), x = ox + (c ? c[1] : r[0]) / 10, z = oz + (c ? c[2] : r[1]) / 10, A = r[3] / 1000, hu = (c ? c[3] : r[4]) / 10, hv = (c ? c[4] : r[5]) / 10, ca = Math.cos(A), sa = Math.sin(A), p = Float64Array.from([[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([u, v]) => [x + u * hu * ca - v * hv * sa, z + u * hu * sa + v * hv * ca])), X = [p[0], p[2], p[4], p[6]], Z = [p[1], p[3], p[5], p[7]]; B.push({ id: `${k}cami${i}`, cami: 1, p, y: r[2] / 10, top: r[2] / 10 + 12, x0: Math.min(...X), x1: Math.max(...X), z0: Math.min(...Z), z1: Math.max(...Z), i: [] }); });
  cache.set(k, v = { d, net, ox, oz, B }); } return v; };
const inP = (x, z, p) => { let c = false; for (let i = 0, n = p.length / 2, j = n - 1; i < n; j = i++) { const a = p[i * 2 + 1], b = p[j * 2 + 1]; if (a > z !== b > z && x < ((p[j * 2] - p[i * 2]) * (z - a)) / (b - a) + p[i * 2]) c = !c; } return c; };
const ST = {}, houses = { eksen: new Set(), kenar: new Set(), kaldirim: new Set() }, ex = { eksen: [], kenar: [] }, dep = new Array(20).fill(0); let km = 0;
for (const [a, b] of want) {
  const { d, net, ox, oz } = read(`${a}_${b}`), grid = new Map();
  for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) if (have.has(`${a + p}_${b + q}`)) for (const h of read(`${a + p}_${b + q}`).B) for (let i = Math.floor(h.x0 / C); i <= Math.floor(h.x1 / C); i++) for (let j = Math.floor(h.z0 / C); j <= Math.floor(h.z1 / C); j++) { const k = i * 1e6 + j; (grid.get(k) || grid.set(k, []).get(k)).push(h); }
  const hit = (x, y, z) => { for (const h of grid.get(Math.floor(x / C) * 1e6 + Math.floor(z / C)) || []) if (x > h.x0 && x < h.x1 && z > h.z0 && z < h.z1 && y >= h.y - 4 && y <= h.top - 1.5 && inP(x, z, h.p) && !h.i.some((q) => inP(x, z, q))) return h; return null; };
  (d.r || []).forEach((r, ri) => {
    if (r.k > (+process.env.KMAX || 3) || r.br || r.tn) return;
    const P = new Float32Array(r.p.length); for (let i = 0; i < P.length; i += 3) { P[i] = ox + r.p[i] / 10; P[i + 1] = r.p[i + 1] / 10; P[i + 2] = oz + r.p[i + 2] / 10; }
    const f0 = new Uint8Array(P.length / 3 - 1); for (let i = 0; i < f0.length; i++) f0[i] = parseInt(r.f?.[i], 16) || 0;
    const q = applyNet(P, f0, r.w, net.g?.[ri], ox, oz), m = (e, o) => e || (o ? [ox + o[0] / 10, oz + o[1] / 10] : null), N = normals(q.P, m(q.a, r.a), m(q.z, r.z)), n = q.P.length / 3, tag = `k${r.k}${r.w < 4 ? ' dar' : ''}`, S = (ST[tag] ||= { km: 0, eksen: 0, kenar: 0, kaldirim: 0 });
    for (let i = 0; i < n - 1; i++) {
      if (q.f[i] & 4 && r.k < 3 && 0) continue;
      const L = Math.hypot(q.P[i * 3 + 3] - q.P[i * 3], q.P[i * 3 + 5] - q.P[i * 3 + 2]), c = Math.max(1, Math.round(L));
      for (let s = 0; s < c; s++) {
        const t = (s + 0.5) / c, mix = (A, u) => A[i * u.n + u.o] + (A[(i + 1) * u.n + u.o] - A[i * u.n + u.o]) * t, x = mix(q.P, { n: 3, o: 0 }), y = mix(q.P, { n: 3, o: 1 }), z = mix(q.P, { n: 3, o: 2 }), nx = mix(N, { n: 2, o: 0 }), nz = mix(N, { n: 2, o: 1 }), hl = q.hl[i] + (q.hl[i + 1] - q.hl[i]) * t, hr = q.hr[i] + (q.hr[i + 1] - q.hr[i]) * t;
        km += L / c / 1000; S.km += L / c / 1000;
        const h0 = hit(x, y, z); if (h0) { S.eksen += L / c; if (h0.cami) S.eksenCami = (S.eksenCami || 0) + L / c; houses.eksen.add(h0.id); if (ex.eksen.length < 4000) ex.eksen.push([r1(x), r1(z), tag, h0.id]); continue; }
        for (const [sg, e, bit] of [[1, hl, 1], [-1, hr, 2]]) {
          let dk = null, h = null; for (let o = 0.25; o <= e - 0.05; o += 0.25) if ((h = hit(x + nx * o * sg, y, z + nz * o * sg))) { dk = e - o; break; }
          if (dk !== null) { S.kenar += L / c / 2; if (h.cami) S.kenarCami = (S.kenarCami || 0) + L / c / 2; houses.kenar.add(h.id); dep[Math.min(19, Math.floor(dk * 2))]++; if (ex.kenar.length < 4000) ex.kenar.push([r1(x), r1(z), tag, r1(dk), h.id]); continue; }
          if (r.k >= 1 && r.k <= 2 && q.f[i] & bit) for (let o = e; o <= e + 1.8; o += 0.3) if ((h = hit(x + nx * o * sg, y, z + nz * o * sg))) { S.kaldirim += L / c / 2; houses.kaldirim.add(h.id); break; }
        }
      }
    }
  });
}
for (const s of Object.values(ST)) for (const k in s) s[k] = r1(s[k]);
console.log(`karo ${want.length}, yol ${r1(km)} km`); console.table(ST);
console.log('bina sayısı', Object.fromEntries(Object.entries(houses).map(([k, v]) => [k, v.size])), '\nkaplamaya giriş derinliği (0,5 m sınıf, kesit sayısı)', dep.join(' '));
if (process.env.LISTE) fs.writeFileSync(process.env.LISTE, JSON.stringify(ex));
