// Sürüş doğrulaması.  node scripts/test/surus.mjs <adres> <etiket> <oto|alan|canli> [bölge,bölge…|hepsi] [canlı süre sn]
import { open } from './tarayici.mjs';
const [, , url, tag, tur = 'oto', set = 'hepsi', sn = '180'] = process.argv;
const p = await open(url, tur === 'canli' ? { w: 1920, h: 1080 } : { w: 640, h: 360 });
try {
  await p.eval(`const m = await import('/src/dev/surus.js'); if (!__yt.surus) m.installSurus(__yt); await __yt.boot(); __yt.freezePerf(); return 1`);
  const ids = set === 'hepsi' ? await p.eval('Object.keys(__yt.surus.BOLGE)') : set.split(',');
  for (const id of ids) {
    const R = await p.eval(`return await __yt.surus.${tur === 'oto' ? 'otomatik' : tur}('${id}', '${tag}'${tur === 'canli' ? ', ' + sn : ''})`);
    const { sorunlu, yerler, olay, gorevler, ...o } = R;
    console.log(tag, JSON.stringify(o));
    if (process.env.AYRINTI) for (const q of sorunlu || yerler || []) { if (q.olay) { const { olay, ...w } = q; console.log('  ', [w.i, w.tur, w.ad, w.sonuc, w.bas, 'bitiş', w.bitis].join(' | ')); for (const e of olay) console.log('      ', e.agir, e.tur, e.x, e.z, 'hız', e.hiz, 'yol', e.yol, e.ad, '·', e.ek, '×' + e.kez); } else console.log('  ', JSON.stringify(q)); }
    if (process.env.AYRINTI && tur === 'canli') { for (const e of olay) console.log('      ', e.agir, e.tur, e.x, e.z, 'hız', e.hiz, 'yol', e.yol, '·', e.ek, '×' + e.kez); console.log(JSON.stringify(gorevler)); }
  }
  if (p.errors.length) console.log('SAYFA HATALARI', p.errors.slice(0, 5));
} finally { await p.close(); }
