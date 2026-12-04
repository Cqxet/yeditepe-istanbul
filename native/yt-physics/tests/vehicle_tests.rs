//! Scenario tests for the full vehicle (plan §4). Run with
//! `cargo test -p yt-physics -- --nocapture` to see the measured numbers.

use glam::Vec3;
use yt_physics::testing::{FlatGround, PlaneWall, Ramp};
use yt_physics::vehicle::{FL, FR, RL, RR};
use yt_physics::*;

const DT: f32 = 1.0 / 60.0;

fn settled(kind: u32, ground: &dyn SurfaceQuery) -> Vehicle {
    let mut v = Vehicle::new(preset_for_kind(kind), Vec3::ZERO, 0.0);
    let idle = VehicleInput { auto_reverse: false, ..Default::default() };
    for _ in 0..120 {
        v.step(DT, &idle, ground, &NoWalls);
    }
    v
}

/// Brake from `v0` to standstill; returns (distance, max consecutive locked steps of any wheel above 5 m/s, front_locked_seen).
fn brake_run(kind: u32, ground: &dyn SurfaceQuery, v0: f32, abs: bool) -> (f32, u32, bool) {
    let mut v = settled(kind, ground);
    v.params.brakes.abs_enabled = abs;
    v.set_forward_speed(v0);
    let start = v.body.pos;
    let input = VehicleInput { brake: 1.0, auto_reverse: false, ..Default::default() };
    let mut run = [0u32; 4];
    let mut worst = 0u32;
    let mut front_locked = false;
    for _ in 0..(60 * 20) {
        v.step(DT, &input, ground, &NoWalls);
        let spd = v.forward_speed();
        for i in 0..4 {
            if v.wheels[i].locked && spd > 5.0 {
                run[i] += 1;
                worst = worst.max(run[i]);
            } else {
                run[i] = 0;
            }
        }
        if spd > 10.0 && v.wheels[FL].locked && v.wheels[FR].locked {
            front_locked = true;
        }
        if spd < 0.05 {
            break;
        }
    }
    let d = (v.body.pos - start) * Vec3::new(1.0, 0.0, 1.0);
    (d.length(), worst, front_locked)
}

#[test]
fn static_ride_height_and_weight_distribution() {
    let g = FlatGround::asphalt(0.0);
    for kind in 0..CATALOG_LEN as u32 {
        let v = settled(kind, &g);
        let p = &v.params;
        let h = v.body.pos.y;
        assert!((h - p.cog_height).abs() < 0.03, "{}: CoG {h:.3} vs {:.3}", p.name, p.cog_height);
        let loads: Vec<f32> = v.wheels.iter().map(|w| w.load).collect();
        let total: f32 = loads.iter().sum();
        let front = (loads[FL] + loads[FR]) / total;
        assert!((total - p.mass * GRAVITY).abs() / (p.mass * GRAVITY) < 0.02, "{}: total load {total}", p.name);
        assert!((front - p.front_weight).abs() < 0.03, "{}: front {front:.3} vs {:.3}", p.name, p.front_weight);
        assert!(v.body.lin_vel.length() < 0.02, "{} still moving: {:?}", p.name, v.body.lin_vel);
        let o = v.output();
        assert!(o.position.y.abs() < 0.03, "render origin on the ground: {}", o.position.y);
        assert!(o.pitch.abs() < 0.01 && o.roll.abs() < 0.005);
    }
}

#[test]
fn braking_100_to_0_with_abs() {
    let g = FlatGround::asphalt(0.0);
    let (d, worst, _) = brake_run(0, &g, 100.0 / 3.6, true);
    eprintln!("100→0 km/h with ABS (taxi, dry asphalt): {d:.1} m, longest lock run {worst} steps");
    assert!((33.0..=44.0).contains(&d), "braking distance {d:.1} m");
}

#[test]
fn abs_prevents_lockup() {
    let g = FlatGround::asphalt(0.0);
    let (d_no, _, front_locked) = brake_run(0, &g, 100.0 / 3.6, false);
    let (d_abs, worst, _) = brake_run(0, &g, 100.0 / 3.6, true);
    eprintln!("no ABS: {d_no:.1} m (front locked: {front_locked}); ABS: {d_abs:.1} m, worst lock run {worst} steps");
    assert!(front_locked, "without ABS a full pedal locks the fronts");
    assert!(worst <= 6, "ABS keeps wheels rolling (lock run {worst} steps)");
    assert!(d_abs < d_no, "ABS stops shorter than sliding");
}

#[test]
fn handbrake_locks_rear_only() {
    let g = FlatGround::asphalt(0.0);
    let mut v = settled(0, &g);
    v.set_forward_speed(15.0);
    let input = VehicleInput { handbrake: true, auto_reverse: false, ..Default::default() };
    let mut rear_locked = 0;
    let mut front_rolling = 0;
    for _ in 0..30 {
        v.step(DT, &input, &g, &NoWalls);
        if v.wheels[RL].locked && v.wheels[RR].locked {
            rear_locked += 1;
        }
        if v.wheels[FL].omega > 10.0 && v.wheels[FR].omega > 10.0 {
            front_rolling += 1;
        }
    }
    assert!(rear_locked > 20, "rears locked {rear_locked}/30");
    assert!(front_rolling > 25, "fronts keep rolling {front_rolling}/30");
    assert!(v.output().handbrake && v.output().slip_01 > 0.5, "handbrake slide squeals");
}

#[test]
fn skidpad_lateral_grip_about_0_9g() {
    let g = FlatGround::asphalt(0.0);
    let mut v = settled(0, &g);
    v.set_forward_speed(16.0);
    let mut best = 0.0f32;
    let mut window: Vec<f32> = Vec::new();
    for i in 0..(60 * 25) {
        let t = i as f32 * DT;
        let steer = (t / 15.0).min(1.0);
        let spd = v.forward_speed();
        let throttle = ((16.0 - spd) * 0.4).clamp(0.0, 1.0);
        let input = VehicleInput { throttle, steer, auto_reverse: false, ..Default::default() };
        v.step(DT, &input, &g, &NoWalls);
        let lat = (v.body.lin_vel.length() * v.body.ang_vel.y).abs();
        window.push(lat);
        if window.len() > 60 {
            window.remove(0);
            let avg = window.iter().sum::<f32>() / window.len() as f32;
            best = best.max(avg);
        }
    }
    let gs = best / GRAVITY;
    eprintln!("skidpad: peak sustained lateral acceleration {gs:.2} g");
    assert!((0.75..=1.15).contains(&gs), "lateral {gs:.2} g");
}

#[test]
fn no_rollover_in_hard_slalom() {
    let g = FlatGround::asphalt(0.0);
    for kind in [0u32, 5, 7] {
        let mut v = settled(kind, &g);
        v.set_forward_speed(26.0);
        let mut max_roll = 0.0f32;
        let mut min_up = 1.0f32;
        for i in 0..(60 * 8) {
            let steer = if (i / 90) % 2 == 0 { 1.0 } else { -1.0 };
            let input = VehicleInput { throttle: 0.6, steer, auto_reverse: false, ..Default::default() };
            v.step(DT, &input, &g, &NoWalls);
            let o = v.output();
            max_roll = max_roll.max(o.roll.abs());
            min_up = min_up.min(v.body.up().y);
        }
        eprintln!("{}: max roll {:.1}°, min up.y {min_up:.3}", v.params.name, max_roll.to_degrees());
        assert!(max_roll < 0.35, "{} rolled {:.1}°", v.params.name, max_roll.to_degrees());
        assert!(min_up > 0.9);
    }
}

#[test]
fn wall_is_never_penetrated() {
    let g = FlatGround::asphalt(0.0);
    let wall = PlaneWall { point: Vec3::new(0.0, 0.0, 20.0), normal: Vec3::new(0.0, 0.0, -1.0) };
    let mut v = settled(0, &g);
    v.set_forward_speed(20.0);
    let hl = v.params.half_extents.z;
    let mut max_impact = 0.0f32;
    for _ in 0..(60 * 3) {
        v.step(DT, &VehicleInput { auto_reverse: false, ..Default::default() }, &g, &wall);
        let front = v.body.pos.z - v.params.cog_offset_z + hl;
        assert!(front <= 20.0 + 0.05, "front bumper at z={front:.3}");
        max_impact = max_impact.max(v.output().impact_01);
    }
    assert!(v.body.lin_vel.z <= 0.05, "does not keep pushing into the wall: vz={}", v.body.lin_vel.z);
    assert!(max_impact > 0.7, "impact reported: {max_impact}");
}

#[test]
fn reaches_high_gears_and_design_top_speed() {
    let g = FlatGround::asphalt(0.0);
    for kind in [0u32, 3, 8] {
        let mut v = settled(kind, &g);
        let input = VehicleInput { throttle: 1.0, auto_reverse: false, ..Default::default() };
        let mut vmax = 0.0f32;
        let mut max_gear = 0;
        let mut t100 = None;
        for i in 0..(60 * 150) {
            v.step(DT, &input, &g, &NoWalls);
            let s = v.forward_speed();
            vmax = vmax.max(s);
            max_gear = max_gear.max(v.drive.gear);
            if t100.is_none() && s >= 100.0 / 3.6 {
                t100 = Some(i as f32 * DT);
            }
            assert!(v.drive.rpm <= v.params.drivetrain.redline_rpm * 1.03);
        }
        let design = v.params.vmax;
        eprintln!(
            "{}: 0-100 {:.1} s, top {:.1} km/h (design {:.1}), gear {max_gear}",
            v.params.name,
            t100.unwrap_or(f32::NAN),
            vmax * 3.6,
            design * 3.6
        );
        assert!(max_gear >= 5, "{} only reached gear {max_gear}", v.params.name);
        assert!((vmax - design).abs() / design < 0.12, "{}: top {vmax:.1} vs {design:.1}", v.params.name);
        assert!(t100.is_some_and(|t| t > 3.0 && t < 16.0), "{} 0-100 {:?}", v.params.name, t100);
    }
}

#[test]
fn auto_reverse_and_back() {
    let g = FlatGround::asphalt(0.0);
    let mut v = settled(1, &g);
    let back = VehicleInput::from_axes(-1.0, 0.0, false);
    for _ in 0..(60 * 3) {
        v.step(DT, &back, &g, &NoWalls);
    }
    let o = v.output();
    assert_eq!(o.gear, -1);
    assert!(o.reversing && o.speed < -2.0, "speed {}", o.speed);
    assert!(!o.braking, "pressing S in reverse is throttle, not brake lights");
    // Press W: first brakes (brake lights on), then shifts into 1st.
    let fwd = VehicleInput::from_axes(1.0, 0.0, false);
    v.step(DT, &fwd, &g, &NoWalls);
    assert!(v.output().braking);
    for _ in 0..(60 * 4) {
        v.step(DT, &fwd, &g, &NoWalls);
    }
    let o = v.output();
    assert!(o.gear >= 1 && o.speed > 3.0, "gear {} speed {}", o.gear, o.speed);
}

#[test]
fn holds_on_10_percent_slope_with_brake() {
    let ramp = Ramp { grade: 0.10, kind: SurfaceKind::Asphalt };
    let mut v = Vehicle::new(preset_for_kind(0), Vec3::ZERO, 0.0);
    let hold = VehicleInput { brake: 1.0, auto_reverse: false, ..Default::default() };
    for _ in 0..90 {
        v.step(DT, &hold, &ramp, &NoWalls);
    }
    let p0 = v.body.pos;
    for _ in 0..180 {
        v.step(DT, &hold, &ramp, &NoWalls);
    }
    let drift = (v.body.pos - p0).length();
    assert!(drift < 0.10, "slid {drift:.3} m on the slope");
    assert!(v.output().pitch > 0.07, "car pitched up the slope: {}", v.output().pitch);
}

#[test]
fn grass_stops_longer_than_asphalt() {
    let (d_asph, _, _) = brake_run(0, &FlatGround::asphalt(0.0), 20.0, true);
    let (d_grass, _, _) = brake_run(0, &FlatGround::of(SurfaceKind::Grass, 0.0), 20.0, true);
    let (d_cob, _, _) = brake_run(0, &FlatGround::of(SurfaceKind::Cobble, 0.0), 20.0, true);
    eprintln!("72→0 km/h: asphalt {d_asph:.1} m, cobble {d_cob:.1} m, grass {d_grass:.1} m");
    assert!(d_grass > d_cob && d_cob > d_asph);
}

#[test]
fn driving_into_the_sea_sets_in_water() {
    let sea = FlatGround::of(SurfaceKind::Water, -4.0);
    let mut v = Vehicle::new(preset_for_kind(0), Vec3::new(0.0, 0.5, 0.0), 0.0);
    v.set_forward_speed(10.0);
    for _ in 0..180 {
        v.step(DT, &VehicleInput::default(), &sea, &NoWalls);
    }
    let o = v.output();
    assert!(o.in_water);
    assert!(o.velocity.length() < 2.0, "water drag: {}", o.velocity.length());
    assert!(o.cog.y > -4.0, "buoyancy keeps it from the sea floor: {}", o.cog.y);
}

#[test]
fn deterministic_bit_for_bit() {
    let run = || {
        let g = Ramp { grade: 0.03, kind: SurfaceKind::Asphalt };
        let mut v = Vehicle::new(preset_for_kind(3), Vec3::ZERO, 0.4);
        for i in 0..900 {
            let s = ((i as f32) * 0.02).sin();
            let input = VehicleInput { throttle: 0.8, steer: s, brake: if i % 200 < 20 { 1.0 } else { 0.0 }, ..Default::default() };
            v.step(DT, &input, &g, &NoWalls);
        }
        let o = v.output();
        (o.position.to_array(), o.rotation.to_array(), o.engine_rpm, o.gear)
    };
    assert_eq!(run(), run());
}

#[test]
fn vehicle_sim_interpolates_between_steps() {
    let g = FlatGround::asphalt(0.0);
    let mut sim = VehicleSim::new(preset_for_kind(0), Vec3::ZERO, 0.0);
    let input = VehicleInput { auto_reverse: false, ..Default::default() };
    for _ in 0..120 {
        sim.update(DT, &input, &g, &NoWalls);
    }
    sim.vehicle.set_forward_speed(20.0);
    sim.update(DT, &input, &g, &NoWalls);
    // Half a step: the rendered position must lie between the two physics poses.
    let o = sim.update(DT * 0.5, &input, &g, &NoWalls);
    let (prev, curr) = sim.vehicle.poses();
    let alpha = sim.clock.alpha();
    assert!(alpha > 0.0 && alpha < 1.0);
    let lo = prev.pos.z.min(curr.pos.z) - 1e-4;
    let hi = prev.pos.z.max(curr.pos.z) + 1e-4;
    assert!(o.position.z >= lo && o.position.z <= hi, "{} not in [{lo}, {hi}]", o.position.z);
    assert!(o.speed_kmh > 60.0);
}

#[test]
fn output_exposes_wheel_spin_steer_and_suspension() {
    let g = FlatGround::asphalt(0.0);
    let mut v = settled(0, &g);
    v.set_forward_speed(10.0);
    let input = VehicleInput { throttle: 0.3, steer: 0.5, auto_reverse: false, ..Default::default() };
    for _ in 0..60 {
        v.step(DT, &input, &g, &NoWalls);
    }
    let o = v.output();
    assert!(o.wheels[FL].steer_angle > o.wheels[FR].steer_angle && o.wheels[FR].steer_angle > 0.0, "Ackermann left turn");
    assert_eq!(o.wheels[RL].steer_angle, 0.0);
    for w in &o.wheels {
        assert!(w.contact && w.spin_rate > 20.0);
        assert!((0.0..std::f32::consts::TAU).contains(&w.spin_angle));
        assert!(w.compression > 0.0 && w.compression_01 <= 1.0);
    }
    // Turning left → body rolls right (left side up) → right wheels more loaded.
    assert!(o.wheels[FR].load > o.wheels[FL].load);
    assert!(o.roll > 0.0, "roll {}", o.roll);
    assert!(o.yaw > 0.1, "yaw increases when turning left: {}", o.yaw);
    assert!(o.gear >= 1 && o.engine_rpm > 850.0);
}
