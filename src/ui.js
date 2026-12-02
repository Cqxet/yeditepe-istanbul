import { RADIO_STATIONS, NEIGHBORHOODS, saveSettings } from './config.js';
import { LANDMARKS, FAST_TRAVEL_SPOTS } from './landmarks.js';
import { CATALOG } from './vehicleModels.js';

const POI_COLORS = {
  tram: '#38bdf8',
  ferry: '#22d3ee',
  landmark: '#f4b73a',
  culture: '#c084fc',
  food: '#fb923c',
  hotel: '#f472b6',
  shop: '#4ade80',
  service: '#94a3b8',
};

export function createUI({ settings, audio, onSettingsChange, onFastTravel, onToggleTod, onPauseChange, getMapImage }) {
  const hudLayer = document.getElementById('hud-layer');
  const miniCanvas = document.getElementById('minimap-canvas');
  const miniCtx = miniCanvas.getContext('2d');
  const northEl = document.getElementById('minimap-north');
  const streetEl = document.getElementById('hud-street');
  const districtEl = document.getElementById('hud-district');
  const speedEl = document.getElementById('hud-speed');
  const gearEl = document.getElementById('hud-gear');
  const rpmEl = document.getElementById('hud-rpm');
  const fadeEl = document.getElementById('fade');
  const speedBox = document.getElementById('hud-speed-box');
  const modeBadge = document.getElementById('hud-mode-badge');
  const todBadge = document.getElementById('btn-tod');
  const radioBanner = document.getElementById('radio-banner');
  const radioDot = document.getElementById('radio-dot');
  const radioNameEl = document.getElementById('radio-banner-name');
  const radioMetaEl = document.getElementById('radio-banner-meta');
  const promptPill = document.getElementById('prompt-pill');
  const toastEl = document.getElementById('toast-msg');
  const binoOverlay = document.getElementById('binocular-overlay');
  const binoText = document.getElementById('bino-zoom-text');

  // Radyo çarkı
  const wheelOverlay = document.getElementById('radio-wheel');
  const wheelRing = document.getElementById('wheel-ring');
  const wheelCenterTitle = document.getElementById('wheel-center-title');
  const wheelCenterSub = document.getElementById('wheel-center-sub');
  const wheelButtons = [];

  // Hızlı Garaj / Araç Seçici (G)
  const garageModal = document.getElementById('garage-modal');
  const garageGrid = document.getElementById('garage-grid');
  const garageBtn = document.getElementById('btn-garage');
  const garageCloseBtn = document.getElementById('btn-garage-close');
  const garageCards = new Map();

  function buildGarageGrid() {
    if (!garageGrid) return;
    garageGrid.innerHTML = '';
    garageCards.clear();
    // Önce HQ PBR araçlar, ardından ticari/özel araçlar
    const entries = Object.entries(CATALOG).sort((a, b) => (b[1].hq ? 1 : 0) - (a[1].hq ? 1 : 0));
    for (const [key, v] of entries) {
      const btn = document.createElement('button');
      btn.className = 'g-item' + (settings.vehicleStyle === key ? ' active' : '');
      const colHex = '#' + (v.colors?.[0] ?? 0xf2b01e).toString(16).padStart(6, '0');
      btn.innerHTML = `<div class="g-row"><span class="g-name">${v.name}</span><span class="g-dot" style="background:${colHex}"></span></div><div class="g-meta"><span>${v.vmax} km/h · ${v.kw} kW</span>${v.hq ? '<span class="g-hq">HQ PBR</span>' : ''}</div>`;
      btn.addEventListener('click', () => {
        settings.vehicleStyle = key;
        saveSettings(settings);
        const sel = document.getElementById('s-vehicle');
        if (sel) sel.value = key;
        for (const [k, el] of garageCards) el.classList.toggle('active', k === key);
        onSettingsChange('vehicleStyle', key);
        setGarageOpen(false);
      });
      garageGrid.appendChild(btn);
      garageCards.set(key, btn);
    }
  }
  function setGarageOpen(open) {
    if (!garageModal) return;
    if (open) {
      for (const [k, el] of garageCards) el.classList.toggle('active', k === settings.vehicleStyle);
    }
    garageModal.classList.toggle('open', open);
  }
  buildGarageGrid();
  if (garageBtn) garageBtn.addEventListener('click', () => setGarageOpen(true));
  if (garageCloseBtn) garageCloseBtn.addEventListener('click', () => setGarageOpen(false));
  if (garageModal) garageModal.addEventListener('click', (e) => { if (e.target === garageModal) setGarageOpen(false); });

  // Duraklatma / Harita / Ayarlar
  const pauseMenu = document.getElementById('pause-menu');
  const mapView = document.getElementById('pause-map-view');
  const settingsView = document.getElementById('pause-settings-view');
  const tabMapBtn = document.getElementById('tab-map');
  const tabSettingsBtn = document.getElementById('tab-settings');
  const mapCanvas = document.getElementById('full-map-canvas');
  const mapCtx = mapCanvas.getContext('2d');
  const legendBox = document.getElementById('map-legend');
  const spotsBar = document.getElementById('map-spots-bar');

  let paused = false;
  let pauseTab = 'map';
  let radioBannerTimer = null;
  let toastTimer = null;
  let waypoint = null; // { x, z }
  let cachedOverview = null;
  let lastPlayerState = { x: 0, z: 0, heading: 0, carX: 0, carZ: 0, mode: 'car' };

  // Harita kamera durumu (pan & zoom)
  const mapCam = { x: -120, z: -980, scale: 0.24, dragging: false, lx: 0, ly: 0 };

  // ---------- Radyo Çarkı Kurulumu ----------
  function buildRadioWheel() {
    wheelButtons.length = 0;
    wheelRing.querySelectorAll('.wheel-item').forEach((n) => n.remove());
    const count = RADIO_STATIONS.length;
    RADIO_STATIONS.forEach((st, idx) => {
      const angle = (idx / count) * Math.PI * 2 - Math.PI / 2;
      const btn = document.createElement('button');
      btn.className = 'wheel-item';
      const rPct = 39;
      btn.style.left = `${50 + Math.cos(angle) * rPct}%`;
      btn.style.top = `${50 + Math.sin(angle) * rPct}%`;
      btn.innerHTML = `<b style="color:${st.color}">${st.name}</b><span>${st.freq}</span>`;
      btn.addEventListener('mouseenter', () => {
        wheelCenterTitle.textContent = st.name;
        wheelCenterSub.textContent = `${st.freq} · ${st.genre}`;
      });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const tuned = audio.tuneStation(idx);
        showRadioBanner(tuned);
        setRadioWheelOpen(false);
      });
      wheelRing.appendChild(btn);
      wheelButtons.push(btn);
    });
  }
  buildRadioWheel();

  function setRadioWheelOpen(open) {
    wheelOverlay.classList.toggle('open', open);
    if (open) {
      const curIdx = audio.getStationIndex();
      const cur = RADIO_STATIONS[curIdx];
      wheelCenterTitle.textContent = cur.name;
      wheelCenterSub.textContent = `${cur.freq} · ${cur.genre}`;
      wheelButtons.forEach((b, i) => b.classList.toggle('active', i === curIdx));
      if (document.pointerLockElement) document.exitPointerLock();
    }
  }

  wheelOverlay.addEventListener('click', () => setRadioWheelOpen(false));

  function showRadioBanner(st) {
    radioDot.style.background = st.color;
    radioNameEl.textContent = st.name;
    radioMetaEl.textContent = st.id === 'off' ? 'Sessiz' : `${st.freq} MHz · ${st.genre}`;
    radioBanner.classList.add('show');
    clearTimeout(radioBannerTimer);
    radioBannerTimer = setTimeout(() => radioBanner.classList.remove('show'), 3200);
  }

  function showToast(msg, ms = 2400) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
  }

  function setPrompt(key, label) {
    if (!label) {
      promptPill.classList.remove('show');
      return;
    }
    promptPill.innerHTML = `<kbd>${key}</kbd>${label}`;
    promptPill.classList.add('show');
  }

  // ---------- Hızlı Işınlanma Noktaları ----------
  FAST_TRAVEL_SPOTS.forEach((sp) => {
    const chip = document.createElement('button');
    chip.className = 'map-spot-chip';
    chip.textContent = sp.name;
    chip.addEventListener('click', () => {
      closePause();
      onFastTravel(sp.x, sp.z, sp.viewX, sp.viewZ, sp.name);
    });
    spotsBar.appendChild(chip);
  });

  // ---------- Duraklatma Menüsü ----------
  function openPause(tab = 'map') {
    paused = true;
    pauseTab = tab;
    pauseMenu.classList.add('open');
    setRadioWheelOpen(false);
    if (document.pointerLockElement) document.exitPointerLock();
    syncPauseTabs();
    if (tab === 'map') {
      mapCam.x = lastPlayerState.x;
      mapCam.z = lastPlayerState.z;
      resizeFullMap();
      renderFullMap();
    }
    onPauseChange(true);
  }

  function closePause() {
    if (!paused) return;
    paused = false;
    pauseMenu.classList.remove('open');
    onPauseChange(false);
  }

  function syncPauseTabs() {
    const isMap = pauseTab === 'map';
    tabMapBtn.classList.toggle('active', isMap);
    tabSettingsBtn.classList.toggle('active', !isMap);
    mapView.classList.toggle('active', isMap);
    settingsView.classList.toggle('active', !isMap);
    if (isMap) {
      resizeFullMap();
      renderFullMap();
    }
  }

  tabMapBtn.onclick = () => { pauseTab = 'map'; syncPauseTabs(); };
  tabSettingsBtn.onclick = () => { pauseTab = 'settings'; syncPauseTabs(); };
  document.getElementById('pause-close-btn').onclick = closePause;
  document.getElementById('btn-open-map').onclick = () => openPause('map');
  document.getElementById('btn-open-settings').onclick = () => openPause('settings');
  document.getElementById('minimap-wrap').onclick = () => openPause('map');
  todBadge.onclick = () => onToggleTod();

  // ---------- Ayarlar Sekmeleri & Bağlantılar ----------
  const sTabs = [...document.querySelectorAll('.settings-tabs button')];
  const sGroups = [...document.querySelectorAll('.settings-group')];
  sTabs.forEach((btn) => {
    btn.onclick = () => {
      const target = btn.dataset.tab;
      sTabs.forEach((b) => b.classList.toggle('active', b === btn));
      sGroups.forEach((g) => g.classList.toggle('active', g.dataset.group === target));
    };
  });

  function bindRange(id, key, fmt = (v) => `${Math.round(v * 100)}%`) {
    const el = document.getElementById(id);
    const valEl = document.getElementById(`${id}-val`);
    if (!el) return;
    el.value = settings[key];
    if (valEl) valEl.textContent = fmt(settings[key]);
    el.addEventListener('input', () => {
      settings[key] = parseFloat(el.value);
      if (valEl) valEl.textContent = fmt(settings[key]);
      saveSettings(settings);
      onSettingsChange(key, settings[key]);
    });
  }

  function bindSelect(id, key, isBool = false) {
    const el = document.getElementById(id);
    if (!el) return;
    el.value = isBool ? (settings[key] ? '1' : '0') : String(settings[key]);
    el.addEventListener('change', () => {
      settings[key] = isBool ? el.value === '1' : el.value;
      saveSettings(settings);
      onSettingsChange(key, settings[key]);
    });
  }

  bindRange('s-master', 'masterVol');
  bindRange('s-radio', 'radioVol');
  bindRange('s-car', 'carVol');
  bindRange('s-city', 'cityVol');
  bindRange('s-sfx', 'sfxVol');
  bindSelect('s-quality', 'quality');
  bindSelect('s-shadows', 'shadows', true);
  bindSelect('s-halos', 'lampHalos', true);
  bindRange('s-traffic', 'trafficDensity');
  bindRange('s-crowd', 'crowdDensity');
  bindRange('s-sens', 'mouseSens', (v) => `${v.toFixed(2)}x`);
  bindSelect('s-invert', 'invertLook', true);
  bindSelect('s-vehicle', 'vehicleStyle');
  bindSelect('s-minimap', 'minimap', true);
  bindRange('s-fov', 'fov', (v) => `${Math.round(v)}°`);
  bindSelect('s-speedo', 'showSpeedo', true);

  // ---------- Tam Ekran Harita Etkileşimi ----------
  function resizeFullMap() {
    const rect = mapView.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    mapCanvas.width = Math.max(1, Math.floor(rect.width * dpr));
    mapCanvas.height = Math.max(1, Math.floor(rect.height * dpr));
    mapCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function screenToWorld(sx, sy) {
    const rect = mapCanvas.getBoundingClientRect();
    const wx = mapCam.x + (sx - rect.width / 2) / mapCam.scale;
    const wz = mapCam.z + (sy - rect.height / 2) / mapCam.scale;
    return [wx, wz];
  }

  function worldToScreen(wx, wz, W, H) {
    return [W / 2 + (wx - mapCam.x) * mapCam.scale, H / 2 + (wz - mapCam.z) * mapCam.scale];
  }

  mapCanvas.addEventListener('mousedown', (e) => {
    mapCam.dragging = true;
    mapCam.moved = false;
    mapCam.lx = e.clientX;
    mapCam.ly = e.clientY;
  });
  window.addEventListener('mousemove', (e) => {
    if (!mapCam.dragging || !paused || pauseTab !== 'map') return;
    const dx = e.clientX - mapCam.lx;
    const dy = e.clientY - mapCam.ly;
    if (Math.hypot(dx, dy) > 3) mapCam.moved = true;
    mapCam.lx = e.clientX;
    mapCam.ly = e.clientY;
    mapCam.x -= dx / mapCam.scale;
    mapCam.z -= dy / mapCam.scale;
    requestMapRender();
  });
  window.addEventListener('mouseup', (e) => {
    if (!mapCam.dragging) return;
    mapCam.dragging = false;
    if (!mapCam.moved && paused && pauseTab === 'map') {
      const rect = mapCanvas.getBoundingClientRect();
      const [wx, wz] = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
      waypoint = { x: wx, z: wz };
      renderFullMap();
      showToast('İşaret eklendi — Işınlanmak için T tuşuna bas veya çift tıkla');
    }
  });
  mapCanvas.addEventListener('dblclick', (e) => {
    if (!paused || pauseTab !== 'map') return;
    const rect = mapCanvas.getBoundingClientRect();
    const [wx, wz] = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    waypoint = null;
    closePause();
    onFastTravel(wx, wz, wx, wz - 40, 'Seçilen Nokta');
  });
  mapCanvas.addEventListener('wheel', (e) => {
    if (!paused || pauseTab !== 'map') return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.18 : 0.85;
    const ns = Math.max(0.016, Math.min(1.8, mapCam.scale * factor));
    // imlecin altındaki nokta sabit kalsın
    const rect = mapCanvas.getBoundingClientRect();
    const [wx, wz] = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    mapCam.scale = ns;
    mapCam.x = wx - (e.clientX - rect.left - rect.width / 2) / ns;
    mapCam.z = wz - (e.clientY - rect.top - rect.height / 2) / ns;
    requestMapRender();
  }, { passive: false });

  let mapRaf = 0;
  function requestMapRender() {
    if (!mapRaf) mapRaf = requestAnimationFrame(() => { mapRaf = 0; renderFullMap(); });
  }

  function renderFullMap() {
    const rect = mapCanvas.getBoundingClientRect();
    const W = rect.width, H = rect.height;
    if (W < 2 || H < 2) return;
    const ctx = mapCtx;

    // Boğaz & Marmara suyu tabanı
    ctx.fillStyle = '#0e2239';
    ctx.fillRect(0, 0, W, H);

    const bg = getMapImage?.();
    const rg = cachedOverview?.range;
    if (bg && rg) {
      const [x0, y0] = worldToScreen(rg[0], rg[1], W, H), [x1, y1] = worldToScreen(rg[2], rg[3], W, H);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(bg, x0, y0, x1 - x0, y1 - y0);
    }

    // Kılavuz ızgara
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    const step = mapCam.scale < 0.06 ? 5000 : mapCam.scale < 0.2 ? 2000 : 500;
    const xStart = Math.floor((mapCam.x - W / (2 * mapCam.scale)) / step) * step;
    const xEnd = mapCam.x + W / (2 * mapCam.scale);
    const zStart = Math.floor((mapCam.z - H / (2 * mapCam.scale)) / step) * step;
    const zEnd = mapCam.z + H / (2 * mapCam.scale);
    ctx.beginPath();
    for (let x = xStart; x <= xEnd; x += step) {
      const [sx] = worldToScreen(x, 0, W, H);
      ctx.moveTo(sx, 0); ctx.lineTo(sx, H);
    }
    for (let z = zStart; z <= zEnd; z += step) {
      const [, sy] = worldToScreen(0, z, W, H);
      ctx.moveTo(0, sy); ctx.lineTo(W, sy);
    }
    ctx.stroke();

    const ov = cachedOverview;
    if (ov) {
      // Yollar (yakınlığa göre sınıf sınıf; görünmeyenler atlanır)
      const vx0 = mapCam.x - W / (2 * mapCam.scale) - 400, vx1 = mapCam.x + W / (2 * mapCam.scale) + 400;
      const vz0 = mapCam.z - H / (2 * mapCam.scale) - 400, vz1 = mapCam.z + H / (2 * mapCam.scale) + 400;
      for (const k of [2, 1, 0]) {
        if (k === 2 && mapCam.scale < 0.07) continue;
        for (const br of [0, 1]) {
          ctx.strokeStyle = br ? '#f59e0b' : k === 0 ? '#e8c987' : k === 1 ? '#cbd5e1' : 'rgba(148,163,184,0.6)';
          ctx.lineWidth = Math.max(k === 0 ? 1.4 : 0.8, (k === 0 ? 4 : k === 1 ? 3 : 1.9) * Math.min(1.6, mapCam.scale * 3.2));
          ctx.beginPath();
          for (const r of ov.roads || []) {
            if (r.k !== k || (r.br || 0) !== br) continue;
            const p = r.p;
            const n = p.length;
            if ((p[0] < vx0 && p[n - 2] < vx0) || (p[0] > vx1 && p[n - 2] > vx1) || (p[1] < vz0 && p[n - 1] < vz0) || (p[1] > vz1 && p[n - 1] > vz1)) continue;
            for (let i = 0; i < n; i += 2) {
              const sx = W / 2 + (p[i] - mapCam.x) * mapCam.scale, sy = H / 2 + (p[i + 1] - mapCam.z) * mapCam.scale;
              if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
            }
          }
          ctx.stroke();
        }
      }

      // Tramvay hatları
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      for (const tr of ov.trams || []) {
        if (tr.length < 4) continue;
        ctx.beginPath();
        for (let i = 0; i < tr.length; i += 2) {
          const [sx, sy] = worldToScreen(tr[i], tr[i + 1], W, H);
          if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }

      // POI noktaları (yakınlaşınca görünür)
      if (mapCam.scale > 0.22) {
        for (const poi of ov.pois || []) {
          const [sx, sy] = worldToScreen(poi.x, poi.z, W, H);
          if (sx < -10 || sx > W + 10 || sy < -10 || sy > H + 10) continue;
          ctx.fillStyle = POI_COLORS[poi.c] || '#94a3b8';
          ctx.beginPath();
          ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Semt isimleri (simge yapı etiketleriyle çakışmaması için hafif aşağı ofsetli)
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const used = [];
    for (const n of [...NEIGHBORHOODS].sort((p, q) => q.r - p.r)) {
      const [sx, sy] = worldToScreen(n.x, n.z, W, H);
      if (sx < -60 || sx > W + 60 || used.some((u) => Math.abs(u[0] - sx) < 92 && Math.abs(u[1] - sy) < 16)) continue;
      used.push([sx, sy]);
      if (sy < 92 || sy > H - 64) continue;
      ctx.fillStyle = 'rgba(244, 239, 228, 0.62)';
      ctx.fillText(n.name.toUpperCase(), sx, sy + 22);
    }

    // Simge yapılar (okunaklı koyu etiket rozeti ile)
    for (const lm of LANDMARKS) {
      const [sx, sy] = worldToScreen(lm.x, lm.z, W, H);
      if (sx < -40 || sx > W + 40 || sy < 70 || sy > H - 55) continue;
      if (mapCam.scale < 0.05 && !lm.orbit) continue;
      ctx.fillStyle = '#f4b73a';
      ctx.beginPath();
      ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0a1024';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      if (mapCam.scale < 0.12 && !lm.orbit) continue;
      ctx.font = '600 11px system-ui, sans-serif';
      const tw = ctx.measureText(lm.name).width;
      ctx.fillStyle = 'rgba(10, 16, 36, 0.82)';
      ctx.fillRect(sx - tw / 2 - 5, sy - 24, tw + 10, 15);
      ctx.fillStyle = '#fde68a';
      ctx.fillText(lm.name, sx, sy - 13);
    }

    // Park edilmiş araç ikonu (yaya modundaysa)
    if (lastPlayerState.mode !== 'car') {
      const [cx, cy] = worldToScreen(lastPlayerState.carX, lastPlayerState.carZ, W, H);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(cx - 5, cy - 5, 10, 10);
      ctx.strokeStyle = '#000';
      ctx.strokeRect(cx - 5, cy - 5, 10, 10);
    }

    // İşaret & Rota çizgisi
    if (waypoint) {
      const [px, py] = worldToScreen(lastPlayerState.x, lastPlayerState.z, W, H);
      const [wx, wy] = worldToScreen(waypoint.x, waypoint.z, W, H);
      ctx.save();
      ctx.strokeStyle = '#e879f9';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(wx, wy);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#e879f9';
      ctx.beginPath();
      ctx.arc(wx, wy, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Oyuncu oku
    const [px, py] = worldToScreen(lastPlayerState.x, lastPlayerState.z, W, H);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-lastPlayerState.heading + Math.PI);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0a1024';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(7, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // ---------- 3D-Eğimli GTA Minimap Render ----------
  function renderMinimap(state, world) {
    lastPlayerState = state;
    const wrap = document.getElementById('minimap-wrap');
    wrap.style.display = settings.minimap ? 'block' : 'none';
    if (!settings.minimap) return;

    const W = miniCanvas.width, H = miniCanvas.height;
    const ctx = miniCtx;
    ctx.clearRect(0, 0, W, H);

    // Arka plan (Boğaz mavisi / şehir koyu gri-lacivert)
    ctx.fillStyle = '#182940';
    ctx.fillRect(0, 0, W, H);

    const scale = state.mode === 'car' ? 0.56 : 0.92;
    const rot = state.camYaw - Math.PI; // Kameranın baktığı yön yukarı gelsin

    ctx.save();
    ctx.translate(W / 2, H * 0.66);
    ctx.rotate(rot);

    // Kara/deniz altlığı (genel harita görüntüsünden)
    const img = world.getOverviewImage();
    const rg = cachedOverview?.range;
    if (img && rg) {
      const R = 260 / scale, kx = img.width / (rg[2] - rg[0]), kz = img.height / (rg[3] - rg[1]);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(img, (state.x - R - rg[0]) * kx, (state.z - R - rg[1]) * kz, 2 * R * kx, 2 * R * kz, -R * scale, -R * scale, 2 * R * scale, 2 * R * scale);
    }
    const reach = 190 / scale;
    for (const d of world.getLoadedTiles().values()) {
      if (Math.abs(d.ox + 250 - state.x) > 250 + reach || Math.abs(d.oz + 250 - state.z) > 250 + reach) continue;
      ctx.fillStyle = 'rgba(200, 206, 218, 0.22)';
      ctx.beginPath();
      for (const p of d.bl) {
        const bx = p[0] - state.x, bz = p[1] - state.z;
        if (bx * bx + bz * bz > reach * reach) continue;
        ctx.moveTo((p[0] - state.x) * scale, (p[1] - state.z) * scale);
        for (let i = 2; i < p.length; i += 2) ctx.lineTo((p[i] - state.x) * scale, (p[i + 1] - state.z) * scale);
        ctx.closePath();
      }
      ctx.fill();
      ctx.lineCap = 'round';
      for (const r of d.roads) {
        if (r.k === 5) continue;
        const p = r.P;
        ctx.strokeStyle = r.k <= 1 ? '#e2e8f0' : r.k === 2 ? '#94a3b8' : '#64748b';
        ctx.lineWidth = Math.max(1.4, r.w * scale * 0.7);
        ctx.beginPath();
        for (let i = 0; i < p.length; i += 3) {
          const sx = (p[i] - state.x) * scale, sy = (p[i + 2] - state.z) * scale;
          if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      for (const t of d.trams) {
        ctx.beginPath();
        t.forEach((q, i) => { const sx = (q[0] - state.x) * scale, sy = (q[2] - state.z) * scale; if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy); });
        ctx.stroke();
      }
    }

    // İşaret rotası
    if (waypoint) {
      const wx = (waypoint.x - state.x) * scale;
      const wz = (waypoint.z - state.z) * scale;
      ctx.strokeStyle = '#e879f9';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(wx, wz);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#e879f9';
      ctx.beginPath();
      ctx.arc(wx, wz, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Simge yapı yıldızları
    for (const lm of LANDMARKS) {
      const lx = (lm.x - state.x) * scale;
      const lz = (lm.z - state.z) * scale;
      if (Math.hypot(lx, lz) > 220) continue;
      ctx.fillStyle = '#f4b73a';
      ctx.beginPath();
      ctx.arc(lx, lz, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Yaya modunda araba konumu
    if (state.mode !== 'car') {
      const cx = (state.carX - state.x) * scale;
      const cz = (state.carZ - state.z) * scale;
      ctx.fillStyle = '#facc15';
      ctx.fillRect(cx - 4, cz - 4, 8, 8);
    }

    ctx.restore();

    // Merkezde oyuncu oku
    ctx.save();
    ctx.translate(W / 2, H * 0.66);
    ctx.rotate(rot - state.heading + Math.PI);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0a1024';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6, 7);
    ctx.lineTo(0, 4);
    ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Kuzey (N) pusula göstergesi
    const nAng = rot - Math.PI / 2; // dünya kuzeyi (-z)
    const rx = Math.cos(nAng) * 96;
    const ry = Math.sin(nAng) * 62;
    northEl.style.left = `${Math.max(12, Math.min(212, 112 + rx))}px`;
    northEl.style.top = `${Math.max(12, Math.min(140, 76 + ry))}px`;
  }

  return {
    showHUD(show) {
      hudLayer.classList.toggle('active', show);
    },
    setPhotoMode(on) {
      hudLayer.classList.toggle('photo-mode', on);
    },
    setBinoculars(open, zoomText = '4x') {
      binoOverlay.classList.toggle('open', open);
      if (binoText) binoText.textContent = `BOĞAZ DÜRBÜNÜ · ${zoomText} · TEKERLEK YAKINLAŞTIR · ESC ÇIK`;
    },
    setOverview(ov) {
      cachedOverview = ov;
      if (paused && pauseTab === 'map') renderFullMap();
    },
    setTodLabel(name) {
      todBadge.textContent = `☀ ${name}`;
    },
    updateHUD(state, world, streetName, districtName) {
      streetEl.textContent = streetName || districtName;
      districtEl.textContent = districtName;
      speedBox.style.display = settings.showSpeedo && state.mode === 'car' ? 'flex' : 'none';
      speedEl.textContent = Math.round(Math.abs(state.speed) * 3.6);
      gearEl.textContent = state.gear ?? '';
      rpmEl.style.width = `${Math.round((state.rpm || 0) * 100)}%`;
      modeBadge.textContent = state.mode === 'car'
        ? (state.vehName || 'ARAÇ').toLocaleUpperCase('tr')
        : state.mode === 'tram'
        ? 'TRAMVAY YOLCUSU'
        : state.mode === 'freecam'
        ? 'SERBEST KAMERA (F2)'
        : 'YAYA KEŞİF';
      renderMinimap(state, world);
    },
    fade(on) { fadeEl.classList.toggle('on', on); },
    showRadioBanner,
    setRadioWheelOpen,
    isRadioWheelOpen: () => wheelOverlay.classList.contains('open'),
    setGarageOpen,
    isGarageOpen: () => Boolean(garageModal && garageModal.classList.contains('open')),
    showToast,
    setPrompt,
    openPause,
    closePause,
    isPaused: () => paused,
    getPauseTab: () => pauseTab,
    toggleLegend() {
      legendBox.classList.toggle('open');
    },
    centerMapOnPlayer() {
      mapCam.x = lastPlayerState.x;
      mapCam.z = lastPlayerState.z;
      renderFullMap();
    },
    fastTravelToWaypoint() {
      if (!waypoint) return false;
      const wp = waypoint;
      waypoint = null;
      closePause();
      onFastTravel(wp.x, wp.z, wp.x, wp.z - 40, 'İşaretli Nokta');
      return true;
    },
  };
}
