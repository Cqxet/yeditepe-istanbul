// Bellek testi: aynı güzergâh üst üste birkaç tur. Sızıntı varsa aynı durakta her tur büyür.
//   node scripts/test/bellek.mjs <adres> <etiket> [tur] [durak]      → .shots/bellek/<etiket>.json
// Her durakta karolar kurulur ve bir kare çizilir (GPU'ya yükleme dahil). Yığın iki kez okunur: çöp toplamadan önce (tepe) ve sonra (canlı).
import fs from 'node:fs';
import { open } from './tarayici.mjs';
const [, , url, tag, laps = '3', stops = '60'] = process.argv;
const p = await open(url), rows = [];
const r1 = (v) => Math.round(v * 10) / 10;
try {
  await p.eval(`await __yt.boot(); __yt.freezePerf(); __yt.pauseLoop(true); window.__yer = async (x, z) => {
    const w = __yt.world, t0 = performance.now(); let build = 0, mx = 0;
    while (performance.now() - t0 < 60000 && !(w.isReadyAt(x, z) && !w.isPending())) { const a = performance.now(); w.updateTiles(x, z, 8); const d = performance.now() - a; build += d; mx = Math.max(mx, d); await new Promise((r) => setTimeout(r, 0)); }
    for (let i = 0; i < 60; i++) w.updateTiles(x, z, 4); // uzaklaşan karolar silinsin
    const g = w.groundAt(x, z, 400) || { y: 40 }; __yt.camera.position.set(x, g.y + 60, z); __yt.camera.lookAt(x + 200, g.y, z); __yt.camera.updateMatrixWorld(); __yt.renderNow();
    const i = __yt.renderer.info; return { build, mx, karo: w.getLoadedTiles().size, geo: i.memory.geometries, tex: i.memory.textures, prog: i.programs.length };
  }; return 1`);
  // Beylikdüzü yönünden Kadıköy'e, sonra kuzeye: yoğun ve seyrek karolar karışık
  const N = +stops, pts = []; for (let i = 0; i < N; i++) { const t = i / (N - 1); pts.push([Math.round(-14000 + 20000 * t), Math.round(-6000 + 4500 * Math.sin(t * 9))]); }
  for (let l = 0; l < +laps; l++) for (let i = 0; i < N; i++) {
    const s = await p.eval(`__yer(${pts[i][0]}, ${pts[i][1]})`), h0 = await p.heap();
    const row = { tur: l + 1, i, ...s, build: r1(s.build), mx: r1(s.mx), tepeJs: r1(h0.js), tepeBuf: r1(h0.buf) };
    if (i % 10 === 9) { await p.gc(); const h = await p.heap(); row.js = r1(h.js); row.buf = r1(h.buf); console.log(`tur ${l + 1} durak ${i + 1}: canlı js ${row.js} + dizi ${row.buf} MB | tepe ${row.tepeJs} + ${row.tepeBuf} | karo ${row.karo} geo ${row.geo} tex ${row.tex}`); }
    rows.push(row);
  }
} catch (e) { console.error('HATA', e.message); rows.push({ hata: e.message }); }
const ok = rows.filter((r) => r.karo);
const out = { tag, url, hata: rows.find((r) => r.hata)?.hata || null, tepeToplamMB: Math.max(...ok.map((r) => r.tepeJs + r.tepeBuf)), kurmaSn: r1(ok.reduce((a, r) => a + r.build, 0) / 1000), enUzunDilimMs: Math.max(...ok.map((r) => r.mx)), turSonu: ok.filter((r) => r.js && r.i === Math.max(...ok.map((q) => q.i))).map((r) => ({ tur: r.tur, js: r.js, buf: r.buf, geo: r.geo, tex: r.tex })), sayfaHatasi: p.errors, rows };
fs.mkdirSync('.shots/bellek', { recursive: true }); fs.writeFileSync(`.shots/bellek/${tag}.json`, JSON.stringify(out, null, 1));
const { rows: _, ...sum } = out; console.log(JSON.stringify(sum));
await p.close();
