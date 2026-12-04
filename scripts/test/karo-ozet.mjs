// Karo geometrisinin özeti (FNV-1a): iki sürümün aynı üçgenleri ürettiğini kanıtlar.  node scripts/test/karo-ozet.mjs <adres> <etiket> [karşılaştır]
// Yeni sürüm ?dizi=1 ile açılır (yoksa diziler yüklemeden sonra bırakılır).
import fs from 'node:fs';
import { open } from './tarayici.mjs';
const [, , url, tag, ref] = process.argv, p = await open(url), f = (t) => `.shots/ozet/${t}.json`;
const PTS = [[-50, -100], [-4716, -2920], [1900, -8100], [-13110, -5870], [7600, -5200], [-10100, -3600]];
try {
  await p.eval('await __yt.boot(); __yt.freezePerf(); __yt.pauseLoop(true); return 1');
  const O = {};
  for (const [x, z] of PTS) {
    Object.assign(O, await p.eval(`const w = __yt.world; while (!(w.isReadyAt(${x}, ${z}) && !w.isPending())) { w.updateTiles(${x}, ${z}, 8); await new Promise((r) => setTimeout(r, 0)); }
      const F = (h, a) => { const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 16777619); return h >>> 0; }, o = {};
      for (const [k, t] of w.getLoadedTiles()) { if (!t.done) continue; let n = 0; t.group.traverse((m) => { const g = m.geometry; if (!g) return; const A = {}; for (const q in g.attributes) A[q] = F(2166136261, g.attributes[q].array); if (g.index) A.ix = F(2166136261, Uint32Array.from(g.index.array)); if (m.isInstancedMesh) A.im = F(2166136261, m.instanceMatrix.array); o[k + '#' + n++] = [g.attributes.position?.count || 0, g.index?.count || 0, JSON.stringify(A)]; }); }
      return o`));
  }
  fs.mkdirSync('.shots/ozet', { recursive: true }); fs.writeFileSync(f(tag), JSON.stringify(O));
  console.log(tag, 'nesne', Object.keys(O).length);
  if (ref) {
    const R = JSON.parse(fs.readFileSync(f(ref))), bad = [];
    for (const k of new Set([...Object.keys(O), ...Object.keys(R)])) if (JSON.stringify(O[k]) !== JSON.stringify(R[k])) bad.push(k);
    console.log('farklı', bad.length); for (const k of bad.slice(0, 30)) { const a = O[k], b = R[k]; console.log(k, a?.slice(0, 2), b?.slice(0, 2), a && b ? Object.keys(JSON.parse(a[2])).filter((q) => JSON.parse(a[2])[q] !== JSON.parse(b[2])[q]).join() : ''); }
  }
} finally { await p.close(); }
