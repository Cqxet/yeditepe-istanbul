//! Service brakes with front/rear bias, per-wheel ABS and a rear handbrake.

/// Brake system parameters.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BrakeParams {
    /// Total maximum brake torque summed over all four wheels (N·m).
    pub max_torque: f32,
    /// Fraction of brake torque on the front axle.
    pub front_bias: f32,
    /// Handbrake torque per rear wheel (N·m).
    pub handbrake_torque: f32,
    pub abs_enabled: bool,
    /// Slip ratio below which ABS releases (negative, e.g. −0.16).
    pub abs_slip: f32,
    /// ABS only works above this speed (m/s).
    pub abs_min_speed: f32,
}

impl BrakeParams {
    /// Size the brakes so they can lock all wheels with margin.
    pub fn for_vehicle(mass: f32, wheel_radius: f32, front_bias: f32) -> Self {
        let lock_force = 1.45 * mass * crate::GRAVITY;
        Self {
            max_torque: lock_force * wheel_radius,
            front_bias: front_bias.clamp(0.3, 0.85),
            handbrake_torque: 0.55 * mass * crate::GRAVITY * wheel_radius,
            abs_enabled: true,
            abs_slip: -0.16,
            abs_min_speed: 2.5,
        }
    }

    /// Brake torque at one wheel for pedal `0..1` (`front` = front axle).
    #[inline]
    pub fn wheel_torque(&self, pedal: f32, front: bool) -> f32 {
        let share = if front { self.front_bias } else { 1.0 - self.front_bias };
        pedal.clamp(0.0, 1.0) * self.max_torque * share * 0.5
    }
}

/// Per-wheel ABS modulator.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct AbsState {
    /// Pressure multiplier 0.15..1.
    pub factor: f32,
    pub active: bool,
}

impl Default for AbsState {
    fn default() -> Self {
        Self { factor: 1.0, active: false }
    }
}

impl AbsState {
    /// Update from the wheel's current slip ratio. Returns the pressure factor.
    pub fn update(&mut self, p: &BrakeParams, slip_ratio: f32, speed: f32, pedal: f32, dt: f32) -> f32 {
        if !p.abs_enabled || pedal <= 0.01 || speed < p.abs_min_speed {
            self.factor = 1.0;
            self.active = false;
            return 1.0;
        }
        if slip_ratio < p.abs_slip {
            // Release fast…
            self.factor = (self.factor * 0.55).max(0.15);
            self.active = true;
        } else {
            // …re-apply progressively.
            self.factor = (self.factor + 5.0 * dt).min(1.0);
            if self.factor >= 1.0 {
                self.active = false;
            }
        }
        self.factor
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bias_and_capacity() {
        let b = BrakeParams::for_vehicle(1400.0, 0.32, 0.65);
        let total = 2.0 * b.wheel_torque(1.0, true) + 2.0 * b.wheel_torque(1.0, false);
        assert!((total - b.max_torque).abs() < 1e-2);
        assert!(b.wheel_torque(1.0, true) > b.wheel_torque(1.0, false));
        // Must be able to exceed 1 g of tyre force.
        assert!(b.max_torque / 0.32 > 1400.0 * 9.81);
    }

    #[test]
    fn abs_releases_on_deep_slip_and_recovers() {
        let b = BrakeParams::for_vehicle(1400.0, 0.32, 0.65);
        let mut s = AbsState::default();
        let f = s.update(&b, -0.5, 20.0, 1.0, 1.0 / 60.0);
        assert!(f < 0.6 && s.active);
        for _ in 0..30 {
            s.update(&b, -0.05, 20.0, 1.0, 1.0 / 60.0);
        }
        assert!((s.factor - 1.0).abs() < 1e-6 && !s.active);
    }
}
