// Harita doğrulama testleri (Aşama 2). Yalnızca `npm run dev` ile yüklenir (main.js DEV bloğu).
//
// Sürüş testleri: oyuncu aracı gerçek fizikle (main.js stepCar) ve basit bir otomatik pilotla bir rotayı sürer.
// Ölçülenler: rotayı bitirdi mi, takıldı mı, rotadan çıktı mı, yol kotundan sapma (katman hatası), kısa sürede
// kot sıçraması (sarsıntı), en düşük hız. Rotanın beklenen kotu verinin kendisinden gelir (tüp yolu, rampa,
// köprü segmentleri), yani test "fizik yolu izliyor mu" ve "yol kendi içinde sürekli mi" sorularını ayırır.
//
//   await __yt.mapTest.tubes()              → 159 tüpün tüm yolları (ikizlerde iki yön)
//   await __yt.mapTest.branches()           → ağızda birleşen ikinci yol kolları
//   await __yt.mapTest.bridges()            → 3 asma köprü, iki yön
//   await __yt.mapTest.tunnels()            → ışınlanan uzun tüneller (rampadan gir, çıkışta devam et)
//   await __yt.mapTest.scan()               → bölge taraması (kopuk bağlantı, kot basamağı, yol üstü arazi,
//                                             karo dikişi, katman, yola taşan bina)
//   await __yt.mapTest.walls()              → tüp boşluğunun içinde çizilen bina duvarı
//   await __yt.mapTest.all('etiket')        → hepsi; sonuç .shots/maptest/<etiket>.json
// Uzun sürer: ilerleme __yt.mapTest.progress'te.

import { SHOTS } from './shots.js';
import { toXZ } from '../config.js';

const TILE = 500, N = 49, CELL = TILE / (N - 1); // world.js ile aynı
const Hc = 5.4; // tünel/tüp açıklık yüksekliği (world.js PT.Hc)
const yieldNow = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;

export function installMapTest(yt) {
  const { world, carState, keys } = yt;
  const T = { progress: '' };
  const save = (tag, body) => fetch(`/__shots/save?tag=maptest&name=${tag}&ext=json`, { method: 'POST', body: JSON.stringify(body, null, 1) });

  // ---------- rota yardımcıları ----------
  // pts: [[x, y, z], ...] → 2 m aralıklı, birikimli uzunluklu rota
  function route(pts) {
    const P = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      if (!P.length) { P.push([...a]); continue; }
      const b = P[P.length - 1], l = Math.hypot(a[0] - b[0], a[2] - b[2]);
      if (l < 0.3) continue;
      const k = Math.ceil(l / 2);
      for (let q = 1; q <= k; q++) { const t = q / k; P.push([b[0] + (a[0] - b[0]) * t, b[1] + (a[1] - b[1]) * t, b[2] + (a[2] - b[2]) * t]); }
    }
    const S = [0];
    for (let i = 1; i < P.length; i++) S.push(S[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][2] - P[i - 1][2]));
    return { P, S, L: S[S.length - 1] };
  }
  // rotada en yakın nokta (başlangıç ipucundan ileriye bakar): {i, lat, s, y}
  function nearest(R, x, z, hint) {
    let best = 1e18, bi = hint;
    const i0 = Math.max(0, hint - 10), i1 = Math.min(R.P.length - 2, hint + 60);
    for (let i = i0; i <= i1; i++) {
      const a = R.P[i], b = R.P[i + 1], dx = b[0] - a[0], dz = b[2] - a[2], l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / l2));
      const px = a[0] + dx * t, pz = a[2] + dz * t, d = (x - px) ** 2 + (z - pz) ** 2;
      if (d < best) { best = d; bi = i + t; }
    }
    const i = Math.min(R.P.length - 2, Math.floor(bi)), t = bi - i, a = R.P[i], b = R.P[i + 1];
    return { i, lat: Math.sqrt(best), s: R.S[i] + (R.S[i + 1] - R.S[i]) * t, y: a[1] + (b[1] - a[1]) * t };
  }
  function pointAt(R, s) {
    let i = 0;
    while (i < R.S.length - 2 && R.S[i + 1] < s) i++;
    const t = Math.max(0, Math.min(1, (s - R.S[i]) / (R.S[i + 1] - R.S[i] || 1))), a = R.P[i], b = R.P[i + 1];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
  // rotanın kendi içindeki en büyük kot basamağı (veri sürekliliği; 2 m aralıkta)
  function routeSteps(R) {
    let worst = 0, at = null;
    for (let i = 2; i < R.P.length; i++) {
      const g1 = (R.P[i][1] - R.P[i - 1][1]), g0 = (R.P[i - 1][1] - R.P[i - 2][1]), d = Math.abs(g1 - g0);
      if (d > worst) { worst = d; at = R.P[i]; }
    }
    return { veriEgimKirilmasi: r2(worst), kirilmaYeri: at && [r1(at[0]), r1(at[2])] };
  }

  async function ensureLoaded(x, z, timeout = 20000) {
    const t0 = performance.now();
    while (performance.now() - t0 < timeout) {
      if (world.isReadyAt(x, z) && !world.isPending()) return true;
      world.updateTiles(x, z, 40);
      await yieldNow();
    }
    return false;
  }

  // Işınlanma gerçek zamanla bekler (en çok 2,6 sn + karo yüklemesi, oyun tarafında üst sınır 12 sn). Adım sayısıyla beklemek
  // erken bırakıyordu: x/z çıkışta, kot hâlâ girişteyken ölçülüyor ve sahte "kot sıçraması" çıkıyordu (once koşusu).
  async function finishTunnel(dt) {
    const t0 = performance.now();
    while (yt.tunnel() && performance.now() - t0 < 20000) { yt.step(dt); await yieldNow(); }
  }

  // Yay takibi (pure pursuit): bakılan noktadan geçen yayın istediği direksiyon ile o anki direksiyonun farkı.
  // Tuşlar aç/kapa olduğundan direksiyon hedefin iki yanında küçük adımlarla tutulur; tam kırıp geri toplama salınımı olmaz.
  function steerTo(spec, c, look) {
    const wb = spec.wz[0] - spec.wz[1], av = Math.abs(c.speed), md = Math.min(0.62, (1.2 * spec.grip * 9.81 * wb) / Math.max(1, av * av) + 0.018);
    const ex = look[0] - c.x, ez = look[2] - c.z, D = Math.hypot(ex, ez) || 1, lat = ex * Math.cos(c.heading) - ez * Math.sin(c.heading);
    return Math.max(-1, Math.min(1, Math.atan((wb * 2 * lat) / (D * D)) / md)) - c.steer;
  }

  // ---------- sürüş ----------
  // opts: v hedef hız (m/sn), teleport: true ise uzun tünel (rotada bir yerde ışınlanma beklenir), exitR: ışınlanma sonrası rota
  async function drive(R, { v = 15, teleport = false, exitR = null, maxSecs = null, trace = false, bak = 0.7, takip = false } = {}) {
    const res = { rotaUzunlugu: Math.round(R.L) };
    const tr = trace ? [] : null;
    const p0 = R.P[0], p1 = R.P[Math.min(R.P.length - 1, 3)];
    // önceki koşudan kalan bekleyen ışınlanma yeni koşuyu bozmasın
    await finishTunnel(1 / 60);
    await ensureLoaded(p0[0], p0[2]);
    yt.setMode('car');
    // önceki koşunun ışınlanma beklemesi (4 sn, main.js tunnelCool) bu koşunun ağzını kapatmasın: araç dururken geçir
    Object.assign(carState, { x: p0[0], y: p0[1], z: p0[2], speed: 0, vy: 0, lat: 0, yaw: 0, steer: 0 });
    for (const k of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'Space']) keys[k] = false;
    if (teleport) for (let q = 0; q < 260; q++) yt.step(1 / 60);
    Object.assign(carState, { x: p0[0], y: p0[1] + 0.3, z: p0[2], heading: Math.atan2(p1[0] - p0[0], p1[2] - p0[2]), speed: v * 0.6, vy: 0, steer: 0, lat: 0, yaw: 0 });
    // araç rotanın kendi yolundan başlar. Rampa ucu çoğu yerde iki kolun üst üste bindiği çatalda: önceki yol bilinmeden
    // bırakılan araç üstteki kola oturup kenarından düşüyordu (oyunda oraya gövdeden, yolu izleyerek gelinir).
    let own = null, od = 1;
    for (const s of world.collectSegments(p0[0], p0[2], 40, (s) => s.k <= 4)) {
      const t = Math.max(0, Math.min(s.len, (p0[0] - s.ax) * s.dx + (p0[2] - s.az) * s.dz));
      const d = Math.hypot(p0[0] - s.ax - s.dx * t, p0[2] - s.az - s.dz * t) + Math.abs(s.ay + ((s.by - s.ay) * t) / s.len - p0[1]);
      if (d < od && Math.abs(s.dx * Math.sin(carState.heading) + s.dz * Math.cos(carState.heading)) > 0.9) { od = d; own = s; }
    }
    if (own) { carState.y = p0[1]; yt.setCarSeg(own); }
    res.kendiYolunda = !!own;
    for (const k of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'Space']) keys[k] = false;
    const dt = 1 / 60, limit = Math.round((maxSecs ?? R.L / (v * 0.5) + 20) / dt);
    let cur = R, hint = 0, slow = 0, minV = 1e9, worstLat = 0, worstErr = 0, errAt = null, layerT = 0;
    let teleported = false, prevX = carState.x, prevZ = carState.z;
    let gPrev = null, gJump = 0, gJumpAt = null, gJumps = 0, lag = 0, lagAt = null;
    let fail = null;
    for (let step = 0; step < limit; step++) {
      // ileride karo hazır değilse fiziği bekletip yükle (akış zamanlaması değil, geometri test ediliyor)
      const ahead = pointAt(cur, Math.min(cur.L, nearest(cur, carState.x, carState.z, hint).s + 60));
      if (!world.isReadyAt(ahead[0], ahead[2]) || !world.isReadyAt(carState.x, carState.z)) { await ensureLoaded(ahead[0], ahead[2]); await ensureLoaded(carState.x, carState.z); }
      if (step % 10 === 0) world.updateTiles(carState.x, carState.z, 2);
      const nr = nearest(cur, carState.x, carState.z, hint);
      hint = nr.i;
      // otomatik pilot: önden bakan nokta, açı farkına göre A/D; virajda yanal ivme ≤ 3,5 m/sn² olacak hıza iner
      const look = pointAt(cur, Math.min(cur.L + 10, nr.s + Math.max(takip ? 4.2 : 5, Math.abs(carState.speed) * bak)));
      let da = Math.atan2(look[0] - carState.x, look[2] - carState.z) - carState.heading;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      keys.KeyA = da > 0.02; keys.KeyD = da < -0.02;
      if (takip) { const u = steerTo(yt.carSpec(), carState, look); keys.KeyA = u > 0.06; keys.KeyD = u < -0.06; }
      let vt = v;
      for (const s0 of [0, 10, 20, 30]) {
        const a = pointAt(cur, nr.s + s0), b = pointAt(cur, nr.s + s0 + 6), c = pointAt(cur, nr.s + s0 + 12);
        let t = Math.atan2(c[0] - b[0], c[2] - b[2]) - Math.atan2(b[0] - a[0], b[2] - a[2]);
        t = Math.abs(Math.atan2(Math.sin(t), Math.cos(t)));
        if (t > 0.01) vt = Math.min(vt, Math.max(5, Math.sqrt(3.5 * (6 / t))));
      }
      if (takip) { // 45 m ileriye kadar her 3 m'de viraj hızı, oraya kadar 4 m/sn² frenle inilebilecek hız
        vt = v;
        for (let s = 0; s < 45; s += 3) { const a = pointAt(cur, nr.s + s - 3), b = pointAt(cur, nr.s + s), c = pointAt(cur, nr.s + s + 3); let t = Math.atan2(c[0] - b[0], c[2] - b[2]) - Math.atan2(b[0] - a[0], b[2] - a[2]); t = Math.abs(Math.atan2(Math.sin(t), Math.cos(t))); if (t > 0.01 && nr.s + s + 3 < cur.L) { const k = Math.max(4, Math.sqrt(3 * (3 / t))); vt = Math.min(vt, Math.sqrt(k * k + 8 * Math.max(0, s - 2))); } }
      }
      keys.KeyW = carState.speed < vt - 0.5; keys.KeyS = carState.speed > vt + (takip ? 0.6 : 1.5);
      yt.step(dt);
      if (yt.tunnel()) await finishTunnel(dt);
      const jumpD = Math.hypot(carState.x - prevX, carState.z - prevZ);
      prevX = carState.x; prevZ = carState.z;
      if (jumpD > 30) { // ışınlandı
        if (!teleport) { fail = 'beklenmeyen ışınlanma'; break; }
        teleported = true;
        if (exitR) { cur = exitR; hint = 0; }
        gPrev = null;
        continue;
      }
      if (step > 90) minV = Math.min(minV, carState.speed);
      if (nr.lat > worstLat) worstLat = nr.lat;
      // katman: araç rotanın (verinin) kotundan uzak mı
      const e = carState.y - nr.y;
      if (Math.abs(e) > Math.abs(worstErr)) { worstErr = e; errAt = [r1(carState.x), r1(carState.z)]; }
      layerT = Math.abs(e) > 1.5 ? layerT + dt : 0;
      // yol kotu sıçraması: aracın altındaki zemin (fiziğin gördüğü) bir adımda eğimin ötesinde değişiyor mu
      const g = world.groundAt(carState.x, carState.z, carState.y, yt.carSeg()); // fizikle aynı süreklilik tercihi
      if (g) {
        if (gPrev !== null && step > 20) {
          const d = Math.abs(g.y - gPrev) - Math.abs(carState.speed) * dt * 0.16; // %16 eğime kadar normal
          if (d > 0.15) gJumps++;
          if (d > gJump) { gJump = d; gJumpAt = [r1(carState.x), r1(carState.z), g.road ? 'yol' : 'arazi', Math.round(nr.s), Math.round(cur.L - nr.s)]; }
        }
        gPrev = g.y;
        // araç zeminden kopuyor mu (havada / gömülü), ilk yarım saniye hariç
        const l = carState.y - g.y;
        if (step > 30 && Math.abs(l) > Math.abs(lag)) { lag = l; lagAt = [r1(carState.x), r1(carState.z)]; }
      }
      if (tr && (step % 6 === 0 || Math.abs(e) > 0.8)) tr.push([step, Math.round(nr.s), r2(carState.x), r2(carState.y), r2(carState.z), r2(nr.y), g ? r2(g.y) : null, g ? (g.road ? 1 : 0) : -1, r1(carState.speed), teleported ? 1 : 0]);
      slow = carState.speed < 1.5 ? slow + dt : 0;
      if (slow > 2) { fail = 'takıldı'; break; }
      if (layerT > 0.4) { fail = e < 0 ? 'yolun altına düştü' : 'yolun üstünde kaldı (katman)'; break; }
      if (nr.lat > 6) { fail = 'rotadan çıktı'; break; }
      if (cur.L - nr.s < 4 && (!teleport || teleported || !exitR)) break;
      if (step === limit - 1) fail = 'süre doldu';
      if (step % 300 === 299) await yieldNow();
    }
    for (const k of ['KeyW', 'KeyS', 'KeyA', 'KeyD']) keys[k] = false;
    if (!fail && teleport && !teleported) fail = 'ışınlanmadı';
    const bad = gJump >= 0.3 ? 'yol kotu sıçraması' : Math.abs(lag) >= 0.3 ? 'araç zeminden koptu' : null;
    Object.assign(res, {
      ok: !fail && !bad, sonuc: fail || bad || 'temiz',
      enDusukHiz: r1(minV === 1e9 ? 0 : minV), rotaKotSapmasi: r2(worstErr), sapmaYeri: errAt,
      zeminSicramasi: r2(gJump), sicramaYeri: gJumpAt, sicramaAdim: gJumps, zeminKopmasi: r2(lag), kopmaYeri: lagAt, enBuyukYanal: r1(worstLat),
      bitis: [r1(carState.x), r1(carState.y), r1(carState.z)], isinlandi: teleported || undefined, iz: tr || undefined,
    });
    return res;
  }

  // traffic çarpışması testi bozmasın; oyun döngüsü dursun
  async function session(fn) {
    const tc = yt.traffic.collide, cp = yt.crash.player;
    yt.traffic.collide = () => null;
    yt.crash.player = () => null; // araç–araç çarpışması (carpisma.js) da kapalı
    yt.pauseLoop(true);
    try { return await fn(); } finally { yt.traffic.collide = tc; yt.crash.player = cp; yt.pauseLoop(false); }
  }

  const rampD = (r, s) => { const t = Math.max(0, Math.min(1, 1 - s / r.L)); return r.D * t * t * (3 - 2 * t); }; // world.js ile aynı
  const rampOf = (i) => world.ramps.find((r) => r.i === i);
  // rampa → rota noktaları (ağızdan dışarı), alçaltılmış kotla
  function rampPts(r) {
    const out = [];
    for (let k = 0; k < r.n; k++) {
      const x = r.P[k * 3], y = r.P[k * 3 + 1], z = r.P[k * 3 + 2];
      // aynı yolu paylaşan karşı rampa (iki ağız arası açık kesim): world.js rampAt ile aynı kural, toplam ≤ en büyük D
      let dep = rampD(r, r.S[k]), dmax = r.D;
      for (const o of world.ramps) {
        if (o === r) continue;
        let best = 0.75, so = -1;
        for (let q = 0; q < o.n - 1; q++) {
          const ax = o.P[q * 3], az = o.P[q * 3 + 2], dx = o.P[q * 3 + 3] - ax, dz = o.P[q * 3 + 5] - az, l2 = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
          const lat = Math.hypot(x - ax - dx * t, z - az - dz * t);
          if (lat < best && Math.abs(o.P[q * 3 + 1] + (o.P[q * 3 + 4] - o.P[q * 3 + 1]) * t - y) < 1) { best = lat; so = o.S[q] + t * Math.sqrt(l2); }
        }
        if (so >= 0) { dep += rampD(o, so); dmax = Math.max(dmax, o.D); }
      }
      out.push([x, y - Math.min(dmax, dep), z]);
    }
    return out;
  }

  // ---------- 1. Tüpler ----------
  // Rampası olmayan ağız: tüp yolunun ucundan dışarı, ona bağlanan gerçek karo yolunu izle (uç uca, aynı kot).
  // Bulunamazsa ağızdan 4 m'lik kısa bir uzatma (eskiden 30 m düz uzatma gövde kotundaydı ve arazinin içine
  // giriyordu: test yapaylığı, tüp 76 "yolun altına düştü").
  function followRoad(end, prev, len, strict = false) {
    const out = [];
    let [x, y, z] = end, dx = end[0] - prev[0], dz = end[2] - prev[2], acc = 0;
    { const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; }
    for (let it = 0; it < 40 && acc < len; it++) {
      let best = null, bd = 0.6;
      for (const s of world.collectSegments(x, z, 40, (s) => !s.tn)) {
        for (const [px, py, pz, qx, qy, qz] of [[s.ax, s.ay, s.az, s.bx, s.by, s.bz], [s.bx, s.by, s.bz, s.ax, s.ay, s.az]]) {
          const d = Math.hypot(px - x, pz - z);
          if (d >= bd || Math.abs(py - y) > 0.6) continue;
          const ux = qx - px, uz = qz - pz, ul = Math.hypot(ux, uz) || 1;
          if ((ux * dx + uz * dz) / ul < 0.5) continue;
          bd = d; best = [qx, qy, qz, ux / ul, uz / ul, ul];
        }
      }
      if (!best) break;
      [x, y, z, dx, dz] = best; acc += best[5];
      out.push([x, y, z]);
    }
    if (!out.length && !strict) out.push([end[0] + dx * 4, end[1], end[2] + dz * 4]);
    return out;
  }

  async function tubes({ v = 15, only = null, trace = false } = {}) {
    return session(async () => {
      const out = [];
      const list = world.tubes;
      for (let ti = 0; ti < list.length; ti++) {
        if (only && !only.includes(ti)) continue;
        const tb = list[ti];
        for (let ri = 0; ri < tb.roads.length; ri++) {
          const rd = tb.roads[ri], n = rd.P.length / 3;
          const body = [];
          for (let k = 0; k < n; k++) body.push([rd.P[k * 3], rd.P[k * 3 + 1], rd.P[k * 3 + 2]]);
          // giriş ağzı: yolun ilk noktasına yakın olan
          const pa = world.portals[rd.ti * 2], pb = world.portals[rd.ti * 2 + 1];
          const dA = Math.hypot(pa.x - body[0][0], pa.z - body[0][2]), dB = Math.hypot(pb.x - body[0][0], pb.z - body[0][2]);
          const ein = dA < dB ? rd.ti * 2 : rd.ti * 2 + 1, eout = ein ^ 1;
          const rin = rampOf(ein), rout = rampOf(eout);
          const pts = [];
          if (rin) pts.push(...rampPts(rin).reverse().slice(0, -1)); else { await ensureLoaded(body[0][0], body[0][2]); pts.push(...followRoad(body[0], body[1], 40).reverse()); }
          pts.push(...body);
          if (rout) pts.push(...rampPts(rout).slice(1)); else { const m = body.length; await ensureLoaded(body[m - 1][0], body[m - 1][2]); pts.push(...followRoad(body[m - 1], body[m - 2], 40)); }
          const R = route(pts);
          T.progress = `tüp ${ti + 1}/${list.length} yol ${ri + 1}`;
          const res = await drive(R, { v, trace });
          out.push({ tup: ti, yol: ri, tunel: rd.ti, ad: rd.name || '', rampaGiris: !!rin, rampaCikis: !!rout, ...routeSteps(R), ...res });
        }
      }
      return summarize(out);
    });
  }

  // Ağızda birleşen ikinci yol kolları (ramps.json'da aynı ağzın sonraki rampaları): girilebilen ağızda kol → ağız
  // (→ tüpün ilk 40 m'si), yalnız çıkış olan ağızda tersi.
  async function branches({ v = 15, trace = false } = {}) {
    return session(async () => {
      const out = [], seen = new Set();
      for (const r of world.ramps) {
        if (!seen.has(r.i)) { seen.add(r.i); continue; }
        const p = world.portals[r.i], arm = rampPts(r); // ağızdan dışarı
        let pts = [...arm].reverse();
        if (p.thru) {
          const rd = p.tube.roads.find((q) => q.ti === r.i >> 1), n = rd.P.length / 3;
          let body = [];
          for (let k = 0; k < n; k++) body.push([rd.P[k * 3], rd.P[k * 3 + 1], rd.P[k * 3 + 2]]);
          if (Math.hypot(body[0][0] - p.x, body[0][2] - p.z) > Math.hypot(body[n - 1][0] - p.x, body[n - 1][2] - p.z)) body.reverse();
          pts.push(...body.slice(1, 8));
        }
        if (!p.open) pts.reverse();
        T.progress = `kol: ağız ${r.i}`;
        const R = route(pts);
        out.push({ agiz: r.i, ad: p.name || '', yon: p.open ? 'giriş' : 'çıkış', D: r.D, L: r.L, ...routeSteps(R), ...await drive(R, { v, trace }) });
      }
      return summarize(out);
    });
  }

  // ---------- 2. Asma köprüler ----------
  async function bridges({ v = 20 } = {}) {
    return session(async () => {
      const out = [];
      for (const b of world.getDecks()) {
        // köprü ekseninde yükle, iki yön için segmentleri topla
        for (let u = -b.U - 150; u <= b.U + 150; u += 200) await ensureLoaded(b.x + b.dx * u, b.z + b.dz * u);
        for (const side of [1, -1]) {
          const segs = world.collectSegments(b.x, b.z, b.U + 200, (s) => {
            if (s.k > 1) return false;
            const mx = (s.ax + s.bx) / 2 - b.x, mz = (s.az + s.bz) / 2 - b.z, vv = mx * b.vx + mz * b.vz, uu = mx * b.dx + mz * b.dz;
            return Math.sign(vv) === side && Math.abs(vv) < b.V + 4 && Math.abs(uu) < b.U + 150 && Math.abs(s.dx * b.dx + s.dz * b.dz) > 0.9;
          });
          if (!segs.length) { out.push({ kopru: b.id, taraf: side, sonuc: 'segment bulunamadı', ok: false }); continue; }
          const dir = Math.sign(segs.reduce((a, s) => a + (s.dx * b.dx + s.dz * b.dz) * (s.ow ? 1 : 0), 0)) || 1;
          const pts = [];
          for (const s of segs) for (const [x, y, z] of [[s.ax, s.ay, s.az], [s.bx, s.by, s.bz]]) pts.push({ u: (x - b.x) * b.dx + (z - b.z) * b.dz, p: [x, y, z] });
          pts.sort((a, c) => (a.u - c.u) * dir);
          // aynı u'ya düşen yakın noktalardan (iki şerit parçası) yalnız birini tut
          const clean = [];
          for (const q of pts) if (!clean.length || Math.abs(q.u - clean[clean.length - 1].u) > 1.5) clean.push(q);
          // yanal dağınıklığı yumuşat (tek hat): v'yi ortalamaya çek
          const vm = clean.reduce((a, q) => a + ((q.p[0] - b.x) * b.vx + (q.p[2] - b.z) * b.vz), 0) / clean.length;
          const R = route(clean.map((q) => [b.x + b.dx * q.u + b.vx * vm, q.p[1], b.z + b.dz * q.u + b.vz * vm]));
          T.progress = `köprü ${b.id} ${side}`;
          const res = await drive(R, { v });
          out.push({ kopru: b.id, taraf: side, yon: dir, ...routeSteps(R), ...res });
        }
      }
      return summarize(out);
    });
  }

  // ---------- 3. Uzun (ışınlanan) tüneller ----------
  async function tunnels({ v = 15, only = null, trace = false } = {}) {
    return session(async () => {
      const out = [];
      const P = world.portals;
      for (let i = 0; i < P.length; i++) {
        const p = P[i];
        if (p.thru || !p.open || (only && !only.includes(i))) continue;
        const rin = rampOf(i), rout = rampOf(i ^ 1);
        if (Math.hypot(P[i ^ 1].x - p.x, P[i ^ 1].z - p.z) < 5) { out.push({ agiz: i, ad: p.name || '', tunelUzunlugu: Math.round(p.L), ok: false, sonuc: 'iki ağız aynı noktada (veri)', yer: [r1(p.x), r1(p.z)] }); continue; }
        // rampası olmayan ağız: ağza bağlanan gerçek karo yolu; hiç yoksa sürülecek yer de yok (veri eksiği, sürülmez)
        const arm = async (q) => { await ensureLoaded(q.x, q.z); return followRoad([q.x, q.y, q.z], [q.x + q.dx, q.y, q.z + q.dz], 40, true); };
        const e = P[i ^ 1], ain = rin ? null : await arm(p), aout = rout ? null : await arm(e);
        if ((ain && !ain.length) || (aout && !aout.length)) {
          out.push({ agiz: i, ad: p.name || '', tunelUzunlugu: Math.round(p.L), ok: false, sonuc: 'ağza yol bağlanmıyor (veri)', yolsuzAgiz: ain && !ain.length ? i : i ^ 1, yer: ain && !ain.length ? [r1(p.x), r1(p.z)] : [r1(e.x), r1(e.z)] });
          continue;
        }
        const pts = rin ? rampPts(rin).reverse() : [...ain.reverse(), [p.x, p.y, p.z]];
        pts.push([p.x + p.dx * 8, p.y, p.z + p.dz * 8]); // ağzın içine
        const ex = rout ? rampPts(rout) : [[e.x, e.y, e.z], ...aout];
        T.progress = `tünel ağzı ${i}`;
        const res = await drive(route(pts), { v, teleport: true, exitR: route(ex), trace });
        out.push({ agiz: i, ad: p.name || '', tunelUzunlugu: Math.round(p.L), rampa: !!rin, ...res });
      }
      return summarize(out);
    });
  }

  function summarize(rows) {
    const by = {};
    for (const r of rows) by[r.sonuc] = (by[r.sonuc] || 0) + 1;
    return { toplam: rows.length, temiz: rows.filter((r) => r.ok).length, sonuclar: by, satirlar: rows };
  }

  // ---------- 4. Bölge taraması (işlenmiş karo verisi üzerinde, statik) ----------
  // Bölgeler: 8 performans noktası + yol/kaldırım/tünel/köprü test noktaları (3×3 karo, ~1,5 km × 1,5 km)
  function regions() {
    const pick = ['sultanahmet', 'galata-koprusu', 'kadikoy-sokak', '15-temmuz', 'levent', 'bagcilar', 'beykoz', 'ortakoy-meydan',
      'yol-otoyol', 'yol-barbaros', 'yol-sahil', 'yol-bagcilar', 'yol-balat', 'kaldirim-sisli', 'kaldirim-bakirkoy',
      'tunel-56', 'tunel-117', 'tunel-8', 'kopru-fsm-dogu-yol', 'kopru-yss-bati-ust'];
    const out = [];
    for (const name of pick) {
      const s = SHOTS.find((q) => q.name === name);
      if (!s) continue;
      let x, z;
      if (s.xyz) [x, , z] = s.xyz; else [x, z] = toXZ(s.from[0], s.from[1]);
      out.push({ name, x, z });
    }
    return out;
  }

  async function scanRegion(reg) {
    const { x, z } = reg;
    const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) await ensureLoaded((tx + a + 0.5) * TILE, (tz + b + 0.5) * TILE);
    const tiles = [];
    for (const t of world.getLoadedTiles().values()) if (t.done && Math.abs(t.tx - tx) <= 1 && Math.abs(t.tz - tz) <= 1) tiles.push(t);
    const R = { bolge: reg.name, karo: tiles.length };
    const ex = (arr, v) => { if (arr.length < 8) arr.push(v); };
    const inTile = (t, px, pz) => px >= t.ox && px < t.ox + TILE && pz >= t.oz && pz < t.oz + TILE;

    // a) kopuk bağlantı ve kot basamağı: yalnız bir segmente bağlı düğüm (çıkmaz) yakınında başka bir yol var mı
    const segs = tiles.flatMap((t) => t.segs).filter((s) => s.k <= 3);
    const ends = new Map();
    // bölgenin dış sınırına (yüklenmemiş komşuya bağlanabilecek) yakın uçlar sayılmaz
    const X0 = (tx - 1) * TILE + 1, X1 = (tx + 2) * TILE - 1, Z0 = (tz - 1) * TILE + 1, Z1 = (tz + 2) * TILE - 1;
    for (const s of segs) for (const n of [s.a, s.b]) if (n && n.nb.length === 1 && n.x > X0 && n.x < X1 && n.z > Z0 && n.z < Z1) ends.set(n, s);
    let kopuk = 0, basamak = 0, kenar = 0;
    const kopukEx = [], basamakEx = [];
    for (const [n, own] of ends) {
      let bestD = 1e9, bestDy = 0;
      for (const s of segs) {
        if (s === own || s.a === n || s.b === n) continue;
        if (Math.abs(s.ax - n.x) > 30 && Math.abs(s.bx - n.x) > 30) continue;
        const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((n.x - s.ax) * dx + (n.z - s.az) * dz) / l2));
        const d = Math.hypot(s.ax + dx * t - n.x, s.az + dz * t - n.z);
        if (d < bestD) { bestD = d; bestDy = s.ay + (s.by - s.ay) * t - n.y; }
      }
      if (bestD > 2.5) continue; // gerçek çıkmaz sokak
      const ady = Math.abs(bestDy);
      if (ady < 0.25) { if (bestD > 0.05) { kopuk++; ex(kopukEx, [r1(n.x), r1(n.z), r2(bestD)]); } continue; }
      if (ady < 4.5) { basamak++; ex(basamakEx, [r1(n.x), r1(n.z), r2(bestDy)]); }
    }
    for (const n of ends.keys()) { const lx = ((n.x % TILE) + TILE) % TILE, lz = ((n.z % TILE) + TILE) % TILE; if (Math.min(lx, TILE - lx, lz, TILE - lz) < 0.6) kenar++; }
    Object.assign(R, { cikmaz: ends.size, kopukBaglanti: kopuk, kopukOrnek: kopukEx, kotBasamagi: basamak, basamakOrnek: basamakEx, karoKenarindaCikmaz: kenar });

    // b) eğim sıçraması: kısa mesafede %20'yi aşan eğim (taşıt yolu)
    let egim = 0;
    const egimEx = [];
    for (const s of segs) { const g = Math.abs(s.by - s.ay) / s.len; if (s.len > 0.8 && g > 0.2 && !s.tn) { egim++; ex(egimEx, [r1(s.ax), r1(s.az), r2(g)]); } }
    Object.assign(R, { dikEgimSegment: egim, egimOrnek: egimEx });

    // c) yol üstünde görünür arazi + d) fizik katman uyuşmazlığı + e) yola taşan bina (taşıt yolu ekseninde)
    let ustArazi = 0, ustAraziKenar = 0, katman = 0, bina = 0, binaGecit = 0, ornek = 0;
    const araziEx = [], katmanEx = [], binaEx = [];
    for (const s of segs) {
      if (s.br) continue;
      const t = s.tile, steps = Math.max(1, Math.ceil(s.len / 2.5));
      for (let q = 0; q <= steps; q++) {
        const f = q / steps, cx = s.ax + (s.bx - s.ax) * f, cy = s.ay + (s.by - s.ay) * f, cz = s.az + (s.bz - s.az) * f;
        if (!inTile(t, cx, cz)) continue;
        ornek++;
        if (!s.tn) {
          for (const o of [-0.8, 0, 0.8]) {
            const px = cx + s.dz * s.hw * o, pz = cz - s.dx * s.hw * o;
            const h = world.terrainHeightAt(px, pz);
            if (h === null || h - cy < 0.1 || h - cy > 3) continue;
            if (t.cut && t.cut.test(px, pz, h)) continue; // yarma/tüp: arazi çizilmiyor
            ustArazi++;
            const u = (px - t.ox) / CELL, v = (pz - t.oz) / CELL;
            if (u < 1 || v < 1 || u > N - 2 || v > N - 2) ustAraziKenar++;
            ex(araziEx, [r1(px), r1(pz), r2(h - cy)]);
            break;
          }
        }
        const g = world.groundAt(cx, cz, cy + 0.3);
        if (g && Math.abs(g.y - cy) > 0.4) { katman++; ex(katmanEx, [r1(cx), r1(cz), r2(g.y - cy), s.tn ? 'tüp' : g.road ? 'başka yol' : 'arazi']); }
        if (world.hitsBuilding(cx, cz, cy + 1, true)) { if (s.k <= 2 && s.w >= 4) binaGecit++; else { bina++; ex(binaEx, [r1(cx), r1(cz), s.k, r1(s.w)]); } }
      }
    }
    Object.assign(R, { ornekNokta: ornek, yolUstuArazi: ustArazi, yolUstuAraziKaroKenari: ustAraziKenar, araziOrnek: araziEx, katmanUyusmazligi: katman, katmanOrnek: katmanEx, yolaTasanBina: bina, binaAltiGecit: binaGecit, binaOrnek: binaEx });

    // f) karo dikişi: komşu karoların ortak kenarındaki arazi kotu farkı
    let dikisMax = 0, dikis = 0;
    for (const t of tiles) for (const [di, dj] of [[1, 0], [0, 1]]) {
      const nb = tiles.find((q) => q.tx === t.tx + di && q.tz === t.tz + dj);
      if (!nb) continue;
      for (let k = 0; k < N; k++) {
        const a = di ? t.h[k * N + N - 1] : t.h[(N - 1) * N + k], b = di ? nb.h[k * N] : nb.h[k];
        const d = Math.abs(a - b);
        if (d > 0.05) dikis++;
        dikisMax = Math.max(dikisMax, d);
      }
    }
    Object.assign(R, { dikisNokta: dikis, dikisEnBuyuk: r2(dikisMax) });
    return R;
  }

  async function scan({ only = null } = {}) {
    return session(async () => {
      const out = [];
      for (const reg of regions()) {
        if (only && !only.includes(reg.name)) continue;
        T.progress = `tarama ${reg.name}`;
        out.push(await scanRegion(reg));
      }
      const sum = {};
      for (const k of ['cikmaz', 'kopukBaglanti', 'kotBasamagi', 'karoKenarindaCikmaz', 'dikEgimSegment', 'ornekNokta', 'yolUstuArazi', 'yolUstuAraziKaroKenari', 'katmanUyusmazligi', 'yolaTasanBina', 'binaAltiGecit', 'dikisNokta']) sum[k] = out.reduce((a, r) => a + (r[k] || 0), 0);
      return { toplam: sum, bolgeler: out };
    });
  }

  // ---------- 5. Tüpün içindeki bina duvarı (çizilen geometri üzerinde) ----------
  // Statik tarama ham veriye bakar; burada karonun gerçekten kurduğu düşey duvar üçgenleri örneklenir ve tüp
  // boşluğunun (tabandan tavana, duvardan duvara, 0,15 m içeride) içine düşen örnekler sayılır.
  async function walls({ only = null } = {}) {
    return session(async () => {
      let meshes = 0;
      const out = [], v = [0, 1, 2].map(() => new yt.THREE.Vector3());
      for (let ti = 0; ti < world.tubes.length; ti++) {
        if (only && !only.includes(ti)) continue;
        const tb = world.tubes[ti], n = tb.n;
        T.progress = `bina–tüp ${ti + 1}/${world.tubes.length}`;
        for (let i = 0; i < n; i += 8) await ensureLoaded(tb.SP[i * 2], tb.SP[i * 2 + 1]);
        await ensureLoaded(tb.SP[n * 2 - 2], tb.SP[n * 2 - 1]);
        const inside = (x, y, z) => {
          for (let k = 0; k < n - 1; k++) {
            const ax = tb.SP[k * 2], az = tb.SP[k * 2 + 1], dx = tb.SP[k * 2 + 2] - ax, dz = tb.SP[k * 2 + 3] - az, l2 = dx * dx + dz * dz || 1;
            const t = ((x - ax) * dx + (z - az) * dz) / l2;
            if (t < 0 || t > 1) continue;
            const o = (x - ax - dx * t) * tb.Sn[k * 2] + (z - az - dz * t) * tb.Sn[k * 2 + 1]; // eksene göre işaretli yanal
            if (o > tb.WL[k] - 0.15 || o < -tb.WR[k] + 0.15) continue;
            if (y > tb.Ylo[k] + (tb.Ylo[k + 1] - tb.Ylo[k]) * t + 0.15 && y < tb.Yhi[k] + (tb.Yhi[k + 1] - tb.Yhi[k]) * t + Hc - 0.15) return true;
          }
          return false;
        };
        let hit = 0, tri = 0;
        const ex = [];
        const walls = [];
        yt.scene.traverse((m) => { if (m.isMesh && m.geometry.attributes.aF) walls.push(m); }); // aF: yalnız bina cephesi
        meshes = Math.max(meshes, walls.length);
        for (const m of walls) {
          const P = m.geometry.attributes.position, I = m.geometry.index;
          if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
          const bb = m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld);
          if (bb.max.x < tb.x0 - tb.Wmax || bb.min.x > tb.x1 + tb.Wmax || bb.max.z < tb.z0 - tb.Wmax || bb.min.z > tb.z1 + tb.Wmax) continue;
          m.updateWorldMatrix(true, false);
          for (let q = 0; q < I.count; q += 3) {
            for (let c = 0; c < 3; c++) v[c].fromBufferAttribute(P, I.getX(q + c)).applyMatrix4(m.matrixWorld);
            const x0 = Math.min(v[0].x, v[1].x, v[2].x), x1 = Math.max(v[0].x, v[1].x, v[2].x), z0 = Math.min(v[0].z, v[1].z, v[2].z), z1 = Math.max(v[0].z, v[1].z, v[2].z);
            if (x1 < tb.x0 - tb.Wmax || x0 > tb.x1 + tb.Wmax || z1 < tb.z0 - tb.Wmax || z0 > tb.z1 + tb.Wmax) continue;
            const K = Math.min(24, Math.max(4, Math.ceil(Math.max(x1 - x0, z1 - z0, Math.abs(v[0].y - v[1].y), Math.abs(v[1].y - v[2].y)))));
            let h = 0;
            for (let a = 0; a <= K; a++) for (let b = 0; a + b <= K; b++) {
              const c = K - a - b, x = (v[0].x * a + v[1].x * b + v[2].x * c) / K, y = (v[0].y * a + v[1].y * b + v[2].y * c) / K, z = (v[0].z * a + v[1].z * b + v[2].z * c) / K;
              if (inside(x, y, z)) { h++; if (ex.length < 3 && h === 1) ex.push([r1(x), r1(y), r1(z)]); }
            }
            if (h) { tri++; hit += h; }
          }
        }
        if (hit) out.push({ tup: ti, ucgen: tri, ornek: hit, yer: ex });
      }
      return { cepheAgi: meshes, tup: out.length, ucgen: out.reduce((a, r) => a + r.ucgen, 0), satirlar: out };
    });
  }

  async function all(tag = 'asama2') {
    const t0 = performance.now();
    const res = { tarih: new Date().toISOString() };
    res.tupler = await tubes(); await save(tag, res);
    res.kollar = await branches(); await save(tag, res);
    res.kopruler = await bridges(); await save(tag, res);
    res.tuneller = await tunnels(); await save(tag, res);
    res.binaTup = await walls(); await save(tag, res);
    res.tarama = await scan();
    res.sureDk = r1((performance.now() - t0) / 60000);
    await save(tag, res);
    T.progress = 'bitti';
    return res;
  }

  Object.assign(T, { tubes, branches, bridges, tunnels, walls, scan, scanRegion, all, drive, route, save, session, ensureLoaded, steerTo });
  yt.mapTest = T;
}
