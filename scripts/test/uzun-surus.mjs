// Uzun sürüş testi: oyun döngüsü gerçek zamanda çalışırken kamera şehir boyunca sabit hızla gider (trafik, yayalar, ışıklar açık).
//   node scripts/test/uzun-surus.mjs <adres> <etiket> [dakika=20] [hız m/s=30]      → .shots/bellek/uzun-<etiket>.json
// Aynı güzergâh gidiş-dönüş tekrarlanır: aynı yerde artan bellek sızıntı demektir. Bütün işlemlerin toplam belleği de (GPU işlemi dahil) okunur.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { open } from './tarayici.mjs';
const [, , url, tag, dk = '20', hiz = '30'] = process.argv;
const p = await open(url), rows = [];
const r1 = (v) => Math.round(v * 10) / 10;
const proc = () => { // MB: oyun sekmesi + GPU işlemi + diğerleri
  try {
    const ps = `$p=Get-CimInstance Win32_Process -Filter "ProcessId=${p.pid} or ParentProcessId=${p.pid}"; $p | ForEach-Object { $t='ana'; if($_.CommandLine -match '--type=([a-z-]+)'){$t=$matches[1]}; "$t $([math]::Round($_.PrivatePageCount/1MB))" }`;
    const o = {}; for (const l of execFileSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }).trim().split(/\r?\n/)) { const [t, m] = l.split(' '); o[t] = (o[t] || 0) + +m; }
    return { sekme: o.renderer || 0, gpu: o['gpu-process'] || 0, toplam: Object.values(o).reduce((a, b) => a + b, 0) };
  } catch { return null; }
};
try {
  await p.eval(`await __yt.boot(); __yt.freezePerf(); __yt.pauseLoop(true);
    const N = 400, pts = []; for (let i = 0; i <= N; i++) { const t = i / N; pts.push([-14000 + 20000 * t, -6000 + 4500 * Math.sin(t * 9)]); }
    const len = [0]; for (let i = 1; i <= N; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const L = len[N], at = (s) => { s = ((s % (2 * L)) + 2 * L) % (2 * L); const back = s > L; if (back) s = 2 * L - s; let i = 1; while (i < N && len[i] < s) i++; const t = (s - len[i - 1]) / (len[i] - len[i - 1]), a = pts[i - 1], b = pts[i], d = back ? -1 : 1; return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, yaw: Math.atan2(-(b[0] - a[0]) * d, -(b[1] - a[1]) * d) }; };
    const W = __yt.world, S = window.__uz = { on: true, L, s: 0, fr: [], cpu: [], bek: 0 }; let last = 0;
    const step = (now) => { if (!S.on) return; const dt = last ? (now - last) / 1000 : 1 / 60; if (last) S.fr.push(now - last); last = now;
      S.s += Math.min(dt, 0.1) * ${+hiz}; const q = at(S.s), y = (W.terrainHeightAt(q.x, q.z) ?? 0) + 2.5; __yt.fly(q.x, y, q.z, q.yaw, -0.08);
      const c = performance.now(); __yt.frame(now); S.cpu.push(performance.now() - c); if (!W.isReadyAt(q.x, q.z)) S.bek++; requestAnimationFrame(step); };
    requestAnimationFrame(step); return 1`);
  const t0 = Date.now();
  for (let i = 1; (Date.now() - t0) / 60000 < +dk; i++) {
    while (Date.now() - t0 < i * 30000) await p.sleep(200);
    const h0 = await p.heap();
    const s = await p.eval(`const S = __uz, q = (a, t) => a.length ? +a[Math.min(a.length - 1, Math.floor(a.length * t))].toFixed(1) : 0, f = S.fr.sort((a, b) => a - b), c = S.cpu.sort((a, b) => a - b), sum = f.reduce((a, b) => a + b, 0), i = __yt.renderer.info;
      const o = { km: +(S.s / 1000).toFixed(1), tur: Math.floor(S.s / (2 * S.L)) + 1, fps: +(f.length / sum * 1000).toFixed(1), kare50: q(f, .5), kare99: q(f, .99), enUzun: q(f, 1), uzun33: f.filter((v) => v > 33.5).length, uzun50: f.filter((v) => v > 50).length, kare: f.length, cpuOrt: +(c.reduce((a, b) => a + b, 0) / c.length).toFixed(2), cpu99: q(c, .99), hazirDegil: S.bek, karo: __yt.world.getLoadedTiles().size, geo: i.memory.geometries, tex: i.memory.textures, prog: i.programs.length };
      S.fr = []; S.cpu = []; S.bek = 0; return o`);
    const row = { sn: i * 30, ...s, js: r1(h0.js), buf: r1(h0.buf) };
    if (i % 2 === 0) { row.islem = proc(); await p.gc(); const h = await p.heap(); row.canliJs = r1(h.js); row.canliBuf = r1(h.buf); await p.eval('__uz.fr.length = 0; __uz.cpu.length = 0; return 1'); }
    rows.push(row); console.log(JSON.stringify(row));
  }
} catch (e) { console.error('HATA', e.message); rows.push({ hata: e.message }); }
const ok = rows.filter((r) => r.kare), fr = ok.reduce((a, r) => a + r.kare, 0), avg = (k) => r1(ok.reduce((a, r) => a + r[k] * r.kare, 0) / fr);
const out = { tag, url, dk: +dk, hiz: +hiz, fps: avg('fps'), cpuOrt: r1(ok.reduce((a, r) => a + r.cpuOrt * r.kare, 0) / fr * 10) / 10, uzun33: ok.reduce((a, r) => a + r.uzun33, 0), uzun50: ok.reduce((a, r) => a + r.uzun50, 0), enUzun: Math.max(...ok.map((r) => r.enUzun)), kare: fr,
  tepeMB: r1(Math.max(...ok.map((r) => r.js + r.buf))), canliMB: ok.filter((r) => r.canliJs).map((r) => Math.round(r.canliJs + r.canliBuf)), islemMB: ok.filter((r) => r.islem).map((r) => [r.islem.sekme, r.islem.gpu]), sayfaHatasi: p.errors, rows };
fs.mkdirSync('.shots/bellek', { recursive: true }); fs.writeFileSync(`.shots/bellek/uzun-${tag}.json`, JSON.stringify(out, null, 1));
const { rows: _, ...sum } = out; console.log(JSON.stringify(sum));
await p.close();
