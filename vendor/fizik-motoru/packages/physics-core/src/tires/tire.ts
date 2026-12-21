/**
 * Lastik: dikey yay, karkas (yanak) esnekliği ve Magic Formula'nın
 * hız düzeyinde, örtük (implicit) bağlanması.
 *
 * Geçici kayma (relaxation) — Pacejka 2006 §7.2, "deformasyon kayması":
 * Temas yaması lastik jantına göre u (boylamasına) ve v (yanal) kadar
 * esner. Karkas rijitliği C_Fx, C_Fy ise gevşeme uzunlukları
 *   σ_κ = K_xκ / C_Fx,   σ_α = K_yα / C_Fy
 * olur ve durumlar
 *   du/dt = −V_sx − |V_x|·u/σ_κ,    κ' = u/σ_κ
 *   dv/dt = −V_sy − |V_x|·v/σ_α,    tan α' = v/σ_α
 * ile ilerler. Kuvvetler κ', α' ile Magic Formula'dan gelir. Bu model:
 *  - yüksek hızda kararlı durumda κ' = κ, α' = α verir (V_s/|V_x|),
 *  - DURAN araçta lastiği bir yay gibi davrandırır (|V_x| = 0 → u = −∫V_s dt):
 *    1/|V_x| tekilliği yoktur ve araç eğimde kaymadan durabilir,
 *  - 240 Hz'de tekerlek dönüşü sertliği (requirements-review R1) sorununu,
 *    adımı örtük çözerek ortadan kaldırır (aşağıda).
 *
 * Örtük bağlama: Durum, adım sonundaki kayma hızıyla güncellenir:
 *   u⁺ = A + B·V_s,   A = u/(1 + dt|V_x|/σ),   B = −dt/(1 + dt|V_x|/σ)
 * ve kuvvet F(V_s) = F_MF(u⁺/σ) + c·(u⁺ − u)/dt, önceki adımın kayma
 * hızı etrafında doğrusallaştırılır: F ≈ F₀ − D·V_s (D ≥ 0). Bu doğrusal
 * ilişki sürtünme çözücüsüne "yumuşak" bir eleman olarak verilir ve tekerlek
 * ataleti, gövde ve aktarma organıyla birlikte çözülür. c: karkas sönümü
 * (lastik histerezisi); duran araçta lastik-yay salınımını söndürür ve
 * hızla sıfıra iner.
 *
 * Kaymaya bağlı gevşeme boyu (Pacejka 2006 §7.2, doğrusal olmayan biçim):
 *   σ_κ = (∂F_x/∂κ')/C_Fx,   σ_α = (∂F_y/∂tan α')/C_Fy
 * Eğim, sıfır kaymadaki K yerine o anki κ', α' noktasındadır (bir adım
 * önceki doğrusallaştırmadan). Doğrusal bölgede σ = K/C ile aynıdır; tepe
 * ötesinde (kayan iz) eğim küçüldüğünden σ da küçülür, alt sınırı
 * SIGMA_MIN_RATIO·K/C. σ değişirken durum değişkeni olarak κ' = u/σ ve
 * tan α' = v/σ sürekli tutulur (u, v yeni σ ile yeniden ölçeklenir).
 * Neden: sabit σ = K/C ile kilitli tekerlekte κ' = −1 için u = −σ olur
 * (sentetik lastikte ≈ 18 cm). Bu fiziksel olmayan sapma araç durunca yay
 * gibi boşalır ve aracı ≈ 1 m/s ile geri iter. Eğime bağlı σ ile duran
 * lastiğin yay rijitliği her kayma düzeyinde C olur, depolanan enerji
 * F²/(2C) ile sınırlı kalır (fiziksel karkas sapması).
 */
import { validateTireThermal, type TireThermalParams } from './tire-thermal.ts';
import { createTireForces, magicFormula, validateMagicFormula, type MagicFormulaCoefficients, type MagicFormulaScaling, type TireForces } from './magic-formula.ts';

export interface TireParams {
  readonly name: string;
  readonly mf: MagicFormulaCoefficients;
  /** Nominal basınçta dikey rijitlik, N/m. */
  readonly verticalStiffness: number;
  /** C_z = C_z0·(1 + k·dpi): basınçla rijitlik artışı. */
  readonly verticalStiffnessPressureFactor: number;
  /** Dikey sönüm, N·s/m. */
  readonly verticalDamping: number;
  /** Boylamasına karkas rijitliği C_Fx, N/m. */
  readonly longitudinalCarcassStiffness: number;
  /** Yanal karkas rijitliği C_Fy, N/m. */
  readonly lateralCarcassStiffness: number;
  /** Karkas rijitliğinin basınçla değişimi: C·(1 + k·dpi). */
  readonly carcassPressureFactor: number;
  readonly longitudinalCarcassDamping: number;
  readonly lateralCarcassDamping: number;
  /**
   * Karkas sönümünün etkili olduğu hız sınırı, m/s: c_etkin = c·max(0, 1 − |V_x|/v).
   * Sönüm, duran/çok yavaş lastikte yay salınımını söndürmek içindir
   * (Pacejka 2006 §8.6 düşük hız modeli yaklaşımı); yüksek hızda geçici
   * tepkiyi (gevşeme gecikmesini) bozmaması için sıfıra iner.
   */
  readonly carcassDampingFadeSpeed: number;
  /** Yuvarlanma direnci: f = QSY1 + QSY3·|V_x|/V_ref (MF 6.1 M_y'nin sadeleştirilmiş hali). */
  readonly rollingResistance: { readonly QSY1: number; readonly QSY3: number; readonly referenceSpeed: number };
  /** Isıl model (Aşama 4, tire-thermal.ts). */
  readonly thermal: TireThermalParams;
}

export function validateTire(t: TireParams): void {
  validateMagicFormula(t.mf);
  const pos: Array<[string, number]> = [
    ['verticalStiffness', t.verticalStiffness],
    ['longitudinalCarcassStiffness', t.longitudinalCarcassStiffness],
    ['lateralCarcassStiffness', t.lateralCarcassStiffness],
    ['rollingResistance.referenceSpeed', t.rollingResistance.referenceSpeed],
    ['carcassDampingFadeSpeed', t.carcassDampingFadeSpeed],
  ];
  for (const [k, v] of pos) if (!(v > 0) || !Number.isFinite(v)) throw new Error(`Lastik "${t.name}": ${k} kesin pozitif olmalı (${v})`);
  for (const [k, v] of [['verticalDamping', t.verticalDamping], ['longitudinalCarcassDamping', t.longitudinalCarcassDamping], ['lateralCarcassDamping', t.lateralCarcassDamping], ['QSY1', t.rollingResistance.QSY1], ['QSY3', t.rollingResistance.QSY3]] as const) {
    if (!(v >= 0)) throw new Error(`Lastik "${t.name}": ${k} ≥ 0 olmalı`);
  }
  validateTireThermal(t.thermal);
}

export function pressureDelta(t: TireParams, pressure: number): number {
  return (pressure - t.mf.NOMPRES) / t.mf.NOMPRES;
}

/** Dikey rijitlik (basınca bağlı), N/m. */
export function verticalStiffness(t: TireParams, pressure: number): number {
  return t.verticalStiffness * Math.max(0.2, 1 + t.verticalStiffnessPressureFactor * pressureDelta(t, pressure));
}

/**
 * Etkin yuvarlanma yarıçapı: R_e ≈ R0 − δ/3 (Pacejka 2006 §2.2'deki klasik
 * yaklaşım; radyal lastikte R_e, yüklü yarıçaptan yüksüz yarıçapa daha yakındır).
 */
export function effectiveRollingRadius(t: TireParams, deflection: number): number {
  return t.mf.UNLOADED_RADIUS - Math.max(deflection, 0) / 3;
}

/** Bir eksen (boylamasına veya yanal) için çözücüye verilecek doğrusal ilişki. */
export interface TireAxisLinearization {
  /** F(V_s) ≈ f0 − damping·V_s, N. */
  f0: number;
  /** ≥ 0, N·s/m. */
  damping: number;
  /** |F| sınırı, N. */
  capacity: number;
  /** Durum güncellemesi u⁺ = a + b·V_s. */
  a: number;
  b: number;
  sigma: number;
}

function createAxis(): TireAxisLinearization {
  return { f0: 0, damping: 0, capacity: 0, a: 0, b: 0, sigma: 1 };
}

const KAPPA_LIMIT = 50;
const TAN_ALPHA_LIMIT = 30;
/** Kayan izde gevşeme boyunun alt sınırı, sıfır kayma değerine oranla. */
const SIGMA_MIN_RATIO = 0.05;

/**
 * Tek bir lastiğin geçici durumu (deformasyonlar) ve adım hesapları.
 */
export class TireState {
  readonly params: TireParams;
  /** Boylamasına deformasyon u, m. */
  u = 0;
  /** Yanal deformasyon v, m. */
  v = 0;
  /** Önceki adımın kayma hızları (doğrusallaştırma noktası), m/s. */
  prevVsx = 0;
  prevVsy = 0;
  /** Önceki adımın yerel eğimleri, sıfır kayma rijitliğine oranla (σ için). */
  private slopeRatioX = 1;
  private slopeRatioY = 1;

  readonly lx: TireAxisLinearization = createAxis();
  readonly ly: TireAxisLinearization = createAxis();
  /** Son doğrusallaştırmadaki MF çıktısı (κ', α' ile). */
  readonly forces: TireForces = createTireForces();
  private readonly tmp: TireForces = createTireForces();

  constructor(params: TireParams) {
    validateTire(params);
    this.params = params;
  }

  /** Deformasyon kayması κ'. */
  get kappa(): number {
    return this.lx.sigma > 0 ? this.u / this.lx.sigma : 0;
  }
  /** Deformasyon kayma açısı α', rad. */
  get alpha(): number {
    return Math.atan(this.ly.sigma > 0 ? this.v / this.ly.sigma : 0);
  }

  /**
   * Adım başı: yük, kamber, ileri hız ve yüzeyle doğrusallaştırmayı kurar.
   * Fz ≤ 0 ise (havada) deformasyonlar sıfırlanır ve kuvvet yoktur.
   */
  linearize(Fz: number, gamma: number, vx: number, pressure: number, scaling: MagicFormulaScaling, dt: number): void {
    const t = this.params;
    if (!(Fz > 0)) {
      this.u = 0;
      this.v = 0;
      this.slopeRatioX = 1;
      this.slopeRatioY = 1;
      for (const l of [this.lx, this.ly]) { l.f0 = 0; l.damping = 0; l.capacity = 0; l.a = 0; l.b = 0; }
      magicFormula(t.mf, scaling, 0, 0, gamma, 0, pressure, this.forces);
      return;
    }
    const dpi = pressureDelta(t, pressure);
    const carcass = Math.max(0.2, 1 + t.carcassPressureFactor * dpi);
    // Rijitlikler (σ için) bu yükte, sıfır kaymada; σ o anki kayma noktasındaki
    // eğimle küçülür (yukarıda). κ' ve tan α' sürekli kalsın diye u, v yeniden ölçeklenir.
    magicFormula(t.mf, scaling, 0, 0, gamma, Fz, pressure, this.tmp);
    const K0x = this.tmp.Kx, K0y = this.tmp.Ky;
    const rx = Math.min(Math.max(this.slopeRatioX, SIGMA_MIN_RATIO), 1);
    const ry = Math.min(Math.max(this.slopeRatioY, SIGMA_MIN_RATIO), 1);
    const sx = Math.max((rx * K0x) / (t.longitudinalCarcassStiffness * carcass), 1e-3);
    const sy = Math.max((ry * K0y) / (t.lateralCarcassStiffness * carcass), 1e-3);
    const avx = Math.abs(vx);

    const lx = this.lx, ly = this.ly;
    this.u *= sx / lx.sigma;
    this.v *= sy / ly.sigma;
    lx.sigma = sx;
    ly.sigma = sy;
    const ax = 1 / (1 + (dt * avx) / sx), ay = 1 / (1 + (dt * avx) / sy);
    lx.a = this.u * ax;
    lx.b = -dt * ax;
    ly.a = this.v * ay;
    ly.b = -dt * ay;

    // Doğrusallaştırma noktası: önceki adımın kayma hızıyla tahmin edilen durum.
    const uP = clampAbs(lx.a + lx.b * this.prevVsx, KAPPA_LIMIT * sx);
    const vP = clampAbs(ly.a + ly.b * this.prevVsy, TAN_ALPHA_LIMIT * sy);
    const kP = uP / sx, tP = vP / sy;
    const F = magicFormula(t.mf, scaling, kP, Math.atan(tP), gamma, Fz, pressure, this.forces);

    // Sayısal türevler (merkezi fark), MF'nin kendi değişkenlerinde.
    const hk = 1e-4, ht = 1e-4;
    const fxp = magicFormula(t.mf, scaling, kP + hk, Math.atan(tP), gamma, Fz, pressure, this.tmp).Fx;
    const fxm = magicFormula(t.mf, scaling, kP - hk, Math.atan(tP), gamma, Fz, pressure, this.tmp).Fx;
    const fyp = magicFormula(t.mf, scaling, kP, Math.atan(tP + ht), gamma, Fz, pressure, this.tmp).Fy;
    const fym = magicFormula(t.mf, scaling, kP, Math.atan(tP - ht), gamma, Fz, pressure, this.tmp).Fy;
    // Negatif eğim (tepe sonrası) örtük kısma alınmaz: fiziksel olarak zaten
    // kararsız bölgedir ve açık işlenir; örtük kısım yalnızca sönümleyicidir.
    const slopeX = (fxp - fxm) / (2 * hk), slopeY = (fyp - fym) / (2 * ht);
    this.slopeRatioX = K0x > 0 ? slopeX / K0x : 1;
    this.slopeRatioY = K0y > 0 ? slopeY / K0y : 1;
    const dFx = Math.max(slopeX, 0) / sx;
    const dFy = Math.max(slopeY, 0) / sy;
    const fade = Math.max(0, 1 - avx / t.carcassDampingFadeSpeed);
    const cx = t.longitudinalCarcassDamping * fade, cy = t.lateralCarcassDamping * fade;

    // F(V) = F_MF(tahmin) + dF·b·(V − V_önceki) + c·(a + b·V − u)/dt
    lx.damping = -lx.b * (dFx + cx / dt);
    lx.f0 = F.Fx - dFx * lx.b * this.prevVsx + (cx * (lx.a - this.u)) / dt;
    ly.damping = -ly.b * (dFy + cy / dt);
    ly.f0 = F.Fy - dFy * ly.b * this.prevVsy + (cy * (ly.a - this.v)) / dt;
    lx.capacity = F.peakFx;
    ly.capacity = F.peakFy;
  }

  /** Adım sonu: çözülen kayma hızlarıyla deformasyonları günceller. */
  commit(vsx: number, vsy: number): void {
    this.u = clampAbs(this.lx.a + this.lx.b * vsx, KAPPA_LIMIT * this.lx.sigma);
    this.v = clampAbs(this.ly.a + this.ly.b * vsy, TAN_ALPHA_LIMIT * this.ly.sigma);
    this.prevVsx = vsx;
    this.prevVsy = vsy;
  }

  /** Yuvarlanma direnci katsayısı (yüzey eki dahil). */
  rollingResistanceCoefficient(vx: number, surfaceExtra: number): number {
    const r = this.params.rollingResistance;
    return r.QSY1 + r.QSY3 * Math.abs(vx) / r.referenceSpeed + surfaceExtra;
  }
}

function clampAbs(x: number, lim: number): number {
  return x > lim ? lim : x < -lim ? -lim : x;
}

