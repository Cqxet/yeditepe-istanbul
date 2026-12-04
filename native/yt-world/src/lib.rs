pub mod collision;
pub mod landmarks;
pub mod mosques;
pub mod traffic;
pub mod transit;
pub mod uskudar;

pub use collision::{CollisionEdge, CollisionWorld, VehicleContact};
pub use traffic::TrafficSim;
pub use transit::{TransitInstance, TransitSim, build_ferry_mesh, build_tram_mesh};

use anyhow::Result;
use bytemuck::{Pod, Zeroable};
use glam::{Vec2, Vec3};
use std::fs;
use std::path::Path;
use yt_data::{DecodedTile, FarBuildingBox, FarTerrainData, GRID_CELL, GRID_CELLS, GRID_N};

pub const MAT_TERRAIN: u32 = 0;
pub const MAT_ASPHALT: u32 = 1;
pub const MAT_COBBLE: u32 = 2;
pub const MAT_SIDEWALK: u32 = 3;
pub const MAT_LINE: u32 = 4;
pub const MAT_ROOF_TILE: u32 = 5;
pub const MAT_ROOF_FLAT: u32 = 6;
pub const MAT_MOSQUE: u32 = 7;
pub const MAT_WALL: u32 = 8;
pub const MAT_RAIL: u32 = 9;
pub const MAT_TREE: u32 = 10;
pub const MAT_METAL: u32 = 11;

const SIDEWALK_W: f32 = 1.8;
const SIDEWALK_H: f32 = 0.14;

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct WorldVertex {
    pub pos: [f32; 3],
    pub normal: [f32; 3],
    pub uv: [f32; 2],
    pub color: [f32; 3],
    pub mat_id: u32,
    pub extra: f32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct FacadeVertex {
    pub pos: [f32; 3],
    pub normal: [f32; 3],
    pub fuv: [f32; 2],
    pub color: [f32; 3],
    pub af: [f32; 4], // [seed, style, col_w, floors+1]
    pub _pad: f32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct FarBlockInstance {
    pub pos_rot: [f32; 4],    // x, y, z, angle
    pub scale_seed: [f32; 4], // sx, sy, sz, seed
    pub wall_col: [f32; 4],
    pub roof_col: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct CarSpawn {
    pub pos: [f32; 3],
    pub heading: f32,
    pub color: [f32; 3],
    pub kind: u32, // 0..9 HQ car model index
    pub pitch: f32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct RoadSeg {
    pub a: [f32; 3],
    pub b: [f32; 3],
    pub left_a: [f32; 2],
    pub left_b: [f32; 2],
    pub grad_a: [f32; 2],
    pub grad_b: [f32; 2],
    pub width: f32,
    pub len: f32,
    pub flags: u32, // bits 0..3 = kind (0..2), bit 4 = oneway, bit 5 = bridge
    pub _pad: u32,
}

#[derive(Clone, Debug)]
pub struct BuiltTile {
    pub tx: i32,
    pub tz: i32,
    pub bounds_min: [f32; 3],
    pub bounds_max: [f32; 3],
    pub heights: Vec<f32>,
    pub world_verts: Vec<WorldVertex>,
    pub world_indices: Vec<u32>,
    pub facade_verts: Vec<FacadeVertex>,
    pub facade_indices: Vec<u32>,
    pub cars: Vec<CarSpawn>,
    pub road_segs: Vec<RoadSeg>,
    /// Real building footprint edges (outer + courtyard rings, city walls) for [`CollisionWorld`].
    pub collision_edges: Vec<CollisionEdge>,
}

const CACHE_MAGIC: u32 = 0x5954_4236; // "YTB6"

impl BuiltTile {
    pub fn save_cache(&self, cache_dir: &Path) -> Result<()> {
        fs::create_dir_all(cache_dir)?;
        let path = cache_dir.join(format!("{}_{}.ytb", self.tx, self.tz));
        let mut out = Vec::with_capacity(
            72 + self.heights.len() * 4
                + self.world_verts.len() * std::mem::size_of::<WorldVertex>()
                + self.world_indices.len() * 4
                + self.facade_verts.len() * std::mem::size_of::<FacadeVertex>()
                + self.facade_indices.len() * 4
                + self.cars.len() * std::mem::size_of::<CarSpawn>()
                + self.road_segs.len() * std::mem::size_of::<RoadSeg>()
                + self.collision_edges.len() * std::mem::size_of::<CollisionEdge>(),
        );
        out.extend_from_slice(&CACHE_MAGIC.to_le_bytes());
        out.extend_from_slice(&self.tx.to_le_bytes());
        out.extend_from_slice(&self.tz.to_le_bytes());
        out.extend_from_slice(bytemuck::cast_slice(&self.bounds_min));
        out.extend_from_slice(bytemuck::cast_slice(&self.bounds_max));
        out.extend_from_slice(&(self.heights.len() as u32).to_le_bytes());
        out.extend_from_slice(&(self.world_verts.len() as u32).to_le_bytes());
        out.extend_from_slice(&(self.world_indices.len() as u32).to_le_bytes());
        out.extend_from_slice(&(self.facade_verts.len() as u32).to_le_bytes());
        out.extend_from_slice(&(self.facade_indices.len() as u32).to_le_bytes());
        out.extend_from_slice(&(self.cars.len() as u32).to_le_bytes());
        out.extend_from_slice(&(self.road_segs.len() as u32).to_le_bytes());
        out.extend_from_slice(&(self.collision_edges.len() as u32).to_le_bytes());

        out.extend_from_slice(bytemuck::cast_slice(&self.heights));
        out.extend_from_slice(bytemuck::cast_slice(&self.world_verts));
        out.extend_from_slice(bytemuck::cast_slice(&self.world_indices));
        out.extend_from_slice(bytemuck::cast_slice(&self.facade_verts));
        out.extend_from_slice(bytemuck::cast_slice(&self.facade_indices));
        out.extend_from_slice(bytemuck::cast_slice(&self.cars));
        out.extend_from_slice(bytemuck::cast_slice(&self.road_segs));
        out.extend_from_slice(bytemuck::cast_slice(&self.collision_edges));
        fs::write(path, out)?;
        Ok(())
    }

    pub fn load_cache(cache_dir: &Path, tx: i32, tz: i32) -> Option<Self> {
        let path = cache_dir.join(format!("{}_{}.ytb", tx, tz));
        let bytes = fs::read(path).ok()?;
        if bytes.len() < 64 {
            return None;
        }
        let mut off = 0usize;
        let read_u32 = |o: &mut usize| -> Option<u32> {
            let s = bytes.get(*o..*o + 4)?;
            *o += 4;
            Some(u32::from_le_bytes([s[0], s[1], s[2], s[3]]))
        };
        let read_i32 = |o: &mut usize| -> Option<i32> { Some(read_u32(o)? as i32) };
        let read_f32 = |o: &mut usize| -> Option<f32> { Some(f32::from_bits(read_u32(o)?)) };
        if read_u32(&mut off)? != CACHE_MAGIC {
            return None;
        }
        let ftx = read_i32(&mut off)?;
        let ftz = read_i32(&mut off)?;
        let bounds_min = [read_f32(&mut off)?, read_f32(&mut off)?, read_f32(&mut off)?];
        let bounds_max = [read_f32(&mut off)?, read_f32(&mut off)?, read_f32(&mut off)?];
        let n_h = read_u32(&mut off)? as usize;
        let n_wv = read_u32(&mut off)? as usize;
        let n_wi = read_u32(&mut off)? as usize;
        let n_fv = read_u32(&mut off)? as usize;
        let n_fi = read_u32(&mut off)? as usize;
        let n_c = read_u32(&mut off)? as usize;
        let n_r = read_u32(&mut off)? as usize;
        let n_e = read_u32(&mut off)? as usize;

        fn take_vec<T: Pod>(bytes: &[u8], off: &mut usize, count: usize) -> Option<Vec<T>> {
            let sz = count.checked_mul(std::mem::size_of::<T>())?;
            let slice = bytes.get(*off..*off + sz)?;
            *off += sz;
            let mut v = vec![T::zeroed(); count];
            bytemuck::cast_slice_mut(&mut v).copy_from_slice(slice);
            Some(v)
        }

        Some(Self {
            tx: ftx,
            tz: ftz,
            bounds_min,
            bounds_max,
            heights: take_vec(&bytes, &mut off, n_h)?,
            world_verts: take_vec(&bytes, &mut off, n_wv)?,
            world_indices: take_vec(&bytes, &mut off, n_wi)?,
            facade_verts: take_vec(&bytes, &mut off, n_fv)?,
            facade_indices: take_vec(&bytes, &mut off, n_fi)?,
            cars: take_vec(&bytes, &mut off, n_c)?,
            road_segs: take_vec(&bytes, &mut off, n_r)?,
            collision_edges: take_vec(&bytes, &mut off, n_e)?,
        })
    }

    pub fn sample_height(&self, x: f32, z: f32) -> f32 {
        let ox = self.tx as f32 * yt_data::TILE_SIZE;
        let oz = self.tz as f32 * yt_data::TILE_SIZE;
        let u = ((x - ox) / GRID_CELL).clamp(0.0, (GRID_CELLS as f32) - 0.001);
        let v = ((z - oz) / GRID_CELL).clamp(0.0, (GRID_CELLS as f32) - 0.001);
        let i = (u as usize).min(GRID_CELLS - 1);
        let j = (v as usize).min(GRID_CELLS - 1);
        let fu = u - i as f32;
        let fv = v - j as f32;
        let k = j * GRID_N + i;
        if fu + fv <= 1.0 {
            self.heights[k] * (1.0 - fu - fv) + self.heights[k + 1] * fu + self.heights[k + GRID_N] * fv
        } else {
            self.heights[k + GRID_N + 1] * (fu + fv - 1.0)
                + self.heights[k + 1] * (1.0 - fv)
                + self.heights[k + GRID_N] * (1.0 - fu)
        }
    }
}

#[inline]
pub fn srgb_to_lin(c: f32) -> f32 {
    if c <= 0.04045 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

#[inline]
pub fn srgb_hex(hex: u32) -> [f32; 3] {
    let r = ((hex >> 16) & 0xff) as f32 / 255.0;
    let g = ((hex >> 8) & 0xff) as f32 / 255.0;
    let b = (hex & 0xff) as f32 / 255.0;
    [srgb_to_lin(r), srgb_to_lin(g), srgb_to_lin(b)]
}

#[inline]
fn mul3(c: [f32; 3], s: f32) -> [f32; 3] {
    [c[0] * s, c[1] * s, c[2] * s]
}

#[inline]
fn lerp3(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ]
}

#[inline]
fn s_rand(a: f32, b: f32) -> f32 {
    let s = (a * 127.1 + b * 311.7).sin() * 43758.5453;
    s - s.floor()
}

pub struct MeshBuf {
    pub verts: Vec<WorldVertex>,
    pub indices: Vec<u32>,
}

impl MeshBuf {
    pub fn new() -> Self {
        Self {
            verts: Vec::with_capacity(8192),
            indices: Vec::with_capacity(16384),
        }
    }

    #[inline]
    pub fn push(&mut self, pos: [f32; 3], normal: [f32; 3], uv: [f32; 2], color: [f32; 3], mat_id: u32, extra: f32) -> u32 {
        let idx = self.verts.len() as u32;
        self.verts.push(WorldVertex { pos, normal, uv, color, mat_id, extra });
        idx
    }

    #[allow(clippy::too_many_arguments)]
    pub fn quad(&mut self, a: [f32; 3], b: [f32; 3], c: [f32; 3], d: [f32; 3], col: [f32; 3], uv: [f32; 8], mat_id: u32, extra: f32) {
        let va = Vec3::from(a);
        let vb = Vec3::from(b);
        let vd = Vec3::from(d);
        let n = (vb - va).cross(vd - va).normalize_or(Vec3::Y).to_array();
        let i = self.verts.len() as u32;
        self.verts.push(WorldVertex { pos: a, normal: n, uv: [uv[0], uv[1]], color: col, mat_id, extra });
        self.verts.push(WorldVertex { pos: b, normal: n, uv: [uv[2], uv[3]], color: col, mat_id, extra });
        self.verts.push(WorldVertex { pos: c, normal: n, uv: [uv[4], uv[5]], color: col, mat_id, extra });
        self.verts.push(WorldVertex { pos: d, normal: n, uv: [uv[6], uv[7]], color: col, mat_id, extra });
        self.indices.extend_from_slice(&[i, i + 1, i + 2, i, i + 2, i + 3]);
    }

    #[allow(clippy::too_many_arguments)]
    pub fn tri(&mut self, a: [f32; 3], b: [f32; 3], c: [f32; 3], col: [f32; 3], uv: [f32; 6], mat_id: u32, extra: f32) {
        let va = Vec3::from(a);
        let vb = Vec3::from(b);
        let vc = Vec3::from(c);
        let n = (vb - va).cross(vc - va).normalize_or(Vec3::Y).to_array();
        let i = self.verts.len() as u32;
        self.verts.push(WorldVertex { pos: a, normal: n, uv: [uv[0], uv[1]], color: col, mat_id, extra });
        self.verts.push(WorldVertex { pos: b, normal: n, uv: [uv[2], uv[3]], color: col, mat_id, extra });
        self.verts.push(WorldVertex { pos: c, normal: n, uv: [uv[4], uv[5]], color: col, mat_id, extra });
        self.indices.extend_from_slice(&[i, i + 1, i + 2]);
    }

    #[allow(clippy::too_many_arguments)]
    pub fn box_oriented(
        &mut self,
        x: f32,
        z: f32,
        ux: f32,
        uz: f32,
        hu: f32,
        hv: f32,
        y0: f32,
        y1: f32,
        col: [f32; 3],
        top: [f32; 3],
        mat_id: u32,
    ) {
        let p = |a: f32, b: f32, y: f32| [x + ux * hu * a - uz * hv * b, y, z + uz * hu * a + ux * hv * b];
        let k = [[-1.0_f32, -1.0], [1.0, -1.0], [1.0, 1.0], [-1.0, 1.0]];
        for i in 0..4 {
            let [a, b] = k[i];
            let [c, d] = k[(i + 1) % 4];
            self.quad(p(a, b, y0), p(a, b, y1), p(c, d, y1), p(c, d, y0), col, [0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0, 0.0], mat_id, 0.0);
        }
        self.quad(p(-1.0, -1.0, y1), p(-1.0, 1.0, y1), p(1.0, 1.0, y1), p(1.0, -1.0, y1), top, [0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0, 0.0], mat_id, 0.0);
    }
}

struct FacadeBuf {
    verts: Vec<FacadeVertex>,
    indices: Vec<u32>,
}

impl FacadeBuf {
    fn new() -> Self {
        Self {
            verts: Vec::with_capacity(8192),
            indices: Vec::with_capacity(16384),
        }
    }

    fn quad(&mut self, a: [f32; 3], b: [f32; 3], c: [f32; 3], d: [f32; 3], col: [f32; 3], uv: [f32; 8], af: [f32; 4]) {
        let va = Vec3::from(a);
        let vb = Vec3::from(b);
        let vd = Vec3::from(d);
        let n = (vb - va).cross(vd - va).normalize_or(Vec3::X).to_array();
        let i = self.verts.len() as u32;
        self.verts.push(FacadeVertex { pos: a, normal: n, fuv: [uv[0], uv[1]], color: col, af, _pad: 0.0 });
        self.verts.push(FacadeVertex { pos: b, normal: n, fuv: [uv[2], uv[3]], color: col, af, _pad: 0.0 });
        self.verts.push(FacadeVertex { pos: c, normal: n, fuv: [uv[4], uv[5]], color: col, af, _pad: 0.0 });
        self.verts.push(FacadeVertex { pos: d, normal: n, fuv: [uv[6], uv[7]], color: col, af, _pad: 0.0 });
        self.indices.extend_from_slice(&[i, i + 1, i + 2, i, i + 2, i + 3]);
    }
}

// 9 Istanbul architectural wall palettes (matching src/world.js)
const WALLS: [&[u32]; 9] = [
    &[0xefe3cd, 0xe2cca9, 0xe8d0be, 0xd9d4ca, 0xf3efe6, 0xd69f7c, 0xd4be97, 0xc9b7a4, 0xeddba8, 0xdfb9ae, 0xc7d2c4, 0xb9c6cf],
    &[0xf2eee6, 0xe9e2d4, 0xe3d7c2, 0xdcd9d3, 0xf0e2c8, 0xd9c3a5, 0xe6d0c2, 0xcfd6d8, 0xe9d9b0, 0xd7b9a0],
    &[0xcfd9e0, 0x9aa6b0, 0xb8b2a8, 0x6f7a84, 0xd8dce0],
    &[0xe5d2b4, 0xdcc7a3, 0xe9dfc9, 0xd2c0a1, 0xe2cfae],
    &[0xd2d4d4, 0xc3c7c8, 0xd9d3c5, 0xb7bfc4, 0xcfc6b4],
    &[0xb85842, 0xd7a855, 0x6f8fa8, 0x8ea386, 0x7b563c, 0xe7dcc6, 0xc97b68, 0x9e6b43, 0xd4be8b, 0x5c7285],
    &[0xd8d1c2, 0xc9c2b2, 0xd7c19e, 0xc5aa8f, 0xc8cdc0, 0xbab4a8, 0xd4c8b4, 0xbfb6a4],
    &[0xf4f3ef, 0xe6e4de, 0xdcd8cf, 0xc8ccd0, 0xede6da, 0xd4cec4],
    &[0xd5cfc2, 0xc8d2cf, 0xe1d7b8, 0xc9a896, 0xbcb7ad, 0xd8c3b8, 0xe6e2d8],
];
const TILES_RED: [u32; 7] = [0xb9583a, 0xa54d34, 0xc4694a, 0x96483a, 0xc7744c, 0x8f4c3c, 0xb56644];
const FLAT_ROOF: [u32; 7] = [0x9b9893, 0x85827d, 0xaaa59d, 0x7a7774, 0xa8745f, 0x666a70, 0x8e8980];
const CLASS_COL: [u32; 9] = [0x9f9a8e, 0x718c52, 0x50703c, 0x647d50, 0xbdb5a6, 0xd6c8a2, 0x5c8f50, 0x8a8c5c, 0x6a6a58];
const ROAD_TINT: [u32; 6] = [0xb8bac0, 0xc2c4c9, 0xcdced1, 0xd6cfc3, 0xe4dccd, 0xdcd3c2];
const CAR_COLORS: [u32; 12] = [0xf2f2f0, 0xe3e5e8, 0x17191d, 0x2b3038, 0x8d949c, 0x9c2823, 0x21497a, 0x4d6577, 0xf2b01e, 0xf2b01e, 0x1f9ea8, 0xbfb19a];

fn in_poly(x: f32, z: f32, p: &[f32]) -> bool {
    let n = p.len() / 2;
    let mut c = false;
    let mut j = n - 1;
    for i in 0..n {
        let zi = p[i * 2 + 1];
        let zj = p[j * 2 + 1];
        if (zi > z) != (zj > z) && x < ((p[j * 2] - p[i * 2]) * (z - zi)) / (zj - zi) + p[i * 2] {
            c = !c;
        }
        j = i;
    }
    c
}

fn hip_roof(buf: &mut MeshBuf, p: &[f32], n: usize, ar: f32, top: f32, col: [f32; 3]) -> bool {
    if n > 12 || !(20.0..=900.0).contains(&ar) {
        return false;
    }
    let mut best: Option<(f32, f32, f32, f32, f32, f32, f32)> = None;
    for i in 0..n {
        let j = (i + 1) % n;
        let dx = p[j * 2] - p[i * 2];
        let dz = p[j * 2 + 1] - p[i * 2 + 1];
        let l = dx.hypot(dz);
        if l < 2.0 {
            continue;
        }
        let (ux, uz) = (dx / l, dz / l);
        let (mut u0, mut u1, mut v0, mut v1) = (1e9_f32, -1e9_f32, 1e9_f32, -1e9_f32);
        for k in 0..n {
            let u = p[k * 2] * ux + p[k * 2 + 1] * uz;
            let v = -p[k * 2] * uz + p[k * 2 + 1] * ux;
            u0 = u0.min(u);
            u1 = u1.max(u);
            v0 = v0.min(v);
            v1 = v1.max(v);
        }
        let area = (u1 - u0) * (v1 - v0);
        if best.is_none_or(|b| area < b.0) {
            best = Some((area, ux, uz, u0, u1, v0, v1));
        }
    }
    let Some((best_a, mut ux, mut uz, mut u0, mut u1, mut v0, mut v1)) = best else {
        return false;
    };
    if ar / best_a < 0.8 {
        return false;
    }
    if v1 - v0 > u1 - u0 {
        let (nux, nuz) = (-uz, ux);
        ux = nux;
        uz = nuz;
        let (nu0, nu1, nv0, nv1) = (v0, v1, -u1, -u0);
        u0 = nu0;
        u1 = nu1;
        v0 = nv0;
        v1 = nv1;
    }
    let o = 0.4;
    u0 -= o;
    u1 += o;
    v0 -= o;
    v1 += o;
    let vm = (v0 + v1) * 0.5;
    let hv = (v1 - v0) * 0.5;
    let rh = (hv * 0.5).clamp(1.1, 3.4);
    let inset = (hv * 0.95).min((u1 - u0) * 0.5 - 0.05);
    let pt = |u: f32, v: f32, y: f32| [u * ux - v * uz, y, u * uz + v * ux];
    let y0 = top - 0.05;
    let a = pt(u0, v0, y0);
    let b = pt(u1, v0, y0);
    let c = pt(u1, v1, y0);
    let d = pt(u0, v1, y0);
    let r1 = pt(u0 + inset, vm, top + rh);
    let r2 = pt(u1 - inset, vm, top + rh);
    let sl = hv.hypot(rh) / 2.4;
    let w = (u1 - u0) / 2.4;
    let ins = inset / 2.4;
    let vv = (v1 - v0) / 2.4;
    buf.quad(a, r1, r2, b, col, [0.0, 0.0, ins, sl, w - ins, sl, w, 0.0], MAT_ROOF_TILE, 0.0);
    buf.quad(c, r2, r1, d, col, [0.0, 0.0, ins, sl, w - ins, sl, w, 0.0], MAT_ROOF_TILE, 0.0);
    buf.tri(d, r1, a, col, [0.0, 0.0, vv * 0.5, sl, vv, 0.0], MAT_ROOF_TILE, 0.0);
    buf.tri(b, r2, c, col, [0.0, 0.0, vv * 0.5, sl, vv, 0.0], MAT_ROOF_TILE, 0.0);
    true
}

fn add_tree_blob(buf: &mut MeshBuf, cx: f32, cy: f32, cz: f32, rx: f32, ry: f32, col: [f32; 3]) {
    let segs = 7usize;
    let rings = 3usize;
    for r in 0..rings {
        let p0 = -std::f32::consts::FRAC_PI_2 + (r as f32 / rings as f32) * std::f32::consts::PI;
        let p1 = -std::f32::consts::FRAC_PI_2 + ((r + 1) as f32 / rings as f32) * std::f32::consts::PI;
        let (cr0, sr0) = (p0.cos(), p0.sin());
        let (cr1, sr1) = (p1.cos(), p1.sin());
        let shade = 0.78 + 0.28 * ((sr0 + sr1) * 0.25 + 0.5);
        let c = mul3(col, shade);
        for i in 0..segs {
            let t0 = (i as f32 / segs as f32) * std::f32::consts::TAU;
            let t1 = ((i + 1) as f32 / segs as f32) * std::f32::consts::TAU;
            let a = [cx + t0.cos() * cr0 * rx, cy + sr0 * ry, cz + t0.sin() * cr0 * rx];
            let b = [cx + t0.cos() * cr1 * rx, cy + sr1 * ry, cz + t0.sin() * cr1 * rx];
            let cc = [cx + t1.cos() * cr1 * rx, cy + sr1 * ry, cz + t1.sin() * cr1 * rx];
            let d = [cx + t1.cos() * cr0 * rx, cy + sr0 * ry, cz + t1.sin() * cr0 * rx];
            if r == 0 {
                buf.tri(a, b, cc, c, [0.0; 6], MAT_TREE, 0.0);
            } else if r + 1 == rings {
                buf.tri(a, b, d, c, [0.0; 6], MAT_TREE, 0.0);
            } else {
                buf.quad(a, b, cc, d, c, [0.0; 8], MAT_TREE, 0.0);
            }
        }
    }
}

fn add_tree(buf: &mut MeshBuf, x: f32, y: f32, z: f32, scale: f32, kind: u32) {
    let trunk_c = srgb_hex(0x5a4636);
    let leaf_c = match kind % 4 {
        0 => srgb_hex(0x4b6a3b),
        1 => srgb_hex(0x385432),
        2 => srgb_hex(0x5b7642),
        _ => srgb_hex(0x425e36),
    };
    let th = 3.0 * scale;
    let tr = 0.20 * scale;
    buf.box_oriented(x, z, 1.0, 0.0, tr, tr, y - 0.3, y + th, trunk_c, trunk_c, MAT_WALL);
    if kind % 4 == 1 {
        // Tall slim Istanbul cypress (selvi)
        add_tree_blob(buf, x, y + th + 2.8 * scale, z, 1.15 * scale, 3.6 * scale, leaf_c);
    } else {
        // Multi-lobe Istanbul plane tree (cinar)
        let cy = y + th + 1.5 * scale;
        add_tree_blob(buf, x, cy + 0.5 * scale, z, 2.2 * scale, 1.8 * scale, leaf_c);
        add_tree_blob(buf, x + 1.1 * scale, cy - 0.2 * scale, z + 0.4 * scale, 1.55 * scale, 1.3 * scale, mul3(leaf_c, 0.92));
        add_tree_blob(buf, x - 0.9 * scale, cy - 0.1 * scale, z - 0.7 * scale, 1.45 * scale, 1.25 * scale, mul3(leaf_c, 0.88));
    }
}

pub fn build_tile(d: &DecodedTile) -> BuiltTile {
    let mut wb = MeshBuf::new();
    let mut fb = FacadeBuf::new();
    let mut cars = Vec::new();
    let mut road_segs = Vec::new();
    let mut collision_edges: Vec<CollisionEdge> = Vec::new();

    let c_urb2 = srgb_hex(0x8f8c80);
    let c_rock = srgb_hex(0x9a917f);
    let c_pave = srgb_hex(0xa39c90);
    let c_sea = srgb_hex(0x24475e);
    let c_conc = srgb_hex(0xa7a49d);
    let c_conc_d = srgb_hex(0x8c8983);
    let c_stone = srgb_hex(0xb8ab95);
    let c_curb = srgb_hex(0xd0ccc3);
    let c_white = srgb_hex(0xe9e6dc);
    let c_yellow = srgb_hex(0xd8b24a);

    // ---- 1. Terrain ----
    {
        let base_idx = wb.verts.len() as u32;
        for j in 0..GRID_N {
            for i in 0..GRID_N {
                let k = j * GRID_N + i;
                let h = d.heights[k];
                let x = d.ox + i as f32 * GRID_CELL;
                let z = d.oz + j as f32 * GRID_CELL;
                let hl = d.sample_height(x - GRID_CELL, z);
                let hr = d.sample_height(x + GRID_CELL, z);
                let hu = d.sample_height(x, z - GRID_CELL);
                let hd = d.sample_height(x, z + GRID_CELL);
                let mut nx = hl - hr;
                let ny = 2.0 * GRID_CELL;
                let mut nz = hu - hd;
                if i == 0 || i == GRID_N - 1 { nx *= 1.5; }
                if j == 0 || j == GRID_N - 1 { nz *= 1.5; }
                let len = (nx * nx + ny * ny + nz * nz).sqrt().max(1e-5);
                let norm = [nx / len, ny / len, nz / len];
                let cls = d.classes[k] as usize;
                let r = s_rand(x * 0.13, z * 0.17);
                let mut pave = 0.0_f32;
                let col = if h < -0.05 {
                    c_sea
                } else {
                    let mut c = srgb_hex(*CLASS_COL.get(cls).unwrap_or(&CLASS_COL[0]));
                    if cls == 0 {
                        c = lerp3(c, c_urb2, r);
                        if r > 0.65 {
                            c = lerp3(c, srgb_hex(CLASS_COL[1]), 0.45);
                        }
                    } else if cls == 4 {
                        c = c_pave;
                        pave = 1.0;
                    }
                    let steep = 1.0 - norm[1];
                    if steep > 0.09 && cls != 4 {
                        pave = 0.0;
                        let target = if cls == 0 { srgb_hex(CLASS_COL[1]) } else { c_rock };
                        c = lerp3(c, target, ((steep - 0.09) * 4.0).min(0.6));
                    }
                    mul3(c, 0.9 + 0.2 * r)
                };
                wb.push([x, h, z], norm, [x / 9.0, z / 9.0], col, MAT_TERRAIN, pave);
            }
        }
        for j in 0..GRID_CELLS {
            for i in 0..GRID_CELLS {
                let a = j * GRID_N + i;
                let b = a + 1;
                let e = a + GRID_N;
                let f = e + 1;
                if d.heights[a] < -1.4 && d.heights[b] < -1.4 && d.heights[e] < -1.4 && d.heights[f] < -1.4 {
                    continue;
                }
                wb.indices.extend_from_slice(&[
                    base_idx + a as u32,
                    base_idx + e as u32,
                    base_idx + b as u32,
                    base_idx + b as u32,
                    base_idx + e as u32,
                    base_idx + f as u32,
                ]);
            }
        }
    }

    // ---- 2. Roads, Sidewalks, Bridges, Markings & Parked Cars ----
    let mix3 = |a: [f32; 3], b: [f32; 3], t: f32| -> [f32; 3] {
        [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
    };
    for r in &d.roads {
        let n = r.p.len() / 3;
        if n < 2 {
            continue;
        }
        let mut pts = Vec::with_capacity(n);
        for i in 0..n {
            pts.push([
                d.ox + r.p[i * 3] as f32 / 10.0,
                r.p[i * 3 + 1] as f32 / 10.0,
                d.oz + r.p[i * 3 + 2] as f32 / 10.0,
            ]);
        }
        let mut flags = vec![0u8; n - 1];
        for (i, ch) in r.f.bytes().take(n - 1).enumerate() {
            flags[i] = match ch {
                b'0'..=b'9' => ch - b'0',
                b'a'..=b'f' => ch - b'a' + 10,
                b'A'..=b'F' => ch - b'A' + 10,
                _ => 0,
            };
        }
        let mut left = vec![[0.0_f32; 2]; n];
        for i in 0..n {
            let (mut px, mut pz) = if i > 0 {
                (pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2])
            } else if let Some(a) = r.a {
                (pts[0][0] - (d.ox + a[0] as f32 / 10.0), pts[0][2] - (d.oz + a[1] as f32 / 10.0))
            } else {
                (0.0, 0.0)
            };
            let (mut qx, mut qz) = if i + 1 < n {
                (pts[i + 1][0] - pts[i][0], pts[i + 1][2] - pts[i][2])
            } else if let Some(z) = r.z {
                (d.ox + z[0] as f32 / 10.0 - pts[i][0], d.oz + z[1] as f32 / 10.0 - pts[i][2])
            } else {
                (0.0, 0.0)
            };
            let pl = px.hypot(pz);
            let ql = qx.hypot(qz);
            if pl > 0.01 {
                px /= pl;
                pz /= pl;
            } else if ql > 0.01 {
                px = qx / ql;
                pz = qz / ql;
            }
            if ql > 0.01 {
                qx /= ql;
                qz /= ql;
            } else {
                qx = px;
                qz = pz;
            }
            let (mut tx, mut tz) = (px + qx, pz + qz);
            let tl = tx.hypot(tz);
            if tl < 0.2 {
                tx = qx;
                tz = qz;
            } else {
                tx /= tl;
                tz /= tl;
            }
            let m = 1.0 / (tx * qx + tz * qz).max(0.62);
            left[i] = [tz * m, -tx * m];
        }
        let mut gr = vec![[0.0_f32; 2]; n];
        for chunk in r.g.chunks_exact(3) {
            let idx = chunk[0] as usize;
            if idx < n {
                gr[idx] = [chunk[1] as f32 / 1000.0, chunk[2] as f32 / 1000.0];
            }
        }

        let hw = r.w * 0.5;
        let cobble = r.k >= 3;
        let mat = if cobble { MAT_COBBLE } else { MAT_ASPHALT };
        let uv_s = if cobble { 5.0 } else { 7.0 };
        let base_col = srgb_hex(ROAD_TINT[(r.k as usize).min(5)]);
        let lift = if cobble { 0.05 } else { 0.08 };
        let at = |i: usize, o: f32, dy: f32| -> [f32; 3] {
            let lx = left[i][0] * o;
            let lz = left[i][1] * o;
            [
                pts[i][0] + lx,
                pts[i][1] + gr[i][0] * lx + gr[i][1] * lz + dy,
                pts[i][2] + lz,
            ]
        };

        // Road surface ribbon
        let base = wb.verts.len() as u32;
        for i in 0..n {
            let l = at(i, hw, lift);
            let q = at(i, -hw, lift);
            let tint = mul3(base_col, 0.9 + 0.16 * s_rand((pts[i][0] / 9.0).round(), (pts[i][2] / 9.0).round()));
            wb.push(l, [0.0, 1.0, 0.0], [l[0] / uv_s, l[2] / uv_s], tint, mat, 0.0);
            wb.push(q, [0.0, 1.0, 0.0], [q[0] / uv_s, q[2] / uv_s], tint, mat, 0.0);
            if i > 0 {
                let a = base + ((i - 1) * 2) as u32;
                wb.indices.extend_from_slice(&[a, a + 1, a + 3, a, a + 3, a + 2]);
            }
        }

        let lanes_tot = ((r.w - 0.8) / 3.3).round().max(1.0) as usize;
        let mut run = 0.0_f32;
        let mut car_run = s_rand(pts[0][0], pts[0][2]) * 18.0;
        for i in 0..n - 1 {
            let fl = flags[i];
            let seg_l = (pts[i + 1][0] - pts[i][0]).hypot(pts[i + 1][2] - pts[i][2]);
            run += seg_l;
            car_run += seg_l;

            // Sidewalks, bridge walls, embankments
            for (bit, sg) in [(1u8, 1.0_f32), (2u8, -1.0_f32)] {
                let on = (fl & bit) != 0;
                let walk = on && r.k >= 1 && r.k <= 2;
                let mut edge = hw;
                let (mut h0, mut h1) = (0.0_f32, 0.0_f32);
                if walk {
                    h0 = if i > 0 && (flags[i - 1] & bit) != 0 { SIDEWALK_H } else { 0.025 };
                    h1 = if i + 2 < n && (flags[i + 1] & bit) != 0 { SIDEWALK_H } else { 0.025 };
                    let a0 = at(i, sg * hw, lift - 0.02);
                    let a1 = at(i + 1, sg * hw, lift - 0.02);
                    let b0 = at(i, sg * hw, lift + h0);
                    let b1 = at(i + 1, sg * hw, lift + h1);
                    let c0 = at(i, sg * (hw + SIDEWALK_W), lift + h0);
                    let c1 = at(i + 1, sg * (hw + SIDEWALK_W), lift + h1);
                    let uv4 = |p: [f32; 3], q: [f32; 3], r2: [f32; 3], t: [f32; 3]| [
                        p[0] / 3.0, p[2] / 3.0, q[0] / 3.0, q[2] / 3.0, r2[0] / 3.0, r2[2] / 3.0, t[0] / 3.0, t[2] / 3.0,
                    ];
                    if sg > 0.0 {
                        wb.quad(a0, a1, b1, b0, c_curb, [0.0, 0.0, 1.0, 0.0, 1.0, 0.1, 0.0, 0.1], MAT_SIDEWALK, 0.0);
                        wb.quad(c0, b0, b1, c1, c_curb, uv4(c0, b0, b1, c1), MAT_SIDEWALK, 0.0);
                    } else {
                        wb.quad(a1, a0, b0, b1, c_curb, [0.0, 0.0, 1.0, 0.0, 1.0, 0.1, 0.0, 0.1], MAT_SIDEWALK, 0.0);
                        wb.quad(b0, c0, c1, b1, c_curb, uv4(b0, c0, c1, b1), MAT_SIDEWALK, 0.0);
                    }
                    edge = hw + SIDEWALK_W;
                }
                let e0 = at(i, sg * edge, if walk { lift + h0 } else { lift });
                let e1 = at(i + 1, sg * edge, if walk { lift + h1 } else { lift });
                if r.br != 0 {
                    let d0 = [e0[0], e0[1] - 1.15, e0[2]];
                    let d1 = [e1[0], e1[1] - 1.15, e1[2]];
                    if on || r.k >= 3 {
                        wb.quad(d0, d1, e1, e0, c_conc, [0.0; 8], MAT_WALL, 0.0);
                        let ry = if r.k <= 1 { 0.95 } else { 1.05 };
                        wb.quad(e0, e1, [e1[0], e1[1] + ry, e1[2]], [e0[0], e0[1] + ry, e0[2]], c_conc_d, [0.0; 8], MAT_WALL, 0.0);
                    }
                } else {
                    let t0 = d.sample_height(e0[0], e0[2]);
                    let t1 = d.sample_height(e1[0], e1[2]);
                    if r.k >= 4 && e0[1] - t0 < 0.5 && e1[1] - t1 < 0.5 {
                        continue;
                    }
                    let y0 = (e0[1] - 0.35).min(t0 - 0.3);
                    let y1 = (e1[1] - 0.35).min(t1 - 0.3);
                    let col = if e0[1] - t0 > 0.9 || e1[1] - t1 > 0.9 { c_stone } else { c_conc_d };
                    wb.quad([e0[0], y0, e0[2]], [e1[0], y1, e1[2]], e1, e0, col, [0.0; 8], MAT_WALL, 0.0);
                }
            }
            if r.br != 0 {
                let l0 = at(i, hw, -1.15);
                let q0 = at(i, -hw, -1.15);
                let l1 = at(i + 1, hw, -1.15);
                let q1 = at(i + 1, -hw, -1.15);
                wb.quad(l1, q1, q0, l0, c_conc_d, [0.0; 8], MAT_WALL, 0.0);
            }

            // Lane markings
            let mut strip = |t0: f32, t1: f32, o0: f32, o1: f32, dy: f32, col: [f32; 3]| {
                let l0 = at(i, o0, lift + dy);
                let r0 = at(i, o1, lift + dy);
                let l1 = at(i + 1, o0, lift + dy);
                let r1 = at(i + 1, o1, lift + dy);
                wb.quad(mix3(l0, l1, t0), mix3(r0, r1, t0), mix3(r0, r1, t1), mix3(l0, l1, t1), col, [0.0; 8], MAT_LINE, 0.0);
            };
            if r.k <= 2 && r.w >= 5.6 && (fl & 4) != 0 && seg_l > 0.5 {
                if r.ow != 0 {
                    for q in 1..lanes_tot {
                        let o = -hw + (r.w * q as f32) / lanes_tot as f32;
                        strip(0.2, 0.2 + (4.0 / seg_l).min(0.55), o + 0.07, o - 0.07, 0.035, c_white);
                    }
                } else if r.w >= 12.0 {
                    for o in [0.14_f32, -0.14] {
                        strip(0.0, 1.0, o + 0.06, o - 0.06, 0.035, c_yellow);
                    }
                    let per = (lanes_tot / 2).max(1);
                    for q in 1..per {
                        for s2 in [1.0_f32, -1.0] {
                            let o = (s2 * hw * q as f32) / per as f32;
                            strip(0.2, 0.2 + (4.0 / seg_l).min(0.55), o + 0.07, o - 0.07, 0.035, c_white);
                        }
                    }
                } else {
                    strip(0.15, 0.15 + (4.5 / seg_l).min(0.6), 0.07, -0.07, 0.035, c_white);
                }
                if r.k <= 1 {
                    for s2 in [1.0_f32, -1.0] {
                        let o = s2 * (hw - 0.35);
                        strip(0.0, 1.0, o + 0.07, o - 0.07, 0.035, c_white);
                    }
                }
            }

            // Bridge piers
            if r.br != 0 && run > 26.0 {
                run = 0.0;
                let [x, y, z] = pts[i];
                let g = d.sample_height(x, z);
                if y - g.max(0.0) > 3.4 && !(y > 45.0 && g < 0.0) {
                    let tl = left[i][0].hypot(left[i][1]).max(1e-4);
                    let (ux, uz) = (left[i][0] / tl, left[i][1] / tl);
                    let yt = y - 1.1;
                    wb.box_oriented(x, z, ux, uz, hw * 0.92, 0.75, yt - 1.2, yt, c_conc, c_conc, MAT_WALL);
                    if r.w > 9.0 {
                        for o in [-hw * 0.55, hw * 0.55] {
                            wb.box_oriented(x + ux * o, z + uz * o, ux, uz, 0.8, 0.8, g.min(-2.0) - 1.0, yt - 1.2, c_conc, c_conc, MAT_WALL);
                        }
                    } else {
                        wb.box_oriented(x, z, ux, uz, 0.9, 0.8, g.min(-2.0) - 1.0, yt - 1.2, c_conc, c_conc, MAT_WALL);
                    }
                }
            }

            // Record drivable road segments for live AI traffic simulation
            if r.k <= 2 && r.w >= 4.0 && seg_l >= 1.2 {
                let mut rflags = (r.k as u32) & 0x0f;
                if r.ow != 0 {
                    rflags |= 0x10;
                }
                if r.br != 0 {
                    rflags |= 0x20;
                }
                road_segs.push(RoadSeg {
                    a: [pts[i][0], pts[i][1] + lift, pts[i][2]],
                    b: [pts[i + 1][0], pts[i + 1][1] + lift, pts[i + 1][2]],
                    left_a: left[i],
                    left_b: left[i + 1],
                    grad_a: gr[i],
                    grad_b: gr[i + 1],
                    width: r.w,
                    len: seg_l,
                    flags: rflags,
                    _pad: 0,
                });
            }

            // Spawn sparse parked cars ONLY at the curb of neighborhood streets (never on bridges or highways — those have live traffic!)
            if r.k == 2 && r.br == 0 && r.w >= 5.2 && seg_l >= 4.0 && car_run >= 55.0 && cars.len() < 14 {
                car_run = 0.0;
                let rnd = s_rand(pts[i][0] * 0.37, pts[i][2] * 0.53);
                if rnd > 0.52 {
                    let t = 0.35 + 0.3 * s_rand(pts[i][2], pts[i][0]);
                    let dir = if r.ow == 0 && rnd > 0.76 { -1.0_f32 } else { 1.0_f32 };
                    let curb_off = -dir * (hw - 1.1).max(1.2);
                    let p0 = at(i, curb_off, lift);
                    let p1 = at(i + 1, curb_off, lift);
                    let pos = mix3(p0, p1, t);
                    let dx = (pts[i + 1][0] - pts[i][0]) * dir;
                    let dy = (pts[i + 1][1] - pts[i][1]) * dir;
                    let dz = (pts[i + 1][2] - pts[i][2]) * dir;
                    let heading = dx.atan2(dz);
                    let pitch = dy.atan2(dx.hypot(dz).max(1e-4)).clamp(-0.3, 0.3);
                    let ci = (s_rand(pos[0], pos[2]) * CAR_COLORS.len() as f32) as usize % CAR_COLORS.len();
                    let kind = (s_rand(pos[2] + 3.0, pos[0]) * 10.0) as u32 % 10;
                    cars.push(CarSpawn {
                        pos,
                        heading,
                        color: srgb_hex(CAR_COLORS[ci]),
                        kind,
                        pitch,
                    });
                }
            }
        }
    }

    // Junctions
    for j in d.junctions.chunks_exact(7) {
        let x = d.ox + j[0] as f32 / 10.0;
        let y = j[1] as f32 / 10.0;
        let z = d.oz + j[2] as f32 / 10.0;
        let rad = j[3] as f32 / 10.0;
        let k = (j[4] as usize).min(5);
        let gx = j[5] as f32 / 1000.0;
        let gz = j[6] as f32 / 1000.0;
        let cobble = k >= 3;
        let mat = if cobble { MAT_COBBLE } else { MAT_ASPHALT };
        let uv_s = if cobble { 5.0 } else { 7.0 };
        let col = srgb_hex(ROAD_TINT[k]);
        let dy = if cobble { 0.045 } else { 0.075 };
        let c0 = wb.push([x, y + dy, z], [0.0, 1.0, 0.0], [x / uv_s, z / uv_s], col, mat, 0.0);
        for a in 0..=10 {
            let t = (a as f32 / 10.0) * std::f32::consts::TAU;
            let ex = t.cos() * rad;
            let ez = t.sin() * rad;
            wb.push([x + ex, y + dy + gx * ex + gz * ez, z + ez], [0.0, 1.0, 0.0], [(x + ex) / uv_s, (z + ez) / uv_s], col, mat, 0.0);
            if a > 0 {
                wb.indices.extend_from_slice(&[c0, c0 + a as u32 + 1, c0 + a as u32]);
            }
        }
    }

    // ---- 3. Rails & Trams ----
    for rl in &d.rails {
        let n = rl.p.len() / 3;
        if n < 2 { continue; }
        let hw = if rl.k == 7 { 1.25 } else { 2.0 };
        let dy = if rl.k == 7 { 0.11 } else { 0.24 };
        let mut pts = Vec::with_capacity(n);
        for i in 0..n {
            pts.push([d.ox + rl.p[i * 3] as f32 / 10.0, rl.p[i * 3 + 1] as f32 / 10.0 + dy, d.oz + rl.p[i * 3 + 2] as f32 / 10.0]);
        }
        let base = wb.verts.len() as u32;
        for i in 0..n {
            let a = pts[i.saturating_sub(1)];
            let c = pts[(i + 1).min(n - 1)];
            let dx = c[0] - a[0];
            let dz = c[2] - a[2];
            let l = dx.hypot(dz).max(1e-4);
            let (dx, dz) = (dx / l, dz / l);
            let col = srgb_hex(0x6d6a64);
            wb.push([pts[i][0] + dz * hw, pts[i][1], pts[i][2] - dx * hw], [0.0, 1.0, 0.0], [0.0, i as f32], col, MAT_RAIL, 0.0);
            wb.push([pts[i][0] - dz * hw, pts[i][1], pts[i][2] + dx * hw], [0.0, 1.0, 0.0], [1.0, i as f32], col, MAT_RAIL, 0.0);
            if i > 0 {
                let k = base + ((i - 1) * 2) as u32;
                wb.indices.extend_from_slice(&[k, k + 1, k + 3, k, k + 3, k + 2]);
            }
        }
    }

    // ---- 4. Coastlines, Piers & Historic City Walls ----
    for cl in &d.coastlines {
        let n = cl.len() / 2;
        if n < 2 { continue; }
        let mut pts = Vec::with_capacity(n);
        for i in 0..n {
            pts.push([d.ox + cl[i * 2] as f32 / 10.0, d.oz + cl[i * 2 + 1] as f32 / 10.0]);
        }
        for i in 1..n {
            let a = pts[i - 1];
            let b = pts[i];
            let dx = b[0] - a[0];
            let dz = b[1] - a[1];
            let l = dx.hypot(dz).max(1e-4);
            let (nx, nz) = (dz / l, -dx / l);
            let c_land = d.sample_class(a[0] + nx * 16.0, a[1] + nz * 16.0);
            if matches!(c_land, 2 | 5 | 7) { continue; }
            wb.quad([a[0], -2.5, a[1]], [b[0], -2.5, b[1]], [b[0], 1.32, b[1]], [a[0], 1.32, a[1]], c_stone, [0.0; 8], MAT_WALL, 0.0);
            let w = 6.0;
            wb.quad(
                [a[0], 1.32, a[1]],
                [b[0], 1.32, b[1]],
                [b[0] + nx * w, 1.34, b[1] + nz * w],
                [a[0] + nx * w, 1.34, a[1] + nz * w],
                c_curb,
                [a[0] / 3.0, a[1] / 3.0, b[0] / 3.0, b[1] / 3.0, (b[0] + nx * w) / 3.0, (b[1] + nz * w) / 3.0, (a[0] + nx * w) / 3.0, (a[1] + nz * w) / 3.0],
                MAT_SIDEWALK,
                0.0,
            );
        }
    }
    for pr in &d.piers {
        let n = pr.p.len() / 2;
        if n < 2 { continue; }
        let mut pts = Vec::with_capacity(n);
        for i in 0..n {
            pts.push([d.ox + pr.p[i * 2] as f32 / 10.0, d.oz + pr.p[i * 2 + 1] as f32 / 10.0]);
        }
        for i in 1..n {
            let l = (pts[i][0] - pts[i - 1][0]).hypot(pts[i][1] - pts[i - 1][1]);
            if l < 0.5 { continue; }
            let ux = (pts[i][0] - pts[i - 1][0]) / l;
            let uz = (pts[i][1] - pts[i - 1][1]) / l;
            wb.box_oriented(
                (pts[i][0] + pts[i - 1][0]) * 0.5,
                (pts[i][1] + pts[i - 1][1]) * 0.5,
                ux,
                uz,
                l * 0.5,
                (pr.w.max(2.0)) * 0.5,
                -2.0,
                1.36,
                c_conc,
                c_curb,
                MAT_WALL,
            );
        }
    }
    for w in &d.walls {
        let ax = d.ox + w[0] as f32 / 10.0;
        let az = d.oz + w[1] as f32 / 10.0;
        let bx = d.ox + w[2] as f32 / 10.0;
        let bz = d.oz + w[3] as f32 / 10.0;
        let l = (bx - ax).hypot(bz - az);
        if l < 1.0 { continue; }
        let (ux, uz) = ((bx - ax) / l, (bz - az) / l);
        let g = d.sample_height((ax + bx) * 0.5, (az + bz) * 0.5);
        let hh = 8.0;
        wb.box_oriented((ax + bx) * 0.5, (az + bz) * 0.5, ux, uz, l * 0.5, 1.3, g - 2.0, g + hh, c_stone, c_stone, MAT_WALL);
        collision::edges_from_box((ax + bx) * 0.5, (az + bz) * 0.5, ux, uz, l * 0.5, 1.3, g - 2.0, g + hh, &mut collision_edges);
    }

    // ---- 5. Buildings (9 Istanbul Architectural Styles + 3D Balconies + Roofs + Parapets) ----
    let mut b_max_y = 20.0_f32;
    let c_balc_slab = srgb_hex(0xb9b3a8);
    let c_balc_rail = srgb_hex(0x3a3d40);
    let c_balc_glass = srgb_hex(0x6d7b84);
    let mut balc_count = 0usize;
    let [galata_x, galata_z] = yt_data::to_xz(41.0256, 28.9742);
    let [kiz_x, kiz_z] = yt_data::to_xz(41.0211, 29.0041);
    for b in &d.buildings {
        let n = b.p.len() / 2;
        if n < 3 { continue; }
        let mut p = Vec::with_capacity(b.p.len());
        for i in 0..n {
            p.push(d.ox + b.p[i * 2] as f32 / 10.0);
            p.push(d.oz + b.p[i * 2 + 1] as f32 / 10.0);
        }
        let (mut mx, mut mz, mut ar) = (0.0_f32, 0.0_f32, 0.0_f32);
        let mut j = n - 1;
        for i in 0..n {
            mx += p[i * 2];
            mz += p[i * 2 + 1];
            ar += p[j * 2] * p[i * 2 + 1] - p[i * 2] * p[j * 2 + 1];
            j = i;
        }
        mx /= n as f32;
        mz /= n as f32;
        // Clear OSM placeholder boxes under our hand-built landmarks
        if (mx - galata_x).hypot(mz - galata_z) < 18.0 || (mx - kiz_x).hypot(mz - kiz_z) < 35.0 {
            continue;
        }
        if ar < 0.0 {
            let mut q = vec![0.0_f32; p.len()];
            for i in 0..n {
                q[i * 2] = p[(n - 1 - i) * 2];
                q[i * 2 + 1] = p[(n - 1 - i) * 2 + 1];
            }
            p = q;
        }
        ar = ar.abs() * 0.5;
        let y = b.y as f32 / 10.0;
        let h = b.h as f32 / 10.0;
        let top = y + h;
        b_max_y = b_max_y.max(top + 4.0);
        // Real footprint for collision (foundation skirt reaches y - 5 on slopes).
        collision::edges_from_ring(&p, y - 5.0, top, false, &mut collision_edges);

        let r = s_rand(p[0], p[1]);
        let r2 = s_rand(p[1], p[0] + 3.3);
        let r3 = s_rand(mx, mz);

        // 9 Istanbul styles distribution (matching src/world.js lines 666-676)
        let mut st = b.s as usize;
        if st == 0 {
            if h <= 14.5 && ar < 280.0 && r3 < 0.36 { st = 5; }
            else if h > 10.0 && r3 > 0.86 { st = 3; }
        } else if st == 1 {
            if h <= 8.5 && ar < 175.0 && r3 < 0.42 { st = 8; }
            else if h >= 15.0 && r3 > 0.72 { st = 7; }
            else if (9.0..=24.0).contains(&h) && (0.30..=0.62).contains(&r3) { st = 6; }
        } else if st == 2 && h < 28.0 && r3 < 0.58 {
            st = 7;
        }
        let pal = WALLS[st.min(8)];
        let wall_c = mul3(srgb_hex(pal[(r * pal.len() as f32) as usize % pal.len()]), 0.9 + 0.16 * r2);

        let gh = if h > 4.6 { if st == 5 || st == 8 { 3.2 } else { 3.5 } } else { h };
        let floor_h = match st { 5 => 2.95, 2 => 3.35, 7 => 3.2, _ => 3.1 };
        let floors = if h > 4.6 { ((h - gh) / floor_h).round().max(1.0) as u32 } else { 0 };
        let col_w = match st {
            0 | 5 => 2.6 + r2 * 0.65,
            2 | 7 => 3.2 + r2 * 1.15,
            3 | 4 => 3.3 + r2 * 1.1,
            _ => 2.9 + r2 * 0.95,
        };
        let col_off = (r2 * 8.0).floor();
        let seed = ((r * 251.0).floor() + 0.5) / 256.0;

        let balc_k = (seed * 4.0).floor() as i32;
        let fh_actual = if floors > 0 { (h - gh) / floors as f32 } else { 0.0 };
        let mut wall_ring = |ring: &[f32], outward: bool| {
            let m = ring.len() / 2;
            for i in 0..m {
                let j = (i + 1) % m;
                let (a, e) = if outward { (i, j) } else { (j, i) };
                let (ax, az) = (ring[a * 2], ring[a * 2 + 1]);
                let (bx, bz) = (ring[e * 2], ring[e * 2 + 1]);
                let len = (bx - ax).hypot(bz - az);
                if len < 0.15 { continue; }
                let cols = (len / col_w).round();
                let (u0, u1) = if cols < 1.0 {
                    (col_off, col_off + 0.012)
                } else {
                    let u0 = col_off + (i * 3) as f32;
                    (u0, u0 + cols)
                };
                let af = [seed, st as f32, if cols < 1.0 { col_w } else { len / cols }, (floors + 1) as f32];
                // Foundation skirt
                fb.quad([ax, y - 5.0, az], [ax, y, az], [bx, y, bz], [bx, y - 5.0, bz], wall_c, [u0, -1.6, u0, -0.0005, u1, -0.0005, u1, -1.6], af);
                // Ground floor
                fb.quad([ax, y, az], [ax, y + gh, az], [bx, y + gh, bz], [bx, y, bz], wall_c, [u0, 0.0005, u0, 0.9995, u1, 0.9995, u1, 0.0005], af);
                // Upper floors
                if floors > 0 {
                    fb.quad([ax, y + gh, az], [ax, top, az], [bx, top, bz], [bx, y + gh, bz], wall_c, [u0, 1.0005, u0, 1.0 + floors as f32 - 0.0005, u1, 1.0 + floors as f32 - 0.0005, u1, 1.0005], af);
                }
                // 3D Balconies on classic & 70s Istanbul apartments (matching shader balcony bays!)
                if outward && (st == 1 || st == 6) && floors >= 2 && cols >= 2.0 && len > 6.4 && balc_count < 1600 {
                    let dx = (bx - ax) / len;
                    let dz = (bz - az) / len;
                    let (nx, nz) = (dz, -dx); // outward normal
                    let bw_col = len / cols;
                    let bw_half = (bw_col * 0.44).min(1.65);
                    let bd = 1.05_f32;
                    let ci_max = cols as i32;
                    for ci in 0..ci_max {
                        if ((u0 as i32 + ci + balc_k).rem_euclid(4)) != 1 {
                            continue;
                        }
                        let t = (ci as f32 + 0.5) / cols;
                        let cx = ax + (bx - ax) * t + nx * (bd * 0.5);
                        let cz = az + (bz - az) * t + nz * (bd * 0.5);
                        for fl in 0..floors.min(8) {
                            let by = y + gh + fl as f32 * fh_actual;
                            // Slab
                            wb.box_oriented(cx, cz, dx, dz, bw_half, bd * 0.5, by - 0.14, by + 0.02, c_balc_slab, c_balc_slab, MAT_WALL);
                            // Front parapet / tinted glass balustrade
                            let fx = cx + nx * (bd * 0.46);
                            let fz = cz + nz * (bd * 0.46);
                            wb.box_oriented(fx, fz, dx, dz, bw_half, 0.04, by + 0.02, by + 0.92, c_balc_glass, c_balc_rail, MAT_METAL);
                            balc_count += 1;
                        }
                    }
                }
            }
        };
        wall_ring(&p, true);

        let mut holes: Vec<Vec<f32>> = Vec::new();
        for hr in &b.i {
            let m = hr.len() / 2;
            if m < 3 { continue; }
            let mut q = Vec::with_capacity(hr.len());
            for i in 0..m {
                q.push(d.ox + hr[i * 2] as f32 / 10.0);
                q.push(d.oz + hr[i * 2 + 1] as f32 / 10.0);
            }
            let mut a2 = 0.0_f32;
            let mut j = m - 1;
            for i in 0..m {
                a2 += q[j * 2] * q[i * 2 + 1] - q[i * 2] * q[j * 2 + 1];
                j = i;
            }
            if a2 < 0.0 {
                let mut t = vec![0.0_f32; q.len()];
                for i in 0..m {
                    t[i * 2] = q[(m - 1 - i) * 2];
                    t[i * 2 + 1] = q[(m - 1 - i) * 2 + 1];
                }
                q = t;
            }
            wall_ring(&q, false);
            collision::edges_from_ring(&q, y - 5.0, top, true, &mut collision_edges);
            holes.push(q);
        }

        // Roofs
        let pitch_prob = match st {
            5 => 0.92,
            0 => 0.78,
            3 => 0.62,
            8 => 0.58,
            1 => if h < 16.0 { 0.55 } else { 0.35 },
            6 => 0.30,
            7 => 0.15,
            4 => 0.18,
            _ => 0.0,
        };
        let pitched = h < 30.0 && st != 2 && holes.is_empty() && r3 < pitch_prob;
        let roof_c = mul3(srgb_hex(TILES_RED[(r * TILES_RED.len() as f32) as usize % TILES_RED.len()]), 0.88 + 0.22 * r3);
        if !(pitched && hip_roof(&mut wb, &p, n, ar, top, roof_c)) {
            let flat_c = srgb_hex(FLAT_ROOF[(r2 * FLAT_ROOF.len() as f32) as usize % FLAT_ROOF.len()]);
            let mut coords: Vec<f64> = Vec::with_capacity(p.len() + holes.iter().map(|q| q.len()).sum::<usize>());
            for &v in &p { coords.push(v as f64); }
            let mut hole_idx = Vec::with_capacity(holes.len());
            for hq in &holes {
                hole_idx.push(coords.len() / 2);
                for &v in hq { coords.push(v as f64); }
            }
            if let Ok(tris) = earcutr::earcut(&coords, &hole_idx, 2) {
                let i0 = wb.verts.len() as u32;
                let nv = coords.len() / 2;
                for vi in 0..nv {
                    let vx = coords[vi * 2] as f32;
                    let vz = coords[vi * 2 + 1] as f32;
                    wb.push([vx, top, vz], [0.0, 1.0, 0.0], [vx / 6.0, vz / 6.0], flat_c, MAT_ROOF_FLAT, 0.0);
                }
                for tri in tris.chunks_exact(3) {
                    let (a, b, c) = (tri[0], tri[1], tri[2]);
                    let pa = Vec2::new(coords[a * 2] as f32, coords[a * 2 + 1] as f32);
                    let pb = Vec2::new(coords[b * 2] as f32, coords[b * 2 + 1] as f32);
                    let pc = Vec2::new(coords[c * 2] as f32, coords[c * 2 + 1] as f32);
                    let cross = (pb.y - pa.y) * (pc.x - pa.x) - (pb.x - pa.x) * (pc.y - pa.y);
                    if cross > 0.0 {
                        wb.indices.extend_from_slice(&[i0 + a as u32, i0 + b as u32, i0 + c as u32]);
                    } else {
                        wb.indices.extend_from_slice(&[i0 + a as u32, i0 + c as u32, i0 + b as u32]);
                    }
                }
            }
            // 3D Roof parapet wall around flat roofs + rooftop elevator cabin / water tank / chimneys
            if h > 5.0 {
                let par_h = if st == 2 { 1.1 } else { 0.65 };
                let par_c = mul3(wall_c, 0.88);
                for i in 0..n {
                    let j = (i + 1) % n;
                    let (ax, az) = (p[i * 2], p[i * 2 + 1]);
                    let (bx, bz) = (p[j * 2], p[j * 2 + 1]);
                    let l = (bx - ax).hypot(bz - az);
                    if l < 0.4 { continue; }
                    wb.box_oriented((ax + bx) * 0.5, (az + bz) * 0.5, (bx - ax) / l, (bz - az) / l, l * 0.5, 0.16, top, top + par_h, par_c, c_curb, MAT_ROOF_FLAT);
                }
            }
            if ar > 90.0 && h > 8.0 && r3 > 0.35 && in_poly(mx, mz, &p) {
                let l0 = (p[2] - p[0]).hypot(p[3] - p[1]).max(1e-4);
                let (ux, uz) = ((p[2] - p[0]) / l0, (p[3] - p[1]) / l0);
                wb.box_oriented(mx, mz, ux, uz, 1.6, 1.3, top, top + 2.3, wall_c, flat_c, MAT_ROOF_FLAT);
                if r2 > 0.42 {
                    wb.box_oriented(mx + ux * 3.0 * (r - 0.5), mz + uz * 3.0 * (r - 0.5) + 1.8, ux, uz, 0.55, 0.55, top, top + 1.4, c_curb, c_conc_d, MAT_ROOF_FLAT);
                }
                if r > 0.55 {
                    wb.box_oriented(mx - ux * 2.2, mz - uz * 2.2, ux, uz, 0.45, 0.32, top, top + 1.2, srgb_hex(0xd4d7dc), srgb_hex(0x9ca3ad), MAT_METAL);
                }
            }
        }
    }

    // ---- 6. Ottoman Mosques & Minarets ----
    mosques::build_mosques(&mut wb, &d.mosques, d.ox, d.oz);

    // ---- 7. Trees on parks / forests / green hills ----
    for gj in (2..GRID_N - 2).step_by(2) {
        for gi in (2..GRID_N - 2).step_by(2) {
            let k = gj * GRID_N + gi;
            let cls = d.classes[k];
            if !matches!(cls, 1 | 2 | 3 | 6) {
                continue;
            }
            let h = d.heights[k];
            if h < 1.2 { continue; }
            let x = d.ox + gi as f32 * GRID_CELL;
            let z = d.oz + gj as f32 * GRID_CELL;
            let r = s_rand(x * 0.23, z * 0.31);
            let thresh = if cls == 2 { 0.35 } else { 0.62 };
            if r > thresh {
                let jx = (s_rand(z, x) - 0.5) * GRID_CELL * 0.7;
                let jz = (s_rand(x + 7.0, z) - 0.5) * GRID_CELL * 0.7;
                let ty = d.sample_height(x + jx, z + jz);
                if ty > 1.0 {
                    add_tree(&mut wb, x + jx, ty, z + jz, 0.8 + 0.65 * s_rand(x, z + 11.0), (r * 100.0) as u32);
                }
            }
        }
    }

    // ---- 8. Uskudar - Salacak - Kiz Kulesi reference zone (street furniture, piers, trees) ----
    if uskudar::tile_in_zone(d.tx, d.tz) {
        uskudar::decorate_tile(d, &mut wb, &mut collision_edges);
    }

    BuiltTile {
        tx: d.tx,
        tz: d.tz,
        bounds_min: [d.ox - 10.0, -10.0, d.oz - 10.0],
        bounds_max: [d.ox + yt_data::TILE_SIZE + 10.0, b_max_y.max(120.0), d.oz + yt_data::TILE_SIZE + 10.0],
        heights: d.heights.clone(),
        world_verts: wb.verts,
        world_indices: wb.indices,
        facade_verts: fb.verts,
        facade_indices: fb.indices,
        cars,
        road_segs,
        collision_edges,
    }
}

pub fn build_far_terrain(far: &FarTerrainData) -> (Vec<WorldVertex>, Vec<u32>) {
    let pal = |cls: u8| -> u32 {
        match cls {
            0 => 0x97917f,
            1 => 0x6f8a54,
            2 => 0x50703c,
            3 => 0x647d50,
            4 => 0xb3ab9c,
            5 => 0xd0c39e,
            6 => 0x5c8f50,
            7 => 0x878a5a,
            8 => 0x35566e,
            9 => 0x27506b,
            _ => 0x97917f,
        }
    };
    let mut verts = Vec::with_capacity(far.w * far.h);
    for j in 0..far.h {
        for i in 0..far.w {
            let k = j * far.w + i;
            let y = far.heights[k];
            let x = far.x0 + i as f32 * 125.0;
            let z = far.z0 + j as f32 * 125.0;
            let hl = far.heights[j * far.w + i.saturating_sub(1)];
            let hr = far.heights[j * far.w + (i + 1).min(far.w - 1)];
            let hu = far.heights[j.saturating_sub(1) * far.w + i];
            let hd = far.heights[(j + 1).min(far.h - 1) * far.w + i];
            let n = Vec3::new(hl - hr, 250.0, hu - hd).normalize_or(Vec3::Y).to_array();
            let rnd = ((i as f32 * 12.9 + j as f32 * 78.2).sin().abs()) % 1.0;
            let col = mul3(srgb_hex(pal(far.classes[k])), 0.86 + 0.2 * rnd);
            verts.push(WorldVertex {
                pos: [x, if y < 0.0 { -4.0 } else { y - 0.6 }, z],
                normal: n,
                uv: [x / 125.0, z / 125.0],
                color: col,
                mat_id: MAT_TERRAIN,
                extra: 0.0,
            });
        }
    }
    let mut indices = Vec::with_capacity((far.w - 1) * (far.h - 1) * 6);
    for j in 0..far.h - 1 {
        for i in 0..far.w - 1 {
            let a = j * far.w + i;
            let b = a + 1;
            let e = a + far.w;
            let f = e + 1;
            if far.heights[a] < 0.0 && far.heights[b] < 0.0 && far.heights[e] < 0.0 && far.heights[f] < 0.0 {
                continue;
            }
            indices.extend_from_slice(&[a as u32, e as u32, b as u32, b as u32, e as u32, f as u32]);
        }
    }
    (verts, indices)
}

pub fn build_far_sector_instances(boxes: &[FarBuildingBox]) -> Vec<FarBlockInstance> {
    const WALL: [[f32; 3]; 5] = [
        [0.86, 0.77, 0.65],
        [0.89, 0.85, 0.79],
        [0.62, 0.69, 0.75],
        [0.84, 0.76, 0.63],
        [0.76, 0.76, 0.74],
    ];
    const ROOF: [[f32; 3]; 5] = [
        [0.66, 0.36, 0.26],
        [0.60, 0.45, 0.38],
        [0.50, 0.53, 0.56],
        [0.58, 0.42, 0.34],
        [0.58, 0.58, 0.57],
    ];
    boxes
        .iter()
        .map(|b| {
            let st = (b.style as usize).min(4);
            let k = 0.8 + b.rand * 0.28;
            let w = WALL[st];
            let r = ROOF[st];
            FarBlockInstance {
                pos_rot: [b.x, b.y, b.z, b.angle],
                scale_seed: [b.sx, b.sy, b.sz, (b.x * 0.137 + b.z * 0.213).fract().abs()],
                wall_col: [srgb_to_lin((w[0] * k).min(1.0)), srgb_to_lin((w[1] * k).min(1.0)), srgb_to_lin((w[2] * k).min(1.0)), 1.0],
                roof_col: [srgb_to_lin((r[0] * k).min(1.0)), srgb_to_lin((r[1] * k).min(1.0)), srgb_to_lin((r[2] * k).min(1.0)), 1.0],
            }
        })
        .collect()
}
