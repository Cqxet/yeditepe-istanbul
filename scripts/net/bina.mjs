// Yol – kaldırım – bina kuralı (build-net.mjs bölüm 12). Öncelik sırası: kaplama > bina > kaldırım.
//   1. Kaplama kenarından PAY kadar geride hiçbir bina duvarı kalmaz. Taşan duvar, yolun o yanında kaplama kenarına çekilir (çoğu < 1 m);
//      binanın geri kalanı, yüksekliği ve biçimi değişmez. Bina silinmez (tek ayrık: otoyol şeridindeki MS taşıt izi, onMotorway).
//   2. Yol binanın içinden geçiyorsa (iki yanında da bina varsa) bina bölünmez: geçit açılır (zemin katta açıklık, oyun çizer).
//   3. Kaldırım binayı itmez: bina kaldırım şeridine giriyorsa kaldırım orada daralır (Osmanlı dokusunda kaldırım zaten yoktur).
// Karodaki cami kaydı OSM tabanının kendisi değil, onu çevreleyen dikdörtgendir; eğri tabanlı camide yola taşar. Dikdörtgenin taşan kenarı kısaltılır.
// Kural yalnız konuma bakar: komşu binaların ortak duvarı aynı yere gider, karoların yüklenme sırası sonucu değiştirmez.
const CS = 20, PAY = 0.15, STEP = 0.5, LOSS = 0.4, r2 = (v) => Math.round(v * 100);
const inP = (x, z, p) => { let c = false; for (let i = 0, n = p.length, j = n - 1; i < n; j = i++) { const a = p[i], b = p[j]; if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const area = (p) => { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return a / 2; };
const crosses = (a, b, c, d) => { const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); const s1 = o(a, b, c), s2 = o(a, b, d), s3 = o(c, d, a), s4 = o(c, d, b); return s1 * s2 < -1e-9 && s3 * s4 < -1e-9; };
const simple = (p) => { const n = p.length; for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) { if (i === 0 && j === n - 1) continue; if (crosses(p[i], p[(i + 1) % n], p[j], p[(j + 1) % n])) return false; } return true; };

// Keskin dönemeçte komşu noktalar sıra değiştirip küçük bir ilmek yapabilir: kesişim noktasından bağlanır, küçük ilmek atılır
function untangle(p) {
  for (let it = 0; it < 12; it++) {
    const n = p.length; let cut = null;
    for (let i = 0; i < n && !cut; i++) for (let j = i + 2; j < n; j++) { if (i === 0 && j === n - 1) continue; if (crosses(p[i], p[(i + 1) % n], p[j], p[(j + 1) % n])) { cut = [i, j]; break; } }
    if (!cut) return p;
    const [i, j] = cut, a = p[i], b = p[i + 1], c = p[j], d = p[(j + 1) % n], rx = b[0] - a[0], rz = b[1] - a[1], sx = d[0] - c[0], sz = d[1] - c[1], t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / (rx * sz - rz * sx), X = [a[0] + rx * t, a[1] + rz * t];
    const in1 = [X, ...p.slice(i + 1, j + 1)], out1 = [...p.slice(0, i + 1), X, ...p.slice(j + 1)];
    p = Math.abs(area(in1)) > Math.abs(area(out1)) ? in1 : out1;
    if (p.length < 3) return p;
  }
  return p;
}

// Karo binaları → nokta bir binanın içinde mi (y: yol kotu)
export function footprints(tiles) {
  const M = new Map();
  for (const T of tiles.values()) {
    for (const b of T.b || []) {
      const p = []; for (let i = 0; i < b.p.length; i += 2) p.push([T.ox + b.p[i] / 10, T.oz + b.p[i + 1] / 10]);
      const [x0, x1, z0, z1] = box(p), e = { p, x0, x1, z0, z1, y0: b.y / 10 - 4, y1: (b.y + b.h) / 10 - 1.5 };
      for (let i = Math.floor(x0 / CS); i <= Math.floor(x1 / CS); i++) for (let j = Math.floor(z0 / CS); j <= Math.floor(z1 / CS); j++) { const k = i * 1e6 + j, g = M.get(k); if (g) g.push(e); else M.set(k, [e]); }
    }
    T.b = null;
  }
  return (x, y, z) => { for (const e of M.get(Math.floor(x / CS) * 1e6 + Math.floor(z / CS)) || []) if (x > e.x0 && x < e.x1 && z > e.z0 && z < e.z1 && y > e.y0 && y < e.y1 && inP(x, z, e.p)) return true; return false; };
}

export function makeIndex(roads, clusters) {
  const S = new Map(), J = new Map(), put = (M, x0, x1, z0, z1, v) => { for (let i = Math.floor(x0 / CS); i <= Math.floor(x1 / CS); i++) for (let j = Math.floor(z0 / CS); j <= Math.floor(z1 / CS); j++) { const k = i * 1e6 + j, g = M.get(k); if (g) g.push(v); else M.set(k, [v]); } };
  for (const R of roads) {
    if (R.br) continue;
    for (let i = 0; i < R.v.length - 1; i++) {
      const a = i * 3, ax = R.P[a], az = R.P[a + 2], bx = R.P[a + 3], bz = R.P[a + 5], len = Math.hypot(bx - ax, bz - az);
      if (len < 0.02) continue;
      const w = Math.max(R.hl[i], R.hl[i + 1], R.hr[i], R.hr[i + 1], 0.5) + 1;
      put(S, Math.min(ax, bx) - w, Math.max(ax, bx) + w, Math.min(az, bz) - w, Math.max(az, bz) + w, { R, i, ax, az, y: (R.P[a + 1] + R.P[a + 4]) / 2, dx: (bx - ax) / len, dz: (bz - az) / len, len, l0: R.hl[i], l1: R.hl[i + 1], r0: R.hr[i], r1: R.hr[i + 1] });
    }
  }
  for (const c of clusters.values()) if (c.out) {
    const q = c.out, rings = q.rings.map((r) => r.map((i) => [q.pts[i >> 1][0], q.pts[i >> 1][2]])), all = rings.flat();
    put(J, Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1])), { rings, y: q.pts[0][1] });
  }
  return { S, J };
}

const near = (M, x0, x1, z0, z1) => { const o = new Set(); for (let i = Math.floor(x0 / CS); i <= Math.floor(x1 / CS); i++) for (let j = Math.floor(z0 / CS); j <= Math.floor(z1 / CS); j++) for (const s of M.get(i * 1e6 + j) || []) o.add(s); return [...o]; };
const box = (p) => [Math.min(...p.map((q) => q[0])), Math.max(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[1]))];

// Noktanın yoldaki yeri: eksene en yakın parça → { s, t, o (sol +), l, r }; parça boylamasına dışındaysa uç payı 0,2 m
function locate(segs, x, z) {
  let best = null, bd = 1e9;
  for (const s of segs) {
    const t = (x - s.ax) * s.dx + (z - s.az) * s.dz, tc = t < 0 ? 0 : t > s.len ? s.len : t;
    if (Math.abs(t - tc) > 0.2) continue;
    const ex = x - s.ax - s.dx * tc, ez = z - s.az - s.dz * tc, d = Math.hypot(ex, ez);
    if (d < bd) { bd = d; const u = tc / s.len; best = { s, t: tc, o: ex * s.dz - ez * s.dx, l: s.l0 + (s.l1 - s.l0) * u, r: s.r0 + (s.r1 - s.r0) * u }; }
  }
  return best;
}

// poly: [[x, z], …]; → { p: yeni taban } | { pass: [yol parçası…] } | null (çakışma yok) | { fail }
export function trimBuilding(poly, y, top, index, holes = []) {
  const [x0, x1, z0, z1] = box(poly), ok = (v) => v > y - 4 && v < top - 1.5, st = { move: 0 };
  const segs = near(index.S, x0, x1, z0, z1).filter((s) => ok(s.y)), juncs = near(index.J, x0, x1, z0, z1).filter((j) => ok(j.y));
  if (!segs.length && !juncs.length) return null;
  const roads = new Map(); for (const s of segs) (roads.get(s.R) || roads.set(s.R, []).get(s.R)).push(s);
  const inJ = (j, x, z) => { let c = false; for (const r of j.rings) if (inP(x, z, r)) c = !c; return c; };
  // yeni taban = eski taban − kaplama: hiçbir nokta eski tabanın dışına (yolun karşısına) gidemez
  const edgeD = (x, z) => { let m = 1e9; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], ex = b[0] - a[0], ez = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1))); m = Math.min(m, Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t)); } return m; };
  const inside = (x, z) => inP(x, z, poly) || edgeD(x, z) < 0.25;
  // sıklaştırılmış çevre: [x, z, özgün köşe mi]
  let P = [];
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(L / STEP)); for (let q = 0; q < k; q++) P.push([a[0] + ((b[0] - a[0]) * q) / k, a[1] + ((b[1] - a[1]) * q) / k, q === 0, false]); }
  const Q0 = P.map((p) => p.slice()), pass = [], push = []; let touched = false;
  for (const [R, L] of roads) {
    let hitE = false, axis = [];
    for (const p of P) { const q = locate(L, p[0], p[1]); if (q && (q.o >= 0 ? q.l : q.r) > 0 && q.o < q.l - 0.03 && q.o > -q.r + 0.03) { hitE = true; break; } }
    for (const s of L) for (let t = 0.25; t < s.len; t += 0.5) if (inP(s.ax + s.dx * t, s.az + s.dz * t, poly)) { axis.push(s); break; }
    if (!hitE && !axis.length) continue;
    let side = 0;
    if (axis.length) { // bina yolun iki yanında mı, tek yanında mı?
      let l = 0, r = 0; for (const p of P) { const q = locate(L, p[0], p[1]); if (!q) continue; if (q.o > q.l + 0.3) l = Math.max(l, q.o - q.l); else if (q.o < -q.r - 0.3) r = Math.max(r, -q.r - q.o); }
      if (Math.min(l, r) > 1 || (!l && !r)) { pass.push(...axis); continue; }
      side = l > r ? 1 : -1;
    }
    push.push([L, side]);
  }
  for (let it = 0; it < 3; it++) {
    let n = 0;
    for (const p of P) {
      for (const [L, side] of push) {
        const q = locate(L, p[0], p[1]); if (!q) continue;
        const sg = side || (q.o >= 0 ? 1 : -1), e = (sg > 0 ? q.l : q.r) + PAY;
        if (q.o * sg >= e - 0.005 || (!side && !(q.o < q.l - 0.03 && q.o > -q.r + 0.03))) continue;
        const to = e * sg, s = q.s; p[0] = s.ax + s.dx * q.t + s.dz * to; p[1] = s.az + s.dz * q.t - s.dx * to; p[3] = true; n++;
      }
      for (const j of juncs) if (inJ(j, p[0], p[1])) { // kavşak yüzeyi: en yakın kenarın dışına
        let bd = 1e9, b = null;
        for (const r of j.rings) for (let i = 0; i < r.length; i++) { const a = r[i], c = r[(i + 1) % r.length], ex = c[0] - a[0], ez = c[1] - a[1], LL = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ez) / LL)), L = Math.sqrt(LL);
          for (const q of [t, ...Array.from({ length: Math.ceil(L / 0.4) + 1 }, (_, m) => Math.min(1, (m * 0.4) / L))]) { const x = a[0] + ex * q, z = a[1] + ez * q, d = Math.hypot(p[0] - x, p[1] - z); if (d < bd && inside(x, z)) { bd = d; b = [x, z]; } } }
        if (!b) { p[4] = true; continue; } // binanın bu ucu bütünüyle yolda kalıyor
        const ux = bd > 1e-4 ? (b[0] - p[0]) / bd : 0, uz = bd > 1e-4 ? (b[1] - p[1]) / bd : 0; p[0] = b[0] + ux * PAY; p[1] = b[1] + uz * PAY; p[3] = true; n++;
      }
    }
    if (!n) break; touched = true;
  }
  if (!touched) return pass.length ? { pass } : null;
  const K = P.map((p) => !p[4] && (!p[3] || inside(p[0], p[1])));
  if (K.filter(Boolean).length < 3) return { fail: 'küçülme', pass };
  for (let i = P.length - 1; i >= 0; i--) if (!K[i]) { P[(i + 1) % P.length][3] = P[(i + P.length - 1) % P.length][3] = true; P.splice(i, 1); Q0.splice(i, 1); }
  for (let i = 0; i < P.length; i++) st.move = Math.max(st.move, Math.hypot(P[i][0] - Q0[i][0], P[i][1] - Q0[i][1]));
  // sadeleştir: oynamayan özgün köşeler yerinde kalır, oynayan noktalar 10 cm payla doğruya indirilir
  const keep = P.map((p) => p[2] && !p[3]), n = P.length;
  for (let i = 0; i < n; i++) if (P[i][3] !== P[(i + 1) % n][3]) keep[i] = keep[(i + 1) % n] = true; // geçiş yeri
  let s0 = keep.indexOf(true); if (s0 < 0) s0 = 0, keep[0] = true;
  const rdp = (a, b) => { const A = P[a % n], B = P[b % n], ex = B[0] - A[0], ez = B[1] - A[1], L = Math.hypot(ex, ez) || 1e-9; let m = 0.1, k = -1; for (let i = a + 1; i < b; i++) { const p = P[i % n], t = Math.max(0, Math.min(L, ((p[0] - A[0]) * ex + (p[1] - A[1]) * ez) / L)), d = Math.hypot(p[0] - A[0] - (ex / L) * t, p[1] - A[1] - (ez / L) * t); if (d > m) { m = d; k = i; } } if (k >= 0) { keep[k % n] = true; rdp(a, k); rdp(k, b); } };
  for (let i = s0; i < s0 + n;) { let j = i + 1; while (j < s0 + n && !keep[j % n]) j++; rdp(i, j); i = j; }
  let out = []; for (let i = 0; i < n; i++) if (keep[i]) { const q = out[out.length - 1]; if (!q || Math.hypot(q[0] - P[i][0], q[1] - P[i][1]) > 0.12) out.push([P[i][0], P[i][1]]); }
  while (out.length > 3 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 0.12) out.pop();
  out = out.filter((b, i) => { const a = out[(i + out.length - 1) % out.length], c = out[(i + 1) % out.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; return Math.abs((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / L > 0.02 || (b[0] - a[0]) * (b[0] - c[0]) + (b[1] - a[1]) * (b[1] - c[1]) > 0; });
  out = untangle(out);
  const A0 = area(poly), A1 = out.length >= 3 ? area(out) : 0;
  if (out.length < 3 || A0 * A1 <= 0 || Math.abs(A1) < Math.abs(A0) * (1 - LOSS) || Math.abs(A1) < 6) return { fail: 'küçülme', pass, move: st.move };
  if (!simple(out)) return { fail: 'kesişme', pass, move: st.move };
  if (holes.some((h) => h.some((p) => !inP(p[0], p[1], out)))) return { fail: 'avlu', pass, move: st.move };
  return { p: out, pass, move: st.move, loss: 1 - A1 / A0 };
}

// Cami dikdörtgeni [x, z, açı, yarı boy, yarı en]: kaplama örnekleri dışarıda kalana kadar en ucuz kenardan kısalt
export function trimRect([x, z, ang, hu, hv], y, top, index) {
  const c = Math.cos(ang), s = Math.sin(ang), rad = Math.hypot(hu, hv), ok = (v) => v > y - 4 && v < top - 1.5, pts = [];
  const add = (px, pz) => { const u = (px - x) * c + (pz - z) * s, v = -(px - x) * s + (pz - z) * c; if (Math.abs(u) < hu + PAY && Math.abs(v) < hv + PAY) pts.push([u, v]); };
  for (const q of near(index.S, x - rad, x + rad, z - rad, z + rad)) if (ok(q.y)) for (let t = 0; t <= q.len + 0.2; t += 0.4) { const f = Math.min(1, t / q.len), l = q.l0 + (q.l1 - q.l0) * f, r = q.r0 + (q.r1 - q.r0) * f, T = f * q.len; if (l + r < 0.1) continue; for (let i = 0, k = Math.max(1, Math.ceil((l + r) / 0.5)); i <= k; i++) { const o = -r + ((l + r) * i) / k; add(q.ax + q.dx * T + q.dz * o, q.az + q.dz * T - q.dx * o); } }
  for (const j of near(index.J, x - rad, x + rad, z - rad, z + rad)) if (ok(j.y)) for (const r of j.rings) for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(L / 0.5)); for (let q = 0; q < k; q++) add(a[0] + ((b[0] - a[0]) * q) / k, a[1] + ((b[1] - a[1]) * q) / k); }
  if (!pts.length) return null;
  let u0 = -hu, u1 = hu, v0 = -hv, v1 = hv;
  for (let it = 0; it < 12; it++) {
    const In = pts.filter(([u, v]) => u > u0 - PAY + 0.01 && u < u1 + PAY - 0.01 && v > v0 - PAY + 0.01 && v < v1 + PAY - 0.01);
    if (!In.length) break;
    // en derindeki nokta hangi kenardan en ucuza dışarıda kalıyor?
    const cost = ([u, v]) => [[(u - u0 + PAY) * (v1 - v0), 0], [(u1 - u + PAY) * (v1 - v0), 1], [(v - v0 + PAY) * (u1 - u0), 2], [(v1 - v + PAY) * (u1 - u0), 3]].sort((a, b) => a[0] - b[0])[0];
    let m = null; for (const p of In) { const q = cost(p); if (!m || q[0] > m[0]) m = [...q, p]; }
    const [, k, [u, v]] = m; if (k === 0) u0 = u + PAY; else if (k === 1) u1 = u - PAY; else if (k === 2) v0 = v + PAY; else v1 = v - PAY;
  }
  const nu = (u1 - u0) / 2, nv = (v1 - v0) / 2, mu = (u0 + u1) / 2, mv = (v0 + v1) / 2;
  if (nu < 2.4 || nv < 2.4 || nu * nv < hu * hv * 0.4) {
    // Yol dikdörtgenin ortasından geçiyor (cami + avlu çevresi): kırpmaya devam edilir, yolsuz kalan en büyük parça bırakılır.
    // Cami küçülür ama yolun üstüne çizilmez. Yalnız eskiden kırpılamayan camiler buraya düşer; ötekilerin sonucu değişmez.
    const inside = () => pts.filter(([u, v]) => u > u0 - PAY + 0.01 && u < u1 + PAY - 0.01 && v > v0 - PAY + 0.01 && v < v1 + PAY - 0.01);
    for (let it = 0; it < 60; it++) {
      const In = inside(); if (!In.length) break;
      const cost = ([u, v]) => [[(u - u0 + PAY) * (v1 - v0), 0], [(u1 - u + PAY) * (v1 - v0), 1], [(v - v0 + PAY) * (u1 - u0), 2], [(v1 - v + PAY) * (u1 - u0), 3]].sort((a, b) => a[0] - b[0])[0];
      let m = null; for (const p of In) { const q = cost(p); if (!m || q[0] > m[0]) m = [...q, p]; }
      const [, k, [u, v]] = m; if (k === 0) u0 = u + PAY; else if (k === 1) u1 = u - PAY; else if (k === 2) v0 = v + PAY; else v1 = v - PAY;
      if (u1 - u0 < 4.8 || v1 - v0 < 4.8) break;
    }
    const nu2 = (u1 - u0) / 2, nv2 = (v1 - v0) / 2, mu2 = (u0 + u1) / 2, mv2 = (v0 + v1) / 2;
    if (nu2 < 2.4 || nv2 < 2.4 || inside().length) return { fail: 1 };
    return { r: [x + mu2 * c - mv2 * s, z + mu2 * s + mv2 * c, nu2, nv2], loss: 1 - (nu2 * nv2) / (hu * hv), buyuk: 1 };
  }
  return { r: [x + mu * c - mv * s, z + mu * s + mv * c, nu, nv], loss: 1 - (nu * nv) / (hu * hv) };
}

// Otoyol/hızlı yol (k0) kaplamasının içinde duran, kırpılamayan taban: tabanın kaplamada kalan payı (0,5 m ızgara).
// Bunlar OSM binası değil; Microsoft Building Footprints'in şeritteki TIR/otobüsü bina sanmasıdır (Aşama 5'te 35'i de MS kaynaklı, 28–67 m²).
// Gerçek bir bina otoyol şeridinin ortasında duramaz; yarısından çoğu kaplamadaysa taban boş yazılır.
function onMotorway(poly, y, index) {
  const [x0, x1, z0, z1] = box(poly), ok = (v) => Math.abs(v - y) < 4;
  const segs = near(index.S, x0, x1, z0, z1).filter((s) => s.R.k === 0 && !s.R.tn && ok(s.y));
  if (!segs.length) return 0;
  let n = 0, k = 0;
  for (let x = x0 + 0.25; x < x1; x += 0.5) for (let z = z0 + 0.25; z < z1; z += 0.5) {
    if (!inP(x, z, poly)) continue; n++;
    const q = locate(segs, x, z); if (q && q.o < q.l && q.o > -q.r) k++;
  }
  return n ? k / n : 0;
}

// Karonun B (kırpılan taban: [bina, [x, z … cm]]), G (geçit: [bina, ax, ay, az, bx, by, bz, sol, sağ cm]) ve M (cami: [no, x, z, yarı boy, yarı en dm]) kayıtları
export function tileBuildings(d, ox, oz, index, inc) {
  const B = [], G = [], M = [];
  (d.b || []).forEach((b, bi) => {
    if (b.p.length < 6) return;
    const P = (a) => { const o = []; for (let i = 0; i < a.length; i += 2) o.push([ox + a[i] / 10, oz + a[i + 1] / 10]); return o; };
    const y = b.y / 10, t = trimBuilding(P(b.p), y, y + b.h / 10, index, (b.i || []).map(P));
    inc('bina');
    if (!t) return;
    if (t.pass && t.pass.length) { inc('bina_gecit'); for (const s of t.pass) { const a = s.i * 3, Y = (q) => s.R.P[q * 3 + 1] + (s.R.dy ? s.R.dy[q] : 0); G.push([bi, r2(s.R.P[a] - ox), r2(Y(s.i)), r2(s.R.P[a + 2] - oz), r2(s.R.P[a + 3] - ox), r2(Y(s.i + 1)), r2(s.R.P[a + 5] - oz), r2(Math.max(s.l0, s.l1)), r2(Math.max(s.r0, s.r1))]); } }
    if (t.fail && onMotorway(P(b.p), y, index) >= 0.5) { inc('bina_otoyolda_iz'); B.push([bi, []]); return; } // boş taban: oyun çizmez, çarpışmaz
    if (t.fail) { inc('bina_kirpilamadi'); inc('bina_kirpilamadi_' + t.fail); return; }
    if (t.p) { inc('bina_kirpilan'); inc('bina_oynama_m', t.move); if (t.move > 1.5) inc('bina_oynama_1_5ustu'); if (t.move > 3) inc('bina_oynama_3ustu'); B.push([bi, t.p.flatMap((q) => [r2(q[0] - ox), r2(q[1] - oz)])]); }
  });
  (d.m || []).forEach((r, i) => {
    const t = trimRect([ox + r[0] / 10, oz + r[1] / 10, r[3] / 1000, r[4] / 10, r[5] / 10], r[2] / 10, r[2] / 10 + 12, index);
    if (!t) return;
    if (t.fail) { inc('cami_kirpilamadi'); return; }
    inc('cami_kirpilan'); if (t.buyuk) inc('cami_kirpilan_avlulu'); M.push([i, Math.round((t.r[0] - ox) * 10), Math.round((t.r[1] - oz) * 10), Math.floor(t.r[2] * 10), Math.floor(t.r[3] * 10)]);
  });
  return { B, G, M, n: B.length || G.length || M.length ? (d.b || []).length : 0 };
}
