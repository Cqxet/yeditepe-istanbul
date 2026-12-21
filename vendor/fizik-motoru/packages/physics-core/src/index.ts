/**
 * @ccs/physics-core — genel giriş noktası.
 *
 * Aşama 1 itibarıyla: matematik, rijit cisim, kütle özellikleri, sabit adım,
 * ADD entegratörleri ve simülasyon dünyası. Araç alt sistemleri (motor,
 * lastik, süspansiyon…) sonraki aşamalarda eklenecek.
 */
export * from './diagnostics/invariants.ts';
export * from './constants.ts';

export { Vec3 } from './math/vec3.ts';
export { Quat } from './math/quat.ts';
export { Mat3 } from './math/mat3.ts';
export { symmetricEigen, type SymmetricEigen } from './math/eigen.ts';

export {
  composeMassProperties,
  addParallelAxisTerm,
  pointMassInertia,
  solidBoxInertia,
  solidCylinderYInertia,
  thinRingYInertia,
  validateInertiaTensor,
  type MassElement,
  type MassProperties,
  type InertiaIssue,
} from './rigid-body/mass-properties.ts';
export { RigidBody, RIGID_BODY_STATE_SIZE, type RotationIntegrator } from './rigid-body/rigid-body.ts';

export { FixedStepClock } from './integration/fixed-step-clock.ts';
export {
  ExplicitEuler,
  RungeKutta4,
  SymplecticEuler,
  type Derivative,
  type Acceleration,
} from './integration/ode.ts';

export { Table1D } from './math/table1d.ts';
export { SymmetricInverter } from './math/dense.ts';

export * from './collision/ground.ts';
export * from './tires/surface.ts';
export * from './tires/magic-formula.ts';
export * from './tires/tire.ts';
export * from './tires/compounds.ts';

export * from './engine/air.ts';
export * from './engine/engine-model.ts';
export { Engine, validateEngineParams } from './engine/engine.ts';
export {
  calibrateVolumetricEfficiency,
  type TorqueCurvePoint,
  type CalibrationResult,
} from './engine/calibration.ts';

export * from './differential/differential.ts';
export { FrictionSolver, invertSymmetric, type FrictionElement, type SolverResult } from './drivetrain/friction-solver.ts';
export * from './drivetrain/drivetrain.ts';
export { Powertrain, type DriverControls } from './drivetrain/powertrain.ts';

export * from './suspension/suspension.ts';
export * from './suspension/steering.ts';
export * from './brakes/brakes.ts';
export * from './control/abs.ts';
export * from './control/tcs.ts';
export * from './control/esc.ts';
export * from './control/speed-limiter.ts';
export * from './engine/engine-thermal.ts';
export * from './aerodynamics/aero.ts';
export * from './tires/tire-thermal.ts';
export * from './vehicle/vehicle.ts';

export {
  World,
  type WorldOptions,
  type ForceGenerator,
  type InvariantPolicy,
  type AdvanceResult,
} from './simulation/world.ts';
export * from './softbody/node-beam.ts';
