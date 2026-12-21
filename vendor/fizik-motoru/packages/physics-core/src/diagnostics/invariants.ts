/**
 * Sayısal ve fiziksel değişmez (invariant) denetimleri.
 *
 * Fizik çekirdeğinde NaN/Infinity bir kez oluştuğunda bütün duruma yayılır ve
 * kaynağı sonradan bulunamaz. Bu yüzden hatayı oluştuğu yerde, hangi büyüklükte
 * oluştuğunu söyleyerek yakalarız.
 *
 * Not: Bu fonksiyonlar istisna fırlatır. Oyun döngüsünde hatanın nasıl ele
 * alınacağı (simülasyonu durdurma, son geçerli duruma dönme, telemetriye
 * yazma) Aşama 1'de zaman adımı yöneticisiyle birlikte tasarlanacak.
 */

export type InvariantKind = 'non-finite' | 'out-of-range';

export class PhysicsInvariantError extends Error {
  readonly kind: InvariantKind;
  readonly quantity: string;
  readonly value: number;

  constructor(kind: InvariantKind, quantity: string, value: number, detail: string) {
    super(`[${kind}] ${quantity} = ${String(value)}: ${detail}`);
    this.name = 'PhysicsInvariantError';
    this.kind = kind;
    this.quantity = quantity;
    this.value = value;
  }
}

/** Değer sonlu değilse (NaN, +Inf, -Inf) hata fırlatır; aksi halde değeri döndürür. */
export function assertFinite(quantity: string, value: number): number {
  if (!Number.isFinite(value)) {
    throw new PhysicsInvariantError('non-finite', quantity, value, 'sonlu bir sayı bekleniyordu');
  }
  return value;
}

/** Dizideki ilk sonlu olmayan elemanı, indeksiyle birlikte raporlar. */
export function assertAllFinite(quantity: string, values: ArrayLike<number>): void {
  for (let i = 0; i < values.length; i++) {
    const v = values[i] as number;
    if (!Number.isFinite(v)) {
      throw new PhysicsInvariantError('non-finite', `${quantity}[${i}]`, v, 'sonlu bir sayı bekleniyordu');
    }
  }
}

/** Kapalı aralık [min, max] denetimi. Sınırlar da sonlu olmalıdır. */
export function assertInRange(quantity: string, value: number, min: number, max: number): number {
  assertFinite(quantity, value);
  if (value < min || value > max) {
    throw new PhysicsInvariantError(
      'out-of-range',
      quantity,
      value,
      `[${String(min)}, ${String(max)}] aralığında olmalı`,
    );
  }
  return value;
}

/** Kesin pozitiflik (kütle, atalet, yay sertliği, zaman adımı gibi büyüklükler için). */
export function assertPositive(quantity: string, value: number): number {
  assertFinite(quantity, value);
  if (!(value > 0)) {
    throw new PhysicsInvariantError('out-of-range', quantity, value, 'kesin pozitif olmalı');
  }
  return value;
}

/** Negatif olmama (normal kuvvet, basınç, sönüm katsayısı gibi büyüklükler için). */
export function assertNonNegative(quantity: string, value: number): number {
  assertFinite(quantity, value);
  if (value < 0) {
    throw new PhysicsInvariantError('out-of-range', quantity, value, 'negatif olamaz');
  }
  return value;
}
