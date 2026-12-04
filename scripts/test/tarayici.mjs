// Test sürücüsü: başsız Chrome/Edge'i DevTools protokolüyle sürer (paket gerekmez, Node 22+).
// Gizli sekme kısıtı yoktur; çöp toplamayı zorlar, yığın ve GPU kaynak sayılarını okur.
//   import { open } from './tarayici.mjs';  const p = await open('http://localhost:5181/?autostart');  await p.eval('1+1');
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EXE = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((f) => f && fs.existsSync(f));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function open(url, { w = 1920, h = 1080, args = [], log = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-test-'));
  const proc = spawn(EXE, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, `--window-size=${w},${h}`, '--no-first-run', '--no-default-browser-check', '--mute-audio',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--force_high_performance_gpu',
    '--enable-precise-memory-info', '--js-flags=--expose-gc', ...args, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  let err = ''; proc.stderr.on('data', (d) => (err += d));
  let port = 0;
  for (let i = 0; i < 100 && !port; i++) { await sleep(100); port = +(err.match(/ws:\/\/127\.0\.0\.1:(\d+)/) || [])[1] || 0; }
  if (!port) { proc.kill(); throw new Error('tarayıcı açılmadı: ' + err.slice(-400)); }
  const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((q) => q.type === 'page');
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0, dead = null; const wait = new Map(), P = { errors: [], logs: [], pid: proc.pid };
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) { const q = wait.get(d.id); wait.delete(d.id); if (q) d.error ? q[1](new Error(d.error.message)) : q[0](d.result); return; }
    if (d.method === 'Runtime.exceptionThrown') { const e = d.params.exceptionDetails, s = (e.exception?.description || e.text).slice(0, 400); P.errors.push(s); if (log) console.error('SAYFA HATASI', s); }
    if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type)) P.logs.push(d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300));
    if (d.method === 'Inspector.targetCrashed') { dead = new Error('SAYFA ÇÖKTÜ'); for (const q of wait.values()) q[1](dead); wait.clear(); }
  };
  ws.onclose = () => { dead ||= new Error('bağlantı kapandı'); for (const q of wait.values()) q[1](dead); wait.clear(); };
  const send = (method, params = {}) => dead ? Promise.reject(dead) : new Promise((r, j) => { wait.set(++id, [r, j]); ws.send(JSON.stringify({ id, method, params })); });
  await send('Runtime.enable'); await send('Page.enable'); await send('Inspector.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  Object.assign(P, {
    send, sleep,
    async eval(code) { const r = await send('Runtime.evaluate', { expression: `(async()=>{${/\breturn\b/.test(code) ? code : 'return (' + code + ')'}})()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; },
    async goto(u) { await send('Page.navigate', { url: u }); for (let i = 0; i < 600; i++) { await sleep(200); if (await P.eval('!!(window.__yt && __yt.boot)').catch(() => false)) return; } throw new Error('oyun açılmadı: ' + u); },
    async gc() { await send('HeapProfiler.collectGarbage'); await send('HeapProfiler.collectGarbage'); },
    async heap() { const r = await send('Runtime.getHeapUsage'); return { js: r.usedSize / 1048576, buf: (r.backingStorageSize || 0) / 1048576, gomme: (r.embedderHeapUsedSize || 0) / 1048576 }; },
    async shot(file) { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(r.data, 'base64')); },
    async key(type, code, key = code) { await send('Input.dispatchKeyEvent', { type, code, key, windowsVirtualKeyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0 }); },
    async close() { try { await send('Browser.close'); } catch {} await sleep(800); proc.kill(); for (let i = 0; i < 10; i++) { try { fs.rmSync(dir, { recursive: true, force: true }); break; } catch { await sleep(500); } } },
  });
  if (url) await P.goto(url);
  return P;
}
