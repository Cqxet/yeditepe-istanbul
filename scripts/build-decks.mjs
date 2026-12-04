// Asma köprülerin yol tabliyesi profilini düzeltir → public/tiles/decks.json
// OSM'den gelen tabliye kotu kule dibinde çöküyor (ör. FSM: 62 m → 57 m, sonra yamaçta tekrar 65 m) ve
// köprü modelinin kirişi yolun üstüne çıkıyordu. Burada her köprü, her yaka ve her yön (taşıt yolunun
// eksene göre tarafı) için kule ile yan açıklığın ucu arasındaki yol noktalarının üst zarfı çıkarılır;
// oyun (world.js: tabliye) yolu bu zarfa kadar yükseltir. Zarf uçlarda özgün kotla birleştiği için yol
// kesilmez; aradaki çukurlar düz bir eğimle dolar.
//   node scripts/build-decks.mjs [karo klasörü]
import fs from 'fs';
import path from 'path';

const DIR = process.argv[2] || 'public/tiles';
const TILE = 500;
// landmarks.js ile aynı: merkez, eksen açısı, kule yarı açıklığı, tabliye kotu, model genişliği; R: yan açıklık
const BRIDGES = [
  { id: '15temmuz', x: 4839.1, z: -4433.7, ang: 0.9009, half: 537, deck: 62, width: 28, R: 228 },
  { id: 'fsm', x: 7087.5, z: -9498.5, ang: -0.0601, half: 545, deck: 62, width: 35, R: 190 },
  { id: 'yss', x: 11337.7, z: -21858.5, ang: 0.5399, half: 704, deck: 64, width: 56, R: 300 },
];
const PAR = 0.95; // köprü eksenine paralellik (|cos|): yakadaki dik yollar (sahil yolu) karışmasın

function roadsNear(b, rad) {
  const out = [];
  for (let tx = Math.floor((b.x - rad) / TILE); tx <= Math.floor((b.x + rad) / TILE); tx++)
    for (let tz = Math.floor((b.z - rad) / TILE); tz <= Math.floor((b.z + rad) / TILE); tz++) {
      const file = path.join(DIR, `${tx}_${tz}.json`);
      if (!fs.existsSync(file)) continue;
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const r of d.r || []) if (r.k <= 1 && r.p.length >= 6) out.push({ r, ox: tx * TILE, oz: tz * TILE });
    }
  return out;
}

// üst dışbükey zarf (x artan): noktalar arasında çukur kalmaz
function upperHull(pts) {
  pts.sort((a, b) => a[0] - b[0]);
  const h = [];
  for (const p of pts) {
    while (h.length >= 2) {
      const a = h[h.length - 2], c = h[h.length - 1];
      if ((c[0] - a[0]) * (p[1] - a[1]) - (c[1] - a[1]) * (p[0] - a[0]) >= 0) h.pop(); else break;
    }
    h.push(p);
  }
  return h;
}

const out = [];
for (const b of BRIDGES) {
  const dx = Math.cos(b.ang), dz = Math.sin(b.ang), vx = -dz, vz = dx;
  const V = b.width / 2 + 2, U = b.half + b.R;
  const groups = { '-1-1': [], '-11': [], '1-1': [], '11': [] }; // yaka (u işareti) × yön (v işareti)
  for (const { r, ox, oz } of roadsNear(b, U + 60)) {
    const n = r.p.length / 3, P = [];
    for (let i = 0; i < n; i++) P.push([ox + r.p[i * 3] / 10, r.p[i * 3 + 1] / 10, oz + r.p[i * 3 + 2] / 10]);
    for (let i = 0; i < n; i++) {
      const rx = P[i][0] - b.x, rz = P[i][2] - b.z, u = rx * dx + rz * dz, v = rx * vx + rz * vz;
      if (Math.abs(v) > V || Math.abs(u) < b.half || Math.abs(u) > U) continue;
      const q = P[i === n - 1 ? i - 1 : i + 1], sx = q[0] - P[i][0], sz = q[2] - P[i][2], sl = Math.hypot(sx, sz);
      if (sl < 0.05 || Math.abs((sx * dx + sz * dz) / sl) < PAR) continue;
      groups[`${Math.sign(u)}${Math.sign(v) || 1}`].push([Math.abs(u), P[i][1]]);
    }
  }
  const prof = {};
  let lift = 0;
  for (const [k, pts] of Object.entries(groups)) {
    if (!pts.length) continue;
    const orig = pts.slice();
    const h = upperHull([[b.half, b.deck], ...pts]);
    prof[k] = h.map(([u, y]) => [Math.round(u * 10) / 10, Math.round(y * 100) / 100]);
    for (const [u, y] of orig) {
      let j = 1;
      while (j < h.length - 1 && h[j][0] < u) j++;
      const a = h[j - 1], c = h[j], t = (u - a[0]) / (c[0] - a[0] || 1);
      lift = Math.max(lift, a[1] + (c[1] - a[1]) * t - y);
    }
  }
  out.push({ id: b.id, x: b.x, z: b.z, ang: b.ang, half: b.half, deck: b.deck, V, U, par: PAR, prof });
  console.log(`${b.id}: ${Object.entries(prof).map(([k, h]) => `${k}:${h.length}`).join(' ')}; en çok yükseltme ${lift.toFixed(1)} m`);
}
fs.writeFileSync(path.join(DIR, 'decks.json'), JSON.stringify({ decks: out }));
