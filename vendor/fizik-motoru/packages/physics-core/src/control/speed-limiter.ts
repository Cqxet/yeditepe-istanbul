/**
 * Elektronik hız sınırlayıcı (Aşama 9). Motor gazını keser; frene dokunmaz.
 *
 * Algılayıcı: tekerlek hızları (TCS ile aynı ilke; tahriksiz tekerleklerin
 * en hızlısı, dört çekerde en yavaş tekerlek). Aracın gerçek hızını bilmez.
 *
 *   e = v_tahmin − v_max
 *   gaz çarpanı = clamp(1 − k_p·max(e, 0) − k_i·∫e, 0, 1),   e > −b iken
 *   ∫e anti-windup: 0 ≤ ∫e ≤ 1/k_i ve gaz tamamen kesikken büyütülmez
 * Sürekli durumda e = 0 olur (integral, sınır hızı tutan gazı bulur).
 * b (yaklaşma bandı) altında çarpan 1'dir ve integral sıfırlanır: sınırın
 * altındaki sürüşte sınırlayıcı hiç devreye girmez.
 */

export interface SpeedLimiterParams {
  /** Sınır hız, m/s. */
  readonly maxSpeed: number;
  /** Oransal kazanç, 1/(m/s). */
  readonly kp: number;
  /** İntegral kazanç, 1/(m). */
  readonly ki: number;
  /** Denetimin devreye girdiği yaklaşma bandı, m/s (v > v_max − b). */
  readonly band: number;
  readonly sampleRate: number;
}

export function validateSpeedLimiter(p: SpeedLimiterParams): void {
  for (const [k, v] of Object.entries(p)) if (!(typeof v === 'number' && v >= 0 && Number.isFinite(v))) throw new Error(`Hız sınırlayıcı: ${k} ≥ 0 olmalı (${v})`);
  if (!(p.maxSpeed > 0) || !(p.sampleRate > 0)) throw new Error('Hız sınırlayıcı: maxSpeed ve sampleRate > 0 olmalı');
}

export class SpeedLimiter {
  readonly params: SpeedLimiterParams;
  enabled = true;
  throttleFactor = 1;
  speedEstimate = 0;
  private integral = 0;
  private timer = 0;

  constructor(params: SpeedLimiterParams) {
    validateSpeedLimiter(params);
    this.params = params;
  }

  get active(): boolean {
    return this.enabled && this.throttleFactor < 0.999;
  }

  reset(): void {
    this.throttleFactor = 1;
    this.integral = 0;
    this.timer = 0;
  }

  step(dt: number, wheelSpeed: ArrayLike<number>, radius: ArrayLike<number>, driven: readonly boolean[]): void {
    const p = this.params;
    if (!this.enabled) { this.reset(); return; }
    this.timer += dt;
    const Ts = 1 / p.sampleRate;
    if (this.timer < Ts - 1e-12) return;
    const T = this.timer;
    this.timer = 0;
    let free = -Infinity, slowest = Infinity;
    for (let i = 0; i < 4; i++) {
      const v = wheelSpeed[i]! * radius[i]!;
      slowest = Math.min(slowest, v);
      if (!driven[i]) free = Math.max(free, v);
    }
    const v = Number.isFinite(free) ? free : slowest;
    this.speedEstimate = v;
    const e = v - p.maxSpeed;
    if (e < -p.band) { this.integral = 0; this.throttleFactor = 1; return; }
    const iMax = p.ki > 0 ? 1 / p.ki : 0;
    // Koşullu integral: gaz zaten tamamen kesikken (ör. yokuş aşağı) integral
    // büyütülmez; böylece hız sınırın altına inince gaz hemen geri gelir.
    const saturated = 1 - p.kp * Math.max(e, 0) - p.ki * this.integral <= 0;
    if (!(saturated && e > 0)) this.integral = Math.min(Math.max(0, this.integral + e * T), iMax);
    this.throttleFactor = Math.min(Math.max(1 - p.kp * Math.max(e, 0) - p.ki * this.integral, 0), 1);
  }
}
