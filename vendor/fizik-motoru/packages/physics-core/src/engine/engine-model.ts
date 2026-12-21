/**
 * Ortalama değerli motor modeli (mean-value engine model, MVEM) — dört zamanlı
 * buji ateşlemeli, atmosferik motor.
 *
 * Bir motor çevrimi (2 tur = 4π rad) üzerinden ortalanmış büyüklüklerle
 * çalışır; tek tek silindir olayları modellenmez. Her parçanın fiziksel
 * etkisi, aşağıdaki denklemlerdeki bir parametreye karşılık gelir
 * (bkz. docs/physics/powertrain.md):
 *
 *  Hava yolu (yarı-statik emme manifoldu):
 *    ṁ_gaz = C_d·A_gaz·p₀/√(R·T₀)·Ψ(p_m/p₀)                 gaz kelebeği akışı
 *    ṁ_sil = η_v(ω)·f_art(p_m)·(p_m/(R·T_m))·V_d·ω/(4π)       silindire giren hava
 *    p_m, ṁ_gaz = ṁ_sil olacak şekilde çözülür.
 *    f_art = (r_c − (p_eg/p_m)^(1/γ_c)) / (r_c − 1)           artık gaz düzeltmesi
 *    p_eg  = p₀ + k_eg·ṁ²                                     egzoz karşı basıncı
 *
 *  Tork:
 *    η_i  = k_yanma·(1 − r_c^(1−γ_c))                         Otto çevrimi × kayıp faktörü
 *    ṁ_yanan = min(ṁ_yakıt, ṁ_hava/AFR_st)
 *    T_end = η_i·Q_AID·ṁ_yanan/ω                              endike (brüt) tork
 *    T_pomp = −V_d·(p_eg − p_m)/(4π)                          pompalama kaybı
 *    T_sürt = V_d·FMEP(S_p)/(4π),  FMEP = c₀ + c₁S_p + c₂S_p², S_p = s·ω/π
 *
 * Sürtünme torku bu modülde bir **kapasite** olarak döner: aktarma organı
 * çözücüsü onu yere karşı bir sürtünme elemanı olarak uygular. Böylece duran
 * motor ileri-geri titremez (statik sürtünme doğru modellenir).
 *
 * ω → 0'da hava akışı ω ile orantılı olarak sıfıra gider; tork ifadeleri bu
 * limitte sonlu ve süreklidir (ω = 0 ayrıca ele alınır).
 */
import { Table1D } from '../math/table1d.ts';
import { AIR_GAS_CONSTANT, orificeMassFlow, type AmbientConditions } from './air.ts';

export interface EngineParams {
  readonly name: string;
  /** Toplam silindir hacmi, m³. */
  readonly displacement: number;
  readonly cylinders: number;
  /** Strok, m. */
  readonly stroke: number;
  readonly compressionRatio: number;
  /** Krank + volan + debriyaj baskı plakası ataleti, kg·m². */
  readonly inertia: number;
  /** Tam gazda, artık gaz düzeltmesi öncesi hacimsel verim η_v(ω), ω rad/s. */
  readonly volumetricEfficiency: Table1D;
  /** η_i = k·(1 − r_c^(1−γ_c)) içindeki k (yanma, ısı kaybı, zamanlama). */
  readonly combustionEfficiencyFactor: number;
  /** Çevrim için etkin politropik üs γ_c (≈ 1.3). */
  readonly cycleGamma: number;
  /** FMEP = c0 + c1·S_p + c2·S_p² (Pa; S_p ortalama piston hızı, m/s). */
  readonly frictionMep: { readonly c0: number; readonly c1: number; readonly c2: number };
  /** p_eg = p₀ + k·ṁ², Pa/(kg/s)². */
  readonly exhaustBackpressureCoefficient: number;
  readonly throttle: {
    /** Tam açık kelebek(ler)in toplam geometrik alanı, m². */
    readonly maxArea: number;
    readonly dischargeCoefficient: number;
    /**
     * Kapalı kelebekteki kaçak alanı, m² (> 0). Gerçek kelebekler tam
     * sızdırmaz değildir; ayrıca ω → 0'da manifold basıncının p₀'a sürekli
     * olarak dönmesini sağlar (yarı-statik modelde süreksizliği önler).
     */
    readonly leakageArea: number;
    /** Rölanti hava bypass'ının tam açık alanı, m². */
    readonly idleBypassMaxArea: number;
  };
  readonly fuel: {
    /** Alt ısıl değer, J/kg. */
    readonly lowerHeatingValue: number;
    readonly stoichiometricAfr: number;
  };
  readonly mixture: {
    /** Kısmi yükte hava fazlalık katsayısı λ. */
    readonly partLoadLambda: number;
    /** Tam yükte zenginleştirilmiş λ. */
    readonly fullLoadLambda: number;
    /** Zenginleştirmenin başladığı gaz kelebeği konumu [0, 1]. */
    readonly enrichmentStart: number;
  };
  readonly idle: {
    /** Hedef rölanti hızı, rad/s. */
    readonly speed: number;
    /** Oransal kazanç: bypass oranı / (rad/s). */
    readonly kp: number;
    /** İntegral kazanç: bypass oranı / (rad/s · s). */
    readonly ki: number;
  };
  readonly revLimit: { readonly speed: number; readonly hysteresis: number };
  readonly overrunFuelCut: { readonly above: number; readonly resumeBelow: number };
  /** Bu hızın altında yanma sürdürülemez (motor stop eder), rad/s. */
  readonly minCombustionSpeed: number;
  readonly starter: { readonly torque: number; readonly cutoutSpeed: number };
}

export interface EngineInputs {
  /** Gaz pedalı / kelebek konumu [0, 1]. */
  readonly throttle: number;
  readonly ignition: boolean;
  readonly starter: boolean;
}

export type FuelCutReason = 'none' | 'ignition-off' | 'below-min-speed' | 'rev-limiter' | 'overrun';

export interface EngineOutput {
  /** Endike tork (yanmadan), N·m. */
  combustionTorque: number;
  /** Pompalama torku (genellikle negatif), N·m. */
  pumpingTorque: number;
  starterTorque: number;
  /** Aktarma organına uygulanacak açık tork: yanma + pompalama + marş, N·m. */
  driveTorque: number;
  /** Mekanik sürtünme torku büyüklüğü (çözücüde sınır olarak kullanılır), N·m. */
  frictionTorqueCapacity: number;
  manifoldPressure: number;
  exhaustPressure: number;
  airMassFlow: number;
  fuelMassFlow: number;
  lambda: number;
  /** Etkin kelebek alanı (bypass dahil), m². */
  throttleArea: number;
  fuelCut: FuelCutReason;
}

export function createEngineOutput(): EngineOutput {
  return {
    combustionTorque: 0,
    pumpingTorque: 0,
    starterTorque: 0,
    driveTorque: 0,
    frictionTorqueCapacity: 0,
    manifoldPressure: 0,
    exhaustPressure: 0,
    airMassFlow: 0,
    fuelMassFlow: 0,
    lambda: 1,
    throttleArea: 0,
    fuelCut: 'none',
  };
}

// ---------------------------------------------------------------------------
// Saf fonksiyonlar (durum yok)
// ---------------------------------------------------------------------------

/** Pedal konumundan etkin kelebek alanı (kaçak dahil). Kelebek valfin açılması ilerleyicidir (1 − cos). */
export function throttlePlateArea(p: EngineParams, throttle: number): number {
  const a = Math.min(Math.max(throttle, 0), 1);
  return p.throttle.leakageArea + p.throttle.maxArea * (1 - Math.cos((a * Math.PI) / 2));
}

/** Ortalama piston hızı, m/s. */
export function meanPistonSpeed(p: EngineParams, omega: number): number {
  return (p.stroke * Math.abs(omega)) / Math.PI;
}

/** Mekanik sürtünme torku büyüklüğü, N·m. */
export function frictionTorque(p: EngineParams, omega: number): number {
  const sp = meanPistonSpeed(p, omega);
  const f = p.frictionMep;
  return (p.displacement * (f.c0 + f.c1 * sp + f.c2 * sp * sp)) / (4 * Math.PI);
}

/** Brüt endike verim. */
export function indicatedEfficiency(p: EngineParams): number {
  return p.combustionEfficiencyFactor * (1 - Math.pow(p.compressionRatio, 1 - p.cycleGamma));
}

/** Gaz kelebeği konumuna göre hedef λ. */
export function targetLambda(p: EngineParams, throttle: number): number {
  const m = p.mixture;
  if (throttle <= m.enrichmentStart) return m.partLoadLambda;
  const t = Math.min((throttle - m.enrichmentStart) / (1 - m.enrichmentStart), 1);
  return m.partLoadLambda + t * (m.fullLoadLambda - m.partLoadLambda);
}

export interface AirPathResult {
  manifoldPressure: number;
  exhaustPressure: number;
  /** Silindire giren hava, kg/s. */
  airMassFlow: number;
}

/**
 * Silindire giren hava (kg/s) — verilen manifold basıncında.
 * Egzoz karşı basıncı, artık gaz düzeltmesi öncesi akıştan açık olarak
 * hesaplanır (iç içe döngü yok; etkisi küçük, monotonluk korunur).
 */
function cylinderFlow(
  p: EngineParams,
  omega: number,
  pm: number,
  Tm: number,
  p0: number,
  out: AirPathResult,
): number {
  const etaV = p.volumetricEfficiency.evaluate(omega);
  const base = ((etaV * pm) / (AIR_GAS_CONSTANT * Tm)) * p.displacement * (omega / (4 * Math.PI));
  const pex = p0 + p.exhaustBackpressureCoefficient * base * base;
  const rc = p.compressionRatio;
  const residual = Math.max(0, (rc - Math.pow(pex / pm, 1 / p.cycleGamma)) / (rc - 1));
  out.exhaustPressure = pex;
  return base * residual;
}

/**
 * Yarı-statik emme manifoldu: ṁ_gaz(p_m) = ṁ_sil(p_m) denklemini ikiye bölme
 * yöntemiyle çözer. Sol taraf p_m ile azalır, sağ taraf artar; (0, p₀]
 * aralığında tek kök vardır. 48 yineleme → bağıl hassasiyet ~1e-14.
 *
 * Yarı-statik varsayım: Manifold doluş zaman sabiti, fizik adımından ve ilgili
 * dinamiklerden kısa kabul edilir (ayrı kelebekli / küçük hacimli emme).
 * Turbo ve büyük plenum eklendiğinde dinamik manifold gerekecek.
 */
export function solveAirPath(
  p: EngineParams,
  omega: number,
  throttleArea: number,
  ambient: AmbientConditions,
  out: AirPathResult,
): AirPathResult {
  const p0 = ambient.pressure, T0 = ambient.temperature;
  const w = Math.max(omega, 0);
  if (w === 0) {
    out.manifoldPressure = p0;
    out.exhaustPressure = p0;
    out.airMassFlow = 0;
    return out;
  }
  const Cd = p.throttle.dischargeCoefficient;
  let lo = 0, hi = p0;
  for (let i = 0; i < 48; i++) {
    const mid = 0.5 * (lo + hi);
    const r = orificeMassFlow(Cd, throttleArea, p0, T0, mid) - cylinderFlow(p, w, mid, T0, p0, out);
    if (r > 0) lo = mid;
    else hi = mid;
  }
  const pm = 0.5 * (lo + hi);
  out.manifoldPressure = pm;
  out.airMassFlow = cylinderFlow(p, w, pm, T0, p0, out);
  return out;
}

export interface SteadyStateOptions {
  /** Yakıt verilsin mi (false: yakıt kesik, motor freni). */
  readonly fuel?: boolean;
  /** Rölanti bypass oranı [0, 1]. */
  readonly idleBypass?: number;
}

export interface SteadyStateResult extends AirPathResult {
  readonly combustionTorque: number;
  readonly pumpingTorque: number;
  readonly frictionTorque: number;
  /** Net fren (krank) torku = yanma + pompalama − sürtünme, N·m. */
  readonly brakeTorque: number;
  readonly brakePower: number;
  readonly fuelMassFlow: number;
  readonly lambda: number;
}

/**
 * Sabit hız ve gaz konumunda motorun kararlı durum çıktısı (dinamometre).
 * Zaman adımı içermez; dyno ve kalibrasyon bunu kullanır. Simülasyondaki
 * Engine sınıfı aynı denklemleri çağırır, böylece iki yol tutarlı kalır.
 */
export function steadyState(
  p: EngineParams,
  omega: number,
  throttle: number,
  ambient: AmbientConditions,
  options: SteadyStateOptions = {},
): SteadyStateResult {
  const area = throttlePlateArea(p, throttle) + p.throttle.idleBypassMaxArea * (options.idleBypass ?? 0);
  const air = solveAirPath(p, omega, area, ambient, { manifoldPressure: 0, exhaustPressure: 0, airMassFlow: 0 });
  const lambda = targetLambda(p, throttle);
  const fuelOn = options.fuel ?? true;
  const comb = fuelOn ? combustionTorqueFrom(p, air.airMassFlow, omega, lambda) : { torque: 0, fuel: 0 };
  const pump = pumpingTorque(p, air);
  const fric = frictionTorque(p, omega);
  const brake = comb.torque + pump - fric;
  return {
    ...air,
    combustionTorque: comb.torque,
    pumpingTorque: pump,
    frictionTorque: fric,
    brakeTorque: brake,
    brakePower: brake * omega,
    fuelMassFlow: comb.fuel,
    lambda,
  };
}

export function pumpingTorque(p: EngineParams, air: AirPathResult): number {
  if (air.airMassFlow === 0 && air.manifoldPressure === air.exhaustPressure) return 0;
  return (-p.displacement * (air.exhaustPressure - air.manifoldPressure)) / (4 * Math.PI);
}

/**
 * Yanmadan gelen endike tork ve yakıt akışı. ṁ_hava ∝ ω olduğundan güç/ω
 * oranı ω → 0'da sonludur; ω = 0'da akış ve tork sıfırdır.
 */
export function combustionTorqueFrom(
  p: EngineParams,
  airMassFlow: number,
  omega: number,
  lambda: number,
): { torque: number; fuel: number } {
  if (airMassFlow <= 0 || omega <= 0) return { torque: 0, fuel: 0 };
  const afr = p.fuel.stoichiometricAfr;
  const fuel = airMassFlow / (lambda * afr);
  const burned = Math.min(fuel, airMassFlow / afr);
  const power = indicatedEfficiency(p) * p.fuel.lowerHeatingValue * burned;
  return { torque: power / omega, fuel };
}
