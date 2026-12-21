/**
 * Aerodinamik (MASTER_PROMPT §7): sürüklenme, kaldırma/bastırma, yan kuvvet
 * ve rüzgâr. Kuvvetler, aerodinamik elemanların kendi basınç merkezlerinde
 * uygulanır; bu yüzden yunuslama, yalpa ve sapma momentleri kendiliğinden
 * oluşur ("aero balance").
 *
 * Bağıl hava hızı (eleman noktasında, araç gövde çerçevesinde):
 *   a = Rᵀ·(v_nokta − v_rüzgâr)        aracın havaya göre hızı
 *   q = ½·ρ·|a|²,   q_x = ½·ρ·max(a_x, 0)²
 *   β = atan2(a_y, a_x)                 yanal kayma açısı (havaya göre)
 * Eleman kuvveti (gövde çerçevesi):
 *   sürüklenme   F_D = −q·C_xA · â                (bağıl hızın tersine)
 *   bastırma     F_z = −q_x·C_zA(h)               (C_zA > 0: aşağı)
 *   yan kuvvet   F_y = −q·C_yβA·β                 (β küçük; |β| ≤ 0.5 ile sınırlı)
 * Bastırma, ileri akışın dinamik basıncıyla ölçeklenir (geri giden araçta
 * kanat bastırma üretmez; basitleştirme).
 *
 * Yer etkisi (difüzör, splitter, taban):
 *   C_zA(h) = clamp(C_zA₀ + (dC_zA/dh)·(h − h₀), 0, C_zA,maks)
 * h, elemanın bağlı olduğu noktanın zeminden yüksekliğidir (araç gövdesi
 * hareket ettikçe değişir); dC_zA/dh < 0: alçaldıkça bastırma artar.
 *
 * Hava yoğunluğu ortam basıncı ve sıcaklığından (ideal gaz).
 */
import type { Vec3 } from '../math/vec3.ts';

export interface AeroElement {
  readonly name: string;
  /** Basınç merkezi, aracın referans çerçevesinde (m). */
  readonly position: Readonly<Vec3>;
  /** Sürüklenme katsayısı × alan, m². */
  readonly dragArea: number;
  /** Bastırma katsayısı × alan, m² (pozitif: aşağı; negatif: kaldırma). */
  readonly downforceArea: number;
  /** Yan kuvvet eğimi × alan, m²/rad. */
  readonly sideForceSlopeArea: number;
  /** Yer etkisi: h₀'dan sapmaya göre dC_zA/dh (m²/m) ve h₀ (m); null: yok. */
  readonly groundEffect: { readonly referenceHeight: number; readonly slope: number; readonly maxDownforceArea: number } | null;
}

export interface AeroParams {
  readonly elements: readonly AeroElement[];
}

export interface Wind {
  /** Ortalama rüzgâr hızı (dünya), m/s: rüzgârın ESTİĞİ yön. */
  readonly velocity: Readonly<{ x: number; y: number; z: number }>;
  /** Esinti: hızın genliği (oran) ve temel frekansı, Hz. Belirlenimci iki sinüs toplamı. */
  readonly gustAmplitude: number;
  readonly gustFrequency: number;
}

export const NO_WIND: Wind = { velocity: { x: 0, y: 0, z: 0 }, gustAmplitude: 0, gustFrequency: 0 };

/** Zamanda rüzgâr hızı (dünya). */
export function windAt(w: Wind, t: number, out: { x: number; y: number; z: number }): void {
  const g = w.gustAmplitude > 0
    ? 1 + w.gustAmplitude * (0.6 * Math.sin(2 * Math.PI * w.gustFrequency * t) + 0.4 * Math.sin(2 * Math.PI * 2.3 * w.gustFrequency * t + 1.1))
    : 1;
  out.x = w.velocity.x * g;
  out.y = w.velocity.y * g;
  out.z = w.velocity.z * g;
}

/** Tek bir elemanın gövde çerçevesindeki kuvveti (N), bağıl hava hızı a (gövde çerçevesi) için. */
export function elementForce(e: AeroElement, rho: number, ax: number, ay: number, az: number, height: number, out: { x: number; y: number; z: number }): void {
  const V2 = ax * ax + ay * ay + az * az;
  const q = 0.5 * rho * V2;
  const V = Math.sqrt(V2);
  out.x = 0; out.y = 0; out.z = 0;
  if (V < 1e-9) return;
  // Sürüklenme: bağıl hızın tersine.
  const d = q * e.dragArea / V;
  out.x -= d * ax; out.y -= d * ay; out.z -= d * az;
  // Bastırma (yer etkisi dahil).
  let cz = e.downforceArea;
  if (e.groundEffect) {
    const g = e.groundEffect;
    cz = Math.min(Math.max(cz + g.slope * (height - g.referenceHeight), 0), g.maxDownforceArea);
  }
  const qx = ax > 0 ? 0.5 * rho * ax * ax : 0;
  out.z -= qx * cz;
  // Yan kuvvet (küçük yanal kayma).
  if (e.sideForceSlopeArea !== 0) {
    const beta = Math.min(Math.max(Math.atan2(ay, Math.abs(ax)), -0.5), 0.5);
    out.y -= q * e.sideForceSlopeArea * beta;
  }
}

export function validateAero(p: AeroParams): void {
  for (const e of p.elements) {
    if (!(e.dragArea >= 0) || !Number.isFinite(e.downforceArea) || !(e.sideForceSlopeArea >= 0)) {
      throw new Error(`Aero "${e.name}": dragArea ≥ 0, sideForceSlopeArea ≥ 0, downforceArea sonlu olmalı`);
    }
    if (e.groundEffect && !(e.groundEffect.maxDownforceArea >= 0 && e.groundEffect.referenceHeight > 0)) {
      throw new Error(`Aero "${e.name}": yer etkisi referans yüksekliği > 0, maxDownforceArea ≥ 0 olmalı`);
    }
  }
}
