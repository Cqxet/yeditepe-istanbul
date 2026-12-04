//! Simple analytic worlds for unit tests, tools and headless tuning.

use crate::query::{SurfaceHit, SurfaceKind, SurfaceQuery, WallContact, WallQuery};
use glam::{Vec2, Vec3};

/// Infinite flat ground.
#[derive(Clone, Copy, Debug)]
pub struct FlatGround {
    pub height: f32,
    pub kind: SurfaceKind,
    pub grip: f32,
}

impl FlatGround {
    pub fn asphalt(height: f32) -> Self {
        Self { height, kind: SurfaceKind::Asphalt, grip: 1.0 }
    }
    pub fn of(kind: SurfaceKind, height: f32) -> Self {
        Self { height, kind, grip: 1.0 }
    }
}

impl SurfaceQuery for FlatGround {
    fn sample(&self, _x: f32, _z: f32, _ref_y: f32) -> Option<SurfaceHit> {
        Some(SurfaceHit { height: self.height, normal: Vec3::Y, kind: self.kind, grip: self.grip })
    }
}

/// Constant grade along `+Z`: `height = z · grade`.
#[derive(Clone, Copy, Debug)]
pub struct Ramp {
    pub grade: f32,
    pub kind: SurfaceKind,
}

impl SurfaceQuery for Ramp {
    fn sample(&self, _x: f32, z: f32, _ref_y: f32) -> Option<SurfaceHit> {
        Some(SurfaceHit {
            height: z * self.grade,
            normal: Vec3::new(0.0, 1.0, -self.grade).normalize(),
            kind: self.kind,
            grip: 1.0,
        })
    }
}

/// Solid half-space wall: points with `(p − point) · normal < 0` are inside.
#[derive(Clone, Copy, Debug)]
pub struct PlaneWall {
    pub point: Vec3,
    /// Unit normal pointing out of the wall (horizontal).
    pub normal: Vec3,
}

impl WallQuery for PlaneWall {
    fn resolve_obb(&self, center: Vec3, yaw: f32, half_w: f32, half_l: f32) -> Option<WallContact> {
        let n = Vec3::new(self.normal.x, 0.0, self.normal.z).normalize_or_zero();
        let n2 = Vec2::new(n.x, n.z);
        let f = Vec2::new(yaw.sin(), yaw.cos());
        let l = Vec2::new(f.y, -f.x);
        let reach = half_w * l.dot(n2).abs() + half_l * f.dot(n2).abs();
        let s = (center - self.point).dot(n) - reach;
        (s < 0.0).then(|| WallContact { push: n * -s, normal: n })
    }
}
