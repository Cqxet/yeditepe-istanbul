//! Simplified Pacejka "Magic Formula" tyre with friction ellipse, load
//! sensitivity and an unconditionally stable (linearised implicit) wheel-spin
//! integrator.

/// Magic Formula coefficients: `F = D·sin(C·atan(B·x − E·(B·x − atan(B·x))))`.
/// `D` is supplied at evaluation time as `μ·Fz`, so curves here are normalised.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MagicCurve {
    pub b: f32,
    pub c: f32,
    pub e: f32,
}

impl MagicCurve {
    /// Normalised force (peak = 1) for slip `x` (slip ratio or slip angle in rad).
    #[inline]
    pub fn eval(&self, x: f32) -> f32 {
        let bx = self.b * x;
        (self.c * (bx - self.e * (bx - bx.atan())).atan()).sin()
    }

    /// Numerical derivative `dF/dx` (normalised).
    #[inline]
    pub fn slope(&self, x: f32) -> f32 {
        let h = 1e-3;
        (self.eval(x + h) - self.eval(x - h)) / (2.0 * h)
    }

    /// Slip at which the normalised curve peaks (bisection on the slope).
    pub fn peak_slip(&self) -> f32 {
        let (mut lo, mut hi) = (1e-4_f32, 2.0_f32);
        for _ in 0..60 {
            let m = 0.5 * (lo + hi);
            if self.slope(m) > 0.0 {
                lo = m;
            } else {
                hi = m;
            }
        }
        0.5 * (lo + hi)
    }
}

/// Tyre model parameters.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TireParams {
    /// Longitudinal curve over slip ratio κ.
    pub long: MagicCurve,
    /// Lateral curve over slip angle α (rad).
    pub lat: MagicCurve,
    /// Nominal load (N) for load sensitivity.
    pub nominal_load: f32,
    /// Grip loss per unit of relative overload (0.08 → −8 % μ at 2× load).
    pub load_sensitivity: f32,
    /// Lateral grip multiplier relative to longitudinal (≈0.95).
    pub lat_scale: f32,
    /// Below this speed the tyre blends into a stable static-friction model (m/s).
    pub low_speed: f32,
}

impl Default for TireParams {
    fn default() -> Self {
        Self {
            long: MagicCurve { b: 12.0, c: 1.60, e: 0.50 },
            lat: MagicCurve { b: 14.0, c: 1.40, e: 0.10 },
            nominal_load: 3500.0,
            load_sensitivity: 0.08,
            lat_scale: 0.95,
            low_speed: 3.0,
        }
    }
}

impl TireParams {
    /// Load-sensitive friction coefficient.
    #[inline]
    pub fn mu_eff(&self, mu: f32, fz: f32) -> f32 {
        let over = (fz / self.nominal_load.max(1.0) - 1.0).max(-0.5);
        mu * (1.0 - self.load_sensitivity * over).clamp(0.6, 1.2)
    }

    /// Slip ratio κ = (ω·r − v) / max(|v|, v_min).
    #[inline]
    pub fn slip_ratio(&self, omega: f32, radius: f32, v_long: f32) -> f32 {
        let denom = v_long.abs().max(self.low_speed * 0.7);
        ((omega * radius - v_long) / denom).clamp(-1.5, 1.5)
    }

    /// Slip angle α (rad), positive when the contact patch slides to the left.
    #[inline]
    pub fn slip_angle(&self, v_long: f32, v_lat: f32) -> f32 {
        v_lat.atan2(v_long.abs().max(1.0))
    }
}

/// Combined tyre force result for one wheel.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct TireForce {
    /// Force along the wheel's rolling direction (N).
    pub fx: f32,
    /// Force along the wheel's left axis (N).
    pub fy: f32,
    pub slip_ratio: f32,
    pub slip_angle: f32,
    /// 0 = full grip … ≥1 = sliding (for audio/HUD).
    pub saturation: f32,
}

/// Evaluate combined longitudinal + lateral force with a friction ellipse.
///
/// * `fz` — normal load (N), `mu` — surface peak friction.
/// * `v_long`/`v_lat` — contact patch velocity in the wheel frame (m/s).
/// * `omega`, `radius` — wheel spin (rad/s) and radius (m).
/// * `wheel_mass` — share of sprung mass on this wheel (kg), `dt` — step (s),
///   used by the low-speed static-friction blend.
#[allow(clippy::too_many_arguments)]
pub fn combined_force(
    p: &TireParams,
    fz: f32,
    mu: f32,
    v_long: f32,
    v_lat: f32,
    omega: f32,
    radius: f32,
    wheel_mass: f32,
    dt: f32,
    hold: bool,
) -> TireForce {
    if fz <= 0.0 || !fz.is_finite() {
        return TireForce::default();
    }
    let mu = p.mu_eff(mu, fz);
    let dx = mu * fz;
    let dy = mu * fz * p.lat_scale;
    let kappa = p.slip_ratio(omega, radius, v_long);
    let alpha = p.slip_angle(v_long, v_lat);
    let mut fx = dx * p.long.eval(kappa);
    let mut fy = -dy * p.lat.eval(alpha);

    // Low-speed blend: a damped static-friction model that removes a fraction
    // of the sliding velocity each step. Stable for any dt and lets the car
    // come to a full stop / hold on a slope without jitter.
    let speed = v_long.hypot(v_lat);
    let w = (1.0 - speed / p.low_speed.max(0.1)).clamp(0.0, 1.0);
    if w > 0.0 && dt > 0.0 {
        let m = wheel_mass.max(1.0);
        let fy_static = (-v_lat * m / dt * 0.5).clamp(-dy, dy);
        fy = fy * (1.0 - w) + fy_static * w;
        if hold {
            let fx_static = (-v_long * m / dt * 0.5).clamp(-dx, dx);
            fx = fx * (1.0 - w) + fx_static * w;
        }
    }

    // Friction ellipse.
    let nx = fx / dx.max(1e-3);
    let ny = fy / dy.max(1e-3);
    let mag = (nx * nx + ny * ny).sqrt();
    if mag > 1.0 {
        fx /= mag;
        fy /= mag;
    }
    let ks = (kappa.abs() / p.long.peak_slip()).max(alpha.abs() / p.lat.peak_slip());
    TireForce { fx, fy, slip_ratio: kappa, slip_angle: alpha, saturation: ks * (1.0 - w) }
}

/// Advance wheel spin by `dt` with a linearised implicit step.
///
/// `drive_torque` is the axle torque (N·m, +forward), `brake_torque` the
/// magnitude of brake torque (N·m, ≥0), `inertia` the effective rotational
/// inertia (kg·m²). Returns `(new_omega, locked)`.
#[allow(clippy::too_many_arguments)]
pub fn integrate_spin(
    p: &TireParams,
    omega: f32,
    v_long: f32,
    radius: f32,
    fz: f32,
    mu: f32,
    drive_torque: f32,
    brake_torque: f32,
    rolling_torque: f32,
    inertia: f32,
    dt: f32,
) -> (f32, bool) {
    let inertia = inertia.max(0.05);
    if fz <= 0.0 {
        // Airborne: free spin with drive and brake only.
        let mut w = omega + drive_torque / inertia * dt;
        let db = brake_torque / inertia * dt;
        if w.abs() <= db {
            return (0.0, brake_torque > 0.0);
        }
        w -= db * w.signum();
        return (w, false);
    }
    let dxm = p.mu_eff(mu, fz) * fz;
    let denom = v_long.abs().max(p.low_speed * 0.7);
    let kappa = p.slip_ratio(omega, radius, v_long);
    let fx0 = dxm * p.long.eval(kappa);
    // dFx/dω (≥ small positive to keep the solve well-posed).
    let k = (dxm * p.long.slope(kappa) * radius / denom).max(0.0);
    let eff = inertia + dt * radius * k;
    let roll = rolling_torque.abs() * omega.signum();
    let w_free = omega + dt * (drive_torque - radius * fx0 - roll) / eff;
    let db = brake_torque.max(0.0) * dt / eff;
    if w_free.abs() <= db {
        (0.0, brake_torque > 0.0)
    } else {
        (w_free - db * w_free.signum(), false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn curves_are_odd_and_peak_in_plausible_range() {
        let p = TireParams::default();
        for x in [0.01, 0.05, 0.1, 0.3, 1.0] {
            assert!((p.long.eval(x) + p.long.eval(-x)).abs() < 1e-6);
            assert!((p.lat.eval(x) + p.lat.eval(-x)).abs() < 1e-6);
        }
        let kp = p.long.peak_slip();
        let ap = p.lat.peak_slip();
        assert!((0.08..0.20).contains(&kp), "long peak {kp}");
        assert!((0.08..0.20).contains(&ap), "lat peak {ap} rad");
        assert!((p.long.eval(kp) - 1.0).abs() < 0.01);
        // Locked wheel (κ = −1) still has most of the grip but less than peak.
        let slide = p.long.eval(1.0);
        assert!((0.7..0.98).contains(&slide), "slide {slide}");
    }

    #[test]
    fn friction_ellipse_limits_combined_force() {
        let p = TireParams::default();
        let f = combined_force(&p, 4000.0, 1.0, 20.0, 4.0, 20.0 * 1.3 / 0.32, 0.32, 400.0, 1.0 / 60.0, false);
        let dx = p.mu_eff(1.0, 4000.0) * 4000.0;
        let dy = dx * p.lat_scale;
        let m = ((f.fx / dx).powi(2) + (f.fy / dy).powi(2)).sqrt();
        assert!(m <= 1.0 + 1e-4, "ellipse {m}");
        assert!(f.fy < 0.0, "sliding left must push right");
        assert!(f.saturation > 1.0);
    }

    #[test]
    fn implicit_spin_is_stable_with_huge_torque() {
        let p = TireParams::default();
        // Below the grip limit: converges to a steady slip without oscillating
        // (explicit Euler would explode with this tyre stiffness at 60 Hz).
        let mut w: f32 = 0.0;
        let mut prev_dw: f32 = 0.0;
        for i in 0..600 {
            let (nw, _) = integrate_spin(&p, w, 0.0, 0.32, 4000.0, 1.0, 800.0, 0.0, 0.0, 1.0, 1.0 / 60.0);
            assert!(nw.is_finite());
            let dw = nw - w;
            if i > 2 {
                assert!(dw * prev_dw >= -1e-6, "spin must not oscillate (step {i})");
            }
            prev_dw = dw;
            w = nw;
        }
        assert!(w > 0.0 && prev_dw.abs() < 1e-3, "steady state, w={w}");
        // Above the limit: pure wheelspin, grows linearly but stays finite.
        let mut w = 0.0;
        for _ in 0..600 {
            w = integrate_spin(&p, w, 0.0, 0.32, 4000.0, 1.0, 5000.0, 0.0, 0.0, 1.0, 1.0 / 60.0).0;
        }
        assert!(w.is_finite() && w > 100.0);
    }

    #[test]
    fn brake_locks_wheel_when_torque_exceeds_grip() {
        let p = TireParams::default();
        let v = 20.0;
        let mut w = v / 0.32;
        let mut locked = false;
        for _ in 0..30 {
            let (nw, l) = integrate_spin(&p, w, v, 0.32, 3000.0, 1.0, 0.0, 6000.0, 0.0, 1.0, 1.0 / 60.0);
            w = nw;
            locked |= l;
        }
        assert!(locked && w == 0.0);
    }
}
