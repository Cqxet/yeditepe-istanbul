// Yol ağı v2 kot ve süreklilik denetimi (oyun açılmaz, bütün harita ~2 dk):
//   node --max-old-space-size=8000 src/dev/net-kot.mjs [x0,x1,z0,z1|hepsi] [veri klasörü]
//   dugum   yolların ortak düğümünde v1'de olmayan kot kopması (> 0,15 m): bir yol yükseltilmiş, öteki yerinde kalmış
//   yuzey   kavşak poligonunun yüzeyi ile içinden geçen yol ekseni arasındaki kot farkı (> 0,5 m)
//   delik   poligon içindeki yol ekseninde kaplamasız nokta (0,12 m'de bir örnek: ince yarıklar da yakalanır)
//   dikUzunluk_m   kotu v2 ile değişen yollarda %20 üstü eğimli uzunluk
import fs from 'node:fs';
import { applyNet, unpackJunc } from '../roadnet.js';

const T = 500, DIR = 'public/tiles', NET = process.argv[3] || `${DIR}/net`, arg = process.argv[2] || 'hepsi';
const keys = fs.readdirSync(NET).filter((f) => /^-?\d+_-?\d+\.json$/.test(f)).map((f) => f.slice(0, -5));
const [X0, X1, Z0, Z1] = arg === 'hepsi' ? [-1e9, 1e9, -1e9, 1e9] : arg.split(',').map(Number);
const want = (a, b) => a >= X0 && a <= X1 && b >= Z0 && b <= Z1, r2 = (v) => Math.round(v * 100) / 100;

let nJ = 0;
// kimlik konum özetidir: haritada birkaç çift çakışır (hepsi kilometrelerce uzakta), en yakını alınır
const junc = new Map(), roads = [], nodes = new Map();
for (const k of keys) {
  const [a, b] = k.split('_').map(Number);
  if (a < X0 - 1 || a > X1 + 1 || b < Z0 - 1 || b > Z1 + 1) continue;
  const net = JSON.parse(fs.readFileSync(`${NET}/${k}.json`)), d = JSON.parse(fs.readFileSync(`${DIR}/${k}.json`)), ox = a * T, oz = b * T;
  for (const q of net.J || []) { const J = unpackJunc(q), v = new Float64Array(J.p.length); for (let i = 0; i < v.length; i += 3) { v[i] = ox + J.p[i] / 100; v[i + 1] = J.p[i + 1] / 100; v[i + 2] = oz + J.p[i + 2] / 100; } const o = { v, t: Int32Array.from(J.t) }; (junc.get(J.i) || junc.set(J.i, []).get(J.i)).push(o); nJ++; }
  (d.r || []).forEach((r, ri) => {
    if (r.k > 3) return;
    const P = new Float32Array(r.p.length);
    for (let i = 0; i < P.length; i += 3) { P[i] = ox + r.p[i] / 10; P[i + 1] = r.p[i + 1] / 10; P[i + 2] = oz + r.p[i + 2] / 10; }
    const g = net.g?.[ri], q = applyNet(P, new Uint8Array(P.length / 3 - 1), r.w, g, ox, oz), tag = `${k}:${ri}`;
    // ortak düğüm: v1 köşesi → v2'deki aynı köşe
    for (let i = 0, j = 0; i < P.length / 3; i++) {
      while (j < q.P.length / 3 - 1 && Math.hypot(q.P[j * 3] - P[i * 3], q.P[j * 3 + 2] - P[i * 3 + 2]) > 0.02) j++;
      const nk = `${Math.round(P[i * 3] * 10)}_${Math.round(P[i * 3 + 2] * 10)}`;
      (nodes.get(nk) || nodes.set(nk, []).get(nk)).push([P[i * 3 + 1], q.P[j * 3 + 1], tag]);
    }
    if (want(a, b)) roads.push({ p: q.P, jn: q.jn, tn: r.t, tag });
    if (want(a, b) && g?.y) roads[roads.length - 1].dy = true;
  });
}
const out = { veri: NET, aralik: arg, poligon: nJ };
{
  let n = 0, m = 0; const ex = [];
  for (const [k, L] of nodes) {
    if (L.length < 2) continue;
    const [x, z] = k.split('_').map((v) => v / 10);
    if (!want(Math.floor(x / T), Math.floor(z / T))) continue;
    let w = 0;
    for (let i = 0; i < L.length; i++) for (let j = 0; j < i; j++) if (Math.abs(L[i][0] - L[j][0]) < 1) w = Math.max(w, Math.abs(L[i][1] - L[j][1]) - Math.abs(L[i][0] - L[j][0]));
    if (w > 0.15) { n++; m = Math.max(m, w); ex.push([r2(w), x, z, L.map((q) => q[2]).join(' ')]); }
  }
  out.dugum = { kopma: n, enBuyuk: r2(m), yer: ex.sort((p, q) => q[0] - p[0]).slice(0, 12) };
}
{
  const bad = new Map(), hole = new Map(); let len = 0, gapLen = 0, holeN = 0, mx = 0, steep = 0;
  for (const R of roads) for (let i = 0; i < R.p.length / 3 - 1; i++) {
    const p = R.p, j = i * 3, L = Math.hypot(p[j + 3] - p[j], p[j + 5] - p[j + 2]);
    if (R.dy && L > 0.3 && !R.tn && Math.abs(p[j + 4] - p[j + 1]) / L > 0.2) steep += L;
    const id = R.jn && R.jn[i], C = id ? junc.get(id) : null, J = C ? C.reduce((m, q) => (Math.hypot(q.v[0] - p[j], q.v[2] - p[j + 2]) < Math.hypot(m.v[0] - p[j], m.v[2] - p[j + 2]) ? q : m)) : null;
    if (!J) continue;
    len += L;
    const m = Math.max(1, Math.ceil(L / 0.12));
    for (let q = 0; q < m; q++) {
      const t = (q + 0.5) / m, x = p[j] + (p[j + 3] - p[j]) * t, y = p[j + 1] + (p[j + 4] - p[j + 1]) * t, z = p[j + 2] + (p[j + 5] - p[j + 2]) * t;
      let h = NaN;
      for (let w = 0; w < J.t.length && h !== h; w += 3) {
        const A = J.t[w] * 3, B = J.t[w + 1] * 3, C = J.t[w + 2] * 3, v = J.v, e1 = v[B] - v[A], f1 = v[B + 2] - v[A + 2], e2 = v[C] - v[A], f2 = v[C + 2] - v[A + 2], D = e1 * f2 - f1 * e2;
        const a = ((x - v[A]) * f2 - (z - v[A + 2]) * e2) / D, b = (e1 * (z - v[A + 2]) - f1 * (x - v[A])) / D;
        if (a >= -2e-3 && b >= -2e-3 && a + b <= 1.004) h = v[A + 1] + (v[B + 1] - v[A + 1]) * a + (v[C + 1] - v[A + 1]) * b;
      }
      if (h !== h) { holeN++; const o = hole.get(id) || hole.set(id, [0, r2(x), r2(z), R.tag]).get(id); o[0]++; continue; }
      const g = Math.abs(h - y);
      if (g > 0.5) { gapLen += L / m; mx = Math.max(mx, g); const o = bad.get(id) || bad.set(id, [0, 0, 0]).get(id); if (g > o[0]) bad.set(id, [r2(g), r2(x), r2(z), R.tag]); }
    }
  }
  out.yuzey = { eksenKm: r2(len / 1000), poligon: bad.size, uzunluk_m: r2(gapLen), enBuyuk: r2(mx), yer: [...bad.values()].sort((p, q) => q[0] - p[0]).slice(0, 12) };
  out.delik = { poligon: hole.size, uzunluk_m: r2(holeN * 0.12), yer: [...hole.values()].sort((p, q) => q[0] - p[0]).slice(0, 12) };
  out.dikUzunluk_m = r2(steep);
}
console.log(JSON.stringify(out, null, 1).replace(/\[\s+([^\[\]]+?)\s+\]/g, (m, q) => `[${q.replace(/\s+/g, ' ')}]`));
