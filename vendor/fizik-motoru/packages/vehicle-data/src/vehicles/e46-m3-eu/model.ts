/**
 * BMW E46 M3 Coupé (AB, 6 vites manuel) — fizik modeli.
 *
 * Ölçülmüş değerler specs.ts'den (BMW AG veri sayfası ve BMW kaynakları),
 * yayımlanmayanlar estimates.ts'den (hepsi tahmini, notlu) gelir. Tam gaz
 * hacimsel verim eğrisi, BMW'nin iki tepe noktasına (365 N·m @ 4900,
 * 252 kW @ 7900) ve tahmini ara noktalara KALİBRE edilir.
 *
 * Referans çerçevesi (ISO 8855): orijin arka aks merkezinin altında, zeminde;
 * x ileri, y sola, z yukarı. Ön aks x = dingil mesafesi.
 *
 * Kütle: DIN sürüşe hazır ağırlık (depo dolu, sürücüsüz). Sürücü bir kütle
 * elemanı olarak ayrıca eklenebilir.
 */
import {
  COMPOUNDS,
  ISA_SEA_LEVEL,
  Mat3,
  Table1D,
  Vec3,
  addParallelAxisTerm,
  calibrateVolumetricEfficiency,
  staticPreloads,
  thinRingYInertia,
  type BrakeCornerParams,
  type CornerParams,
  type EngineParams,
  type MagicFormulaCoefficients,
  type MassElement,
  type TireParams,
  type VehicleParams,
} from '@ccs/physics-core';
import type { Adjustability } from '../../schemas/adjustability.ts';
import { E46_M3_EU_ESTIMATES as E } from './estimates.ts';
import { E46_M3_EU_SPECS as S } from './specs.ts';

const G = 9.80665;
const RPM = (2 * Math.PI) / 60;

/** Aşama 3 sentetik sokak lastiği MF seti (tahmini başlangıç, R7). */
const BASE_MF: MagicFormulaCoefficients = {
  FNOMIN: 4000, UNLOADED_RADIUS: 0.316, NOMPRES: 220e3,
  PCX1: 1.6, PDX1: 1.15, PDX2: -0.08, PEX1: 0.3, PEX2: 0.1, PKX1: 22, PKX2: 0, PKX3: 0.2,
  PPX1: -0.2, PPX3: -0.1,
  PCY1: 1.35, PDY1: 1.05, PDY2: -0.1, PDY3: 1.0, PEY1: -0.4, PEY2: -0.2, PEY3: 0.1,
  PKY1: 18, PKY2: 1.8, PKY4: 2, PKY6: 0.9, PVY3: 0.05,
  PPY1: -0.3, PPY3: -0.1,
  QBZ1: 10, QCZ1: 1.2, QDZ1: 0.09, QDZ8: 0.1, QEZ1: -1.5, QBZ10: 0.5,
  RBX1: 12, RBX2: 10, RCX1: 1.0, RBY1: 10, RBY2: 8, RCY1: 1.0,
};

export const E46_M3_SLOTS = [
  'suspension-front', 'suspension-rear', 'springs-front', 'springs-rear', 'top-mounts-front',
  'anti-roll-bar-front', 'anti-roll-bar-rear', 'wheels-front', 'wheels-rear', 'tires-front', 'tires-rear',
  'differential', 'final-drive',
  'roll-cage', 'seat-driver', 'seat-passenger', 'rear-wing', 'front-splitter', 'driver',
] as const;

export interface E46M3Model {
  readonly id: string;
  readonly params: VehicleParams;
  /** Toplamı params.massProperties ile birebir aynı kütle elemanları (tekerlekler `wheel-FL` …). */
  readonly massElements: readonly MassElement[];
  readonly slots: readonly string[];
  /** Seri araçta yapılabilen ayarlar (lastik basıncı, hizalama). */
  readonly adjustability: Adjustability;
  /** Kalibrasyon: hedef tork noktalarında bağıl hata. */
  readonly torqueCalibrationErrors: readonly number[];
}

function tire(name: string, radius: number, fnom: number, gripScale: number, lon: number, lat: number): TireParams {
  const g = E.generic.tire.value;
  return {
    name,
    mf: {
      ...BASE_MF, UNLOADED_RADIUS: radius, FNOMIN: fnom, NOMPRES: E.tires.pressure.value,
      PDX1: BASE_MF.PDX1 * gripScale * lon, PDY1: BASE_MF.PDY1 * gripScale * lat, PKY1: BASE_MF.PKY1 * gripScale,
    },
    verticalStiffness: E.tires.verticalStiffness.value,
    verticalStiffnessPressureFactor: g.verticalStiffnessPressureFactor,
    verticalDamping: g.verticalDamping,
    longitudinalCarcassStiffness: g.longitudinalCarcassStiffness,
    lateralCarcassStiffness: g.lateralCarcassStiffness,
    carcassPressureFactor: g.carcassPressureFactor,
    longitudinalCarcassDamping: g.longitudinalCarcassDamping,
    lateralCarcassDamping: g.lateralCarcassDamping,
    carcassDampingFadeSpeed: g.carcassDampingFadeSpeed,
    rollingResistance: { QSY1: g.QSY1, QSY3: g.QSY3, referenceSpeed: g.rollingResistanceReferenceSpeed },
    thermal: {
      heatCapacity: g.heatCapacity, slipHeatFraction: g.slipHeatFraction, rollingHeatFraction: g.rollingHeatFraction,
      convection: { h0: g.convectionH0, h1: g.convectionH1, area: g.convectionArea }, roadConductance: g.roadConductance,
      layered: E.generic.tireLayeredThermal.value,
    },
  };
}

function engine(shape: readonly (readonly [number, number])[]): { params: EngineParams; errors: readonly number[] } {
  const g = E.generic.engine.value;
  const e = S.engine;
  const base: EngineParams = {
    name: 'BMW S54B32 (AB, 252 kW)',
    displacement: e.displacement.value,
    cylinders: 6,
    stroke: e.stroke.value,
    compressionRatio: e.compressionRatio.value,
    inertia: E.engine.flywheelAndCrankInertia.value,
    volumetricEfficiency: new Table1D([1000 * RPM], [0.9]),
    combustionEfficiencyFactor: E.engine.combustionEfficiencyFactor.value,
    cycleGamma: g.cycleGamma,
    frictionMep: E.engine.frictionMep.value,
    exhaustBackpressureCoefficient: g.exhaustBackpressureCoefficient,
    throttle: { maxArea: E.engine.throttleTotalArea.value, dischargeCoefficient: g.throttleDischargeCoefficient, leakageArea: g.throttleLeakageArea, idleBypassMaxArea: g.idleBypassMaxArea },
    fuel: { lowerHeatingValue: g.fuelLowerHeatingValue, stoichiometricAfr: g.stoichiometricAfr },
    mixture: { partLoadLambda: g.partLoadLambda, fullLoadLambda: g.fullLoadLambda, enrichmentStart: g.enrichmentStart },
    idle: { speed: E.engine.idleSpeed.value, kp: g.idleKp, ki: g.idleKi },
    revLimit: { speed: e.maxSpeed.value, hysteresis: g.revLimitHysteresisRpm * RPM },
    overrunFuelCut: { above: g.overrunCutAboveRpm * RPM, resumeBelow: g.overrunResumeBelowRpm * RPM },
    minCombustionSpeed: g.minCombustionRpm * RPM,
    starter: { torque: g.starterTorque, cutoutSpeed: g.starterCutoutRpm * RPM },
  };
  // Hedef tam gaz eğrisi: BMW'nin iki noktası (ölçülmüş) + tahmini şekil.
  const measured: Array<readonly [number, number]> = [
    [e.maxTorqueSpeed.value / RPM, e.maxTorque.value],
    [e.maxPowerSpeed.value / RPM, e.maxPower.value / e.maxPowerSpeed.value],
  ];
  const points = [...shape, ...measured]
    .map(([n, t]) => ({ omega: n * RPM, torque: t }))
    .sort((a, b) => a.omega - b.omega);
  const cal = calibrateVolumetricEfficiency(base, points, ISA_SEA_LEVEL);
  return { params: { ...base, volumetricEfficiency: cal.volumetricEfficiency }, errors: cal.relativeErrors };
}

function brakeCorner(front: boolean): BrakeCornerParams {
  const g = E.generic.brakes.value;
  const b = E.brakes;
  return {
    pistonDiameter: front ? b.pistonDiameterFront.value : b.pistonDiameterRear.value,
    pistonsPerSide: 1,
    discOuterDiameter: front ? S.brakes.discDiameterFront.value : S.brakes.discDiameterRear.value,
    padHeight: front ? b.padHeightFront.value : b.padHeightRear.value,
    padFriction: new Table1D([...g.padFrictionTemperatures], [...g.padFrictionValues]),
    discMass: front ? b.discMassFront.value : b.discMassRear.value,
    discSpecificHeat: g.discSpecificHeat,
    discCoolingArea: front ? g.discCoolingAreaFront : g.discCoolingAreaRear,
    convection: { h0: g.convectionH0, h1: front ? g.convectionH1Front : g.convectionH1Rear },
    emissivity: g.emissivity,
    padThickness: front ? g.padThicknessFront : g.padThicknessRear,
    padWearRate: g.padWearRate,
  };
}

/** Bütün kütle elemanlarının toplamı `total` olacak biçimde gövde elemanını türetir. */
function deriveBody(total: { mass: number; centerOfMass: Vec3; inertia: Mat3 }, others: readonly MassElement[]): MassElement {
  const mb = total.mass - others.reduce((s, p) => s + p.mass, 0);
  const cb = total.centerOfMass.clone().scale(total.mass);
  for (const p of others) cb.addScaled(p.centerOfMass, -p.mass);
  cb.scale(1 / mb);
  const Ib = total.inertia.clone();
  const d = new Vec3();
  for (const p of others) { Ib.addScaled(p.inertia, -1); addParallelAxisTerm(Ib, -p.mass, d.subVectors(p.centerOfMass, total.centerOfMass)); }
  addParallelAxisTerm(Ib, -mb, d.subVectors(cb, total.centerOfMass));
  return { name: 'body', mass: mb, centerOfMass: cb, inertia: Ib };
}

/**
 * Kalibrasyon araçları için geçici değerler (Aşama 6). Verilmeyen her
 * değer estimates.ts'den gelir; yayımlanmış model her zaman varsayılanlarla
 * kurulur.
 */
export interface E46M3ModelOverrides {
  readonly longitudinalGripScale?: number;
  readonly lateralGripScale?: number;
  readonly torqueCurveShape?: readonly (readonly [number, number])[];
}

export function e46M3EuModel(overrides: E46M3ModelOverrides = {}): E46M3Model {
  const L = S.dimensions.wheelbase.value;
  const m = S.masses.unladenDIN.value;
  const ff = S.masses.frontFraction.value;
  const M = E.mass, Su = E.suspension, gs = E.generic.suspension.value;
  const massProperties = {
    mass: m,
    centerOfMass: new Vec3(ff * L, 0, M.centerOfMassHeight.value),
    inertia: Mat3.diagonal(m * M.rollGyrationRadiusSq.value, m * M.pitchGyrationRadiusSq.value, m * M.yawGyrationRadiusSq.value),
  };

  const Cz = E.tires.verticalStiffness.value;
  const R0 = [E.tires.unloadedRadiusFront.value, E.tires.unloadedRadiusRear.value];
  const axleLoad = [m * G * ff, m * G * (1 - ff)];
  const hubZ = [R0[0]! - axleLoad[0]! / 2 / Cz, R0[1]! - axleLoad[1]! / 2 / Cz];
  const halfTrack = [S.dimensions.trackFront.value / 2, S.dimensions.trackRear.value / 2];
  const wheelMass = [M.wheelAssemblyFront.value, M.wheelAssemblyRear.value];
  const rimWidth = [S.wheels.rimWidthFront.value, S.wheels.rimWidthRear.value];
  const hub = (i: number): Vec3 => {
    const a = i < 2 ? 0 : 1;
    return new Vec3(a === 0 ? L : 0, (i % 2 === 0 ? 1 : -1) * halfTrack[a]!, hubZ[a]!);
  };
  const wheels: MassElement[] = [0, 1, 2, 3].map((i) => {
    const a = i < 2 ? 0 : 1;
    return { name: `wheel-${['FL', 'FR', 'RL', 'RR'][i]}`, mass: wheelMass[a]!, centerOfMass: hub(i), inertia: thinRingYInertia(wheelMass[a]!, M.wheelGyrationRadiusRatio.value * R0[a]!, rimWidth[a]!) };
  });
  const [sx, sy, sz] = M.frontSeatPosition.value;
  const [six, siy, siz] = M.frontSeatInertia.value;
  const seats: MassElement[] = [1, -1].map((side) => ({
    name: side > 0 ? 'seat-driver' : 'seat-passenger', mass: M.frontSeat.value,
    centerOfMass: new Vec3(sx, side * sy, sz), inertia: Mat3.diagonal(six, siy, siz),
  }));
  const massElements = [...wheels, ...seats, deriveBody(massProperties, [...wheels, ...seats])];

  const corner = (i: number): Omit<CornerParams, 'spring'> & { spring: { rate: number; motionRatio: number; preload: number } } => {
    const front = i < 2;
    const a = front ? 0 : 1;
    const unsprung = front ? M.unsprungFront.value : M.unsprungRear.value;
    const ms = axleLoad[a]! / 2 / G - unsprung;
    const f = front ? Su.rideFrequencyFront.value : Su.rideFrequencyRear.value;
    const mr = front ? Su.motionRatioFront.value : Su.motionRatioRear.value;
    const kt = (2 * Math.PI * f) ** 2 * ms;
    const cCrit = 2 * Math.sqrt(kt * ms) / mr ** 2; // amortisör milinde
    const bumpSlow = Su.dampingRatioBump.value * cCrit, reboundSlow = Su.dampingRatioRebound.value * cCrit;
    return {
      name: ['FL', 'FR', 'RL', 'RR'][i]!,
      geometry: {
        hubPosition: hub(i),
        rollCenterHeight: front ? Su.rollCenterHeightFront.value : Su.rollCenterHeightRear.value,
        antiPitchAngle: front ? Su.antiPitchFront.value : Su.antiPitchRear.value,
        staticCamber: front ? Su.staticCamberFront.value : Su.staticCamberRear.value,
        camberGain: front ? Su.camberGainFront.value : Su.camberGainRear.value,
        staticToe: front ? 0 : Su.staticToeRear.value,
        bumpSteer: 0,
        caster: front ? Su.caster.value : 0,
        kingpinInclination: front ? Su.kingpinInclination.value : 0,
      },
      unsprungMass: unsprung,
      spinInertia: front ? M.spinInertiaFront.value : M.spinInertiaRear.value,
      spring: { rate: kt / mr ** 2, motionRatio: mr, preload: 0 },
      damper: {
        bumpSlow, bumpFast: bumpSlow * gs.damperFastToSlowRatio, reboundSlow, reboundFast: reboundSlow * gs.damperFastToSlowRatio,
        kneeSpeed: gs.damperKneeSpeed, motionRatio: mr,
      },
      bumpStop: { gap: Su.bumpStopGap.value, rate: gs.bumpStopRate, progressiveRate: gs.bumpStopProgressiveRate },
      droopStop: { travel: Su.droopTravel.value, rate: gs.droopStopRate },
      steered: front,
    };
  };
  const raw = [corner(0), corner(1), corner(2), corner(3)] as const;
  const pre = staticPreloads(massProperties, raw);
  const corners = raw.map((c, i) => ({ ...c, spring: { ...c.spring, preload: pre[i]! } })) as unknown as VehicleParams['corners'];

  const lon = overrides.longitudinalGripScale ?? E.tires.longitudinalGripScale.value;
  const lat = overrides.lateralGripScale ?? E.tires.lateralGripScale.value;
  const tf = tire('E46-ön-225/45ZR18 (kalibre MF)', R0[0]!, axleLoad[0]! / 2, 1.0, lon, lat);
  const tr = tire('E46-arka-255/40ZR18 (kalibre MF)', R0[1]!, axleLoad[1]! / 2, 1.05, lon, lat);
  const eng = engine(overrides.torqueCurveShape ?? E.engine.torqueCurveShape.value);
  const gd = E.generic.drivetrain.value;
  const D = E.drivetrain;
  const lock = D.differentialLocking.value;
  const gb = E.generic.brakes.value;
  const p = E.tires.pressure.value;
  const params: VehicleParams = {
    name: 'BMW E46 M3 Coupé (AB, manuel)',
    massProperties,
    corners,
    tires: [tf, tf, tr, tr],
    compounds: [COMPOUNDS.street, COMPOUNDS.street, COMPOUNDS.street, COMPOUNDS.street],
    tirePressures: [p, p, p, p],
    antiRollBars: { front: Su.antiRollBarFront.value, rear: Su.antiRollBarRear.value },
    steering: { ratio: S.steering.overallRatio.value, ackermann: Su.steeringAckermann.value, maxSteeringWheelAngle: Su.maxSteeringWheelAngle.value },
    engine: eng.params,
    drivetrain: {
      layout: 'RWD',
      clutch: { maxTorque: D.clutchMaxTorque.value, engagedBelow: gd.clutchEngagedBelow, disengagedAbove: gd.clutchDisengagedAbove },
      gearbox: {
        ratios: [...S.drivetrain.gearRatios.value],
        reverseRatio: -S.drivetrain.reverseRatio.value,
        efficiency: D.gearboxEfficiency.value,
        inputInertia: gd.gearboxInputInertia, outputInertia: gd.gearboxOutputInertia,
        dragTorque: gd.gearboxDragTorque, viscousDrag: gd.gearboxViscousDrag,
      },
      rearAxle: {
        finalDriveRatio: S.drivetrain.finalDriveRatio.value,
        finalDriveEfficiency: D.finalDriveEfficiency.value,
        carrierInertia: gd.carrierInertia,
        differential: { type: 'clutch-lsd', preloadTorque: gd.lsdPreloadTorque, accelLocking: lock, coastLocking: lock * gd.lsdCoastFraction },
      },
    },
    engineAxis: new Vec3(1, 0, 0),
    brakes: {
      maxPedalForce: gb.maxPedalForce,
      pedalRatio: gb.pedalRatio,
      booster: { gain: gb.boosterGain, maxOutputForce: gb.boosterMaxOutputForce },
      masterCylinder: { kind: 'tandem', diameter: E.brakes.masterCylinderDiameter.value },
      proportioningValve: { kneePressure: gb.proportioningKneePressure, slope: gb.proportioningSlope },
      lineTimeConstant: gb.lineTimeConstant,
      front: brakeCorner(true),
      rear: brakeCorner(false),
      handbrakeMaxTorque: gb.handbrakeMaxTorque,
    },
    aero: {
      elements: [
        { name: 'gövde', position: new Vec3(...E.aero.dragCenter.value), dragArea: S.aero.dragArea.value, downforceArea: 0, sideForceSlopeArea: E.aero.sideForceSlopeArea.value, groundEffect: null },
        { name: 'ön kaldırma', position: new Vec3(L, 0, E.aero.liftHeight.value), dragArea: 0, downforceArea: E.aero.liftAreaFront.value, sideForceSlopeArea: 0, groundEffect: null },
        { name: 'arka kaldırma', position: new Vec3(0, 0, E.aero.liftHeight.value), dragArea: 0, downforceArea: E.aero.liftAreaRear.value, sideForceSlopeArea: 0, groundEffect: null },
      ],
    },
    abs: { ...E.generic.abs.value },
    tcs: { ...E.generic.tcs.value },
    esc: { ...E.generic.esc.value },
    engineThermal: E.generic.engineThermal.value,
    speedLimiter: { ...E.generic.speedLimiter.value, maxSpeed: S.performance.topSpeedLimited.value },
  };
  return { id: 'bmw-e46-m3-coupe-eu-manual', params, massElements, slots: [...E46_M3_SLOTS], adjustability: e46Adjustability(), torqueCalibrationErrors: eng.errors };
}

function e46Adjustability(): Adjustability {
  const A = E.adjustability;
  const range = (min: typeof A.toeFrontMin, max: typeof A.toeFrontMin, step: typeof A.toeFrontMin) => ({ min, max, step });
  return {
    tirePressure: range(A.tirePressureMin, A.tirePressureMax, A.tirePressureStep),
    front: { toe: range(A.toeFrontMin, A.toeFrontMax, A.alignmentStep) },
    rear: { toe: range(A.toeRearMin, A.toeRearMax, A.alignmentStep), camber: range(A.camberRearMin, A.camberRearMax, A.alignmentStep) },
  };
}
