// Trafik testi, sabit tohumla (aynı sürüm iki kez aynı sonucu verir).  node scripts/test/trafik.mjs <adres> <etiket> <pilot|mahmutbey|hepsi> [sn] [tohum,tohum…]
import fs from 'node:fs';
import { open } from './tarayici.mjs';
import { YER } from './yerler.mjs';
const [, , url, tag, set = 'mahmutbey', sec = '120', seeds = '777'] = process.argv;
const p = await open(url, { w: 640, h: 360 });
try {
  await p.eval(`const m = await import('/src/dev/nettest.js'); if (!__yt.netTest) m.installNetTest(__yt); await __yt.boot(); __yt.freezePerf(); __yt.pauseLoop(true); return 1`);
  for (const k of set === 'hepsi' ? Object.keys(YER) : [set]) for (const s of seeds.split(',')) {
    const R = await p.eval(`await __yt.netTest.traffic(${JSON.stringify(YER[k])}, ${sec}, '${tag}-${k}-${s}', ${s})`);
    const q = R && R.ornekler ? R : JSON.parse(fs.readFileSync(`.shots/nettest/${tag}-${k}-${s}-trafik.json`, 'utf8')); const { ornekler, ...o } = q; // sonuç sayfadan gelir (sunucu başka klasörden çalışabilir)
    if (k === 'isik') { const l = await p.eval('__yt.netTest.lights()'); console.log('LAMBA', typeof l === 'string' ? l : JSON.stringify(l)); }
    console.log(`${tag} ${k} tohum ${s}`, JSON.stringify(o)); if (process.env.AYRINTI) console.log(JSON.stringify(ornekler, null, 1));
  }
} finally { await p.close(); }
