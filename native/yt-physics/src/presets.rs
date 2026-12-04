//! Parameter sets for the game's 10-car `CAR_CATALOG` (same `kind` indices and
//! top speeds). Everything physical — spring rates, hard points, torque, final
//! drive and drag — is derived from a handful of design numbers.

use crate::body::RigidBody;
use crate::brakes::BrakeParams;
use crate::drivetrain::{DiffKind, DriveLayout, DrivetrainParams};
use crate::steering::SteeringParams;
use crate::suspension::SuspensionParams;
use crate::tire::TireParams;
use crate::vehicle::{VehicleParams, WheelParams};
use crate::{AIR_DENSITY, GRAVITY};
use glam::Vec3;
use std::f32::consts::TAU;

/// Number of catalog presets.
pub const CATALOG_LEN: usize = 10;

/// High-level design numbers for one car.
#[derive(Clone, Copy, Debug)]
pub struct CarDesign {
    pub name: &'static str,
    pub mass: f32,
    pub power_kw: f32,
    /// Top speed (m/s) — matches `CAR_CATALOG.vmax_ms`.
    pub vmax: f32,
    pub wheelbase: f32,
    pub track: f32,
    pub front_weight: f32,
    pub cog_height: f32,
    pub wheel_radius: f32,
    /// Body length, width, height (m).
    pub size: [f32; 3],
    pub redline: f32,
    pub layout: DriveLayout,
    pub diff: DiffKind,
    /// Ride frequency front/rear (Hz).
    pub freq: [f32; 2],
    pub max_steer: f32,
}

const LSD: DiffKind = DiffKind::Limited { lock: 35.0, bias: 0.45, preload: 60.0 };

/// The catalog, index = `CarSpec.kind`.
pub const DESIGNS: [CarDesign; CATALOG_LEN] = [
    CarDesign { name: "Istanbul Taksi / Sedan", mass: 1320.0, power_kw: 97.0, vmax: 52.0, wheelbase: 2.70, track: 1.54, front_weight: 0.60, cog_height: 0.54, wheel_radius: 0.315, size: [4.62, 1.78, 1.46], redline: 6600.0, layout: DriveLayout::Fwd, diff: DiffKind::Open, freq: [1.45, 1.60], max_steer: 0.62 },
    CarDesign { name: "Hatchback (Leon / Golf)", mass: 1290.0, power_kw: 110.0, vmax: 58.0, wheelbase: 2.64, track: 1.55, front_weight: 0.61, cog_height: 0.53, wheel_radius: 0.316, size: [4.28, 1.80, 1.45], redline: 6800.0, layout: DriveLayout::Fwd, diff: DiffKind::Open, freq: [1.6, 1.75], max_steer: 0.63 },
    CarDesign { name: "Compact (Clio / Polo)", mass: 1150.0, power_kw: 74.0, vmax: 50.0, wheelbase: 2.58, track: 1.51, front_weight: 0.62, cog_height: 0.52, wheel_radius: 0.300, size: [4.05, 1.73, 1.44], redline: 6500.0, layout: DriveLayout::Fwd, diff: DiffKind::Open, freq: [1.55, 1.7], max_steer: 0.64 },
    CarDesign { name: "Spor Coupe", mass: 1430.0, power_kw: 235.0, vmax: 68.0, wheelbase: 2.70, track: 1.58, front_weight: 0.52, cog_height: 0.48, wheel_radius: 0.330, size: [4.55, 1.85, 1.35], redline: 7200.0, layout: DriveLayout::Rwd, diff: LSD, freq: [1.9, 2.05], max_steer: 0.58 },
    CarDesign { name: "Super Spor", mass: 1480.0, power_kw: 420.0, vmax: 80.0, wheelbase: 2.65, track: 1.64, front_weight: 0.44, cog_height: 0.44, wheel_radius: 0.340, size: [4.50, 1.95, 1.22], redline: 8000.0, layout: DriveLayout::Rwd, diff: LSD, freq: [2.2, 2.4], max_steer: 0.55 },
    CarDesign { name: "SUV (Togg T10X)", mass: 1950.0, power_kw: 160.0, vmax: 54.0, wheelbase: 2.89, track: 1.62, front_weight: 0.50, cog_height: 0.66, wheel_radius: 0.360, size: [4.60, 1.89, 1.68], redline: 7000.0, layout: DriveLayout::Rwd, diff: DiffKind::Open, freq: [1.4, 1.55], max_steer: 0.60 },
    CarDesign { name: "Offroad (Duster / 4x4)", mass: 1420.0, power_kw: 96.0, vmax: 48.0, wheelbase: 2.67, track: 1.56, front_weight: 0.58, cog_height: 0.68, wheel_radius: 0.345, size: [4.34, 1.80, 1.69], redline: 6200.0, layout: DriveLayout::Awd { front_split: 0.5 }, diff: DiffKind::Locked, freq: [1.3, 1.4], max_steer: 0.62 },
    CarDesign { name: "Pickup (Ranger)", mass: 2150.0, power_kw: 125.0, vmax: 49.0, wheelbase: 3.22, track: 1.62, front_weight: 0.57, cog_height: 0.72, wheel_radius: 0.380, size: [5.37, 1.92, 1.82], redline: 5600.0, layout: DriveLayout::Awd { front_split: 0.4 }, diff: LSD, freq: [1.3, 1.5], max_steer: 0.58 },
    CarDesign { name: "Minivan (Doblo / Vito)", mass: 1650.0, power_kw: 88.0, vmax: 46.0, wheelbase: 2.98, track: 1.58, front_weight: 0.58, cog_height: 0.70, wheel_radius: 0.320, size: [4.75, 1.83, 1.85], redline: 5800.0, layout: DriveLayout::Fwd, diff: DiffKind::Open, freq: [1.35, 1.5], max_steer: 0.60 },
    CarDesign { name: "Station Wagon", mass: 1480.0, power_kw: 120.0, vmax: 54.0, wheelbase: 2.79, track: 1.56, front_weight: 0.56, cog_height: 0.55, wheel_radius: 0.320, size: [4.85, 1.83, 1.50], redline: 6600.0, layout: DriveLayout::Fwd, diff: DiffKind::Open, freq: [1.45, 1.6], max_steer: 0.61 },
];

/// Display name of a catalog preset (`kind` wraps modulo [`CATALOG_LEN`]).
pub fn preset_name(kind: u32) -> &'static str {
    DESIGNS[kind as usize % CATALOG_LEN].name
}

/// Ready-to-use parameters for catalog `kind` (wraps modulo [`CATALOG_LEN`]).
pub fn preset_for_kind(kind: u32) -> VehicleParams {
    build(&DESIGNS[kind as usize % CATALOG_LEN])
}

/// Derive full [`VehicleParams`] from a [`CarDesign`].
pub fn build(d: &CarDesign) -> VehicleParams {
    let r = d.wheel_radius;
    let rest = 0.30;
    let travel = 0.20;
    let b_f = d.wheelbase * (1.0 - d.front_weight); // CoG → front axle
    let b_r = d.wheelbase * d.front_weight; // CoG → rear axle
    let m_f = d.mass * d.front_weight * 0.5;
    let m_r = d.mass * (1.0 - d.front_weight) * 0.5;
    let sus_f = SuspensionParams::from_frequency(m_f, d.freq[0], 0.32, 0.55, rest, travel);
    let sus_r = SuspensionParams::from_frequency(m_r, d.freq[1], 0.32, 0.55, rest, travel);
    let y_f = r + rest - sus_f.static_compression(m_f) - d.cog_height;
    let y_r = r + rest - sus_r.static_compression(m_r) - d.cog_height;
    let ht = d.track * 0.5;
    let wheel_inertia = 0.9 + 6.0 * r * r;
    let mk = |x: f32, y: f32, z: f32, front: bool, left: bool, sus: SuspensionParams| WheelParams {
        local_pos: Vec3::new(x, y, z),
        radius: r,
        inertia: wheel_inertia,
        front,
        left,
        suspension: sus,
    };
    let wheels = [
        mk(ht, y_f, b_f, true, true, sus_f),
        mk(-ht, y_f, b_f, true, false, sus_f),
        mk(ht, y_r, -b_r, false, true, sus_r),
        mk(-ht, y_r, -b_r, false, false, sus_r),
    ];

    // Drivetrain: peak torque from power; final drive puts vmax at the power
    // peak in 6th; drag area tuned so that power balances drag at vmax.
    let ratios = [3.55, 2.10, 1.45, 1.10, 0.88, 0.72];
    let mut dp = DrivetrainParams {
        peak_torque: 1.0,
        idle_rpm: 850.0,
        redline_rpm: d.redline,
        curve: DrivetrainParams::default_curve(),
        ratios,
        reverse_ratio: 3.3,
        final_drive: 3.9,
        efficiency: 0.88,
        engine_inertia: 0.16,
        engine_brake: 0.12,
        shift_time: 0.18,
        layout: d.layout,
        front_diff: if matches!(d.layout, DriveLayout::Rwd) { DiffKind::Open } else { d.diff },
        rear_diff: if matches!(d.layout, DriveLayout::Fwd) { DiffKind::Open } else { d.diff },
    };
    let (p1, rpm_pp) = dp.peak_power();
    dp.peak_torque = d.power_kw * 1000.0 / p1.max(1.0);
    dp.final_drive = (rpm_pp * TAU / 60.0 * r / (d.vmax * ratios[5])).clamp(2.2, 6.0);
    let crr = 0.012;
    // ~4 % lost to tyre slip and rolling at top speed.
    let p_wheel = d.power_kw * 1000.0 * dp.efficiency * 0.96;
    let drag_area = ((p_wheel - crr * d.mass * GRAVITY * d.vmax) / (0.5 * AIR_DENSITY * d.vmax.powi(3))).clamp(0.35, 2.0);

    let size = Vec3::new(d.size[1], d.size[2] * 0.85, d.size[0]);
    let inertia = RigidBody::box_inertia(d.mass, size) * 0.85;
    let mut tire = TireParams::default();
    tire.nominal_load = d.mass * GRAVITY * 0.25;
    let steering = SteeringParams { max_angle: d.max_steer, ..SteeringParams::default() };

    VehicleParams {
        name: d.name.to_string(),
        mass: d.mass,
        inertia,
        cog_height: d.cog_height,
        cog_offset_z: 0.5 * d.wheelbase - b_f,
        wheelbase: d.wheelbase,
        track_front: d.track,
        track_rear: d.track,
        front_weight: d.front_weight,
        half_extents: Vec3::new(d.size[1] * 0.5, d.size[2] * 0.5, d.size[0] * 0.5),
        wheels,
        tire,
        steering,
        brakes: BrakeParams::for_vehicle(d.mass, r, 0.66),
        drivetrain: dp,
        anti_roll_front: sus_f.stiffness * 0.55,
        anti_roll_rear: sus_r.stiffness * 0.30,
        drag_area,
        roll_center_height: 0.12,
        anti_rollover: 2.5,
        water_level: 0.0,
        vmax: d.vmax,
    }
}

impl Default for VehicleParams {
    fn default() -> Self {
        preset_for_kind(0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_presets_are_sane() {
        for k in 0..CATALOG_LEN as u32 {
            let p = preset_for_kind(k);
            assert!(p.mass > 900.0 && p.mass < 2600.0);
            assert!(p.drag_area > 0.35 && p.drag_area < 2.0, "{} CdA {}", p.name, p.drag_area);
            let dp = &p.drivetrain;
            assert!(dp.final_drive > 2.2 && dp.final_drive < 6.0, "{} fd {}", p.name, dp.final_drive);
            // 6th gear can actually reach vmax before the rev limiter.
            let v6 = dp.speed_at_rpm(6, dp.redline_rpm, p.wheels[0].radius);
            assert!(v6 > p.vmax, "{}: 6th tops out at {v6}", p.name);
            // Left wheels are on +X.
            assert!(p.wheels[0].local_pos.x > 0.0 && p.wheels[1].local_pos.x < 0.0);
            assert!(p.wheels[0].local_pos.z > 0.0 && p.wheels[2].local_pos.z < 0.0);
        }
        assert_eq!(preset_name(13), preset_name(3));
    }
}
