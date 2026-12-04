// Tünel ağızlarına inen yaklaşım yollarını çıkarır → public/tiles/ramps.json
// Karo verisinde yollar karo sınırında kesik; burada ağızdan geriye doğru parça parça izlenir,
// ilk kavşakta (başka bir yolun düğümü) durulur. Oyun bu yolu ağza doğru alçaltır (world.js: rampa).
//   node scripts/build-ramps.mjs [karo klasörü]
import fs from 'fs';
import path from 'path';

const DIR = process.argv[2] || 'public/tiles';
const TILE = 500, N = 49, CELLS = 48, CELL = TILE / CELLS;
const LMAX = 140; // en uzun rampa (m)
const DEPTH = 6.4; // ağızda hedef derinlik: tünel tavanı + döşeme arazinin altında kalsın
const GRADE_AIM = 0.075, GRADE_MAX = 0.1; // eğim: hedef / üst sınır (yumuşak geçişin en dik yeri)
const SNAP = 0.8; // uç birleşme toleransı (m)

const lines = JSON.parse(fs.readFileSync(path.join(DIR, 'lines.json'), 'utf8'));
const portals = [];
for (const t of lines.tunnels || []) {
  for (const k of ['a', 'b']) {
    const e = t[k];
    portals.push({ x: e[0] / 10, y: e[1] / 10, z: e[2] / 10, dx: e[3] / 1000, dz: e[4] / 1000, hw: t.k === 0 ? 7.2 : t.ow ? 5.6 : 6.2 });
  }
}

// ---- karo önbelleği ----
const tiles = new Map();
const vhash = new Map(); // 2 m hücre → [{ r, i }]
const hk = (x, z) => `${Math.floor(x / 2)},${Math.floor(z / 2)}`;
function loadTile(tx, tz) {
  const key = `${tx}_${tz}`;
  if (tiles.has(key)) return tiles.get(key);
  const file = path.join(DIR, `${key}.json`);
  if (!fs.existsSync(file)) { tiles.set(key, null); return null; }
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  const bin = Buffer.from(d.h, 'base64');
  const h = Float32Array.from(new Int16Array(bin.buffer, bin.byteOffset, bin.length / 2), (v) => v / 20);
  const ox = tx * TILE, oz = tz * TILE;
  const roads = [];
  for (const r of d.r || []) {
    const n = r.p.length / 3;
    if (n < 2) continue;
    const P = [];
    for (let i = 0; i < n; i++) P.push([ox + r.p[i * 3] / 10, r.p[i * 3 + 1] / 10, oz + r.p[i * 3 + 2] / 10]);
    const f = [];
    for (let i = 0; i < n - 1; i++) f.push(parseInt((r.f || '')[i], 16) || 0);
    const road = { P, f, k: r.k, w: r.w, br: r.br || 0, n: r.n || '' };
    roads.push(road);
    P.forEach((p, i) => {
      const c = hk(p[0], p[2]);
      if (!vhash.has(c)) vhash.set(c, []);
      vhash.get(c).push({ r: road, i });
    });
  }
  const t = { ox, oz, h, roads };
  tiles.set(key, t);
  return t;
}
function ensure(x, z, rad = 40) {
  for (let tx = Math.floor((x - rad) / TILE); tx <= Math.floor((x + rad) / TILE); tx++)
    for (let tz = Math.floor((z - rad) / TILE); tz <= Math.floor((z + rad) / TILE); tz++) loadTile(tx, tz);
}
function near(x, z, rad) {
  const out = [];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    for (const e of vhash.get(`${Math.floor(x / 2) + a},${Math.floor(z / 2) + b}`) || []) {
      const p = e.r.P[e.i];
      const dd = Math.hypot(p[0] - x, p[2] - z);
      if (dd <= rad) out.push({ ...e, dd, p });
    }
  }
  return out;
}
function terrainAt(x, z) {
  const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE), t = loadTile(tx, tz);
  if (!t) return null;
  const u = Math.min(CELLS - 0.001, (x - t.ox) / CELL), v = Math.min(CELLS - 0.001, (z - t.oz) / CELL);
  const i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = j * N + i, h = t.h;
  if (fu + fv <= 1) return h[k] * (1 - fu - fv) + h[k + 1] * fu + h[k + N] * fv;
  return h[k + N + 1] * (fu + fv - 1) + h[k + 1] * (1 - fv) + h[k + N] * (1 - fu);
}
const isEnd = (e) => e.i === 0 || e.i === e.r.P.length - 1;
const side = (r, i) => (r.k >= 1 && r.k <= 2 && (r.f[Math.min(i, r.f.length - 1)] & 3) ? SIDE : 0);
const SIDE = 1.8;

// Ağzın arkasında tünelin üstünden eş seviyede geçen ilk yolun yakın kenarına uzaklık (m, 99 = yok):
// oyunda tünelin iç kısmı ve arazideki delik bu mesafeden önce biter.
function clearance(po) {
  const lx = -po.dz, lz = po.dx, U = po.hw + 4;
  let clear = 99;
  for (const t of tiles.values()) {
    if (!t || t.ox > po.x + 60 || t.ox + TILE < po.x - 60 || t.oz > po.z + 60 || t.oz + TILE < po.z - 60) continue;
    for (const r of t.roads) {
      if (r.br || r.k > 4) continue;
      for (let k = 0; k < r.P.length - 1; k++) {
        const a = r.P[k], b = r.P[k + 1], sx = b[0] - a[0], sz = b[2] - a[2], sl = Math.hypot(sx, sz);
        if (sl < 0.05 || Math.abs((sx * po.dx + sz * po.dz) / sl) > 0.7) continue; // tünele paralel (ikiz tüpün yolu)
        const ua = (a[0] - po.x) * lx + (a[2] - po.z) * lz, ub = (b[0] - po.x) * lx + (b[2] - po.z) * lz;
        const va = (a[0] - po.x) * po.dx + (a[2] - po.z) * po.dz, vb = (b[0] - po.x) * po.dx + (b[2] - po.z) * po.dz;
        let t0 = 0, t1 = 1;
        if (Math.abs(ub - ua) < 1e-6) { if (Math.abs(ua) > U) continue; } else {
          let ta = (-U - ua) / (ub - ua), tb = (U - ua) / (ub - ua);
          if (ta > tb) [ta, tb] = [tb, ta];
          t0 = Math.max(0, ta); t1 = Math.min(1, tb);
          if (t0 > t1) continue;
        }
        const v0 = va + (vb - va) * t0, v1 = va + (vb - va) * t1;
        if (Math.max(v0, v1) < 0 || Math.min(v0, v1) > 45) continue;
        const tm = (t0 + t1) / 2, mx = a[0] + sx * tm, mz = a[2] + sz * tm, my = a[1] + (b[1] - a[1]) * tm, g = terrainAt(mx, mz);
        if (g !== null && Math.abs(my - g) > 2.5) continue; // köprü / başka tünel
        clear = Math.min(clear, Math.max(0, Math.min(v0, v1)) - r.w / 2);
      }
    }
  }
  return Math.round(clear * 10) / 10;
}

// Ağızdan dışarı doğru yol izi: start ucundan ilk kavşağa / LMAX'a kadar
function trace(po, start) {
  const pts = [[po.x, po.y, po.z]];
  let s = 0, hw = 0, road = start.r, idx = start.i, stop = false;
  const used = new Set();
  while (!stop) {
    used.add(road);
    const n = road.P.length, dir = idx === 0 ? 1 : -1;
    hw = Math.max(hw, road.w / 2 + side(road, idx));
    for (let i = idx + dir; i >= 0 && i < n; i += dir) {
      const a = pts[pts.length - 1], p = road.P[i];
      s += Math.hypot(p[0] - a[0], p[2] - a[2]);
      pts.push(p);
      hw = Math.max(hw, road.w / 2 + side(road, Math.min(i, i - dir)));
      if (s >= LMAX) { stop = true; break; }
      const interior = i > 0 && i < n - 1;
      if (interior && near(p[0], p[2], SNAP).some((e) => e.r !== road)) { stop = true; break; } // yan yol kavşağı
    }
    if (stop) break;
    const end = pts[pts.length - 1], prev = pts[pts.length - 2];
    ensure(end[0], end[2]);
    const hits = near(end[0], end[2], SNAP).filter((e) => e.r !== road);
    const conts = hits.filter((e) => isEnd(e) && !used.has(e.r));
    if (hits.length !== 1 || conts.length !== 1 || conts[0].r.br || conts[0].r.k > 4) break; // kavşak, köprü ya da yol sonu
    // devam geri dönüyorsa başka tünelin ağzındaki çatala gelinmiş: iz orada biter (Topkapı, ağız 19/245 → 26)
    const q = conts[0].r.P[conts[0].i === 0 ? 1 : conts[0].i - 1], ax = end[0] - prev[0], az = end[2] - prev[2], bx = q[0] - end[0], bz = q[2] - end[2];
    if (ax * bx + az * bz < 0) break;
    road = conts[0].r; idx = conts[0].i;
  }
  return { pts, s, hw };
}
// yolu L'de kes
function cut(pts, L) {
  const p = [];
  let acc = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i) {
      const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (acc + l >= L) {
        const t = (L - acc) / (l || 1);
        p.push(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
        break;
      }
      acc += l;
    }
    p.push(...pts[i]);
  }
  return p;
}

const out = [], branches = [], clear = [];
let skipped = 0;
portals.forEach((po, pi) => {
  ensure(po.x, po.z, 60);
  clear.push(clearance(po));
  // ağızda biten / başlayan, dışarı doğru giden yol uçları; rampa en yakınından iner
  let start = null, bd = 1e9;
  const starts = [];
  for (const e of near(po.x, po.z, 2.5)) {
    if (!isEnd(e) || e.r.br || e.r.k > 4 || Math.abs(e.p[1] - po.y) > 1.5) continue;
    const q = e.r.P[e.i === 0 ? 1 : e.i - 1];
    const ox = q[0] - e.p[0], oz = q[2] - e.p[2], ol = Math.hypot(ox, oz) || 1;
    if ((-ox * po.dx - oz * po.dz) / ol < 0.3) continue; // ağızdan dışarı gitmiyor
    starts.push(e);
    if (e.dd < bd) { bd = e.dd; start = e; }
  }
  if (!start) { skipped++; return; }
  const { pts, s, hw } = trace(po, start);
  // derinlik: ağzın arkasındaki arazi zaten yüksekse o kadar az inilir
  let gs = 0, gn = 0;
  for (let v = 6; v <= 20; v += 2) { const g = terrainAt(po.x + po.dx * v, po.z + po.dz * v); if (g !== null) { gs += g; gn++; } }
  const above = gn ? gs / gn - po.y : 0;
  let D = Math.max(0, Math.min(DEPTH, DEPTH - above));
  D = Math.min(D, (s * GRADE_MAX) / 1.5);
  if (D < 0.8) { skipped++; return; }
  const aim = Math.max(30, (D * 1.5) / GRADE_AIM), row = (t, L) => ({ i: pi, D: Math.round(D * 10) / 10, L: Math.round(L), w: Math.round((t.hw + 0.3) * 10) / 10, p: cut(t.pts, L).map((v) => Math.round(v * 10)) });
  out.push(row({ pts, hw }, Math.min(s, aim)));
  // ağızda birleşen öteki kollar da aynı derinliğe iner; yoksa son 2-3 m'de basamak kalıyor (Topkapı, ağız 26)
  for (const e of starts) {
    if (e === start || e.r === start.r) continue;
    const t = trace(po, e), L = Math.min(t.s, aim);
    branches.push({ ...row(t, L), _g: (D * 1.5) / L });
  }
});

// ---------------- Geçilebilir tüneller (tüp) ----------------
// Karo verisinde tünel güzergâhı yok: iki ağız arası, tünelin gerçek uzunluğunu tutan yumuşak bir eğri
// (Hermite) kurulur. Karşılıklı iki tek yönlü tünel iç içeyse ortak bir eksenin iki yanında tek gövde olur.
// Tüp yolunun kotu, üstünden geçen yolların ve arazinin altında kalacak şekilde çukurlaştırılır.
// Oyun (world.js: tüp) bu yolları karolara ekler, gövdeyi kurar ve bu ağızlarda ışınlamayı kapatır.
const TUBE = { maxL: 900, walk: 1.2, twin: 14, Hc: 5.4, slab: 0.9, R: 35 };
const drop = new Map(out.map((r) => [r.i, r.D]));
portals.forEach((po, i) => { po.yl = Math.round((po.y - (drop.get(i) || 0)) * 10) / 10; });
function fitTube(t, a, b) {
  const ch = Math.hypot(b.x - a.x, b.z - a.z);
  if (ch < 25) return null;
  const m = Math.max(6, Math.ceil(t.L / 6));
  let X, Z, S;
  const curve = (c) => {
    X = []; Z = []; S = [0];
    for (let i = 0; i <= m; i++) {
      const q = i / m, q2 = q * q, q3 = q2 * q;
      const h00 = 2 * q3 - 3 * q2 + 1, h10 = q3 - 2 * q2 + q, h01 = -2 * q3 + 3 * q2, h11 = q3 - q2;
      X.push(h00 * a.x + h10 * a.dx * c + h01 * b.x - h11 * b.dx * c);
      Z.push(h00 * a.z + h10 * a.dz * c + h01 * b.z - h11 * b.dz * c);
      if (i) S.push(S[i - 1] + Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1]));
    }
    return S[m];
  };
  const smooth = () => { // keskin kıvrım yok
    for (let i = 1; i < m; i++) {
      const ux = X[i] - X[i - 1], uz = Z[i] - Z[i - 1], vx = X[i + 1] - X[i], vz = Z[i + 1] - Z[i], ul = Math.hypot(ux, uz), vl = Math.hypot(vx, vz);
      if (Math.acos(Math.max(-1, Math.min(1, (ux * vx + uz * vz) / (ul * vl || 1)))) > (ul + vl) / 2 / TUBE.R) return false;
    }
    return true;
  };
  let lo = ch * 0.5, hi = ch * 3;
  for (let it = 0; it < 24; it++) { const mid = (lo + hi) / 2; if (curve(mid) < t.L) lo = mid; else hi = mid; }
  let Lc = curve((lo + hi) / 2);
  if (Math.abs(Lc - t.L) > t.L * 0.06 || !smooth()) { Lc = curve(ch); if (Lc < t.L * 0.6 || Lc > t.L * 1.3 || !smooth()) return null; }
  if (Math.abs(b.yl - a.yl) / Lc > 0.15) return null;
  return { X, Z, S, m, Lc };
}
function curveAt(f, frac) {
  const s = Math.max(0, Math.min(1, frac)) * f.Lc, S = f.S;
  let j = 1;
  while (j < f.m && S[j] < s) j++;
  const t = (s - S[j - 1]) / (S[j] - S[j - 1] || 1);
  return [f.X[j - 1] + (f.X[j] - f.X[j - 1]) * t, f.Z[j - 1] + (f.Z[j] - f.Z[j - 1]) * t];
}
// tüpün üstünden geçen yol kesimleri (tünele bağlanan yaklaşım yolları hariç)
function crossers(tb, ends) {
  const segs = [];
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const p of tb.sp) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  ensure((x0 + x1) / 2, (z0 + z1) / 2, Math.max(x1 - x0, z1 - z0) / 2 + 40);
  for (const t of tiles.values()) {
    if (!t || t.ox > x1 + 30 || t.ox + TILE < x0 - 30 || t.oz > z1 + 30 || t.oz + TILE < z0 - 30) continue;
    for (const r of t.roads) {
      if (r.P.some((p) => ends.some((e) => Math.hypot(p[0] - e.x, p[2] - e.z) < 3))) continue;
      for (let k = 0; k < r.P.length - 1; k++) {
        const a = r.P[k], b = r.P[k + 1];
        if (Math.max(a[0], b[0]) < x0 - 30 || Math.min(a[0], b[0]) > x1 + 30 || Math.max(a[2], b[2]) < z0 - 30 || Math.min(a[2], b[2]) > z1 + 30) continue;
        segs.push({ a, b, hw: r.w / 2 });
      }
    }
  }
  return segs;
}
// yolun kotu: iki ağız arası doğrusal; üstten geçen yolun / arazinin altında kalacak kadar çukurlaşır
function profile(tb, rd, pa, pb, segs) {
  const n = tb.sp.length, L = tb.S[n - 1], y = [], g = Math.abs(pb.yl - pa.yl) / L > 0.11 ? 0.15 : 0.12;
  const W = tb.Wmax + 0.5, need = TUBE.Hc + TUBE.slab;
  for (let i = 0; i < n; i++) {
    const fr = tb.S[i] / L, lin = pa.yl + (pb.yl - pa.yl) * fr, [x, z] = tb.sp[i];
    let lim = lin;
    const h = terrainAt(x, z);
    if (h !== null && h > 0.5 && tb.S[i] > 20 && L - tb.S[i] > 20) lim = Math.min(lim, h - TUBE.Hc - 0.6); // ağız önü: toprak örtüyü ağız kurar
    for (const q of segs) {
      const dx = q.b[0] - q.a[0], dz = q.b[2] - q.a[2], l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - q.a[0]) * dx + (z - q.a[2]) * dz) / l2));
      if (Math.hypot(x - q.a[0] - dx * t, z - q.a[2] - dz * t) > W + q.hw) continue;
      const qy = q.a[1] + (q.b[1] - q.a[1]) * t;
      if (qy < lin - 1.5 || qy > lin + need + 3) continue; // altta kalan ya da çok yüksekten geçen (köprü) yol
      lim = Math.min(lim, qy - need);
    }
    y.push(Math.max(lim, lin - 8, pa.yl - g * tb.S[i], pb.yl - g * (L - tb.S[i]))); // en çok 8 m çukur; ağızdan eğim sınırıyla
  }
  for (let it = 0; it < 3; it++) { // eğim sınırı + yumuşatma (yalnız alçaltarak)
    for (let i = 1; i < n; i++) y[i] = Math.min(y[i], y[i - 1] + g * (tb.S[i] - tb.S[i - 1]));
    for (let i = n - 2; i >= 0; i--) y[i] = Math.min(y[i], y[i + 1] + g * (tb.S[i + 1] - tb.S[i]));
    for (let i = 1; i < n - 1; i++) y[i] = Math.min(y[i], (y[i - 1] + y[i] + y[i + 1]) / 3);
  }
  y[0] = pa.yl; y[n - 1] = pb.yl;
  return y;
}
const tubesOut = [];
{
  const cand = [];
  (lines.tunnels || []).forEach((t, ti) => {
    const a = portals[ti * 2], b = portals[ti * 2 + 1];
    if (!a || !b || t.L > TUBE.maxL || t.k > 3) return;
    const f = fitTube(t, a, b);
    if (f) cand.push({ t, ti, a, b, f });
  });
  const D2 = (p, q) => Math.hypot(p.x - q.x, p.z - q.z), used = new Set();
  let twins = 0, dips = 0, maxDip = 0, deepest = '';
  for (const A of cand) {
    if (used.has(A)) continue;
    used.add(A);
    let B = null, rev = false;
    for (const C of cand) {
      if (used.has(C)) continue;
      if (D2(A.a, C.b) < TUBE.twin && D2(A.b, C.a) < TUBE.twin) { B = C; rev = true; break; }
      if (D2(A.a, C.a) < TUBE.twin && D2(A.b, C.b) < TUBE.twin) { B = C; rev = false; break; }
    }
    if (B) {
      let md = 1e9;
      for (let i = 0; i <= 20; i++) { const p = curveAt(A.f, i / 20), q = curveAt(B.f, rev ? 1 - i / 20 : i / 20); md = Math.min(md, Math.hypot(p[0] - q[0], p[1] - q[1])); }
      if (md > A.a.hw + B.a.hw + 1.5) B = null; else { used.add(B); twins++; }
    }
    // ortak eksen
    const m = Math.max(6, Math.ceil(Math.max(A.f.Lc, B ? B.f.Lc : 0) / 6)), n = m + 1;
    const srcs = B ? [[A, false], [B, rev]] : [[A, false]];
    const pts = srcs.map(([c, r]) => { const o = []; for (let i = 0; i < n; i++) o.push(curveAt(c.f, r ? 1 - i / m : i / m)); return o; });
    const sp = [], S = [0], Sn = [];
    for (let i = 0; i < n; i++) {
      sp.push([pts.reduce((s, p) => s + p[i][0], 0) / pts.length, pts.reduce((s, p) => s + p[i][1], 0) / pts.length]);
      if (i) S.push(S[i - 1] + Math.hypot(sp[i][0] - sp[i - 1][0], sp[i][1] - sp[i - 1][1]));
    }
    for (let i = 0; i < n; i++) {
      const a = sp[Math.max(0, i - 1)], b = sp[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
      Sn.push([dz / l, -dx / l]);
    }
    const L = S[n - 1];
    const lanes = srcs.map(([c, r], q) => {
      const off = (i) => (pts[q][i][0] - sp[i][0]) * Sn[i][0] + (pts[q][i][1] - sp[i][1]) * Sn[i][1];
      return { c, r, o0: B ? off(0) : 0, o1: B ? off(m) : 0 };
    });
    const hwr = B ? Math.max(2.2, Math.min(A.a.hw - 0.9, B.a.hw - 0.9, Math.min(Math.abs(lanes[0].o0 - lanes[1].o0), Math.abs(lanes[0].o1 - lanes[1].o1)) / 2 - 0.1)) : A.a.hw - 0.9;
    const tb = { sp, S, Wmax: Math.max(...lanes.flatMap((l) => [Math.abs(l.o0), Math.abs(l.o1)])) + hwr + TUBE.walk };
    const ends = srcs.flatMap(([c]) => [c.a, c.b]);
    const segs = crossers(tb, ends);
    const roads = lanes.map(({ c, r, o0, o1 }) => {
      const pa = r ? c.b : c.a, pb = r ? c.a : c.b; // eksen yönünde baş / son ağız
      const P = [];
      for (let i = 0; i < n; i++) { const o = o0 + (o1 - o0) * (S[i] / L); P.push([sp[i][0] + Sn[i][0] * o, 0, sp[i][1] + Sn[i][1] * o]); }
      for (const [k, p, w] of [[0, pa, (i) => Math.max(0, 1 - S[i] / 20)], [m, pb, (i) => Math.max(0, 1 - (L - S[i]) / 20)]]) {
        const ex = p.x - P[k][0], ez = p.z - P[k][2];
        for (let i = 0; i < n; i++) { const wi = w(i); if (wi > 0) { P[i][0] += ex * wi; P[i][2] += ez * wi; } }
      }
      P[0][0] = pa.x; P[0][2] = pa.z; P[m][0] = pb.x; P[m][2] = pb.z;
      const y = profile(tb, null, pa, pb, segs);
      let dip = 0;
      for (let i = 0; i < n; i++) { P[i][1] = y[i]; dip = Math.max(dip, pa.yl + ((pb.yl - pa.yl) * S[i]) / L - y[i]); }
      if (dip > 0.3) { dips++; if (dip > maxDip) { maxDip = dip; deepest = c.t.n || `#${c.ti}`; } }
      if (r) P.reverse(); // tek yönlü yol kendi yönünde
      return { ti: c.ti, hw: Math.round(hwr * 10) / 10, rev: r ? 1 : 0, p: P.flatMap((q) => [Math.round(q[0] * 10), Math.round(q[1] * 100) / 10, Math.round(q[2] * 10)]) };
    });
    tubesOut.push({ sp: sp.flatMap((q) => [Math.round(q[0] * 10), Math.round(q[1] * 10)]), roads });
  }
  console.log(`tüp ${tubesOut.length} (${cand.length} tünel; ortak gövdeli ikiz ${twins}; üstten geçen yol / arazi için çukurlaşan yol ${dips}, en derin ${maxDip.toFixed(1)} m: ${deepest})`);
}

fs.writeFileSync(path.join(DIR, 'ramps.json'), JSON.stringify({ ramps: [...out, ...branches.map(({ _g, ...b }) => b)], clear, tubes: tubesOut }));
const ds = out.map((r) => r.D).sort((a, b) => a - b), ls = out.map((r) => r.L).sort((a, b) => a - b);
console.log(`ağızda ikinci kol: ${branches.length}; en dik ${Math.max(0, ...branches.map((b) => b._g)).toFixed(2)}`);
console.log(`üstten yol geçen ağız (45 m içinde): ${clear.filter((c) => c < 45).length}`);
console.log(`rampa ${out.length} / ${portals.length} ağız (atlanan ${skipped}); derinlik medyan ${ds[ds.length >> 1]} m, uzunluk medyan ${ls[ls.length >> 1]} m; ${tiles.size} karo okundu`);
