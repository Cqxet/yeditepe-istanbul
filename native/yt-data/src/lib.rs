use anyhow::{Context, Result};
use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use serde::Deserialize;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

pub const ORIGIN_LAT: f64 = 41.0054;
pub const ORIGIN_LON: f64 = 28.9768;
pub const TILE_SIZE: f32 = 500.0;
pub const GRID_N: usize = 49;
pub const GRID_CELLS: usize = 48;
pub const GRID_CELL: f32 = TILE_SIZE / GRID_CELLS as f32;
pub const FAR_SECTOR_SIZE: f32 = 2000.0;

pub fn to_xz(lat: f64, lon: f64) -> [f32; 2] {
    let mx = 111320.0 * (ORIGIN_LAT.to_radians()).cos();
    let mz = 110574.0;
    [((lon - ORIGIN_LON) * mx) as f32, -((lat - ORIGIN_LAT) * mz) as f32]
}

#[derive(Clone, Debug)]
pub enum ShotPoseSpec {
    FromTo { from: [f64; 3], to: [f64; 3] },
    Xyz { x: f32, y: f32, z: f32, yaw: f32, pitch: f32 },
}

#[derive(Clone, Debug)]
pub struct ShotSpec {
    pub name: &'static str,
    pub tod: usize, // 0 sunset, 1 day, 2 mist, 3 golden, 4 rain, 5 night
    pub pose: ShotPoseSpec,
}

/// Exact same 8 standard visual test points as `src/dev/shots.js`.
pub fn standard_shots() -> Vec<ShotSpec> {
    vec![
        ShotSpec {
            name: "sultanahmet",
            tod: 1,
            pose: ShotPoseSpec::FromTo {
                from: [41.0040, 28.9822, 55.0],
                to: [41.0072, 28.9782, 20.0],
            },
        },
        ShotSpec {
            name: "galata-koprusu",
            tod: 1,
            pose: ShotPoseSpec::FromTo {
                from: [41.0180, 28.9721, 14.0],
                to: [41.0256, 28.9741, 30.0],
            },
        },
        ShotSpec {
            name: "kadikoy-sokak",
            tod: 1,
            pose: ShotPoseSpec::Xyz {
                x: 3904.1,
                y: 20.2,
                z: 1648.6,
                yaw: 0.9505,
                pitch: -0.18,
            },
        },
        ShotSpec {
            name: "kadikoy-gece",
            tod: 5,
            pose: ShotPoseSpec::Xyz {
                x: 3904.0,
                y: 140.0,
                z: 1648.0,
                yaw: 0.95,
                pitch: -0.12,
            },
        },
        ShotSpec {
            name: "15-temmuz",
            tod: 1,
            pose: ShotPoseSpec::FromTo {
                from: [41.0468, 29.0228, 14.0],
                to: [41.0450, 29.0345, 55.0],
            },
        },
        ShotSpec {
            name: "levent",
            tod: 1,
            pose: ShotPoseSpec::FromTo {
                from: [41.0745, 29.0040, 45.0],
                to: [41.0800, 29.0110, 70.0],
            },
        },
        ShotSpec {
            name: "bagcilar",
            tod: 1,
            pose: ShotPoseSpec::FromTo {
                from: [41.0360, 28.8530, 45.0],
                to: [41.0400, 28.8590, 0.0],
            },
        },
        ShotSpec {
            name: "beykoz",
            tod: 1,
            pose: ShotPoseSpec::FromTo {
                from: [41.1300, 29.0900, 70.0],
                to: [41.1420, 29.1100, 0.0],
            },
        },
        ShotSpec {
            name: "galata-araclar",
            tod: 0,
            pose: ShotPoseSpec::Xyz {
                x: -362.0,
                y: 12.2,
                z: -1465.0,
                yaw: 0.23,
                pitch: -0.09,
            },
        },
    ]
}

#[derive(Clone, Debug)]
pub struct AssetRoot {
    pub public_dir: PathBuf,
    pub cache_dir: PathBuf,
    pub shots_dir: PathBuf,
}

impl AssetRoot {
    pub fn from_root(root: PathBuf) -> Self {
        let root = root.canonicalize().unwrap_or(root);
        let cache_dir = if root.join("native").is_dir() {
            root.join("native/cache")
        } else {
            root.join("yt-cache")
        };
        Self {
            public_dir: root.join("public"),
            cache_dir,
            shots_dir: root.join(".shots"),
        }
    }

    pub fn standalone_install_root() -> PathBuf {
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                return dir.to_path_buf();
            }
        }
        std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."))
    }

    pub fn discover() -> Result<Self> {
        let mut candidates: Vec<PathBuf> = Vec::new();
        if let Ok(exe) = std::env::current_exe() {
            let mut cur = exe.parent();
            for _ in 0..5 {
                if let Some(dir) = cur {
                    candidates.push(dir.to_path_buf());
                    cur = dir.parent();
                } else {
                    break;
                }
            }
        }
        if let Ok(cwd) = std::env::current_dir() {
            let mut cur: Option<&Path> = Some(cwd.as_path());
            for _ in 0..4 {
                if let Some(dir) = cur {
                    candidates.push(dir.to_path_buf());
                    cur = dir.parent();
                } else {
                    break;
                }
            }
        }
        candidates.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.."));

        for c in candidates {
            if c.join("public/tiles/index.json").exists() {
                return Ok(Self::from_root(c));
            }
        }
        anyhow::bail!("Could not find public/tiles/index.json")
    }

    pub fn tiles_dir(&self) -> PathBuf {
        self.public_dir.join("tiles")
    }

    pub fn models_hq_dir(&self) -> PathBuf {
        self.public_dir.join("models/hq")
    }
}

#[derive(Deserialize)]
struct RawTileIndex {
    range: [i32; 4],
    tiles: Vec<String>,
}

#[derive(Clone, Debug)]
pub struct TileIndex {
    pub range: [i32; 4], // [tx0, tx1, tz0, tz1]
    pub available: HashSet<(i32, i32)>,
    pub far_sectors: HashSet<(i32, i32)>,
}

impl TileIndex {
    pub fn load(root: &AssetRoot) -> Result<Self> {
        let idx_path = root.tiles_dir().join("index.json");
        let text = fs::read_to_string(&idx_path)
            .with_context(|| format!("Reading {:?}", idx_path))?;
        let raw: RawTileIndex = serde_json::from_str(&text)?;
        let mut available = HashSet::with_capacity(raw.tiles.len());
        for k in raw.tiles {
            if let Some((a, b)) = k.split_once('_') {
                if let (Ok(tx), Ok(tz)) = (a.parse::<i32>(), b.parse::<i32>()) {
                    available.insert((tx, tz));
                }
            }
        }

        let farb_path = root.tiles_dir().join("farb/index.json");
        let mut far_sectors = HashSet::new();
        if farb_path.exists() {
            if let Ok(s) = fs::read_to_string(&farb_path) {
                if let Ok(keys) = serde_json::from_str::<Vec<String>>(&s) {
                    for k in keys {
                        if let Some((a, b)) = k.split_once('_') {
                            if let (Ok(sx), Ok(sz)) = (a.parse::<i32>(), b.parse::<i32>()) {
                                far_sectors.insert((sx, sz));
                            }
                        }
                    }
                }
            }
        }

        Ok(Self {
            range: raw.range,
            available,
            far_sectors,
        })
    }
}

#[derive(Deserialize, Debug)]
pub struct RawBuilding {
    pub s: u8,
    pub y: i32,
    pub h: i32,
    pub p: Vec<i32>,
    #[serde(default)]
    pub i: Vec<Vec<i32>>,
}

#[derive(Deserialize, Debug)]
pub struct RawRoad {
    pub w: f32,
    pub k: u8,
    pub p: Vec<i32>,
    #[serde(default)]
    pub f: String,
    #[serde(default)]
    pub br: u8,
    #[serde(default)]
    pub ow: u8,
    #[serde(default)]
    pub n: String,
    #[serde(default)]
    pub a: Option<[i32; 2]>,
    #[serde(default)]
    pub z: Option<[i32; 2]>,
    #[serde(default)]
    pub g: Vec<i32>,
}

#[derive(Deserialize, Debug)]
pub struct RawRail {
    #[serde(default)]
    pub w: f32,
    pub k: u8,
    pub p: Vec<i32>,
    #[serde(default)]
    pub br: u8,
}

#[derive(Deserialize, Debug)]
pub struct RawPier {
    #[serde(default)]
    pub c: u8,
    #[serde(default)]
    pub w: f32,
    pub p: Vec<i32>,
}

#[derive(Deserialize, Debug)]
struct RawTileJson {
    tx: i32,
    tz: i32,
    h: String,
    g: String,
    #[serde(default)]
    b: Vec<RawBuilding>,
    #[serde(default)]
    r: Vec<RawRoad>,
    #[serde(default)]
    j: Vec<i32>,
    #[serde(default)]
    rl: Vec<RawRail>,
    #[serde(default)]
    m: Vec<[i32; 8]>,
    #[serde(default)]
    cl: Vec<Vec<i32>>,
    #[serde(default)]
    pi: Vec<RawPier>,
    #[serde(default)]
    wl: Vec<[i32; 4]>,
}

#[derive(Debug)]
pub struct DecodedTile {
    pub tx: i32,
    pub tz: i32,
    pub ox: f32,
    pub oz: f32,
    pub heights: Vec<f32>,  // 49 * 49 = 2401
    pub classes: Vec<u8>,   // 49 * 49 = 2401
    pub buildings: Vec<RawBuilding>,
    pub roads: Vec<RawRoad>,
    pub junctions: Vec<i32>,
    pub rails: Vec<RawRail>,
    pub mosques: Vec<[i32; 8]>,
    pub coastlines: Vec<Vec<i32>>,
    pub piers: Vec<RawPier>,
    pub walls: Vec<[i32; 4]>,
}

impl DecodedTile {
    pub fn load(tiles_dir: &Path, tx: i32, tz: i32) -> Result<Self> {
        let path = tiles_dir.join(format!("{}_{}.json", tx, tz));
        let bytes = fs::read(&path).with_context(|| format!("Reading tile {:?}", path))?;
        let raw: RawTileJson = serde_json::from_slice(&bytes)?;

        // Decode base64 Int16 LE heights (/ 20.0)
        let h_bytes = B64.decode(raw.h.as_bytes()).context("Base64 height decode")?;
        let mut heights = Vec::with_capacity(GRID_N * GRID_N);
        for chunk in h_bytes.chunks_exact(2) {
            let v = i16::from_le_bytes([chunk[0], chunk[1]]);
            heights.push(v as f32 / 20.0);
        }
        if heights.len() < GRID_N * GRID_N {
            heights.resize(GRID_N * GRID_N, 0.0);
        }

        // Decode RLE land-cover classes `(\d+)([a-j])`
        let mut classes = Vec::with_capacity(GRID_N * GRID_N);
        let mut count: usize = 0;
        for b in raw.g.bytes() {
            if b.is_ascii_digit() {
                count = count * 10 + (b - b'0') as usize;
            } else if (b'a'..=b'j').contains(&b) {
                let cls = b - b'a';
                let n = count.max(1);
                for _ in 0..n {
                    classes.push(cls);
                }
                count = 0;
            }
        }
        if classes.len() < GRID_N * GRID_N {
            classes.resize(GRID_N * GRID_N, 0);
        }

        Ok(Self {
            tx: raw.tx,
            tz: raw.tz,
            ox: raw.tx as f32 * TILE_SIZE,
            oz: raw.tz as f32 * TILE_SIZE,
            heights,
            classes,
            buildings: raw.b,
            roads: raw.r,
            junctions: raw.j,
            rails: raw.rl,
            mosques: raw.m,
            coastlines: raw.cl,
            piers: raw.pi,
            walls: raw.wl,
        })
    }

    #[inline]
    pub fn sample_height(&self, x: f32, z: f32) -> f32 {
        let u = ((x - self.ox) / GRID_CELL).clamp(0.0, (GRID_CELLS as f32) - 0.001);
        let v = ((z - self.oz) / GRID_CELL).clamp(0.0, (GRID_CELLS as f32) - 0.001);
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

    #[inline]
    pub fn sample_class(&self, x: f32, z: f32) -> u8 {
        let i = (((x - self.ox) / GRID_CELL).round() as isize).clamp(0, (GRID_N - 1) as isize) as usize;
        let j = (((z - self.oz) / GRID_CELL).round() as isize).clamp(0, (GRID_N - 1) as isize) as usize;
        self.classes[j * GRID_N + i]
    }
}

#[derive(Debug)]
pub struct FarTerrainData {
    pub w: usize,
    pub h: usize,
    pub x0: f32,
    pub z0: f32,
    pub heights: Vec<f32>,
    pub classes: Vec<u8>,
}

impl FarTerrainData {
    pub fn load(tiles_dir: &Path) -> Result<Self> {
        let path = tiles_dir.join("far.bin");
        let buf = fs::read(&path).with_context(|| format!("Reading {:?}", path))?;
        anyhow::ensure!(buf.len() >= 8, "far.bin too small");
        let w = u16::from_le_bytes([buf[0], buf[1]]) as usize;
        let h = u16::from_le_bytes([buf[2], buf[3]]) as usize;
        let x0 = i16::from_le_bytes([buf[4], buf[5]]) as f32 * 10.0;
        let z0 = i16::from_le_bytes([buf[6], buf[7]]) as f32 * 10.0;
        let count = w * h;
        let mut heights = Vec::with_capacity(count);
        for k in 0..count {
            let o = 8 + k * 2;
            let v = i16::from_le_bytes([buf[o], buf[o + 1]]);
            heights.push(v as f32 / 10.0);
        }
        let cls_off = 8 + count * 2;
        let classes = buf[cls_off..cls_off + count].to_vec();
        Ok(Self {
            w,
            h,
            x0,
            z0,
            heights,
            classes,
        })
    }
}

#[derive(Clone, Copy, Debug)]
pub struct FarBuildingBox {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub sx: f32,
    pub sy: f32,
    pub sz: f32,
    pub angle: f32,
    pub style: u8,
    pub rand: f32,
}

pub fn load_far_sector(tiles_dir: &Path, sx: i32, sz: i32) -> Result<Vec<FarBuildingBox>> {
    let path = tiles_dir.join(format!("farb/{}_{}.bin", sx, sz));
    let buf = fs::read(&path).with_context(|| format!("Reading {:?}", path))?;
    let n = buf.len() / 16;
    let mut out = Vec::with_capacity(n);
    for i in 0..n {
        let o = i * 16;
        let x = sx as f32 * FAR_SECTOR_SIZE + i16::from_le_bytes([buf[o], buf[o + 1]]) as f32 / 10.0;
        let z = sz as f32 * FAR_SECTOR_SIZE + i16::from_le_bytes([buf[o + 2], buf[o + 3]]) as f32 / 10.0;
        let y = i16::from_le_bytes([buf[o + 4], buf[o + 5]]) as f32 / 10.0 - 2.0;
        let sy = u16::from_le_bytes([buf[o + 6], buf[o + 7]]) as f32 / 10.0 + 2.0;
        let bx = u16::from_le_bytes([buf[o + 8], buf[o + 9]]) as f32 / 10.0;
        let bz = u16::from_le_bytes([buf[o + 10], buf[o + 11]]) as f32 / 10.0;
        let angle = -i16::from_le_bytes([buf[o + 12], buf[o + 13]]) as f32 / 1000.0;
        let style = buf[o + 14];
        let rand = buf[o + 15] as f32 / 255.0;
        out.push(FarBuildingBox {
            x,
            y,
            z,
            sx: bx,
            sy,
            sz: bz,
            angle,
            style,
            rand,
        });
    }
    // Sort largest buildings first so quality throttling preserves the skyline
    out.sort_unstable_by(|a, b| {
        let sa = a.sy * (a.sx * a.sz).sqrt();
        let sb = b.sy * (b.sx * b.sz).sqrt();
        sb.total_cmp(&sa)
    });
    Ok(out)
}
