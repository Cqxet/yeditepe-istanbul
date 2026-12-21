/**
 * Tek boyutlu tablo, parçalı doğrusal interpolasyon.
 *
 * Kullanım: motor hacimsel verim eğrisi gibi ölçülmüş veya kalibre edilmiş
 * eğriler. Uç noktaların dışında değer sabit tutulur (doğrusal dışkestirim
 * fiziksel olarak anlamsız değerler üretebileceği için yapılmaz).
 */
export class Table1D {
  readonly xs: Float64Array;
  readonly ys: Float64Array;

  constructor(xs: readonly number[], ys: readonly number[]) {
    if (xs.length !== ys.length || xs.length < 1) {
      throw new Error(`Table1D: x ve y uzunlukları eşit ve ≥ 1 olmalı (${xs.length}, ${ys.length})`);
    }
    for (let i = 0; i < xs.length; i++) {
      if (!Number.isFinite(xs[i]!) || !Number.isFinite(ys[i]!)) throw new Error(`Table1D: ${i}. nokta sonlu değil`);
      if (i > 0 && !(xs[i]! > xs[i - 1]!)) throw new Error(`Table1D: x değerleri kesin artan olmalı (indeks ${i})`);
    }
    this.xs = Float64Array.from(xs);
    this.ys = Float64Array.from(ys);
  }

  get length(): number {
    return this.xs.length;
  }

  evaluate(x: number): number {
    const xs = this.xs, ys = this.ys, n = xs.length;
    if (x <= xs[0]!) return ys[0]!;
    if (x >= xs[n - 1]!) return ys[n - 1]!;
    // İkili arama: xs[lo] ≤ x < xs[hi]
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid]! <= x) lo = mid;
      else hi = mid;
    }
    const t = (x - xs[lo]!) / (xs[hi]! - xs[lo]!);
    return ys[lo]! + t * (ys[hi]! - ys[lo]!);
  }

  /** Aynı x düğümleriyle yeni y değerleri içeren tablo. */
  withValues(ys: readonly number[]): Table1D {
    return new Table1D(Array.from(this.xs), ys);
  }

  /** y değerlerini dönüştürülmüş yeni tablo (ör. parça etkisi: ηv × 1.03). */
  map(fn: (y: number, x: number) => number): Table1D {
    return new Table1D(
      Array.from(this.xs),
      Array.from(this.ys, (y, i) => fn(y, this.xs[i]!)),
    );
  }
}
