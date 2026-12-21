import * as THREE from 'three';
import { createFerryKit, builder, capsule } from './ferries.js';
import { CATALOG, streetGeo, hqStreetGeo, setHQTrafficNight, specOf, loadFull, typeOf } from './vehicleModels.js';
import { upgradeVehicleToAAA } from './aaaVehicle.js';
import { upgradeHQVehicle } from './hqVehicle.js';
import { section, laneCenter, connectLanes, mergeLane, connector, signalState, signalAxis, signalEntry, signalClock, SIGNAL_T } from './roadnet.js';
import { G as GFX } from './gfx/materials.js';
import { railStep, wreckStep } from './carpisma.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

// ---------- Plaka & tabela ----------
function makePlateTex(text) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 32;
  const g = c.getContext('2d');
  g.fillStyle = '#f5f5f5'; g.fillRect(0, 0, 128, 32);
  g.fillStyle = '#0f3d91'; g.fillRect(0, 0, 16, 32);
  g.fillStyle = '#ffffff'; g.font = 'bold 9px sans-serif'; g.fillText('TR', 2, 24);
  g.fillStyle = '#111111'; g.font = 'bold 17px monospace'; g.fillText(text, 22, 23);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function makeTaxiSignTex() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 48;
  const g = c.getContext('2d');
  g.fillStyle = '#ffd54f'; g.fillRect(0, 0, 128, 48);
  g.strokeStyle = '#111'; g.lineWidth = 4; g.strokeRect(2, 2, 124, 44);
  g.fillStyle = '#111'; g.font = '900 26px sans-serif'; g.textAlign = 'center'; g.fillText('TAKSİ', 64, 33);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------- Oyuncu aracı (GLB: açılan kapılar, dönen tekerlekler, iç mekân) ----------
export function createPlayerCar(scene, style = 'taxi') {
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);
  const paintMat = new THREE.MeshPhysicalMaterial({ color: 0xf2b01e, roughness: 0.38, metalness: 0.25, clearcoat: 0.8, clearcoatRoughness: 0.12 });
  const detailMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.25 });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x0c1116, roughness: 0.05, metalness: 0.25, clearcoat: 1.0, transparent: true, opacity: 0.58, side: THREE.DoubleSide });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfff4d6, emissive: 0xffe4a0, emissiveIntensity: 0.5, roughness: 0.2 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x8c1410, emissive: 0x881008, emissiveIntensity: 0.4, roughness: 0.25 });
  const defaultSignTex = makeTaxiSignTex();
  const signMat = new THREE.MeshStandardMaterial({ map: defaultSignTex, emissive: 0xffc845, emissiveIntensity: 0.4, roughness: 0.3 });
  const plateMat = new THREE.MeshBasicMaterial({ map: makePlateTex('34 YDT 07') });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6 });
  const MAT = { paint: paintMat, detail: detailMat, glass: glassMat, head: headMat, tail: tailMat };

  let wheels = [], doors = {}, extras = [], model = null, spec = null, token = 0, aaa = null;
  let exterior = true; // birinci şahısta dış model gizlenir (kokpit çizilir)
  const headLight = new THREE.SpotLight(0xfff1cf, 0, 95, 0.54, 0.65, 1.1);
  headLight.position.set(0, 0.85, 2.2);
  const headTarget = new THREE.Object3D();
  headTarget.position.set(0, -0.3, 18);
  root.add(headLight, headTarget);
  headLight.target = headTarget;
  const doorAnim = { FL: 0, FR: 0, target: { FL: 0, FR: 0 } };

  async function setVehicle(type, color) {
    const t = typeOf(type), my = ++token;
    spec = specOf(t);
    const scene2 = await loadFull(t);
    if (my !== token) return;
    if (aaa) { aaa.dispose(); aaa = null; }
    if (model) chassis.remove(model);
    for (const w of wheels) root.remove(w.pivot);
    for (const e of extras) chassis.remove(e);
    wheels = []; doors = {}; extras = [];
    // Varsayılan materyal değerlerini sıfırla (AAA'dan standart araca geçerken temiz kalsın)
    paintMat.normalMap = null; paintMat.roughness = 0.32; paintMat.metalness = 0.28; paintMat.clearcoat = 0.9; paintMat.clearcoatRoughness = 0.09; paintMat.envMapIntensity = 1.2; paintMat.needsUpdate = true;
    tailMat.color.setHex(0x8c1410); tailMat.roughness = 0.25; tailMat.metalness = 0; tailMat.needsUpdate = true;
    signMat.map = defaultSignTex; signMat.emissiveMap = null; signMat.emissive.setHex(0xffc845); signMat.needsUpdate = true;
    model = scene2;
    const isHQ = Boolean(spec.hq);
    const pull = [];
    model.traverse((o) => {
      if (o.isMesh && !isHQ) {
        const cls = o.name.split('_').pop();
        o.material = MAT[cls] || detailMat;
        o.castShadow = cls !== 'glass';
        o.receiveShadow = true;
      }
      const w = /^Wheel_(F|R)(L|R)$/.exec(o.name);
      if (w) pull.push([o, w[1] === 'F']);
      const d = /^Door_(FL|FR|RL|RR)$/.exec(o.name);
      if (d) doors[d[1]] = o;
    });
    for (const [o, front] of pull) {
      const pivot = new THREE.Group();
      pivot.position.copy(o.position);
      const spin = new THREE.Group();
      o.removeFromParent();
      o.position.set(0, 0, 0);
      spin.add(o);
      pivot.add(spin);
      root.add(pivot);
      wheels.push({ pivot, spin, isFront: front });
    }
    chassis.add(model);
    model.visible = exterior;
    for (const w of wheels) w.pivot.visible = exterior;
    if (isHQ) {
      aaa = upgradeHQVehicle({ type: t, color, root, chassis, model, wheels, spec });
    } else {
      aaa = upgradeVehicleToAAA({ type: t, root, chassis, model, wheels, doors, paintMat, glassMat, headMat, tailMat, signMat, spec });
    }
    aaa.setVisible(exterior);
    headLight.position.z = spec.L / 2;
    paintMat.color.setHex(color ?? spec.colors[0]);
    api.type = t; api.color = color ?? spec.colors[0]; api.spec = spec;
  }

  const api = {
    root, chassis, headLight, type: typeOf(style), color: null, spec: null,
    setVehicle,
    setExterior(on) {
      if (on === exterior) return;
      exterior = on;
      if (model) model.visible = on;
      for (const e of extras) e.visible = on;
      for (const w of wheels) w.pivot.visible = on;
      if (aaa) aaa.setVisible(on);
    },
    openDoor(side, open) { doorAnim.target[side] = open ? 1 : 0; },
    updateVisuals(speed, steerAngle, braking, handbrake, headPower, dt, slip = 0, lean = 1) { // lean 0: gövde yalpası/yunuslaması fizikten geliyor
      const R = spec?.R || 0.33;
      const spinDelta = (speed / R) * dt;
      for (const w of wheels) {
        if (!(handbrake && !w.isFront)) w.spin.rotation.x += spinDelta;
        if (w.isFront) w.pivot.rotation.y = steerAngle * 0.5;
      }
      for (const s of ['FL', 'FR']) {
        doorAnim[s] += (doorAnim.target[s] - doorAnim[s]) * Math.min(1, dt * 7);
        if (doors[s]) doors[s].rotation.y = (s === 'FL' ? -1.1 : 1.1) * doorAnim[s];
      }
      const targetRoll = lean * clamp(steerAngle * Math.min(1, Math.abs(speed) / 14) * 0.045 + slip * 0.02, -0.07, 0.07);
      const targetPitch = lean * (braking ? 0.022 : speed > 1 ? -0.008 : 0);
      chassis.rotation.z += (targetRoll - chassis.rotation.z) * Math.min(1, dt * 8);
      chassis.rotation.x += (targetPitch - chassis.rotation.x) * Math.min(1, dt * 7);
      const brakeOn = braking || handbrake;
      tailMat.emissive.setHex(brakeOn ? 0xff2210 : 0x900d06);
      tailMat.emissiveIntensity = brakeOn ? 2.4 : headPower > 0 ? 0.9 : 0.2;
      headMat.emissiveIntensity = headPower > 0 ? 2.2 : 0.3;
      signMat.emissiveIntensity = headPower > 0 ? 0.9 : 0.15;
      // görünürlüğe dokunma: sahnedeki ışık sayısı değişirse three.js tüm gölgelendiricileri yeniden derler (arabadan inişte saniyelerce donma)
      headLight.intensity = headPower > 0.05 ? headPower * 135 : 0;
      if (aaa) aaa.update(steerAngle, brakeOn, headPower, dt);
    },
  };
  scene.add(root);
  setVehicle(style);
  return api;
}

// ---------- Yaya karakteri ----------
export function createPlayerCharacter(scene) {
  const root = new THREE.Group();
  root.visible = false;
  scene.add(root);
  let phase = 0, cur = 0, squat = 1, air = 0, t = 0;
  return {
    root,
    updateAnim(speed, crouch, grounded, dt) {
      t += dt;
      cur += (speed - cur) * Math.min(1, dt * 10);
      squat += ((crouch ? 0.74 : 1) - squat) * Math.min(1, dt * 12);
      air += ((grounded ? 0 : 1) - air) * Math.min(1, dt * 10);
      phase += (dt * cur) / (cur > 2.6 ? 2.3 : 1.45);
    },
    draw(people) {
      if (!root.visible) return;
      const p = root.position, run = clamp((cur - 2.2) / 1.2, 0, 1), go = clamp(cur / 0.5, 0, 1);
      if (air > 0.5) people.put(6, p.x, p.y, p.z, root.rotation.y, 1, 0, 'run', 0.2, 'idle', t * 0.12, 0.35, squat);
      else if (run > 0) people.put(6, p.x, p.y, p.z, root.rotation.y, 1, 0, 'walk', phase, 'run', phase, run, squat);
      else people.put(6, p.x, p.y, p.z, root.rotation.y, 1, 0, 'idle', t * 0.12, 'walk', phase, go, squat);
    },
  };
}

// ---------- AI Trafik: gerçek yol ağında (düğüm/segment) şerit takipli sürüş ----------
export function createTrafficSystem(scene, world) {
  const MAX = 96;
  const wsum = Object.values(CATALOG).reduce((n, c) => n + c.w, 0);
  const TYPES = Object.entries(CATALOG).map(([t, c]) => [t, c.w / wsum]);
  const paintMat = new THREE.MeshStandardMaterial({ roughness: 0.20, metalness: 0.38, envMapIntensity: 1.55 });
  const detailMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.28 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfff0c4, emissive: 0xffe9b8, emissiveIntensity: 0.3, roughness: 0.3 });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const inst = {};
  const cars = [];
  const c = new THREE.Color();
  // tip dağılımı (deterministik karışım)
  const counts = {};
  for (let i = 0; i < MAX; i++) {
    let r = ((i * 0.618034) % 1), type = 'egea';
    for (const [t, w] of TYPES) { if (r < w) { type = t; break; } r -= w; }
    const slot = counts[type] = counts[type] ?? 0; counts[type]++;
    const g = specOf(type);
    const pal0 = CATALOG[type].colors;
    cars.push({ id: i, type, slot, color: pal0[(i * 7) % pal0.length], L: g.L, W: g.W, active: false, x: 0, y: 0, z: 0, heading: 0, pitch: 0, speed: 0, brake: false, lane: 0, path: [], s: 0, stuck: 0, bump: 0, zone: null, odo: 0, sAt: -99 });
  }
  // Her tipte: trafik yuvaları + yakındaki park/bırakılmış araçlar için ek yuvalar (POOL)
  // HQ PBR modeli olan 29 araçta trafik de gerçek sanatçı modelleriyle çizilir!
  const POOL = 7;
  const hqSignMat = new THREE.MeshStandardMaterial({ color: 0xffd54f, emissive: 0xffc830, emissiveIntensity: 0.45, roughness: 0.25 });
  for (const [t] of TYPES) {
    const n = (counts[t] || 0) + POOL;
    const mk = (g, mat, cast) => { const m = new THREE.InstancedMesh(g, mat, n); m.frustumCulled = false; m.castShadow = cast; m.receiveShadow = true; scene.add(m); return m; };
    const hq = hqStreetGeo(t);
    if (hq && hq.body && hq.bodyMat) {
      const paint = mk(hq.body, hq.bodyMat, true);
      const meshes = [paint];
      if (hq.glass) meshes.push(mk(hq.glass, hq.glassMat, false));
      if (hq.optics) meshes.push(mk(hq.optics, hq.opticsMat, false));
      if (hq.wheel) meshes.push(mk(hq.wheel, hq.wheelMat, false));
      if (CATALOG[t].sign) {
        const sp = specOf(t);
        const sg = new THREE.BoxGeometry(0.62, 0.16, 0.20);
        sg.translate(0, sp.H + 0.08, -0.10);
        meshes.push(mk(sg, hqSignMat, false));
      }
      inst[t] = { paint, meshes };
      for (let i = 0; i < n; i++) paint.setColorAt(i, c.setHex(0xffffff));
    } else {
      const geo = streetGeo(t);
      const paint = mk(geo.paint, paintMat, true), detail = mk(geo.body, detailMat, false);
      const meshes = [paint, detail];
      const rec = { paint, detail, meshes };
      if (geo.head) { rec.head = mk(geo.head, headMat, false); meshes.push(rec.head); }
      if (geo.tail) { rec.tail = mk(geo.tail, tailMat, false); meshes.push(rec.tail); }
      inst[t] = rec;
      for (let i = 0; i < n; i++) paint.setColorAt(i, c.setHex(0xffffff));
      if (rec.tail) for (let i = 0; i < n; i++) rec.tail.setColorAt(i, c.setHex(0x5c0f0a));
    }
  }
  for (const a of cars) inst[a.type].paint.setColorAt(a.slot, c.setHex(a.color));

  // ---- Park etmiş + oyuncunun bıraktığı araçlar ----
  const loose = [];
  let nearList = [], nearT = 0;
  const ZM = new THREE.Matrix4().makeScale(0, 0, 0), RM = new THREE.Matrix4(), RQ = new THREE.Quaternion(), RP = new THREE.Vector3(), RS = new THREE.Vector3(1, 1, 1), RU = new THREE.Vector3(0, 1, 0);
  function tileInst(rec, show) {
    const pm = rec.tile && rec.tile.parkMesh && rec.tile.parkMesh[rec.kind];
    if (!pm) return;
    if (show) RM.compose(RP.set(rec.x, rec.y, rec.z), RQ.setFromAxisAngle(RU, rec.h), RS); else RM.copy(ZM);
    for (const m of pm) { m.setMatrixAt(rec.idx, RM); m.instanceMatrix.needsUpdate = true; }
  }
  function refreshNear(px, pz) {
    const cand = [];
    for (const t of world.getLoadedTiles().values()) {
      if (!t.done || !t.parked || Math.abs(t.ox + 250 - px) > 340 || Math.abs(t.oz + 250 - pz) > 340) continue;
      for (const r of t.parked) { if (r.gone) continue; const d = Math.hypot(r.x - px, r.z - pz); if (d < 85) cand.push([d, r]); }
    }
    for (const r of loose) { const d = Math.hypot(r.x - px, r.z - pz); if (d < 260) cand.push([d * 0.35, r]); }
    cand.sort((a, b) => a[0] - b[0]);
    const used = {}, next = [];
    for (const [, r] of cand) { const u = used[r.type] || 0; if (u >= POOL) continue; used[r.type] = u + 1; next.push(r); }
    const set = new Set(next);
    for (const r of nearList) if (!set.has(r) && r.near) { r.near = false; if (!r.gone && r.tile) tileInst(r, true); }
    for (const r of next) if (!r.near) { r.near = true; if (r.tile) tileInst(r, false); }
    nearList = next;
    const slotOf = {};
    for (const r of next) { const u = slotOf[r.type] || 0; slotOf[r.type] = u + 1; r.slot = (counts[r.type] || 0) + u; inst[r.type].paint.setColorAt(r.slot, c.setHex(r.color)); }
    for (const [t] of TYPES) { if (inst[t].paint.instanceColor) inst[t].paint.instanceColor.needsUpdate = true; }
  }
  const boxOf = (r) => { const s = specOf(r.type), fx = Math.sin(r.h), fz = Math.cos(r.h), a = s.L / 2, b = s.W / 2; return new Float32Array([r.x + fx * a + fz * b, r.z + fz * a - fx * b, r.x + fx * a - fz * b, r.z + fz * a + fx * b, r.x - fx * a - fz * b, r.z - fz * a + fx * b, r.x - fx * a + fz * b, r.z - fz * a - fx * b]); };

  // bina altından geçen (pasaj) segmentlere AI sürmesin
  const blocked = (s) => {
    if (s.blk === undefined) {
      if (!s.tile.done) return false;
      s.blk = !s.br && s.k > 2 && [0.15, 0.5, 0.85].some((t) => world.hitsBuilding(s.ax + (s.bx - s.ax) * t, s.az + (s.bz - s.az) * t, s.ay + 1, true));
    }
    return s.blk;
  };
  const drivable = (s) => s.k <= 3 && s.w >= 4 && !blocked(s);
  // iki aracın yan yana sığmadığı çift yönlü sokak: AI için tek yön
  const oneWay = (s) => s.ow || s.w < 5.4;
  // kenarında park şeridi olabilen sokak (world.js buildProps ile aynı koşul)
  const parkLane = (s) => s.k === 2 && !s.br && s.f & 4 && !(s.f & 8) && s.w >= (s.ow ? 5.6 : 8);
  const big = (t) => t === 'bus' || t === 'truck';
  const endNode = (e) => (e.dir > 0 ? e.seg.b : e.seg.a);
  const dirOf = (e) => [e.seg.dx * e.dir, e.seg.dz * e.dir];

  // Tekrarlanabilir trafik (test): tohum verilince bütün seçimler aynı sırayla yapılır; aday listeleri karo yükleme sırasından bağımsız sıralanır.
  let rnd = Math.random, fixed = false;
  const segOrd = (p, q) => p.ax - q.ax || p.az - q.az || p.bx - q.bx || p.bz - q.bz || p.ay - q.ay;
  function seed(n) {
    fixed = n != null; rnd = Math.random;
    if (fixed) { let h = n >>> 0; rnd = () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
    for (const a of cars) { a.active = false; a.zone = null; a.pp = null; }
    pool = []; poolT = 0; warm = 0; tick = 0;
    if (fixed) signalClock.t = 0;
  }

  function pickNext(e, type, room) { // room: bulunduğu yolda şerit değiştirmek için kalan düz mesafe (m)
    const n = endNode(e);
    const [dx, dz] = dirOf(e);
    let tot = 0;
    const opts = [], lk = e.seg.rd.net && n.nb.length > 2 ? links(n, e.seg, e.dir) : null;
    for (const s of n.nb) {
      if (s === e.seg || !drivable(s)) continue;
      const dir = s.a === n ? 1 : -1;
      if (oneWay(s) && dir < 0) continue;
      const lo = lk ? lk.outs.findIndex((q) => q.s === s) : -1, al = lo >= 0 ? lk.outs[lo].al : dx * s.dx * dir + dz * s.dz * dir; // v2: kısa parça yerine kolun yönü
      if (al < -0.65) continue;
      let w = 0.35 + Math.max(0, al) * 3;
      if (lo >= 0 && !lk.con.some((c) => c.o === lo && c.i === e.lane)) { // bulunduğu şeritten gidilmiyor: önce şerit değiştirmek gerekir; yer yoksa o yola sapılmaz
        let d = 9;
        for (const c of lk.con) if (c.o === lo) d = Math.min(d, Math.abs(c.i - e.lane));
        w *= d < 9 && shiftLen(d * 3.4, e.seg) <= room ? 0.4 : 1e-4;
      }
      if (s.k === 3) w *= type === 'bus' || type === 'truck' ? 0.01 : 0.08;
      if (s.k < e.seg.k) w *= 1.6;
      if (s.k > e.seg.k) w *= 0.6;
      if (big(type) && (s.w < 7 || (parkLane(s) && s.w < 9.6))) w *= 0.001;
      opts.push([s, dir, w]);
      tot += w;
    }
    if (!opts.length) return null;
    if (fixed) opts.sort((p, q) => segOrd(p[0], q[0]));
    let r = rnd() * tot;
    for (const [s, dir, w] of opts) { r -= w; if (r <= 0) return { seg: s, dir }; }
    const o = opts[opts.length - 1];
    return { seg: o[0], dir: o[1] };
  }

  // karşı yönlü bitişik yolla üst üste binen sol kenar payı (bölünmüş yollar)
  function leftClip(seg) {
    if (seg.lc !== undefined) return seg.lc;
    if (!seg.ow || !seg.tile.done || seg.rd.net) return 0; // v2'de karşı yönle çakışan kenar kaplamada kırpılmış
    const mx = (seg.ax + seg.bx) / 2, mz = (seg.az + seg.bz) / 2, my = (seg.ay + seg.by) / 2;
    let clip = 0;
    for (const q of world.collectSegments(mx, mz, 45, (q) => q.ow && q.k <= 3 && q !== seg && q.dx * seg.dx + q.dz * seg.dz < -0.5)) {
      if (q.a === seg.a || q.a === seg.b || q.b === seg.a || q.b === seg.b) continue;
      const t = clamp((mx - q.ax) * q.dx + (mz - q.az) * q.dz, 0, q.len), ex = q.ax + q.dx * t - mx, ez = q.az + q.dz * t - mz, d = Math.hypot(ex, ez);
      if (Math.abs(q.ay - my) > 3 || ez * seg.dx - ex * seg.dz > 0) continue; // yalnız sol taraf
      clip = Math.max(clip, (seg.hw + q.hw - d) / 2 + 0.25);
    }
    return seg.lc = Math.min(clip, seg.w - 3);
  }
  function laneCount(seg) {
    const w = seg.w - (parkLane(seg) ? 3.4 : 0) - leftClip(seg);
    return oneWay(seg) ? (seg.ow ? Math.max(1, Math.floor((w + 0.2) / 3.4)) : 1) : Math.max(1, Math.floor((w + 0.4) / 6.8));
  }
  function laneOffset(seg, lane) {
    const pk = parkLane(seg) ? 1.7 : 0, hw = seg.hw - pk, w = hw * 2, n = laneCount(seg), l = Math.min(lane, n - 1) + 0.5;
    if (oneWay(seg)) { const c = leftClip(seg); return seg.ow ? -hw + c + l * ((w - c) / n) : 0; }
    return l * (hw / n) + (pk ? 0.05 : 0);
  }

  // ---------- v2 şerit ağı (karo net kaydı olan yollar) ----------
  // Şerit numarası sürüş yönünde soldan sağa. Konum, yol parçasının iki ucundaki gerçek kesitten gelir (roadnet.js section);
  // düğümde hangi şeridin nereye gittiğini connectLanes / mergeLane söyler. Kavşak poligonu ve ana yolun içinde kalan
  // bağlantı parçaları "yumuşak"tır: araç orada ekseni değil, giriş şeridinden çıkış şeridine giden eğriyi (connector) izler.
  const isSoft = (s) => Boolean(s.j || s.hid || s.tap);
  const SC = [0, 0, 0, 0];
  const laneN = (s, dir) => (!s.rd.net || (oneWay(s) && !s.ow) ? laneCount(s) : parkLane(s) ? Math.min(dir > 0 ? s.rd.nF : s.rd.nB, laneCount(s)) : dir > 0 ? s.rd.nF : s.rd.nB) || 1;
  // şeridin parça ucundaki yanal konumu (sürüş yönünün sağı +); end 0: a ucu, 1: b ucu
  function lanePos(s, dir, lane, end) {
    if (oneWay(s) && !s.ow) return 0;
    const r = s.rd, soft = isSoft(s), pk = parkLane(s) ? 1.7 : 0;
    const nF = laneN(s, 1), nB = s.ow ? 0 : laneN(s, -1);
    section(soft ? s.w / 2 : end ? s.l1 : s.l0, soft ? s.w / 2 : end ? s.r1 : s.r0, s.w, nF, nB, s.k, r.wide && !soft ? r.wide[s.i] : 0, r.link, pk, SC);
    return -dir * laneCenter(SC[0], SC[1], SC[2], SC[3], s.k, dir, Math.min(lane, (dir > 0 ? SC[2] : SC[3]) - 1));
  }
  function entry(a, seg, dir, lane) {
    if (!seg.rd.net) { const off = laneOffset(seg, a.lane); return { seg, dir, len: seg.len, lane: a.lane, off, oa: off, ob: off, cx: null, c0: 0, soft: false }; }
    const e = { seg, dir, len: seg.len, lane, off: 0, oa: 0, ob: 0, cx: null, c0: 0, soft: isSoft(seg) };
    setLane(e, lane);
    return e;
  }
  function setLane(e, lane) { e.lane = lane; e.oa = lanePos(e.seg, e.dir, lane, e.dir > 0 ? 0 : 1); e.ob = lanePos(e.seg, e.dir, lane, e.dir > 0 ? 1 : 0); e.off = (e.oa + e.ob) / 2; }
  // düğümden çıkan / düğüme gelen kolun 12 m'lik yönü (kısa parçaların açısı yanıltmasın)
  function armDir(n, s) {
    let x = n.x, z = n.z, m = n, e = s, l = 0;
    for (let q = 0; q < 12; q++) {
      m = e.a === m ? e.b : e.a; x = m.x; z = m.z; l += e.len;
      if (l > 12 || m.nb.length !== 2) break;
      e = m.nb[0] === e ? m.nb[1] : m.nb[0];
    }
    const d = Math.hypot(x - n.x, z - n.z) || 1;
    return [(x - n.x) / d, (z - n.z) / d];
  }
  // seg'den (dir yönünde) n düğümüne gelen araç için: { outs: [{ s, dir, al }], con: [{ i, o, j }] }
  function links(n, seg, dir) {
    if (!n.ln || n.lv !== n.nb.length) { n.ln = new Map(); n.lv = n.nb.length; }
    let r = n.ln.get(seg);
    if (r && r.outs.every((q) => n.nb.includes(q.s))) return r;
    const u = armDir(n, seg), ux = -u[0], uz = -u[1], outs = [];
    for (const s of n.nb) {
      if (s === seg || !drivable(s)) continue;
      const d = s.a === n ? 1 : -1;
      if (oneWay(s) && d < 0) continue;
      const v = armDir(n, s), al = ux * v[0] + uz * v[1];
      outs.push({ s, dir: d, al, ang: Math.atan2(v[0] * uz - v[1] * ux, al), n: laneN(s, d), link: s.rd.link });
    }
    const N = laneN(seg, dir), T = dir > 0 ? seg.rd.tF : seg.rd.tB;
    let con;
    const go = outs.filter((o) => o.al >= -0.65);
    if (go.length === 1 && outs.length === 1) {
      const o = go[0];
      // aynı yola giren öteki kollar (katılma)
      let before = 0, others = 0;
      for (const s of n.nb) {
        if (s === seg || s === o.s || !drivable(s)) continue;
        const d = s.b === n ? 1 : -1;
        if (oneWay(s) && d < 0) continue;
        const v = armDir(n, s), c = -(v[0] * ux + v[1] * uz);
        if (c < 0.3) continue;
        others++;
        if (v[0] * uz - v[1] * ux > 0) before += laneN(s, d); // kolun kendisi solda
      }
      con = others ? Array.from({ length: N }, (_, i) => ({ i, o: 0, j: mergeLane(i, before, N, o.n) })) : connectLanes({ n: N, turns: T }, outs);
    } else con = connectLanes({ n: N, turns: n.nb.length > 2 ? T : null }, outs);
    r = { outs, con };
    if (seg.tile.done) n.ln.set(seg, r);
    return r;
  }
  // D metre yana geçmek için gereken yol: en çok 1,7 m/sn yanal hız
  const shiftLen = (D, seg) => Math.abs(D) * Math.max(4.5, vmax(seg) / 1.7);
  // yanal geçiş kaydı: şerit numarasının değiştiği J'deki konum farkı D, p…q arasına yayılır (p ve q'nun J'ye göre yeri serbesttir).
  // kind: 0 ek yeri ortalanır, 1 yol daralıyor (J'den önce biter), 2 yol açılıyor (J'den sonra başlar). lim: en geç bitiş
  function addShift(a, J, D, lim, kind = 0) {
    if (Math.abs(D) < 0.05) return;
    const L = clamp(shiftLen(D, a.path[a.path.length - 1].seg), 6, 160);
    let from = a.odo + 0.5; // kavşak çizgisi üstünde yanal geçiş uygulanmaz: geçiş ondan sonra başlar
    for (let i = a.path.length - 1, d = endOdo(a, i); i > a.cur; i--) { if (a.path[i].soft && d <= J + 0.01) { from = Math.max(from, d); break; } d -= a.path[i].len; }
    let q = kind === 1 ? J + 1 : kind === 2 ? J + L : J + L / 2, p = q - L;
    if (p < from) { p = from; q = p + L; }
    if (q > lim) { q = Math.max(lim, p + 4); p = Math.max(from, q - L); }
    (a.sf ||= []).push({ D, J, p, q: Math.max(q, p + 4), lim });
  }
  // raw() için: at konumundaki toplam yanal geçiş
  function shiftAt(a, at) {
    let o = 0;
    for (const f of a.sf) o += f.D * ((at <= f.p ? 0 : at >= f.q ? 1 : ss(at, f.p, f.q)) - (at >= f.J ? 1 : 0));
    return o;
  }
  const endOdo = (a, k) => { let d = a.odo - a.s; for (let i = a.cur; i <= k; i++) d += a.path[i].len; for (let i = k + 1; i < a.cur; i++) d -= a.path[i].len; return d; }; // path[k] sonunun odo karşılığı
  // path sonuna yeni parça ekle: şerit bağlantısı, gerekiyorsa kavşaktan önce şerit değiştirme, kavşak eğrisi
  function append(a, nx) {
    const last = a.path[a.path.length - 1], n = endNode(last), S = last.seg, net = S.rd.net || nx.seg.rd.net;
    if (!net) { a.path.push(entry(a, nx.seg, nx.dir, a.lane)); return; }
    let lane = last.lane;
    if (!(S.rd === nx.seg.rd && n.nb.length === 2)) {
      const { outs, con } = links(n, S, last.dir), o = outs.findIndex((q) => q.s === nx.seg), L = con.filter((c) => c.o === o);
      if (L.length) {
        let c = L.filter((q) => q.i === last.lane);
        c = c.length ? c[Math.floor(rnd() * c.length)] : L.reduce((p, q) => (Math.abs(q.i - last.lane) < Math.abs(p.i - last.lane) ? q : p));
        if (c.i !== last.lane && !moveTo(a, c.i)) { a.wrong = (a.wrong || 0) + 1; }
        lane = c.j;
      } else lane = Math.min(lane, laneN(nx.seg, nx.dir) - 1);
    }
    const e = entry(a, nx.seg, nx.dir, lane);
    const J = endOdo(a, a.path.length - 1);
    a.path.push(e);
    const prev = a.path[a.path.length - 2];
    if (!e.soft && !prev.soft) { const n0 = laneN(prev.seg, prev.dir), n1 = laneN(e.seg, e.dir), kind = n1 < n0 ? 1 : n1 > n0 ? 2 : 0; addShift(a, J, e.oa - prev.ob, kind === 1 ? J + 1.5 : Infinity, kind); }
    else if (!e.soft) curve(a, a.path.length - 1);
  }
  // güzergâhın sonundan geriye, şerit değiştirmeye uygun kesintisiz kısım: [ilk parça, uzunluk]. İlk parçanın önü de normal olmalı (kavşak eğrisinin ucu değişmesin)
  function runBack(a) {
    const k = a.path.length - 1, zx = a.zone && a.zone.granted ? a.zone.x : -1e9; // hakkı alınmış kavşak bölgesinin içinde çizgi değişmez: ötekiler bu çizgiye göre geçiş aldı
    let i = k + 1, l = 0, d = endOdo(a, k);
    while (i - 1 > a.cur && !a.path[i - 1].soft && !a.path[i - 2].soft && a.path[i - 1].seg.rd === a.path[k].seg.rd && l < 320 && (d -= a.path[i - 1].len) >= zx) { i--; l += a.path[i].len; }
    return [i, l];
  }
  // kavşağa bağlı olmayan şeritteyse: son düz kısımda gereken şeride geç (yol yetmiyorsa geçme)
  function moveTo(a, lane) {
    const k = a.path.length - 1, [i0, room] = runBack(a), D0 = Math.abs(lane - a.path[k].lane) * 3.4, need = shiftLen(D0, a.path[k].seg);
    if (i0 > k || room < Math.min(need * 0.7, need - 3)) return false;
    let i = k, l = a.path[k].len;
    while (i > i0 && l < need * 1.5 + 12) { i--; l += a.path[i].len; }
    for (let q = i; q <= k; q++) setLane(a.path[q], Math.min(lane, laneN(a.path[q].seg, a.path[q].dir) - 1));
    const J = endOdo(a, i - 1), end = endOdo(a, k);
    if (a.sf) a.sf = a.sf.filter((f) => f.J < J - 0.01 || f.J > end + 0.01); // bu aralıktaki eski geçişler yeniden kurulur
    for (let q = i; q <= k; q++) addShift(a, endOdo(a, q - 1), a.path[q].oa - a.path[q - 1].ob, end - 2, q === i ? 2 : 0);
    if (a.zone) a.zone.old = true; // ayırtılan bölgenin noktaları yeni şeritle yeniden alınır
    return true;
  }
  // k: yumuşak diziden sonraki ilk normal parça. Diziyi giriş ve çıkış şeridi arasındaki tek çizgiye bağla (c.pl: x, z, kat edilen yol).
  // Adaylar sırayla: Bezier (connector), sonra köşeleri gittikçe az yuvarlanmış yol ekseni + şerit payı. Kaplamada kalan ilk aday kullanılır.
  // Parçaların sürülen uzunluğu (e.len) çizgiye göre ölçeklenir: hız, takip mesafesi ve durma noktası gerçek metreyle hesaplanır.
  function curve(a, k) {
    let i = k - 1;
    while (i >= 0 && a.path[i].soft) i--;
    if (i < 0) return;
    const A = a.path[i], B = a.path[k], P = a.path, pt = (e, end) => { const g = e.seg, t = (e.dir > 0) === end ? 1 : 0, o = end ? e.ob : e.oa; return [g.ax + (g.bx - g.ax) * t - g.dz * e.dir * o, 0, g.az + (g.bz - g.az) * t + g.dx * e.dir * o]; };
    let L = 0, hasJ = false;
    const c = { a: pt(A, true), ta: dirOf(A), b: pt(B, false), tb: dirOf(B), L: 0, len: 0, pl: null, ax: false };
    for (let q = i + 1; q < k; q++) { P[q].cx = c; P[q].c0 = L; L += P[q].seg.len; if (P[q].seg.j) hasJ = true; }
    c.L = L || 1;
    const on = (x, z) => {
      for (let q = i; q <= k; q++) {
        const g = P[q].seg, J = g.j && world.juncs.get(g.j), t = clamp((x - g.ax) * g.dx + (z - g.az) * g.dz, 0, g.len);
        if (Math.hypot(x - g.ax - g.dx * t, z - g.az - g.dz * t) < g.hw - 0.9) return true;
        if (g.tap && world.onCarriageway(x, z, g.ay, null, 0.9)) return true;
        if (J && [-0.9, 0.9].every((o) => { const y = world.juncY(J, x + o, z), w = world.juncY(J, x, z + o); return y === y && w === w; })) return true;
      }
      return false;
    };
    const take = (N, f) => { const pl = new Float32Array((N + 1) * 3); let s = 0, off = 0; for (let q = 0; q <= N; q++) { const [x, z] = f(q / N); if (q) s += Math.hypot(x - pl[q * 3 - 3], z - pl[q * 3 - 2]); pl[q * 3] = x; pl[q * 3 + 1] = z; pl[q * 3 + 2] = s; if (hasJ && q && q < N && !on(x, z)) off++; } return { pl, off, len: s }; };
    const N = clamp(Math.ceil(c.L / 1.2), 8, 64);
    let best = take(N, (u) => { connector(c.a, c.ta, c.b, c.tb, u, cv); return [cv[0], cv[2]]; });
    if (best.off || best.len < c.L * 0.6) { // ikinci koşul: uzak düğümden U dönüşü, eğri refüjün üstünden geçerdi
      if (best.len < c.L * 0.6) best.off += N;
      const M = Math.max(4, Math.ceil(c.L)), X = new Float64Array(M + 1), Z = new Float64Array(M + 1);
      const axis = (d) => { // eksen üstünde d; uçların dışında giriş / çıkış doğrusu
        if (d <= 0) { const g = P[i + 1]; const s = g.dir > 0 ? [g.seg.ax, g.seg.az] : [g.seg.bx, g.seg.bz]; return [s[0] + c.ta[0] * d, s[1] + c.ta[1] * d]; }
        for (let q = i + 1; q < k; q++) { const e = P[q], g = e.seg; if (d <= g.len || q === k - 1) { const m = Math.min(d, g.len), t = e.dir > 0 ? m : g.len - m; return [g.ax + g.dx * t + c.tb[0] * (d - m), g.az + g.dz * t + c.tb[1] * (d - m)]; } d -= g.len; }
      };
      for (const R of [8, 5, 3, 1.5]) {
        for (let m = 0; m <= M; m++) { let x = 0, z = 0; for (let h = -4; h <= 4; h++) { const q = axis((m / M) * c.L + (h / 4) * R); x += q[0]; z += q[1]; } X[m] = x / 9; Z[m] = z / 9; }
        const t = take(M, (u) => {
          const m = Math.round(u * M), m0 = Math.max(0, m - 1), m1 = Math.min(M, m + 1), d = Math.hypot(X[m1] - X[m0], Z[m1] - Z[m0]) || 1, o = A.ob + (B.oa - A.ob) * ss(u, 0, 1);
          const tx = m === 0 ? c.ta[0] : m === M ? c.tb[0] : (X[m1] - X[m0]) / d, tz = m === 0 ? c.ta[1] : m === M ? c.tb[1] : (Z[m1] - Z[m0]) / d;
          let x = X[m] - tz * o, z = Z[m] + tx * o;
          const u0 = 1 - Math.min(1, (u * c.L) / R), u1 = 1 - Math.min(1, ((1 - u) * c.L) / R); // uçlarda giriş ve çıkış şeridine tam otursun
          if (u0 > 0 || u1 > 0) { const pa = axis(0), pb = axis(c.L), ea = [pa[0] - c.ta[1] * A.ob, pa[1] + c.ta[0] * A.ob], eb = [pb[0] - c.tb[1] * B.oa, pb[1] + c.tb[0] * B.oa]; const sa = [X[0] - c.ta[1] * A.ob, Z[0] + c.ta[0] * A.ob], sb = [X[M] - c.tb[1] * B.oa, Z[M] + c.tb[0] * B.oa]; x += (ea[0] - sa[0]) * u0 + (eb[0] - sb[0]) * u1; z += (ea[1] - sa[1]) * u0 + (eb[1] - sb[1]) * u1; }
          return [x, z];
        });
        if (t.off < best.off) { best = t; c.ax = true; }
        if (!t.off) break;
      }
    }
    c.pl = best.pl; c.len = Math.max(0.5, best.len); c.off = best.off;
    const f = c.len / c.L;
    for (let q = i + 1; q < k; q++) { P[q].len = P[q].seg.len * f; P[q].c0 *= f; }
    const s0 = endOdo(a, i);
    if (a.sf) for (const g of a.sf) if (g.J <= s0 + 0.01) { g.lim = Math.min(g.lim, s0); if (g.q > s0) { const w = g.q - g.p; g.q = Math.max(s0, a.odo + 1); g.p = Math.max(a.odo + 0.1, Math.min(g.p, g.q - w)); if (g.p > g.q - 1) g.p = g.q - 1; } } // şerit geçişi kavşağa girmeden biter
  }
  // c.pl üstünde s metre: konum cv[0], cv[2]; yön cv[3], cv[4]
  function along(c, s) {
    const p = c.pl, n = p.length / 3;
    let a = 0, b = n - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (p[m * 3 + 2] <= s) a = m; else b = m; }
    const d = p[b * 3 + 2] - p[a * 3 + 2] || 1, t = clamp((s - p[a * 3 + 2]) / d, 0, 1), ex = p[b * 3] - p[a * 3], ez = p[b * 3 + 1] - p[a * 3 + 1];
    cv[0] = p[a * 3] + ex * t; cv[2] = p[a * 3 + 1] + ez * t; cv[3] = ex / d; cv[4] = ez / d;
  }

  // Yol üzerinde s konumundaki ham şerit noktası (path[cur] başına göre)
  const out = [0, 0, 0], cv = [0, 0, 0, 0, 0];
  const ss = (x, p, q) => { const t = clamp((x - p) / (q - p), 0, 1); return t * t * (3 - 2 * t); };
  function raw(a, s) {
    let i = a.cur;
    const at = a.odo + s - a.s;
    while (s < 0 && i > 0) { i--; s += a.path[i].len; }
    while (i < a.path.length - 1 && s > a.path[i].len) { s -= a.path[i].len; i++; }
    const e = a.path[i], g = e.seg, sg = e.len === g.len ? s : (s * g.len) / e.len, t = e.dir > 0 ? sg : g.len - sg;
    // şerit konumu segmentler arasında yumuşak geçer
    const pv = i > 0 ? a.path[i - 1] : null, nw = i < a.path.length - 1 ? a.path[i + 1] : null;
    if (e.cx) { // kavşak çizgisi (kot yolun ekseninden: poligon da ekseni izler)
      along(e.cx, e.c0 + s);
      const o = a.dg ? a.dg.D * (ss(at, a.dg.p, a.dg.q) - ss(at, a.dg.r, a.dg.t)) : 0;
      out[0] = cv[0] - cv[4] * o; out[1] = g.ay + ((g.by - g.ay) * clamp(t, 0, g.len)) / g.len; out[2] = cv[2] + cv[3] * o;
      return out;
    }
    let off = e.oa + (e.ob - e.oa) * clamp(s / g.len, 0, 1);
    const B = Math.min(11, g.len / 2);
    if (g.rd.net) { if (a.sf) off += shiftAt(a, at); } else if (s < B && pv) off += (pv.off - off) * 0.5 * (1 - Math.max(0, s) / B);
    else if (s > g.len - B && nw) off += (nw.off - off) * 0.5 * Math.min(1, (s - g.len + B) / B);
    if (a.dg) off += a.dg.D * (ss(at, a.dg.p, a.dg.q) - ss(at, a.dg.r, a.dg.t)); // duran engelin yanından geçiş
    const ox = -g.dz * e.dir * off, oz = g.dx * e.dir * off; // sağ
    out[0] = g.ax + g.dx * t + ox;
    out[1] = g.ay + ((g.by - g.ay) * clamp(t, 0, g.len)) / g.len;
    out[2] = g.az + g.dz * t + oz;
    return out;
  }
  const acc = [0, 0, 0];
  function smooth(a, s, r) {
    acc[0] = acc[1] = acc[2] = 0;
    for (const k of [-1, -0.5, 0, 0.5, 1]) { const p = raw(a, s + k * r); acc[0] += p[0]; acc[1] += p[1]; acc[2] += p[2]; }
    return [acc[0] / 5, acc[1] / 5, acc[2] / 5];
  }
  // kavşak poligonunun üstünde: eksen kotu yerine çizilen yüzeyin kotu (kollar farklı kottan gelince ikisi ayrışır)
  function softY(a, q) {
    for (const k of [a.cur, a.cur + 1, a.cur - 1]) { const e = a.path[k], J = e && e.seg.j && world.juncs.get(e.seg.j); if (J) { const y = world.juncY(J, q[0], q[2]); if (y === y && Math.abs(y - q[1]) < 1.5) return y; } }
    return NaN;
  }
  function extend(a, need) {
    let have = -a.s;
    for (let i = a.cur; i < a.path.length; i++) have += a.path[i].len;
    for (let g = 0; have < need || (a.path[a.path.length - 1].soft && g < 40); g++) { // kavşağın içinde durma: çıkış parçası da eklensin
      const nx = pickNext(a.path[a.path.length - 1], a.type, runBack(a)[1]);
      if (!nx) return have >= need;
      append(a, nx);
      have += a.path[a.path.length - 1].len;
    }
    if (a.sf && a.sf.length && a.sf[0].q < a.odo - 30 && a.sf[0].J < a.odo - 30) a.sf.shift();
    return true;
  }
  function trim(a) { // aracın arkasında en az 3 parça ve 14 m kalsın (v2'de parçalar kısa olabilir)
    let b = 0;
    for (let i = 0; i < a.cur; i++) b += a.path[i].len;
    while (a.cur > 3 && b - a.path[0].len > 14) { b -= a.path[0].len; a.path.shift(); a.cur--; }
  }

  // ---- Kavşak bölgeleri ve güzergâh taraması ----
  const STEP = 1.5, SN = 28, FN = 10;
  function junction(n) {
    if (n.jn !== n.nb.length) {
      n.jn = n.nb.length;
      let c = 0, R = 0;
      for (const q of n.nb) if (q.k <= 3 && q.w >= 4) { c++; R = Math.max(R, q.hw); }
      n.jc = c >= 3;
      if (c === 2) { // saç tokası: iki yön aynı anda dönemez
        const [p, q] = n.nb.filter((e) => e.k <= 3 && e.w >= 4), dp = p.a === n ? 1 : -1, dq = q.a === n ? 1 : -1;
        if ((!p.ow || !q.ow) && (p.dx * q.dx + p.dz * q.dz) * dp * dq > -0.4) { n.jc = true; R += 4; }
      }
      n.jR = R + 1.2;
    }
    return n.jc;
  }
  // öndeki güzergâhı dünya noktaları olarak örnekle (birkaç karede bir)
  function sampleAhead(a) {
    a.pp ||= new Float32Array(SN * 3);
    a.sAt = a.odo;
    const r = Math.min(5, 2 + a.L * 0.4);
    for (let k = 0; k < SN; k++) { const p = smooth(a, a.s + k * STEP, r); a.pp[k * 3] = p[0]; a.pp[k * 3 + 1] = p[1]; a.pp[k * 3 + 2] = p[2]; }
    if (!a.path[a.cur].seg.rd.net) return;
    // v2: çizginin gerçek eğriliğinden hız (yanal ivme 3 m/sn²). Yakın: 1,5 m aralıklı örnekler; hızlı araçta 36–90 m arası 6 m aralıkla
    a.vk ||= new Float32Array(SN + FN);
    const K = (P, k, w) => { const ax = P[k * 3] - P[(k - w) * 3], az = P[k * 3 + 2] - P[(k - w) * 3 + 2], bx = P[(k + w) * 3] - P[k * 3], bz = P[(k + w) * 3 + 2] - P[k * 3 + 2], la = Math.hypot(ax, az), lb = Math.hypot(bx, bz), c = (ax * bx + az * bz) / (la * lb || 1); return c > 0.9998 ? 99 : Math.max(2.2, Math.sqrt((3 * (la + lb)) / 2 / Math.acos(clamp(c, -1, 1)))); };
    a.vk.fill(99);
    for (let k = 2; k < SN - 2; k++) a.vk[k] = K(a.pp, k, 2);
    if (a.speed > 10) {
      a.fp ||= new Float32Array((FN + 2) * 3);
      for (let k = 0; k < FN + 2; k++) { const p = smooth(a, a.s + 30 + k * 6, r); a.fp[k * 3] = p[0]; a.fp[k * 3 + 1] = p[1]; a.fp[k * 3 + 2] = p[2]; }
      for (let k = 1; k <= FN; k++) a.vk[SN + k - 1] = K(a.fp, k, 1);
    }
  }
  // sampleAhead'in eğrilik hızlarından şu an izin verilen hız
  function curveSpeed(a) {
    const run = a.odo - a.sAt;
    let v = 99;
    for (let k = 0; k < SN + FN; k++) { const q = a.vk[k]; if (q < 99) { const d = (k < SN ? k * STEP : 30 + (k - SN + 1) * 6) - run - 1; if (d > -3) v = Math.min(v, Math.sqrt(q * q + 4.8 * Math.max(0, d))); } }
    return v;
  }
  // gövde (kapsül) a'nın güzergâhına hangi mesafede değiyor? yoksa Infinity
  function contact(a, bx, by, bz, bh, bL, bW, margin) {
    const hx = Math.sin(bh), hz = Math.cos(bh), hl = Math.max(0, (bL - bW) / 2), need = (a.W + bW) / 2 + margin, n2 = need * need;
    const run = a.odo - a.sAt, nose = (a.L - a.W) / 2 + 0.1;
    for (let k = 0; k < SN; k++) {
      const d = k * STEP - run;
      if (d < nose) continue;
      const x = a.pp[k * 3] - bx, z = a.pp[k * 3 + 2] - bz;
      let t = x * hx + z * hz;
      t = t < -hl ? -hl : t > hl ? hl : t;
      const ex = x - hx * t, ez = z - hz * t;
      const q = ex * ex + ez * ez;
      if (q < n2 && Math.abs(a.pp[k * 3 + 1] - by) < 2.6) return d - (need - Math.sqrt(q)); // örnek aralığını düzelt
    }
    return Infinity;
  }
  // iki aracın güzergâhı nerede birleşiyor? [a'nın, b'nin birleşme noktasına uzaklığı] ya da null (aynı yöne giden, katılan çizgiler)
  const MJ = [0, 0];
  function joinAt(a, b) {
    const need = (a.W + b.W) / 2 + 0.15, n2 = need * need, ra = a.odo - a.sAt, rb = b.odo - b.sAt;
    for (let k = 0; k < SN; k += 2) {
      const da = k * STEP - ra;
      if (da < 0) continue;
      const x = a.pp[k * 3], z = a.pp[k * 3 + 2];
      for (let m = 0; m < SN; m += 2) {
        const db = m * STEP - rb, ex = b.pp[m * 3] - x, ez = b.pp[m * 3 + 2] - z;
        if (db >= 0 && ex * ex + ez * ez < n2) { MJ[0] = da; MJ[1] = db; return MJ; }
      }
    }
    return null;
  }
  // dar açıyla birleşen/ayrılan kol: yolların üst üste bindiği uzunluk
  function merge(n, seg) {
    const dir = seg.a === n ? 1 : -1, ux = seg.dx * dir, uz = seg.dz * dir;
    let ext = 0;
    for (const q of n.nb) {
      if (q === seg || q.k > 3 || q.w < 4) continue;
      const d2 = q.a === n ? 1 : -1, c = ux * q.dx * d2 + uz * q.dz * d2;
      if (c > 0.35) ext = Math.max(ext, Math.min(38, (seg.hw + q.hw + 0.6) / (2 * Math.tan(Math.acos(Math.min(0.999, c)) / 2))));
    }
    return ext;
  }
  // v2: path[k] sonundaki düğüm poligonun içindeyse ağızlara uzaklık [geri, ileri], değilse null
  function mouth(a, k) {
    const p = a.path, nx = p[k + 1];
    if (!p[k].seg.j && !(nx && nx.seg.j)) return null;
    let b = 0, f = 0, i = k, q = k + 1;
    for (; i >= 0 && p[i].seg.j; i--) b += p[i].len;
    for (; q < p.length && p[q].seg.j; q++) f += p[q].len;
    const s = i >= 0 ? p[i].seg : null;
    return [b + (s && (s.k <= 1 || s.w >= 8) && s.k <= 2 && s.len + (i > 0 ? p[i - 1].seg.len : 0) > 7 ? 3.6 : 0.6), f + 0.8]; // dur çizgisi ağızdan 4 m geride
  }
  function zonePts(a, e, end) {
    const pts = [];
    for (let d = e; d < end + a.L * 0.5 + 1; d += 1.5) { const p = smooth(a, a.s + d, Math.min(5, 2 + a.L * 0.4)); p.push(a.odo + d); pts.push(p); }
    return pts;
  }
  // path[k] sonunda ışıklı kavşağa giriliyorsa [program, eksen], değilse null (lamba da aynı kayıttan yakılır: world.js)
  function lightAt(a, k) {
    const e = a.path[k], nx = a.path[k + 1], sg = nx && nx.seg.j && !e.seg.j && world.sigs.get(nx.seg.j);
    return sg && signalEntry(e.seg, e.dir) ? [sg[0], signalAxis(sg, e.seg.dx, e.seg.dz)] : null;
  }
  // ışık bu aracı çizgide durduruyor mu? de: çizgiye kalan yol. Sarıda rahat durabilen durur, duramayan geçer; çizgiyi geçmiş araç kavşağı boşaltır
  function lightStops(a, lt, de) {
    if (!lt || de < -1.2) return false;
    const st = signalState(lt[0], lt[1], signalClock.t);
    return st === 'R' || (st === 'A' && de > (a.speed * a.speed) / 6);
  }
  // güzergâhtaki ilk kavşak (yakın kavşaklar tek bölgeye birleşir; başka programın ışığı bölgeyi böler: z.cut)
  function nextZone(a, look, from) {
    let dn = -a.s;
    for (let i = a.cur; i < a.path.length; i++) {
      dn += a.path[i].len;
      if (dn > look) return null;
      const n = endNode(a.path[i]), lt = lightAt(a, i);
      if (dn < -1 || !(lt || junction(n)) || (from !== undefined && a.odo + dn < from)) continue;
      const net = a.path[i].seg.rd.net, cap = net ? 140 : 95;
      extend(a, dn + n.jR + a.L + (net ? 100 : 50)); // v2: uzun katılma bölgeleri baştan görülsün, araç içindeyken hak istemesin
      const inR = (j, m) => { const q = mouth(a, j); return q ? q[0] : Math.max(m.jR, merge(m, a.path[j].seg)); }, outR = (j, m) => { const q = mouth(a, j); return q ? q[1] : Math.max(m.jR, a.path[j + 1] ? merge(m, a.path[j + 1].seg) : 0); };
      const e = dn - inR(i, n);
      let end = dn + outR(i, n), d2 = dn, cut = false;
      for (let j = i + 1; j < a.path.length; j++) {
        d2 += a.path[j].len;
        const m = endNode(a.path[j]), l2 = lightAt(a, j);
        if (l2 && !(lt && lt[0] === l2[0]) && d2 - inR(j, m) < end + a.L + 2) { end = d2 - inR(j, m); cut = true; break; }
        if ((l2 || junction(m)) && d2 - inR(j, m) < end + a.L + 2 && d2 - e < cap) end = Math.max(end, d2 + outR(j, m));
        else if (d2 > end + a.L + 2) { if (l2) cut = true; if (l2 || junction(m) || d2 > end + a.L + 45) break; } // az ötedeki ışık, araç bu kavşaktan çıkmadan görülsün
      }
      return { e: a.odo + e, x: a.odo + end, pts: zonePts(a, e, end), seg0: a.path[i].seg, dir0: a.path[i].dir, lane0: a.path[i].lane, granted: false, t: 0, light: lt, cut };
    }
    return null;
  }
  function zoneClash(a, za, b, zb) {
    if (za.seg0 === zb.seg0 && za.dir0 === zb.dir0 && za.lane0 === zb.lane0) return false; // aynı şeritten art arda
    const p0 = za.pts[0], q0 = zb.pts[0];
    if (!p0 || !q0 || Math.abs(p0[0] - q0[0]) > 150 || Math.abs(p0[2] - q0[2]) > 150) return false;
    const r = (a.W + b.W) / 2 + 0.65, r2 = r * r, rear = b.odo - b.L / 2;
    const net = za.seg0.rd.net && zb.seg0.rd.net;
    for (let j = 0; j < zb.pts.length; j++) {
      const q = zb.pts[j];
      if (q[3] < rear - 1) continue;
      for (let i = 0; i < za.pts.length; i++) {
        const p = za.pts[i], dx = p[0] - q[0], dz = p[2] - q[2];
        if (dx * dx + dz * dz >= r2 || Math.abs(p[1] - q[1]) >= 2.6) continue;
        if (!net) return true;
        // v2: yan yana aynı yöne akan çizgiler (katılma) bekletilmez, sırayı fermuar kurar (joinAt); açıyla kesişenler bekler
        const p1 = za.pts[Math.min(i + 1, za.pts.length - 1)], p0 = za.pts[Math.max(0, i - 1)], q1 = zb.pts[Math.min(j + 1, zb.pts.length - 1)], q0 = zb.pts[Math.max(0, j - 1)];
        const ux = p1[0] - p0[0], uz = p1[2] - p0[2], vx = q1[0] - q0[0], vz = q1[2] - q0[2];
        if (ux * vx + uz * vz < 0.8 * Math.hypot(ux, uz) * Math.hypot(vx, vz)) return true;
      }
    }
    return false;
  }

  // Duran araca (oyuncu / bırakılmış) yaklaşırken yanından geçiş planla
  function tryDodge(a, ob, gap, still) {
    const e = a.path[a.cur], g = e.seg, fx = Math.sin(a.heading), fz = Math.cos(a.heading);
    if (gap < 4.5 || tick < a.dgT) return false;
    a.dgT = tick + 12 + (a.id % 7);
    const l = (ob.z - a.z) * fx - (ob.x - a.x) * fz, need = (a.W + ob.W) / 2 + 0.55; // l: engelin sağdaki konumu
    const p = a.odo + 0.5, q = a.odo + Math.max(4.5, gap - 3), r0 = q + a.L + ob.L + 1;
    // aynı hizadaki ardışık duran araçları tek geçişte aş
    let far = 0;
    for (const o of still) { const dx = o.x - ob.x, dz = o.z - ob.z, f2 = dx * fx + dz * fz, m = dz * fx - dx * fz; if (f2 > 0 && f2 < 32 && Math.abs(m) < 2) far = Math.max(far, f2); }
    const r = r0 + far, t = r + 9;
    for (const D of [l - need, l + need]) { // önce soldan
      const off = e.off + D, lim = g.hw - a.W / 2 - 0.15;
      if (off > lim || off < -lim || Math.abs(D) > 4.2) continue;
      if (cars.some((b) => { if (b === a || !b.active || Math.abs(b.y - a.y) > 3) return false; const dx = b.x - a.x, dz = b.z - a.z, f = dx * fx + dz * fz, m = dz * fx - dx * fz, opp = Math.cos(b.heading - a.heading) < 0; return f > (opp ? -4 : -7 - Math.max(0, b.speed - a.speed) * 1.6) && f < (opp ? t - a.odo + 22 + b.speed * 3 : b.speed < 1 ? t - a.odo : (a.L + b.L) / 2 + 3 + Math.max(0, a.speed - b.speed) * 2) && Math.abs(m - D) < (a.W + b.W) / 2 + 0.5; })) continue;
      a.dg = { D, p, q, r, t };
      sampleAhead(a);
      if (!still.some((o) => contact(a, o.x, o.y, o.z, o.h, o.L, o.W, 0.12) < t - a.odo)) return true;
      a.dg = null;
      sampleAhead(a);
    }
    return false;
  }

  let pool = [], poolT = 0;
  function trySpawn(a, px, pz, cam, first, player) {
    if (!pool.length) return false;
    for (let t = 0; t < 10; t++) {
      const s = pool[Math.floor(rnd() * pool.length)];
      const mx = (s.ax + s.bx) / 2, mz = (s.az + s.bz) / 2, d = Math.hypot(mx - px, mz - pz);
      if (d < (first ? 35 : 75) || d > 250) continue;
      if (!first && d < 150) { // görüş alanında belirme
        const vx = mx - cam.x, vz = mz - cam.z, l = Math.hypot(vx, vz) || 1;
        if ((vx * cam.dx + vz * cam.dz) / l > 0.55) continue;
      }
      if (big(a.type) && (s.w < 7 || (parkLane(s) && s.w < 9.6))) continue;
      if (cars.some((q) => q.active && Math.hypot(q.x - mx, q.z - mz) < 11 + (q.L + a.L) / 2)) continue;
      if (player && Math.hypot(player.x - mx, player.z - mz) < 16) continue;
      if (cars.some((q) => q.active && q.zone && q.zone.pts.some((p) => Math.hypot(p[0] - mx, p[2] - mz) < a.L / 2 + 4))) continue;
      if (s.len < a.L + 8 && (junction(s.a) || junction(s.b))) continue;
      a.dg = null; a.odo = 0; a.sf = null;
      a.cur = 0; a.s = s.len * 0.4;
      a.lane = Math.floor(rnd() * 3);
      const sd = oneWay(s) ? 1 : rnd() < 0.5 ? 1 : -1;
      a.path = [entry(a, s, sd, Math.min(a.lane, laneN(s, sd) - 1))];
      if (!extend(a, 25)) continue;
      a.speed = vmax(s) * 0.7;
      const half = a.L * 0.3, r = Math.min(5, 2 + a.L * 0.4), f = smooth(a, a.s + half, r), b = smooth(a, a.s - half, r);
      a.x = (f[0] + b[0]) / 2; a.y = (f[1] + b[1]) / 2; a.z = (f[2] + b[2]) / 2;
      a.heading = Math.atan2(f[0] - b[0], f[2] - b[2]);
      a.stuck = 0; a.bump = 0; a.wait = false; a.zone = null; a.odo = 0; a.sAt = -99; a.dg = null; a.dgT = 0; a.cr = null; a.wr = null;
      if (s.rd.net) { const z = nextZone(a, 45); if (z && z.light) { const de = z.e - a.L / 2 - 0.4; if (de < 1) continue; a.speed = Math.min(a.speed, Math.sqrt(5 * de)); } } // ışığın dibinde, duramayacağı hızla doğmasın
      a.active = true;
      return true;
    }
    return false;
  }
  const vmax = (s) => (s.k === 0 ? 21 : s.k === 1 ? 13.5 : s.k === 2 ? (s.w < 6 ? 7 : 9) : 5);

  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), P = new THREE.Vector3(), S1 = new THREE.Vector3(1, 1, 1), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  let warm = 0, tick = 0;

  return {
    cars,
    loose,
    get near() { return nearList; }, // yakındaki park/bırakılmış araçlar (carpisma.js)
    seed,
    // Oyuncunun bıraktığı aracı sokağa koy
    dropCar(x, y, z, h, type, color) {
      const r = { x, y, z, h, type, color, near: false, gone: false };
      r.poly = world.addLoosePoly(boxOf(r), y + specOf(type).H);
      loose.push(r);
      nearT = 0;
      return r;
    },
    // Binilebilecek en yakın araç: {kind:'park'|'loose'|'traffic', ref, d}
    findEnterable(x, y, z, max = 3.6) {
      let best = null;
      const test = (kind, ref, rx, ry, rz, h, type) => {
        if (Math.abs(ry - y) > 2.2) return;
        const s = specOf(type), dx = x - rx, dz = z - rz, f = Math.abs(dx * Math.sin(h) + dz * Math.cos(h)), l = Math.abs(dx * Math.cos(h) - dz * Math.sin(h));
        const d = Math.hypot(Math.max(0, f - s.L / 2), Math.max(0, l - s.W / 2));
        if (d < max && (!best || d < best.d)) best = { kind, ref, d, type, x: rx, y: ry, z: rz, h, color: ref.color };
      };
      for (const r of nearList) if (!r.gone) test(r.tile ? 'park' : 'loose', r, r.x, r.y, r.z, r.h, r.type);
      for (const a of cars) if (a.active && a.speed < 9) test('traffic', a, a.x, a.y, a.z, a.heading, a.type);
      return best;
    },
    // Aracı dünyadan al (oyuncu bindi)
    take(e) {
      if (e.kind === 'traffic') { e.ref.active = false; return; }
      e.ref.gone = true;
      if (e.kind === 'park') { tileInst(e.ref, false); world.takeParked(e.ref); } else { const i = loose.indexOf(e.ref); if (i >= 0) loose.splice(i, 1); world.removePoly(e.ref.poly); }
      nearT = 0;
      nearList = nearList.filter((r) => r !== e.ref);
    },
    // Test (src/dev/nettest.js): seg'den başlayan, len metrelik bir güzergâhın noktaları (trafiğin kullandığı şerit ağıyla)
    plan(seg, dir, len, type = 'egea') {
      const a = { id: 0, type, L: 4.3, W: 1.75, odo: 0, s: 0, cur: 0, lane: 0, sf: null, dg: null, path: [] };
      const n = laneN(seg, dir); a.lane = Math.floor(rnd() * n);
      a.path = [entry(a, seg, dir, Math.min(a.lane, n - 1))];
      const ok = extend(a, len), tot = Math.min(len, a.path.reduce((q, e) => q + e.len, 0)), pts = [];
      for (let d = 0; d < tot; d += 1) pts.push(smooth(a, d, 2.5));
      return { ok, pts, path: a.path, wrong: a.wrong || 0 };
    },
    laneInfo: { clock: signalClock, isSoft, laneN, lanePos, links, entryOf: (a) => a.path[a.cur], lightAt, mouth, clash: (a, b) => zoneClash(a, a.zone, b, b.zone) }, // salt okunur, test
    hold(car, sec) { car.bump = Math.max(car.bump, sec); },
    get activeCount() { return cars.reduce((n, a) => n + (a.active ? 1 : 0), 0); },
    // Oyuncuya çarpışma: itme vektörü döndürür
    collide(x, z, y, heading, halfL = 2.2, halfW = 0.95) {
      let hit = null;
      const fx = Math.sin(heading), fz = Math.cos(heading);
      for (const a of cars) {
        if (!a.active || Math.abs(a.y - y) > 2.5) continue;
        const dx = a.x - x, dz = a.z - z;
        if (dx * dx + dz * dz > 100) continue;
        const ax = Math.sin(a.heading), az = Math.cos(a.heading);
        // iki aracı üçer daireyle temsil et
        for (const i of [-1, 0, 1]) {
          const cx = x + fx * i * (halfL - halfW), cz = z + fz * i * (halfL - halfW);
          const nA = Math.max(1, Math.round(a.L / 2.2));
          for (let j = 0; j <= nA; j++) {
            const o = (j / nA - 0.5) * (a.L - a.W);
            const ex = cx - (a.x + ax * o), ez = cz - (a.z + az * o), r = halfW + a.W / 2, d = Math.hypot(ex, ez);
            if (d < r && d > 0.01) {
              const pen = r - d;
              if (!hit || pen > hit.pen) hit = { pen, nx: ex / d, nz: ez / d, car: a };
            }
          }
        }
      }
      if (hit) hit.car.bump = 1.6;
      return hit;
    },
    update(dt, px, pz, density, nightGlow, player, cam, ext) {
      tick++;
      signalClock.t += dt; GFX.uSig.value = (signalClock.t % SIGNAL_T) / SIGNAL_T;
      const peds = ext?.peds || [], rails = [];
      if (ext?.trams) ext.trams.nearCars(px, pz, 170, (p, h, L, v) => rails.push({ x: p.x, y: p.y, z: p.z, h, L, v }));
      poolT -= dt;
      if (poolT <= 0) {
        poolT = 1.2;
        pool = world.collectSegments(px, pz, 260, (s) => drivable(s) && s.len > 6 && s.k <= 2 && !isSoft(s));
        if (fixed) pool.sort(segOrd);
        // ana caddelere ağırlık ver
        const main = pool.filter((s) => s.k <= 1);
        pool = pool.concat(main, main);
      }
      const still = loose.filter((r) => !r.gone && Math.hypot(r.x - px, r.z - pz) < 320).map((r) => { const g = specOf(r.type); return { x: r.x, y: r.y, z: r.z, h: r.h, L: g.L, W: g.W }; });
      for (const b of cars) if (b.active && b.wr) still.push({ x: b.x, y: b.y, z: b.z, h: b.heading, L: b.L, W: b.W });
      if (player && player.car !== false && Math.abs(player.speed) < 0.4) still.push({ x: player.x, y: player.y, z: player.z, h: player.heading, L: player.L, W: player.W });
      const first = warm < 2.5;
      warm += dt;
      headMat.emissiveIntensity = nightGlow > 0.1 ? 2.2 : 0.2;
      const target = Math.min(MAX, Math.round(62 * density));
      let spawned = 0;

      for (let i = 0; i < MAX; i++) {
        const a = cars[i];
        if (i >= target) a.active = false;
        else if (!a.active && spawned < (first ? 8 : 2)) { if (trySpawn(a, px, pz, cam, first, player)) spawned++; }
        if (!a.active) continue;
        const dP = Math.hypot(a.x - px, a.z - pz);
        if (dP > 300) { a.active = false; continue; }
        if (a.wr) { if (!wreckStep(a, dt, world, dP, cam, cars)) a.active = false; continue; } // kaza: şeritten kopmuş serbest gövde (carpisma.js)

        const e = a.path[a.cur];
        // --- hedef hız ---
        let v = vmax(e.seg) * (0.85 + ((a.id * 37) % 30) / 100) * (a.type === 'bus' || a.type === 'truck' ? 0.82 : 1);
        // öndeki viraj
        let look = -a.s + e.len;
        const netE = e.seg.rd.net, vf = 0.85 + ((a.id * 37) % 30) / 100;
        if (!a.pp || a.odo - a.sAt > STEP * 2 || (i + tick) % 8 === 0) { extend(a, SN * STEP); if (netE) extend(a, 20 + a.speed * 8); sampleAhead(a); } // v2: yol seçimi erken yapılır, şerit değiştirmeye yer kalsın
        if (netE) {
          if (a.vk) v = Math.min(v, curveSpeed(a));
          for (let q = a.cur + 1, d = look; q < a.path.length && d < 70; d += a.path[q].len, q++) if (a.path[q].seg.k > e.seg.k) v = Math.min(v, Math.sqrt((vmax(a.path[q].seg) * vf) ** 2 + 4.8 * d)); // daha yavaş yola yaklaşırken
        } else for (let q = a.cur + 1; q < a.path.length && look < 26; q++) {
          const [d0x, d0z] = dirOf(a.path[q - 1]), [d1x, d1z] = dirOf(a.path[q]);
          const al = d0x * d1x + d0z * d1z;
          if (al < 0.9) v = Math.min(v, (al < 0.35 ? 4.2 : 6.5) + look * 0.32);
          look += a.path[q].len;
        }
        const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
        let blocked = false, queueAt = Infinity, lead = null;
        const nose = (a.L - a.W) / 2;
        const obstacle = (ox, oy, oz, oh, oL, oW, osp, margin, stop) => {
          const d = contact(a, ox, oy, oz, oh, oL, oW, margin);
          if (d === Infinity) return;
          const same = Math.cos(oh - a.heading), vs = same > 0.4 ? osp * same : 0, gap = d - nose - stop;
          if (osp < 2.5 && same > 0.3) queueAt = Math.min(queueAt, gap);
          const lim = gap < 0.15 ? Math.min(vs * 0.7, vs - 0.4) : Math.sqrt(vs * vs * 0.9 + 2 * 3 * Math.max(0, gap - a.speed * 0.12));
          if (lim < v) { v = Math.max(0, lim); if (gap < 3) blocked = true; }
        };
        for (const b of cars) {
          if (b === a || !b.active || b.wr) continue; // kaza aracı duran engel listesinde (still)
          const dx = b.x - a.x, dz = b.z - a.z;
          if (dx > 46 || dx < -46 || dz > 46 || dz < -46 || dx * fx + dz * fz < -6) continue;
          const q0 = queueAt;
          obstacle(b.x, b.y, b.z, b.heading, b.L, b.W, b.speed, 0.22, 1.3);
          if (queueAt < q0) lead = b;
          // fermuar: yan yana gidip aynı şeride katılan iki araçtan geride olan, ötekini kendi şeridinde öndeki araç sayar
          if (netE && b.pp && a.pp && dx * dx + dz * dz < 900 && Math.abs(b.y - a.y) < 2.6 && fx * Math.sin(b.heading) + fz * Math.cos(b.heading) > 0.35 && Math.abs(dx * fz - dz * fx) > (a.W + b.W) * 0.35) {
            const j = joinAt(a, b);
            const hx = fx + Math.sin(b.heading), hz = fz + Math.cos(b.heading), f = (dx * hx + dz * hz) / Math.hypot(hx, hz); // b, ortak gidiş yönünde ne kadar önde
            if (j && (f > 0.2 || (f > -0.2 && a.id > b.id)) && !(b.speed < 0.3 && j[1] > b.L / 2 + 1.5)) {
              const gap = f - (a.L + b.L) / 2 - 1, lim = gap < 0.15 ? Math.min(b.speed * 0.7, b.speed - 0.4) : Math.sqrt(b.speed * b.speed * 0.9 + 6 * Math.max(0, gap - a.speed * 0.12));
              if (lim < v) { v = Math.max(0, lim); if (gap < 1) blocked = true; }
            }
          }
        }
        if (a.dg && a.odo > a.dg.t) a.dg = null;
        let stillGap = Infinity;
        for (const r of still) {
          const dx = r.x - a.x, dz = r.z - a.z;
          if (dx * dx + dz * dz > 1300 || dx * fx + dz * fz < -4) continue;
          if (!a.dg) { const d = contact(a, r.x, r.y, r.z, r.h, r.L, r.W, 0.15); stillGap = Math.min(stillGap, d - nose); if (d < 24 && !(a.zone && lightStops(a, a.zone.light, a.zone.e - a.odo - a.L / 2))) tryDodge(a, r, d - nose, still); }
          obstacle(r.x, r.y, r.z, r.h, r.L, r.W, 0, 0.12, a.dg || (a.L < 6 ? oneWay(e.seg) && laneCount(e.seg) < 2 : true) ? 1.3 : 6.8);
        }
        if (player && !(player.car !== false && Math.abs(player.speed) < 0.4)) { const dx = player.x - a.x, dz = player.z - a.z; if (dx * dx + dz * dz < 2100 && dx * fx + dz * fz > -4) obstacle(player.x, player.y, player.z, player.heading, player.L, player.W, Math.max(0, player.speed), player.car === false ? 0.45 : 0.25, 1.5); }
        if (dP < 130) {
          for (const r of rails) { const dx = r.x - a.x, dz = r.z - a.z; if (dx * dx + dz * dz < 2500) obstacle(r.x, r.y, r.z, r.h, r.L, 2.5, r.v, 0.3, 1.6); }
          if (dP < 90) for (const p of peds) { if (!p.active) continue; const dx = p.x - a.x, dz = p.z - a.z; if (dx * dx + dz * dz < 420 && dx * fx + dz * fz > 0) obstacle(p.x, p.y, p.z, p.heading, 0.5, 0.5, 0, 0.12, 1.4); }
        }
        // kavşak: ışığa uy, bölgeyi ayırt, çakışan varsa durma çizgisinde bekle
        if (a.zone && a.odo > a.zone.x + a.L / 2) a.zone = null;
        if (!a.zone) a.zone = nextZone(a, 50 + (a.speed * a.speed) / 5);
        let z = a.zone, red = false;
        if (z && z.old) { z.old = false; z.next = null; z.pts = zonePts(a, Math.max(z.e - a.odo, -12), z.x - a.odo); }
        const check = (z) => {
          if (z.granted && a.speed < 0.3 && z.e - a.odo - a.L / 2 > 1.5) { z.granted = false; z.t = 0; } // kavşağa varmadan duran araç ayırttığı hakkı bırakır
          if (z.light && lightStops(a, z.light, z.e - a.odo - a.L / 2 - 0.4)) { red = true; z.granted = false; z.t = z.w = 0; }
        };
        if (z) check(z);
        // önündeki ışık bölgeyi bölüyorsa: ilk bölgenin hakkı sürerken ışıktan sonrası ayrıca istenir; ışık çizgisi geçilince ikisi birleşir
        if (z && z.cut && z.granted) {
          if (!z.next && (z.next = nextZone(a, z.x - a.odo + 70, z.x - 1.5))) z.next.e = Math.max(z.next.e, z.x);
          const c = z.next;
          if (c && c.granted && (!c.light || c.e - a.odo - a.L / 2 < -1.6)) { z.x = c.x; z.pts = z.pts.concat(c.pts); z.cut = c.cut; z.next = null; z.light = null; } else if (c) { z = c; check(z); }
        }
        if (z && !z.granted) {
          const de = z.e - a.odo - a.L / 2 - 0.4; // durma çizgisine kalan
          let ok = true;
          if (red) { ok = false; if (de < 3) queueAt = 0; }
          else if (de > 14 + (a.speed * a.speed) / 4.4) ok = false;
          else if (de > -1.2 || z.t < (z.seg0.rd.net ? 12 : 4)) { // v2: uzun katılma bölgelerinde içerideyken 4 sn sonra koşulsuz geçiş, iki aracı aynı şeride sokuyordu
            z.t += dt; z.w = (z.w || 0) + dt;
            for (const b of cars) {
              if (b === a || !b.active || !b.zone) continue;
              const zb = b.zone;
              if (!zb.granted && !(zb.t > 5 && zb.t > z.t + 1.5 && zb.e - b.odo - b.L / 2 < 4)) continue;
              if (z.w > 12 && b.speed < 0.3 && (!zb.granted || b.stuck > 10)) continue; // uzun bekleyen, duran araca takılmaz (çarpışmayı güzergâh taraması önler)
              if (netE && b.speed < 0.3 && zb.granted && b.stuck > 1.5 && b.pp && (de < -1 || contact(b, a.x, a.y, a.z, a.heading, a.L, a.W, 0.22) < b.L / 2 + 8)) continue; // hak onda ama yolunu bu araç kapatıyor: karşılıklı bekleme olmaz
              if (zoneClash(a, z, b, zb) || (zb.next && zb.next.granted && zoneClash(a, z, b, zb.next))) { ok = false; break; }
            }
            // kavşağın çıkışı doluysa içine girme
            if (ok && z.w < 18 && queueAt < z.x - a.odo + a.L / 2 && queueAt > z.e - a.odo - a.L) { ok = false; z.t = 0; }
          }
          if (ok) z.granted = true;
          else { v = Math.min(v, Math.sqrt(2 * 2.6 * Math.max(0, de)) * 0.85); if (de < 2) blocked = true; if (de > 3) red = false; }
        }
        a.wait = red || Boolean(lead && lead.wait && queueAt < 4); // ışıkta bekleyen kuyruk takılmış sayılmaz
        // şerit azalması / keskin viraj: yandaki araçla fermuar düzeni
        let turn = 0, dOff = 0;
        for (let q = a.cur + 1, l = e.len - a.s; q < a.path.length && l < 32; l += a.path[q].len, q++) {
          const [d0x, d0z] = dirOf(a.path[q - 1]), [d1x, d1z] = dirOf(a.path[q]);
          turn = Math.max(turn, 1 - (d0x * d1x + d0z * d1z));
          const o = a.path[q].off - e.off;
          if (Math.abs(o) > Math.abs(dOff)) dOff = o;
        }
        if (turn > 0.06 || Math.abs(dOff) > 0.8) for (const b of cars) {
          if (b === a || !b.active || Math.abs(b.y - a.y) > 2.6) continue;
          const dx = b.x - a.x, dz = b.z - a.z, f = dx * fx + dz * fz, l = dz * fx - dx * fz;
          if (f > 14 || f < -26 || Math.abs(l) > 5 || Math.abs(l) < 1 || fx * Math.sin(b.heading) + fz * Math.cos(b.heading) < 0.8) continue;
          const close = Math.max(0, b.speed - a.speed), len = (a.L + b.L) / 2;
          if (Math.abs(dOff) > 0.8 && l * dOff > 0) { if (f > -(len + 3 + close * 1.5)) v = Math.min(v, Math.max(1.2, b.speed - 2)); } else if (turn > 0.06 && f >= 0 && f < len + 1 && (f > 0.3 || b.id < a.id)) v = Math.min(v, Math.max(1, b.speed - 1.5));
        }
        // v2 şerit değiştirme: hedef şerit doluysa geçiş ertelenir; ertelenecek yer kalmadıysa yavaşlayıp arkaya girilir
        if (a.sf) for (const h of a.sf) {
          if (Math.abs(h.D) < 1.2 || h.p - a.odo > 4 + a.speed * 0.4 || h.p < a.odo - 1) continue;
          for (const b of cars) {
            if (b === a || !b.active || Math.abs(b.y - a.y) > 2.6) continue;
            const dx = b.x - a.x, dz = b.z - a.z, f = dx * fx + dz * fz, l = (dz * fx - dx * fz) * Math.sign(h.D), len = (a.L + b.L) / 2;
            if (l < 0.9 || l > Math.abs(h.D) + 1.5 || f > len + 2.5 || f < -len - 2 - Math.max(0, b.speed - a.speed) * 2.5 || fx * Math.sin(b.heading) + fz * Math.cos(b.heading) < 0.7) continue;
            const mv = a.odo + 5 + a.speed * 0.45 - h.p;
            if (h.p > a.odo && h.q + mv <= h.lim) { h.p += mv; h.q += mv; break; }
            const swap = b.sf && b.id > a.id && b.sf.some((g) => Math.abs(g.D) > 1.2 && g.p - b.odo < 4 && g.q > b.odo); // ikisi birbirinin şeridine geçiyor: küçük numara önce
            if (swap) continue;
            if (h.p > a.odo - 0.3) { if (f > -len - 1 || b.speed > a.speed + 1) { const g = Math.max(0, h.p - a.odo - 0.4); v = Math.min(v, Math.sqrt(5.2 * g)); if (g < 1.5) { blocked = true; if (g < 0.1 && a.speed < 0.3) { h.p = a.odo + 0.4; h.q = Math.max(h.q, h.p + 4); } } } } else if (f > -0.5) v = Math.min(v, Math.max(0, b.speed - 2));
          }
        }
        if (a.bump > 0) { a.bump -= dt; v = 0; }
        if (a.speed < 0.3 && blocked && !a.wait) a.stuck += dt; else a.stuck = Math.max(0, a.stuck - dt * 2);
        const hidden = dP > 38 && (dP > 130 || (a.x - cam.x) * cam.dx + (a.z - cam.z) * cam.dz < 0);
        if ((a.stuck > 12 && hidden) || (a.stuck > 40 && dP > 45)) { a.active = false; continue; }

        const dv = v - a.speed;
        a.brake = dv < -0.8 || (v < 0.3 && a.speed < 1);
        a.speed = Math.max(0, a.speed + clamp(dv, -8.5 * dt, 2.6 * dt));
        // engele fazla sokulmuş: arkası boşsa yavaşça geri çekil (sonra yanından geçebilir)
        if (a.speed < 0.2 && stillGap < 6 && a.stuck > 2.5 && a.s > -3 && !cars.some((q) => { if (q === a || !q.active || Math.abs(q.y - a.y) > 3) return false; const dx = q.x - a.x, dz = q.z - a.z, f = dx * fx + dz * fz; return f < 0 && f > -(a.L + q.L) / 2 - 2.5 && Math.abs(dz * fx - dx * fz) < 2.4; })) { a.s -= 1.3 * dt; a.odo -= 1.3 * dt; if (a.s < 0 && a.cur > 0) { a.cur--; a.s += a.path[a.cur].len; } }
        a.s += a.speed * dt;
        a.odo += a.speed * dt;
        while (a.s > a.path[a.cur].len) {
          if (a.cur + 1 >= a.path.length && !extend(a, a.s + 10)) break;
          if (a.cur + 1 >= a.path.length) break;
          a.s -= a.path[a.cur].len;
          a.cur++;
        }
        trim(a);
        if (!extend(a, 34)) {
          // yol sonu: sona yaklaşınca dön ya da kaybol
          const last = a.path[a.path.length - 1];
          let rest = -a.s; for (let q = a.cur; q < a.path.length; q++) rest += a.path[q].len;
          if (rest < 9) {
            // çıkmaz sokak: görüş dışındaysa kaybol, değilse olduğu yerde manevra yapıp dön
            const inView = dP < 70 && (a.x - cam.x) * cam.dx + (a.z - cam.z) * cam.dz > 0;
            if (!inView) { a.active = false; continue; }
            if (oneWay(last.seg) || a.L > 6 || cars.some((q) => q !== a && q.active && Math.hypot(q.x - a.x, q.z - a.z) < 9)) { a.speed = rest < 2 ? 0 : Math.max(0, a.speed - 9 * dt); continue; }
            a.speed = Math.max(0, a.speed - 9 * dt);
            if (rest < 3 || a.speed < 0.3) {
              // aynı güzergâhı ters çevir: konum süreklidir, yalnız yön değişir
              const cur = a.path[a.cur], after = a.path.length - 1 - a.cur;
              const rev = a.path.slice().reverse().map((e) => entry(a, e.seg, -e.dir, Math.min(a.lane, laneN(e.seg, -e.dir) - 1)));
              rev[after].off = rev[after].oa = rev[after].ob = -cur.off; a.sf = null;
              let end = rev.findIndex((e, i) => i >= after && oneWay(e.seg));
              if (end === after) { a.active = false; continue; }
              if (end < 0) end = rev.length;
              a.s = cur.len - a.s;
              a.path = rev.slice(0, end);
              a.cur = after;
              a.zone = null; a.sAt = -99; a.dg = null;
              a.speed = 0.5;
              if (!extend(a, 8)) { a.active = false; continue; }
            }
          }
        }
        // silinmiş karo segmenti
        if (!a.path[a.cur].seg.a.nb.includes(a.path[a.cur].seg)) { a.active = false; continue; }


        const half = a.L * 0.3, r = Math.min(5, 2 + a.L * 0.4);
        const f = smooth(a, a.s + half, r), b = smooth(a, a.s - half, r);
        if (a.path[a.cur].soft) for (const q of [f, b]) { const y = softY(a, q); if (y === y) q[1] = y; }
        const nx = (f[0] + b[0]) / 2, ny = (f[1] + b[1]) / 2, nz = (f[2] + b[2]) / 2;
        const hd = Math.atan2(f[0] - b[0], f[2] - b[2]);
        a.x = nx; a.y = ny; a.z = nz;
        if (a.cr) a.heading -= a.cr.oh; // çarpışma yön sapması şerit yönünden ayrı tutulur
        a.heading += clamp(angDiff(hd, a.heading) * Math.min(1, dt * 9), -2.8 * dt, 2.8 * dt);
        a.pitch = -Math.atan2(f[1] - b[1], half * 2);
        if (a.cr) railStep(a, dt); // çarpışma kayması (carpisma.js)
      }

      setHQTrafficNight(nightGlow);
      hqSignMat.emissiveIntensity = 0.25 + nightGlow * 0.9;
      nearT -= dt;
      if (nearT <= 0) { nearT = 0.35; refreshNear(px, pz); }
      for (const [t] of TYPES) { const I = inst[t]; for (let i = counts[t] || 0; i < (counts[t] || 0) + POOL; i++) for (const m of I.meshes) m.setMatrixAt(i, ZERO); I.n = 0; }
      for (const r of nearList) {
        if (r.gone) continue;
        const I = inst[r.type];
        P.set(r.x, r.y, r.z); E.set(0, r.h, 0);
        M.compose(P, Q.setFromEuler(E), S1);
        for (const m of I.meshes) m.setMatrixAt(r.slot, M);
        I.n++;
      }
      for (const a of cars) {
        const I = inst[a.type];
        if (!a.active) { for (const m of I.meshes) m.setMatrixAt(a.slot, ZERO); continue; }
        I.n++;
        P.set(a.x, a.y + 0.03, a.z);
        E.set(a.pitch, a.heading, 0);
        M.compose(P, Q.setFromEuler(E), S1);
        for (const m of I.meshes) m.setMatrixAt(a.slot, M);
        if (I.tail) I.tail.setColorAt(a.slot, c.setHex(a.brake ? 0xff3020 : nightGlow > 0.1 ? 0xa81810 : 0x5c0f0a));
      }
      for (const I of Object.values(inst)) {
        for (const m of I.meshes) { m.visible = I.n > 0; m.instanceMatrix.needsUpdate = true; }
        if (I.tail) I.tail.instanceColor.needsUpdate = true;
      }
    },
  };
}

// ---------- Hat üzerinde giden raylı araçlar ----------
function makePath(flat) {
  const n = flat.length / 3, p = new Float32Array(n * 3), cum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) p[i * 3 + k] = flat[i * 3 + k] / 10;
    if (i) cum[i] = cum[i - 1] + Math.hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 2] - p[i * 3 - 1]);
  }
  const L = cum[n - 1];
  return {
    L,
    at(s, o) {
      s = clamp(s, 0, L);
      let a = 0, b = n - 1;
      while (b - a > 1) { const m = (a + b) >> 1; if (cum[m] <= s) a = m; else b = m; }
      const f = cum[b] > cum[a] ? (s - cum[a]) / (cum[b] - cum[a]) : 0;
      o[0] = p[a * 3] + (p[b * 3] - p[a * 3]) * f;
      o[1] = p[a * 3 + 1] + (p[b * 3 + 1] - p[a * 3 + 1]) * f;
      o[2] = p[a * 3 + 2] + (p[b * 3 + 2] - p[a * 3 + 2]) * f;
      return o;
    },
  };
}

const railBodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.12, side: THREE.DoubleSide });
const railGeo = new Map();
function makeRailCar(kind, glassMat, front, back, mid) {
  // kind: 'nost' | 'tram' | 'train'; front/back: kabin ucu; mid: pantograf
  const len = { nost: 8.4, tram: 9.6, train: 20 }[kind], w = kind === 'train' ? 2.9 : 2.4, h = kind === 'train' ? 3.6 : 3.1, hw = w / 2, hl = len / 2;
  const key = [kind, front, back, mid].join();
  let geo = railGeo.get(key);
  if (!geo) {
    const B = builder(), dark = 0x1c1f24, grey = 0x3a3f46;
    const plan = capsule(hw, -hl, hl, front ? (kind === 'nost' ? 0.35 : 1.15) : 0.02, back ? (kind === 'nost' ? 0.35 : 1.15) : 0.02);
    if (kind === 'nost') {
      B.prism(plan, 0.75, h - 0.1, 0x9c1f1a, 0x5d1512, 0.12);
      B.ring(plan, 1.55, 1.7, 0.012, 0xe8d9b0); B.ring(plan, 0.75, 0.9, 0.012, 0xe8d9b0); B.ring(plan, 2.62, 3.0, 0.012, 0xf0e6cc);
      B.windows(plan, 1.78, 2.55, 0.98, 0.78, 0x6b3a1c);
      B.box(w * 0.72, 0.28, len * 0.82, 0, h + 0.16, 0, 0xd9cfb8); B.box(w * 0.62, 0.35, len * 0.6, 0, 0.5, 0, dark);
      for (const s of [-1, 1]) { B.cyl(0.14, 0.14, 0.1, 0, 1.25, s * (hl + 0.02), 0xfff2c8, 14, 1, 1, Math.PI / 2); B.box(1.5, 0.3, 0.06, 0, h + 0.28, s * (hl - 0.2), 0x14181d); B.box(w * 0.9, 0.12, 0.3, 0, 0.62, s * (hl + 0.12), dark); }
      for (const z of [-hl * 0.45, hl * 0.45]) for (const x of [-0.62, 0.62]) B.cyl(0.36, 0.36, 0.12, x, 0.36, z, 0x2a2d31, 14, 1, 1, 0);
      B.cyl(0.03, 0.03, 2.6, 0, h + 1.2, -0.4, dark, 6, 1, 1, 0.5); B.box(0.7, 0.04, 0.05, 0, h + 1.05, 0.9, dark);
    } else {
      const tram = kind === 'tram', body = tram ? 0xf2f3f4 : 0xdfe3e7, acc = tram ? 0x1d57a6 : 0xc8202f;
      B.prism(plan, 0.42, h, body, 0xb9bec4, 0);
      B.ring(plan, 0.28, 0.62, 0.015, grey); B.ring(plan, 0.62, 1.02, 0.02, acc); B.ring(plan, h - 0.32, h - 0.2, 0.02, acc);
      // cam kuşağı ve dikmeler
      B.ring(plan, 1.28, h - 0.5, 0.025, dark);
      B.ring(plan, 1.36, h - 0.58, 0.04, 0, true);
      for (let z = -hl + 1.3; z < hl - 1.2; z += tram ? 1.6 : 2.1) for (const s of [-1, 1]) B.box(0.05, h - 1.8, 0.1, s * (hw + 0.03), 1.28 + (h - 1.8) / 2, z, dark);
      const doors = tram ? [-hl * 0.5, hl * 0.5] : [-hl * 0.68, -hl * 0.23, hl * 0.23, hl * 0.68];
      for (const z of doors) for (const s of [-1, 1]) {
        B.box(0.06, 2.12, 1.36, s * (hw + 0.02), 1.5, z, acc);
        for (const q of [-0.33, 0.33]) B.box(0.07, 1.25, 0.5, s * (hw + 0.025), 1.75, z + q, 0x10151b);
        B.box(0.075, 2.1, 0.03, s * (hw + 0.025), 1.5, z, dark);
      }
      // tavan donanımı, körük
      for (const z of [-hl * 0.45, hl * 0.35]) { B.box(w * 0.66, 0.34, 1.9, 0, h + 0.3, z, 0xc9ced3); B.box(w * 0.5, 0.06, 1.5, 0, h + 0.5, z, 0x8a9096); }
      for (const [e, s] of [[front, 1], [back, -1]]) {
        if (!e) { B.box(w * 0.86, h - 0.8, 0.5, 0, 0.5 + (h - 0.8) / 2, s * (hl + 0.1), 0x24272c); continue; }
        for (const x of [-0.72, 0.72]) { B.box(0.34, 0.15, 0.2, x * (hw / 1.2), 0.86, s * (hl - 0.42), 0xfff6dc); B.box(0.2, 0.1, 0.2, x * 0.72, 0.68, s * (hl - 0.28), 0xb3201f); }
        B.box(1.3, 0.24, 0.12, 0, h - 0.34, s * (hl - 0.22), 0xffa21f);
        B.box(w * 0.5, 0.2, 0.3, 0, 0.36, s * (hl - 0.1), dark);
      }
      for (const z of [-hl * 0.62, hl * 0.62]) { B.box(w * 0.74, 0.3, 1.7, 0, 0.32, z, dark); for (const x of [-0.72, 0.72]) for (const q of [-0.55, 0.55]) { const g = new THREE.CylinderGeometry(0.3, 0.3, 0.1, 14); g.rotateZ(Math.PI / 2); g.translate(x, 0.3, z + q); B.raw(g, 0x3a3d42); } }
      if (mid) { for (const x of [-0.4, 0.4]) { B.box(0.05, 0.05, 1.5, x, h + 0.75, 0.35, grey, 0.55); B.box(0.05, 0.05, 1.4, x, h + 1.25, 0.4, grey, -0.6); } B.box(1.6, 0.06, 0.28, 0, h + 1.6, 0.1, dark); B.box(1.1, 0.12, 1.2, 0, h + 0.36, 0, 0x8a9096); }
    }
    railGeo.set(key, (geo = B.done()));
  }
  const g = new THREE.Group();
  for (const [q, m, cast] of [[geo.body, railBodyMat, true], [geo.win, glassMat, false]]) { const o = new THREE.Mesh(q, m); o.castShadow = cast; o.receiveShadow = true; g.add(o); }
  return { group: g, len };
}

export function createTramSystem(scene, world) {
  const trams = [];
  let ready = false;
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x0c1218, roughness: 0.06, metalness: 0.45, emissive: 0xffd9a0, emissiveIntensity: 0.1, side: THREE.DoubleSide });

  function build() {
    const L = world.getLines().lines;
    if (!L || !L.length) return;
    ready = true;
    for (const l of L) {
      const path = makePath(l.p);
      const kind = l.kind === 6 ? 'train' : l.nost ? 'nost' : 'tram';
      const units = kind === 'train' ? 5 : kind === 'tram' ? 3 : 1;
      const secLen = (kind === 'train' ? 20 : kind === 'tram' ? 9.6 : 8.4) + 0.35;
      const total = units * secLen;
      if (path.L < total * 3) continue;
      const count = Math.max(1, Math.min(kind === 'train' ? 4 : 6, Math.round(path.L / (kind === 'train' ? 5200 : kind === 'nost' ? 900 : 1900))));
      const names = l.stops.map((s) => s[1]);
      const ends = names.length >= 2 ? `${names[0]}–${names[names.length - 1]}` : '';
      const name = kind === 'nost' ? 'Nostaljik Tramvay' : kind === 'tram' ? `Tramvay ${ends}` : `Banliyö/Metro ${ends}`;
      for (let i = 0; i < count; i++) {
        trams.push({
          path, kind, units, secLen, total, stops: l.stops, name, isNostalgic: kind === 'nost',
          s: total + ((i + 0.3) / count) * (path.L - total), dir: 1, speed: 0, dwell: 0, vmax: kind === 'train' ? 17 : kind === 'tram' ? 10.5 : 4.6,
          cars: null, x: 0, y: 0, z: 0, heading: 0, lastStop: -1,
        });
      }
    }
  }
  const A = [0, 0, 0], B = [0, 0, 0];
  const E = new THREE.Euler(0, 0, 0, 'YXZ');

  return {
    trams,
    findNearest(x, z, maxDist = 11) {
      let best = null, bd = maxDist;
      for (const t of trams) {
        const r = Math.max(0, Math.hypot(t.x - x, t.z - z) - t.total / 2);
        if (r < bd) { bd = r; best = t; }
      }
      return best;
    },
    // oyuncu çarpışması için yakın vagon merkezleri
    nearCars(x, z, r, fn) {
      for (const t of trams) if (t.cars && t.cars[0].group.visible) for (const c of t.cars) { const p = c.group.position; if (Math.hypot(p.x - x, p.z - z) < r) fn(p, c.group.rotation.y + (t.dir < 0 ? Math.PI : 0), c.len, t.speed); }
    },
    update(dt, nightGlow, px, pz, blockers = []) {
      if (!ready) build();
      glassMat.emissiveIntensity = 0.03 + nightGlow * 0.7;
      for (const t of trams) {
        let v = t.vmax;
        if (t.dwell > 0) { t.dwell -= dt; v = 0; } else {
          // sonraki durak / hat sonu
          let next = t.dir > 0 ? t.path.L : t.total, id = -2;
          t.stops.forEach((q, i) => {
            const at = t.dir > 0 ? q[0] + t.total / 2 : q[0] + t.total / 2;
            if (i === t.lastStop || at > t.path.L || at < t.total) return;
            if ((at - t.s) * t.dir > -0.5 && (at - t.s) * t.dir < (next - t.s) * t.dir) { next = at; id = i; }
          });
          const gap = (next - t.s) * t.dir;
          v = Math.min(v, Math.sqrt(2 * 1.1 * Math.max(0, gap)));
          if (gap < 0.6) {
            if (id === -2) { t.dir *= -1; t.lastStop = -1; t.dwell = 8; } else { t.lastStop = id; t.dwell = 9; }
            v = 0;
          }
        }
        // raydaki oyuncu/araç önünde dur
        for (const b of blockers) {
          const fx = Math.sin(t.heading) * t.dir, fz = Math.cos(t.heading) * t.dir;
          const dx = b.x - t.x, dz = b.z - t.z, f = dx * fx + dz * fz, lat = Math.abs(dx * fz - dz * fx);
          if (Math.abs(b.y - t.y) < 4 && f > 0 && f < t.total / 2 + 14 && lat < 2.4) v = 0;
        }
        t.speed += clamp(v - t.speed, -3.2 * dt, 1.1 * dt);
        t.s = clamp(t.s + t.speed * t.dir * dt, t.total, t.path.L);
        const mid = t.s - t.total / 2;
        t.path.at(mid + 3, A); t.path.at(mid - 3, B);
        t.x = (A[0] + B[0]) / 2; t.y = (A[1] + B[1]) / 2; t.z = (A[2] + B[2]) / 2;
        t.heading = Math.atan2(A[0] - B[0], A[2] - B[2]);
        const near = Math.hypot(t.x - px, t.z - pz) < 1500;
        if (near && !t.cars) { t.cars = []; for (let i = 0; i < t.units; i++) { const c = makeRailCar(t.kind, glassMat, i === 0, i === t.units - 1, i === (t.units >> 1)); scene.add(c.group); t.cars.push(c); } }
        if (!t.cars) continue;
        t.cars.forEach((c, i) => {
          c.group.visible = near;
          if (!near) return;
          const m = t.s - (i + 0.5) * t.secLen, h = c.len * 0.36;
          t.path.at(m + h, A); t.path.at(m - h, B);
          c.group.position.set((A[0] + B[0]) / 2, (A[1] + B[1]) / 2 + (t.kind === 'train' ? 0.25 : 0.06), (A[2] + B[2]) / 2);
          E.set(-Math.atan2(A[1] - B[1], h * 2), Math.atan2(A[0] - B[0], A[2] - B[2]), 0);
          c.group.rotation.copy(E);
        });
      }
    },
  };
}

// ---------- Yayalar + Vapurlar + Martılar ----------
export function createCityLife(scene, world, people, playerChar) {
  // 1) Yayalar — kaldırım grafiğinde yürür, tek seferde instanced çizilir
  const MAX = 110;
  const peds = [];
  for (let i = 0; i < MAX; i++) {
    peds.push({ active: false, x: 0, y: 0, z: 0, heading: 0, seg: null, dir: 1, side: 1, t: 0, lat: 0, speed: 1.05 + ((i * 13) % 10) / 14, cur: 0, phase: i, sc: 0.96 + ((i * 11) % 10) / 120, pause: 0, flee: 0, av: i % 24, pose: 'idle' });
  }

  const onWalk = (s) => s.k >= 1 && s.k <= 2;
  function walkable(s, side) { // side: segment a->b yönüne göre +1 sol, -1 sağ
    if (s.k === 0 || s.hid) return false;
    if (s.j) return s.k <= 3; // kavşak poligonunda karşıya geçer
    if (onWalk(s)) return Boolean(s.f & (side > 0 ? 1 : 2));
    return s.k <= 5 && !(s.k === 5 && s.w > 6);
  }
  function offOf(s, side, lat) { const h = side > 0 ? (s.l0 + s.l1) / 2 : (s.r0 + s.r1) / 2; return onWalk(s) ? side * (h + 0.95 + lat * 0.35) : side * s.hw * (0.35 + 0.4 * Math.abs(lat)); }
  function pedTarget(p, t) {
    const s = p.seg, tt = clamp(p.dir > 0 ? t : s.len - t, 0, s.len);
    const o = offOf(s, p.side, p.lat);
    return [s.ax + s.dx * tt + s.dz * o, s.ay + ((s.by - s.ay) * tt) / s.len + (onWalk(s) && !s.j ? 0.14 : 0), s.az + s.dz * tt - s.dx * o];
  }
  function nextSeg(p) {
    const n = p.dir > 0 ? p.seg.b : p.seg.a;
    const travelSide = p.side * p.dir; // gidiş yönüne göre taraf
    const opts = [];
    for (const s of n.nb) {
      if (s === p.seg) continue;
      const dir = s.a === n ? 1 : -1;
      const al = (p.seg.dx * s.dx + p.seg.dz * s.dz) * p.dir * dir;
      for (const ts of onWalk(s) ? [travelSide] : [travelSide]) {
        const side = ts * dir;
        if (walkable(s, side) && al > -0.7) opts.push([s, dir, side, 0.3 + Math.max(0, al) * 2 + (s.k >= 4 ? 0.4 : 0)]);
      }
    }
    if (!opts.length) return null;
    let r = Math.random() * opts.reduce((a, o) => a + o[3], 0);
    for (const o of opts) { r -= o[3]; if (r <= 0) return o; }
    return opts[0];
  }

  let pool = [], poolT = 0, warm = 0;
  function spawn(p, px, pz, cam, first) {
    for (let k = 0; k < 8 && pool.length; k++) {
      const s = pool[Math.floor(Math.random() * pool.length)];
      const side = Math.random() < 0.5 ? 1 : -1;
      if (!walkable(s, side)) continue;
      p.seg = s; p.dir = Math.random() < 0.5 ? 1 : -1; p.side = side; p.lat = Math.random() * 2 - 1; p.t = Math.random() * s.len;
      const q = pedTarget(p, p.t);
      const d = Math.hypot(q[0] - px, q[2] - pz);
      if (d < (first ? 5 : 22) || d > 125) continue;
      if (!first && d < 80) { const vx = q[0] - cam.x, vz = q[2] - cam.z, l = Math.hypot(vx, vz) || 1; if ((vx * cam.dx + vz * cam.dz) / l > 0.6) continue; }
      if (world.hitsBuilding(q[0], q[2], -99)) continue;
      p.x = q[0]; p.y = q[1]; p.z = q[2];
      p.heading = Math.atan2(s.dx * p.dir, s.dz * p.dir);
      p.active = true; p.pause = 0; p.flee = 0; p.bad = 0;
      return true;
    }
    return false;
  }

  function updatePeds(dt, px, pz, density, player, cam) {
    poolT -= dt;
    if (poolT <= 0) {
      poolT = 1.3;
      pool = world.collectSegments(px, pz, 125, (s) => s.len > 3 && s.k >= 1 && s.k <= 5 && !s.br && (onWalk(s) ? s.f & 3 : true));
      const busy = pool.filter((s) => s.k === 4);
      pool = pool.concat(busy, busy, busy);
    }
    const first = warm < 2;
    warm += dt;
    const target = Math.min(MAX, Math.round(72 * density));
    let sp = 0;
    for (let i = 0; i < MAX; i++) {
      const p = peds[i];
      if (i >= target) p.active = false;
      else if (!p.active && sp < (first ? 12 : 3)) { if (spawn(p, px, pz, cam, first)) sp++; }
      if (!p.active) continue;
      if (Math.hypot(p.x - px, p.z - pz) > 145 || !p.seg.a.nb.includes(p.seg)) { p.active = false; continue; }

      // kaçış: hızlı gelen oyuncu aracı
      let spd = p.speed;
      if (p.pause > 0) { p.pause -= dt; spd = 0; } else if (Math.random() < dt * 0.012) { p.pause = 3 + Math.random() * 6; p.pose = Math.random() < 0.45 ? 'phone' : 'idle'; }
      let tx, tz;
      const tg = pedTarget(p, p.t + 1.4);
      tx = tg[0]; tz = tg[2];
      if (player && player.car && player.speed > 2.5) {
        const dx = p.x - player.x, dz = p.z - player.z, d = Math.hypot(dx, dz);
        const ahead = (dx * Math.sin(player.heading) + dz * Math.cos(player.heading)) / (d || 1);
        if (d < 4 + player.speed * 0.45 && ahead > 0.2) {
          p.flee = 0.5;
          const s = Math.sign(dx * Math.cos(player.heading) - dz * Math.sin(player.heading)) || 1;
          p.fx = Math.cos(player.heading) * s; p.fz = -Math.sin(player.heading) * s;
        }
      }
      if (p.flee > 0) { p.flee -= dt; spd = 4.2; tx = p.x + p.fx * 2; tz = p.z + p.fz * 2; }
      let dx = tx - p.x, dz = tz - p.z;
      const d = Math.hypot(dx, dz) || 1;
      // diğer yayalardan hafif kaçınma
      let sx = 0, sz = 0;
      for (let j = i + 1; j < Math.min(MAX, i + 14); j++) { const q = peds[j]; if (!q.active) continue; const ex = p.x - q.x, ez = p.z - q.z, e2 = ex * ex + ez * ez; if (e2 < 0.5 && e2 > 1e-4) { sx += ex * 0.8; sz += ez * 0.8; } }
      const vx = (dx / d) * spd + sx, vz = (dz / d) * spd + sz;
      const nx = p.x + vx * dt, nz = p.z + vz * dt;
      if (world.hitsBuilding(nx, nz, p.y + 0.5)) {
        p.bad = (p.bad || 0) + 1;
        if (p.bad > 2) { p.active = false; continue; }
        p.dir *= -1; p.t = p.seg.len - p.t;
        p.flee = 0;
      } else { p.x = nx; p.z = nz; }
      if (d < 2.6 && spd > 0 && p.flee <= 0) p.t += spd * dt;
      if (d > 7) { p.active = false; continue; }
      if (p.t >= p.seg.len) {
        const o = nextSeg(p);
        if (o) { p.t -= p.seg.len; [p.seg, p.dir, p.side] = o; } else { p.dir *= -1; p.t = 0.1; }
      }
      const gy = world.groundAt(p.x, p.z, p.y + 0.4);
      const ty = gy && !gy.water ? gy.y : tg[1];
      p.y += (ty - p.y) * Math.min(1, dt * 12);
      if (spd > 0.1) p.heading += angDiff(Math.atan2(vx, vz), p.heading) * Math.min(1, dt * 7);
      p.cur += (spd - p.cur) * Math.min(1, dt * 8);
      p.time = (p.time ?? i * 0.37) + dt;
      p.phase += (dt * p.cur) / (p.cur > 2.4 ? 2.3 : p.av > 20 && p.av < 23 ? 1.05 : 1.42);
      const dist = Math.hypot(p.x - cam.x, p.z - cam.z), run = clamp((p.cur - 2.1) / 1.2, 0, 1), go = clamp(p.cur / 0.5, 0, 1);
      if (run > 0) people.put(p.av, p.x, p.y, p.z, p.heading, p.sc, dist, 'walk', p.phase, 'run', p.phase, run);
      else people.put(p.av, p.x, p.y, p.z, p.heading, p.sc, dist, p.pose, p.time * (p.pose === 'phone' ? 0.25 : 0.12), 'walk', p.phase, go);
    }
  }

  // Banklarda oturan, meydanlarda sohbet eden insanlar (world.js seats: [x, y, z, yön, tür, tohum])
  let seats = [], seatT = 0;
  function updateSeats(dt, time, px, pz, density, cam) {
    seatT -= dt;
    if (seatT <= 0) {
      seatT = 1;
      seats = [];
      for (const t of world.getLoadedTiles().values()) {
        if (!t.done || !t.seats || Math.abs(t.ox + 250 - px) > 360 || Math.abs(t.oz + 250 - pz) > 360) continue;
        for (const q of t.seats) { const d = Math.hypot(q[0] - px, q[2] - pz); if (d < 110 && q[5] < 0.75 * density) seats.push([d, q]); }
      }
      seats.sort((a, b) => a[0] - b[0]);
      seats.length = Math.min(seats.length, 90);
    }
    for (const [, q] of seats) {
      const av = Math.floor(q[5] * 977) % 24, clip = q[4] === 0 ? 'sit' : q[5] * 53 % 1 < 0.6 ? 'talk' : q[5] * 31 % 1 < 0.5 ? 'phone' : 'idle';
      people.put(av, q[0], q[1], q[2], q[3], 1, Math.hypot(q[0] - cam.x, q[2] - cam.z), clip, time * (clip === 'talk' ? 0.22 : 0.16) + q[5] * 9);
    }
  }

  // 2) Şehir Hatları vapurları — OSM'deki gerçek feribot rotaları
  const ferries = [];
  let ferryReady = false;
  const kit = createFerryKit();
  function buildFerries() {
    const F = world.getLines().ferries;
    if (!F || !F.length) return;
    ferryReady = true;
    F.forEach((f, i) => {
      const flat = [];
      for (let k = 0; k < f.p.length; k += 2) flat.push(f.p[k] * 10, 0, f.p[k + 1] * 10);
      const path = makePath(flat);
      const n = Math.max(1, Math.min(2, Math.round(path.L / 5000)));
      for (let q = 0; q < n; q++) ferries.push({ path, s: path.L * ((i * 0.37 + q / n) % 1), dir: (i + q) % 2 ? 1 : -1, mesh: null, kind: kit.kindOf(f.n), wait: 0, h: 0, cur: 0, v: 7 + (i % 4), name: f.n });
    });
  }
  const FA = [0, 0, 0], FB = [0, 0, 0];

  // 3) Martılar
  const gulls = [];
  const gullMat = new THREE.MeshBasicMaterial({ color: 0xf4f4f2, side: THREE.DoubleSide });
  const wingGeo = new THREE.BufferGeometry();
  wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.14, 0, 0, -0.16, 0.8, 0, -0.1], 3));
  const bodyGeo = new THREE.ConeGeometry(0.09, 0.62, 5); bodyGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < 16; i++) {
    const g = new THREE.Group();
    const wL = new THREE.Mesh(wingGeo, gullMat), wR = new THREE.Mesh(wingGeo, gullMat);
    wR.scale.x = -1;
    g.add(wL, wR, new THREE.Mesh(bodyGeo, gullMat));
    scene.add(g);
    gulls.push({ mesh: g, wL, wR, angle: Math.random() * Math.PI * 2, radius: 25 + Math.random() * 90, alt: 18 + Math.random() * 30, speed: (0.1 + Math.random() * 0.14), flap: Math.random() * 10, ox: 0, oz: 0 });
  }
  const gc = { x: 0, z: 0, init: false };

  // Aracı alınan sürücü kaldırıma iner ve yürüyüp gider
  function spawnDriver(x, y, z, h) {
    const p = peds.find((q) => !q.active) || peds[MAX - 1];
    const n = world.findNearestRoad(x, z, 40, 4);
    if (!n) return;
    const s = n[4];
    p.seg = s; p.dir = 1;
    p.side = (x - s.ax) * s.dz - (z - s.az) * s.dx > 0 ? 1 : -1;
    if (!walkable(s, p.side)) p.side = -p.side;
    p.lat = 0.4; p.t = clamp((x - s.ax) * s.dx + (z - s.az) * s.dz, 0, s.len);
    p.x = x - Math.cos(h) * 1.7; p.z = z + Math.sin(h) * 1.7; p.y = y;
    p.active = true; p.pause = 1.2; p.flee = 0; p.bad = 0; p.heading = h;
  }

  return {
    peds, ferries, spawnDriver,
    update(dt, time, px, py, pz, density, nightGlow, player, cam) {
      kit.winMat.emissiveIntensity = 0.04 + nightGlow * 1.1;
      kit.wakeU.uT.value = time;
      kit.wakeU.uLight.value = nightGlow > 0.5 ? 0.12 : 1.6;
      people.begin();
      if (!ferryReady) buildFerries();
      for (const f of ferries) {
        const K = kit.kinds[f.kind], m = Math.min(f.path.L * 0.3, K.L / 2 + 4); // burun iskelenin önünde dursun
        if (f.wait > 0) { f.wait -= dt; f.cur *= 0.96; } else {
          const ends = Math.min(f.s - m, f.path.L - m - f.s);
          f.cur = f.v * Math.min(1, 0.14 + Math.max(0, ends) / 130);
          f.s += f.dir * f.cur * dt;
          if (f.s >= f.path.L - m) { f.s = f.path.L - m; f.dir = -1; f.wait = 18; } else if (f.s <= m) { f.s = m; f.dir = 1; f.wait = 18; }
        }
        const h = K.L * 0.32;
        f.path.at(f.s + h, FA); f.path.at(f.s - h, FB);
        f.path.at(f.s, A0);
        const near = Math.hypot(A0[0] - px, A0[2] - pz) < 3800;
        if (near && !f.mesh) { f.ship = kit.make(scene, f.kind); f.mesh = f.ship.g; f.h = Math.atan2((FA[0] - FB[0]) * f.dir, (FA[2] - FB[2]) * f.dir); }
        if (!f.mesh) continue;
        f.mesh.visible = near;
        if (!near) continue;
        const hd = Math.atan2((FA[0] - FB[0]) * f.dir, (FA[2] - FB[2]) * f.dir);
        if (f.kind !== 'feribot' || f.wait <= 0) f.h += clamp(angDiff(hd, f.h) * Math.min(1, dt * 0.5), -0.22 * dt, 0.22 * dt);
        const py0 = Math.sin(time * 1.1 + f.s * 0.02) * 0.1;
        f.mesh.position.set(A0[0], py0, A0[2]);
        f.mesh.rotation.set(Math.sin(time * 0.7 + f.s) * 0.003, f.h, Math.sin(time * 0.8 + f.s) * 0.008);
        f.ship.wake.visible = f.cur > 0.6;
        f.ship.wake.material.uniforms.uV.value = clamp(f.cur / 7, 0, 1);
        const dCam = Math.hypot(A0[0] - cam.x, A0[2] - cam.z);
        if (dCam < 140) { // güverte yolcuları
          const sn = Math.sin(f.h), cs = Math.cos(f.h);
          K.spots.forEach(([x, z, t], i) => people.put((i * 7 + f.path.L | 0) % 24, A0[0] + x * cs + z * sn, K.deckY + py0, A0[2] - x * sn + z * cs, f.h + (t ? (x > 0 ? 1.57 : x < 0 ? -1.57 : Math.PI) : 0), 1, dCam, t ? (i % 2 ? 'phone' : 'idle') : 'sit', time * 0.15 + i));
        }
      }

      // Martı sürüsü oyuncuyu yumuşak izler
      if (!gc.init) { gc.x = px; gc.z = pz; gc.init = true; }
      const k = Math.min(1, dt * 0.5);
      if (Math.hypot(gc.x - px, gc.z - pz) > 600) { gc.x = px; gc.z = pz; }
      gc.x += (px - gc.x) * k; gc.z += (pz - gc.z) * k;
      for (const b of gulls) {
        b.angle += b.speed * dt * (60 / b.radius + 0.5);
        b.flap += dt * 6.5;
        b.mesh.position.set(gc.x + Math.cos(b.angle) * b.radius, Math.max(0, py) + b.alt + Math.sin(time * 0.6 + b.angle * 2) * 3, gc.z + Math.sin(b.angle) * b.radius);
        b.mesh.rotation.set(0, -b.angle, -0.25);
        const fl = Math.sin(b.flap) * (Math.sin(b.flap * 0.13) > 0 ? 0.5 : 0.1) + 0.1;
        b.wL.rotation.z = fl; b.wR.rotation.z = -fl;
      }
      updatePeds(dt, px, pz, density, player, cam);
      updateSeats(dt, time, px, pz, density, cam);
      playerChar.draw(people);
      people.end();
    },
  };
}
const A0 = [0, 0, 0];
