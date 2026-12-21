/**
 * Araç: gövde + dört süspansiyon köşesi + lastikler + güç aktarımı.
 *
 * GENELLEŞTİRİLMİŞ KOORDİNATLAR (adım başına bir hız düzeyi çözümü):
 *   u = [ v_G (3), ω (3), q̇₁…q̇₄ (4), aktarma organı (5 veya 6) ]
 *   v_G: asılı kütle merkezinin dünya hızı, ω: gövde açısal hızı (dünya),
 *   q̇ᵢ: tekerlek sıkışma hızı, aktarma: motor, (boşta giriş mili), 4 tekerlek
 *   dönüşü — hepsi gövdeye göre.
 *
 * KÜTLE MATRİSİ (Lagrange, kesin bağlaşım):
 *   M = diag(m_s·E, I_s) + Σ m_u·J_hᵀJ_h + Σ J_k·j_k j_kᵀ
 *   J_h = [E, −[r_h]×, s·e_q]: tekerlek göbeğinin hızı v_G + ω×r_h + q̇·s
 *   j_k = [0, eksen_k, satır_k]: dönen parçanın mutlak açısal hızı
 * Böylece: askısız kütleler gövdeyle birlikte öteleme/dönmede doğru ataletle
 * yer alır, sıkışma yönünde bağımsız hareket eder (tekerlek zıplaması);
 * motor ve tekerlek ivmelenmesinin gövdeye tepki torkları kendiliğinden çıkar.
 *
 * KUVVETLER:
 *   açık (adım başı durumla): yerçekimi, yay/tampon, viraj demiri, lastik
 *     dikey kuvveti (yay-sönüm), geri döndürme momenti, jiroskopik ve
 *     merkezcil/Coriolis terimleri, motor torku;
 *   örtük (sürtünme çözücüsünde): lastik boylamasına ve yanal kuvvetleri
 *     (yumuşak doğrusallaştırılmış eleman, bkz. tires/tire.ts), amortisörler,
 *     yuvarlanma direnci, debriyaj/diferansiyel/kayıplar.
 * Çözülen gövde hızları, World'ün entegratörüne eşdeğer kuvvet ve moment
 * olarak verilir (konum ve yönelim World'de midpoint ile ilerler).
 *
 * BİLİNEN YAKLAŞIMLAR: süspansiyon tek doğrultulu (ani merkez sabit);
 * temas noktasının altındaki zemin yerel düzlem; direksiyon konum
 * kontrollü (dönme ekseni ofseti — mekanik iz, scrub — kuvvet hesabında yok).
 */
import { Mat3 } from '../math/mat3.ts';
import { Vec3 } from '../math/vec3.ts';
import { RigidBody } from '../rigid-body/rigid-body.ts';
import { addParallelAxisTerm, validateInertiaTensor, type MassProperties } from '../rigid-body/mass-properties.ts';
import type { World } from '../simulation/world.ts';
import { FrictionSolver, type FrictionElement, type SolverResult } from '../drivetrain/friction-solver.ts';
import { Powertrain, type DriverControls } from '../drivetrain/powertrain.ts';
import type { DrivetrainParams } from '../drivetrain/drivetrain.ts';
import type { EngineParams } from '../engine/engine-model.ts';
import type { AmbientConditions } from '../engine/air.ts';
import { ISA_SEA_LEVEL, airDensity } from '../engine/air.ts';
import { BrakeSystem, type BrakeSystemParams } from '../brakes/brakes.ts';
import { Abs, type AbsParams } from '../control/abs.ts';
import { Tcs, type TcsParams } from '../control/tcs.ts';
import { Esc, type EscParams } from '../control/esc.ts';
import { SpeedLimiter, type SpeedLimiterParams } from '../control/speed-limiter.ts';
import { EngineThermal, type EngineThermalParams } from '../engine/engine-thermal.ts';
import { NO_WIND, elementForce, validateAero, windAt, type AeroParams, type Wind } from '../aerodynamics/aero.ts';
import { gripFactor, layeredTirePressure, layeredTireStep, tireTemperatureStep } from '../tires/tire-thermal.ts';
import { createGroundSample, type Ground, type GroundSample } from '../collision/ground.ts';
import { TireState, effectiveRollingRadius, verticalStiffness, type TireParams } from '../tires/tire.ts';
import { combineScaling, validateCompound, type CompoundParams } from '../tires/compounds.ts';
import { unitScaling } from '../tires/magic-formula.ts';
import { SURFACES } from '../tires/surface.ts';
import { damperForce, kingpinAxis, springForce, travelAxis, validateCorner, type CornerParams } from '../suspension/suspension.ts';
import { roadWheelAngles, validateSteering, type SteeringParams } from '../suspension/steering.ts';

type Four<T> = readonly [T, T, T, T];

export interface VehicleParams {
  readonly name: string;
  /** Aracın TOPLAM kütle özellikleri (tekerlekler dahil), referans çerçevesinde. */
  readonly massProperties: MassProperties;
  /** [FL, FR, RL, RR] */
  readonly corners: Four<CornerParams>;
  readonly tires: Four<TireParams>;
  readonly compounds: Four<CompoundParams>;
  /** Lastik basınçları (sıcak/çalışma), Pa. */
  readonly tirePressures: Four<number>;
  /** Viraj demiri rijitliği, tekerlekte (N/m sol-sağ sıkışma farkı başına). */
  readonly antiRollBars: { readonly front: number; readonly rear: number };
  readonly steering: SteeringParams;
  readonly engine: EngineParams;
  readonly drivetrain: Omit<DrivetrainParams, 'engineInertia' | 'wheelInertia'>;
  /** Motor krank ekseni (gövde), dönüş yönü dahil. Boyuna motor: (±1, 0, 0). */
  readonly engineAxis: Readonly<Vec3>;
  readonly brakes: BrakeSystemParams;
  readonly aero: AeroParams;
  /** ABS ve TCS denetleyicileri; null: araçta yok. */
  readonly abs: AbsParams | null;
  readonly tcs: TcsParams | null;
  /** ESC (Aşama 9); verilmezse veya null: araçta yok. */
  readonly esc?: EscParams | null;
  /** Elektronik hız sınırlayıcı (Aşama 9); verilmezse veya null: yok. */
  readonly speedLimiter?: SpeedLimiterParams | null;
  /** Motor soğutma ve yağ ısısı, mekanik hasar (Aşama 9); verilmezse veya null: modellenmez. */
  readonly engineThermal?: EngineThermalParams | null;
}

export interface VehicleControls extends DriverControls {
  /** Direksiyon simidi açısı, rad (pozitif sola). */
  readonly steering: number;
  /** Fren pedalı 0..1. */
  readonly brake: number;
  /** El freni 0..1 (arka tekerlekler). */
  readonly handbrake: number;
}

/** Aracın toplam aerodinamik yükü (gövde çerçevesi) ve aks bastırma payları, N. */
export interface AeroState {
  drag: number;
  side: number;
  /** Toplam bastırma (pozitif aşağı). */
  downforce: number;
  /** Bastırmanın ön ve arka akslara eşdeğer dağılımı (moment dengesiyle). */
  downforceFront: number;
  downforceRear: number;
  airDensity: number;
  /** Havaya göre hız, m/s. */
  airspeed: number;
}

export interface CornerState {
  /** Sıkışma, m (pozitif: sıkışma). */
  q: number;
  qDot: number;
  inContact: boolean;
  /** Lastik kuvvetleri (lastik çerçevesi), N; dikey yük Fz. */
  Fz: number;
  Fx: number;
  Fy: number;
  Mz: number;
  /** Deformasyon kayması ve kayma açısı (geçici). */
  kappa: number;
  alpha: number;
  /** Lastik eğim açısı (zemine göre), rad. */
  gamma: number;
  /** Yönlendirme açısı, rad. */
  steer: number;
  /** Lastik dikey çökmesi, m. */
  deflection: number;
  /** Tekerlek merkezinin ileri hızı (lastik x), m/s. */
  vx: number;
  readonly contactPoint: Vec3;
  readonly hubPosition: Vec3;
  readonly axle: Vec3;
  surface: string;
  /** Ham MF yanal kuvvet ve yüklerin telemetrisi için ek: yuvarlanma direnci torku. */
  rollingResistanceTorque: number;
  /** Son adımın fren torku, N·m (kayan tekerlekte kapasite, kilitli tekerlekte tutulan tork). */
  brakeTorque: number;
  /** Etkin yuvarlanma yarıçapı, m. */
  effectiveRadius: number;
  /** Lastik sıcaklığı, K: tek düğümlü modelde toplu, üç düğümlüde sırt yüzeyi (tutuş penceresi bununla). */
  tireTemperature: number;
  /** Üç düğümlü modelde karkas ve iç hava sıcaklıkları, K (tek düğümlüde tireTemperature ile aynı). */
  tireCarcassTemperature: number;
  tireGasTemperature: number;
  /** Etkin şişirme basıncı, Pa (üç düğümlüde iç hava sıcaklığıyla değişir). */
  tirePressure: number;
  /** Temas yüzeyindeki kayma sürtünmesi gücü, W. */
  slipPower: number;
  /** Sıcaklık penceresinden gelen tutuş çarpanı. */
  gripFactor: number;
}

function createCornerState(): CornerState {
  return {
    q: 0, qDot: 0, inContact: false, Fz: 0, Fx: 0, Fy: 0, Mz: 0, kappa: 0, alpha: 0, gamma: 0, steer: 0, deflection: 0, vx: 0,
    contactPoint: new Vec3(), hubPosition: new Vec3(), axle: new Vec3(), surface: '', rollingResistanceTorque: 0,
    brakeTorque: 0, effectiveRadius: 0, tireTemperature: 0, tireCarcassTemperature: 0, tireGasTemperature: 0, tirePressure: 0,
    slipPower: 0, gripFactor: 1,
  };
}

const BODY = 10; // aktarma organı bloğunun başlangıcı
const MAX_N = 16;

/** Gövde dışı kütleleri ve rotorları toplam kütle özelliklerinden çıkarır. */
export function sprungMassProperties(p: VehicleParams): MassProperties {
  const total = p.massProperties;
  let mu = 0;
  const c = total.centerOfMass.clone().scale(total.mass);
  for (const k of p.corners) {
    mu += k.unsprungMass;
    c.addScaled(k.geometry.hubPosition, -k.unsprungMass);
  }
  const ms = total.mass - mu;
  if (!(ms > 0)) throw new Error('Asılı kütle pozitif değil: askısız kütleler toplamdan büyük');
  c.scale(1 / ms);
  // I_s(c_s) = I(c) − Σ m_u·P(h − c) − m_s·P(c_s − c)   (P: paralel eksen terimi)
  const I = total.inertia.clone();
  const d = new Vec3();
  for (const k of p.corners) addParallelAxisTerm(I, -k.unsprungMass, d.subVectors(k.geometry.hubPosition, total.centerOfMass));
  addParallelAxisTerm(I, -ms, d.subVectors(c, total.centerOfMass));
  // Rotorlar kendi eksenleri etrafındaki ataletleriyle ayrıca sayılır.
  const ax = p.engineAxis;
  const Je = p.engine.inertia + p.drivetrain.gearbox.inputInertia + p.drivetrain.gearbox.outputInertia;
  subtractAxial(I, Je, ax.x, ax.y, ax.z);
  let Jy = 0;
  for (const k of p.corners) Jy += k.spinInertia;
  if (p.drivetrain.layout !== 'RWD' && p.drivetrain.frontAxle) Jy += p.drivetrain.frontAxle.carrierInertia;
  if (p.drivetrain.layout !== 'FWD' && p.drivetrain.rearAxle) Jy += p.drivetrain.rearAxle.carrierInertia;
  subtractAxial(I, Jy, 0, 1, 0);
  const issues = validateInertiaTensor(I);
  if (issues.length > 0) throw new Error(`Asılı kütle atalet tensörü geçersiz: ${issues.map((i) => i.message).join('; ')}`);
  return { mass: ms, centerOfMass: c, inertia: I };
}

function subtractAxial(I: Mat3, J: number, x: number, y: number, z: number): void {
  const n = Math.hypot(x, y, z);
  x /= n; y /= n; z /= n;
  const e = I.e;
  const a = [x, y, z];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) e[i * 3 + j] = e[i * 3 + j]! - J * a[i]! * a[j]!;
}

/**
 * Statik denge için yay ön yükleri: tekerlek yükü (iki akslı statik, sol-sağ
 * simetrik kabul) eksi askısız ağırlık, s doğrultusuna izdüşümüyle.
 * Sürüş yüksekliği ayarının karşılığıdır (yay tablası).
 */
export function staticPreloads(massProperties: MassProperties, corners: Four<Omit<CornerParams, 'spring'> & { spring?: unknown }>, g = 9.80665): [number, number, number, number] {
  const xf = 0.5 * (corners[0].geometry.hubPosition.x + corners[1].geometry.hubPosition.x);
  const xr = 0.5 * (corners[2].geometry.hubPosition.x + corners[3].geometry.hubPosition.x);
  const L = xf - xr;
  const m = massProperties.mass, xc = massProperties.centerOfMass.x;
  const front = (m * g * (xc - xr)) / L, rear = m * g - front;
  const s = new Vec3();
  return corners.map((c, i) => {
    const axle = i < 2 ? front : rear;
    travelAxis(c.geometry, s);
    return (axle / 2 - c.unsprungMass * g) / s.z;
  }) as [number, number, number, number];
}

export class Vehicle {
  readonly params: VehicleParams;
  readonly body: RigidBody;
  readonly powertrain: Powertrain;
  readonly tires: TireState[];
  readonly corners: CornerState[];
  ground: Ground;
  ambient: AmbientConditions = ISA_SEA_LEVEL;
  controls: VehicleControls = { throttle: 0, clutch: 0, gear: 0, ignition: true, starter: false, steering: 0, brake: 0, handbrake: 0 };
  readonly brakes: BrakeSystem;
  readonly abs: Abs | null;
  readonly tcs: Tcs | null;
  readonly esc: Esc | null;
  readonly speedLimiter: SpeedLimiter | null;
  /** Motor ısıl durumu ve hasarı; başlangıçta çalışma sıcaklığında (termostat aralığının ortası). */
  readonly engineThermal: EngineThermal | null;
  wind: Wind = NO_WIND;
  /** Yol yüzeyi sıcaklığı, K; null: ortam havası sıcaklığı. */
  roadTemperature: number | null = null;
  /** Araç içi saat (rüzgâr esintisi için), s. */
  time = 0;
  readonly aeroState: AeroState = { drag: 0, side: 0, downforce: 0, downforceFront: 0, downforceRear: 0, airDensity: 0, airspeed: 0 };
  lastSolve: SolverResult = { iterations: 0, residual: 0 };
  /** Son adımda çözücüye giden eleman sayısı ve genelleştirilmiş boyut. */
  dimension = 0;

  private readonly sprungInertiaBody = new Mat3();
  private readonly travelAxes: Vec3[];
  private readonly kingpinAxes: Vec3[];
  private readonly wheelbase: number;
  private readonly frontTrack: number;
  private readonly steerAngles = new Float64Array(2);
  private readonly sample: GroundSample = createGroundSample(SURFACES.dryAsphalt);
  private readonly scaling = unitScaling();

  // Çözücü tamponları
  private solver: FrictionSolver | null = null;
  private solverGear = Number.NaN;
  private n = 0;
  private readonly M = new Float64Array(MAX_N * MAX_N);
  private readonly tau = new Float64Array(MAX_N);
  private readonly u = new Float64Array(MAX_N);
  private tireRowsX: Float64Array[] = [];
  private tireRowsY: Float64Array[] = [];
  private tireElemX: FrictionElement[] = [];
  private tireElemY: FrictionElement[] = [];
  private rollRows: Float64Array[] = [];
  private damperElems: FrictionElement[] = [];
  private tireBase = 0;
  private readonly rollCap = new Float64Array(4);
  private readonly brakeCap = new Float64Array(4);
  private readonly targetPressure = new Float64Array(4);
  private readonly requestPressure = new Float64Array(4);
  private readonly layerState = { surface: 0, carcass: 0, gas: 0 };
  private readonly brakePower = new Float64Array(4);
  private readonly radii = new Float64Array(4);
  private readonly driven: boolean[];
  private readonly engineControls = { throttle: 0, clutch: 0, gear: 0, ignition: true, starter: false };
  private readonly frontAxleX: number;
  private readonly rearAxleX: number;
  private readonly af = { x: 0, y: 0, z: 0 };
  private readonly windW = { x: 0, y: 0, z: 0 };

  // Geçici vektörler
  private readonly v1 = new Vec3();
  private readonly v2 = new Vec3();
  private readonly v3 = new Vec3();
  private readonly sprungGyro = new Vec3();
  private readonly daDq: Vec3[] = [new Vec3(), new Vec3(), new Vec3(), new Vec3()];
  private readonly daDs: Vec3[] = [new Vec3(), new Vec3(), new Vec3(), new Vec3()];
  private readonly prevSteer = new Float64Array(4);
  private readonly steerRate = new Float64Array(4);
  private readonly rh: Vec3[] = [new Vec3(), new Vec3(), new Vec3(), new Vec3()];
  private readonly sw: Vec3[] = [new Vec3(), new Vec3(), new Vec3(), new Vec3()];
  private readonly Iw = new Mat3();
  private readonly damperTmp = { force: 0, slope: 0 };
  private readonly engineAxisUnit: Vec3;

  constructor(params: VehicleParams, ground: Ground) {
    params.corners.forEach(validateCorner);
    params.compounds.forEach(validateCompound);
    validateSteering(params.steering);
    validateAero(params.aero);
    this.params = params;
    this.ground = ground;
    const sprung = sprungMassProperties(params);
    this.body = new RigidBody(params.name, sprung);
    this.sprungInertiaBody.copy(sprung.inertia);
    this.powertrain = new Powertrain(params.engine, {
      ...params.drivetrain,
      wheelInertia: params.corners.map((c) => c.spinInertia) as unknown as Four<number>,
    } as Omit<DrivetrainParams, 'engineInertia'>);
    this.tires = params.tires.map((t) => new TireState(t));
    this.corners = [0, 1, 2, 3].map(createCornerState);
    this.travelAxes = params.corners.map((c) => travelAxis(c.geometry, new Vec3()));
    this.kingpinAxes = params.corners.map((c) => kingpinAxis(c.geometry, new Vec3()));
    const h = params.corners.map((c) => c.geometry.hubPosition);
    this.wheelbase = 0.5 * (h[0]!.x + h[1]!.x) - 0.5 * (h[2]!.x + h[3]!.x);
    this.frontTrack = Math.abs(h[0]!.y - h[1]!.y);
    this.engineAxisUnit = params.engineAxis.clone();
    this.engineAxisUnit.normalize();
    this.frontAxleX = 0.5 * (h[0]!.x + h[1]!.x);
    this.rearAxleX = 0.5 * (h[2]!.x + h[3]!.x);
    this.brakes = new BrakeSystem(params.brakes, this.ambient.temperature);
    this.abs = params.abs ? new Abs(params.abs) : null;
    this.tcs = params.tcs ? new Tcs(params.tcs) : null;
    this.esc = params.esc ? new Esc(params.esc) : null;
    this.speedLimiter = params.speedLimiter ? new SpeedLimiter(params.speedLimiter) : null;
    this.engineThermal = params.engineThermal
      ? new EngineThermal(params.engineThermal, 0.5 * (params.engineThermal.thermostat.openStart + params.engineThermal.thermostat.openFull))
      : null;
    const lay = params.drivetrain.layout;
    this.driven = [lay !== 'RWD', lay !== 'RWD', lay !== 'FWD', lay !== 'FWD'];
    // Lastikler başlangıçta hamurun en iyi sıcaklığında (ısınmış) kabul edilir;
    // soğuk başlangıç için setTireTemperatures().
    // Üç düğümlü modelde bütün düğümler hamurun en iyi sıcaklığında başlar;
    // basınç iç hava sıcaklığından (T_ref'ten farklıysa ayar basıncından farklı).
    for (let i = 0; i < 4; i++) {
      const c = this.corners[i]!, L = params.tires[i]!.thermal.layered, T = params.compounds[i]!.temperature.optimum;
      c.tireTemperature = c.tireCarcassTemperature = c.tireGasTemperature = T;
      c.tirePressure = L ? layeredTirePressure(L, params.tirePressures[i]!, T) : params.tirePressures[i]!;
    }
  }

  /** Bütün lastiklerin sıcaklığını ayarlar, K (üç düğümlüde bütün düğümler; basınç buna göre). */
  setTireTemperatures(T: number): void {
    for (let i = 0; i < 4; i++) {
      const c = this.corners[i]!, L = this.params.tires[i]!.thermal.layered;
      c.tireTemperature = c.tireCarcassTemperature = c.tireGasTemperature = T;
      c.tirePressure = L ? layeredTirePressure(L, this.params.tirePressures[i]!, T) : this.params.tirePressures[i]!;
    }
  }

  /** World'e gövdeyi ve kuvvet üreticisini ekler. */
  attach(world: World): void {
    world.addBody(this.body);
    world.addForceGenerator((_w, dt) => this.step(dt, world.gravity));
  }

  /**
   * Aracı (x, y) noktasına, yaw açısıyla, tekerlekler zemine statik çökme
   * kadar gömülü ve q = 0 olacak şekilde yerleştirir; bütün hızlar sıfır.
   */
  placeOnGround(x: number, y: number, yaw: number): void {
    const b = this.body;
    b.orientation.setFromAxisAngle(new Vec3(0, 0, 1), yaw);
    b.linearVelocity.setZero();
    b.angularMomentum.setZero();
    // Referans orijini z'yi bul: ortalama göbek yüksekliği = zemin + (R0 − δ_statik).
    const g = 9.80665, m = this.params.massProperties.mass;
    let zSum = 0;
    for (let i = 0; i < 4; i++) {
      const t = this.params.tires[i]!;
      const hub = this.params.corners[i]!.geometry.hubPosition;
      const loaded = t.mf.UNLOADED_RADIUS - (m * g) / 4 / verticalStiffness(t, this.params.tirePressures[i]!);
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const wx = x + c * hub.x - s * hub.y, wy = y + s * hub.x + c * hub.y;
      zSum += this.ground.sample(wx, wy, this.sample).height + loaded - hub.z;
    }
    const z0 = zSum / 4;
    // Kütle merkezi dünya konumu = R·c + (x, y, z0).
    b.updateDerived();
    b.vectorToWorld(b.centerOfMass, this.v1);
    b.position.set(x + this.v1.x, y + this.v1.y, z0 + this.v1.z);
    b.updateDerived();
    for (let i = 0; i < 4; i++) {
      const cs = this.corners[i]!;
      cs.q = 0;
      cs.qDot = 0;
      this.tires[i]!.u = 0;
      this.tires[i]!.v = 0;
    }
    const d = this.powertrain.drivetrain;
    d.wheelSpeeds.fill(0);
    d.engineSpeed = 0;
    d.inputShaftSpeed = 0;
    this.abs?.reset();
    this.tcs?.reset();
    this.esc?.reset();
    this.speedLimiter?.reset();
    this.brakes.pressure.fill(0);
    this.brakes.driverPressure.fill(0);
    this.updateCornerPoses();
    for (let i = 0; i < 4; i++) this.prevSteer[i] = this.corners[i]!.steer;
  }

  /** Toplam (asılı + askısız + rotor) kinetik enerji, J: ½uᵀMu (son adımın matrisiyle). */
  kineticEnergy(): number {
    const n = this.n, M = this.M, u = this.u;
    let e = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) e += u[i]! * M[i * n + j]! * u[j]!;
    return 0.5 * e;
  }

  /** Gövde yuvarlanma (roll), yunuslama (pitch), sapma (yaw) açıları, rad (ZYX). */
  attitude(out: { roll: number; pitch: number; yaw: number }): { roll: number; pitch: number; yaw: number } {
    const r = this.body.rotation.e;
    out.roll = Math.atan2(r[7]!, r[8]!);
    out.pitch = -Math.asin(Math.min(Math.max(r[6]!, -1), 1));
    out.yaw = Math.atan2(r[3]!, r[0]!);
    return out;
  }

  // =========================================================================

  private ensureSolver(): void {
    const dt = this.powertrain.drivetrain;
    const sys = dt.system;
    if (this.solver && this.solverGear === sys.gear) return;
    const n = BODY + sys.n;
    this.n = n;
    const els: FrictionElement[] = [];
    for (const e of sys.elements) {
      const row = new Float64Array(n);
      row.set(e.row, BODY);
      els.push(e.soft ? { name: e.name, row, capacity: e.capacity, soft: e.soft } : { name: e.name, row, capacity: e.capacity });
    }
    this.tireBase = els.length;
    this.tireRowsX = []; this.tireRowsY = []; this.tireElemX = []; this.tireElemY = []; this.rollRows = []; this.damperElems = [];
    for (let i = 0; i < 4; i++) {
      const tire = this.tires[i]!;
      const rx = new Float64Array(n), ry = new Float64Array(n);
      const ex: FrictionElement = { name: `tire-x-${i}`, row: rx, capacity: () => tire.lx.capacity, soft: { damping: 0, bias: 0 } };
      const ey: FrictionElement = { name: `tire-y-${i}`, row: ry, capacity: () => tire.ly.capacity, soft: { damping: 0, bias: 0 } };
      this.tireRowsX.push(rx); this.tireRowsY.push(ry); this.tireElemX.push(ex); this.tireElemY.push(ey);
      els.push(ex, ey);
    }
    for (let i = 0; i < 4; i++) {
      const rr = new Float64Array(n);
      rr[BODY + sys.wheelOffset + i] = 1;
      this.rollRows.push(rr);
      // Yuvarlanma direnci ve fren aynı satırda (tekerleğin göbeğe göre
      // dönüşü) iki Coulomb sürtünmesidir: kapasiteleri toplanır.
      const cap = this.rollCap, bcap = this.brakeCap;
      els.push({ name: `wheel-friction-${i}`, row: rr, capacity: () => cap[i]! + bcap[i]! });
    }
    for (let i = 0; i < 4; i++) {
      const rd = new Float64Array(n);
      rd[6 + i] = 1;
      const e: FrictionElement = { name: `damper-${i}`, row: rd, capacity: () => Number.POSITIVE_INFINITY, soft: { damping: 0, bias: 0 } };
      this.damperElems.push(e);
      els.push(e);
    }
    // Başlangıç matrisi birimdir; gerçek matris her adımda köşe kinematiğinden
    // sonra kurulur (setMassMatrix).
    const identity = new Float64Array(n * n);
    for (let i = 0; i < n; i++) identity[i * n + i] = 1;
    this.solver = new FrictionSolver(identity, n, els);
    this.solverGear = sys.gear;
  }

  /** Bir fizik adımı (World kuvvet üreticisi olarak çağrılır). */
  step(dt: number, gravity: Readonly<Vec3>): void {
    const pt = this.powertrain;
    const d = pt.drivetrain;
    const c = this.controls;
    if (c.gear !== d.gear) d.setGear(c.gear);
    this.ensureSolver();
    const solver = this.solver!;
    const n = this.n;
    const sys = d.system;
    const body = this.body;
    const P = this.params;
    const u = this.u, tau = this.tau;
    const R = body.rotation;
    const v = body.linearVelocity, w = body.angularVelocity;
    const ms = body.mass;

    // ---- Direksiyon ----
    roadWheelAngles(P.steering, c.steering, this.wheelbase, this.frontTrack, this.steerAngles);

    // ---- u (adım başı) ----
    u.fill(0);
    u[0] = v.x; u[1] = v.y; u[2] = v.z;
    u[3] = w.x; u[4] = w.y; u[5] = w.z;
    for (let i = 0; i < 4; i++) u[6 + i] = this.corners[i]!.qDot;
    d.writeVelocities(u, BODY);

    // ---- Fren, ABS, TCS (yalnızca tekerlek hızı algılayıcıları) ----
    this.time += dt;
    for (let i = 0; i < 4; i++) {
      const r = this.corners[i]!.effectiveRadius;
      this.radii[i] = r > 0 ? r : P.tires[i]!.mf.UNLOADED_RADIUS;
    }
    const br = this.brakes;
    br.updateDriver(c.brake, dt);
    const target = this.targetPressure;
    // ESC: tek tekerlek fren isteği, sürücü basıncıyla birlikte (büyüğü) ABS'nin girişine.
    const request = this.requestPressure;
    request.set(br.driverPressure);
    const esc = this.esc;
    if (esc) {
      // Yalpa hızı algılayıcısı: gövde z ekseni etrafında.
      const yawRate = R.get(0, 2) * w.x + R.get(1, 2) * w.y + R.get(2, 2) * w.z;
      const delta = 0.5 * (this.steerAngles[0]! + this.steerAngles[1]!);
      esc.step(dt, { yawRate, roadWheelAngle: delta, wheelbase: this.wheelbase }, d.wheelSpeeds, this.radii, this.driven);
      if (esc.enabled) for (let i = 0; i < 4; i++) request[i] = Math.max(request[i]!, esc.brakeRequest[i]!);
    }
    if (this.abs) this.abs.step(dt, d.wheelSpeeds, this.radii, request, target);
    else target.set(request);
    const ec = this.engineControls;
    ec.throttle = c.throttle; ec.clutch = c.clutch; ec.gear = c.gear; ec.ignition = c.ignition; ec.starter = c.starter;
    if (esc?.enabled) ec.throttle *= esc.throttleFactor;
    if (this.speedLimiter) {
      this.speedLimiter.step(dt, d.wheelSpeeds, this.radii, this.driven);
      if (this.speedLimiter.enabled) ec.throttle *= this.speedLimiter.throttleFactor;
    }
    if (this.tcs) {
      this.tcs.step(dt, d.wheelSpeeds, this.radii, this.driven);
      if (this.tcs.enabled) {
        ec.throttle *= this.tcs.throttleFactor;
        for (let i = 0; i < 4; i++) target[i] = Math.max(target[i]!, this.tcs.brakePressure[i]!);
      }
    }
    br.updatePressure(target, c.handbrake);
    this.brakeCap.set(br.torqueCapacity);

    // ---- Motor ----
    const eng = pt.engine.update(d.engineSpeed, ec, this.ambient, dt);
    const th = this.engineThermal;
    if (th) {
      th.step({
        omega: d.engineSpeed, fuelMassFlow: eng.fuelMassFlow, lowerHeatingValue: pt.engine.params.fuel.lowerHeatingValue,
        combustionTorque: eng.combustionTorque, frictionTorque: eng.frictionTorqueCapacity,
        vehicleSpeed: Math.hypot(v.x, v.y, v.z), airTemperature: this.ambient.temperature,
        airDensity: airDensity(this.ambient.pressure, this.ambient.temperature),
      }, dt);
      // Hasar bir sonraki adımın motor torkunu etkiler (bir adım gecikme, 4 ms).
      pt.engine.combustionScale = th.combustionScale;
      pt.engine.frictionScale = th.frictionScale;
    }
    const dtInputs = { engineDriveTorque: eng.driveTorque, engineFrictionCapacity: eng.frictionTorqueCapacity, clutchPedal: c.clutch };
    d.beginStep(dtInputs, u, BODY);

    // ---- Dış genelleştirilmiş kuvvetler ----
    tau.fill(0);
    tau[0] = ms * gravity.x; tau[1] = ms * gravity.y; tau[2] = ms * gravity.z;
    // Asılı gövdenin jiroskopik terimi: −ω × (I_s ω)
    this.Iw.setRotatedTensor(R, this.sprungInertiaBody);
    const Iwv = this.Iw.transformVector(w, this.v1);
    const gyro = this.sprungGyro.crossVectors(w, Iwv);
    tau[3] = tau[3]! - (gyro.x); tau[4] = tau[4]! - (gyro.y); tau[5] = tau[5]! - (gyro.z);
    d.addGeneralizedForces(dtInputs, tau, BODY);

    for (let i = 0; i < 4; i++) this.cornerKinematicsAndForces(i, dt, gravity);
    this.aeroForces();
    for (let i = 0; i < 4; i++) {
      const st = this.corners[i]!.steer;
      this.steerRate[i] = (st - this.prevSteer[i]!) / dt;
      this.prevSteer[i] = st;
    }

    // Viraj demirleri: F = k·(q_sol − q_sağ)
    const arbF = P.antiRollBars.front * (this.corners[0]!.q - this.corners[1]!.q);
    const arbR = P.antiRollBars.rear * (this.corners[2]!.q - this.corners[3]!.q);
    tau[6] = tau[6]! - (arbF); tau[7] = tau[7]! + arbF; tau[8] = tau[8]! - (arbR); tau[9] = tau[9]! + arbR;

    // Rotorların jiroskopik momenti gövdeye: −ω × Σ J_k ω_k,mutlak eksen_k
    for (const r of sys.rotors) {
      const ax = this.rotorAxisWorld(r.axis, this.v3);
      let rel = 0;
      for (let j = 0; j < sys.n; j++) rel += r.row[j]! * u[BODY + j]!;
      const h = r.inertia * (ax.x * w.x + ax.y * w.y + ax.z * w.z + rel);
      const gx = w.y * ax.z - w.z * ax.y, gy = w.z * ax.x - w.x * ax.z, gz = w.x * ax.y - w.y * ax.x;
      tau[3] = tau[3]! - (h * gx); tau[4] = tau[4]! - (h * gy); tau[5] = tau[5]! - (h * gz);
      if (typeof r.axis === 'number') {
        // Tekerlek ekseni gövdeye göre de döner (kamber/toe değişimi, direksiyon):
        //   gövdeye −h·ȧ_bağıl,  q satırına +∂T/∂q = h·(ω·∂a/∂q)   (Lagrange)
        const k = r.axis;
        const dq = this.daDq[k]!, ds = this.daDs[k]!;
        const qd = u[6 + k]!, sd = this.steerRate[k]!;
        tau[3] = tau[3]! - h * (dq.x * qd + ds.x * sd);
        tau[4] = tau[4]! - h * (dq.y * qd + ds.y * sd);
        tau[5] = tau[5]! - h * (dq.z * qd + ds.z * sd);
        tau[6 + k] = tau[6 + k]! + h * (w.x * dq.x + w.y * dq.y + w.z * dq.z);
      }
    }

    // ---- Kütle matrisi ve çözüm ----
    this.buildMassMatrix();
    solver.setMassMatrix(this.M.subarray(0, n * n));
    solver.applyGeneralizedTorque(u, tau, dt);
    this.lastSolve = solver.solve(u, dt, 40, 1e-10);
    this.dimension = n;

    // ---- Sonuçlar ----
    // Gövde: biriken kuvvet ve moment (World'ün eklediği yerçekimi dahil),
    // entegrasyonda tam olarak v⁺ ve L⁺ = I_w ω⁺ verecek değerlerle DEĞİŞTİRİLİR
    // (yerçekimi zaten çözümün içinde).
    body.force.set(ms * (u[0]! - v.x) / dt, ms * (u[1]! - v.y) / dt, ms * (u[2]! - v.z) / dt);
    const wNew = this.v1.set(u[3]!, u[4]!, u[5]!);
    const Lnew = this.Iw.transformVector(wNew, this.v2);
    const L = body.angularMomentum;
    // World açısal momentumu L olarak saklar ve ω'yı her adım yeni yönelimle
    // L'den türetir: I_w'nin dönmesinden gelen ω×(Iω) terimi orada zaten
    // vardır. Çözümdeki jiroskopik terim (bağlaşık ivmeler için gerekli)
    // burada geri eklenir, yoksa iki kez sayılır: L⁺ = L + dt·(τ_dış).
    const gy = this.sprungGyro;
    body.torque.set((Lnew.x - L.x) / dt + gy.x, (Lnew.y - L.y) / dt + gy.y, (Lnew.z - L.z) / dt + gy.z);

    const lam = solver.lambdas;
    for (let i = 0; i < 4; i++) {
      const cs = this.corners[i]!;
      cs.qDot = u[6 + i]!;
      cs.q += cs.qDot * dt;
      let vsx = 0, vsy = 0;
      const rx = this.tireRowsX[i]!, ry = this.tireRowsY[i]!;
      for (let j = 0; j < n; j++) { vsx += rx[j]! * u[j]!; vsy += ry[j]! * u[j]!; }
      const tire = this.tires[i]!;
      if (cs.inContact) tire.commit(vsx, vsy);
      cs.Fx = lam[this.tireBase + 2 * i]! / dt;
      cs.Fy = lam[this.tireBase + 2 * i + 1]! / dt;
      cs.kappa = tire.kappa;
      cs.alpha = tire.alpha;
      // Tekerlek sürtünme satırının torku yuvarlanma ve fren kapasitelerine
      // oranla paylaştırılır (kayarken ikisi de kapasitededir; kilitliyken
      // paylaşım belirsizdir ama güç sıfırdır).
      const T = lam[this.tireBase + 8 + i]! / dt;
      const cr = this.rollCap[i]!, cb = this.brakeCap[i]!;
      const share = cr + cb > 0 ? cb / (cr + cb) : 0;
      cs.brakeTorque = T * share;
      cs.rollingResistanceTorque = T - cs.brakeTorque;
      const spin = Math.abs(u[BODY + sys.wheelOffset + i]!);
      this.brakePower[i] = Math.abs(cs.brakeTorque) * spin;
      // Lastik ısısı: temas yüzeyinde kayma gücü + yuvarlanma kaybı.
      cs.slipPower = cs.inContact ? Math.abs(cs.Fx * vsx) + Math.abs(cs.Fy * vsy) : 0;
      const tAir = this.ambient.temperature;
      const th = P.tires[i]!.thermal;
      const rollP = Math.abs(cs.rollingResistanceTorque) * spin, speed = Math.hypot(v.x, v.y, v.z), tRoad = this.roadTemperature ?? tAir;
      if (th.layered) {
        const st = this.layerState;
        st.surface = cs.tireTemperature; st.carcass = cs.tireCarcassTemperature; st.gas = cs.tireGasTemperature;
        layeredTireStep(th, st, cs.slipPower, rollP, speed, tAir, tRoad, cs.inContact, dt);
        cs.tireTemperature = st.surface; cs.tireCarcassTemperature = st.carcass; cs.tireGasTemperature = st.gas;
        cs.tirePressure = layeredTirePressure(th.layered, P.tirePressures[i]!, st.gas);
      } else {
        cs.tireTemperature = cs.tireCarcassTemperature = cs.tireGasTemperature = tireTemperatureStep(
          th, cs.tireTemperature, cs.slipPower, rollP, speed, tAir, tRoad, cs.inContact, dt,
        );
      }
    }
    this.brakes.updateThermal(this.brakePower, Math.hypot(u[0]!, u[1]!, u[2]!), this.ambient.temperature, dt);
    d.readVelocities(u, BODY, dt, lam, 0);
  }

  /**
   * Aerodinamik kuvvetler: her eleman kendi basınç merkezinde, araç ve
   * rüzgâr hızından (açık kuvvet; dF/dv küçük, dt·(dF/dv)/m ≪ 1).
   */
  private aeroForces(): void {
    const P = this.params, body = this.body, R = body.rotation, Re = R.e;
    const v = body.linearVelocity, w = body.angularVelocity, x = body.position;
    const tau = this.tau, st = this.aeroState;
    const rho = airDensity(this.ambient.pressure, this.ambient.temperature);
    windAt(this.wind, this.time, this.windW);
    st.drag = 0; st.side = 0; st.downforce = 0; st.airDensity = rho;
    let pitchMoment = 0; // bastırmanın arka aksa göre momenti (gövde x ekseni boyunca)
    const ww = this.windW, f = this.af, pw = this.v1;
    for (const e of P.aero.elements) {
      body.referencePointToWorld(this.v2.copy(e.position), pw);
      const rx = pw.x - x.x, ry = pw.y - x.y, rz = pw.z - x.z;
      // Noktanın havaya göre hızı (dünya) → gövde çerçevesi (Rᵀ).
      const vx = v.x + w.y * rz - w.z * ry - ww.x;
      const vy = v.y + w.z * rx - w.x * rz - ww.y;
      const vz = v.z + w.x * ry - w.y * rx - ww.z;
      const bx = Re[0]! * vx + Re[3]! * vy + Re[6]! * vz;
      const by = Re[1]! * vx + Re[4]! * vy + Re[7]! * vz;
      const bz = Re[2]! * vx + Re[5]! * vy + Re[8]! * vz;
      const height = pw.z - this.ground.sample(pw.x, pw.y, this.sample).height;
      elementForce(e, rho, bx, by, bz, height, f);
      st.drag -= f.x; st.side += f.y; st.downforce -= f.z;
      pitchMoment += -f.z * (e.position.x - this.rearAxleX);
      // Dünya kuvveti F = R·f, moment r × F.
      const Fx = Re[0]! * f.x + Re[1]! * f.y + Re[2]! * f.z;
      const Fy = Re[3]! * f.x + Re[4]! * f.y + Re[5]! * f.z;
      const Fz = Re[6]! * f.x + Re[7]! * f.y + Re[8]! * f.z;
      tau[0] = tau[0]! + Fx; tau[1] = tau[1]! + Fy; tau[2] = tau[2]! + Fz;
      tau[3] = tau[3]! + ry * Fz - rz * Fy;
      tau[4] = tau[4]! + rz * Fx - rx * Fz;
      tau[5] = tau[5]! + rx * Fy - ry * Fx;
    }
    const L = this.frontAxleX - this.rearAxleX;
    st.downforceFront = pitchMoment / L;
    st.downforceRear = st.downforce - st.downforceFront;
    st.airspeed = Math.hypot(v.x - ww.x, v.y - ww.y, v.z - ww.z);
  }

  private rotorAxisWorld(axis: 'engine' | 'axle' | 0 | 1 | 2 | 3, out: Vec3): Vec3 {
    if (axis === 'engine') return this.body.rotation.transformVector(this.engineAxisUnit, out);
    if (axis === 'axle') return this.body.rotation.transformVector(this.v3.set(0, 1, 0), out);
    return out.copy(this.corners[axis]!.axle);
  }

  /** M = diag(m_s, I_s) + Σ m_u J_hᵀJ_h + Σ J_k j jᵀ  (n×n, this.M'in başına). */
  private buildMassMatrix(): void {
    const n = this.n, M = this.M;
    M.fill(0, 0, n * n);
    const ms = this.body.mass;
    M[0] = ms; M[n + 1] = ms; M[2 * n + 2] = ms;
    this.Iw.setRotatedTensor(this.body.rotation, this.sprungInertiaBody);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) M[(3 + i) * n + 3 + j] = this.Iw.e[i * 3 + j]!;

    // Askısız kütleler: J_h sütunları (3 satır): [E | −[r]× | s e_q]
    const jr = this.jhRows;
    for (let k = 0; k < 4; k++) {
      const m = this.params.corners[k]!.unsprungMass;
      const r = this.rh[k]!, s = this.sw[k]!;
      for (const row of jr) row.fill(0, 0, n);
      // satır x: [1,0,0 | 0, z, −y | s.x]
      jr[0]![0] = 1; jr[0]![4] = r.z; jr[0]![5] = -r.y; jr[0]![6 + k] = s.x;
      jr[1]![1] = 1; jr[1]![3] = -r.z; jr[1]![5] = r.x; jr[1]![6 + k] = s.y;
      jr[2]![2] = 1; jr[2]![3] = r.y; jr[2]![4] = -r.x; jr[2]![6 + k] = s.z;
      for (const row of jr) addOuter(M, n, m, row, this.nzIdx);
    }
    // Rotorlar
    const sys = this.powertrain.drivetrain.system;
    const j = this.rotorRow;
    for (const r of sys.rotors) {
      j.fill(0, 0, n);
      const ax = this.rotorAxisWorld(r.axis, this.v3);
      j[3] = ax.x; j[4] = ax.y; j[5] = ax.z;
      for (let q = 0; q < sys.n; q++) j[BODY + q] = r.row[q]!;
      addOuter(M, n, r.inertia, j, this.nzIdx);
    }
  }
  private readonly jhRows = [new Float64Array(MAX_N), new Float64Array(MAX_N), new Float64Array(MAX_N)];
  private readonly rotorRow = new Float64Array(MAX_N);
  private readonly nzIdx = new Int32Array(MAX_N);

  /** Tekerlek dönme ekseni (gövde çerçevesi): kamber, toe (q'ya bağlı) ve king-pin etrafında direksiyon. */
  private axleBody(i: number, q: number, steer: number, out: Vec3): Vec3 {
    const g = this.params.corners[i]!.geometry;
    const side = g.hubPosition.y >= 0 ? 1 : -1;
    const camber = g.staticCamber + g.camberGain * q; // negatif: üst içe
    const toe = g.staticToe + g.bumpSteer * q;        // pozitif: toe-in
    // a0 = (0,1,0); x ekseni etrafında θ = −side·kamber, z etrafında ψ = −side·toe
    const th = -side * camber, ps = -side * toe;
    const ay = Math.cos(th), az = Math.sin(th);
    out.set(-ay * Math.sin(ps), ay * Math.cos(ps), az);
    if (steer !== 0) rotateAboutAxis(out, this.kingpinAxes[i]!, steer);
    return out;
  }

  /**
   * Köşenin güncel pozu (gövde durumu, q ve direksiyondan): göbek konumu,
   * tekerlek ekseni, sıkışma doğrultusu (dünya).
   */
  private cornerPose(i: number): void {
    const cp = this.params.corners[i]!;
    const cs = this.corners[i]!;
    const body = this.body;
    const R = body.rotation;
    const g = cp.geometry;

    // ---- Tekerlek ekseni ve gövdeye göre değişim hızları ----
    const steer = cp.steered ? this.steerAngles[i < 2 ? i : 0]! : 0;
    cs.steer = steer;
    R.transformVector(this.axleBody(i, cs.q, steer, this.v1), cs.axle);
    // ∂a/∂q ve ∂a/∂δ (merkezi fark): dönen tekerleğin jiroskopik bağlaşımı için.
    const e = 1e-6;
    const ap = this.axleBody(i, cs.q + e, steer, this.v1), am = this.axleBody(i, cs.q - e, steer, this.v2);
    R.transformVector(ap.sub(am).scale(1 / (2 * e)), this.daDq[i]!);
    if (cp.steered) {
      const sp = this.axleBody(i, cs.q, steer + e, this.v1), sm = this.axleBody(i, cs.q, steer - e, this.v2);
      R.transformVector(sp.sub(sm).scale(1 / (2 * e)), this.daDs[i]!);
    } else this.daDs[i]!.setZero();

    // ---- Göbek ----
    R.transformVector(this.travelAxes[i]!, this.sw[i]!);
    const hubRef = this.v2.copy(g.hubPosition).addScaled(this.travelAxes[i]!, cs.q);
    body.referencePointToWorld(hubRef, cs.hubPosition);
    this.rh[i]!.subVectors(cs.hubPosition, body.position);
  }

  /**
   * Bütün köşelerin pozunu güncel durumdan yeniden hesaplar (çizim ve
   * ölçüm için; step() bunu kendisi yapar). Direksiyon açısı controls'tan.
   */
  updateCornerPoses(): void {
    roadWheelAngles(this.params.steering, this.controls.steering, this.wheelbase, this.frontTrack, this.steerAngles);
    for (let i = 0; i < 4; i++) this.cornerPose(i);
  }

  /**
   * Köşe kinematiği, zemin teması, lastik doğrusallaştırması, satırlar ve
   * açık kuvvetler (tau'ya eklenir).
   */
  private cornerKinematicsAndForces(i: number, dt: number, gravity: Readonly<Vec3>): void {
    const P = this.params;
    const cp = P.corners[i]!;
    const cs = this.corners[i]!;
    const tire = this.tires[i]!;
    const tp = P.tires[i]!;
    const body = this.body;
    const x = body.position, v = body.linearVelocity, w = body.angularVelocity;
    const tau = this.tau;
    this.cornerPose(i);
    const a = cs.axle, s = this.sw[i]!, ph = cs.hubPosition, rh = this.rh[i]!;

    // ---- Zemin teması (iki geçiş: göbek altı, sonra temas noktası altı) ----
    const sm = this.sample;
    this.ground.sample(ph.x, ph.y, sm);
    let contact = this.contactGeometry(ph, a, tp.mf.UNLOADED_RADIUS, cs);
    if (contact) {
      this.ground.sample(cs.contactPoint.x, cs.contactPoint.y, sm);
      contact = this.contactGeometry(ph, a, tp.mf.UNLOADED_RADIUS, cs);
    }
    cs.inContact = contact;
    cs.surface = sm.surface.name;
    const nrm = sm.normal;

    // Hızlar
    const vh = this.v3.crossVectors(w, rh).add(v).addScaled(s, cs.qDot);
    const penRate = -(vh.x * nrm.x + vh.y * nrm.y + vh.z * nrm.z);
    const pressure = cs.tirePressure;
    const Fz = contact ? Math.max(0, verticalStiffness(tp, pressure) * cs.deflection + tp.verticalDamping * penRate) : 0;
    cs.Fz = Fz;

    // Lastik çerçevesi: t_x = a × n / |..|, t_y = n × t_x
    let tx = a.y * nrm.z - a.z * nrm.y, ty = a.z * nrm.x - a.x * nrm.z, tz = a.x * nrm.y - a.y * nrm.x;
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl; ty /= tl; tz /= tl;
    const yx = nrm.y * tz - nrm.z * ty, yy = nrm.z * tx - nrm.x * tz, yz = nrm.x * ty - nrm.y * tx;
    const vx = vh.x * tx + vh.y * ty + vh.z * tz;
    cs.vx = vx;

    combineScaling(P.compounds[i]!, sm.surface, this.scaling);
    cs.gripFactor = gripFactor(P.compounds[i]!.temperature, cs.tireTemperature);
    this.scaling.mu *= cs.gripFactor;
    tire.linearize(Fz, cs.gamma, vx, pressure, this.scaling, dt);
    cs.Mz = tire.forces.Mz;

    // ---- Satırlar ----
    const rowX = this.tireRowsX[i]!, rowY = this.tireRowsY[i]!;
    rowX.fill(0); rowY.fill(0);
    const sys = this.powertrain.drivetrain.system;
    const spinCol = BODY + sys.wheelOffset + i;
    if (contact) {
      const cpt = cs.contactPoint;
      const rcx = cpt.x - x.x, rcy = cpt.y - x.y, rcz = cpt.z - x.z;
      const Re = effectiveRollingRadius(tp, cs.deflection);
      cs.effectiveRadius = Re;
      // d = temas yönü (jant düzleminde aşağı): (c − p_h)/|..|
      let dx = cpt.x - ph.x, dy = cpt.y - ph.y, dz = cpt.z - ph.z;
      const dl = Math.hypot(dx, dy, dz) || 1;
      dx /= dl; dy /= dl; dz /= dl;
      const axdx = a.y * dz - a.z * dy, axdy = a.z * dx - a.x * dz, axdz = a.x * dy - a.y * dx; // a × d
      setRow(rowX, tx, ty, tz, rcx, rcy, rcz, s, i, spinCol, Re * (axdx * tx + axdy * ty + axdz * tz));
      setRow(rowY, yx, yy, yz, rcx, rcy, rcz, s, i, spinCol, Re * (axdx * yx + axdy * yy + axdz * yz));
      this.tireElemX[i]!.soft!.damping = tire.lx.damping;
      this.tireElemX[i]!.soft!.bias = -tire.lx.f0;
      this.tireElemY[i]!.soft!.damping = tire.ly.damping;
      this.tireElemY[i]!.soft!.bias = -tire.ly.f0;
      this.rollCap[i] = tire.rollingResistanceCoefficient(vx, sm.surface.rollingResistance) * Fz * Re;

      // Normal kuvvet ve geri döndürme momenti (açık)
      const fnx = Fz * nrm.x, fny = Fz * nrm.y, fnz = Fz * nrm.z;
      tau[0] = tau[0]! + fnx; tau[1] = tau[1]! + fny; tau[2] = tau[2]! + fnz;
      tau[3] = tau[3]! + rcy * fnz - rcz * fny + cs.Mz * nrm.x;
      tau[4] = tau[4]! + rcz * fnx - rcx * fnz + cs.Mz * nrm.y;
      tau[5] = tau[5]! + rcx * fny - rcy * fnx + cs.Mz * nrm.z;
      tau[6 + i] = tau[6 + i]! + fnx * s.x + fny * s.y + fnz * s.z;
    } else {
      this.rollCap[i] = 0;
      this.tireElemX[i]!.soft!.damping = 0;
      this.tireElemX[i]!.soft!.bias = 0;
      this.tireElemY[i]!.soft!.damping = 0;
      this.tireElemY[i]!.soft!.bias = 0;
    }

    // ---- Askısız kütle: yerçekimi ve merkezcil/Coriolis yanlılığı ----
    const m = cp.unsprungMass;
    // a_yan = ω×(ω×r_h) + 2ω×(q̇ s)
    const wr = this.v2.crossVectors(w, rh);
    let bx = w.y * wr.z - w.z * wr.y, by = w.z * wr.x - w.x * wr.z, bz = w.x * wr.y - w.y * wr.x;
    bx += 2 * cs.qDot * (w.y * s.z - w.z * s.y);
    by += 2 * cs.qDot * (w.z * s.x - w.x * s.z);
    bz += 2 * cs.qDot * (w.x * s.y - w.y * s.x);
    const fx = m * (gravity.x - bx), fy = m * (gravity.y - by), fz = m * (gravity.z - bz);
    tau[0] = tau[0]! + fx; tau[1] = tau[1]! + fy; tau[2] = tau[2]! + fz;
    tau[3] = tau[3]! + rh.y * fz - rh.z * fy;
    tau[4] = tau[4]! + rh.z * fx - rh.x * fz;
    tau[5] = tau[5]! + rh.x * fy - rh.y * fx;
    tau[6 + i] = tau[6 + i]! + fx * s.x + fy * s.y + fz * s.z;

    // ---- Yay ve tamponlar (açık), amortisör (örtük) ----
    tau[6 + i] = tau[6 + i]! - (springForce(cp, cs.q));
    const df = damperForce(cp, cs.qDot, this.damperTmp);
    const de = this.damperElems[i]!.soft!;
    de.damping = df.slope;
    de.bias = df.force - df.slope * cs.qDot;
  }

  /**
   * Yerel düzlem (sample) ile temas geometrisi. Çökme ve temas noktasını
   * köşe durumuna yazar; temas varsa true.
   */
  private contactGeometry(ph: Vec3, a: Vec3, R0: number, cs: CornerState): boolean {
    const sm = this.sample, nrm = sm.normal;
    const H = (ph.z - sm.height) * nrm.z; // göbeğin yerel düzleme uzaklığı
    const an = a.x * nrm.x + a.y * nrm.y + a.z * nrm.z;
    const cosG = Math.sqrt(Math.max(1 - an * an, 1e-12));
    cs.gamma = -Math.asin(Math.min(Math.max(an, -1), 1));
    cs.deflection = R0 * cosG - H;
    // d = −(n − (n·a)a)/cosγ ; c = p_h + (H/cosγ)·d
    const k = H / cosG / cosG;
    cs.contactPoint.set(ph.x - k * (nrm.x - an * a.x), ph.y - k * (nrm.y - an * a.y), ph.z - k * (nrm.z - an * a.z));
    return cs.deflection > 0;
  }
}

function setRow(row: Float64Array, tx: number, ty: number, tz: number, rx: number, ry: number, rz: number, s: Vec3, i: number, spinCol: number, spin: number): void {
  row[0] = tx; row[1] = ty; row[2] = tz;
  // (ω × r)·t = ω·(r × t)
  row[3] = ry * tz - rz * ty;
  row[4] = rz * tx - rx * tz;
  row[5] = rx * ty - ry * tx;
  row[6 + i] = s.x * tx + s.y * ty + s.z * tz;
  row[spinCol] = spin;
}

/** M += c·g gᵀ (yalnızca sıfır olmayan girdiler üzerinden). */
function addOuter(M: Float64Array, n: number, c: number, g: Float64Array, idx: Int32Array): void {
  let k = 0;
  for (let i = 0; i < n; i++) if (g[i] !== 0) idx[k++] = i;
  for (let a = 0; a < k; a++) {
    const i = idx[a]!;
    const gi = c * g[i]!;
    for (let b = 0; b < k; b++) {
      const j = idx[b]!;
      M[i * n + j] = M[i * n + j]! + gi * g[j]!;
    }
  }
}

/** Rodrigues: v'yi birim eksen k etrafında θ kadar döndürür (yerinde). */
function rotateAboutAxis(v: Vec3, k: Vec3, th: number): void {
  const c = Math.cos(th), s = Math.sin(th);
  const kv = k.x * v.x + k.y * v.y + k.z * v.z;
  const cx = k.y * v.z - k.z * v.y, cy = k.z * v.x - k.x * v.z, cz = k.x * v.y - k.y * v.x;
  v.set(v.x * c + cx * s + k.x * kv * (1 - c), v.y * c + cy * s + k.y * kv * (1 - c), v.z * c + cz * s + k.z * kv * (1 - c));
}
