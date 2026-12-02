import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';

// Yalnızca geliştirme sunucusu: test karelerini .shots/<etiket>/<ad>.png olarak diske yazar (bkz. src/dev/shots.js)
const shotSaver = {
  name: 'yt-shot-saver',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/__shots/save', (req, res) => {
      if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
      const q = new URL(req.url, 'http://x').searchParams;
      const safe = (s) => /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(s || '') ? s : null;
      const tag = safe(q.get('tag')), name = safe(q.get('name')), ext = q.get('ext') === 'json' ? 'json' : 'png';
      if (!tag || !name) { res.statusCode = 400; res.end('geçersiz ad'); return; }
      const dir = path.resolve('.shots', tag);
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, `${name}.${ext}`), Buffer.concat(chunks));
        res.end('ok');
      });
    });
  },
};

export default defineConfig({ plugins: [shotSaver] });
