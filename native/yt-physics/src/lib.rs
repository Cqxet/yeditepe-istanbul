//! # yt-physics
//!
//! Pure-Rust (only `glam`) fixed-timestep vehicle physics for Yedi Tepe Istanbul.
//!
//! * [`timestep::FixedStep`] — 60 Hz accumulator with interpolation alpha.
//! * [`body::RigidBody`] — 6-DoF rigid body (mass, diagonal inertia, CoG).
//! * [`suspension`] — raycast spring/damper wheels, bump stops, anti-roll bars.
//! * [`tire`] — simplified Pacejka "Magic Formula" with friction ellipse and
//!   load sensitivity.
//! * [`steering`] — Ackermann geometry, speed-sensitive lock, rate limiting.
//! * [`brakes`] — front/rear bias, per-wheel ABS, handbrake.
//! * [`drivetrain`] — torque curve, 6 gears + reverse, auto shift, open/LSD/locked diff.
//! * [`vehicle::Vehicle`] — puts it all together; [`vehicle::VehicleSim`] adds the
//!   fixed-step driver and interpolated [`vehicle::VehicleOutput`].
//! * [`contact`] — car↔car OBB impulses and car↔kinematic (AI traffic) contacts.
//! * [`presets`] — 10 parameter sets matching the game's `CAR_CATALOG`.
//!
//! World access goes through two traits so this crate has no dependency on the
//! game's world code: [`query::SurfaceQuery`] (road/terrain height, normal and
//! surface kind) and [`query::WallQuery`] (building/wall OBB push-out).
//!
//! ## Conventions
//! * World: `+Y` up. Heading/yaw `h` gives forward `(sin h, 0, cos h)`.
//! * Body local axes: `+Z` forward, `+Y` up, `+X` **left**.
//! * Steering input `+1` turns **left** (increases yaw), like the game's `A` key.
//! * `pitch > 0` = nose up, `roll > 0` = left side up (body leans right).
//! * Orientation = `Ry(yaw) · Rx(-pitch) · Rz(roll)` (same as `TransitInstance`).

pub mod body;
pub mod brakes;
pub mod contact;
pub mod drivetrain;
pub mod presets;
pub mod query;
pub mod steering;
pub mod suspension;
pub mod testing;
pub mod timestep;
pub mod tire;
pub mod vehicle;

pub use body::RigidBody;
pub use contact::{ContactInfo, collide_bodies, collide_kinematic};
pub use drivetrain::{DiffKind, DriveLayout};
pub use presets::{CATALOG_LEN, preset_for_kind, preset_name};
pub use query::{
    HeightFieldSurface, NoWalls, SurfaceHit, SurfaceKind, SurfaceQuery, WallContact, WallQuery,
};
pub use timestep::{FixedStep, Pose};
pub use vehicle::{
    Vehicle, VehicleInput, VehicleOutput, VehicleParams, VehicleSim, WheelOutput, WheelParams,
    euler_to_quat, quat_to_euler,
};

/// Standard gravity (m/s²).
pub const GRAVITY: f32 = 9.81;
/// Air density at sea level (kg/m³).
pub const AIR_DENSITY: f32 = 1.225;
