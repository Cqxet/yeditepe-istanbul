/**
 * Simülasyon dünyası: cisimler, yerçekimi, kuvvet üreticileri ve sabit adım.
 *
 * Bir fizik adımının sırası:
 *   1. Her cismin önceki durumu kaydedilir (render interpolasyonu + geri alma).
 *   2. Kuvvet ve moment biriktiricileri sıfırlanır.
 *   3. Yerçekimi uygulanır.
 *   4. Kuvvet üreticileri sırayla çağrılır (ileride: süspansiyon, lastik, aero…).
 *   5. Cisimler entegre edilir.
 *   6. Değişmezler denetlenir (NaN/Inf, quaternion normu).
 *
 * Değişmez ihlali politikası:
 *   'throw' — istisna yukarı iletilir (testlerin varsayılanı).
 *   'halt'  — bütün cisimler adımdan önceki son geçerli duruma döndürülür,
 *             simülasyon durdurulur ve hata `lastError` içinde saklanır.
 *             Oyun istemcisi bu modu kullanır; hata gizlenmez, gösterilir.
 */
import { STANDARD_GRAVITY } from '../constants.ts';
import { PhysicsInvariantError } from '../diagnostics/invariants.ts';
import { FixedStepClock } from '../integration/fixed-step-clock.ts';
import { Quat } from '../math/quat.ts';
import { Vec3 } from '../math/vec3.ts';
import { RIGID_BODY_STATE_SIZE, type RigidBody, type RotationIntegrator } from '../rigid-body/rigid-body.ts';

export type ForceGenerator = (world: World, dt: number) => void;
export type InvariantPolicy = 'throw' | 'halt';

export interface WorldOptions {
  /** Fizik frekansı, Hz. Varsayılan 240. */
  readonly frequency?: number;
  /** Dünya çerçevesinde yerçekimi ivmesi, m/s². Varsayılan (0, 0, −g₀). */
  readonly gravity?: Readonly<Vec3>;
  readonly rotationIntegrator?: RotationIntegrator;
  readonly invariantPolicy?: InvariantPolicy;
  readonly maxStepsPerFrame?: number;
}

export interface AdvanceResult {
  readonly steps: number;
  readonly alpha: number;
}

const tmpQ = new Quat();

export class World {
  readonly dt: number;
  readonly gravity: Vec3;
  readonly clock: FixedStepClock;
  readonly rotationIntegrator: RotationIntegrator;
  readonly invariantPolicy: InvariantPolicy;

  private readonly bodies: RigidBody[] = [];
  private readonly previous: Float64Array[] = [];
  private readonly forceGenerators: ForceGenerator[] = [];
  private readonly gravityForce = new Vec3();

  /** Simüle edilmiş toplam süre, s (adım sayısı × dt; birikim hatası yok). */
  get time(): number {
    return this.stepCount * this.dt;
  }
  stepCount = 0;
  halted = false;
  lastError: PhysicsInvariantError | null = null;

  constructor(options: WorldOptions = {}) {
    const frequency = options.frequency ?? 240;
    if (!(frequency > 0) || !Number.isFinite(frequency)) {
      throw new PhysicsInvariantError('out-of-range', 'frequency', frequency, 'kesin pozitif olmalı');
    }
    this.dt = 1 / frequency;
    this.gravity = options.gravity ? new Vec3().copy(options.gravity) : new Vec3(0, 0, -STANDARD_GRAVITY);
    this.rotationIntegrator = options.rotationIntegrator ?? 'midpoint';
    this.invariantPolicy = options.invariantPolicy ?? 'throw';
    this.clock = new FixedStepClock(this.dt, options.maxStepsPerFrame ?? 32);
  }

  addBody(body: RigidBody): RigidBody {
    this.bodies.push(body);
    const prev = new Float64Array(RIGID_BODY_STATE_SIZE);
    body.writeState(prev);
    this.previous.push(prev);
    return body;
  }

  getBodies(): readonly RigidBody[] {
    return this.bodies;
  }

  addForceGenerator(gen: ForceGenerator): void {
    this.forceGenerators.push(gen);
  }

  /** Tam olarak bir fizik adımı. Durdurulmuşsa hiçbir şey yapmaz ve false döner. */
  step(): boolean {
    if (this.halted) return false;
    const dt = this.dt;
    const bodies = this.bodies;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i]!;
      b.writeState(this.previous[i]!);
      b.clearForces();
      b.applyCentralForce(this.gravityForce.copy(this.gravity).scale(b.mass));
    }
    try {
      for (const gen of this.forceGenerators) gen(this, dt);
      for (const b of bodies) {
        b.integrate(dt, this.rotationIntegrator);
        b.validate();
      }
    } catch (err) {
      if (this.invariantPolicy === 'halt' && err instanceof PhysicsInvariantError) {
        for (let i = 0; i < bodies.length; i++) bodies[i]!.readState(this.previous[i]!);
        this.halted = true;
        this.lastError = err;
        return false;
      }
      throw err;
    }
    this.stepCount++;
    return true;
  }

  /** Gerçek kare süresi kadar ilerler; gereken sayıda sabit adım atar. */
  advance(frameTime: number): AdvanceResult {
    const steps = this.clock.advance(frameTime);
    let done = 0;
    for (let i = 0; i < steps; i++) {
      if (!this.step()) break;
      done++;
    }
    return { steps: done, alpha: this.clock.alpha };
  }

  /**
   * Render için interpolasyonlu poz: önceki adım ile şimdiki adım arasında
   * `alpha` oranında. Konum, cismin referans çerçevesi orijinidir (görsel
   * model bu çerçevede çizilir), kütle merkezi değil.
   */
  interpolatedReferencePose(body: RigidBody, alpha: number, outPos: Vec3, outQuat: Quat): void {
    const idx = this.bodies.indexOf(body);
    if (idx < 0) throw new Error(`World: "${body.name}" bu dünyada değil`);
    const p = this.previous[idx]!;
    tmpQ.set(p[3]!, p[4]!, p[5]!, p[6]!);
    outQuat.slerpQuats(tmpQ, body.orientation, alpha);
    // Önceki ve şimdiki kütle merkezi konumlarını lerp'le.
    outPos.set(
      p[0]! + (body.position.x - p[0]!) * alpha,
      p[1]! + (body.position.y - p[1]!) * alpha,
      p[2]! + (body.position.z - p[2]!) * alpha,
    );
    // Kütle merkezinden referans orijinine: x_ref = x_com + R(q)·(0 − c)
    const off = new Vec3().copy(body.centerOfMass).negate();
    outQuat.rotateVector(off, off);
    outPos.add(off);
  }
}
