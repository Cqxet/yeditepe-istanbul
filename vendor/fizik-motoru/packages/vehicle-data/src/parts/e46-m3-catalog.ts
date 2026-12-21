/**
 * BMW E46 M3 için parça kataloğu (Aşama 8).
 *
 * Parçaların HEPSİ GENELDİR: gerçek bir markanın ürünü değildir ve gerçek
 * ürün verisi gibi sunulmaz. Her sayı tahminidir (estimated) ve notunda
 * varsayım yazılıdır. Seri araç değerleri (yay, amortisör, viraj demiri)
 * E46 modelinin kendi tahmini değerleridir (estimates.ts); parça değerleri
 * bunlara göre seçildi.
 *
 * Fiyatlar oyun ekonomisi içindir; piyasa fiyatı değildir ve fizik
 * çekirdeğine hiç gitmez (R14).
 */
import type { AxleAdjustability, RangeSpec } from '../schemas/adjustability.ts';
import type { Axle, CompoundId, PartDefinition, PartEffect, SourcedMassElement, Vec3Tuple } from '../schemas/part.ts';
import type { Sourced } from '../schemas/provenance.ts';

const DEG = Math.PI / 180;
const est = <T>(value: T, unit: string, note: string): Sourced<T> => ({ value, unit, provenance: 'estimated', note });
const price = (eur: number): { priceEur: Sourced } => ({ priceEur: est(eur, 'EUR', 'Oyun içi fiyat; piyasa fiyatı değildir.') });
const mass = (name: string, kg: number, at: Vec3Tuple, inertia: Vec3Tuple, note: string): SourcedMassElement => ({
  name, mass: est(kg, 'kg', note), centerOfMass: est(at, 'm', `${note} Konum tahmini.`), inertiaDiagonal: est(inertia, 'kg*m^2', 'Kutu/çubuk yaklaşımıyla tahmini köşegen atalet.'),
});
const range = (min: number, max: number, step: number, unit: string, note: string): RangeSpec => ({
  min: est(min, unit, note), max: est(max, unit, note), step: est(step, unit, note),
});
const compat = (tags: string[] = [], requires: string[] = [], conflicts: string[] = []) => ({ tags, requires, conflicts });

const AXLE_NAME: Record<Axle, string> = { front: 'ön', rear: 'arka' };

// ---------------------------------------------------------------- süspansiyon

function coilover(axle: Axle): PartDefinition {
  const f = axle === 'front';
  const damper: PartEffect = {
    kind: 'damper', axle,
    bumpSlow: est(f ? 2800 : 5200, 'N*s/m', 'Milde, düşük hız. Seri değerin yaklaşık √(k_yeni/k_seri) katı: sönüm oranı korunur.'),
    bumpFast: est(f ? 1400 : 2600, 'N*s/m', 'Yüksek hız eğimi düşük hızın yarısı (seri amortisörle aynı oran).'),
    reboundSlow: est(f ? 5200 : 9400, 'N*s/m', 'Bkz. bumpSlow.'),
    reboundFast: est(f ? 2600 : 4700, 'N*s/m', 'Bkz. bumpFast.'),
    kneeSpeed: est(0.1, 'm/s', 'Seri amortisörle aynı diz hızı.'),
  };
  const provides: AxleAdjustability = {
    rideHeight: range(-0.040, 0, 0.001, 'm', 'Yay tablası ayar aralığı (tasarım yüksekliğine göre). Gövde alçaldıkça tampona kalan yol azalır; bu modelde vardır (tampon tasarım konumundan 60 mm).'),
    damper: {
      adjusts: 'rebound',
      clicks: est(16, 'tık', 'Tek yollu (açılma) ayar; 16 tık genel.'),
      nominalClick: est(7, 'tık', 'Parçanın katsayılarını verdiği tık.'),
      minScale: est(0.6, '1', 'En yumuşak tıkta açılma katsayısı ölçeği.'),
      maxScale: est(1.8, '1', 'En sert tıkta açılma katsayısı ölçeği.'),
    },
  };
  return {
    schemaVersion: 1,
    id: `coilover-street-${axle}`,
    name: `Coilover takımı, sokak/pist (${AXLE_NAME[axle]})`,
    category: 'suspension',
    slot: `suspension-${axle}`,
    massAdded: [],
    massRemoved: [],
    effects: [
      { kind: 'spring', axle, rate: est(f ? 60000 : 110000, 'N/m', f ? 'Seri ön yayın (≈32.9 N/mm, model tahmini) ~1.8 katı.' : 'Seri arka yayın (≈75.6 N/mm, model tahmini) ~1.45 katı.'), rideHeightChange: est(-0.020, 'm', 'Kutudan çıktığı ayar: 20 mm alçak.') },
      damper,
      { kind: 'notModeled', description: 'Seri amortisör ve yaya göre küçük kütle farkı (≈±1 kg) ihmal edildi.' },
    ],
    compatibility: compat(['coilover', `springs-${axle}`, `dampers-${axle}`]),
    adjustments: [{ axle, provides }],
    game: price(f ? 750 : 650),
  };
}

function loweringSprings(axle: Axle): PartDefinition {
  const f = axle === 'front';
  return {
    schemaVersion: 1,
    id: `lowering-springs-${axle}`,
    name: `Alçaltma yayları, 30 mm (${AXLE_NAME[axle]})`,
    category: 'suspension',
    slot: `springs-${axle}`,
    massAdded: [], massRemoved: [],
    effects: [
      { kind: 'spring', axle, rate: est(f ? 40000 : 90000, 'N/m', 'Seri yaydan ~%20–25 sert (genel alçaltma yayı).'), rideHeightChange: est(-0.030, 'm', '30 mm alçaltma; seri amortisörle tampona kalan yol 30 mm azalır.') },
    ],
    compatibility: compat([`springs-${axle}`]),
    game: price(f ? 140 : 140),
  };
}

function camberPlates(): PartDefinition {
  return {
    schemaVersion: 1,
    id: 'camber-plates-front',
    name: 'Ayarlanabilir kamber plakaları (ön)',
    category: 'suspension',
    slot: 'top-mounts-front',
    massAdded: [], massRemoved: [],
    effects: [{ kind: 'notModeled', description: 'Üst bağlantının daha sert burcu (titreşim/ses) modellenmedi; yalnızca kamber ayarı modellenir.' }],
    compatibility: compat(['camber-plates']),
    adjustments: [{ axle: 'front', provides: { camber: range(-3.5 * DEG, -0.5 * DEG, 0.05 * DEG, 'rad', 'Plaka kayma aralığı; genel.') } }],
    game: price(320),
  };
}

function adjustableArb(axle: Axle): PartDefinition {
  const f = axle === 'front';
  const rates = f ? [30000, 38000, 46000] : [14000, 20000, 26000, 32000];
  return {
    schemaVersion: 1,
    id: `arb-adjustable-${axle}`,
    name: `Ayarlanabilir viraj demiri (${AXLE_NAME[axle]}, ${rates.length} delik)`,
    category: 'suspension',
    slot: `anti-roll-bar-${axle}`,
    massAdded: [], massRemoved: [],
    effects: [{ kind: 'antiRollBar', axle, rate: est(rates[1]!, 'N/m', 'Tekerlekte; ikinci delik (kutudan çıktığı ayar).') }],
    compatibility: compat([`arb-${axle}`]),
    adjustments: [{ axle, provides: { antiRollBarRates: est(rates, 'N/m', f ? 'Seri ön demir model tahmini 30 kN/m; ilk delik seriyle aynı.' : 'Seri arka demir model tahmini 14 kN/m; ilk delik seriyle aynı.') } }],
    game: price(f ? 280 : 260),
  };
}

// ----------------------------------------------------------- jant ve lastik

function lightWheels(axle: Axle): PartDefinition {
  const f = axle === 'front';
  return {
    schemaVersion: 1,
    id: `wheels-forged-${axle}`,
    name: `Dövme hafif jant takımı, 18" (${AXLE_NAME[axle]})`,
    category: 'wheels-tires',
    slot: `wheels-${axle}`,
    massAdded: [], massRemoved: [],
    effects: [{
      kind: 'wheel', axle,
      mass: est(f ? 18.5 : 20.5, 'kg', 'Köşe başına jant + lastik. Seri takımdan (model tahmini 21/23 kg) 2.5 kg hafif dövme jant.'),
      spinInertia: est(f ? 1.25 : 1.45, 'kg*m^2', 'Dönme ataleti: seri değerden Δm·r² ≈ 2.5·0.2² ≈ 0.1 kg·m² az (kütle jant çemberinden eksilir).'),
    }],
    compatibility: compat([`wheels-${axle}`]),
    game: price(f ? 1100 : 1200),
  };
}

const COMPOUND_NAMES: Record<CompoundId, string> = { street: 'Sokak', sport: 'Spor', semiSlick: 'Yarı slick', slick: 'Slick', drift: 'Drift', rally: 'Ralli' };
const COMPOUND_PRICE: Partial<Record<CompoundId, number>> = { sport: 520, semiSlick: 760, drift: 380 };

function tires(axle: Axle, compound: CompoundId): PartDefinition {
  return {
    schemaVersion: 1,
    id: `tires-${compound}-${axle}`,
    name: `${COMPOUND_NAMES[compound]} lastik çifti, seri ölçü (${AXLE_NAME[axle]})`,
    category: 'wheels-tires',
    slot: `tires-${axle}`,
    massAdded: [], massRemoved: [],
    effects: [
      { kind: 'tireCompound', axle, compound },
      { kind: 'notModeled', description: 'Hamurun aşınma hızı ve lastik kütlesi farkı modellenmedi; hamur değerleri göreceli ve tahminidir (physics-core COMPOUNDS).' },
    ],
    compatibility: compat([`tires-${axle}`, `compound-${compound}`]),
    game: price(COMPOUND_PRICE[compound] ?? 500),
  };
}

// ---------------------------------------------------------------- aktarma

function plateLsd(): PartDefinition {
  return {
    schemaVersion: 1,
    id: 'lsd-plate-15way',
    name: 'Plakalı LSD, 1.5 yollu',
    category: 'drivetrain',
    slot: 'differential',
    massAdded: [], massRemoved: [],
    effects: [{
      kind: 'differential',
      preloadTorque: est(60, 'N*m', 'Genel sokak/pist ön yükü.'),
      accelLocking: est(0.5, '1', 'Çekişte kilitleme katsayısı; seri modeldeki eşdeğer 0.35\'ten yüksek.'),
      coastLocking: est(0.25, '1', 'Motor freninde çekişin yarısı (1.5 yollu).'),
    }],
    compatibility: compat(['lsd']),
    game: price(1450),
  };
}

function finalDrive(): PartDefinition {
  return {
    schemaVersion: 1,
    id: 'final-drive-391',
    name: 'Kısa son çevrim oranı, 3.91',
    category: 'drivetrain',
    slot: 'final-drive',
    massAdded: [], massRemoved: [],
    effects: [{ kind: 'finalDrive', ratio: est(3.91, '1', 'Genel kısa oran; seri oran 3.62 (BMW). Belirli bir ürün iddiası değildir.') }],
    compatibility: compat(['final-drive']),
    game: price(900),
  };
}

// ------------------------------------------------------------- şasi, aero

function rollCage(): PartDefinition {
  return {
    schemaVersion: 1,
    id: 'roll-cage-bolt-in',
    name: 'Cıvatalı çelik roll cage (arka yarım kafes)',
    category: 'chassis',
    slot: 'roll-cage',
    massAdded: [mass('kafes', 28, [0.75, 0, 0.8], [6, 4, 6], 'Çelik boru yarım kafes; genel ağırlık.')],
    massRemoved: [],
    effects: [{ kind: 'notModeled', description: 'Şasi burulma rijitliği artışı modellenmedi (gövde rijit cisim; Aşama 9 node-beam).' }],
    compatibility: compat(['roll-cage']),
    game: price(1100),
  };
}

function bucketSeat(): PartDefinition {
  return {
    schemaVersion: 1,
    id: 'seat-bucket-driver',
    name: 'Kabuk koltuk, sürücü (seri koltuk sökülür)',
    category: 'chassis',
    slot: 'seat-driver',
    massAdded: [mass('kabuk koltuk', 9, [1.15, 0.37, 0.36], [0.5, 0.45, 0.3], 'Cam elyafı kabuk + ray + konsol; genel.')],
    massRemoved: ['seat-driver'],
    effects: [],
    compatibility: compat(['bucket-seat']),
    game: price(850),
  };
}

function removePassengerSeat(): PartDefinition {
  return {
    schemaVersion: 1,
    id: 'seat-passenger-removed',
    name: 'Yolcu koltuğu sökümü',
    category: 'chassis',
    slot: 'seat-passenger',
    massAdded: [],
    massRemoved: ['seat-passenger'],
    effects: [{ kind: 'notModeled', description: 'Yalnızca kütle değişir; trafiğe uygunluk ve emniyet kemeri gibi konular oyun kuralıdır.' }],
    compatibility: compat(['passenger-seat-removed']),
    game: price(0),
  };
}

function rearWing(): PartDefinition {
  return {
    schemaVersion: 1,
    id: 'rear-wing-gt',
    name: 'Ayaklı arka kanat (GT tipi)',
    category: 'aero',
    slot: 'rear-wing',
    massAdded: [mass('arka kanat', 6, [-0.85, 0, 1.15], [0.6, 0.1, 0.6], 'Kompozit kanat + ayaklar; bagaj kapağı arka ucunda.')],
    massRemoved: [],
    effects: [{
      kind: 'aeroElement', name: 'arka kanat',
      position: est([-0.85, 0, 1.15] as const, 'm', 'Basınç merkezi: arka aksın 0.85 m gerisi, 1.15 m yükseklik.'),
      dragArea: est(0.07, 'm^2', 'C_x·A katkısı; tipik tek elemanlı kanat.'),
      downforceArea: est(0.30, 'm^2', 'C_z·A; ≈1.2 m² kanat alanı, C_L ≈ 0.25 (araç arkasındaki bozulmuş akış dahil).'),
      sideForceSlopeArea: est(0.1, 'm^2/rad', 'Ayaklar ve uç plakalar; küçük.'),
    }],
    compatibility: compat(['wing']),
    game: price(1300),
  };
}

function frontSplitter(): PartDefinition {
  return {
    schemaVersion: 1,
    id: 'front-splitter',
    name: 'Ön splitter',
    category: 'aero',
    slot: 'front-splitter',
    massAdded: [mass('splitter', 3, [3.55, 0, 0.12], [0.4, 0.05, 0.4], 'Kompozit plaka; ön tamponun altında.')],
    massRemoved: [],
    effects: [{
      kind: 'aeroElement', name: 'ön splitter',
      position: est([3.55, 0, 0.12] as const, 'm', 'Ön aksın ≈0.82 m önü, zemine yakın.'),
      dragArea: est(0.01, 'm^2', 'Küçük sürüklenme katkısı.'),
      downforceArea: est(0.10, 'm^2', 'C_z·A; tek başına küçük bastırma; zemin etkisi modellenmedi.'),
      sideForceSlopeArea: est(0, 'm^2/rad', 'İhmal edildi.'),
    }, { kind: 'notModeled', description: 'Yerden yüksekliğe bağlı zemin etkisi bu parçada kullanılmadı.' }],
    compatibility: compat(['splitter']),
    game: price(450),
  };
}

/** E46 M3 kataloğu: kimlik → parça. Sıra arayüzdeki sıradır. */
export const E46_M3_CATALOG: readonly PartDefinition[] = [
  coilover('front'), coilover('rear'),
  loweringSprings('front'), loweringSprings('rear'),
  camberPlates(),
  adjustableArb('front'), adjustableArb('rear'),
  lightWheels('front'), lightWheels('rear'),
  tires('front', 'sport'), tires('rear', 'sport'),
  tires('front', 'semiSlick'), tires('rear', 'semiSlick'),
  tires('rear', 'drift'),
  plateLsd(), finalDrive(),
  rollCage(), bucketSeat(), removePassengerSeat(),
  rearWing(), frontSplitter(),
];

/** Kataloğun yuvaları (E46_M3_SLOTS'un parça alan alt kümesi; test bunu denetler). */
export function catalogSlots(catalog: readonly PartDefinition[]): string[] {
  return [...new Set(catalog.map((p) => p.slot))];
}

