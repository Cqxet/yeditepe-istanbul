// Bütün harita için yol ağı v2: karoları bloklara böler, build-net.mjs'i paralel çalıştırır, sonunda index.json yazar.
//   node scripts/build-net-all.mjs [--jobs 5] [--block 14]      (env OUT: hedef klasör, varsayılan public/tiles/net)
// Her blok çevresindeki 2 karoyu (1 km) da hesaplar: en uzun komşu etkisi (bağlantı yürüyüşü) 420 m, sonuç blok seçiminden bağımsız.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { listTiles } from './net/osm.mjs';

const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? Number(argv[i + 1]) : d; };
const jobs = opt('jobs', 5), B = opt('block', 14), OUT = process.env.OUT || 'public/tiles/net', t0 = Date.now();
const blocks = new Map();
for (const k of listTiles('public/tiles')) { const [x, z] = k.split('_').map(Number), b = `${Math.floor(x / B)}_${Math.floor(z / B)}`; blocks.set(b, (blocks.get(b) || 0) + 1); }
const queue = [...blocks].sort((a, b) => b[1] - a[1]).map(([b]) => b.split('_').map(Number)), total = {}, bad = [];
fs.mkdirSync(OUT, { recursive: true });
let done = 0, peak = 0;
const run = ([x, z]) => new Promise((res) => {
  const a = `${x * B},${x * B + B - 1},${z * B},${z * B + B - 1}`, p = spawn(process.execPath, ['--max-old-space-size=7000', 'scripts/build-net.mjs', '--range', a, '--pad', '2', '--no-index', '--json'], { env: { ...process.env, OUT } });
  let out = '', err = '';
  p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err += d));
  p.on('close', (code) => {
    const m = out.match(/^JSON (.*)$/m);
    if (code || !m) bad.push([a, code, err.slice(-400)]); else { const s = JSON.parse(m[1]); for (const k in s) if (k === 'rssMB') peak = Math.max(peak, s[k]); else total[k] = (total[k] || 0) + s[k]; }
    console.log(`[${((Date.now() - t0) / 60000).toFixed(1)} dk] ${++done}/${blocks.size} ${a}${code ? ' HATA' : ''}`);
    res();
  });
});
await Promise.all(Array.from({ length: jobs }, async () => { while (queue.length) await run(queue.shift()); }));
const tiles = fs.readdirSync(OUT).filter((f) => /^-?\d+_-?\d+\.json$/.test(f)).map((f) => f.slice(0, -5)).sort();
if (bad.length) { console.error('Başarısız bloklar:', bad); process.exit(1); }
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ v: 2, tiles }));
console.log(`${tiles.length} karo, ${((Date.now() - t0) / 60000).toFixed(1)} dk, blok başına en çok ${peak} MB`);
console.log('Not: sayılar blok paylarını da içerir (kenarlar iki kez sayılır).', total);
