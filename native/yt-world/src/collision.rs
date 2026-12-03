//! Real 2D polygon building collision with wall sliding.
//!
//! Every building contributes its actual footprint edges (outer ring and
//! courtyard rings) — never an AABB — so narrow, skewed Istanbul streets have
//! no invisible walls. Edges are bucketed into a 16 m uniform grid that is
//! filled/emptied per streamed tile.
//!
//! Conventions:
//! * Edges are oriented so that the right-hand normal `(bz - az, -(bx - ax))`
//!   points **away from solid** (out of the building, or into a courtyard).
//! * Heights: an edge only blocks bodies whose `y` lies in
//!   `[y_min - 1, y_max + 0.5]`; above `y_max + 0.5` (e.g. on a bridge deck)
//!   or deep below `y_min` (e.g. in a tunnel) there is no collision.
//! * Vehicle heading follows the rest of the code base: forward is
//!   `(sin h, cos h)` in XZ, right is `(cos h, -sin h)`.

use bytemuck::{Pod, Zeroable};
use glam::{Vec2, Vec3};
use std::collections::HashMap;

/// Uniform grid cell size in metres.
pub const CELL_SIZE: f32 = 16.0;
/// Bodies standing higher than `y_max + BRIDGE_CLEARANCE` pass over an edge.
pub const BRIDGE_CLEARANCE: f32 = 0.5;
/// Bodies lower than `y_min - BELOW_CLEARANCE` pass under an edge.
pub const BELOW_CLEARANCE: f32 = 1.0;
const MAX_ITERS: usize = 8;
const EPS: f32 = 1e-5;

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable, PartialEq)]
pub struct CollisionEdge {
    pub ax: f32,
    pub az: f32,
    pub bx: f32,
    pub bz: f32,
    pub y_min: f32,
    pub y_max: f32,
}

impl CollisionEdge {
    #[inline]
    pub fn a(&self) -> Vec2 {
        Vec2::new(self.ax, self.az)
    }
    #[inline]
    pub fn b(&self) -> Vec2 {
        Vec2::new(self.bx, self.bz)
    }
    /// Unit normal pointing away from the solid side.
    #[inline]
    pub fn normal(&self) -> Vec2 {
        Vec2::new(self.bz - self.az, -(self.bx - self.ax)).normalize_or_zero()
    }
    #[inline]
    pub fn blocks_height(&self, y: f32) -> bool {
        y <= self.y_max + BRIDGE_CLEARANCE && y >= self.y_min - BELOW_CLEARANCE
    }
    pub fn length(&self) -> f32 {
        (self.b() - self.a()).length()
    }
}

/// Builds oriented edges from a closed ring `[x0, z0, x1, z1, ...]` (any
/// winding). `hole = false` for an outer footprint (normals point outward),
/// `hole = true` for a courtyard ring (normals point into the courtyard).
/// Degenerate edges shorter than 5 cm are skipped.
pub fn edges_from_ring(ring: &[f32], y_min: f32, y_max: f32, hole: bool, out: &mut Vec<CollisionEdge>) {
    let n = ring.len() / 2;
    if n < 2 {
        return;
    }
    let mut area2 = 0.0f32;
    let mut j = n - 1;
    for i in 0..n {
        area2 += ring[j * 2] * ring[i * 2 + 1] - ring[i * 2] * ring[j * 2 + 1];
        j = i;
    }
    // area2 > 0 ⇔ the ring is CCW in (x, z) as used by `build_tile`, whose
    // right-hand normal (dz, -dx) points out of the polygon.
    let ccw = area2 > 0.0;
    let forward = ccw != hole;
    for i in 0..n {
        let k = (i + 1) % n;
        let (p, q) = if forward { (i, k) } else { (k, i) };
        let e = CollisionEdge { ax: ring[p * 2], az: ring[p * 2 + 1], bx: ring[q * 2], bz: ring[q * 2 + 1], y_min, y_max };
        if e.length() >= 0.05 && e.ax.is_finite() && e.az.is_finite() && e.bx.is_finite() && e.bz.is_finite() {
            out.push(e);
        }
    }
}

/// Four edges of an oriented box (city walls, piers...), normals outward.
#[allow(clippy::too_many_arguments)]
pub fn edges_from_box(cx: f32, cz: f32, ux: f32, uz: f32, hu: f32, hv: f32, y_min: f32, y_max: f32, out: &mut Vec<CollisionEdge>) {
    let p = |a: f32, b: f32| [cx + ux * hu * a - uz * hv * b, cz + uz * hu * a + ux * hv * b];
    let c = [p(-1.0, -1.0), p(1.0, -1.0), p(1.0, 1.0), p(-1.0, 1.0)];
    let ring = [c[0][0], c[0][1], c[1][0], c[1][1], c[2][0], c[2][1], c[3][0], c[3][1]];
    edges_from_ring(&ring, y_min, y_max, false, out);
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
struct EdgeRef {
    slot: u32,
    idx: u32,
}

#[derive(Debug)]
struct TileEdges {
    edges: Vec<CollisionEdge>,
    cells: Vec<(i32, i32)>,
}

/// Result of a vehicle contact including velocity response.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VehicleContact {
    /// Corrected vehicle centre.
    pub pos: Vec3,
    /// Average contact normal (XZ, y = 0); zero when there was no contact.
    pub normal: Vec3,
    /// Impact severity `0..1` (from the normal closing speed).
    pub impact: f32,
    /// Velocity after removing the into-wall component and applying wall friction.
    pub velocity: Vec3,
}

/// Streaming spatial grid of building edges.
#[derive(Debug, Default)]
pub struct CollisionWorld {
    slots: Vec<Option<TileEdges>>,
    free: Vec<u32>,
    tiles: HashMap<(i32, i32), u32>,
    cells: HashMap<(i32, i32), Vec<EdgeRef>>,
}

#[inline]
fn cell_of(v: f32) -> i32 {
    (v / CELL_SIZE).floor() as i32
}

/// Closest point on segment `ab` to `p`, returns `(point, t)`.
#[inline]
fn closest_on_segment(a: Vec2, b: Vec2, p: Vec2) -> (Vec2, f32) {
    let ab = b - a;
    let l2 = ab.length_squared();
    if l2 < EPS {
        return (a, 0.0);
    }
    let t = ((p - a).dot(ab) / l2).clamp(0.0, 1.0);
    (a + ab * t, t)
}

impl CollisionWorld {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn tile_count(&self) -> usize {
        self.tiles.len()
    }

    pub fn has_tile(&self, tx: i32, tz: i32) -> bool {
        self.tiles.contains_key(&(tx, tz))
    }

    /// Total number of edges currently loaded.
    pub fn edge_count(&self) -> usize {
        self.slots.iter().flatten().map(|t| t.edges.len()).sum()
    }

    /// Adds (or replaces) the edges of tile `(tx, tz)`.
    pub fn add_tile(&mut self, tx: i32, tz: i32, edges: &[CollisionEdge]) {
        self.remove_tile(tx, tz);
        let slot = match self.free.pop() {
            Some(s) => s,
            None => {
                self.slots.push(None);
                (self.slots.len() - 1) as u32
            }
        };
        let mut cells: Vec<(i32, i32)> = Vec::new();
        let half_diag = CELL_SIZE * std::f32::consts::FRAC_1_SQRT_2 + 1e-3;
        for (idx, e) in edges.iter().enumerate() {
            let (a, b) = (e.a(), e.b());
            if !(a.is_finite() && b.is_finite()) {
                continue;
            }
            let (x0, x1) = (cell_of(a.x.min(b.x)), cell_of(a.x.max(b.x)));
            let (z0, z1) = (cell_of(a.y.min(b.y)), cell_of(a.y.max(b.y)));
            for cz in z0..=z1 {
                for cx in x0..=x1 {
                    // Conservative segment-vs-cell test for long diagonal edges.
                    if x1 > x0 && z1 > z0 {
                        let c = Vec2::new((cx as f32 + 0.5) * CELL_SIZE, (cz as f32 + 0.5) * CELL_SIZE);
                        let (q, _) = closest_on_segment(a, b, c);
                        if (q - c).length() > half_diag {
                            continue;
                        }
                    }
                    self.cells.entry((cx, cz)).or_default().push(EdgeRef { slot, idx: idx as u32 });
                    cells.push((cx, cz));
                }
            }
        }
        cells.sort_unstable();
        cells.dedup();
        self.slots[slot as usize] = Some(TileEdges { edges: edges.to_vec(), cells });
        self.tiles.insert((tx, tz), slot);
    }

    /// Removes every edge of tile `(tx, tz)` (no-op if absent).
    pub fn remove_tile(&mut self, tx: i32, tz: i32) {
        let Some(slot) = self.tiles.remove(&(tx, tz)) else {
            return;
        };
        if let Some(t) = self.slots[slot as usize].take() {
            for c in t.cells {
                if let Some(v) = self.cells.get_mut(&c) {
                    v.retain(|r| r.slot != slot);
                    if v.is_empty() {
                        self.cells.remove(&c);
                    }
                }
            }
        }
        self.free.push(slot);
    }

    pub fn clear(&mut self) {
        self.slots.clear();
        self.free.clear();
        self.tiles.clear();
        self.cells.clear();
    }

    /// Calls `f` once per distinct edge whose grid cells overlap the XZ box.
    pub fn for_each_edge_in(&self, min: Vec2, max: Vec2, mut f: impl FnMut(&CollisionEdge)) {
        let mut seen: Vec<EdgeRef> = Vec::new();
        self.collect(min, max, &mut seen);
        for r in seen {
            if let Some(Some(t)) = self.slots.get(r.slot as usize) {
                f(&t.edges[r.idx as usize]);
            }
        }
    }

    fn collect(&self, min: Vec2, max: Vec2, out: &mut Vec<EdgeRef>) {
        out.clear();
        if !(min.is_finite() && max.is_finite()) {
            return;
        }
        let (x0, x1) = (cell_of(min.x), cell_of(max.x));
        let (z0, z1) = (cell_of(min.y), cell_of(max.y));
        // Guard against absurd query boxes.
        if (x1 - x0) > 64 || (z1 - z0) > 64 {
            return;
        }
        for cz in z0..=z1 {
            for cx in x0..=x1 {
                if let Some(v) = self.cells.get(&(cx, cz)) {
                    out.extend_from_slice(v);
                }
            }
        }
        out.sort_unstable();
        out.dedup();
    }

    #[inline]
    fn edge(&self, r: EdgeRef) -> Option<&CollisionEdge> {
        self.slots.get(r.slot as usize)?.as_ref()?.edges.get(r.idx as usize)
    }

    /// Pedestrian circle vs building edges with wall sliding.
    ///
    /// Returns `(corrected_pos, contact_normal, hit)`. The normal is the
    /// normalised sum of all push directions (XZ, `y = 0`), zero when `!hit`.
    /// Feed the player's desired position each frame; tangential motion is
    /// preserved so the body slides along walls and around corners.
    pub fn resolve_circle(&self, pos: Vec3, radius: f32) -> (Vec3, Vec3, bool) {
        if !pos.is_finite() || !(radius > 0.0) {
            return (pos, Vec3::ZERO, false);
        }
        let mut p = Vec2::new(pos.x, pos.z);
        let mut nsum = Vec2::ZERO;
        let mut hit = false;
        let mut refs = Vec::new();
        self.collect(p - Vec2::splat(radius + 0.5), p + Vec2::splat(radius + 0.5), &mut refs);
        // Deepest contact first, one at a time: gives clean sliding along
        // facades and across seams between adjacent buildings.
        for _ in 0..MAX_ITERS {
            let mut best: Option<(f32, Vec2)> = None;
            for &r in &refs {
                let Some(e) = self.edge(r) else { continue };
                if !e.blocks_height(pos.y) {
                    continue;
                }
                let (a, b) = (e.a(), e.b());
                let (q, t) = closest_on_segment(a, b, p);
                let d = p - q;
                let dist = d.length();
                if dist >= radius - 1e-5 {
                    continue;
                }
                let en = e.normal();
                let interior = t > 1e-4 && t < 1.0 - 1e-4;
                let behind = (p - a).dot(en) < 0.0;
                let push = if interior && behind {
                    // Centre crossed to the solid side (tunnelling): push straight back out.
                    en * (dist + radius)
                } else if dist > EPS {
                    d / dist * (radius - dist)
                } else {
                    en * radius
                };
                let depth = push.length();
                if best.is_none_or(|(bd, _)| depth > bd) {
                    best = Some((depth, push));
                }
            }
            let Some((_, push)) = best else { break };
            p += push;
            nsum += push.normalize_or_zero();
            hit = true;
        }
        let n = nsum.normalize_or_zero();
        (Vec3::new(p.x, pos.y, p.y), Vec3::new(n.x, 0.0, n.y), hit)
    }

    /// Vehicle oriented box vs building edges (SAT, minimum translation).
    ///
    /// Returns `(corrected_center, contact_normal, impact_01)`. Without a
    /// velocity the impact is estimated from the penetration depth (a car
    /// moving at `v` m/s penetrates ≈ `v·dt`, so 0.6 m ≈ a full-speed crash at
    /// 60 Hz). Use [`CollisionWorld::resolve_vehicle_with_velocity`] for a
    /// velocity-based impact and wall-friction sliding.
    pub fn resolve_vehicle(&self, center: Vec3, heading: f32, half_w: f32, half_l: f32) -> (Vec3, Vec3, f32) {
        let (pos, n, depth) = self.resolve_obb(center, heading, half_w, half_l);
        (pos, n, (depth / 0.6).clamp(0.0, 1.0))
    }

    /// Like [`CollisionWorld::resolve_vehicle`] but also responds to `velocity`:
    /// removes the into-wall component, applies scraping friction proportional
    /// to the impact and reports impact severity from the closing speed
    /// (22 m/s head-on ≈ 1.0).
    pub fn resolve_vehicle_with_velocity(&self, center: Vec3, heading: f32, half_w: f32, half_l: f32, velocity: Vec3) -> VehicleContact {
        let (pos, n, depth) = self.resolve_obb(center, heading, half_w, half_l);
        if depth <= 0.0 || n == Vec3::ZERO {
            return VehicleContact { pos, normal: Vec3::ZERO, impact: 0.0, velocity };
        }
        let vn = velocity.x * n.x + velocity.z * n.z;
        let mut v = velocity;
        let mut impact = (depth / 0.6).clamp(0.0, 1.0) * 0.25;
        if vn < 0.0 {
            v.x -= n.x * vn;
            v.z -= n.z * vn;
            impact = impact.max((-vn / 22.0).clamp(0.0, 1.0));
            // Wall scrape friction on the remaining tangential motion.
            let keep = 1.0 - 0.35 * impact;
            v.x *= keep;
            v.z *= keep;
        }
        VehicleContact { pos, normal: n, impact, velocity: v }
    }

    /// Returns corrected centre, normalised contact normal, and total push length.
    fn resolve_obb(&self, center: Vec3, heading: f32, half_w: f32, half_l: f32) -> (Vec3, Vec3, f32) {
        if !center.is_finite() || !heading.is_finite() || !(half_w > 0.0) || !(half_l > 0.0) {
            return (center, Vec3::ZERO, 0.0);
        }
        let (s, c) = heading.sin_cos();
        let fwd = Vec2::new(s, c);
        let right = Vec2::new(c, -s);
        let mut p = Vec2::new(center.x, center.z);
        let reach = half_w.hypot(half_l) + 0.5;
        let mut refs = Vec::new();
        self.collect(p - Vec2::splat(reach), p + Vec2::splat(reach), &mut refs);
        let mut nsum = Vec2::ZERO;
        let mut total = 0.0f32;
        for _ in 0..MAX_ITERS {
            let mut best: Option<(f32, Vec2)> = None;
            for &r in &refs {
                let Some(e) = self.edge(r) else { continue };
                if !e.blocks_height(center.y) {
                    continue;
                }
                if let Some(push) = obb_segment_mtv(p, right, fwd, half_w, half_l, e) {
                    let l = push.length();
                    if best.is_none_or(|(bl, _)| l > bl) {
                        best = Some((l, push));
                    }
                }
            }
            let Some((l, push)) = best else { break };
            p += push;
            total += l;
            nsum += push / l.max(EPS);
        }
        let n = nsum.normalize_or_zero();
        (Vec3::new(p.x, center.y, p.y), Vec3::new(n.x, 0.0, n.y), total)
    }
}

/// Minimum translation vector separating an OBB from a segment (SAT on the
/// box axes and the segment normal), or `None` if they do not overlap.
fn obb_segment_mtv(c: Vec2, right: Vec2, fwd: Vec2, hw: f32, hl: f32, e: &CollisionEdge) -> Option<Vec2> {
    let (a, b) = (e.a(), e.b());
    let en = e.normal();
    if en == Vec2::ZERO {
        return None;
    }
    let mut best_depth = f32::INFINITY;
    let mut best_axis = Vec2::ZERO;
    for (k, axis) in [right, fwd, en].into_iter().enumerate() {
        let r = hw * right.dot(axis).abs() + hl * fwd.dot(axis).abs();
        let cp = c.dot(axis);
        let (pa, pb) = (a.dot(axis), b.dot(axis));
        let (smin, smax) = (pa.min(pb), pa.max(pb));
        // Separating axis? (the segment projects to a point on its own normal,
        // so test interval separation rather than overlap length).
        if cp + r <= smin || cp - r >= smax {
            return None;
        }
        let depth_pos = smax - (cp - r); // push along +axis to clear
        let depth_neg = (cp + r) - smin; // push along -axis to clear
        let (depth, dir) = if k == 2 {
            // Segment normal: prefer pushing to the open side unless the box
            // is clearly on the solid side already (thin double-sided walls).
            if cp >= pa - r * 0.25 { (depth_pos, axis) } else { (depth_neg, -axis) }
        } else if depth_pos < depth_neg {
            (depth_pos, axis)
        } else {
            (depth_neg, -axis)
        };
        if depth < best_depth {
            best_depth = depth;
            best_axis = dir;
        }
    }
    if best_depth.is_finite() && best_depth > 0.0 { Some(best_axis * (best_depth + 1e-4)) } else { None }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Square building `[x0, x1] × [z0, z1]` as a CCW ring (as `build_tile` produces).
    fn square(x0: f32, z0: f32, x1: f32, z1: f32) -> Vec<CollisionEdge> {
        let mut out = Vec::new();
        edges_from_ring(&[x0, z0, x0, z1, x1, z1, x1, z0], 0.0, 12.0, false, &mut out);
        out
    }

    fn world_with(edges: &[CollisionEdge]) -> CollisionWorld {
        let mut w = CollisionWorld::new();
        w.add_tile(0, 0, edges);
        w
    }

    #[test]
    fn ring_orientation_normals_point_out_of_solid() {
        // Both windings must yield outward normals for an outer ring.
        let cw = [0.0, 0.0, 10.0, 0.0, 10.0, 10.0, 0.0, 10.0];
        let ccw = [0.0, 0.0, 0.0, 10.0, 10.0, 10.0, 10.0, 0.0];
        for ring in [cw, ccw] {
            let mut e = Vec::new();
            edges_from_ring(&ring, 0.0, 5.0, false, &mut e);
            assert_eq!(e.len(), 4);
            for edge in &e {
                let mid = (edge.a() + edge.b()) * 0.5;
                let probe = mid + edge.normal() * 0.5;
                let inside = probe.x > 0.0 && probe.x < 10.0 && probe.y > 0.0 && probe.y < 10.0;
                assert!(!inside, "outer normal points inside");
            }
            // Holes: normals point into the courtyard.
            let mut h = Vec::new();
            edges_from_ring(&ring, 0.0, 5.0, true, &mut h);
            for edge in &h {
                let probe = (edge.a() + edge.b()) * 0.5 + edge.normal() * 0.5;
                assert!(probe.x > 0.0 && probe.x < 10.0 && probe.y > 0.0 && probe.y < 10.0);
            }
        }
        // Degenerate edges are dropped.
        let mut d = Vec::new();
        edges_from_ring(&[0.0, 0.0, 0.01, 0.0, 5.0, 5.0], 0.0, 1.0, false, &mut d);
        assert_eq!(d.len(), 2);
    }

    #[test]
    fn circle_pushed_out_and_slides_along_wall() {
        let w = world_with(&square(0.0, 0.0, 10.0, 10.0));
        // Approaching the west wall (x = 0) diagonally: X is corrected, Z keeps going (slide).
        let (p, n, hit) = w.resolve_circle(Vec3::new(-0.2, 1.0, 5.0), 0.4);
        assert!(hit);
        assert!((p.x - (-0.4)).abs() < 1e-3, "x {}", p.x);
        assert!((p.z - 5.0).abs() < 1e-4, "tangential motion preserved");
        assert!((n - Vec3::new(-1.0, 0.0, 0.0)).length() < 1e-3);
        // Far away: untouched.
        let (p2, n2, hit2) = w.resolve_circle(Vec3::new(-3.0, 1.0, 5.0), 0.4);
        assert!(!hit2 && p2 == Vec3::new(-3.0, 1.0, 5.0) && n2 == Vec3::ZERO);
    }

    #[test]
    fn circle_walking_along_a_wall_never_snags() {
        // Two adjacent buildings sharing a straight facade line along z = 0 (with a seam).
        let mut e = square(0.0, 0.0, 10.0, 10.0);
        e.extend(square(10.0, 0.0, 20.0, 10.0));
        let w = world_with(&e);
        let mut pos = Vec3::new(0.5, 0.0, -0.35);
        for _ in 0..190 {
            let desired = pos + Vec3::new(0.1, 0.0, 0.02); // pushing slightly into the wall
            let (p, _, hit) = w.resolve_circle(desired, 0.4);
            assert!(hit);
            assert!(p.x > pos.x + 0.09, "snagged at x = {}", pos.x);
            assert!(p.z <= -0.4 + 1e-3, "pushed into the facade at x = {}", p.x);
            pos = p;
        }
        assert!(pos.x > 19.0);
    }

    #[test]
    fn circle_slides_around_convex_corner() {
        let w = world_with(&square(0.0, 0.0, 10.0, 10.0));
        let (p, n, hit) = w.resolve_circle(Vec3::new(-0.2, 0.0, -0.2), 0.4);
        assert!(hit);
        let d = Vec2::new(p.x, p.z).length();
        assert!((d - 0.4).abs() < 1e-3, "pushed radially off the corner, d = {d}");
        assert!(n.x < 0.0 && n.z < 0.0);
    }

    #[test]
    fn tunnelled_circle_is_pushed_back_out() {
        let w = world_with(&square(0.0, 0.0, 10.0, 10.0));
        // 0.3 m inside the west wall.
        let (p, _, hit) = w.resolve_circle(Vec3::new(0.3, 0.0, 5.0), 0.4);
        assert!(hit);
        assert!(p.x <= -0.4 + 1e-3, "x {}", p.x);
    }

    #[test]
    fn skewed_narrow_street_has_no_invisible_wall() {
        // Two rotated (35°) buildings with a 2.4 m gap: an AABB approach would
        // close the street completely; real edges must leave it walkable.
        let ang = 35f32.to_radians();
        let (ux, uz) = (ang.cos(), ang.sin());
        let mut e = Vec::new();
        edges_from_box(0.0, 0.0, ux, uz, 15.0, 4.0, 0.0, 15.0, &mut e);
        let off = 4.0 + 2.4 + 4.0;
        edges_from_box(-uz * off, ux * off, ux, uz, 15.0, 4.0, 0.0, 15.0, &mut e);
        let w = world_with(&e);
        // Walk down the street centreline.
        let mid = 4.0 + 1.2;
        for i in -20..=20 {
            let t = i as f32 * 0.6;
            let p = Vec3::new(ux * t - uz * mid, 0.0, uz * t + ux * mid);
            let (q, _, hit) = w.resolve_circle(p, 0.4);
            assert!(!hit, "invisible wall at t = {t}");
            assert_eq!(q, p);
        }
        // A car-sized circle (r = 1.3) would touch: proves the edges are real.
        let (_, _, hit) = w.resolve_circle(Vec3::new(-uz * mid, 0.0, ux * mid), 1.3);
        assert!(hit);
    }

    #[test]
    fn bridge_and_tunnel_heights_pass_through() {
        let w = world_with(&square(0.0, 0.0, 10.0, 10.0));
        let p = Vec3::new(-0.2, 12.6, 5.0); // above y_max + 0.5
        assert!(!w.resolve_circle(p, 0.4).2);
        let p = Vec3::new(-0.2, 12.4, 5.0); // just below clearance -> blocked
        assert!(w.resolve_circle(p, 0.4).2);
        let p = Vec3::new(-0.2, -1.5, 5.0); // tunnel under the building
        assert!(!w.resolve_circle(p, 0.4).2);
        let (q, _, imp) = w.resolve_vehicle(Vec3::new(-0.5, 20.0, 5.0), 0.0, 0.9, 2.2);
        assert_eq!(imp, 0.0);
        assert_eq!(q, Vec3::new(-0.5, 20.0, 5.0));
    }

    #[test]
    fn courtyard_walls_block_from_inside() {
        let mut e = Vec::new();
        edges_from_ring(&[0.0, 0.0, 30.0, 0.0, 30.0, 30.0, 0.0, 30.0], 0.0, 10.0, false, &mut e);
        edges_from_ring(&[10.0, 10.0, 20.0, 10.0, 20.0, 20.0, 10.0, 20.0], 0.0, 10.0, true, &mut e);
        let w = world_with(&e);
        // Standing in the courtyard next to its west wall (x = 10).
        let (p, n, hit) = w.resolve_circle(Vec3::new(10.2, 0.0, 15.0), 0.4);
        assert!(hit);
        assert!((p.x - 10.4).abs() < 1e-3);
        assert!(n.x > 0.9);
    }

    #[test]
    fn vehicle_obb_resolution_and_impact() {
        let w = world_with(&square(0.0, 0.0, 10.0, 10.0));
        // Car heading +x (h = pi/2) whose nose penetrates the west wall by 0.3 m.
        let h = std::f32::consts::FRAC_PI_2;
        let (p, n, imp) = w.resolve_vehicle(Vec3::new(-2.2 + 0.3, 0.0, 5.0), h, 0.9, 2.2);
        assert!((p.x - -2.2).abs() < 1e-2, "x {}", p.x);
        assert!((p.z - 5.0).abs() < 1e-3);
        assert!(n.x < -0.99);
        assert!(imp > 0.4 && imp <= 1.0, "impact {imp}");
        // Clear of the wall → untouched, no impact.
        let c = Vec3::new(-3.0, 0.0, 5.0);
        assert_eq!(w.resolve_vehicle(c, h, 0.9, 2.2), (c, Vec3::ZERO, 0.0));
        // Rotated 30° car scraping along the south wall (z = 0) is pushed out in -z.
        let (p, n, _) = w.resolve_vehicle(Vec3::new(5.0, 0.0, -1.0), 30f32.to_radians() + h, 0.9, 2.2);
        assert!(n.z < -0.9);
        let mut cw = CollisionWorld::new();
        cw.add_tile(0, 0, &square(0.0, 0.0, 10.0, 10.0));
        assert_eq!(cw.resolve_vehicle(p, 30f32.to_radians() + h, 0.9, 2.2).2, 0.0, "resolved position must be clear");
    }

    #[test]
    fn vehicle_velocity_response_slides_with_friction() {
        let w = world_with(&square(0.0, 0.0, 10.0, 10.0));
        let h = std::f32::consts::FRAC_PI_2;
        // Head-on at 22 m/s.
        let c = w.resolve_vehicle_with_velocity(Vec3::new(-2.0, 0.0, 5.0), h, 0.9, 2.2, Vec3::new(22.0, 0.0, 0.0));
        assert!(c.impact > 0.95);
        assert!(c.velocity.x.abs() < 1e-3, "into-wall velocity removed");
        // Glancing blow: tangential motion survives, minus scrape friction.
        let c = w.resolve_vehicle_with_velocity(Vec3::new(-2.0, 0.0, 5.0), h, 0.9, 2.2, Vec3::new(3.0, 0.0, 20.0));
        assert!(c.impact > 0.1 && c.impact < 0.3, "impact {}", c.impact);
        assert!(c.velocity.x.abs() < 1e-3);
        assert!(c.velocity.z > 15.0 && c.velocity.z < 20.0, "vz {}", c.velocity.z);
        // Moving away from the wall: velocity untouched.
        let c = w.resolve_vehicle_with_velocity(Vec3::new(-2.0, 0.0, 5.0), h, 0.9, 2.2, Vec3::new(-5.0, 0.0, 0.0));
        assert_eq!(c.velocity, Vec3::new(-5.0, 0.0, 0.0));
    }

    #[test]
    fn vehicle_fits_through_skewed_street_wider_than_car() {
        let ang = 35f32.to_radians();
        let (ux, uz) = (ang.cos(), ang.sin());
        let mut e = Vec::new();
        edges_from_box(0.0, 0.0, ux, uz, 30.0, 4.0, 0.0, 15.0, &mut e);
        let off = 4.0 + 3.0 + 4.0; // 3 m street
        edges_from_box(-uz * off, ux * off, ux, uz, 30.0, 4.0, 0.0, 15.0, &mut e);
        let w = world_with(&e);
        let heading = ux.atan2(uz); // forward = (sin h, cos h) = (ux, uz)
        let mid = 4.0 + 1.5;
        for i in -10..=10 {
            let t = i as f32 * 2.0;
            let c = Vec3::new(ux * t - uz * mid, 0.0, uz * t + ux * mid);
            let (p, _, imp) = w.resolve_vehicle(c, heading, 0.9, 2.2);
            assert_eq!(imp, 0.0, "blocked at t = {t}");
            assert_eq!(p, c);
        }
    }

    #[test]
    fn tiles_stream_in_and_out() {
        let mut w = CollisionWorld::new();
        let a = square(0.0, 0.0, 10.0, 10.0);
        let b = square(500.0, 0.0, 510.0, 10.0);
        w.add_tile(0, 0, &a);
        w.add_tile(1, 0, &b);
        assert_eq!(w.tile_count(), 2);
        assert_eq!(w.edge_count(), 8);
        assert!(w.resolve_circle(Vec3::new(-0.2, 0.0, 5.0), 0.4).2);
        assert!(w.resolve_circle(Vec3::new(499.8, 0.0, 5.0), 0.4).2);
        w.remove_tile(0, 0);
        assert!(!w.has_tile(0, 0));
        assert!(!w.resolve_circle(Vec3::new(-0.2, 0.0, 5.0), 0.4).2);
        assert!(w.resolve_circle(Vec3::new(499.8, 0.0, 5.0), 0.4).2);
        // Re-adding replaces instead of duplicating; slots are recycled.
        w.add_tile(1, 0, &b);
        w.add_tile(1, 0, &b);
        assert_eq!(w.edge_count(), 4);
        w.add_tile(0, 0, &a);
        assert_eq!(w.slots.len(), 2, "freed slot reused");
        w.remove_tile(7, 7); // absent: no-op
        w.remove_tile(0, 0);
        w.remove_tile(1, 0);
        assert!(w.cells.is_empty(), "no stale grid cells");
    }

    #[test]
    fn long_diagonal_edges_are_found_in_every_cell_they_cross() {
        let mut e = Vec::new();
        edges_from_ring(&[0.0, 0.0, 200.0, 150.0, 210.0, 140.0], 0.0, 10.0, false, &mut e);
        let w = world_with(&e);
        for i in 1..20 {
            let t = i as f32 / 20.0;
            let on = Vec2::new(200.0 * t, 150.0 * t);
            let mut found = false;
            w.for_each_edge_in(on - Vec2::splat(0.5), on + Vec2::splat(0.5), |edge| {
                if (edge.a() - Vec2::ZERO).length() < 1e-3 || (edge.b() - Vec2::ZERO).length() < 1e-3 {
                    if closest_on_segment(edge.a(), edge.b(), on).0.distance(on) < 1e-3 {
                        found = true;
                    }
                }
            });
            assert!(found, "edge missing near {on:?}");
        }
        // Each edge is reported once even when it spans many cells.
        let mut count = 0;
        w.for_each_edge_in(Vec2::new(-10.0, -10.0), Vec2::new(250.0, 200.0), |_| count += 1);
        assert_eq!(count, 3);
    }

    #[test]
    fn garbage_input_is_ignored() {
        let w = world_with(&square(0.0, 0.0, 10.0, 10.0));
        let nan = Vec3::new(f32::NAN, 0.0, 0.0);
        assert!(!w.resolve_circle(nan, 0.4).2);
        assert!(!w.resolve_circle(Vec3::new(-0.2, 0.0, 5.0), 0.0).2);
        assert_eq!(w.resolve_vehicle(Vec3::new(-1.0, 0.0, 5.0), f32::NAN, 0.9, 2.2).2, 0.0);
        let mut bad = CollisionWorld::new();
        bad.add_tile(0, 0, &[CollisionEdge { ax: f32::NAN, az: 0.0, bx: 1.0, bz: 1.0, y_min: 0.0, y_max: 1.0 }]);
        assert!(!bad.resolve_circle(Vec3::new(0.5, 0.5, 0.5), 0.4).2);
    }

    #[test]
    fn edge_is_pod_and_tightly_packed() {
        assert_eq!(std::mem::size_of::<CollisionEdge>(), 24);
        let e = [CollisionEdge { ax: 1.0, az: 2.0, bx: 3.0, bz: 4.0, y_min: 5.0, y_max: 6.0 }];
        let bytes: &[u8] = bytemuck::cast_slice(&e);
        let back: &[CollisionEdge] = bytemuck::cast_slice(bytes);
        assert_eq!(back[0], e[0]);
    }
}
