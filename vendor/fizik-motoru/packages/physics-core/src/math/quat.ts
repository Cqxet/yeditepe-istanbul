/**
 * Birim quaternion ile yönelim.
 *
 * Kural: q = (x, y, z, w), w skaler kısım. Gövde → dünya dönüşümünü temsil
 * eder: v_dünya = q ⊗ v_gövde ⊗ q*.
 *
 * Çarpım sırası: `a.multiply(b)` → this = a ⊗ b, yani önce b sonra a döndürür.
 */
import type { Vec3 } from './vec3.ts';

export class Quat {
  x: number;
  y: number;
  z: number;
  w: number;

  constructor(x = 0, y = 0, z = 0, w = 1) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
  }

  set(x: number, y: number, z: number, w: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
    return this;
  }

  copy(q: Readonly<Quat>): this {
    return this.set(q.x, q.y, q.z, q.w);
  }

  clone(): Quat {
    return new Quat(this.x, this.y, this.z, this.w);
  }

  identity(): this {
    return this.set(0, 0, 0, 1);
  }

  /** Birim eksen etrafında `angle` radyan dönüş. Eksen birim olmalıdır. */
  setFromAxisAngle(axis: Readonly<Vec3>, angle: number): this {
    const h = angle * 0.5;
    const s = Math.sin(h);
    return this.set(axis.x * s, axis.y * s, axis.z * s, Math.cos(h));
  }

  /**
   * Dönüş vektörünün üstel haritası: θ = |r|, eksen = r/|r|.
   * Küçük açılarda sin(θ/2)/θ Taylor serisiyle hesaplanır; böylece r → 0
   * iken 0/0 oluşmaz ve hassasiyet kaybı olmaz.
   */
  setFromRotationVector(rx: number, ry: number, rz: number): this {
    const theta2 = rx * rx + ry * ry + rz * rz;
    const theta = Math.sqrt(theta2);
    let k: number; // sin(θ/2)/θ
    let c: number; // cos(θ/2)
    if (theta < 1e-4) {
      // sin(θ/2)/θ = 1/2 − θ²/48 + θ⁴/3840 − …
      k = 0.5 - theta2 / 48 + (theta2 * theta2) / 3840;
      c = 1 - theta2 / 8 + (theta2 * theta2) / 384;
    } else {
      k = Math.sin(theta * 0.5) / theta;
      c = Math.cos(theta * 0.5);
    }
    return this.set(rx * k, ry * k, rz * k, c);
  }

  /** this = a ⊗ b (takma ad güvenli) */
  multiplyQuats(a: Readonly<Quat>, b: Readonly<Quat>): this {
    const ax = a.x, ay = a.y, az = a.z, aw = a.w;
    const bx = b.x, by = b.y, bz = b.z, bw = b.w;
    return this.set(
      aw * bx + ax * bw + ay * bz - az * by,
      aw * by - ax * bz + ay * bw + az * bx,
      aw * bz + ax * by - ay * bx + az * bw,
      aw * bw - ax * bx - ay * by - az * bz,
    );
  }

  /** this = this ⊗ q */
  multiply(q: Readonly<Quat>): this {
    return this.multiplyQuats(this, q);
  }

  /** this = q ⊗ this */
  premultiply(q: Readonly<Quat>): this {
    return this.multiplyQuats(q, this);
  }

  conjugate(): this {
    this.x = -this.x;
    this.y = -this.y;
    this.z = -this.z;
    return this;
  }

  lengthSq(): number {
    return this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w;
  }

  length(): number {
    return Math.sqrt(this.lengthSq());
  }

  /** Sıfır quaternion yön taşımaz; bu durumda `false` döner ve değer değişmez. */
  normalize(): boolean {
    const len = this.length();
    if (len === 0) return false;
    const inv = 1 / len;
    this.x *= inv;
    this.y *= inv;
    this.z *= inv;
    this.w *= inv;
    return true;
  }

  dot(q: Readonly<Quat>): number {
    return this.x * q.x + this.y * q.y + this.z * q.z + this.w * q.w;
  }

  /**
   * out = q ⊗ v ⊗ q* (birim q için). Açılmış biçim:
   * t = 2 (q_v × v);  v' = v + w t + q_v × t
   */
  rotateVector(v: Readonly<Vec3>, out: Vec3): Vec3 {
    const qx = this.x, qy = this.y, qz = this.z, qw = this.w;
    const vx = v.x, vy = v.y, vz = v.z;
    const tx = 2 * (qy * vz - qz * vy);
    const ty = 2 * (qz * vx - qx * vz);
    const tz = 2 * (qx * vy - qy * vx);
    out.x = vx + qw * tx + (qy * tz - qz * ty);
    out.y = vy + qw * ty + (qz * tx - qx * tz);
    out.z = vz + qw * tz + (qx * ty - qy * tx);
    return out;
  }

  /** out = q* ⊗ v ⊗ q (dünya → gövde). */
  inverseRotateVector(v: Readonly<Vec3>, out: Vec3): Vec3 {
    const qx = -this.x, qy = -this.y, qz = -this.z, qw = this.w;
    const vx = v.x, vy = v.y, vz = v.z;
    const tx = 2 * (qy * vz - qz * vy);
    const ty = 2 * (qz * vx - qx * vz);
    const tz = 2 * (qx * vy - qy * vx);
    out.x = vx + qw * tx + (qy * tz - qz * ty);
    out.y = vy + qw * ty + (qz * tx - qx * tz);
    out.z = vz + qw * tz + (qx * ty - qy * tx);
    return out;
  }

  /**
   * Küresel doğrusal interpolasyon (render interpolasyonu için).
   * Kısa yolu izler (q ve −q aynı dönüşü temsil eder).
   */
  slerpQuats(a: Readonly<Quat>, b: Readonly<Quat>, t: number): this {
    let bx = b.x, by = b.y, bz = b.z, bw = b.w;
    let cos = a.x * bx + a.y * by + a.z * bz + a.w * bw;
    if (cos < 0) {
      cos = -cos;
      bx = -bx; by = -by; bz = -bz; bw = -bw;
    }
    let s0: number;
    let s1: number;
    if (cos > 0.9995) {
      // Açı çok küçük: doğrusal interpolasyon + normalizasyon yeterli ve kararlı.
      s0 = 1 - t;
      s1 = t;
    } else {
      const theta = Math.acos(cos);
      const sin = Math.sin(theta);
      s0 = Math.sin((1 - t) * theta) / sin;
      s1 = Math.sin(t * theta) / sin;
    }
    this.set(a.x * s0 + bx * s1, a.y * s0 + by * s1, a.z * s0 + bz * s1, a.w * s0 + bw * s1);
    this.normalize();
    return this;
  }

  /**
   * İki yönelim arasındaki dönüş açısı, [0, π].
   * 2·acos(|q₁·q₂|) formülü küçük açılarda hassasiyet kaybeder (acos'un 1
   * yakınındaki eğimi sonsuzdur; aynı yönelimler için ~1e-8 rad verir). Bunun
   * yerine göreli dönüş r = q₁* ⊗ q₂ için 2·atan2(|r_v|, |r_w|) kullanılır.
   */
  angleTo(q: Readonly<Quat>): number {
    const ax = -this.x, ay = -this.y, az = -this.z, aw = this.w;
    const rx = aw * q.x + ax * q.w + ay * q.z - az * q.y;
    const ry = aw * q.y - ax * q.z + ay * q.w + az * q.x;
    const rz = aw * q.z + ax * q.y - ay * q.x + az * q.w;
    const rw = aw * q.w - ax * q.x - ay * q.y - az * q.z;
    return 2 * Math.atan2(Math.sqrt(rx * rx + ry * ry + rz * rz), Math.abs(rw));
  }

  isFinite(): boolean {
    return Number.isFinite(this.x) && Number.isFinite(this.y) && Number.isFinite(this.z) && Number.isFinite(this.w);
  }
}
