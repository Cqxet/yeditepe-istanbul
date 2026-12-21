/**
 * Kütle özellikleri: kütle, kütle merkezi ve atalet tensörü.
 *
 * Bir araç, montaj konumu bilinen parçaların toplamıdır. Her parça kendi
 * kütle merkezi etrafındaki atalet tensörüyle tanımlanır; toplam tensör
 * paralel eksen (Huygens–Steiner) teoremiyle bulunur:
 *
 *   m   = Σ mᵢ
 *   c   = Σ mᵢ cᵢ / m
 *   I_c = Σ [ Iᵢ + mᵢ ( |dᵢ|² E − dᵢ dᵢᵀ ) ],   dᵢ = cᵢ − c
 *
 * Bütün konumlar aracın **referans çerçevesinde** (gövde eksenleri, ISO 8855:
 * x ileri, y sola, z yukarı) verilir. Referans çerçevesinin orijini araç
 * verisinde tanımlanır; kütle merkezi bu çerçeveye göre hesaplanır.
 * Parça takılıp söküldüğünde toplam yeniden hesaplanır (artımlı çıkarma yerine
 * tam yeniden hesap: hata birikmez, parça sayısı küçüktür).
 */
import { Mat3 } from '../math/mat3.ts';
import { Vec3 } from '../math/vec3.ts';
import { symmetricEigen } from '../math/eigen.ts';

export interface MassElement {
  /** Tanılama için ad (ör. "engine", "driver-seat"). */
  readonly name: string;
  /** kg, > 0 */
  readonly mass: number;
  /** Parçanın kütle merkezi, referans çerçevesinde, m. */
  readonly centerOfMass: Readonly<Vec3>;
  /**
   * Parçanın kendi kütle merkezi etrafındaki atalet tensörü, referans
   * çerçevesi eksenlerinde, kg·m². Noktasal kütle için sıfır matris.
   */
  readonly inertia: Readonly<Mat3>;
}

export interface MassProperties {
  readonly mass: number;
  /** Kütle merkezi, referans çerçevesinde. */
  readonly centerOfMass: Vec3;
  /** Kütle merkezi etrafında, referans çerçevesi eksenlerinde atalet tensörü. */
  readonly inertia: Mat3;
}

export interface InertiaIssue {
  readonly message: string;
}

/** Paralel eksen terimi m(|d|²E − d dᵀ) değerini `out`'a ekler. */
export function addParallelAxisTerm(out: Mat3, mass: number, d: Readonly<Vec3>): Mat3 {
  const { x, y, z } = d;
  const xx = x * x, yy = y * y, zz = z * z;
  const e = out.e;
  e[0] = e[0]! + mass * (yy + zz);
  e[4] = e[4]! + mass * (xx + zz);
  e[8] = e[8]! + mass * (xx + yy);
  e[1] = e[1]! - mass * x * y;
  e[3] = e[3]! - mass * x * y;
  e[2] = e[2]! - mass * x * z;
  e[6] = e[6]! - mass * x * z;
  e[5] = e[5]! - mass * y * z;
  e[7] = e[7]! - mass * y * z;
  return out;
}

export function composeMassProperties(elements: readonly MassElement[]): MassProperties {
  if (elements.length === 0) throw new Error('composeMassProperties: en az bir kütle elemanı gerekli');
  let mass = 0;
  const com = new Vec3();
  for (const el of elements) {
    if (!(el.mass > 0) || !Number.isFinite(el.mass)) {
      throw new Error(`composeMassProperties: "${el.name}" kütlesi kesin pozitif ve sonlu olmalı (${el.mass})`);
    }
    mass += el.mass;
    com.addScaled(el.centerOfMass, el.mass);
  }
  com.scale(1 / mass);

  const inertia = new Mat3().setZero();
  const d = new Vec3();
  for (const el of elements) {
    inertia.add(el.inertia);
    addParallelAxisTerm(inertia, el.mass, d.subVectors(el.centerOfMass, com));
  }
  return { mass, centerOfMass: com, inertia };
}

// ---- Temel şekillerin kendi kütle merkezleri etrafındaki atalet tensörleri ----

export function pointMassInertia(): Mat3 {
  return new Mat3().setZero();
}

/** Dolu dikdörtgen prizma; kenar uzunlukları referans eksenleri boyunca (lx, ly, lz). */
export function solidBoxInertia(mass: number, lx: number, ly: number, lz: number): Mat3 {
  const k = mass / 12;
  return Mat3.diagonal(k * (ly * ly + lz * lz), k * (lx * lx + lz * lz), k * (lx * lx + ly * ly));
}

/** Dolu silindir; ekseni referans y eksenine paralel (tekerlek gibi). */
export function solidCylinderYInertia(mass: number, radius: number, width: number): Mat3 {
  const axial = 0.5 * mass * radius * radius;
  const transverse = (mass * (3 * radius * radius + width * width)) / 12;
  return Mat3.diagonal(transverse, axial, transverse);
}

/** İnce cidarlı silindirik kabuk (çember yaklaşımı); ekseni y'ye paralel. */
export function thinRingYInertia(mass: number, radius: number, width: number): Mat3 {
  const axial = mass * radius * radius;
  const transverse = (mass * (6 * radius * radius + width * width)) / 12;
  return Mat3.diagonal(transverse, axial, transverse);
}

/**
 * Atalet tensörünün fiziksel geçerliliği:
 *  - sonlu ve simetrik olmalı,
 *  - asal momentler kesin pozitif olmalı (pozitif tanımlı),
 *  - üçgen eşitsizliği: her asal moment diğer ikisinin toplamını aşamaz
 *    (I₁ + I₂ ≥ I₃). Bu, kütlenin gerçek uzayda dağılmış olmasının sonucudur;
 *    ihlali fiziksel olarak imkânsız bir cismi gösterir.
 * Bağıl tolerans yuvarlama hataları içindir.
 */
export function validateInertiaTensor(I: Readonly<Mat3>, relTol = 1e-9): InertiaIssue[] {
  const issues: InertiaIssue[] = [];
  if (!I.isFinite()) return [{ message: 'tensör sonlu olmayan eleman içeriyor' }];
  const scale = Math.max(Math.abs(I.e[0]!), Math.abs(I.e[4]!), Math.abs(I.e[8]!), 1e-300);
  if (!I.isSymmetric(relTol * scale)) issues.push({ message: 'tensör simetrik değil' });
  const { values } = symmetricEigen(I);
  const [a, b, c] = values;
  if (!(a > relTol * scale)) issues.push({ message: `asal moment kesin pozitif değil (${a})` });
  if (a + b < c * (1 - relTol)) {
    issues.push({ message: `üçgen eşitsizliği ihlali: ${a} + ${b} < ${c}` });
  }
  return issues;
}
