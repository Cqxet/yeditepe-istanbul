/**
 * 6 serbestlik dereceli rijit cisim.
 *
 * Durum (13 sayı):
 *   x  — kütle merkezinin dünya konumu, m
 *   q  — yönelim, birim quaternion (gövde → dünya)
 *   v  — kütle merkezinin dünya hızı, m/s
 *   L  — kütle merkezi etrafındaki açısal momentum, dünya çerçevesinde, kg·m²/s
 *
 * Neden ω değil L: Euler'in dönme denklemi dünya çerçevesinde dL/dt = τ
 * biçimindedir; jiroskopik terim (ω × Iω) ayrıca yazılmaz, L'den ω = I_w⁻¹ L
 * hesaplanırken kendiliğinden ortaya çıkar. Kuvvetsiz durumda L adım
 * hatası olmadan tam korunur.
 *
 * Çerçeveler:
 *   Referans çerçevesi: aracın tasarım çerçevesi (ISO 8855, x ileri, y sola,
 *   z yukarı). Parça montaj konumları bu çerçevededir. Kütle merkezi bu
 *   çerçevede `centerOfMass` noktasındadır ve parça takılıp söküldükçe değişir.
 *   Gövde eksenleri referans çerçevesi eksenleriyle aynıdır; yalnızca orijin
 *   kütle merkezine taşınmıştır.
 */
import { assertFinite, PhysicsInvariantError } from '../diagnostics/invariants.ts';
import { Mat3 } from '../math/mat3.ts';
import { Quat } from '../math/quat.ts';
import { Vec3 } from '../math/vec3.ts';
import { validateInertiaTensor, type MassProperties } from './mass-properties.ts';

/**
 * Yönelim entegrasyonu:
 *  - 'euler'    : ω adımın başındaki yönelimden hesaplanır (1. derece).
 *  - 'midpoint' : ω yarım adımdaki yönelimden hesaplanır (2. derece).
 * Seçim gerekçesi: docs/physics/rigid-body.md ve rigid-body testleri.
 */
export type RotationIntegrator = 'euler' | 'midpoint';

export const RIGID_BODY_STATE_SIZE = 13;

// Modül düzeyi geçici değişkenler: adım başına bellek ayırmayı önler.
// Tek iş parçacıklı yürütmede güvenlidir (JS), yeniden girişli çağrı yoktur.
const tmpV = new Vec3();
const tmpV2 = new Vec3();
const tmpQ = new Quat();
const tmpQ2 = new Quat();

export class RigidBody {
  readonly name: string;

  // ---- Kütle özellikleri ----
  mass = 1;
  invMass = 1;
  /** Kütle merkezi etrafında, gövde eksenlerinde atalet tensörü. */
  readonly inertiaBody = new Mat3();
  readonly invInertiaBody = new Mat3();
  /** Kütle merkezinin referans çerçevesindeki konumu. */
  readonly centerOfMass = new Vec3();

  // ---- Durum ----
  readonly position = new Vec3();
  readonly orientation = new Quat();
  readonly linearVelocity = new Vec3();
  readonly angularMomentum = new Vec3();

  // ---- Türetilmiş büyüklükler (updateDerived ile durumla eşlenir) ----
  readonly rotation = new Mat3();
  readonly invInertiaWorld = new Mat3();
  readonly angularVelocity = new Vec3();

  // ---- Adım içinde biriken kuvvet ve moment (dünya, kütle merkezine göre) ----
  readonly force = new Vec3();
  readonly torque = new Vec3();

  constructor(name: string, props: MassProperties) {
    this.name = name;
    this.setMassProperties(props, false);
  }

  /**
   * Kütle özelliklerini değiştirir (parça takma/sökme).
   *
   * `preserveMotion = true` iken cisim kinematik olarak yerinde kalır: referans
   * çerçevesinin konumu, yönelimi, açısal hızı ve her noktasının hızı aynı
   * kalır. Yeni kütle merkezi yeni dünya konumuna taşınır, hızı o noktanın
   * hızıdır ve L = I_yeni · ω yeniden hesaplanır. Momentum korunmaz; bu
   * bilinçli bir tercihtir çünkü parça değişimi garajda yapılan fiziksel
   * olmayan bir işlemdir. Sürüş sırasında kütle değişimi (yakıt tüketimi,
   * hasar) ayrı modellenecektir.
   */
  setMassProperties(props: MassProperties, preserveMotion = true): void {
    if (!(props.mass > 0) || !Number.isFinite(props.mass)) {
      throw new PhysicsInvariantError('out-of-range', `${this.name}.mass`, props.mass, 'kesin pozitif ve sonlu olmalı');
    }
    const issues = validateInertiaTensor(props.inertia);
    if (issues.length > 0) {
      throw new Error(`${this.name}: geçersiz atalet tensörü: ${issues.map((i) => i.message).join('; ')}`);
    }
    const inv = props.inertia.clone();
    if (!inv.invert()) throw new Error(`${this.name}: atalet tensörü tersinir değil`);

    // Mevcut hareketin kinematik tanımını sakla.
    const omega = tmpV.copy(this.angularVelocity);
    const oldCom = this.centerOfMass.clone();

    this.mass = props.mass;
    this.invMass = 1 / props.mass;
    this.inertiaBody.copy(props.inertia);
    this.invInertiaBody.copy(inv);
    this.centerOfMass.copy(props.centerOfMass);

    if (preserveMotion) {
      // Kütle merkezinin gövde içindeki kayması, dünyada R·Δc kadar.
      const shiftWorld = this.rotation.transformVector(tmpV2.subVectors(props.centerOfMass, oldCom), new Vec3());
      this.position.add(shiftWorld);
      // Yeni kütle merkezinin hızı: v + ω × (R·Δc)
      this.linearVelocity.add(new Vec3().crossVectors(omega, shiftWorld));
      this.updateRotationDerived();
      this.setAngularVelocity(omega);
    } else {
      this.updateDerived();
    }
  }

  /** R, I_w⁻¹ ve ω değerlerini durumdan yeniden hesaplar. */
  updateDerived(): void {
    this.updateRotationDerived();
    this.invInertiaWorld.transformVector(this.angularMomentum, this.angularVelocity);
  }

  private updateRotationDerived(): void {
    this.rotation.setFromQuat(this.orientation);
    this.invInertiaWorld.setRotatedTensor(this.rotation, this.invInertiaBody);
  }

  /** Açısal hızı dünya çerçevesinde ayarlar (L = I_w · ω). */
  setAngularVelocity(omegaWorld: Readonly<Vec3>): void {
    // I_w ω = R I_b Rᵀ ω, matris kurmadan: gövdeye çevir, çarp, geri çevir.
    const wb = this.orientation.inverseRotateVector(omegaWorld, tmpV2);
    this.inertiaBody.transformVector(wb, wb);
    this.orientation.rotateVector(wb, this.angularMomentum);
    this.updateDerived();
  }

  // ---- Kuvvet uygulama ----

  clearForces(): void {
    this.force.setZero();
    this.torque.setZero();
  }

  applyCentralForce(f: Readonly<Vec3>): void {
    this.force.add(f);
  }

  applyTorque(t: Readonly<Vec3>): void {
    this.torque.add(t);
  }

  /** Dünya çerçevesindeki `pointWorld` noktasına dünya kuvveti uygular: τ += (p − x) × F. */
  applyForceAtPoint(f: Readonly<Vec3>, pointWorld: Readonly<Vec3>): void {
    this.force.add(f);
    const r = tmpV.subVectors(pointWorld, this.position);
    this.torque.add(r.cross(f));
  }

  // ---- Çerçeve dönüşümleri ----

  /** Referans çerçevesindeki noktanın dünya konumu. */
  referencePointToWorld(pRef: Readonly<Vec3>, out: Vec3): Vec3 {
    out.subVectors(pRef, this.centerOfMass);
    this.orientation.rotateVector(out, out);
    return out.add(this.position);
  }

  /** Dünya noktasının referans çerçevesindeki konumu. */
  worldPointToReference(pWorld: Readonly<Vec3>, out: Vec3): Vec3 {
    out.subVectors(pWorld, this.position);
    this.orientation.inverseRotateVector(out, out);
    return out.add(this.centerOfMass);
  }

  vectorToWorld(vBody: Readonly<Vec3>, out: Vec3): Vec3 {
    return this.orientation.rotateVector(vBody, out);
  }

  vectorToBody(vWorld: Readonly<Vec3>, out: Vec3): Vec3 {
    return this.orientation.inverseRotateVector(vWorld, out);
  }

  /** Dünya noktasındaki (cisme bağlı) hız: v + ω × (p − x). */
  pointVelocity(pointWorld: Readonly<Vec3>, out: Vec3): Vec3 {
    const r = tmpV2.subVectors(pointWorld, this.position);
    out.crossVectors(this.angularVelocity, r);
    return out.add(this.linearVelocity);
  }

  // ---- Enerji ve momentum ----

  translationalKineticEnergy(): number {
    return 0.5 * this.mass * this.linearVelocity.lengthSq();
  }

  rotationalKineticEnergy(): number {
    return 0.5 * this.angularVelocity.dot(this.angularMomentum);
  }

  kineticEnergy(): number {
    return this.translationalKineticEnergy() + this.rotationalKineticEnergy();
  }

  // ---- Entegrasyon ----

  /**
   * Yarı-örtük (simplektik) Euler ile bir adım:
   *   v ← v + (F/m)·dt,   x ← x + v·dt
   *   L ← L + τ·dt
   *   q ← exp(ω·dt) ⊗ q     (ω yöntem seçimine göre)
   * Yönelim güncellemesi üstel harita ile yapılır: adım içinde ω sabitse
   * dönüş tam hesaplanır, birim norm yalnızca yuvarlama düzeyinde bozulur ve
   * her adımda yeniden normalize edilir.
   */
  integrate(dt: number, method: RotationIntegrator = 'midpoint'): void {
    this.linearVelocity.addScaled(this.force, this.invMass * dt);
    this.position.addScaled(this.linearVelocity, dt);
    this.angularMomentum.addScaled(this.torque, dt);

    const L = this.angularMomentum;
    const q = this.orientation;
    if (method === 'euler') {
      this.omegaAt(q, L, tmpV);
    } else {
      // Yarım adımdaki yönelimi tahmin et, ω'yı orada değerlendir.
      this.omegaAt(q, L, tmpV);
      tmpQ.setFromRotationVector(tmpV.x * dt * 0.5, tmpV.y * dt * 0.5, tmpV.z * dt * 0.5);
      tmpQ2.multiplyQuats(tmpQ, q);
      this.omegaAt(tmpQ2, L, tmpV);
    }
    tmpQ.setFromRotationVector(tmpV.x * dt, tmpV.y * dt, tmpV.z * dt);
    q.premultiply(tmpQ);
    q.normalize();
    this.updateDerived();
  }

  /** ω = R(q) · I_b⁻¹ · R(q)ᵀ · L, matris kurmadan. */
  private omegaAt(q: Readonly<Quat>, L: Readonly<Vec3>, out: Vec3): Vec3 {
    q.inverseRotateVector(L, out);
    this.invInertiaBody.transformVector(out, out);
    return q.rotateVector(out, out);
  }

  // ---- Doğrulama ve durum kopyalama ----

  /** Durumda NaN/Inf veya bozuk quaternion varsa PhysicsInvariantError fırlatır. */
  validate(): void {
    const n = this.name;
    assertFinite(`${n}.position.x`, this.position.x);
    assertFinite(`${n}.position.y`, this.position.y);
    assertFinite(`${n}.position.z`, this.position.z);
    assertFinite(`${n}.linearVelocity.x`, this.linearVelocity.x);
    assertFinite(`${n}.linearVelocity.y`, this.linearVelocity.y);
    assertFinite(`${n}.linearVelocity.z`, this.linearVelocity.z);
    assertFinite(`${n}.angularMomentum.x`, this.angularMomentum.x);
    assertFinite(`${n}.angularMomentum.y`, this.angularMomentum.y);
    assertFinite(`${n}.angularMomentum.z`, this.angularMomentum.z);
    const qn = this.orientation.length();
    assertFinite(`${n}.orientation.norm`, qn);
    if (Math.abs(qn - 1) > 1e-9) {
      throw new PhysicsInvariantError('out-of-range', `${n}.orientation.norm`, qn, 'birim quaternion bekleniyordu');
    }
  }

  /** Durumu (13 sayı) diziye yazar: x(3) q(4) v(3) L(3). */
  writeState(out: Float64Array, offset = 0): void {
    this.position.toArray(out, offset);
    out[offset + 3] = this.orientation.x;
    out[offset + 4] = this.orientation.y;
    out[offset + 5] = this.orientation.z;
    out[offset + 6] = this.orientation.w;
    this.linearVelocity.toArray(out, offset + 7);
    this.angularMomentum.toArray(out, offset + 10);
  }

  readState(src: ArrayLike<number>, offset = 0): void {
    this.position.fromArray(src, offset);
    this.orientation.set(src[offset + 3]!, src[offset + 4]!, src[offset + 5]!, src[offset + 6]!);
    this.linearVelocity.fromArray(src, offset + 7);
    this.angularMomentum.fromArray(src, offset + 10);
    this.updateDerived();
  }
}
