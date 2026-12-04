//! Engine torque curve, 6-speed automatic gearbox with reverse, and differentials.

use std::f32::consts::TAU;

/// Which axles receive drive torque.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum DriveLayout {
    Fwd,
    Rwd,
    /// Permanent AWD with `front_split` (0..1) of torque to the front axle.
    Awd { front_split: f32 },
}

impl DriveLayout {
    /// Torque share of (front, rear) axle.
    pub fn split(self) -> (f32, f32) {
        match self {
            DriveLayout::Fwd => (1.0, 0.0),
            DriveLayout::Rwd => (0.0, 1.0),
            DriveLayout::Awd { front_split } => {
                let f = front_split.clamp(0.0, 1.0);
                (f, 1.0 - f)
            }
        }
    }
}

/// Axle differential.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum DiffKind {
    Open,
    /// Limited slip: `lock` (N·m per rad/s of wheel speed difference) capped
    /// at `bias` × input torque + `preload` (N·m).
    Limited { lock: f32, bias: f32, preload: f32 },
    /// Spool: behaves like a very stiff LSD.
    Locked,
}

impl DiffKind {
    /// Split axle torque `t` into `(left, right)` given wheel spins.
    pub fn split(self, t: f32, omega_left: f32, omega_right: f32) -> (f32, f32) {
        let half = 0.5 * t;
        let d = omega_left - omega_right;
        let transfer = match self {
            DiffKind::Open => 0.0,
            DiffKind::Limited { lock, bias, preload } => {
                let cap = bias.max(0.0) * t.abs() * 0.5 + preload.max(0.0);
                (lock * d).clamp(-cap, cap)
            }
            DiffKind::Locked => {
                let cap = t.abs() * 0.5 + 400.0;
                (250.0 * d).clamp(-cap, cap)
            }
        };
        // Faster wheel gives torque to the slower one.
        (half - transfer, half + transfer)
    }
}

/// Engine + gearbox parameters.
#[derive(Clone, Debug, PartialEq)]
pub struct DrivetrainParams {
    /// Peak engine torque (N·m).
    pub peak_torque: f32,
    pub idle_rpm: f32,
    pub redline_rpm: f32,
    /// Normalised torque curve: `(rpm / redline, torque / peak)` pairs, ascending.
    pub curve: Vec<(f32, f32)>,
    /// Forward ratios, 1st..6th.
    pub ratios: [f32; 6],
    pub reverse_ratio: f32,
    pub final_drive: f32,
    pub efficiency: f32,
    /// Engine rotational inertia (kg·m²), reflected through the gearbox.
    pub engine_inertia: f32,
    /// Engine-braking torque at redline with closed throttle, as a fraction of peak.
    pub engine_brake: f32,
    /// Time with no drive torque while shifting (s).
    pub shift_time: f32,
    pub layout: DriveLayout,
    pub front_diff: DiffKind,
    pub rear_diff: DiffKind,
}

impl DrivetrainParams {
    /// Standard normalised curve (peak torque ~60 % of redline, peak power ~88 %).
    pub fn default_curve() -> Vec<(f32, f32)> {
        vec![(0.0, 0.45), (0.12, 0.55), (0.25, 0.78), (0.45, 0.95), (0.60, 1.0), (0.75, 0.97), (0.85, 0.90), (1.0, 0.75), (1.1, 0.0)]
    }

    /// Normalised torque at `rpm` (linear interpolation).
    pub fn torque_frac(&self, rpm: f32) -> f32 {
        let x = rpm / self.redline_rpm.max(1.0);
        let c = &self.curve;
        if c.is_empty() {
            return 0.0;
        }
        if x <= c[0].0 {
            return c[0].1;
        }
        for w in c.windows(2) {
            let (a, b) = (w[0], w[1]);
            if x <= b.0 {
                let t = (x - a.0) / (b.0 - a.0).max(1e-6);
                return a.1 + (b.1 - a.1) * t;
            }
        }
        c[c.len() - 1].1
    }

    /// Engine torque (N·m) at `rpm` and throttle.
    pub fn engine_torque(&self, rpm: f32, throttle: f32) -> f32 {
        if rpm >= self.redline_rpm {
            return -self.engine_brake * self.peak_torque; // rev limiter
        }
        let th = throttle.clamp(0.0, 1.0);
        let drive = self.peak_torque * self.torque_frac(rpm) * th;
        let brake = self.engine_brake * self.peak_torque * (rpm / self.redline_rpm).clamp(0.0, 1.0) * (1.0 - th);
        drive - brake
    }

    /// Peak power (W) and the rpm where it occurs.
    pub fn peak_power(&self) -> (f32, f32) {
        let mut best = (0.0, 0.0);
        let mut rpm = self.idle_rpm;
        while rpm <= self.redline_rpm {
            let p = self.peak_torque * self.torque_frac(rpm) * rpm * TAU / 60.0;
            if p > best.0 {
                best = (p, rpm);
            }
            rpm += 25.0;
        }
        best
    }

    /// Total ratio for gear `g` (`-1` = R, `0` = N, `1..=6`).
    pub fn total_ratio(&self, g: i8) -> f32 {
        match g {
            -1 => -self.reverse_ratio * self.final_drive,
            1..=6 => self.ratios[(g - 1) as usize] * self.final_drive,
            _ => 0.0,
        }
    }

    /// Vehicle speed (m/s) at `rpm` in gear `g` with no wheel slip.
    pub fn speed_at_rpm(&self, g: i8, rpm: f32, wheel_radius: f32) -> f32 {
        let r = self.total_ratio(g);
        if r == 0.0 {
            return 0.0;
        }
        rpm * TAU / 60.0 / r * wheel_radius
    }
}

/// Engine/gearbox runtime state.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DrivetrainState {
    pub rpm: f32,
    /// `-1` = R, `0` = N, `1..=6`.
    pub gear: i8,
    pub shift_timer: f32,
    /// Gear that will be engaged when the shift completes.
    pending: i8,
}

impl DrivetrainState {
    pub fn new(idle: f32) -> Self {
        Self { rpm: idle, gear: 1, shift_timer: 0.0, pending: 1 }
    }

    pub fn is_shifting(&self) -> bool {
        self.shift_timer > 0.0
    }

    /// Begin a shift to `g` (no torque for `shift_time`).
    pub fn request_gear(&mut self, p: &DrivetrainParams, g: i8) {
        let g = g.clamp(-1, 6);
        if g == self.gear && !self.is_shifting() {
            return;
        }
        self.pending = g;
        self.shift_timer = p.shift_time;
    }

    /// Update rpm and automatic shifting. `driven_omega` is the mean spin of
    /// the driven wheels (rad/s). Returns the axle torque (N·m) to distribute.
    pub fn update(&mut self, p: &DrivetrainParams, driven_omega: f32, throttle: f32, auto_shift: bool, dt: f32) -> f32 {
        if self.shift_timer > 0.0 {
            self.shift_timer -= dt;
            if self.shift_timer <= 0.0 {
                self.shift_timer = 0.0;
                self.gear = self.pending;
            }
        }
        let ratio = p.total_ratio(self.gear);
        let wheel_rpm = (driven_omega * ratio * 60.0 / TAU).abs();
        let th = throttle.clamp(0.0, 1.0);
        if self.gear == 0 || self.is_shifting() {
            // Free revving: chase a throttle-dependent target.
            let target = p.idle_rpm + th * (p.redline_rpm - p.idle_rpm) * 0.9;
            let target = if self.is_shifting() { wheel_rpm.max(p.idle_rpm) } else { target };
            self.rpm += (target - self.rpm) * (dt * 8.0).min(1.0);
            return 0.0;
        }
        // Clutch slip at launch: the engine can sit above the wheel-derived rpm.
        let launch = p.idle_rpm + th * 1600.0;
        let rpm = wheel_rpm.max(if th > 0.05 { launch } else { p.idle_rpm });
        self.rpm = rpm.min(p.redline_rpm * 1.02);
        if th <= 0.05 && wheel_rpm < p.idle_rpm * 1.2 {
            // Clutch open / converter slipping: no creep and no engine braking near standstill.
            return 0.0;
        }

        if auto_shift && self.gear >= 1 {
            let up = p.redline_rpm * (0.55 + 0.37 * th);
            let down = p.idle_rpm + 900.0 + 1600.0 * th;
            if self.gear < 6 && wheel_rpm > up {
                self.request_gear(p, self.gear + 1);
            } else if self.gear > 1 && wheel_rpm < down {
                // Only downshift if the lower gear stays below redline.
                let lower_rpm = wheel_rpm * p.ratios[(self.gear - 2) as usize] / p.ratios[(self.gear - 1) as usize];
                if lower_rpm < p.redline_rpm * 0.9 {
                    self.request_gear(p, self.gear - 1);
                }
            }
        }
        p.engine_torque(self.rpm, th) * ratio * p.efficiency
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn params() -> DrivetrainParams {
        DrivetrainParams {
            peak_torque: 220.0,
            idle_rpm: 850.0,
            redline_rpm: 6800.0,
            curve: DrivetrainParams::default_curve(),
            ratios: [3.55, 2.10, 1.45, 1.10, 0.88, 0.72],
            reverse_ratio: 3.3,
            final_drive: 3.9,
            efficiency: 0.88,
            engine_inertia: 0.18,
            engine_brake: 0.12,
            shift_time: 0.2,
            layout: DriveLayout::Fwd,
            front_diff: DiffKind::Open,
            rear_diff: DiffKind::Open,
        }
    }

    #[test]
    fn torque_curve_and_power_peak() {
        let p = params();
        assert!((p.torque_frac(0.6 * 6800.0) - 1.0).abs() < 1e-5);
        let (pw, rpm) = p.peak_power();
        assert!(rpm > 0.8 * 6800.0 && rpm <= 6800.0, "power peak at {rpm}");
        assert!(pw > 100_000.0 && pw < 160_000.0, "{pw}");
        assert!(p.engine_torque(7000.0, 1.0) <= 0.0, "rev limiter cuts drive");
        assert!(p.engine_torque(4000.0, 0.0) < 0.0, "engine braking");
    }

    #[test]
    fn gear_top_speeds_follow_ratios() {
        let p = params();
        let r = 0.32;
        let mut prev = 0.0;
        for g in 1..=6 {
            let v = p.speed_at_rpm(g, p.redline_rpm, r);
            let expect = p.redline_rpm * TAU / 60.0 * r / (p.ratios[(g - 1) as usize] * p.final_drive);
            assert!((v - expect).abs() < 1e-3);
            assert!(v > prev);
            prev = v;
        }
        assert!(p.speed_at_rpm(-1, 3000.0, r) < 0.0, "reverse goes backwards");
    }

    #[test]
    fn diffs_split_torque() {
        let (l, r) = DiffKind::Open.split(1000.0, 50.0, 10.0);
        assert_eq!((l, r), (500.0, 500.0));
        let lsd = DiffKind::Limited { lock: 40.0, bias: 0.5, preload: 50.0 };
        let (l, r) = lsd.split(1000.0, 50.0, 10.0);
        assert!(r > l && (l + r - 1000.0).abs() < 1e-3, "LSD sends torque to slow wheel");
        let (l, r) = DiffKind::Locked.split(1000.0, 50.0, 10.0);
        assert!(r > l);
    }

    #[test]
    fn auto_upshift_and_downshift() {
        let p = params();
        let mut s = DrivetrainState::new(p.idle_rpm);
        let r = 0.32;
        // Wheel spin equivalent to 6500 rpm in 1st → upshift requested.
        let w = 6500.0 * TAU / 60.0 / p.total_ratio(1);
        s.update(&p, w, 1.0, true, 1.0 / 60.0);
        assert!(s.is_shifting());
        for _ in 0..20 {
            s.update(&p, w, 1.0, true, 1.0 / 60.0);
        }
        assert_eq!(s.gear, 2);
        // Crawl in 4th → downshift.
        s.gear = 4;
        s.shift_timer = 0.0;
        let crawl = 2.0 / r;
        s.update(&p, crawl, 0.2, true, 1.0 / 60.0);
        assert!(s.is_shifting());
    }
}
