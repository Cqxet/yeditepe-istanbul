//! Vehicle ↔ vehicle contacts: 2D OBB SAT in the XZ plane (with a vertical
//! overlap check) resolved with restitution + Coulomb friction impulses.

use crate::body::RigidBody;
use glam::{Vec2, Vec3};

/// Contact resolution result.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ContactInfo {
    /// Unit normal from B towards A (XZ, `y = 0`).
    pub normal: Vec3,
    /// Penetration depth before correction (m).
    pub depth: f32,
    /// Contact point (world).
    pub point: Vec3,
    /// Normal impulse magnitude applied (N·s).
    pub impulse: f32,
    /// Closing speed along the normal before the impulse (m/s, ≥ 0).
    pub closing_speed: f32,
}

/// Material parameters for car crashes.
pub const RESTITUTION: f32 = 0.18;
pub const FRICTION: f32 = 0.35;

#[derive(Clone, Copy, Debug)]
struct Obb2 {
    c: Vec2,
    ax: [Vec2; 2],
    h: [f32; 2],
}

impl Obb2 {
    /// `half` = (half width (local X), half height, half length (local Z)).
    fn new(center: Vec3, yaw: f32, half: Vec3) -> Self {
        let (s, c) = yaw.sin_cos();
        // Local +Z (forward) = (sin, cos); local +X (left) = (cos, -sin).
        Self { c: Vec2::new(center.x, center.z), ax: [Vec2::new(c, -s), Vec2::new(s, c)], h: [half.x, half.z] }
    }

    fn radius_on(&self, n: Vec2) -> f32 {
        self.h[0] * self.ax[0].dot(n).abs() + self.h[1] * self.ax[1].dot(n).abs()
    }

    /// Support point in direction `n`.
    fn support(&self, n: Vec2) -> Vec2 {
        // Faces (|dot| ≈ 0) resolve to the face centre instead of a corner.
        let sgn = |d: f32| if d.abs() < 1e-3 { 0.0 } else { d.signum() };
        self.c + self.ax[0] * self.h[0] * sgn(self.ax[0].dot(n)) + self.ax[1] * self.h[1] * sgn(self.ax[1].dot(n))
    }
}

/// SAT test; returns `(normal B→A, depth)`.
fn sat(a: &Obb2, b: &Obb2) -> Option<(Vec2, f32)> {
    let d = a.c - b.c;
    let mut best: Option<(Vec2, f32)> = None;
    for axis in [a.ax[0], a.ax[1], b.ax[0], b.ax[1]] {
        let overlap = a.radius_on(axis) + b.radius_on(axis) - d.dot(axis).abs();
        if overlap <= 0.0 {
            return None;
        }
        if best.is_none_or(|(_, o)| overlap < o) {
            let n = if d.dot(axis) >= 0.0 { axis } else { -axis };
            best = Some((n, overlap));
        }
    }
    best
}

fn yaw_of(b: &RigidBody) -> f32 {
    let f = b.forward();
    f.x.atan2(f.z)
}

fn contact_point(a: &Obb2, b: &Obb2, n: Vec2, y: f32) -> Vec3 {
    // Midpoint of the two deepest support points.
    let pa = a.support(-n);
    let pb = b.support(n);
    let m = (pa + pb) * 0.5;
    Vec3::new(m.x, y, m.y)
}

/// Collide two dynamic bodies with footprint half-extents `ha`/`hb`
/// (half width, half height, half length). Applies position correction and
/// impulses; returns the contact if there was one.
pub fn collide_bodies(a: &mut RigidBody, ha: Vec3, b: &mut RigidBody, hb: Vec3) -> Option<ContactInfo> {
    if (a.pos.y - b.pos.y).abs() > ha.y + hb.y {
        return None;
    }
    let oa = Obb2::new(a.pos, yaw_of(a), ha);
    let ob = Obb2::new(b.pos, yaw_of(b), hb);
    let (n2, depth) = sat(&oa, &ob)?;
    let n = Vec3::new(n2.x, 0.0, n2.y);
    let point = contact_point(&oa, &ob, n2, 0.5 * (a.pos.y + b.pos.y));

    // Positional correction split by inverse mass (80 %, small slop).
    let total_inv = a.inv_mass + b.inv_mass;
    let corr = (depth - 0.01).max(0.0) * 0.8 / total_inv.max(1e-9);
    a.pos += n * corr * a.inv_mass;
    b.pos -= n * corr * b.inv_mass;

    let rel = a.velocity_at(point) - b.velocity_at(point);
    let vn = rel.dot(n);
    let mut impulse = 0.0;
    if vn < 0.0 {
        let k = a.inv_mass_along(n, point) + b.inv_mass_along(n, point);
        impulse = -(1.0 + RESTITUTION) * vn / k.max(1e-9);
        a.apply_impulse_at(n * impulse, point);
        b.apply_impulse_at(-n * impulse, point);
        // Friction.
        let rel = a.velocity_at(point) - b.velocity_at(point);
        let mut t = rel - n * rel.dot(n);
        t.y = 0.0;
        let tl = t.length();
        if tl > 1e-4 {
            let t = t / tl;
            let kt = a.inv_mass_along(t, point) + b.inv_mass_along(t, point);
            let jt = (tl / kt.max(1e-9)).min(FRICTION * impulse);
            a.apply_impulse_at(-t * jt, point);
            b.apply_impulse_at(t * jt, point);
        }
    }
    Some(ContactInfo { normal: n, depth, point, impulse, closing_speed: (-vn).max(0.0) })
}

/// Collide a dynamic body with a kinematic one (AI traffic car on rails):
/// infinite mass, given position, yaw, half extents and velocity.
pub fn collide_kinematic(a: &mut RigidBody, ha: Vec3, b_pos: Vec3, b_yaw: f32, hb: Vec3, b_vel: Vec3) -> Option<ContactInfo> {
    if (a.pos.y - b_pos.y).abs() > ha.y + hb.y {
        return None;
    }
    let oa = Obb2::new(a.pos, yaw_of(a), ha);
    let ob = Obb2::new(b_pos, b_yaw, hb);
    let (n2, depth) = sat(&oa, &ob)?;
    let n = Vec3::new(n2.x, 0.0, n2.y);
    let point = contact_point(&oa, &ob, n2, a.pos.y);
    a.pos += n * (depth - 0.01).max(0.0) * 0.9;
    let rel = a.velocity_at(point) - b_vel;
    let vn = rel.dot(n);
    let mut impulse = 0.0;
    if vn < 0.0 {
        let k = a.inv_mass_along(n, point);
        impulse = -(1.0 + RESTITUTION) * vn / k.max(1e-9);
        a.apply_impulse_at(n * impulse, point);
        let rel = a.velocity_at(point) - b_vel;
        let mut t = rel - n * rel.dot(n);
        t.y = 0.0;
        let tl = t.length();
        if tl > 1e-4 {
            let t = t / tl;
            let kt = a.inv_mass_along(t, point);
            let jt = (tl / kt.max(1e-9)).min(FRICTION * impulse);
            a.apply_impulse_at(-t * jt, point);
        }
    }
    Some(ContactInfo { normal: n, depth, point, impulse, closing_speed: (-vn).max(0.0) })
}

#[cfg(test)]
mod tests {
    use super::*;
    use glam::Quat;

    fn car(x: f32, vx: f32, mass: f32) -> RigidBody {
        let mut b = RigidBody::new(mass, RigidBody::box_inertia(mass, Vec3::new(1.8, 1.4, 4.4)), Vec3::new(x, 0.6, 0.0), Quat::from_rotation_y(std::f32::consts::FRAC_PI_2));
        b.lin_vel = Vec3::new(vx, 0.0, 0.0);
        b
    }

    const HALF: Vec3 = Vec3::new(0.9, 0.7, 2.2);

    #[test]
    fn head_on_conserves_momentum_and_separates() {
        let mut a = car(-2.1, 10.0, 1400.0);
        let mut b = car(2.1, -10.0, 1400.0);
        let p0 = a.lin_vel * a.mass + b.lin_vel * b.mass;
        let c = collide_bodies(&mut a, HALF, &mut b, HALF).expect("contact");
        let p1 = a.lin_vel * a.mass + b.lin_vel * b.mass;
        assert!((p1 - p0).length() < 0.01 * 1400.0 * 10.0, "momentum {p0:?} → {p1:?}");
        assert!(c.closing_speed > 19.0);
        assert!(a.lin_vel.x < 0.0 && b.lin_vel.x > 0.0, "bounce apart");
        // Restitution: separation speed ≈ e · closing speed.
        let sep = b.lin_vel.x - a.lin_vel.x;
        assert!((sep - RESTITUTION * 20.0).abs() < 0.5, "sep {sep}");
    }

    #[test]
    fn unequal_masses_conserve_momentum() {
        let mut a = car(-2.1, 15.0, 2400.0);
        let mut b = car(2.1, 0.0, 1100.0);
        let p0 = a.lin_vel * a.mass + b.lin_vel * b.mass;
        collide_bodies(&mut a, HALF, &mut b, HALF).expect("contact");
        let p1 = a.lin_vel * a.mass + b.lin_vel * b.mass;
        assert!((p1 - p0).length() / p0.length() < 0.01);
        assert!(b.lin_vel.x > a.lin_vel.x);
    }

    #[test]
    fn separated_cars_do_not_collide() {
        let mut a = car(-5.0, 10.0, 1400.0);
        let mut b = car(5.0, -10.0, 1400.0);
        assert!(collide_bodies(&mut a, HALF, &mut b, HALF).is_none());
    }

    #[test]
    fn kinematic_car_pushes_back() {
        let mut a = car(-2.1, 8.0, 1400.0);
        let c = collide_kinematic(&mut a, HALF, Vec3::new(2.1, 0.6, 0.0), std::f32::consts::FRAC_PI_2, HALF, Vec3::ZERO).unwrap();
        assert!(c.normal.x < -0.99);
        assert!(a.lin_vel.x < 0.0);
    }
}
