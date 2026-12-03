use glam::Vec3;
use std::collections::HashMap;
use crate::{srgb_hex, CarSpawn, RoadSeg};

const CAR_PALETTE: [u32; 16] = [
    0xf2f2f0, // white
    0xf2f2f0, // white (common in Istanbul)
    0xe3e5e8, // silver
    0x17191d, // black
    0x2b3038, // anthracite
    0x8d949c, // gray
    0x9c2823, // red
    0x21497a, // navy blue
    0x4d6577, // slate blue
    0xf2b01e, // Istanbul yellow taxi
    0xf2b01e, // Istanbul yellow taxi
    0xf2b01e, // Istanbul yellow taxi
    0x1f9ea8, // Istanbul turquoise taxi
    0xbfb19a, // champagne
    0x5b2a28, // burgundy
    0xd8dadd, // light metallic
];

struct TrafficSeg {
    seg: RoadSeg,
}

struct TrafficCar {
    active: bool,
    seg_id: u32,
    dir: f32, // +1.0 (a -> b) or -1.0 (b -> a)
    s: f32,   // distance along segment in [0, len]
    lane: u8, // 0 = outer right lane, 1 = inner lane on multi-lane roads
    speed: f32,
    cruise_mul: f32,
    pos: Vec3,
    fwd: Vec3,
    heading: f32,
    pitch: f32,
    color: [f32; 3],
    kind: u32,
    stuck_timer: f32,
}

#[derive(Clone, Copy)]
struct Rng(u64);

impl Rng {
    fn new(seed: u64) -> Self {
        Self(seed.max(1))
    }
    #[inline]
    fn next_u32(&mut self) -> u32 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = x;
        (x >> 32) as u32
    }
    #[inline]
    fn f32(&mut self) -> f32 {
        (self.next_u32() as f32) / (u32::MAX as f32)
    }
    #[inline]
    fn usize(&mut self, n: usize) -> usize {
        if n == 0 { 0 } else { (self.next_u32() as usize) % n }
    }
}

#[inline]
fn cell_key(x: f32, z: f32) -> (i32, i32) {
    ((x / 2.2).floor() as i32, (z / 2.2).floor() as i32)
}

#[inline]
fn road_cell_key(x: f32, z: f32) -> (i32, i32) {
    ((x / 24.0).floor() as i32, (z / 24.0).floor() as i32)
}

#[inline]
fn ang_diff(target: f32, current: f32) -> f32 {
    let mut d = (target - current) % std::f32::consts::TAU;
    if d > std::f32::consts::PI {
        d -= std::f32::consts::TAU;
    } else if d < -std::f32::consts::PI {
        d += std::f32::consts::TAU;
    }
    d
}

impl RoadSeg {
    #[inline]
    pub fn kind(&self) -> u8 {
        (self.flags & 0x0f) as u8
    }
    #[inline]
    pub fn is_oneway(&self) -> bool {
        (self.flags & 0x10) != 0
    }
    #[inline]
    pub fn is_bridge(&self) -> bool {
        (self.flags & 0x20) != 0
    }
    #[inline]
    pub fn max_speed(&self) -> f32 {
        match self.kind() {
            0 => 20.5, // Otoyol / E-5 / Kopru (~74 km/h)
            1 => 13.5, // Ana cadde / bulvar (~49 km/h)
            _ => 8.8,  // Ara sokak (~32 km/h)
        }
    }
    #[inline]
    pub fn lane_offset(&self, dir: f32, lane: u8) -> f32 {
        let hw = self.width * 0.5;
        if self.is_oneway() {
            let lanes = ((self.width - 0.8) / 3.3).round().max(1.0) as u8;
            if lanes <= 1 {
                0.0
            } else {
                let idx = lane % lanes;
                let frac = (idx as f32 + 0.5) / lanes as f32;
                // Spread across road width
                (0.5 - frac) * (self.width - 2.2).max(0.8)
            }
        } else if self.width >= 11.5 {
            // Multi-lane two-way boulevard / bridge: 2 lanes per direction on the RIGHT side (-dir * left)
            let half_avail = (hw - 1.1).max(1.6);
            let off = if (lane & 1) == 0 {
                half_avail * 0.72 // outer right lane
            } else {
                half_avail * 0.30 // inner left/fast lane
            };
            -dir * off
        } else {
            // Standard 2-way Istanbul street: drive on right half (-dir * left)
            let off = (hw * 0.52).clamp(1.15, (hw - 1.05).max(1.15));
            -dir * off
        }
    }
    #[inline]
    pub fn sample(&self, s: f32, dir: f32, lane: u8) -> (Vec3, Vec3, f32) {
        let t_raw = if self.len > 1e-3 { (s / self.len).clamp(0.0, 1.0) } else { 0.0 };
        let t = if dir > 0.0 { t_raw } else { 1.0 - t_raw };
        let cx = self.a[0] + (self.b[0] - self.a[0]) * t;
        let cy = self.a[1] + (self.b[1] - self.a[1]) * t;
        let cz = self.a[2] + (self.b[2] - self.a[2]) * t;
        let lx = self.left_a[0] + (self.left_b[0] - self.left_a[0]) * t;
        let lz = self.left_a[1] + (self.left_b[1] - self.left_a[1]) * t;
        let gx = self.grad_a[0] + (self.grad_b[0] - self.grad_a[0]) * t;
        let gz = self.grad_a[1] + (self.grad_b[1] - self.grad_a[1]) * t;
        let off = self.lane_offset(dir, lane);
        let ox = lx * off;
        let oz = lz * off;
        let pos = Vec3::new(cx + ox, cy + gx * ox + gz * oz + 0.02, cz + oz);

        let dx = (self.b[0] - self.a[0]) * dir;
        let dy = (self.b[1] - self.a[1]) * dir;
        let dz = (self.b[2] - self.a[2]) * dir;
        let horiz = dx.hypot(dz).max(1e-4);
        let fwd = Vec3::new(dx / horiz, 0.0, dz / horiz);
        let pitch = dy.atan2(horiz).clamp(-0.35, 0.35);
        (pos, fwd, pitch)
    }
}

pub struct TrafficSim {
    segs: Vec<Option<TrafficSeg>>,
    free_ids: Vec<u32>,
    active_ids: Vec<u32>,
    tile_segs: HashMap<(i32, i32), Vec<u32>>,
    /// Spatial endpoint index: cell -> list of (seg_id, is_b_end)
    node_grid: HashMap<(i32, i32), Vec<(u32, bool)>>,
    /// 24m spatial index for fast road/bridge height & nearest-road queries
    road_grid: HashMap<(i32, i32), Vec<u32>>,
    cars: Vec<TrafficCar>,
    out_spawns: Vec<CarSpawn>,
    target_cars: usize,
    rng: Rng,
}

impl TrafficSim {
    pub fn new(target_cars: usize) -> Self {
        let cap = target_cars.clamp(24, 320);
        let mut cars = Vec::with_capacity(cap);
        for _ in 0..cap {
            cars.push(TrafficCar {
                active: false,
                seg_id: 0,
                dir: 1.0,
                s: 0.0,
                lane: 0,
                speed: 0.0,
                cruise_mul: 1.0,
                pos: Vec3::ZERO,
                fwd: Vec3::Z,
                heading: 0.0,
                pitch: 0.0,
                color: [1.0, 1.0, 1.0],
                kind: 0,
                stuck_timer: 0.0,
            });
        }
        Self {
            segs: Vec::with_capacity(4096),
            free_ids: Vec::new(),
            active_ids: Vec::with_capacity(4096),
            tile_segs: HashMap::new(),
            node_grid: HashMap::with_capacity(4096),
            road_grid: HashMap::with_capacity(1024),
            cars,
            out_spawns: Vec::with_capacity(cap),
            target_cars: cap,
            rng: Rng::new(0x5945_4449_5445_5045),
        }
    }

    pub fn set_target_cars(&mut self, count: usize) {
        let cap = count.clamp(24, 320);
        self.target_cars = cap;
        while self.cars.len() < cap {
            self.cars.push(TrafficCar {
                active: false,
                seg_id: 0,
                dir: 1.0,
                s: 0.0,
                lane: 0,
                speed: 0.0,
                cruise_mul: 1.0,
                pos: Vec3::ZERO,
                fwd: Vec3::Z,
                heading: 0.0,
                pitch: 0.0,
                color: [1.0, 1.0, 1.0],
                kind: 0,
                stuck_timer: 0.0,
            });
        }
        for c in self.cars.iter_mut().skip(cap) {
            c.active = false;
        }
    }

    pub fn clear(&mut self) {
        self.segs.clear();
        self.free_ids.clear();
        self.active_ids.clear();
        self.tile_segs.clear();
        self.node_grid.clear();
        self.road_grid.clear();
        for c in &mut self.cars {
            c.active = false;
        }
        self.out_spawns.clear();
    }

    pub fn add_tile(&mut self, tx: i32, tz: i32, road_segs: &[RoadSeg]) {
        if self.tile_segs.contains_key(&(tx, tz)) {
            self.remove_tile(tx, tz);
        }
        let mut ids = Vec::with_capacity(road_segs.len());
        for &seg in road_segs {
            if seg.len < 1.2 || seg.width < 4.0 {
                continue;
            }
            let id = if let Some(fid) = self.free_ids.pop() {
                self.segs[fid as usize] = Some(TrafficSeg { seg });
                fid
            } else {
                let fid = self.segs.len() as u32;
                self.segs.push(Some(TrafficSeg { seg }));
                fid
            };
            self.active_ids.push(id);
            let ka = cell_key(seg.a[0], seg.a[2]);
            self.node_grid.entry(ka).or_default().push((id, false));
            let kb = cell_key(seg.b[0], seg.b[2]);
            self.node_grid.entry(kb).or_default().push((id, true));

            let pad = seg.width * 0.5 + 3.0;
            let (x0, z0) = road_cell_key(seg.a[0].min(seg.b[0]) - pad, seg.a[2].min(seg.b[2]) - pad);
            let (x1, z1) = road_cell_key(seg.a[0].max(seg.b[0]) + pad, seg.a[2].max(seg.b[2]) + pad);
            for gx in x0..=x1 {
                for gz in z0..=z1 {
                    self.road_grid.entry((gx, gz)).or_default().push(id);
                }
            }
            ids.push(id);
        }
        self.tile_segs.insert((tx, tz), ids);
    }

    pub fn remove_tile(&mut self, tx: i32, tz: i32) {
        let Some(ids) = self.tile_segs.remove(&(tx, tz)) else {
            return;
        };
        for id in ids {
            if let Some(ts) = self.segs.get_mut(id as usize).and_then(|s| s.take()) {
                let ka = cell_key(ts.seg.a[0], ts.seg.a[2]);
                if let Some(v) = self.node_grid.get_mut(&ka) {
                    v.retain(|&(sid, _)| sid != id);
                    if v.is_empty() {
                        self.node_grid.remove(&ka);
                    }
                }
                let kb = cell_key(ts.seg.b[0], ts.seg.b[2]);
                if let Some(v) = self.node_grid.get_mut(&kb) {
                    v.retain(|&(sid, _)| sid != id);
                    if v.is_empty() {
                        self.node_grid.remove(&kb);
                    }
                }
                let pad = ts.seg.width * 0.5 + 3.0;
                let (x0, z0) = road_cell_key(ts.seg.a[0].min(ts.seg.b[0]) - pad, ts.seg.a[2].min(ts.seg.b[2]) - pad);
                let (x1, z1) = road_cell_key(ts.seg.a[0].max(ts.seg.b[0]) + pad, ts.seg.a[2].max(ts.seg.b[2]) + pad);
                for gx in x0..=x1 {
                    for gz in z0..=z1 {
                        if let Some(v) = self.road_grid.get_mut(&(gx, gz)) {
                            v.retain(|&sid| sid != id);
                            if v.is_empty() {
                                self.road_grid.remove(&(gx, gz));
                            }
                        }
                    }
                }
                self.free_ids.push(id);
            }
        }
        self.active_ids.retain(|&id| self.segs.get(id as usize).and_then(|s| s.as_ref()).is_some());
        for c in &mut self.cars {
            if c.active && self.segs.get(c.seg_id as usize).and_then(|s| s.as_ref()).is_none() {
                c.active = false;
            }
        }
    }

    fn find_next_seg(&mut self, cur_id: u32, cur_dir: f32) -> Option<(u32, f32)> {
        let cur = self.segs.get(cur_id as usize)?.as_ref()?.seg;
        let end_pt = if cur_dir > 0.0 { cur.b } else { cur.a };
        let dx = (cur.b[0] - cur.a[0]) * cur_dir;
        let dz = (cur.b[2] - cur.a[2]) * cur_dir;
        let hl = dx.hypot(dz).max(1e-4);
        let (fx, fz) = (dx / hl, dz / hl);

        let (cx, cz) = cell_key(end_pt[0], end_pt[2]);
        let mut best: Vec<(u32, f32, f32)> = Vec::new();
        for ox in -1..=1 {
            for oz in -1..=1 {
                let Some(list) = self.node_grid.get(&(cx + ox, cz + oz)) else {
                    continue;
                };
                for &(cand_id, is_b) in list {
                    if cand_id == cur_id {
                        continue;
                    }
                    let Some(Some(cand_ts)) = self.segs.get(cand_id as usize) else {
                        continue;
                    };
                    let cs = cand_ts.seg;
                    let enter_dir = if is_b { -1.0_f32 } else { 1.0_f32 };
                    if cs.is_oneway() && enter_dir < 0.0 {
                        continue;
                    }
                    let start_pt = if is_b { cs.b } else { cs.a };
                    let ex = start_pt[0] - end_pt[0];
                    let ez = start_pt[2] - end_pt[2];
                    let ey = (start_pt[1] - end_pt[1]).abs();
                    if ex * ex + ez * ez > 6.76 || ey > 2.4 {
                        continue;
                    }
                    let ndx = (cs.b[0] - cs.a[0]) * enter_dir;
                    let ndz = (cs.b[2] - cs.a[2]) * enter_dir;
                    let nl = ndx.hypot(ndz).max(1e-4);
                    let dot = (fx * ndx + fz * ndz) / nl;
                    if dot < -0.35 {
                        continue;
                    }
                    // Prefer continuing straight and staying on similar road class
                    let class_bonus = if cs.kind() == cur.kind() { 0.35 } else { 0.0 };
                    let weight = (dot + 0.55).max(0.05).powf(2.2) + class_bonus;
                    best.push((cand_id, enter_dir, weight));
                }
            }
        }
        if best.is_empty() {
            return None;
        }
        let sum: f32 = best.iter().map(|b| b.2).sum();
        let mut pick = self.rng.f32() * sum;
        for &(id, dir, w) in &best {
            pick -= w;
            if pick <= 0.0 {
                return Some((id, dir));
            }
        }
        let last = best[best.len() - 1];
        Some((last.0, last.1))
    }

    fn try_spawn_car(&mut self, slot: usize, cam_pos: Vec3, allow_close: bool) -> bool {
        if self.active_ids.is_empty() {
            return false;
        }
        let min_d2 = if allow_close { 8.0_f32.powi(2) } else { 22.0_f32.powi(2) };
        let max_d2 = 380.0_f32.powi(2);

        let n = self.active_ids.len();
        for _ in 0..28 {
            let sid = self.active_ids[self.rng.usize(n)];
            let Some(Some(ts)) = self.segs.get(sid as usize) else {
                continue;
            };
            let seg = ts.seg;
            // Weight main roads & avenues higher than tiny backstreets
            if seg.kind() >= 2 && self.rng.f32() > 0.42 {
                continue;
            }
            let mx = (seg.a[0] + seg.b[0]) * 0.5;
            let mz = (seg.a[2] + seg.b[2]) * 0.5;
            let dx = mx - cam_pos.x;
            let dz = mz - cam_pos.z;
            let d2 = dx * dx + dz * dz;
            if d2 < min_d2 || d2 > max_d2 {
                continue;
            }
            let dir = if seg.is_oneway() || self.rng.f32() < 0.5 { 1.0_f32 } else { -1.0_f32 };
            let lane = (self.rng.next_u32() & 1) as u8;
            let s = self.rng.f32() * seg.len;
            let (pos, fwd, pitch) = seg.sample(s, dir, lane);

            // Avoid spawning on top of another car
            let mut blocked = false;
            for (j, other) in self.cars.iter().enumerate() {
                if j == slot || !other.active {
                    continue;
                }
                if (other.pos - pos).length_squared() < 11.0 * 11.0 {
                    blocked = true;
                    break;
                }
            }
            if blocked {
                continue;
            }

            let ci = self.rng.usize(CAR_PALETTE.len());
            let kind = (self.rng.next_u32() % 10) as u32;
            let cruise_mul = 0.84 + self.rng.f32() * 0.34;
            let start_spd = seg.max_speed() * cruise_mul * 0.78;
            let c = &mut self.cars[slot];
            c.active = true;
            c.seg_id = sid;
            c.dir = dir;
            c.s = s;
            c.lane = lane;
            c.speed = start_spd;
            c.cruise_mul = cruise_mul;
            c.pos = pos;
            c.fwd = fwd;
            c.heading = fwd.x.atan2(fwd.z);
            c.pitch = pitch;
            c.color = srgb_hex(CAR_PALETTE[ci]);
            c.kind = kind;
            c.stuck_timer = 0.0;
            return true;
        }
        false
    }

    pub fn update(&mut self, dt: f32, cam_pos: Vec3, player_obstacle: Option<Vec3>) {
        let dt = dt.clamp(0.0, 0.05);
        if self.active_ids.is_empty() {
            self.out_spawns.clear();
            return;
        }

        // 1. Maintain active car count around camera (instant burst on startup/teleport, gentle drip steady-state)
        let active_cnt = self.cars.iter().take(self.target_cars).filter(|c| c.active).count();
        let allow_close = active_cnt < self.target_cars / 2;
        let max_spawns = if allow_close { 24 } else { 4 };
        let mut spawned = 0usize;
        for i in 0..self.target_cars {
            if !self.cars[i].active {
                if self.try_spawn_car(i, cam_pos, allow_close) {
                    spawned += 1;
                    if spawned >= max_spawns {
                        break;
                    }
                }
            }
        }

        // Snapshot positions & headings for fast car-following safety checks
        let snap: Vec<(Vec3, Vec3, f32, bool)> = self
            .cars
            .iter()
            .take(self.target_cars)
            .map(|c| (c.pos, c.fwd, c.speed, c.active))
            .collect();

        let despawn_d2 = 430.0_f32.powi(2);

        // 2. Step each active vehicle along the road graph
        for i in 0..self.target_cars {
            if !self.cars[i].active {
                continue;
            }
            let seg = match self.segs.get(self.cars[i].seg_id as usize).and_then(|s| s.as_ref()) {
                Some(ts) => ts.seg,
                None => {
                    self.cars[i].active = false;
                    continue;
                }
            };

            let cur_pos = self.cars[i].pos;
            let dx_cam = cur_pos.x - cam_pos.x;
            let dz_cam = cur_pos.z - cam_pos.z;
            if dx_cam * dx_cam + dz_cam * dz_cam > despawn_d2 {
                self.cars[i].active = false;
                continue;
            }

            // Desired cruise speed for this road class
            let mut desired_spd = seg.max_speed() * self.cars[i].cruise_mul;

            // Car-following distance check against vehicles ahead in same lane
            let my_fwd = self.cars[i].fwd;
            let mut min_gap = 999.0_f32;
            let mut lead_spd = desired_spd;
            for (j, &(op, ofwd, ospd, oact)) in snap.iter().enumerate() {
                if j == i || !oact {
                    continue;
                }
                let dv = op - cur_pos;
                if dv.y.abs() > 2.6 {
                    continue;
                }
                let d2 = dv.x * dv.x + dv.z * dv.z;
                if d2 > 22.0 * 22.0 {
                    continue;
                }
                let along = dv.x * my_fwd.x + dv.z * my_fwd.z;
                if along <= 0.5 || along > 20.0 {
                    continue;
                }
                let side = (dv.x * my_fwd.z - dv.z * my_fwd.x).abs();
                let same_dir = my_fwd.x * ofwd.x + my_fwd.z * ofwd.z;
                if side < 1.95 && same_dir > 0.35 && along < min_gap {
                    min_gap = along;
                    lead_spd = ospd;
                }
            }
            if let Some(op) = player_obstacle {
                let dv = op - cur_pos;
                if dv.y.abs() < 3.0 {
                    let along = dv.x * my_fwd.x + dv.z * my_fwd.z;
                    let side = (dv.x * my_fwd.z - dv.z * my_fwd.x).abs();
                    if along > 0.5 && along < 18.0 && side < 2.6 && along < min_gap {
                        min_gap = along;
                        lead_spd = 0.0;
                    }
                }
            }
            if min_gap < 7.2 {
                desired_spd = 0.0;
            } else if min_gap < 17.0 {
                let f = ((min_gap - 7.2) / 9.8).clamp(0.0, 1.0);
                desired_spd = desired_spd.min(lead_spd + (desired_spd - lead_spd) * f * 0.7);
            }

            // Smooth acceleration & braking
            let cur_spd = self.cars[i].speed;
            let accel = if desired_spd < cur_spd { 9.5 } else { 3.4 };
            let new_spd = if desired_spd > cur_spd {
                (cur_spd + accel * dt).min(desired_spd)
            } else {
                (cur_spd - accel * dt).max(desired_spd)
            };
            self.cars[i].speed = new_spd;

            if new_spd < 0.35 {
                self.cars[i].stuck_timer += dt;
                if self.cars[i].stuck_timer > 7.5 {
                    self.cars[i].active = false;
                    continue;
                }
            } else {
                self.cars[i].stuck_timer = 0.0;
            }

            // Advance along segment(s)
            self.cars[i].s += new_spd * dt;
            let mut cur_seg_id = self.cars[i].seg_id;
            let mut cur_dir = self.cars[i].dir;
            let mut cur_s = self.cars[i].s;
            let mut alive = true;

            for _ in 0..8 {
                let seg_len = match self.segs.get(cur_seg_id as usize).and_then(|s| s.as_ref()) {
                    Some(ts) => ts.seg.len,
                    None => {
                        alive = false;
                        break;
                    }
                };
                if cur_s <= seg_len {
                    break;
                }
                let overflow = cur_s - seg_len;
                if let Some((next_id, next_dir)) = self.find_next_seg(cur_seg_id, cur_dir) {
                    cur_seg_id = next_id;
                    cur_dir = next_dir;
                    cur_s = overflow;
                } else {
                    alive = false;
                    break;
                }
            }

            if !alive {
                self.cars[i].active = false;
                continue;
            }

            self.cars[i].seg_id = cur_seg_id;
            self.cars[i].dir = cur_dir;
            self.cars[i].s = cur_s;

            if let Some(Some(ts)) = self.segs.get(cur_seg_id as usize) {
                let (target_pos, fwd, target_pitch) = ts.seg.sample(cur_s, cur_dir, self.cars[i].lane);
                let delta = target_pos - self.cars[i].pos;
                let jump_d2 = delta.length_squared();
                if jump_d2 < 36.0 {
                    // Smooth lateral & corner blending across OSM segment/lane-width transitions
                    let blend = (dt * 14.0).min(1.0);
                    self.cars[i].pos += delta * blend;
                } else {
                    self.cars[i].pos = target_pos;
                }
                let target_hd = fwd.x.atan2(fwd.z);
                let hd_step = ang_diff(target_hd, self.cars[i].heading);
                self.cars[i].heading += hd_step * (dt * 9.5).min(1.0);
                self.cars[i].pitch += (target_pitch - self.cars[i].pitch) * (dt * 8.0).min(1.0);
                self.cars[i].fwd = Vec3::new(self.cars[i].heading.sin(), 0.0, self.cars[i].heading.cos());
            }
        }

        // 3. Export render instances
        self.out_spawns.clear();
        for c in self.cars.iter().take(self.target_cars) {
            if c.active {
                self.out_spawns.push(CarSpawn {
                    pos: c.pos.to_array(),
                    heading: c.heading,
                    color: c.color,
                    kind: c.kind,
                    pitch: c.pitch,
                });
            }
        }
    }

    pub fn spawns(&self) -> &[CarSpawn] {
        &self.out_spawns
    }

    pub fn has_roads(&self) -> bool {
        !self.active_ids.is_empty()
    }

    /// Sample exact road / bridge deck elevation at (x, z), preferring surfaces close to ref_y.
    /// Returns `(surface_y, is_bridge)` if (x, z) lies on a drivable road or sidewalk edge.
    pub fn sample_road_height(&self, x: f32, z: f32, ref_y: f32) -> Option<(f32, bool)> {
        let (cx, cz) = road_cell_key(x, z);
        let mut best: Option<(f32, f32, bool)> = None; // (score, y, is_bridge)
        for ox in -1..=1 {
            for oz in -1..=1 {
                let Some(ids) = self.road_grid.get(&(cx + ox, cz + oz)) else {
                    continue;
                };
                for &id in ids {
                    let Some(Some(ts)) = self.segs.get(id as usize) else {
                        continue;
                    };
                    let seg = ts.seg;
                    let abx = seg.b[0] - seg.a[0];
                    let abz = seg.b[2] - seg.a[2];
                    let ab2 = abx * abx + abz * abz;
                    if ab2 < 1e-4 {
                        continue;
                    }
                    let t = (((x - seg.a[0]) * abx + (z - seg.a[2]) * abz) / ab2).clamp(0.0, 1.0);
                    let px = seg.a[0] + abx * t;
                    let pz = seg.a[2] + abz * t;
                    let dx = x - px;
                    let dz = z - pz;
                    let dist = dx.hypot(dz);
                    let max_r = seg.width * 0.5 + 2.2;
                    if dist > max_r {
                        continue;
                    }
                    let cy = seg.a[1] + (seg.b[1] - seg.a[1]) * t;
                    let gx = seg.grad_a[0] + (seg.grad_b[0] - seg.grad_a[0]) * t;
                    let gz = seg.grad_a[1] + (seg.grad_b[1] - seg.grad_a[1]) * t;
                    let y = cy + gx * dx + gz * dz;
                    let dy = (y - ref_y).abs();
                    if dy > 6.5 {
                        continue;
                    }
                    let score = dy * 2.0 + dist * 0.35;
                    if best.is_none_or(|b| score < b.0) {
                        best = Some((score, y, seg.is_bridge()));
                    }
                }
            }
        }
        best.map(|(_, y, br)| (y, br))
    }

    /// Find a clean drivable road lane position + heading closest to (x, z) for spawning or teleporting.
    pub fn nearest_road_spawn(&self, x: f32, z: f32) -> Option<(Vec3, f32)> {
        let (cx, cz) = road_cell_key(x, z);
        let mut best: Option<(f32, Vec3, f32)> = None;
        for rad in [1_i32, 3, 6] {
            for ox in -rad..=rad {
                for oz in -rad..=rad {
                    let Some(ids) = self.road_grid.get(&(cx + ox, cz + oz)) else {
                        continue;
                    };
                    for &id in ids {
                        let Some(Some(ts)) = self.segs.get(id as usize) else {
                            continue;
                        };
                        let seg = ts.seg;
                        if seg.len < 3.0 {
                            continue;
                        }
                        let (pos, fwd, _) = seg.sample(seg.len * 0.5, 1.0, 0);
                        let d2 = (pos.x - x).powi(2) + (pos.z - z).powi(2);
                        if d2 > 180.0 * 180.0 {
                            continue;
                        }
                        // Slight preference for main roads (kind 0..1)
                        let score = d2 + if seg.kind() >= 2 { 400.0 } else { 0.0 };
                        if best.is_none_or(|b| score < b.0) {
                            best = Some((score, pos, fwd.x.atan2(fwd.z)));
                        }
                    }
                }
            }
            if best.is_some() {
                break;
            }
        }
        best.map(|(_, p, h)| (p, h))
    }

    /// Check if a live AI traffic car is within `max_dist` meters of `pos`. Returns `(dist, kind)`.
    pub fn peek_nearest_car(&self, pos: Vec3, max_dist: f32) -> Option<(f32, u32)> {
        let mut best: Option<(f32, u32)> = None;
        for c in self.cars.iter().take(self.target_cars) {
            if !c.active {
                continue;
            }
            let d = c.pos.distance(pos);
            if d <= max_dist && best.is_none_or(|b| d < b.0) {
                best = Some((d, c.kind));
            }
        }
        best
    }

    /// Board/take control of the closest live AI car within `max_dist` meters, removing it from AI traffic.
    pub fn take_nearest_car(&mut self, pos: Vec3, max_dist: f32) -> Option<CarSpawn> {
        let mut best_i: Option<(usize, f32)> = None;
        for (i, c) in self.cars.iter().take(self.target_cars).enumerate() {
            if !c.active {
                continue;
            }
            let d = c.pos.distance(pos);
            if d <= max_dist && best_i.is_none_or(|b| d < b.1) {
                best_i = Some((i, d));
            }
        }
        let (idx, _) = best_i?;
        let c = &mut self.cars[idx];
        let taken = CarSpawn {
            pos: c.pos.to_array(),
            heading: c.heading,
            color: c.color,
            kind: c.kind,
            pitch: c.pitch,
        };
        c.active = false;
        Some(taken)
    }
}
