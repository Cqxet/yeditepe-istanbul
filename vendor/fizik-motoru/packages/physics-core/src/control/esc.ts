/**
 * ESC: elektronik denge (yalpa) denetimi (Aşama 9). Fren ve motordan ayrı
 * bir modüldür (MASTER_PROMPT §8).
 *
 * Algılayıcılar (gerçek ESC'deki gibi): yalpa hızı (gövde z ekseni
 * etrafında), direksiyon simidi açısı, tekerlek hızları. Araç hızı
 * tahmini tahriksiz tekerleklerin en hızlısıdır (TCS ile aynı ilke).
 * Yanal kayma açısı (β) tahmini YOK: denetim yalnızca yalpa hızına dayanır
 * (sadeleştirme; ticari sistemler β'yı da kestirir).
 *
 * Referans yalpa hızı, doğrusal tek iz modelinden (karakteristik hız v_ch):
 *   r_ref = v·δ / (L·(1 + v²/v_ch²)),   δ = simit açısı / oran
 * ve yolun taşıyabileceği yalpa hızıyla sınırlanır: |r_ref| ≤ a_maks / v.
 *
 * Hata e = r − r_ref; ölü bant b = b₀ + b₁·|r_ref|. |e| > b iken düzeltici
 * yalpa momenti −sign(e) yönündedir ve tek bir tekerlek frenlenir:
 *   - aşırı dönme (|r| > |r_ref|): dış ön tekerlek (en büyük moment kolu,
 *     ön tekerleğin yanal kuvvetini de azaltır);
 *   - az dönme: iç arka tekerlek; hata `understeerDelay` boyunca sürerse
 *     (direksiyon çevrilirkenki doğal gecikmeye müdahale edilmez).
 *   moment −sign(e) < 0 (saat yönü) → sağ taraf (FR / RR), aksi sol taraf.
 *   P = min(k_p·(|e| − b), P_maks)
 * Aşırı dönmede motor torku da azaltılır: gaz çarpanı = clamp(1 − k_t·(|e| − b)).
 * Basınç isteği ABS'nin girişine sürücü basıncıyla birlikte (büyüğü) verilir;
 * böylece ESC frenlemesi de kilitlenmeden korunur.
 */

export interface EscParams {
  readonly sampleRate: number;
  /** Tek iz modelinin karakteristik hızı, m/s (önden kaymaya yatkın araç). */
  readonly characteristicSpeed: number;
  /** Referans yalpa hızının tavanı için yanal ivme, m/s². */
  readonly maxLateralAcceleration: number;
  /** Ölü bant: sabit (rad/s) ve r_ref'e bağıl kısım. */
  readonly deadband: number;
  readonly deadbandRelative: number;
  /** Basınç kazancı, Pa/(rad/s). */
  readonly pressureGain: number;
  readonly maxPressure: number;
  /** Aşırı dönmede gaz kesme kazancı, 1/(rad/s). */
  readonly throttleGain: number;
  /** Bu hızın altında ESC devre dışı, m/s. */
  readonly minSpeed: number;
  /**
   * Az dönme müdahalesi için hatanın kesintisiz sürmesi gereken süre, s.
   * Direksiyon çevrilirken yalpa hızı doğal olarak referansın gerisinde
   * kalır; bu geçici gecikmede iç arka tekerleği frenlemek sonraki aşırı
   * dönmeyi büyütür.
   */
  readonly understeerDelay: number;
}

export function validateEsc(p: EscParams): void {
  for (const [k, v] of Object.entries(p)) if (!(typeof v === 'number' && v >= 0 && Number.isFinite(v))) throw new Error(`ESC: ${k} ≥ 0 olmalı (${v})`);
  for (const k of ['sampleRate', 'characteristicSpeed', 'maxLateralAcceleration', 'minSpeed'] as const) if (!(p[k] > 0)) throw new Error(`ESC: ${k} > 0 olmalı`);
}

export interface EscInputs {
  /** Gövde z ekseni etrafında yalpa hızı, rad/s (pozitif sola). */
  readonly yawRate: number;
  /** Ortalama yol tekerleği açısı, rad. */
  readonly roadWheelAngle: number;
  readonly wheelbase: number;
}

export class Esc {
  readonly params: EscParams;
  enabled = true;
  /** Fren basıncı isteği, Pa [FL, FR, RL, RR]. */
  readonly brakeRequest = new Float64Array(4);
  throttleFactor = 1;
  referenceYawRate = 0;
  yawRateError = 0;
  speedEstimate = 0;
  private timer = 0;
  private understeerTime = 0;

  constructor(params: EscParams) {
    validateEsc(params);
    this.params = params;
  }

  get active(): boolean {
    return this.enabled && (this.throttleFactor < 0.999 || this.brakeRequest.some((p) => p > 0));
  }

  reset(): void {
    this.brakeRequest.fill(0);
    this.throttleFactor = 1;
    this.referenceYawRate = 0;
    this.yawRateError = 0;
    this.timer = 0;
    this.understeerTime = 0;
  }

  step(dt: number, inp: EscInputs, wheelSpeed: ArrayLike<number>, radius: ArrayLike<number>, driven: readonly boolean[]): void {
    const p = this.params;
    if (!this.enabled) { this.reset(); return; }
    this.timer += dt;
    if (this.timer < 1 / p.sampleRate - 1e-12) return;
    const Ts = this.timer;
    this.timer = 0;
    let free = -Infinity, slowest = Infinity;
    for (let i = 0; i < 4; i++) {
      const v = wheelSpeed[i]! * radius[i]!;
      slowest = Math.min(slowest, v);
      if (!driven[i]) free = Math.max(free, v);
    }
    const v = Number.isFinite(free) ? free : slowest;
    this.speedEstimate = v;
    this.brakeRequest.fill(0);
    this.throttleFactor = 1;
    if (v < p.minSpeed) { this.referenceYawRate = 0; this.yawRateError = 0; return; }

    const linear = (v * inp.roadWheelAngle) / (inp.wheelbase * (1 + (v / p.characteristicSpeed) ** 2));
    const cap = p.maxLateralAcceleration / v;
    const rRef = Math.max(-cap, Math.min(cap, linear));
    const r = inp.yawRate;
    const e = r - rRef;
    this.referenceYawRate = rRef;
    this.yawRateError = e;
    const db = p.deadband + p.deadbandRelative * Math.abs(rRef);
    const excess = Math.abs(e) - db;
    const oversteer = Math.abs(r) > Math.abs(rRef);
    this.understeerTime = excess > 0 && !oversteer ? this.understeerTime + Ts : 0;
    if (excess <= 0) return;
    if (!oversteer && this.understeerTime < p.understeerDelay) return;
    const rightSide = e > 0; // düzeltici moment −sign(e): e > 0 → saat yönü → sağ tekerlek
    const wheel = oversteer ? (rightSide ? 1 : 0) : (rightSide ? 3 : 2);
    this.brakeRequest[wheel] = Math.min(p.pressureGain * excess, p.maxPressure);
    if (oversteer) this.throttleFactor = Math.max(0, 1 - p.throttleGain * excess);
  }
}
