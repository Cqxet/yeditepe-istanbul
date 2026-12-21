/**
 * Sabit zaman adımı saati (birikimli zaman yöntemi).
 *
 * Görsel kare süresi ne olursa olsun fizik her zaman aynı `dt` ile ilerler.
 * Kareden kalan süre bir sonraki kareye devredilir; render için
 * `alpha = birikmiş / dt` ile önceki ve şimdiki fizik durumu arasında
 * interpolasyon yapılabilir.
 *
 * Aşırı yük koruması: Bir karede `maxStepsPerFrame`'den fazla adım gerekirse
 * (ör. sekme arka plandaydı, makine yetişemiyor) fazlası atılır ve
 * `droppedTime` sayacına yazılır. Atılan süre gizlenmez: simülasyon gerçek
 * zamanın gerisinde kalmış demektir ve bu telemetride gösterilmelidir.
 */
import { assertPositive, PhysicsInvariantError } from '../diagnostics/invariants.ts';

export class FixedStepClock {
  readonly dt: number;
  readonly maxStepsPerFrame: number;
  private accumulator = 0;
  /** Toplam atılan (simüle edilemeyen) süre, s. */
  droppedTime = 0;

  constructor(dt: number, maxStepsPerFrame = 32) {
    this.dt = assertPositive('FixedStepClock.dt', dt);
    if (!Number.isInteger(maxStepsPerFrame) || maxStepsPerFrame < 1) {
      throw new PhysicsInvariantError('out-of-range', 'maxStepsPerFrame', maxStepsPerFrame, 'pozitif tam sayı olmalı');
    }
    this.maxStepsPerFrame = maxStepsPerFrame;
  }

  /**
   * Geçen gerçek süreyi ekler ve bu karede atılması gereken fizik adımı
   * sayısını döndürür.
   */
  advance(frameTime: number): number {
    if (!Number.isFinite(frameTime) || frameTime < 0) {
      throw new PhysicsInvariantError('out-of-range', 'frameTime', frameTime, 'sonlu ve negatif olmayan bir süre olmalı');
    }
    this.accumulator += frameTime;
    // Kayan nokta birikiminde 4·(1/240) gibi tam katlar 3.9999999… çıkabilir;
    // dt'nin 1e-9'u kadar tolerans bu tür kayıpları engeller (240 Hz'de ~4 ps).
    let steps = Math.floor(this.accumulator / this.dt + 1e-9);
    this.accumulator -= steps * this.dt;
    if (this.accumulator < 0) this.accumulator = 0;
    if (steps > this.maxStepsPerFrame) {
      this.droppedTime += (steps - this.maxStepsPerFrame) * this.dt;
      steps = this.maxStepsPerFrame;
    }
    return steps;
  }

  /** Render interpolasyon katsayısı, [0, 1). */
  get alpha(): number {
    return Math.min(this.accumulator / this.dt, 1 - Number.EPSILON);
  }

  reset(): void {
    this.accumulator = 0;
    this.droppedTime = 0;
  }
}
