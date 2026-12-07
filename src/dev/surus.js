// Sürüş doğrulama sistemi (Aşama 4). Yalnızca geliştirme sürümünde (`npm run dev`), main.js DEV bloğundan yüklenir.
//
// Elle sürüş: adrese ?surus=mahmutbey ekle (mahmutbey, sultanahmet, levent, galata, 15temmuz) ya da oyunda I'ya bas; &git=x,z[,yön] o noktadan başlatır.
//   I: sıradaki görev   Shift+I: sıradaki bölge   K: görev tamam   J: burada sorun var (kaydeder)   Y: görevin başına dön   U: paneli gizle
//   Gözcü her sürüşte çalışır: yol boşluğu, kot basamağı, bağlantısız yola geçiş, yoldan kopma, takılma, sürüş alanında bina / kaldırım.
//   Kayıt: .shots/surus/elle-<bölge>-<saat>.json; J her işarette konumu (x, y, z, yön, hız, yol) ve ekran görüntüsünü (…-isaret<N>.png) yazar
// Otomatik: await __yt.surus.otomatik('mahmutbey', 'etiket')   aynı görevleri aynı tuşlarla otomatik pilot sürer, aynı gözcü denetler
//           await __yt.surus.alan('mahmutbey', 'etiket')       kaplamanın bütün genişliğini tarar (boşluk, kaldırım, kot, bina, eşya)
//           await __yt.surus.canli('mahmutbey', 'etiket', sn)  gerçek zamanlı, trafik açıkken, klavye olaylarıyla sürüş
const yieldNow = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
const r2 = (v) => Math.round(v * 100) / 100;
const SIDEWALK_H = 0.15;

// yer: yolların toplandığı merkezler; elle: yalnız insanın karar verebileceği maddeler
export const BOLGE = {
  mahmutbey: { ad: 'Mahmutbey', yer: [[-13110, -5870], [-13970, -7390], [-13381, -6362], [-12200, -5975], [-14065, -7850]], elle: ['Katılma ve ayrılma kolları sürerken doğal hissediliyor mu', 'Gişe / yan yol ayrımlarında hangi şeridin nereye gittiği anlaşılıyor mu', 'Trafik katılırken yol veriyor mu, kırmızıda duruyor mu'] },
  sultanahmet: { ad: 'Sultanahmet', yer: [[-50, -100], [250, -350], [-400, 150]], elle: ['Dar sokaklarda kaldırım ve bina köşeleri sürüşü engelliyor mu', 'Arnavut kaldırımı ile asfaltın birleştiği yerde gözle görülür boşluk var mı', 'Tramvay hattı boyunca sürüş rahat mı'] },
  levent: { ad: 'Levent', yer: [[1900, -8100], [2300, -8800], [1500, -7300]], elle: ['Büyükdere Caddesi alt / üst geçitlerde yön seçimi doğru mu', 'Kule çevresindeki yan yollara giriş çıkış rahat mı', 'Çok şeritli bölümde şerit çizgileri yolla uyumlu mu'] },
  galata: { ad: 'Galata Köprüsü', yer: [[-300, -1500], [-330, -1150], [-250, -1950]], elle: ['Köprü girişlerinde (Eminönü, Karaköy) zeminde görünür basamak var mı', 'Köprü üstünde tramvay yolu ile şerit ayrımı doğru mu', 'Kıyı kavşaklarında çizgiler ve oklar anlaşılır mı'] },
  '15temmuz': { ad: '15 Temmuz Şehitler Köprüsü', yer: [[4900, -5400], [4200, -6100], [5600, -4700]], elle: ['Köprü tabliyesi ile yaklaşım viyadüğü birleşimi gözle düzgün mü', 'Katılımlardan köprüye girerken araç korkuluğa takılıyor mu', 'Köprü üstünde uzun sürüşte kamera ve zemin titriyor mu'] },
};

export function installSurus(yt) {
  const { world, carState, keys, THREE, scene, traffic } = yt;
  const info = () => traffic.laneInfo;
  const T = { progress: '', BOLGE };
  const save = (name, body) => fetch(`/__shots/save?tag=surus&name=${name}&ext=json`, { method: 'POST', body: JSON.stringify(body, null, 1) }).catch(() => {});
  // J ile işaretlenen yerin ekran görüntüsü (.shots/surus/<ad>.png): kare çizilir ve aynı görevde okunur, panel (DOM) görüntüye girmez
  const shot = (name) => new Promise((r) => { yt.renderNow(); yt.renderer.domElement.toBlob(r, 'image/png'); }).then((b) => b && fetch(`/__shots/save?tag=surus&name=${name}&ext=png`, { method: 'POST', body: b })).catch(() => {});

  async function ready(x, z, ms = 60000) {
    const t0 = performance.now(); world.updateTiles(x, z, 1);
    while (performance.now() - t0 < ms) { if (world.isReadyAt(x, z) && !world.isPending()) return true; world.updateTiles(x, z, 40); await yieldNow(); }
    return false;
  }

  // ---------- gözcü: aracın her fizik adımından sonra çağrılır ----------
  // Bulgular 8 m'lik hücre başına tek satırdır; "kesin" bulgu: sürüşü bozar, "göz": yalnız görüntüyü ilgilendirir.
  function watcher(onEvent) {
    const W = { olay: [], km: 0, sure: 0, enHizli: 0, yolda: 0, parca: new Set(), kareler: 0, takilanKare: 0 };
    const seen = new Map();
    let px = carState.x, pz = carState.z, pv = 0, pg = null, road = 0, air = 0, stuck = 0, back = 0;
    const add = (tur, agir, ek = '') => {
      const k = `${tur}:${Math.round(carState.x / 8)}_${Math.round(carState.z / 8)}`, q = seen.get(k);
      if (q) { q.kez++; return; }
      const e = { tur, agir, x: r2(carState.x), y: r2(carState.y), z: r2(carState.z), hiz: r2(carState.speed), yol: yt.carSeg()?.rd?.way ?? null, ad: yt.carSeg()?.name || '', ek, kez: 1 };
      seen.set(k, e); W.olay.push(e); onEvent?.(e);
    };
    W.add = add;
    W.reset = () => { px = carState.x; pz = carState.z; pg = null; road = air = stuck = 0; pv = carState.speed; };
    W.step = (dt) => {
      const c = carState, d = Math.hypot(c.x - px, c.z - pz);
      W.kareler++; if (dt > 0.045) W.takilanKare++;
      if (d > 25 || yt.tunnel()) { W.reset(); return; } // ışınlanma, uzun tünel
      W.km += d / 1000; W.sure += dt; W.enHizli = Math.max(W.enHizli, Math.abs(c.speed) * 3.6);
      const seg = yt.carSeg(), g = world.groundAt(c.x, c.z, c.y + 0.05, seg), fx = Math.sin(c.heading) * Math.sign(c.speed || 1), fz = Math.cos(c.heading) * Math.sign(c.speed || 1);
      if (g && g.road && !g.walk) { road += d; W.yolda += d / 1000; if (g.seg) W.parca.add(g.seg); }
      // 1) yol boşluğu: kaplamada giderken zemin yola ait değil ama 8 m içinde aynı kotta yol yeniden başlıyor ve araç kaplamanın içindeydi
      if (road > 8 && pg && pg.road && !pg.walk && (!g || !g.road)) {
        const s = pg.seg, t = (c.x - s.ax) * s.dx + (c.z - s.az) * s.dz, o = (c.x - s.ax) * s.dz - (c.z - s.az) * s.dx, u = Math.max(0, Math.min(1, t / s.len)), inside = o < s.l0 + (s.l1 - s.l0) * u - 0.2 && -o < s.r0 + (s.r1 - s.r0) * u - 0.2;
        let again = 0;
        for (let q = 0.5; q <= 8 && !again; q += 0.5) { const h = world.groundAt(c.x + fx * q, c.z + fz * q, pg.y + 0.3, null); if (h && h.road && !h.walk && Math.abs(h.y - pg.y) < 1) again = q; }
        const side = (q) => world.onCarriageway(c.x + fz * q, c.z - fx * q, pg.y, null, 0); // iki yanı da kaplamaysa delik, değilse araç kenardan taşmıştır
        if (inside || (side(1.5) && side(-1.5))) add('yol boşluğu', 'kesin', `${again || '?'} m, zemin farkı ${g ? r2(g.y - pg.y) : 'yok'}`);
        else if (again && again <= 4 && g && Math.abs(g.y - pg.y) > 0.3) add('kenardan taştı, set var', 'göz', r2(g.y - pg.y));
      }
      if (g && pg && g.road && pg.road) {
        // 2) kot basamağı (kaldırıma çıkma hariç); köşe kesen araç kaldırımdan geçerken ölçülmez
        const dy = g.walk || pg.walk ? 0 : Math.abs(g.y - pg.y - (g.walk ? SIDEWALK_H : 0) + (pg.walk ? SIDEWALK_H : 0)) - d * 0.2;
        if (dy > 0.12) add('kot basamağı', dy > 0.3 ? 'kesin' : 'göz', r2(g.y - pg.y));
        // 3) bağlantısız, farklı kottaki yola geçiş
        if (g.seg && pg.seg && g.seg !== pg.seg && Math.abs(g.y - pg.y) > 0.35 && !world.reachOf(pg.seg).has(g.seg)) add('yanlış yola geçiş', 'kesin', `${pg.seg.rd.way ?? ''} → ${g.seg.rd.way ?? ''}, ${r2(g.y - pg.y)} m`);
        // 8) kaldırım sürüş alanının içinde: iki yanı da araç yolu
        if (g.walk && world.onCarriageway(c.x + fz * 2.2, c.z - fx * 2.2, c.y, null, 0) && world.onCarriageway(c.x - fz * 2.2, c.z + fx * 2.2, c.y, null, 0)) add('kaldırım yolun içinde', 'kesin');
      }
      // 4) yoldan kopma / gömülme
      air = g && Math.abs(c.y - g.y) > 0.35 ? air + dt : 0;
      if (air > 0.12 && g.road) add(c.y > g.y ? 'zeminden koptu' : 'zemine gömüldü', 'kesin', r2(c.y - g.y));
      // 5) takılma: gaza basılıyor ama araç gitmiyor
      const gas = keys.KeyW || keys.ArrowUp, why = () => {
        const L = (yt.playerCar.spec?.L || 4.4) / 2 + 0.4, hy = c.y + 0.9, x = c.x + fx * L, z = c.z + fz * L;
        if (traffic.cars.some((a) => a.active && Math.hypot(a.x - c.x, a.z - c.z) < (a.L + 5) / 2 + 0.6)) return 'trafik';
        if (world.hitsProp(x, z, hy)) return 'eşya / park etmiş araç';
        if (world.hitsBuilding(x, z, hy)) return 'bina';
        const h = world.groundAt(x, z, c.y, seg);
        return !h ? 'zemin yok' : h.foreign ? 'komşu yol kenarı' : h.y - c.y > 1 ? `set ${r2(h.y - c.y)} m` : c.y - h.y > 1.6 ? 'korkuluk' : 'belirsiz';
      };
      stuck = gas && Math.abs(c.speed) < 0.8 ? stuck + dt : 0;
      if (stuck > 1.5) { const w = why(); add('takılma', w === 'trafik' ? 'göz' : 'kesin', w); stuck = 0; }
      // 6) yolun içinde duvara çarpma: fizik aracı geri sektirir
      back = Math.max(0, back - dt);
      if (pv > 3 && c.speed < -0.2 && !back && g && g.road && !g.walk) { back = 1; const w = why(); if (w !== 'trafik') add('yolda engele çarptı', 'kesin', w); }
      // 7) aracın içinden geçtiği bina (fizik izin verir ama görüntü bozuktur)
      if (W.kareler % 4 === 0 && g && g.road && !g.walk) {
        const rx = fz, rz = -fx;
        if ([[2, 0.85], [2, -0.85], [-2, 0.85], [-2, -0.85], [0, 0]].some(([a, b]) => { const x = c.x + fx * a + rx * b, z = c.z + fz * a + rz * b; return world.hitsBuilding(x, z, c.y + 0.9, true) && world.onCarriageway(x, z, c.y); })) add('yolun içinde bina', 'göz');
      }
      px = c.x; pz = c.z; pv = c.speed; pg = g;
    };
    W.ozet = () => { const n = {}; for (const e of W.olay) n[e.tur] = (n[e.tur] || 0) + 1; return { km: r2(W.km), yoldaKm: r2(W.yolda), sureSn: Math.round(W.sure), enHizliKmh: Math.round(W.enHizli), yolParcasi: W.parca.size, kesin: W.olay.filter((e) => e.agir === 'kesin').length, goz: W.olay.filter((e) => e.agir === 'göz').length, turler: n }; };
    return W;
  }

  // ---------- görevler: bölgedeki yollardan her açılışta aynı biçimde seçilir ----------
  const at = (s, dir, lane, t) => { const o = info().lanePos(s, dir, lane, dir > 0 ? t : 1 - t), l = -o * dir, u = t * s.len; return [s.ax + s.dx * u + s.dz * l, s.ay + (s.by - s.ay) * t, s.az + s.dz * u - s.dx * l]; };
  const rndOf = (n) => { let h = n >>> 0; return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const onward = (s, dir) => { // en düz devam (aynı yönde akan)
    const n = dir > 0 ? s.b : s.a; let best = null, bd = 0.55;
    for (const q of n.nb) { if (q === s || q.k > 3 || q.w < 4) continue; const d = q.a === n ? 1 : -1; if (q.ow && d < 0) continue; const c = (q.dx * s.dx + q.dz * s.dz) * d * dir + (q.rd.way === s.rd.way ? 0.3 : 0); if (c > bd) { bd = c; best = [q, d]; } }
    return best;
  };
  const upstream = (s, dir, len) => { // geriye doğru en düz yürüyüş: başlangıç parçası
    let cur = [s, dir], l = 0; const seen = new Set([s]);
    while (l < len) { let pick = null; const n = cur[1] > 0 ? cur[0].a : cur[0].b; let bd = 0.5;
      for (const q of n.nb) { if (seen.has(q) || q.k > 3 || q.w < 4) continue; const d = q.b === n ? 1 : -1; if (q.ow && d < 0) continue; const c = (q.dx * cur[0].dx + q.dz * cur[0].dz) * d * cur[1]; if (c > bd) { bd = c; pick = [q, d]; } }
      if (!pick) break; cur = pick; seen.add(cur[0]); l += cur[0].len; }
    return cur;
  };
  async function gorevler(id) {
    const B = BOLGE[id], L = [], used = new Set();
    const rnd0 = Math.random; yt.pauseLoop(true); // oyun döngüsü kendi yerinin karolarını geri çağırmasın
    try {
      for (let ci = 0; ci < B.yer.length; ci++) {
        const [cx, cz] = B.yer[ci], R = rndOf(1000 + ci);
        T.progress = `görev ${id} ${ci + 1}/${B.yer.length}`;
        await ready(cx, cz);
        // Seçim karoların yüklenme sırasına ve o sırada akan trafiğe bağlı kalmasın: düğüm komşuları sıralanır, tohum yeniden kurulur
        for (const s of world.collectSegments(cx, cz, 1300, () => true)) for (const n of [s.a, s.b]) n.nb.sort((p, q) => p.ax - q.ax || p.az - q.az || p.bx - q.bx || p.bz - q.bz);
        traffic.seed(4242 + ci);
        const S = world.collectSegments(cx, cz, 420, (s) => s.k <= 3 && s.w >= 4 && !s.j && !s.hid).sort((p, q) => p.ax - q.ax || p.az - q.az || p.bx - q.bx || p.bz - q.bz);
        const push = (tur, pts, ek = {}) => { if (pts.length > 40) L.push({ tur, yer: ci, pts: pts.map((p) => p.map(r2)), ...ek }); };
        const through = (tur, s, dir, back, len) => { // s parçasından geçen gerçek şerit güzergâhı
          const [q, d] = upstream(s, dir, back);
          for (let k = 0; k < 40; k++) { const p = traffic.plan(q, d, len); if (p.pts.length > back * 0.6 && p.path.some((e) => e.seg === s)) { push(tur, p.pts, { ad: s.name || '' }); return true; } }
          return false;
        };
        const ways = (test, max) => { const M = new Map(); for (const s of S) if (test(s)) { const k = s.rd.way ?? s.rd; if (!M.has(k)) M.set(k, []); M.get(k).push(s); } return [...M].filter(([k]) => !used.has(k)).map(([k, v]) => [k, v, v.reduce((a, s) => a + s.len, 0)]).sort((a, b) => b[2] - a[2]).slice(0, max); };
        for (const [k, v] of ways((s) => s.rd.link && !s.br && !s.tn, 8)) { used.add(k); const s = v[v.length >> 1]; through('bağlantı kolu', s, 1, 110, 420); }
        for (const [k, v, l] of ways((s) => s.br && s.k <= 2, 6)) if (l > 30) { used.add(k); const s = v[v.length >> 1]; through('köprü / viyadük', s, 1, 120, Math.min(900, l + 300)); if (!s.ow) through('köprü / viyadük', s, -1, 120, Math.min(900, l + 300)); }
        for (const [k, v, l] of ways((s) => s.tn && world.portals.some((p) => p.thru && Math.hypot(p.x - s.ax, p.z - s.az) < 400), 4)) if (l > 10) { used.add(k); const s = v[v.length >> 1]; through('tünel / alt geçit', s, 1, 120, Math.min(900, l + 300)); if (!s.ow) through('tünel / alt geçit', s, -1, 120, Math.min(900, l + 300)); }
        // şerit değiştirme: çok şeritli düz bölümde sağdan sola, soldan sağa
        for (const [k, v] of ways((s) => s.k <= 1 && !s.rd.link && !s.tn && info().laneN(s, 1) >= 2, 5)) {
          let cur = [v[0], 1]; const P = []; let l = 0; const n0 = info().laneN(v[0], 1), seen = new Set();
          while (cur && l < 420 && !seen.has(cur[0])) { seen.add(cur[0]); const [s, d] = cur, n = info().laneN(s, d); if (n < 2) break; for (let u = 0; u < s.len; u += 2) { const ph = Math.min(1, Math.abs((((l + u) / 70) % 2) - 1) * 1.35 - 0.0), f = Math.max(0, Math.min(1, ph)), a = Math.min(n - 1, f * (n - 1)), i = Math.floor(a), t = d > 0 ? u / s.len : 1 - u / s.len, p = at(s, d, i, t), q = at(s, d, Math.min(n - 1, i + 1), t), w = a - i; P.push(p.map((c, j) => c + (q[j] - c) * w)); } l += s.len; cur = onward(s, d); }
          if (l > 130) { used.add(k); push('şerit değiştirme', P, { serit: n0, ad: v[0].name || '' }); }
        }
        // serbest güzergâh: ana yol ve sokaktan rastgele (sabit tohum)
        for (const [tur, test, n] of [['ana yol', (s) => s.k <= 1, 5], ['sokak', (s) => s.k === 2 && s.w >= 5.4, 5]]) { const C = S.filter((s) => test(s) && s.len > 6 && !info().isSoft(s) && !s.tn); for (let q = 0, t = 0; q < n && C.length && t < 40; t++) { const s = C[Math.floor(R() * C.length)], p = traffic.plan(s, s.ow ? 1 : R() < 0.5 ? 1 : -1, 400); if (p.pts.length > 150) { push(tur, p.pts, { ad: s.name || '' }); q++; } } }
      }
    } finally { traffic.seed(null); Math.random = rnd0; yt.pauseLoop(false); }
    return L;
  }
  T.gorevler = gorevler;

  // ---------- otomatik sürüş: aynı görevler, gerçek fizik ve W/A/S/D/boşluk tuşları ----------
  T.otomatik = async (id, tag, { v = 14, dt = null } = {}) => {
    const G = await gorevler(id), M = yt.mapTest, out = [];
    await M.session(async () => {
      for (let i = 0; i < G.length; i++) {
        T.progress = `sürüş ${id} ${i + 1}/${G.length}`;
        const W = watcher(); yt.afterCar = null;
        await ready(G[i].pts[0][0], G[i].pts[0][2]);
        let first = true; yt.afterCar = (h) => { if (first) { W.reset(); first = false; } W.step(h); };
        const q = await M.drive(M.route(G[i].pts), { v: G[i].tur === 'şerit değiştirme' ? Math.max(v, 16) : v, bak: 0.45, takip: true });
        yt.afterCar = null;
        out.push({ i, tur: G[i].tur, ad: G[i].ad, bas: G[i].pts[0], ok: q.ok && !W.olay.some((e) => e.agir === 'kesin'), sonuc: q.sonuc, bitis: q.bitis, yanal: q.enBuyukYanal, sicrama: q.zeminSicramasi, ...W.ozet(), olay: W.olay });
      }
    });
    const tur = {}; for (const o of out) { const t = (tur[o.tur] ||= [0, 0]); t[1]++; if (o.ok) t[0]++; }
    const R = { bolge: id, gorev: out.length, temiz: out.filter((o) => o.ok).length, km: r2(out.reduce((a, o) => a + o.km, 0)), turler: Object.fromEntries(Object.entries(tur).map(([k, [a, b]]) => [k, `${a}/${b}`])), sorunlu: out.filter((o) => !o.ok || o.olay.length) };
    await save(`${tag}-oto-${id}`, R);
    return R;
  };

  // ---------- sürüş alanı taraması: kaplamanın tamamı (kenardan 0,35 m içerisi), 2 m × ~1 m ----------
  T.alan = async (id, tag, r = 450) => {
    const B = BOLGE[id], C = {}, spots = [], done = new Set(); let n = 0, m2 = 0;
    const tr = yt.pauseLoop; tr(true);
    for (const [cx, cz] of B.yer) {
      T.progress = `alan ${id} ${cx},${cz}`; await ready(cx, cz);
      const S = world.collectSegments(cx, cz, r, (s) => s.k <= 2 && s.w >= 4 && !s.j && !s.hid && !s.tn);
      for (const s of S) {
        const key = `${Math.round(s.ax * 10)}_${Math.round(s.az * 10)}_${Math.round(s.bx * 10)}_${Math.round(s.bz * 10)}`; if (done.has(key)) continue; done.add(key);
        for (let u = Math.min(1, s.len / 2); u < s.len; u += 2) {
          const t = u / s.len, l = s.l0 + (s.l1 - s.l0) * t - 0.35, q = s.r0 + (s.r1 - s.r0) * t - 0.35, y = s.ay + (s.by - s.ay) * t, k = Math.max(1, Math.round(l + q));
          if (l + q < 0.5) continue;
          for (let i = 0; i <= k; i++) {
            const o = -q + ((l + q) * i) / k, x = s.ax + s.dx * u + s.dz * o, z = s.az + s.dz * u - s.dx * o, g = world.groundAt(x, z, y + 0.05, s); n++;
            const bad = !g || !g.road ? 'boşluk' : g.walk ? 'kaldırım' : Math.abs(g.y - y) > 0.3 ? 'kot' : world.hitsBuilding(x, z, y + 0.9, true) ? 'bina' : world.hitsProp(x, z, y + 0.9) ? 'eşya / park' : null;
            if (!bad) continue;
            C[bad] = (C[bad] || 0) + 1;
            const p = spots.find((e) => e.tur === bad && Math.hypot(e.x - x, e.z - z) < 12); if (p) p.n++; else spots.push({ tur: bad, x: r2(x), y: r2(y), z: r2(z), k: s.k, way: s.rd.way ?? null, n: 1, ek: g ? r2(g.y - y) : null });
          }
          m2 += (l + q) * 2;
        }
        if (n % 4000 < 40) await yieldNow();
      }
    }
    tr(false);
    const yer = {}; for (const s of spots) yer[s.tur] = (yer[s.tur] || 0) + 1;
    const R = { bolge: id, ornek: n, m2: Math.round(m2), ornekSay: C, yerSay: yer, yerler: spots.sort((a, b) => b.n - a.n).slice(0, 80) };
    await save(`${tag}-alan-${id}`, R);
    return R;
  };

  // ---------- canlı sürüş: oyun döngüsü, trafik, ışıklar açık; pilot klavye olayı gönderir ----------
  const press = (code, on) => { if (Boolean(keys[code]) === on) return; window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, bubbles: true })); };
  function pilot(pts) {
    const M = yt.mapTest, R = M.route(pts); let i = 0, rest = R.L;
    return {
      get kalan() { return rest; }, R,
      tick() {
        const c = carState; let bd = 1e18;
        for (let q = Math.max(0, i - 4); q < Math.min(R.P.length, i + 40); q++) { const d = (R.P[q][0] - c.x) ** 2 + (R.P[q][2] - c.z) ** 2; if (d < bd) { bd = d; i = q; } }
        rest = R.L - R.S[i];
        const pt = (s) => { let q = i; while (q < R.S.length - 1 && R.S[q] < R.S[i] + s) q++; return R.P[q]; };
        const look = pt(Math.max(5, Math.abs(c.speed) * 0.7)); let da = Math.atan2(look[0] - c.x, look[2] - c.z) - c.heading; da = Math.atan2(Math.sin(da), Math.cos(da));
        let vt = 13;
        for (const s0 of [0, 10, 20, 30]) { const a = pt(s0), b = pt(s0 + 6), e = pt(s0 + 12); let t = Math.atan2(e[0] - b[0], e[2] - b[2]) - Math.atan2(b[0] - a[0], b[2] - a[2]); t = Math.abs(Math.atan2(Math.sin(t), Math.cos(t))); if (t > 0.01) vt = Math.min(vt, Math.max(4.5, Math.sqrt(3 * (6 / t)))); }
        // öndeki araç: güzergâhın 1,9 m yanındaki ilk araç
        const n = Math.max(8, c.speed * c.speed / 8 + 10);
        for (const a of traffic.cars) { if (!a.active || Math.abs(a.y - c.y) > 3) continue; for (let s = 1; s < n; s += 2) { const p = pt(s); if (Math.hypot(p[0] - a.x, p[2] - a.z) < a.W / 2 + 1.5) { vt = Math.min(vt, Math.sqrt(2 * 4 * Math.max(0, s - a.L / 2 - 4))); break; } } }
        press('KeyA', da > 0.025); press('KeyD', da < -0.025); press('KeyW', c.speed < vt - 0.4 && vt > 0.5); press('KeyS', c.speed > vt + 1 || (vt < 0.5 && c.speed > 0.2));
        return Math.sqrt(bd);
      },
      stop() { for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD']) press(k, false); },
    };
  }
  const place = (p) => { const a = p[0], b = p[3] || p[1]; Object.assign(carState, { x: a[0], y: a[1] + 0.1, z: a[2], heading: Math.atan2(b[0] - a[0], b[2] - a[2]), speed: 0, lat: 0, yaw: 0, steer: 0, vy: 0 }); yt.setMode('car'); const g = world.groundAt(a[0], a[2], a[1] + 0.3); if (g && g.road) yt.setCarSeg(g.seg); };
  T.canli = async (id, tag, saniye = 180) => {
    const G = (await gorevler(id)).filter((g) => g.tur !== 'şerit değiştirme'), R = rndOf(77), out = [], W = watcher(), t0 = performance.now(), F = [];
    let carp = 0; const cpl = yt.crash.player; yt.crash.player = (...a) => { const h = cpl(...a); if (h && h.car) carp++; return h; }; // oyuncu aracının trafikle temas adımı (carpisma.js)
    let lt = performance.now();
    try {
      while ((performance.now() - t0) / 1000 < saniye) {
        const g = G[Math.floor(R() * G.length)]; await ready(g.pts[0][0], g.pts[0][2]);
        place(g.pts); for (const a of traffic.cars) if (Math.hypot(a.x - carState.x, a.z - carState.z) < 25) a.active = false;
        W.reset(); const P = pilot(g.pts); yt.afterCar = W.step; const s0 = performance.now(); let son = 'bitti', wait = 0, far = 0; lt = performance.now();
        while (P.kalan > 8) {
          await new Promise((r) => requestAnimationFrame(r)); const now = performance.now(); F.push(now - lt); lt = now;
          const lat = P.tick(); T.progress = `canlı ${id} ${Math.round((now - t0) / 1000)} sn`;
          wait = Math.abs(carState.speed) < 0.3 ? wait + 1 : 0; far = lat > 7 ? far + 1 : 0;
          if (far > 30) { son = 'güzergâhtan çıktı'; break; }
          if (wait > 60 * 45) { son = 'ilerlemiyor'; break; }
          if ((now - s0) / 1000 > 120 || (now - t0) / 1000 > saniye) { son = 'süre'; break; }
        }
        P.stop(); yt.afterCar = null; out.push({ tur: g.tur, ad: g.ad, son, bas: g.pts[0], kalan: Math.round(P.kalan) });
      }
    } finally { yt.afterCar = null; yt.crash.player = cpl; }
    F.sort((a, b) => a - b);
    const res = { bolge: id, ...W.ozet(), surus: out.length, biten: out.filter((o) => o.son === 'bitti').length, cikan: out.filter((o) => !/bitti|süre/.test(o.son)), trafikTemasAdimi: carp, kareOrtMs: r2(F.reduce((a, b) => a + b, 0) / F.length), kareP99Ms: r2(F[Math.floor(F.length * 0.99)]), olay: W.olay, gorevler: out };
    await save(`${tag}-canli-${id}`, res);
    return res;
  };

  // ---------- elle sürüş paneli ----------
  let P = null;
  const ids = Object.keys(BOLGE);
  function panel() {
    const el = document.createElement('div');
    el.id = 'surus-panel';
    el.style.cssText = 'position:fixed;right:14px;top:60px;width:330px;z-index:50;background:rgba(12,18,24,.86);color:#e8eef2;font:13px/1.45 system-ui,sans-serif;padding:12px 14px;border-radius:8px;pointer-events:none;white-space:pre-line';
    document.body.append(el);
    return el;
  }
  function trail(pts) { // yolda güzergâh okları
    const g = new THREE.ConeGeometry(0.45, 1.5, 3); g.rotateX(Math.PI / 2); g.scale(1, 0.12, 1);
    const n = Math.floor(pts.length / 9), m = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0x35d0ff, transparent: true, opacity: 0.75, depthWrite: false }), n), M = new THREE.Matrix4();
    for (let i = 0; i < n; i++) { const a = pts[i * 9], b = pts[Math.min(pts.length - 1, i * 9 + 2)]; M.makeRotationY(Math.atan2(b[0] - a[0], b[2] - a[2])); M.setPosition(a[0], a[1] + 0.12, a[2]); m.setMatrixAt(i, M); }
    m.frustumCulled = false; m.name = 'surus-iz'; scene.add(m); return m;
  }
  const dump = () => P && save(`elle-${P.id}-${P.saat}`, { bolge: BOLGE[P.id].ad, ...P.W.ozet(), gorevler: P.G.map((g, i) => ({ i, tur: g.tur, ad: g.ad, durum: P.durum[i] || 'sürülmedi', bas: g.pts[0] })), elleMaddeler: BOLGE[P.id].elle, isaretler: P.isaret, olay: P.W.olay });
  function draw() {
    if (!P) return;
    const g = P.G[P.i], o = P.W.ozet(), n = Object.values(P.durum).filter((d) => d === 'tamam').length;
    P.el.style.display = P.gizli ? 'none' : '';
    P.el.textContent = `SÜRÜŞ TESTİ · ${BOLGE[P.id].ad}\nGörev ${P.i + 1}/${P.G.length} (${n} tamam): ${g ? g.tur + (g.ad ? ' · ' + g.ad : '') : '-'}\nMavi okları izle; serbest de sürebilirsin.\n\nGözcü: ${o.km} km, ${o.kesin} kesin, ${o.goz} görsel bulgu${P.son ? `\nSon: ${P.son}` : ''}\n\nGözle bakılacaklar:\n• ${BOLGE[P.id].elle.join('\n• ')}\n\nK tamam   J sorun işaretle   I sıradaki görev\nShift+I sıradaki bölge   Y başa dön   U gizle`;
  }
  async function go(i) {
    P.i = ((i % P.G.length) + P.G.length) % P.G.length; const g = P.G[P.i];
    if (P.iz) { scene.remove(P.iz); P.iz.geometry.dispose(); P.iz.material.dispose(); P.iz.dispose(); }
    P.iz = trail(g.pts); P.W.reset();
    place(g.pts); await ready(g.pts[0][0], g.pts[0][2]); place(g.pts); P.W.reset(); draw();
  }
  T.elle = async (id = ids[0]) => {
    if (P) { dump(); yt.afterCar = null; if (P.iz) scene.remove(P.iz); P.el.remove(); P = null; }
    yt.ui.showToast(`Sürüş testi hazırlanıyor: ${BOLGE[id].ad}`);
    const G = await gorevler(id);
    P = { id, G, i: 0, durum: {}, isaret: [], saat: new Date().toISOString().slice(0, 19).replace(/[-:T]/g, ''), el: panel(), son: '', gizli: false };
    P.W = watcher((e) => { P.son = `${e.tur}${e.ek !== '' ? ' (' + e.ek + ')' : ''} ${e.agir === 'kesin' ? '⚠' : ''}`; yt.ui.showToast(`Gözcü: ${P.son}`); draw(); dump(); });
    yt.afterCar = P.W.step;
    await go(0);
    P.timer ||= setInterval(draw, 1000);
  };
  window.addEventListener('keydown', async (e) => {
    if (e.repeat || yt.ui.isPaused()) return;
    if (e.code === 'KeyI') { if (!P) await T.elle(); else if (e.shiftKey) await T.elle(ids[(ids.indexOf(P.id) + 1) % ids.length]); else await go(P.i + 1); } else if (!P) return;
    else if (e.code === 'KeyK') { P.durum[P.i] = P.durum[P.i] === 'sorunlu' ? 'sorunlu' : 'tamam'; dump(); await go(P.i + 1); } else if (e.code === 'KeyJ') { P.isaret.push({ gorev: P.i, x: r2(carState.x), y: r2(carState.y), z: r2(carState.z), yon: r2(carState.heading), hiz: r2(carState.speed), yol: yt.carSeg()?.rd?.way ?? null }); P.durum[P.i] = 'sorunlu'; const m = P.isaret[P.isaret.length - 1]; m.foto = `elle-${P.id}-${P.saat}-isaret${P.isaret.length}.png`; m.saat = new Date().toISOString().slice(11, 19); await shot(m.foto.slice(0, -4)); yt.ui.showToast(`Sorun yeri ${P.isaret.length} kaydedildi: ${m.x}; ${m.z}`); dump(); draw(); } else if (e.code === 'KeyY') await go(P.i); else if (e.code === 'KeyU') { P.gizli = !P.gizli; draw(); }
  });
  const q = new URLSearchParams(location.search).get('surus');
  // ?surus=<bölge>&git=x,z[,yön]: kontrol listesindeki bir noktadan başla (yön radyan, 0 = +z); J aynı biçimde işaretler
  const git = (new URLSearchParams(location.search).get('git') || '').split(',').map(Number);
  T.git = async (x, z, yon = 0) => {
    await ready(x, z); const g = world.groundAt(x, z, 1e4); if (!g) { yt.ui.showToast('Bu noktada zemin yok'); return false; }
    const y = g.y; place([[x, y, z], [x + Math.sin(yon), y, z + Math.cos(yon)]]); P?.W.reset(); yt.ui.showToast(`Konum: ${r2(x)}; ${r2(z)}`); return true;
  };
  if (q !== null) (async () => { while (!yt.isPlaying?.()) await new Promise((r) => setTimeout(r, 400)); await T.elle(BOLGE[q] ? q : ids[0]); if (git.length >= 2 && git.every(Number.isFinite)) await T.git(git[0], git[1], git[2] || 0); })();

  yt.surus = T;
  return T;
}
