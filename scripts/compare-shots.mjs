// İki test karesi kümesini karşılaştırır: .shots/<a>/ ile .shots/<b>/
// Çıktı: .shots/fark-<a>-<b>/<ad>.png  (sol: a, orta: b, sağ: fark ×4) ve konsolda ortalama fark tablosu
// Kullanım: node scripts/compare-shots.mjs once sonra
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const [a, b] = process.argv.slice(2);
if (!a || !b) { console.error('Kullanım: node scripts/compare-shots.mjs <etiket-a> <etiket-b>'); process.exit(1); }
const dirA = path.join('.shots', a), dirB = path.join('.shots', b), out = path.join('.shots', `fark-${a}-${b}`);
for (const d of [dirA, dirB]) if (!fs.existsSync(d)) { console.error(`Bulunamadı: ${d}`); process.exit(1); }
fs.mkdirSync(out, { recursive: true });

const names = fs.readdirSync(dirA).filter((f) => f.endsWith('.png') && fs.existsSync(path.join(dirB, f)));
if (!names.length) { console.error('Ortak kare yok.'); process.exit(1); }

const rows = [];
for (const f of names) {
  const A = PNG.sync.read(fs.readFileSync(path.join(dirA, f)));
  const B = PNG.sync.read(fs.readFileSync(path.join(dirB, f)));
  if (A.width !== B.width || A.height !== B.height) { rows.push({ kare: f, not: `boyut farklı ${A.width}x${A.height} / ${B.width}x${B.height}` }); continue; }
  const { width: w, height: h } = A;
  const S = new PNG({ width: w * 3, height: h });
  let sum = 0, changed = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    let d = 0;
    for (let c = 0; c < 3; c++) d += Math.abs(A.data[i + c] - B.data[i + c]);
    d /= 3; sum += d; if (d > 16) changed++;
    for (const [k, src] of [[0, A.data], [1, B.data]]) { const o = (y * w * 3 + x + k * w) * 4; S.data[o] = src[i]; S.data[o + 1] = src[i + 1]; S.data[o + 2] = src[i + 2]; S.data[o + 3] = 255; }
    const o = (y * w * 3 + x + 2 * w) * 4, v = Math.min(255, d * 4);
    S.data[o] = v; S.data[o + 1] = v; S.data[o + 2] = v; S.data[o + 3] = 255;
  }
  fs.writeFileSync(path.join(out, f), PNG.sync.write(S));
  rows.push({ kare: f.replace('.png', ''), 'ortalama fark': (sum / (w * h)).toFixed(2), 'değişen piksel %': ((100 * changed) / (w * h)).toFixed(1) });
}
console.table(rows);
console.log(`Yan yana görüntüler: ${out}`);
