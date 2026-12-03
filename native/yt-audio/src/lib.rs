//! # yt-audio — real-time procedural audio for Yedi Tepe Istanbul
//!
//! Everything is synthesized; no `.wav`/`.mp3` assets are used.
//!
//! * **Engine** — 4-cylinder harmonic stack + combustion pulses driven by an
//!   automatic 6-speed [`Gearbox`] (rpm from `speed_ms`/`throttle`), through a
//!   resonant low-pass "exhaust" filter.
//! * **Tyres** — band-passed squeal on handbrake, hard cornering or hard braking.
//! * **Horn** — two-tone 400 Hz + 500 Hz Istanbul car horn ([`AudioEngine::trigger_horn`]).
//! * **Door** — latch click + body thump ([`AudioEngine::trigger_door_sfx`]).
//! * **Footsteps** — cadence synced to `walking_speed` (walk → run).
//! * **Ambience** — city hum, Bosphorus waves and wind scaled by `near_water_01`,
//!   plus rare distant ferry whistles and seagull calls.
//!
//! The game thread writes parameters into lock-free atomics; the audio callback
//! owns the synthesizer and never locks or allocates. If no output device exists
//! (or the backend fails in any way) [`AudioEngine::new`] returns `None`.

mod dsp;
mod synth;

pub use synth::Gearbox;

use dsp::AtomicF32;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc;
use std::thread::JoinHandle;

/// Per-frame game state consumed by the synthesizer.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct AudioFrame {
    /// Player is driving a car (engine + tyre layers active, footsteps muted).
    pub in_car: bool,
    /// Vehicle speed in m/s (sign ignored).
    pub speed_ms: f32,
    /// Accelerator pedal `0..1`.
    pub throttle: f32,
    /// Foot brake pressed.
    pub braking: bool,
    /// Handbrake pulled (drift squeal above ~3 m/s).
    pub handbrake: bool,
    /// Absolute steering input `0..1` (squeal when > 0.45 above ~12 m/s).
    pub steer_abs: f32,
    /// Pedestrian ground speed in m/s (walk ≈ 1.4, run ≈ 5).
    pub walking_speed: f32,
    /// Proximity to sea `0..1` (Bosphorus waves, wind, ferries, gulls).
    pub near_water_01: f32,
    /// Game paused: everything fades to silence.
    pub paused: bool,
}

/// Lock-free parameter block shared between the game thread and the audio callback.
#[derive(Debug)]
pub(crate) struct Shared {
    in_car: AtomicBool,
    speed: AtomicF32,
    throttle: AtomicF32,
    braking: AtomicBool,
    handbrake: AtomicBool,
    steer_abs: AtomicF32,
    walking_speed: AtomicF32,
    near_water: AtomicF32,
    paused: AtomicBool,
    pub(crate) master: AtomicF32,
    pub(crate) muted: AtomicBool,
    pub(crate) horn_count: AtomicU32,
    pub(crate) door_count: AtomicU32,
    // telemetry written by the audio thread
    pub(crate) rpm: AtomicF32,
    pub(crate) gear: AtomicU32,
}

impl Default for Shared {
    fn default() -> Self {
        Self {
            in_car: AtomicBool::new(false),
            speed: AtomicF32::new(0.0),
            throttle: AtomicF32::new(0.0),
            braking: AtomicBool::new(false),
            handbrake: AtomicBool::new(false),
            steer_abs: AtomicF32::new(0.0),
            walking_speed: AtomicF32::new(0.0),
            near_water: AtomicF32::new(0.0),
            paused: AtomicBool::new(false),
            master: AtomicF32::new(0.8),
            muted: AtomicBool::new(false),
            horn_count: AtomicU32::new(0),
            door_count: AtomicU32::new(0),
            rpm: AtomicF32::new(Gearbox::IDLE),
            gear: AtomicU32::new(1),
        }
    }
}

impl Shared {
    fn store(&self, f: &AudioFrame) {
        use dsp::sane;
        let r = Ordering::Relaxed;
        self.in_car.store(f.in_car, r);
        self.speed.store(sane(f.speed_ms.abs(), 0.0, 150.0, 0.0));
        self.throttle.store(sane(f.throttle, 0.0, 1.0, 0.0));
        self.braking.store(f.braking, r);
        self.handbrake.store(f.handbrake, r);
        self.steer_abs.store(sane(f.steer_abs.abs(), 0.0, 1.0, 0.0));
        self.walking_speed.store(sane(f.walking_speed.abs(), 0.0, 12.0, 0.0));
        self.near_water.store(sane(f.near_water_01, 0.0, 1.0, 0.0));
        self.paused.store(f.paused, r);
    }

    pub(crate) fn snapshot(&self) -> AudioFrame {
        let r = Ordering::Relaxed;
        AudioFrame {
            in_car: self.in_car.load(r),
            speed_ms: self.speed.load(),
            throttle: self.throttle.load(),
            braking: self.braking.load(r),
            handbrake: self.handbrake.load(r),
            steer_abs: self.steer_abs.load(),
            walking_speed: self.walking_speed.load(),
            near_water_01: self.near_water.load(),
            paused: self.paused.load(r),
        }
    }

    fn set_master(&self, v: f32) {
        self.master.store(dsp::sane(v, 0.0, 2.0, 0.8));
    }
}

/// Cheap, cloneable, thread-safe handle to the synthesizer parameters.
#[derive(Clone, Debug)]
pub struct AudioControls(Arc<Shared>);

impl AudioControls {
    fn new() -> Self {
        Self(Arc::new(Shared::default()))
    }
    /// Publishes the current game state (call once per frame).
    pub fn update_state(&self, frame: AudioFrame) {
        self.0.store(&frame);
    }
    /// Master volume, `0..=2` (1.0 = unity). Values are clamped; NaN is ignored.
    pub fn set_master_volume(&self, v: f32) {
        self.0.set_master(v);
    }
    pub fn set_muted(&self, muted: bool) {
        self.0.muted.store(muted, Ordering::Relaxed);
    }
    /// Starts (or restarts) a 0.55 s two-tone horn blast.
    pub fn trigger_horn(&self) {
        self.0.horn_count.fetch_add(1, Ordering::Relaxed);
    }
    /// Plays a short mechanical door-close sound.
    pub fn trigger_door_sfx(&self) {
        self.0.door_count.fetch_add(1, Ordering::Relaxed);
    }
    /// Engine rpm as last computed by the audio thread (for a HUD tachometer).
    pub fn engine_rpm(&self) -> f32 {
        self.0.rpm.load()
    }
    /// Current automatic-gearbox gear `1..=6` as last computed by the audio thread.
    pub fn gear(&self) -> u32 {
        self.0.gear.load(Ordering::Relaxed)
    }
}

/// Live audio output on the default device (cpal). `Send + Sync`; dropping it
/// stops the stream and joins the audio thread.
pub struct AudioEngine {
    controls: AudioControls,
    sample_rate: u32,
    channels: u16,
    stop: Option<mpsc::Sender<()>>,
    thread: Option<JoinHandle<()>>,
}

impl std::fmt::Debug for AudioEngine {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AudioEngine").field("sample_rate", &self.sample_rate).field("channels", &self.channels).finish()
    }
}

impl AudioEngine {
    /// Opens the default output device. Returns `None` (never panics) when there
    /// is no sound card or the backend fails to start.
    pub fn new() -> Option<Self> {
        let controls = AudioControls::new();
        let shared = controls.0.clone();
        let (ready_tx, ready_rx) = mpsc::sync_channel::<Option<(u32, u16)>>(1);
        let (stop_tx, stop_rx) = mpsc::channel::<()>();
        let thread = std::thread::Builder::new()
            .name("yt-audio".into())
            .spawn(move || {
                // The stream lives (and dies) on this thread: cpal streams are not
                // `Send` on every platform.
                let built = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| backend::open(shared)));
                match built {
                    Ok(Ok((stream, sr, ch))) => {
                        let _ = ready_tx.send(Some((sr, ch)));
                        let _ = stop_rx.recv();
                        drop(stream);
                    }
                    _ => {
                        let _ = ready_tx.send(None);
                    }
                }
            })
            .ok()?;
        match ready_rx.recv() {
            Ok(Some((sample_rate, channels))) => Some(Self { controls, sample_rate, channels, stop: Some(stop_tx), thread: Some(thread) }),
            _ => {
                let _ = thread.join();
                None
            }
        }
    }

    /// A cloneable handle usable from any thread.
    pub fn controls(&self) -> AudioControls {
        self.controls.clone()
    }
    pub fn sample_rate(&self) -> u32 {
        self.sample_rate
    }
    pub fn channels(&self) -> u16 {
        self.channels
    }
    pub fn update_state(&self, frame: AudioFrame) {
        self.controls.update_state(frame);
    }
    pub fn set_master_volume(&self, v: f32) {
        self.controls.set_master_volume(v);
    }
    pub fn set_muted(&self, muted: bool) {
        self.controls.set_muted(muted);
    }
    pub fn trigger_horn(&self) {
        self.controls.trigger_horn();
    }
    pub fn trigger_door_sfx(&self) {
        self.controls.trigger_door_sfx();
    }
    pub fn engine_rpm(&self) -> f32 {
        self.controls.engine_rpm()
    }
    pub fn gear(&self) -> u32 {
        self.controls.gear()
    }
}

impl Drop for AudioEngine {
    fn drop(&mut self) {
        if let Some(tx) = self.stop.take() {
            let _ = tx.send(());
        }
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
}

/// Device-free renderer with the exact same synthesizer, for tests, offline
/// bouncing or custom audio backends.
pub struct OfflineSynth {
    controls: AudioControls,
    synth: synth::Synth,
}

impl OfflineSynth {
    pub fn new(sample_rate: u32) -> Self {
        Self { controls: AudioControls::new(), synth: synth::Synth::new(sample_rate as f32) }
    }
    pub fn controls(&self) -> AudioControls {
        self.controls.clone()
    }
    /// Fills interleaved `out` with `channels` channels.
    pub fn render(&mut self, out: &mut [f32], channels: usize) {
        self.synth.render(&self.controls.0, out, channels);
    }
    /// Footsteps triggered so far (diagnostics).
    pub fn steps_played(&self) -> u32 {
        self.synth.steps_played
    }
    /// Distant ferry whistles triggered so far (diagnostics).
    pub fn whistles_played(&self) -> u32 {
        self.synth.whistles_played
    }
    /// Seagull calls triggered so far (diagnostics).
    pub fn gulls_played(&self) -> u32 {
        self.synth.gulls_played
    }
}

mod backend {
    use super::Shared;
    use crate::synth::Synth;
    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
    use cpal::{FromSample, SampleFormat, SizedSample};
    use std::sync::Arc;

    pub(super) type Opened = (cpal::Stream, u32, u16);

    pub(super) fn open(shared: Arc<Shared>) -> Result<Opened, String> {
        let host = cpal::default_host();
        let device = host.default_output_device().ok_or("no output device")?;
        let cfg = device.default_output_config().map_err(|e| e.to_string())?;
        let sr = cfg.sample_rate().0;
        let ch = cfg.channels();
        let fmt = cfg.sample_format();
        let config: cpal::StreamConfig = cfg.into();
        let stream = match fmt {
            SampleFormat::F32 => build::<f32>(&device, &config, shared, sr, ch),
            SampleFormat::F64 => build::<f64>(&device, &config, shared, sr, ch),
            SampleFormat::I16 => build::<i16>(&device, &config, shared, sr, ch),
            SampleFormat::I32 => build::<i32>(&device, &config, shared, sr, ch),
            SampleFormat::U16 => build::<u16>(&device, &config, shared, sr, ch),
            SampleFormat::U8 => build::<u8>(&device, &config, shared, sr, ch),
            SampleFormat::I8 => build::<i8>(&device, &config, shared, sr, ch),
            other => Err(format!("unsupported sample format {other:?}")),
        }?;
        stream.play().map_err(|e| e.to_string())?;
        Ok((stream, sr, ch))
    }

    fn build<T>(device: &cpal::Device, config: &cpal::StreamConfig, shared: Arc<Shared>, sr: u32, ch: u16) -> Result<cpal::Stream, String>
    where
        T: SizedSample + FromSample<f32>,
    {
        let mut synth = Synth::new(sr as f32);
        let channels = ch as usize;
        // Pre-sized scratch; grows at most once if the backend changes buffer size.
        let mut scratch: Vec<f32> = vec![0.0; 8192];
        device
            .build_output_stream(
                config,
                move |data: &mut [T], _: &cpal::OutputCallbackInfo| {
                    if scratch.len() < data.len() {
                        scratch.resize(data.len(), 0.0);
                    }
                    let buf = &mut scratch[..data.len()];
                    synth.render(&shared, buf, channels);
                    for (d, s) in data.iter_mut().zip(buf.iter()) {
                        *d = T::from_sample(*s);
                    }
                },
                |_err| {},
                None,
            )
            .map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SR: u32 = 48_000;

    fn render(s: &mut OfflineSynth, secs: f32) -> Vec<f32> {
        let n = (secs * SR as f32) as usize;
        let mut buf = vec![0.0f32; n * 2];
        s.render(&mut buf, 2);
        buf
    }

    fn mono(buf: &[f32]) -> Vec<f32> {
        buf.chunks(2).map(|c| (c[0] + c[1]) * 0.5).collect()
    }

    fn rms(buf: &[f32]) -> f32 {
        if buf.is_empty() {
            return 0.0;
        }
        (buf.iter().map(|x| (*x as f64) * (*x as f64)).sum::<f64>() / buf.len() as f64).sqrt() as f32
    }

    /// Normalised Goertzel magnitude at `hz`.
    fn goertzel(x: &[f32], hz: f32) -> f32 {
        let w = std::f32::consts::TAU * hz / SR as f32;
        let c = 2.0 * w.cos();
        let (mut s1, mut s2) = (0.0f64, 0.0f64);
        for &v in x {
            let s0 = v as f64 + c as f64 * s1 - s2;
            s2 = s1;
            s1 = s0;
        }
        let p = s1 * s1 + s2 * s2 - c as f64 * s1 * s2;
        (p.max(0.0).sqrt() / x.len() as f64) as f32
    }

    fn quiet() -> AudioFrame {
        AudioFrame::default()
    }

    #[test]
    fn output_is_finite_and_bounded_under_fuzzing() {
        let mut s = OfflineSynth::new(SR);
        let c = s.controls();
        c.set_master_volume(2.0);
        let mut rng = dsp::Rng::new(99);
        for i in 0..60 {
            c.update_state(AudioFrame {
                in_car: rng.unit() > 0.3,
                speed_ms: rng.unit() * 70.0,
                throttle: rng.unit(),
                braking: rng.unit() > 0.7,
                handbrake: rng.unit() > 0.7,
                steer_abs: rng.unit(),
                walking_speed: rng.unit() * 7.0,
                near_water_01: rng.unit(),
                paused: false,
            });
            if i % 7 == 0 {
                c.trigger_horn();
            }
            if i % 11 == 0 {
                c.trigger_door_sfx();
            }
            for v in render(&mut s, 0.05) {
                assert!(v.is_finite());
                assert!((-1.0..=1.0).contains(&v));
            }
        }
        // Garbage input must be sanitised, not propagated.
        c.update_state(AudioFrame { speed_ms: f32::NAN, throttle: f32::INFINITY, steer_abs: -5.0, near_water_01: f32::NAN, in_car: true, ..quiet() });
        c.set_master_volume(f32::NAN);
        for v in render(&mut s, 0.2) {
            assert!(v.is_finite() && v.abs() <= 1.0);
        }
    }

    #[test]
    fn mono_and_multichannel_layouts() {
        let mut s = OfflineSynth::new(SR);
        s.controls().update_state(AudioFrame { near_water_01: 1.0, ..quiet() });
        let mut m = vec![0.0f32; 4800];
        s.render(&mut m, 1);
        assert!(rms(&m) > 0.0);
        let mut six = vec![0.0f32; 4800 * 6];
        s.render(&mut six, 6);
        for f in six.chunks(6) {
            assert!((f[2] - (f[0] + f[1]) * 0.5).abs() < 1e-6);
        }
    }

    #[test]
    fn muted_and_paused_fade_to_silence() {
        let mut s = OfflineSynth::new(SR);
        let c = s.controls();
        c.update_state(AudioFrame { in_car: true, speed_ms: 20.0, throttle: 1.0, near_water_01: 1.0, ..quiet() });
        assert!(rms(&render(&mut s, 0.5)) > 0.005);
        c.set_muted(true);
        render(&mut s, 0.2);
        assert!(rms(&render(&mut s, 0.2)) < 1e-4);
        c.set_muted(false);
        c.update_state(AudioFrame { in_car: true, speed_ms: 20.0, throttle: 1.0, near_water_01: 1.0, paused: true, ..quiet() });
        render(&mut s, 0.2);
        assert!(rms(&render(&mut s, 0.2)) < 1e-4);
        c.set_master_volume(0.0);
        c.update_state(AudioFrame { in_car: true, speed_ms: 20.0, throttle: 1.0, ..quiet() });
        render(&mut s, 0.2);
        assert!(rms(&render(&mut s, 0.2)) < 1e-4);
    }

    #[test]
    fn horn_is_two_tone_400_and_500_hz() {
        let mut s = OfflineSynth::new(SR);
        let c = s.controls();
        c.update_state(quiet());
        render(&mut s, 0.1);
        c.trigger_horn();
        let x = mono(&render(&mut s, 0.4));
        let seg = &x[2400..16800];
        let f400 = goertzel(seg, 400.0);
        let f500 = goertzel(seg, 500.0);
        let f450 = goertzel(seg, 450.0);
        let f630 = goertzel(seg, 630.0);
        assert!(f400 > 8.0 * f450 && f500 > 8.0 * f450, "400={f400} 500={f500} 450={f450}");
        assert!(f400 > 8.0 * f630 && f500 > 8.0 * f630);
        // ...and it stops by itself.
        render(&mut s, 0.4);
        let after = mono(&render(&mut s, 0.3));
        assert!(goertzel(&after, 400.0) < f400 * 0.02);
    }

    #[test]
    fn door_sfx_is_a_short_transient() {
        let mut s = OfflineSynth::new(SR);
        let c = s.controls();
        c.update_state(quiet());
        let base = rms(&render(&mut s, 0.3));
        c.trigger_door_sfx();
        let hit = rms(&render(&mut s, 0.15));
        render(&mut s, 0.4);
        let tail = rms(&render(&mut s, 0.3));
        assert!(hit > base * 4.0, "door {hit} vs base {base}");
        assert!(tail < base * 1.5 + 1e-4);
    }

    #[test]
    fn gearbox_shifts_up_and_down() {
        let mut g = Gearbox::default();
        let dt = 1.0 / 60.0;
        let mut last_gear = 1;
        for i in 0..1800 {
            let speed = i as f32 * 0.025; // 0 → 45 m/s
            g.update(dt, speed, 1.0);
            assert!(g.gear >= last_gear, "no downshift while accelerating hard");
            assert!(g.rpm >= Gearbox::IDLE * 0.5 && g.rpm <= Gearbox::REDLINE);
            last_gear = g.gear;
        }
        // Full throttle holds revs high: at least 4th at 45 m/s.
        assert!(g.gear >= 4, "top speed gear {}", g.gear);
        // Relaxed cruising at motorway speed settles into a tall gear.
        for _ in 0..600 {
            g.update(dt, 30.0, 0.25);
        }
        assert!(g.gear >= 5, "cruise gear {}", g.gear);
        assert!(g.rpm < 3200.0, "cruise rpm {}", g.rpm);
        for _ in 0..600 {
            g.update(dt, 8.0, 0.0);
        }
        assert!(g.gear <= 3, "downshift at 8 m/s, gear {}", g.gear);
        for _ in 0..120 {
            g.update(dt, 0.0, 0.0);
        }
        assert_eq!(g.gear, 1);
        assert!((g.rpm - Gearbox::IDLE).abs() < 60.0);
        // Launch: clutch slip lets revs rise above idle while stationary.
        for _ in 0..60 {
            g.update(dt, 0.0, 1.0);
        }
        assert!(g.rpm > 2500.0);
    }

    #[test]
    fn engine_tracks_speed_and_is_silent_on_foot() {
        let mut s = OfflineSynth::new(SR);
        let c = s.controls();
        c.update_state(AudioFrame { in_car: true, speed_ms: 0.0, throttle: 0.0, ..quiet() });
        let idle = rms(&render(&mut s, 1.0));
        let idle_rpm = c.engine_rpm();
        c.update_state(AudioFrame { in_car: true, speed_ms: 25.0, throttle: 1.0, ..quiet() });
        let fast = rms(&render(&mut s, 1.0));
        assert!(c.engine_rpm() > idle_rpm + 1000.0, "rpm {} vs {}", c.engine_rpm(), idle_rpm);
        assert!(c.gear() >= 2);
        assert!(fast > idle, "fast {fast} idle {idle}");
        c.update_state(quiet());
        render(&mut s, 1.5);
        let walk = rms(&render(&mut s, 0.5));
        assert!(walk < idle * 0.6, "engine should fade out on foot: {walk} vs {idle}");
    }

    fn highband(x: &[f32]) -> f32 {
        let mut hp = dsp::Biquad::highpass(SR as f32, 900.0, 0.707);
        let y: Vec<f32> = x.iter().map(|v| hp.process(*v)).collect();
        rms(&y[4800..])
    }

    #[test]
    fn tyre_squeal_on_handbrake_and_hard_cornering() {
        let mut s = OfflineSynth::new(SR);
        let c = s.controls();
        let cruise = AudioFrame { in_car: true, speed_ms: 22.0, throttle: 0.3, ..quiet() };
        c.update_state(cruise);
        render(&mut s, 0.5);
        let calm = highband(&mono(&render(&mut s, 0.6)));
        c.update_state(AudioFrame { handbrake: true, ..cruise });
        let drift = highband(&mono(&render(&mut s, 0.6)));
        c.update_state(AudioFrame { steer_abs: 1.0, ..cruise });
        render(&mut s, 0.2);
        let corner = highband(&mono(&render(&mut s, 0.6)));
        assert!(drift > calm * 2.0, "drift {drift} calm {calm}");
        assert!(corner > calm * 2.0, "corner {corner} calm {calm}");
        // No squeal when crawling with the handbrake.
        c.update_state(AudioFrame { in_car: true, speed_ms: 1.0, handbrake: true, ..quiet() });
        render(&mut s, 0.5);
        let crawl = highband(&mono(&render(&mut s, 0.6)));
        assert!(crawl < drift * 0.3);
    }

    #[test]
    fn footsteps_follow_walking_cadence() {
        let mut s = OfflineSynth::new(SR);
        let c = s.controls();
        c.update_state(quiet());
        let still = rms(&render(&mut s, 1.0));
        assert_eq!(s.steps_played(), 0);
        c.update_state(AudioFrame { walking_speed: 1.4, ..quiet() });
        let walk = rms(&render(&mut s, 4.0));
        let walk_steps = s.steps_played();
        let expected = (1.45 + 0.38 * 1.4) * 4.0;
        assert!((walk_steps as f32 - expected).abs() <= 1.5, "{walk_steps} vs {expected}");
        assert!(walk > still);
        c.update_state(AudioFrame { walking_speed: 5.0, ..quiet() });
        render(&mut s, 4.0);
        let run_steps = s.steps_played() - walk_steps;
        assert!(run_steps > walk_steps, "running cadence must be faster");
        // No footsteps while driving.
        let before = s.steps_played();
        c.update_state(AudioFrame { in_car: true, walking_speed: 3.0, ..quiet() });
        render(&mut s, 2.0);
        assert_eq!(s.steps_played(), before);
    }

    #[test]
    fn bosphorus_ambience_grows_near_water() {
        let mut land = OfflineSynth::new(SR);
        land.controls().update_state(AudioFrame { near_water_01: 0.0, ..quiet() });
        render(&mut land, 3.0);
        let a = rms(&render(&mut land, 6.0));
        let mut sea = OfflineSynth::new(SR);
        sea.controls().update_state(AudioFrame { near_water_01: 1.0, ..quiet() });
        render(&mut sea, 3.0);
        let b = rms(&render(&mut sea, 6.0));
        assert!(a > 0.0);
        assert!(b > a * 1.5, "sea {b} land {a}");
    }

    #[test]
    fn ferry_whistle_and_gulls_eventually_play_near_water() {
        let mut s = OfflineSynth::new(SR);
        s.controls().update_state(AudioFrame { near_water_01: 1.0, ..quiet() });
        // Up to ~3 minutes of simulated time; look for whistle energy at its fundamental.
        let mut heard_whistle = false;
        let mut gull_band = Vec::new();
        let mut quiet_band = Vec::new();
        for _ in 0..180 {
            let g0 = s.gulls_played();
            let x = mono(&render(&mut s, 1.0));
            if goertzel(&x, 140.0) > 2e-3 || goertzel(&x, 144.0) > 2e-3 {
                heard_whistle = true;
            }
            let mut bp = dsp::Biquad::bandpass(SR as f32, 1800.0, 1.5);
            let band = rms(&x.iter().map(|v| bp.process(*v)).collect::<Vec<_>>()[2400..]);
            if s.gulls_played() > g0 { gull_band.push(band) } else { quiet_band.push(band) }
            if heard_whistle && gull_band.len() >= 2 && quiet_band.len() >= 5 {
                break;
            }
        }
        assert!(heard_whistle && s.whistles_played() > 0, "no ferry whistle");
        assert!(!gull_band.is_empty(), "no gull");
        let loud = gull_band.iter().cloned().fold(0.0f32, f32::max);
        let mut q = quiet_band.clone();
        q.sort_by(f32::total_cmp);
        let median = q[q.len() / 2];
        assert!(loud > median * 1.3, "gull band {loud} vs median {median}");
        // Far from the sea nothing is scheduled to play.
        let mut land = OfflineSynth::new(SR);
        land.controls().update_state(quiet());
        render(&mut land, 120.0);
        assert_eq!(land.whistles_played() + land.gulls_played(), 0);
    }

    #[test]
    fn controls_are_send_sync_and_engine_new_never_panics() {
        fn assert_send_sync<T: Send + Sync>() {}
        assert_send_sync::<AudioControls>();
        assert_send_sync::<AudioEngine>();
        // Either a device exists or we get None — both are fine, panicking is not.
        if let Some(e) = AudioEngine::new() {
            assert!(e.sample_rate() >= 8000);
            e.set_master_volume(0.0);
            e.update_state(AudioFrame { near_water_01: 0.5, ..quiet() });
            e.trigger_horn();
            e.trigger_door_sfx();
            e.set_muted(true);
            drop(e);
        }
    }
}
