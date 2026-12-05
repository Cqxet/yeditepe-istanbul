// Trafik testi, sabit tohumla (aynı sürüm iki kez aynı sonucu verir).  node scripts/test/trafik.mjs <adres> <etiket> <pilot|mahmutbey|hepsi> [sn] [tohum,tohum…]
import fs from 'node:fs';
import { open } from './tarayici.mjs';
const [, , url, tag, set = 'mahmutbey', sec = '120', seeds = '777'] = process.argv;
export const YER = {
  pilot: [[-4716, -2920], [-4489, -2481], [-3635, -2662]],
  mahmutbey: [[-13110, -5870], [-13970, -7390], [-13381, -6362]],
  bolgeler: [[-50, -100], [1900, -8100], [-300, -1500], [4900, -5400], [-10100, -3600]], // Sultanahmet, Levent, Galata Köprüsü, 15 Temmuz, Bağcılar
};
const p = await open(url, { w: 640, h: 360 });
try {
  await p.eval(`const m = await import('/src/dev/nettest.js'); if (!__yt.netTest) m.installNetTest(__yt); await __yt.boot(); __yt.freezePerf(); __yt.pauseLoop(true); return 1`);
  for (const k of set === 'hepsi' ? Object.keys(YER) : [set]) for (const s of seeds.split(',')) {
    const R = await p.eval(`await __yt.netTest.traffic(${JSON.stringify(YER[k])}, ${sec}, '${tag}-${k}-${s}', ${s})`);
    const q = JSON.parse(fs.readFileSync(`.shots/nettest/${tag}-${k}-${s}-trafik.json`, 'utf8')); const { ornekler, ...o } = q;
    console.log(`${tag} ${k} tohum ${s}`, JSON.stringify(o)); if (process.env.AYRINTI) console.log(JSON.stringify(ornekler, null, 1));
  }
} finally { await p.close(); }
