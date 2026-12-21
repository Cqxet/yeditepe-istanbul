/**
 * 3x3 matris (atalet tensörü, dönüş matrisi).
 *
 * Saklama: satır öncelikli Float64Array(9):
 *   | e0 e1 e2 |
 *   | e3 e4 e5 |
 *   | e6 e7 e8 |
 *
 * Bütün işlemler takma ad güvenlidir ve sonucu `this` üzerine yazar.
 */
import type { Quat } from './quat.ts';
import type { Vec3 } from './vec3.ts';

export class Mat3 {
  readonly e: Float64Array;

  constructor() {
    this.e = new Float64Array(9);
    this.e[0] = 1;
    this.e[4] = 1;
    this.e[8] = 1;
  }

  static fromRows(r0: readonly number[], r1: readonly number[], r2: readonly number[]): Mat3 {
    const m = new Mat3();
    m.set(
      r0[0] ?? 0, r0[1] ?? 0, r0[2] ?? 0,
      r1[0] ?? 0, r1[1] ?? 0, r1[2] ?? 0,
      r2[0] ?? 0, r2[1] ?? 0, r2[2] ?? 0,
    );
    return m;
  }

  static diagonal(a: number, b: number, c: number): Mat3 {
    return new Mat3().setDiagonal(a, b, c);
  }

  get(row: number, col: number): number {
    return this.e[row * 3 + col] as number;
  }

  set(
    a00: number, a01: number, a02: number,
    a10: number, a11: number, a12: number,
    a20: number, a21: number, a22: number,
  ): this {
    const e = this.e;
    e[0] = a00; e[1] = a01; e[2] = a02;
    e[3] = a10; e[4] = a11; e[5] = a12;
    e[6] = a20; e[7] = a21; e[8] = a22;
    return this;
  }

  copy(m: Readonly<Mat3>): this {
    this.e.set(m.e);
    return this;
  }

  clone(): Mat3 {
    return new Mat3().copy(this);
  }

  identity(): this {
    return this.setDiagonal(1, 1, 1);
  }

  setZero(): this {
    this.e.fill(0);
    return this;
  }

  setDiagonal(a: number, b: number, c: number): this {
    return this.set(a, 0, 0, 0, b, 0, 0, 0, c);
  }

  add(m: Readonly<Mat3>): this {
    const e = this.e, f = m.e;
    for (let i = 0; i < 9; i++) e[i] = (e[i] as number) + (f[i] as number);
    return this;
  }

  addScaled(m: Readonly<Mat3>, s: number): this {
    const e = this.e, f = m.e;
    for (let i = 0; i < 9; i++) e[i] = (e[i] as number) + (f[i] as number) * s;
    return this;
  }

  scale(s: number): this {
    const e = this.e;
    for (let i = 0; i < 9; i++) e[i] = (e[i] as number) * s;
    return this;
  }

  /** this = a · b (takma ad güvenli) */
  multiplyMatrices(a: Readonly<Mat3>, b: Readonly<Mat3>): this {
    const x = a.e, y = b.e;
    const a0 = x[0]!, a1 = x[1]!, a2 = x[2]!, a3 = x[3]!, a4 = x[4]!, a5 = x[5]!, a6 = x[6]!, a7 = x[7]!, a8 = x[8]!;
    const b0 = y[0]!, b1 = y[1]!, b2 = y[2]!, b3 = y[3]!, b4 = y[4]!, b5 = y[5]!, b6 = y[6]!, b7 = y[7]!, b8 = y[8]!;
    return this.set(
      a0 * b0 + a1 * b3 + a2 * b6, a0 * b1 + a1 * b4 + a2 * b7, a0 * b2 + a1 * b5 + a2 * b8,
      a3 * b0 + a4 * b3 + a5 * b6, a3 * b1 + a4 * b4 + a5 * b7, a3 * b2 + a4 * b5 + a5 * b8,
      a6 * b0 + a7 * b3 + a8 * b6, a6 * b1 + a7 * b4 + a8 * b7, a6 * b2 + a7 * b5 + a8 * b8,
    );
  }

  multiply(m: Readonly<Mat3>): this {
    return this.multiplyMatrices(this, m);
  }

  transpose(): this {
    const e = this.e;
    let t = e[1]!; e[1] = e[3]!; e[3] = t;
    t = e[2]!; e[2] = e[6]!; e[6] = t;
    t = e[5]!; e[5] = e[7]!; e[7] = t;
    return this;
  }

  determinant(): number {
    const e = this.e;
    return (
      e[0]! * (e[4]! * e[8]! - e[5]! * e[7]!) -
      e[1]! * (e[3]! * e[8]! - e[5]! * e[6]!) +
      e[2]! * (e[3]! * e[7]! - e[4]! * e[6]!)
    );
  }

  trace(): number {
    return this.e[0]! + this.e[4]! + this.e[8]!;
  }

  /**
   * Tersini alır. Tekil (veya sonlu olmayan) matriste değeri değiştirmez ve
   * `false` döner. Tekillik ölçüsü ölçekten bağımsızdır: |det| ≤ ε·‖A‖³.
   */
  invert(): boolean {
    const e = this.e;
    const a0 = e[0]!, a1 = e[1]!, a2 = e[2]!, a3 = e[3]!, a4 = e[4]!, a5 = e[5]!, a6 = e[6]!, a7 = e[7]!, a8 = e[8]!;
    const c0 = a4 * a8 - a5 * a7;
    const c3 = a5 * a6 - a3 * a8;
    const c6 = a3 * a7 - a4 * a6;
    const det = a0 * c0 + a1 * c3 + a2 * c6;
    let norm = 0;
    for (let i = 0; i < 9; i++) norm = Math.max(norm, Math.abs(e[i]!));
    if (!Number.isFinite(det) || Math.abs(det) <= 1e-14 * norm * norm * norm) return false;
    const inv = 1 / det;
    this.set(
      c0 * inv, (a2 * a7 - a1 * a8) * inv, (a1 * a5 - a2 * a4) * inv,
      c3 * inv, (a0 * a8 - a2 * a6) * inv, (a2 * a3 - a0 * a5) * inv,
      c6 * inv, (a1 * a6 - a0 * a7) * inv, (a0 * a4 - a1 * a3) * inv,
    );
    return true;
  }

  /** Birim quaternion'dan dönüş matrisi (gövde → dünya). */
  setFromQuat(q: Readonly<Quat>): this {
    const { x, y, z, w } = q;
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2;
    const yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;
    return this.set(
      1 - (yy + zz), xy - wz, xz + wy,
      xy + wz, 1 - (xx + zz), yz - wx,
      xz - wy, yz + wx, 1 - (xx + yy),
    );
  }

  /** out = this · v */
  transformVector(v: Readonly<Vec3>, out: Vec3): Vec3 {
    const e = this.e;
    const x = v.x, y = v.y, z = v.z;
    out.x = e[0]! * x + e[1]! * y + e[2]! * z;
    out.y = e[3]! * x + e[4]! * y + e[5]! * z;
    out.z = e[6]! * x + e[7]! * y + e[8]! * z;
    return out;
  }

  /** out = thisᵀ · v */
  transposeTransformVector(v: Readonly<Vec3>, out: Vec3): Vec3 {
    const e = this.e;
    const x = v.x, y = v.y, z = v.z;
    out.x = e[0]! * x + e[3]! * y + e[6]! * z;
    out.y = e[1]! * x + e[4]! * y + e[7]! * z;
    out.z = e[2]! * x + e[5]! * y + e[8]! * z;
    return out;
  }

  /**
   * this = R · A · Rᵀ. Gövde eksenlerinde verilmiş bir tensörü (A) dünya
   * eksenlerine taşır. Sonuç, A simetrikse simetriktir; yuvarlama hatasını
   * biriktirmemek için alt ve üst üçgen ortalanarak simetri zorlanır.
   */
  setRotatedTensor(R: Readonly<Mat3>, A: Readonly<Mat3>): this {
    const r = R.e, a = A.e;
    // T = R · A
    const t0 = r[0]! * a[0]! + r[1]! * a[3]! + r[2]! * a[6]!;
    const t1 = r[0]! * a[1]! + r[1]! * a[4]! + r[2]! * a[7]!;
    const t2 = r[0]! * a[2]! + r[1]! * a[5]! + r[2]! * a[8]!;
    const t3 = r[3]! * a[0]! + r[4]! * a[3]! + r[5]! * a[6]!;
    const t4 = r[3]! * a[1]! + r[4]! * a[4]! + r[5]! * a[7]!;
    const t5 = r[3]! * a[2]! + r[4]! * a[5]! + r[5]! * a[8]!;
    const t6 = r[6]! * a[0]! + r[7]! * a[3]! + r[8]! * a[6]!;
    const t7 = r[6]! * a[1]! + r[7]! * a[4]! + r[8]! * a[7]!;
    const t8 = r[6]! * a[2]! + r[7]! * a[5]! + r[8]! * a[8]!;
    // S = T · Rᵀ
    const s00 = t0 * r[0]! + t1 * r[1]! + t2 * r[2]!;
    const s01 = t0 * r[3]! + t1 * r[4]! + t2 * r[5]!;
    const s02 = t0 * r[6]! + t1 * r[7]! + t2 * r[8]!;
    const s10 = t3 * r[0]! + t4 * r[1]! + t5 * r[2]!;
    const s11 = t3 * r[3]! + t4 * r[4]! + t5 * r[5]!;
    const s12 = t3 * r[6]! + t4 * r[7]! + t5 * r[8]!;
    const s20 = t6 * r[0]! + t7 * r[1]! + t8 * r[2]!;
    const s21 = t6 * r[3]! + t7 * r[4]! + t8 * r[5]!;
    const s22 = t6 * r[6]! + t7 * r[7]! + t8 * r[8]!;
    const m01 = 0.5 * (s01 + s10), m02 = 0.5 * (s02 + s20), m12 = 0.5 * (s12 + s21);
    return this.set(s00, m01, m02, m01, s11, m12, m02, m12, s22);
  }

  isSymmetric(tolerance: number): boolean {
    const e = this.e;
    return (
      Math.abs(e[1]! - e[3]!) <= tolerance &&
      Math.abs(e[2]! - e[6]!) <= tolerance &&
      Math.abs(e[5]! - e[7]!) <= tolerance
    );
  }

  equals(m: Readonly<Mat3>, tolerance = 0): boolean {
    for (let i = 0; i < 9; i++) if (Math.abs(this.e[i]! - m.e[i]!) > tolerance) return false;
    return true;
  }

  isFinite(): boolean {
    for (let i = 0; i < 9; i++) if (!Number.isFinite(this.e[i]!)) return false;
    return true;
  }
}
