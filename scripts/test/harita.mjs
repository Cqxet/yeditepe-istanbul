// Harita regresyonu: tüpler, kollar, asma köprüler, uzun tüneller, tüp içindeki bina duvarları, statik tarama.
//   node scripts/test/harita.mjs <adres> <etiket> [önceki sonuç dosyası]      → .shots/maptest/<etiket>.json (yaklaşık 30 dk)
// Sürüş yöntemi ve koşullar eski aşamalarla aynıdır (src/dev/maptest.js); önceki dosya verilirse satır satır karşılaştırır.
import fs from 'node:fs';
import { open } from './tarayici.mjs';
const [, , url, tag, ref] = process.argv;
const u = new URL(url); u.searchParams.set('dizi', '1');
const p = await open(u.href, { w: 640, h: 360 });
try {
  await p.eval('await __yt.boot(); __yt.freezePerf(); window.__hb = null; __yt.mapTest.all(' + JSON.stringify(tag) + ').then((r) => (__hb = { r }), (e) => (__hb = { e: String(e.stack || e) })); return 1');
  let last = ''; while (!(await p.eval('!!__hb'))) { await p.sleep(5000); const s = await p.eval('__yt.mapTest.progress'); if (s.split(' ')[0] !== last) { last = s.split(' ')[0]; console.log(new Date().toLocaleTimeString('tr'), s); } }
  const e = await p.eval('__hb.e || null'); if (e) throw new Error(e);
  const R = JSON.parse(await p.eval('return JSON.stringify(__hb.r)'));
  fs.mkdirSync('.shots/maptest', { recursive: true }); fs.writeFileSync(`.shots/maptest/${tag}.json`, JSON.stringify(R));
  const oz = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'tarih' && k !== 'sureDk').map(([k, v]) => [k, v.toplam && typeof v.toplam === 'object' ? v.toplam : v.toplam !== undefined ? `${v.temiz}/${v.toplam}` : `${v.tup} tüp, ${v.ucgen} üçgen`]));
  console.log(JSON.stringify(oz(R), null, 1));
  for (const k of ['tupler', 'kollar', 'kopruler', 'tuneller']) for (const q of R[k].satirlar) if (!q.ok) console.log('KALAN', k, JSON.stringify(q).slice(0, 400));
  if (ref) { const O = JSON.parse(fs.readFileSync(ref, 'utf8')); console.log('ÖNCEKİ', JSON.stringify(oz(O), null, 1)); for (const k of ['tupler', 'kollar', 'kopruler', 'tuneller']) R[k].satirlar.forEach((q, i) => { const w = O[k].satirlar[i]; if (w && !!q.ok !== !!w.ok) console.log('DEĞİŞTİ', k, i, w.sonuc, '→', q.sonuc); }); }
} catch (e) { console.error('HATA', e.message); process.exitCode = 1; }
console.log('sayfa hatası', p.errors.length); await p.close();
