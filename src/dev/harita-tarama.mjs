// Şehir geneli statik harita taraması (ham karo verisi üzerinde, oyunu açmadan).
//   node src/dev/harita-tarama.mjs [etiket]   → .shots/maptest/tarama-<etiket>.json + özet
//
// Ham veri: oyunun açılışta yaptığı düzeltmeler (rampa alçaltma, tabliye, arazi uyumu) burada YOK.
// Bu yüzden yalnız oyunun düzeltmediği / düzeltemeyeceği şeyler ölçülür:
//   1. Karo dikişi: komşu karoların ortak kenarında arazi kotu farkı (oyun kenar köşelerine dokunmaz).
//   2. Harita kenarı: kapsama içinde eksik karo (delik) ve eksik karoya / harita dışına açılan taşıt yolu.
//   3. Bina–yol çakışması: bina ayak izi taşıt yolu ekseni, şerit kenarı ya da kaldırım bandıyla kesişiyor mu.
//      Semt bazında (config.js NEIGHBORHOODS, en yakın semt merkezi).
//   5. Yol ağı: sınıf/genişlik dağılımı, ani genişlik (şerit) değişimi, kavşak kollarında kot farkı, katılım/ayrılma.
//   4. Bina–tüp çakışması: tüpün (ramps.json) üstündeki binanın temel eteği (taban − 5 m, world.js
//      buildBuildings) tüp tavanının altına iniyor mu → tüpün içinden bina görünür.
import fs from 'fs';
import path from 'path';
import { NEIGHBORHOODS } from '../config.js';

const DIR = 'public/tiles', TILE = 500, N = 49, CELL = TILE / (N - 1);
const SIDEWALK_W = 1.8, SKIRT = 5, Hc = 5.4, WALK = 1.2; // world.js ile aynı
const tag = process.argv[2] || 'son';
const idx = JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8'));
const have = new Set(idx.tiles);
const [x0r, x1r, z0r, z1r] = idx.range;

const decodeH = (s) => { const b = Buffer.from(s, 'base64'); const a = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); return Float32Array.from(a, (v) => v / 20); };
const inPoly = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };
const nearestNB = (x, z) => { let best = null, bd = 1e18; for (const n of NEIGHBORHOODS) { const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; best = n.name; } } return best; };
const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;

const cache = new Map();
function tile(key) {
  if (cache.has(key)) return cache.get(key);
  const f = path.join(DIR, `${key}.json`);
  const d = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
  if (d) { d.H = decodeH(d.h); d.ox = d.tx * TILE; d.oz = d.tz * TILE; }
  if (cache.size > 60) cache.delete(cache.keys().next().value);
  cache.set(key, d);
  return d;
}

const out = { etiket: tag, karo: idx.tiles.length };

// ---------- 1. Karo dikişi ----------
{
  let pairs = 0, bad = 0, max = 0, ptsBad = 0;
  const hist = { '0,05-0,5': 0, '0,5-2': 0, '2+': 0 }, ex = [];
  for (const key of idx.tiles) {
    const [tx, tz] = key.split('_').map(Number), a = tile(key);
    for (const [di, dj] of [[1, 0], [0, 1]]) {
      const nk = `${tx + di}_${tz + dj}`;
      if (!have.has(nk)) continue;
      const b = tile(nk);
      pairs++;
      let m = 0, at = 0;
      for (let k = 0; k < N; k++) {
        const ha = di ? a.H[k * N + N - 1] : a.H[(N - 1) * N + k], hb = di ? b.H[k * N] : b.H[k];
        const d = Math.abs(ha - hb);
        if (d > 0.05) ptsBad++;
        if (d > m) { m = d; at = k; }
      }
      if (m > 0.05) { bad++; hist[m < 0.5 ? '0,05-0,5' : m < 2 ? '0,5-2' : '2+']++; if (ex.length < 10 || m > ex[ex.length - 1][2]) { ex.push([key, nk, r2(m), di ? [r1(a.ox + TILE), r1(a.oz + at * CELL)] : [r1(a.ox + at * CELL), r1(a.oz + TILE)]]); ex.sort((p, q) => q[2] - p[2]); ex.length = Math.min(ex.length, 10); } }
      max = Math.max(max, m);
    }
  }
  out.dikis = { komsuCifti: pairs, farkliCift: bad, farkliNokta: ptsBad, enBuyuk: r2(max), dagilim: hist, enKotuOrnekler: ex };
  console.log('dikiş', out.dikis.komsuCifti, 'çift,', bad, 'farklı, en büyük', r2(max), 'm');
}

// ---------- 2. Harita kenarı ----------
{
  const holes = [];
  for (let tx = x0r; tx <= x1r; tx++) for (let tz = z0r; tz <= z1r; tz++) {
    const k = `${tx}_${tz}`;
    if (have.has(k)) continue;
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => have.has(`${tx + a}_${tz + b}`)).length;
    if (nb >= 3) holes.push(k);
  }
  let open = 0, toHole = 0;
  const ex = [], holeSet = new Set(holes), holeEx = [];
  for (const key of idx.tiles) {
    const d = tile(key), [tx, tz] = key.split('_').map(Number);
    for (const r of d.r || []) {
      if (r.k > 3) continue;
      const n = r.p.length / 3;
      for (const i of [0, n - 1]) {
        const lx = r.p[i * 3] / 10, lz = r.p[i * 3 + 2] / 10;
        let nk = null;
        if (lx < 0.6) nk = `${tx - 1}_${tz}`; else if (lx > TILE - 0.6) nk = `${tx + 1}_${tz}`; else if (lz < 0.6) nk = `${tx}_${tz - 1}`; else if (lz > TILE - 0.6) nk = `${tx}_${tz + 1}`;
        if (nk && !have.has(nk)) {
          if (holeSet.has(nk)) { toHole++; if (holeEx.length < 12) holeEx.push([r1(d.ox + lx), r1(d.oz + lz), r.k, r.n || '', nk]); }
          else { open++; if (ex.length < 12) ex.push([r1(d.ox + lx), r1(d.oz + lz), r.k, r.n || '']); }
        }
      }
    }
  }
  out.kenar = { kapsamaIciDelik: holes.length, delikOrnek: holes.slice(0, 20), deligeAcilanYolUcu: toHole, deligeOrnek: holeEx, disSinirdaBitenYolUcu: open, yolOrnek: ex };
  console.log('kenar: delik', holes.length, ', deliğe açılan yol ucu', toHole, ', dış sınırda biten yol ucu', open);
}

// ---------- 3. Bina–yol çakışması ----------
{
  const nb = {}, seen = new Set();
  let eksen = 0, kenar = 0, kaldirim = 0, gecitAday = 0, binaSay = 0;
  const ex = [];
  const bump = (name, k) => { const e = (nb[name] ||= { bina: 0, eksen: 0, kenar: 0, kaldirim: 0, gecitAday: 0 }); e[k]++; };
  for (const key of idx.tiles) {
    const d = tile(key);
    const B = (d.b || []).map((b, bi) => {
      const p = new Float32Array(b.p.length);
      for (let i = 0; i < p.length; i += 2) { p[i] = b.p[i] / 10; p[i + 1] = b.p[i + 1] / 10; }
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, mx = 0, mz = 0;
      for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); mx += p[i]; mz += p[i + 1]; }
      return { p, x0, x1, z0, z1, id: `${key}:${bi}`, mx: d.ox + (mx * 2) / p.length, mz: d.oz + (mz * 2) / p.length, hit: 0 };
    });
    binaSay += B.length;
    for (const b of B) bump(nearestNB(b.mx, b.mz), 'bina');
    const G = 25, grid = new Map();
    for (const b of B) for (let i = Math.floor(b.x0 / G); i <= Math.floor(b.x1 / G); i++) for (let j = Math.floor(b.z0 / G); j <= Math.floor(b.z1 / G); j++) { const k = i * 1000 + j; (grid.get(k) || grid.set(k, []).get(k)).push(b); }
    const at = (x, z) => { for (const b of grid.get(Math.floor(x / G) * 1000 + Math.floor(z / G)) || []) if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && inPoly(x, z, b.p)) return b; return null; };
    for (const r of d.r || []) {
      if (r.k > 3 || r.br) continue;
      const n = r.p.length / 3, hw = r.w / 2;
      for (let i = 0; i < n - 1; i++) {
        const ax = r.p[i * 3] / 10, az = r.p[i * 3 + 2] / 10, bx = r.p[i * 3 + 3] / 10, bz = r.p[i * 3 + 5] / 10;
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.05) continue;
        const lx = (bz - az) / len, lz = -(bx - ax) / len, fl = parseInt((r.f || '')[i], 16) || 0;
        const sw = r.k >= 1 && r.k <= 2;
        const steps = Math.max(1, Math.ceil(len / 2));
        for (let q = 0; q <= steps; q++) {
          const t = q / steps, cx = ax + (bx - ax) * t, cz = az + (bz - az) * t;
          const tests = [['eksen', 0], ['kenar', hw * 0.9], ['kenar', -hw * 0.9]];
          if (sw && fl & 1) tests.push(['kaldirim', hw + SIDEWALK_W * 0.5]);
          if (sw && fl & 2) tests.push(['kaldirim', -(hw + SIDEWALK_W * 0.5)]);
          for (const [kind, o] of tests) {
            const b = at(cx + lx * o, cz + lz * o);
            if (!b) continue;
            const rank = { kaldirim: 1, kenar: 2, eksen: 3 }[kind];
            if (rank > b.hit) { b.hit = rank; b.gecit = r.k <= 2 && r.w >= 4; b.rk = r.k; b.rn = r.n || ''; b.at = [r1(d.ox + cx), r1(d.oz + cz)]; }
          }
        }
      }
    }
    for (const b of B) {
      if (!b.hit || seen.has(b.id)) continue;
      seen.add(b.id);
      const kind = b.hit === 3 ? 'eksen' : b.hit === 2 ? 'kenar' : 'kaldirim', name = nearestNB(b.mx, b.mz);
      if (kind === 'eksen' && b.gecit) { gecitAday++; bump(name, 'gecitAday'); continue; }
      if (kind === 'eksen') eksen++; else if (kind === 'kenar') kenar++; else kaldirim++;
      bump(name, kind);
      if (kind === 'eksen' && ex.length < 15) ex.push([...b.at, b.rk, b.rn]);
    }
  }
  const sem = Object.entries(nb).map(([ad, e]) => ({ semt: ad, ...e, oran: e.bina ? r2(((e.eksen + e.kenar) / e.bina) * 100) : 0 })).sort((a, b) => (b.eksen + b.kenar) - (a.eksen + a.kenar));
  out.binaYol = { bina: binaSay, eksendeBina: eksen, seritKenarindaBina: kenar, kaldirimdaBina: kaldirim, binaAltiGecitAdayi: gecitAday, eksenOrnek: ex, semtler: sem };
  console.log('bina–yol: eksende', eksen, ', şerit kenarında', kenar, ', kaldırımda', kaldirim, ', geçit adayı', gecitAday, '/', binaSay, 'bina');
}

// ---------- 4. Bina–tüp çakışması ----------
{
  const rj = JSON.parse(fs.readFileSync(path.join(DIR, 'ramps.json'), 'utf8'));
  const rows = [];
  let total = 0, inside = 0;
  for (let ti = 0; ti < (rj.tubes || []).length; ti++) {
    const t = rj.tubes[ti], n = t.sp.length / 2;
    const SP = []; for (let i = 0; i < n; i++) SP.push([t.sp[i * 2] / 10, t.sp[i * 2 + 1] / 10]);
    // her eksen noktasında: yarı genişlik ve tavan (en yüksek yol + açıklık)
    const W = new Float32Array(n), C = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let w = 0, c = -1e9;
      for (const r of t.roads) { const j = r.rev ? n - 1 - i : i, x = r.p[j * 3] / 10, y = r.p[j * 3 + 1] / 10, z = r.p[j * 3 + 2] / 10; w = Math.max(w, Math.hypot(x - SP[i][0], z - SP[i][1]) + r.hw + WALK); c = Math.max(c, y + Hc); }
      W[i] = w; C[i] = c;
    }
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of SP) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const hits = new Map();
    for (let tx = Math.floor((x0 - 30) / TILE); tx <= Math.floor((x1 + 30) / TILE); tx++) for (let tz = Math.floor((z0 - 30) / TILE); tz <= Math.floor((z1 + 30) / TILE); tz++) {
      const d = tile(`${tx}_${tz}`);
      if (!d) continue;
      for (let bi = 0; bi < (d.b || []).length; bi++) {
        const b = d.b[bi], p = b.p.map((v, i) => (i & 1 ? d.oz : d.ox) + v / 10);
        let bx0 = 1e9, bx1 = -1e9, bz0 = 1e9, bz1 = -1e9;
        for (let i = 0; i < p.length; i += 2) { bx0 = Math.min(bx0, p[i]); bx1 = Math.max(bx1, p[i]); bz0 = Math.min(bz0, p[i + 1]); bz1 = Math.max(bz1, p[i + 1]); }
        if (bx1 < x0 - 30 || bx0 > x1 + 30 || bz1 < z0 - 30 || bz0 > z1 + 30) continue;
        const base = b.y / 10, skirt = base - SKIRT;
        for (let i = 0; i < n; i++) {
          const [sx, sz] = SP[i], a = Math.max(0, i - 1), c = Math.min(n - 1, i + 1), dx = SP[c][0] - SP[a][0], dz = SP[c][1] - SP[a][1], l = Math.hypot(dx, dz) || 1, nx = dz / l, nz = -dx / l;
          for (let o = -W[i]; o <= W[i]; o += 1.5) {
            const x = sx + nx * o, z = sz + nz * o;
            if (x < bx0 || x > bx1 || z < bz0 || z > bz1 || !inPoly(x, z, p)) continue;
            if (skirt < C[i]) {
              const k = `${tx}_${tz}:${bi}`, prev = hits.get(k);
              const depth = C[i] - skirt;
              if (!prev || depth > prev.derinlik) hits.set(k, { derinlik: r2(depth), tabanTavanAltinda: base < C[i], yer: [r1(x), r1(z)] });
            }
          }
        }
      }
    }
    if (hits.size) {
      total += hits.size;
      const list = [...hits.values()];
      inside += list.filter((h) => h.tabanTavanAltinda).length;
      rows.push({ tup: ti, bina: hits.size, tabanTavanAltinda: list.filter((h) => h.tabanTavanAltinda).length, enDerin: Math.max(...list.map((h) => h.derinlik)), yer: list[0].yer });
    }
  }
  rows.sort((a, b) => b.bina - a.bina);
  out.binaTup = { tup: (rj.tubes || []).length, cakisanTup: rows.length, cakisanBina: total, tabaniTavanAltindaBina: inside, tupler: rows };
  console.log('bina–tüp:', rows.length, 'tüpte', total, 'bina (tabanı tavanın altında:', inside, ')');
}


// ---------- 5. Yol ağı (veri modelinin sınırları) ----------
// Uç noktalar dünya koordinatında (0,1 m) eşlenir: karo sınırında bölünen yollar da birleşir.
{
  const KN = ['otoyol', 'ana cadde', 'sokak', 'servis'];
  const byK = KN.map(() => ({ yol: 0, km: 0, w: [] }));
  const ends = new Map();
  for (const key of idx.tiles) {
    const d = tile(key);
    for (const r of d.r || []) {
      if (r.k > 3) continue;
      const n = r.p.length / 3;
      let len = 0;
      for (let i = 1; i < n; i++) len += Math.hypot(r.p[i * 3] - r.p[i * 3 - 3], r.p[i * 3 + 2] - r.p[i * 3 - 1]) / 10;
      const e = byK[r.k]; e.yol++; e.km += len / 1000; if (e.w.length < 200000) e.w.push(r.w);
      for (const [i, j] of [[0, 1], [n - 1, n - 2]]) {
        const x = d.ox + r.p[i * 3] / 10, y = r.p[i * 3 + 1] / 10, z = d.oz + r.p[i * 3 + 2] / 10;
        const dx = r.p[j * 3] / 10 - r.p[i * 3] / 10, dz = r.p[j * 3 + 2] / 10 - r.p[i * 3 + 2] / 10, l = Math.hypot(dx, dz) || 1;
        const k = `${Math.round(x * 10)}_${Math.round(z * 10)}`;
        (ends.get(k) || ends.set(k, []).get(k)).push({ x, y, z, w: r.w, k: r.k, ow: r.ow || 0, br: r.br || 0, tn: 0, dx: dx / l, dz: dz / l, start: i === 0, n: r.n || '' });
      }
    }
  }
  const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) * q)]; };
  const sinif = byK.map((e, k) => ({ sinif: KN[k], yol: e.yol, km: Math.round(e.km), genislikP10: pct(e.w, 0.1), genislikP50: pct(e.w, 0.5), genislikP90: pct(e.w, 0.9) }));
  const lanes = (w, ow) => ow ? Math.max(1, Math.floor((w + 0.2) / 3.4)) : Math.max(1, Math.floor((w + 0.4) / 6.8)); // entities.js laneCount (park/sol kırpma hariç)
  let devam = 0, genislikSicramasi = 0, seritDegisimi = 0, kavsak = 0, kavsakKot = 0, katilim = 0, katmanKavsak = 0;
  const exG = [], exK = [], exJ = [];
  for (const list of ends.values()) {
    // aynı noktada birden çok parça: karo sınırında bölünmüş aynı yol iki uç verir (biri biter, biri başlar)
    if (list.length === 2) {
      const [a, b] = list;
      if (a.start === b.start) continue; // iki başlangıç/iki bitiş: yön değişimi, sayma
      devam++;
      if (Math.abs(a.w - b.w) >= 2.5) { genislikSicramasi++; if (exG.length < 10) exG.push([r1(a.x), r1(a.z), a.w, b.w, a.n || b.n]); }
      if (a.k <= 1 && lanes(a.w, a.ow) !== lanes(b.w, b.ow)) seritDegisimi++;
      continue;
    }
    if (list.length >= 3) {
      kavsak++;
      const ys = list.map((e) => e.y), spread = Math.max(...ys) - Math.min(...ys);
      if (spread > 0.5) { kavsakKot++; if (exK.length < 10) exK.push([r1(list[0].x), r1(list[0].z), r2(spread)]); }
      if (list.some((e) => e.br) && list.some((e) => !e.br)) katmanKavsak++;
      // katılım/ayrılma: üç kol, hepsi otoyol/ana cadde, en az biri tek yön, iki kol arasında küçük açı
      if (list.length === 3 && list.every((e) => e.k <= 1) && list.some((e) => e.ow)) {
        const dirs = list.map((e) => [e.start ? e.dx : -e.dx, e.start ? e.dz : -e.dz]);
        let small = false;
        for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) { const c = dirs[i][0] * dirs[j][0] + dirs[i][1] * dirs[j][1]; if (c < -0.87) small = true; }
        if (small) { katilim++; if (exJ.length < 10) exJ.push([r1(list[0].x), r1(list[0].z), list.map((e) => e.w).join('/')]); }
      }
    }
  }
  out.yolAgi = { sinif, karoVeyaParcaDevami: devam, aniGenislikDegisimi: genislikSicramasi, genislikOrnek: exG, seritSayisiDegisenDevam: seritDegisimi, kavsakDugumu: kavsak, kavsakKolKotFarki05: kavsakKot, kotOrnek: exK, kopruVeZeminAyniDugumde: katmanKavsak, katilimAyrilmaAdayi: katilim, katilimOrnek: exJ };
  console.log('yol ağı: kavşak', kavsak, ', kollarda >0,5 m kot farkı', kavsakKot, ', ani genişlik değişimi', genislikSicramasi, ', katılım/ayrılma adayı', katilim);
}

fs.mkdirSync('.shots/maptest', { recursive: true });
fs.writeFileSync(`.shots/maptest/tarama-${tag}.json`, JSON.stringify(out, null, 1));
console.log(`→ .shots/maptest/tarama-${tag}.json`);
