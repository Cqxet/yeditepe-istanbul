/**
 * 3 boyutlu vektör.
 *
 * Tasarım: Fizik döngüsü 240 Hz'de çalışır ve her adımda yüzlerce vektör
 * işlemi yapar. Çöp toplayıcı duraklamalarını önlemek için işlemler yeni
 * nesne üretmez; sonucu `this` üzerine yazar ve zincirleme için `this`
 * döndürür. Yeni nesne yalnızca `clone()` ve kurucu ile oluşur.
 *
 * Bütün metotlar takma ad (aliasing) güvenlidir: `a.cross(a, b)` doğru çalışır.
 */
export class Vec3 {
  x: number;
  y: number;
  z: number;

  constructor(x = 0, y = 0, z = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
  }

  set(x: number, y: number, z: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }

  copy(v: Readonly<Vec3>): this {
    this.x = v.x;
    this.y = v.y;
    this.z = v.z;
    return this;
  }

  clone(): Vec3 {
    return new Vec3(this.x, this.y, this.z);
  }

  setZero(): this {
    this.x = 0;
    this.y = 0;
    this.z = 0;
    return this;
  }

  /** this = this + v */
  add(v: Readonly<Vec3>): this {
    this.x += v.x;
    this.y += v.y;
    this.z += v.z;
    return this;
  }

  /** this = this - v */
  sub(v: Readonly<Vec3>): this {
    this.x -= v.x;
    this.y -= v.y;
    this.z -= v.z;
    return this;
  }

  /** this = a - b */
  subVectors(a: Readonly<Vec3>, b: Readonly<Vec3>): this {
    this.x = a.x - b.x;
    this.y = a.y - b.y;
    this.z = a.z - b.z;
    return this;
  }

  /** this = a + b */
  addVectors(a: Readonly<Vec3>, b: Readonly<Vec3>): this {
    this.x = a.x + b.x;
    this.y = a.y + b.y;
    this.z = a.z + b.z;
    return this;
  }

  /** this = this * s */
  scale(s: number): this {
    this.x *= s;
    this.y *= s;
    this.z *= s;
    return this;
  }

  /** this = this + v * s (entegrasyonda sık kullanılan "axpy" işlemi) */
  addScaled(v: Readonly<Vec3>, s: number): this {
    this.x += v.x * s;
    this.y += v.y * s;
    this.z += v.z * s;
    return this;
  }

  negate(): this {
    this.x = -this.x;
    this.y = -this.y;
    this.z = -this.z;
    return this;
  }

  dot(v: Readonly<Vec3>): number {
    return this.x * v.x + this.y * v.y + this.z * v.z;
  }

  /** this = a × b (takma ad güvenli) */
  crossVectors(a: Readonly<Vec3>, b: Readonly<Vec3>): this {
    const ax = a.x, ay = a.y, az = a.z;
    const bx = b.x, by = b.y, bz = b.z;
    this.x = ay * bz - az * by;
    this.y = az * bx - ax * bz;
    this.z = ax * by - ay * bx;
    return this;
  }

  /** this = this × v */
  cross(v: Readonly<Vec3>): this {
    return this.crossVectors(this, v);
  }

  lengthSq(): number {
    return this.x * this.x + this.y * this.y + this.z * this.z;
  }

  length(): number {
    return Math.sqrt(this.lengthSq());
  }

  distanceTo(v: Readonly<Vec3>): number {
    const dx = this.x - v.x, dy = this.y - v.y, dz = this.z - v.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  /**
   * Birim vektöre çevirir. Sıfır uzunluklu vektörde yön tanımsızdır; bu
   * durumda vektör değiştirilmez ve `false` döner (sessizce NaN üretmek
   * yerine çağıranın karar vermesi için).
   */
  normalize(): boolean {
    const len = this.length();
    if (len === 0) return false;
    this.scale(1 / len);
    return true;
  }

  equals(v: Readonly<Vec3>, tolerance = 0): boolean {
    return (
      Math.abs(this.x - v.x) <= tolerance &&
      Math.abs(this.y - v.y) <= tolerance &&
      Math.abs(this.z - v.z) <= tolerance
    );
  }

  isFinite(): boolean {
    return Number.isFinite(this.x) && Number.isFinite(this.y) && Number.isFinite(this.z);
  }

  toArray(out: number[] | Float64Array = [], offset = 0): number[] | Float64Array {
    out[offset] = this.x;
    out[offset + 1] = this.y;
    out[offset + 2] = this.z;
    return out;
  }

  fromArray(a: ArrayLike<number>, offset = 0): this {
    this.x = a[offset] as number;
    this.y = a[offset + 1] as number;
    this.z = a[offset + 2] as number;
    return this;
  }
}
