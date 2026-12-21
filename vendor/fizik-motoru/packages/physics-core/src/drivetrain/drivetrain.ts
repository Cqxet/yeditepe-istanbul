/**
 * Aktarma organı: motor ataleti, debriyaj, şanzıman, final dişli(ler),
 * diferansiyel(ler) ve dört tekerleğin dönme serbestlik dereceleri.
 *
 * Genelleştirilmiş hızlar u:
 *   vitesteyken: [ω_motor, ω_FL, ω_FR, ω_RL, ω_RR]
 *   boştayken:   [ω_motor, ω_giriş, ω_FL, ω_FR, ω_RL, ω_RR]
 * Vitesteyken şanzıman giriş mili tekerleklere rijit dişliyle bağlıdır ve
 * ayrı bir serbestlik derecesi değildir:
 *   taşıyıcı_ön  = (ω_FL + ω_FR)/2,  taşıyıcı_arka = (ω_RL + ω_RR)/2
 *   şaft_ön = i_ön·taşıyıcı_ön,       şaft_arka = i_arka·taşıyıcı_arka
 *   şanzıman çıkışı: RWD şaft_arka · FWD şaft_ön · AWD α·şaft_ön + (1−α)·şaft_arka
 *   giriş mili = i_vites · çıkış
 * AWD'de orta diferansiyel tork bölüşümü α (öne) ile çıkış hızı bağıntısı,
 * güç dengesinden gelir: T·ω_çıkış = αT·ω_ön + (1−α)T·ω_arka.
 *
 * Bu doğrusal bağıntılarla kütle matrisi M = Σ J·gᵀg kurulur. Sürtünmeli
 * bütün bağlantılar FrictionSolver ile çözülür:
 *   motor iç sürtünmesi (yere), debriyaj (motor ↔ giriş), aktarma kayıpları
 *   (giriş ↔ yer), eksen diferansiyelleri (sol ↔ sağ), orta diferansiyel
 *   (ön şaft ↔ arka şaft).
 *
 * Tekerlek dış torkları (lastik, yük) çağıran tarafından verilir. Aşama 3'te
 * lastik modeli, Aşama 4'te frenler (yere karşı sürtünme elemanı) eklenecek.
 */
import { lockingCapacity, validateDifferential, type DifferentialParams } from '../differential/differential.ts';
import { FrictionSolver, type FrictionElement, type SolverResult } from './friction-solver.ts';

export type DriveLayout = 'RWD' | 'FWD' | 'AWD';

/** Tekerlek indeksleri. */
export const FL = 0, FR = 1, RL = 2, RR = 3;

export interface ClutchParams {
  /** Tam bağlıyken iletilebilen en büyük tork, N·m (μ·F_baskı·r_etkin·yüzey sayısı). */
  readonly maxTorque: number;
  /** Pedal bu değerin altında: tam bağlı. */
  readonly engagedBelow: number;
  /** Pedal bu değerin üstünde: tam ayrık. */
  readonly disengagedAbove: number;
}

export interface GearboxParams {
  /** İleri vites oranları (giriş/çıkış), 1. vitesten başlayarak. */
  readonly ratios: readonly number[];
  /** Geri vites oranı (negatif). */
  readonly reverseRatio: number;
  /** Şanzıman mekanik verimi (0, 1]. */
  readonly efficiency: number;
  /** Debriyaj diski + giriş mili ataleti, kg·m² (giriş mili hızında). */
  readonly inputInertia: number;
  /** Çıkış mili + kardan ataleti, kg·m² (çıkış hızında). */
  readonly outputInertia: number;
  /** Yükten bağımsız sabit sürüklenme torku (girişte), N·m. */
  readonly dragTorque: number;
  /** Viskoz (yağ çalkalama) sürüklenme, N·m·s/rad (girişte). */
  readonly viscousDrag: number;
}

export interface AxleParams {
  readonly finalDriveRatio: number;
  /** Final dişli verimi (0, 1]. */
  readonly finalDriveEfficiency: number;
  /** Ayna dişli + taşıyıcı ataleti, kg·m² (taşıyıcı hızında). */
  readonly carrierInertia: number;
  readonly differential: DifferentialParams;
}

export interface DrivetrainParams {
  readonly layout: DriveLayout;
  readonly engineInertia: number;
  readonly clutch: ClutchParams;
  readonly gearbox: GearboxParams;
  /** FWD ve AWD için zorunlu. */
  readonly frontAxle?: AxleParams;
  /** RWD ve AWD için zorunlu. */
  readonly rearAxle?: AxleParams;
  /** Yalnızca AWD. */
  readonly centerDifferential?: { readonly frontTorqueFraction: number; readonly differential: DifferentialParams };
  /** Tekerlek + lastik + fren diski + göbek + aks mili ataleti, kg·m², [FL, FR, RL, RR]. */
  readonly wheelInertia: readonly [number, number, number, number];
}

export interface DrivetrainInputs {
  /** Motorun açık torku (yanma + pompalama + marş), N·m. */
  readonly engineDriveTorque: number;
  /** Motor iç sürtünmesi kapasitesi, N·m. */
  readonly engineFrictionCapacity: number;
  /** Debriyaj pedalı [0, 1]: 0 bırakılmış (bağlı), 1 basılı (ayrık). */
  readonly clutchPedal: number;
}

/**
 * Dönen bir atalet: açısal hızı (gövdeye göre) row·u, dönme ekseni gövdede.
 * Araç modeli bu listeyle aktarma organını gövdeye bağlar: parçanın mutlak
 * açısal hızı ω_gövde·eksen + row·u olduğundan tepki torkları (motor
 * devrilme momenti, tekerlek ivmelenmesinin gövdeye tepkisi) kütle
 * matrisindeki çapraz terimlerden kendiliğinden çıkar.
 */
export interface Rotor {
  readonly name: string;
  readonly inertia: number;
  readonly row: Float64Array;
  /** 'engine': motor krank ekseni; 'axle': tekerlek ekseni yönü (gövde y); 0–3: o tekerleğin (yönlendirilmiş) dingili. */
  readonly axis: 'engine' | 'axle' | 0 | 1 | 2 | 3;
}

/** Aktarma organının dışarıdan (araç çözücüsünde) çözülebilmesi için görünümü. */
export interface DrivetrainSystem {
  readonly gear: number;
  readonly n: number;
  readonly wheelOffset: number;
  readonly rotors: readonly Rotor[];
  readonly elements: readonly FrictionElement[];
}

/** Bir vites için kurulmuş sistem (vites değişene kadar sabit). */
interface Assembly extends DrivetrainSystem {
  readonly gear: number;
  readonly n: number;
  readonly wheelOffset: number;
  readonly solver: FrictionSolver;
  readonly inputRow: Float64Array;
  readonly frontCarrierRow: Float64Array;
  readonly rearCarrierRow: Float64Array;
  readonly outputRow: Float64Array;
  readonly massMatrix: Float64Array;
  readonly clutchIndex: number;
  readonly engineFrictionIndex: number;
}

export class Drivetrain {
  readonly params: DrivetrainParams;

  // ---- Durum ----
  engineSpeed = 0;
  /** Boştayken bağımsız; vitesteyken tekerleklerden türetilir. */
  inputShaftSpeed = 0;
  readonly wheelSpeeds = new Float64Array(4);
  readonly wheelAngles = new Float64Array(4);
  private gearIndex = 0;

  // ---- Son adımın çıktıları ----
  /** Debriyajın şanzıman girişine ilettiği tork, N·m. */
  clutchTorque = 0;
  /** Motor iç sürtünmesinin gerçekleşen torku (yere), N·m. */
  engineFrictionTorque = 0;
  /** Aktarma organından her tekerleğe gelen net tork (atalet dahil), N·m. */
  readonly wheelDriveTorques = new Float64Array(4);
  lastSolve: SolverResult = { iterations: 0, residual: 0 };

  private assembly: Assembly;
  private readonly u: Float64Array[] = [];
  private readonly tau: Float64Array[] = [];
  private engineFrictionCap = 0;
  private clutchCap = 0;
  private carrierSpeedFront = 0;
  private carrierSpeedRear = 0;
  private outputSpeed = 0;
  private inputSpeed = 0;
  private readonly wheelSpeedsBefore = new Float64Array(4);

  constructor(params: DrivetrainParams) {
    validateDrivetrain(params);
    this.params = params;
    this.assembly = this.assemble(0);
  }

  get gear(): number {
    return this.gearIndex;
  }

  /** Vites oranı: 0 boş, negatif geri. */
  gearRatio(gear = this.gearIndex): number {
    if (gear === 0) return 0;
    if (gear < 0) return this.params.gearbox.reverseRatio;
    const r = this.params.gearbox.ratios[gear - 1];
    if (r === undefined) throw new Error(`Vites ${gear} yok`);
    return r;
  }

  get gearCount(): number {
    return this.params.gearbox.ratios.length;
  }

  /**
   * Vites değiştirir. Senkromeç giriş milini yeni hıza getirir (giriş mili
   * ataleti küçüktür, enerjisi ihmal edilir); tekerlek hızları korunur.
   * Debriyaj bağlıyken vites değişirse debriyaj, motor ile yeni giriş hızı
   * eşitlenene kadar kayar (gerçek araçtaki debriyajsız vites atma gibi).
   */
  setGear(gear: number): void {
    if (gear === this.gearIndex) return;
    if (gear !== 0) this.gearRatio(gear); // geçerlilik denetimi
    if (gear === 0) this.inputShaftSpeed = this.computeInputSpeed(this.gearIndex);
    this.gearIndex = gear;
    this.assembly = this.assemble(gear);
    if (gear !== 0) this.inputShaftSpeed = this.computeInputSpeed(gear);
  }

  /** Şanzıman çıkış hızı (tekerleklerden), rad/s. */
  outputShaftSpeed(): number {
    const p = this.params;
    const cf = 0.5 * (this.wheelSpeeds[FL]! + this.wheelSpeeds[FR]!);
    const cr = 0.5 * (this.wheelSpeeds[RL]! + this.wheelSpeeds[RR]!);
    const fprop = (p.frontAxle?.finalDriveRatio ?? 0) * cf;
    const rprop = (p.rearAxle?.finalDriveRatio ?? 0) * cr;
    switch (p.layout) {
      case 'RWD': return rprop;
      case 'FWD': return fprop;
      case 'AWD': {
        const a = p.centerDifferential!.frontTorqueFraction;
        return a * fprop + (1 - a) * rprop;
      }
    }
  }

  private computeInputSpeed(gear: number): number {
    return gear === 0 ? this.inputShaftSpeed : this.gearRatio(gear) * this.outputShaftSpeed();
  }

  /** Debriyaj kapasitesi, N·m. */
  clutchCapacity(pedal: number): number {
    const c = this.params.clutch;
    const e = Math.min(Math.max((c.disengagedAbove - pedal) / (c.disengagedAbove - c.engagedBelow), 0), 1);
    return c.maxTorque * e;
  }

  /**
   * Bir fizik adımı.
   * @param wheelTorques Tekerleklere dışarıdan etkiyen torklar (lastik, yük), N·m, [FL, FR, RL, RR].
   */
  step(dt: number, inputs: DrivetrainInputs, wheelTorques: ArrayLike<number>): void {
    const a = this.assembly;
    const p = this.params;
    const n = a.n, off = a.wheelOffset;
    const u = this.u[n] ?? (this.u[n] = new Float64Array(n));
    const tau = this.tau[n] ?? (this.tau[n] = new Float64Array(n));

    this.writeVelocities(u, 0);
    for (let w = 0; w < 4; w++) this.wheelSpeedsBefore[w] = this.wheelSpeeds[w]!;

    tau.fill(0);
    this.beginStep(inputs, u, 0);
    this.addGeneralizedForces(inputs, tau, 0);
    for (let w = 0; w < 4; w++) tau[off + w] = tau[off + w]! + wheelTorques[w]!;

    a.solver.applyGeneralizedTorque(u, tau, dt);
    this.lastSolve = a.solver.solve(u, dt);

    this.readVelocities(u, 0, dt, a.solver.lambdas, 0);
    for (let w = 0; w < 4; w++) {
      this.wheelDriveTorques[w] = (p.wheelInertia[w]! * (this.wheelSpeeds[w]! - this.wheelSpeedsBefore[w]!)) / dt - wheelTorques[w]!;
    }
  }

  // ---- Dış çözücüye gömme (araç modeli) ----

  /** Güncel vitesin sistemi (rotorlar, sürtünme elemanları). Vites değişince değişir. */
  get system(): DrivetrainSystem {
    return this.assembly;
  }

  /** Durumu genelleştirilmiş hız vektörüne yazar: u[offset … offset+n). */
  writeVelocities(u: Float64Array, offset: number): void {
    const a = this.assembly;
    u[offset] = this.engineSpeed;
    if (a.gear === 0) u[offset + 1] = this.inputShaftSpeed;
    for (let w = 0; w < 4; w++) u[offset + a.wheelOffset + w] = this.wheelSpeeds[w]!;
  }

  /** Adım başı: sürtünme kapasiteleri ve yön bilgileri (u: adım başı hızlar). */
  beginStep(inputs: DrivetrainInputs, u: Float64Array, offset: number): void {
    const a = this.assembly;
    this.engineFrictionCap = Math.max(inputs.engineFrictionCapacity, 0);
    this.clutchCap = this.clutchCapacity(inputs.clutchPedal);
    this.carrierSpeedFront = dotAt(a.frontCarrierRow, u, offset);
    this.carrierSpeedRear = dotAt(a.rearCarrierRow, u, offset);
    this.outputSpeed = dotAt(a.outputRow, u, offset);
    this.inputSpeed = dotAt(a.inputRow, u, offset);
  }

  /** Motor torku ve viskoz kayıp: tau[offset …] += (beginStep'ten sonra). */
  addGeneralizedForces(inputs: DrivetrainInputs, tau: Float64Array, offset: number): void {
    const a = this.assembly;
    tau[offset] = tau[offset]! + inputs.engineDriveTorque;
    const visc = -this.params.gearbox.viscousDrag * this.inputSpeed;
    for (let i = 0; i < a.n; i++) tau[offset + i] = tau[offset + i]! + a.inputRow[i]! * visc;
  }

  /**
   * Adım sonu: çözülen hızları duruma yazar.
   * @param lambdas Çözücü itmeleri; aktarma organı elemanları `lambdaOffset`'ten başlar.
   */
  readVelocities(u: Float64Array, offset: number, dt: number, lambdas: Float64Array, lambdaOffset: number): void {
    const a = this.assembly;
    this.engineSpeed = u[offset]!;
    for (let w = 0; w < 4; w++) {
      const omega = u[offset + a.wheelOffset + w]!;
      this.wheelSpeeds[w] = omega;
      this.wheelAngles[w] = this.wheelAngles[w]! + omega * dt;
    }
    this.inputShaftSpeed = a.gear === 0 ? u[offset + 1]! : dotAt(a.inputRow, u, offset);
    this.clutchTorque = -lambdas[lambdaOffset + a.clutchIndex]! / dt;
    this.engineFrictionTorque = lambdas[lambdaOffset + a.engineFrictionIndex]! / dt;
  }

  /** Bütün dönen parçaların kinetik enerjisi, J (½ uᵀ M u). */
  kineticEnergy(): number {
    const p = this.params;
    let e = 0.5 * p.engineInertia * this.engineSpeed ** 2;
    for (let w = 0; w < 4; w++) e += 0.5 * p.wheelInertia[w]! * this.wheelSpeeds[w]! ** 2;
    const out = this.outputShaftSpeed();
    const cf = 0.5 * (this.wheelSpeeds[FL]! + this.wheelSpeeds[FR]!);
    const cr = 0.5 * (this.wheelSpeeds[RL]! + this.wheelSpeeds[RR]!);
    const input = this.gearIndex === 0 ? this.inputShaftSpeed : this.gearRatio() * out;
    e += 0.5 * p.gearbox.inputInertia * input ** 2;
    e += 0.5 * p.gearbox.outputInertia * out ** 2;
    if (p.frontAxle && p.layout !== 'RWD') e += 0.5 * p.frontAxle.carrierInertia * cf ** 2;
    if (p.rearAxle && p.layout !== 'FWD') e += 0.5 * p.rearAxle.carrierInertia * cr ** 2;
    return e;
  }

  // -------------------------------------------------------------------------

  private assemble(gear: number): Assembly {
    const p = this.params;
    const neutral = gear === 0;
    const n = neutral ? 6 : 5;
    const off = neutral ? 2 : 1;
    const ig = neutral ? 0 : this.gearRatio(gear);

    const row = (): Float64Array => new Float64Array(n);
    const eng = row(); eng[0] = 1;
    const wheel = (w: number): Float64Array => { const r = row(); r[off + w] = 1; return r; };
    const frontCarrier = row(); frontCarrier[off + FL] = 0.5; frontCarrier[off + FR] = 0.5;
    const rearCarrier = row(); rearCarrier[off + RL] = 0.5; rearCarrier[off + RR] = 0.5;
    const iF = p.frontAxle?.finalDriveRatio ?? 0, iR = p.rearAxle?.finalDriveRatio ?? 0;
    const frontProp = scale(frontCarrier, iF), rearProp = scale(rearCarrier, iR);
    const alpha = p.layout === 'AWD' ? p.centerDifferential!.frontTorqueFraction : p.layout === 'FWD' ? 1 : 0;
    const output = add(scale(frontProp, alpha), scale(rearProp, 1 - alpha));

    let input: Float64Array;
    if (neutral) { input = row(); input[1] = 1; }
    else input = scale(output, ig);

    // ---- Kütle matrisi M = Σ J gᵀg ----
    const rotors: Rotor[] = [
      { name: 'engine', inertia: p.engineInertia, row: eng, axis: 'engine' },
      { name: 'gearbox-input', inertia: p.gearbox.inputInertia, row: input, axis: 'engine' },
      { name: 'gearbox-output', inertia: p.gearbox.outputInertia, row: output, axis: 'engine' },
    ];
    if (p.layout !== 'RWD') rotors.push({ name: 'front-carrier', inertia: p.frontAxle!.carrierInertia, row: frontCarrier, axis: 'axle' });
    if (p.layout !== 'FWD') rotors.push({ name: 'rear-carrier', inertia: p.rearAxle!.carrierInertia, row: rearCarrier, axis: 'axle' });
    for (let w = 0; w < 4; w++) rotors.push({ name: `wheel-${w}`, inertia: p.wheelInertia[w]!, row: wheel(w), axis: w as 0 | 1 | 2 | 3 });
    const M = new Float64Array(n * n);
    for (const r of rotors) {
      const g = r.row;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) M[i * n + j] = M[i * n + j]! + r.inertia * g[i]! * g[j]!;
    }

    // ---- Sürtünme elemanları ----
    const els: FrictionElement[] = [];
    const engineFrictionIndex = els.length;
    els.push({ name: 'engine-friction', row: eng, capacity: () => this.engineFrictionCap });
    const clutchIndex = els.length;
    els.push({ name: 'clutch', row: sub(eng, input), capacity: () => this.clutchCap });

    // Debriyajın girişe ilettiği tork (işaretli), güncel itmeden.
    const clutchTorqueOf = (lam: Float64Array, dt: number): number => -lam[clutchIndex]! / dt;

    // Yüke bağlı dişli kaybı, güç akış yönüne göre (η: toplam mekanik verim):
    //   çekiş (motor → tekerlek): tekerleğe η·T ulaşır → kayıp (1 − η)·|T_d|
    //   motor freni (tekerlek → motor): motora T ulaşması için tekerlek T/η
    //   vermelidir → kayıp (1/η − 1)·|T_d|
    // Yön, adım başındaki giriş mili hızı ile debriyaj torkunun işaretinden.
    const eta = neutral ? 1 : p.gearbox.efficiency * this.finalEfficiency(alpha);
    els.push({
      name: 'driveline-loss',
      row: input,
      capacity: (lam, dt) => {
        const tc = clutchTorqueOf(lam, dt);
        const factor = tc * this.inputSpeed >= 0 ? 1 - eta : 1 / eta - 1;
        return p.gearbox.dragTorque + factor * Math.abs(tc);
      },
    });

    // Eksen diferansiyelleri (yalnızca tahrikli eksenler)
    const axleDiff = (name: string, axle: AxleParams, l: number, r: number, share: number, carrier: () => number): void => {
      if (axle.differential.type === 'open') return;
      // Satır ½(e_sol − e_sağ): λ itmesi tekerlek torkları arasında tam λ fark
      // yaratır, böylece kapasite doğrudan T_yavaş − T_hızlı sınırıdır.
      const g = scale(sub(wheel(l), wheel(r)), 0.5);
      els.push({
        name,
        row: g,
        capacity: (lam, dt) => lockingCapacity(axle.differential, ig * axle.finalDriveRatio * share * clutchTorqueOf(lam, dt), carrier()),
      });
    };
    if (p.layout !== 'RWD') axleDiff('front-diff', p.frontAxle!, FL, FR, alpha, () => this.carrierSpeedFront);
    if (p.layout !== 'FWD') axleDiff('rear-diff', p.rearAxle!, RL, RR, 1 - alpha, () => this.carrierSpeedRear);

    if (p.layout === 'AWD' && p.centerDifferential!.differential.type !== 'open') {
      const cd = p.centerDifferential!.differential;
      els.push({
        name: 'center-diff',
        // Aynı kural: kapasite, ön ve arka şaft torkları arasındaki fark sınırıdır.
        row: scale(sub(frontProp, rearProp), 0.5),
        capacity: (lam, dt) => lockingCapacity(cd, ig * clutchTorqueOf(lam, dt), this.outputSpeed),
      });
    }

    return {
      gear,
      n,
      wheelOffset: off,
      solver: new FrictionSolver(M, n, els),
      rotors,
      elements: els,
      massMatrix: M,
      inputRow: input,
      frontCarrierRow: frontCarrier,
      rearCarrierRow: rearCarrier,
      outputRow: output,
      clutchIndex,
      engineFrictionIndex,
    };
  }

  private finalEfficiency(alpha: number): number {
    const p = this.params;
    const f = p.frontAxle?.finalDriveEfficiency ?? 1, r = p.rearAxle?.finalDriveEfficiency ?? 1;
    return alpha * f + (1 - alpha) * r;
  }
}

function dotAt(row: Float64Array, u: Float64Array, offset: number): number {
  let s = 0;
  for (let i = 0; i < row.length; i++) s += row[i]! * u[offset + i]!;
  return s;
}
function scale(a: Float64Array, s: number): Float64Array {
  return a.map((x) => x * s);
}
function add(a: Float64Array, b: Float64Array): Float64Array {
  return a.map((x, i) => x + b[i]!);
}
function sub(a: Float64Array, b: Float64Array): Float64Array {
  return a.map((x, i) => x - b[i]!);
}

export function validateDrivetrain(p: DrivetrainParams): void {
  const pos = (k: string, v: number): void => {
    if (!(v > 0) || !Number.isFinite(v)) throw new Error(`Drivetrain.${k} kesin pozitif olmalı (${v})`);
  };
  pos('engineInertia', p.engineInertia);
  pos('clutch.maxTorque', p.clutch.maxTorque);
  pos('gearbox.inputInertia', p.gearbox.inputInertia);
  pos('gearbox.outputInertia', p.gearbox.outputInertia);
  p.wheelInertia.forEach((j, i) => pos(`wheelInertia[${i}]`, j));
  if (!(p.clutch.engagedBelow < p.clutch.disengagedAbove)) throw new Error('clutch.engagedBelow < disengagedAbove olmalı');
  if (!(p.gearbox.efficiency > 0 && p.gearbox.efficiency <= 1)) throw new Error('gearbox.efficiency (0, 1] olmalı');
  if (p.gearbox.ratios.length === 0) throw new Error('en az bir ileri vites gerekli');
  p.gearbox.ratios.forEach((r, i) => pos(`gearbox.ratios[${i}]`, r));
  if (!(p.gearbox.reverseRatio < 0)) throw new Error('gearbox.reverseRatio negatif olmalı');
  if (!(p.gearbox.dragTorque >= 0 && p.gearbox.viscousDrag >= 0)) throw new Error('sürüklenme değerleri ≥ 0 olmalı');
  const needFront = p.layout !== 'RWD', needRear = p.layout !== 'FWD';
  for (const [name, axle, need] of [['frontAxle', p.frontAxle, needFront], ['rearAxle', p.rearAxle, needRear]] as const) {
    if (!need) continue;
    if (!axle) throw new Error(`${p.layout} için ${name} gerekli`);
    pos(`${name}.finalDriveRatio`, axle.finalDriveRatio);
    pos(`${name}.carrierInertia`, axle.carrierInertia);
    if (!(axle.finalDriveEfficiency > 0 && axle.finalDriveEfficiency <= 1)) throw new Error(`${name}.finalDriveEfficiency (0, 1] olmalı`);
    validateDifferential(axle.differential);
  }
  if (p.layout === 'AWD') {
    const c = p.centerDifferential;
    if (!c) throw new Error('AWD için centerDifferential gerekli');
    if (!(c.frontTorqueFraction > 0 && c.frontTorqueFraction < 1)) throw new Error('frontTorqueFraction (0, 1) olmalı');
    validateDifferential(c.differential);
  }
}
