// Karo kurma süresinin işlev kırılımı (işlemci profili).  node scripts/test/karo-profil.mjs <adres> [durak]
import { open } from './tarayici.mjs';
const [, , url, stops = '25'] = process.argv, p = await open(url);
try {
  await p.eval(`await __yt.boot(); __yt.freezePerf(); __yt.pauseLoop(true); window.__kur = async (x, z) => { const w = __yt.world; let b = 0; while (!(w.isReadyAt(x, z) && !w.isPending())) { const a = performance.now(); w.updateTiles(x, z, 8); b += performance.now() - a; await new Promise((r) => setTimeout(r, 0)); } for (let i = 0; i < 60; i++) w.updateTiles(x, z, 4); return b; }; return 1`);
  const N = +stops, run = async () => { let s = 0; for (let i = 0; i < N; i++) { const t = i / (N - 1); s += await p.eval(`__kur(${Math.round(-14000 + 20000 * t)}, ${Math.round(-6000 + 4500 * Math.sin(t * 9))})`); } return s; };
  const a = await run(); await p.send('Profiler.enable'); await p.send('Profiler.setSamplingInterval', { interval: 200 }); await p.send('Profiler.start');
  const b = await run(), { profile } = await p.send('Profiler.stop');
  const byId = new Map(profile.nodes.map((n) => [n.id, n])), self = new Map(), tot = new Map(), dt = profile.timeDeltas, parent = new Map();
  for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const nm = (n) => `${n.callFrame.functionName || '(adsız)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`;
  profile.samples.forEach((id, i) => { const ms = dt[i] / 1000, n = byId.get(id); self.set(nm(n), (self.get(nm(n)) || 0) + ms); const seen = new Set(); for (let q = id; q; q = parent.get(q)) { const k = nm(byId.get(q)); if (!seen.has(k)) { seen.add(k); tot.set(k, (tot.get(k) || 0) + ms); } } });
  const top = (m, k) => [...m].sort((x, y) => y[1] - x[1]).slice(0, k).map(([q, v]) => `${v.toFixed(0).padStart(7)} ms  ${q}`).join('\n');
  console.log(`tur 1: ${a.toFixed(0)} ms, tur 2 (profilli): ${b.toFixed(0)} ms\n— kendi süresi\n${top(self, 28)}\n— toplam (çağırdıklarıyla)\n${top(tot, 45)}`);
} finally { await p.close(); }
