//! Raycast spring/damper suspension with progressive bump stops and anti-roll bars.

use crate::query::{SurfaceHit, SurfaceQuery};
use glam::Vec3;

/// Per-corner suspension parameters.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SuspensionParams {
    /// Spring free length between hard point and wheel centre (m).
    pub rest_length: f32,
    /// Maximum compression before the bump stop (m).
    pub max_travel: f32,
    /// Spring rate (N/m).
    pub stiffness: f32,
    /// Damping while compressing (N·s/m).
    pub damping_bump: f32,
    /// Damping while extending (N·s/m).
    pub damping_rebound: f32,
    /// Bump-stop rate as a multiple of `stiffness`.
    pub bump_stop_mul: f32,
}

impl SuspensionParams {
    /// Build from a corner mass, natural frequency (Hz) and damping ratios.
    pub fn from_frequency(corner_mass: f32, freq_hz: f32, zeta_bump: f32, zeta_rebound: f32, rest_length: f32, max_travel: f32) -> Self {
        let w = std::f32::consts::TAU * freq_hz.max(0.3);
        let k = corner_mass.max(1.0) * w * w;
        let c_crit = 2.0 * (k * corner_mass.max(1.0)).sqrt();
        Self {
            rest_length,
            max_travel,
            stiffness: k,
            damping_bump: c_crit * zeta_bump,
            damping_rebound: c_crit * zeta_rebound,
            bump_stop_mul: 8.0,
        }
    }

    /// Static compression under `corner_mass` on flat ground.
    #[inline]
    pub fn static_compression(&self, corner_mass: f32) -> f32 {
        corner_mass * crate::GRAVITY / self.stiffness.max(1.0)
    }
}

/// Result of one wheel raycast.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct WheelRay {
    pub contact: bool,
    /// Spring compression (m, 0 = fully extended).
    pub compression: f32,
    /// World contact point.
    pub point: Vec3,
    pub normal: Vec3,
    pub hit: Option<SurfaceHit>,
}

/// Cast from `hard_point` along `-up` and find ground within `rest + radius`.
pub fn cast_wheel(surface: &dyn SurfaceQuery, hard_point: Vec3, up: Vec3, p: &SuspensionParams, radius: f32) -> WheelRay {
    let reach = p.rest_length + radius;
    let up_y = up.y.max(0.2);
    let Some(mut hit) = surface.sample(hard_point.x, hard_point.z, hard_point.y) else {
        return WheelRay::default();
    };
    // Distance along the strut axis to the ground (two fixed-point refinements
    // so a tilted strut samples under its actual contact patch).
    let mut dist = (hard_point.y - hit.height) / up_y;
    for _ in 0..2 {
        let probe = hard_point - up * dist.clamp(0.0, reach);
        if let Some(h2) = surface.sample(probe.x, probe.z, hard_point.y) {
            hit = h2;
            dist = (hard_point.y - hit.height) / up_y;
        }
    }
    if !dist.is_finite() || dist > reach || dist < -radius {
        return WheelRay { hit: Some(hit), ..Default::default() };
    }
    let compression = (reach - dist).max(0.0);
    let point = hard_point - up * dist;
    WheelRay { contact: true, compression, point, normal: hit.normal, hit: Some(hit) }
}

/// Spring + damper + bump-stop force (N, ≥ 0) along the strut.
/// `comp_vel` > 0 while compressing.
pub fn spring_force(p: &SuspensionParams, compression: f32, comp_vel: f32) -> f32 {
    let c = compression.max(0.0);
    let mut f = p.stiffness * c;
    if c > p.max_travel {
        let over = c - p.max_travel;
        f += p.stiffness * p.bump_stop_mul * over * (1.0 + over * 10.0);
    }
    let damp = if comp_vel > 0.0 { p.damping_bump } else { p.damping_rebound };
    (f + damp * comp_vel).max(0.0)
}

/// Anti-roll bar force for one axle: returns `(left_add, right_add)` in N.
#[inline]
pub fn anti_roll(stiffness: f32, comp_left: f32, comp_right: f32, left_contact: bool, right_contact: bool) -> (f32, f32) {
    if !(left_contact || right_contact) {
        return (0.0, 0.0);
    }
    let f = stiffness * (comp_left - comp_right);
    (f, -f)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::FlatGround;

    #[test]
    fn frequency_construction_and_static_sag() {
        let p = SuspensionParams::from_frequency(350.0, 1.5, 0.3, 0.5, 0.3, 0.2);
        let sag = p.static_compression(350.0);
        // g / ω² ≈ 0.110 m for 1.5 Hz
        assert!((sag - 9.81 / (std::f32::consts::TAU * 1.5).powi(2)).abs() < 1e-4);
        assert!(p.damping_rebound > p.damping_bump);
    }

    #[test]
    fn cast_finds_ground_and_compression() {
        let g = FlatGround::asphalt(0.0);
        let p = SuspensionParams::from_frequency(350.0, 1.5, 0.3, 0.5, 0.3, 0.2);
        let r = cast_wheel(&g, Vec3::new(0.0, 0.5, 0.0), Vec3::Y, &p, 0.32);
        assert!(r.contact);
        assert!((r.compression - 0.12).abs() < 1e-5);
        let miss = cast_wheel(&g, Vec3::new(0.0, 2.0, 0.0), Vec3::Y, &p, 0.32);
        assert!(!miss.contact);
    }

    #[test]
    fn bump_stop_is_progressive() {
        let p = SuspensionParams::from_frequency(350.0, 1.5, 0.3, 0.5, 0.3, 0.2);
        let a = spring_force(&p, 0.19, 0.0);
        let b = spring_force(&p, 0.25, 0.0);
        assert!(b > a * 2.0);
        assert_eq!(spring_force(&p, 0.0, -5.0), 0.0, "spring never pulls the wheel down");
    }
}
