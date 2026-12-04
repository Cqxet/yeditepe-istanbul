//! World access traits. The game implements these on top of its own data
//! (`TrafficSim::sample_road_height` + terrain for the surface,
//! `CollisionWorld::resolve_vehicle` for walls); tests use [`crate::testing`].

use glam::Vec3;

/// What the tyre is standing on.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum SurfaceKind {
    Asphalt,
    /// Arnavut kaldÄ±rÄ±mÄ± (cobblestone) â€” slightly less grip, more rumble.
    Cobble,
    Dirt,
    Grass,
    /// Below sea level: almost no grip, heavy drag, `in_water` flag.
    Water,
}

impl SurfaceKind {
    /// Peak friction coefficient for a dry surface of this kind.
    pub fn grip(self) -> f32 {
        match self {
            SurfaceKind::Asphalt => 1.05,
            SurfaceKind::Cobble => 0.88,
            SurfaceKind::Dirt => 0.68,
            SurfaceKind::Grass => 0.55,
            SurfaceKind::Water => 0.08,
        }
    }

    /// Rolling-resistance coefficient.
    pub fn rolling_resistance(self) -> f32 {
        match self {
            SurfaceKind::Asphalt => 0.012,
            SurfaceKind::Cobble => 0.020,
            SurfaceKind::Dirt => 0.045,
            SurfaceKind::Grass => 0.060,
            SurfaceKind::Water => 0.200,
        }
    }
}

/// Result of a ground sample below a wheel.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SurfaceHit {
    /// Ground height (world Y) at the sampled XZ.
    pub height: f32,
    /// Unit ground normal.
    pub normal: Vec3,
    pub kind: SurfaceKind,
    /// Grip multiplier on top of [`SurfaceKind::grip`] (e.g. `0.75` when wet).
    pub grip: f32,
}

impl SurfaceHit {
    pub fn flat(height: f32, kind: SurfaceKind) -> Self {
        Self { height, normal: Vec3::Y, kind, grip: 1.0 }
    }

    /// Effective peak friction coefficient.
    #[inline]
    pub fn mu(&self) -> f32 {
        self.kind.grip() * self.grip.max(0.0)
    }
}

/// Ground under the vehicle. `ref_y` is the height of the query origin (the
/// suspension hard point) so multi-level roads (bridges, tunnels) resolve to
/// the right deck â€” exactly like `TrafficSim::sample_road_height(x, z, ref_y)`.
pub trait SurfaceQuery {
    fn sample(&self, x: f32, z: f32, ref_y: f32) -> Option<SurfaceHit>;
}

impl<T: SurfaceQuery + ?Sized> SurfaceQuery for &T {
    fn sample(&self, x: f32, z: f32, ref_y: f32) -> Option<SurfaceHit> {
        (**self).sample(x, z, ref_y)
    }
}

/// Adapter that turns a height function `f(x, z, ref_y) -> Option<(height, kind)>`
/// into a [`SurfaceQuery`], estimating the normal with central differences.
/// This is the easiest way to wrap the game's existing `sample_surface`.
pub struct HeightFieldSurface<F> {
    pub f: F,
    /// Finite-difference half step in metres (default 0.35 m).
    pub eps: f32,
    /// Global grip multiplier (rain â†’ ~0.75).
    pub grip: f32,
}

impl<F> HeightFieldSurface<F>
where
    F: Fn(f32, f32, f32) -> Option<(f32, SurfaceKind)>,
{
    pub fn new(f: F) -> Self {
        Self { f, eps: 0.35, grip: 1.0 }
    }
}

impl<F> SurfaceQuery for HeightFieldSurface<F>
where
    F: Fn(f32, f32, f32) -> Option<(f32, SurfaceKind)>,
{
    fn sample(&self, x: f32, z: f32, ref_y: f32) -> Option<SurfaceHit> {
        let (h, kind) = (self.f)(x, z, ref_y)?;
        if !h.is_finite() {
            return None;
        }
        let e = self.eps.max(0.01);
        let hx = |dx: f32| (self.f)(x + dx, z, ref_y).map(|v| v.0).filter(|v| v.is_finite()).unwrap_or(h);
        let hz = |dz: f32| (self.f)(x, z + dz, ref_y).map(|v| v.0).filter(|v| v.is_finite()).unwrap_or(h);
        let dhdx = (hx(e) - hx(-e)) / (2.0 * e);
        let dhdz = (hz(e) - hz(-e)) / (2.0 * e);
        let normal = Vec3::new(-dhdx, 1.0, -dhdz).normalize_or(Vec3::Y);
        Some(SurfaceHit { height: h, normal, kind, grip: self.grip })
    }
}

/// Wall/building penetration result for the vehicle's footprint.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct WallContact {
    /// Horizontal displacement that moves the footprint out of the walls.
    pub push: Vec3,
    /// Unit contact normal pointing away from the wall (XZ, `y = 0`).
    pub normal: Vec3,
}

/// Static walls. `center` is the footprint centre (world), `yaw` the heading,
/// `half_w`/`half_l` the half width/length of the footprint.
///
/// Game adapter (yt-world `CollisionWorld`):
/// ```text
/// impl WallQuery for WallsAdapter<'_> {
///     fn resolve_obb(&self, c: Vec3, yaw: f32, hw: f32, hl: f32) -> Option<WallContact> {
///         let (p, n, d) = self.0.resolve_vehicle(c, yaw, hw, hl);
///         (d > 0.0 && n != Vec3::ZERO).then(|| WallContact { push: p - c, normal: n })
///     }
/// }
/// ```
pub trait WallQuery {
    fn resolve_obb(&self, center: Vec3, yaw: f32, half_w: f32, half_l: f32) -> Option<WallContact>;
}

impl<T: WallQuery + ?Sized> WallQuery for &T {
    fn resolve_obb(&self, center: Vec3, yaw: f32, half_w: f32, half_l: f32) -> Option<WallContact> {
        (**self).resolve_obb(center, yaw, half_w, half_l)
    }
}

/// No walls at all.
#[derive(Clone, Copy, Debug, Default)]
pub struct NoWalls;

impl WallQuery for NoWalls {
    fn resolve_obb(&self, _: Vec3, _: f32, _: f32, _: f32) -> Option<WallContact> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn heightfield_normal_on_slope() {
        // 10 % grade rising towards +Z
        let s = HeightFieldSurface::new(|_x, z, _| Some((z * 0.1, SurfaceKind::Asphalt)));
        let hit = s.sample(3.0, 5.0, 10.0).unwrap();
        assert!((hit.height - 0.5).abs() < 1e-5);
        let expected = Vec3::new(0.0, 1.0, -0.1).normalize();
        assert!(hit.normal.distance(expected) < 1e-4, "{:?}", hit.normal);
    }

    #[test]
    fn grip_order_is_sane() {
        assert!(SurfaceKind::Asphalt.grip() > SurfaceKind::Cobble.grip());
        assert!(SurfaceKind::Cobble.grip() > SurfaceKind::Grass.grip());
        assert!(SurfaceKind::Grass.grip() > SurfaceKind::Water.grip());
    }
}
