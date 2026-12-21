/**
 * Pacejka Magic Formula lastik modeli — MF 6.1 yapısının bir alt kümesi.
 *
 * Kaynak: H. B. Pacejka, "Tire and Vehicle Dynamics", 2. baskı (2006),
 * Bölüm 4.3.2 (MF denklemleri) ve MF 6.1 basınç terimleri. Katsayı adları
 * MF 6.1 / TYDEX adlandırmasını izler, böylece ileride yayımlanmış .tir
 * dosyaları doğrudan eşlenebilir.
 *
 * İŞARET KURALI (Pacejka 2006 eş. 2.12, ISO eksenleri, x ileri, y sola):
 *   κ     = −V_sx / |V_x|        (sürüşte > 0, frende < 0)
 *   tan α = −V_cy / |V_x|        (temas noktası sola kayarsa α < 0 → F_y < 0)
 *   γ     = jant üst kısmının lastik y eksenine (sola) doğru eğimi
 * Bu kuralla viraj rijitliği K_yα POZİTİFTİR. TNO .tir dosyalarında
 * (uyarlanmış ISO) PKY1 negatif yazılır; eşlemede işaret çevrilmelidir.
 *
 * Kapsanan: saf boylamasına ve yanal kayma, birleşik kayma (G ağırlık
 * fonksiyonları, Pacejka §4.3.2), yük duyarlılığı (dfz), kamber (itki ve
 * tepe sürtünme etkisi), şişirme basıncı (dpi), geri döndürme momenti
 * (pnömatik iz + artık moment, birleşik kaymada eşdeğer kayma).
 * Kapsanmayan: dönüş kayması (turn slip, ζ = 1), devrilme momenti M_x,
 * hızla değişen sürtünme (λ_μV).
 */

export interface MagicFormulaCoefficients {
  /** Nominal yük F_z0, N. */
  readonly FNOMIN: number;
  /** Yüksüz yarıçap R0, m (Mz için). */
  readonly UNLOADED_RADIUS: number;
  /** Nominal şişirme basıncı, Pa. */
  readonly NOMPRES: number;

  // ---- Boylamasına ----
  readonly PCX1: number;
  readonly PDX1: number; readonly PDX2: number; readonly PDX3?: number;
  readonly PEX1: number; readonly PEX2?: number; readonly PEX3?: number; readonly PEX4?: number;
  readonly PKX1: number; readonly PKX2?: number; readonly PKX3?: number;
  readonly PHX1?: number; readonly PHX2?: number;
  readonly PVX1?: number; readonly PVX2?: number;
  readonly PPX1?: number; readonly PPX2?: number; readonly PPX3?: number; readonly PPX4?: number;

  // ---- Yanal ----
  readonly PCY1: number;
  readonly PDY1: number; readonly PDY2: number; readonly PDY3?: number;
  readonly PEY1: number; readonly PEY2?: number; readonly PEY3?: number; readonly PEY4?: number; readonly PEY5?: number;
  readonly PKY1: number; readonly PKY2: number; readonly PKY3?: number; readonly PKY4: number; readonly PKY5?: number;
  readonly PKY6?: number; readonly PKY7?: number;
  readonly PHY1?: number; readonly PHY2?: number;
  readonly PVY1?: number; readonly PVY2?: number; readonly PVY3?: number; readonly PVY4?: number;
  readonly PPY1?: number; readonly PPY2?: number; readonly PPY3?: number; readonly PPY4?: number; readonly PPY5?: number;

  // ---- Geri döndürme momenti ----
  readonly QBZ1: number; readonly QBZ2?: number; readonly QBZ3?: number; readonly QBZ5?: number; readonly QBZ6?: number;
  readonly QBZ9?: number; readonly QBZ10?: number;
  readonly QCZ1: number;
  readonly QDZ1: number; readonly QDZ2?: number; readonly QDZ3?: number; readonly QDZ4?: number;
  readonly QDZ6?: number; readonly QDZ7?: number; readonly QDZ8?: number; readonly QDZ9?: number; readonly QDZ10?: number; readonly QDZ11?: number;
  readonly QEZ1: number; readonly QEZ2?: number; readonly QEZ3?: number; readonly QEZ4?: number; readonly QEZ5?: number;
  readonly QHZ1?: number; readonly QHZ2?: number; readonly QHZ3?: number; readonly QHZ4?: number;
  readonly SSZ1?: number; readonly SSZ2?: number; readonly SSZ3?: number; readonly SSZ4?: number;
  readonly PPZ1?: number; readonly PPZ2?: number;

  // ---- Birleşik kayma ----
  readonly RBX1: number; readonly RBX2: number; readonly RBX3?: number; readonly RCX1: number; readonly REX1?: number; readonly REX2?: number; readonly RHX1?: number;
  readonly RBY1: number; readonly RBY2: number; readonly RBY3?: number; readonly RBY4?: number; readonly RCY1: number; readonly REY1?: number; readonly REY2?: number;
  readonly RHY1?: number; readonly RHY2?: number;
  readonly RVY1?: number; readonly RVY2?: number; readonly RVY3?: number; readonly RVY4?: number; readonly RVY5?: number; readonly RVY6?: number;
}

/** Yüzey ve lastik hamuru ölçekleri (λ). Varsayılan 1. */
export interface MagicFormulaScaling {
  /** Tepe sürtünme (λ_μx = λ_μy). */
  mu: number;
  /** Kayma rijitlikleri (λ_Kxκ = λ_Kyα). */
  slipStiffness: number;
  /** Yük duyarlılığı çarpanı (PDX2, PDY2 ile çarpılır). */
  loadSensitivity: number;
  /** Eğrilik çarpanı (E) — tepe sonrası düşüşün şekli. */
  curvature: number;
}

export function unitScaling(): MagicFormulaScaling {
  return { mu: 1, slipStiffness: 1, loadSensitivity: 1, curvature: 1 };
}

export interface TireForces {
  Fx: number;
  Fy: number;
  Mz: number;
  /** Saf kayma tepe değerleri (|D|), çözücü sınırları için, N. */
  peakFx: number;
  peakFy: number;
  /** Bu yükteki kayma rijitlikleri (κ = 0, α = 0'da eğim). */
  Kx: number;
  Ky: number;
}

export function createTireForces(): TireForces {
  return { Fx: 0, Fy: 0, Mz: 0, peakFx: 0, peakFy: 0, Kx: 0, Ky: 0 };
}

const EPS = 1e-9;
const sgn = (x: number): number => (x > 0 ? 1 : x < 0 ? -1 : 0);
const z = (v: number | undefined): number => v ?? 0;

function mf(B: number, C: number, D: number, E: number, x: number): number {
  const bx = B * x;
  return D * Math.sin(C * Math.atan(bx - E * (bx - Math.atan(bx))));
}

/** G ağırlık fonksiyonunun pay ve paydası için cos(C·atan(Bx − E(Bx − atan Bx))). */
function cosShape(B: number, C: number, E: number, x: number): number {
  const bx = B * x;
  return Math.cos(C * Math.atan(bx - E * (bx - Math.atan(bx))));
}

/**
 * Lastik kuvvetlerini hesaplar.
 * @param kappa Boylamasına kayma (veya deformasyon kayması κ').
 * @param alpha Kayma açısı, rad (veya α').
 * @param gamma Kamber (eğim) açısı, rad.
 * @param Fz Dikey yük, N (≤ 0 ise kuvvet yok).
 * @param pressure Şişirme basıncı, Pa.
 */
export function magicFormula(
  c: MagicFormulaCoefficients,
  s: MagicFormulaScaling,
  kappa: number,
  alpha: number,
  gamma: number,
  Fz: number,
  pressure: number,
  out: TireForces,
): TireForces {
  if (!(Fz > 0)) {
    out.Fx = 0; out.Fy = 0; out.Mz = 0; out.peakFx = 0; out.peakFy = 0; out.Kx = 0; out.Ky = 0;
    return out;
  }
  const Fz0 = c.FNOMIN;
  const dfz = (Fz - Fz0) / Fz0;
  const dpi = (pressure - c.NOMPRES) / c.NOMPRES;
  const g2 = gamma * gamma;
  const R0 = c.UNLOADED_RADIUS;
  const ta = Math.tan(alpha);

  // ---------------- Saf boylamasına ----------------
  const SHx = z(c.PHX1) + z(c.PHX2) * dfz;
  const kx = kappa + SHx;
  const Cx = c.PCX1;
  const mux = (c.PDX1 + c.PDX2 * s.loadSensitivity * dfz) * (1 + z(c.PPX3) * dpi + z(c.PPX4) * dpi * dpi) * (1 - z(c.PDX3) * g2) * s.mu;
  const Dx = mux * Fz;
  const Ex = Math.min((c.PEX1 + z(c.PEX2) * dfz + z(c.PEX3) * dfz * dfz) * (1 - z(c.PEX4) * sgn(kx)) * s.curvature, 1);
  const Kx = Fz * (c.PKX1 + z(c.PKX2) * dfz) * Math.exp(z(c.PKX3) * dfz) * (1 + z(c.PPX1) * dpi + z(c.PPX2) * dpi * dpi) * s.slipStiffness;
  const Bx = Kx / (Cx * Dx + EPS);
  const SVx = Fz * (z(c.PVX1) + z(c.PVX2) * dfz) * s.mu;
  const Fx0 = mf(Bx, Cx, Dx, Ex, kx) + SVx;

  // ---------------- Saf yanal ----------------
  const Ky = c.PKY1 * Fz0 * (1 + z(c.PPY1) * dpi) * (1 - z(c.PKY3) * Math.abs(gamma))
    * Math.sin(c.PKY4 * Math.atan((Fz / Fz0) / ((c.PKY2 + z(c.PKY5) * g2) * (1 + z(c.PPY2) * dpi)))) * s.slipStiffness;
  const SVyg = Fz * (z(c.PVY3) + z(c.PVY4) * dfz) * gamma * s.mu;
  const SVy = Fz * (z(c.PVY1) + z(c.PVY2) * dfz) * s.mu + SVyg;
  const Kyg0 = Fz * (z(c.PKY6) + z(c.PKY7) * dfz) * (1 + z(c.PPY5) * dpi);
  const SHy = z(c.PHY1) + z(c.PHY2) * dfz + (Kyg0 * gamma - SVyg) / (Ky + EPS);
  const ay = ta + SHy;
  const Cy = c.PCY1;
  const muy = (c.PDY1 + c.PDY2 * s.loadSensitivity * dfz) * (1 + z(c.PPY3) * dpi + z(c.PPY4) * dpi * dpi) * (1 - z(c.PDY3) * g2) * s.mu;
  const Dy = muy * Fz;
  const Ey = Math.min((c.PEY1 + z(c.PEY2) * dfz) * (1 + z(c.PEY5) * g2 - (z(c.PEY3) + z(c.PEY4) * gamma) * sgn(ay)) * s.curvature, 1);
  const By = Ky / (Cy * Dy + EPS);
  const Fy0 = mf(By, Cy, Dy, Ey, ay) + SVy;

  // ---------------- Birleşik: G_xα ----------------
  const SHxa = z(c.RHX1);
  const Bxa = (c.RBX1 + z(c.RBX3) * g2) * Math.cos(Math.atan(c.RBX2 * kappa));
  const Exa = Math.min(z(c.REX1) + z(c.REX2) * dfz, 1);
  const Gxa = cosShape(Bxa, c.RCX1, Exa, ta + SHxa) / cosShape(Bxa, c.RCX1, Exa, SHxa);
  const Fx = Gxa * Fx0;

  // ---------------- Birleşik: G_yκ ----------------
  const SHyk = z(c.RHY1) + z(c.RHY2) * dfz;
  const Byk = (c.RBY1 + z(c.RBY4) * g2) * Math.cos(Math.atan(c.RBY2 * (ta - z(c.RBY3))));
  const Eyk = Math.min(z(c.REY1) + z(c.REY2) * dfz, 1);
  const Gyk = cosShape(Byk, c.RCY1, Eyk, kappa + SHyk) / cosShape(Byk, c.RCY1, Eyk, SHyk);
  const DVyk = muy * Fz * (z(c.RVY1) + z(c.RVY2) * dfz + z(c.RVY3) * gamma) * Math.cos(Math.atan(z(c.RVY4) * ta));
  const SVyk = DVyk * Math.sin(z(c.RVY5) * Math.atan(z(c.RVY6) * kappa));
  const Fy = Gyk * Fy0 + SVyk;

  // ---------------- Geri döndürme momenti ----------------
  // Pnömatik iz t ve artık moment M_zr; birleşik kaymada eşdeğer açılarla
  // (α_eq = √(α² + (K_x/K_y)²κ²)), Pacejka 2006 eş. 4.E71–4.E78.
  const SHt = z(c.QHZ1) + z(c.QHZ2) * dfz + (z(c.QHZ3) + z(c.QHZ4) * dfz) * gamma;
  const at = ta + SHt;
  const Bt = (c.QBZ1 + z(c.QBZ2) * dfz + z(c.QBZ3) * dfz * dfz) * (1 + z(c.QBZ5) * Math.abs(gamma) + z(c.QBZ6) * g2) * (s.slipStiffness / s.mu);
  const Ct = c.QCZ1;
  const Dt = Fz * (R0 / Fz0) * (c.QDZ1 + z(c.QDZ2) * dfz) * (1 - z(c.PPZ1) * dpi) * (1 + z(c.QDZ3) * Math.abs(gamma) + z(c.QDZ4) * g2);
  const kr = Kx / (Ky + EPS);
  const atEq = Math.sqrt(at * at + kr * kr * kappa * kappa) * (at >= 0 ? 1 : -1);
  const Et = Math.min((c.QEZ1 + z(c.QEZ2) * dfz + z(c.QEZ3) * dfz * dfz) * (1 + (z(c.QEZ4) + z(c.QEZ5) * gamma) * (2 / Math.PI) * Math.atan(Bt * Ct * at)), 1);
  const cosA = 1 / Math.sqrt(1 + ta * ta);
  const t = Dt * Math.cos(Ct * Math.atan(Bt * atEq - Et * (Bt * atEq - Math.atan(Bt * atEq)))) * cosA;

  const SHf = SHy + SVy / (Ky + EPS);
  const ar = ta + SHf;
  const arEq = Math.sqrt(ar * ar + kr * kr * kappa * kappa) * (ar >= 0 ? 1 : -1);
  const Br = z(c.QBZ9) * (s.slipStiffness / s.mu) + z(c.QBZ10) * By * Cy;
  const Dr = Fz * R0 * ((z(c.QDZ6) + z(c.QDZ7) * dfz) + ((z(c.QDZ8) + z(c.QDZ9) * dfz) * (1 + z(c.PPZ2) * dpi) + (z(c.QDZ10) + z(c.QDZ11) * dfz) * Math.abs(gamma)) * gamma) * s.mu * cosA;
  const Mzr = Dr * Math.cos(Math.atan(Br * arEq));
  const sArm = R0 * (z(c.SSZ1) + z(c.SSZ2) * (Fy / Fz0) + (z(c.SSZ3) + z(c.SSZ4) * dfz) * gamma);
  // İz terimi kamber etkisi olmayan yanal kuvvetle (MF 6.1: F_y' γ=0'da).
  const FyTrail = Gyk * (mf(By, Cy, Dy, Ey, ta + z(c.PHY1) + z(c.PHY2) * dfz) + Fz * (z(c.PVY1) + z(c.PVY2) * dfz) * s.mu);
  const Mz = -t * FyTrail + Mzr + sArm * Fx;

  out.Fx = Fx;
  out.Fy = Fy;
  out.Mz = Mz;
  out.peakFx = Math.abs(Dx) + Math.abs(SVx);
  out.peakFy = Math.abs(Dy) + Math.abs(SVy);
  out.Kx = Kx;
  out.Ky = Ky;
  return out;
}

export function validateMagicFormula(c: MagicFormulaCoefficients): void {
  const pos: Array<[string, number]> = [
    ['FNOMIN', c.FNOMIN], ['UNLOADED_RADIUS', c.UNLOADED_RADIUS], ['NOMPRES', c.NOMPRES],
    ['PCX1', c.PCX1], ['PDX1', c.PDX1], ['PKX1', c.PKX1], ['PCY1', c.PCY1], ['PDY1', c.PDY1],
    ['PKY1', c.PKY1], ['PKY2', c.PKY2], ['PKY4', c.PKY4], ['RBX1', c.RBX1], ['RBY1', c.RBY1], ['RCX1', c.RCX1], ['RCY1', c.RCY1],
  ];
  for (const [k, v] of pos) if (!(v > 0) || !Number.isFinite(v)) throw new Error(`MF: ${k} kesin pozitif olmalı (${v})`);
  if (c.PEX1 > 1 || c.PEY1 > 1) throw new Error('MF: PEX1, PEY1 ≤ 1 olmalı (E > 1 eğriyi bozar)');
  if (c.PCX1 >= 2 || c.PCY1 >= 2) throw new Error('MF: şekil katsayıları C < 2 olmalı (sin argümanı π\'yi aşmamalı)');
}
