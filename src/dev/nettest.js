// Yol ağı v2 oyun içi doğrulama (Aşama 3). Yalnızca geliştirme sürümünde, main.js DEV bloğundan yüklenir.
//   await __yt.netTest.see('ad', x, z, { h, back, yaw })      → .shots/see/<ad>.png
//   await __yt.netTest.routes([x0,x1,z0,z1], n, 'etiket')     → n rastgele şerit güzergâhı; .shots/nettest/<etiket>-rota.json
//   await __yt.netTest.drive('rota etiketi', 'etiket')        → aynı güzergâhları oyuncu aracıyla, gerçek fizikle sürer
//   await __yt.netTest.surface([x0,x1,z0,z1], 'etiket')       → güzergâh boyunca zemin sürekliliği (delik, basamak, komşu yola geçiş)
//   await __yt.netTest.traffic([[x,z],…], sn, 'etiket')       → trafik simülasyonu: kaplama dışı, şeritten sapma, sıçrama, çarpışma, kırmızıda geçiş
//   __yt.netTest.lights('etiket')                             → ışığa uyan her kolun yanında aynı evrede yanan lamba var mı
// Aralıklar karo numarasıdır. Aynı testler tabanda (main) da koşar; güzergâhlar v2'de üretilip ikisine de verilir.
import { signalState, signalEntry, signalAxis, signalShift } from '../roadnet.js';

const yieldNow = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });

export function installNetTest(yt) {
  const { world, renderer } = yt;
  const T = { progress: '' };
  const save = (tag, name, ext, body) => fetch(`/__shots/save?tag=${tag}&name=${name}&ext=${ext}`, { method: 'POST', body });

  async function ready(x, z, ms = 60000) {
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      if (world.isReadyAt(x, z) && !world.isPending()) return true;
      world.updateTiles(x, z, 40);
      await yieldNow();
    }
    return false;
  }

  // (x, z) noktasına back metre geriden, h metre yukarıdan bak
  T.see = async (name, x, z, { h = 35, back = 35, yaw = 0, tod = null, traffic = false } = {}) => {
    yt.freezePerf();
    const W = 1280, H = 800, pr = renderer.getPixelRatio();
    const cx = x - Math.sin(yaw) * back, cz = z - Math.cos(yaw) * back;
    yt.setMode('freecam'); yt.fly(cx, 200, cz, yaw, -0.5);
    await ready(x, z);
    const g = world.findNearestRoad(x, z, 60), y = g ? g[1] : world.terrainHeightAt(x, z) ?? 0;
    renderer.setPixelRatio(1); renderer.setSize(W, H, false); yt.camera.aspect = W / H; yt.camera.updateProjectionMatrix();
    if (tod) yt.applyTOD(tod);
    yt.fly(cx, y + h, cz, yaw, -Math.atan2(h, back || 0.01));
    if (!traffic) for (const a of yt.traffic.cars) a.active = false;
    for (let i = 0; i < 25; i++) { await yieldNow(); yt.renderNow(); }
    const png = await new Promise((r) => { yt.renderNow(); renderer.domElement.toBlob(r, 'image/png'); });
    await save('see', name, 'png', png);
    renderer.setPixelRatio(pr); renderer.setSize(innerWidth, innerHeight, false); yt.camera.aspect = innerWidth / innerHeight; yt.camera.updateProjectionMatrix();
    return name;
  };
  T.ready = ready;

  const r2 = (v) => Math.round(v * 100) / 100;
  const load = async (tag, name) => (await fetch(`/.shots/${tag}/${name}.json?${Date.now()}`)).json();
  const out = async (name, body) => { await save('nettest', name, 'json', JSON.stringify(body)); return body; };
  function seeded(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  // ---------- güzergâhlar: yarısı otoyol/bağlantı, yarısı cadde/sokak ----------
  T.routes = async ([x0, x1, z0, z1], n, tag, len = 350) => {
    const rnd = Math.random, R = seeded(12345), list = [];
    Math.random = R; yt.pauseLoop(true); // oyun döngüsü kendi konumunun karolarını yükleyip bizimkileri silmesin
    try {
      const keys = [];
      for (let a = x0; a <= x1; a++) for (let b = z0; b <= z1; b++) keys.push([a, b]);
      const per = Math.ceil(n / keys.length);
      for (const [a, b] of keys) {
        T.progress = `rota ${a}_${b}`;
        if (!(await ready(a * 500 + 250, b * 500 + 250))) continue;
        const segs = world.collectSegments(a * 500 + 250, b * 500 + 250, 260, (s) => s.k <= 2 && s.w >= 5.4 && s.len > 6 && !s.tn && !yt.traffic.laneInfo.isSoft(s));
        const hi = segs.filter((s) => s.k <= 1), lo = segs.filter((s) => s.k === 2);
        for (let q = 0, tries = 0; q < per && tries < 60; tries++) {
          const L = (q & 1 && lo.length) || !hi.length ? lo : hi;
          if (!L.length) break;
          const s = L[Math.floor(R() * L.length)], dir = s.ow ? 1 : R() < 0.5 ? 1 : -1, p = yt.traffic.plan(s, dir, len);
          if (p.pts.length < 150 || p.pts.some((c) => c[0] < x0 * 500 + 40 || c[0] > x1 * 500 + 460 || c[2] < z0 * 500 + 40 || c[2] > z1 * 500 + 460)) continue;
          q++;
          list.push({ k: s.k, wrong: p.wrong, links: p.path.filter((e) => e.seg.rd.link).length > 0, junc: new Set(p.path.map((e) => e.seg.j).filter(Boolean)).size, pts: p.pts.map((c) => c.map((v) => Math.round(v * 100) / 100)) });
        }
      }
    } finally { Math.random = rnd; yt.pauseLoop(false); }
    await out(`${tag}-rota`, list);
    return { adet: list.length, yanlisSerit: list.filter((q) => q.wrong).length, baglantili: list.filter((q) => q.links).length, kavsakli: list.filter((q) => q.junc).length };
  };

  // ---------- zemin sürekliliği: araç güzergâhı 0,5 m adımla, fiziğin kullandığı groundAt + önceki parça tercihiyle ----------
  T.surface = async (routes, tag) => {
    const list = typeof routes === 'string' ? await load('nettest', `${routes}-rota`) : routes, S = { rota: list.length, ornek: 0, yolDisi: 0, basamak10cm: 0, basamak30cm: 0, enBuyukBasamak: 0, kotSapmasi50cm: 0, ornekler: [] };
    yt.pauseLoop(true);
    for (let r = 0; r < list.length; r++) {
      const P = list[r].pts; T.progress = `zemin ${r + 1}/${list.length}`;
      await ready(P[0][0], P[0][2]); await ready(P[P.length - 1][0], P[P.length - 1][2]); await ready(P[P.length >> 1][0], P[P.length >> 1][2]);
      let seg = null, y = P[0][1], py = null;
      for (let i = 1; i < P.length; i++) for (const t of [0, 0.5]) {
        const x = P[i - 1][0] + (P[i][0] - P[i - 1][0]) * t, z = P[i - 1][2] + (P[i][2] - P[i - 1][2]) * t, ry = P[i - 1][1] + (P[i][1] - P[i - 1][1]) * t;
        const g = world.groundAt(x, z, y, seg);
        S.ornek++;
        if (!g || !g.road) { S.yolDisi++; if (S.ornekler.length < 40) S.ornekler.push(['yol dışı', r, i, r2(x), r2(z)]); seg = null; if (g) y = Math.abs(g.y - ry) < 1 ? g.y : ry; py = null; continue; }
        if (py !== null) { const d = Math.abs(g.y - py) - 0.08; if (d > 0.1) S.basamak10cm++; if (d > 0.3) { S.basamak30cm++; if (S.ornekler.length < 40) S.ornekler.push(['basamak', r, i, r2(x), r2(z), r2(d)]); } S.enBuyukBasamak = Math.max(S.enBuyukBasamak, r2(d)); }
        if (Math.abs(g.y - ry) > 0.5) { S.kotSapmasi50cm++; if (S.ornekler.length < 40) S.ornekler.push(['kot', r, i, r2(x), r2(z), r2(g.y - ry)]); }
        py = y = g.y; seg = g.seg;
      }
      await yieldNow();
    }
    yt.pauseLoop(false);
    return out(`${tag}-zemin`, S);
  };

  // ---------- fizikle sürüş ----------
  T.drive = async (routes, tag, v = 14) => {
    const list = await load('nettest', `${routes}-rota`), M = yt.mapTest;
    return M.session(async () => {
      const L = [];
      for (let r = 0; r < list.length; r++) { T.progress = `sürüş ${r + 1}/${list.length}`; const q = await M.drive(M.route(list[r].pts), { v }); L.push({ r, bas: list[r].pts[0], k: list[r].k, ...q }); }
      const bad = L.filter((q) => !q.ok), c = {};
      for (const q of bad) c[q.sonuc] = (c[q.sonuc] || 0) + 1;
      return out(`${tag}-surus`, { toplam: L.length, temiz: L.length - bad.length, hatalar: c, sicrama: r2(Math.max(...L.map((q) => q.zeminSicramasi))), sorunlu: bad });
    });
  };

  // ---------- kat testi: planda üst üste binen, farklı kottaki yollar ----------
  // Her bindirme yerinden iki yol da ayrı ayrı sürülür (ekseni boyunca ±55 m); araç yol boyunca kendi yolunun kotunda kalmalı.
  T.layerPlaces = async ([x0, x1, z0, z1], n, tag) => {
    const R = seeded(31), hits = [], seen = new Set(), ok = (s) => s.k <= 2 && s.w >= 5 && !s.tn && s.len > 2;
    yt.pauseLoop(true);
    for (let a = x0; a <= x1; a++) for (let b = z0; b <= z1; b++) {
      T.progress = `kat ${a}_${b}`;
      if (!(await ready(a * 500 + 250, b * 500 + 250))) continue;
      for (const s of world.collectSegments(a * 500 + 250, b * 500 + 250, 355, ok)) {
        const mx = (s.ax + s.bx) / 2, mz = (s.az + s.bz) / 2, my = (s.ay + s.by) / 2;
        for (const q of world.collectSegments(mx, mz, 25, ok)) {
          if (q.rd === s.rd || q.a === s.a || q.a === s.b || q.b === s.a || q.b === s.b) continue;
          const t = Math.max(0, Math.min(q.len, (mx - q.ax) * q.dx + (mz - q.az) * q.dz)), d = Math.hypot(mx - q.ax - q.dx * t, mz - q.az - q.dz * t), dy = q.ay + ((q.by - q.ay) * t) / q.len - my;
          if (d > s.hw + q.hw - 1.2 || dy < 0.5 || dy > 9) continue; // q üstte
          const k = `${Math.round(mx / 30)}_${Math.round(mz / 30)}`;
          if (!seen.has(k)) { seen.add(k); hits.push([s, q, t, r2(dy), r2(d)]); }
        }
      }
    }
    yt.pauseLoop(false);
    const walk = (s, fwd, len) => { // en düz devamla yürü
      const P = []; let e = s, n = fwd ? s.b : s.a, l = 0, dx = fwd ? s.dx : -s.dx, dz = fwd ? s.dz : -s.dz;
      for (let g = 0; g < 60 && l < len; g++) {
        P.push(n === e.a ? [e.ax, e.ay, e.az] : [e.bx, e.by, e.bz]);
        let best = null, bd = 0.5;
        for (const m of n.nb) if (m !== e && m.k <= 3) { const o = m.a === n ? 1 : -1, c = (m.dx * dx + m.dz * dz) * o; if (c > bd) { bd = c; best = [m, o]; } }
        if (!best) break;
        e = best[0]; n = best[1] > 0 ? e.b : e.a; dx = e.dx * best[1]; dz = e.dz * best[1]; l += e.len;
      }
      return P;
    };
    const dense = (P) => { const o = []; for (let i = 0; i + 1 < P.length; i++) { const [a, b] = [P[i], P[i + 1]], l = Math.hypot(b[0] - a[0], b[2] - a[2]); for (let d = 0; d < l; d += 1) o.push(a.map((v, k) => r2(v + ((b[k] - v) * d) / l))); } return o; };
    const list = [];
    for (; hits.length && list.length < n * 2;) {
      const [s, q, , dy, d] = hits.splice(Math.floor(R() * hits.length), 1)[0];
      for (const [e, kat] of [[s, 'alt'], [q, 'üst']]) { const pts = dense([...walk(e, false, 55).reverse(), ...walk(e, true, 55)]); if (pts.length > 40) list.push({ pts, k: e.k, kat, dy, d }); }
    }
    await out(`${tag}-rota`, list);
    return { yer: seen.size, rota: list.length, yakin2m: list.filter((q) => q.dy < 2).length };
  };

  // ---------- trafik simülasyonu ----------
  T.traffic = async (places, secs, tag, tohum = 777) => {
    const rnd = Math.random; Math.random = seeded(tohum);
    const S = { saniye: 0, aracSn: 0, ornek: 0, kaplamaDisi: 0, koseDisi: 0, yukseklik: 0, sicrama: 0, isikGecis: { G: 0, A: 0, R: 0 }, kirmizida: 0, isikBekleyen: 0, seritSapmasi: [], tersYon: 0, ustUste: 0, durgun: 0, kaybolan: 0, yol: 0, ornekler: [], msOrt: 0 };
    yt.pauseLoop(true);
    let steps = 0, ms = 0;
    const cars = yt.traffic.cars, info = yt.traffic.laneInfo, lit = info && info.lightAt;
    // ışık: aracın önü çizgiyi geçtiği andaki renk; kırmızıda çizgiyi 1,2 m'den çok geçen araç ihlaldir (aynı programın ikinci poligonu ayrı ışık sayılmaz)
    const line = new Map();
    const lightCheck = (a) => {
      let L = line.get(a.id); if (!L) line.set(a.id, (L = { seg: null, st: '', prog: -1, at: -1e9, near: null }));
      let d = -a.s, hit = null;
      for (let i = a.cur; i < a.path.length && d < 40; i++) { d += a.path[i].len; const lt = lit(a, i); if (lt) { hit = [a.path[i].seg, lt, d - info.mouth(a, i)[0] - a.L / 2]; break; } }
      const st = hit && signalState(hit[1][0], hit[1][1], info.clock.t);
      if (hit && hit[2] > 0) L.near = hit[0];
      else if (hit && L.near === hit[0] && hit[2] <= 0) { L.near = null; L.seg = hit[0]; L.st = st; L.grp = L.prog === hit[1][0] && a.odo - L.at < 110; L.prog = hit[1][0]; L.at = a.odo; if (!L.grp) S.isikGecis[st]++; }
      if (L.seg && a.odo - L.at > 1.2) { if (L.st === 'R' && !L.grp && hit && hit[0] === L.seg && st === 'R') { S.kirmizida++; add('kirmizida', a, r2(a.speed), L.prog); } L.seg = null; }
    };
    // aynı yerdeki hatalar tek satır: tür → 4 m'lik hücre → [x, z, ek bilgi, kaç kez, kaç araç]
    const spots = {}, add = (type, a, ...x) => { const m = (spots[type] ||= new Map()), k = Math.round(a.x / 4) + ',' + Math.round(a.z / 4), q = m.get(k) || { n: 0, ids: new Set(), v: [r2(a.x), r2(a.z), r2(a.y), ...x] }; q.n++; q.ids.add(a.id); m.set(k, q); T.on?.(type, a); };
    try {
      for (const [x, z] of places) {
        await ready(x, z);
        const g = world.findNearestRoad(x, z, 200), px = g[0], pz = g[2], cam = { x: px, z: pz, dx: 0, dz: 1 };
        if (yt.traffic.seed) yt.traffic.seed(tohum); else for (const a of cars) a.active = false;
        const prev = new Map(), dt = 1 / 30;
        for (let k = 0; k < secs / dt; k++) {
          T.progress = `trafik ${x},${z} ${Math.round(k * dt)} sn`;
          const t0 = performance.now();
          yt.traffic.update(dt, px, pz, 1, 0, null, cam, null);
          ms += performance.now() - t0; steps++;
          for (const a of cars) {
            if (!a.active) { line.delete(a.id); if (prev.has(a.id)) { prev.delete(a.id); S.kaybolan++; } continue; }
            if (lit) lightCheck(a);
            const p = prev.get(a.id);
            if (p) { const d = Math.hypot(a.x - p[0], a.z - p[1]); S.yol += d; if (d > 2) { prev.delete(a.id); continue; } const lat = Math.abs((a.x - p[0]) * Math.cos(a.heading) - (a.z - p[1]) * Math.sin(a.heading)); if (lat > 0.12 + d * 0.5) { S.sicrama++; add('sicrama', a, r2(lat), r2(d), a.path[a.cur].soft ? 'yumuşak' : ''); } }
            prev.set(a.id, [a.x, a.z]);
          }
          if (k % 6 || k * dt < 4) continue;
          for (const a of cars) {
            if (!a.active || Math.hypot(a.x - px, a.z - pz) > 240) continue;
            S.ornek++; S.aracSn += 0.2;
            if (a.speed < 0.3) { S.durgun++; if (a.wait) S.isikBekleyen++; }
            const e = a.path[a.cur], fx = Math.sin(a.heading), fz = Math.cos(a.heading);
            const on = (dx, dz) => world.onCarriageway(a.x + dx, a.z + dz, a.y, null, 0);
            if (!on(0, 0) && !on(0.6, 0) && !on(-0.6, 0) && !on(0, 0.6) && !on(0, -0.6)) { S.kaplamaDisi++; add('kaplamaDisi', a, e.seg.k, r2(e.seg.w), e.soft ? 'yumuşak' : ''); }
            let c = 0; for (const [u, w] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) if (!on(fx * a.L * 0.45 * u + fz * a.W * 0.45 * w, fz * a.L * 0.45 * u - fx * a.W * 0.45 * w)) c++;
            if (c) S.koseDisi++;
            const y = world.groundAt(a.x, a.z, a.y + 0.3, e.seg);
            if (y && y.road && Math.abs(y.y - a.y) > 0.4) { S.yukseklik++; add('kot', a, r2(a.y - y.y), e.soft ? 'yumuşak' : ''); }
            if (e.seg.ow && (e.seg.dx * fx + e.seg.dz * fz) * e.dir < -0.2) { S.tersYon++; add('tersYon', a, e.seg.rd?.way ?? '-', e.seg.k, r2(a.speed), r2(e.seg.len), e.soft ? 'yumuşak' : '', e.cx ? (e.cx.ax ? 'eksen' : 'eğri') + r2(e.cx.L) : ''); }
            if (info && e.seg.rd.net && !e.soft && !a.dg && e.seg.len > 3) { // en yakın şerit merkezine uzaklık
              const s = e.seg, t = (a.x - s.ax) * s.dx + (a.z - s.az) * s.dz, u = Math.max(0, Math.min(1, t / s.len)), o = -((a.x - s.ax) * s.dz - (a.z - s.az) * s.dx) * e.dir;
              let m = 9; for (let q = 0; q < info.laneN(s, e.dir); q++) m = Math.min(m, Math.abs(o - (info.lanePos(s, e.dir, q, 0) * (1 - u) + info.lanePos(s, e.dir, q, 1) * u)));
              S.seritSapmasi.push(m);
            }
            for (const b of cars) if (b !== a && b.active && b.id > a.id && Math.abs(b.y - a.y) < 2) { const dx = b.x - a.x, dz = b.z - a.z; if (dx * dx + dz * dz < 36) { const f = Math.abs(dx * fx + dz * fz), l = Math.abs(dx * fz - dz * fx), par = Math.abs(Math.cos(a.heading - b.heading)) > 0.9; if (par ? f < (a.L + b.L) / 2 - 0.3 && l < (a.W + b.W) / 2 - 0.15 : dx * dx + dz * dz < 2.2) { S.ustUste++; const w = (c) => { const q = c.path[c.cur], z = c.zone; return `[yol${q.seg.rd?.way ?? '-'} ş${q.lane}${q.soft ? 'y' : ''} ${z ? (z.granted ? 'hak' : 'bekler') + ' giriş' + r2(z.e - c.odo) + ' çıkış' + r2(z.x - c.odo) + ' yol' + (z.seg0.rd?.way ?? '-') + 'ş' + z.lane0 : 'bölgesiz'}]`; }; add('ustUste', a, r2(f), r2(l), r2(a.speed), r2(b.speed), w(a), w(b)); } } }
          }
          if (k % 60 === 0) await yieldNow();
        }
        S.saniye += secs;
      }
    } finally { Math.random = rnd; yt.traffic.seed?.(null); yt.pauseLoop(false); }
    S.ornekler = Object.fromEntries(Object.entries(spots).map(([t, m]) => [t, [...m.values()].sort((p, q) => q.n - p.n).slice(0, 14).map((q) => [...q.v, `×${q.n}`, `${q.ids.size} araç`].join(' '))]));
    const D = S.seritSapmasi.sort((a, b) => a - b); S.seritOrnek = D.length;
    S.seritSapmasi = D.length ? { medyan: r2(D[D.length >> 1]), p95: r2(D[Math.floor(D.length * 0.95)]), birMetreUstu: r2(D.filter((v) => v > 1).length / D.length * 100) } : null;
    S.msOrt = r2(ms / steps); S.ortHiz = r2(S.yol / S.aracSn); S.aracSn = Math.round(S.aracSn); S.yol = Math.round(S.yol);
    return out(`${tag}-trafik`, S);
  };
  // ---------- ışık uyumu: ışığa uyan her giriş kolunun yanında, aynı evrede yanan bir lamba var mı? ----------
  T.lights = (tag = 'isik') => {
    const R = { kavsak: world.sigs ? world.sigs.size : 0, kol: 0, lambali: 0, lambasiz: [], evreFarkli: [], lamba: 0 }, L = [];
    yt.scene.traverse((o) => { if (!o.isInstancedMesh || !/^sq:sig[SL]_G$/.test(o.name)) return; const M = o.instanceMatrix.array, C = o.instanceColor && o.instanceColor.array; for (let i = 0; i < o.count; i++) L.push([M[i * 16 + 12], M[i * 16 + 13], M[i * 16 + 14], C ? C[i * 3] : NaN, Math.atan2(M[i * 16 + 8], M[i * 16 + 10])]); });
    R.lamba = L.length;
    for (const d of world.getLoadedTiles().values()) for (const s of d.segs || []) for (const end of [1, -1]) {
      if (!signalEntry(s, end)) continue;
      const n = end > 0 ? s.b : s.a, q = n.nb.find((o) => o !== s && o.j && world.sigs.has(o.j));
      if (!q) continue;
      R.kol++;
      const sg = world.sigs.get(q.j), sh = signalShift(sg[0], signalAxis(sg, s.dx, s.dz)), x = end > 0 ? s.bx : s.ax, z = end > 0 ? s.bz : s.az, y = end > 0 ? s.by : s.ay, h = Math.atan2(-s.dx * end, -s.dz * end);
      const near = L.filter((l) => Math.hypot(l[0] - x, l[2] - z) < 16 + s.wm && Math.abs(l[1] - y) < 3 && Math.cos(l[4] - h) > 0.6);
      if (!near.length) R.lambasiz.push([r2(x), r2(z), s.k, r2(s.w)]); else if (!near.some((l) => Math.abs(l[3] - sh) < 1e-3 || Math.abs(Math.abs(l[3] - sh) - 1) < 1e-3)) R.evreFarkli.push([r2(x), r2(z), r2(sh), near.map((l) => r2(l[3]))]); else R.lambali++;
    }
    R.lambasizSay = R.lambasiz.length; R.evreFarkliSay = R.evreFarkli.length; R.lambasiz.length = Math.min(30, R.lambasiz.length); R.evreFarkli.length = Math.min(30, R.evreFarkli.length);
    return out(`${tag}-lamba`, R);
  };
  // ---------- karo maliyeti: kurma süresi, geometri baytı, yığın (kare süresi için __yt.profile) ----------
  T.cost = async (places, tag) => {
    const R = [];
    yt.pauseLoop(true);
    for (const [name, x, z] of places) {
      T.progress = `maliyet ${name}`;
      const t00 = performance.now(), L = []; let build = 0;
      while (performance.now() - t00 < 120000 && !(world.isReadyAt(x, z) && !world.isPending())) { const t0 = performance.now(); world.updateTiles(x, z, 8); const d = performance.now() - t0; build += d; L.push(d); await new Promise((r) => setTimeout(r, 0)); }
      const seen = new Set(); let bytes = 0, tris = 0;
      yt.scene.traverse((o) => { const g = o.geometry; if (!g || seen.has(g)) return; seen.add(g); for (const b of [...Object.values(g.attributes), g.index]) if (b) bytes += (b.array || b.data?.array)?.byteLength || 0; tris += (g.index ? g.index.count : g.attributes.position?.count || 0) / 3; });
      L.sort((a, b) => b - a);
      R.push({ ad: name, kurmaMs: Math.round(build), enUzunMs: r2(L[0] || 0), karo: world.getLoadedTiles().size, geoMB: r2(bytes / 1048576), ucgenK: Math.round(tris / 1000), heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null });
    }
    yt.pauseLoop(false);
    return out(`${tag}-maliyet`, R);
  };

  yt.netTest = T;
  return T;
}
