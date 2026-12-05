// FPS testi: sabit kamera noktalarında CPU (ana iş parçacığı) ve GPU (zamanlayıcı sorgusu) kare süresi ayrı ölçülür, dikey eşitleme yoktur.
//   node scripts/test/fps.mjs <adres> <etiket> [tekrar=2] [noktalar]      → .shots/fps/<etiket>.json
// fps = 1000 / max(CPU ort, GPU ort). Aynı anda başka iş çalışmamalı; eski/yeni ölçümleri dönüşümlü alın.
import fs from 'node:fs';
import { open } from './tarayici.mjs';
const [, , url, tag, rep = '2', pts = 'sultanahmet,15-temmuz,levent,bagcilar,galata-koprusu,yol-otoyol,yol-bagcilar'] = process.argv;
const p = await open(url), all = [];
try {
  await p.eval('await __yt.boot(); return 1');
  const names = pts.split(',').filter(Boolean);
  for (let r = 0; r < +rep; r++) {
    const o = await p.eval(`const o = await __yt.profile(${JSON.stringify(tag)}, { qualities: ['high'], points: ${JSON.stringify(names)}, ablatePoints: [] }); return o.kalite.high`);
    all.push(o); console.log(JSON.stringify(o));
  }
} catch (e) { console.error('HATA', e.message); }
const out = {}; for (const n of Object.keys(all[0] || {})) { const f = (g) => { const v = all.map((o) => g(o[n])).filter((x) => x != null); return v.length ? +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2) : null; }; out[n] = { fps: f((q) => q.fps), cpu: f((q) => q.cpu.ort), cpu95: f((q) => q.cpu.p95), gpu: f((q) => q.gpu?.ort), gpu95: f((q) => q.gpu?.p95), cizim: f((q) => q.cizim), ucgen: f((q) => q.ucgen) }; }
fs.mkdirSync('.shots/fps', { recursive: true }); fs.writeFileSync(`.shots/fps/${tag}.json`, JSON.stringify({ tag, url, ort: out, tekrar: all }, null, 1));
console.table(out); await p.close();
