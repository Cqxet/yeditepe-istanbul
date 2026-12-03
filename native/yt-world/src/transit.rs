//! Live Istanbul public transport: Şehir Hatları ferries on the Bosphorus,
//! T1 / İstiklal nostalgic trams and Marmaray / suburban trains — plus their
//! procedural meshes.
//!
//! * [`FerrySim`] — 14 classic ferries between real piers (positions from
//!   [`yt_data::to_xz`]). When `public/tiles/lines.json` provides an OSM ferry
//!   route between the same two piers, its exact polyline is used; otherwise a
//!   built-in waypoint route (verified against the tile sea mask) is used.
//! * [`TramSim`] — rail vehicles on `lines.json` lines (or tile `rails` as a
//!   fallback), stopping at stations and reversing at line ends.
//! * [`TransitSim`] — owns both and produces a flat list of
//!   [`TransitInstance`]s every update (one per ferry and one per rail car).
//!
//! Conventions (same as the rest of the code base): forward of a mesh is `+z`,
//! `yaw` maps forward to `(sin yaw, 0, cos yaw)`, positive `pitch` is nose-up
//! and positive `roll` lowers the local `+x` side. [`TransitInstance::model_matrix`]
//! builds the exact transform.

use crate::{MAT_METAL, MeshBuf, WorldVertex, srgb_hex};
use glam::{EulerRot, Mat4, Quat, Vec2, Vec3};
use serde::Deserialize;
use std::path::Path;
use yt_data::DecodedTile;

// ------------------------------------------------------------------ kinds

/// Instance / mesh kind: classic Şehir Hatları ferry.
pub const KIND_FERRY: u8 = 0;
/// Red İstiklal nostalgic tram (single car).
pub const KIND_TRAM_NOSTALGIC: u8 = 1;
/// Modern T1-style tram (3-car sets).
pub const KIND_TRAM_T1: u8 = 2;
/// Marmaray / suburban train (5-car sets).
pub const KIND_MARMARAY: u8 = 3;
/// Mask for the vehicle type in a kind byte.
pub const KIND_TYPE_MASK: u8 = 0x0f;
/// Rail car flag: driver cab at the front (`+z`) only.
pub const CAR_FRONT_CAB: u8 = 0x10;
/// Rail car flag: driver cab at the rear (`-z`) only.
pub const CAR_REAR_CAB: u8 = 0x20;
/// Rail car flag: intermediate car (gangways at both ends, pantograph on top).
pub const CAR_MIDDLE: u8 = 0x40;
/// Every kind byte [`TransitSim`] can emit; build one mesh per entry with
/// [`build_transit_mesh`]. A rail kind without flags has cabs at both ends.
pub const TRANSIT_MESH_KINDS: [u8; 10] = [
    KIND_FERRY,
    KIND_TRAM_NOSTALGIC,
    KIND_TRAM_T1,
    KIND_TRAM_T1 | CAR_FRONT_CAB,
    KIND_TRAM_T1 | CAR_REAR_CAB,
    KIND_TRAM_T1 | CAR_MIDDLE,
    KIND_MARMARAY,
    KIND_MARMARAY | CAR_FRONT_CAB,
    KIND_MARMARAY | CAR_REAR_CAB,
    KIND_MARMARAY | CAR_MIDDLE,
];

/// Plain painted vehicle surface (no procedural texture in the world shader).
pub const MAT_VEHICLE_PAINT: u32 = 12;
/// Vehicle glazing (windows); `extra = 1.0` marks it for night-time glow.
pub const MAT_VEHICLE_GLASS: u32 = 13;

/// Sea surface height used for ferries.
pub const SEA_LEVEL: f32 = 0.0;
/// Ferry hull half length (bow at `+z`).
pub const FERRY_HALF_LENGTH: f32 = 26.0;
/// Ferry hull half beam.
pub const FERRY_HALF_BEAM: f32 = 5.7;

/// Half extents `(half_width, height, half_length)` of a kind's mesh, for
/// culling and collision proxies.
pub fn kind_half_extents(kind: u8) -> (f32, f32, f32) {
    match kind & KIND_TYPE_MASK {
        KIND_FERRY => (FERRY_HALF_BEAM, 17.0, FERRY_HALF_LENGTH),
        KIND_TRAM_NOSTALGIC => (1.2, 4.6, 4.6),
        KIND_MARMARAY => (1.45, 5.3, 10.5),
        _ => (1.2, 4.9, 5.2),
    }
}

/// One renderable transit vehicle (a ferry or a single rail car).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TransitInstance {
    pub pos: [f32; 3],
    pub yaw: f32,
    pub pitch: f32,
    pub roll: f32,
    pub kind: u8,
}

impl TransitInstance {
    /// Model matrix: `translate(pos) * Ry(yaw) * Rx(-pitch) * Rz(roll)`.
    pub fn model_matrix(&self) -> Mat4 {
        let q = Quat::from_euler(EulerRot::YXZ, self.yaw, -self.pitch, self.roll);
        Mat4::from_rotation_translation(q, Vec3::from(self.pos))
    }
}

#[inline]
fn sane_dt(dt: f32) -> f32 {
    if dt.is_finite() { dt.clamp(0.0, 0.25) } else { 0.0 }
}

#[inline]
fn wrap_angle(a: f32) -> f32 {
    let t = std::f32::consts::TAU;
    let mut a = a % t;
    if a > std::f32::consts::PI {
        a -= t;
    } else if a < -std::f32::consts::PI {
        a += t;
    }
    a
}

// ------------------------------------------------------------------ polyline

/// Arc-length parameterised 3D polyline.
#[derive(Clone, Debug)]
pub struct Polyline {
    pts: Vec<Vec3>,
    cum: Vec<f32>,
}

impl Polyline {
    /// Drops non-finite and duplicate (< 1 cm) points; `None` if fewer than two remain.
    pub fn new(points: &[Vec3]) -> Option<Self> {
        let mut pts: Vec<Vec3> = Vec::with_capacity(points.len());
        for &p in points {
            if !p.is_finite() {
                continue;
            }
            if pts.last().is_none_or(|q| q.distance(p) > 0.01) {
                pts.push(p);
            }
        }
        if pts.len() < 2 {
            return None;
        }
        let mut cum = Vec::with_capacity(pts.len());
        let mut acc = 0.0f32;
        cum.push(0.0);
        for w in pts.windows(2) {
            acc += w[0].distance(w[1]);
            cum.push(acc);
        }
        Some(Self { pts, cum })
    }

    pub fn len(&self) -> f32 {
        *self.cum.last().unwrap_or(&0.0)
    }

    pub fn is_empty(&self) -> bool {
        self.len() <= 0.0
    }

    pub fn points(&self) -> &[Vec3] {
        &self.pts
    }

    pub fn start(&self) -> Vec3 {
        self.pts[0]
    }

    pub fn end(&self) -> Vec3 {
        self.pts[self.pts.len() - 1]
    }

    /// Point at arc length `s` (clamped to the ends).
    pub fn at(&self, s: f32) -> Vec3 {
        let s = if s.is_finite() { s.clamp(0.0, self.len()) } else { 0.0 };
        let i = match self.cum.binary_search_by(|c| c.total_cmp(&s)) {
            Ok(i) => i.min(self.pts.len() - 2),
            Err(i) => i.saturating_sub(1).min(self.pts.len() - 2),
        };
        let l = self.cum[i + 1] - self.cum[i];
        let t = if l > 1e-6 { (s - self.cum[i]) / l } else { 0.0 };
        self.pts[i].lerp(self.pts[i + 1], t.clamp(0.0, 1.0))
    }

    /// Horizontal distance from `p` to the polyline.
    pub fn distance_xz(&self, p: Vec3) -> f32 {
        let q = Vec2::new(p.x, p.z);
        let mut best = f32::INFINITY;
        for w in self.pts.windows(2) {
            let a = Vec2::new(w[0].x, w[0].z);
            let b = Vec2::new(w[1].x, w[1].z);
            let ab = b - a;
            let t = if ab.length_squared() > 1e-9 { ((q - a).dot(ab) / ab.length_squared()).clamp(0.0, 1.0) } else { 0.0 };
            best = best.min((a + ab * t).distance(q));
        }
        best
    }

    pub fn reversed(&self) -> Self {
        let pts: Vec<Vec3> = self.pts.iter().rev().copied().collect();
        Self::new(&pts).expect("reversing a valid polyline")
    }
}

// ------------------------------------------------------------------ lines.json

#[derive(Deserialize, Debug, Default)]
struct RawLines {
    #[serde(default)]
    lines: Vec<RawLine>,
    #[serde(default)]
    ferries: Vec<RawFerry>,
}

#[derive(Deserialize, Debug)]
struct RawLine {
    kind: u8,
    #[serde(default)]
    nost: u8,
    p: Vec<f64>,
    #[serde(default)]
    stops: Vec<(f64, String)>,
}

#[derive(Deserialize, Debug)]
struct RawFerry {
    #[serde(default)]
    n: String,
    p: Vec<f64>,
}

/// An OSM ferry route from `lines.json` (`p` in metres, XZ pairs).
#[derive(Clone, Debug)]
pub struct OsmFerryRoute {
    pub name: String,
    pub path: Polyline,
}

// ------------------------------------------------------------------ ferries

/// Real Istanbul piers (lat, lon).
pub mod piers {
    pub const EMINONU: (f64, f64) = (41.0176, 28.9737);
    pub const KARAKOY: (f64, f64) = (41.0215, 28.9765);
    pub const KADIKOY: (f64, f64) = (40.9927, 29.0222);
    pub const BESIKTAS: (f64, f64) = (41.0413, 29.0058);
    pub const USKUDAR: (f64, f64) = (41.0266, 29.0130);
    pub const KABATAS: (f64, f64) = (41.0333, 28.9955);
    pub const SARIYER: (f64, f64) = (41.1665, 29.0575);
}

struct RouteSpec {
    name: &'static str,
    /// Pier names as they appear in OSM route names (for matching `lines.json`).
    keys: [&'static str; 2],
    /// Full waypoint list (lat, lon), first and last are the piers.
    waypoints: &'static [(f64, f64)],
    ferries: u32,
    vmax: f32,
    /// Only use the built-in route (long multi-stop lines).
    builtin_only: bool,
}

/// Built-in routes. Every intermediate waypoint was checked against the tile
/// sea mask so no route crosses land.
const ROUTES: [RouteSpec; 5] = [
    RouteSpec {
        name: "Eminönü – Kadıköy",
        keys: ["Eminönü", "Kadıköy"],
        waypoints: &[piers::EMINONU, (41.0190, 28.9800), (41.0185, 28.9840), (41.0150, 28.9930), (41.0030, 29.0080), piers::KADIKOY],
        ferries: 3,
        vmax: 8.5,
        builtin_only: false,
    },
    RouteSpec {
        name: "Karaköy – Kadıköy",
        keys: ["Karaköy", "Kadıköy"],
        waypoints: &[piers::KARAKOY, (41.0185, 28.9840), (41.0150, 28.9930), (41.0030, 29.0080), piers::KADIKOY],
        ferries: 3,
        vmax: 8.0,
        builtin_only: false,
    },
    RouteSpec {
        name: "Beşiktaş – Üsküdar",
        keys: ["Beşiktaş", "Üsküdar"],
        waypoints: &[piers::BESIKTAS, (41.0380, 29.0090), piers::USKUDAR],
        ferries: 2,
        vmax: 7.0,
        builtin_only: false,
    },
    RouteSpec {
        name: "Kabataş – Üsküdar",
        keys: ["Kabataş", "Üsküdar"],
        waypoints: &[piers::KABATAS, (41.0310, 29.0030), piers::USKUDAR],
        ferries: 2,
        vmax: 7.0,
        builtin_only: false,
    },
    RouteSpec {
        name: "Boğaz Hattı (Eminönü – Sarıyer)",
        keys: ["Eminönü", "Sarıyer"],
        waypoints: &[
            piers::EMINONU,
            (41.0190, 28.9800),
            (41.0270, 29.0000),
            (41.0371, 29.0200),
            (41.0434, 29.0354),
            (41.0497, 29.0345),
            (41.0592, 29.0394),
            (41.0655, 29.0448),
            (41.0687, 29.0505),
            (41.0719, 29.0500),
            (41.0782, 29.0549),
            (41.0845, 29.0586),
            (41.0909, 29.0616),
            (41.0972, 29.0595),
            (41.1035, 29.0621),
            (41.1099, 29.0625),
            (41.1162, 29.0680),
            (41.1194, 29.0720),
            (41.1230, 29.0765),
            (41.1288, 29.0710),
            (41.1352, 29.0638),
            (41.1415, 29.0584),
            (41.1478, 29.0560),
            (41.1580, 29.0600),
            piers::SARIYER,
        ],
        ferries: 4,
        vmax: 9.5,
        builtin_only: true,
    },
];

fn ll(p: (f64, f64)) -> Vec3 {
    let [x, z] = yt_data::to_xz(p.0, p.1);
    Vec3::new(x, SEA_LEVEL, z)
}

/// A ferry line between two piers.
#[derive(Clone, Debug)]
pub struct FerryRoute {
    pub name: String,
    pub path: Polyline,
    /// True when the polyline came from OSM (`lines.json`).
    pub from_osm: bool,
    pub vmax: f32,
}

/// Live state of one ferry.
#[derive(Clone, Debug)]
pub struct Ferry {
    pub route: usize,
    /// Arc length along the route.
    pub s: f32,
    /// +1 towards the route end, -1 towards the start.
    pub dir: f32,
    pub speed: f32,
    /// Remaining time at the pier.
    pub dwell: f32,
    pub yaw: f32,
    pub yaw_rate: f32,
    pub pos: Vec3,
    pub pitch: f32,
    pub roll: f32,
    /// Completed pier-to-pier crossings.
    pub trips: u32,
    phase: f32,
}

/// Seconds a ferry waits at each pier (passengers + turning).
pub const FERRY_DWELL: f32 = 18.0;
/// Maximum ferry turn rate in rad/s.
pub const FERRY_TURN_RATE: f32 = 0.22;
const FERRY_ACCEL: f32 = 0.35;
const FERRY_DECEL: f32 = 0.7;

/// Şehir Hatları ferry fleet.
#[derive(Clone, Debug)]
pub struct FerrySim {
    pub routes: Vec<FerryRoute>,
    pub ferries: Vec<Ferry>,
}

impl Default for FerrySim {
    fn default() -> Self {
        Self::new()
    }
}

impl FerrySim {
    pub const FERRY_COUNT: usize = 14;

    /// Fleet on the built-in pier-to-pier routes.
    pub fn new() -> Self {
        Self::with_osm_routes(&[])
    }

    /// Fleet whose routes use matching OSM polylines when available.
    pub fn with_osm_routes(osm: &[OsmFerryRoute]) -> Self {
        let mut routes = Vec::with_capacity(ROUTES.len());
        for spec in &ROUTES {
            let a = ll(spec.waypoints[0]);
            let b = ll(spec.waypoints[spec.waypoints.len() - 1]);
            let builtin = Polyline::new(&spec.waypoints.iter().map(|&p| ll(p)).collect::<Vec<_>>()).expect("built-in ferry route");
            let osm_path = if spec.builtin_only { None } else { match_osm(osm, spec.keys, a, b) };
            let (path, from_osm) = match osm_path {
                Some(p) => (p, true),
                None => (builtin, false),
            };
            routes.push(FerryRoute { name: spec.name.to_string(), path, from_osm, vmax: spec.vmax });
        }
        let mut ferries = Vec::with_capacity(Self::FERRY_COUNT);
        let mut gi = 0u32;
        for (ri, spec) in ROUTES.iter().enumerate() {
            for q in 0..spec.ferries {
                let path = &routes[ri].path;
                let m = margin(path.len());
                let frac = ((gi as f32 * 0.37) + q as f32 / spec.ferries as f32).fract();
                let s = m + (path.len() - 2.0 * m).max(0.0) * frac;
                let dir = if (gi + q) % 2 == 0 { 1.0 } else { -1.0 };
                let mut f = Ferry {
                    route: ri,
                    s,
                    dir,
                    speed: routes[ri].vmax * 0.6,
                    dwell: 0.0,
                    yaw: 0.0,
                    yaw_rate: 0.0,
                    pos: path.at(s),
                    pitch: 0.0,
                    roll: 0.0,
                    trips: 0,
                    phase: gi as f32 * 1.7,
                };
                f.yaw = desired_yaw(path, f.s, f.dir);
                ferries.push(f);
                gi += 1;
            }
        }
        debug_assert_eq!(ferries.len(), Self::FERRY_COUNT);
        Self { routes, ferries }
    }

    pub fn update(&mut self, dt: f32, time: f32) {
        let dt = sane_dt(dt);
        let time = if time.is_finite() { time } else { 0.0 };
        for f in &mut self.ferries {
            let route = &self.routes[f.route];
            let path = &route.path;
            let len = path.len();
            let m = margin(len);
            let want = desired_yaw(path, f.s, f.dir);
            let err = wrap_angle(want - f.yaw);
            if f.dwell > 0.0 {
                f.dwell -= dt;
                f.speed = (f.speed - FERRY_DECEL * dt).max(0.0);
            } else {
                let ends = (f.s - m).min(len - m - f.s);
                let mut target = route.vmax * (0.14 + ends.max(0.0) / 130.0).min(1.0);
                if err.abs() > 0.5 {
                    // Still swinging round after leaving the pier: creep.
                    target = target.min(1.2);
                }
                let dv = (target - f.speed).clamp(-FERRY_DECEL * dt, FERRY_ACCEL * dt);
                f.speed = (f.speed + dv).max(0.0);
                f.s += f.dir * f.speed * dt;
                if f.s >= len - m {
                    f.s = len - m;
                    f.dir = -1.0;
                    f.dwell = FERRY_DWELL;
                    f.trips += 1;
                } else if f.s <= m {
                    f.s = m;
                    f.dir = 1.0;
                    f.dwell = FERRY_DWELL;
                    f.trips += 1;
                }
            }
            // Smooth, rate-limited helm.
            let max_turn = FERRY_TURN_RATE * dt;
            let turn = (err * (dt * 0.5).min(1.0)).clamp(-max_turn, max_turn);
            f.yaw = wrap_angle(f.yaw + turn);
            f.yaw_rate = if dt > 0.0 { turn / dt } else { 0.0 };
            // Swell: heave, roll, pitch + heel into turns.
            let p = f.phase;
            let heave = (time * 1.1 + f.s * 0.02 + p).sin() * 0.10 + (time * 0.43 + p * 2.1).sin() * 0.04;
            f.roll = (time * 0.8 + p).sin() * 0.012 + (time * 1.9 + p * 1.3).sin() * 0.004 - f.yaw_rate * f.speed * 0.02;
            f.pitch = (time * 0.7 + p * 0.7).sin() * 0.005 + (time * 1.3 + p).sin() * 0.002;
            let c = path.at(f.s);
            f.pos = Vec3::new(c.x, SEA_LEVEL + heave, c.z);
        }
    }

    pub fn push_instances(&self, out: &mut Vec<TransitInstance>) {
        for f in &self.ferries {
            out.push(TransitInstance { pos: f.pos.to_array(), yaw: f.yaw, pitch: f.pitch, roll: f.roll, kind: KIND_FERRY });
        }
    }
}

/// Bow stops in front of the pier.
fn margin(len: f32) -> f32 {
    (len * 0.3).min(FERRY_HALF_LENGTH + 4.0)
}

fn desired_yaw(path: &Polyline, s: f32, dir: f32) -> f32 {
    let h = FERRY_HALF_LENGTH * 0.64;
    let a = path.at(s + h);
    let b = path.at(s - h);
    let d = (a - b) * dir;
    if d.x.abs() + d.z.abs() < 1e-6 { 0.0 } else { d.x.atan2(d.z) }
}

/// Picks the OSM route whose name contains both pier names and whose end
/// points lie at the two piers (oriented to start at `a`). Prefers classic
/// Şehir Hatları routes over private operators.
fn match_osm(osm: &[OsmFerryRoute], keys: [&str; 2], a: Vec3, b: Vec3) -> Option<Polyline> {
    const PIER_TOL: f32 = 700.0;
    let mut best: Option<(i32, f32, Polyline)> = None;
    for r in osm {
        if !(r.name.contains(keys[0]) && r.name.contains(keys[1])) {
            continue;
        }
        let d2 = |p: Vec3, q: Vec3| Vec2::new(p.x - q.x, p.z - q.z).length();
        let (s, e) = (r.path.start(), r.path.end());
        let forward = d2(s, a).max(d2(e, b));
        let backward = d2(s, b).max(d2(e, a));
        let (err, path) = if forward <= backward { (forward, r.path.clone()) } else { (backward, r.path.reversed()) };
        if err > PIER_TOL {
            continue;
        }
        let private = ["Turyol", "Dentur", "Mavi Marmara"].iter().any(|k| r.name.contains(k));
        let score = if private { 1 } else { 0 };
        if best.as_ref().is_none_or(|(bs, be, _)| (score, err) < (*bs, *be)) {
            best = Some((score, err, path));
        }
    }
    best.map(|(_, _, p)| p)
}

// ------------------------------------------------------------------ rail

/// A rail line with station stops (arc lengths along `path`).
#[derive(Clone, Debug)]
pub struct RailLine {
    pub kind: u8,
    pub name: String,
    pub path: Polyline,
    pub stops: Vec<f32>,
}

/// One train / tram set.
#[derive(Clone, Debug)]
pub struct Train {
    pub line: usize,
    pub kind: u8,
    pub units: u32,
    pub car_len: f32,
    pub sec_len: f32,
    pub total: f32,
    /// Arc length of the front of the set.
    pub s: f32,
    pub dir: f32,
    pub speed: f32,
    pub dwell: f32,
    pub vmax: f32,
    last_stop: i32,
    /// Number of station stops served so far.
    pub stops_served: u32,
    /// Number of terminus reversals so far.
    pub reversals: u32,
}

const RAIL_ACCEL: f32 = 1.1;
const RAIL_DECEL: f32 = 3.2;
pub const STATION_DWELL: f32 = 9.0;
pub const TERMINUS_DWELL: f32 = 8.0;

fn rail_spec(kind: u8) -> (u32, f32, f32, f32, f32, f32) {
    // (units, car length, vmax, spacing per vehicle, y offset, max sets)
    match kind {
        KIND_MARMARAY => (5, 20.0, 17.0, 5200.0, 0.25, 4.0),
        KIND_TRAM_NOSTALGIC => (1, 8.4, 4.6, 900.0, 0.06, 6.0),
        _ => (3, 9.6, 10.5, 1900.0, 0.06, 6.0),
    }
}

/// T1 / nostalgic tram and Marmaray simulation.
#[derive(Clone, Debug, Default)]
pub struct TramSim {
    pub lines: Vec<RailLine>,
    pub trains: Vec<Train>,
}

impl TramSim {
    pub fn new() -> Self {
        Self::default()
    }

    /// Adds a line and spawns its vehicles (same density rules as the web build).
    /// Lines shorter than three set lengths get no vehicles.
    pub fn add_line(&mut self, line: RailLine) {
        let li = self.lines.len();
        let kind = line.kind & KIND_TYPE_MASK;
        let (units, car_len, vmax, spacing, _, max_sets) = rail_spec(kind);
        let sec_len = car_len + 0.35;
        let total = units as f32 * sec_len;
        let len = line.path.len();
        if len >= total * 3.0 {
            let count = (len / spacing).round().clamp(1.0, max_sets) as u32;
            for i in 0..count {
                let s = total + ((i as f32 + 0.3) / count as f32) * (len - total);
                self.trains.push(Train {
                    line: li,
                    kind,
                    units,
                    car_len,
                    sec_len,
                    total,
                    s,
                    dir: 1.0,
                    speed: 0.0,
                    dwell: 0.0,
                    vmax,
                    last_stop: -1,
                    stops_served: 0,
                    reversals: 0,
                });
            }
        }
        self.lines.push(line);
    }

    /// Parses the `lines` array of `lines.json` (`p` in decimetres, xyz triples;
    /// `kind 6` = Marmaray/suburban, `kind 7` = tram, `nost 1` = nostalgic).
    pub fn from_lines_json(text: &str) -> anyhow::Result<Self> {
        let raw: RawLines = serde_json::from_str(text)?;
        Ok(Self::from_raw(&raw))
    }

    fn from_raw(raw: &RawLines) -> Self {
        let mut sim = Self::new();
        for l in &raw.lines {
            let pts: Vec<Vec3> = l.p.chunks_exact(3).map(|c| Vec3::new(c[0] as f32 / 10.0, c[1] as f32 / 10.0, c[2] as f32 / 10.0)).collect();
            let Some(path) = Polyline::new(&pts) else { continue };
            let kind = if l.kind == 6 {
                KIND_MARMARAY
            } else if l.nost != 0 {
                KIND_TRAM_NOSTALGIC
            } else {
                KIND_TRAM_T1
            };
            let names: Vec<&str> = l.stops.iter().map(|s| s.1.as_str()).collect();
            let ends = if names.len() >= 2 { format!("{}–{}", names[0], names[names.len() - 1]) } else { String::new() };
            let name = match kind {
                KIND_TRAM_NOSTALGIC => "Nostaljik Tramvay".to_string(),
                KIND_MARMARAY => format!("Marmaray/Banliyö {ends}"),
                _ => format!("Tramvay {ends}"),
            };
            let stops = l.stops.iter().map(|s| s.0 as f32).filter(|s| s.is_finite()).collect();
            sim.add_line(RailLine { kind, name, path, stops });
        }
        sim
    }

    /// Fallback when `lines.json` is missing: shuttle services on a tile's
    /// `rails` polylines (`k == 7` tram, otherwise suburban train).
    pub fn add_tile_rails(&mut self, d: &DecodedTile) {
        for rl in &d.rails {
            let pts: Vec<Vec3> = rl
                .p
                .chunks_exact(3)
                .map(|c| Vec3::new(d.ox + c[0] as f32 / 10.0, c[1] as f32 / 10.0, d.oz + c[2] as f32 / 10.0))
                .collect();
            let Some(path) = Polyline::new(&pts) else { continue };
            let kind = if rl.k == 7 { KIND_TRAM_T1 } else { KIND_MARMARAY };
            let name = format!("Hat {}_{}", d.tx, d.tz);
            self.add_line(RailLine { kind, name, path, stops: Vec::new() });
        }
    }

    pub fn update(&mut self, dt: f32) {
        let dt = sane_dt(dt);
        for t in &mut self.trains {
            let line = &self.lines[t.line];
            let len = line.path.len();
            let mut v = t.vmax;
            if t.dwell > 0.0 {
                t.dwell -= dt;
                v = 0.0;
            } else {
                // Next stop (or the terminus) in the travel direction.
                let mut next = if t.dir > 0.0 { len } else { t.total };
                let mut id: i32 = -2;
                for (i, &q) in line.stops.iter().enumerate() {
                    let at = q + t.total * 0.5;
                    if i as i32 == t.last_stop || at > len || at < t.total {
                        continue;
                    }
                    let ahead = (at - t.s) * t.dir;
                    if ahead > -0.5 && ahead < (next - t.s) * t.dir {
                        next = at;
                        id = i as i32;
                    }
                }
                let gap = (next - t.s) * t.dir;
                v = v.min((2.0 * RAIL_ACCEL * gap.max(0.0)).sqrt());
                if gap < 0.6 {
                    if id == -2 {
                        t.dir = -t.dir;
                        t.last_stop = -1;
                        t.dwell = TERMINUS_DWELL;
                        t.reversals += 1;
                    } else {
                        t.last_stop = id;
                        t.dwell = STATION_DWELL;
                        t.stops_served += 1;
                    }
                    v = 0.0;
                }
            }
            t.speed += (v - t.speed).clamp(-RAIL_DECEL * dt, RAIL_ACCEL * dt);
            t.speed = t.speed.max(0.0);
            t.s = (t.s + t.speed * t.dir * dt).clamp(t.total, len.max(t.total));
        }
    }

    /// One instance per rail car.
    pub fn push_instances(&self, out: &mut Vec<TransitInstance>) {
        for t in &self.trains {
            let path = &self.lines[t.line].path;
            let (_, _, _, _, y_off, _) = rail_spec(t.kind);
            let h = t.car_len * 0.36;
            for i in 0..t.units {
                let m = t.s - (i as f32 + 0.5) * t.sec_len;
                let a = path.at(m + h);
                let b = path.at(m - h);
                let c = (a + b) * 0.5;
                let d = a - b;
                let yaw = if d.x.abs() + d.z.abs() > 1e-6 { d.x.atan2(d.z) } else { 0.0 };
                let pitch = d.y.atan2(2.0 * h);
                let flags = if t.units == 1 {
                    0
                } else if i == 0 {
                    CAR_FRONT_CAB
                } else if i == t.units - 1 {
                    CAR_REAR_CAB
                } else {
                    CAR_MIDDLE
                };
                out.push(TransitInstance { pos: [c.x, c.y + y_off, c.z], yaw, pitch, roll: 0.0, kind: t.kind | flags });
            }
        }
    }
}

// ------------------------------------------------------------------ transit

/// Ferries + rail, producing a flat instance list.
#[derive(Clone, Debug)]
pub struct TransitSim {
    pub ferries: FerrySim,
    pub trams: TramSim,
    instances: Vec<TransitInstance>,
}

impl Default for TransitSim {
    fn default() -> Self {
        Self::new()
    }
}

impl TransitSim {
    /// Built-in ferry fleet, no rail lines.
    pub fn new() -> Self {
        let mut s = Self { ferries: FerrySim::new(), trams: TramSim::new(), instances: Vec::new() };
        s.rebuild_instances();
        s
    }

    /// Builds from `lines.json` text (OSM ferry routes + rail lines).
    pub fn from_lines_json(text: &str) -> anyhow::Result<Self> {
        let raw: RawLines = serde_json::from_str(text)?;
        let osm: Vec<OsmFerryRoute> = raw
            .ferries
            .iter()
            .filter_map(|f| {
                let pts: Vec<Vec3> = f.p.chunks_exact(2).map(|c| Vec3::new(c[0] as f32, SEA_LEVEL, c[1] as f32)).collect();
                Polyline::new(&pts).map(|path| OsmFerryRoute { name: f.n.clone(), path })
            })
            .collect();
        let mut s = Self { ferries: FerrySim::with_osm_routes(&osm), trams: TramSim::from_raw(&raw), instances: Vec::new() };
        s.rebuild_instances();
        Ok(s)
    }

    /// Loads `<public_dir>/tiles/lines.json`; falls back to [`TransitSim::new`]
    /// when it is missing or malformed (never fails). Use
    /// [`TransitSim::add_tile_rails`] to add rail service from tiles then.
    pub fn load(public_dir: &Path) -> Self {
        std::fs::read_to_string(public_dir.join("tiles/lines.json"))
            .ok()
            .and_then(|t| Self::from_lines_json(&t).ok())
            .unwrap_or_default()
    }

    /// Fallback rail service from a decoded tile's `rails`.
    pub fn add_tile_rails(&mut self, d: &DecodedTile) {
        self.trams.add_tile_rails(d);
    }

    pub fn update(&mut self, dt: f32, time: f32) {
        self.ferries.update(dt, time);
        self.trams.update(dt);
        self.rebuild_instances();
    }

    fn rebuild_instances(&mut self) {
        self.instances.clear();
        self.ferries.push_instances(&mut self.instances);
        self.trams.push_instances(&mut self.instances);
    }

    /// All vehicles (ferries first, then rail cars) as of the last update.
    pub fn instances(&self) -> &[TransitInstance] {
        &self.instances
    }

    /// Instances within `radius` metres (XZ) of `(x, z)`.
    pub fn instances_near(&self, x: f32, z: f32, radius: f32) -> impl Iterator<Item = &TransitInstance> {
        let r2 = radius * radius;
        self.instances.iter().filter(move |i| {
            let dx = i.pos[0] - x;
            let dz = i.pos[2] - z;
            dx * dx + dz * dz <= r2
        })
    }
}

// ------------------------------------------------------------------ meshes

type Plan = Vec<[f32; 2]>;

fn hex(h: u32) -> [f32; 3] {
    srgb_hex(h)
}

/// Pushes a triangle oriented so its normal faces `want`.
fn tri_facing(b: &mut MeshBuf, p: [Vec3; 3], col: [f32; 3], mat: u32, want: Vec3, extra: f32) {
    let n = (p[1] - p[0]).cross(p[2] - p[0]);
    if n.length_squared() < 1e-12 {
        return;
    }
    let (q1, q2) = if n.dot(want) >= 0.0 { (p[1], p[2]) } else { (p[2], p[1]) };
    let nn = (q1 - p[0]).cross(q2 - p[0]).normalize().to_array();
    let i = b.verts.len() as u32;
    for v in [p[0], q1, q2] {
        b.verts.push(WorldVertex { pos: v.to_array(), normal: nn, uv: [0.0, 0.0], color: col, mat_id: mat, extra });
    }
    b.indices.extend_from_slice(&[i, i + 1, i + 2]);
}

fn quad_facing(b: &mut MeshBuf, p: [Vec3; 4], col: [f32; 3], mat: u32, want: Vec3, extra: f32) {
    tri_facing(b, [p[0], p[1], p[2]], col, mat, want, extra);
    tri_facing(b, [p[0], p[2], p[3]], col, mat, want, extra);
}

fn centroid(plan: &[[f32; 2]]) -> Vec2 {
    let mut c = Vec2::ZERO;
    for p in plan {
        c += Vec2::from(*p);
    }
    c / plan.len().max(1) as f32
}

/// Rounded rectangle plan: half width `hw`, from `z0` (rear) to `z1` (front),
/// elliptical end radii `rf` (front) and `rb` (rear).
fn capsule(hw: f32, z0: f32, z1: f32, rf: f32, rb: f32) -> Plan {
    let seg = 8;
    let mut out = Vec::with_capacity(2 * seg + 2);
    for i in 0..=seg {
        let a = std::f32::consts::PI * i as f32 / seg as f32;
        out.push([hw * a.cos(), (z1 - rf) + rf * a.sin()]);
    }
    for i in 0..=seg {
        let a = std::f32::consts::PI + std::f32::consts::PI * i as f32 / seg as f32;
        out.push([hw * a.cos(), (z0 + rb) + rb * a.sin()]);
    }
    out
}

/// Vertical walls of a convex plan between `y0..y1` (outward facing).
fn walls(b: &mut MeshBuf, plan: &[[f32; 2]], y0: f32, y1: f32, col: [f32; 3], mat: u32, extra: f32) {
    let c = centroid(plan);
    let n = plan.len();
    for i in 0..n {
        let p = Vec2::from(plan[i]);
        let q = Vec2::from(plan[(i + 1) % n]);
        if p.distance(q) < 1e-4 {
            continue;
        }
        let mid = (p + q) * 0.5 - c;
        let want = Vec3::new(mid.x, 0.0, mid.y);
        quad_facing(b, [Vec3::new(p.x, y0, p.y), Vec3::new(p.x, y1, p.y), Vec3::new(q.x, y1, q.y), Vec3::new(q.x, y0, q.y)], col, mat, want, extra);
    }
}

/// Horizontal cap (fan from the centroid) facing `up` (+1) or down (-1).
fn cap(b: &mut MeshBuf, plan: &[[f32; 2]], y: f32, col: [f32; 3], mat: u32, up: f32) {
    let c = centroid(plan);
    let n = plan.len();
    for i in 0..n {
        let p = plan[i];
        let q = plan[(i + 1) % n];
        tri_facing(b, [Vec3::new(c.x, y, c.y), Vec3::new(p[0], y, p[1]), Vec3::new(q[0], y, q[1])], col, mat, Vec3::Y * up, 0.0);
    }
}

fn prism(b: &mut MeshBuf, plan: &[[f32; 2]], y0: f32, y1: f32, col: [f32; 3], top: [f32; 3], mat: u32) {
    walls(b, plan, y0, y1, col, mat, 0.0);
    cap(b, plan, y1, top, mat, 1.0);
}

fn slab(b: &mut MeshBuf, plan: &[[f32; 2]], y0: f32, y1: f32, col: [f32; 3], mat: u32) {
    walls(b, plan, y0, y1, col, mat, 0.0);
    cap(b, plan, y1, col, mat, 1.0);
    cap(b, plan, y0, col, mat, -1.0);
}

/// Plan offset outward by `off` (radially from the centroid; plans are convex).
fn offset(plan: &[[f32; 2]], off: f32) -> Plan {
    let c = centroid(plan);
    let n = plan.len();
    (0..n)
        .map(|i| {
            let a = Vec2::from(plan[(i + n - 1) % n]);
            let p = Vec2::from(plan[i]);
            let q = Vec2::from(plan[(i + 1) % n]);
            let t = (q - a).normalize_or_zero();
            let mut nrm = Vec2::new(t.y, -t.x);
            if nrm.dot(p - c) < 0.0 {
                nrm = -nrm;
            }
            (p + nrm * off).to_array()
        })
        .collect()
}

/// Coloured band around a plan, slightly proud of the walls.
fn band(b: &mut MeshBuf, plan: &[[f32; 2]], y0: f32, y1: f32, off: f32, col: [f32; 3], mat: u32, extra: f32) {
    let o = offset(plan, off);
    walls(b, &o, y0, y1, col, mat, extra);
}

/// Window row along every plan edge: frame + glass, proud of the wall.
#[allow(clippy::too_many_arguments)]
fn windows(b: &mut MeshBuf, plan: &[[f32; 2]], y0: f32, y1: f32, step: f32, w: f32, frame: [f32; 3], glass: [f32; 3]) {
    let c = centroid(plan);
    let n = plan.len();
    for i in 0..n {
        let a = Vec2::from(plan[i]);
        let e = Vec2::from(plan[(i + 1) % n]);
        let l = a.distance(e);
        if l < w + 0.4 {
            continue;
        }
        let u = (e - a) / l;
        let mut nrm = Vec2::new(u.y, -u.x);
        if nrm.dot((a + e) * 0.5 - c) < 0.0 {
            nrm = -nrm;
        }
        let want = Vec3::new(nrm.x, 0.0, nrm.y);
        let k = (l / step).floor().max(1.0) as usize;
        for q in 0..k {
            let m = (q as f32 + 0.5) * l / k as f32;
            let pt = |t: f32, y: f32, o: f32| {
                let p = a + u * t + nrm * o;
                Vec3::new(p.x, y, p.y)
            };
            let f = 0.07;
            quad_facing(b, [pt(m - w / 2.0 - f, y0 - f, 0.015), pt(m + w / 2.0 + f, y0 - f, 0.015), pt(m + w / 2.0 + f, y1 + f, 0.015), pt(m - w / 2.0 - f, y1 + f, 0.015)], frame, MAT_VEHICLE_PAINT, want, 0.0);
            quad_facing(b, [pt(m - w / 2.0, y0, 0.03), pt(m + w / 2.0, y0, 0.03), pt(m + w / 2.0, y1, 0.03), pt(m - w / 2.0, y1, 0.03)], glass, MAT_VEHICLE_GLASS, want, 1.0);
        }
    }
}

/// Axis-aligned box centred at `(x, y, z)` with full sizes `(w, h, d)` (all 6 faces).
#[allow(clippy::too_many_arguments)]
fn bx(b: &mut MeshBuf, w: f32, h: f32, d: f32, x: f32, y: f32, z: f32, col: [f32; 3], mat: u32) {
    let (hx, hy, hz) = (w * 0.5, h * 0.5, d * 0.5);
    let c = Vec3::new(x, y, z);
    let v = |sx: f32, sy: f32, sz: f32| c + Vec3::new(sx * hx, sy * hy, sz * hz);
    let extra = if mat == MAT_VEHICLE_GLASS { 1.0 } else { 0.0 };
    for (n, quad) in [
        (Vec3::X, [v(1.0, -1.0, -1.0), v(1.0, 1.0, -1.0), v(1.0, 1.0, 1.0), v(1.0, -1.0, 1.0)]),
        (-Vec3::X, [v(-1.0, -1.0, -1.0), v(-1.0, 1.0, -1.0), v(-1.0, 1.0, 1.0), v(-1.0, -1.0, 1.0)]),
        (Vec3::Y, [v(-1.0, 1.0, -1.0), v(1.0, 1.0, -1.0), v(1.0, 1.0, 1.0), v(-1.0, 1.0, 1.0)]),
        (-Vec3::Y, [v(-1.0, -1.0, -1.0), v(1.0, -1.0, -1.0), v(1.0, -1.0, 1.0), v(-1.0, -1.0, 1.0)]),
        (Vec3::Z, [v(-1.0, -1.0, 1.0), v(1.0, -1.0, 1.0), v(1.0, 1.0, 1.0), v(-1.0, 1.0, 1.0)]),
        (-Vec3::Z, [v(-1.0, -1.0, -1.0), v(1.0, -1.0, -1.0), v(1.0, 1.0, -1.0), v(-1.0, 1.0, -1.0)]),
    ] {
        quad_facing(b, quad, col, mat, n, extra);
    }
}

/// Square-section beam between two points (rails, poles, pantograph arms).
fn beam(b: &mut MeshBuf, p0: Vec3, p1: Vec3, t: f32, col: [f32; 3], mat: u32) {
    let d = p1 - p0;
    if d.length_squared() < 1e-8 {
        return;
    }
    let dir = d.normalize();
    let side = if dir.y.abs() > 0.9 { Vec3::X } else { Vec3::Y };
    let u = dir.cross(side).normalize() * (t * 0.5);
    let v = dir.cross(u).normalize() * (t * 0.5);
    let corners = [u + v, -u + v, -u - v, u - v];
    for i in 0..4 {
        let (c0, c1) = (corners[i], corners[(i + 1) % 4]);
        let want = (c0 + c1).normalize_or_zero();
        quad_facing(b, [p0 + c0, p1 + c0, p1 + c1, p0 + c1], col, mat, want, 0.0);
    }
}

/// Vertical elliptical cylinder with optional top cap.
#[allow(clippy::too_many_arguments)]
fn cyl_y(b: &mut MeshBuf, cx: f32, cz: f32, y0: f32, y1: f32, rx: f32, rz: f32, seg: usize, col: [f32; 3], top: Option<[f32; 3]>, mat: u32) {
    let plan: Plan = (0..seg)
        .map(|i| {
            let a = std::f32::consts::TAU * i as f32 / seg as f32;
            [cx + rx * a.cos(), cz + rz * a.sin()]
        })
        .collect();
    walls(b, &plan, y0, y1, col, mat, 0.0);
    if let Some(t) = top {
        cap(b, &plan, y1, t, mat, 1.0);
    }
}

/// Wheel: cylinder along the X axis.
fn cyl_x(b: &mut MeshBuf, cx: f32, cy: f32, cz: f32, r: f32, half: f32, col: [f32; 3]) {
    let seg = 12;
    for i in 0..seg {
        let a0 = std::f32::consts::TAU * i as f32 / seg as f32;
        let a1 = std::f32::consts::TAU * (i + 1) as f32 / seg as f32;
        let p = |a: f32, x: f32| Vec3::new(cx + x, cy + r * a.sin(), cz + r * a.cos());
        let mid = (a0 + a1) * 0.5;
        quad_facing(b, [p(a0, -half), p(a1, -half), p(a1, half), p(a0, half)], col, MAT_METAL, Vec3::new(0.0, mid.sin(), mid.cos()), 0.0);
        for sx in [-1.0f32, 1.0] {
            tri_facing(b, [Vec3::new(cx + sx * half, cy, cz), p(a0, sx * half), p(a1, sx * half)], col, MAT_METAL, Vec3::X * sx, 0.0);
        }
    }
}

/// Railing (posts + three rails) along a polyline at deck height `y`.
fn railing(b: &mut MeshBuf, line: &[[f32; 2]], y: f32, closed: bool, col: [f32; 3]) {
    let n = if closed { line.len() } else { line.len().saturating_sub(1) };
    for i in 0..n {
        let a = Vec2::from(line[i]);
        let e = Vec2::from(line[(i + 1) % line.len()]);
        let l = a.distance(e);
        if l < 0.3 {
            continue;
        }
        for h in [0.5f32, 1.02] {
            beam(b, Vec3::new(a.x, y + h, a.y), Vec3::new(e.x, y + h, e.y), 0.05, col, MAT_VEHICLE_PAINT);
        }
        let k = (l / 1.8).round().max(1.0) as usize;
        for q in 0..k {
            let p = a + (e - a) * (q as f32 / k as f32);
            beam(b, Vec3::new(p.x, y, p.y), Vec3::new(p.x, y + 1.02, p.y), 0.05, col, MAT_VEHICLE_PAINT);
        }
    }
}

/// Classic white Şehir Hatları ferry (52 m, bow `+z`, waterline `y = 0`):
/// red antifouling, black boot-top, white hull and two passenger decks with
/// window rows, wheelhouse, yellow funnel with black top, mast, lifeboats,
/// open aft deck with benches and railings.
pub fn build_ferry_mesh() -> (Vec<WorldVertex>, Vec<u32>) {
    let mut b = MeshBuf::new();
    let red = hex(0x8e2a22);
    let black = hex(0x15171a);
    let white = hex(0xf1efe8);
    let hull_white = hex(0xe9e5da);
    let deck = hex(0x8a7a66);
    let wood = hex(0x9a6b42);
    let yellow = hex(0xe8b520);
    let frame = hex(0x3b2a1c);
    let glass = hex(0x16212b);
    let orange = hex(0xe8661e);
    let p = MAT_VEHICLE_PAINT;

    // Hull stations: [z, half beam at deck, half beam at waterline, deck height].
    let st: [[f32; 4]; 9] = [
        [-25.0, 4.2, 3.4, 2.6],
        [-22.0, 5.1, 4.5, 2.5],
        [-14.0, 5.6, 5.2, 2.4],
        [0.0, 5.7, 5.4, 2.4],
        [10.0, 5.5, 5.0, 2.5],
        [17.0, 4.6, 3.6, 2.8],
        [22.0, 2.8, 1.6, 3.2],
        [25.2, 0.9, 0.25, 3.6],
        [26.0, 0.1, 0.02, 3.7],
    ];
    let profile = |s: &[f32; 4]| -> [[f32; 2]; 6] {
        let (wd, ww, dh) = (s[1], s[2], s[3]);
        [[ww * 0.55, -1.3], [ww, -0.1], [ww + (wd - ww) * 0.18, 0.42], [ww + (wd - ww) * 0.26, 0.6], [wd, dh], [wd + 0.05, dh + 0.02]]
    };
    let band_col = [red, red, black, hull_white, black];
    for w in st.windows(2) {
        let (pa, pd) = (profile(&w[0]), profile(&w[1]));
        let (za, zb) = (w[0][0], w[1][0]);
        for k in 0..5 {
            for s in [1.0f32, -1.0] {
                let q = [
                    Vec3::new(s * pa[k][0], pa[k][1], za),
                    Vec3::new(s * pd[k][0], pd[k][1], zb),
                    Vec3::new(s * pd[k + 1][0], pd[k + 1][1], zb),
                    Vec3::new(s * pa[k + 1][0], pa[k + 1][1], za),
                ];
                quad_facing(&mut b, q, band_col[k], p, Vec3::new(s, 0.0, 0.0), 0.0);
            }
        }
        // Keel bottom and main deck.
        quad_facing(&mut b, [Vec3::new(pa[0][0], pa[0][1], za), Vec3::new(pd[0][0], pd[0][1], zb), Vec3::new(-pd[0][0], pd[0][1], zb), Vec3::new(-pa[0][0], pa[0][1], za)], red, p, -Vec3::Y, 0.0);
        quad_facing(&mut b, [Vec3::new(pa[4][0], pa[4][1], za), Vec3::new(pd[4][0], pd[4][1], zb), Vec3::new(-pd[4][0], pd[4][1], zb), Vec3::new(-pa[4][0], pa[4][1], za)], deck, p, Vec3::Y, 0.0);
    }
    // Transom (stern plate).
    let ps = profile(&st[0]);
    for k in 0..5 {
        let z = st[0][0];
        quad_facing(&mut b, [Vec3::new(ps[k][0], ps[k][1], z), Vec3::new(ps[k + 1][0], ps[k + 1][1], z), Vec3::new(-ps[k + 1][0], ps[k + 1][1], z), Vec3::new(-ps[k][0], ps[k][1], z)], band_col[k], p, -Vec3::Z, 0.0);
    }

    // Main and upper passenger decks.
    let main = capsule(4.75, -21.0, 15.5, 4.5, 2.2);
    prism(&mut b, &main, 2.45, 5.15, white, white, p);
    windows(&mut b, &main, 3.35, 4.5, 1.55, 1.1, frame, glass);
    band(&mut b, &main, 2.45, 2.75, 0.02, hex(0x2b4f7a), p, 0.0);
    let upper = capsule(4.1, -12.0, 13.5, 4.2, 1.6);
    prism(&mut b, &upper, 5.3, 7.85, white, white, p);
    windows(&mut b, &upper, 6.1, 7.2, 1.5, 1.05, frame, glass);
    // Upper deck slab (open aft) + awning + railings.
    let top_deck = capsule(5.2, -22.5, 16.4, 4.8, 2.4);
    slab(&mut b, &top_deck, 5.15, 5.3, deck, p);
    railing(&mut b, &top_deck, 5.3, true, white);
    railing(&mut b, &[[-5.2, -21.0], [-4.4, -24.4], [4.4, -24.4], [5.2, -21.0]], 2.5, false, white);
    railing(&mut b, &[[4.6, 16.0], [3.0, 20.5], [0.6, 24.0], [-0.6, 24.0], [-3.0, 20.5], [-4.6, 16.0]], 3.0, false, white);
    for z in [-20.0f32, -16.5, -13.0] {
        for x in [-4.4f32, 4.4] {
            cyl_y(&mut b, x, z, 5.3, 7.8, 0.07, 0.07, 6, white, None, p);
        }
    }
    bx(&mut b, 9.6, 0.1, 9.5, 0.0, 7.8, -16.8, white, p);
    // Benches on the open aft deck.
    for z in [-20.5f32, -18.6, -16.7, -14.8] {
        for x in [-2.2f32, 2.2] {
            bx(&mut b, 3.2, 0.06, 0.42, x, 5.75, z, wood, p);
            bx(&mut b, 3.2, 0.45, 0.06, x, 6.02, z - 0.22, wood, p);
        }
    }
    // Wheelhouse with bridge wings.
    let bridge = capsule(2.7, 7.2, 12.2, 2.0, 0.6);
    prism(&mut b, &bridge, 8.0, 10.3, white, white, p);
    windows(&mut b, &bridge, 8.9, 9.8, 0.95, 0.8, hex(0x22262b), glass);
    let bdeck = capsule(4.2, 5.8, 13.4, 3.4, 0.4);
    slab(&mut b, &bdeck, 7.95, 8.05, deck, p);
    railing(&mut b, &bdeck, 8.05, true, white);
    for s in [-1.0f32, 1.0] {
        bx(&mut b, 1.6, 1.1, 1.5, s * 3.5, 8.6, 9.6, white, p);
        bx(&mut b, 0.1, 0.5, 1.2, s * 4.32, 8.85, 9.6, glass, MAT_VEHICLE_GLASS);
    }
    // Funnel: yellow with black top and red emblem disc.
    cyl_y(&mut b, 0.0, -1.5, 7.85, 12.0, 1.05, 1.5, 20, yellow, None, p);
    cyl_y(&mut b, 0.0, -1.5, 12.0, 12.9, 1.07, 1.52, 20, black, Some(hex(0x050505)), p);
    for s in [-1.0f32, 1.0] {
        bx(&mut b, 0.04, 0.9, 0.9, s * 1.07, 10.4, -1.5, hex(0xb3201f), p);
    }
    // Mast, yard, radar, stern flagstaff.
    cyl_y(&mut b, 0.0, 6.6, 10.3, 16.5, 0.1, 0.1, 8, white, Some(white), p);
    bx(&mut b, 2.6, 0.08, 0.1, 0.0, 14.6, 6.6, white, p);
    bx(&mut b, 1.5, 0.14, 0.2, 0.0, 12.4, 6.9, hex(0xdadde0), MAT_METAL);
    beam(&mut b, Vec3::new(0.0, 5.3, -24.0), Vec3::new(0.0, 8.3, -24.8), 0.08, white, p);
    bx(&mut b, 0.03, 0.9, 1.35, 0.0, 7.8, -25.2, hex(0xd0121f), p);
    // Lifeboats on the upper deck roof.
    for s in [-1.0f32, 1.0] {
        for z in [-6.0f32, 3.0] {
            bx(&mut b, 1.3, 0.7, 4.2, s * 3.1, 8.25, z, orange, p);
            bx(&mut b, 1.1, 0.12, 3.8, s * 3.1, 8.66, z, white, p);
        }
    }
    // Life rings along the main deck.
    for s in [-1.0f32, 1.0] {
        for z in [-10.0f32, 0.0, 10.0] {
            bx(&mut b, 0.08, 0.7, 0.7, s * 4.8, 3.9, z, orange, p);
        }
    }
    (b.verts, b.indices)
}

/// Rail car mesh. `kind & KIND_TYPE_MASK` selects nostalgic (1), T1 (2) or
/// Marmaray (3); flags [`CAR_FRONT_CAB`] / [`CAR_REAR_CAB`] / [`CAR_MIDDLE`]
/// select the car variant (no flag = cabs at both ends). Nostalgic trams are
/// always single double-ended cars. Wheels sit on `y = 0`, front is `+z`.
pub fn build_tram_mesh(kind: u8) -> (Vec<WorldVertex>, Vec<u32>) {
    let ty = match kind & KIND_TYPE_MASK {
        KIND_TRAM_NOSTALGIC => KIND_TRAM_NOSTALGIC,
        KIND_MARMARAY => KIND_MARMARAY,
        _ => KIND_TRAM_T1,
    };
    let (front, back, mid) = if ty == KIND_TRAM_NOSTALGIC {
        (true, true, false)
    } else if kind & CAR_MIDDLE != 0 {
        (false, false, true)
    } else if kind & CAR_FRONT_CAB != 0 {
        (true, false, false)
    } else if kind & CAR_REAR_CAB != 0 {
        (false, true, false)
    } else {
        (true, true, true)
    };
    let mut b = MeshBuf::new();
    let p = MAT_VEHICLE_PAINT;
    let dark = hex(0x1c1f24);
    let grey = hex(0x3a3f46);
    let glass = hex(0x0c1218);
    let (len, w, h) = match ty {
        KIND_TRAM_NOSTALGIC => (8.4f32, 2.4f32, 3.1f32),
        KIND_MARMARAY => (20.0, 2.9, 3.6),
        _ => (9.6, 2.4, 3.1),
    };
    let (hw, hl) = (w * 0.5, len * 0.5);
    let cab_r = if ty == KIND_TRAM_NOSTALGIC { 0.35 } else { 1.15 };
    let plan = capsule(hw, -hl, hl, if front { cab_r } else { 0.02 }, if back { cab_r } else { 0.02 });

    if ty == KIND_TRAM_NOSTALGIC {
        let red = hex(0x9c1f1a);
        let cream = hex(0xe8d9b0);
        prism(&mut b, &plan, 0.75, h - 0.1, red, hex(0x5d1512), p);
        cap(&mut b, &plan, 0.75, dark, p, -1.0);
        band(&mut b, &plan, 1.55, 1.7, 0.012, cream, p, 0.0);
        band(&mut b, &plan, 0.75, 0.9, 0.012, cream, p, 0.0);
        band(&mut b, &plan, 2.62, 3.0, 0.012, hex(0xf0e6cc), p, 0.0);
        windows(&mut b, &plan, 1.78, 2.55, 0.98, 0.78, hex(0x6b3a1c), glass);
        bx(&mut b, w * 0.72, 0.28, len * 0.82, 0.0, h + 0.04, 0.0, hex(0xd9cfb8), p);
        bx(&mut b, w * 0.62, 0.35, len * 0.6, 0.0, 0.5, 0.0, dark, p);
        for s in [-1.0f32, 1.0] {
            bx(&mut b, 0.28, 0.28, 0.06, 0.0, 1.25, s * (hl + 0.02), hex(0xfff2c8), MAT_VEHICLE_GLASS);
            bx(&mut b, 1.5, 0.3, 0.06, 0.0, h + 0.28, s * (hl - 0.2), hex(0x14181d), p);
            bx(&mut b, w * 0.9, 0.12, 0.3, 0.0, 0.62, s * (hl + 0.12), dark, p);
        }
        for z in [-hl * 0.45, hl * 0.45] {
            for x in [-0.62f32, 0.62] {
                cyl_x(&mut b, x, 0.36, z, 0.36, 0.06, hex(0x2a2d31));
            }
        }
        // Trolley pole with shoe.
        beam(&mut b, Vec3::new(0.0, h + 0.18, -0.4), Vec3::new(0.0, h + 1.35, -2.6), 0.06, dark, MAT_METAL);
        bx(&mut b, 0.7, 0.04, 0.05, 0.0, h + 0.2, 0.9, dark, MAT_METAL);
    } else {
        let tram = ty == KIND_TRAM_T1;
        let body = if tram { hex(0xf2f3f4) } else { hex(0xdfe3e7) };
        let acc = if tram { hex(0x1d57a6) } else { hex(0xc8202f) };
        prism(&mut b, &plan, 0.42, h, body, hex(0xb9bec4), p);
        cap(&mut b, &plan, 0.42, dark, p, -1.0);
        band(&mut b, &plan, 0.28, 0.62, 0.015, grey, p, 0.0);
        band(&mut b, &plan, 0.62, 1.02, 0.02, acc, p, 0.0);
        band(&mut b, &plan, h - 0.32, h - 0.2, 0.02, acc, p, 0.0);
        band(&mut b, &plan, 1.28, h - 0.5, 0.025, dark, p, 0.0);
        band(&mut b, &plan, 1.36, h - 0.58, 0.04, glass, MAT_VEHICLE_GLASS, 1.0);
        let pitch_z = if tram { 1.6 } else { 2.1 };
        let mut z = -hl + 1.3;
        while z < hl - 1.2 {
            for s in [-1.0f32, 1.0] {
                bx(&mut b, 0.05, h - 1.8, 0.1, s * (hw + 0.05), 1.28 + (h - 1.8) / 2.0, z, dark, p);
            }
            z += pitch_z;
        }
        let doors: &[f32] = if tram { &[-0.5, 0.5] } else { &[-0.68, -0.23, 0.23, 0.68] };
        for &dz in doors {
            let z = dz * hl;
            for s in [-1.0f32, 1.0] {
                bx(&mut b, 0.06, 2.12, 1.36, s * (hw + 0.06), 1.5, z, acc, p);
                for q in [-0.33f32, 0.33] {
                    bx(&mut b, 0.07, 1.25, 0.5, s * (hw + 0.07), 1.75, z + q, hex(0x10151b), MAT_VEHICLE_GLASS);
                }
                bx(&mut b, 0.075, 2.1, 0.03, s * (hw + 0.075), 1.5, z, dark, p);
            }
        }
        for z in [-hl * 0.45, hl * 0.35] {
            bx(&mut b, w * 0.66, 0.34, 1.9, 0.0, h + 0.17, z, hex(0xc9ced3), MAT_METAL);
            bx(&mut b, w * 0.5, 0.06, 1.5, 0.0, h + 0.37, z, hex(0x8a9096), MAT_METAL);
        }
        for (cab, s) in [(front, 1.0f32), (back, -1.0f32)] {
            if !cab {
                // Gangway bellows towards the neighbouring car.
                bx(&mut b, w * 0.86, h - 0.8, 0.5, 0.0, 0.5 + (h - 0.8) / 2.0, s * (hl + 0.1), hex(0x24272c), p);
                continue;
            }
            for x in [-0.72f32, 0.72] {
                bx(&mut b, 0.34, 0.15, 0.2, x * (hw / 1.2), 0.86, s * (hl - 0.42), hex(0xfff6dc), MAT_VEHICLE_GLASS);
                bx(&mut b, 0.2, 0.1, 0.2, x * 0.72, 0.68, s * (hl - 0.28), hex(0xb3201f), MAT_VEHICLE_GLASS);
            }
            bx(&mut b, 1.3, 0.24, 0.12, 0.0, h - 0.34, s * (hl - 0.22), hex(0xffa21f), MAT_VEHICLE_GLASS);
            bx(&mut b, w * 0.5, 0.2, 0.3, 0.0, 0.36, s * (hl - 0.1), dark, p);
        }
        // Bogies.
        for z in [-hl * 0.62, hl * 0.62] {
            bx(&mut b, w * 0.74, 0.3, 1.7, 0.0, 0.32, z, dark, MAT_METAL);
            for x in [-0.72f32, 0.72] {
                for q in [-0.55f32, 0.55] {
                    cyl_x(&mut b, x, 0.3, z + q, 0.3, 0.05, hex(0x3a3d42));
                }
            }
        }
        if mid {
            // Pantograph.
            for x in [-0.4f32, 0.4] {
                beam(&mut b, Vec3::new(x, h + 0.42, -0.35), Vec3::new(x, h + 1.05, 0.55), 0.05, grey, MAT_METAL);
                beam(&mut b, Vec3::new(x, h + 1.05, 0.55), Vec3::new(x, h + 1.6, 0.0), 0.05, grey, MAT_METAL);
            }
            bx(&mut b, 1.6, 0.06, 0.28, 0.0, h + 1.62, 0.0, dark, MAT_METAL);
            bx(&mut b, 1.1, 0.12, 1.2, 0.0, h + 0.4, 0.0, hex(0x8a9096), MAT_METAL);
        }
    }
    (b.verts, b.indices)
}

/// Mesh for any kind in [`TRANSIT_MESH_KINDS`].
pub fn build_transit_mesh(kind: u8) -> (Vec<WorldVertex>, Vec<u32>) {
    if kind & KIND_TYPE_MASK == KIND_FERRY { build_ferry_mesh() } else { build_tram_mesh(kind) }
}

// ------------------------------------------------------------------ tests

#[cfg(test)]
mod tests {
    use super::*;

    fn bounds(v: &[WorldVertex]) -> (Vec3, Vec3) {
        let mut lo = Vec3::splat(f32::INFINITY);
        let mut hi = Vec3::splat(f32::NEG_INFINITY);
        for x in v {
            lo = lo.min(Vec3::from(x.pos));
            hi = hi.max(Vec3::from(x.pos));
        }
        (lo, hi)
    }

    fn check_mesh(v: &[WorldVertex], i: &[u32]) {
        assert!(!v.is_empty() && !i.is_empty());
        assert_eq!(i.len() % 3, 0);
        assert!(i.iter().all(|&k| (k as usize) < v.len()));
        for x in v {
            assert!(Vec3::from(x.pos).is_finite());
            let n = Vec3::from(x.normal);
            assert!((n.length() - 1.0).abs() < 1e-3, "bad normal {n:?}");
            assert!(x.color.iter().all(|c| (0.0..=1.0).contains(c)));
        }
        // Triangle winding agrees with the stored normal.
        for t in i.chunks_exact(3) {
            let (a, b, c) = (Vec3::from(v[t[0] as usize].pos), Vec3::from(v[t[1] as usize].pos), Vec3::from(v[t[2] as usize].pos));
            let n = (b - a).cross(c - a);
            if n.length() > 1e-6 {
                assert!(n.normalize().dot(Vec3::from(v[t[0] as usize].normal)) > 0.99);
            }
        }
    }

    #[test]
    fn ferry_mesh_shape_and_colours() {
        let (v, i) = build_ferry_mesh();
        check_mesh(&v, &i);
        let (lo, hi) = bounds(&v);
        assert!(hi.z > 25.0 && hi.z < 27.0, "bow at +z: {}", hi.z);
        assert!(lo.z < -24.5 && lo.z > -26.5, "stern {}", lo.z);
        assert!(hi.x <= FERRY_HALF_BEAM + 0.2 && lo.x >= -FERRY_HALF_BEAM - 0.2);
        assert!(lo.y < -1.0 && lo.y > -1.5, "keel {}", lo.y);
        assert!(hi.y > 12.5 && hi.y < kind_half_extents(KIND_FERRY).1, "mast {}", hi.y);
        let yellow = hex(0xe8b520);
        let funnel_high = v.iter().any(|x| x.color == yellow && x.pos[1] > 11.0);
        assert!(funnel_high, "yellow funnel present");
        assert!(v.iter().any(|x| x.color == hex(0x15171a) && x.pos[1] > 12.5), "black funnel top");
        assert!(v.iter().filter(|x| x.mat_id == MAT_VEHICLE_GLASS).count() > 100, "window rows");
        assert!(v.iter().any(|x| x.color == hex(0xf1efe8)), "white superstructure");
        // Hull is symmetric about x = 0.
        assert!((hi.x + lo.x).abs() < 0.05);
    }

    #[test]
    fn tram_meshes_all_kinds() {
        for &k in &TRANSIT_MESH_KINDS {
            let (v, i) = build_transit_mesh(k);
            check_mesh(&v, &i);
            let (lo, hi) = bounds(&v);
            let (hw, hh, hl) = kind_half_extents(k);
            assert!(hi.x <= hw + 0.6 && lo.x >= -hw - 0.6, "kind {k:#x} width");
            assert!(hi.y <= hh + 0.05, "kind {k:#x} height {}", hi.y);
            assert!(hi.z <= hl + 0.1 && lo.z >= -hl - 0.1, "kind {k:#x} length {} {}", lo.z, hi.z);
            if k != KIND_FERRY {
                assert!(lo.y >= -0.01 && lo.y < 0.1, "wheels on the rail, kind {k:#x}: {}", lo.y);
            }
        }
        let (n, _) = build_tram_mesh(KIND_TRAM_NOSTALGIC);
        assert!(n.iter().any(|x| x.color == hex(0x9c1f1a)), "nostalgic tram is red");
        let (t1, _) = build_tram_mesh(KIND_TRAM_T1);
        let (m, _) = build_tram_mesh(KIND_MARMARAY);
        let (_, hi_t1) = bounds(&t1);
        let (_, hi_m) = bounds(&m);
        assert!(hi_m.z > hi_t1.z * 1.8, "Marmaray cars are much longer");
        // Cab / gangway variants differ.
        let f = build_tram_mesh(KIND_TRAM_T1 | CAR_FRONT_CAB).0;
        let r = build_tram_mesh(KIND_TRAM_T1 | CAR_REAR_CAB).0;
        let headlights_front = f.iter().filter(|x| x.color == hex(0xfff6dc) && x.pos[2] > 0.0).count();
        let headlights_rear = r.iter().filter(|x| x.color == hex(0xfff6dc) && x.pos[2] > 0.0).count();
        assert!(headlights_front > 0 && headlights_rear == 0);
        let mid = build_tram_mesh(KIND_MARMARAY | CAR_MIDDLE).0;
        assert!(mid.iter().all(|x| x.color != hex(0xfff6dc)), "middle cars have no cab lights");
        let (_, hi_mid) = bounds(&mid);
        assert!(hi_mid.y > 3.6 + 1.5, "middle car carries the pantograph");
    }

    #[test]
    fn polyline_basics() {
        let p = Polyline::new(&[Vec3::ZERO, Vec3::ZERO, Vec3::new(3.0, 0.0, 4.0), Vec3::new(3.0, 0.0, 14.0), Vec3::splat(f32::NAN)]).unwrap();
        assert_eq!(p.points().len(), 3);
        assert!((p.len() - 15.0).abs() < 1e-5);
        assert!((p.at(2.5) - Vec3::new(1.5, 0.0, 2.0)).length() < 1e-5);
        assert!((p.at(10.0) - Vec3::new(3.0, 0.0, 9.0)).length() < 1e-5);
        assert_eq!(p.at(-5.0), Vec3::ZERO);
        assert_eq!(p.at(1e9), Vec3::new(3.0, 0.0, 14.0));
        assert_eq!(p.at(f32::NAN), Vec3::ZERO);
        assert!(p.distance_xz(Vec3::new(4.0, 50.0, 10.0)) - 1.0 < 1e-5);
        let r = p.reversed();
        assert_eq!(r.start(), p.end());
        assert!(Polyline::new(&[Vec3::ONE]).is_none());
    }

    #[test]
    fn ferry_fleet_uses_real_piers() {
        let sim = FerrySim::new();
        assert_eq!(sim.ferries.len(), FerrySim::FERRY_COUNT);
        assert_eq!(sim.routes.len(), 5);
        let em = ll(piers::EMINONU);
        let kad = ll(piers::KADIKOY);
        assert!(sim.routes[0].path.start().distance(em) < 1e-3);
        assert!(sim.routes[0].path.end().distance(kad) < 1e-3);
        assert!(sim.routes[4].path.end().distance(ll(piers::SARIYER)) < 1e-3);
        // Eminönü pier is west of Kadıköy and north of it (z = -lat).
        assert!(em.x < kad.x && em.z < kad.z);
        assert!(sim.routes.iter().all(|r| !r.from_osm));
    }

    #[test]
    fn ferries_follow_routes_dwell_turn_and_reverse() {
        let mut sim = FerrySim::new();
        let dt = 0.1;
        let mut t = 0.0;
        let mut seen_dwell = vec![false; sim.ferries.len()];
        let mut prev_yaw: Vec<f32> = sim.ferries.iter().map(|f| f.yaw).collect();
        for _ in 0..(3.0 * 3600.0 / dt) as usize {
            t += dt;
            sim.update(dt, t);
            for (k, f) in sim.ferries.iter().enumerate() {
                let r = &sim.routes[f.route];
                assert!(f.pos.is_finite() && f.yaw.is_finite());
                assert!(r.path.distance_xz(f.pos) < 0.05, "ferry left its route");
                assert!(f.speed <= r.vmax + 1e-3);
                assert!((f.pos.y - SEA_LEVEL).abs() < 0.2);
                assert!(f.roll.abs() < 0.08 && f.pitch.abs() < 0.02);
                let dy = wrap_angle(f.yaw - prev_yaw[k]).abs();
                assert!(dy <= FERRY_TURN_RATE * dt + 1e-4, "turn rate {dy}");
                prev_yaw[k] = f.yaw;
                if f.dwell > 0.0 {
                    seen_dwell[k] = true;
                    let m = margin(r.path.len());
                    assert!((f.s - m).abs() < 1e-3 || (f.s - (r.path.len() - m)).abs() < 1e-3, "dwell only at piers");
                }
            }
        }
        assert!(seen_dwell.iter().all(|d| *d));
        for f in &sim.ferries {
            assert!(f.trips >= 2, "ferry on {} only made {} trips", sim.routes[f.route].name, f.trips);
        }
        // Instances mirror ferry state.
        let mut out = Vec::new();
        sim.push_instances(&mut out);
        assert_eq!(out.len(), 14);
        assert!(out.iter().all(|i| i.kind == KIND_FERRY));
    }

    #[test]
    fn ferry_points_its_bow_along_the_route_when_cruising() {
        let mut sim = FerrySim::new();
        let mut t = 0.0;
        for _ in 0..6000 {
            t += 0.1;
            sim.update(0.1, t);
        }
        for f in &sim.ferries {
            if f.dwell <= 0.0 && f.speed > sim.routes[f.route].vmax * 0.8 {
                let want = desired_yaw(&sim.routes[f.route].path, f.s, f.dir);
                assert!(wrap_angle(want - f.yaw).abs() < 0.35, "bow misaligned while cruising");
            }
        }
    }

    #[test]
    fn osm_routes_are_matched_oriented_and_validated() {
        let em = ll(piers::EMINONU);
        let kad = ll(piers::KADIKOY);
        // OSM-style route drawn from Kadıköy to Eminönü (reverse direction), slightly offset.
        let mid = Vec3::new(1500.0, 0.0, -900.0);
        let good = OsmFerryRoute {
            name: "Eminönü - Kadıköy".into(),
            path: Polyline::new(&[kad + Vec3::new(30.0, 0.0, 10.0), mid, em + Vec3::new(-20.0, 0.0, 15.0)]).unwrap(),
        };
        let far = OsmFerryRoute { name: "Eminönü - Kadıköy (Turyol)".into(), path: Polyline::new(&[Vec3::new(9e3, 0.0, 9e3), Vec3::new(9.5e3, 0.0, 9e3)]).unwrap() };
        let sim = FerrySim::with_osm_routes(&[far, good]);
        let r = &sim.routes[0];
        assert!(r.from_osm);
        assert!(r.path.start().distance(em) < 40.0, "oriented to start at Eminönü");
        assert!(r.path.points().iter().any(|p| p.distance(mid) < 1e-3));
        // Other routes untouched.
        assert!(!sim.routes[1].from_osm);
        // Private operator only used when no Şehir Hatları route matches.
        let priv_route = OsmFerryRoute { name: "Kadıköy - Karaköy (Turyol)".into(), path: Polyline::new(&[kad, ll(piers::KARAKOY)]).unwrap() };
        let public = OsmFerryRoute { name: "Kadıköy - Karaköy".into(), path: Polyline::new(&[kad, mid, ll(piers::KARAKOY)]).unwrap() };
        let sim = FerrySim::with_osm_routes(&[priv_route, public]);
        assert_eq!(sim.routes[1].path.points().len(), 3);
    }

    fn straight_line_json(kind: u8, nost: u8, len_m: f32, stops: &[f32]) -> String {
        let mut p = Vec::new();
        let n = (len_m / 10.0) as usize;
        for i in 0..=n {
            let x = i as f32 * 10.0;
            p.push(format!("{},{},{}", (x * 10.0) as i32, (5.0 * 10.0 + x * 0.02 * 10.0) as i32, 1000));
        }
        let stops: Vec<String> = stops.iter().enumerate().map(|(i, s)| format!("[{s}, \"Durak {i}\"]")).collect();
        format!(r#"{{"lines":[{{"kind":{kind},"nost":{nost},"p":[{}],"stops":[{}],"L":{len_m},"mid":[0,0]}}],"ferries":[]}}"#, p.join(","), stops.join(","))
    }

    #[test]
    fn rail_lines_parse_spawn_and_classify() {
        let t1 = TramSim::from_lines_json(&straight_line_json(7, 0, 4000.0, &[500.0, 2000.0, 3500.0])).unwrap();
        assert_eq!(t1.lines.len(), 1);
        assert_eq!(t1.lines[0].kind, KIND_TRAM_T1);
        assert!((t1.lines[0].path.len() - 4000.0).abs() < 1.0);
        assert_eq!(t1.lines[0].stops, vec![500.0, 2000.0, 3500.0]);
        assert_eq!(t1.trains.len(), 2); // round(4000 / 1900)
        assert!(t1.trains.iter().all(|t| t.units == 3));
        let nost = TramSim::from_lines_json(&straight_line_json(7, 1, 1400.0, &[])).unwrap();
        assert_eq!(nost.lines[0].kind, KIND_TRAM_NOSTALGIC);
        assert_eq!(nost.trains[0].units, 1);
        let mar = TramSim::from_lines_json(&straight_line_json(6, 0, 16000.0, &[])).unwrap();
        assert_eq!(mar.lines[0].kind, KIND_MARMARAY);
        assert_eq!(mar.trains.len(), 3);
        // Too short for a Marmaray set: no vehicles.
        let short = TramSim::from_lines_json(&straight_line_json(6, 0, 250.0, &[])).unwrap();
        assert!(short.trains.is_empty());
        assert!(TramSim::from_lines_json("not json").is_err());
    }

    #[test]
    fn trams_stop_at_stations_and_reverse_at_termini() {
        let mut sim = TramSim::from_lines_json(&straight_line_json(7, 0, 3000.0, &[800.0, 1600.0, 2400.0])).unwrap();
        sim.trains.truncate(1);
        let total = sim.trains[0].total;
        let len = sim.lines[0].path.len();
        let mut stopped_at = Vec::new();
        let mut was_dwelling = false;
        for _ in 0..(3600.0 / 0.05) as usize {
            sim.update(0.05);
            let t = &sim.trains[0];
            assert!(t.s >= total - 1e-3 && t.s <= len + 1e-3);
            assert!(t.speed <= t.vmax + 1e-3);
            if t.dwell > 0.0 && !was_dwelling {
                stopped_at.push(t.s);
            }
            was_dwelling = t.dwell > 0.0;
        }
        let t = &sim.trains[0];
        assert!(t.stops_served >= 6, "served {}", t.stops_served);
        assert!(t.reversals >= 2, "reversals {}", t.reversals);
        // Every halt is at a station (offset by half the set length) or a terminus.
        for s in stopped_at {
            let near_stop = [800.0f32, 1600.0, 2400.0].iter().any(|q| (s - (q + total * 0.5)).abs() < 1.0);
            let terminus = (s - len).abs() < 1.0 || (s - total).abs() < 1.0;
            assert!(near_stop || terminus, "unexpected halt at {s}");
        }
    }

    #[test]
    fn rail_instances_follow_the_track() {
        let mut sim = TramSim::from_lines_json(&straight_line_json(6, 0, 16000.0, &[4000.0])).unwrap();
        for _ in 0..600 {
            sim.update(0.1);
        }
        let mut out = Vec::new();
        sim.push_instances(&mut out);
        assert_eq!(out.len(), sim.trains.len() * 5);
        let set = &out[0..5];
        assert_eq!(set[0].kind, KIND_MARMARAY | CAR_FRONT_CAB);
        assert_eq!(set[2].kind, KIND_MARMARAY | CAR_MIDDLE);
        assert_eq!(set[4].kind, KIND_MARMARAY | CAR_REAR_CAB);
        for w in set.windows(2) {
            let d = Vec3::from(w[0].pos).distance(Vec3::from(w[1].pos));
            assert!((d - 20.35).abs() < 0.05, "car spacing {d}");
        }
        for i in set {
            // Track runs along +x, rising 2 %: yaw = +90°, slight nose-up pitch.
            assert!((i.yaw - std::f32::consts::FRAC_PI_2).abs() < 1e-3);
            assert!((i.pitch - 0.02f32.atan()).abs() < 2e-3);
            assert!((i.pos[2] - 100.0).abs() < 1e-3);
        }
        let nost = TramSim::from_lines_json(&straight_line_json(7, 1, 1400.0, &[])).unwrap();
        let mut o = Vec::new();
        nost.push_instances(&mut o);
        assert!(o.iter().all(|i| i.kind == KIND_TRAM_NOSTALGIC));
    }

    #[test]
    fn tile_rails_fallback() {
        let mut p = Vec::new();
        for i in 0..=60 {
            p.extend_from_slice(&[i * 80, 30, 2500]); // 8 m steps in decimetres → 480 m
        }
        let d = DecodedTile {
            tx: 2,
            tz: -3,
            ox: 1000.0,
            oz: -1500.0,
            heights: vec![0.0; 49 * 49],
            classes: vec![0; 49 * 49],
            buildings: Vec::new(),
            roads: Vec::new(),
            junctions: Vec::new(),
            rails: vec![yt_data::RawRail { w: 0.0, k: 7, p, br: 0 }],
            mosques: Vec::new(),
            coastlines: Vec::new(),
            piers: Vec::new(),
            walls: Vec::new(),
        };
        let mut sim = TransitSim::new();
        sim.add_tile_rails(&d);
        assert_eq!(sim.trams.lines.len(), 1);
        assert_eq!(sim.trams.lines[0].kind, KIND_TRAM_T1);
        assert!((sim.trams.lines[0].path.start() - Vec3::new(1000.0, 3.0, -1250.0)).length() < 1e-3);
        assert_eq!(sim.trams.trains.len(), 1);
        for _ in 0..3000 {
            sim.update(0.1, 0.0);
        }
        assert!(sim.trams.trains[0].reversals >= 1);
        assert_eq!(sim.instances().len(), 14 + 3);
    }

    #[test]
    fn transit_sim_handles_bad_dt_and_queries() {
        let mut sim = TransitSim::new();
        let before: Vec<_> = sim.instances().to_vec();
        sim.update(f32::NAN, f32::NAN);
        sim.update(-1.0, 0.0);
        assert_eq!(sim.instances().len(), before.len());
        for (a, b) in before.iter().zip(sim.instances()) {
            assert!((Vec3::from(a.pos) - Vec3::from(b.pos)).length() < 0.3, "no movement for invalid dt");
        }
        sim.update(1e6, 1.0); // clamped
        assert!(sim.instances().iter().all(|i| Vec3::from(i.pos).is_finite()));
        let em = ll(piers::EMINONU);
        let near: Vec<_> = sim.instances_near(em.x, em.z, 3000.0).collect();
        assert!(!near.is_empty());
        assert_eq!(sim.instances_near(1e7, 1e7, 10.0).count(), 0);
    }

    #[test]
    fn model_matrix_conventions() {
        let i = TransitInstance { pos: [1.0, 2.0, 3.0], yaw: 0.0, pitch: 0.0, roll: 0.0, kind: 0 };
        assert!((i.model_matrix().transform_point3(Vec3::Z) - Vec3::new(1.0, 2.0, 4.0)).length() < 1e-5);
        let y = TransitInstance { yaw: std::f32::consts::FRAC_PI_2, pos: [0.0; 3], ..i };
        assert!((y.model_matrix().transform_vector3(Vec3::Z) - Vec3::X).length() < 1e-5);
        let p = TransitInstance { pitch: 0.3, pos: [0.0; 3], ..i };
        assert!(p.model_matrix().transform_vector3(Vec3::Z).y > 0.29, "positive pitch is nose-up");
        let r = TransitInstance { roll: 0.2, pos: [0.0; 3], ..i };
        assert!(r.model_matrix().transform_vector3(Vec3::X).y > 0.19);
    }

    #[test]
    fn real_lines_json_if_present() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../public");
        if !path.join("tiles/lines.json").exists() {
            return;
        }
        let mut sim = TransitSim::load(&path);
        assert!(sim.trams.lines.len() >= 20, "rail lines {}", sim.trams.lines.len());
        assert!(sim.trams.lines.iter().any(|l| l.kind == KIND_TRAM_NOSTALGIC));
        assert!(sim.trams.lines.iter().any(|l| l.kind == KIND_MARMARAY));
        assert!(sim.ferries.routes.iter().filter(|r| r.from_osm).count() >= 2);
        let mut t = 0.0;
        for _ in 0..600 {
            t += 0.1;
            sim.update(0.1, t);
        }
        assert!(sim.instances().len() > 14 + 50);
        for i in sim.instances() {
            assert!(Vec3::from(i.pos).is_finite() && i.yaw.is_finite() && i.pitch.is_finite());
            assert!(TRANSIT_MESH_KINDS.contains(&i.kind), "kind {:#x} has a mesh", i.kind);
        }
    }
}
