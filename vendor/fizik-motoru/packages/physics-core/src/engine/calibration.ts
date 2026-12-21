/**
 * Hacimsel verim eğrisinin, hedef tam gaz tork eğrisine kalibrasyonu.
 *
 * Bir motorun tam gaz tork eğrisi genellikle yayımlanmış veya dinamometrede
 * ölçülmüştür; η_v(ω) eğrisi ise yayımlanmaz. Model diğer bütün fiziksel
 * parametreleri (hacim, sıkıştırma oranı, sürtünme, kelebek alanı…) bildiği
 * için, her hız düğümünde hedef fren torkunu veren η_v değeri tek bilinmeyenli
 * bir denklemle bulunur. Fren torku η_v ile kesin artandır (daha çok hava →
 * daha çok yakıt → daha çok tork; pompalama ve sürtünme ise η_v'ye zayıf
 * bağlıdır), bu yüzden ikiye bölme güvenlidir.
 *
 * Sonuç bir **kalibre edilmiş** parametredir (provenance: calibrated): hedef
 * eğrinin kaynağı ve bu yöntem belgelenmelidir.
 */
import { Table1D } from '../math/table1d.ts';
import type { AmbientConditions } from './air.ts';
import { steadyState, type EngineParams } from './engine-model.ts';

export interface TorqueCurvePoint {
  /** rad/s */
  readonly omega: number;
  /** Krank (fren) torku, N·m. */
  readonly torque: number;
}

export interface CalibrationResult {
  readonly volumetricEfficiency: Table1D;
  /** Her düğümde |model − hedef| / hedef. */
  readonly relativeErrors: readonly number[];
}

export function calibrateVolumetricEfficiency(
  base: EngineParams,
  target: readonly TorqueCurvePoint[],
  ambient: AmbientConditions,
  bounds: { readonly min: number; readonly max: number } = { min: 0.2, max: 1.4 },
): CalibrationResult {
  const omegas = target.map((t) => t.omega);
  const values: number[] = [];
  const errors: number[] = [];

  for (const pt of target) {
    // Yalnızca bu düğümü değiştiren sabit η_v tablosu: model değerlendirmesi
    // tam bu hızda yapıldığından komşu düğümler sonucu etkilemez.
    const torqueAt = (etaV: number): number =>
      steadyState({ ...base, volumetricEfficiency: new Table1D([pt.omega], [etaV]) }, pt.omega, 1, ambient).brakeTorque;

    let lo = bounds.min, hi = bounds.max;
    if (torqueAt(hi) < pt.torque || torqueAt(lo) > pt.torque) {
      throw new Error(
        `Kalibrasyon: ω=${pt.omega.toFixed(1)} rad/s'de ${pt.torque} N·m, η_v ∈ [${lo}, ${hi}] ile elde edilemiyor. ` +
          'Hedef eğri veya diğer parametreler fiziksel olarak tutarsız.',
      );
    }
    for (let i = 0; i < 60; i++) {
      const mid = 0.5 * (lo + hi);
      if (torqueAt(mid) < pt.torque) lo = mid;
      else hi = mid;
    }
    const eta = 0.5 * (lo + hi);
    values.push(eta);
    errors.push(Math.abs(torqueAt(eta) - pt.torque) / Math.abs(pt.torque));
  }
  return { volumetricEfficiency: new Table1D(omegas, values), relativeErrors: errors };
}
