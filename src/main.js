import * as THREE from 'three';
import { TODS, LOADING_TIPS, loadSettings, neighborhoodAt } from './config.js';
import { createTextures } from './textures.js';
import { SunLight } from 'three/examples/jsm/lights/SunLight.js';
import { createEnvironment } from './gfx/sky.js';
import { createPost } from './gfx/post.js';
import { createTrees } from './gfx/trees.js';
import { G, installGlobalPatch, loadMaterialTextures, createLampMap } from './gfx/materials.js';
import { LANDMARKS, setLandmarkNightGlow } from './landmarks.js';
import { createWorld } from './world.js';
import { createPlayerCar, createPlayerCharacter, createTrafficSystem, createTramSystem, createCityLife } from './entities.js';
import { createCockpit } from './cockpit.js';
import { createPeople } from './people.js';
import { loadVehicles, specOf, typeOf, CATALOG } from './vehicleModels.js';
import { createAudioSystem } from './audio.js';
import { createUI } from './ui.js';
import { createCrash } from './carpisma.js';
import { createPlayerPhysics, MAX_TIRE_STEP } from './physics/playerPhysics.js';
import { resolveBlock } from './physics/collide.js';

// ---------- Ayarlar & Sahne ----------
const settings = loadSettings();
const canvas = document.getElementById('game');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.NoToneMapping; // dönüşüm son işlem hattında
renderer.shadowMap.type = THREE.PCFShadowMap;
installGlobalPatch();

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(settings.fov, window.innerWidth / window.innerHeight, 0.4, 14000);

// Kademeli gölgeli güneş/ay
const sun = new SunLight(0xffffff, 3);
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.far = 420;
sun.shadow.bias = -0.0003;
sun.shadow.normalBias = 0.18;
sun.shadow.radius = 1.6;
scene.add(sun);

let post = null;
let world = null;
function applyGraphicsSettings() {
  const hq = settings.quality;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, hq === 'high' ? 1.5 : 1));
  renderer.shadowMap.enabled = settings.shadows && hq !== 'low';
  sun.castShadow = renderer.shadowMap.enabled;
  sun.shadow.camera.far = hq === 'high' ? 420 : 210;
  sun.shadow.mapSize.setScalar(hq === 'high' ? 4096 : 2048);
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  if (post) Object.assign(post.opts, hq === 'high' ? { ao: true, ssr: true, bloom: true, shafts: true, samples: 4 } : hq === 'medium' ? { ao: true, ssr: false, bloom: true, shafts: true, samples: 2 } : { ao: false, ssr: false, bloom: true, shafts: false, samples: 0 });
  if (world) world.setQuality(hq);
  camera.fov = settings.fov;
  camera.updateProjectionMatrix();
}

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

// ---------- Alt Sistemler ----------
await Promise.all([loadVehicles(), loadMaterialTextures(renderer)]);
settings.vehicleStyle = typeOf(settings.vehicleStyle);
const textures = createTextures();
const env = createEnvironment(renderer, scene);
post = createPost(renderer, env.atmo.sky, env.ocean);
applyGraphicsSettings();
const lampMap = createLampMap(renderer);
world = createWorld(scene, textures, env.waterMat, createTrees());
world.setQuality(settings.quality);
world.setWarmup(renderer, camera);
canvas.addEventListener('webglcontextrestored', () => world.contextRestored()); // karo geometrisinin işlemci kopyası tutulmuyor
const playerCar = createPlayerCar(scene, settings.vehicleStyle);
const cockpit = createCockpit(playerCar);
const playerChar = createPlayerCharacter(scene);
const traffic = createTrafficSystem(scene, world);
const crash = createCrash(world, traffic);
const trams = createTramSystem(scene, world);
const people = createPeople(scene, renderer);
const cityLife = createCityLife(scene, world, people, playerChar);
const audio = createAudioSystem(settings);

// ---------- Gün & Hava Durumu ----------
let todIndex = 0; // Gün Batımı (İkonik İstanbul başlangıcı!)
let headlightOverride = null; // null = otomatik, true = açık, false = kapalı
const sunDirV = new THREE.Vector3();

let ui = null;

function applyTOD(idx, notify = false) {
  todIndex = ((idx % TODS.length) + TODS.length) % TODS.length;
  const p = TODS[todIndex];
  sunDirV.set(...p.sunDir).normalize();
  const gx = p.gfx;
  sun.position.copy(sunDirV);
  const { direct } = env.apply(sunDirV, gx, sun);
  const c = post.compMat.uniforms, fu = post.finMat.uniforms;
  c.uFogD.value = gx.fogD; c.uFogH.value = gx.fogH; c.uFogFill.value = gx.fogFill ?? 1; c.uMist.value = gx.mist || 0;
  c.uFogSun.value.setRGB(...direct);
  post.shaft.uniforms.uSunTint.value.setRGB(...direct).multiplyScalar(gx.shaft);
  fu.uKey.value = gx.key; fu.uMinE.value = gx.minE; fu.uMaxE.value = gx.maxE; fu.uBloom.value = gx.bloom; fu.uNight.value = gx.moon ? 1 : 0; fu.uSat.value = gx.sat; fu.uCon.value = gx.con;
  fu.uShTint.value.setRGB(...gx.shT); fu.uHiTint.value.setRGB(...gx.hiT);
  post.snapExposure();

  world.setLightingState(p.win, p.lamp, settings.lampHalos);
  cockpit.setNight(p.win);
  setLandmarkNightGlow(p.lamp);
  if (ui) {
    ui.setTodLabel(p.name);
    if (notify) ui.showToast(`Atmosfer: ${p.name}`);
  }
}

// ---------- Oyun Durumu ----------
let playing = false;
let mode = 'car'; // 'car' | 'foot' | 'tram' | 'freecam'
let activeTram = null;
let toolMode = 1; // 1 = normal, 2 = fotoğraf modu, 3 = Boğaz dürbünü
let binoZoom = 4;

const carState = { x: 0, y: 0, z: 0, heading: 0, speed: 0, vy: 0, steer: 0, lat: 0, yaw: 0, gear: 1, rpm: 0, pitch: 0, grounded: true };
const footState = { x: 0, y: 0, z: 0, heading: 0, speed: 0, vy: 0, grounded: true };
const freeCam = { x: 0, y: 60, z: 0, yaw: 0, pitch: -0.2 };
let spawn = { x: 0, z: 0, heading: 0 };

// Kamera durumu (mouse-look + yumuşak takip)
let camMode = 0; // 0 = orta takip, 1 = yakın takip, 2 = kaput/birinci şahıs, 3 = simge yapı yörüngesi
let camYawOffset = 0;
let camPitch = 0.22;
let camOrbitAngle = 0;
let mouseDragging = false;
let lastMouseX = 0, lastMouseY = 0;
let footstepTimer = 0;

// ---------- Hızlı Seyahat ----------
let pendingTp = null;
const lastGood = { x: 0, y: 2, z: 0 };

function startFastTravel(x, z, viewX, viewZ, label = '') {
  pendingTp = { x, z, viewX: viewX ?? x, viewZ: viewZ ?? z, label, t: performance.now() };
  if (mode === 'tram' || mode === 'freecam') {
    mode = 'car';
    activeTram = null;
    playerChar.root.visible = false;
  }
  if (mode === 'car') {
    carState.x = x; carState.z = z; carState.speed = 0; carState.vy = 0;
  } else {
    footState.x = x; footState.z = z; footState.speed = 0; footState.vy = 0;
  }
  if (label && ui) ui.showToast(`${label} konumuna gidiliyor…`);
}

function resolveFastTravel() {
  if (!pendingTp) return;
  const { x, z, viewX, viewZ, t } = pendingTp;
  const waited = performance.now() - t;
  if (!world.isReadyAt(x, z) && waited < 15000) return;
  // en yakın değil en uygun yol (dar sokak/servis yolu/iki yanı bina cezalı), yoksa eskisi gibi en yakın
  const road = world.findSpawnRoad(x, z, 420) || world.findNearestRoad(x, z, 1500, 4);
  if (!road) {
    // deniz ya da veri dışı: en yakın karaya dön
    pendingTp = null;
    ui.showToast('Burada yol bulunamadı — son konuma dönüldü');
    carState.x = lastGood.x; carState.z = lastGood.z; carState.y = lastGood.y;
    footState.x = lastGood.x + 2; footState.z = lastGood.z; footState.y = lastGood.y;
    return;
  }
  const [px, py, pz, rh, seg, fwd, back] = road;
  // yol yönünü hedefe bakacak şekilde seç
  const toView = Math.atan2(viewX - px, viewZ - pz);
  let heading = rh;
  if (!seg.ow && Math.cos(toView - rh) < 0) heading = rh + Math.PI;
  // önü 30 m içinde bitiyorsa ve arkası daha uzunsa yolun açık tarafına dön (çimene/duvara bakmasın)
  if (fwd !== undefined && !seg.ow) {
    const along = heading === rh, ahead = along ? fwd : back, behind = along ? back : fwd;
    if (ahead < 30 && behind > ahead) heading += along ? Math.PI : -Math.PI;
  }
  // sağ şeride al
  const off = seg.ow ? 0 : Math.min(2.2, seg.hw * 0.45);
  const cx = px - Math.cos(heading) * off, cz = pz + Math.sin(heading) * off;
  carState.x = cx; carState.y = py; carState.z = cz; carState.heading = heading; carState.speed = 0; carState.vy = 0;
  footState.x = cx; footState.y = py; footState.z = cz; footState.heading = toView; footState.vy = 0;
  if (mode === 'foot') { const sx = Math.cos(heading) * 2.4, sz = -Math.sin(heading) * 2.4; footState.x = cx - sx; footState.z = cz - sz; }
  camYawOffset = 0;
  const ch = mode === 'foot' ? toView : heading;
  camera.position.set(cx - Math.sin(ch) * 11, py + 5.5, cz - Math.cos(ch) * 11);
  pendingTp = null;
}

// ---------- UI Kurulumu ----------
ui = createUI({
  settings,
  audio,
  onSettingsChange(key, val) {
    if (key.endsWith('Vol')) audio.applyVolumes();
    if (key === 'quality' || key === 'shadows' || key === 'fov') applyGraphicsSettings();
    if (key === 'lampHalos') {
      const p = TODS[todIndex];
      world.setLightingState(p.win, p.lamp, settings.lampHalos);
    }
    if (key === 'vehicleStyle') {
      playerCar.setVehicle(val);
      ui.showToast(`Araç değiştirildi: ${CATALOG[val].name}`);
    }
  },
  onFastTravel: startFastTravel,
  onToggleTod: () => applyTOD(todIndex + 1, true),
  getMapImage: () => world.getOverviewImage(),
  onPauseChange(isPaused) {
    if (isPaused) {
      audio.setHorn(false);
      audio.updateEngine(false, 0, false, false);
    }
  },
});

applyTOD(todIndex, false);

// ---------- Araç / Yaya / Tramvay Geçişi (F Tuşu) ----------
let boarding = null; // { t, phase, target, swap }

function exitSpot() {
  // sol kapıdan in; orası doluysa sağdan
  const W = (playerCar.spec?.W || 1.8) / 2 + 0.75;
  const side = (q) => [carState.x + Math.cos(carState.heading) * W * q, carState.z - Math.sin(carState.heading) * W * q];
  for (const sg of [1, -1]) {
    const [x, z] = side(sg);
    const g = world.groundAt(x, z, carState.y + 0.6);
    if (g && !g.water && Math.abs(g.y - carState.y) < 1.2 && !world.hitsBuilding(x, z, carState.y + 0.8)) return { x, z, y: g.y, sg };
  }
  const x = carState.x - Math.sin(carState.heading) * 3.2, z = carState.z - Math.cos(carState.heading) * 3.2;
  return { x, z, y: world.groundAt(x, z, carState.y + 1)?.y ?? carState.y, sg: 1 };
}

function finishExit() {
  const e = exitSpot();
  mode = 'foot';
  Object.assign(footState, { x: e.x, y: e.y, z: e.z, heading: carState.heading + (e.sg > 0 ? Math.PI / 2 : -Math.PI / 2), vy: 0, speed: 0, grounded: true });
  playerChar.root.visible = true;
  playerChar.root.position.set(e.x, e.y, e.z);
  camYawOffset = -(e.sg > 0 ? Math.PI / 2 : -Math.PI / 2);
  audio.setRadioActive(false);
  audio.setHorn(false);
}

// Sokaktaki araca geçiş: eski araç olduğu yerde kalır
function takeVehicle(e) {
  const wasFar = Math.hypot(carState.x - e.x, carState.z - e.z) > 0.5;
  if (wasFar && playerCar.type) traffic.dropCar(carState.x, carState.y, carState.z, carState.heading, playerCar.type, playerCar.color ?? CATALOG[playerCar.type].colors[0]);
  traffic.take(e);
  Object.assign(carState, { x: e.x, y: e.y, z: e.z, heading: e.h, speed: 0, vy: 0, steer: 0, lat: 0, yaw: 0 });
  playerCar.setVehicle(e.type, e.color);
  playerCar.type = e.type; playerCar.color = e.color;
  if (e.kind === 'traffic') cityLife.spawnDriver(e.x, e.y, e.z, e.h);
}

function enterDone() {
  mode = 'car';
  playerChar.root.visible = false;
  camYawOffset = 0;
  audio.setRadioActive(true);
  ui.showRadioBanner(audio.getStation());
  ui.showToast(`${CATALOG[playerCar.type].name} — iyi sürüşler`);
}

function nearestEnterable() {
  const own = playerCar.spec ? { dx: footState.x - carState.x, dz: footState.z - carState.z } : null;
  let best = traffic.findEnterable(footState.x, footState.y, footState.z);
  if (own && Math.abs(footState.y - carState.y) < 2.2) {
    const s = playerCar.spec, f = Math.abs(own.dx * Math.sin(carState.heading) + own.dz * Math.cos(carState.heading)), l = Math.abs(own.dx * Math.cos(carState.heading) - own.dz * Math.sin(carState.heading));
    const d = Math.hypot(Math.max(0, f - s.L / 2), Math.max(0, l - s.W / 2));
    if (d < 3.6 && (!best || d <= best.d)) best = { kind: 'own', d, type: playerCar.type, x: carState.x, y: carState.y, z: carState.z, h: carState.heading };
  }
  return best;
}

function toggleVehicleMode() {
  if (mode === 'freecam' || boarding) return;
  if (mode === 'car') {
    if (Math.abs(carState.speed) > 6) { ui.showToast('Önce yavaşla'); return; }
    carState.speed = 0; carState.lat = 0; carState.yaw = 0;
    boarding = { t: 0, phase: 'exit' };
    playerCar.openDoor('FL', true);
    audio.playDoorClick();
    return;
  }

  if (mode === 'tram') {
    // Tramvaydan in
    mode = 'foot';
    const tr = activeTram;
    activeTram = null;
    footState.x = tr.x + Math.cos(tr.heading) * 2.6;
    footState.z = tr.z - Math.sin(tr.heading) * 2.6;
    footState.y = world.groundAt(footState.x, footState.z, tr.y + 1)?.y ?? tr.y;
    footState.heading = tr.heading;
    playerChar.root.visible = true;
    audio.playDoorClick();
    ui.showToast('Tramvaydan inildi');
    return;
  }

  // Yaya: önce en yakın araç (kendi aracın, park etmiş ya da trafikteki), sonra tramvay
  const e = nearestEnterable();
  if (e) {
    if (e.kind === 'traffic') traffic.hold(e.ref, 3);
    boarding = { t: 0, phase: 'enter', e };
    audio.playDoorClick();
    return;
  }
  const nearTram = trams.findNearest(footState.x, footState.z, 12);
  if (nearTram) {
    mode = 'tram';
    activeTram = nearTram;
    playerChar.root.visible = false;
    audio.playTramBell();
    ui.showToast(`${nearTram.name} hattına bindin! Zil için E, inmek için F`);
    return;
  }
  ui.showToast('Yakında binilecek araç veya tramvay yok');
}

// Kapı aç → bin/in → kapı kapa
function stepBoarding(dt) {
  const b = boarding;
  b.t += dt;
  if (b.phase === 'exit') {
    if (b.t > 0.45 && !b.done) { b.done = true; finishExit(); ui.showToast('Yaya modu — herhangi bir arabaya yaklaşıp F ile binebilirsin'); }
    if (b.t > 0.75) playerCar.openDoor('FL', false);
    if (b.t > 0.8) boarding = null;
    return;
  }
  const e = b.e;
  if (e.kind === 'traffic' && !b.swapped) { e.x = e.ref.x; e.y = e.ref.y; e.z = e.ref.z; e.h = e.ref.heading; }
  // karakter sürücü kapısına yürür
  const W = specOf(e.type).W / 2 + 0.45;
  const tx = e.x + Math.cos(e.h) * W, tz = e.z - Math.sin(e.h) * W;
  const dx = tx - footState.x, dz = tz - footState.z, d = Math.hypot(dx, dz);
  if (!b.atDoor) {
    const step = Math.min(d, dt * 5);
    if (d > 0.01) { footState.x += (dx / d) * step; footState.z += (dz / d) * step; footState.heading = Math.atan2(dx, dz); }
    const g = world.groundAt(footState.x, footState.z, footState.y + 0.4);
    if (g) footState.y = g.y;
    playerChar.root.position.set(footState.x, footState.y, footState.z);
    playerChar.root.rotation.y = footState.heading;
    playerChar.updateAnim(d > 0.1 ? 4 : 0, false, true, dt);
    if (d < 0.25 || b.t > 1.6) {
      b.atDoor = true; b.t = 0;
      if (e.kind !== 'own') { takeVehicle(e); b.swapped = true; }
      footState.heading = e.h - Math.PI / 2;
    }
    return;
  }
  playerChar.updateAnim(0, false, true, dt);
  playerChar.root.rotation.y = footState.heading;
  if (b.t > 0.12) playerCar.openDoor('FL', true);
  if (b.t > 0.6 && !b.done) { b.done = true; enterDone(); }
  if (b.t > 0.75) playerCar.openDoor('FL', false);
  if (b.t > 1.0) boarding = null;
}

function setTool(n) {
  toolMode = n;
  ui.setPhotoMode(n === 2);
  if (n === 3) {
    binoZoom = 4;
    camera.fov = settings.fov / binoZoom;
    camera.updateProjectionMatrix();
    ui.setBinoculars(true, `${binoZoom}x`);
  } else {
    camera.fov = settings.fov;
    camera.updateProjectionMatrix();
    ui.setBinoculars(false);
    if (n === 2) ui.showToast('Fotoğraf Modu (HUD gizli — çıkmak için 1)', 1600);
  }
}

// ---------- Klavye & Fare Girişi ----------
const keys = {};

window.addEventListener('keydown', (e) => {
  if (!playing) {
    if (bootReady && !e.repeat) finishBoot();
    return;
  }

  // Duraklatma ekranı kısayolları
  if (ui.isPaused()) {
    if (e.code === 'Escape' || e.code === 'KeyM') { ui.closePause(); return; }
    if (e.code === 'KeyO') {
      if (ui.getPauseTab() === 'settings') ui.closePause();
      else ui.openPause('settings');
      return;
    }
    if (ui.getPauseTab() === 'map') {
      if (e.code === 'KeyL') ui.toggleLegend();
      if (e.code === 'Space') { e.preventDefault(); ui.centerMapOnPlayer(); }
      if (e.code === 'KeyT') {
        if (!ui.fastTravelToWaypoint()) ui.showToast('Önce haritada bir noktaya tıkla');
      }
    }
    return;
  }

  keys[e.code] = true;
  if (e.code === 'Space') e.preventDefault();

  if (e.repeat) return;

  if (e.code === 'Escape') {
    if (toolMode === 3) { setTool(1); return; }
    if (ui.isGarageOpen()) { ui.setGarageOpen(false); return; }
    if (ui.isRadioWheelOpen()) { ui.setRadioWheelOpen(false); return; }
    ui.openPause('map');
    return;
  }
  if (e.code === 'KeyG') { ui.setGarageOpen(!ui.isGarageOpen()); return; }
  if (e.code === 'KeyM') { ui.openPause('map'); return; }
  if (e.code === 'KeyO') { ui.openPause('settings'); return; }
  if (e.code === 'KeyF') { toggleVehicleMode(); return; }
  if (e.code === 'KeyV') {
    camMode = (camMode + 1) % 4;
    const names = ['Standart Takip', 'Yakın Kamera', 'Sürücü / Birinci Şahıs', 'Simge Yapı Turu'];
    ui.showToast(`Kamera: ${names[camMode]}`);
    return;
  }
  if (e.code === 'KeyT') { applyTOD(todIndex + 1, true); return; }
  if (e.code === 'KeyH' && mode === 'car') {
    headlightOverride = headlightOverride === true ? false : true;
    ui.showToast(headlightOverride ? 'Farlar: Açık' : 'Farlar: Kapalı');
    return;
  }
  if (e.code === 'KeyB' && mode === 'car') {
    const road = world.findNearestRoad(carState.x, carState.z, 400);
    if (road) {
      carState.x = road[0]; carState.y = road[1] + 0.2; carState.z = road[2]; carState.heading = road[3]; carState.speed = 0; carState.vy = 0;
      ui.showToast('Araç en yakın yola alındı');
    }
    return;
  }
  if (e.code === 'KeyR') { respawnAtStart(); return; }
  if (e.code === 'KeyQ' && mode === 'car') {
    ui.setRadioWheelOpen(!ui.isRadioWheelOpen());
    return;
  }
  if (e.code === 'KeyN' && mode === 'car') {
    const st = audio.nextStation();
    ui.showRadioBanner(st);
    return;
  }
  if (e.code === 'Comma' && mode === 'car') {
    const st = audio.prevStation();
    ui.showRadioBanner(st);
    return;
  }
  if (e.code === 'KeyE') {
    if (mode === 'car') audio.setHorn(true);
    else if (mode === 'tram') audio.playTramBell();
    return;
  }
  if (e.code === 'Digit1') { setTool(1); return; }
  if (e.code === 'Digit2') { setTool(toolMode === 2 ? 1 : 2); return; }
  if (e.code === 'Digit3') { setTool(toolMode === 3 ? 1 : 3); return; }
  if (e.code === 'Tab') { e.preventDefault(); setTool((toolMode % 3) + 1); return; }
  if (e.code === 'F2') {
    e.preventDefault();
    if (mode === 'freecam') {
      mode = 'car';
      ui.showToast('Serbest kamera kapatıldı');
    } else {
      mode = 'freecam';
      freeCam.x = camera.position.x;
      freeCam.y = camera.position.y + 8;
      freeCam.z = camera.position.z;
      freeCam.yaw = Math.atan2(carState.x - camera.position.x, carState.z - camera.position.z);
      freeCam.pitch = -0.18;
      ui.showToast('Serbest Kamera (F2) — WASD + Fare ile uç, Shift hızlan');
    }
  }
});

window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (e.code === 'KeyE') audio.setHorn(false);
});

// Fare bakışı (Pointer Lock güvenli fallback + sürükleyerek çevirme)
canvas.addEventListener('mousedown', (e) => {
  if (!playing || ui.isPaused() || ui.isRadioWheelOpen()) return;
  audio.unlock();
  mouseDragging = true;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
  // Gömülü webview ortamında reddedilirse sessizce sürükleme moduna düş
  if (e.button === 0 && canvas.requestPointerLock) {
    try {
      const p = canvas.requestPointerLock();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {}
  }
});

window.addEventListener('mouseup', () => { mouseDragging = false; });

window.addEventListener('mousemove', (e) => {
  if (!playing || ui.isPaused() || ui.isRadioWheelOpen()) return;
  const locked = document.pointerLockElement === canvas;
  if (!locked && !mouseDragging) return;
  const dx = locked ? e.movementX : (e.clientX - lastMouseX);
  const dy = locked ? e.movementY : (e.clientY - lastMouseY);
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;

  const sens = 0.0026 * settings.mouseSens;
  const inv = settings.invertLook ? -1 : 1;
  if (mode === 'freecam') {
    freeCam.yaw -= dx * sens;
    freeCam.pitch = Math.max(-1.4, Math.min(1.4, freeCam.pitch - dy * sens * inv));
  } else {
    camYawOffset -= dx * sens;
    camPitch = Math.max(-0.18, Math.min(0.85, camPitch + dy * sens * inv));
  }
});

window.addEventListener('wheel', (e) => {
  if (!playing || ui.isPaused() || toolMode !== 3) return;
  binoZoom = Math.max(2, Math.min(14, binoZoom + (e.deltaY < 0 ? 1 : -1)));
  camera.fov = settings.fov / binoZoom;
  camera.updateProjectionMatrix();
  ui.setBinoculars(true, `${binoZoom}x`);
});

// ---------- Fizik & Hareket ----------
function respawnAtStart() {
  mode = 'car';
  activeTram = null;
  playerChar.root.visible = false;
  startFastTravel(spawn.x, spawn.z, spawn.x + Math.sin(spawn.heading) * 40, spawn.z + Math.cos(spawn.heading) * 40, '');
  ui.showToast('Galata Köprüsü başlangıç noktasına dönüldü');
}

// Vites oranlarına göre sanal devir
const GEARS = [0, 3.6, 2.1, 1.45, 1.08, 0.86, 0.7];

let groundStuck = 0;
let carSeg = null, carSegX = 0, carSegZ = 0; // aracın üstündeki yol parçası (süreklilik için, world.roadProbe prefer) ve atandığı konum
// Süspansiyon (gövde kütlesi başına): ~1,4 Hz, sönüm oranı ~0,6; tampon 8 cm (lastik + yay sonu); teker 12 cm sarkınca yükü kalkar
const GRAV = 9.81, SUSP_K = 78, SUSP_C = 10.5, SUSP_STOP = 0.08, SUSP_DROOP = 0.12;
const susp = { ok: false, ref: 0, x: 0, z: 0, slope: 0 };
// Ağırlık merkezinin altındaki zemin: ön ve arka aksın zemin kotu arasında (dingil mesafesi boyunca yumuşar); aks zemini çok farklıysa merkez
function axleGround(g) {
  const wz = (playerCar.spec || specOf('taxi')).wz || [1.4, -1.38], fx = Math.sin(carState.heading), fz = Math.cos(carState.heading);
  const at = (a) => { const q = world.groundAt(carState.x + fx * a, carState.z + fz * a, carState.y, carSeg); return q && Math.abs(q.y - g.y) < 0.6 ? q.y : g.y; };
  const yf = at(wz[0]), yr = at(wz[1]);
  susp.slope = (yf - yr) / (wz[0] - wz[1]); // dingil mesafesi boyunca eğim (gidiş yönünde)
  return yr + ((yf - yr) * -wz[1]) / (wz[0] - wz[1]);
}
// ---------- Araç fiziği: fizik-motoru (kendi araç dinamiği motorumuz, 240 Hz sabit adım) ----------
// Geliştirmede ?fizik=0 eski (bisiklet modeli) sürüşü açar (karşılaştırma için).
const PHYSICS = !(import.meta.env.DEV && new URLSearchParams(location.search).get('fizik') === '0');
const STEP_UP = MAX_TIRE_STEP + 0.05; // aracın sürerek çıkabileceği basamak (m)
const phys = createPlayerPhysics();
phys.setGroundFn((x, z, yHint) => world.groundAt(x, z, yHint, carSeg));
const physPose = {};
let physSync = null; // stepCar'ın carState'e en son yazdığı değerler: farklıysa araç dışarıdan taşınmış (ışınlanma, yeniden doğma, araç değişimi)
let physOk = false;  // physPose aracın şu anki pozu mu (placeCar fizik kuaterniyonunu kullanır)
let physHold = 0;    // karo hazır değilken fizik bekletilir (zeminsiz düşmesin)
function physMovedOutside() {
  const q = physSync;
  return !q || q.spec !== playerCar.spec || Math.abs(q.x - carState.x) > 1e-4 || Math.abs(q.z - carState.z) > 1e-4 || Math.abs(q.h - carState.heading) > 1e-5 || Math.abs(q.v - carState.speed) > 1e-4;
}
function stepCar(dt) { if (PHYSICS) stepCarPhysics(dt); else stepCarArcade(dt); }
let taxiSpec = null; // model yüklenmeden önceki yedek tanım: her karede yeni nesne olmasın (fizik her karede yeniden kurulurdu)
function stepCarPhysics(dt) {
  const spec = playerCar.spec || (taxiSpec ||= specOf('taxi'));
  const locked = Boolean(boarding);
  const up = !locked && (keys.KeyW || keys.ArrowUp);
  const down = !locked && (keys.KeyS || keys.ArrowDown);
  const left = !locked && (keys.KeyA || keys.ArrowLeft);
  const right = !locked && (keys.KeyD || keys.ArrowRight);
  const handbrake = locked || Boolean(keys.Space);
  const rebuilt = phys.ensureVehicle(spec);
  if (rebuilt || physMovedOutside()) phys.reset({ x: carState.x, y: carState.y, z: carState.z, heading: carState.heading, speed: carState.speed });
  phys.setKeys({ up, down, left, right, handbrake });
  phys.setWet(G.uWet.value);

  const prevX = carState.x, prevZ = carState.z;
  // zemin karoları kurulmadıysa bekle (fizik zeminsiz noktada aracı düşürür)
  if (!world.isReadyAt(carState.x, carState.z)) physHold += dt; else { physHold = 0; phys.advance(dt); }
  if (phys.halted) { // sayısal sorun: son iyi noktada yeniden başla
    console.warn('Araç fiziği durdu, son iyi noktadan yeniden başlıyor:', phys.lastError?.message);
    phys.reset({ x: lastGood.x, y: lastGood.y, z: lastGood.z, heading: carState.heading, speed: 0 });
  }
  phys.getPose(physPose);

  // --- binalar, duvarlar, bariyerler, su: oyunun mevcut çarpışma kuralları (eski sürüşle aynı) kare sonunda uygulanır ---
  const fx = Math.sin(physPose.heading), fz = Math.cos(physPose.heading), rx = fz, rz = -fx;
  const hl = spec.L / 2 - 0.05, hwid = spec.W / 2 - 0.03;
  const CORNERS = [[hl, 0], [hl, hwid], [hl, -hwid], [-hl, hwid], [-hl, -hwid], [0, hwid], [0, -hwid]];
  if (spec.L > 6) CORNERS.push([hl / 2, hwid], [hl / 2, -hwid], [-hl / 2, hwid], [-hl / 2, -hwid]);
  const cy = carState.y;
  if (Math.hypot(carState.x - carSegX, carState.z - carSegZ) > 3) carSeg = null;
  const here = world.groundAt(carState.x, carState.z, cy, carSeg);
  const onRoad = Boolean(here && here.road);
  const hitsAt = (x, z) => CORNERS.some(([a, b]) => {
    const px = x + fx * a + rx * b, pz = z + fz * a + rz * b;
    if (!world.hitsBuilding(px, pz, cy + 0.9)) return false;
    if (crash.carAt(px, pz, cy) && !world.hitsBuilding(px, pz, cy + 0.9, true)) return false;
    return !(onRoad && !world.hitsProp(px, pz, cy + 0.9) && (world.onCarriageway(px, pz, cy, null, 0.25, world.netV2 ? 2.6 : 4) || world.inPassage(px, pz, cy + 0.9)));
  });
  // Fiziksel lastik ancak kaldırım boyu basamağa çıkar (MAX_TIRE_STEP); eski sürüşün izin verdiği 1,75 m'lik basamakta araç
  // zeminin içinden geçiyor ya da fırlıyordu. Daha yüksek basamak engeldir; yol üstünde yarım saniye takılınca (kavşak kenarı,
  // yol kotu farkı) araç basamağın üstüne kaldırılır (eski "basamağa izin" davranışı, fırlatmadan).
  let liftG = null;
  const canStand = (x, z) => {
    const g = world.groundAt(x, z, cy, carSeg);
    if (!g || (g.water && cy < 2.2)) return null;
    if (g.foreign && onRoad && groundStuck <= 0.5) return null;
    if (cy - g.y > 1.6 && Math.abs(physPose.vy) < 0.5 && onRoad && !(g.road && groundStuck > 0.5)) return null;
    const rise = g.y - cy;
    if (rise > STEP_UP) {
      if (groundStuck > 0.5 && rise <= (g.road ? 1.75 : 1.1)) { liftG = g; return g; }
      return null;
    }
    return g;
  };
  world.carDir.x = fx * (physPose.speed < 0 ? -1 : 1); world.carDir.z = fz * (physPose.speed < 0 ? -1 : 1);
  let nx = physPose.x, nz = physPose.z;
  let g = canStand(nx, nz);
  const lift = liftG && g === liftG ? liftG : null; liftG = null;
  groundStuck = !g && (up || down) ? groundStuck + dt : g && Math.abs(physPose.speed) > 1 ? 0 : groundStuck;
  if (!g || hitsAt(nx, nz)) {
    if (resolveBlock(phys, physPose, prevX, prevZ, (x, z) => Boolean(canStand(x, z)) && !hitsAt(x, z), hitsAt(prevX, prevZ), dt)) {
      nx = physPose.x; nz = physPose.z;
      g = canStand(nx, nz) || here;
    }
  }
  if (lift && g === lift) { // basamağın üstüne kaldır (hız ve yön korunur)
    phys.reset({ x: physPose.x, y: lift.y, z: physPose.z, heading: physPose.heading, speed: physPose.speed });
    phys.getPose(physPose);
    groundStuck = 0;
  }
  Object.assign(carState, { x: physPose.x, y: physPose.y, z: physPose.z, heading: physPose.heading, speed: physPose.speed, lat: physPose.lat, yaw: physPose.yawRate, vy: physPose.vy, pitch: physPose.pitch, grounded: physPose.grounded, gear: physPose.gear, rpm: Math.max(0.14, Math.min(1, physPose.rpm)) });
  carSeg = g && g.road ? g.seg : null; carSegX = carState.x; carSegZ = carState.z;

  // Araçlarla çarpışma (carpisma.js düzlemsel darbe): sonucu fizik gövdesine geri yaz
  const bx = carState.x, bz = carState.z;
  const hit = crash.player(carState, spec, (x, z) => hitsAt(x, z));
  crash.step(dt);
  let tramPush = false;
  trams.nearCars(carState.x, carState.z, 24, (p, h, len) => {
    const dx = carState.x - p.x, dz = carState.z - p.z, sx = Math.sin(h), sz = Math.cos(h);
    const f = dx * sx + dz * sz, l = dx * sz - dz * sx;
    if (Math.abs(p.y - carState.y) < 4 && Math.abs(f) < len / 2 + 1.6 && Math.abs(l) < 2.3) {
      const push = (2.3 - Math.abs(l)) * Math.sign(l || 1);
      carState.x += sz * push; carState.z -= sx * push;
      carState.speed *= 0.9; tramPush = true;
    }
  });
  if (hit || tramPush) {
    const vx = fx * carState.speed + rx * carState.lat, vz = fz * carState.speed + rz * carState.lat;
    phys.setPlanar({ dx: carState.x - bx, dz: carState.z - bz, vx, vz, w: carState.yaw });
    phys.getPose(physPose);
    Object.assign(carState, { x: physPose.x, z: physPose.z, speed: physPose.speed, lat: physPose.lat, yaw: physPose.yawRate });
  }
  if (g && !g.water && physPose.grounded) { lastGood.x = carState.x; lastGood.y = carState.y; lastGood.z = carState.z; }
  physOk = true;

  if (import.meta.env.DEV) window.__yt?.afterCar?.(dt);

  const tod = TODS[todIndex];
  const headPow = headlightOverride === true ? 1.3 : headlightOverride === false ? 0 : tod.head;
  const av = Math.abs(carState.speed);
  // görsel: tekerlek yönlendirme açısı gerçek (pivot = açı × 0,5 olduğu için ×2); gövde yalpası fizikten geldiği için sahte yalpa kapalı
  playerCar.updateVisuals(carState.speed, physPose.steer * 2, physPose.braking && av > 0.5, handbrake && !locked, headPow, dt, 0, 0);
  audio.updateEngine(true, carState.speed, Boolean(up || (down && carState.speed < 0.5)), (physPose.slip > 0.12 && av > 6) || physPose.wheelSlip > 0.25, carState.rpm, spec.ev);
  checkPortals(dt);
  physSync = { spec: playerCar.spec, x: carState.x, z: carState.z, h: carState.heading, v: carState.speed };
}

function stepCarArcade(dt) {
  const spec = playerCar.spec || specOf('taxi');
  const locked = Boolean(boarding);
  const up = !locked && (keys.KeyW || keys.ArrowUp);
  const down = !locked && (keys.KeyS || keys.ArrowDown);
  const left = !locked && (keys.KeyA || keys.ArrowLeft);
  const right = !locked && (keys.KeyD || keys.ArrowRight);
  const handbrake = !locked && Boolean(keys.Space);
  const c = carState;

  // --- boyuna: güç/kütle, sürükleme, yokuş ---
  const v = c.speed, av = Math.abs(v);
  const P = (spec.kw * 1000 * 0.75) / spec.kg;          // W/kg
  const aMax = Math.min(9.81 * spec.grip * (spec.rwd ? 0.6 : 0.55), P / Math.max(av, 4.2));
  const dragK = (P / Math.pow(spec.vmax / 3.6, 3)) * 0.96;
  let ax = 0;
  // tekerin yola bastırdığı kuvvet: yokuşta cos(eğim) kadar azalır, teker havadaysa çekiş ve fren yok
  const tr = c.grounded === false ? 0 : Math.cos(c.pitch);
  if (up) ax += (v >= -0.5 ? aMax : 9.5) * tr;
  if (down) ax -= (v > 0.4 ? 8.6 * Math.min(1, spec.grip) : Math.min(3.2, P / Math.max(av, 4)) * (av > 9 ? 0 : 1)) * tr;
  if (handbrake) ax -= Math.sign(v) * 5.2 * tr;
  ax -= v * av * dragK + Math.sign(v) * Math.min(av * 4, up ? 0.12 : 0.55);
  ax -= 9.81 * Math.sin(c.pitch) * (av < 0.4 && !up && !down ? 0 : 1);
  const nv = v + ax * dt;
  c.speed = !up && !down && Math.abs(nv) < 0.12 ? 0 : (handbrake || (down && v > 0.4)) && nv * v < 0 ? 0 : nv;

  // --- enine: bisiklet modeli (düşük hızda kinematik) ---
  const target = (left ? 1 : 0) - (right ? 1 : 0);
  const rate = target === 0 ? 9 : 5.5;
  c.steer += clampN(target - c.steer, -rate * dt, rate * dt);
  const wb = spec.wz[0] - spec.wz[1];
  const maxDelta = Math.min(0.62, (1.2 * spec.grip * 9.81 * wb) / Math.max(1, av * av) + 0.018);
  const delta = c.steer * maxDelta;
  const la = wb * 0.47, lb = wb * 0.53, k2 = wb * wb * 0.29;
  const mu = spec.grip * 9.81;
  const sub = 2, h = dt / sub;
  let slipR = 0;
  for (let q = 0; q < sub; q++) {
    const vx = c.speed, avx = Math.max(0.5, Math.abs(vx)), sg = Math.sign(vx) || 1;
    const rk = (vx * Math.tan(delta)) / wb, vk = rk * lb;
    const s = Math.min(1, Math.max(0, (Math.abs(vx) - 3.5) / 4.5));
    const aF = Math.atan2(c.lat + c.yaw * la, avx) - delta * sg, aR = Math.atan2(c.lat - c.yaw * lb, avx);
    const C = 62;
    const muR = mu * (handbrake ? 0.42 : up && spec.rwd ? 0.93 : 1);
    const fF = -clampN(C * aF, -mu, mu) * (lb / wb), fR = -clampN(C * aR, -muR, muR) * (la / wb);
    slipR = Math.abs(aR);
    c.lat += (fF * Math.cos(delta) + fR - vx * c.yaw) * h * s;
    c.yaw += ((la * fF * Math.cos(delta) - lb * fR) / k2) * h * s;
    c.lat += (vk - c.lat) * (1 - s) * Math.min(1, h * 14);
    c.yaw += (rk - c.yaw) * (1 - s) * Math.min(1, h * 14);
    if (Math.abs(vx) < 0.15) { c.lat *= 0.7; c.yaw *= 0.7; }
    c.heading += c.yaw * h;
  }
  c.lat = clampN(c.lat, -14, 14);
  if (slipR > 0.25 && av > 5) c.speed -= Math.sign(c.speed) * Math.min(av, slipR * 3.2 * dt);

  // vites/devir
  if (spec.ev) { c.gear = 1; c.rpm = Math.min(1, av / (spec.vmax / 3.6)); } else {
    const ratio = (g) => (av * GEARS[g]) / 58;
    if (c.gear < 6 && ratio(c.gear) > 0.86) c.gear++;
    else if (c.gear > 1 && ratio(c.gear) < 0.36) c.gear--;
    c.rpm = Math.max(0.14, Math.min(1, ratio(c.gear)));
  }

  // Sürüşte kamera yavaşça aracın arkasına hizalanır
  if (!mouseDragging && document.pointerLockElement !== canvas && av > 2) camYawOffset *= Math.exp(-2.2 * dt);

  const fx = Math.sin(carState.heading), fz = Math.cos(carState.heading), rx = fz, rz = -fx;
  const hl = spec.L / 2 - 0.05, hwid = spec.W / 2 - 0.03;
  const CORNERS = [[hl, 0], [hl, hwid], [hl, -hwid], [-hl, hwid], [-hl, -hwid], [0, hwid], [0, -hwid]];
  if (spec.L > 6) CORNERS.push([hl / 2, hwid], [hl / 2, -hwid], [-hl / 2, hwid], [-hl / 2, -hwid]);
  const hitsAt = (x, z) => CORNERS.some(([a, b]) => {
    const px = x + fx * a + rx * b, pz = z + fz * a + rz * b;
    if (!world.hitsBuilding(px, pz, carState.y + 0.9)) return false;
    if (crash.carAt(px, pz, carState.y) && !world.hitsBuilding(px, pz, carState.y + 0.9, true)) return false; // itilebilir araç: carpisma.js çözer
    // yola taşan bina köşesi engel sayılmaz; eşya ve park etmiş araç sayılır
    return !(onRoad && !world.hitsProp(px, pz, carState.y + 0.9) && (world.onCarriageway(px, pz, carState.y, null, 0.25, world.netV2 ? 2.6 : 4) || world.inPassage(px, pz, carState.y + 0.9)));
  });
  // ışınlanma, yeniden doğma, araç değişimi: konum adım dışında değiştiyse eski yol parçası geçersiz
  if (Math.hypot(carState.x - carSegX, carState.z - carSegZ) > 3) carSeg = null;
  world.carDir.x = fx * (carState.speed < 0 ? -1 : 1); world.carDir.z = fz * (carState.speed < 0 ? -1 : 1);
  const canStand = (x, z) => {
    const g = world.groundAt(x, z, carState.y, carSeg);
    if (!g || (g.water && carState.y < 2.2)) return null;
    if (g.foreign && onRoad && groundStuck <= 0.5) return null; // bağlantısız, farklı kottaki komşu yol: kenar bariyer gibi tutar
    // köprü/istinat kenarı: korkuluk aracı tutar
    if (carState.y - g.y > 1.6 && Math.abs(carState.vy) < 0.5 && onRoad && !(g.road && groundStuck > 0.5)) return null;
    // dik set / yüksek duvar
    if (g.y - carState.y > (g.road && (onRoad || groundStuck > 0.5) ? 1.75 : 1.1)) return null;
    return g;
  };
  const here = world.groundAt(carState.x, carState.z, carState.y, carSeg);
  const onRoad = Boolean(here && here.road);

  let nx = carState.x + (fx * carState.speed + rx * carState.lat) * dt;
  let nz = carState.z + (fz * carState.speed + rz * carState.lat) * dt;
  let g = canStand(nx, nz);
  // zemin yüzünden takılı kalma süresi: yarım saniyeyi geçerse yol üstündeki basamağa izin verilir
  groundStuck = !g && (up || down) ? groundStuck + dt : g && Math.abs(carState.speed) > 1 ? 0 : groundStuck;
  if (!g || hitsAt(nx, nz)) {
    // duvara sürtünerek kay: önce x, sonra z ekseni
    let slid = false;
    for (const [tx, tz] of [[nx, carState.z], [carState.x, nz]]) {
      const g2 = canStand(tx, tz);
      if (g2 && !hitsAt(tx, tz)) { nx = tx; nz = tz; g = g2; slid = true; break; }
    }
    carState.lat *= 0.4;
    if (slid) carState.speed *= Math.exp(-3.5 * dt);
    else if (hitsAt(carState.x, carState.z)) {
      // sıkışmış: geri çıkmasına izin ver (ama istinat duvarından / setten yukarı değil; araç zaten gömülüyse serbest)
      g = here;
      nx = carState.x + fx * carState.speed * dt * 0.5; nz = carState.z + fz * carState.speed * dt * 0.5;
      if (here && here.y - carState.y < 1.1 && !canStand(nx, nz)) { nx = carState.x; nz = carState.z; carState.speed *= -0.22; }
      if (Math.abs(carState.speed) > 4) carState.speed *= 0.9;
    } else {
      carState.speed *= -0.22;
      nx = carState.x; nz = carState.z; g = here;
    }
  }
  carState.x = nx; carState.z = nz;
  carSeg = g && g.road ? g.seg : null; carSegX = nx; carSegZ = nz;

  // Araçlarla çarpışma: trafik, park etmiş ve bırakılmış araçlar (kütleli darbe, carpisma.js)
  crash.player(carState, spec, (x, z) => hitsAt(x, z));
  crash.step(dt);
  trams.nearCars(carState.x, carState.z, 24, (p, h, len) => {
    const dx = carState.x - p.x, dz = carState.z - p.z, sx = Math.sin(h), sz = Math.cos(h);
    const f = dx * sx + dz * sz, l = dx * sz - dz * sx;
    if (Math.abs(p.y - carState.y) < 4 && Math.abs(f) < len / 2 + 1.6 && Math.abs(l) < 2.3) {
      const push = (2.3 - Math.abs(l)) * Math.sign(l || 1);
      carState.x += sz * push; carState.z -= sx * push;
      carState.speed *= 0.9;
    }
  });

  if (g) {
    // Düşey: gövde iki aksın altındaki zemine (ağırlık merkezinin izdüşümünde) yay–sönümleyiciyle bağlı. Yay yalnız iter: yol gövdenin
    // düşebileceğinden hızlı alçalırsa (tepede v²·eğrilik > g) teker yükü kalkar, gövde serbest düşer. Sabit yokuşta gövde yolu
    // gecikmesiz izler (Aşama 4'e dek kot saniyede 18 kat yaklaşan bir süzgeçti: %27 yokuşta 20 m/sn'de 0,3 m geri kalıyordu; düşüş 26 m/sn²).
    const ref = axleGround(g);
    // zeminin düşey hızı = ileri hız × dingil mesafesi boyunca eğim. Kare farkı (dRef/dt) kullanılmaz: kavşak kenarındaki birkaç cm'lik
    // basamak bir karede 0,1 m ise 6 m/sn düşey hız sayılır ve gövdeyi fırlatır. Basamağı lastik ve yay karşılar; %45'ten dik eğim yol sayılmaz.
    const vRef = susp.ok && Math.abs(susp.slope) <= 0.45 ? carState.speed * susp.slope : 0;
    const e = ref - carState.y, eDot = vRef - carState.vy;
    // yayın ittiği ivme (çekemez). Teker sarkma sınırının (12 cm) ötesinde yerden kesilmiştir: yay da sönümleyici de itmez.
    // (Aşama 6'ya dek sönümleyici havada da itiyordu: 1 m'den düşen gövde yere 4,1 yerine 2,3 m/sn ile değiyor, tepede havada süzülüyordu.)
    const lift = e < -SUSP_DROOP ? 0 : Math.max(0, GRAV + SUSP_K * Math.min(e, SUSP_STOP) + SUSP_C * eDot);
    carState.vy += (lift - GRAV) * dt;
    carState.y += carState.vy * dt;
    if (ref - carState.y > SUSP_STOP) { carState.y = ref - SUSP_STOP; carState.vy = Math.max(carState.vy, vRef); } // tampon: lastik ve süspansiyon sonu
    // basamak çıkışı (kaldırım, kavşak kenarı): tampon gövdeyi kaldırır; yolun çok altında kalmaz
    carState.grounded = carState.y - ref < SUSP_DROOP;
    susp.ok = true; susp.ref = ref; susp.x = carState.x; susp.z = carState.z;
    if (!g.water) { lastGood.x = carState.x; lastGood.y = carState.y; lastGood.z = carState.z; }
  } else susp.ok = false;

  if (import.meta.env.DEV) window.__yt?.afterCar?.(dt); // sürüş gözcüsü (dev/surus.js)

  const tod = TODS[todIndex];
  const headPow = headlightOverride === true ? 1.3 : headlightOverride === false ? 0 : tod.head;
  playerCar.updateVisuals(carState.speed, carState.steer * Math.max(0.35, maxDelta / 0.62), Boolean(down && carState.speed > 0.5), handbrake, headPow, dt, -carState.yaw * 0.6);
  audio.updateEngine(true, carState.speed, Boolean(up), (slipR > 0.16 && av > 6) || (handbrake && av > 4), carState.rpm, spec.ev);
  checkPortals(dt);
}

const clampN = (v, a, b) => (v < a ? a : v > b ? b : v);

// Tünel: ağızdan içeri giren araç diğer uçtan aynı hızla çıkar
let tunnelCool = 0;
function checkPortals(dt) {
  tunnelCool -= dt;
  if (tunnelCool > 0) return;
  const on = world.segAt(carState.x, carState.z, carState.y);
  if (on && on.tn) return; // geçilebilir tünelin tüpündeyiz: yandaki tünelin ağzı ışınlamasın / geri çevirmesin
  let best = null, bl = 1e9;
  for (const p of world.portals) {
    if (p.thru) continue; // geçilebilir tünel: araç tüpten sürerek geçer
    const dx = carState.x - p.x, dz = carState.z - p.z;
    if (dx * dx + dz * dz > 400 || Math.abs(carState.y - p.y) > 4) continue;
    const inn = dx * p.dx + dz * p.dz, lat = Math.abs(dx * p.dz - dz * p.dx);
    const dir = Math.sin(carState.heading) * p.dx + Math.cos(carState.heading) * p.dz;
    if (inn > -2.5 && inn < 15 && lat < p.hw + 0.6 && dir * carState.speed > 0.5) {
      const score = lat + (p.open ? 0 : 100); // yan tüpün kapalı ağzı açık olanı gölgelemesin
      if (score < bl) { bl = score; best = p; }
    }
  }
  if (!best) return;
  if (!best.open) { carState.speed *= -0.3; ui.showToast('Tek yön — bu ağızdan girilmez'); tunnelCool = 1; return; }
  const e = best.exit;
  tunnelCool = 4;
  ui.fade(true);
  pendingTunnel = { x: e.x + e.dx * 10, y: e.y, z: e.z + e.dz * 10, heading: Math.atan2(e.dx, e.dz), speed: Math.max(9, Math.abs(carState.speed)), t: performance.now(), wait: Math.min(2600, 500 + best.L * 0.5) };
  ui.showToast(`${best.name || 'Tünel'} · ${best.L > 950 ? (best.L / 1000).toFixed(1) + ' km' : best.L + ' m'}`);
}
let pendingTunnel = null;
function resolveTunnel() {
  const t = pendingTunnel, el = performance.now() - t.t;
  carState.x = t.x; carState.z = t.z;
  if (el < t.wait || (!world.isReadyAt(t.x, t.z) && el < 12000)) return;
  // Çıkış kotu ağzın kotuna göre seçilir: findNearestRoad yatayda en yakını verir, kotu bilmez; ağzın üstündeki
  // köprüye / yanındaki yüksek yola konup arazinin altında kalıyordu (ör. tünel 88 çıkışı: 128 yerine 121,6).
  const g = world.groundAt(t.x, t.z, t.y + 1);
  let y = t.y;
  if (g && g.road && Math.abs(g.y - t.y) < 2.5) y = g.y;
  else { const n = world.findNearestRoad(t.x, t.z, 25, 3); if (n && Math.abs(n[1] - t.y) < 3) y = n[1]; }
  carState.y = y;
  carState.heading = t.heading;
  carState.speed = t.speed; carState.lat = carState.yaw = carState.vy = 0;
  camera.position.set(t.x - Math.sin(t.heading) * 10, carState.y + 4, t.z - Math.cos(t.heading) * 10);
  pendingTunnel = null;
  ui.fade(false);
}

function stepFoot(dt) {
  const fwd = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
  const str = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
  const crouch = Boolean(keys.ControlLeft || keys.ControlRight);
  const sprint = Boolean(keys.ShiftLeft || keys.ShiftRight) && !crouch;
  const slow = Boolean(keys.AltLeft || keys.AltRight);

  const camHeading = footState.heading + camYawOffset;
  let mx = 0, mz = 0;
  if (fwd !== 0 || str !== 0) {
    const moveAngle = camHeading + Math.atan2(-str, fwd);
    const maxSpd = crouch ? 2.4 : slow ? 2.2 : sprint ? 8.2 : 4.6;
    mx = Math.sin(moveAngle) * maxSpd;
    mz = Math.cos(moveAngle) * maxSpd;
    footState.speed = maxSpd;
    // Karakter yürüdüğü yöne yumuşak dönsün
    const diff = Math.atan2(Math.sin(moveAngle - footState.heading), Math.cos(moveAngle - footState.heading));
    footState.heading += diff * Math.min(1, dt * 11);
    camYawOffset -= diff * Math.min(1, dt * 11);
  } else {
    footState.speed = 0;
  }

  if (keys.Space && footState.grounded) {
    footState.vy = 7.2;
    footState.grounded = false;
  }

  const fits = (x, z) => {
    const g = world.groundAt(x, z, footState.y + 0.3);
    if (!g || (g.water && footState.y < 1.2)) return false;
    if (g.y - footState.y > 0.9 && footState.grounded) return false;
    return !world.hitsBuilding(x, z, footState.y + 0.5);
  };
  const inside = world.hitsBuilding(footState.x, footState.z, footState.y + 0.5);
  const tx0 = footState.x + mx * dt, tz0 = footState.z + mz * dt;
  if (inside || fits(tx0, tz0)) { footState.x = tx0; footState.z = tz0; } else if (fits(tx0, footState.z)) footState.x = tx0;
  else if (fits(footState.x, tz0)) footState.z = tz0;
  const carHit = traffic.collide(footState.x, footState.z, footState.y, footState.heading, 0.3, 0.3);
  if (carHit) { footState.x += carHit.nx * carHit.pen; footState.z += carHit.nz * carHit.pen; }

  const gNow = world.groundAt(footState.x, footState.z, footState.y + 0.3);
  const groundY = gNow ? gNow.y : footState.y;
  footState.vy -= 21 * dt;
  footState.y += footState.vy * dt;
  if (footState.y <= groundY || (footState.grounded && footState.vy <= 0 && footState.y - groundY < 0.5)) {
    footState.y = groundY;
    footState.vy = 0;
    footState.grounded = true;
  } else if (footState.y - groundY > 0.6) footState.grounded = false;

  playerChar.root.position.set(footState.x, footState.y, footState.z);
  playerChar.root.rotation.y = footState.heading;
  playerChar.updateAnim(footState.speed, crouch, footState.grounded, dt);

  if (footState.speed > 0.5 && footState.grounded) {
    footstepTimer -= dt * (sprint ? 1.55 : 1.0);
    if (footstepTimer <= 0) {
      footstepTimer = 0.44;
      audio.playFootstep();
    }
  }
  audio.updateEngine(false, 0, false, false);
}

function stepFreeCam(dt) {
  const spd = (keys.ShiftLeft || keys.ShiftRight ? 110 : 38) * dt;
  const fwd = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
  const str = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
  const up = (keys.Space || keys.KeyE ? 1 : 0) - (keys.ControlLeft || keys.KeyQ ? 1 : 0);
  const fx = Math.sin(freeCam.yaw) * Math.cos(freeCam.pitch);
  const fy = Math.sin(freeCam.pitch);
  const fz = Math.cos(freeCam.yaw) * Math.cos(freeCam.pitch);
  const rx = -Math.cos(freeCam.yaw);
  const rz = Math.sin(freeCam.yaw);
  freeCam.x += (fx * fwd + rx * str) * spd;
  freeCam.y = Math.max(2, freeCam.y + (fy * fwd + up) * spd);
  freeCam.z += (fz * fwd + rz * str) * spd;
  audio.updateEngine(false, 0, false, false);
}

const carTilt = { p: 0, r: 0 };
function placeCar(dt = 0.016) {
  if (PHYSICS && physOk && !physMovedOutside()) { // fizik pozu: gerçek yunuslama ve yalpa (ara değerlenmiş)
    playerCar.root.position.set(physPose.x, physPose.y, physPose.z);
    playerCar.root.quaternion.set(physPose.qx, physPose.qy, physPose.qz, physPose.qw);
    carTilt.p = physPose.pitch; carTilt.r = physPose.roll;
    return;
  }
  playerCar.root.position.set(carState.x, carState.y, carState.z);
  const fx = Math.sin(carState.heading), fz = Math.cos(carState.heading);
  const at = (a, b) => { const g = world.groundAt(carState.x + fx * a + fz * b, carState.z + fz * a - fx * b, carState.y, carSeg); return g && Math.abs(g.y - carState.y) < 1.2 ? g.y : carState.y; };
  const pitch = Math.atan2(at(1.5, 0) - at(-1.5, 0), 3), roll = Math.atan2(at(0, 0.8) - at(0, -0.8), 1.6);
  const k = Math.min(1, dt * 10);
  carTilt.p += (pitch - carTilt.p) * k;
  carState.pitch = carTilt.p;
  carTilt.r += (roll - carTilt.r) * k;
  playerCar.root.rotation.order = 'YXZ';
  playerCar.root.rotation.set(-carTilt.p, carState.heading, carTilt.r);
}

function getActivePos() {
  if (mode === 'car') return { x: carState.x, y: carState.y, z: carState.z, heading: carState.heading, speed: carState.speed };
  if (mode === 'tram' && activeTram) return { x: activeTram.x, y: activeTram.y, z: activeTram.z, heading: activeTram.heading, speed: activeTram.speed };
  if (mode === 'freecam') return { x: freeCam.x, y: freeCam.y, z: freeCam.z, heading: freeCam.yaw, speed: 0 };
  return { x: footState.x, y: footState.y, z: footState.z, heading: footState.heading, speed: footState.speed };
}

// Gizli bir nesnenin gölgelendiricilerini arka planda derlemeye başlat (KHR_parallel_shader_compile varsa bloklamaz).
// Işık içeren nesnelere kullanma: geçici görünür yapılan ışık, derlenen ışık varyantını değiştirir.
function prewarm(obj) {
  const hidden = [];
  obj.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
  try { renderer.compileAsync(obj, camera, scene).catch(() => {}); } finally { for (const o of hidden) o.visible = false; }
}

// Kokpit görünümü açılıp kapanırken: dış model, kokpit ve yakın kırpma düzlemi (kokpit gözden ~0,3 m'de)
let cockpitOn = false;
const fpEuler = new THREE.Euler(), fpQuat = new THREE.Quaternion();
function setCockpit(on) {
  if (on === cockpitOn) return;
  cockpitOn = on;
  cockpit.setActive(on);
  playerCar.setExterior(!on);
  camera.near = on ? 0.12 : 0.4;
  camera.updateProjectionMatrix();
}

function updateCamera(dt) {
  const inCar = mode === 'car' && camMode === 2 && toolMode !== 3;
  setCockpit(inCar);
  if (mode === 'freecam') {
    camera.position.set(freeCam.x, freeCam.y, freeCam.z);
    const lx = freeCam.x + Math.sin(freeCam.yaw) * Math.cos(freeCam.pitch) * 20;
    const ly = freeCam.y + Math.sin(freeCam.pitch) * 20;
    const lz = freeCam.z + Math.cos(freeCam.yaw) * Math.cos(freeCam.pitch) * 20;
    camera.lookAt(lx, ly, lz);
    return;
  }

  const p = getActivePos();

  // Simge Yapı Yörüngesi (V = 3)
  if (camMode === 3) {
    let bestLm = null, bd = 700;
    for (const l of LANDMARKS) {
      const d = Math.hypot(l.x - p.x, l.z - p.z);
      if (d < bd) { bd = d; bestLm = l; }
    }
    if (bestLm) {
      camOrbitAngle += dt * 0.24;
      const R = bestLm.orbit || (bestLm.id === 'galata' ? 78 : 145);
      const gy = Math.max(0, bestLm.baseY ?? world.terrainHeightAt(bestLm.x, bestLm.z) ?? p.y);
      camera.position.set(bestLm.x + Math.cos(camOrbitAngle) * R, gy + Math.max(58, R * 0.32), bestLm.z + Math.sin(camOrbitAngle) * R);
      camera.lookAt(bestLm.x, gy + 30, bestLm.z);
      return;
    }
    camMode = 0;
  }

  const lookBack = keys.KeyC ? Math.PI : 0;
  const yaw = p.heading + camYawOffset + lookBack;
  const fx = Math.sin(yaw), fz = Math.cos(yaw);

  // Araç içi (sürücü koltuğu): dış model gizli, kokpit çizili. Kamera gövdeye bağlı (yalpalamayı hisseder).
  if (inCar) {
    cockpit.update(carState.speed, carState.steer, carState.rpm, performance.now());
    const ch = playerCar.chassis;
    ch.updateWorldMatrix(true, false);
    camera.position.copy(cockpit.eye);
    ch.localToWorld(camera.position);
    // gövde yönü × bakış (fare ile çevrilebilir; C ile arkaya)
    ch.getWorldQuaternion(camera.quaternion);
    // varsayılan bakış ~6° aşağı: yol, kaput ve göstergeler birlikte görünsün
    fpEuler.set(-(camPitch - 0.22) * 0.8 - 0.1, Math.PI + camYawOffset + lookBack, 0, 'YXZ');
    camera.quaternion.multiply(fpQuat.setFromEuler(fpEuler));
    return;
  }

  // Dürbün veya 1. Şahıs kamera
  if (toolMode === 3 || camMode === 2) {
    const eyeH = mode === 'car' ? Math.max(1.12, (playerCar.spec?.H || 1.46) * 0.8) : mode === 'tram' ? 2.4 : 1.68;
    const fwdOff = mode === 'car' ? 0.02 : 0.2, seat = mode === 'car' ? 0.36 : 0;
    camera.position.set(p.x + Math.sin(p.heading) * fwdOff + Math.cos(p.heading) * seat, p.y + eyeH, p.z + Math.cos(p.heading) * fwdOff - Math.sin(p.heading) * seat);
    camera.lookAt(
      camera.position.x + fx * Math.cos(camPitch) * 30,
      camera.position.y - Math.sin(camPitch) * 22 + 0.3,
      camera.position.z + fz * Math.cos(camPitch) * 30
    );
    return;
  }

  // 3. Şahıs Takip Kamerası (Araç / Yaya / Tramvay)
  const big = mode === 'car' ? Math.max(0, (playerCar.spec?.L || 4.5) - 4.8) : 0;
  const dist = mode === 'car' ? (camMode === 0 ? 8.6 : 6.0) + big * 0.9 : mode === 'tram' ? 15.0 : (camMode === 0 ? 4.4 : 2.9);
  const baseH = mode === 'car' ? (camMode === 0 ? 3.1 : 2.3) + big * 0.22 : mode === 'tram' ? 5.2 : 2.1;
  let useD = dist;
  // kamera bina içine girmesin
  for (let q = 0; q < 6; q++) {
    const qx = p.x - fx * useD * Math.cos(camPitch), qz = p.z - fz * useD * Math.cos(camPitch);
    if (!world.hitsBuilding(qx, qz, p.y + baseH, true)) break;
    useD *= 0.78;
  }
  const tx = p.x - fx * useD * Math.cos(camPitch);
  const tz = p.z - fz * useD * Math.cos(camPitch);
  const cg = world.groundAt(tx, tz, p.y + 1.5);
  const gy = cg ? cg.y : p.y;
  const ty = Math.max(p.y + baseH + Math.sin(camPitch) * dist * 0.75, gy + 1.4);

  const smooth = 1 - Math.exp(-8.5 * dt);
  camera.position.x += (tx - camera.position.x) * smooth;
  camera.position.y += (ty - camera.position.y) * smooth;
  camera.position.z += (tz - camera.position.z) * smooth;
  camera.lookAt(p.x + fx * 6, p.y + (mode === 'car' ? 1.35 : 1.45), p.z + fz * 6);
}

// ---------- Açılış & Yükleme Akışı (Sete Colinas Tarzı) ----------
const bootEl = document.getElementById('boot');
const btnPlay = document.getElementById('btn-play');
btnPlay.disabled = false;
btnPlay.textContent = 'OYNA';
const bootStartWrap = document.getElementById('boot-start-wrap');
const bootLoader = document.getElementById('boot-loader');
const bootStage = document.getElementById('boot-stage');
const bootBar = document.getElementById('boot-bar');
const bootTip = document.getElementById('boot-tip');
const bootReadyEl = document.getElementById('boot-ready');
const bootTram = document.getElementById('boot-tram');

let bootReady = false;
let tipIdx = 0;
let tipInterval = null;

const STAGES = [
  'Arnavut kaldırımları döşeniyor…',
  'Tarihî Yarımada ve Haliç yükseltiliyor…',
  'Çınarlar ve sokak lambaları yerleştiriliyor…',
  'Shader’lar derleniyor…',
  'İstanbul sokakları açılıyor…',
];

function setBootProgress(pct) {
  const clamped = Math.max(0, Math.min(100, pct));
  bootBar.style.width = `${clamped}%`;
  const stageIdx = Math.min(STAGES.length - 1, Math.floor((clamped / 100) * STAGES.length));
  bootStage.textContent = STAGES[stageIdx];
  // Kırmızı tramvayı sahil hattı boyunca ilerlet
  const tx = 120 + (clamped / 100) * 1240;
  bootTram.setAttribute('transform', `translate(${tx.toFixed(0)}, 688)`);
}

function finishBoot() {
  if (!bootReady || playing) return;
  clearInterval(tipInterval);
  audio.unlock();
  audio.setRadioActive(true);
  playing = true;
  bootEl.classList.add('fade-out');
  setTimeout(() => { bootEl.style.display = 'none'; }, 700);
  ui.showHUD(true);
  ui.showRadioBanner(audio.getStation());
  ui.showToast('Hoş geldin! Galata Köprüsü\'ndesin — M harita, F in/bin, Q radyo');
}

bootReadyEl.addEventListener('click', finishBoot);

btnPlay.addEventListener('click', async () => {
  audio.unlock();
  bootStartWrap.style.display = 'none';
  bootLoader.classList.add('active');
  bootTip.textContent = LOADING_TIPS[0];
  tipInterval = setInterval(() => {
    tipIdx = (tipIdx + 1) % LOADING_TIPS.length;
    bootTip.textContent = LOADING_TIPS[tipIdx];
  }, 3800);

  setBootProgress(12);
  const START = { x: -344, z: -1524 }; // Galata Köprüsü, Karaköy yönü
  await world.init(START.x, START.z, (done, total) => {
    setBootProgress(15 + (done / Math.max(1, total)) * 80);
  });

  // Yola hizalı, en sağ şeritte başla
  const nearRoad = world.findNearestRoad(START.x, START.z, 300, 1) || world.findNearestRoad(START.x, START.z, 600, 4);
  if (nearRoad) {
    const [rx, ry, rz, rh, seg] = nearRoad, off = Math.max(0, seg.hw - 1.8);
    spawn = { x: rx - Math.cos(rh) * off, z: rz + Math.sin(rh) * off, y: ry, heading: rh };
  }
  carState.x = spawn.x;
  carState.z = spawn.z;
  carState.heading = spawn.heading;
  carState.y = spawn.y ?? 25;
  Object.assign(lastGood, { x: carState.x, y: carState.y, z: carState.z });
  placeCar();
  camera.position.set(carState.x - Math.sin(carState.heading) * 10, carState.y + 5, carState.z - Math.cos(carState.heading) * 10);

  // Başlangıç noktasının önünde, yol kenarında hazır bir Seat Leon
  {
    const h = spawn.heading, x = spawn.x + Math.sin(h) * 11 - Math.cos(h) * 2.9, z = spawn.z + Math.cos(h) * 11 + Math.sin(h) * 2.9, g = world.groundAt(x, z, carState.y + 1);
    if (g && !g.water) traffic.dropCar(x, g.y, z, spawn.heading, 'leon', 0xb3201f);
  }

  setBootProgress(100);
  ui.setOverview(world.getOverview());

  // Kısa shader derleme ısınması
  applyTOD(todIndex, false);
  post.render(scene, camera, 0, 0.016, sunDirV);
  // Gizli duran ama sonradan görünecek nesneler (kokpit: iç kamera, yürüyen karakter: arabadan iniş) ilk görünüşte derlenmesin
  if (playerCar.spec) cockpit.update(0, 0, 0, performance.now());
  prewarm(cockpit.group);
  prewarm(playerChar.root);

  bootLoader.classList.remove('active');
  bootReadyEl.classList.add('active');
  bootReady = true;
});

// ---------- Ana Oyun Döngüsü ----------
const camDir = new THREE.Vector3();
let last = performance.now();
let hudCounter = 0;
let frameNo = 0;
let overviewSynced = false;
let autoDowngraded = false;
const perf = { t: 0, n: 0 };
let frozenElapsed = null; // yalnızca geliştirme test kareleri için (bulut/su/rüzgâr sabit)

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const elapsed = frozenElapsed ?? now * 0.001;

  if (!overviewSynced && world.getOverview()) {
    ui.setOverview(world.getOverview());
    overviewSynced = true;
  }

  const active = getActivePos();
  if (bootReady) world.updateTiles(active.x, active.z, pendingTp || pendingTunnel ? 22 : 5);

  if (pendingTp) {
    resolveFastTravel();
  } else if (pendingTunnel) {
    resolveTunnel();
  } else if (playing && !ui.isPaused()) {
    if (boarding) stepBoarding(dt);
    if (mode === 'car') stepCar(dt);
    else if (mode === 'foot' && boarding) playerCar.updateVisuals(0, 0, false, false, 0, dt);
    else if (mode === 'foot') { stepFoot(dt); playerCar.updateVisuals(0, 0, false, false, 0, dt); }
    else if (mode === 'freecam') stepFreeCam(dt);
    else if (mode === 'tram' && activeTram) {
      audio.updateEngine(false, 0, false, false);
    }

    const nightGlow = TODS[todIndex].lamp;
    camera.getWorldDirection(camDir);
    const cam = { x: camera.position.x, z: camera.position.z, dx: camDir.x, dz: camDir.z };
    const you = mode === 'freecam' ? null : mode === 'car'
      ? { x: carState.x, y: carState.y, z: carState.z, heading: carState.heading, speed: carState.speed, L: playerCar.spec?.L || 4.4, W: playerCar.spec?.W || 1.9, car: true }
      : { x: footState.x, y: footState.y, z: footState.z, heading: footState.heading, speed: footState.speed, L: 0.6, W: 0.6, car: false };
    const parkedCar = { x: carState.x, y: carState.y, z: carState.z, heading: carState.heading, speed: 0, L: playerCar.spec?.L || 4.4, W: playerCar.spec?.W || 1.9 };
    const qScale = settings.quality === 'high' ? 1 : settings.quality === 'medium' ? 0.55 : 0.35;
    traffic.update(dt, active.x, active.z, settings.trafficDensity * qScale, nightGlow, mode === 'tram' || mode === 'freecam' ? parkedCar : you, cam, { trams, peds: cityLife.peds });
    const onRail = traffic.cars.filter((q) => q.active && Math.hypot(q.x - active.x, q.z - active.z) < 200);
    trams.update(dt, nightGlow, active.x, active.z, (you && mode !== 'tram' ? [you, parkedCar] : [parkedCar]).concat(onRail));
    cityLife.update(dt, elapsed, active.x, active.y, active.z, settings.crowdDensity * qScale, nightGlow, you, cam);
  }

  placeCar(dt);
  updateCamera(dt);

  // Oyuncu aracının dinamik çift far huzmesi (gece & yağmurda yol/bina aydınlatması)
  {
    const tod = TODS[todIndex];
    const hPow = headlightOverride === true ? 1.3 : headlightOverride === false ? 0 : tod.head;
    const fx = Math.sin(carState.heading), fz = Math.cos(carState.heading);
    const halfL = (playerCar.spec?.L || 4.4) * 0.48;
    G.uHeadPos.value.set(carState.x + fx * halfL, carState.y + 0.78, carState.z + fz * halfL);
    G.uHeadDir.value.set(fx, -0.04, fz).normalize();
    G.uHeadPow.value = mode === 'freecam' ? 0 : hPow;
  }

  // Güneş gölge kutusu & gökyüzü/Boğaz suyu güncellemesi
  env.update(elapsed, frozenElapsed === null ? dt : 0, camera.position);
  // lamba haritası ve çim ayrı karelerde (aynı kareye binince takılma büyüyordu)
  const fn = frameNo++ % 10;
  if (fn === 0) lampMap.update(active.x, active.z, world.getLoadedTiles().values(), world.getLampVersion());
  else if (fn === 5) world.updateGrass(camera.position.x, camera.position.z, settings.quality !== 'low');

  // Yavaş cihazlarda otomatik gölge optimizasyonu
  if (playing && !ui.isPaused() && settings.shadows && !autoDowngraded && !world.isPending()) {
    perf.t += dt;
    perf.n++;
    if (perf.t > 5) {
      if (perf.n / perf.t < 18 && document.visibilityState === 'visible') {
        autoDowngraded = true;
        settings.shadows = false;
        applyGraphicsSettings();
        ui.showToast('Performans için dinamik gölgeler kapatıldı (Ayarlardan açabilirsin)');
      }
      perf.t = 0;
      perf.n = 0;
    }
  }

  // HUD & Etkileşim İpuçları (~20 Hz)
  if (playing && !ui.isPaused()) {
    hudCounter++;
    if (hudCounter % 2 === 0) {
      const street = world.streetNameAt(active.x, active.z);
      const dist = neighborhoodAt(active.x, active.z);
      const camYaw = mode === 'freecam' ? freeCam.yaw : Math.atan2(active.x - camera.position.x, active.z - camera.position.z);
      ui.updateHUD(
        {
          x: active.x,
          z: active.z,
          heading: active.heading,
          speed: active.speed,
          carX: carState.x,
          carZ: carState.z,
          mode,
          camYaw,
          vehName: playerCar.type ? CATALOG[playerCar.type].name : '',
          gear: playerCar.spec?.ev ? 'E' : carState.gear < 0 || carState.speed < -0.5 ? 'R' : Math.abs(carState.speed) < 0.3 ? 'N' : String(carState.gear),
          rpm: carState.rpm,
        },
        world,
        street,
        dist
      );

      // Bağlamsal etkileşim ipucu
      if (mode === 'foot') {
        const e = boarding ? null : nearestEnterable();
        const nearTram = e ? null : trams.findNearest(footState.x, footState.z, 12);
        if (e) ui.setPrompt('F', `${CATALOG[e.type].name} — Bin`);
        else if (nearTram) ui.setPrompt('F', `${nearTram.name} — Bin`);
        else ui.setPrompt('', '');
      } else if (mode === 'tram') {
        ui.setPrompt('F', 'Tramvaydan İn  ·  [E] Zil Çal');
      } else {
        ui.setPrompt('', '');
      }
    }
  }

  post.render(scene, camera, elapsed, dt, sunDirV);
}
renderer.setAnimationLoop(frame);

// Geliştirme sürümünde test/inceleme kancası (üretim derlemesine girmez)
if (import.meta.env.DEV) {
  window.__yt = {
    THREE, scene, camera, renderer, world, post, env, G, lampMap, people, traffic, crash, trams, cityLife, carState, footState, freeCam, settings, keys, ui,
    applyTOD,
    setMode: (m) => { mode = m; },
    getMode: () => mode,
    isPlaying: () => playing,
    fly(x, y, z, yaw = 0, pitch = -0.3) {
      mode = 'freecam';
      Object.assign(freeCam, { x, y, z, yaw, pitch });
    },
    travel: startFastTravel,
    step: (dt) => { if (pendingTp) { const a = getActivePos(); world.updateTiles(a.x, a.z, 30); resolveFastTravel(); } else if (pendingTunnel) { world.updateTiles(carState.x, carState.z, 30); resolveTunnel(); } else if (mode === 'car') { if (boarding) stepBoarding(dt); stepCar(dt); placeCar(dt); } else if (mode === 'foot') { if (boarding) stepBoarding(dt); else stepFoot(dt); } updateCamera(dt); },
    kokpit: cockpit, // iç mekân modeli denemesi: __yt.kokpit.status() / reload() / tune({...})
    toggleVehicleMode, stepBoarding: (dt) => boarding && stepBoarding(dt), isBoarding: () => Boolean(boarding), playerCar, nearestEnterable,
    tunnel: () => pendingTunnel, resolveTunnel, carSeg: () => carSeg, carSpec: () => playerCar.spec || specOf('taxi'), setCarSeg: (s) => { carSeg = s; carSegX = carState.x; carSegZ = carState.z; },
    isTraveling: () => Boolean(pendingTp),
    // test kareleri için: düşük FPS'te gölgelerin kendiliğinden kapanmasını engelle
    freezePerf: () => { autoDowngraded = true; },
    freezeTime: (t) => { frozenElapsed = t; },
    setCamMode: (m) => { camMode = m; },
    // performans ölçümü için: tam oyun karesi (simülasyon + çizim) ve kalite ayarlarını uygula
    frame, applyGraphicsSettings, sun,
    pauseLoop: (on) => renderer.setAnimationLoop(on ? null : frame),
    // döngüyü beklemeden tek kare çiz (sayfa arka plandayken tarayıcı döngüyü neredeyse durdurur)
    renderNow() {
      const elapsed = frozenElapsed ?? performance.now() * 0.001;
      placeCar(1 / 60);
      updateCamera(1 / 60);
      env.update(elapsed, 0, camera.position);
      const a = getActivePos();
      lampMap.update(a.x, a.z, world.getLoadedTiles().values(), world.getLampVersion());
      post.render(scene, camera, elapsed, 1 / 60, sunDirV);
    },
    // açılış ekranını atlayıp oyunu başlat (test için)
    async boot() {
      if (playing) return true;
      if (!bootReady) btnPlay.click();
      while (!bootReady) await new Promise((r) => setTimeout(r, 200));
      finishBoot();
      return true;
    },
  };
  import('./dev/shots.js').then((m) => m.installShots(window.__yt));
  import('./dev/maptest.js').then((m) => m.installMapTest(window.__yt));
  import('./dev/nettest.js').then((m) => m.installNetTest(window.__yt));
  import('./dev/surus.js').then((m) => m.installSurus(window.__yt));
}
