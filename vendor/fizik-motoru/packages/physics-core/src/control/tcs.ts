/**
 * TCS: çekiş denetimi. Fren modelinden ve motordan ayrı bir modüldür
 * (MASTER_PROMPT §8). Yalnızca tekerlek hızlarını görür.
 *
 *   referans hız  v_ref = tahriksiz tekerleklerin ortalama çevresel hızı
 *                 (dört çekerde: en yavaş tekerlek)
 *   kayma         s_i = (ω_i·R_i − v_ref) / max(v_ref, v_min)   (tahrikli tekerlekler)
 *   motor müdahalesi: e = max_i(s_i) − s_hedef
 *                 gaz çarpanı = clamp(1 − k_p·e − k_i·∫e, 0, 1)
 *                 anti-windup: 0 ≤ ∫e ≤ 1/k_i (integral tek başına gazı tam kesebilir,
 *                 daha fazlası birikmez; büyük kalkış kaymasında integral sınırsız
 *                 büyüyüp kayma bittikten sonra gazı saniyelerce kesik tutmasın)
 *   fren müdahalesi: tek tekerlek patinajında (açık diferansiyel) hızlı
 *                 dönen tekerleğe P = k_fren·max(0, s_i − s_hedef)
 * Denetim örnekleme frekansında çalışır; çıktılar örneklemeler arasında tutulur.
 */

export interface TcsParams {
  readonly sampleRate: number;
  readonly targetSlip: number;
  /** Gaz kesme kazançları (1/kayma, 1/(kayma·s)). */
  readonly kp: number;
  readonly ki: number;
  /** Fren müdahalesi kazancı, Pa / kayma. */
  readonly brakeGain: number;
  /** Fren müdahalesinin en büyük basıncı, Pa. */
  readonly maxBrakePressure: number;
  /** Kayma paydasının alt sınırı (kalkışta tanımsızlığı önler), m/s. */
  readonly minReferenceSpeed: number;
}

export function validateTcs(p: TcsParams): void {
  for (const [k, v] of Object.entries(p)) if (!(typeof v === 'number' && v >= 0 && Number.isFinite(v))) throw new Error(`TCS: ${k} ≥ 0 olmalı (${v})`);
  if (!(p.sampleRate > 0) || !(p.minReferenceSpeed > 0)) throw new Error('TCS: sampleRate ve minReferenceSpeed > 0 olmalı');
}

export class Tcs {
  readonly params: TcsParams;
  enabled = true;
  /** Son gaz çarpanı (1: müdahale yok). */
  throttleFactor = 1;
  readonly brakePressure = new Float64Array(4);
  readonly slip = new Float64Array(4);
  private integral = 0;
  private timer = 0;

  constructor(params: TcsParams) {
    validateTcs(params);
    this.params = params;
  }

  get active(): boolean {
    return this.enabled && (this.throttleFactor < 0.999 || this.brakePressure.some((p) => p > 0));
  }

  reset(): void {
    this.throttleFactor = 1;
    this.brakePressure.fill(0);
    this.integral = 0;
    this.timer = 0;
  }

  /**
   * @param driven tahrikli tekerlek maskesi [FL, FR, RL, RR]
   */
  step(dt: number, wheelSpeed: ArrayLike<number>, radius: ArrayLike<number>, driven: readonly boolean[]): void {
    const p = this.params;
    if (!this.enabled) { this.reset(); return; }
    this.timer += dt;
    const Ts = 1 / p.sampleRate;
    if (this.timer < Ts - 1e-12) return;
    const T = this.timer;
    this.timer = 0;
    let sum = 0, n = 0, vmin = Infinity;
    for (let i = 0; i < 4; i++) {
      const v = wheelSpeed[i]! * radius[i]!;
      vmin = Math.min(vmin, v);
      if (!driven[i]) { sum += v; n++; }
    }
    const vref = n > 0 ? sum / n : vmin;
    const den = Math.max(vref, p.minReferenceSpeed);
    let worst = -Infinity;
    for (let i = 0; i < 4; i++) {
      const s = driven[i] ? (wheelSpeed[i]! * radius[i]! - vref) / den : 0;
      this.slip[i] = s;
      if (driven[i]) worst = Math.max(worst, s);
    }
    const e = worst - p.targetSlip;
    const iMax = p.ki > 0 ? 1 / p.ki : 0;
    this.integral = Math.min(Math.max(0, this.integral + e * T), iMax);
    if (e < 0 && this.integral === 0) this.throttleFactor = 1;
    else this.throttleFactor = Math.min(Math.max(1 - p.kp * Math.max(e, 0) - p.ki * this.integral, 0), 1);
    // Fren müdahalesi: aks içinde tek tekerlek patinajı (diğerinden belirgin hızlı).
    for (const [a, b] of [[0, 1], [2, 3]] as const) {
      for (const [i, j] of [[a, b], [b, a]] as const) {
        const excess = this.slip[i]! - Math.max(this.slip[j]!, p.targetSlip);
        this.brakePressure[i] = driven[i] && excess > 0 ? Math.min(p.brakeGain * excess, p.maxBrakePressure) : 0;
      }
    }
  }
}
