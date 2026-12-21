/**
 * Hava ve sıkıştırılabilir akış bağıntıları (SI, mutlak sıcaklık K).
 */

/** Kuru havanın özgül gaz sabiti, J/(kg·K). */
export const AIR_GAS_CONSTANT = 287.05;
/** Havanın özgül ısı oranı (oda sıcaklığı). */
export const AIR_GAMMA = 1.4;

export interface AmbientConditions {
  /** Mutlak basınç, Pa. */
  readonly pressure: number;
  /** Mutlak sıcaklık, K. */
  readonly temperature: number;
}

/** ISA deniz seviyesi standart atmosferi: 101 325 Pa, 288.15 K. */
export const ISA_SEA_LEVEL: AmbientConditions = { pressure: 101_325, temperature: 288.15 };

/** İdeal gaz yoğunluğu ρ = p / (R·T), kg/m³. */
export function airDensity(pressure: number, temperature: number): number {
  return pressure / (AIR_GAS_CONSTANT * temperature);
}

const G = AIR_GAMMA;
/** Kritik (boğulma) basınç oranı (2/(γ+1))^(γ/(γ−1)) ≈ 0.528. */
export const CRITICAL_PRESSURE_RATIO = Math.pow(2 / (G + 1), G / (G - 1));
const PSI_CHOKED = Math.sqrt(G * Math.pow(2 / (G + 1), (G + 1) / (G - 1)));

/**
 * Sıkıştırılabilir izentropik lüle akış fonksiyonu Ψ(Π), Π = p_aşağı / p_yukarı.
 *
 *   Π ≤ Π_kr : Ψ = √(γ (2/(γ+1))^((γ+1)/(γ−1)))       (boğulmuş akış)
 *   Π > Π_kr : Ψ = Π^(1/γ) √( 2γ/(γ−1) (1 − Π^((γ−1)/γ)) )
 *
 * Kütle akışı: ṁ = C_d · A · p_yukarı / √(R·T_yukarı) · Ψ(Π).
 * Π ≥ 1 için akış yoktur (ters akış bu modelde ele alınmaz) ve 0 döner.
 */
export function compressibleFlowFunction(pressureRatio: number): number {
  if (pressureRatio >= 1) return 0;
  if (pressureRatio <= CRITICAL_PRESSURE_RATIO) return PSI_CHOKED;
  const pr = pressureRatio;
  return Math.pow(pr, 1 / G) * Math.sqrt(((2 * G) / (G - 1)) * (1 - Math.pow(pr, (G - 1) / G)));
}

/** Kısılma elemanından geçen kütle akışı, kg/s. */
export function orificeMassFlow(
  dischargeCoefficient: number,
  area: number,
  upstreamPressure: number,
  upstreamTemperature: number,
  downstreamPressure: number,
): number {
  if (area <= 0) return 0;
  return (
    ((dischargeCoefficient * area * upstreamPressure) / Math.sqrt(AIR_GAS_CONSTANT * upstreamTemperature)) *
    compressibleFlowFunction(downstreamPressure / upstreamPressure)
  );
}
