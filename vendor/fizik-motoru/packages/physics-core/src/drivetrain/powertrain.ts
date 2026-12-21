/**
 * Motor + aktarma organı birleşimi: sürücü kontrollerinden tekerlek
 * hızlarına bir fizik adımı.
 *
 * Sıra: (1) motor, adım başındaki ω ile torkunu ve sürtünme kapasitesini
 * hesaplar ve ECU durumlarını ilerletir; (2) aktarma organı çözücüsü bütün
 * dönen ataletleri birlikte ilerletir. Motor torku adım içinde sabit kabul
 * edilir (dT/dω küçüktür; 240/480/960 Hz yakınsama testi bunu denetler).
 */
import type { AmbientConditions } from '../engine/air.ts';
import { Engine } from '../engine/engine.ts';
import type { EngineOutput, EngineParams } from '../engine/engine-model.ts';
import { Drivetrain, type DrivetrainParams } from './drivetrain.ts';

export interface DriverControls {
  readonly throttle: number;
  /** 0 bırakılmış (bağlı), 1 basılı (ayrık). */
  readonly clutch: number;
  /** −1 geri, 0 boş, 1..n ileri. */
  readonly gear: number;
  readonly ignition: boolean;
  readonly starter: boolean;
}

export class Powertrain {
  readonly engine: Engine;
  readonly drivetrain: Drivetrain;

  constructor(engine: EngineParams, drivetrain: Omit<DrivetrainParams, 'engineInertia'>) {
    this.engine = new Engine(engine);
    this.drivetrain = new Drivetrain({ ...drivetrain, engineInertia: engine.inertia });
  }

  step(dt: number, controls: DriverControls, wheelTorques: ArrayLike<number>, ambient: AmbientConditions): EngineOutput {
    const d = this.drivetrain;
    if (controls.gear !== d.gear) d.setGear(controls.gear);
    const out = this.engine.update(d.engineSpeed, controls, ambient, dt);
    d.step(dt, { engineDriveTorque: out.driveTorque, engineFrictionCapacity: out.frictionTorqueCapacity, clutchPedal: controls.clutch }, wheelTorques);
    return out;
  }
}
