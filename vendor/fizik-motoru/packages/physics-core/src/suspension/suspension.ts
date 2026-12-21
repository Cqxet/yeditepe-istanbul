/**
 * Süspansiyon köşesi: tekerleğin gövdeye göre tek serbestlik dereceli
 * hareketi (q, sıkışma pozitif), yay, amortisör, tamponlar ve geometri.
 *
 * Kinematik model (her köşe bağımsız):
 *   göbek konumu (gövde) = h₀ + q·s
 * s: tekerleğin sıkışırken izlediği doğrultu. Gerçek bir salıncak
 * mekanizmasının ani merkez (instant center) yaklaşımıdır:
 *   - ön görünüşte s, temas noktasını yuvarlanma merkezine (h_rc) bağlayan
 *     doğruya diktir → yanal kuvvetin s bileşeni "jacking" kuvvetidir ve
 *     yuvarlanma merkezi yüksekliği h_rc kendiliğinden ortaya çıkar;
 *   - yan görünüşte s, `antiPitchAngle` φ kadar eğiktir → fren/çekiş
 *     kuvvetinin s bileşeni anti-dive / anti-squat etkisidir.
 *   s ∝ (tan φ, ±h_rc/t, 1)   (t: yarım iz genişliği, + sol)
 * Doğrusal yaklaşım: ani merkezlerin hareketle yer değiştirmesi
 * (yuvarlanma merkezi göçü) yoktur. Kamber ve toe değişimi, sıkışmaya göre
 * doğrusal kazançlarla verilir (camberGain, bumpSteer).
 *
 * Kuvvetler, q'ya etkiyen genelleştirilmiş kuvvet olarak (gövde ile tekerlek
 * arasında iç kuvvet; gövdeye tepki kütle matrisinden gelir):
 *   yay       F = max(0, F_ön + k_t·q)          k_t = k·MR² (tekerlekte)
 *   tampon    F += k_b·(q − g) + k_b2·(q − g)²   (q > g, sıkışma tamponu)
 *   sarkma    F += k_r·(q + d)                   (q < −d, sarkma sınırı)
 *   amortisör F = parçalı doğrusal (bump/rebound, düşük/yüksek hız; diz hızı)
 * Yay boşta kalırsa (q < −F_ön/k_t) yuvasından ayrılır ve kuvvet sıfırdır.
 */
import { Vec3 } from '../math/vec3.ts';

export interface SpringParams {
  /** Yay sabiti (yayın kendisi), N/m. */
  readonly rate: number;
  /** Hareket oranı MR = yay hareketi / tekerlek hareketi. */
  readonly motionRatio: number;
  /** q = 0'da tekerlekteki yay kuvveti (ön yük), N. Sürüş yüksekliği ayarı. */
  readonly preload: number;
}

export interface DamperParams {
  /** Amortisör katsayıları (amortisör milinde), N·s/m. */
  readonly bumpSlow: number;
  readonly bumpFast: number;
  readonly reboundSlow: number;
  readonly reboundFast: number;
  /** Düşük/yüksek hız geçişi (milde), m/s. */
  readonly kneeSpeed: number;
  readonly motionRatio: number;
}

export interface CornerGeometry {
  /** q = 0'da göbek merkezi, referans çerçevesinde. */
  readonly hubPosition: Readonly<Vec3>;
  /** Yuvarlanma merkezi yüksekliği (zeminden), m. */
  readonly rollCenterHeight: number;
  /** Yan görünüş salıncak açısı, rad (ön: + anti-dive; arka: − anti-squat). */
  readonly antiPitchAngle: number;
  /** Statik kamber, rad (negatif: jant üstü içe). */
  readonly staticCamber: number;
  /** Kamber kazancı, rad/m (sıkışmayla). */
  readonly camberGain: number;
  /** Statik toe, rad (pozitif: toe-in, jant önü içe). */
  readonly staticToe: number;
  /** Sıkışmayla toe değişimi, rad/m (pozitif: toe-in). */
  readonly bumpSteer: number;
  /** Caster açısı, rad (pozitif: dönme ekseni üstü geride). */
  readonly caster: number;
  /** Dönme ekseni iç eğimi (KPI), rad. */
  readonly kingpinInclination: number;
}

export interface CornerParams {
  readonly name: string;
  readonly geometry: CornerGeometry;
  /** Tekerlek + lastik + fren + göbek + salıncak payı, kg. */
  readonly unsprungMass: number;
  /** Tekerleğin dönme ataleti (aks etrafında; lastik, jant, disk, aks mili), kg·m². */
  readonly spinInertia: number;
  readonly spring: SpringParams;
  readonly damper: DamperParams;
  readonly bumpStop: { readonly gap: number; readonly rate: number; readonly progressiveRate: number };
  readonly droopStop: { readonly travel: number; readonly rate: number };
  /** Bu köşe yönlendirilebilir mi (ön). */
  readonly steered: boolean;
}

/** Tekerlekteki yay sabiti, N/m. */
export function wheelRate(p: CornerParams): number {
  return p.spring.rate * p.spring.motionRatio ** 2;
}

/** Yay + tamponların q üzerindeki toplam sıkışma kuvveti, N (pozitif: gövdeyi iter). */
export function springForce(p: CornerParams, q: number): number {
  let f = Math.max(0, p.spring.preload + wheelRate(p) * q);
  const b = p.bumpStop;
  if (q > b.gap) {
    const x = q - b.gap;
    f += b.rate * x + b.progressiveRate * x * x;
  }
  const d = p.droopStop;
  if (q < -d.travel) f += d.rate * (q + d.travel);
  return f;
}

/**
 * Amortisör kuvveti (tekerlekte), N, ve o noktadaki eğim (N·s/m).
 * Tekerlek hızı v (sıkışma +) → mil hızı v·MR; kuvvet tekerleğe MR ile döner.
 */
export function damperForce(p: CornerParams, v: number, out: { force: number; slope: number }): { force: number; slope: number } {
  const d = p.damper, mr = d.motionRatio;
  const vs = v * mr;
  const a = Math.abs(vs);
  const slow = vs >= 0 ? d.bumpSlow : d.reboundSlow;
  const fast = vs >= 0 ? d.bumpFast : d.reboundFast;
  const f = a <= d.kneeSpeed ? slow * a : slow * d.kneeSpeed + fast * (a - d.kneeSpeed);
  out.force = Math.sign(vs) * f * mr;
  out.slope = (a <= d.kneeSpeed ? slow : fast) * mr * mr;
  return out;
}

/** Sıkışma doğrultusu s (gövde çerçevesi, birim). */
export function travelAxis(g: CornerGeometry, out: Vec3): Vec3 {
  const side = g.hubPosition.y >= 0 ? 1 : -1;
  const t = Math.abs(g.hubPosition.y);
  out.set(Math.tan(g.antiPitchAngle), (side * g.rollCenterHeight) / t, 1);
  out.normalize();
  return out;
}

/** Dönme (king-pin) ekseni (gövde çerçevesi, birim, yukarı yönlü). */
export function kingpinAxis(g: CornerGeometry, out: Vec3): Vec3 {
  const side = g.hubPosition.y >= 0 ? 1 : -1;
  out.set(-Math.tan(g.caster), -side * Math.tan(g.kingpinInclination), 1);
  out.normalize();
  return out;
}

export function validateCorner(p: CornerParams): void {
  const pos: Array<[string, number]> = [
    ['unsprungMass', p.unsprungMass], ['spinInertia', p.spinInertia], ['spring.rate', p.spring.rate],
    ['spring.motionRatio', p.spring.motionRatio], ['damper.motionRatio', p.damper.motionRatio], ['damper.kneeSpeed', p.damper.kneeSpeed],
  ];
  for (const [k, v] of pos) if (!(v > 0) || !Number.isFinite(v)) throw new Error(`Köşe "${p.name}": ${k} kesin pozitif olmalı (${v})`);
  for (const [k, v] of [['bumpSlow', p.damper.bumpSlow], ['bumpFast', p.damper.bumpFast], ['reboundSlow', p.damper.reboundSlow], ['reboundFast', p.damper.reboundFast],
    ['spring.preload', p.spring.preload], ['bumpStop.rate', p.bumpStop.rate], ['bumpStop.progressiveRate', p.bumpStop.progressiveRate], ['bumpStop.gap', p.bumpStop.gap],
    ['droopStop.travel', p.droopStop.travel], ['droopStop.rate', p.droopStop.rate]] as const) {
    if (!(v >= 0)) throw new Error(`Köşe "${p.name}": ${k} ≥ 0 olmalı (${v})`);
  }
  if (Math.abs(p.geometry.hubPosition.y) < 0.1) throw new Error(`Köşe "${p.name}": göbek y konumu iz genişliğinin yarısıdır, ≥ 0.1 m olmalı`);
  if (Math.abs(p.geometry.antiPitchAngle) > 0.6) throw new Error(`Köşe "${p.name}": antiPitchAngle |φ| ≤ 0.6 rad olmalı`);
}
