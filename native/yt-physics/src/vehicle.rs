//! The full vehicle: rigid body + 4 raycast wheels + tyres + steering + brakes
//! + drivetrain, stepped at a fixed rate, plus [`VehicleSim`] which owns the
//! [`FixedStep`] clock and produces interpolated [`VehicleOutput`]s.

use crate::body::RigidBody;
use crate::brakes::{AbsState, BrakeParams};
use crate::drivetrain::{DrivetrainParams, DrivetrainState};
use crate::query::{SurfaceKind, SurfaceQuery, WallQuery};
use crate::steering::{SteeringParams, SteeringState, ackermann, lock_at_speed};
use crate::suspension::{SuspensionParams, anti_roll, cast_wheel, spring_force};
use crate::timestep::{FixedStep, Pose};
use crate::tire::{TireParams, combined_force, integrate_spin};
use crate::{AIR_DENSITY, GRAVITY};
use glam::{EulerRot, Quat, Vec2, Vec3};
use std::f32::consts::TAU;

/// Wheel indices.
pub const FL: usize = 0;
pub const FR: usize = 1;
pub const RL: usize = 2;
pub const RR: usize = 3;

/// `Ry(yaw) · Rx(-pitch) · Rz(roll)` — see crate docs for sign conventions.
#[inline]
pub fn euler_to_quat(yaw: f32, pitch: f32, roll: f32) -> Quat {
    Quat::from_euler(EulerRot::YXZ, yaw, -pitch, roll)
}

/// Inverse of [`euler_to_quat`]: `(yaw, pitch, roll)`.
#[inline]
pub fn quat_to_euler(q: Quat) -> (f32, f32, f32) {
    let (y, x, z) = q.to_euler(EulerRot::YXZ);
    (y, -x, z)
}

/// One corner of the car.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct WheelParams {
    /// Suspension hard point relative to the CoG, body-local (`+X` = left).
    pub local_pos: Vec3,
    pub radius: f32,
    /// Wheel + brake rotational inertia (kg·m²).
    pub inertia: f32,
    pub front: bool,
    pub left: bool,
    pub suspension: SuspensionParams,
}

/// Complete vehicle description (see [`crate::presets`] for ready-made sets).
#[derive(Clone, Debug, PartialEq)]
pub struct VehicleParams {
    pub name: String,
    pub mass: f32,
    /// Principal inertia (kg·m²) in body axes.
    pub inertia: Vec3,
    /// CoG height above the ground at static ride height (m).
    pub cog_height: f32,
    /// CoG longitudinal offset from the render-mesh origin (m, + = forward).
    pub cog_offset_z: f32,
    pub wheelbase: f32,
    pub track_front: f32,
    pub track_rear: f32,
    /// Static weight fraction on the front axle.
    pub front_weight: f32,
    /// Collision footprint half extents: (half width, half height, half length).
    pub half_extents: Vec3,
    /// FL, FR, RL, RR.
    pub wheels: [WheelParams; 4],
    pub tire: TireParams,
    pub steering: SteeringParams,
    pub brakes: BrakeParams,
    pub drivetrain: DrivetrainParams,
    /// Anti-roll bar rates (N/m of compression difference).
    pub anti_roll_front: f32,
    pub anti_roll_rear: f32,
    /// Drag coefficient × frontal area (m²).
    pub drag_area: f32,
    /// Height above the contact patch where tyre forces act (roll centre), m.
    pub roll_center_height: f32,
    /// Restoring-torque gain of the anti-rollover assist (0 = off).
    pub anti_rollover: f32,
    /// Sea level for buoyancy / `in_water` (world Y).
    pub water_level: f32,
    /// Design top speed (m/s) used to tune drag; informational.
    pub vmax: f32,
}

impl VehicleParams {
    /// Static load on each wheel on flat ground (N): `[FL, FR, RL, RR]`.
    pub fn static_loads(&self) -> [f32; 4] {
        let w = self.mass * GRAVITY;
        let f = w * self.front_weight * 0.5;
        let r = w * (1.0 - self.front_weight) * 0.5;
        [f, f, r, r]
    }
}

/// Driver controls for one step.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VehicleInput {
    /// 0..1
    pub throttle: f32,
    /// 0..1
    pub brake: f32,
    /// -1..1, `+1` = full left.
    pub steer: f32,
    pub handbrake: bool,
    /// Arcade behaviour: holding brake at standstill engages reverse, and in
    /// reverse the pedals swap (brake = go backwards, throttle = stop).
    pub auto_reverse: bool,
}

impl Default for VehicleInput {
    fn default() -> Self {
        Self { throttle: 0.0, brake: 0.0, steer: 0.0, handbrake: false, auto_reverse: true }
    }
}

impl VehicleInput {
    /// Map a single accelerator axis (`+1` = W, `-1` = S) like the arcade model.
    pub fn from_axes(accel: f32, steer: f32, handbrake: bool) -> Self {
        let a = if accel.is_finite() { accel.clamp(-1.0, 1.0) } else { 0.0 };
        Self { throttle: a.max(0.0), brake: (-a).max(0.0), steer, handbrake, auto_reverse: true }
    }
}

/// Per-wheel runtime state.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct WheelState {
    pub compression: f32,
    pub contact: bool,
    /// Normal load (N).
    pub load: f32,
    /// Spin rate (rad/s, + = rolling forward).
    pub omega: f32,
    /// Accumulated spin angle (rad, wrapped to `0..TAU`).
    pub angle: f32,
    /// Road-wheel steer angle (rad, + = left).
    pub steer: f32,
    pub slip_ratio: f32,
    pub slip_angle: f32,
    pub saturation: f32,
    pub locked: bool,
    pub abs: AbsState,
    pub surface: Option<SurfaceKind>,
    pub contact_point: Vec3,
}

impl Default for WheelState {
    fn default() -> Self {
        Self {
            compression: 0.0,
            contact: false,
            load: 0.0,
            omega: 0.0,
            angle: 0.0,
            steer: 0.0,
            slip_ratio: 0.0,
            slip_angle: 0.0,
            saturation: 0.0,
            locked: false,
            abs: AbsState::default(),
            surface: None,
            contact_point: Vec3::ZERO,
        }
    }
}

/// Per-wheel data exposed to rendering / audio.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct WheelOutput {
    /// Accumulated rolling angle (rad) — rotate the wheel mesh about its axle.
    pub spin_angle: f32,
    /// Spin rate (rad/s).
    pub spin_rate: f32,
    /// Road-wheel steer angle (rad, + = left).
    pub steer_angle: f32,
    /// Suspension compression (m).
    pub compression: f32,
    /// Compression normalised to the travel (0 = extended, 1 = bump stop).
    pub compression_01: f32,
    /// Wheel-centre offset from its static position along body up (m, + = up).
    pub travel_offset: f32,
    pub contact: bool,
    pub load: f32,
    pub slip_ratio: f32,
    pub slip_angle: f32,
    pub locked: bool,
    pub abs_active: bool,
    pub surface: Option<SurfaceKind>,
}

/// Everything the game needs after a step.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VehicleOutput {
    /// Render origin (mesh origin at ground level, between the axles).
    pub position: Vec3,
    /// Centre of gravity (world).
    pub cog: Vec3,
    pub rotation: Quat,
    pub yaw: f32,
    pub pitch: f32,
    pub roll: f32,
    pub wheels: [WheelOutput; 4],
    pub engine_rpm: f32,
    /// `-1` = R, `0` = N, `1..=6`.
    pub gear: i8,
    /// Signed forward speed (m/s).
    pub speed: f32,
    pub speed_kmh: f32,
    pub velocity: Vec3,
    pub angular_velocity: Vec3,
    /// Effective throttle after reverse mapping (for engine audio).
    pub throttle: f32,
    /// Brake lights on.
    pub braking: bool,
    /// Reverse lights on.
    pub reversing: bool,
    pub handbrake: bool,
    pub abs_active: bool,
    /// Tyre squeal intensity 0..1.
    pub slip_01: f32,
    /// Strongest wall/car impact this step 0..1 (22 m/s head-on ≈ 1).
    pub impact_01: f32,
    pub in_water: bool,
    /// Number of wheels touching the ground.
    pub wheels_on_ground: u8,
}

/// The simulated vehicle. Step it with [`Vehicle::step`] at a fixed `dt`.
#[derive(Clone, Debug)]
pub struct Vehicle {
    pub params: VehicleParams,
    pub body: RigidBody,
    pub wheels: [WheelState; 4],
    pub drive: DrivetrainState,
    pub steering: SteeringState,
    /// Automatic gearbox (default true).
    pub auto_shift: bool,
    prev_pose: Pose,
    curr_pose: Pose,
    eff_throttle: f32,
    eff_brake: f32,
    handbrake: bool,
    impact_01: f32,
    in_water: bool,
    upside_down_time: f32,
}

impl Vehicle {
    /// Place a vehicle whose render origin sits at `ground_pos` facing `yaw`.
    pub fn new(params: VehicleParams, ground_pos: Vec3, yaw: f32) -> Self {
        let rot = euler_to_quat(yaw, 0.0, 0.0);
        let cog = ground_pos + rot * Vec3::new(0.0, params.cog_height, params.cog_offset_z);
        let body = RigidBody::new(params.mass, params.inertia, cog, rot);
        let mut wheels = [WheelState::default(); 4];
        let loads = params.static_loads();
        for (i, w) in wheels.iter_mut().enumerate() {
            let sp = &params.wheels[i].suspension;
            w.compression = sp.static_compression(loads[i] / GRAVITY);
            w.load = loads[i];
        }
        let drive = DrivetrainState::new(params.drivetrain.idle_rpm);
        let pose = Pose { pos: ground_pos, rot };
        Self {
            params,
            body,
            wheels,
            drive,
            steering: SteeringState::default(),
            auto_shift: true,
            prev_pose: pose,
            curr_pose: pose,
            eff_throttle: 0.0,
            eff_brake: 0.0,
            handbrake: false,
            impact_01: 0.0,
            in_water: false,
            upside_down_time: 0.0,
        }
    }

    /// Teleport: zero velocities, upright at `ground_pos` facing `yaw`.
    pub fn reset(&mut self, ground_pos: Vec3, yaw: f32) {
        let auto = self.auto_shift;
        *self = Vehicle::new(self.params.clone(), ground_pos, yaw);
        self.auto_shift = auto;
    }

    /// Put the car back on its wheels at the current spot (after a rollover).
    pub fn reset_upright(&mut self) {
        let p = self.render_origin();
        let (yaw, _, _) = quat_to_euler(self.body.rot);
        self.reset(p + Vec3::Y * 0.3, yaw);
    }

    /// Set a straight-line cruising state (velocity, wheel spin, a sensible gear).
    pub fn set_forward_speed(&mut self, v: f32) {
        let f = self.body.forward();
        self.body.lin_vel = f * v;
        self.body.ang_vel = Vec3::ZERO;
        for (i, w) in self.wheels.iter_mut().enumerate() {
            w.omega = v / self.params.wheels[i].radius;
        }
        let dp = &self.params.drivetrain;
        let r = self.params.wheels[0].radius;
        let mut gear = 1;
        for g in 1..=6i8 {
            if dp.speed_at_rpm(g, dp.redline_rpm * 0.8, r) >= v.abs() {
                gear = g;
                break;
            }
            gear = g;
        }
        self.drive.gear = if v < -0.5 { -1 } else { gear };
        self.drive.shift_timer = 0.0;
    }

    /// Render origin = CoG moved down by `cog_height` and back by `cog_offset_z`.
    #[inline]
    pub fn render_origin(&self) -> Vec3 {
        self.body.local_to_world(Vec3::new(0.0, -self.params.cog_height, -self.params.cog_offset_z))
    }

    /// Signed forward speed (m/s).
    #[inline]
    pub fn forward_speed(&self) -> f32 {
        self.body.lin_vel.dot(self.body.forward())
    }

    /// Pose at the start / end of the last step (for interpolation).
    pub fn poses(&self) -> (Pose, Pose) {
        (self.prev_pose, self.curr_pose)
    }

    /// Advance the simulation by `dt` seconds (call at a fixed rate).
    pub fn step(&mut self, dt: f32, input: &VehicleInput, surface: &dyn SurfaceQuery, walls: &dyn WallQuery) {
        if !(dt > 0.0) || !dt.is_finite() {
            return;
        }
        self.prev_pose = self.curr_pose;
        self.impact_01 = 0.0;
        let Vehicle { params: p, body, wheels, drive, steering, auto_shift, .. } = self;
        let dp = &p.drivetrain;

        // ---- 1. Input mapping (arcade auto-reverse) ----
        let thr_in = sanitize01(input.throttle);
        let brk_in = sanitize01(input.brake);
        let v_fwd = body.lin_vel.dot(body.forward());
        if input.auto_reverse && !drive.is_shifting() {
            if drive.gear >= 1 && brk_in > 0.1 && thr_in < 0.05 && v_fwd < 0.6 {
                drive.request_gear(dp, -1);
            } else if drive.gear == -1 && thr_in > 0.1 && brk_in < 0.05 && v_fwd > -0.6 {
                drive.request_gear(dp, 1);
            }
        }
        let reverse_mapped = input.auto_reverse && drive.gear == -1;
        let (thr, brk) = if reverse_mapped { (brk_in, thr_in) } else { (thr_in, brk_in) };

        // ---- 2. Steering ----
        steering.update(&p.steering, if input.steer.is_finite() { input.steer } else { 0.0 }, dt);
        let delta = steering.position * lock_at_speed(&p.steering, v_fwd);
        let (sl, sr) = ackermann(delta, p.wheelbase, p.track_front, p.steering.ackermann);
        wheels[FL].steer = sl;
        wheels[FR].steer = sr;
        wheels[RL].steer = 0.0;
        wheels[RR].steer = 0.0;

        // ---- 3. Suspension ----
        let up = body.up();
        let mut hard = [Vec3::ZERO; 4];
        let mut rays = [crate::suspension::WheelRay::default(); 4];
        let mut fz = [0.0f32; 4];
        for i in 0..4 {
            let wp = &p.wheels[i];
            hard[i] = body.local_to_world(wp.local_pos);
            rays[i] = cast_wheel(surface, hard[i], up, &wp.suspension, wp.radius);
            let comp = if rays[i].contact { rays[i].compression } else { 0.0 };
            let comp_vel = if rays[i].contact { ((comp - wheels[i].compression) / dt).clamp(-6.0, 6.0) } else { 0.0 };
            fz[i] = if rays[i].contact { spring_force(&wp.suspension, comp, comp_vel) } else { 0.0 };
            wheels[i].compression = comp;
            wheels[i].contact = rays[i].contact;
            wheels[i].surface = rays[i].hit.filter(|_| rays[i].contact).map(|h| h.kind);
            wheels[i].contact_point = rays[i].point;
        }
        for (a, b, k) in [(FL, FR, p.anti_roll_front), (RL, RR, p.anti_roll_rear)] {
            let (fa, fb) = anti_roll(k, wheels[a].compression, wheels[b].compression, wheels[a].contact, wheels[b].contact);
            if wheels[a].contact {
                fz[a] = (fz[a] + fa).max(0.0);
            }
            if wheels[b].contact {
                fz[b] = (fz[b] + fb).max(0.0);
            }
        }
        for i in 0..4 {
            wheels[i].load = fz[i];
            if fz[i] > 0.0 {
                body.apply_force_at(up * fz[i], hard[i]);
            }
        }

        // ---- 4. Drivetrain ----
        let (fs, rs) = dp.layout.split();
        let driven_omega = {
            let f = 0.5 * (wheels[FL].omega + wheels[FR].omega);
            let r = 0.5 * (wheels[RL].omega + wheels[RR].omega);
            f * fs + r * rs
        };
        let axle_torque = drive.update(dp, driven_omega, thr, *auto_shift, dt);
        let (tfl, tfr) = dp.front_diff.split(axle_torque * fs, wheels[FL].omega, wheels[FR].omega);
        let (trl, trr) = dp.rear_diff.split(axle_torque * rs, wheels[RL].omega, wheels[RR].omega);
        let drive_t = [tfl, tfr, trl, trr];
        let ratio = dp.total_ratio(drive.gear);
        let engaged = drive.gear != 0 && !drive.is_shifting();

        // ---- 5. Brakes + tyres ----
        let fwd = body.forward();
        let left = body.left();
        let speed_abs = body.lin_vel.length();
        for i in 0..4 {
            let wp = &p.wheels[i];
            let w = &mut wheels[i];
            let mut brake_t = p.brakes.wheel_torque(brk, wp.front);
            let abs_f = w.abs.update(&p.brakes, w.slip_ratio, speed_abs, brk, dt);
            brake_t *= abs_f;
            if input.handbrake && !wp.front {
                brake_t += p.brakes.handbrake_torque;
            }
            let axle_share = if wp.front { fs } else { rs };
            let inertia = wp.inertia + if engaged && axle_share > 0.0 { (dp.engine_inertia * ratio * ratio * axle_share * 0.5).min(30.0) } else { 0.0 };
            let (s, c) = w.steer.sin_cos();
            let wheel_fwd = fwd * c + left * s;

            if rays[i].contact && fz[i] > 0.0 {
                let hit = rays[i].hit.expect("contact implies hit");
                let n = rays[i].normal.normalize_or(Vec3::Y);
                let f_dir = (wheel_fwd - n * wheel_fwd.dot(n)).normalize_or(wheel_fwd);
                let side = n.cross(f_dir);
                let v = body.velocity_at(rays[i].point);
                let v_long = v.dot(f_dir);
                let v_lat = v.dot(side);
                let mu = hit.mu();
                let roll_t = hit.kind.rolling_resistance() * fz[i] * wp.radius * (v_long.abs() / 0.5).min(1.0);
                let (omega, locked) = integrate_spin(&p.tire, w.omega, v_long, wp.radius, fz[i], mu, drive_t[i], brake_t, roll_t, inertia, dt);
                w.omega = omega;
                w.locked = locked && v_long.abs() > 0.5;
                let hold = (brake_t > 1.0 && thr < 0.05) || locked;
                let tf = combined_force(&p.tire, fz[i], mu, v_long, v_lat, omega, wp.radius, fz[i] / GRAVITY, dt, hold);
                w.slip_ratio = tf.slip_ratio;
                w.slip_angle = tf.slip_angle;
                w.saturation = tf.saturation;
                let force = f_dir * tf.fx + side * tf.fy;
                body.apply_force_at(force, rays[i].point + n * p.roll_center_height);
            } else {
                let (omega, locked) = integrate_spin(&p.tire, w.omega, 0.0, wp.radius, 0.0, 0.0, drive_t[i], brake_t, 0.0, inertia, dt);
                w.omega = omega;
                w.locked = locked;
                w.slip_ratio = 0.0;
                w.slip_angle = 0.0;
                w.saturation = 0.0;
            }
            w.angle = (w.angle + w.omega * dt).rem_euclid(TAU);
        }

        // ---- 6. Aero, water ----
        let v = body.lin_vel;
        body.apply_force(-v * v.length() * 0.5 * AIR_DENSITY * p.drag_area);
        let depth = p.water_level + 0.3 - body.pos.y;
        let water_below = wheels.iter().any(|w| w.surface == Some(SurfaceKind::Water))
            || surface.sample(body.pos.x, body.pos.z, body.pos.y).is_some_and(|h| h.kind == SurfaceKind::Water || h.height < p.water_level - 0.15);
        let in_water = depth > 0.0 && water_below;
        if in_water {
            let sub = (depth / 1.2).clamp(0.0, 1.0);
            body.apply_force(Vec3::Y * p.mass * GRAVITY * 0.85 * sub);
            body.apply_force(-v * p.mass * 1.2 * sub);
            body.apply_torque(-body.ang_vel * p.mass * 1.5 * sub);
        }

        // ---- 7. Anti-rollover assist ----
        let tilt = body.up().y.clamp(-1.0, 1.0).acos();
        if p.anti_rollover > 0.0 && tilt > 0.45 {
            let axis = body.up().cross(Vec3::Y).normalize_or_zero();
            let k = p.anti_rollover * p.mass * (tilt - 0.45);
            let w_axis = body.ang_vel.dot(axis);
            body.apply_torque(axis * (k * 9.0 - w_axis * p.anti_rollover * p.mass * 1.2));
        }

        // ---- 8. Integrate ----
        body.integrate(dt, Vec3::new(0.0, -GRAVITY, 0.0));

        // ---- 9. Chassis floor contact (never fall through the road) ----
        if let Some(h) = surface.sample(body.pos.x, body.pos.z, body.pos.y + 0.5) {
            if h.kind != SurfaceKind::Water {
                let min_y = h.height + 0.18;
                if body.pos.y < min_y {
                    body.pos.y = min_y;
                    if body.lin_vel.y < 0.0 {
                        body.lin_vel.y *= -0.1;
                    }
                }
            }
        }

        // ---- 10. Walls ----
        let fwd = body.forward();
        let yaw = fwd.x.atan2(fwd.z);
        let center = body.pos - fwd * p.cog_offset_z;
        let (hw, hl) = (p.half_extents.x, p.half_extents.z);
        if let Some(c) = walls.resolve_obb(center, yaw, hw, hl) {
            let n = Vec3::new(c.normal.x, 0.0, c.normal.z).normalize_or_zero();
            if c.push.is_finite() && n != Vec3::ZERO {
                body.pos += Vec3::new(c.push.x, 0.0, c.push.z);
                let f2 = Vec2::new(fwd.x, fwd.z).normalize_or(Vec2::Y);
                let l2 = Vec2::new(f2.y, -f2.x);
                let n2 = Vec2::new(n.x, n.z);
                let reach = hw * l2.dot(n2).abs() + hl * f2.dot(n2).abs();
                let point = body.pos - fwd * p.cog_offset_z - n * reach;
                let vp = body.velocity_at(point);
                let vn = vp.dot(n);
                if vn < 0.0 {
                    let k = body.inv_mass_along(n, point);
                    let j = -(1.0 + 0.15) * vn / k.max(1e-9);
                    body.apply_impulse_at(n * j, point);
                    let vp = body.velocity_at(point);
                    let mut t = vp - n * vp.dot(n);
                    t.y = 0.0;
                    let tl = t.length();
                    if tl > 1e-4 {
                        let t = t / tl;
                        let kt = body.inv_mass_along(t, point);
                        let jt = (tl / kt.max(1e-9)).min(0.3 * j);
                        body.apply_impulse_at(-t * jt, point);
                    }
                    self.impact_01 = (-vn / 22.0).clamp(0.0, 1.0);
                }
            }
        }

        // ---- 11. Bookkeeping ----
        self.eff_throttle = thr;
        self.eff_brake = brk;
        self.handbrake = input.handbrake;
        self.in_water = in_water;
        if self.body.up().y < 0.2 {
            self.upside_down_time += dt;
        } else {
            self.upside_down_time = 0.0;
        }
        self.curr_pose = Pose { pos: self.render_origin(), rot: self.body.rot };
    }

    /// Seconds the car has been on its side / roof (game may call
    /// [`Vehicle::reset_upright`] after ~3 s).
    pub fn upside_down_time(&self) -> f32 {
        self.upside_down_time
    }

    /// Report an external impact (e.g. from [`crate::contact`]) for audio/HUD.
    pub fn report_impact(&mut self, closing_speed: f32) {
        self.impact_01 = self.impact_01.max((closing_speed / 22.0).clamp(0.0, 1.0));
    }

    /// Current (non-interpolated) output.
    pub fn output(&self) -> VehicleOutput {
        let rot = self.body.rot;
        let (yaw, pitch, roll) = quat_to_euler(rot);
        let speed = self.forward_speed();
        let mut wheels = [WheelOutput::default(); 4];
        let mut slip: f32 = 0.0;
        let mut abs_active = false;
        let mut on_ground = 0u8;
        let loads = self.params.static_loads();
        for i in 0..4 {
            let w = &self.wheels[i];
            let wp = &self.params.wheels[i];
            let stat = wp.suspension.static_compression(loads[i] / GRAVITY);
            let comp_for_travel = if w.contact { w.compression } else { 0.0 };
            wheels[i] = WheelOutput {
                spin_angle: w.angle,
                spin_rate: w.omega,
                steer_angle: w.steer,
                compression: w.compression,
                compression_01: (w.compression / wp.suspension.max_travel.max(1e-3)).clamp(0.0, 1.0),
                travel_offset: comp_for_travel - stat,
                contact: w.contact,
                load: w.load,
                slip_ratio: w.slip_ratio,
                slip_angle: w.slip_angle,
                locked: w.locked,
                abs_active: w.abs.active,
                surface: w.surface,
            };
            abs_active |= w.abs.active;
            if w.contact {
                on_ground += 1;
                if self.body.lin_vel.length() > 2.0 && w.surface != Some(SurfaceKind::Water) {
                    let s = if w.locked { 1.0 } else { ((w.saturation - 0.9) / 1.1).clamp(0.0, 1.0) };
                    slip = slip.max(s);
                }
            }
        }
        VehicleOutput {
            position: self.render_origin(),
            cog: self.body.pos,
            rotation: rot,
            yaw,
            pitch,
            roll,
            wheels,
            engine_rpm: self.drive.rpm,
            gear: self.drive.gear,
            speed,
            speed_kmh: speed.abs() * 3.6,
            velocity: self.body.lin_vel,
            angular_velocity: self.body.ang_vel,
            throttle: self.eff_throttle,
            braking: self.eff_brake > 0.05,
            reversing: self.drive.gear == -1,
            handbrake: self.handbrake,
            abs_active,
            slip_01: slip,
            impact_01: self.impact_01,
            in_water: self.in_water,
            wheels_on_ground: on_ground,
        }
    }

    /// Output with position/rotation interpolated between the last two steps.
    pub fn output_interpolated(&self, alpha: f32) -> VehicleOutput {
        let mut o = self.output();
        let pose = self.prev_pose.lerp(&self.curr_pose, alpha);
        let (yaw, pitch, roll) = quat_to_euler(pose.rot);
        o.position = pose.pos;
        o.rotation = pose.rot;
        o.yaw = yaw;
        o.pitch = pitch;
        o.roll = roll;
        o
    }
}

#[inline]
fn sanitize01(x: f32) -> f32 {
    if x.is_finite() { x.clamp(0.0, 1.0) } else { 0.0 }
}

/// Fixed-step driver: owns the clock, runs as many 60 Hz steps as the frame
/// needs and returns an interpolated output for rendering.
#[derive(Clone, Debug)]
pub struct VehicleSim {
    pub vehicle: Vehicle,
    pub clock: FixedStep,
}

impl VehicleSim {
    pub fn new(params: VehicleParams, ground_pos: Vec3, yaw: f32) -> Self {
        Self { vehicle: Vehicle::new(params, ground_pos, yaw), clock: FixedStep::new(60.0) }
    }

    /// Advance by one rendered frame; returns the interpolated state.
    pub fn update(&mut self, frame_dt: f32, input: &VehicleInput, surface: &dyn SurfaceQuery, walls: &dyn WallQuery) -> VehicleOutput {
        let n = self.clock.advance(frame_dt);
        let dt = self.clock.dt();
        for _ in 0..n {
            self.vehicle.step(dt, input, surface, walls);
        }
        self.vehicle.output_interpolated(self.clock.alpha())
    }

    /// Teleport and clear the accumulator.
    pub fn teleport(&mut self, ground_pos: Vec3, yaw: f32) {
        self.vehicle.reset(ground_pos, yaw);
        self.clock.reset();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn euler_roundtrip_and_signs() {
        for &(y, p, r) in &[(0.3f32, 0.1f32, -0.2f32), (-2.0, -0.3, 0.4), (3.0, 0.0, 0.0)] {
            let q = euler_to_quat(y, p, r);
            let (y2, p2, r2) = quat_to_euler(q);
            assert!((y - y2).abs() < 1e-4 && (p - p2).abs() < 1e-4 && (r - r2).abs() < 1e-4);
        }
        let f = euler_to_quat(0.7, 0.0, 0.0) * Vec3::Z;
        assert!((f.x - 0.7f32.sin()).abs() < 1e-5 && (f.z - 0.7f32.cos()).abs() < 1e-5, "heading convention");
        assert!((euler_to_quat(0.0, 0.2, 0.0) * Vec3::Z).y > 0.0, "pitch > 0 = nose up");
        assert!((euler_to_quat(0.0, 0.0, 0.2) * Vec3::X).y > 0.0, "roll > 0 = left side up");
    }
}
