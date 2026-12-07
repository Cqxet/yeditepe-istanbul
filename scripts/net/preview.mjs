// Yol ağı v2 kuşbakışı önizleme: node scripts/net/preview.mjs x z yarıçap çıktı.png [--v1]   (NETD: v2 veri klasörü, varsayılan public/tiles/net)
import fs from 'node:fs';
import sharp from 'sharp';
import { applyNet, normals, META, laneCenter, unpackJunc } from '../../src/roadnet.js';
const [x, z, R] = process.argv.slice(2, 5).map(Number), out = process.argv[5], v1 = process.argv.includes('--v1'), T = 500, S = 1400 / (2 * R);
const X = (v) => ((v - x + R) * S).toFixed(1), Z = (v) => ((v - z + R) * S).toFixed(1);
const o = [], top = [];
for (let a = Math.floor((x - R) / T); a <= Math.floor((x + R) / T); a++) for (let b = Math.floor((z - R) / T); b <= Math.floor((z + R) / T); b++) {
  const f = `public/tiles/${a}_${b}.json`; if (!fs.existsSync(f)) continue;
  const d = JSON.parse(fs.readFileSync(f)), nf = `${process.env.NETD || 'public/tiles/net'}/${a}_${b}.json`, net = !v1 && fs.existsSync(nf) ? JSON.parse(fs.readFileSync(nf)) : {}, ox = a * T, oz = b * T;
  (d.r || []).forEach((r, ri) => {
    if (r.k > 3) return;
    const P = new Float32Array(r.p.length); for (let i = 0; i < P.length; i += 3) { P[i] = ox + r.p[i] / 10; P[i + 1] = r.p[i + 1] / 10; P[i + 2] = oz + r.p[i + 2] / 10; }
    const q = applyNet(P, new Uint8Array(P.length / 3 - 1), r.w, net.g?.[ri], ox, oz), N = normals(q.P, q.a || (r.a && [ox + r.a[0] / 10, oz + r.a[1] / 10]), q.z || (r.z && [ox + r.z[0] / 10, oz + r.z[1] / 10])), p = q.P;
    const E = (i, s) => `${X(p[i * 3] + N[i * 2] * s)},${Z(p[i * 3 + 2] + N[i * 2 + 1] * s)}`;
    const col = ['#4b6fae', '#5c9a6b', '#8a8a8a', '#b0a48c'][r.k];
    const M = net.m, nF = M ? M[ri * META + 3] : 0, nB = M ? M[ri * META + 4] : 0;
    for (let i = 0; i < p.length / 3 - 1; i++) {
      if ((q.hid && q.hid[i]) || (q.jn && q.jn[i])) continue;
      o.push(`<polygon points="${E(i, q.hl[i])} ${E(i + 1, q.hl[i + 1])} ${E(i + 1, -q.hr[i + 1])} ${E(i, -q.hr[i])}" fill="${col}" fill-opacity=".6" stroke="${q.gore && q.gore[i] ? '#ff0' : '#222'}" stroke-width=".4"/>`);
      if (!v1 && r.k <= 1) for (let w = 0; w < nF + nB; w++) { const dr = w < nF ? 1 : -1, c = w < nF ? w : w - nF, L = (j) => E(j, laneCenter(q.hl[j], q.hr[j], nF, nB, r.k, dr, c)); const [p1, p2] = [L(i).split(','), L(i + 1).split(',')]; top.push(`<line x1="${p1[0]}" y1="${p1[1]}" x2="${p2[0]}" y2="${p2[1]}" stroke="#fff" stroke-width=".7"/>`); }
    }
  });
  if (v1) for (let i = 0; i < (d.j || []).length; i += 7) o.push(`<circle cx="${X(ox + d.j[i] / 10)}" cy="${Z(oz + d.j[i + 2] / 10)}" r="${(d.j[i + 3] / 10) * S}" fill="#a33" fill-opacity=".35"/>`);
  for (const J of (net.J || []).map(unpackJunc)) for (let i = 0; i < J.t.length; i += 3) o.push(`<polygon points="${[0, 1, 2].map((c) => `${X(ox + J.p[J.t[i + c] * 3] / 100)},${Z(oz + J.p[J.t[i + c] * 3 + 2] / 100)}`).join(' ')}" fill="${J.s ? '#d9822b' : '#c94f4f'}" fill-opacity=".55" stroke="#611" stroke-width=".25"/>`);
}
await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="1400"><rect width="1400" height="1400" fill="#eee8dc"/>${o.join('')}${top.join('')}</svg>`)).png().toFile(out);
