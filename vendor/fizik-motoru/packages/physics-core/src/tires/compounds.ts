/**
 * Lastik hamurları: bir temel lastiğin Magic Formula ölçek faktörleri.
 *
 * MASTER_PROMPT §6: hamurlar yalnızca tutuş katsayısıyla ayrılmamalı. Bu
 * aşamada ayrışan özellikler:
 *   mu               tepe sürtünme
 *   slipStiffness    kayma rijitliği (yanak/sırt rijitliği; tepeye ulaşılan kayma)
 *   loadSensitivity  yük duyarlılığı (PDX2, PDY2 çarpanı): yumuşak, yapışkan
 *                    hamurlarda μ yükle daha az düşer
 *   curvature        tepe sonrası eğri şekli (E çarpanı): drift lastiği geniş
 *                    ve öngörülebilir bir tepe bölgesi için
 *   looseSurfaceGrip gevşek zeminde (çakıl, çim, toprak) ek tutuş çarpanı
 *                    (diş yapısı); asfaltta etkisizdir
 *   temperature      sıcaklık penceresi (Aşama 4, tire-thermal.ts): en iyi
 *                    sıcaklık, genişlik, pencere dışı tutuş. Sokak lastiği
 *                    geniş ve soğukta çalışan; slick dar ve sıcak pencereli.
 * Aşınma Aşama 9'da.
 *
 * BÜTÜN DEĞERLER TAHMİNİDİR (estimated): sokak lastiğine göre bağıl
 * sıralama genel motor sporları bilgisine dayanır (sokak < spor < yarı-slick
 * < slick tepe tutuşu; slick'te düşük yük duyarlılığı vb.). Ölçülmüş lastik
 * verisi değildir; Aşama 6'da kalibrasyon testleriyle yeniden ele alınacak.
 */
import type { SurfaceParams } from './surface.ts';
import type { MagicFormulaScaling } from './magic-formula.ts';
import { validateTemperatureWindow, type CompoundTemperatureWindow } from './tire-thermal.ts';

export interface CompoundParams {
  readonly name: string;
  readonly mu: number;
  readonly slipStiffness: number;
  readonly loadSensitivity: number;
  readonly curvature: number;
  readonly looseSurfaceGrip: number;
  readonly temperature: CompoundTemperatureWindow;
}

export const COMPOUNDS = {
  street: { name: 'sokak', mu: 1.0, slipStiffness: 1.0, loadSensitivity: 1.0, curvature: 1.0, looseSurfaceGrip: 1.0, temperature: { optimum: 320, width: 60, coldGrip: 0.9, hotGrip: 0.85 } },
  sport: { name: 'spor', mu: 1.08, slipStiffness: 1.1, loadSensitivity: 0.95, curvature: 1.0, looseSurfaceGrip: 0.95, temperature: { optimum: 330, width: 55, coldGrip: 0.87, hotGrip: 0.85 } },
  semiSlick: { name: 'yarı slick', mu: 1.2, slipStiffness: 1.2, loadSensitivity: 0.85, curvature: 0.9, looseSurfaceGrip: 0.8, temperature: { optimum: 345, width: 45, coldGrip: 0.8, hotGrip: 0.82 } },
  slick: { name: 'slick', mu: 1.35, slipStiffness: 1.3, loadSensitivity: 0.75, curvature: 0.85, looseSurfaceGrip: 0.6, temperature: { optimum: 365, width: 35, coldGrip: 0.65, hotGrip: 0.75 } },
  drift: { name: 'drift', mu: 0.95, slipStiffness: 0.9, loadSensitivity: 1.0, curvature: 1.15, looseSurfaceGrip: 0.9, temperature: { optimum: 345, width: 70, coldGrip: 0.88, hotGrip: 0.88 } },
  rally: { name: 'ralli', mu: 0.92, slipStiffness: 0.85, loadSensitivity: 1.0, curvature: 1.05, looseSurfaceGrip: 1.35, temperature: { optimum: 315, width: 60, coldGrip: 0.9, hotGrip: 0.85 } },
} as const satisfies Record<string, CompoundParams>;

/** Hamur ve yüzeyi tek bir MF ölçek kümesinde birleştirir (yerinde yazar). */
export function combineScaling(compound: CompoundParams, surface: SurfaceParams, out: MagicFormulaScaling): MagicFormulaScaling {
  out.mu = compound.mu * surface.frictionScale * (surface.loose ? compound.looseSurfaceGrip : 1);
  out.slipStiffness = compound.slipStiffness * surface.slipStiffnessScale;
  out.loadSensitivity = compound.loadSensitivity;
  out.curvature = compound.curvature;
  return out;
}

export function validateCompound(c: CompoundParams): void {
  for (const [k, v] of [['mu', c.mu], ['slipStiffness', c.slipStiffness], ['loadSensitivity', c.loadSensitivity], ['curvature', c.curvature], ['looseSurfaceGrip', c.looseSurfaceGrip]] as const) {
    if (!(v > 0 && v < 3)) throw new Error(`Hamur "${c.name}": ${k} (0, 3) aralığında olmalı (${v})`);
  }
  validateTemperatureWindow(c.temperature, c.name);
}
