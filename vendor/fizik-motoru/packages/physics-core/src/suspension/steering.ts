/**
 * Direksiyon: direksiyon simidi açısından yönlendirilen tekerlek açılarına.
 *
 *   δ_ort = θ_simit / oran
 * Ackermann geometrisi (arka aks merkezine göre, R dönüş yarıçapı):
 *   tan δ_iç = L/(R − T/2),  tan δ_dış = L/(R + T/2),  R = L/tan δ_ort
 * Gerçek bir bağlantı çubuğu geometrisi Ackermann'ı ancak kısmen sağlar;
 * `ackermann` oranı p ile:  δ = (1 − p)·δ_ort + p·δ_Ackermann
 * (p = 0 paralel yönlendirme, p = 1 tam Ackermann, p < 0 ters Ackermann).
 * Pozitif açı sola dönüştür (ISO 8855: z ekseni etrafında pozitif).
 */
export interface SteeringParams {
  /** Direksiyon oranı (simit açısı / ortalama tekerlek açısı). */
  readonly ratio: number;
  readonly ackermann: number;
  /** Simidin en büyük açısı (kilitten kilide yarısı), rad. */
  readonly maxSteeringWheelAngle: number;
}

/**
 * @param wheelbase L, m. @param track T (ön iz genişliği), m.
 * @returns out[0] sol, out[1] sağ tekerlek açısı, rad.
 */
export function roadWheelAngles(p: SteeringParams, steeringWheelAngle: number, wheelbase: number, track: number, out: Float64Array | number[]): void {
  const sw = Math.min(Math.max(steeringWheelAngle, -p.maxSteeringWheelAngle), p.maxSteeringWheelAngle);
  const mean = sw / p.ratio;
  if (Math.abs(mean) < 1e-9) {
    out[0] = mean;
    out[1] = mean;
    return;
  }
  const R = wheelbase / Math.tan(Math.abs(mean));
  const inner = Math.atan(wheelbase / (R - track / 2));
  const outer = Math.atan(wheelbase / (R + track / 2));
  const s = Math.sign(mean);
  // Sola dönüşte (s > 0) sol tekerlek içtedir.
  const left = s > 0 ? inner : outer, right = s > 0 ? outer : inner;
  out[0] = (1 - p.ackermann) * mean + p.ackermann * s * left;
  out[1] = (1 - p.ackermann) * mean + p.ackermann * s * right;
}

export function validateSteering(p: SteeringParams): void {
  if (!(p.ratio > 1) || !Number.isFinite(p.ratio)) throw new Error('Direksiyon oranı > 1 olmalı');
  if (!(p.ackermann >= -1 && p.ackermann <= 1.5)) throw new Error('Ackermann oranı [−1, 1.5] aralığında olmalı');
  if (!(p.maxSteeringWheelAngle > 0)) throw new Error('maxSteeringWheelAngle > 0 olmalı');
}
