//! Ackermann steering geometry with speed-sensitive lock and rate limiting.

/// Steering parameters.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SteeringParams {
    /// Maximum road-wheel angle at standstill (rad).
    pub max_angle: f32,
    /// Speed (m/s) at which the available lock has halved.
    pub speed_halving: f32,
    /// Minimum fraction of lock kept at very high speed.
    pub min_lock_frac: f32,
    /// Steering wheel rate (fraction of full lock per second).
    pub rate: f32,
    /// Return-to-centre rate (fraction per second).
    pub return_rate: f32,
    /// 1 = full Ackermann, 0 = parallel steer.
    pub ackermann: f32,
}

impl Default for SteeringParams {
    fn default() -> Self {
        Self { max_angle: 0.62, speed_halving: 22.0, min_lock_frac: 0.16, rate: 4.0, return_rate: 6.0, ackermann: 1.0 }
    }
}

/// Smoothed steering state (`-1..1`, `+1` = full left).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct SteeringState {
    pub position: f32,
}

impl SteeringState {
    /// Move towards `target` with the configured rates.
    pub fn update(&mut self, p: &SteeringParams, target: f32, dt: f32) {
        let target = if target.is_finite() { target.clamp(-1.0, 1.0) } else { 0.0 };
        let towards_centre = target.abs() < self.position.abs() || target.signum() != self.position.signum();
        let rate = if towards_centre { p.return_rate.max(p.rate) } else { p.rate };
        let step = rate * dt;
        let d = target - self.position;
        self.position += d.clamp(-step, step);
    }
}

/// Available road-wheel angle at `speed` (m/s).
#[inline]
pub fn lock_at_speed(p: &SteeringParams, speed: f32) -> f32 {
    let f = 1.0 / (1.0 + speed.abs() / p.speed_halving.max(0.1));
    p.max_angle * f.max(p.min_lock_frac)
}

/// Ackermann angles `(left, right)` for a centre (bicycle) angle `delta`
/// (positive = left turn), wheelbase and track width.
pub fn ackermann(delta: f32, wheelbase: f32, track: f32, amount: f32) -> (f32, f32) {
    if delta.abs() < 1e-5 {
        return (delta, delta);
    }
    let r = wheelbase / delta.tan(); // signed turn radius at the rear axle centre (+ = left)
    let half = 0.5 * track;
    // Left turn → left wheel is the inner wheel (closer to the centre at +X).
    let left = (wheelbase / (r - half)).atan();
    let right = (wheelbase / (r + half)).atan();
    let a = amount.clamp(0.0, 1.0);
    (delta + (left - delta) * a, delta + (right - delta) * a)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ackermann_inner_wheel_turns_more_and_axes_meet() {
        let (l, r) = ackermann(0.3, 2.65, 1.55, 1.0);
        assert!(l > 0.3 && r < 0.3 && r > 0.0, "l={l} r={r}");
        // Both wheel axes must intersect the rear-axle line at the same point.
        // Wheel at (±track/2, wheelbase); turn centre at (x_c, 0).
        let xc_l = 0.775 + 2.65 / l.tan();
        let xc_r = -0.775 + 2.65 / r.tan();
        assert!((xc_l - xc_r).abs() < 1e-3, "{xc_l} vs {xc_r}");
        // Right turn mirrors.
        let (l2, r2) = ackermann(-0.3, 2.65, 1.55, 1.0);
        assert!((l2 + r).abs() < 1e-5 && (r2 + l).abs() < 1e-5);
    }

    #[test]
    fn lock_shrinks_with_speed_and_rate_limits() {
        let p = SteeringParams::default();
        assert!(lock_at_speed(&p, 0.0) > lock_at_speed(&p, 30.0) * 2.0);
        assert!(lock_at_speed(&p, 200.0) >= p.max_angle * p.min_lock_frac - 1e-6);
        let mut s = SteeringState::default();
        s.update(&p, 1.0, 0.1);
        assert!((s.position - 0.4).abs() < 1e-5);
    }
}
