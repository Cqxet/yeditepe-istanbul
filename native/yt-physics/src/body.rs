//! 6-DoF rigid body with a diagonal (principal-axis) inertia tensor.

use glam::{Mat3, Quat, Vec3};

/// Rigid body whose `pos` is the centre of gravity (CoG) in world space.
#[derive(Clone, Copy, Debug)]
pub struct RigidBody {
    pub mass: f32,
    pub inv_mass: f32,
    /// Principal moments of inertia in body-local axes (kg·m²).
    pub inertia: Vec3,
    pub inv_inertia: Vec3,
    pub pos: Vec3,
    pub rot: Quat,
    pub lin_vel: Vec3,
    /// Angular velocity in world space (rad/s).
    pub ang_vel: Vec3,
    force: Vec3,
    torque: Vec3,
    /// Linear damping per second (tiny, numerical only).
    pub lin_damping: f32,
    /// Angular damping per second (tiny, numerical only).
    pub ang_damping: f32,
}

impl RigidBody {
    /// Body of `mass` kg and principal inertia `inertia` (kg·m²) at `pos`.
    pub fn new(mass: f32, inertia: Vec3, pos: Vec3, rot: Quat) -> Self {
        let mass = mass.max(1e-3);
        let inertia = inertia.max(Vec3::splat(1e-3));
        Self {
            mass,
            inv_mass: 1.0 / mass,
            inertia,
            inv_inertia: Vec3::ONE / inertia,
            pos,
            rot: rot.normalize(),
            lin_vel: Vec3::ZERO,
            ang_vel: Vec3::ZERO,
            force: Vec3::ZERO,
            torque: Vec3::ZERO,
            lin_damping: 0.0,
            ang_damping: 0.05,
        }
    }

    /// Solid box inertia for a body of `mass` with full extents `size` (x, y, z).
    pub fn box_inertia(mass: f32, size: Vec3) -> Vec3 {
        let s2 = size * size;
        Vec3::new(s2.y + s2.z, s2.x + s2.z, s2.x + s2.y) * (mass / 12.0)
    }

    #[inline]
    pub fn forward(&self) -> Vec3 {
        self.rot * Vec3::Z
    }
    #[inline]
    pub fn up(&self) -> Vec3 {
        self.rot * Vec3::Y
    }
    /// Body `+X` axis, which points to the vehicle's left.
    #[inline]
    pub fn left(&self) -> Vec3 {
        self.rot * Vec3::X
    }

    #[inline]
    pub fn local_to_world(&self, p: Vec3) -> Vec3 {
        self.pos + self.rot * p
    }
    #[inline]
    pub fn world_to_local(&self, p: Vec3) -> Vec3 {
        self.rot.inverse() * (p - self.pos)
    }

    /// World-space inverse inertia tensor `R · I⁻¹ · Rᵀ`.
    pub fn inv_inertia_world(&self) -> Mat3 {
        let r = Mat3::from_quat(self.rot);
        r * Mat3::from_diagonal(self.inv_inertia) * r.transpose()
    }

    /// World-space velocity of a point rigidly attached to the body.
    #[inline]
    pub fn velocity_at(&self, world_point: Vec3) -> Vec3 {
        self.lin_vel + self.ang_vel.cross(world_point - self.pos)
    }

    /// Accumulate a force through the CoG.
    #[inline]
    pub fn apply_force(&mut self, f: Vec3) {
        if f.is_finite() {
            self.force += f;
        }
    }

    /// Accumulate a force acting at a world-space point (adds torque).
    #[inline]
    pub fn apply_force_at(&mut self, f: Vec3, world_point: Vec3) {
        if f.is_finite() && world_point.is_finite() {
            self.force += f;
            self.torque += (world_point - self.pos).cross(f);
        }
    }

    /// Accumulate a pure torque (world space).
    #[inline]
    pub fn apply_torque(&mut self, t: Vec3) {
        if t.is_finite() {
            self.torque += t;
        }
    }

    /// Instantaneous impulse at a world-space point.
    pub fn apply_impulse_at(&mut self, j: Vec3, world_point: Vec3) {
        if !j.is_finite() || !world_point.is_finite() {
            return;
        }
        self.lin_vel += j * self.inv_mass;
        self.ang_vel += self.inv_inertia_world() * (world_point - self.pos).cross(j);
    }

    /// Effective inverse mass along `n` for an impulse at `world_point`.
    pub fn inv_mass_along(&self, n: Vec3, world_point: Vec3) -> f32 {
        let r = world_point - self.pos;
        let rn = r.cross(n);
        self.inv_mass + n.dot((self.inv_inertia_world() * rn).cross(r))
    }

    /// Accumulated force since the last integration (for diagnostics/tests).
    #[inline]
    pub fn pending_force(&self) -> Vec3 {
        self.force
    }

    /// Semi-implicit Euler integration with gravity; clears accumulators.
    pub fn integrate(&mut self, dt: f32, gravity: Vec3) {
        if !(dt > 0.0) {
            self.force = Vec3::ZERO;
            self.torque = Vec3::ZERO;
            return;
        }
        self.lin_vel += (self.force * self.inv_mass + gravity) * dt;
        self.ang_vel += self.inv_inertia_world() * self.torque * dt;
        if self.lin_damping > 0.0 {
            self.lin_vel *= (1.0 - self.lin_damping * dt).max(0.0);
        }
        if self.ang_damping > 0.0 {
            self.ang_vel *= (1.0 - self.ang_damping * dt).max(0.0);
        }
        // Guard against blow-ups: never let NaN/Inf leak into the game.
        if !self.lin_vel.is_finite() {
            self.lin_vel = Vec3::ZERO;
        }
        if !self.ang_vel.is_finite() {
            self.ang_vel = Vec3::ZERO;
        }
        self.pos += self.lin_vel * dt;
        let w = self.ang_vel;
        let dq = Quat::from_xyzw(w.x, w.y, w.z, 0.0) * self.rot;
        let q = Quat::from_xyzw(
            self.rot.x + 0.5 * dt * dq.x,
            self.rot.y + 0.5 * dt * dq.y,
            self.rot.z + 0.5 * dt * dq.z,
            self.rot.w + 0.5 * dt * dq.w,
        );
        self.rot = if q.is_finite() && q.length_squared() > 1e-8 { q.normalize() } else { self.rot };
        self.force = Vec3::ZERO;
        self.torque = Vec3::ZERO;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn free_fall_matches_kinematics() {
        let mut b = RigidBody::new(1000.0, Vec3::splat(500.0), Vec3::new(0.0, 100.0, 0.0), Quat::IDENTITY);
        b.ang_damping = 0.0;
        let dt = 1.0 / 60.0;
        for _ in 0..60 {
            b.integrate(dt, Vec3::new(0.0, -9.81, 0.0));
        }
        // Semi-implicit Euler: y = 100 - g·t²/2 - g·t·dt/2 (within a few cm)
        assert!((b.pos.y - (100.0 - 4.905)).abs() < 0.1, "y={}", b.pos.y);
        assert!((b.lin_vel.y + 9.81).abs() < 1e-3);
    }

    #[test]
    fn off_centre_impulse_spins_body() {
        let mut b = RigidBody::new(100.0, Vec3::splat(10.0), Vec3::ZERO, Quat::IDENTITY);
        b.apply_impulse_at(Vec3::new(0.0, 0.0, 10.0), Vec3::new(1.0, 0.0, 0.0));
        assert!((b.lin_vel.z - 0.1).abs() < 1e-6);
        // r × j = (1,0,0) × (0,0,10) = (0,-10,0) → ω = -1 rad/s about Y
        assert!((b.ang_vel.y + 1.0).abs() < 1e-5);
    }

    #[test]
    fn rotation_stays_normalised() {
        let mut b = RigidBody::new(100.0, Vec3::new(10.0, 20.0, 30.0), Vec3::ZERO, Quat::IDENTITY);
        b.ang_vel = Vec3::new(3.0, 5.0, -2.0);
        for _ in 0..10_000 {
            b.integrate(1.0 / 60.0, Vec3::ZERO);
        }
        assert!((b.rot.length() - 1.0).abs() < 1e-4);
    }
}
