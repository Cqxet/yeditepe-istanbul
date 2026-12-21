/**
 * ABS: kilitlenme önleyici fren denetleyicisi. Fren modelinden ayrı bir
 * modüldür (MASTER_PROMPT §8): girdisi tekerlek hızları ve sürücü basıncı,
 * çıktısı tekerlek başına hedef hat basıncıdır.
 *
 * Gerçek bir ABS gibi YALNIZCA tekerlek hızı algılayıcılarını kullanır;
 * aracın gerçek hızını bilmez. Referans hız tahmini:
 *   v_ref = en hızlı tekerleğin çevresel hızı; ancak bir örneklemede
 *   en çok a_düş·T_s kadar düşebilir (bütün tekerlekler kilitlense de
 *   tahmin araçla birlikte yavaşlar) ve ABS frenlemesi sürerken en çok
 *   a_yüksel·T_s kadar yükselebilir (frende araç hızlanamaz; karkas geri
 *   yaylanmasıyla araçtan hızlı dönen bir tekerlek tahmini şişirmez).
 *
 * Denetim (örnekleme frekansında, tekerlek başına):
 *   kayma s = (v_ref − ω·R)/v_ref,  tekerlek yavaşlaması a_w = −d(ωR)/dt
 *   s > s_üst                → BOŞALT (−R_boşalt); boşaltmaya girerken basınç P_kilit olarak saklanır
 *   a_w > a_eşik             → TUT (kayma büyümeden önce erken uyarı)
 *   s < s_alt                → DOLDUR: P < k·P_kilit iken hızlı (R_hızlı), sonra yavaş (R_doldur)
 *   arada                    → TUT
 * Bu, ticari ABS'lerin "boşalt–tut–kademeli doldur" çevriminin sade bir
 * biçimidir. Modülatör basıncı hiçbir zaman sürücü basıncını aşmaz.
 * v_ref < v_min olduğunda (durmaya yakın) ABS devreden çıkar.
 */

export interface AbsParams {
  /** Denetim örnekleme frekansı, Hz. */
  readonly sampleRate: number;
  readonly slipUpper: number;
  readonly slipLower: number;
  /** Tekerlek çevresel yavaşlama eşiği, m/s². */
  readonly wheelDecelThreshold: number;
  /** Basınç boşaltma ve doldurma hızları, Pa/s. */
  readonly dumpRate: number;
  readonly buildRate: number;
  /** Kilit basıncının rebuildFraction katına kadar hızlı doldurma, Pa/s. */
  readonly buildRateFast: number;
  readonly rebuildFraction: number;
  /** Referans hız tahmininin en büyük düşüş ve (ABS frenlemesinde) yükseliş ivmesi, m/s². */
  readonly referenceDecelLimit: number;
  readonly referenceAccelLimit: number;
  /** Bu referans hızın altında ABS devre dışı, m/s. */
  readonly minSpeed: number;
}

export type AbsMode = 'off' | 'build' | 'hold' | 'dump';

export function validateAbs(p: AbsParams): void {
  for (const [k, v] of Object.entries(p)) if (!(typeof v === 'number' && v > 0 && Number.isFinite(v))) throw new Error(`ABS: ${k} kesin pozitif olmalı (${v})`);
  if (!(p.slipLower < p.slipUpper && p.slipUpper < 1)) throw new Error('ABS: 0 < slipLower < slipUpper < 1 olmalı');
  if (!(p.rebuildFraction < 1)) throw new Error('ABS: rebuildFraction (0, 1) aralığında olmalı');
}

export class Abs {
  readonly params: AbsParams;
  enabled = true;
  /** Referans (tahmini) araç hızı, m/s. */
  referenceSpeed = 0;
  /** Modülatör çıkış basıncı, Pa. */
  readonly pressure = new Float64Array(4);
  readonly mode: AbsMode[] = ['off', 'off', 'off', 'off'];
  /** Son örneklemedeki kayma tahmini. */
  readonly slip = new Float64Array(4);
  private readonly prevWheel = new Float64Array(4);
  private readonly lockPressure = new Float64Array(4);
  private sampleTimer = 0;
  private initialized = false;

  constructor(params: AbsParams) {
    validateAbs(params);
    this.params = params;
  }

  /** ABS devrede mi (en az bir tekerlek modülasyonda)? */
  get active(): boolean {
    return this.mode.some((m) => m !== 'off');
  }

  reset(): void {
    this.referenceSpeed = 0;
    this.pressure.fill(0);
    this.lockPressure.fill(0);
    this.mode.fill('off');
    this.sampleTimer = 0;
    this.initialized = false;
  }

  /**
   * @param wheelSpeed tekerlek dönüş hızları (gövdeye göre), rad/s
   * @param radius etkin yuvarlanma yarıçapları, m
   * @param driver sürücü hat basınçları, Pa
   * @param out hedef basınçlar, Pa
   */
  step(dt: number, wheelSpeed: ArrayLike<number>, radius: ArrayLike<number>, driver: ArrayLike<number>, out: Float64Array): void {
    const p = this.params;
    if (!this.initialized) {
      for (let i = 0; i < 4; i++) this.prevWheel[i] = wheelSpeed[i]! * radius[i]!;
      this.referenceSpeed = Math.max(...Array.from(this.prevWheel));
      this.initialized = true;
    }
    this.sampleTimer += dt;
    const Ts = 1 / p.sampleRate;
    if (this.sampleTimer >= Ts - 1e-12) {
      const T = this.sampleTimer;
      this.sampleTimer = 0;
      let vmax = 0;
      for (let i = 0; i < 4; i++) vmax = Math.max(vmax, wheelSpeed[i]! * radius[i]!);
      const braking = this.mode.some((m) => m !== 'off');
      const lo = this.referenceSpeed - p.referenceDecelLimit * T;
      this.referenceSpeed = braking ? Math.min(Math.max(vmax, lo), this.referenceSpeed + p.referenceAccelLimit * T) : Math.max(vmax, lo);
      const vref = this.referenceSpeed;
      for (let i = 0; i < 4; i++) {
        const vw = wheelSpeed[i]! * radius[i]!;
        const decel = -(vw - this.prevWheel[i]!) / T;
        this.prevWheel[i] = vw;
        const s = vref > 1e-3 ? (vref - vw) / vref : 0;
        this.slip[i] = s;
        if (!this.enabled || vref < p.minSpeed || driver[i]! <= 0) { this.mode[i] = 'off'; continue; }
        const prev = this.mode[i];
        if (s > p.slipUpper) {
          if (prev !== 'dump') this.lockPressure[i] = prev === 'off' ? Math.max(driver[i]!, 0) : this.pressure[i]!;
          this.mode[i] = 'dump';
        } else if (decel > p.wheelDecelThreshold) this.mode[i] = 'hold';
        else if (s < p.slipLower) this.mode[i] = 'build';
        else this.mode[i] = 'hold';
      }
    }
    for (let i = 0; i < 4; i++) {
      const d = Math.max(driver[i]!, 0);
      let P = this.pressure[i]!;
      switch (this.mode[i]) {
        case 'off': P = d; break;
        case 'dump': P = Math.max(0, P - p.dumpRate * dt); break;
        case 'build': P = Math.min(d, P + (P < p.rebuildFraction * this.lockPressure[i]! ? p.buildRateFast : p.buildRate) * dt); break;
        case 'hold': P = Math.min(P, d); break;
      }
      this.pressure[i] = P;
      out[i] = P;
    }
  }
}
