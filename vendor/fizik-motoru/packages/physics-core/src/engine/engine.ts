/**
 * Motor: model + motor kontrol ünitesi (ECU) durumları.
 *
 * Motorun açısal hızı aktarma organı çözücüsünde tutulur (motor, debriyaj
 * üzerinden diğer ataletlere bağlıdır). Bu sınıf, verilen ω için bir adımlık
 * torku hesaplar ve ECU durumlarını ilerletir:
 *  - rölanti PI kontrolü (bypass hava oranı),
 *  - devir kesici (histerezisli yakıt kesme),
 *  - yavaşlamada yakıt kesme (overrun fuel cut),
 *  - minimum yanma hızı (altında motor stop eder),
 *  - marş motoru,
 *  - toplam yakıt tüketimi.
 *
 * Soğutma suyu / yağ sıcaklığı ve mekanik hasar ayrı modüldedir
 * (engine-thermal.ts, Aşama 9); hasarın etkisi `combustionScale` ve
 * `frictionScale` ile buraya gelir. Henüz yok: yağ basıncı, vuruntu ve
 * ateşleme avansı.
 */
import type { AmbientConditions } from './air.ts';
import {
  combustionTorqueFrom,
  createEngineOutput,
  frictionTorque,
  pumpingTorque,
  solveAirPath,
  targetLambda,
  throttlePlateArea,
  type AirPathResult,
  type EngineInputs,
  type EngineOutput,
  type EngineParams,
} from './engine-model.ts';

/** Bu konumun altındaki pedal "kapalı" sayılır (rölanti ve yakıt kesme mantığı). */
const CLOSED_THROTTLE = 0.01;

export class Engine {
  readonly params: EngineParams;
  readonly output: EngineOutput = createEngineOutput();

  /** Rölanti kontrolcüsünün integral terimi (bypass oranı). */
  idleIntegral = 0;
  /** Son uygulanan bypass oranı [0, 1]. */
  idleBypass = 0;
  limiterActive = false;
  overrunCutActive = false;
  /** Toplam tüketilen yakıt, kg. */
  fuelUsed = 0;
  /** Hasar etkisi (engine-thermal.ts): yanma torku ve sürtünme çarpanları. */
  combustionScale = 1;
  frictionScale = 1;

  private readonly air: AirPathResult = { manifoldPressure: 0, exhaustPressure: 0, airMassFlow: 0 };

  constructor(params: EngineParams) {
    validateEngineParams(params);
    this.params = params;
  }

  /**
   * Bir adım için torku hesaplar ve ECU durumlarını dt kadar ilerletir.
   * Dönen çıktı nesnesi her çağrıda yeniden kullanılır.
   */
  update(omega: number, inputs: EngineInputs, ambient: AmbientConditions, dt: number): EngineOutput {
    const p = this.params;
    const out = this.output;
    const throttle = Math.min(Math.max(inputs.throttle, 0), 1);
    const closed = throttle < CLOSED_THROTTLE;

    // --- Devir kesici (histerezis) ---
    if (omega > p.revLimit.speed) this.limiterActive = true;
    else if (this.limiterActive && omega < p.revLimit.speed - p.revLimit.hysteresis) this.limiterActive = false;

    // --- Yavaşlamada yakıt kesme ---
    if (closed && omega > p.overrunFuelCut.above) this.overrunCutActive = true;
    else if (this.overrunCutActive && (!closed || omega < p.overrunFuelCut.resumeBelow)) this.overrunCutActive = false;

    let fuelCut: EngineOutput['fuelCut'] = 'none';
    if (!inputs.ignition) fuelCut = 'ignition-off';
    else if (omega < p.minCombustionSpeed) fuelCut = 'below-min-speed';
    else if (this.limiterActive) fuelCut = 'rev-limiter';
    else if (this.overrunCutActive) fuelCut = 'overrun';
    const combustion = fuelCut === 'none';

    // --- Rölanti kontrolü (PI, anti-windup) ---
    // Yalnızca pedal kapalı ve motor yanarken çalışır; aksi halde son değer
    // korunur (pedal bırakıldığında ani düşüşü engelleyen "dashpot" etkisi).
    if (closed && combustion) {
      const err = p.idle.speed - omega;
      const unsat = p.idle.kp * err + this.idleIntegral;
      const sat = Math.min(Math.max(unsat, 0), 1);
      // Doygunlukta integral, doygunluğu derinleştiren yönde büyütülmez.
      if (sat === unsat || (unsat > 1 && err < 0) || (unsat < 0 && err > 0)) {
        this.idleIntegral = Math.min(Math.max(this.idleIntegral + p.idle.ki * err * dt, 0), 1);
      }
      this.idleBypass = sat;
    }

    // --- Hava yolu ve tork ---
    const area = throttlePlateArea(p, throttle) + p.throttle.idleBypassMaxArea * this.idleBypass;
    solveAirPath(p, omega, area, ambient, this.air);
    const lambda = targetLambda(p, throttle);
    const comb = combustion ? combustionTorqueFrom(p, this.air.airMassFlow, omega, lambda) : { torque: 0, fuel: 0 };
    const starter = inputs.starter && omega < p.starter.cutoutSpeed ? p.starter.torque : 0;

    out.combustionTorque = comb.torque * this.combustionScale;
    out.pumpingTorque = pumpingTorque(p, this.air);
    out.starterTorque = starter;
    out.driveTorque = out.combustionTorque + out.pumpingTorque + starter;
    out.frictionTorqueCapacity = frictionTorque(p, omega) * this.frictionScale;
    out.manifoldPressure = this.air.manifoldPressure;
    out.exhaustPressure = this.air.exhaustPressure;
    out.airMassFlow = this.air.airMassFlow;
    out.fuelMassFlow = comb.fuel;
    out.lambda = lambda;
    out.throttleArea = area;
    out.fuelCut = fuelCut;

    this.fuelUsed += comb.fuel * dt;
    return out;
  }
}

export function validateEngineParams(p: EngineParams): void {
  const positive: Array<[string, number]> = [
    ['displacement', p.displacement],
    ['cylinders', p.cylinders],
    ['stroke', p.stroke],
    ['inertia', p.inertia],
    ['combustionEfficiencyFactor', p.combustionEfficiencyFactor],
    ['throttle.maxArea', p.throttle.maxArea],
    ['throttle.dischargeCoefficient', p.throttle.dischargeCoefficient],
    ['throttle.leakageArea', p.throttle.leakageArea],
    ['fuel.lowerHeatingValue', p.fuel.lowerHeatingValue],
    ['fuel.stoichiometricAfr', p.fuel.stoichiometricAfr],
    ['mixture.partLoadLambda', p.mixture.partLoadLambda],
    ['mixture.fullLoadLambda', p.mixture.fullLoadLambda],
    ['idle.speed', p.idle.speed],
    ['revLimit.speed', p.revLimit.speed],
  ];
  for (const [k, v] of positive) {
    if (!(v > 0) || !Number.isFinite(v)) throw new Error(`EngineParams.${k} kesin pozitif ve sonlu olmalı (${v})`);
  }
  if (!(p.compressionRatio > 1)) throw new Error('EngineParams.compressionRatio > 1 olmalı');
  if (!(p.cycleGamma > 1 && p.cycleGamma < 1.67)) throw new Error('EngineParams.cycleGamma (1, 1.67) aralığında olmalı');
  const eta = p.combustionEfficiencyFactor * (1 - Math.pow(p.compressionRatio, 1 - p.cycleGamma));
  if (!(eta < 0.6)) throw new Error(`Endike verim ${eta.toFixed(3)} fiziksel olarak inandırıcı değil (> 0.6)`);
  if (p.throttle.dischargeCoefficient > 1) throw new Error('throttle.dischargeCoefficient ≤ 1 olmalı');
  if (!(p.overrunFuelCut.resumeBelow < p.overrunFuelCut.above)) throw new Error('overrunFuelCut.resumeBelow < above olmalı');
  if (!(p.idle.speed < p.revLimit.speed)) throw new Error('rölanti hızı devir sınırının altında olmalı');
  for (let i = 0; i < p.volumetricEfficiency.length; i++) {
    const v = p.volumetricEfficiency.ys[i]!;
    if (!(v > 0 && v < 1.5)) throw new Error(`hacimsel verim ${v} fiziksel aralıkta değil (0, 1.5)`);
  }
}
