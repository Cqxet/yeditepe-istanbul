//! Fixed-timestep accumulator ("Fix Your Timestep") with render interpolation.

use glam::{Quat, Vec3};

/// Fixed-step accumulator. Call [`FixedStep::advance`] once per rendered frame
/// with the real frame time, run the physics step that many times, then render
/// with [`FixedStep::alpha`] to interpolate between the last two states.
#[derive(Clone, Copy, Debug)]
pub struct FixedStep {
    dt: f32,
    accumulator: f32,
    /// Upper bound of steps per frame (prevents the "spiral of death").
    pub max_steps: u32,
    total_steps: u64,
}

impl FixedStep {
    /// New accumulator at `hz` steps per second (clamped to 10..=1000 Hz).
    pub fn new(hz: f32) -> Self {
        let hz = if hz.is_finite() { hz.clamp(10.0, 1000.0) } else { 60.0 };
        Self { dt: 1.0 / hz, accumulator: 0.0, max_steps: 5, total_steps: 0 }
    }

    /// Fixed step length in seconds.
    #[inline]
    pub fn dt(&self) -> f32 {
        self.dt
    }

    /// Feed one frame's real elapsed time; returns how many fixed steps to run.
    /// Time beyond `max_steps · dt` is dropped (the simulation slows down
    /// instead of freezing the game).
    pub fn advance(&mut self, frame_dt: f32) -> u32 {
        let frame_dt = if frame_dt.is_finite() { frame_dt.clamp(0.0, 0.25) } else { 0.0 };
        self.accumulator += frame_dt;
        let mut steps = 0u32;
        while self.accumulator >= self.dt && steps < self.max_steps {
            self.accumulator -= self.dt;
            steps += 1;
        }
        if steps == self.max_steps && self.accumulator >= self.dt {
            // Drop the backlog, keep the fractional part for smooth alpha.
            self.accumulator %= self.dt;
        }
        self.total_steps += steps as u64;
        steps
    }

    /// Interpolation factor in `[0, 1)` between the previous and current state.
    #[inline]
    pub fn alpha(&self) -> f32 {
        (self.accumulator / self.dt).clamp(0.0, 0.999_999)
    }

    /// Total number of fixed steps produced so far.
    #[inline]
    pub fn total_steps(&self) -> u64 {
        self.total_steps
    }

    /// Clear the accumulator (e.g. after a teleport or pause).
    pub fn reset(&mut self) {
        self.accumulator = 0.0;
    }
}

impl Default for FixedStep {
    fn default() -> Self {
        Self::new(60.0)
    }
}

/// Position + orientation snapshot used for interpolation.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pose {
    pub pos: Vec3,
    pub rot: Quat,
}

impl Default for Pose {
    fn default() -> Self {
        Self { pos: Vec3::ZERO, rot: Quat::IDENTITY }
    }
}

impl Pose {
    /// Linear position / spherical rotation blend; `alpha = 0` → `self`.
    pub fn lerp(&self, next: &Pose, alpha: f32) -> Pose {
        let a = alpha.clamp(0.0, 1.0);
        Pose { pos: self.pos.lerp(next.pos, a), rot: self.rot.slerp(next.rot, a).normalize() }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sixty_steps_per_second_with_jittery_frames() {
        let mut fs = FixedStep::new(60.0);
        let frames = [0.016, 0.017, 0.0165, 0.02, 0.012, 0.0167];
        let mut t = 0.0;
        let mut steps = 0;
        let mut i = 0;
        while t < 10.0 {
            let f = frames[i % frames.len()];
            t += f;
            steps += fs.advance(f);
            assert!((0.0..1.0).contains(&fs.alpha()));
            i += 1;
        }
        let expected = (t * 60.0) as i64;
        assert!((steps as i64 - expected).abs() <= 1, "steps {steps} expected {expected}");
    }

    #[test]
    fn spiral_of_death_is_clamped() {
        let mut fs = FixedStep::new(60.0);
        let n = fs.advance(1.0); // a one-second hitch
        assert_eq!(n, fs.max_steps);
        assert!(fs.alpha() < 1.0);
        // The next normal frame must not run a huge backlog.
        assert!(fs.advance(1.0 / 60.0) <= 2);
    }

    #[test]
    fn non_finite_frame_time_is_ignored() {
        let mut fs = FixedStep::new(60.0);
        assert_eq!(fs.advance(f32::NAN), 0);
        assert_eq!(fs.advance(f32::INFINITY), 0);
        assert_eq!(fs.advance(-1.0), 0);
    }

    #[test]
    fn pose_interpolation() {
        let a = Pose { pos: Vec3::ZERO, rot: Quat::IDENTITY };
        let b = Pose { pos: Vec3::new(2.0, 0.0, 0.0), rot: Quat::from_rotation_y(1.0) };
        let m = a.lerp(&b, 0.5);
        assert!((m.pos.x - 1.0).abs() < 1e-6);
        let (axis, ang) = m.rot.to_axis_angle();
        assert!((ang - 0.5).abs() < 1e-4 && axis.y > 0.99);
    }
}
