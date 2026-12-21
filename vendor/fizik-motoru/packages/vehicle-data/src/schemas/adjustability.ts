/**
 * Ayar olanakları (Aşama 8) — bir aracın veya parçanın hangi ayarlara izin
 * verdiği ve hangi aralıkta.
 *
 * Ayar (setup) parça değildir: aracın kütlesini değiştirmez, yalnızca takılı
 * donanımın izin verdiği sınırlar içinde bir parametreyi seçer. Hangi ayarın
 * yapılabileceğini donanım belirler:
 *  - Seri araç: lastik basıncı; fabrikada ayarlanabilen hizalama
 *    değerleri (toe, varsa kamber).
 *  - Parçalar: ayarlanabilir yay tablası (sürüş yüksekliği), tıklı
 *    amortisör, kamber plakası, delikli viraj demiri.
 * Bir parçanın verdiği olanak, aynı aks ve aynı büyüklük için seri aracınkinin
 * yerini alır (parça mekanizmayı değiştirir). Aynı aks ve büyüklük için iki
 * parça olanak veremez (tuning-system bunu uyumsuzluk sayar).
 *
 * Bütün sayılar SI ve `Sourced` kayıtlarıdır.
 */
import type { Sourced } from './provenance.ts';

export type Axle = 'front' | 'rear';

/** Sürekli bir ayarın aralığı ve adımı (SI). */
export interface RangeSpec {
  readonly min: Sourced;
  readonly max: Sourced;
  /** Ayar adımı; değerler min'den başlayan bu ızgaraya oturmalı. */
  readonly step: Sourced;
}

/**
 * Tıklı amortisör ayarı. Tıklar 0 (en yumuşak) … clicks−1 (en sert).
 * `nominalClick` parçanın amortisör etkisindeki katsayıları verir (ölçek 1).
 * Ölçek iki yanda geometrik değişir:
 *   c < n:  s = minScale^((n − c)/n)
 *   c > n:  s = maxScale^((c − n)/(N − 1 − n))
 * Böylece s(0) = minScale, s(n) = 1, s(N−1) = maxScale.
 */
export interface DamperAdjustSpec {
  /** Hangi katsayılar ölçeklenir: yalnız açılma veya açılma ve sıkışma birlikte. */
  readonly adjusts: 'rebound' | 'bump-rebound';
  readonly clicks: Sourced;
  readonly nominalClick: Sourced;
  readonly minScale: Sourced;
  readonly maxScale: Sourced;
}

export interface AxleAdjustability {
  /**
   * Sürüş yüksekliği: o anki toplam kütleyle tasarım yüksekliğine göre
   * statik fark Δh, m (negatif: alçalır). Ayarlanabilir yay tablası gerektirir.
   */
  readonly rideHeight?: RangeSpec;
  /** Statik kamber, rad (negatif: jant üstü içe), aksın iki tekerleğine aynı. */
  readonly camber?: RangeSpec;
  /** Statik toe, rad (pozitif: toe-in), aksın iki tekerleğine aynı. */
  readonly toe?: RangeSpec;
  readonly damper?: DamperAdjustSpec;
  /** Viraj demiri delik konumları, tekerlekte N/m (yumuşaktan serte). */
  readonly antiRollBarRates?: Sourced<readonly number[]>;
}

export interface Adjustability {
  readonly front: AxleAdjustability;
  readonly rear: AxleAdjustability;
  /** Lastik basıncı (sıcak/çalışma), Pa; her aks ayrı ayarlanır. */
  readonly tirePressure?: RangeSpec;
}

/** Bir parçanın sağladığı ayar olanağı. */
export interface PartAdjustment {
  readonly axle: Axle;
  readonly provides: AxleAdjustability;
}

export const AXLE_ADJUSTMENT_KEYS = ['rideHeight', 'camber', 'toe', 'damper', 'antiRollBarRates'] as const;
export type AxleAdjustmentKey = (typeof AXLE_ADJUSTMENT_KEYS)[number];

/** Aralık tanımının yapısal denetimi (kaynak denetimi validateProvenance'ta). */
export function rangeIssues(r: RangeSpec, path: string): { path: string; message: string }[] {
  const out: { path: string; message: string }[] = [];
  if (!(r.max.value >= r.min.value)) out.push({ path, message: 'max ≥ min olmalı' });
  if (!(r.step.value > 0)) out.push({ path: `${path}.step`, message: 'adım kesin pozitif olmalı' });
  else {
    const n = (r.max.value - r.min.value) / r.step.value;
    if (Math.abs(n - Math.round(n)) > 1e-6) out.push({ path, message: 'max, min + k·adım ızgarasına oturmalı' });
  }
  return out;
}

export function damperIssues(d: DamperAdjustSpec, path: string): { path: string; message: string }[] {
  const out: { path: string; message: string }[] = [];
  const N = d.clicks.value, n = d.nominalClick.value;
  if (!Number.isInteger(N) || N < 2) out.push({ path: `${path}.clicks`, message: 'en az 2 tık, tamsayı' });
  if (!Number.isInteger(n) || n < 0 || n > N - 1) out.push({ path: `${path}.nominalClick`, message: '0 … clicks−1 arasında tamsayı' });
  if (!(d.minScale.value > 0 && d.minScale.value <= 1)) out.push({ path: `${path}.minScale`, message: '(0, 1] aralığında olmalı' });
  if (!(d.maxScale.value >= 1)) out.push({ path: `${path}.maxScale`, message: '≥ 1 olmalı' });
  if (n === 0 && d.minScale.value !== 1) out.push({ path: `${path}.minScale`, message: 'nominal tık 0 ise minScale 1 olmalı' });
  if (n === N - 1 && d.maxScale.value !== 1) out.push({ path: `${path}.maxScale`, message: 'nominal tık en sertse maxScale 1 olmalı' });
  return out;
}

/** Tık → amortisör katsayı ölçeği (DamperAdjustSpec açıklamasındaki formül). */
export function damperScale(d: DamperAdjustSpec, click: number): number {
  const N = d.clicks.value, n = d.nominalClick.value;
  if (click === n) return 1;
  if (click < n) return d.minScale.value ** ((n - click) / n);
  return d.maxScale.value ** ((click - n) / (N - 1 - n));
}

/** Bir aksın ayar olanaklarının yapısal denetimi. */
export function axleAdjustabilityIssues(a: AxleAdjustability, path: string): { path: string; message: string }[] {
  const out: { path: string; message: string }[] = [];
  if (a.rideHeight) out.push(...rangeIssues(a.rideHeight, `${path}.rideHeight`));
  if (a.camber) out.push(...rangeIssues(a.camber, `${path}.camber`));
  if (a.toe) out.push(...rangeIssues(a.toe, `${path}.toe`));
  if (a.damper) out.push(...damperIssues(a.damper, `${path}.damper`));
  if (a.antiRollBarRates) {
    const r = a.antiRollBarRates.value;
    if (r.length < 2) out.push({ path: `${path}.antiRollBarRates`, message: 'en az iki konum' });
    if (r.some((v) => !(v >= 0))) out.push({ path: `${path}.antiRollBarRates`, message: 'negatif olamaz' });
    if (r.some((v, i) => i > 0 && !(v > r[i - 1]!))) out.push({ path: `${path}.antiRollBarRates`, message: 'kesin artan sırada olmalı' });
  }
  return out;
}
