// Geliştirme aracı: sabit test noktalarından kare alır ve .shots/<etiket>/ altına kaydeder.
// Yalnızca `npm run dev` ile çalışır (main.js'teki import.meta.env.DEV bloğundan yüklenir).
//
// Kullanım (tarayıcı konsolunda, oyun başladıktan sonra):
//   await __yt.shotAll('once')            → tüm noktalar
//   await __yt.shot('kadikoy-sokak', 'x') → tek nokta
//   __yt.SHOTS                             → nokta listesi
// Karşılaştırma: node scripts/compare-shots.mjs once sonra

import { toXZ } from '../config.js';
import { FAST_TRAVEL_SPOTS } from '../landmarks.js';

const ROAD_K = ['otoyol', 'ana cadde', 'sokak', 'servis/yaşam', 'yaya caddesi', 'patika', 'ray', 'tramvay'];

// tod: config.js TODS sırası (0 gün batımı, 1 gündüz, 2 sis, 3 altın saat, 4 yağmur, 5 gece)
// from/to: [enlem, boylam, yerden yükseklik (m)] — ya da xyz: [x, y, z, yaw, pitch] (mutlak)
export const SHOTS = [
  { name: 'sultanahmet', tod: 1, from: [41.0040, 28.9822, 55], to: [41.0072, 28.9782, 20] },
  { name: 'galata-koprusu', tod: 1, from: [41.0180, 28.9721, 14], to: [41.0256, 28.9741, 30] },
  { name: 'kadikoy-sokak', tod: 1, xyz: [3904.1, 20.2, 1648.6, 0.9505, -0.18] },
  { name: 'kadikoy-gece', tod: 5, xyz: [3904, 140, 1648, 0.95, -0.12] },
  { name: '15-temmuz', tod: 1, from: [41.0468, 29.0228, 14], to: [41.0450, 29.0345, 55] },
  { name: 'levent', tod: 1, from: [41.0745, 29.0040, 45], to: [41.0800, 29.0110, 70] },
  { name: 'bagcilar', tod: 1, from: [41.0360, 28.8530, 45], to: [41.0400, 28.8590, 0] },
  { name: 'beykoz', tod: 1, from: [41.1300, 29.0900, 70], to: [41.1420, 29.1100, 0] },
  // gerçekçi grafik pilotu (Ortaköy meydanı): meydandan köprüye
  { name: 'ortakoy-meydan', tod: 1, from: [41.04800, 29.02702, 1.7], to: [41.04971, 29.02941, 45] },
  // pilot: meydanın batısındaki dükkân cepheleri (yakın)
  { name: 'ortakoy-cephe', tod: 1, from: [41.04800, 29.02678, 1.7], to: [41.04781, 29.02572, 5] },
  { name: 'ortakoy-cami', tod: 1, xyz: [4240, 6, -4570, -2.59, 0.12] }, // denizden Ortaköy Camii
  { name: 'ortakoy-rihtim', tod: 1, xyz: [4140, 6, -4655, 0.25, -0.12] }, // rıhtım, korkuluk, kayıklar
  // yollar: sürücü gözü (1,6 m) ve 18 m yukarıdan; otoyol, ana cadde, sahil yolu, dar sokak, arnavut kaldırımı
  { name: 'yol-otoyol', tod: 1, xyz: [1463, 125.2, -6769.1, 1.5019, -0.05] },
  { name: 'yol-otoyol-ust', tod: 1, xyz: [1451, 141.6, -6769.9, 1.5019, -0.75] },
  { name: 'yol-barbaros', tod: 1, xyz: [2562, 36.4, -4414, -0.1443, -0.05] },
  { name: 'yol-barbaros-ust', tod: 1, xyz: [2563.7, 52.8, -4425.9, -0.1443, -0.75] },
  { name: 'yol-sahil', tod: 1, xyz: [-1871.2, 4, 260.1, 1.8856, -0.05] },
  { name: 'yol-sahil-ust', tod: 1, xyz: [-1882.6, 20.4, 263.8, 1.8856, -0.75] },
  { name: 'yol-kadikoy', tod: 1, xyz: [4224.3, 33.1, 1917, -0.3597, -0.05] },
  { name: 'yol-kadikoy-ust', tod: 1, xyz: [4228.5, 49.5, 1905.8, -0.3597, -0.75] },
  { name: 'yol-bagcilar', tod: 1, xyz: [-10158.4, 102.8, -3611.8, -0.2545, -0.05] },
  { name: 'yol-bagcilar-ust', tod: 1, xyz: [-10154.7, 119.2, -3623.2, -0.2545, -0.75] },
  { name: 'yol-balat', tod: 1, xyz: [-2302.4, 31.7, -2671.8, -2.1112, -0.05] },
  { name: 'yol-balat-ust', tod: 1, xyz: [-2292.5, 48.1, -2665, -2.1112, -0.75] },
  { name: 'yol-kavsak-ust', tod: 1, xyz: [2558.78, 43.1, -4391.2464, -0.1455, -0.5] }, // Barbaros, kavşağa giriş: dur çizgisi, oklar
  // kaldırımlar: yaya gözü (kaldırım ortası, 1,65 m) ve 7 m yukarıdan
  { name: 'kaldirim-sisli', tod: 1, xyz: [743.6482, 120.39, -5594.941, 0.025, -0.14] },
  { name: 'kaldirim-sisli-ust', tod: 1, xyz: [743.5733, 125.6, -5597.9401, 0.025, -0.95] },
  { name: 'kaldirim-kadikoy', tod: 1, xyz: [4094.5149, 19.99, 1765.6577, -1.7449, -0.14] },
  { name: 'kaldirim-kadikoy-ust', tod: 1, xyz: [4097.4695, 25.2, 1766.1775, -1.7449, -0.95] },
  { name: 'kaldirim-bakirkoy', tod: 1, xyz: [-8725.2306, 27.19, 2666.7019, 1.5999, -0.14] },
  { name: 'kaldirim-bakirkoy-ust', tod: 1, xyz: [-8728.2294, 32.4, 2666.7892, 1.5999, -0.95] },
  { name: 'yol-gece', tod: 5, xyz: [2562, 36.4, -4414, -0.1443, -0.05] }, // Barbaros gece: çizgiler, rögar, lamba ışığı
  // Tünel ağızları (world.portals sırası): alt geçitler ve otoyol tüneli, üstten açılı + sürücü gözü
  { name: 'tunel-56', tod: 1, xyz: [1182.1, 81.3, -4362.4, -2.0284, -0.268] }, // Taşkışla Caddesi alt geçidi (Taksim)
  { name: 'tunel-117', tod: 1, xyz: [1454.8, 30.3, -3660.4, -2.0878, -0.268] }, // Dolmabahçe Gazhane Caddesi
  { name: 'tunel-159', tod: 1, xyz: [2920.8, 140.8, -6248.8, -3.0954, -0.268] }, // Barbaros Bulvarı alt geçidi
  { name: 'tunel-128', tod: 1, xyz: [774.2, 99.9, -3827.2, -0.0327, -0.268] }, // Cumhuriyet Caddesi
  { name: 'tunel-8', tod: 1, xyz: [7044.4, 158.2, -1969.8, 1.3608, -0.268] }, // Vecdi Diker Tüneli (otoyol)
  { name: 'tunel-9', tod: 1, xyz: [7769.5, 173.2, -1612.2, -1.7807, -0.268] },
  { name: 'tunel-56-yol', tod: 1, xyz: [1169.6, 70.3, -4357.5, -2.3067, -0.06] },
  { name: 'tunel-8-yol', tod: 1, xyz: [7055.3, 147.2, -1977.6, 1.0825, -0.06] },
  { name: 'tup-28-ic', tod: 1, xyz: [1130.3, 59.9, -4436.5, 3.0194, -0.02] }, // Taşkışla tüpü (ortak gövdeli ikiz) içi
  { name: 'tup-79-ic', tod: 1, xyz: [2945.9, 124.1, -6411.4, -0.2369, -0.02] }, // Barbaros tüpü içi
  { name: 'tup-4-ic', tod: 1, xyz: [7404.3, 148.0, -1792.4, 1.0848, -0.02] }, // Vecdi Diker tüpü içi
  { name: 'kopru-fsm-dogu-yol', tod: 1, xyz: [7747.0, 66, -9526.2, -1.5261, -0.012] }, // FSM Anadolu yakası, kule dibi tabliye
  { name: 'kopru-fsm-dogu-ust', tod: 1, xyz: [7809.8, 100, -9481.9, -1.8022, -0.189] }, // FSM Anadolu kulesi, kuşbakışı
  { name: 'kopru-fsm-bati-ust', tod: 1, xyz: [6412.3, 100, -9397.8, 1.9224, -0.189] }, // FSM Rumeli kulesi, kuşbakışı
  { name: 'kopru-yss-bati-ust', tod: 1, xyz: [10498.9, 115, -22267.9, 1.3656, -0.214] }, // YSS Avrupa kulesi, kuşbakışı
];

// requestAnimationFrame/setTimeout sayfa arka plandayken neredeyse durur; MessageChannel durmaz
const yieldNow = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });

export function installShots(yt) {
  const { world, renderer } = yt;
  // oyun döngüsünü beklemeden n kare çiz
  async function frames(n) { for (let i = 0; i < n; i++) { await yieldNow(); yt.renderNow(); } }

  function pose(s) {
    if (s.xyz) { const [x, y, z, yaw, pitch] = s.xyz; return { x, y, z, yaw, pitch }; }
    const [fx, fz] = toXZ(s.from[0], s.from[1]), [tx, tz] = toXZ(s.to[0], s.to[1]);
    const fy = (world.terrainHeightAt(fx, fz) ?? 0) + s.from[2];
    const ty = (world.terrainHeightAt(tx, tz) ?? 0) + s.to[2];
    const dx = tx - fx, dz = tz - fz;
    return { x: fx, y: fy, z: fz, yaw: Math.atan2(dx, dz), pitch: Math.atan2(ty - fy, Math.hypot(dx, dz)) };
  }

  async function waitLoaded(x, z, timeout = 30000) {
    const t0 = performance.now();
    while (performance.now() - t0 < timeout) {
      if (world.isReadyAt(x, z) && !world.isPending()) return true;
      world.updateTiles(x, z, 40); // oyun karede 5 ms ayırır; hızlı seyahatteki gibi hızlandır
      await frames(1);
    }
    return false;
  }

  // Kareyi çiz ve aynı görevde oku (toBlob tuvalin o anki halini alır)
  const grab = () => new Promise((r) => { yt.renderNow(); renderer.domElement.toBlob(r, 'image/png'); });

  const save = (tag, name, ext, body) => fetch(`/__shots/save?tag=${tag}&name=${name}&ext=${ext}`, { method: 'POST', body });

  // Karşılaştırılabilir kareler için çizim boyutu pencereden bağımsız sabitlenir
  const SIZE = [1280, 720];
  function fixSize() {
    const prev = { pr: renderer.getPixelRatio(), w: innerWidth, h: innerHeight };
    renderer.setPixelRatio(1);
    renderer.setSize(SIZE[0], SIZE[1], false);
    yt.camera.aspect = SIZE[0] / SIZE[1];
    yt.camera.updateProjectionMatrix();
    yt.freezeTime(1000); // bulutlar, su ve rüzgâr her turda aynı
    const wind = yt.env.clouds.uniforms.uWind.value, prevWind = wind.clone();
    wind.set(9000, 4000); // bulut konumu sabit (applyTOD bulutları baştan çizer)
    return () => {
      wind.copy(prevWind);
      yt.freezeTime(null);
      renderer.setPixelRatio(prev.pr);
      renderer.setSize(prev.w, prev.h, false);
      yt.camera.aspect = prev.w / prev.h;
      yt.camera.updateProjectionMatrix();
    };
  }

  async function shot(name, tag = 'son') {
    const restore = fixSize();
    try { return await shotAt(name, tag); } finally { restore(); }
  }

  async function shotAt(name, tag) {
    const s = SHOTS.find((q) => q.name === name);
    if (!s) throw new Error(`Bilinmeyen nokta: ${name}`);
    yt.freezePerf();
    yt.applyTOD(s.tod);
    let p = pose(s);
    yt.fly(p.x, p.y, p.z, p.yaw, p.pitch);
    const ok = await waitLoaded(p.x, p.z);
    p = pose(s); // arazi artık yüklü: yükseklikleri yeniden hesapla
    yt.fly(p.x, p.y, p.z, p.yaw, p.pitch);
    await frames(10);
    await waitLoaded(p.x, p.z, 10000);
    yt.applyTOD(s.tod); // pozlamayı yeni görüntüye göre sıfırla
    await frames(30);
    const png = await grab();
    await save(tag, name, 'png', png);
    const c = renderer.domElement;
    const meta = { name, tod: s.tod, pose: p, loaded: ok, canvas: [c.width, c.height], quality: yt.settings.quality, shadows: yt.settings.shadows, at: new Date().toISOString() };
    await save(tag, name, 'json', JSON.stringify(meta, null, 2));
    return meta;
  }

  async function shotAll(tag = 'son', names = SHOTS.map((s) => s.name), quality = null) {
    const t0 = performance.now(), out = [];
    const prevQ = yt.settings.quality;
    if (quality && quality !== prevQ) { yt.settings.quality = quality; yt.applyGraphicsSettings(); }
    const restore = fixSize();
    try { for (const n of names) out.push(await shotAt(n, tag)); } finally {
      restore();
      if (quality && quality !== prevQ) { yt.settings.quality = prevQ; yt.applyGraphicsSettings(); }
    }
    return { tag, quality: quality || prevQ, seconds: Math.round((performance.now() - t0) / 1000), shots: out.map((m) => `${m.name}${m.loaded ? '' : ' (yükleme zaman aşımı)'}`) };
  }

  // ---- Hızlı seyahat denetimi: haritadaki her noktaya git, aracın nereye konduğunu ölç ----
  // await __yt.checkTravel('once')  → .shots/once/seyahat.json (+ her nokta için araç görüntüsü tp-<id>.png)
  async function travelTo(sp) {
    yt.travel(sp.x, sp.z, sp.viewX, sp.viewZ, '');
    const t0 = performance.now();
    while (yt.isTraveling() && performance.now() - t0 < 30000) { yt.step(1 / 60); await yieldNow(); }
    return !yt.isTraveling();
  }

  function inspect(sp) {
    const c = yt.carState, h = c.heading;
    // aracın üzerinde durduğu yol: 6 m içinde, aracın yönüne paralel (±15°) en yakın taşıt yolu
    // (en yakın yol bazen paralel bir servis aralığı ya da üst üste binen yaya yolu çıkıyor)
    const fx = Math.sin(h), fz = Math.cos(h);
    let s = null, sd = 6;
    for (const q of world.collectSegments(c.x, c.z, 60, (q) => q.k <= 3)) {
      if (Math.abs(q.dx * fz - q.dz * fx) > 0.26) continue;
      const tt = Math.max(0, Math.min(q.len, (c.x - q.ax) * q.dx + (c.z - q.az) * q.dz));
      const d = Math.hypot(c.x - q.ax - q.dx * tt, c.z - q.az - q.dz * tt);
      if (d < sd) { sd = d; s = q; }
    }
    // yanlarda bina: aracın sağına/soluna 2,5 ve 4 m'de bina var mı
    const rx = Math.cos(h), rz = -Math.sin(h), y = c.y + 1;
    const side = (sg) => [2.5, 4].some((d) => world.hitsBuilding(c.x + rx * d * sg, c.z + rz * d * sg, y, true));
    const walls = (side(1) ? 1 : 0) + (side(-1) ? 1 : 0);
    const k = s ? s.k : -1;
    const sorun = [];
    if (k >= 3) sorun.push(ROAD_K[k] || `k${k}`);
    if (s && s.w < 5) sorun.push(`dar (${s.w.toFixed(1)} m)`);
    if (walls === 2) sorun.push('iki yan bina');
    return { id: sp.id, yol: s ? ROAD_K[k] : 'yok', k, genislik: s ? +s.w.toFixed(1) : null, uzaklik: Math.round(Math.hypot(c.x - sp.x, c.z - sp.z)), sokak: s?.name || '', sorun: sorun.join(', ') };
  }

  async function checkTravel(tag = 'seyahat', { images = true } = {}) {
    const restore = fixSize();
    const rows = [];
    try {
      for (const sp of FAST_TRAVEL_SPOTS) {
        const ok = await travelTo(sp);
        await frames(30); // kamera arabanın arkasına otursun
        const r = ok ? inspect(sp) : { id: sp.id, yol: 'zaman aşımı', sorun: 'zaman aşımı' };
        rows.push(r);
        if (images) await save(tag, `tp-${sp.id}`, 'png', await grab());
      }
    } finally { restore(); }
    await save(tag, 'seyahat', 'json', JSON.stringify(rows, null, 2));
    const bad = rows.filter((r) => r.sorun);
    return { toplam: rows.length, sorunlu: bad.length, sorunlar: bad.map((r) => `${r.id}: ${r.sorun}`) };
  }

  // ---- Performans ölçümü ----
  // Tarayıcının kare zamanlayıcısından bağımsız: her kare elle çalıştırılır (yt.frame), GPU süresi zamanlayıcı sorgusuyla,
  // CPU süresi performance.now ile ölçülür. Sonuç "bu kare en fazla kaç FPS'e izin verir" sorusunu cevaplar.
  //   await __yt.profile('etiket')  → .shots/perf/<etiket>.json
  const gl = renderer.getContext(), tq = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const QUALITY_OPTS = {
    high: { ao: true, ssr: true, bloom: true, shafts: true, samples: 4 },
    medium: { ao: true, ssr: false, bloom: true, shafts: true, samples: 2 },
    low: { ao: false, ssr: false, bloom: true, shafts: false, samples: 0 },
  };
  const stat = (a) => {
    if (!a.length) return null;
    const s = [...a].sort((x, y) => x - y);
    return { ort: +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2), p95: +s[Math.min(s.length - 1, Math.floor(s.length * 0.95))].toFixed(2) };
  };

  let clock = 0;
  async function measure(n = 60, warm = 20) {
    const cpu = [], qs = [];
    for (let i = 0; i < warm + n; i++) {
      await yieldNow();
      clock += 1000 / 60;
      const q = tq && i >= warm ? gl.createQuery() : null;
      if (q) gl.beginQuery(tq.TIME_ELAPSED_EXT, q);
      const c0 = performance.now();
      yt.frame(clock);
      if (i >= warm) cpu.push(performance.now() - c0);
      if (q) { gl.endQuery(tq.TIME_ELAPSED_EXT); qs.push(q); }
    }
    const gpu = [];
    for (const q of qs) {
      for (let k = 0; k < 500 && !gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE); k++) await yieldNow();
      if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) && !gl.getParameter(tq.GPU_DISJOINT_EXT)) gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(q);
    }
    const info = renderer.info.render;
    const c = stat(cpu), g = stat(gpu);
    const frameMs = Math.max(c.ort, g ? g.ort : 0);
    return { cpu: c, gpu: g, fps: Math.round(1000 / frameMs), cizim: info.calls, ucgen: info.triangles };
  }

  let PSIZE = [1920, 1080];
  function setQuality(q, extra = {}) {
    yt.settings.quality = q;
    yt.applyGraphicsSettings();
    Object.assign(yt.post.opts, QUALITY_OPTS[q], extra.post || {});
    renderer.setPixelRatio(1);
    renderer.setSize(PSIZE[0], PSIZE[1], false);
    yt.camera.aspect = PSIZE[0] / PSIZE[1];
    yt.camera.updateProjectionMatrix();
  }

  async function goTo(name) {
    const s = SHOTS.find((q) => q.name === name);
    yt.applyTOD(s.tod);
    let p = pose(s);
    yt.fly(p.x, p.y, p.z, p.yaw, p.pitch);
    await waitLoaded(p.x, p.z);
    p = pose(s);
    yt.fly(p.x, p.y, p.z, p.yaw, p.pitch);
    await waitLoaded(p.x, p.z, 10000);
    for (let i = 0; i < 40; i++) { world.updateTiles(p.x, p.z, 40); await yieldNow(); } // uzak sektörler de gelsin
    yt.applyTOD(s.tod);
  }

  // Efektler: her biri temel (yüksek) ayardan tek bir şeyi kapatır
  const ABLATE = {
    'ao kapalı': { post: { ao: false } },
    'ssr kapalı': { post: { ssr: false } },
    'bloom kapalı': { post: { bloom: false } },
    'ışık huzmesi kapalı': { post: { shafts: false } },
    'msaa kapalı': { post: { samples: 0 } },
    'gölge kapalı': { shadows: false },
    'gölge 2048': { shadowSize: 2048 },
    'trafik+yaya yok': { crowd: true },
  };

  async function profile(tag = 'perf', { qualities = ['high', 'medium', 'low'], points = SHOTS.map((s) => s.name), ablatePoints = ['sultanahmet', '15-temmuz', 'kadikoy-gece'], size = [1920, 1080] } = {}) {
    PSIZE = size;
    const keep = { q: yt.settings.quality, sh: yt.settings.shadows, td: yt.settings.trafficDensity, cd: yt.settings.crowdDensity, pr: renderer.getPixelRatio() };
    yt.freezePerf();
    yt.freezeTime(1000);
    yt.pauseLoop(true);
    clock = performance.now(); // oyunun son kare zamanından ileri (dt eksi olmasın)
    const out = { gpuSorgu: !!tq, boyut: size, kalite: {}, efekt: {} };
    try {
      for (const name of points) {
        await goTo(name);
        for (const q of qualities) {
          setQuality(q);
          (out.kalite[q] ||= {})[name] = await measure();
        }
      }
      for (const name of ablatePoints) {
        await goTo(name);
        setQuality('high');
        const base = await measure();
        const row = { temel: base };
        for (const [label, cfg] of Object.entries(ABLATE)) {
          if (cfg.shadows === false) { yt.settings.shadows = false; }
          if (cfg.crowd) { yt.settings.trafficDensity = 0; yt.settings.crowdDensity = 0; }
          setQuality('high', cfg);
          if (cfg.shadowSize) { yt.sun.shadow.mapSize.setScalar(cfg.shadowSize); if (yt.sun.shadow.map) { yt.sun.shadow.map.dispose(); yt.sun.shadow.map = null; } }
          const r = await measure();
          row[label] = { ...r, gpuKazanc: base.gpu && r.gpu ? +(base.gpu.ort - r.gpu.ort).toFixed(2) : null, cpuKazanc: +(base.cpu.ort - r.cpu.ort).toFixed(2) };
          yt.settings.shadows = keep.sh; yt.settings.trafficDensity = keep.td; yt.settings.crowdDensity = keep.cd;
          setQuality('high');
        }
        out.efekt[name] = row;
      }
    } finally {
      yt.settings.quality = keep.q; yt.settings.shadows = keep.sh; yt.settings.trafficDensity = keep.td; yt.settings.crowdDensity = keep.cd;
      yt.applyGraphicsSettings();
      renderer.setSize(innerWidth, innerHeight, false);
      yt.camera.aspect = innerWidth / innerHeight;
      yt.camera.updateProjectionMatrix();
      yt.freezeTime(null);
      yt.pauseLoop(false);
    }
    await save('perf', tag, 'json', JSON.stringify(out, null, 2));
    return out;
  }

  // ---- Kare içi GPU dökümü: her renderer.render çağrısı ayrı ölçülür ----
  //   await __yt.breakdown('bagcilar') → [{gecis, ms, adet}] (ms = kare başına ortalama)
  // hide: (nesne) => true ise o nesne ölçüm boyunca gizlenir (ör. bir grubun maliyetini ayırmak için)
  async function breakdown(name, { n = 40, quality = 'high', hide = null } = {}) {
    const hidden = [];
    const keep = { q: yt.settings.quality };
    yt.freezePerf(); yt.freezeTime(1000); yt.pauseLoop(true);
    clock = performance.now();
    const orig = renderer.render;
    const acc = new Map(), pend = [];
    let on = false;
    renderer.render = function (sc, cam) {
      if (!on) return orig.call(this, sc, cam);
      const rt = this.getRenderTarget();
      const nm = sc === yt.scene ? 'ana sahne (+gölge)' : sc.name || (sc.children[0]?.material?.name) || sc.children[0]?.material?.type || sc.type;
      const key = `${nm} → ${rt ? `${rt.width}x${rt.height}` : 'ekran'}`;
      const q = gl.createQuery();
      gl.beginQuery(tq.TIME_ELAPSED_EXT, q);
      orig.call(this, sc, cam);
      gl.endQuery(tq.TIME_ELAPSED_EXT);
      pend.push([key, q]);
    };
    try {
      await goTo(name);
      setQuality(quality);
      for (let i = 0; i < 20; i++) { await yieldNow(); clock += 1000 / 60; yt.frame(clock); }
      if (hide) yt.scene.traverse((o) => { if (o.visible && hide(o)) { o.visible = false; hidden.push(o); } });
      for (let i = 0; i < 5; i++) { await yieldNow(); clock += 1000 / 60; yt.frame(clock); }
      on = true;
      for (let i = 0; i < n; i++) { await yieldNow(); clock += 1000 / 60; yt.frame(clock); }
      on = false;
      for (const [key, q] of pend) {
        for (let k = 0; k < 500 && !gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE); k++) await yieldNow();
        const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
        const e = acc.get(key) || acc.set(key, { ms: 0, adet: 0 }).get(key);
        e.ms += ms; e.adet++;
        gl.deleteQuery(q);
      }
    } finally {
      for (const o of hidden) o.visible = true;
      renderer.render = orig;
      yt.settings.quality = keep.q; yt.applyGraphicsSettings();
      renderer.setSize(innerWidth, innerHeight, false);
      yt.camera.aspect = innerWidth / innerHeight; yt.camera.updateProjectionMatrix();
      yt.freezeTime(null); yt.pauseLoop(false);
    }
    const rows = [...acc].map(([k, v]) => ({ gecis: k, ms: +(v.ms / n).toFixed(2), adet: +(v.adet / n).toFixed(1) })).sort((a, b) => b.ms - a.ms);
    return { toplam: +rows.reduce((s, r) => s + r.ms, 0).toFixed(2), rows };
  }

  // ---- Kasma testi: kamera düz bir çizgide sabit hızla gider, her kare aşama aşama ölçülür (CPU) ----
  //   await __yt.drive({ name: 'yol-sahil', speed: 25, secs: 30 }) → p50/p95/p99, uzun kareler ve sebepleri
  // Karo adımları world.stepLog'dan (6 ms'yi aşan adımlar, aşama adıyla) gelir.
  async function drive({ name = 'yol-sahil', x, z, yaw, speed = 25, secs = 30, preload = true } = {}) {
    if (name && x === undefined) { const s = SHOTS.find((q) => q.name === name); [x, , z, yaw] = s.xyz; }
    const ph = {}, un = [];
    const wrap = (o, k, key) => { if (!o || typeof o[k] !== 'function') return; const f = o[k]; o[k] = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { ph[key] += performance.now() - t; } }; un.push(() => { o[k] = f; }); };
    const K = ['karo', 'cim', 'lamba', 'cevre', 'hud', 'trafik', 'yaya', 'tramvay', 'post'];
    wrap(world, 'updateTiles', 'karo'); wrap(world, 'updateGrass', 'cim'); wrap(yt.lampMap, 'update', 'lamba'); wrap(yt.env, 'update', 'cevre');
    wrap(yt.ui, 'updateHUD', 'hud'); wrap(yt.traffic, 'update', 'trafik'); wrap(yt.cityLife, 'update', 'yaya'); wrap(yt.trams, 'update', 'tramvay'); wrap(yt.post, 'render', 'post');
    const dx = -Math.sin(yaw), dz = -Math.cos(yaw), ground = (px, pz) => (world.terrainHeightAt(px, pz) ?? 0) + 2.5;
    const frames = [];
    yt.pauseLoop(true);
    try {
      yt.fly(x, ground(x, z), z, yaw, -0.08);
      if (preload) { for (let i = 0; i < 900 && world.isPending(); i++) { await yieldNow(); yt.frame(performance.now()); } for (let i = 0; i < 30; i++) { await yieldNow(); yt.frame(performance.now()); } }
      world.stepLog.length = 0;
      let clk = performance.now();
      const N = Math.round(secs * 60);
      for (let i = 0; i < N; i++) {
        const px = x + (dx * speed * i) / 60, pz = z + (dz * speed * i) / 60;
        yt.fly(px, ground(px, pz), pz, yaw, -0.08);
        for (const k of K) ph[k] = 0;
        await yieldNow();
        const p0 = renderer.info.programs.length, s0 = world.stepLog.length;
        const t0 = performance.now();
        clk += 1000 / 60;
        yt.frame(clk);
        const f = { i, ms: +(performance.now() - t0).toFixed(1) };
        for (const k of K) f[k] = +ph[k].toFixed(1);
        f.diger = +(f.ms - K.reduce((s, k) => s + ph[k], 0)).toFixed(1);
        f.yeniProgram = renderer.info.programs.length - p0;
        f.adim = world.stepLog.slice(s0).map((s) => s.join(' ')).join(', ');
        frames.push(f);
      }
    } finally {
      un.forEach((f) => f());
      yt.pauseLoop(false);
    }
    const ms = frames.map((f) => f.ms).sort((a, b) => a - b), pct = (q) => ms[Math.min(ms.length - 1, Math.floor(ms.length * q))];
    const ort = {};
    for (const k of [...K, 'diger']) ort[k] = +(frames.reduce((s, f) => s + f[k], 0) / frames.length).toFixed(2);
    const adimlar = {};
    for (const [s, v] of world.stepLog) { const e = (adimlar[s] ||= { adet: 0, enUzun: 0 }); e.adet++; e.enUzun = Math.max(e.enUzun, v); }
    const strip = (f) => Object.fromEntries(Object.entries(f).filter(([, v]) => v !== 0 && v !== ''));
    return {
      kare: frames.length, p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), enUzun: ms[ms.length - 1],
      uzun33: frames.filter((f) => f.ms > 33).length, uzun50: frames.filter((f) => f.ms > 50).length, ort, adimlar,
      enUzunKareler: [...frames].sort((a, b) => b.ms - a.ms).slice(0, 12).map(strip),
    };
  }

  // ---- Araç olayları testi: iç/yakın/dış kamera, iniş, biniş (iki tur). İlk turda donma = ilk görünüşte gölgelendirici derleme ----
  //   await __yt.vehicleEvents() → her olay için en uzun kare (ms) ve yeni derlenen program sayısı
  async function vehicleEvents() {
    let clk = performance.now();
    const run = async (n) => {
      let max = 0, progs = 0;
      for (let i = 0; i < n; i++) {
        await yieldNow();
        const p0 = renderer.info.programs.length, t0 = performance.now();
        clk += 1000 / 60;
        yt.frame(clk);
        max = Math.max(max, performance.now() - t0);
        progs += renderer.info.programs.length - p0;
      }
      return { enUzunKare: Math.round(max), yeniProgram: progs };
    };
    const res = {};
    yt.pauseLoop(true);
    try {
      yt.setMode('car'); yt.setCamMode(0);
      for (let i = 0; i < 900 && world.isPending(); i++) { await yieldNow(); clk += 1000 / 60; yt.frame(clk); }
      res.taban = await run(60);
      for (const r of [1, 2]) {
        yt.setCamMode(2); res[`ic-kamera-${r}`] = await run(45);
        yt.setCamMode(1); res[`yakin-kamera-${r}`] = await run(45);
        yt.setCamMode(0); res[`dis-kamera-${r}`] = await run(45);
        yt.toggleVehicleMode(); res[`inis-${r}`] = await run(90);
        yt.toggleVehicleMode(); res[`binis-${r}`] = await run(150);
      }
    } finally {
      yt.pauseLoop(false);
    }
    return res;
  }

  Object.assign(yt, { SHOTS, shot, shotAll, checkTravel, profile, measure, breakdown, drive, vehicleEvents });

  // Geliştirme otomasyonu: ?autorun=suite:<etiket> veya ?autorun=profile:<etiket>
  const auto = new URLSearchParams(location.search).get('autorun');
  if (auto) {
    (async () => {
      const box = document.createElement('pre');
      box.id = 'yt-autorun';
      box.style.cssText = 'position:fixed;top:8px;left:8px;z-index:99999;background:rgba(0,0,0,.85);color:#0f0;padding:8px 12px;font:12px/1.4 monospace;max-width:90vw;max-height:80vh;overflow:auto;pointer-events:none';
      box.textContent = `AUTORUN_STARTING: ${auto}`;
      document.body.appendChild(box);
      try {
        await yt.boot();
        const [cmd, tag = 'auto'] = auto.split(':');
        const res = {};
        if (cmd === 'profile') {
          box.textContent = `RUNNING profile(${tag})...`;
          res.profile = await profile(tag, { ablatePoints: [] });
        } else if (cmd === 'shots') {
          box.textContent = `RUNNING shotAll(${tag})...`;
          res.shots = await shotAll(tag);
        } else if (cmd === 'taxi') {
          box.textContent = `RUNNING taxi showcase(${tag})...`;
          const restore = fixSize();
          try {
            yt.freezePerf();
            await yt.playerCar.setVehicle('taxi');
            const c = yt.carState, h = c.heading;
            const fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
            // Korkuluktan şeridin ortasına çek (temiz vitrin kadrajı)
            c.x += rx * 2.4; c.z += rz * 2.4;
            yt.playerCar.root.position.set(c.x, c.y, c.z);
            const lookCar = (ox, oy, oz, tx = 0, ty = 0.72, tz = 0) => {
              const cx = c.x + rx * ox + fx * oz, cy = c.y + oy, cz = c.z + rz * ox + fz * oz;
              const lx = c.x + rx * tx + fx * tz, ly = c.y + ty, lz = c.z + rz * tx + fz * tz;
              const dx = lx - cx, dz = lz - cz;
              yt.fly(cx, cy, cz, Math.atan2(dx, dz), Math.atan2(ly - cy, Math.hypot(dx, dz)));
            };
            // 1) Altın saat önden 3/4 yakın plan
            yt.applyTOD(3);
            yt.playerCar.updateVisuals(0, 0.35, false, false, 0.2, 0.016, 0);
            lookCar(2.6, 1.45, 3.6, 0, 0.72, 0.15);
            await frames(25);
            await save(tag, 'front34', 'png', await grab());
            // 2) Arkadan 3/4 yakın plan (fren lambaları açık)
            yt.playerCar.updateVisuals(0, 0, true, false, 0.2, 0.016, 0);
            lookCar(-2.5, 1.45, -3.5, 0, 0.72, -0.15);
            await frames(20);
            await save(tag, 'rear34', 'png', await grab());
            // 3) Ön sol jant + fren diski + kırmızı kaliper yakın plan
            yt.playerCar.updateVisuals(0, 0.22, false, false, 0, 0.016, 0);
            lookCar(1.65, 0.48, 1.65, 0.74, 0.34, 1.35);
            await frames(20);
            await save(tag, 'wheel', 'png', await grab());
            // 4) Gece önden 3/4 (farlar + yola düşen çift far huzmesi + ışıklı TAKSİ tepeliği)
            yt.applyTOD(5);
            yt.playerCar.updateVisuals(0, 0.25, true, false, 1.3, 0.016, 0);
            yt.G.uHeadPow.value = 1.3;
            lookCar(2.9, 1.55, 4.1, 0, 0.70, 0.4);
            await frames(25);
            await save(tag, 'night', 'png', await grab());
            // 5) 1. şahıs kokpit kamerası (canlı taksimetre, krom direksiyon, kadran)
            yt.applyTOD(3);
            yt.setMode('car');
            yt.setCamMode(2);
            await frames(25);
            await save(tag, 'cockpit', 'png', await grab());
          } finally { restore(); }
        } else if (cmd === 'hero5') {
          box.textContent = `RUNNING 5 real studio hero cars showcase(${tag})...`;
          const restore = fixSize();
          const prevTraffic = yt.settings.trafficDensity;
          try {
            yt.freezePerf();
            yt.settings.trafficDensity = 0;
            const c = yt.carState, h = c.heading;
            const fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
            c.x += rx * 2.4; c.z += rz * 2.4;
            yt.playerCar.root.position.set(c.x, c.y, c.z);
            yt.applyTOD(3);
            const lookCar = (ox, oy, oz, tx = 0, ty = 0.72, tz = 0) => {
              const cx = c.x + rx * ox + fx * oz, cy = c.y + oy, cz = c.z + rz * ox + fz * oz;
              const lx = c.x + rx * tx + fx * tz, ly = c.y + ty, lz = c.z + rz * tx + fz * tz;
              const dx = lx - cx, dz = lz - cz;
              yt.fly(cx, cy, cz, Math.atan2(dx, dz), Math.atan2(ly - cy, Math.hypot(dx, dz)));
            };
            const list = ['taxi', 'egea', 'leon', 'polo', 'astra', 'dolmus', 'crafter'];
            for (const t of list) {
              box.textContent = `HERO SHOWCASE: ${t}...`;
              await yt.playerCar.setVehicle(t);
              yt.playerCar.updateVisuals(0, 0.28, false, false, 0.3, 0.12, 0);
              const sp = yt.playerCar.spec;
              const d = Math.max(3.4, sp.L * 0.78);
              const camH = Math.max(1.30, sp.H * 0.88);
              const tgtY = sp.H * 0.45;
              lookCar(d * 0.72, camH, d * 0.95, 0, tgtY, sp.L * 0.04);
              await frames(16);
              await save(tag, `${t}-front`, 'png', await grab());
              yt.playerCar.updateVisuals(0, 0, true, false, 0.3, 0.12, 0);
              lookCar(-d * 0.70, camH, -d * 0.95, 0, tgtY, -sp.L * 0.04);
              await frames(14);
              await save(tag, `${t}-rear`, 'png', await grab());
            }
          } finally { yt.settings.trafficDensity = prevTraffic; restore(); }
        } else if (cmd === 'hq') {
          box.textContent = `RUNNING HQ 10-car pack showcase(${tag})...`;
          const restore = fixSize();
          const prevTraffic = yt.settings.trafficDensity;
          try {
            yt.freezePerf();
            yt.settings.trafficDensity = 0;
            const c = yt.carState, h = c.heading;
            const fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
            c.x += rx * 2.4; c.z += rz * 2.4;
            yt.playerCar.root.position.set(c.x, c.y, c.z);
            yt.applyTOD(3);
            const lookCar = (ox, oy, oz, tx = 0, ty = 0.72, tz = 0) => {
              const cx = c.x + rx * ox + fx * oz, cy = c.y + oy, cz = c.z + rz * ox + fz * oz;
              const lx = c.x + rx * tx + fx * tz, ly = c.y + ty, lz = c.z + rz * tx + fz * tz;
              const dx = lx - cx, dz = lz - cz;
              yt.fly(cx, cy, cz, Math.atan2(dx, dz), Math.atan2(ly - cy, Math.hypot(dx, dz)));
            };
            // Tüm 10 benzersiz HQ sanatçı modelini temsil eden araçları çek!
            const showcase = ['taxi', 'bmw3', 'leon', 'clio', 'coupe', 'super', 'togg', 'range', 'ranger', 'siyahtaksi', 'octavia', 'polis'];
            for (const t of showcase) {
              box.textContent = `HQ SHOWCASE: ${t}...`;
              await yt.playerCar.setVehicle(t);
              yt.playerCar.updateVisuals(0, 0.28, false, false, 0.3, 0.12, 0);
              const sp = yt.playerCar.spec;
              const d = Math.max(3.4, sp.L * 0.78);
              const camH = Math.max(1.30, sp.H * 0.90);
              const tgtY = sp.H * 0.45;
              lookCar(d * 0.72, camH, d * 0.95, 0, tgtY, sp.L * 0.04);
              await frames(14);
              await save(tag, `${t}-front`, 'png', await grab());
              yt.playerCar.updateVisuals(0, 0, true, false, 0.3, 0.12, 0);
              lookCar(-d * 0.70, camH, -d * 0.95, 0, tgtY, -sp.L * 0.04);
              await frames(12);
              await save(tag, `${t}-rear`, 'png', await grab());
            }
          } finally { yt.settings.trafficDensity = prevTraffic; restore(); }
        } else if (cmd === 'fleet') {
          box.textContent = `RUNNING fleet AAA showcase(${tag})...`;
          const restore = fixSize();
          const prevTraffic = yt.settings.trafficDensity;
          try {
            yt.freezePerf();
            yt.settings.trafficDensity = 0;
            const c = yt.carState, h = c.heading;
            const fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
            c.x += rx * 2.4; c.z += rz * 2.4;
            yt.playerCar.root.position.set(c.x, c.y, c.z);
            yt.applyTOD(3);
            const lookCar = (ox, oy, oz, tx = 0, ty = 0.72, tz = 0) => {
              const cx = c.x + rx * ox + fx * oz, cy = c.y + oy, cz = c.z + rz * ox + fz * oz;
              const lx = c.x + rx * tx + fx * tz, ly = c.y + ty, lz = c.z + rz * tx + fz * tz;
              const dx = lx - cx, dz = lz - cz;
              yt.fly(cx, cy, cz, Math.atan2(dx, dz), Math.atan2(ly - cy, Math.hypot(dx, dz)));
            };
            // 1) Önce katalogdaki TÜM 34 aracın hatasız yüklendiğini doğrula
            const { CATALOG } = await import('../vehicleModels.js');
            const allTypes = Object.keys(CATALOG);
            const featured = ['bmw3', 'mercedes', 'togg', 'polis', 'polissuv', 'ambulans', 'bus', 'super', 'range', 'dolmus', 'tucson', 'ranger'];
            let ok = 0;
            for (const t of allTypes) {
              box.textContent = `VERIFYING ${t} (${++ok}/${allTypes.length})...`;
              await yt.playerCar.setVehicle(t);
              yt.playerCar.updateVisuals(0, 0.25, false, false, 0.4, 0.12, 0);
              if (featured.includes(t)) {
                const sp = yt.playerCar.spec;
                const d = Math.max(3.6, sp.L * 0.78);
                const camH = Math.max(1.35, sp.H * 0.92);
                const tgtY = sp.H * 0.48;
                lookCar(d * 0.72, camH, d * 0.95, 0, tgtY, sp.L * 0.04);
                await frames(14);
                await save(tag, `${t}-front`, 'png', await grab());
                yt.playerCar.updateVisuals(0, 0, true, false, 0.4, 0.12, 0);
                lookCar(-d * 0.70, camH, -d * 0.95, 0, tgtY, -sp.L * 0.04);
                await frames(12);
                await save(tag, `${t}-rear`, 'png', await grab());
              } else {
                await frames(2);
              }
            }
            res.verified = allTypes.length;
          } finally { yt.settings.trafficDensity = prevTraffic; restore(); }
        } else if (cmd === 'suite') {
          box.textContent = `RUNNING profile(${tag}-1)...`;
          const p1 = await profile(`${tag}-1`, { ablatePoints: [] });
          box.textContent = `RUNNING profile(${tag}-2)...`;
          const p2 = await profile(`${tag}-2`, { ablatePoints: [] });
          box.textContent = `RUNNING shotAll(${tag}-high, high)...`;
          const sH = await shotAll(`${tag}-high`, undefined, 'high');
          box.textContent = `RUNNING shotAll(${tag}-med, medium)...`;
          const sM = await shotAll(`${tag}-med`, undefined, 'medium');
          res.p1 = p1.kalite; res.p2 = p2.kalite; res.sH = sH; res.sM = sM;
        }
        document.title = 'YT_AUTORUN_DONE';
        box.textContent = `AUTORUN_DONE: ${auto}`;
      } catch (e) {
        document.title = 'YT_AUTORUN_ERROR';
        box.textContent = `AUTORUN_ERROR: ${e?.stack || e}`;
      }
    })();
  }
}
