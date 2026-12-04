//! Üsküdar – Salacak – Kız Kulesi AAA reference zone.
//!
//! Extra street furniture and vegetation generated **only** for tiles that
//! intersect the 1.2 km × 1.2 km zone `x ∈ [2100, 3300], z ∈ [-2600, -1400]`
//! (Üsküdar square & pier, Salacak shore, the view to Kız Kulesi). Everything
//! is derived from the existing tile data (coastlines, roads, buildings,
//! land-cover classes, heights) — no new map data:
//!
//! * Seawall promenade: granite coping, a dark stone paving strip, cast-iron
//!   railings (posts + two rails, with collision), benches facing the sea,
//!   litter bins and promenade lamps.
//! * Classic Istanbul street lamps along carriageways (double-arm on main
//!   roads). Lantern glass uses `MAT_VEHICLE_GLASS` with `extra = 1.0`, which
//!   the world shader renders as a warm glow that brightens at night.
//! * Üsküdar and Salacak pier details: concrete deck, mooring bollards
//!   (babalar), railings, a stone pier pavilion with a tiled hip roof and a
//!   metal canopy on columns.
//! * Richer vegetation: çınar (plane), selvi (cypress) and erguvan (Judas tree)
//!   in parks, along the shore and on wide streets.

use crate::collision::{CollisionEdge, edges_from_box};
use crate::transit::MAT_VEHICLE_GLASS;
use crate::{
    MAT_COBBLE, MAT_METAL, MAT_MOSQUE, MAT_ROOF_TILE, MAT_TREE, MAT_WALL, MeshBuf, SIDEWALK_H, SIDEWALK_W, add_tree_blob, in_poly,
    mul3, s_rand, srgb_hex,
};
use std::f32::consts::{PI, TAU};
use yt_data::{DecodedTile, TILE_SIZE};

/// Zone bounds (world XZ).
pub const ZONE_MIN: [f32; 2] = [2100.0, -2600.0];
pub const ZONE_MAX: [f32; 2] = [3300.0, -1400.0];

/// Pier anchors (lat, lon): Üsküdar İskelesi and Salacak İskelesi.
pub const PIERS: [(&str, f64, f64, f32, f32); 2] = [
    // name, lat, lon, length (m, out to sea), width (m)
    ("Uskudar Iskelesi", 41.0262, 29.0136, 30.0, 16.0),
    ("Salacak Iskelesi", 41.0230, 29.0068, 20.0, 8.0),
];

/// Is the world point inside the reference zone?
#[inline]
pub fn in_zone(x: f32, z: f32) -> bool {
    x >= ZONE_MIN[0] && x <= ZONE_MAX[0] && z >= ZONE_MIN[1] && z <= ZONE_MAX[1]
}

/// Does tile `(tx, tz)` intersect the reference zone?
pub fn tile_in_zone(tx: i32, tz: i32) -> bool {
    let x0 = tx as f32 * TILE_SIZE;
    let z0 = tz as f32 * TILE_SIZE;
    x0 < ZONE_MAX[0] && x0 + TILE_SIZE > ZONE_MIN[0] && z0 < ZONE_MAX[1] && z0 + TILE_SIZE > ZONE_MIN[1]
}

/// What [`decorate_tile`] added (for tests / HUD statistics).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ZoneStats {
    pub street_lamps: u32,
    pub promenade_lamps: u32,
    pub benches: u32,
    pub bins: u32,
    pub railing_posts: u32,
    pub bollards: u32,
    pub piers: u32,
    pub cinar: u32,
    pub selvi: u32,
    pub erguvan: u32,
    pub verts_added: u32,
    pub collision_edges_added: u32,
}

impl ZoneStats {
    pub fn trees(&self) -> u32 {
        self.cinar + self.selvi + self.erguvan
    }
}

// ----------------------------------------------------------------------------
// Geometry helpers (all support the `extra` vertex channel)
// ----------------------------------------------------------------------------

/// Oriented box: centre `(x, z)`, unit axis `(ux, uz)`, half sizes along /
/// across the axis, from `y0` to `y1`. Includes the top face.
#[allow(clippy::too_many_arguments)]
fn obox(buf: &mut MeshBuf, x: f32, z: f32, ux: f32, uz: f32, hu: f32, hv: f32, y0: f32, y1: f32, col: [f32; 3], mat: u32, extra: f32) {
    let p = |a: f32, b: f32, y: f32| [x + ux * hu * a - uz * hv * b, y, z + uz * hu * a + ux * hv * b];
    let k = [[-1.0_f32, -1.0], [1.0, -1.0], [1.0, 1.0], [-1.0, 1.0]];
    let uvs = [0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0, 0.0];
    for i in 0..4 {
        let [a, b] = k[i];
        let [c, d] = k[(i + 1) % 4];
        buf.quad(p(a, b, y0), p(a, b, y1), p(c, d, y1), p(c, d, y0), col, uvs, mat, extra);
    }
    buf.quad(p(-1.0, -1.0, y1), p(-1.0, 1.0, y1), p(1.0, 1.0, y1), p(1.0, -1.0, y1), col, uvs, mat, extra);
}

/// Bottom face of an oriented box (for floating objects such as lanterns).
#[allow(clippy::too_many_arguments)]
fn obox_bottom(buf: &mut MeshBuf, x: f32, z: f32, ux: f32, uz: f32, hu: f32, hv: f32, y0: f32, col: [f32; 3], mat: u32, extra: f32) {
    let p = |a: f32, b: f32| [x + ux * hu * a - uz * hv * b, y0, z + uz * hu * a + ux * hv * b];
    buf.quad(p(-1.0, -1.0), p(1.0, -1.0), p(1.0, 1.0), p(-1.0, 1.0), col, [0.0; 8], mat, extra);
}

/// Vertical (optionally tapered) prism with optional caps.
#[allow(clippy::too_many_arguments)]
fn prism(buf: &mut MeshBuf, x: f32, z: f32, y0: f32, y1: f32, r0: f32, r1: f32, segs: usize, rot: f32, col: [f32; 3], mat: u32, extra: f32, caps: (bool, bool)) {
    let segs = segs.max(3);
    let pt = |i: usize, r: f32, y: f32| {
        let t = rot + (i as f32 / segs as f32) * TAU;
        [x + t.cos() * r, y, z + t.sin() * r]
    };
    for i in 0..segs {
        buf.quad(pt(i, r0, y0), pt(i, r1, y1), pt(i + 1, r1, y1), pt(i + 1, r0, y0), col, [0.0; 8], mat, extra);
    }
    if caps.1 {
        let c = [x, y1, z];
        for i in 0..segs {
            buf.tri(c, pt(i + 1, r1, y1), pt(i, r1, y1), col, [0.0; 6], mat, extra);
        }
    }
    if caps.0 {
        let c = [x, y0, z];
        for i in 0..segs {
            buf.tri(c, pt(i, r0, y0), pt(i + 1, r0, y0), col, [0.0; 6], mat, extra);
        }
    }
}

/// Cone / pyramid.
#[allow(clippy::too_many_arguments)]
fn cone(buf: &mut MeshBuf, x: f32, z: f32, y0: f32, h: f32, r: f32, segs: usize, rot: f32, col: [f32; 3], mat: u32) {
    let tip = [x, y0 + h, z];
    for i in 0..segs {
        let t0 = rot + (i as f32 / segs as f32) * TAU;
        let t1 = rot + ((i + 1) as f32 / segs as f32) * TAU;
        buf.tri([x + t0.cos() * r, y0, z + t0.sin() * r], tip, [x + t1.cos() * r, y0, z + t1.sin() * r], col, [0.0; 6], mat, 0.0);
    }
}

/// Thin square bar between two points (railings).
fn bar(buf: &mut MeshBuf, a: [f32; 3], b: [f32; 3], half: f32, col: [f32; 3], mat: u32) {
    let dx = b[0] - a[0];
    let dz = b[2] - a[2];
    let l = dx.hypot(dz);
    if l < 1e-3 {
        return;
    }
    let (sx, sz) = (-dz / l * half, dx / l * half);
    let p = |q: [f32; 3], s: f32, t: f32| [q[0] + sx * s, q[1] + half * t, q[2] + sz * s];
    // top, bottom, two sides
    buf.quad(p(a, -1.0, 1.0), p(a, 1.0, 1.0), p(b, 1.0, 1.0), p(b, -1.0, 1.0), col, [0.0; 8], mat, 0.0);
    buf.quad(p(a, 1.0, -1.0), p(a, -1.0, -1.0), p(b, -1.0, -1.0), p(b, 1.0, -1.0), col, [0.0; 8], mat, 0.0);
    buf.quad(p(a, 1.0, -1.0), p(b, 1.0, -1.0), p(b, 1.0, 1.0), p(a, 1.0, 1.0), col, [0.0; 8], mat, 0.0);
    buf.quad(p(a, -1.0, 1.0), p(b, -1.0, 1.0), p(b, -1.0, -1.0), p(a, -1.0, -1.0), col, [0.0; 8], mat, 0.0);
}

// ----------------------------------------------------------------------------
// Street furniture
// ----------------------------------------------------------------------------

struct Palette {
    iron: [f32; 3],
    lantern: [f32; 3],
    stone: [f32; 3],
    coping: [f32; 3],
    granite: [f32; 3],
    wood: [f32; 3],
    bin: [f32; 3],
    bollard: [f32; 3],
    concrete: [f32; 3],
    canopy: [f32; 3],
    column: [f32; 3],
    roof: [f32; 3],
    pavilion: [f32; 3],
}

impl Palette {
    fn new() -> Self {
        Self {
            iron: srgb_hex(0x1f2b25),
            lantern: srgb_hex(0xf6e5b8),
            stone: srgb_hex(0xc9bea8),
            coping: srgb_hex(0xd8d0bf),
            granite: srgb_hex(0x8a8781),
            wood: srgb_hex(0x8a5a36),
            bin: srgb_hex(0x2c4a36),
            bollard: srgb_hex(0x1b1c1d),
            concrete: srgb_hex(0xa9a59c),
            canopy: srgb_hex(0x6b7680),
            column: srgb_hex(0xdcdcd6),
            roof: srgb_hex(0xa9553c),
            pavilion: srgb_hex(0xe9e1cf),
        }
    }
}

/// Classic Istanbul cast-iron lamp. `double` = two lanterns on a crossbar.
/// `(ax, az)` is the crossbar direction (usually the road tangent).
#[allow(clippy::too_many_arguments)]
fn street_lamp(buf: &mut MeshBuf, edges: &mut Vec<CollisionEdge>, pal: &Palette, x: f32, y: f32, z: f32, ax: f32, az: f32, double: bool) {
    let h = if double { 5.6 } else { 4.4 };
    // Fluted plinth + base ring
    prism(buf, x, z, y - 0.05, y + 0.55, 0.22, 0.17, 8, 0.0, pal.iron, MAT_METAL, 0.0, (false, true));
    prism(buf, x, z, y + 0.55, y + 0.7, 0.13, 0.13, 8, 0.0, pal.iron, MAT_METAL, 0.0, (false, false));
    // Tapered pole with a decorative collar
    prism(buf, x, z, y + 0.7, y + h, 0.085, 0.06, 8, 0.0, pal.iron, MAT_METAL, 0.0, (false, false));
    prism(buf, x, z, y + h * 0.62, y + h * 0.62 + 0.12, 0.11, 0.11, 8, 0.0, pal.iron, MAT_METAL, 0.0, (false, true));
    let mut heads: Vec<(f32, f32)> = Vec::with_capacity(2);
    if double {
        let arm = 0.75;
        let (ux, uz) = (ax, az);
        bar(buf, [x - ux * arm, y + h - 0.05, z - uz * arm], [x + ux * arm, y + h - 0.05, z + uz * arm], 0.04, pal.iron, MAT_METAL);
        // Scroll braces
        bar(buf, [x, y + h - 0.6, z], [x - ux * arm * 0.7, y + h - 0.08, z - uz * arm * 0.7], 0.025, pal.iron, MAT_METAL);
        bar(buf, [x, y + h - 0.6, z], [x + ux * arm * 0.7, y + h - 0.08, z + uz * arm * 0.7], 0.025, pal.iron, MAT_METAL);
        heads.push((x - ux * arm, z - uz * arm));
        heads.push((x + ux * arm, z + uz * arm));
        cone(buf, x, z, y + h, 0.35, 0.06, 6, 0.0, pal.iron, MAT_METAL);
    } else {
        heads.push((x, z));
    }
    for (hx, hz) in heads {
        let base = if double { y + h - 0.05 } else { y + h };
        // Lantern: iron cup, glowing tapered hexagonal glass, crown and finial.
        prism(buf, hx, hz, base, base + 0.12, 0.09, 0.17, 6, 0.0, pal.iron, MAT_METAL, 0.0, (true, false));
        prism(buf, hx, hz, base + 0.12, base + 0.68, 0.16, 0.24, 6, PI / 6.0, pal.lantern, MAT_VEHICLE_GLASS, 1.0, (true, false));
        prism(buf, hx, hz, base + 0.68, base + 0.74, 0.29, 0.29, 6, PI / 6.0, pal.iron, MAT_METAL, 0.0, (true, true));
        cone(buf, hx, hz, base + 0.74, 0.3, 0.27, 6, PI / 6.0, pal.iron, MAT_METAL);
        prism(buf, hx, hz, base + 1.04, base + 1.18, 0.025, 0.012, 4, 0.0, pal.iron, MAT_METAL, 0.0, (false, false));
    }
    edges_from_box(x, z, 1.0, 0.0, 0.2, 0.2, y - 0.3, y + h, edges);
}

/// Park bench facing direction `(fx, fz)` (the direction a seated person looks).
fn bench(buf: &mut MeshBuf, edges: &mut Vec<CollisionEdge>, pal: &Palette, x: f32, y: f32, z: f32, fx: f32, fz: f32) {
    // Bench length runs along the tangent t = (fz, -fx)... use (ux, uz) = tangent.
    let (ux, uz) = (-fz, fx);
    let half_len = 0.95;
    // Cast-iron side frames
    for s in [-1.0_f32, 1.0] {
        let cx = x + ux * half_len * 0.92 * s;
        let cz = z + uz * half_len * 0.92 * s;
        obox(buf, cx, cz, ux, uz, 0.04, 0.26, y, y + 0.45, pal.iron, MAT_METAL, 0.0);
        // Back support leaning backwards
        let bx = cx - fx * 0.24;
        let bz = cz - fz * 0.24;
        obox(buf, bx, bz, ux, uz, 0.035, 0.035, y + 0.45, y + 0.92, pal.iron, MAT_METAL, 0.0);
    }
    // Seat slats
    for k in 0..4 {
        let o = -0.18 + k as f32 * 0.12;
        obox(buf, x + fx * o, z + fz * o, ux, uz, half_len, 0.045, y + 0.42, y + 0.47, pal.wood, MAT_WALL, 0.0);
    }
    // Back slats
    for k in 0..3 {
        let yy = y + 0.56 + k as f32 * 0.13;
        obox(buf, x - fx * 0.26, z - fz * 0.26, ux, uz, half_len, 0.02, yy, yy + 0.08, pal.wood, MAT_WALL, 0.0);
    }
    edges_from_box(x, z, ux, uz, half_len, 0.32, y - 0.2, y + 0.95, edges);
}

fn litter_bin(buf: &mut MeshBuf, edges: &mut Vec<CollisionEdge>, pal: &Palette, x: f32, y: f32, z: f32) {
    prism(buf, x, z, y, y + 0.08, 0.2, 0.2, 10, 0.0, pal.bollard, MAT_METAL, 0.0, (false, true));
    prism(buf, x, z, y + 0.08, y + 0.82, 0.22, 0.25, 10, 0.0, pal.bin, MAT_METAL, 0.0, (false, false));
    prism(buf, x, z, y + 0.82, y + 0.92, 0.27, 0.2, 10, 0.0, pal.bollard, MAT_METAL, 0.0, (false, true));
    edges_from_box(x, z, 1.0, 0.0, 0.26, 0.26, y - 0.2, y + 0.95, edges);
}

fn bollard(buf: &mut MeshBuf, pal: &Palette, x: f32, y: f32, z: f32) {
    // Mooring bollard ("baba"): squat post with a mushroom head.
    prism(buf, x, z, y, y + 0.08, 0.26, 0.24, 10, 0.0, pal.bollard, MAT_METAL, 0.0, (false, true));
    prism(buf, x, z, y + 0.08, y + 0.5, 0.17, 0.15, 10, 0.0, pal.bollard, MAT_METAL, 0.0, (false, false));
    prism(buf, x, z, y + 0.5, y + 0.62, 0.24, 0.22, 10, 0.0, pal.bollard, MAT_METAL, 0.0, (true, true));
}

// ----------------------------------------------------------------------------
// Trees
// ----------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TreeKind {
    /// Platanus orientalis — huge spreading crown, mottled pale bark.
    Cinar,
    /// Cupressus sempervirens — tall narrow column.
    Selvi,
    /// Cercis siliquastrum — Istanbul's purple-pink spring blossom.
    Erguvan,
}

fn tree(buf: &mut MeshBuf, edges: &mut Vec<CollisionEdge>, x: f32, y: f32, z: f32, s: f32, kind: TreeKind, seed: f32) {
    match kind {
        TreeKind::Cinar => {
            let bark = mul3(srgb_hex(0xa49880), 0.9 + 0.2 * s_rand(seed, 3.0));
            let th = 4.2 * s;
            prism(buf, x, z, y - 0.3, y + th, 0.42 * s, 0.30 * s, 7, seed, bark, MAT_WALL, 0.0, (false, false));
            // Two main limbs
            for (k, a) in [(0.0_f32, 0.7_f32), (1.0, 2.6), (2.0, 4.4)] {
                let ang = a + seed;
                let ex = x + ang.cos() * 1.5 * s;
                let ez = z + ang.sin() * 1.5 * s;
                bar(buf, [x, y + th - 0.6 * s, z], [ex, y + th + (1.0 + k * 0.3) * s, ez], 0.12 * s, bark, MAT_WALL);
            }
            let leaf = mul3(srgb_hex(0x56743d), 0.9 + 0.2 * s_rand(seed, 7.0));
            let cy = y + th + 2.2 * s;
            add_tree_blob(buf, x, cy + 0.8 * s, z, 3.4 * s, 2.4 * s, leaf);
            add_tree_blob(buf, x + 2.0 * s, cy, z + 0.8 * s, 2.3 * s, 1.8 * s, mul3(leaf, 0.93));
            add_tree_blob(buf, x - 1.8 * s, cy + 0.2 * s, z - 1.2 * s, 2.4 * s, 1.9 * s, mul3(leaf, 0.88));
            add_tree_blob(buf, x - 0.4 * s, cy - 0.3 * s, z + 2.0 * s, 2.0 * s, 1.6 * s, mul3(leaf, 0.96));
            edges_from_box(x, z, 1.0, 0.0, 0.45 * s, 0.45 * s, y - 0.5, y + th, edges);
        }
        TreeKind::Selvi => {
            let bark = srgb_hex(0x5a4636);
            prism(buf, x, z, y - 0.3, y + 1.2 * s, 0.22 * s, 0.18 * s, 6, seed, bark, MAT_WALL, 0.0, (false, false));
            let leaf = mul3(srgb_hex(0x2e4a2b), 0.92 + 0.16 * s_rand(seed, 5.0));
            // Stacked, narrowing column ending in a point.
            add_tree_blob(buf, x, y + 3.0 * s, z, 1.25 * s, 2.4 * s, leaf);
            add_tree_blob(buf, x, y + 6.0 * s, z, 1.05 * s, 2.3 * s, mul3(leaf, 0.95));
            add_tree_blob(buf, x, y + 8.6 * s, z, 0.75 * s, 1.9 * s, mul3(leaf, 0.9));
            prism(buf, x, z, y + 9.8 * s, y + 11.2 * s, 0.42 * s, 0.02, 7, seed, mul3(leaf, 0.88), MAT_TREE, 0.0, (false, false));
            edges_from_box(x, z, 1.0, 0.0, 0.3 * s, 0.3 * s, y - 0.5, y + 4.0, edges);
        }
        TreeKind::Erguvan => {
            let bark = srgb_hex(0x4a3b33);
            let th = 2.2 * s;
            // Multi-stem trunk
            for k in 0..3 {
                let a = seed + k as f32 * 2.1;
                let ex = x + a.cos() * 0.7 * s;
                let ez = z + a.sin() * 0.7 * s;
                bar(buf, [x, y - 0.2, z], [ex, y + th, ez], 0.09 * s, bark, MAT_WALL);
            }
            let bloom = if s_rand(seed, 11.0) > 0.25 { srgb_hex(0xb4508a) } else { srgb_hex(0xc8789f) };
            let cy = y + th + 1.0 * s;
            add_tree_blob(buf, x, cy + 0.5 * s, z, 2.0 * s, 1.5 * s, bloom);
            add_tree_blob(buf, x + 1.2 * s, cy, z + 0.3 * s, 1.4 * s, 1.1 * s, mul3(bloom, 0.92));
            add_tree_blob(buf, x - 1.1 * s, cy + 0.1 * s, z - 0.6 * s, 1.3 * s, 1.0 * s, mul3(bloom, 0.88));
            // A little green under the blossom
            add_tree_blob(buf, x + 0.2 * s, cy - 0.6 * s, z + 1.0 * s, 1.2 * s, 0.8 * s, srgb_hex(0x5d7444));
            edges_from_box(x, z, 1.0, 0.0, 0.35 * s, 0.35 * s, y - 0.5, y + th, edges);
        }
    }
}

fn pick_tree(r: f32) -> TreeKind {
    if r < 0.40 {
        TreeKind::Cinar
    } else if r < 0.72 {
        TreeKind::Erguvan
    } else {
        TreeKind::Selvi
    }
}

// ----------------------------------------------------------------------------
// Placement context
// ----------------------------------------------------------------------------

struct Building {
    poly: Vec<f32>,
    min: [f32; 2],
    max: [f32; 2],
}

struct RoadLine {
    a: [f32; 2],
    b: [f32; 2],
    /// Half width of carriageway + sidewalks.
    hw: f32,
}

struct Ctx {
    buildings: Vec<Building>,
    roads: Vec<RoadLine>,
    placed: Vec<[f32; 2]>,
}

impl Ctx {
    fn new(d: &DecodedTile) -> Self {
        let mut buildings = Vec::with_capacity(d.buildings.len());
        for b in &d.buildings {
            let n = b.p.len() / 2;
            if n < 3 {
                continue;
            }
            let mut poly = Vec::with_capacity(n * 2);
            let (mut mn, mut mx) = ([f32::MAX; 2], [f32::MIN; 2]);
            for i in 0..n {
                let x = d.ox + b.p[i * 2] as f32 / 10.0;
                let z = d.oz + b.p[i * 2 + 1] as f32 / 10.0;
                poly.push(x);
                poly.push(z);
                mn = [mn[0].min(x), mn[1].min(z)];
                mx = [mx[0].max(x), mx[1].max(z)];
            }
            buildings.push(Building { poly, min: mn, max: mx });
        }
        let mut roads = Vec::new();
        for r in &d.roads {
            let n = r.p.len() / 3;
            let walk = r.k >= 1 && r.k <= 2;
            let hw = r.w * 0.5 + if walk { SIDEWALK_W } else { 0.0 };
            for i in 1..n {
                roads.push(RoadLine {
                    a: [d.ox + r.p[(i - 1) * 3] as f32 / 10.0, d.oz + r.p[(i - 1) * 3 + 2] as f32 / 10.0],
                    b: [d.ox + r.p[i * 3] as f32 / 10.0, d.oz + r.p[i * 3 + 2] as f32 / 10.0],
                    hw,
                });
            }
        }
        Self { buildings, roads, placed: Vec::new() }
    }

    fn in_building(&self, x: f32, z: f32, pad: f32) -> bool {
        self.buildings.iter().any(|b| {
            x >= b.min[0] - pad && x <= b.max[0] + pad && z >= b.min[1] - pad && z <= b.max[1] + pad && {
                in_poly(x, z, &b.poly)
                    || (pad > 0.0
                        && [(pad, 0.0), (-pad, 0.0), (0.0, pad), (0.0, -pad)].iter().any(|&(dx, dz)| in_poly(x + dx, z + dz, &b.poly)))
            }
        })
    }

    /// Clearance to the nearest carriageway edge (negative = on the road).
    fn road_clearance(&self, x: f32, z: f32) -> f32 {
        let mut best = f32::MAX;
        for r in &self.roads {
            let (abx, abz) = (r.b[0] - r.a[0], r.b[1] - r.a[1]);
            let ab2 = abx * abx + abz * abz;
            let t = if ab2 > 1e-6 { (((x - r.a[0]) * abx + (z - r.a[1]) * abz) / ab2).clamp(0.0, 1.0) } else { 0.0 };
            let d = (x - r.a[0] - abx * t).hypot(z - r.a[1] - abz * t) - r.hw;
            best = best.min(d);
        }
        best
    }

    fn too_close(&self, x: f32, z: f32, r: f32) -> bool {
        self.placed.iter().any(|p| (p[0] - x).hypot(p[1] - z) < r)
    }
}

// ----------------------------------------------------------------------------
// Decoration passes
// ----------------------------------------------------------------------------

/// Add the zone's street furniture, piers and vegetation to a tile's world
/// mesh and collision edges. No-op for tiles outside the zone.
pub fn decorate_tile(d: &DecodedTile, wb: &mut MeshBuf, edges: &mut Vec<CollisionEdge>) -> ZoneStats {
    let mut st = ZoneStats::default();
    if !tile_in_zone(d.tx, d.tz) {
        return st;
    }
    let v0 = wb.verts.len();
    let e0 = edges.len();
    let pal = Palette::new();
    let mut ctx = Ctx::new(d);

    // Piers first: their shore points open gaps in the promenade railing.
    let mut gaps: Vec<([f32; 2], f32)> = Vec::new();
    for &(_, lat, lon, len, width) in &PIERS {
        let [px, pz] = yt_data::to_xz(lat, lon);
        if px >= d.ox && px < d.ox + TILE_SIZE && pz >= d.oz && pz < d.oz + TILE_SIZE {
            let (shore, sea) = pier_frame(d, px, pz);
            gaps.push((shore, width * 0.5 + 1.0));
            pier(wb, edges, &pal, &mut ctx, shore, sea, len, width, &mut st);
        }
    }
    promenade(d, wb, edges, &pal, &mut ctx, &gaps, &mut st);
    street_lamps(d, wb, edges, &pal, &mut ctx, &mut st);
    park_trees(d, wb, edges, &mut ctx, &mut st);

    st.verts_added = (wb.verts.len() - v0) as u32;
    st.collision_edges_added = (edges.len() - e0) as u32;
    st
}

/// Coastline points of the tile as world XZ polylines.
fn coast_polylines(d: &DecodedTile) -> Vec<Vec<[f32; 2]>> {
    d.coastlines
        .iter()
        .filter(|cl| cl.len() >= 4)
        .map(|cl| (0..cl.len() / 2).map(|i| [d.ox + cl[i * 2] as f32 / 10.0, d.oz + cl[i * 2 + 1] as f32 / 10.0]).collect())
        .collect()
}

/// Same "promenade exists here" rule as `build_tile`'s coastline pass.
fn promenade_side(d: &DecodedTile, a: [f32; 2], b: [f32; 2]) -> Option<(f32, f32, f32, f32, f32)> {
    let dx = b[0] - a[0];
    let dz = b[1] - a[1];
    let l = dx.hypot(dz);
    if l < 0.5 {
        return None;
    }
    let (nx, nz) = (dz / l, -dx / l);
    if matches!(d.sample_class(a[0] + nx * 16.0, a[1] + nz * 16.0), 2 | 5 | 7) {
        return None;
    }
    Some((dx / l, dz / l, nx, nz, l))
}

#[allow(clippy::too_many_arguments)]
fn promenade(d: &DecodedTile, wb: &mut MeshBuf, edges: &mut Vec<CollisionEdge>, pal: &Palette, ctx: &mut Ctx, gaps: &[([f32; 2], f32)], st: &mut ZoneStats) {
    const WALL_TOP: f32 = 1.32;
    const WALK_Y: f32 = 1.34;
    let in_gap = |p: [f32; 2], extra: f32| gaps.iter().any(|(c, r)| (p[0] - c[0]).hypot(p[1] - c[1]) < r + extra);
    for line in coast_polylines(d) {
        let mut run = 0.0_f32;
        let mut next_post = 0.0_f32;
        let mut next_lamp = 8.0_f32;
        let mut next_bench = 20.0_f32;
        let mut next_tree = 4.0_f32;
        let mut bench_i = 0u32;
        let mut tree_i = 0u32;
        let mut prev_post: Option<[f32; 3]> = None;
        for w in line.windows(2) {
            let (a, b) = (w[0], w[1]);
            let mid = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
            let Some((tx, tz, nx, nz, l)) = promenade_side(d, a, b) else {
                run += (b[0] - a[0]).hypot(b[1] - a[1]);
                prev_post = None;
                continue;
            };
            if !in_zone(mid[0], mid[1]) {
                run += l;
                prev_post = None;
                continue;
            }
            let at = |s: f32, o: f32| [a[0] + tx * s + nx * o, a[1] + tz * s + nz * o];
            let walk_y = |p: [f32; 2]| d.sample_height(p[0], p[1]).max(WALK_Y);

            // Granite coping on the wall crown.
            let c0 = at(l * 0.5, 0.22);
            obox(wb, c0[0], c0[1], tx, tz, l * 0.5 + 0.02, 0.32, WALL_TOP - 0.05, WALL_TOP + 0.14, pal.coping, MAT_WALL, 0.0);
            // Dark stone paving strip.
            let (p0, p1, p2, p3) = (at(0.0, 0.6), at(l, 0.6), at(l, 2.7), at(0.0, 2.7));
            let yy = WALK_Y + 0.015;
            wb.quad(
                [p0[0], yy, p0[1]],
                [p3[0], yy, p3[1]],
                [p2[0], yy, p2[1]],
                [p1[0], yy, p1[1]],
                pal.granite,
                [p0[0] / 1.2, p0[1] / 1.2, p3[0] / 1.2, p3[1] / 1.2, p2[0] / 1.2, p2[1] / 1.2, p1[0] / 1.2, p1[1] / 1.2],
                MAT_COBBLE,
                0.0,
            );
            // Railing: posts every 2.2 m, rails between consecutive posts.
            let rail_off = 0.32;
            let y_rail0 = WALL_TOP + 0.14;
            while next_post <= run + l {
                let s = next_post - run;
                let p = at(s, rail_off);
                next_post += 2.2;
                if in_gap(p, 0.0) {
                    // Opening onto a pier.
                    prev_post = None;
                    continue;
                }
                obox(wb, p[0], p[1], tx, tz, 0.045, 0.045, y_rail0, y_rail0 + 1.05, pal.iron, MAT_METAL, 0.0);
                // Small finial ball.
                prism(wb, p[0], p[1], y_rail0 + 1.05, y_rail0 + 1.13, 0.06, 0.03, 6, 0.0, pal.iron, MAT_METAL, 0.0, (false, true));
                let top = [p[0], y_rail0 + 1.0, p[1]];
                if let Some(pp) = prev_post {
                    bar(wb, pp, top, 0.035, pal.iron, MAT_METAL);
                    bar(wb, [pp[0], y_rail0 + 0.5, pp[2]], [top[0], y_rail0 + 0.5, top[2]], 0.02, pal.iron, MAT_METAL);
                    bar(wb, [pp[0], y_rail0 + 0.1, pp[2]], [top[0], y_rail0 + 0.1, top[2]], 0.025, pal.iron, MAT_METAL);
                    // Collision for this span (spans, not whole segments, so pier openings stay open).
                    let (sx, sz) = (top[0] - pp[0], top[2] - pp[2]);
                    let sl = sx.hypot(sz);
                    if sl > 0.05 {
                        let (cx, cz) = ((top[0] + pp[0]) * 0.5, (top[2] + pp[2]) * 0.5);
                        edges_from_box(cx, cz, sx / sl, sz / sl, sl * 0.5 + 0.05, 0.08, WALL_TOP - 0.3, y_rail0 + 1.1, edges);
                    }
                }
                prev_post = Some(top);
                st.railing_posts += 1;
            }

            // Promenade lamps.
            while next_lamp <= run + l {
                let p = at(next_lamp - run, 5.0);
                if !in_gap(p, 2.0) && !ctx.in_building(p[0], p[1], 0.5) && !ctx.too_close(p[0], p[1], 6.0) {
                    street_lamp(wb, edges, pal, p[0], walk_y(p), p[1], tx, tz, false);
                    ctx.placed.push(p);
                    st.promenade_lamps += 1;
                }
                next_lamp += 26.0;
            }
            // Benches facing the sea (+ a litter bin every other bench).
            while next_bench <= run + l {
                let p = at(next_bench - run, 2.95);
                if !in_gap(p, 2.0) && !ctx.in_building(p[0], p[1], 1.0) && !ctx.too_close(p[0], p[1], 2.5) {
                    bench(wb, edges, pal, p[0], walk_y(p), p[1], -nx, -nz);
                    ctx.placed.push(p);
                    st.benches += 1;
                    if bench_i % 2 == 0 {
                        let q = at(next_bench - run + 1.6, 3.0);
                        litter_bin(wb, edges, pal, q[0], walk_y(q), q[1]);
                        ctx.placed.push(q);
                        st.bins += 1;
                    }
                    bench_i += 1;
                }
                next_bench += 32.0;
            }
            // Shore trees just behind the promenade.
            while next_tree <= run + l {
                let p = at(next_tree - run, 7.6);
                let h = d.sample_height(p[0], p[1]);
                if h > 0.9 && !ctx.in_building(p[0], p[1], 2.0) && ctx.road_clearance(p[0], p[1]) > 1.2 && !ctx.too_close(p[0], p[1], 4.0) {
                    let kind = if tree_i % 3 == 2 { TreeKind::Cinar } else { TreeKind::Erguvan };
                    let s = 0.85 + 0.3 * s_rand(p[0], p[1]);
                    tree(wb, edges, p[0], h, p[1], s, kind, s_rand(p[1], p[0]) * TAU);
                    count_tree(st, kind);
                    ctx.placed.push(p);
                    tree_i += 1;
                }
                next_tree += 20.0;
            }
            run += l;
        }
    }
}

fn count_tree(st: &mut ZoneStats, k: TreeKind) {
    match k {
        TreeKind::Cinar => st.cinar += 1,
        TreeKind::Selvi => st.selvi += 1,
        TreeKind::Erguvan => st.erguvan += 1,
    }
}

/// Find the shore point and the seaward direction for a pier anchor.
fn pier_frame(d: &DecodedTile, px: f32, pz: f32) -> ([f32; 2], [f32; 2]) {
    let mut best: Option<(f32, [f32; 2], [f32; 2])> = None;
    for line in coast_polylines(d) {
        for w in line.windows(2) {
            let (a, b) = (w[0], w[1]);
            let (abx, abz) = (b[0] - a[0], b[1] - a[1]);
            let l2 = abx * abx + abz * abz;
            if l2 < 0.25 {
                continue;
            }
            let t = (((px - a[0]) * abx + (pz - a[1]) * abz) / l2).clamp(0.0, 1.0);
            let q = [a[0] + abx * t, a[1] + abz * t];
            let dist = (q[0] - px).hypot(q[1] - pz);
            let l = l2.sqrt();
            // Land normal per build_tile; sea is the opposite side. Verify with heights.
            let (mut sx, mut sz) = (-abz / l, abx / l);
            if d.sample_height(q[0] + sx * 15.0, q[1] + sz * 15.0) > d.sample_height(q[0] - sx * 15.0, q[1] - sz * 15.0) {
                sx = -sx;
                sz = -sz;
            }
            if dist < 150.0 && best.is_none_or(|b| dist < b.0) {
                best = Some((dist, q, [sx, sz]));
            }
        }
    }
    if let Some((_, q, s)) = best {
        return (q, s);
    }
    // No coastline in this tile: point towards the lowest terrain around the anchor.
    let mut low = (f32::MAX, [1.0, 0.0]);
    for i in 0..16 {
        let a = i as f32 / 16.0 * TAU;
        let dir = [a.cos(), a.sin()];
        let h = d.sample_height(px + dir[0] * 40.0, pz + dir[1] * 40.0);
        if h < low.0 {
            low = (h, dir);
        }
    }
    ([px, pz], low.1)
}

#[allow(clippy::too_many_arguments)]
fn pier(wb: &mut MeshBuf, edges: &mut Vec<CollisionEdge>, pal: &Palette, ctx: &mut Ctx, shore: [f32; 2], sea: [f32; 2], len: f32, width: f32, st: &mut ZoneStats) {
    let (fx, fz) = (sea[0], sea[1]); // along the pier, towards the sea
    let (ux, uz) = (-fz, fx); // across the pier
    let deck_y = 1.42;
    let hw = width * 0.5;
    let cx = shore[0] + fx * len * 0.5;
    let cz = shore[1] + fz * len * 0.5;
    // Deck on piles
    obox(wb, cx, cz, fx, fz, len * 0.5, hw, deck_y - 0.45, deck_y, pal.concrete, MAT_WALL, 0.0);
    let piles = (len / 4.0).max(2.0) as i32;
    for i in 0..=piles {
        let s = -len * 0.5 + i as f32 * len / piles as f32;
        for side in [-1.0_f32, 1.0] {
            let x = cx + fx * s + ux * (hw - 0.4) * side;
            let z = cz + fz * s + uz * (hw - 0.4) * side;
            prism(wb, x, z, -3.0, deck_y - 0.45, 0.32, 0.32, 8, 0.0, mul3(pal.concrete, 0.7), MAT_WALL, 0.0, (false, false));
        }
    }
    // Fender/kerb along the edges
    for side in [-1.0_f32, 1.0] {
        let x = cx + ux * (hw - 0.15) * side;
        let z = cz + uz * (hw - 0.15) * side;
        obox(wb, x, z, fx, fz, len * 0.5, 0.15, deck_y, deck_y + 0.18, pal.coping, MAT_WALL, 0.0);
    }
    // Bollards along both long edges and the sea end.
    let nb = (len / 4.5) as i32;
    for i in 0..nb {
        let s = -len * 0.5 + 2.5 + i as f32 * 4.5;
        for side in [-1.0_f32, 1.0] {
            let x = cx + fx * s + ux * (hw - 0.55) * side;
            let z = cz + fz * s + uz * (hw - 0.55) * side;
            bollard(wb, pal, x, deck_y + 0.18, z);
            st.bollards += 1;
        }
    }
    let ends = (width / 4.0).max(1.0) as i32;
    for i in 0..=ends {
        let o = -hw + 1.0 + i as f32 * (width - 2.0) / ends.max(1) as f32;
        let x = cx + fx * (len * 0.5 - 0.55) + ux * o;
        let z = cz + fz * (len * 0.5 - 0.55) + uz * o;
        bollard(wb, pal, x, deck_y + 0.18, z);
        st.bollards += 1;
    }
    // Railing on the landward half of each long edge (boarding gap at the sea end).
    for side in [-1.0_f32, 1.0] {
        let a = [cx - fx * len * 0.5 + ux * (hw - 0.3) * side, cz - fz * len * 0.5 + uz * (hw - 0.3) * side];
        let rail_len = len * 0.55;
        let posts = (rail_len / 2.0) as i32;
        let mut prev: Option<[f32; 3]> = None;
        for i in 0..=posts {
            let s = i as f32 * rail_len / posts.max(1) as f32;
            let p = [a[0] + fx * s, a[1] + fz * s];
            obox(wb, p[0], p[1], fx, fz, 0.04, 0.04, deck_y + 0.18, deck_y + 1.2, pal.iron, MAT_METAL, 0.0);
            let top = [p[0], deck_y + 1.15, p[1]];
            if let Some(pp) = prev {
                bar(wb, pp, top, 0.035, pal.iron, MAT_METAL);
                bar(wb, [pp[0], deck_y + 0.65, pp[2]], [top[0], deck_y + 0.65, top[2]], 0.02, pal.iron, MAT_METAL);
            }
            prev = Some(top);
        }
        let mid = [a[0] + fx * rail_len * 0.5, a[1] + fz * rail_len * 0.5];
        edges_from_box(mid[0], mid[1], fx, fz, rail_len * 0.5, 0.08, deck_y - 0.3, deck_y + 1.2, edges);
    }
    // Stone pier pavilion (ticket hall) on the landward end with a tiled hip roof.
    let pv_len = (len * 0.32).clamp(5.0, 11.0);
    let pv_w = (width * 0.55).clamp(4.0, 9.0);
    let pvx = shore[0] + fx * (pv_len * 0.5 + 0.8);
    let pvz = shore[1] + fz * (pv_len * 0.5 + 0.8);
    let wall_h = 4.6;
    obox(wb, pvx, pvz, fx, fz, pv_len * 0.5, pv_w * 0.5, deck_y, deck_y + wall_h, pal.pavilion, MAT_MOSQUE, 0.0);
    obox(wb, pvx, pvz, fx, fz, pv_len * 0.5 + 0.15, pv_w * 0.5 + 0.15, deck_y, deck_y + 0.55, pal.stone, MAT_WALL, 0.0);
    // Cornice + window band
    obox(wb, pvx, pvz, fx, fz, pv_len * 0.5 + 0.25, pv_w * 0.5 + 0.25, deck_y + wall_h, deck_y + wall_h + 0.3, pal.coping, MAT_WALL, 0.0);
    for side in [-1.0_f32, 1.0] {
        let wx = pvx + ux * (pv_w * 0.5 + 0.02) * side;
        let wz = pvz + uz * (pv_w * 0.5 + 0.02) * side;
        let nwin = (pv_len / 2.2) as i32;
        for i in 0..nwin {
            let s = -pv_len * 0.5 + 1.1 + i as f32 * 2.2;
            obox(wb, wx + fx * s, wz + fz * s, fx, fz, 0.55, 0.05, deck_y + 1.3, deck_y + 3.4, pal.lantern, MAT_VEHICLE_GLASS, 1.0);
        }
    }
    // Hip roof (4 tiled faces) with overhang.
    let ry0 = deck_y + wall_h + 0.3;
    let (rl, rw) = (pv_len * 0.5 + 0.7, pv_w * 0.5 + 0.7);
    let rh = rw * 0.75;
    let corner = |a: f32, b: f32| [pvx + fx * rl * a + ux * rw * b, ry0, pvz + fz * rl * a + uz * rw * b];
    let ridge_a = [pvx - fx * (rl - rw), ry0 + rh, pvz - fz * (rl - rw)];
    let ridge_b = [pvx + fx * (rl - rw), ry0 + rh, pvz + fz * (rl - rw)];
    let (c00, c10, c11, c01) = (corner(-1.0, -1.0), corner(1.0, -1.0), corner(1.0, 1.0), corner(-1.0, 1.0));
    wb.quad(c00, ridge_a, ridge_b, c10, pal.roof, [0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0, 0.0], MAT_ROOF_TILE, 0.0);
    wb.quad(c11, ridge_b, ridge_a, c01, pal.roof, [0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0, 0.0], MAT_ROOF_TILE, 0.0);
    wb.tri(c01, ridge_a, c00, pal.roof, [0.0, 0.0, 0.5, 1.0, 1.0, 0.0], MAT_ROOF_TILE, 0.0);
    wb.tri(c10, ridge_b, c11, pal.roof, [0.0, 0.0, 0.5, 1.0, 1.0, 0.0], MAT_ROOF_TILE, 0.0);
    edges_from_box(pvx, pvz, fx, fz, pv_len * 0.5, pv_w * 0.5, deck_y - 1.0, deck_y + wall_h, edges);
    // Lead-grey metal canopy on slender columns over the boarding area.
    let can_s0 = pv_len + 1.2;
    let can_s1 = len - 1.0;
    if can_s1 > can_s0 + 2.0 {
        let can_len = can_s1 - can_s0;
        let ccx = shore[0] + fx * (can_s0 + can_len * 0.5);
        let ccz = shore[1] + fz * (can_s0 + can_len * 0.5);
        let can_hw = hw - 1.4;
        let cols = (can_len / 4.0).max(1.0) as i32;
        for i in 0..=cols {
            let s = -can_len * 0.5 + i as f32 * can_len / cols as f32;
            for side in [-1.0_f32, 1.0] {
                let x = ccx + fx * s + ux * (can_hw - 0.3) * side;
                let z = ccz + fz * s + uz * (can_hw - 0.3) * side;
                prism(wb, x, z, deck_y + 0.18, deck_y + 3.6, 0.11, 0.09, 8, 0.0, pal.column, MAT_METAL, 0.0, (false, false));
                prism(wb, x, z, deck_y + 3.45, deck_y + 3.65, 0.2, 0.2, 8, 0.0, pal.column, MAT_METAL, 0.0, (false, true));
                edges_from_box(x, z, 1.0, 0.0, 0.14, 0.14, deck_y - 0.3, deck_y + 3.6, edges);
            }
        }
        // Gently pitched canopy (two slopes) + fascia.
        let e = |s: f32, o: f32, y: f32| [ccx + fx * s + ux * o, y, ccz + fz * s + uz * o];
        let (l2, w2) = (can_len * 0.5 + 0.4, can_hw + 0.6);
        let (y_eave, y_ridge) = (deck_y + 3.65, deck_y + 4.35);
        wb.quad(e(-l2, -w2, y_eave), e(-l2, 0.0, y_ridge), e(l2, 0.0, y_ridge), e(l2, -w2, y_eave), pal.canopy, [0.0; 8], MAT_METAL, 0.0);
        wb.quad(e(l2, w2, y_eave), e(l2, 0.0, y_ridge), e(-l2, 0.0, y_ridge), e(-l2, w2, y_eave), pal.canopy, [0.0; 8], MAT_METAL, 0.0);
        for side in [-1.0_f32, 1.0] {
            let fx0 = e(-l2, w2 * side, y_eave - 0.25);
            let fx1 = e(l2, w2 * side, y_eave - 0.25);
            bar(wb, [fx0[0], fx0[1], fx0[2]], [fx1[0], fx1[1], fx1[2]], 0.12, pal.column, MAT_METAL);
        }
        // Lamps on the canopy's sea end.
        for side in [-1.0_f32, 1.0] {
            let x = ccx + fx * (can_len * 0.5) + ux * (can_hw - 0.3) * side;
            let z = ccz + fz * (can_len * 0.5) + uz * (can_hw - 0.3) * side;
            prism(wb, x, z, deck_y + 2.7, deck_y + 3.15, 0.14, 0.18, 6, 0.0, pal.lantern, MAT_VEHICLE_GLASS, 1.0, (true, false));
        }
    }
    // Pier lamps at the sea end corners.
    for side in [-1.0_f32, 1.0] {
        let x = cx + fx * (len * 0.5 - 1.6) + ux * (hw - 1.1) * side;
        let z = cz + fz * (len * 0.5 - 1.6) + uz * (hw - 1.1) * side;
        street_lamp(wb, edges, pal, x, deck_y + 0.18, z, ux, uz, false);
        ctx.placed.push([x, z]);
        st.promenade_lamps += 1;
    }
    // Underside so the deck reads from the water too.
    obox_bottom(wb, cx, cz, fx, fz, len * 0.5, hw, deck_y - 0.45, mul3(pal.concrete, 0.6), MAT_WALL, 0.0);
    ctx.placed.push([cx, cz]);
    st.piers += 1;
}

fn street_lamps(d: &DecodedTile, wb: &mut MeshBuf, edges: &mut Vec<CollisionEdge>, pal: &Palette, ctx: &mut Ctx, st: &mut ZoneStats) {
    for r in &d.roads {
        if r.k > 3 || r.br != 0 {
            continue;
        }
        let n = r.p.len() / 3;
        if n < 2 {
            continue;
        }
        let pts: Vec<[f32; 3]> = (0..n)
            .map(|i| [d.ox + r.p[i * 3] as f32 / 10.0, r.p[i * 3 + 1] as f32 / 10.0, d.oz + r.p[i * 3 + 2] as f32 / 10.0])
            .collect();
        let flags: Vec<u8> = r
            .f
            .bytes()
            .take(n - 1)
            .map(|ch| match ch {
                b'0'..=b'9' => ch - b'0',
                b'a'..=b'f' => ch - b'a' + 10,
                b'A'..=b'F' => ch - b'A' + 10,
                _ => 0,
            })
            .chain(std::iter::repeat(0))
            .take(n - 1)
            .collect();
        let mut gr = vec![[0.0_f32; 2]; n];
        for c in r.g.chunks_exact(3) {
            if (c[0] as usize) < n {
                gr[c[0] as usize] = [c[1] as f32 / 1000.0, c[2] as f32 / 1000.0];
            }
        }
        let hw = r.w * 0.5;
        let cobble = r.k >= 3;
        let lift = if cobble { 0.05 } else { 0.08 };
        let main = r.k <= 1;
        let spacing = if main { 24.0 } else if r.k == 2 { 30.0 } else { 34.0 };
        let mut run = 0.0_f32;
        let mut next = spacing * 0.5 + s_rand(pts[0][0], pts[0][2]) * 8.0;
        let mut next_tree = next + spacing * 0.5;
        let mut side = 1.0_f32;
        let mut tree_i = 0u32;
        for i in 0..n - 1 {
            let (a, b) = (pts[i], pts[i + 1]);
            let (dx, dz) = (b[0] - a[0], b[2] - a[2]);
            let l = dx.hypot(dz);
            if l < 0.5 {
                continue;
            }
            let (tx, tz) = (dx / l, dz / l);
            let (lx, lz) = (tz, -tx); // left of travel (matches build_tile)
            while next <= run + l {
                let s = next - run;
                let t = s / l;
                let walk = r.k >= 1 && r.k <= 2 && (flags[i] & if side > 0.0 { 1 } else { 2 }) != 0;
                let off = if walk { hw + SIDEWALK_W * 0.72 } else { hw + 0.7 };
                let x = a[0] + dx * t + lx * off * side;
                let z = a[2] + dz * t + lz * off * side;
                let g = [gr[i][0] + (gr[i + 1][0] - gr[i][0]) * t, gr[i][1] + (gr[i + 1][1] - gr[i][1]) * t];
                let cy = a[1] + (b[1] - a[1]) * t;
                let y = cy + g[0] * lx * off * side + g[1] * lz * off * side + lift + if walk { SIDEWALK_H } else { 0.0 };
                let y = if walk { y } else { y.max(d.sample_height(x, z)) };
                if in_zone(x, z) && !ctx.in_building(x, z, 0.35) && ctx.road_clearance(x, z) > -0.05 - if walk { SIDEWALK_W } else { 0.0 } && !ctx.too_close(x, z, 9.0) {
                    street_lamp(wb, edges, pal, x, y, z, tx, tz, main);
                    ctx.placed.push([x, z]);
                    st.street_lamps += 1;
                    side = -side;
                }
                next += spacing;
            }
            // Street trees on wide roads with sidewalks.
            while r.k <= 2 && next_tree <= run + l {
                let s = next_tree - run;
                let t = s / l;
                let tside = if tree_i % 2 == 0 { 1.0 } else { -1.0 };
                let has_walk = r.k >= 1 && (flags[i] & if tside > 0.0 { 1 } else { 2 }) != 0;
                if has_walk {
                    let off = hw + SIDEWALK_W + 1.0;
                    let x = a[0] + dx * t + lx * off * tside;
                    let z = a[2] + dz * t + lz * off * tside;
                    let h = d.sample_height(x, z);
                    if in_zone(x, z) && h > 0.9 && !ctx.in_building(x, z, 2.5) && ctx.road_clearance(x, z) > 0.6 && !ctx.too_close(x, z, 5.0) {
                        let kind = pick_tree(s_rand(x * 0.7, z * 1.3));
                        tree(wb, edges, x, h, z, 0.75 + 0.25 * s_rand(z, x), kind, s_rand(x, z) * TAU);
                        count_tree(st, kind);
                        ctx.placed.push([x, z]);
                    }
                }
                tree_i += 1;
                next_tree += spacing;
            }
            run += l;
        }
    }
}

fn park_trees(d: &DecodedTile, wb: &mut MeshBuf, edges: &mut Vec<CollisionEdge>, ctx: &mut Ctx, st: &mut ZoneStats) {
    use yt_data::{GRID_CELL, GRID_N};
    // Odd grid cells interleave with build_tile's even-cell tree pass.
    for gj in (3..GRID_N - 2).step_by(2) {
        for gi in (3..GRID_N - 2).step_by(2) {
            let k = gj * GRID_N + gi;
            let cls = d.classes[k];
            if !matches!(cls, 1 | 2 | 3 | 6) {
                continue;
            }
            let x0 = d.ox + gi as f32 * GRID_CELL;
            let z0 = d.oz + gj as f32 * GRID_CELL;
            let r = s_rand(x0 * 0.41 + 3.0, z0 * 0.29 - 1.0);
            let thresh = if cls == 2 { 0.70 } else { 0.45 };
            if r > thresh {
                continue;
            }
            let x = x0 + (s_rand(z0, x0 + 5.0) - 0.5) * GRID_CELL * 0.8;
            let z = z0 + (s_rand(x0 - 9.0, z0) - 0.5) * GRID_CELL * 0.8;
            if !in_zone(x, z) {
                continue;
            }
            let h = d.sample_height(x, z);
            if h < 1.0 || ctx.in_building(x, z, 2.5) || ctx.road_clearance(x, z) < 1.0 || ctx.too_close(x, z, 4.5) {
                continue;
            }
            let kind = pick_tree(s_rand(x * 1.7, z * 0.3));
            tree(wb, edges, x, h, z, 0.8 + 0.45 * s_rand(x + 1.0, z), kind, s_rand(z, x) * TAU);
            count_tree(st, kind);
            ctx.placed.push([x, z]);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use yt_data::{GRID_N, RawBuilding, RawRoad};

    fn tiles_dir() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../public/tiles")
    }

    fn synthetic_tile() -> DecodedTile {
        // Tile 5_-4 (x 2500..3000, z -2000..-1500): sea on the west 100 m,
        // land rising to the east, a straight N–S coastline at x = 2600 and a
        // main road with sidewalks parallel to it.
        let (tx, tz) = (5, -4);
        let ox = tx as f32 * TILE_SIZE;
        let oz = tz as f32 * TILE_SIZE;
        let mut heights = vec![0.0; GRID_N * GRID_N];
        let mut classes = vec![0u8; GRID_N * GRID_N];
        for j in 0..GRID_N {
            for i in 0..GRID_N {
                let x = i as f32 * yt_data::GRID_CELL;
                heights[j * GRID_N + i] = if x < 100.0 { -6.0 } else { 1.4 + (x - 100.0) * 0.02 };
                classes[j * GRID_N + i] = if x > 300.0 { 1 } else { 0 };
            }
        }
        // Coastline from z = -1990 to z = -1510: d = (0, +480) → build_tile's land
        // normal (dz, -dx)/l = (+1, 0) points east, onto the land.
        let coast = vec![1000, 100, 1000, 4900];
        let road = RawRoad {
            w: 9.0,
            k: 1,
            p: vec![1400, 20, 100, 1400, 20, 4900],
            f: "3".to_string(),
            br: 0,
            ow: 0,
            n: String::new(),
            a: None,
            z: None,
            g: vec![],
        };
        DecodedTile {
            tx,
            tz,
            ox,
            oz,
            heights,
            classes,
            buildings: vec![RawBuilding { s: 0, y: 0, h: 120, p: vec![2500, 1000, 2700, 1000, 2700, 1200, 2500, 1200], i: vec![] }],
            roads: vec![road],
            junctions: vec![],
            rails: vec![],
            mosques: vec![],
            coastlines: vec![coast],
            piers: vec![],
            walls: vec![],
        }
    }

    #[test]
    fn zone_membership() {
        assert!(in_zone(2700.0, -2000.0));
        assert!(!in_zone(2000.0, -2000.0));
        let zone_tiles: Vec<(i32, i32)> = (-10..10).flat_map(|tx| (-10..10).map(move |tz| (tx, tz))).filter(|&(tx, tz)| tile_in_zone(tx, tz)).collect();
        assert_eq!(zone_tiles.len(), 12, "{zone_tiles:?}");
        for (tx, tz) in zone_tiles {
            assert!((4..=6).contains(&tx) && (-6..=-3).contains(&tz));
        }
        // Both piers lie inside the zone.
        for &(_, lat, lon, _, _) in &PIERS {
            let [x, z] = yt_data::to_xz(lat, lon);
            assert!(in_zone(x, z), "pier at {x},{z}");
        }
    }

    #[test]
    fn outside_tiles_are_untouched() {
        let mut d = synthetic_tile();
        d.tx = 0;
        d.tz = 0;
        let mut wb = MeshBuf::new();
        let mut e = Vec::new();
        let st = decorate_tile(&d, &mut wb, &mut e);
        assert_eq!(st, ZoneStats::default());
        assert!(wb.verts.is_empty() && e.is_empty());
    }

    #[test]
    fn synthetic_shore_gets_full_furniture_set() {
        let d = synthetic_tile();
        let mut wb = MeshBuf::new();
        let mut e = Vec::new();
        let st = decorate_tile(&d, &mut wb, &mut e);
        assert!(st.railing_posts > 150, "{st:?}");
        assert!(st.promenade_lamps >= 10 && st.benches >= 8 && st.bins >= 4, "{st:?}");
        assert!(st.street_lamps >= 10, "{st:?}");
        assert!(st.erguvan > 0 && st.cinar > 0, "{st:?}");
        assert!(st.trees() > 20, "{st:?}");
        // Salacak pier anchor is inside this tile → one pier with bollards.
        assert_eq!(st.piers, 1, "{st:?}");
        assert!(st.bollards >= 6);
        // Glowing lantern glass present (MAT_VEHICLE_GLASS + extra 1.0).
        let glow = wb.verts.iter().filter(|v| v.mat_id == MAT_VEHICLE_GLASS && v.extra > 0.5).count();
        assert!(glow > 100, "lantern verts {glow}");
        // Valid mesh.
        assert!(wb.indices.iter().all(|&i| (i as usize) < wb.verts.len()));
        assert!(wb.verts.iter().all(|v| v.pos.iter().chain(v.normal.iter()).all(|c| c.is_finite())));
        assert_eq!(st.verts_added as usize, wb.verts.len());
        assert_eq!(st.collision_edges_added as usize, e.len());
        // Nothing is placed inside the building footprint (x 2750..2770, z -1900..-1880).
        for v in &wb.verts {
            let inside = v.pos[0] > 2751.0 && v.pos[0] < 2769.0 && v.pos[2] > -1899.0 && v.pos[2] < -1881.0 && v.pos[1] < 8.0;
            assert!(!inside, "furniture inside a building at {:?}", v.pos);
        }
    }

    #[test]
    fn lamps_stand_on_the_sidewalk_not_the_carriageway() {
        let d = synthetic_tile();
        let mut wb = MeshBuf::new();
        let mut e = Vec::new();
        decorate_tile(&d, &mut wb, &mut e);
        // Road centreline x = 2640, half width 4.5 → carriageway x ∈ (2635.5, 2644.5).
        for v in wb.verts.iter().filter(|v| v.mat_id == MAT_VEHICLE_GLASS && v.extra > 0.5) {
            assert!(!(v.pos[0] > 2635.6 && v.pos[0] < 2644.4), "lantern over the carriageway at {:?}", v.pos);
        }
    }

    #[test]
    fn railing_blocks_walking_into_the_sea() {
        let d = synthetic_tile();
        let mut wb = MeshBuf::new();
        let mut e = Vec::new();
        decorate_tile(&d, &mut wb, &mut e);
        let mut world = crate::CollisionWorld::new();
        world.add_tile(d.tx, d.tz, &e);
        // Walk west from the promenade towards the sea at z = -1700 (away from the pier).
        let mut p = glam::Vec3::new(2604.0, 1.4, -1700.0);
        for _ in 0..200 {
            p.x -= 0.05;
            p = world.resolve_circle(p, 0.48).0;
        }
        assert!(p.x > 2600.0, "walked through the railing to x={}", p.x);
    }

    #[test]
    fn real_uskudar_tiles_decorate() {
        let dir = tiles_dir();
        if !dir.join("6_-5.json").exists() {
            eprintln!("tile data not found at {dir:?}; skipping");
            return;
        }
        let mut total = ZoneStats::default();
        let mut piers = 0;
        for tz in -6..=-3 {
            for tx in 4..=6 {
                let Ok(d) = DecodedTile::load(&dir, tx, tz) else { continue };
                let mut wb = MeshBuf::new();
                let mut e = Vec::new();
                let st = decorate_tile(&d, &mut wb, &mut e);
                assert!(wb.indices.iter().all(|&i| (i as usize) < wb.verts.len()));
                assert!(wb.verts.iter().all(|v| v.pos.iter().all(|c| c.is_finite())));
                eprintln!("tile {tx}_{tz}: {st:?}");
                piers += st.piers;
                total.street_lamps += st.street_lamps;
                total.promenade_lamps += st.promenade_lamps;
                total.benches += st.benches;
                total.railing_posts += st.railing_posts;
                total.bins += st.bins;
                total.bollards += st.bollards;
                total.piers += st.piers;
                total.collision_edges_added += st.collision_edges_added;
                total.cinar += st.cinar;
                total.selvi += st.selvi;
                total.erguvan += st.erguvan;
                total.verts_added += st.verts_added;
                // Budget: keep each tile's extra geometry reasonable.
                assert!(st.verts_added < 400_000, "tile {tx}_{tz} adds {} verts", st.verts_added);
            }
        }
        eprintln!("zone total: {total:?}, piers {piers}");
        assert_eq!(piers, 2, "Üsküdar + Salacak piers");
        assert!(total.street_lamps > 50, "{total:?}");
        assert!(total.railing_posts > 50, "{total:?}");
        assert!(total.cinar > 0 && total.selvi > 0 && total.erguvan > 0, "{total:?}");
    }

    #[test]
    fn build_tile_includes_zone_decoration() {
        let d = synthetic_tile();
        let built = crate::build_tile(&d);
        let glow = built.world_verts.iter().filter(|v| v.mat_id == MAT_VEHICLE_GLASS && v.extra > 0.5).count();
        assert!(glow > 100, "build_tile must call uskudar::decorate_tile");
        let mut outside = synthetic_tile();
        outside.tx = 0;
        outside.tz = 0;
        outside.ox = 0.0;
        outside.oz = 0.0;
        let b2 = crate::build_tile(&outside);
        assert_eq!(b2.world_verts.iter().filter(|v| v.mat_id == MAT_VEHICLE_GLASS).count(), 0);
    }
}
