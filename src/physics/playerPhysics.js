// Oyuncu aracının fiziği: fizik-motoru (kendi araç dinamiği motorumuz) 240 Hz sabit adımda, görüntü iki adım arasında ara değerlenir.
// Bu modül DOM ve Three.js kullanmaz (Node testlerinde de çalışır). Oyunla arayüzü:
//   zemin: sampleGround(x, z, yHint) → { y, road, walk, water } | null  (oyun koordinatı, y yukarı; köprü/tünel için yHint katmanı seçer)
//   poz:   getPose() → oyun koordinatında konum, yön, eğim, hız; setPlanar/getPlanar: çarpışma çözümü için düzlemsel durum
// Koordinatlar: fizik dünyası z yukarı (x_f = x_o, y_f = −z_o, z_f = y_o); oyunda yön h için ileri = (sin h, cos h), fizikte yaw = h − π/2.
import { World, Vehicle, Vec3, Quat, SURFACES, createGroundSample } from '@ccs/physics-core';
import { vehicleParamsFor } from './vehicleParams.js';
import { createAutoDriver } from './autoDriver.js';

export const PHYS_HZ = 240;
const HALF_PI = Math.PI / 2;
// yol dışı kentsel zemin (kaldırım taşı, toprak, çim karışık): tahmini
const URBAN = { name: 'kentsel zemin', frictionScale: 0.8, slipStiffnessScale: 0.8, rollingResistance: 0.012, loose: false };

class GameGround {
  constructor() {
    this.fn = null; this.refY = 0; this.wet = 0; this.cache = new Map(); this.misses = 0;
  }
  h(x, zf) { // fizik (x, y) → oyun zemini
    const k = Math.round(x * 50) * 1e7 + Math.round(zf * 50);
    let g = this.cache.get(k);
    if (g === undefined) { g = this.fn ? this.fn(x, -zf, this.refY + 0.6) : null; this.cache.set(k, g); }
    return g;
  }
  sample(x, y, out) {
    const g = this.h(x, y);
    if (!g) { this.misses++; out.height = this.refY - 50; out.normal.set(0, 0, 1); out.surface = URBAN; return out; }
    const d = 0.3, gx = this.h(x + d, y), gy = this.h(x, y + d);
    // komşu örnek başka katmana düştüyse (köprü kenarı, basamak) düz kabul et
    const sx = gx && Math.abs(gx.y - g.y) < 0.25 ? (gx.y - g.y) / d : 0, sy = gy && Math.abs(gy.y - g.y) < 0.25 ? (gy.y - g.y) / d : 0;
    out.height = g.y;
    out.normal.set(-sx, -sy, 1).normalize();
    out.surface = g.road || g.walk ? (this.wet > 0.35 ? SURFACES.wetAsphalt : SURFACES.dryAsphalt) : URBAN;
    return out;
  }
}

export function createPlayerPhysics() {
  const ground = new GameGround();
  let world = null, veh = null, driver = null, params = null, spec = null;
  const keys = { up: false, down: false, left: false, right: false, handbrake: false };
  const pos = new Vec3(), quat = new Quat(), tv = new Vec3(), tq = new Quat();
  const fixQ = new Quat(); fixQ.setFromAxisAngle(new Vec3(0, 1, 0), HALF_PI); // model yerel ekseni (ileri +z) → gövde (ileri +x)
  let stepUs = 0, steps = 0;

  function build(newSpec) {
    spec = newSpec;
    params = vehicleParamsFor(spec);
    world = new World({ invariantPolicy: 'halt', maxStepsPerFrame: 24 });
    veh = new Vehicle(params, ground);
    driver = createAutoDriver(params);
    world.addForceGenerator(() => {
      ground.cache.clear();
      ground.refY = refHeight();
      const vf = forwardSpeed();
      veh.controls = driver.update(keys, vf, veh.powertrain.drivetrain.engineSpeed, world.dt);
    });
    veh.attach(world);
  }
  // gövde referans orijininin (arka aks, zemin seviyesi) yüksekliği, oyun y
  function refHeight() {
    const b = veh.body;
    b.vectorToWorld(b.centerOfMass, tv);
    return b.position.z - tv.z;
  }
  function forwardSpeed() {
    const b = veh.body;
    b.vectorToBody(b.linearVelocity, tv);
    return tv.x;
  }
  function syncPrevious() { // ışınlanma / düzeltme sonrası ara değerleme eski konumdan sürüklenmesin
    const i = world.getBodies().indexOf(veh.body);
    if (i >= 0 && world.previous) veh.body.writeState(world.previous[i]);
  }

  const api = {
    get vehicle() { return veh; },
    get params() { return params; },
    get world() { return world; },
    get driver() { return driver; },
    get groundMisses() { return ground.misses; },
    setGroundFn(fn) { ground.fn = fn; },
    setWet(w) { ground.wet = w; },
    /** Araç türü değişince (spec farklı) yeni araç kurulur. */
    ensureVehicle(newSpec) { if (!veh || spec !== newSpec) { build(newSpec); return true; } return false; },
    /**
     * Aracı oyun konumuna koyar. y: zemin (oyun), heading: oyun yönü, speed: ileri hız (m/s).
     * x/z model orijini (iki aks arası, spec.wz'ye göre) değil, oyunun araç konumu; fizik referansı arka akstır.
     */
    reset({ x, y, z, heading, speed = 0 }) {
      ground.refY = y;
      ground.cache.clear();
      const fx = Math.sin(heading), fz = Math.cos(heading), back = -(spec.wz?.[1] ?? -1.38);
      const rx = x - fx * back, rz = z - fz * back; // arka aks
      veh.placeOnGround(rx, -rz, heading - HALF_PI);
      if (speed) {
        const b = veh.body;
        b.linearVelocity.set(fx * speed, -fz * speed, 0);
        const d = veh.powertrain.drivetrain, r = params.tires[2].mf.UNLOADED_RADIUS - 0.012;
        d.wheelSpeeds.fill(speed / r);
        d.setGear(speed > 0 ? Math.max(1, driver.state.gear) : -1);
        d.engineSpeed = Math.max(d.inputShaftSpeed, params.engine.idle.speed);
      } else veh.powertrain.drivetrain.engineSpeed = params.engine.idle.speed;
      driver.reset();
      if (speed < -0.5) { driver.state.reverse = true; driver.state.gear = -1; }
      veh.controls = { ...veh.controls, gear: driver.state.gear, ignition: true };
      world.halted = false; world.lastError = null;
      syncPrevious();
    },
    setKeys(k) { keys.up = !!k.up; keys.down = !!k.down; keys.left = !!k.left; keys.right = !!k.right; keys.handbrake = !!k.handbrake; },
    /** Kare süresi kadar ilerler (sabit adımlar). Döner: atılan adım sayısı. */
    advance(frameDt) {
      // rAF zaman damgası ilk karede performance.now()'dan önce olabilir: negatif/NaN süre fizik saatini durdurmasın (fizik-motoru 4fe1755'teki düzeltmenin aynısı)
      frameDt = frameDt > 0 ? frameDt : 0;
      const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
      const r = world.advance(frameDt);
      if (r.steps && typeof performance !== 'undefined') { stepUs = stepUs * 0.95 + ((performance.now() - t0) * 1000 / r.steps) * 0.05; }
      steps += r.steps;
      return r.steps;
    },
    get halted() { return world.halted; },
    get lastError() { return world.lastError; },
    get stepMicros() { return stepUs; },
    /** Ara değerlenmiş poz, oyun koordinatında (model orijini: iki aks arası, zemin). */
    getPose(out = {}) {
      world.interpolatedReferencePose(veh.body, world.clock.alpha, pos, quat);
      const back = -(spec.wz?.[1] ?? -1.38);
      tv.set(back, 0, 0); quat.rotateVector(tv, tv); // referans (arka aks) → model orijini
      const px = pos.x + tv.x, py = pos.y + tv.y, pz = pos.z + tv.z;
      out.x = px; out.y = pz; out.z = -py;
      // Three.js kuaterniyonu: eksen eşlemesi (x, z, −y) ∘ model düzeltmesi
      tq.set(quat.x, quat.z, -quat.y, quat.w);
      tq.multiply(fixQ);
      out.qx = tq.x; out.qy = tq.y; out.qz = tq.z; out.qw = tq.w;
      const att = veh.attitude(out.att || (out.att = { roll: 0, pitch: 0, yaw: 0 }));
      out.heading = att.yaw + HALF_PI; out.pitch = att.pitch; out.roll = att.roll;
      const b = veh.body;
      b.vectorToBody(b.linearVelocity, tv);
      out.speed = tv.x; out.lat = tv.y; // oyunun yanal ekseni (cos h, −sin h) gövdenin sol ekseniyle aynı
      out.vy = b.linearVelocity.z;
      out.yawRate = b.angularVelocity ? b.angularVelocity.z : 0;
      out.steer = (veh.corners[0].steer + veh.corners[1].steer) / 2;
      out.rpm = veh.powertrain.drivetrain.engineSpeed / params.engine.revLimit.speed;
      out.gear = veh.powertrain.drivetrain.gear;
      out.grounded = veh.corners.some((c) => c.inContact);
      out.slip = Math.max(...veh.corners.map((c) => Math.abs(c.alpha))); // kayma açısı (lastik sesi)
      out.wheelSlip = Math.max(...veh.corners.map((c) => Math.abs(c.kappa)));
      out.braking = veh.controls.brake > 0.05;
      return out;
    },
    /** Düzlemsel durum (oyun koordinatı): çarpışma çözümü için. x, z model orijini değil, kütle merkezi. */
    getPlanar() {
      const b = veh.body;
      return { x: b.position.x, z: -b.position.y, vx: b.linearVelocity.x, vz: -b.linearVelocity.y, w: b.angularVelocity ? b.angularVelocity.z : 0 };
    },
    /** Çarpışma sonrası: kütle merkezini (dx, dz) kaydırır, düzlemsel hızı ve sapma hızını yazar. Düşey hız ve yuvarlanma korunur. */
    setPlanar({ dx = 0, dz = 0, vx, vz, w }) {
      const b = veh.body;
      b.position.x += dx; b.position.y -= dz;
      if (vx !== undefined) { b.linearVelocity.x = vx; b.linearVelocity.y = -vz; }
      if (w !== undefined && b.angularVelocity) { const om = b.angularVelocity; b.setAngularVelocity(new Vec3(om.x, om.y, w)); }
      b.updateDerived();
      // tekerlek dönüşünü yeni ileri hıza yaklaştır (duvardan sekince tekerlek dönmeye devam etmesin)
      if (vx !== undefined) {
        b.vectorToBody(b.linearVelocity, tv);
        const d = veh.powertrain.drivetrain;
        for (let i = 0; i < 4; i++) { const r = params.tires[i].mf.UNLOADED_RADIUS - 0.012, target = tv.x / r; if (Math.abs(d.wheelSpeeds[i] - target) > Math.abs(target) * 0.5 + 2) d.wheelSpeeds[i] = target; }
      }
      if (dx || dz) syncPrevious();
    },
  };
  return api;
}
