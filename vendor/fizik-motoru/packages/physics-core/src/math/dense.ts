/**
 * Küçük yoğun simetrik pozitif tanımlı matrisler için bellek ayırmayan
 * Cholesky tabanlı ters alma.
 *
 * Araç çözücüsünün genelleştirilmiş kütle matrisi (≈16×16) her adımda
 * değişir (gövde yönelimi, tekerlek konumları). Bu sınıf tamponlarını bir kez
 * ayırır ve her adımda yeniden kullanır.
 *
 *   A = L Lᵀ,   A⁻¹ = L⁻ᵀ L⁻¹
 */
export class SymmetricInverter {
  readonly capacity: number;
  private readonly L: Float64Array;
  private readonly Linv: Float64Array;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.L = new Float64Array(capacity * capacity);
    this.Linv = new Float64Array(capacity * capacity);
  }

  /**
   * `a` (n×n, satır öncelikli, simetrik pozitif tanımlı) matrisinin tersini
   * `out`'a yazar. Pozitif tanımlı değilse hata atar.
   */
  invert(a: ArrayLike<number>, n: number, out: Float64Array): Float64Array {
    if (n > this.capacity) throw new Error(`SymmetricInverter: n=${n} > kapasite ${this.capacity}`);
    const L = this.L, Li = this.Linv;
    // Cholesky: L alt üçgen.
    for (let i = 0; i < n; i++) {
      for (let j = 0; j <= i; j++) {
        let s = a[i * n + j]!;
        for (let k = 0; k < j; k++) s -= L[i * n + k]! * L[j * n + k]!;
        if (i === j) {
          if (!(s > 0)) throw new Error(`SymmetricInverter: matris pozitif tanımlı değil (köşegen ${i}: ${s})`);
          L[i * n + i] = Math.sqrt(s);
        } else {
          L[i * n + j] = s / L[j * n + j]!;
        }
      }
      for (let j = i + 1; j < n; j++) L[i * n + j] = 0;
    }
    // L⁻¹ (alt üçgen), ileri yerine koyma.
    for (let c = 0; c < n; c++) {
      for (let i = 0; i < n; i++) {
        if (i < c) { Li[i * n + c] = 0; continue; }
        let s = i === c ? 1 : 0;
        for (let k = c; k < i; k++) s -= L[i * n + k]! * Li[k * n + c]!;
        Li[i * n + c] = s / L[i * n + i]!;
      }
    }
    // A⁻¹ = L⁻ᵀ L⁻¹ → (A⁻¹)_ij = Σ_k Li[k,i]·Li[k,j], k ≥ max(i, j)
    for (let i = 0; i < n; i++) {
      for (let j = 0; j <= i; j++) {
        let s = 0;
        for (let k = i; k < n; k++) s += Li[k * n + i]! * Li[k * n + j]!;
        out[i * n + j] = s;
        out[j * n + i] = s;
      }
    }
    return out;
  }
}
