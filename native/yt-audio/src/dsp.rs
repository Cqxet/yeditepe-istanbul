//! Small allocation-free DSP building blocks used by the real-time synthesizer.

use std::f32::consts::{PI, TAU};
use std::sync::atomic::{AtomicU32, Ordering};

/// Lock-free `f32` cell (bit-cast over `AtomicU32`, relaxed ordering: every
/// parameter is independent and read once per control block).
#[derive(Debug, Default)]
pub struct AtomicF32(AtomicU32);

impl AtomicF32 {
    pub fn new(v: f32) -> Self {
        Self(AtomicU32::new(v.to_bits()))
    }
    #[inline]
    pub fn load(&self) -> f32 {
        f32::from_bits(self.0.load(Ordering::Relaxed))
    }
    #[inline]
    pub fn store(&self, v: f32) {
        self.0.store(v.to_bits(), Ordering::Relaxed);
    }
}

/// Replaces NaN/inf with `fallback` and clamps into `[lo, hi]`.
#[inline]
pub fn sane(v: f32, lo: f32, hi: f32, fallback: f32) -> f32 {
    if v.is_finite() { v.clamp(lo, hi) } else { fallback }
}

/// Fast deterministic xorshift32 noise source.
#[derive(Clone, Debug)]
pub struct Rng(u32);

impl Rng {
    pub fn new(seed: u32) -> Self {
        Self(seed.max(1))
    }
    #[inline]
    pub fn next_u32(&mut self) -> u32 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.0 = x;
        x
    }
    /// Uniform in `[0, 1)`.
    #[inline]
    pub fn unit(&mut self) -> f32 {
        (self.next_u32() >> 8) as f32 * (1.0 / 16_777_216.0)
    }
    /// Uniform white noise in `[-1, 1)`.
    #[inline]
    pub fn bipolar(&mut self) -> f32 {
        self.unit() * 2.0 - 1.0
    }
}

/// One-pole smoother / low-pass: `y += (x - y) * k`.
#[derive(Clone, Copy, Debug)]
pub struct OnePole {
    pub y: f32,
    k: f32,
}

impl OnePole {
    pub fn new(initial: f32) -> Self {
        Self { y: initial, k: 1.0 }
    }
    /// Time constant `tau` seconds when ticked at `rate` Hz.
    pub fn set_tau(&mut self, tau: f32, rate: f32) {
        self.k = if tau <= 0.0 { 1.0 } else { 1.0 - (-1.0 / (tau * rate)).exp() };
    }
    /// Cutoff in Hz when ticked at `rate` Hz.
    pub fn set_cutoff(&mut self, hz: f32, rate: f32) {
        self.k = 1.0 - (-TAU * hz.max(0.1) / rate).exp();
    }
    #[inline]
    pub fn tick(&mut self, x: f32) -> f32 {
        self.y += (x - self.y) * self.k;
        self.y
    }
}

/// RBJ biquad (transposed direct form II).
#[derive(Clone, Copy, Debug)]
pub struct Biquad {
    b0: f32,
    b1: f32,
    b2: f32,
    a1: f32,
    a2: f32,
    z1: f32,
    z2: f32,
}

impl Default for Biquad {
    fn default() -> Self {
        Self { b0: 1.0, b1: 0.0, b2: 0.0, a1: 0.0, a2: 0.0, z1: 0.0, z2: 0.0 }
    }
}

impl Biquad {
    fn prep(sr: f32, f: f32, q: f32) -> (f32, f32) {
        let f = f.clamp(10.0, sr * 0.45);
        let w = TAU * f / sr;
        let alpha = w.sin() / (2.0 * q.max(0.05));
        (w.cos(), alpha)
    }

    fn set(&mut self, b0: f32, b1: f32, b2: f32, a0: f32, a1: f32, a2: f32) {
        let inv = 1.0 / a0;
        self.b0 = b0 * inv;
        self.b1 = b1 * inv;
        self.b2 = b2 * inv;
        self.a1 = a1 * inv;
        self.a2 = a2 * inv;
    }

    pub fn lowpass(sr: f32, f: f32, q: f32) -> Self {
        let mut b = Self::default();
        b.set_lowpass(sr, f, q);
        b
    }
    pub fn bandpass(sr: f32, f: f32, q: f32) -> Self {
        let mut b = Self::default();
        b.set_bandpass(sr, f, q);
        b
    }
    pub fn highpass(sr: f32, f: f32, q: f32) -> Self {
        let mut b = Self::default();
        b.set_highpass(sr, f, q);
        b
    }

    pub fn set_lowpass(&mut self, sr: f32, f: f32, q: f32) {
        let (c, a) = Self::prep(sr, f, q);
        self.set((1.0 - c) * 0.5, 1.0 - c, (1.0 - c) * 0.5, 1.0 + a, -2.0 * c, 1.0 - a);
    }
    /// Band-pass with 0 dB peak gain.
    pub fn set_bandpass(&mut self, sr: f32, f: f32, q: f32) {
        let (c, a) = Self::prep(sr, f, q);
        self.set(a, 0.0, -a, 1.0 + a, -2.0 * c, 1.0 - a);
    }
    pub fn set_highpass(&mut self, sr: f32, f: f32, q: f32) {
        let (c, a) = Self::prep(sr, f, q);
        self.set((1.0 + c) * 0.5, -(1.0 + c), (1.0 + c) * 0.5, 1.0 + a, -2.0 * c, 1.0 - a);
    }

    #[inline]
    pub fn process(&mut self, x: f32) -> f32 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        // Flush denormals / recover from any numerical blow-up.
        if !self.z1.is_finite() || !self.z2.is_finite() {
            self.z1 = 0.0;
            self.z2 = 0.0;
            return 0.0;
        }
        y
    }
}

/// Phase accumulator oscillator, phase in `[0, 1)`.
#[derive(Clone, Copy, Debug, Default)]
pub struct Phasor(pub f32);

impl Phasor {
    /// Advances by `hz / sr` and returns the phase *before* advancing.
    #[inline]
    pub fn step(&mut self, hz: f32, sr: f32) -> f32 {
        let p = self.0;
        self.0 += hz / sr;
        if self.0 >= 1.0 {
            self.0 -= self.0.floor();
        }
        p
    }
    #[inline]
    pub fn sin(&mut self, hz: f32, sr: f32) -> f32 {
        (self.step(hz, sr) * TAU).sin()
    }
    /// Naive saw in `[-1, 1)` (only used below ~1 kHz and always low-passed).
    #[inline]
    pub fn saw(&mut self, hz: f32, sr: f32) -> f32 {
        self.step(hz, sr) * 2.0 - 1.0
    }
    /// Triangle in `[-1, 1]`.
    #[inline]
    pub fn tri(&mut self, hz: f32, sr: f32) -> f32 {
        let p = self.step(hz, sr);
        1.0 - 4.0 * (p - 0.5).abs()
    }
}

/// Smooth saturating limiter (Padé tanh approximation), output always in `[-1, 1]`.
#[inline]
pub fn soft_clip(x: f32) -> f32 {
    if !x.is_finite() {
        return 0.0;
    }
    if x >= 3.0 {
        return 1.0;
    }
    if x <= -3.0 {
        return -1.0;
    }
    let x2 = x * x;
    (x * (27.0 + x2) / (27.0 + 9.0 * x2)).clamp(-1.0, 1.0)
}

/// Raised half-sine window `sin(pi * t)` for `t` in `[0, 1]`, zero outside.
#[inline]
pub fn half_sine(t: f32) -> f32 {
    if (0.0..=1.0).contains(&t) { (PI * t).sin() } else { 0.0 }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn atomic_f32_roundtrip() {
        let a = AtomicF32::new(1.25);
        assert_eq!(a.load(), 1.25);
        a.store(-3.5);
        assert_eq!(a.load(), -3.5);
    }

    #[test]
    fn rng_is_bounded_and_roughly_zero_mean() {
        let mut r = Rng::new(7);
        let mut sum = 0.0f64;
        for _ in 0..100_000 {
            let v = r.bipolar();
            assert!((-1.0..1.0).contains(&v));
            sum += v as f64;
        }
        assert!((sum / 100_000.0).abs() < 0.02);
    }

    #[test]
    fn soft_clip_bounds_and_identity_near_zero() {
        for i in -1000..=1000 {
            let x = i as f32 * 0.01;
            let y = soft_clip(x);
            assert!((-1.0..=1.0).contains(&y));
        }
        assert!((soft_clip(0.05) - 0.05).abs() < 1e-3);
        assert_eq!(soft_clip(f32::NAN), 0.0);
    }

    fn tone_gain(mut f: Biquad, hz: f32, sr: f32) -> f32 {
        let mut ph = Phasor::default();
        let mut peak = 0.0f32;
        for i in 0..(sr as usize) {
            let y = f.process(ph.sin(hz, sr));
            if i > sr as usize / 2 {
                peak = peak.max(y.abs());
            }
        }
        peak
    }

    #[test]
    fn biquad_responses() {
        let sr = 48_000.0;
        assert!(tone_gain(Biquad::lowpass(sr, 500.0, 0.707), 100.0, sr) > 0.9);
        assert!(tone_gain(Biquad::lowpass(sr, 500.0, 0.707), 5000.0, sr) < 0.05);
        assert!(tone_gain(Biquad::highpass(sr, 2000.0, 0.707), 100.0, sr) < 0.01);
        let bp = tone_gain(Biquad::bandpass(sr, 1000.0, 4.0), 1000.0, sr);
        assert!((bp - 1.0).abs() < 0.05, "bandpass peak {bp}");
        assert!(tone_gain(Biquad::bandpass(sr, 1000.0, 4.0), 150.0, sr) < 0.1);
    }

    #[test]
    fn one_pole_converges() {
        let mut p = OnePole::new(0.0);
        p.set_tau(0.01, 1000.0);
        for _ in 0..200 {
            p.tick(1.0);
        }
        assert!((p.y - 1.0).abs() < 1e-3);
    }
}
