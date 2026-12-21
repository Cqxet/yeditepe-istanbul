/**
 * Diferansiyel kilitleme karakteristikleri.
 *
 * Kinematik (her tip için aynı): taşıyıcı hızı ω_c = (ω_sol + ω_sağ)/2.
 * Açık diferansiyel iki çıkışa eşit tork verir. Kilitleme mekanizması,
 * çıkışlar arasında bağıl hızı (ω_sol − ω_sağ) azaltan bir iç sürtünme torku
 * T_kilit üretir; hızlı dönen taraftan yavaş dönen tarafa tork aktarır:
 *
 *   T_yavaş − T_hızlı = T_kilit,  |T_kilit| ≤ C_kilit
 *
 * Tipler:
 *   open        C_kilit = 0
 *   welded      C_kilit = ∞ (çıkışlar rijit bağlı)
 *   clutch-lsd  Lamelli (rampalı) LSD: C_kilit = T_ön_yük + k·|T_giriş|
 *               k, sürüş (çekiş) ve fren (motor freni) yönünde farklıdır:
 *                 1-way   k_çekiş > 0, k_fren = 0
 *                 1.5-way k_çekiş > k_fren > 0
 *                 2-way   k_çekiş = k_fren
 *               k, rampa açısı, lamel sayısı ve sürtünme katsayısından gelir.
 *               Ön yük olmadan tork yönlendirme oranı TBR = (1 + k)/(1 − k).
 *
 * Henüz yok: viskoz LSD, Torsen (dişli tipi), elektronik kontrollü kilit.
 */

export type DifferentialParams =
  | { readonly type: 'open' }
  | { readonly type: 'welded' }
  | {
      readonly type: 'clutch-lsd';
      /** Ön yük torku, N·m (≥ 0). */
      readonly preloadTorque: number;
      /** Çekiş yönünde kilitleme katsayısı k ∈ [0, 1). */
      readonly accelLocking: number;
      /** Motor freni yönünde kilitleme katsayısı k ∈ [0, 1). */
      readonly coastLocking: number;
    };

export function oneWayLsd(locking: number, preloadTorque = 0): DifferentialParams {
  return { type: 'clutch-lsd', preloadTorque, accelLocking: locking, coastLocking: 0 };
}

/** 1.5-way: motor freni yönündeki kilit, çekiş yönündekinin `coastFraction` katı (tipik ~0.5). */
export function onePointFiveWayLsd(locking: number, preloadTorque = 0, coastFraction = 0.5): DifferentialParams {
  return { type: 'clutch-lsd', preloadTorque, accelLocking: locking, coastLocking: locking * coastFraction };
}

export function twoWayLsd(locking: number, preloadTorque = 0): DifferentialParams {
  return { type: 'clutch-lsd', preloadTorque, accelLocking: locking, coastLocking: locking };
}

export function validateDifferential(d: DifferentialParams): void {
  if (d.type !== 'clutch-lsd') return;
  if (!(d.preloadTorque >= 0)) throw new Error('LSD ön yük torku ≥ 0 olmalı');
  for (const [k, v] of [['accelLocking', d.accelLocking], ['coastLocking', d.coastLocking]] as const) {
    if (!(v >= 0 && v < 1)) throw new Error(`LSD ${k} [0, 1) aralığında olmalı (${v})`);
  }
}

/**
 * Kilitleme kapasitesi, N·m.
 * @param inputTorque Diferansiyel taşıyıcısına giren tork (işaretli).
 * @param carrierSpeed Taşıyıcı hızı (işaretli). Güç akışı yönü: T·ω > 0 çekiş.
 */
export function lockingCapacity(d: DifferentialParams, inputTorque: number, carrierSpeed: number): number {
  switch (d.type) {
    case 'open':
      return 0;
    case 'welded':
      return Number.POSITIVE_INFINITY;
    case 'clutch-lsd': {
      // Taşıyıcı dururken yön, tork işaretinden belirlenir (kalkışta çekiş).
      const drive = carrierSpeed !== 0 ? inputTorque * carrierSpeed >= 0 : true;
      const k = drive ? d.accelLocking : d.coastLocking;
      return d.preloadTorque + k * Math.abs(inputTorque);
    }
  }
}
