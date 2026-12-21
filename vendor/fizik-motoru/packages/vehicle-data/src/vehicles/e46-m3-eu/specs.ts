/**
 * BMW E46 M3 Coupé (AB, 6 vites manuel, S54B32) — kaynaklı temel teknik
 * veriler, SI cinsinden.
 *
 * Birincil kaynak BMW AG'nin AB veri sayfasıdır (bmwag-2005-m3-coupe-td).
 * ABD kaynakları yalnızca AB sayfasında olmayan, pazardan bağımsız değerler
 * için kullanılır ve kayıtta notla belirtilir.
 *
 * Bu dosya yalnızca kaynaklarda doğrudan yazan değerleri içerir. Fizik
 * modelinin istediği ama yayımlanmayan büyüklükler (atalet tensörü, CoG
 * yüksekliği, yay/amortisör eğrileri, lastik katsayıları, tork eğrisinin
 * tamamı) ayrı bir dosyada tahmini/kalibre olarak tutulacak (R8).
 */
import type { Sourced } from '../../schemas/provenance.ts';

const IN = 0.0254;
const RPM = (2 * Math.PI) / 60;
type Orig = { value: number | string; unit: string };
const src = (source: string) => (value: number, unit: string, original: Orig, note?: string): Sourced => ({
  value, unit, provenance: 'measured', sources: [source], original, ...(note ? { note } : {}),
});
const eu = src('bmwag-2005-m3-coupe-td');
const usPr = src('bmwna-2001-m3-my2002');
const s54 = src('bmw-training-s54b32');
const text = (value: string, unit: string, source: string): Sourced<string> => ({ value, unit, provenance: 'measured', sources: [source] });

export const E46_M3_EU_SPECS = {
  schemaVersion: 1,
  market: 'EU',
  body: 'coupe',
  transmission: '6-speed manual (Getrag Type D)',
  dimensions: {
    length: eu(4.492, 'm', { value: 4492, unit: 'mm' }),
    width: eu(1.78, 'm', { value: 1780, unit: 'mm' }),
    heightUnladen: eu(1.372, 'm', { value: 1372, unit: 'mm' }),
    wheelbase: eu(2.731, 'm', { value: 2731, unit: 'mm' }),
    trackFront: eu(1.508, 'm', { value: 1508, unit: 'mm' }, 'ABD bülteni 59.4 in = 1.509 m ile tutarlı.'),
    trackRear: eu(1.525, 'm', { value: 1525, unit: 'mm' }, 'ABD bülteni 60.0 in = 1.524 m ile tutarlı.'),
    turningCircle: eu(11.0, 'm', { value: '11,0', unit: 'm' }),
  },
  masses: {
    unladenEU: eu(1570, 'kg', { value: 1570, unit: 'kg' }, 'AB boş ağırlığı: DIN sürüşe hazır ağırlık + 75 kg sürücü ve bagaj (sayfa dipnotu 1).'),
    unladenDIN: eu(1495, 'kg', { value: '1570 − 75', unit: 'kg' }, 'Dipnot 1\'den türetildi: AB değeri eksi 75 kg. Sürüşe hazır, depo dolu, sürücüsüz.'),
    payloadDIN: eu(505, 'kg', { value: 505, unit: 'kg' }),
    grossVehicleMassDIN: eu(2000, 'kg', { value: 2000, unit: 'kg' }),
    permittedAxleLoadFront: eu(970, 'kg', { value: 970, unit: 'kg' }, 'İzin verilen azami aks yükü; statik dağılım değildir.'),
    permittedAxleLoadRear: eu(1140, 'kg', { value: 1140, unit: 'kg' }, 'İzin verilen azami aks yükü; statik dağılım değildir.'),
    frontFraction: usPr(0.503, '1', { value: '50.3 / 49.7', unit: '%' }, 'ABD coupe değeri; AB sayfasında statik dağılım yok. AB donanım farkı dağılımı biraz değiştirebilir.'),
    fuelTankVolume: eu(0.063, 'm^3', { value: 63, unit: 'l' }, 'Yaklaşık ("ca.").'),
  },
  aero: {
    dragArea: eu(0.688, 'm^2', { value: '0,688', unit: 'cX x A' }),
  },
  engine: {
    displacement: eu(3.246e-3, 'm^3', { value: 3246, unit: 'cm^3' }),
    bore: eu(0.087, 'm', { value: '87,0', unit: 'mm' }),
    stroke: eu(0.091, 'm', { value: '91,0', unit: 'mm' }),
    compressionRatio: eu(11.5, '1', { value: '11,5', unit: ':1' }),
    maxPower: eu(252e3, 'W', { value: '252 / 343', unit: 'kW / PS' }),
    maxPowerSpeed: eu(7900 * RPM, 'rad/s', { value: 7900, unit: 'min^-1' }),
    maxTorque: eu(365, 'N*m', { value: 365, unit: 'Nm' }),
    maxTorqueSpeed: eu(4900 * RPM, 'rad/s', { value: 4900, unit: 'min^-1' }),
    fuelResearchOctane: eu(98, '1', { value: 98, unit: 'ROZ' }),
    maxSpeed: s54(8000 * RPM, 'rad/s', { value: 8000, unit: 'rpm' }, 'Devir sınırı, ABD eğitim modülü; pazardan bağımsız kabul edildi.'),
    intakeValveDiameter: s54(0.035, 'm', { value: 35, unit: 'mm' }),
    exhaustValveDiameter: s54(0.0305, 'm', { value: 30.5, unit: 'mm' }),
  },
  drivetrain: {
    gearRatios: { ...eu(0, '1', { value: '4,227 / 2,528 / 1,669 / 1,226 / 1,000 / 0,828', unit: ':1' }), value: [4.227, 2.528, 1.669, 1.226, 1.0, 0.828] } as Sourced<readonly number[]>,
    reverseRatio: eu(3.746, '1', { value: '3,746', unit: ':1' }),
    finalDriveRatio: eu(3.62, '1', { value: '3,620', unit: ':1' }),
    differential: text('M Differenzialsperre (değişken kilitli diferansiyel)', 'tanım', 'bmwag-2005-m3-coupe-td'),
  },
  steering: {
    overallRatio: eu(15.4, '1', { value: '15,4', unit: ':1' }),
  },
  wheels: {
    rimDiameter: eu(18 * IN, 'm', { value: 18, unit: 'in' }),
    rimWidthFront: eu(8 * IN, 'm', { value: '8J x 18', unit: 'in' }),
    rimWidthRear: eu(9 * IN, 'm', { value: '9J x 18', unit: 'in' }),
    tireFront: text('225/45 ZR18', 'ETRTO', 'bmwag-2005-m3-coupe-td'),
    tireRear: text('255/40 ZR18', 'ETRTO', 'bmwag-2005-m3-coupe-td'),
  },
  brakes: {
    caliper: text('tek pistonlu yüzer kaliper, ön ve arka', 'tanım', 'bmwag-2005-m3-coupe-td'),
    discDiameterFront: eu(0.325, 'm', { value: '325, belüftet', unit: 'mm' }),
    discDiameterRear: eu(0.328, 'm', { value: '328, belüftet', unit: 'mm' }),
    discThicknessFront: usPr(0.028, 'm', { value: 28, unit: 'mm' }, 'ABD bülteni; AB sayfasında kalınlık yok.'),
    discThicknessRear: usPr(0.020, 'm', { value: 20, unit: 'mm' }, 'ABD bülteni; AB sayfasında kalınlık yok.'),
  },
  /** Üretici performans değerleri (Aşama 6 doğrulama hedefleri; koşullar belirtilmemiş, R9). */
  performance: {
    accel0to100: eu(5.2, 's', { value: '5,2', unit: 's' }),
    standing1000m: eu(24.2, 's', { value: '24,2', unit: 's' }),
    accel80to120Gear4: eu(5.3, 's', { value: '5,3', unit: 's' }),
    topSpeedLimited: eu(250 / 3.6, 'm/s', { value: 250, unit: 'km/h' }, 'Elektronik sınırlı (dipnot 3).'),
  },
} as const;
