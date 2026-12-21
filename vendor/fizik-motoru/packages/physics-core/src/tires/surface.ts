/**
 * Yol yüzeyi parametreleri.
 *
 * Lastik kuvvetleri yüzeyle şu ölçekler üzerinden ilişkilidir (Magic Formula
 * ölçekleme faktörleri λ, Pacejka 2006 §4.3.2 kuralıyla):
 *   frictionScale       λ_μ  — tepe sürtünme katsayısının çarpanı
 *   slipStiffnessScale  λ_K  — boylamasına kayma ve viraj rijitliğinin çarpanı
 *                              (gevşek zeminde lastik daha büyük kaymada tepeye ulaşır)
 *   rollingResistance   ek yuvarlanma direnci katsayısı (deforme olan zemin)
 *   loose               gevşek zemin (çakıl, çim, toprak): lastik hamurunun
 *                       gevşek zemin tutuşu (ör. ralli lastiği) burada devreye girer
 *
 * DEĞERLER TAHMİNİDİR (estimated). Genel araç dinamiği literatüründeki tipik
 * aralıkların ortalarından seçildi (kuru asfalt μ≈1, ıslak 0.5–0.8, çakıl
 * 0.5–0.7, çim 0.3–0.5, sıkı toprak 0.6–0.7; yuvarlanma direnci asfaltta
 * ~0.01, çimde ~0.05). Ölçülmüş veya kalibre edilmiş değildir; Aşama 6
 * gerçekçilik testlerinde yeniden değerlendirilecek.
 */
export interface SurfaceParams {
  readonly name: string;
  readonly frictionScale: number;
  readonly slipStiffnessScale: number;
  readonly rollingResistance: number;
  readonly loose: boolean;
}

export const SURFACES = {
  dryAsphalt: { name: 'kuru asfalt', frictionScale: 1.0, slipStiffnessScale: 1.0, rollingResistance: 0, loose: false },
  wetAsphalt: { name: 'ıslak asfalt', frictionScale: 0.7, slipStiffnessScale: 0.95, rollingResistance: 0.002, loose: false },
  gravel: { name: 'çakıl', frictionScale: 0.6, slipStiffnessScale: 0.45, rollingResistance: 0.02, loose: true },
  grass: { name: 'çim', frictionScale: 0.4, slipStiffnessScale: 0.5, rollingResistance: 0.04, loose: true },
  dirt: { name: 'toprak', frictionScale: 0.65, slipStiffnessScale: 0.55, rollingResistance: 0.025, loose: true },
  kerb: { name: 'kerb', frictionScale: 0.85, slipStiffnessScale: 1.0, rollingResistance: 0, loose: false },
} as const satisfies Record<string, SurfaceParams>;

export function validateSurface(s: SurfaceParams): void {
  if (!(s.frictionScale > 0 && s.frictionScale <= 2)) throw new Error(`Yüzey "${s.name}": frictionScale (0, 2] olmalı`);
  if (!(s.slipStiffnessScale > 0 && s.slipStiffnessScale <= 2)) throw new Error(`Yüzey "${s.name}": slipStiffnessScale (0, 2] olmalı`);
  if (!(s.rollingResistance >= 0 && s.rollingResistance < 0.5)) throw new Error(`Yüzey "${s.name}": rollingResistance [0, 0.5) olmalı`);
}
