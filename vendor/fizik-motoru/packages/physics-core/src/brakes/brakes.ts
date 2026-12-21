/**
 * Hidrolik fren sistemi: pedaldan tekerlek fren torkuna (MASTER_PROMPT §8).
 *
 *   pedal kuvveti   F_p = girdi · F_p,maks
 *   servo çıkışı    F_s = min(F_p · oran_pedal · kazanç, F_doyma)       (vakum servosu doyması)
 *   ana silindir    tandem (sokak):  P_ön = P_arka = F_s / A_as       (iki devre seri pistonla aynı basınçta)
 *                   çift + denge çubuğu (yarış): P_ön = f·F_s/A_ön,  P_arka = (1 − f)·F_s/A_arka
 *   oran valfi      P_arka = P                       (P ≤ P_diz)
 *                          = P_diz + e·(P − P_diz)   (P > P_diz)
 *   hat gecikmesi   τ dP/dt = P_as − P               (ana silindirden hidrolik üniteye; sıvı ve hortum
 *                                                     esnekliği; kesin üstel ayrıklaştırma). ABS/TCS valfleri
 *                                                     kalipere yakındır: modülatör çıkışı kaliper basıncıdır.
 *   kaliper         F_sıkma = P · A_piston,taraf
 *   fren torku      T = 2 · μ_balata(T_disk) · F_sıkma · r_etkin     (iki sürtünme yüzeyi)
 *                   r_etkin = D_disk/2 − h_balata/2
 *
 * Fren torku çözücüde (PGS) tekerleğin gövdeye göre dönüş satırına
 * kapasitesi T olan bir sürtünme elemanı olarak girer: kilitlenme ve
 * kayma geçişi titreşimsizdir (ADR-012).
 *
 * Isıl model (disk başına toplu kütle):
 *   m c dT/dt = P_sürtünme − h(v)·A·(T − T_ortam) − ε σ A (T⁴ − T_ortam⁴)
 *   h(v) = h₀ + h₁ · v^0.8   (zorlanmış taşınım; v araç hızı)
 * Sürtünme gücünün tamamı diske yazılır (balata payı ihmal; bilinen yaklaşım).
 * Balata aşınması enerjiyle orantılı (Archard benzeri):
 *   Δkalınlık = k_aşınma · E_sürtünme
 * Balata sürtünmesi μ(T) tablosu sıcaklıkta düşer: fren "fade"i.
 */
import { Table1D } from '../math/table1d.ts';

const STEFAN_BOLTZMANN = 5.670374419e-8;

export interface BrakeCornerParams {
  /** Tek pistonun çapı, m. */
  readonly pistonDiameter: number;
  /** Bir taraftaki piston sayısı (karşılıklı kaliperde her iki tarafta bu kadar; yüzer kaliperde tek taraf). */
  readonly pistonsPerSide: number;
  readonly discOuterDiameter: number;
  /** Balatanın radyal yüksekliği, m. */
  readonly padHeight: number;
  /** Balata–disk sürtünme katsayısı, disk sıcaklığına (K) göre. */
  readonly padFriction: Table1D;
  readonly discMass: number;
  /** Disk malzemesinin özgül ısısı, J/(kg·K) (dökme demir ≈ 460). */
  readonly discSpecificHeat: number;
  /** Taşınım ve ışınım alanı, m². */
  readonly discCoolingArea: number;
  readonly convection: { readonly h0: number; readonly h1: number };
  readonly emissivity: number;
  /** Yeni balata kalınlığı, m. */
  readonly padThickness: number;
  /** Aşınma: m / J (sürtünme enerjisi başına kalınlık kaybı). */
  readonly padWearRate: number;
}

export type MasterCylinder =
  | { readonly kind: 'tandem'; readonly diameter: number }
  /** balanceBar: servo çıkışının ön ana silindire giden payı (0..1). */
  | { readonly kind: 'dual'; readonly frontDiameter: number; readonly rearDiameter: number; readonly balanceBar: number };

export interface BrakeSystemParams {
  readonly maxPedalForce: number;
  readonly pedalRatio: number;
  readonly booster: { readonly gain: number; readonly maxOutputForce: number };
  readonly masterCylinder: MasterCylinder;
  /** Arka devre oran valfi; null: yok. */
  readonly proportioningValve: { readonly kneePressure: number; readonly slope: number } | null;
  /** Hidrolik hat zaman sabiti, s. */
  readonly lineTimeConstant: number;
  readonly front: BrakeCornerParams;
  readonly rear: BrakeCornerParams;
  /** El freni: arka tekerlek başına en büyük tork, N·m (mekanik). */
  readonly handbrakeMaxTorque: number;
}

export function pistonArea(c: BrakeCornerParams): number {
  return c.pistonsPerSide * Math.PI * c.pistonDiameter ** 2 / 4;
}

export function effectiveRadius(c: BrakeCornerParams): number {
  return c.discOuterDiameter / 2 - c.padHeight / 2;
}

/** Fren torku / hat basıncı, N·m/Pa (μ verilen değerde). */
export function torquePerPressure(c: BrakeCornerParams, mu: number): number {
  return 2 * mu * pistonArea(c) * effectiveRadius(c);
}

export function validateBrakes(p: BrakeSystemParams): void {
  const pos: Array<[string, number]> = [
    ['maxPedalForce', p.maxPedalForce], ['pedalRatio', p.pedalRatio], ['booster.gain', p.booster.gain],
    ['booster.maxOutputForce', p.booster.maxOutputForce], ['lineTimeConstant', p.lineTimeConstant],
  ];
  const mc = p.masterCylinder;
  if (mc.kind === 'tandem') pos.push(['masterCylinder.diameter', mc.diameter]);
  else {
    pos.push(['masterCylinder.frontDiameter', mc.frontDiameter], ['masterCylinder.rearDiameter', mc.rearDiameter]);
    if (!(mc.balanceBar >= 0 && mc.balanceBar <= 1)) throw new Error('Fren: balanceBar [0, 1] aralığında olmalı');
  }
  for (const [k, v] of pos) if (!(v > 0) || !Number.isFinite(v)) throw new Error(`Fren: ${k} kesin pozitif olmalı (${v})`);
  if (!(p.handbrakeMaxTorque >= 0)) throw new Error('Fren: handbrakeMaxTorque ≥ 0 olmalı');
  if (p.proportioningValve && !(p.proportioningValve.slope >= 0 && p.proportioningValve.slope <= 1 && p.proportioningValve.kneePressure >= 0)) {
    throw new Error('Fren: oran valfi eğimi [0, 1], diz basıncı ≥ 0 olmalı');
  }
  for (const [axle, c] of [['ön', p.front], ['arka', p.rear]] as const) {
    const vals: Array<[string, number]> = [
      ['pistonDiameter', c.pistonDiameter], ['pistonsPerSide', c.pistonsPerSide], ['discOuterDiameter', c.discOuterDiameter],
      ['padHeight', c.padHeight], ['discMass', c.discMass], ['discSpecificHeat', c.discSpecificHeat], ['discCoolingArea', c.discCoolingArea],
      ['padThickness', c.padThickness],
    ];
    for (const [k, v] of vals) if (!(v > 0) || !Number.isFinite(v)) throw new Error(`Fren (${axle}): ${k} kesin pozitif olmalı (${v})`);
    if (!(effectiveRadius(c) > 0)) throw new Error(`Fren (${axle}): balata yüksekliği disk yarıçapından büyük`);
    if (!(c.emissivity >= 0 && c.emissivity <= 1)) throw new Error(`Fren (${axle}): emissivity [0, 1]`);
    if (!(c.padWearRate >= 0) || !(c.convection.h0 >= 0) || !(c.convection.h1 >= 0)) throw new Error(`Fren (${axle}): aşınma ve taşınım ≥ 0 olmalı`);
  }
}

/** Fren sistemi durumu: hat basınçları, disk sıcaklıkları, balata kalınlıkları. */
export class BrakeSystem {
  readonly params: BrakeSystemParams;
  /** Tekerlek başına hat basıncı (gecikme sonrası), Pa. [FL, FR, RL, RR] */
  readonly pressure = new Float64Array(4);
  /** Disk sıcaklığı, K. */
  readonly discTemperature = new Float64Array(4);
  readonly padThickness = new Float64Array(4);
  /** Disk başına toplam sürtünme enerjisi, J. */
  readonly energy = new Float64Array(4);
  /** Son adımın fren torku kapasitesi (el freni dahil), N·m. */
  readonly torqueCapacity = new Float64Array(4);
  /** Sürücünün hidrolik üniteye ulaşan devre basıncı (gecikmeli, ABS/TCS öncesi), Pa. */
  readonly driverPressure = new Float64Array(4);

  constructor(params: BrakeSystemParams, initialTemperature: number) {
    validateBrakes(params);
    this.params = params;
    this.discTemperature.fill(initialTemperature);
    for (let i = 0; i < 4; i++) this.padThickness[i] = this.corner(i).padThickness;
  }

  corner(i: number): BrakeCornerParams {
    return i < 2 ? this.params.front : this.params.rear;
  }

  /** Pedal girdisinden (0..1) ön ve arka devre basınçları, Pa (kararlı durum). */
  circuitPressures(pedal: number, out: { front: number; rear: number }): { front: number; rear: number } {
    const p = this.params;
    const f = Math.min(Math.max(pedal, 0), 1) * p.maxPedalForce * p.pedalRatio;
    const servo = Math.min(f * p.booster.gain, p.booster.maxOutputForce);
    const mc = p.masterCylinder;
    let rear: number;
    if (mc.kind === 'tandem') {
      out.front = rear = servo / (Math.PI * mc.diameter ** 2 / 4);
    } else {
      out.front = (mc.balanceBar * servo) / (Math.PI * mc.frontDiameter ** 2 / 4);
      rear = ((1 - mc.balanceBar) * servo) / (Math.PI * mc.rearDiameter ** 2 / 4);
    }
    const v = p.proportioningValve;
    if (v && rear > v.kneePressure) rear = v.kneePressure + v.slope * (rear - v.kneePressure);
    out.rear = rear;
    return out;
  }

  private readonly cp = { front: 0, rear: 0 };

  /** Sürücü devre basınçlarını hat gecikmesiyle ilerletir (ABS/TCS bunları kaliper basıncına çevirir). */
  updateDriver(pedal: number, dt: number): void {
    const c = this.circuitPressures(pedal, this.cp);
    const k = 1 - Math.exp(-dt / this.params.lineTimeConstant);
    const d = this.driverPressure;
    for (let i = 0; i < 4; i++) d[i] = d[i]! + ((i < 2 ? c.front : c.rear) - d[i]!) * k;
  }

  /**
   * Kaliper basınçlarını ayarlar ve fren torku kapasitelerini hesaplar.
   * @param caliper tekerlek başına kaliper basıncı (Pa): ABS yoksa sürücü basıncı.
   */
  updatePressure(caliper: ArrayLike<number>, handbrake: number): void {
    const hb = Math.min(Math.max(handbrake, 0), 1) * this.params.handbrakeMaxTorque;
    for (let i = 0; i < 4; i++) {
      const P = Math.max(caliper[i]!, 0);
      this.pressure[i] = P;
      const c = this.corner(i);
      const mu = this.padThickness[i]! > 0 ? c.padFriction.evaluate(this.discTemperature[i]!) : 0;
      this.torqueCapacity[i] = torquePerPressure(c, mu) * P + (i >= 2 ? hb : 0);
    }
  }

  /**
   * Bir adımda diske giren sürtünme gücü ve soğuma. Sıcaklıklar kesin
   * olmayan açık Euler ile ilerler: disk ısıl zaman sabiti yüzlerce saniye,
   * dt = 4 ms (kararlılık payı çok büyük).
   * @param power disk başına sürtünme gücü, W. @param speed araç hızı, m/s.
   */
  updateThermal(power: ArrayLike<number>, speed: number, ambient: number, dt: number): void {
    const vf = Math.pow(Math.abs(speed), 0.8);
    for (let i = 0; i < 4; i++) {
      const c = this.corner(i);
      const T = this.discTemperature[i]!;
      const P = Math.max(power[i]!, 0);
      const conv = (c.convection.h0 + c.convection.h1 * vf) * c.discCoolingArea * (T - ambient);
      const rad = c.emissivity * STEFAN_BOLTZMANN * c.discCoolingArea * (T ** 4 - ambient ** 4);
      this.discTemperature[i] = T + (dt * (P - conv - rad)) / (c.discMass * c.discSpecificHeat);
      this.energy[i] = this.energy[i]! + P * dt;
      this.padThickness[i] = Math.max(0, this.padThickness[i]! - c.padWearRate * P * dt);
    }
  }
}
