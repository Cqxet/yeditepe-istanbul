// Oyundaki araç kataloğunu fizik motorunun (fizik-motoru) araç tanımlarına eşler.
// Tam veri yalnızca BMW E46 M3 için var (ölçülmüş/kalibre, vehicle-data). Diğer araçlar onun türetilmiş halidir:
// kütle, dingil mesafesi, iz genişliği, teker yarıçapı, güç, azami hız, tutuş ve çekiş düzeni oyunun kataloğundan gelir;
// süspansiyon frekansı, sönüm oranı, lastik eğrisinin biçimi, fren ve aktarma organı yapısı E46'dan oranlanır.
// Bu nedenle diğer araçların değerleri TAHMİNİDİR (estimated); E46 dışında ölçüm iddiası yoktur.
import { e46M3EuModel, E46_M3_EU_SPECS } from '@ccs/vehicle-data';
import { Vec3, Mat3, staticPreloads } from '@ccs/physics-core';

const G = 9.80665, RHO = 1.204, CRR = 0.012;
let base = null; // E46 modeli bir kez kurulur (motor hacimsel verim kalibrasyonu birkaç ms sürer)
export function baseModel() { return (base ||= e46M3EuModel()); }

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const cache = new Map();

/**
 * spec: oyunun araç tanımı (vehicleModels.specOf): kw, kg, vmax (km/sa), grip, rwd, ev, wz [ön, arka aks z, m], wx (yarım iz, m), R (teker yarıçapı, m), H, L, W.
 * spec.physics === 'e46' ise E46 verisi değiştirilmeden kullanılır (test ve referans araç).
 */
export function vehicleParamsFor(spec) {
  const key = spec.physics === 'e46' ? 'e46' : `${spec.type || spec.name}|${spec.kw}|${spec.kg}|${spec.vmax}|${spec.grip}|${spec.rwd ? 1 : 0}|${spec.wz}|${spec.wx}|${spec.R}|${spec.H}`;
  let p = cache.get(key);
  if (!p) cache.set(key, (p = spec.physics === 'e46' ? baseModel().params : derive(spec)));
  return p;
}

function derive(spec) {
  const B = baseModel().params;
  const m0 = B.massProperties.mass, L0 = B.corners[0].geometry.hubPosition.x, ht0 = B.corners[0].geometry.hubPosition.y;
  const R0f = B.tires[0].mf.UNLOADED_RADIUS, R0r = B.tires[2].mf.UNLOADED_RADIUS;
  const cog0 = B.massProperties.centerOfMass, ff0 = cog0.x / L0;
  const P0 = E46_M3_EU_SPECS.engine.maxPower.value; // W

  const m = clamp(spec.kg || 1400, 600, 30000);
  const L = clamp((spec.wz?.[0] ?? 1.4) - (spec.wz?.[1] ?? -1.38), 1.9, 8);
  const ht = clamp(spec.wx || 0.76, 0.6, 1.25);
  const R = clamp(spec.R || 0.31, 0.24, 0.6);
  const rwd = Boolean(spec.rwd);
  const ff = rwd ? (L > 4 ? 0.42 : 0.5) : 0.6; // önden çekişte motor öndedir
  const hcgK = clamp((spec.H || 1.45) / 1.372, 0.9, 2.3);
  const km = m / m0, kl = L / L0, kt = ht / ht0, kr = R / ((R0f + R0r) / 2);
  const P = clamp((spec.kw || 90) * 1000, 30e3, 900e3), kp = P / P0;
  const grip = clamp(spec.grip || 0.9, 0.5, 1.4);

  // atalet: E46'nın eşdeğer kutusu (Ixx = m(b²+c²)/12 …) boy, iz ve yükseklik oranlarıyla ölçeklenir (üçgen eşitsizliği hep sağlanır)
  const I0 = B.massProperties.inertia, ix = I0.get(0, 0), iy = I0.get(1, 1), iz = I0.get(2, 2);
  const a2 = 6 * (iy + iz - ix) / m0 * kl * kl, b2 = 6 * (ix + iz - iy) / m0 * kt * kt, c2 = 6 * (ix + iy - iz) / m0 * hcgK * hcgK;
  const massProperties = {
    mass: m,
    centerOfMass: new Vec3(ff * L, 0, cog0.z * hcgK),
    inertia: Mat3.diagonal(m * (b2 + c2) / 12, m * (a2 + c2) / 12, m * (a2 + b2) / 12),
  };
  const axleLoad = [m * G * ff, m * G * (1 - ff)], axleLoad0 = [m0 * G * ff0, m0 * G * (1 - ff0)];

  const raw = B.corners.map((c, i) => {
    const a = i < 2 ? 0 : 1, kload = axleLoad[a] / axleLoad0[a];
    const R0 = a === 0 ? R0f : R0r, defl = R0 - c.geometry.hubPosition.z; // statik lastik çökmesi aynı kalır (rijitlik yükle oranlanır)
    const unsprung = c.unsprungMass * kload;
    const ms0 = axleLoad0[a] / 2 / G - c.unsprungMass, ms = axleLoad[a] / 2 / G - unsprung, kms = ms / ms0;
    const d = c.damper;
    return {
      ...c,
      geometry: { ...c.geometry, hubPosition: new Vec3(a === 0 ? L : 0, (i % 2 === 0 ? 1 : -1) * ht, R - defl), rollCenterHeight: c.geometry.rollCenterHeight * hcgK },
      unsprungMass: unsprung,
      spinInertia: c.spinInertia * kload * kr * kr,
      spring: { ...c.spring, rate: c.spring.rate * kms, preload: 0 },
      damper: { ...d, bumpSlow: d.bumpSlow * kms, bumpFast: d.bumpFast * kms, reboundSlow: d.reboundSlow * kms, reboundFast: d.reboundFast * kms },
      bumpStop: { ...c.bumpStop, rate: c.bumpStop.rate * kms, progressiveRate: c.bumpStop.progressiveRate * kms },
      droopStop: { ...c.droopStop, rate: c.droopStop.rate * kms },
    };
  });
  const pre = staticPreloads(massProperties, raw);
  const corners = raw.map((c, i) => ({ ...c, spring: { ...c.spring, preload: pre[i] } }));

  const tire = (t, a) => {
    const kload = axleLoad[a] / axleLoad0[a];
    return {
      ...t,
      name: `${spec.name || spec.type || 'araç'} lastiği (E46'dan oranlı, tahmini)`,
      mf: { ...t.mf, UNLOADED_RADIUS: R, FNOMIN: axleLoad[a] / 2, PDX1: t.mf.PDX1 * grip, PDY1: t.mf.PDY1 * grip },
      verticalStiffness: t.verticalStiffness * kload,
      verticalDamping: t.verticalDamping * kload,
      longitudinalCarcassStiffness: t.longitudinalCarcassStiffness * kload,
      lateralCarcassStiffness: t.lateralCarcassStiffness * kload,
      longitudinalCarcassDamping: t.longitudinalCarcassDamping * kload,
      lateralCarcassDamping: t.lateralCarcassDamping * kload,
      thermal: { ...t.thermal, heatCapacity: t.thermal.heatCapacity * kload, convection: { ...t.thermal.convection, area: t.thermal.convection.area * kr * kr } },
    };
  };
  const tF = tire(B.tires[0], 0), tR = tire(B.tires[2], 1);

  const e = B.engine;
  const engine = {
    ...e,
    name: `${spec.name || spec.type || 'araç'} motoru (S54'ten ${(P / 1000).toFixed(0)} kW'a oranlı, tahmini)`,
    displacement: e.displacement * kp,
    inertia: e.inertia * kp,
    throttle: { ...e.throttle, maxArea: e.throttle.maxArea * kp, leakageArea: e.throttle.leakageArea * kp, idleBypassMaxArea: e.throttle.idleBypassMaxArea * kp },
    starter: { ...e.starter, torque: e.starter.torque * kp },
  };
  // son dişli: en yüksek viteste devir sınırının %97'sinde azami hız (+%3)
  const gb = B.drivetrain.gearbox, top = gb.ratios[gb.ratios.length - 1];
  const vTop = clamp(spec.vmax || 180, 60, 400) / 3.6;
  const finalDriveRatio = clamp((e.revLimit.speed * 0.97 * R) / (top * vTop * 1.03), 1.5, 30);
  const axle = { ...B.drivetrain.rearAxle, finalDriveRatio };
  const drivetrain = {
    ...B.drivetrain,
    layout: rwd ? 'RWD' : 'FWD',
    clutch: { ...B.drivetrain.clutch, maxTorque: B.drivetrain.clutch.maxTorque * kp * 1.2 },
    gearbox: { ...gb, inputInertia: gb.inputInertia * kp, outputInertia: gb.outputInertia * kp, dragTorque: gb.dragTorque * kp },
    ...(rwd ? { rearAxle: axle, frontAxle: undefined } : { frontAxle: { ...axle, differential: { type: 'open' } }, rearAxle: undefined }),
  };
  if (!drivetrain.frontAxle) delete drivetrain.frontAxle;
  if (!drivetrain.rearAxle) delete drivetrain.rearAxle;

  const br = B.brakes, kb = Math.sqrt(km);
  const bc = (c) => ({ ...c, pistonDiameter: c.pistonDiameter * kb, discMass: c.discMass * km, discCoolingArea: c.discCoolingArea * kb });
  const brakes = { ...br, front: bc(br.front), rear: bc(br.rear), handbrakeMaxTorque: br.handbrakeMaxTorque * km };

  // sürükleme alanı: tam güçte (tekerde ~%80) azami hızda denge
  const dragArea = clamp((0.8 * P - CRR * m * G * vTop) / (0.5 * RHO * vTop ** 3), 0.45, 10);
  const body = B.aero.elements[0];
  const aero = { elements: [{ ...body, position: new Vec3(body.position.x * kl, 0, body.position.z * hcgK), dragArea, downforceArea: 0 }] };

  return {
    ...B,
    name: `${spec.name || spec.type || 'araç'} (E46'dan türetilmiş, tahmini)`,
    massProperties,
    corners,
    tires: [tF, tF, tR, tR],
    antiRollBars: { front: B.antiRollBars.front * km * kt * kt, rear: B.antiRollBars.rear * km * kt * kt },
    engine,
    drivetrain,
    brakes,
    aero,
    speedLimiter: null,
  };
}
