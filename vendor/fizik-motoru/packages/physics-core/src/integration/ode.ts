/**
 * Genel adi diferansiyel denklem (ADD) entegratörleri.
 *
 * Rijit cisim kendi özel entegratörünü kullanır (rigid-body.ts). Bu modül,
 * sonraki aşamalarda motor, aktarma organı, tekerlek dönüşü, turbo mili ve
 * termal modeller gibi alt sistemler için ortak altyapıdır. Ayrıca
 * entegratörlerin doğruluk derecesi ve enerji davranışı burada test edilir.
 *
 * Bellek: Bütün çalışma alanı kurucuda ayrılır; `step` bellek ayırmaz.
 */

/** y' = f(t, y). Türev `out` dizisine yazılır. */
export type Derivative = (t: number, y: Float64Array, out: Float64Array) => void;

/** Açık (explicit) Euler, 1. derece. Yalnızca karşılaştırma ve testler için. */
export class ExplicitEuler {
  private readonly k: Float64Array;

  readonly size: number;

  constructor(size: number) {
    this.size = size;
    this.k = new Float64Array(size);
  }

  step(f: Derivative, t: number, y: Float64Array, dt: number): void {
    f(t, y, this.k);
    for (let i = 0; i < this.size; i++) y[i] = y[i]! + dt * this.k[i]!;
  }
}

/** Klasik 4. derece Runge–Kutta. */
export class RungeKutta4 {
  private readonly k1: Float64Array;
  private readonly k2: Float64Array;
  private readonly k3: Float64Array;
  private readonly k4: Float64Array;
  private readonly tmp: Float64Array;

  readonly size: number;

  constructor(size: number) {
    this.size = size;
    this.k1 = new Float64Array(size);
    this.k2 = new Float64Array(size);
    this.k3 = new Float64Array(size);
    this.k4 = new Float64Array(size);
    this.tmp = new Float64Array(size);
  }

  step(f: Derivative, t: number, y: Float64Array, dt: number): void {
    const n = this.size, { k1, k2, k3, k4, tmp } = this;
    const h = dt * 0.5;
    f(t, y, k1);
    for (let i = 0; i < n; i++) tmp[i] = y[i]! + h * k1[i]!;
    f(t + h, tmp, k2);
    for (let i = 0; i < n; i++) tmp[i] = y[i]! + h * k2[i]!;
    f(t + h, tmp, k3);
    for (let i = 0; i < n; i++) tmp[i] = y[i]! + dt * k3[i]!;
    f(t + dt, tmp, k4);
    const s = dt / 6;
    for (let i = 0; i < n; i++) y[i] = y[i]! + s * (k1[i]! + 2 * k2[i]! + 2 * k3[i]! + k4[i]!);
  }
}

/** İkinci derece sistemler için ivme: a = g(t, x, v). */
export type Acceleration = (t: number, x: Float64Array, v: Float64Array, out: Float64Array) => void;

/**
 * Yarı-örtük (simplektik) Euler: v ← v + a(x, v)·dt, sonra x ← x + v·dt.
 * Korunumlu sistemlerde enerji hatası sınırlı kalır ve büyümez; bu yüzden
 * uzun süreli kararlılık açısından açık Euler'den çok üstündür.
 */
export class SymplecticEuler {
  private readonly a: Float64Array;

  readonly size: number;

  constructor(size: number) {
    this.size = size;
    this.a = new Float64Array(size);
  }

  step(g: Acceleration, t: number, x: Float64Array, v: Float64Array, dt: number): void {
    g(t, x, v, this.a);
    for (let i = 0; i < this.size; i++) {
      v[i] = v[i]! + dt * this.a[i]!;
      x[i] = x[i]! + dt * v[i]!;
    }
  }
}
