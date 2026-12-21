/**
 * Motor ısıl modeli ve mekanik hasar (Aşama 9).
 *
 * İki toplu düğüm: soğutma suyu + blok (T_s) ve yağ (T_y).
 *
 *   Yakıt gücü        P_yakıt = ṁ_yakıt·H_u
 *   Endike güç        P_i     = T_yanma·ω
 *   Mekanik sürtünme  P_s     = T_sürtünme·ω
 *   Silindir duvarına giden ısı  Q_d = f_d·max(0, P_yakıt − P_i)   (geri kalanı egzozla gider)
 *   Sürtünme ısısı yağa f_y payıyla, kalanı bloğa.
 *
 *   C_s dT_s/dt = Q_d + (1 − f_y)·P_s + G_ys·(T_y − T_s) − Q_radyatör − h_m·(T_s − T_hava)
 *   C_y dT_y/dt = f_y·P_s − G_ys·(T_y − T_s) − G_karter(v)·(T_y − T_hava)
 *
 *   Q_radyatör = a·min(ε·ṁ_hava·c_p,hava, ṁ_su·c_su)·(T_s − T_hava)
 *     a      termostat açıklığı: T_açılma'da 0, T_tam'da 1 (doğrusal)
 *     ṁ_hava = ρ·A_rad·(k_rüzgâr·v + v_fan·[fan açık])
 *     ṁ_su   = k_pompa·ω   (pompa krankla döner)
 *   Fan T_fan,açık'ta açılır, T_fan,kapalı'da kapanır (histerezis).
 *
 * Hasar d ∈ [0, 1] yalnızca artar:
 *   aşırı devir  ω > ω_mek:   ḋ = k_devir·((ω − ω_mek)/ω_mek)²
 *   aşırı ısınma T_s > T_kayn: ḋ = k_ısı·(T_s − T_kayn)/10 K
 *   yağ          T_y > T_yağ:  ḋ = k_yağ·(T_y − T_yağ)/10 K
 * Etkisi: yanma torku (1 − 0.5·d) ile (kompresyon kaybı), sürtünme
 * (1 + 3·d) ile ölçeklenir; d = 1'de motor kilitlenir (yanma yok,
 * sürtünme 20 kat). Devir kesici yakıtı keser ama vites küçültmede
 * tekerlekten zorlanan devri engelleyemez; aşırı devir hasarı bu yüzden
 * gerçek araçtaki gibi "yanlış vites" ile oluşur.
 *
 * BÜTÜN KATSAYILAR TAHMİNİDİR; motor ısıl verisi yayımlanmıyor. Model,
 * soğuk motorda artan sürtünmeyi ve ısıya bağlı güç düşüşünü (vuruntu,
 * ateşleme geri çekme) içermez.
 */

export interface EngineThermalParams {
  /** Soğutma suyu + blok ve yağ ısıl kapasiteleri, J/K. */
  readonly coolantHeatCapacity: number;
  readonly oilHeatCapacity: number;
  /** Yakıt enerjisinin işe dönmeyen kısmından silindir duvarına (suya) giden pay. */
  readonly wallHeatFraction: number;
  /** Mekanik sürtünme ısısının yağa giden payı. */
  readonly frictionToOilFraction: number;
  /** Yağ ile su arası ısı iletkenliği (eşanjör + blok), W/K. */
  readonly oilCoolantConductance: number;
  /** Karterden havaya: G = g0 + g1·v, W/K. */
  readonly sumpConductance: { readonly g0: number; readonly g1: number };
  /** Motor dış yüzeyinden havaya, W/K. */
  readonly engineSurfaceConductance: number;
  readonly radiator: {
    /** Ön alan, m². */
    readonly area: number;
    /** Araç hızının radyatörden geçen hava hızına oranı. */
    readonly ramFactor: number;
    /** Fan açıkken eşdeğer hava hızı, m/s. */
    readonly fanAirSpeed: number;
    readonly effectiveness: number;
    /** Pompa debisinin ısıl kapasite akısı: ṁ_su·c_su = k·ω, W/(K·rad/s). */
    readonly pumpCapacityPerRadS: number;
  };
  readonly thermostat: { readonly openStart: number; readonly openFull: number };
  readonly fan: { readonly on: number; readonly off: number };
  readonly damage: {
    /** Mekanik devir sınırı (supap yüzmesi başlangıcı), rad/s. */
    readonly overrevSpeed: number;
    readonly overrevRate: number;
    /** Soğutma suyunun basınç altında kaynama sıcaklığı, K. */
    readonly coolantBoil: number;
    readonly overheatRate: number;
    readonly oilLimit: number;
    readonly oilRate: number;
  };
}

export function validateEngineThermal(p: EngineThermalParams): void {
  const pos = (k: string, v: number) => { if (!(v > 0) || !Number.isFinite(v)) throw new Error(`Motor ısıl: ${k} > 0 olmalı (${v})`); };
  const nonneg = (k: string, v: number) => { if (!(v >= 0) || !Number.isFinite(v)) throw new Error(`Motor ısıl: ${k} ≥ 0 olmalı (${v})`); };
  pos('coolantHeatCapacity', p.coolantHeatCapacity); pos('oilHeatCapacity', p.oilHeatCapacity);
  for (const [k, v] of [['wallHeatFraction', p.wallHeatFraction], ['frictionToOilFraction', p.frictionToOilFraction], ['radiator.effectiveness', p.radiator.effectiveness]] as const) {
    if (!(v >= 0 && v <= 1)) throw new Error(`Motor ısıl: ${k} [0, 1] olmalı`);
  }
  nonneg('oilCoolantConductance', p.oilCoolantConductance); nonneg('sumpConductance.g0', p.sumpConductance.g0); nonneg('sumpConductance.g1', p.sumpConductance.g1);
  nonneg('engineSurfaceConductance', p.engineSurfaceConductance);
  pos('radiator.area', p.radiator.area); nonneg('radiator.ramFactor', p.radiator.ramFactor); nonneg('radiator.fanAirSpeed', p.radiator.fanAirSpeed); pos('radiator.pumpCapacityPerRadS', p.radiator.pumpCapacityPerRadS);
  if (!(p.thermostat.openFull > p.thermostat.openStart)) throw new Error('Motor ısıl: termostat openFull > openStart olmalı');
  if (!(p.fan.on > p.fan.off)) throw new Error('Motor ısıl: fan on > off olmalı');
  pos('damage.overrevSpeed', p.damage.overrevSpeed); nonneg('damage.overrevRate', p.damage.overrevRate);
  pos('damage.coolantBoil', p.damage.coolantBoil); nonneg('damage.overheatRate', p.damage.overheatRate);
  pos('damage.oilLimit', p.damage.oilLimit); nonneg('damage.oilRate', p.damage.oilRate);
}

/** Motor modelinden ısıl modele bir adımda geçen büyüklükler. */
export interface EngineHeatInputs {
  readonly omega: number;
  readonly fuelMassFlow: number;
  readonly lowerHeatingValue: number;
  readonly combustionTorque: number;
  readonly frictionTorque: number;
  /** Araç hızı (radyatör ve karter hava akışı), m/s. */
  readonly vehicleSpeed: number;
  readonly airTemperature: number;
  readonly airDensity: number;
}

const CP_AIR = 1005;
export const SEIZED_FRICTION_SCALE = 20;

export class EngineThermal {
  readonly params: EngineThermalParams;
  coolantTemperature: number;
  oilTemperature: number;
  /** Hasar 0 (sağlam) … 1 (kilitli). */
  damage = 0;
  fanOn = false;
  /** Son adımın ısı akıları, W (tanılama ve enerji dengesi testi). */
  readonly heat = { wall: 0, friction: 0, radiator: 0, surface: 0, sump: 0, oilToCoolant: 0, thermostat: 0 };

  constructor(params: EngineThermalParams, initialTemperature: number) {
    validateEngineThermal(params);
    this.params = params;
    this.coolantTemperature = initialTemperature;
    this.oilTemperature = initialTemperature;
  }

  get seized(): boolean {
    return this.damage >= 1;
  }

  /** Hasarın yanma torkuna çarpanı. */
  get combustionScale(): number {
    return this.seized ? 0 : 1 - 0.5 * this.damage;
  }

  /** Hasarın sürtünme torkuna çarpanı. */
  get frictionScale(): number {
    return this.seized ? SEIZED_FRICTION_SCALE : 1 + 3 * this.damage;
  }

  thermostatOpening(T = this.coolantTemperature): number {
    const t = this.params.thermostat;
    return Math.min(1, Math.max(0, (T - t.openStart) / (t.openFull - t.openStart)));
  }

  step(inp: EngineHeatInputs, dt: number): void {
    const p = this.params;
    const w = Math.max(0, inp.omega);
    const Pfuel = Math.max(0, inp.fuelMassFlow) * inp.lowerHeatingValue;
    const Pi = Math.max(0, inp.combustionTorque) * w;
    const Pf = Math.max(0, inp.frictionTorque) * w;
    const Ts = this.coolantTemperature, To = this.oilTemperature, Ta = inp.airTemperature;
    const v = Math.max(0, inp.vehicleSpeed);

    if (Ts >= p.fan.on) this.fanOn = true;
    else if (Ts <= p.fan.off) this.fanOn = false;
    const r = p.radiator;
    const airFlow = inp.airDensity * r.area * (r.ramFactor * v + (this.fanOn ? r.fanAirSpeed : 0));
    const Cmin = Math.min(r.effectiveness * airFlow * CP_AIR, r.pumpCapacityPerRadS * w);
    const a = this.thermostatOpening(Ts);

    const h = this.heat;
    h.wall = p.wallHeatFraction * Math.max(0, Pfuel - Pi);
    h.friction = Pf;
    h.thermostat = a;
    h.radiator = a * Cmin * (Ts - Ta);
    h.surface = p.engineSurfaceConductance * (Ts - Ta);
    h.oilToCoolant = p.oilCoolantConductance * (To - Ts);
    h.sump = (p.sumpConductance.g0 + p.sumpConductance.g1 * v) * (To - Ta);

    const dTs = (h.wall + (1 - p.frictionToOilFraction) * Pf + h.oilToCoolant - h.radiator - h.surface) / p.coolantHeatCapacity;
    const dTo = (p.frictionToOilFraction * Pf - h.oilToCoolant - h.sump) / p.oilHeatCapacity;
    this.coolantTemperature = Ts + dt * dTs;
    this.oilTemperature = To + dt * dTo;

    // Hasar
    const d = p.damage;
    let rate = 0;
    if (w > d.overrevSpeed) rate += d.overrevRate * ((w - d.overrevSpeed) / d.overrevSpeed) ** 2;
    if (Ts > d.coolantBoil) rate += d.overheatRate * (Ts - d.coolantBoil) / 10;
    if (To > d.oilLimit) rate += d.oilRate * (To - d.oilLimit) / 10;
    this.damage = Math.min(1, this.damage + rate * dt);
  }
}
