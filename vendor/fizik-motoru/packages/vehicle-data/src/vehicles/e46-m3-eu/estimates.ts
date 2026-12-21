/**
 * BMW E46 M3 Coupé (AB) — fizik modelinin istediği ama yayımlanmayan
 * parametreler (R8). HEPSİ TAHMİNİDİR (estimated); her kaydın notunda
 * varsayım ve gerekçe yazılıdır. Aşama 6'da ölçülmüş performans verilerine
 * göre kalibre edilecekler. Gerçek araç verisi gibi sunulmamalıdır.
 */
import type { Sourced } from '../../schemas/provenance.ts';

const DEG = Math.PI / 180;
const est = <T>(value: T, unit: string, note: string, uncertainty?: number): Sourced<T> => ({
  value, unit, provenance: 'estimated', note, ...(uncertainty !== undefined ? { uncertainty } : {}),
});
/** Aşama 6'da ölçülmüş performans verisine göre ayarlanan değer (kaynak + yöntem notu zorunlu). */
const cal = <T>(value: T, unit: string, sources: readonly string[], note: string): Sourced<T> => ({
  value, unit, provenance: 'calibrated', sources, note,
});
const RPM = (2 * Math.PI) / 60;

export const E46_M3_EU_ESTIMATES = {
  schemaVersion: 1,
  mass: {
    centerOfMassHeight: est(0.47, 'm', 'Zeminden, sürüşe hazır (DIN). Yayımlanmıyor. Aynı sınıf sedan/coupe ölçümleri 0.45–0.55 m; M3 alçak ve hafif alüminyum ön takımlı olduğundan alt yarıda seçildi.', 0.04),
    rollGyrationRadiusSq: est(0.33, 'm^2', 'Ixx/m. Binek araç atalet ölçümlerinin (NHTSA ölçüm serileri) tipik aralığı 0.28–0.40 m².', 0.05),
    pitchGyrationRadiusSq: est(1.62, 'm^2', 'Iyy/m. Tipik aralık 1.4–1.9 m²; dingil mesafesi 2.73 m olan araç için orta değer.', 0.2),
    yawGyrationRadiusSq: est(1.70, 'm^2', 'Izz/m. Tipik aralık 1.5–2.0 m²; Iyy\'den biraz büyük.', 0.2),
    wheelAssemblyFront: est(21, 'kg', '18x8 alüminyum jant (~10.5 kg) + 225/45ZR18 lastik (~10.5 kg).', 2),
    wheelAssemblyRear: est(23, 'kg', '18x9 jant (~11 kg) + 255/40ZR18 lastik (~12 kg).', 2),
    unsprungFront: est(42, 'kg', 'Köşe başına: tekerlek takımı + göbek + fren + salıncak/amortisör payı (alüminyum ön salıncaklar).', 5),
    unsprungRear: est(47, 'kg', 'Köşe başına: tekerlek takımı + göbek + fren + aks mili ve bağlantı payı.', 5),
    spinInertiaFront: est(1.35, 'kg*m^2', 'Tekerlek takımı + disk + göbek; 0.33 m yarıçaplı 21 kg takım için.', 0.2),
    spinInertiaRear: est(1.55, 'kg*m^2', 'Arka takım + disk + aks mili payı.', 0.2),
    wheelGyrationRadiusRatio: est(0.85, '1', 'Tekerlek takımı kütle elemanı için ince çember yarıçapı / lastik yarıçapı (gövde ataletine katkı).', 0.1),
    /**
     * Ön koltuklar (Aşama 8): gövdeden ayrı kütle elemanı olarak modellenir ki
     * koltuk değiştiren parçalar seri koltuğu gerçekten çıkarabilsin. Toplam
     * kütle, kütle merkezi ve atalet değişmez (gövde elemanı buna göre türetilir).
     */
    frontSeat: est(22, 'kg', 'Seri spor koltuk (ray, mekanizma ve kumaş/deri döşeme dahil). Yayımlanmıyor; bu sınıf koltuklar için tipik 18–28 kg.', 5),
    frontSeatPosition: est([1.2, 0.37, 0.42] as const, 'm', 'Koltuk kütle merkezi (referans: arka aks altında zemin). Sol direksiyonlu araçta sürücü y > 0. Dingil mesafesi 2.731 m olan coupe için ölçeklenmiş tipik konum.'),
    frontSeatInertia: est([1.1, 1.0, 0.6] as const, 'kg*m^2', 'Koltuğun kendi kütle merkezi etrafında köşegen atalet; 0.55×0.5×0.95 m kutu yaklaşımı.'),
  },
  suspension: {
    rideFrequencyFront: est(1.5, 'Hz', 'Yay sabiti bu sürüş frekansından türetildi: k_t = (2πf)²·m_asılı. Sportif binek araçlar için tipik 1.3–1.8 Hz.', 0.2),
    rideFrequencyRear: est(1.7, 'Hz', 'Arka ön\'den yüksek (düz sürüş için olağan).', 0.2),
    motionRatioFront: est(0.95, '1', 'Ön MacPherson: yay/amortisör tekerleğe çok yakın.', 0.03),
    motionRatioRear: est(0.70, '1', 'Arka çok kollu aksta yay salıncak üzerinde.', 0.08),
    dampingRatioBump: est(0.30, '1', 'Kritik sönüm oranı, sıkışma (düşük hız); amortisör katsayısı bundan türetildi.', 0.1),
    dampingRatioRebound: est(0.55, '1', 'Kritik sönüm oranı, açılma (düşük hız).', 0.1),
    antiRollBarFront: est(30000, 'N/m', 'Tekerlekte sol-sağ fark başına. Yayımlanmıyor; hafif önden kayma dengesi için seçildi; Aşama 6 skidpad ile kalibre edilecek.', 10000),
    antiRollBarRear: est(14000, 'N/m', 'Bkz. ön.', 6000),
    rollCenterHeightFront: est(0.06, 'm', 'MacPherson için tipik 0.03–0.10 m.', 0.03),
    rollCenterHeightRear: est(0.11, 'm', 'Çok kollu arka aks için tipik 0.08–0.15 m.', 0.04),
    antiPitchFront: est(0.05, 'rad', 'Veri sayfası ön için "Bremsnickreduzierung" (anti-dive) diyor; açı yayımlanmıyor.', 0.03),
    antiPitchRear: est(-0.10, 'rad', 'Veri sayfası arka için "Anfahr- und Bremsnickausgleich" diyor; açı yayımlanmıyor.', 0.05),
    staticCamberFront: est(-1.3 * DEG, 'rad', 'Fabrika hizalama değerine yakın tahmin.', 0.5 * DEG),
    staticCamberRear: est(-1.8 * DEG, 'rad', 'Fabrika hizalama değerine yakın tahmin.', 0.5 * DEG),
    camberGainFront: est(-0.5, 'rad/m', 'MacPherson tipik değeri.', 0.3),
    camberGainRear: est(-0.9, 'rad/m', 'Çok kollu aks tipik değeri.', 0.3),
    staticToeRear: est(0.1 * DEG, 'rad', 'Hafif toe-in.', 0.1 * DEG),
    caster: est(7 * DEG, 'rad', 'E46 ön takımı için tipik.', 1 * DEG),
    kingpinInclination: est(13 * DEG, 'rad', 'MacPherson tipik.', 2 * DEG),
    bumpStopGap: est(0.06, 'm', 'Tasarım konumundan tampona.', 0.02),
    droopTravel: est(0.09, 'm', 'Tasarım konumundan sarkma sınırına.', 0.02),
    steeringAckermann: est(0.6, '1', 'Kısmi Ackermann.', 0.2),
    maxSteeringWheelAngle: est(8.0, 'rad', '15.4 oranla ≈ 30° tekerlek açısı; 11.0 m dönüş çapıyla uyumlu mertebe.', 1),
  },
  tires: {
    magicFormulaFront: est('synthetic-225', 'set', 'MF katsayıları yayımlanmıyor (R7). Aşama 3\'ün sentetik sokak lastiği seti, yarıçap ve nominal yük E46 ön ölçüsüne göre değiştirildi. Aşama 6\'da kalibre edilecek.'),
    magicFormulaRear: est('synthetic-255', 'set', 'Bkz. ön; daha geniş arka lastik için tutuş ve rijitlik %5 artırıldı (tahmin).'),
    unloadedRadiusFront: est(0.3299, 'm', '225/45R18 nominal: (18·25.4 + 2·0.45·225)/2 mm. Gerçek lastik çapı markaya göre ±%1.', 0.004),
    unloadedRadiusRear: est(0.3306, 'm', '255/40R18 nominal: (18·25.4 + 2·0.40·255)/2 mm.', 0.004),
    longitudinalGripScale: cal(0.97, '1', ['edmunds-2008-m3-lt'], 'PDX1 çarpanı. Önceki değer 1.0 (tahmini). Yöntem: test pistinde ABS\'li tam fren, 96.56 km/h\'den (60 mph) duruş mesafesi Edmunds\'ın 111 ft (33.83 m) ölçümüne ikiye bölmeyle eşlendi (Aşama 6). Not: ABD aracı, aşınmış orijinal lastik, yol ve sıcaklık koşulları bilinmiyor.'),
    lateralGripScale: cal(1.0, '1', ['edmunds-2008-m3-lt'], 'PDY1 çarpanı. Değişmedi: 30.48 m yarıçaplı skidpad\'de model 0.876 g veriyor, Edmunds 0.87 g (Aşama 6). Edmunds skidpad çapını belirtmiyor; 200 ft çap varsayıldı (tahmin).'),
    verticalStiffness: est(270e3, 'N/m', 'Alçak profilli 18" lastik için tipik 240–320 kN/m.', 40e3),
    pressure: est(240e3, 'Pa', 'Çalışma basıncı (sıcak); kapı etiketindeki değer burada doğrulanmadı.', 20e3),
  },
  engine: {
    flywheelAndCrankInertia: est(0.14, 'kg*m^2', 'Krank + volan + debriyaj; tek kütleli volan. Yayımlanmıyor.', 0.04),
    throttleTotalArea: est(6 * Math.PI * 0.025 ** 2, 'm^2', 'Altı ayrı kelebek; boğaz çapı ~50 mm kabulü.', 0.002),
    frictionMep: est({ c0: 0.55e5, c1: 0.035e5, c2: 0.0018e5 }, 'Pa', 'FMEP = c0 + c1·S_p + c2·S_p² (S_p ortalama piston hızı, m/s). Sentetik motorun katsayıları, yüksek devirli motor için hafif düşük seçildi.'),
    combustionEfficiencyFactor: est(0.74, '1', 'Endike verimin ideal Otto verimine oranı; sentetik 0.72\'den hafif yüksek (sıkıştırma 11.5, dört supap).', 0.04),
    idleSpeed: est(850 * RPM, 'rad/s', 'Tipik rölanti.', 50 * RPM),
    torqueCurveShape: cal(
      [
        [1000, 219], [2000, 263], [3000, 285], [4000, 306], [6000, 352], [7000, 330],
      ] as const,
      'rpm, N*m',
      ['bmwag-2005-m3-coupe-td'],
      'Tam gaz tork eğrisinin BMW\'nin vermediği noktaları (devir, N·m). 4900 d/d 365 N·m ve 7900 d/d 252 kW ayrıca BMW verisidir. Önceki (tahmini) değerler 250/300/325/350 (1000–4000 d/d). Yöntem: ≤ 4000 d/d noktaları ortak bir çarpanla (0.876) ölçeklendi; test pistinde 4. viteste 80–120 km/h süresi BMW\'nin 5.3 s değerine eşlendi (Aşama 6). 6000/7000 d/d noktaları tahmini kaldı. Tek bir ara hızlanma ölçümüyle eğrinin ŞEKLİ değil, yalnızca 2900–4400 d/d bölgesinin ortalaması kalibre edilebilir.',
    ),
  },
  drivetrain: {
    clutchMaxTorque: est(500, 'N*m', 'Motor tepe torkunun ~1.4 katı.', 80),
    gearboxEfficiency: est(0.97, '1', 'Manuel kutu tipik.', 0.01),
    finalDriveEfficiency: est(0.97, '1', 'Tipik.', 0.01),
    differentialLocking: est(0.35, '1', 'M Variable Diff Lock hız farkına duyarlıdır; model yalnızca tork duyarlı plakalı LSD içerir. Eşdeğer kilitleme katsayısı tahmini; bu bir model yaklaşımıdır.', 0.15),
  },
  /**
   * Seri araçta yapılabilen ayarlar (Aşama 8). BMW fabrika hizalama
   * toleranslarını burada doğrulamadık; aralıklar tahminidir.
   */
  adjustability: {
    tirePressureMin: est(160e3, 'Pa', 'Oyun içi alt sınır (sıcak). Üretici etiketi doğrulanmadı; genel güvenli aralık.'),
    tirePressureMax: est(320e3, 'Pa', 'Oyun içi üst sınır (sıcak). Lastik yanağındaki en büyük basınçtan küçük tutuldu (genel).'),
    tirePressureStep: est(5e3, 'Pa', '0.05 bar adım; tipik dijital basınç göstergesi çözünürlüğü.'),
    toeFrontMin: est(-0.3 * DEG, 'rad', 'Ön toe rot başlarından ayarlanır. Aralık tahmini (±0.3°).'),
    toeFrontMax: est(0.3 * DEG, 'rad', 'Bkz. toeFrontMin.'),
    toeRearMin: est(-0.1 * DEG, 'rad', 'Arka toe eksantrik cıvatayla ayarlanır (varsayım). Aralık tahmini.'),
    toeRearMax: est(0.4 * DEG, 'rad', 'Bkz. toeRearMin.'),
    camberRearMin: est(-2.5 * DEG, 'rad', 'Arka kamberin eksantrik cıvatayla ayarlandığı varsayıldı; aralık tahmini. Ön kamber seri araçta ayarlanamaz (kamber plakası gerekir).'),
    camberRearMax: est(-1.0 * DEG, 'rad', 'Bkz. camberRearMin.'),
    alignmentStep: est(0.05 * DEG, 'rad', 'Hizalama cihazı çözünürlüğü mertebesi (0.05°).'),
  },
  brakes: {
    pistonDiameterFront: est(0.057, 'm', 'Tek pistonlu yüzer kaliper (BMW verisi); piston çapı yayımlanmıyor.', 0.004),
    pistonDiameterRear: est(0.042, 'm', 'Bkz. ön.', 0.004),
    padHeightFront: est(0.05, 'm', 'Tipik.', 0.01),
    padHeightRear: est(0.045, 'm', 'Tipik.', 0.01),
    discMassFront: est(10, 'kg', '325×28 mm havalandırmalı dökme demir disk.', 1.5),
    discMassRear: est(8, 'kg', '328×20 mm havalandırmalı disk.', 1.5),
    masterCylinderDiameter: est(0.0254, 'm', 'Tandem ana silindir; yayımlanmıyor.', 0.002),
  },
  aero: {
    liftAreaFront: est(-0.06, 'm^2', 'C_z·A; negatif = kaldırma. Yayımlanmıyor; seri sedan/coupe için küçük kaldırma.', 0.05),
    liftAreaRear: est(-0.04, 'm^2', 'Bkz. ön.', 0.05),
    sideForceSlopeArea: est(1.6, 'm^2/rad', 'Yan kuvvet eğimi; tipik.', 0.5),
    dragCenter: est([1.64, 0, 0.55] as const, 'm', 'Sürüklenme ve yan kuvvet basınç merkezi (referans çerçevesi); dingil mesafesinin %60\'ı önde, 0.55 m yükseklik. Yayımlanmıyor.'),
    liftHeight: est(0.3, 'm', 'Ön/arka kaldırma kuvvetlerinin aks üstünde uygulandığı yükseklik.', 0.1),
  },
  /**
   * Araca özgü olmayan genel bileşen değerleri (Aşama 2–4 sentetik aracıyla
   * aynı). Alt sistem başına tek kayıt; içindeki her sayı tahminidir.
   */
  generic: {
    engine: est({
      cycleGamma: 1.3, exhaustBackpressureCoefficient: 6.8e5,
      throttleDischargeCoefficient: 0.8, throttleLeakageArea: 2e-6, idleBypassMaxArea: 1.5e-4,
      fuelLowerHeatingValue: 43e6, stoichiometricAfr: 14.7,
      partLoadLambda: 1, fullLoadLambda: 0.88, enrichmentStart: 0.85,
      idleKp: 0.004, idleKi: 0.02, revLimitHysteresisRpm: 200,
      overrunCutAboveRpm: 1500, overrunResumeBelowRpm: 1100, minCombustionRpm: 150,
      starterTorque: 120, starterCutoutRpm: 600,
    }, 'karışık SI', 'Benzinli motor için genel değerler (yakıt ısıl değeri, stokiyometrik oran, karışım, rölanti denetleyicisi, marş). Sentetik motorla aynı; S54\'e özgü değil.'),
    drivetrain: est({
      clutchEngagedBelow: 0.15, clutchDisengagedAbove: 0.85,
      gearboxInputInertia: 0.02, gearboxOutputInertia: 0.03, gearboxDragTorque: 1.0, gearboxViscousDrag: 0.002,
      carrierInertia: 0.05, lsdPreloadTorque: 30, lsdCoastFraction: 0.5,
    }, 'karışık SI', 'Debriyaj pedal aralığı, kutu ataletleri ve sürüklenmeleri, diferansiyel ön yükü; genel değerler.'),
    tire: est({
      verticalStiffnessPressureFactor: 0.7, verticalDamping: 200,
      longitudinalCarcassStiffness: 450e3, lateralCarcassStiffness: 160e3, carcassPressureFactor: 0.4,
      longitudinalCarcassDamping: 1500, lateralCarcassDamping: 2500, carcassDampingFadeSpeed: 3,
      QSY1: 0.011, QSY3: 0.0015, rollingResistanceReferenceSpeed: 16.7,
      heatCapacity: 6000, slipHeatFraction: 0.5, rollingHeatFraction: 1, convectionH0: 10, convectionH1: 6, convectionArea: 0.5, roadConductance: 20,
    }, 'karışık SI', 'Karkas, yuvarlanma direnci ve ısıl model katsayıları; Aşama 3–4 sentetik lastiğiyle aynı.'),
    tireLayeredThermal: est({
      surfaceHeatCapacity: 1000, carcassHeatCapacity: 4800, gasHeatCapacity: 90,
      surfaceCarcassConductance: 40, carcassGasConductance: 7, gasRimConductance: 1.5,
      sidewallConductance: { g0: 3, g1: 2 }, pressureReferenceTemperature: 320.15,
    }, 'karışık SI', 'Üç düğümlü lastik ısıl modeli (Aşama 9). Toplam kapasite tek düğümlü modelle aynı mertebe (≈6 kJ/K); sırt yüzeyi ince bir kauçuk katmanı (kauçuk kötü iletken: sırt–karkas ≈ 40 W/K), iç hava ≈ 0.1 kg. Ayar basıncı (240 kPa, sıcak) iç hava 47 °C\'deyken (sokak hamurunun en iyi sıcaklığı) geçerli kabul edildi; başka hamurla lastikler kendi en iyi sıcaklığında başladığı için başlangıç basıncı ideal gaz yasasıyla farklıdır. Hepsi tahmini.'),
    suspension: est({
      damperFastToSlowRatio: 0.5, damperKneeSpeed: 0.1, bumpStopRate: 100e3, bumpStopProgressiveRate: 2e6, droopStopRate: 200e3,
    }, 'karışık SI', 'Amortisör yüksek hız eğimi, diz hızı ve tampon rijitlikleri; genel değerler.'),
    brakes: est({
      maxPedalForce: 500, pedalRatio: 4, boosterGain: 4, boosterMaxOutputForce: 9000,
      proportioningKneePressure: 4e6, proportioningSlope: 0.4, lineTimeConstant: 0.03,
      discSpecificHeat: 460, discCoolingAreaFront: 0.15, discCoolingAreaRear: 0.12, convectionH0: 15, convectionH1Front: 10, convectionH1Rear: 8,
      emissivity: 0.55, padThicknessFront: 0.012, padThicknessRear: 0.01, padWearRate: 5e-11, handbrakeMaxTorque: 700,
      padFrictionTemperatures: [293, 373, 573, 773, 873, 973], padFrictionValues: [0.36, 0.4, 0.42, 0.38, 0.3, 0.22],
    }, 'karışık SI', 'Pedal/servo, oran valfi, hat gecikmesi, disk ısıl ve balata sürtünme tablosu; Aşama 4 sentetik freniyle aynı.'),
    abs: est({
      sampleRate: 120, slipUpper: 0.15, slipLower: 0.08, wheelDecelThreshold: 60, dumpRate: 300e6, buildRate: 40e6,
      buildRateFast: 200e6, rebuildFraction: 0.7, referenceDecelLimit: 14, referenceAccelLimit: 3, minSpeed: 2,
    }, 'karışık SI', 'ABS ayarları sentetik; BMW/Bosch DSC ayarı yayımlanmıyor.'),
    tcs: est({
      sampleRate: 120, targetSlip: 0.1, kp: 3, ki: 10, brakeGain: 30e6, maxBrakePressure: 4e6, minReferenceSpeed: 2,
    }, 'karışık SI', 'DSC çekiş denetimi yerine genel TCS ayarı (sentetik).'),
    esc: est({
      sampleRate: 100, characteristicSpeed: 25, maxLateralAcceleration: 8.5, deadband: 0.03, deadbandRelative: 0.1,
      pressureGain: 40e6, maxPressure: 8e6, throttleGain: 4, minSpeed: 5, understeerDelay: 0.25,
    }, 'karışık SI', 'DSC yalpa denetimi yerine genel ESC ayarı (Aşama 9). Karakteristik hız ve yanal ivme tavanı modelin skidpad sonucuna (≈0.88 g) göre seçildi; kazançlar tahmini. BMW/Bosch DSC ayarı yayımlanmıyor.'),
    engineThermal: est({
      coolantHeatCapacity: 80e3, oilHeatCapacity: 15e3, wallHeatFraction: 0.45, frictionToOilFraction: 0.6,
      oilCoolantConductance: 200, sumpConductance: { g0: 10, g1: 1.5 }, engineSurfaceConductance: 15,
      radiator: { area: 0.35, ramFactor: 0.25, fanAirSpeed: 4, effectiveness: 0.7, pumpCapacityPerRadS: 12 },
      thermostat: { openStart: 361.15, openFull: 373.15 }, fan: { on: 375.15, off: 369.15 },
      damage: { overrevSpeed: 8600 * RPM, overrevRate: 40, coolantBoil: 398.15, overheatRate: 0.002, oilLimit: 423.15, oilRate: 0.002 },
    }, 'karışık SI', 'Motor ısıl modeli ve hasar (Aşama 9). Hepsi tahmini: blok + su ≈ 80 kJ/K, yağ ≈ 15 kJ/K (≈5.5 L yağ + krank), yakıt enerjisinin işe dönmeyen kısmının %45\'i suya (benzinli motorlar için tipik), radyatör 0.35 m², pompa debisi 7000 d/d\'de ≈2.5 kg/s. Termostat 88–100 °C, fan 102/96 °C, basınçlı suyun kaynaması 125 °C, yağ sınırı 150 °C. Mekanik devir sınırı (supap yüzmesi) 8600 d/d (devir kesici 8000 d/d, BMW). Hasar hızları oyun dengesi için seçildi: 9000 d/d\'de 1 s ≈ %9 hasar.'),
    speedLimiter: est({
      kp: 0.3, ki: 0.2, band: 3, sampleRate: 50,
    }, 'karışık SI', 'Hız sınırlayıcı kazançları (Aşama 9); sınır hızın kendisi BMW verisidir (specs.performance.topSpeedLimited).'),
  },
} as const;
