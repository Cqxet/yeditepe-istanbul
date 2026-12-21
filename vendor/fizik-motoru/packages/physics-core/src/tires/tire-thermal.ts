/**
 * Lastik ısıl modeli: tek düğümlü (sırt + karkas toplu) sıcaklık.
 *
 *   C dT/dt = η_k·P_kayma + η_y·P_yuvarlanma − h(v)·A·(T − T_hava) − G_yol·(T − T_yol)
 *   P_kayma       = |F_x·V_sx| + |F_y·V_sy|     temas yüzeyinde kayma sürtünmesi gücü
 *   P_yuvarlanma  = F_rr·|V_x|                  histerezis kaybı (yuvarlanma direnci gücü)
 *   h(v)          = h₀ + h₁·v^0.8
 *
 * Hamurun sıcaklık penceresi tepe sürtünmesini ölçekler:
 *   f(T) = 1 − (1 − f_taban)·min(1, ((T − T_opt)/ΔT)²)
 *   f_taban = coldGrip (T < T_opt) veya hotGrip (T > T_opt)
 * Böylece hamurlar yalnızca μ ile değil, çalışma sıcaklığı ve pencere
 * genişliğiyle de ayrışır (MASTER_PROMPT §6). Soğuk slick, sokak lastiğinden
 * daha az tutar.
 *
 * Tek düğüm, yüzey (sırt) ile iç (karkas) sıcaklığı arasındaki farkı
 * temsil etmez. Aşama 9'da isteğe bağlı üç düğümlü model eklendi
 * (`layered`, aşağıda): sırt yüzeyi, karkas ve iç hava; iç hava sıcaklığı
 * şişirme basıncını ideal gaz yasasıyla değiştirir. Sırt boyunca
 * (iç/orta/dış) dağılım ve aşınma hâlâ yok. Bütün katsayılar TAHMİNİDİR.
 */

export interface TireThermalParams {
  /** Isıl kapasite, J/K. */
  readonly heatCapacity: number;
  /** Kayma gücünün lastiğe giren payı (geri kalanı yola). */
  readonly slipHeatFraction: number;
  /** Yuvarlanma (histerezis) kaybının lastiğe giren payı. */
  readonly rollingHeatFraction: number;
  /** Havaya taşınım: h₀ (W/m²K), h₁ (W/m²K per (m/s)^0.8), alan (m²). */
  readonly convection: { readonly h0: number; readonly h1: number; readonly area: number };
  /** Yol ile iletim, W/K (temas varken). */
  readonly roadConductance: number;
  /**
   * Üç düğümlü model (Aşama 9). Verilirse tek düğüm yerine kullanılır;
   * `heatCapacity` o zaman kullanılmaz (düğüm kapasiteleri buradadır).
   */
  readonly layered?: LayeredTireThermalParams;
}

/**
 * Üç düğümlü lastik ısıl modeli:
 *
 *   C_y dT_y/dt = η_k·P_kayma − h(v)·A·(T_y − T_hava) − G_yol·(T_y − T_yol) − G_yk·(T_y − T_k)
 *   C_k dT_k/dt = η_y·P_yuvarlanma + G_yk·(T_y − T_k) − G_kh·(T_k − T_h) − G_yan(v)·(T_k − T_hava)
 *   C_h dT_h/dt = G_kh·(T_k − T_h) − G_jant·(T_h − T_hava)
 *
 *   y: sırt yüzeyi (kayma ısısı burada oluşur, tutuş penceresi bu sıcaklıkla),
 *   k: karkas (histerezis kaybı), h: iç hava.
 *   Şişirme basıncı (sabit hacim, ideal gaz): P = P_ayar·T_h / T_ref
 *   (P_ayar, iç hava T_ref'teyken ölçülen basınç).
 */
export interface LayeredTireThermalParams {
  readonly surfaceHeatCapacity: number;
  readonly carcassHeatCapacity: number;
  readonly gasHeatCapacity: number;
  /** Sırt–karkas, karkas–iç hava, iç hava–jant–hava iletkenlikleri, W/K. */
  readonly surfaceCarcassConductance: number;
  readonly carcassGasConductance: number;
  readonly gasRimConductance: number;
  /** Yanaktan havaya: G = g0 + g1·v^0.8, W/K. */
  readonly sidewallConductance: { readonly g0: number; readonly g1: number };
  /** Ayar basıncının geçerli olduğu iç hava sıcaklığı, K. */
  readonly pressureReferenceTemperature: number;
}

export interface LayeredTireState {
  surface: number;
  carcass: number;
  gas: number;
}

/** Üç düğümlü modelin bir adımı (açık Euler). Isı akılarını `heat` içine yazar. */
export function layeredTireStep(
  p: TireThermalParams,
  s: LayeredTireState,
  slipPower: number,
  rollingPower: number,
  speed: number,
  airTemperature: number,
  roadTemperature: number,
  inContact: boolean,
  dt: number,
  heat?: { in: number; out: number },
): void {
  const L = p.layered!;
  const v = Math.abs(speed);
  const v08 = Math.pow(v, 0.8);
  const Ty = s.surface, Tk = s.carcass, Th = s.gas;
  const qSlip = p.slipHeatFraction * Math.max(slipPower, 0);
  const qRoll = p.rollingHeatFraction * Math.max(rollingPower, 0);
  const qConv = (p.convection.h0 + p.convection.h1 * v08) * p.convection.area * (Ty - airTemperature);
  const qRoad = inContact ? p.roadConductance * (Ty - roadTemperature) : 0;
  const qYK = L.surfaceCarcassConductance * (Ty - Tk);
  const qKH = L.carcassGasConductance * (Tk - Th);
  const qSide = (L.sidewallConductance.g0 + L.sidewallConductance.g1 * v08) * (Tk - airTemperature);
  const qRim = L.gasRimConductance * (Th - airTemperature);
  s.surface = Ty + (dt * (qSlip - qConv - qRoad - qYK)) / L.surfaceHeatCapacity;
  s.carcass = Tk + (dt * (qRoll + qYK - qKH - qSide)) / L.carcassHeatCapacity;
  s.gas = Th + (dt * (qKH - qRim)) / L.gasHeatCapacity;
  if (heat) { heat.in = qSlip + qRoll; heat.out = qConv + qRoad + qSide + qRim; }
}

/** İç hava sıcaklığına göre şişirme basıncı (sabit hacim). */
export function layeredTirePressure(L: LayeredTireThermalParams, setPressure: number, gasTemperature: number): number {
  return (setPressure * gasTemperature) / L.pressureReferenceTemperature;
}

export interface CompoundTemperatureWindow {
  /** En iyi çalışma sıcaklığı, K. */
  readonly optimum: number;
  /** Pencere yarı genişliği, K. */
  readonly width: number;
  /** Pencere dışında (soğuk / sıcak) kalan tutuş oranı. */
  readonly coldGrip: number;
  readonly hotGrip: number;
}

export function gripFactor(w: CompoundTemperatureWindow, T: number): number {
  const x = (T - w.optimum) / w.width;
  const floor = T < w.optimum ? w.coldGrip : w.hotGrip;
  return 1 - (1 - floor) * Math.min(1, x * x);
}

/** Bir adım sonraki sıcaklık (açık Euler; ısıl zaman sabiti onlarca saniye). */
export function tireTemperatureStep(
  p: TireThermalParams,
  T: number,
  slipPower: number,
  rollingPower: number,
  speed: number,
  airTemperature: number,
  roadTemperature: number,
  inContact: boolean,
  dt: number,
): number {
  const h = p.convection.h0 + p.convection.h1 * Math.pow(Math.abs(speed), 0.8);
  const qin = p.slipHeatFraction * Math.max(slipPower, 0) + p.rollingHeatFraction * Math.max(rollingPower, 0);
  const qout = h * p.convection.area * (T - airTemperature) + (inContact ? p.roadConductance * (T - roadTemperature) : 0);
  return T + (dt * (qin - qout)) / p.heatCapacity;
}

export function validateTireThermal(p: TireThermalParams): void {
  if (p.layered) {
    const L = p.layered;
    for (const [k, v] of Object.entries({
      surfaceHeatCapacity: L.surfaceHeatCapacity, carcassHeatCapacity: L.carcassHeatCapacity, gasHeatCapacity: L.gasHeatCapacity,
      pressureReferenceTemperature: L.pressureReferenceTemperature,
    })) if (!(v > 0)) throw new Error(`Lastik ısıl (katmanlı): ${k} > 0 olmalı`);
    for (const [k, v] of Object.entries({
      surfaceCarcassConductance: L.surfaceCarcassConductance, carcassGasConductance: L.carcassGasConductance, gasRimConductance: L.gasRimConductance,
      g0: L.sidewallConductance.g0, g1: L.sidewallConductance.g1,
    })) if (!(v >= 0)) throw new Error(`Lastik ısıl (katmanlı): ${k} ≥ 0 olmalı`);
  }
  if (!(p.heatCapacity > 0)) throw new Error('Lastik ısıl: heatCapacity > 0 olmalı');
  for (const [k, v] of [['slipHeatFraction', p.slipHeatFraction], ['rollingHeatFraction', p.rollingHeatFraction]] as const) {
    if (!(v >= 0 && v <= 1)) throw new Error(`Lastik ısıl: ${k} [0, 1] olmalı`);
  }
  if (!(p.convection.h0 >= 0 && p.convection.h1 >= 0 && p.convection.area > 0 && p.roadConductance >= 0)) {
    throw new Error('Lastik ısıl: taşınım ve iletim katsayıları ≥ 0, alan > 0 olmalı');
  }
}

export function validateTemperatureWindow(w: CompoundTemperatureWindow, name: string): void {
  if (!(w.optimum > 200 && w.optimum < 500) || !(w.width > 0)) throw new Error(`Hamur "${name}": sıcaklık penceresi (K) geçersiz`);
  if (!(w.coldGrip > 0 && w.coldGrip <= 1 && w.hotGrip > 0 && w.hotGrip <= 1)) throw new Error(`Hamur "${name}": coldGrip/hotGrip (0, 1] olmalı`);
}
