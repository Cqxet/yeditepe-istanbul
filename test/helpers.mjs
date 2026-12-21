// Test yardımcıları: oyunun fizik katmanını (src/physics) tarayıcısız sürer.
import fs from 'node:fs';
import { createPlayerPhysics } from '../src/physics/playerPhysics.js';
import { CATALOG, typeOf } from '../src/vehicleCatalog.js';

const models = JSON.parse(fs.readFileSync(new URL('../public/models/index.json', import.meta.url)));
const hq = JSON.parse(fs.readFileSync(new URL('../public/models/hq/index.json', import.meta.url)));
/** vehicleModels.specOf ile aynı birleştirme (model ölçüleri + katalog). */
export function specOf(type) {
  const t = typeOf(type), c = CATALOG[t];
  const s = c.hq && hq[c.hq] ? hq[c.hq] : models[c.geo];
  return { ...s, ...c, type: t };
}
export const E46_SPEC = { physics: 'e46', type: 'e46', name: 'BMW E46 M3', wz: [1.42, -1.31], L: 4.49, W: 1.78, H: 1.37, R: 0.32 };

export const flat = (y = 0) => () => ({ y, road: true, walk: false, water: false });

/** Fizik kur, düz zemine koy. */
export function setup(spec, groundFn = flat(), at = { x: 0, y: 0, z: 0, heading: 0, speed: 0 }) {
  const ph = createPlayerPhysics();
  ph.setGroundFn(groundFn);
  ph.ensureVehicle(spec);
  ph.reset(at);
  return ph;
}
/** t saniye tuşlarla sür (adım adım). */
export function drive(ph, keys, t, until) {
  ph.setKeys(keys);
  const dt = 1 / 240, n = Math.round(t / dt);
  const pose = {};
  for (let i = 0; i < n; i++) {
    ph.advance(dt);
    if (ph.halted) throw new Error('fizik durdu: ' + ph.lastError?.message);
    if (until) { ph.getPose(pose); const r = until(pose, (i + 1) * dt); if (r) return { t: (i + 1) * dt, pose }; }
  }
  return { t, pose: ph.getPose(pose) };
}
export function accel(spec, target = 100) {
  const ph = setup(spec);
  drive(ph, {}, 1); // oturma
  return drive(ph, { up: true }, 60, (p) => p.speed * 3.6 >= target).t;
}
export function braking(spec, from = 100) {
  const ph = setup(spec, flat(), { x: 0, y: 0, z: 0, heading: 0, speed: from / 3.6 });
  drive(ph, {}, 0.3);
  const p0 = ph.getPose();
  const r = drive(ph, { down: true }, 20, (p) => p.speed < 0.3);
  return Math.hypot(r.pose.x - p0.x, r.pose.z - p0.z);
}
export function topSpeed(spec, t = 70) {
  const ph = setup(spec);
  return drive(ph, { up: true }, t).pose.speed * 3.6;
}
