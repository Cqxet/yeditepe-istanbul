/**
 * Simetrik 3x3 matrisin özdeğer/özvektör ayrışımı (döngüsel Jacobi yöntemi).
 *
 * Kullanım: atalet tensörünün asal momentlerini ve asal eksenlerini bulmak,
 * böylece tensörün fiziksel geçerliliğini denetlemek.
 *
 * Jacobi yöntemi küçük simetrik matrislerde koşulsuz yakınsar ve ortogonal
 * özvektörler üretir. Çağrı sıklığı düşüktür (parça takma/sökme), bu yüzden
 * hız değil sağlamlık önceliklidir.
 */
import { Mat3 } from './mat3.ts';

export interface SymmetricEigen {
  /** Artan sırada özdeğerler. */
  readonly values: readonly [number, number, number];
  /** Sütunları özdeğerlerle aynı sırada birim özvektörler. */
  readonly vectors: Mat3;
}

export function symmetricEigen(m: Readonly<Mat3>, maxSweeps = 50): SymmetricEigen {
  const a = Array.from(m.e);
  // Simetriyi ortalama ile zorla (girdi yuvarlama hatası taşıyabilir).
  a[1] = a[3] = 0.5 * (a[1]! + a[3]!);
  a[2] = a[6] = 0.5 * (a[2]! + a[6]!);
  a[5] = a[7] = 0.5 * (a[5]! + a[7]!);
  const v = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const idx = (r: number, c: number): number => r * 3 + c;

  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    const off = a[1]! * a[1]! + a[2]! * a[2]! + a[5]! * a[5]!;
    const diag = a[0]! * a[0]! + a[4]! * a[4]! + a[8]! * a[8]!;
    if (off <= 1e-30 * Math.max(diag, 1e-300)) break;

    for (const [p, q] of [[0, 1], [0, 2], [1, 2]] as const) {
      const apq = a[idx(p, q)]!;
      if (apq === 0) continue;
      const app = a[idx(p, p)]!;
      const aqq = a[idx(q, q)]!;
      const theta = (aqq - app) / (2 * apq);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1);
      const s = t * c;
      // A' = Jᵀ A J
      for (let k = 0; k < 3; k++) {
        const akp = a[idx(k, p)]!;
        const akq = a[idx(k, q)]!;
        a[idx(k, p)] = c * akp - s * akq;
        a[idx(k, q)] = s * akp + c * akq;
      }
      for (let k = 0; k < 3; k++) {
        const apk = a[idx(p, k)]!;
        const aqk = a[idx(q, k)]!;
        a[idx(p, k)] = c * apk - s * aqk;
        a[idx(q, k)] = s * apk + c * aqk;
      }
      // V' = V J
      for (let k = 0; k < 3; k++) {
        const vkp = v[idx(k, p)]!;
        const vkq = v[idx(k, q)]!;
        v[idx(k, p)] = c * vkp - s * vkq;
        v[idx(k, q)] = s * vkp + c * vkq;
      }
    }
  }

  const pairs = [0, 1, 2]
    .map((i) => ({ value: a[idx(i, i)]!, col: i }))
    .sort((x, y) => x.value - y.value);
  const vectors = new Mat3();
  pairs.forEach((pr, j) => {
    for (let r = 0; r < 3; r++) vectors.e[idx(r, j)] = v[idx(r, pr.col)]!;
  });
  return {
    values: [pairs[0]!.value, pairs[1]!.value, pairs[2]!.value],
    vectors,
  };
}
