// Yol ağı v2 statik doğrulama: eski (v1) ve yeni (v2) kaplama geometrisini aynı yöntemle ölçer. Oyun açılmaz.
//   node --max-old-space-size=6000 src/dev/net-dogrula.mjs x0,x1,z0,z1 [etiket]     (karo aralığı)
// Çizilen yüzeyler oyunun kullandığı fonksiyonlarla kurulur (src/roadnet.js applyNet, normals). Ölçülenler:
//   cakisma   aynı kotta (|Δy| < 0,7 m) birden çok kaplamanın kapladığı alan, m² (0,25 m ızgara)
//   yarik     iki yanı kaplama olan ≤ 0,75 m genişliğinde boşluk, m² (ince dikiş açıklıkları)
//   basamak   uç uca iki yolun kenarında yanal kopma: > 0,25 m olan ek yeri sayısı, en büyük ve 95. yüzdelik
//   dikis     kavşak poligonunun kol ağzı ile yol ucu arasında en büyük uzaklık (x, y, z), yalnız v2
//   kayip     v1 kaplamasının v2'de boş kalan kısmı, m²; eksen: yol ekseninde kaplamasız kalan 1 m'lik örnekler (yanlışlıkla silinen yol)
import fs from 'node:fs';
import { applyNet, normals, META, isLink, unpackJunc } from '../roadnet.js';

const T = 500, H = 0.25, M = T / H, DIR = 'public/tiles';
const [X0, X1, Z0, Z1] = (process.argv[2] || '').split(',').map(Number), tag = process.argv[3] || 'son';
if (!Number.isFinite(Z1)) { console.error('Kullanım: net-dogrula.mjs x0,x1,z0,z1 [etiket]'); process.exit(1); }
const r2 = (v) => Math.round(v * 100) / 100;

const cache = new Map();
function load(a, b, v2) {
  const key = `${a}_${b}_${v2}`;
  if (cache.has(key)) return cache.get(key);
  const f = `${DIR}/${a}_${b}.json`;
  if (!fs.existsSync(f)) return null;
  const d = JSON.parse(fs.readFileSync(f)), nf = `${DIR}/net/${a}_${b}.json`, net = v2 && fs.existsSync(nf) ? JSON.parse(fs.readFileSync(nf)) : null, ox = a * T, oz = b * T;
  const polys = [], roads = [], jn = [];
  (d.r || []).forEach((r, ri) => {
    if (r.k > 3) return;
    const P = new Float32Array(r.p.length);
    for (let i = 0; i < P.length; i += 3) { P[i] = ox + r.p[i] / 10; P[i + 1] = r.p[i + 1] / 10; P[i + 2] = oz + r.p[i + 2] / 10; }
    const q = applyNet(P, new Uint8Array(P.length / 3 - 1), r.w, net?.g?.[ri], ox, oz);
    const N = normals(q.P, q.a || (r.a && [ox + r.a[0] / 10, oz + r.a[1] / 10]), q.z || (r.z && [ox + r.z[0] / 10, oz + r.z[1] / 10])), p = q.P, n = p.length / 3;
    const E = (i, s) => [p[i * 3] + N[i * 2] * s, p[i * 3 + 1], p[i * 3 + 2] + N[i * 2 + 1] * s];
    const L = [], R = []; for (let i = 0; i < n; i++) { L.push(E(i, q.hl[i])); R.push(E(i, -q.hr[i])); }
    roads.push({ r, ri, p, n, L, R, jn: q.jn, hid: q.hid, link: net ? isLink(net.m[ri * META + 1]) : false, tag: `${a}_${b}:${ri}` });
    for (let i = 0; i < n - 1; i++) if (!(q.jn && q.jn[i]) && !(q.hid && q.hid[i])) polys.push([L[i], L[i + 1], R[i + 1], R[i]]);
  });
  const jd = new Set(net?.jd || []);
  for (let i = 0; i < (d.j || []).length; i += 7) {
    if (jd.has(i / 7) || d.j[i + 4] > 3) continue;
    const x = ox + d.j[i] / 10, y = d.j[i + 1] / 10, z = oz + d.j[i + 2] / 10, rad = d.j[i + 3] / 10, c = [];
    for (let q = 0; q < 24; q++) c.push([x + Math.cos((q / 12) * Math.PI) * rad, y, z + Math.sin((q / 12) * Math.PI) * rad]);
    polys.push(c); c.disk = true;
  }
  for (const J0 of net?.J || []) { const J = unpackJunc(J0);
    const v = []; for (let i = 0; i < J.p.length; i += 3) v.push([ox + J.p[i] / 100, J.p[i + 1] / 100, oz + J.p[i + 2] / 100]);
    const t = []; for (let i = 0; i < J.t.length; i += 3) { const q = [v[J.t[i]], v[J.t[i + 1]], v[J.t[i + 2]]]; q.jid = J.i; polys.push(q); t.push(q); }
    jn.push({ J, v });
  }
  const o = { polys, roads, jn, net };
  cache.set(key, o);
  if (cache.size > 40) cache.delete(cache.keys().next().value);
  return o;
}

// Aynı yüzeye ait komşu parçalar sayılmaz: kavşak üçgenleri kendi aralarında bitişiktir (yarı açık doldurma), yol dörtgenleri de öyle.
function raster(a, b, v2) {
  const ox = a * T, oz = b * T, cnt = new Uint8Array(M * M), yy = new Float32Array(M * M).fill(-1e3);
  let over = 0;
  const ov = new Uint8Array(M * M);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const q = load(a + i, b + j, v2);
    if (!q) continue;
    for (const p of q.polys) {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, y = 0;
      for (const v of p) { x0 = Math.min(x0, v[0]); x1 = Math.max(x1, v[0]); z0 = Math.min(z0, v[2]); z1 = Math.max(z1, v[2]); y += v[1] / p.length; }
      if (x1 < ox || x0 > ox + T || z1 < oz || z0 > oz + T) continue;
      const r0 = Math.max(0, Math.ceil((z0 - oz) / H - 0.5)), r1 = Math.min(M - 1, Math.floor((z1 - oz) / H - 0.5));
      for (let r = r0; r <= r1; r++) {
        const z = oz + (r + 0.5) * H, xs = [];
        for (let s = 0, t = p.length - 1; s < p.length; t = s++) { const A = p[s], B = p[t]; if ((A[2] > z) !== (B[2] > z)) xs.push(A[0] + ((z - A[2]) * (B[0] - A[0])) / (B[2] - A[2])); }
        xs.sort((m, n) => m - n);
        for (let s = 0; s + 1 < xs.length; s += 2) {
          const c0 = Math.max(0, Math.ceil((xs[s] - ox) / H - 0.5)), c1 = Math.min(M - 1, Math.ceil((xs[s + 1] - ox) / H - 0.5) - 1);
          for (let c = c0; c <= c1; c++) { const k = r * M + c; if (cnt[k] && Math.abs(yy[k] - y) < 0.7) { if (!ov[k]) { ov[k] = 1; over++; } } if (cnt[k] < 250) cnt[k]++; yy[k] = Math.max(yy[k], y); }
        }
      }
    }
  }
  // ince yarık: boş hücre, yatay ya da düşey ≤ 3 hücrelik boşluğun parçası, iki yanı aynı kotta kaplama
  let slit = 0; const sl = new Uint8Array(M * M);
  const run = (st, n, m, ms) => { for (let q = 0; q < m; q++) { let last = -9; for (let i = 0, k = q * ms; i < n; i++, k += st) { if (!cnt[k]) continue; const g = i - last - 1; if (g > 0 && g <= 3 && Math.abs(yy[k] - yy[k - (g + 1) * st]) < 0.7) for (let w = 1; w <= g; w++) if (!sl[k - w * st]) { sl[k - w * st] = 1; slit++; } last = i; } } };
  run(1, M, M, M); run(M, M, M, 1);
  let area = 0; for (let k = 0; k < cnt.length; k++) if (cnt[k]) area++;
  return { cnt, ov, sl, over: over * H * H, slit: slit * H * H, area: area * H * H };
}

const out = { etiket: tag, aralik: [X0, X1, Z0, Z1] }, worst = { v1: [], v2: [] };
for (const v of ['v1', 'v2']) out[v] = { kaplama_m2: 0, cakisma_m2: 0, yarik_m2: 0 };
let lost = 0, hLost = [], axN = 0, axM = 0; const axEx = [];
for (let a = X0; a <= X1; a++) for (let b = Z0; b <= Z1; b++) {
  if (!load(a, b, false)) continue;
  const R1 = raster(a, b, false), R2 = raster(a, b, true);
  for (const [v, R] of [['v1', R1], ['v2', R2]]) {
    out[v].kaplama_m2 += R.area; out[v].cakisma_m2 += R.over; out[v].yarik_m2 += R.slit;
    // en kötü 20 m'lik hücreler
    const G = 80, g = new Map();
    for (let k = 0; k < R.ov.length; k++) if (R.ov[k] || R.sl[k]) { const q = Math.floor((k % M) / G) * 100 + Math.floor(Math.floor(k / M) / G), o = g.get(q) || g.set(q, [0, 0]).get(q); if (R.ov[k]) o[0] += H * H; else o[1] += H * H; }
    for (const [q, [o, s]] of g) worst[v].push([r2(o), r2(s), a * T + Math.floor(q / 100) * 20 + 10, b * T + (q % 100) * 20 + 10]);
  }
  let l = 0; const lg = new Map();
  for (let k = 0; k < R1.cnt.length; k++) if (R1.cnt[k] && !R2.cnt[k]) { l++; const q = Math.floor((k % M) / 80) * 100 + Math.floor(Math.floor(k / M) / 80); lg.set(q, (lg.get(q) || 0) + H * H); }
  lost += l * H * H;
  for (const [q, v] of lg) hLost.push([r2(v), a * T + Math.floor(q / 100) * 20 + 10, b * T + (q % 100) * 20 + 10]);
  // eksen: her araç yolunun ekseni 1 m'de bir; v2'de kaplamasız kalan nokta = yolda delik
  for (const R of load(a, b, true).roads) for (let i = 0; i < R.n - 1; i++) {
    const p = R.p, j = i * 3, L = Math.hypot(p[j + 3] - p[j], p[j + 5] - p[j + 2]), m = Math.max(1, Math.round(L));
    for (let q = 0; q < m; q++) {
      const t = (q + 0.5) / m, c = Math.floor((p[j] + (p[j + 3] - p[j]) * t - a * T) / H), r = Math.floor((p[j + 2] + (p[j + 5] - p[j + 2]) * t - b * T) / H);
      if (c < 1 || r < 1 || c >= M - 1 || r >= M - 1) continue;
      axN++; const k = r * M + c;
      if (!R2.cnt[k] && !R2.cnt[k + 1] && !R2.cnt[k - 1] && !R2.cnt[k + M] && !R2.cnt[k - M]) { axM++; if (axEx.length < 15) axEx.push([Math.round(p[j] + (p[j + 3] - p[j]) * t), Math.round(p[j + 2] + (p[j + 5] - p[j + 2]) * t), R.tag]); }
    }
  }
}
for (const v of ['v1', 'v2']) {
  for (const k of ['kaplama_m2', 'cakisma_m2', 'yarik_m2']) out[v][k] = Math.round(out[v][k]);
  out[v].enKotuCakisma = worst[v].sort((p, q) => q[0] - p[0]).slice(0, 15).map((q) => [q[0], q[2], q[3]]);
  out[v].enKotuYarik = worst[v].sort((p, q) => q[1] - p[1]).slice(0, 10).map((q) => [q[1], q[2], q[3]]);
}
out.v1denKaybolan_m2 = Math.round(lost); out.enKotuKayip = hLost.sort((p, q) => q[0] - p[0]).slice(0, 12);
out.eksen = { ornek: axN, kaplamasiz: axM, yer: axEx };

// kenar basamağı: aynı noktada biten iki yol (üçüncü kol yok); poligon/gizli parça içindeki uçlar sayılmaz
for (const v2 of [false, true]) {
  const ends = new Map();
  for (let a = X0 - 1; a <= X1 + 1; a++) for (let b = Z0 - 1; b <= Z1 + 1; b++) {
    const q = load(a, b, v2);
    if (!q) continue;
    for (const R of q.roads) for (let i = 0; i < R.n; i++) {
      const k = `${Math.round(R.p[i * 3] * 10)}_${Math.round(R.p[i * 3 + 2] * 10)}_${Math.round(R.p[i * 3 + 1] / 3)}`;
      (ends.get(k) || ends.set(k, []).get(k)).push([R, i]);
    }
  }
  const S = []; let joints = 0; const ex = [];
  for (const E of ends.values()) {
    if (E.length !== 2 || E.some(([R, i]) => i > 0 && i < R.n - 1)) continue;
    const [[A, i], [B, j]] = E;
    if (A === B) continue;
    const sa = i ? i - 1 : 0, sb = j ? j - 1 : 0;
    if ([[A, sa], [B, sb]].some(([R, s]) => (R.jn && R.jn[s]) || (R.hid && R.hid[s]))) continue;
    const x = A.p[i * 3], z = A.p[i * 3 + 2];
    if (x < X0 * T || x >= (X1 + 1) * T || z < Z0 * T || z >= (Z1 + 1) * T) continue;
    const dir = (R, q) => { const s = q ? q - 1 : q + 1; const dx = R.p[s * 3] - R.p[q * 3], dz = R.p[s * 3 + 2] - R.p[q * 3 + 2], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
    const u = dir(A, i), w = dir(B, j);
    if (u[0] * w[0] + u[1] * w[1] > -0.5) continue;
    joints++;
    const d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    const same = (i === 0) !== (j === 0), e = Math.max(same ? d(A.L[i], B.L[j]) : d(A.L[i], B.R[j]), same ? d(A.R[i], B.R[j]) : d(A.R[i], B.L[j]));
    S.push(e); if (e > 0.25) ex.push([r2(e), Math.round(x), Math.round(z), A.r.w, B.r.w]);
  }
  S.sort((p, q) => p - q);
  out[v2 ? 'v2' : 'v1'].kenarBasamagi = { ekYeri: joints, buyukBasamak: ex.length, enBuyuk: r2(S[S.length - 1] || 0), p95: r2(S[Math.floor(S.length * 0.95)] || 0), ornek: ex.sort((p, q) => q[0] - p[0]).slice(0, 10) };
}

// kavşak–yol dikişi
{
  let n = 0, m = 0, miss = 0; const ex = [], pts = new Map();
  for (let a = X0 - 1; a <= X1 + 1; a++) for (let b = Z0 - 1; b <= Z1 + 1; b++) for (const R of load(a, b, true)?.roads || []) for (let i = 0; i < R.n; i++) for (const p of [R.L[i], R.R[i]]) { const k = `${Math.round(p[0])}_${Math.round(p[2])}`; (pts.get(k) || pts.set(k, []).get(k)).push(p); }
  for (let a = X0; a <= X1; a++) for (let b = Z0; b <= Z1; b++) for (const { J, v } of load(a, b, true)?.jn || []) for (const ring of J.b) ring.forEach((q, i) => {
    if (!(q & 1)) return;
    for (const w of [v[q >> 1], v[ring[(i + 1) % ring.length] >> 1]]) {
      let best = 9;
      for (let c = -1; c <= 1; c++) for (let d = -1; d <= 1; d++) for (const p of pts.get(`${Math.round(w[0]) + c}_${Math.round(w[2]) + d}`) || []) best = Math.min(best, Math.hypot(p[0] - w[0], p[1] - w[1], p[2] - w[2]));
      n++; m = Math.max(m, best); if (best > 0.05) { miss++; if (ex.length < 10) ex.push([r2(best), Math.round(w[0]), Math.round(w[2])]); }
    }
  });
  out.v2.kavsakDikisi = { kose: n, kopuk: miss, enBuyuk_m: Math.round(m * 1000) / 1000, ornek: ex };
}
fs.mkdirSync('.shots/maptest', { recursive: true });
fs.writeFileSync(`.shots/maptest/net-${tag}.json`, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1).replace(/\[\s+([^\[\]]+?)\s+\]/g, (m, q) => `[${q.replace(/\s+/g, ' ')}]`));
