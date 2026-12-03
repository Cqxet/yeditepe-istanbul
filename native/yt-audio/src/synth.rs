//! The real-time synthesizer: owned exclusively by the audio callback, reads the
//! lock-free [`Shared`] parameters once per control block and never allocates.

use crate::dsp::{Biquad, OnePole, Phasor, Rng, half_sine, sane, soft_clip};
use crate::{AudioFrame, Shared};
use std::f32::consts::TAU;
use std::sync::atomic::Ordering;

/// Parameters (gearbox, filters, smoothers) are refreshed every `CTRL` frames.
const CTRL: usize = 32;

// ------------------------------------------------------------------ gearbox

/// Simple automatic 6-speed gearbox + engine speed model.
#[derive(Clone, Debug)]
pub struct Gearbox {
    /// Current gear, `1..=6`.
    pub gear: u32,
    /// Smoothed engine speed in revolutions per minute.
    pub rpm: f32,
    shift_timer: f32,
}

impl Default for Gearbox {
    fn default() -> Self {
        Self { gear: 1, rpm: Self::IDLE, shift_timer: 0.0 }
    }
}

impl Gearbox {
    pub const RATIOS: [f32; 6] = [3.55, 2.10, 1.45, 1.10, 0.88, 0.72];
    pub const FINAL_DRIVE: f32 = 3.9;
    pub const WHEEL_RADIUS: f32 = 0.32;
    pub const IDLE: f32 = 850.0;
    pub const REDLINE: f32 = 6800.0;

    /// Engine rpm the wheels would force in `gear` at `speed_ms`.
    pub fn wheel_rpm(speed_ms: f32, gear: u32) -> f32 {
        let g = (gear.clamp(1, 6) - 1) as usize;
        speed_ms.abs() / (TAU * Self::WHEEL_RADIUS) * 60.0 * Self::RATIOS[g] * Self::FINAL_DRIVE
    }

    /// True for a short torque cut while a gear change happens.
    pub fn shifting(&self) -> bool {
        self.shift_timer > 0.0
    }

    /// Normalised engine speed in `[0, 1]` (idle .. redline).
    pub fn rpm_norm(&self) -> f32 {
        ((self.rpm - Self::IDLE) / (Self::REDLINE - Self::IDLE)).clamp(0.0, 1.0)
    }

    pub fn update(&mut self, dt: f32, speed_ms: f32, throttle: f32) {
        let s = speed_ms.abs();
        let thr = throttle.clamp(0.0, 1.0);
        if self.shift_timer > 0.0 {
            self.shift_timer -= dt;
        } else {
            let cur = Self::wheel_rpm(s, self.gear);
            let up_at = (2300.0 + thr * 3700.0).min(Self::REDLINE * 0.9);
            let down_at = 1250.0 + thr * 1400.0;
            if self.gear < 6 && cur > up_at && Self::wheel_rpm(s, self.gear + 1) > down_at + 150.0 {
                self.gear += 1;
                self.shift_timer = 0.26;
            } else if self.gear > 1 && cur < down_at && Self::wheel_rpm(s, self.gear - 1) < up_at * 0.95 {
                self.gear -= 1;
                self.shift_timer = 0.2;
            }
        }
        if s < 0.6 {
            self.gear = 1;
        }
        let wheel = Self::wheel_rpm(s, self.gear);
        // Clutch slip on launch: first gear may rev above the wheel speed.
        let launch = if self.gear == 1 { Self::IDLE + thr * 2600.0 * (1.0 - s / 9.0).clamp(0.0, 1.0) } else { 0.0 };
        let mut target = wheel.max(launch).max(Self::IDLE);
        if self.shifting() {
            // Torque cut: revs fall a little towards the next gear.
            target *= 0.97;
        }
        let target = target.min(Self::REDLINE);
        let tau = if target > self.rpm { 0.13 - 0.06 * thr } else { 0.17 };
        self.rpm += (target - self.rpm) * (1.0 - (-dt / tau).exp());
        self.rpm = sane(self.rpm, Self::IDLE * 0.5, Self::REDLINE, Self::IDLE);
    }
}

// ------------------------------------------------------------------ one-shots

/// Countdown helper for randomly scheduled ambience events.
fn next_interval(rng: &mut Rng, min_s: f32, span_s: f32) -> f32 {
    min_s + rng.unit() * span_s
}

#[derive(Clone, Debug)]
struct Step {
    t: f32,
    active: bool,
    amp: f32,
    pitch: f32,
    ph: Phasor,
    scuff: Biquad,
}

#[derive(Clone, Debug)]
struct Whistle {
    t: f32,
    active: bool,
    dur: f32,
    amp: f32,
    ph: Phasor,
}

#[derive(Clone, Debug)]
struct Gull {
    t: f32,
    active: bool,
    chirps: u32,
    amp: f32,
    base: f32,
    ph: Phasor,
}

// ------------------------------------------------------------------ synth

/// Output mixer gains (pre master volume).
const G_ENGINE: f32 = 0.30;
const G_SKID: f32 = 0.20;
const G_HORN: f32 = 0.17;
const G_DOOR: f32 = 0.55;
const G_STEP: f32 = 0.22;
const G_WAVES: f32 = 0.30;
const G_WIND: f32 = 0.07;
const G_CITY: f32 = 0.05;
const G_WHISTLE: f32 = 0.085;
const G_GULL: f32 = 0.07;

pub(crate) struct Synth {
    sr: f32,
    ctrl_left: usize,
    rng: Rng,
    rng_r: Rng,
    frame: AudioFrame,
    master: OnePole,
    master_target: f32,
    pub(crate) gearbox: Gearbox,

    // engine
    eng_on: OnePole,
    eng_load: OnePole,
    eng_hz: OnePole,
    eng_ph: [Phasor; 5],
    eng_lp: Biquad,
    eng_lp2: Biquad,
    eng_body: Biquad,
    eng_gain_t: f32,
    eng_load_t: f32,
    eng_hz_t: f32,

    // tyres
    skid: OnePole,
    skid_t: f32,
    skid_bp: Biquad,
    skid_bp2: Biquad,
    skid_tone: Phasor,
    skid_lfo: Phasor,
    skid_speed: f32,

    // horn
    horn_seen: u32,
    horn_t: f32,
    horn_active: bool,
    horn_ph: [Phasor; 2],
    horn_lp: Biquad,

    // door
    door_seen: u32,
    door_t: f32,
    door_active: bool,
    door_ph: Phasor,
    door_latch: Phasor,
    door_hp: Biquad,

    // footsteps
    step_phase: f32,
    step_rate: f32,
    step: Step,
    pub(crate) steps_played: u32,
    pub(crate) whistles_played: u32,
    pub(crate) gulls_played: u32,

    // ambience
    water: OnePole,
    water_t: f32,
    amb_in_car: OnePole,
    amb_in_car_t: f32,
    wave_lp_l: Biquad,
    wave_lp_r: Biquad,
    wave_hp_l: Biquad,
    wave_hp_r: Biquad,
    wave_lfo: [Phasor; 3],
    wind_bp_l: Biquad,
    wind_bp_r: Biquad,
    wind_lfo: [Phasor; 2],
    city_lp_l: OnePole,
    city_lp_r: OnePole,
    city_lp2: Biquad,
    whistle: Whistle,
    whistle_lp: Biquad,
    whistle_timer: f32,
    gull: Gull,
    gull_timer: f32,
}

impl Synth {
    pub(crate) fn new(sample_rate: f32) -> Self {
        let sr = sane(sample_rate, 8_000.0, 384_000.0, 48_000.0);
        let ctrl_rate = sr / CTRL as f32;
        let mut rng = Rng::new(0x5954_A0D1);
        let mut master = OnePole::new(0.0);
        master.set_tau(0.02, sr);
        let mut eng_on = OnePole::new(0.0);
        eng_on.set_tau(0.25, sr);
        let mut eng_load = OnePole::new(0.0);
        eng_load.set_tau(0.05, sr);
        let mut eng_hz = OnePole::new(Gearbox::IDLE / 30.0);
        eng_hz.set_tau(0.03, sr);
        let mut skid = OnePole::new(0.0);
        skid.set_tau(0.06, sr);
        let mut water = OnePole::new(0.0);
        water.set_tau(1.5, ctrl_rate);
        let mut amb_in_car = OnePole::new(0.0);
        amb_in_car.set_tau(0.3, ctrl_rate);
        let mut city_lp_l = OnePole::new(0.0);
        city_lp_l.set_cutoff(90.0, sr);
        let mut city_lp_r = OnePole::new(0.0);
        city_lp_r.set_cutoff(90.0, sr);
        let whistle_timer = next_interval(&mut rng, 25.0, 60.0);
        let gull_timer = next_interval(&mut rng, 8.0, 20.0);
        Self {
            sr,
            ctrl_left: 0,
            rng,
            rng_r: Rng::new(0x1234_5679),
            frame: AudioFrame::default(),
            master,
            master_target: 0.0,
            gearbox: Gearbox::default(),
            eng_on,
            eng_load,
            eng_hz,
            eng_ph: [Phasor::default(); 5],
            eng_lp: Biquad::lowpass(sr, 400.0, 1.2),
            eng_lp2: Biquad::lowpass(sr, 1200.0, 0.707),
            eng_body: Biquad::bandpass(sr, 95.0, 1.6),
            eng_gain_t: 0.0,
            eng_load_t: 0.0,
            eng_hz_t: Gearbox::IDLE / 30.0,
            skid,
            skid_t: 0.0,
            skid_bp: Biquad::bandpass(sr, 1300.0, 5.0),
            skid_bp2: Biquad::bandpass(sr, 1300.0, 5.0),
            skid_tone: Phasor::default(),
            skid_lfo: Phasor::default(),
            skid_speed: 0.0,
            horn_seen: 0,
            horn_t: 0.0,
            horn_active: false,
            horn_ph: [Phasor::default(), Phasor(0.37)],
            horn_lp: Biquad::lowpass(sr, 1900.0, 0.9),
            door_seen: 0,
            door_t: 0.0,
            door_active: false,
            door_ph: Phasor::default(),
            door_latch: Phasor::default(),
            door_hp: Biquad::highpass(sr, 1500.0, 0.707),
            step_phase: 0.0,
            step_rate: 0.0,
            step: Step { t: 0.0, active: false, amp: 0.0, pitch: 115.0, ph: Phasor::default(), scuff: Biquad::bandpass(sr, 900.0, 1.2) },
            steps_played: 0,
            whistles_played: 0,
            gulls_played: 0,
            water,
            water_t: 0.0,
            amb_in_car,
            amb_in_car_t: 0.0,
            wave_lp_l: Biquad::lowpass(sr, 520.0, 0.6),
            wave_lp_r: Biquad::lowpass(sr, 520.0, 0.6),
            wave_hp_l: Biquad::highpass(sr, 60.0, 0.7),
            wave_hp_r: Biquad::highpass(sr, 60.0, 0.7),
            wave_lfo: [Phasor(0.0), Phasor(0.31), Phasor(0.77)],
            wind_bp_l: Biquad::bandpass(sr, 520.0, 0.9),
            wind_bp_r: Biquad::bandpass(sr, 560.0, 0.9),
            wind_lfo: [Phasor(0.1), Phasor(0.6)],
            city_lp_l,
            city_lp_r,
            city_lp2: Biquad::lowpass(sr, 220.0, 0.7),
            whistle: Whistle { t: 0.0, active: false, dur: 2.6, amp: 0.0, ph: Phasor::default() },
            whistle_lp: Biquad::lowpass(sr, 900.0, 0.7),
            whistle_timer,
            gull: Gull { t: 0.0, active: false, chirps: 0, amp: 0.0, base: 2300.0, ph: Phasor::default() },
            gull_timer,
        }
    }

    /// Reads all lock-free parameters and refreshes control-rate state.
    fn control(&mut self, shared: &Shared) {
        let dt = CTRL as f32 / self.sr;
        let f = shared.snapshot();
        self.frame = f;

        // master
        let target_master = if shared.muted.load(Ordering::Relaxed) || f.paused { 0.0 } else { shared.master.load() };
        self.master_target = target_master;

        // one-shot triggers
        let horn = shared.horn_count.load(Ordering::Relaxed);
        if horn != self.horn_seen {
            self.horn_seen = horn;
            self.horn_t = 0.0;
            self.horn_active = true;
        }
        let door = shared.door_count.load(Ordering::Relaxed);
        if door != self.door_seen {
            self.door_seen = door;
            self.door_t = 0.0;
            self.door_active = true;
        }

        // engine + gearbox
        let speed = f.speed_ms.abs();
        let thr = f.throttle;
        if f.in_car {
            self.gearbox.update(dt, speed, thr);
        } else {
            self.gearbox.update(dt, 0.0, 0.0);
        }
        let rpm = self.gearbox.rpm;
        let rn = self.gearbox.rpm_norm();
        let mut load = if self.gearbox.shifting() { thr * 0.15 } else { thr };
        if f.braking {
            load *= 0.3;
        }
        self.eng_load_t = load;
        self.eng_gain_t = if f.in_car { 1.0 } else { 0.0 };
        self.eng_hz_t = rpm / 30.0; // 4-cylinder 4-stroke firing frequency (2 pulses / rev)
        let lc = self.eng_load.y;
        self.eng_lp.set_lowpass(self.sr, 170.0 + rn * 950.0 + lc * 650.0, 1.3 + lc * 0.9);
        self.eng_body.set_bandpass(self.sr, 80.0 + rn * 140.0, 1.4);
        shared.rpm.store(rpm);
        shared.gear.store(self.gearbox.gear, Ordering::Relaxed);

        // tyres
        let mut squeal = 0.0f32;
        if f.in_car && speed > 3.0 {
            if f.handbrake {
                squeal = squeal.max(((speed - 3.0) / 12.0).clamp(0.0, 1.0));
            }
            let corner = ((f.steer_abs - 0.45) / 0.4).clamp(0.0, 1.0) * ((speed - 12.0) / 10.0).clamp(0.0, 1.0);
            squeal = squeal.max(corner);
            if f.braking && speed > 14.0 {
                squeal = squeal.max(0.3 * ((speed - 14.0) / 16.0).clamp(0.0, 1.0));
            }
        }
        self.skid_t = squeal;
        self.skid_speed = speed;
        let wob = (self.skid_lfo.0 * TAU).sin();
        let centre = 1150.0 + speed.min(40.0) * 9.0 + wob * 160.0;
        self.skid_bp.set_bandpass(self.sr, centre, 5.5);
        self.skid_bp2.set_bandpass(self.sr, centre * 1.48, 7.0);

        // footsteps (walking only)
        let ws = if f.in_car { 0.0 } else { f.walking_speed.abs() };
        if ws > 0.25 {
            self.step_rate = (1.45 + 0.38 * ws).min(3.6);
        } else {
            self.step_rate = 0.0;
            self.step_phase = 0.0;
        }
        if self.step_rate > 0.0 {
            self.step_phase += self.step_rate * dt;
            if self.step_phase >= 1.0 {
                self.step_phase -= 1.0;
                self.step.t = 0.0;
                self.step.active = true;
                self.step.amp = (0.35 + ws * 0.13).min(1.0);
                self.step.pitch = 108.0 + self.rng.unit() * 30.0;
                self.steps_played = self.steps_played.wrapping_add(1);
            }
        }

        // ambience
        self.water_t = f.near_water_01;
        self.water.tick(self.water_t);
        self.amb_in_car_t = if f.in_car { 1.0 } else { 0.0 };
        self.amb_in_car.tick(self.amb_in_car_t);
        let nw = self.water.y;
        let gust = 0.5 + 0.5 * (self.wind_lfo[1].0 * TAU).sin();
        self.wind_bp_l.set_bandpass(self.sr, 380.0 + gust * 380.0, 0.8);
        self.wind_bp_r.set_bandpass(self.sr, 420.0 + gust * 360.0, 0.8);

        if !f.paused {
            self.whistle_timer -= dt;
            if self.whistle_timer <= 0.0 {
                self.whistle_timer = next_interval(&mut self.rng, 40.0, 80.0);
                if nw > 0.15 && !self.whistle.active {
                    self.whistle = Whistle { t: 0.0, active: true, dur: 2.2 + self.rng.unit() * 1.4, amp: nw, ph: Phasor::default() };
                    self.whistles_played = self.whistles_played.wrapping_add(1);
                }
            }
            self.gull_timer -= dt;
            if self.gull_timer <= 0.0 {
                self.gull_timer = next_interval(&mut self.rng, 10.0, 28.0);
                if nw > 0.1 && !self.gull.active {
                    self.gull = Gull {
                        t: 0.0,
                        active: true,
                        chirps: 2 + (self.rng.next_u32() % 3),
                        amp: nw * (0.5 + 0.5 * self.rng.unit()),
                        base: 2000.0 + self.rng.unit() * 600.0,
                        ph: Phasor::default(),
                    };
                    self.gulls_played = self.gulls_played.wrapping_add(1);
                }
            }
        }
    }

    /// Renders interleaved samples into `out` (`channels` >= 1). Never allocates.
    pub(crate) fn render(&mut self, shared: &Shared, out: &mut [f32], channels: usize) {
        let ch = channels.max(1);
        let sr = self.sr;
        let inv_sr = 1.0 / sr;
        for frame in out.chunks_mut(ch) {
            if self.ctrl_left == 0 {
                self.control(shared);
                self.ctrl_left = CTRL;
            }
            self.ctrl_left -= 1;
            let (l, r) = self.sample(inv_sr);
            let m = self.master.tick(self.master_target);
            let l = soft_clip(l * m);
            let r = soft_clip(r * m);
            match frame.len() {
                1 => frame[0] = (l + r) * 0.5,
                _ => {
                    frame[0] = l;
                    frame[1] = r;
                    for s in frame.iter_mut().skip(2) {
                        *s = (l + r) * 0.5;
                    }
                }
            }
        }
    }

    #[inline]
    fn sample(&mut self, inv_sr: f32) -> (f32, f32) {
        let sr = self.sr;
        let mut mono = 0.0f32;

        // ---------------- engine: harmonic stack + combustion pulses + exhaust LP
        let on = self.eng_on.tick(self.eng_gain_t);
        if on > 1e-4 {
            let load = self.eng_load.tick(self.eng_load_t);
            let f0 = self.eng_hz.tick(self.eng_hz_t);
            let rn = self.gearbox.rpm_norm();
            let sub = self.eng_ph[0].sin(f0 * 0.5, sr);
            let p1 = self.eng_ph[1].step(f0, sr);
            let fund = (p1 * TAU).sin();
            let h2 = self.eng_ph[2].sin(f0 * 2.0, sr);
            let h3 = self.eng_ph[3].sin(f0 * 3.0, sr);
            let h4 = self.eng_ph[4].saw(f0 * 4.0, sr);
            let pulse = {
                let w = 0.5 + 0.5 * (p1 * TAU).cos();
                let w2 = w * w;
                w2 * w2
            };
            let noise = self.rng.bipolar();
            let raw = 0.45 * sub
                + 1.0 * fund
                + (0.30 + 0.35 * load) * h2
                + (0.12 + 0.28 * load) * h3
                + (0.05 + 0.12 * load) * h4
                + noise * pulse * (0.25 + 0.75 * load);
            let ex = self.eng_lp.process(raw);
            let ex = self.eng_lp2.process(ex);
            let body = self.eng_body.process(raw) * 0.6;
            let lvl = (0.45 + 0.55 * load) * (0.7 + 0.3 * rn);
            mono += (ex + body) * lvl * on * G_ENGINE;
        } else {
            self.eng_load.tick(self.eng_load_t);
            self.eng_hz.tick(self.eng_hz_t);
        }

        // ---------------- tyre squeal: resonant filtered noise + wobbling tone
        let sk = self.skid.tick(self.skid_t);
        let lfo = self.skid_lfo.sin(5.3, sr);
        if sk > 1e-4 {
            let n = self.rng.bipolar();
            let band = self.skid_bp.process(n) * 2.2 + self.skid_bp2.process(n) * 1.2;
            let tone_hz = (820.0 + self.skid_speed.min(40.0) * 6.0) * (1.0 + 0.02 * lfo);
            let tone = self.skid_tone.sin(tone_hz, sr) * 0.35 * (0.6 + 0.4 * lfo.abs());
            mono += (band + tone) * sk * G_SKID;
        }

        // ---------------- two-tone Istanbul horn (400 Hz + 500 Hz)
        if self.horn_active {
            const HORN_HOLD: f32 = 0.55;
            const HORN_ATTACK: f32 = 0.012;
            const HORN_RELEASE: f32 = 0.08;
            let t = self.horn_t;
            let env = if t < HORN_ATTACK {
                t / HORN_ATTACK
            } else if t < HORN_HOLD {
                1.0
            } else {
                (1.0 - (t - HORN_HOLD) / HORN_RELEASE).max(0.0)
            };
            let s = self.horn_ph[0].saw(400.0, sr) + self.horn_ph[1].saw(500.0, sr);
            mono += self.horn_lp.process(s * 0.5) * env * G_HORN;
            self.horn_t += inv_sr;
            if t > HORN_HOLD + HORN_RELEASE {
                self.horn_active = false;
            }
        }

        // ---------------- car door: latch click + body thump + bounce
        if self.door_active {
            let t = self.door_t;
            let thump_hz = 40.0 + 70.0 * (-t * 14.0).exp();
            let thump = self.door_ph.sin(thump_hz, sr) * (-t * 22.0).exp();
            let n = self.rng.bipolar();
            let click = self.door_hp.process(n) * (-t * 380.0).exp() * 0.8;
            let lt = t - 0.045;
            let latch = if lt >= 0.0 {
                self.door_latch.sin(2100.0, sr) * (-lt * 140.0).exp() * 0.25 + n * (-lt * 320.0).exp() * 0.25
            } else {
                0.0
            };
            mono += (thump * 0.9 + click + latch) * G_DOOR;
            self.door_t += inv_sr;
            if t > 0.4 {
                self.door_active = false;
            }
        }

        // ---------------- pedestrian footsteps: soft heel thud + scuff
        if self.step.active {
            let t = self.step.t;
            let hz = 45.0 + (self.step.pitch - 45.0) * (-t * 45.0).exp();
            let thud = self.step.ph.tri(hz, sr) * (-t * 60.0).exp();
            let scuff = self.step.scuff.process(self.rng.bipolar()) * (-t * 90.0).exp() * 0.5;
            mono += (thud + scuff) * self.step.amp * G_STEP;
            self.step.t += inv_sr;
            if t > 0.12 {
                self.step.active = false;
            }
        }

        // ---------------- Istanbul ambience (stereo)
        let nw = self.water.y;
        let in_car_damp = 1.0 - 0.45 * self.amb_in_car.y;
        let nl = self.rng.bipolar();
        let nr = self.rng_r.bipolar();

        // City hum: brown-ish rumble, a little quieter right on the water.
        let cl = self.city_lp_l.tick(nl);
        let cr = self.city_lp_r.tick(nr);
        let hum = self.city_lp2.process((cl + cr) * 0.5) * 6.0;
        let city = G_CITY * (1.0 - 0.6 * nw);
        let mut l = (cl * 3.0 + hum) * city;
        let mut r = (cr * 3.0 + hum) * city;

        // Bosphorus waves: low-passed noise swelling with slow, incommensurate LFOs.
        if nw > 1e-3 {
            let a = (self.wave_lfo[0].sin(1.0 / 7.3, sr) * 0.5 + 0.5).powi(2);
            let b = (self.wave_lfo[1].sin(1.0 / 11.1, sr) * 0.5 + 0.5).powi(2);
            let c = self.wave_lfo[2].sin(1.0 / 4.1, sr) * 0.5 + 0.5;
            let swell_l = 0.25 + 0.75 * (0.65 * a + 0.35 * c);
            let swell_r = 0.25 + 0.75 * (0.65 * b + 0.35 * c);
            let wl = self.wave_hp_l.process(self.wave_lp_l.process(nl));
            let wr = self.wave_hp_r.process(self.wave_lp_r.process(nr));
            l += wl * swell_l * nw * G_WAVES * 2.0;
            r += wr * swell_r * nw * G_WAVES * 2.0;
        }

        // Wind: band-passed noise with gusts, stronger near open water.
        let gust = 0.35 + 0.65 * (self.wind_lfo[0].sin(0.071, sr) * 0.5 + 0.5).powi(2);
        self.wind_lfo[1].step(0.13, sr);
        let wind = G_WIND * (0.3 + 0.7 * nw) * gust;
        l += self.wind_bp_l.process(nl) * wind * 1.6;
        r += self.wind_bp_r.process(nr) * wind * 1.6;

        // Distant ferry whistle (vapur düdüğü): low, harmonic-rich, slightly rising.
        if self.whistle.active {
            let w = &mut self.whistle;
            let t = w.t;
            let env = (t / 0.25).min(1.0) * ((w.dur - t) / 0.6).clamp(0.0, 1.0);
            let hz = 138.0 + 8.0 * (t / w.dur).min(1.0);
            let p = w.ph.step(hz, sr) * TAU;
            let s = p.sin() + 0.6 * (2.0 * p).sin() + 0.45 * (3.0 * p).sin() + 0.2 * (5.0 * p).sin();
            let v = self.whistle_lp.process(s) * env * w.amp * G_WHISTLE;
            l += v * 0.8;
            r += v;
            w.t += inv_sr;
            if t > w.dur {
                w.active = false;
            }
        }

        // Seagull calls: short descending chirps.
        if self.gull.active {
            const CHIRP: f32 = 0.24;
            const GAP: f32 = 0.11;
            let g = &mut self.gull;
            let t = g.t;
            let k = (t / (CHIRP + GAP)).floor();
            let ct = t - k * (CHIRP + GAP);
            if ct < CHIRP {
                let u = ct / CHIRP;
                let hz = g.base * (1.0 - 0.38 * u) * (1.0 + 0.03 * (ct * TAU * 24.0).sin());
                let v = g.ph.sin(hz, sr) * half_sine(u) * g.amp * G_GULL;
                l += v;
                r += v * 0.55;
            }
            g.t += inv_sr;
            if k as u32 >= g.chirps {
                g.active = false;
            }
        }

        l *= in_car_damp;
        r *= in_car_damp;
        (l + mono, r + mono)
    }
}
