/**
 * Dönen ataletler arasındaki sürtünmeli bağlantılar için hız düzeyinde
 * itme (impulse) çözücüsü — Projected Gauss–Seidel (PGS).
 *
 * Problem: n serbestlik dereceli (genelleştirilmiş açısal hızlar u) bir
 * sistem, kütle matrisi M. Her sürtünme elemanı k, bir bağıl hız
 * v_k = g_k · u tanımlar ve bu hızı sıfırlamaya çalışan, büyüklüğü
 * |λ_k| ≤ C_k·dt ile sınırlı bir itme uygular (C_k: tork kapasitesi).
 *
 *   - Kapasite yetiyorsa eleman adım sonunda kilitlenir (v_k = 0): yapışma.
 *   - Yetmiyorsa kapasite kadar tork iletir: kayma.
 *
 * Neden bu yöntem: Debriyaj, LSD ve frenlerdeki yapışma/kayma geçişi
 * "sert" bir problemdir. Açık tork formülü (T = C·sign(Δω)) kilit
 * noktasında ileri-geri titrer ve 240 Hz'de kararsızdır. Hız düzeyinde itme
 * çözümü herhangi bir dt'de kararlıdır ve tek eleman için kilitlenmeyi
 * açısal momentumu tam koruyarak tek adımda çözer.
 *
 * Sınırlar bir fonksiyonla verilebilir: LSD'nin kilitleme kapasitesi giriş
 * torkuna (debriyaj itmesine) bağlıdır. Her yinelemede güncel itmelerle
 * yeniden değerlendirilir.
 */
import { SymmetricInverter } from '../math/dense.ts';

export interface FrictionElement {
  readonly name: string;
  /** Bağıl hız satırı: v = g · u. Uzunluk n. */
  readonly row: Float64Array;
  /**
   * Tork kapasitesi (N·m, ≥ 0; Infinity = rijit bağlantı). Güncel itmelere
   * bağlı olabilir (λ dizisi, N·m·s).
   */
  capacity: (lambdas: Float64Array, dt: number) => number;
  /**
   * Yumuşak eleman (isteğe bağlı): hedef λ = −dt·(D·v + b), sonra kapasite
   * sınırı. D = 0, b = 0 ve yumuşaklık yoksa eleman v = 0'a zorlar (sert).
   * Örtük sönümleyici (amortisör) ve doğrusallaştırılmış lastik kuvveti için
   * kullanılır; değerler her adımda dışarıdan güncellenir.
   */
  readonly soft?: SoftParams;
}

export interface SoftParams {
  /** D ≥ 0, N·s/m veya N·m·s/rad. */
  damping: number;
  /** b, N veya N·m. */
  bias: number;
}

export interface SolverResult {
  readonly iterations: number;
  /** Son yinelemedeki en büyük itme değişimi, N·m·s. */
  readonly residual: number;
}

export class FrictionSolver {
  readonly n: number;
  private readonly elements: FrictionElement[] = [];
  /** M⁻¹ (n×n, satır öncelikli). */
  private readonly invMass: Float64Array;
  /** w_k = M⁻¹ g_kᵀ */
  private readonly w: Float64Array[] = [];
  /** Etkin atalet 1 / (g_k M⁻¹ g_kᵀ). */
  private readonly effMass: number[] = [];
  /** Son çözümün itmeleri (bir sonraki adımda sıcak başlangıç için). */
  readonly lambdas: Float64Array;

  private readonly inverter: SymmetricInverter;

  constructor(massMatrix: Float64Array, n: number, elements: readonly FrictionElement[]) {
    this.n = n;
    this.inverter = new SymmetricInverter(n);
    this.invMass = new Float64Array(n * n);
    for (const el of elements) {
      if (el.row.length !== n) throw new Error(`FrictionSolver: "${el.name}" satır uzunluğu ${el.row.length} ≠ ${n}`);
      this.w.push(new Float64Array(n));
      this.effMass.push(0);
      this.elements.push(el);
    }
    this.lambdas = new Float64Array(elements.length);
    this.setMassMatrix(massMatrix);
  }

  /**
   * Kütle matrisini değiştirir (bellek ayırmadan) ve eleman büyüklüklerini
   * yeniden hesaplar. Simetrik pozitif tanımlı olmalı.
   */
  setMassMatrix(massMatrix: ArrayLike<number>): void {
    this.inverter.invert(massMatrix, this.n, this.invMass);
    this.refreshRows();
  }

  /** Eleman satırları yerinde değiştiyse w = M⁻¹gᵀ ve etkin ataleti yeniler. */
  refreshRows(): void {
    const n = this.n;
    for (let k = 0; k < this.elements.length; k++) {
      const row = this.elements[k]!.row;
      const w = this.w[k]!;
      let gw = 0;
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let j = 0; j < n; j++) s += this.invMass[i * n + j]! * row[j]!;
        w[i] = s;
        gw += row[i]! * s;
      }
      // Satırı sıfır olan eleman (ör. havadaki tekerleğin lastiği) etkisizdir.
      this.effMass[k] = gw > 1e-300 ? 1 / gw : 0;
    }
  }

  /** M⁻¹ (salt okunur görünüm). */
  get inverseMass(): Float64Array {
    return this.invMass;
  }

  getElements(): readonly FrictionElement[] {
    return this.elements;
  }

  /** u ← u + M⁻¹ τ dt (dış torkların etkisi). */
  applyGeneralizedTorque(u: Float64Array, tau: Float64Array, dt: number): void {
    const n = this.n;
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = 0; j < n; j++) s += this.invMass[i * n + j]! * tau[j]!;
      u[i] = u[i]! + s * dt;
    }
  }

  /**
   * Sürtünme itmelerini çözer ve u'yu yerinde günceller.
   * `warmStart`: önceki adımın itmeleriyle başla (kilitli zincirlerde hızlı yakınsama).
   */
  solve(u: Float64Array, dt: number, maxIterations = 64, tolerance = 1e-13, warmStart = true): SolverResult {
    const els = this.elements, lam = this.lambdas, n = this.n;
    if (warmStart) {
      for (let k = 0; k < els.length; k++) {
        const cap = els[k]!.capacity(lam, dt) * dt;
        const l = Math.min(Math.max(lam[k]!, -cap), cap);
        lam[k] = l;
        const w = this.w[k]!;
        for (let i = 0; i < n; i++) u[i] = u[i]! + w[i]! * l;
      }
    } else {
      lam.fill(0);
    }

    let residual = 0;
    let it = 0;
    for (; it < maxIterations; it++) {
      residual = 0;
      for (let k = 0; k < els.length; k++) {
        const m = this.effMass[k]!;
        if (m === 0) continue;
        const g = els[k]!.row;
        let v = 0;
        for (let i = 0; i < n; i++) v += g[i]! * u[i]!;
        const el = els[k]!;
        const cap = el.capacity(lam, dt) * dt;
        const old = lam[k]!;
        let next: number;
        if (el.soft) {
          // λ_hedef = −dt(D·(v + δ/m) + b) → δ = −(λ + dt(D·v + b)) / (1 + dt·D/m)
          const D = el.soft.damping;
          next = old - (old + dt * (D * v + el.soft.bias)) / (1 + (dt * D) / m);
        } else {
          next = old - m * v;
        }
        next = Math.min(Math.max(next, -cap), cap);
        const d = next - old;
        if (d !== 0) {
          lam[k] = next;
          const w = this.w[k]!;
          for (let i = 0; i < n; i++) u[i] = u[i]! + w[i]! * d;
          const scale = Math.max(Math.abs(next), 1e-9);
          residual = Math.max(residual, Math.abs(d) / scale);
        }
      }
      if (residual <= tolerance) {
        it++;
        break;
      }
    }
    return { iterations: it, residual };
  }
}

/** Simetrik pozitif tanımlı matrisin tersi (Gauss–Jordan, kısmi pivotlama). */
export function invertSymmetric(a: Float64Array, n: number): Float64Array {
  const m = Float64Array.from(a);
  const inv = new Float64Array(n * n);
  for (let i = 0; i < n; i++) inv[i * n + i] = 1;
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r * n + c]!) > Math.abs(m[piv * n + c]!)) piv = r;
    const pv = m[piv * n + c]!;
    if (!(Math.abs(pv) > 1e-300)) throw new Error('invertSymmetric: matris tekil');
    if (piv !== c) {
      for (let j = 0; j < n; j++) {
        let t = m[c * n + j]!; m[c * n + j] = m[piv * n + j]!; m[piv * n + j] = t;
        t = inv[c * n + j]!; inv[c * n + j] = inv[piv * n + j]!; inv[piv * n + j] = t;
      }
    }
    const d = 1 / m[c * n + c]!;
    for (let j = 0; j < n; j++) {
      m[c * n + j] = m[c * n + j]! * d;
      inv[c * n + j] = inv[c * n + j]! * d;
    }
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r * n + c]!;
      if (f === 0) continue;
      for (let j = 0; j < n; j++) {
        m[r * n + j] = m[r * n + j]! - f * m[c * n + j]!;
        inv[r * n + j] = inv[r * n + j]! - f * inv[c * n + j]!;
      }
    }
  }
  return inv;
}
