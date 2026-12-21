/**
 * Fiziksel sabitler (SI).
 *
 * Not: STANDARD_GRAVITY @ccs/units içinde de tanımlıdır. physics-core başka
 * pakete bağımlı olamadığı için bilinçli olarak tekrarlanmıştır; iki değerin
 * eşitliği physics-tests içinde denetlenir.
 */

/** Standart yerçekimi ivmesi g₀, m/s² (CGPM 1901 tanımı, tam). */
export const STANDARD_GRAVITY = 9.80665;

/**
 * Koordinat kuralı (ADR-008):
 *  - Dünya: sağ el kuralı, z yukarı.
 *  - Gövde: ISO 8855 → x ileri, y sola, z yukarı.
 */
export const WORLD_UP: readonly [number, number, number] = [0, 0, 1];
