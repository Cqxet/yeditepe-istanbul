mod bootstrap;
mod player;
mod settings;
mod updater;

use anyhow::Result;
use glam::Vec3;
use player::{CAR_CATALOG, GARAGE_COLORS, PlayerMode, PlayerState};
use rayon::prelude::*;
use serde::Serialize;
use settings::AppSettings;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::sync::mpsc::{self, Receiver, Sender};
use std::time::Instant;
use updater::{APP_VERSION, GITHUB_REPO, ReleaseInfo, UpdateMsg, check_releases_async, download_and_install_async, is_newer_version};
use winit::application::ApplicationHandler;
use winit::dpi::PhysicalSize;
use winit::event::{DeviceEvent, ElementState, MouseButton, WindowEvent};
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop};
use winit::keyboard::{KeyCode, PhysicalKey};
use winit::window::{Fullscreen, Window, WindowId};
use yt_audio::{AudioEngine, AudioFrame};
use yt_data::{
    AssetRoot, DecodedTile, FAR_SECTOR_SIZE, FarTerrainData, ShotPoseSpec, ShotSpec, TILE_SIZE,
    TileIndex, load_far_sector, standard_shots, to_xz,
};
use yt_render::{Camera, FrameStats, Quality, Renderer, TOD_PRESETS};
use yt_world::collision::CollisionWorld;
use yt_world::transit::TransitSim;
use yt_world::{BuiltTile, CarSpawn, FarBlockInstance, TrafficSim, build_far_sector_instances, build_far_terrain, build_tile};

#[derive(Serialize)]
struct BenchEntry {
    name: String,
    tod: usize,
    quality: String,
    width: u32,
    height: u32,
    median_ms: f64,
    fps: f64,
    draw_calls: u32,
    triangles: u64,
    visible_tiles: u32,
    loaded_tiles: u32,
    car_instances: u32,
}

fn load_or_build_tile(root: &AssetRoot, tx: i32, tz: i32) -> Option<BuiltTile> {
    if let Some(cached) = BuiltTile::load_cache(&root.cache_dir, tx, tz) {
        return Some(cached);
    }
    let decoded = DecodedTile::load(&root.tiles_dir(), tx, tz).ok()?;
    let built = build_tile(&decoded);
    let _ = built.save_cache(&root.cache_dir);
    Some(built)
}

fn resolve_shot_pose(spec: &ShotSpec, heights: &HashMap<(i32, i32), Vec<f32>>) -> Camera {
    let sample_h = |x: f32, z: f32| -> f32 {
        let tx = (x / TILE_SIZE).floor() as i32;
        let tz = (z / TILE_SIZE).floor() as i32;
        if let Some(h) = heights.get(&(tx, tz)) {
            let ox = tx as f32 * TILE_SIZE;
            let oz = tz as f32 * TILE_SIZE;
            let u = ((x - ox) / yt_data::GRID_CELL).clamp(0.0, yt_data::GRID_CELLS as f32 - 0.001);
            let v = ((z - oz) / yt_data::GRID_CELL).clamp(0.0, yt_data::GRID_CELLS as f32 - 0.001);
            let i = (u as usize).min(yt_data::GRID_CELLS - 1);
            let j = (v as usize).min(yt_data::GRID_CELLS - 1);
            let fu = u - i as f32;
            let fv = v - j as f32;
            let k = j * yt_data::GRID_N + i;
            if fu + fv <= 1.0 {
                h[k] * (1.0 - fu - fv) + h[k + 1] * fu + h[k + yt_data::GRID_N] * fv
            } else {
                h[k + yt_data::GRID_N + 1] * (fu + fv - 1.0)
                    + h[k + 1] * (1.0 - fv)
                    + h[k + yt_data::GRID_N] * (1.0 - fu)
            }
        } else {
            0.0
        }
    };

    match spec.pose {
        ShotPoseSpec::Xyz { x, y, z, yaw, pitch } => Camera {
            pos: Vec3::new(x, y, z),
            yaw,
            pitch,
            fov_y_deg: 65.0,
            near: 0.4,
            far: 14000.0,
        },
        ShotPoseSpec::FromTo { from, to } => {
            let [fx, fz] = to_xz(from[0], from[1]);
            let [tx, tz] = to_xz(to[0], to[1]);
            let fy = sample_h(fx, fz) + from[2] as f32;
            let ty = sample_h(tx, tz) + to[2] as f32;
            let dx = tx - fx;
            let dz = tz - fz;
            Camera {
                pos: Vec3::new(fx, fy, fz),
                yaw: dx.atan2(dz),
                pitch: (ty - fy).atan2(dx.hypot(dz)),
                fov_y_deg: 65.0,
                near: 0.4,
                far: 14000.0,
            }
        }
    }
}

/// Headless automated 9-shot capture & GPU frame-time benchmark.
fn run_shot_all(tag: &str, quality: Quality, width: u32, height: u32) -> Result<()> {
    let root = AssetRoot::discover()?;
    let index = TileIndex::load(&root)?;
    let instance = wgpu::Instance::new(&wgpu::InstanceDescriptor::default());
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        compatible_surface: None,
        force_fallback_adapter: false,
    }))
    .ok_or_else(|| anyhow::anyhow!("No suitable GPU adapter found"))?;
    let info = adapter.get_info();
    println!("GPU: {} ({:?})", info.name, info.backend);

    let (device, queue) = pollster::block_on(adapter.request_device(
        &wgpu::DeviceDescriptor {
            label: Some("yt-headless-dev"),
            required_features: wgpu::Features::empty(),
            required_limits: wgpu::Limits::default(),
            memory_hints: wgpu::MemoryHints::Performance,
        },
        None,
    ))?;

    let mut renderer = Renderer::new(
        &device,
        &queue,
        wgpu::TextureFormat::Rgba8UnormSrgb,
        width,
        height,
        index.range,
        &root.models_hq_dir(),
        info.name.clone(),
    );
    renderer.set_quality(quality);

    if let Ok(far) = FarTerrainData::load(&root.tiles_dir()) {
        let (v, i) = build_far_terrain(&far);
        renderer.set_far_terrain(&device, &v, &i);
    }
    {
        let (lv, li) = yt_world::landmarks::build_global_landmarks();
        renderer.set_landmarks(&device, &lv, &li);
    }

    let shots = standard_shots();
    let out_dir = root.shots_dir.join(tag);
    std::fs::create_dir_all(&out_dir)?;

    let mut heights: HashMap<(i32, i32), Vec<f32>> = HashMap::new();
    let mut loaded_keys: HashSet<(i32, i32)> = HashSet::new();
    let mut traffic = TrafficSim::new(match quality {
        Quality::High => 180,
        Quality::Medium => 120,
        Quality::Low => 80,
    });
    let mut transit = TransitSim::load(&root.public_dir);
    for step in 0..40 {
        transit.update(0.25, 1000.0 + step as f32 * 0.25);
    }
    let mut bench = Vec::new();

    let bench_tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("bench-rt"),
        size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8UnormSrgb,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[],
    });
    let bench_view = bench_tex.create_view(&wgpu::TextureViewDescriptor::default());

    for s in &shots {
        let approx_cam = resolve_shot_pose(s, &heights);
        let ctx = (approx_cam.pos.x / TILE_SIZE).floor() as i32;
        let ctz = (approx_cam.pos.z / TILE_SIZE).floor() as i32;
        let rad = renderer.options.tile_radius;

        let keep: HashSet<(i32, i32)> = (-rad..=rad)
            .flat_map(|dx| (-rad..=rad).map(move |dz| (ctx + dx, ctz + dz)))
            .collect();
        for &k in &loaded_keys.clone() {
            if !keep.contains(&k) {
                renderer.remove_tile(k.0, k.1);
                traffic.remove_tile(k.0, k.1);
                loaded_keys.remove(&k);
                heights.remove(&k);
            }
        }

        let needed: Vec<(i32, i32)> = keep
            .iter()
            .copied()
            .filter(|k| index.available.contains(k) && !loaded_keys.contains(k))
            .collect();
        let built: Vec<BuiltTile> = needed
            .par_iter()
            .filter_map(|&(tx, tz)| load_or_build_tile(&root, tx, tz))
            .collect();
        for t in built {
            let key = (t.tx, t.tz);
            renderer.upload_tile(&device, &t);
            traffic.add_tile(t.tx, t.tz, &t.road_segs);
            heights.insert(key, t.heights);
            loaded_keys.insert(key);
        }

        let csx = (approx_cam.pos.x / FAR_SECTOR_SIZE).floor() as i32;
        let csz = (approx_cam.pos.z / FAR_SECTOR_SIZE).floor() as i32;
        let fr = if quality == Quality::High { 3 } else { 2 };
        renderer.prune_far_sectors(csx, csz, fr + 1);
        let need_sec: Vec<(i32, i32)> = (-fr..=fr)
            .flat_map(|a| (-fr..=fr).map(move |b| (csx + a, csz + b)))
            .filter(|k| index.far_sectors.contains(k) && !renderer.has_far_sector(k.0, k.1))
            .collect();
        let built_sec: Vec<((i32, i32), Vec<FarBlockInstance>)> = need_sec
            .par_iter()
            .filter_map(|&(sx, sz)| {
                let boxes = load_far_sector(&root.tiles_dir(), sx, sz).ok()?;
                Some(((sx, sz), build_far_sector_instances(&boxes)))
            })
            .collect();
        for ((sx, sz), inst) in built_sec {
            renderer.upload_far_sector(&device, sx, sz, &inst);
        }

        let cam = resolve_shot_pose(s, &heights);
        renderer.set_tod(&queue, s.tod);
        for _ in 0..45 {
            traffic.update(0.05, cam.pos, None);
        }

        for _ in 0..5 {
            traffic.update(0.016, cam.pos, None);
            transit.update(0.016, 1010.0);
            let mut enc = device.create_command_encoder(&Default::default());
            renderer.render_to_view(&device, &queue, &mut enc, &bench_view, &cam, 1000.0, traffic.spawns(), transit.instances());
            queue.submit(Some(enc.finish()));
            device.poll(wgpu::Maintain::Wait);
        }
        let mut times_ms = Vec::with_capacity(20);
        for _ in 0..20 {
            let t0 = Instant::now();
            traffic.update(0.016, cam.pos, None);
            transit.update(0.016, 1010.0);
            let mut enc = device.create_command_encoder(&Default::default());
            renderer.render_to_view(&device, &queue, &mut enc, &bench_view, &cam, 1000.0, traffic.spawns(), transit.instances());
            queue.submit(Some(enc.finish()));
            device.poll(wgpu::Maintain::Wait);
            times_ms.push(t0.elapsed().as_secs_f64() * 1000.0);
        }
        times_ms.sort_by(|a, b| a.total_cmp(b));
        let median_ms = times_ms[times_ms.len() / 2];
        let fps = 1000.0 / median_ms.max(0.01);

        let png_path = out_dir.join(format!("{}.png", s.name));
        let stats = renderer.capture_png(&device, &queue, &cam, 1000.0, traffic.spawns(), transit.instances(), &png_path)?;
        println!(
            "  {:16} | {:5.2} ms ({:5.1} FPS) | {:3} draws | {:6.2}M tris | {:2} tiles | {:3} cars",
            s.name,
            median_ms,
            fps,
            stats.draw_calls,
            stats.triangles as f64 / 1_000_000.0,
            stats.visible_tiles,
            stats.car_instances
        );
        bench.push(BenchEntry {
            name: s.name.to_string(),
            tod: s.tod,
            quality: quality.label().to_string(),
            width,
            height,
            median_ms,
            fps,
            draw_calls: stats.draw_calls,
            triangles: stats.triangles,
            visible_tiles: stats.visible_tiles,
            loaded_tiles: stats.loaded_tiles,
            car_instances: stats.car_instances,
        });
    }

    let bench_path = out_dir.join("bench.json");
    std::fs::write(&bench_path, serde_json::to_string_pretty(&bench)?)?;
    println!("Saved {} shots + benchmark to {:?}", bench.len(), out_dir);
    Ok(())
}

// ==================== INTERACTIVE DESKTOP APP WITH MAIN MENU, SETTINGS & AUTO-UPDATER ====================

#[derive(Clone, Copy, PartialEq, Eq)]
enum AppScreen {
    MainMenu,
    Playing,
    Paused,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum SettingsTab {
    Graphics,
    Controls,
    Versions,
}

struct GpuState {
    window: Arc<Window>,
    surface: wgpu::Surface<'static>,
    config: wgpu::SurfaceConfiguration,
    present_modes: Vec<wgpu::PresentMode>,
    device: wgpu::Device,
    queue: wgpu::Queue,
    renderer: Renderer,
    egui_ctx: egui::Context,
    egui_state: egui_winit::State,
    egui_renderer: egui_wgpu::Renderer,
}

enum StreamResult {
    Tile(BuiltTile),
    FarSector((i32, i32), Vec<FarBlockInstance>),
}

struct App {
    root: AssetRoot,
    index: TileIndex,
    settings: AppSettings,
    gpu: Option<GpuState>,

    screen: AppScreen,
    settings_open: bool,
    garage_open: bool,
    settings_tab: SettingsTab,
    should_exit: bool,

    camera: Camera,
    player: PlayerState,
    pending_road_snap: Option<(f32, f32)>,
    keys: HashSet<KeyCode>,
    drag_look: bool,
    last_frame: Instant,
    start_time: Instant,
    fps_smooth: f32,
    frame_ms_smooth: f32,
    last_stats: FrameStats,

    // Background streaming
    tx_res: Sender<StreamResult>,
    rx_res: Receiver<StreamResult>,
    inflight_tiles: HashSet<(i32, i32)>,
    loaded_tiles: HashSet<(i32, i32)>,
    heights: HashMap<(i32, i32), Vec<f32>>,
    inflight_secs: HashSet<(i32, i32)>,
    traffic: TrafficSim,
    collision: CollisionWorld,
    transit: TransitSim,
    audio: Option<AudioEngine>,
    render_cars: Vec<CarSpawn>,
    status_msg: String,

    // GitHub Auto-Updater state
    tx_upd: Sender<UpdateMsg>,
    rx_upd: Receiver<UpdateMsg>,
    releases: Vec<ReleaseInfo>,
    update_checking: bool,
    update_status: String,
    latest_newer: Option<ReleaseInfo>,
    downloading: bool,
    download_pct: f32,
}

impl App {
    fn new(root: AssetRoot, index: TileIndex) -> Self {
        let settings = AppSettings::load();
        let (tx_res, rx_res) = mpsc::channel();
        let (tx_upd, rx_upd) = mpsc::channel();
        let update_checking = settings.auto_update;
        let traffic_cap = match settings.quality_enum() {
            Quality::High => 180,
            Quality::Medium => 120,
            Quality::Low => 80,
        };
        let transit = TransitSim::load(&root.public_dir);
        let audio = AudioEngine::new();
        if let Some(ref a) = audio {
            a.set_master_volume(settings.master_volume);
            a.set_muted(settings.muted);
        }
        if settings.auto_update {
            check_releases_async(settings.effective_github_token(), tx_upd.clone());
        }

        Self {
            root,
            index,
            camera: Camera {
                pos: Vec3::new(-362.0, 22.0, -1465.0),
                yaw: 0.23,
                pitch: -0.09,
                fov_y_deg: settings.fov,
                near: 0.4,
                far: 14000.0,
            },
            settings,
            gpu: None,
            screen: AppScreen::MainMenu,
            settings_open: false,
            garage_open: false,
            settings_tab: SettingsTab::Graphics,
            should_exit: false,
            player: PlayerState::new(),
            pending_road_snap: None,
            keys: HashSet::new(),
            drag_look: false,
            last_frame: Instant::now(),
            start_time: Instant::now(),
            fps_smooth: 60.0,
            frame_ms_smooth: 16.0,
            last_stats: FrameStats::default(),
            tx_res,
            rx_res,
            inflight_tiles: HashSet::new(),
            loaded_tiles: HashSet::new(),
            heights: HashMap::new(),
            inflight_secs: HashSet::new(),
            traffic: TrafficSim::new(traffic_cap),
            collision: CollisionWorld::new(),
            transit,
            audio,
            render_cars: Vec::with_capacity(200),
            status_msg: "WASD: Sur/Yuru · F: Bin/In · H: Korna · C: Kamera · G: Garaj · V: Uc · Esc: Menu".into(),
            tx_upd,
            rx_upd,
            releases: Vec::new(),
            update_checking,
            update_status: if update_checking {
                "GitHub surumleri kontrol ediliyor...".into()
            } else {
                format!("Mevcut surum: v{}", APP_VERSION)
            },
            latest_newer: None,
            downloading: false,
            download_pct: 0.0,
        }
    }

    fn apply_egui_theme(ctx: &egui::Context) {
        let mut visuals = egui::Visuals::dark();
        visuals.window_fill = egui::Color32::from_rgba_unmultiplied(12, 15, 22, 232);
        visuals.panel_fill = egui::Color32::from_rgba_unmultiplied(12, 15, 22, 228);
        visuals.window_stroke = egui::Stroke::new(1.0_f32, egui::Color32::from_rgba_unmultiplied(240, 180, 76, 85));
        visuals.window_corner_radius = egui::CornerRadius::same(12);
        visuals.widgets.inactive.bg_fill = egui::Color32::from_rgba_unmultiplied(28, 34, 46, 220);
        visuals.widgets.hovered.bg_fill = egui::Color32::from_rgba_unmultiplied(44, 52, 68, 240);
        visuals.widgets.active.bg_fill = egui::Color32::from_rgb(228, 168, 62);
        visuals.selection.bg_fill = egui::Color32::from_rgba_unmultiplied(228, 168, 62, 175);
        visuals.selection.stroke = egui::Stroke::new(1.0_f32, egui::Color32::from_rgb(255, 222, 145));
        ctx.set_visuals(visuals);
    }

    fn sync_settings_to_gpu(&mut self) {
        self.camera.fov_y_deg = self.settings.fov;
        if let Some(ref a) = self.audio {
            a.set_master_volume(self.settings.master_volume);
            a.set_muted(self.settings.muted);
        }
        self.traffic.set_target_cars(match self.settings.quality_enum() {
            Quality::High => 180,
            Quality::Medium => 120,
            Quality::Low => 80,
        });
        let Some(gpu) = &mut self.gpu else { return; };
        gpu.renderer.quality = self.settings.quality_enum();
        gpu.renderer.options = self.settings.to_render_options();
        if gpu.renderer.tod_idx != self.settings.tod_idx % TOD_PRESETS.len() {
            gpu.renderer.set_tod(&gpu.queue, self.settings.tod_idx);
        }

        // VSync mode
        let target_pm = if self.settings.vsync {
            wgpu::PresentMode::Fifo
        } else if gpu.present_modes.contains(&wgpu::PresentMode::Mailbox) {
            wgpu::PresentMode::Mailbox
        } else if gpu.present_modes.contains(&wgpu::PresentMode::Immediate) {
            wgpu::PresentMode::Immediate
        } else {
            wgpu::PresentMode::Fifo
        };
        if gpu.config.present_mode != target_pm {
            gpu.config.present_mode = target_pm;
            gpu.surface.configure(&gpu.device, &gpu.config);
        }

        // Fullscreen toggle
        let want_fs = if self.settings.fullscreen {
            Some(Fullscreen::Borderless(None))
        } else {
            None
        };
        if gpu.window.fullscreen() != want_fs {
            gpu.window.set_fullscreen(want_fs);
        }

        self.settings.save();
    }

    fn poll_updater(&mut self) {
        while let Ok(msg) = self.rx_upd.try_recv() {
            match msg {
                UpdateMsg::Checked(Ok(list)) => {
                    self.update_checking = false;
                    self.latest_newer = list
                        .first()
                        .filter(|r| is_newer_version(&r.tag_name, APP_VERSION))
                        .cloned();
                    if let Some(ref newer) = self.latest_newer {
                        self.update_status = format!("Yeni surum mevcut: {}!", newer.tag_name);
                    } else if list.is_empty() {
                        self.update_status = format!("Guncel (v{}) — GitHub'da henuz release yok", APP_VERSION);
                    } else {
                        self.update_status = format!("Guncel (v{})", APP_VERSION);
                    }
                    self.releases = list;
                }
                UpdateMsg::Checked(Err(e)) => {
                    self.update_checking = false;
                    self.update_status = e;
                }
                UpdateMsg::DownloadProgress(pct, txt) => {
                    self.downloading = true;
                    self.download_pct = pct;
                    self.update_status = txt;
                }
                UpdateMsg::DownloadFinished(Ok(msg)) => {
                    self.downloading = false;
                    self.download_pct = 1.0;
                    self.update_status = msg;
                    self.should_exit = true;
                }
                UpdateMsg::DownloadFinished(Err(e)) => {
                    self.downloading = false;
                    self.update_status = e;
                }
            }
        }
    }

    fn pump_streaming(&mut self) {
        let Some(gpu) = &mut self.gpu else { return; };

        let mut uploaded = 0;
        while uploaded < 4 {
            match self.rx_res.try_recv() {
                Ok(StreamResult::Tile(t)) => {
                    let key = (t.tx, t.tz);
                    self.inflight_tiles.remove(&key);
                    gpu.renderer.upload_tile(&gpu.device, &t);
                    self.traffic.add_tile(t.tx, t.tz, &t.road_segs);
                    self.collision.add_tile(t.tx, t.tz, &t.collision_edges);
                    self.heights.insert(key, t.heights);
                    self.loaded_tiles.insert(key);
                    uploaded += 1;
                }
                Ok(StreamResult::FarSector((sx, sz), inst)) => {
                    self.inflight_secs.remove(&(sx, sz));
                    gpu.renderer.upload_far_sector(&gpu.device, sx, sz, &inst);
                }
                Err(_) => break,
            }
        }

        let ctx = (self.camera.pos.x / TILE_SIZE).floor() as i32;
        let ctz = (self.camera.pos.z / TILE_SIZE).floor() as i32;
        let rad = gpu.renderer.options.tile_radius;

        let to_drop: Vec<(i32, i32)> = self
            .loaded_tiles
            .iter()
            .copied()
            .filter(|&(tx, tz)| (tx - ctx).abs() > rad + 1 || (tz - ctz).abs() > rad + 1)
            .collect();
        for (tx, tz) in to_drop {
            gpu.renderer.remove_tile(tx, tz);
            self.traffic.remove_tile(tx, tz);
            self.collision.remove_tile(tx, tz);
            self.loaded_tiles.remove(&(tx, tz));
            self.heights.remove(&(tx, tz));
        }

        if self.inflight_tiles.len() < 8 {
            let mut want = Vec::new();
            for dx in -rad..=rad {
                for dz in -rad..=rad {
                    let k = (ctx + dx, ctz + dz);
                    if self.index.available.contains(&k)
                        && !self.loaded_tiles.contains(&k)
                        && !self.inflight_tiles.contains(&k)
                    {
                        want.push((dx * dx + dz * dz, k));
                    }
                }
            }
            want.sort_by_key(|a| a.0);
            for (_, (tx, tz)) in want.into_iter().take(8 - self.inflight_tiles.len()) {
                self.inflight_tiles.insert((tx, tz));
                let root = self.root.clone();
                let sender = self.tx_res.clone();
                rayon::spawn(move || {
                    if let Some(built) = load_or_build_tile(&root, tx, tz) {
                        let _ = sender.send(StreamResult::Tile(built));
                    }
                });
            }
        }

        let csx = (self.camera.pos.x / FAR_SECTOR_SIZE).floor() as i32;
        let csz = (self.camera.pos.z / FAR_SECTOR_SIZE).floor() as i32;
        let fr = if gpu.renderer.quality == Quality::High { 3 } else { 2 };
        gpu.renderer.prune_far_sectors(csx, csz, fr + 1);
        if self.inflight_secs.len() < 3 {
            for a in -fr..=fr {
                for b in -fr..=fr {
                    let k = (csx + a, csz + b);
                    if self.index.far_sectors.contains(&k)
                        && !gpu.renderer.has_far_sector(k.0, k.1)
                        && !self.inflight_secs.contains(&k)
                        && self.inflight_secs.len() < 3
                    {
                        self.inflight_secs.insert(k);
                        let dir = self.root.tiles_dir();
                        let sender = self.tx_res.clone();
                        rayon::spawn(move || {
                            if let Ok(boxes) = load_far_sector(&dir, k.0, k.1) {
                                let inst = build_far_sector_instances(&boxes);
                                let _ = sender.send(StreamResult::FarSector(k, inst));
                            }
                        });
                    }
                }
            }
        }
    }

    fn update_controls(&mut self, dt: f32, elapsed: f32) {
        if self.screen == AppScreen::MainMenu {
            // Live cinematic Istanbul backdrop gently gliding over Golden Horn / Eminonu / Galata Bridge
            let ang = elapsed * 0.055;
            let cx = -360.0 + ang.sin() * 95.0;
            let cz = -1480.0 + ang.cos() * 75.0;
            let cy = 22.0 + (elapsed * 0.12).sin() * 4.0;
            let target = Vec3::new(-295.0, 14.0, -1240.0);
            let d = target - Vec3::new(cx, cy, cz);
            self.camera.pos = Vec3::new(cx, cy, cz);
            self.camera.yaw = d.x.atan2(d.z);
            self.camera.pitch = d.y.atan2(d.x.hypot(d.z));
            return;
        }
        if self.screen != AppScreen::Playing {
            return;
        }
        if let Some((sx, sz)) = self.pending_road_snap {
            if self.player.place_on_nearest_road(sx, sz, &self.heights, &self.traffic) {
                self.pending_road_snap = None;
            } else {
                // Keep camera at teleport target while destination tiles stream in
                return;
            }
        }
        self.player.update(
            dt,
            &self.keys,
            self.settings.fly_speed,
            &self.heights,
            &self.traffic,
            &self.collision,
            &mut self.camera,
        );
    }

    fn render_frame(&mut self, event_loop: &ActiveEventLoop) {
        let now = Instant::now();
        let dt = (now - self.last_frame).as_secs_f32().clamp(0.0005, 0.1);
        self.last_frame = now;
        let elapsed = (now - self.start_time).as_secs_f32();

        let cur_ms = dt * 1000.0;
        self.frame_ms_smooth = self.frame_ms_smooth * 0.9 + cur_ms * 0.1;
        self.fps_smooth = 1000.0 / self.frame_ms_smooth.max(0.1);

        self.poll_updater();
        if self.should_exit {
            event_loop.exit();
            return;
        }

        self.update_controls(dt, elapsed);
        self.pump_streaming();
        if self.screen != AppScreen::Paused {
            let obs = if self.screen == AppScreen::Playing {
                self.player.obstacle_pos()
            } else {
                None
            };
            self.traffic.update(dt, self.camera.pos, obs);
            self.transit.update(dt, elapsed);
        }

        if let Some(ref audio) = self.audio {
            let ty = PlayerState::sample_terrain(self.camera.pos.x, self.camera.pos.z, &self.heights).unwrap_or(15.0);
            let near_water = (1.0 - (ty.max(0.0) / 14.0)).clamp(0.0, 1.0);
            let playing = self.screen == AppScreen::Playing && !self.settings_open && !self.garage_open;
            audio.update_state(AudioFrame {
                in_car: playing && self.player.mode == PlayerMode::Driving,
                speed_ms: self.player.car.speed.abs(),
                throttle: self.player.last_throttle,
                braking: self.player.last_braking,
                handbrake: self.player.last_handbrake,
                steer_abs: self.player.car.steer.abs(),
                walking_speed: if playing && self.player.mode == PlayerMode::Walking {
                    self.player.last_walk_speed
                } else {
                    0.0
                },
                near_water_01: near_water,
                paused: self.screen == AppScreen::Paused || self.settings_open,
            });
        }

        self.render_cars.clear();
        self.render_cars.extend_from_slice(self.traffic.spawns());
        if self.screen != AppScreen::MainMenu {
            if let Some(pc) = self.player.visible_car_spawn() {
                self.render_cars.push(pc);
            }
        }

        let Some(gpu) = &mut self.gpu else { return; };

        let output = match gpu.surface.get_current_texture() {
            Ok(o) => o,
            Err(wgpu::SurfaceError::Lost | wgpu::SurfaceError::Outdated) => {
                gpu.surface.configure(&gpu.device, &gpu.config);
                return;
            }
            Err(_) => return,
        };
        let view = output.texture.create_view(&wgpu::TextureViewDescriptor::default());
        let mut encoder = gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("frame-enc") });

        self.last_stats = gpu.renderer.render_to_view(
            &gpu.device,
            &gpu.queue,
            &mut encoder,
            &view,
            &self.camera,
            elapsed,
            &self.render_cars,
            self.transit.instances(),
        );

        // ---- UI Actions captured from egui ----
        let raw_input = gpu.egui_state.take_egui_input(&gpu.window);
        let mut jump_to: Option<usize> = None;
        let mut settings_dirty = false;
        let mut next_tod = false;
        let mut take_shot = false;
        let mut trigger_check = false;
        let mut trigger_install: Option<(String, Option<String>, String, u64)> = None;
        let mut start_play = false;
        let mut go_main_menu = false;
        let mut quit_app = false;
        let mut do_enter_exit = false;
        let mut do_next_cam = false;
        let mut do_toggle_freecam = false;
        let mut pick_garage: Option<(u32, usize)> = None;

        let fps = self.fps_smooth;
        let ms = self.frame_ms_smooth;
        let stats = self.last_stats;
        let adapter = gpu.renderer.adapter_name.clone();
        let shots = standard_shots();

        let screen = self.screen;
        let mut settings_open = self.settings_open;
        let mut garage_open = self.garage_open;
        let mut settings_tab = self.settings_tab;
        let mut s_edit = self.settings.clone();
        let status_msg = self.status_msg.clone();
        let p_mode = self.player.mode;
        let p_cam_lbl = self.player.drive_cam.label();
        let p_car_name = self.player.spec().name;
        let p_car_kind = self.player.car.kind;
        let p_color_idx = self.player.car.color_idx;
        let p_kmh = self.player.speed_kmh();
        let p_rpm = self.audio.as_ref().map(|a| a.engine_rpm()).unwrap_or(850.0);
        let p_gear = if self.player.car.speed < -0.4 {
            "R".to_string()
        } else if self.player.car.speed.abs() < 0.4 {
            "N".to_string()
        } else if let Some(ref a) = self.audio {
            format!("D{}", a.gear())
        } else {
            self.player.gear_label().to_string()
        };
        let p_prompt = self.player.nearby_car_prompt.clone();
        let releases = self.releases.clone();
        let update_checking = self.update_checking;
        let update_status = self.update_status.clone();
        let latest_newer = self.latest_newer.clone();
        let downloading = self.downloading;
        let download_pct = self.download_pct;

        let gold = egui::Color32::from_rgb(240, 180, 76);
        let muted = egui::Color32::from_rgb(165, 174, 190);

        let full_output = gpu.egui_ctx.run(raw_input, |ctx| {
            // ======================== 1. MAIN MENU (GIRIS EKRANI) ========================
            if screen == AppScreen::MainMenu {
                egui::Area::new(egui::Id::new("main_menu_card"))
                    .anchor(egui::Align2::LEFT_CENTER, [48.0, 0.0])
                    .show(ctx, |ui| {
                        egui::Frame::window(ui.style())
                            .inner_margin(egui::Margin::same(28))
                            .show(ui, |ui| {
                                ui.set_width(350.0);
                                ui.label(egui::RichText::new("YEDI TEPE").size(38.0).strong().color(gold));
                                ui.label(
                                    egui::RichText::new("ISTANBUL  ·  NATIVE RUST + WGPU")
                                        .size(13.0)
                                        .color(muted),
                                );
                                ui.add_space(6.0);
                                ui.horizontal(|ui| {
                                    ui.label(egui::RichText::new(format!("v{}", APP_VERSION)).strong().color(egui::Color32::WHITE));
                                    ui.label(egui::RichText::new("·").color(muted));
                                    ui.label(egui::RichText::new(&adapter).small().color(muted));
                                });
                                ui.add_space(10.0);

                                // Live Auto-Update status badge on Main Menu
                                egui::Frame::group(ui.style())
                                    .fill(egui::Color32::from_rgba_unmultiplied(24, 30, 42, 210))
                                    .inner_margin(egui::Margin::same(10))
                                    .show(ui, |ui| {
                                        ui.set_width(326.0);
                                        if let Some(ref rel) = latest_newer {
                                            ui.label(
                                                egui::RichText::new(format!("Yeni surum hazir: {}", rel.tag_name))
                                                    .strong()
                                                    .color(gold),
                                            );
                                            if let Some(ref url) = rel.exe_url {
                                                if ui
                                                    .add_enabled(!downloading, egui::Button::new("Simdi Indir & Guncelle"))
                                                    .clicked()
                                                {
                                                    trigger_install = Some((url.clone(), rel.exe_api_url.clone(), rel.tag_name.clone(), rel.exe_size));
                                                }
                                            }
                                        } else {
                                            ui.label(egui::RichText::new(&update_status).small().color(muted));
                                        }
                                        if downloading {
                                            ui.add(egui::ProgressBar::new(download_pct).show_percentage());
                                        }
                                    });

                                ui.add_space(20.0);

                                let play_btn = egui::Button::new(
                                    egui::RichText::new("  OYNA  ").size(20.0).strong().color(egui::Color32::from_rgb(18, 20, 26)),
                                )
                                .fill(gold)
                                .min_size(egui::vec2(346.0, 48.0));
                                if ui.add(play_btn).clicked() {
                                    start_play = true;
                                }

                                ui.add_space(10.0);
                                let cfg_btn = egui::Button::new(egui::RichText::new("AYARLAR").size(16.0).strong())
                                    .min_size(egui::vec2(346.0, 40.0));
                                if ui.add(cfg_btn).clicked() {
                                    settings_open = true;
                                    settings_tab = SettingsTab::Graphics;
                                }

                                ui.add_space(8.0);
                                let ver_btn = egui::Button::new(egui::RichText::new("SURUMLER & GUNCELLEME").size(15.0))
                                    .min_size(egui::vec2(346.0, 38.0));
                                if ui.add(ver_btn).clicked() {
                                    settings_open = true;
                                    settings_tab = SettingsTab::Versions;
                                }

                                ui.add_space(8.0);
                                let quit_btn = egui::Button::new(
                                    egui::RichText::new("CIKIS").size(14.0).color(egui::Color32::from_rgb(235, 130, 125)),
                                )
                                .min_size(egui::vec2(346.0, 34.0));
                                if ui.add(quit_btn).clicked() {
                                    quit_app = true;
                                }

                                ui.add_space(14.0);
                                ui.horizontal(|ui| {
                                    ui.small(format!("{:.0} FPS ({:.1} ms)", fps, ms));
                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                        ui.small(format!("Otomatik guncelleme: {}", if s_edit.auto_update { "Acik" } else { "Kapali" }));
                                    });
                                });
                            });
                    });
            }

            // ======================== 2. PAUSE MENU (ESC) ========================
            if screen == AppScreen::Paused && !settings_open {
                egui::Area::new(egui::Id::new("pause_menu"))
                    .anchor(egui::Align2::CENTER_CENTER, [0.0, 0.0])
                    .show(ctx, |ui| {
                        egui::Frame::window(ui.style())
                            .inner_margin(egui::Margin::same(24))
                            .show(ui, |ui| {
                                ui.set_width(290.0);
                                ui.vertical_centered(|ui| {
                                    ui.label(egui::RichText::new("DURAKLATILDI").size(24.0).strong().color(gold));
                                    ui.add_space(14.0);
                                    if ui
                                        .add(
                                            egui::Button::new(
                                                egui::RichText::new("DEVAM ET").size(16.0).strong().color(egui::Color32::from_rgb(18, 20, 26)),
                                            )
                                            .fill(gold)
                                            .min_size(egui::vec2(260.0, 40.0)),
                                        )
                                        .clicked()
                                    {
                                        start_play = true;
                                    }
                                    ui.add_space(8.0);
                                    if ui
                                        .add(egui::Button::new(egui::RichText::new("AYARLAR & SURUMLER").size(15.0)).min_size(egui::vec2(260.0, 36.0)))
                                        .clicked()
                                    {
                                        settings_open = true;
                                    }
                                    ui.add_space(8.0);
                                    if ui
                                        .add(egui::Button::new(egui::RichText::new("ANA MENU").size(15.0)).min_size(egui::vec2(260.0, 36.0)))
                                        .clicked()
                                    {
                                        go_main_menu = true;
                                    }
                                    ui.add_space(8.0);
                                    if ui
                                        .add(
                                            egui::Button::new(egui::RichText::new("CIKIS").size(14.0).color(egui::Color32::from_rgb(235, 130, 125)))
                                                .min_size(egui::vec2(260.0, 32.0)),
                                        )
                                        .clicked()
                                    {
                                        quit_app = true;
                                    }
                                });
                            });
                    });
            }

            // ======================== 3. SETTINGS & VERSIONS MODAL ========================
            if settings_open {
                egui::Window::new("Ayarlar & Surumler")
                    .anchor(egui::Align2::CENTER_CENTER, [120.0, 0.0])
                    .collapsible(false)
                    .resizable(false)
                    .fixed_size([520.0, 460.0])
                    .show(ctx, |ui| {
                        ui.horizontal(|ui| {
                            if ui.selectable_label(settings_tab == SettingsTab::Graphics, "Grafik").clicked() {
                                settings_tab = SettingsTab::Graphics;
                            }
                            if ui.selectable_label(settings_tab == SettingsTab::Controls, "Kontroller").clicked() {
                                settings_tab = SettingsTab::Controls;
                            }
                            if ui.selectable_label(settings_tab == SettingsTab::Versions, "Surumler & Guncelleme").clicked() {
                                settings_tab = SettingsTab::Versions;
                            }
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if ui.button("Kapat").clicked() {
                                    settings_open = false;
                                }
                            });
                        });
                        ui.separator();

                        egui::ScrollArea::vertical().show(ui, |ui| match settings_tab {
                            SettingsTab::Graphics => {
                                ui.label(egui::RichText::new("Kalite On Ayari").strong().color(gold));
                                ui.horizontal(|ui| {
                                    let cur_q = s_edit.quality_enum();
                                    for q in [Quality::High, Quality::Medium, Quality::Low] {
                                        if ui.selectable_label(cur_q == q, q.label()).clicked() {
                                            s_edit.apply_preset(q);
                                            settings_dirty = true;
                                        }
                                    }
                                });
                                ui.add_space(8.0);
                                ui.label(egui::RichText::new("Efektler (Canli Uygulanir)").strong().color(gold));
                                if ui.checkbox(&mut s_edit.shadows, "Gunes Golgeleri (2048x2048 12-Tap Poisson PCF)").changed() { settings_dirty = true; }
                                if ui.checkbox(&mut s_edit.ao, "GTAO + Ekran Uzayi Temas Golgeleri (Contact Shadows)").changed() { settings_dirty = true; }
                                if ui.checkbox(&mut s_edit.ssr, "Bogaz Suyu & Islak Asfalt SSR Yansimalari").changed() { settings_dirty = true; }
                                if ui.checkbox(&mut s_edit.bloom, "5-Mip Karis HDR Bloom (Gece & Gun Batimi Pariltisi)").changed() { settings_dirty = true; }
                                if ui.checkbox(&mut s_edit.fxaa, "Subpixel FXAA Kenar Yumusatma").changed() { settings_dirty = true; }

                                ui.add_space(8.0);
                                ui.label(egui::RichText::new("Goruntu & Mesafe").strong().color(gold));
                                if ui.add(egui::Slider::new(&mut s_edit.fov, 55.0..=95.0).text("Gorus Acisi (FOV)")).changed() { settings_dirty = true; }
                                if ui.add(egui::Slider::new(&mut s_edit.far_density, 0.25..=1.0).text("Uzak Sehir Yogunlugu")).changed() { settings_dirty = true; }
                                ui.horizontal(|ui| {
                                    ui.label("Detayli Karo Alani:");
                                    if ui.selectable_label(s_edit.tile_radius == 1, "3x3 (Zayif PC)").clicked() {
                                        s_edit.tile_radius = 1;
                                        settings_dirty = true;
                                    }
                                    if ui.selectable_label(s_edit.tile_radius == 2, "5x5 (Standart)").clicked() {
                                        s_edit.tile_radius = 2;
                                        settings_dirty = true;
                                    }
                                });
                                ui.horizontal(|ui| {
                                    if ui.checkbox(&mut s_edit.vsync, "VSync").changed() { settings_dirty = true; }
                                    if ui.checkbox(&mut s_edit.fullscreen, "Tam Ekran (F11)").changed() { settings_dirty = true; }
                                });

                                ui.add_space(8.0);
                                ui.label(egui::RichText::new("Baslangic Atmosferi / Saat").strong().color(gold));
                                ui.horizontal_wrapped(|ui| {
                                    for (idx, tod) in TOD_PRESETS.iter().enumerate() {
                                        if ui.selectable_label(s_edit.tod_idx == idx, tod.name).clicked() {
                                            s_edit.tod_idx = idx;
                                            settings_dirty = true;
                                        }
                                    }
                                });
                            }
                            SettingsTab::Controls => {
                                ui.label(egui::RichText::new("Ses & Atmosfer").strong().color(gold));
                                if ui.add(egui::Slider::new(&mut s_edit.master_volume, 0.0..=1.5).text("Ana Ses Seviyesi")).changed() { settings_dirty = true; }
                                if ui.checkbox(&mut s_edit.muted, "Tum Sesleri Kapat (Sessiz)").changed() { settings_dirty = true; }
                                ui.add_space(8.0);
                                ui.label(egui::RichText::new("Kamera & Hareket").strong().color(gold));
                                if ui.add(egui::Slider::new(&mut s_edit.mouse_sens, 0.3..=2.5).text("Fare Hassasiyeti")).changed() { settings_dirty = true; }
                                if ui.add(egui::Slider::new(&mut s_edit.fly_speed, 20.0..=180.0).text("Serbest Ucus Hizi (m/s)")).changed() { settings_dirty = true; }
                                if ui.checkbox(&mut s_edit.invert_y, "Y Eksenini Ters Cevir").changed() { settings_dirty = true; }
                                if ui.checkbox(&mut s_edit.show_hud_stats, "Oyun Ici FPS / Telemetri Panelini Goster (F9)").changed() { settings_dirty = true; }
                                ui.add_space(8.0);
                                ui.label(egui::RichText::new("Arac Surusu & Yaya Kontrolleri").strong().color(gold));
                                ui.label("• W / A / S / D (veya Ok Tuslari): Sur / Yuru");
                                ui.label("• F: Aractan In / Yakindaki Herhangi Bir Araca Bin (Trafik dahil!)");
                                ui.label("• H: Korna Cal (Istanbul Cift Tonlu Korna)");
                                ui.label("• C: Surus Kamerasi (3. Sahis Takip / 1. Sahis Kokpit / Genis)");
                                ui.label("• G: Hizli Garaj (10 HQ PBR Arac + Istanbul Renkleri)");
                                ui.label("• Space: El Freni (Aracta)  ·  Zipla (Yaya)");
                                ui.label("• Shift: Turbo / Nitro (Aracta)  ·  Kos (Yaya)");
                                ui.label("• V: Serbest Ucus Kamerasi Ac / Kapat");
                                ui.label("• Sol veya Sag Tik + Fare: Etrafa bak");
                                ui.label("• T: Gunun saatini / hava durumunu degistir");
                                ui.label("• F1 / F2 / F3: Yuksek / Orta / Dusuk kalite  ·  F11: Tam Ekran");
                                ui.label("• Esc: Duraklat / Ayarlar / Ana Menu");
                            }
                            SettingsTab::Versions => {
                                ui.horizontal(|ui| {
                                    ui.label(egui::RichText::new(format!("Mevcut Surum: v{}", APP_VERSION)).size(16.0).strong().color(gold));
                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                        if ui.add_enabled(!update_checking && !downloading, egui::Button::new("Simdi Kontrol Et")).clicked() {
                                            trigger_check = true;
                                        }
                                    });
                                });
                                ui.small(format!("Surum Deposu: https://github.com/{} (Herkese Acik · Token Gerektirmez)", GITHUB_REPO));
                                ui.add_space(6.0);
                                if ui.checkbox(&mut s_edit.auto_update, "Otomatik Guncelleme Kontrolu (Her acilista surekli acik)").changed() {
                                    settings_dirty = true;
                                    if s_edit.auto_update {
                                        trigger_check = true;
                                    }
                                }
                                ui.add_space(4.0);
                                ui.label(egui::RichText::new(&update_status).color(if latest_newer.is_some() { gold } else { muted }));
                                if downloading {
                                    ui.add(egui::ProgressBar::new(download_pct).show_percentage());
                                }

                                ui.add_space(10.0);
                                ui.separator();
                                ui.label(egui::RichText::new("GitHub Surumleri").strong().color(gold));
                                if releases.is_empty() {
                                    ui.label(egui::RichText::new("Yerel Surum Gecmisi:").small().color(muted));
                                    egui::Frame::group(ui.style()).inner_margin(egui::Margin::same(10)).show(ui, |ui| {
                                        ui.set_width(470.0);
                                        ui.strong(format!("v{} — Yedi Tepe Native Rust + wgpu (AAA v3)", APP_VERSION));
                                        ui.small("• 6.673 Istanbul karosu, 9 mimari stil, paralaks ic mekanlar, 3D balkon/parapet");
                                        ui.small("• 15 Temmuz/FSM/YSS Kopruleri, Galata Kulesi, Kiz Kulesi, Camlica Kulesi");
                                        ui.small("• GTAO, Contact Shadows, Bogaz Suyu SSR, 5-mip HDR Bloom, FXAA, 10 HQ PBR arac");
                                        ui.small("• Canli 3B Ana Menu, Kalici Ayarlar & GitHub Otomatik Guncelleme");
                                    });
                                } else {
                                    for rel in &releases {
                                        let is_cur = rel.tag_name.trim_start_matches('v') == APP_VERSION;
                                        egui::Frame::group(ui.style()).inner_margin(egui::Margin::same(10)).show(ui, |ui| {
                                            ui.set_width(470.0);
                                            ui.horizontal(|ui| {
                                                ui.strong(&rel.name);
                                                if rel.prerelease {
                                                    ui.small("[On Surum]");
                                                }
                                                ui.small(format!("({})", rel.published_at));
                                                if is_cur {
                                                    ui.label(egui::RichText::new("[Yuklu]").small().color(gold));
                                                }
                                                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                    if let Some(ref url) = rel.exe_url {
                                                        let lbl = if is_newer_version(&rel.tag_name, APP_VERSION) {
                                                            "Guncelle"
                                                        } else {
                                                            "Bu Surume Gec"
                                                        };
                                                        if ui.add_enabled(!downloading && !is_cur, egui::Button::new(lbl)).clicked() {
                                                            trigger_install = Some((url.clone(), rel.exe_api_url.clone(), rel.tag_name.clone(), rel.exe_size));
                                                        }
                                                    }
                                                    ui.hyperlink_to("GitHub", &rel.html_url);
                                                });
                                            });
                                            if !rel.body.trim().is_empty() {
                                                let preview: String = rel.body.lines().take(4).collect::<Vec<_>>().join("\n");
                                                ui.small(preview);
                                            }
                                        });
                                        ui.add_space(4.0);
                                    }
                                }
                            }
                        });
                    });
            }

            // ======================== 4. IN-GAME COMPACT HUD ========================
            if screen == AppScreen::Playing && s_edit.show_hud_stats {
                egui::Window::new("Yedi Tepe Native")
                    .default_pos([12.0, 12.0])
                    .resizable(false)
                    .title_bar(false)
                    .show(ctx, |ui| {
                        ui.horizontal(|ui| {
                            ui.strong(egui::RichText::new(format!("{:.0} FPS", fps)).color(gold));
                            ui.label(format!("({:.1} ms)", ms));
                            ui.label("·");
                            ui.label(TOD_PRESETS[s_edit.tod_idx % TOD_PRESETS.len()].name);
                            if ui.small_button("Saat [T]").clicked() {
                                next_tod = true;
                            }
                            let mode_btn = match p_mode {
                                PlayerMode::Driving => "In [F]",
                                PlayerMode::Walking => "Bin [F]",
                                PlayerMode::FreeCam => "Yaya [F]",
                            };
                            if ui.small_button(mode_btn).clicked() {
                                do_enter_exit = true;
                            }
                            if ui.small_button("Garaj [G]").clicked() {
                                garage_open = !garage_open;
                            }
                            if ui.small_button(if p_mode == PlayerMode::FreeCam { "Yere In [V]" } else { "Uc [V]" }).clicked() {
                                do_toggle_freecam = true;
                            }
                            if ui.small_button("Ayarlar [Esc]").clicked() {
                                settings_open = true;
                            }
                        });
                        ui.small(format!(
                            "Draw: {} | Ucgen: {:.2}M | Karo: {}/{} | Arac: {}",
                            stats.draw_calls,
                            stats.triangles as f64 / 1_000_000.0,
                            stats.visible_tiles,
                            stats.loaded_tiles,
                            stats.car_instances
                        ));
                        ui.horizontal_wrapped(|ui| {
                            for (i, s) in shots.iter().enumerate() {
                                if ui.small_button(s.name).clicked() {
                                    jump_to = Some(i);
                                }
                            }
                            if ui.small_button("Kare [F12]").clicked() {
                                take_shot = true;
                            }
                        });
                        ui.small(&status_msg);
                    });
            }

            // ======================== 5. QUICK GARAGE MODAL [G] ========================
            if screen == AppScreen::Playing && garage_open {
                egui::Window::new("Istanbul Hizli Garaj [G]")
                    .anchor(egui::Align2::CENTER_CENTER, [0.0, 0.0])
                    .collapsible(false)
                    .resizable(false)
                    .fixed_size([460.0, 390.0])
                    .show(ctx, |ui| {
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new("Renk Sec").strong().color(gold));
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if ui.button("Kapat").clicked() {
                                    garage_open = false;
                                }
                            });
                        });
                        ui.horizontal_wrapped(|ui| {
                            for (ci, (cname, hex)) in GARAGE_COLORS.iter().enumerate() {
                                let r = ((hex >> 16) & 0xff) as u8;
                                let g = ((hex >> 8) & 0xff) as u8;
                                let b = (hex & 0xff) as u8;
                                let btn = egui::Button::new(
                                    egui::RichText::new(*cname).small().color(if r as u16 + g as u16 + b as u16 > 420 {
                                        egui::Color32::from_rgb(16, 18, 22)
                                    } else {
                                        egui::Color32::WHITE
                                    }),
                                )
                                .fill(egui::Color32::from_rgb(r, g, b))
                                .stroke(if ci == p_color_idx {
                                    egui::Stroke::new(2.0_f32, gold)
                                } else {
                                    egui::Stroke::new(1.0_f32, egui::Color32::from_gray(70))
                                });
                                if ui.add(btn).clicked() {
                                    pick_garage = Some((p_car_kind, ci));
                                }
                            }
                        });
                        ui.add_space(10.0);
                        ui.separator();
                        ui.label(egui::RichText::new("HQ PBR Arac Modelleri (Tikla & Sur)").strong().color(gold));
                        ui.add_space(4.0);
                        egui::ScrollArea::vertical().show(ui, |ui| {
                            for spec in &CAR_CATALOG {
                                let selected = spec.kind == p_car_kind;
                                ui.horizontal(|ui| {
                                    let btn = egui::Button::new(
                                        egui::RichText::new(format!(
                                            "{}  —  Max {:.0} km/h",
                                            spec.name,
                                            spec.vmax_ms * 3.6
                                        ))
                                        .strong(),
                                    )
                                    .min_size(egui::vec2(425.0, 30.0))
                                    .fill(if selected {
                                        egui::Color32::from_rgba_unmultiplied(228, 168, 62, 160)
                                    } else {
                                        egui::Color32::from_rgba_unmultiplied(30, 36, 48, 220)
                                    });
                                    if ui.add(btn).clicked() {
                                        pick_garage = Some((spec.kind, p_color_idx));
                                        garage_open = false;
                                    }
                                });
                            }
                        });
                    });
            }

            // ======================== 6. INTERACTION PROMPT & SPEEDOMETER ========================
            if screen == AppScreen::Playing {
                if let Some(ref prompt) = p_prompt {
                    egui::Area::new(egui::Id::new("board_prompt"))
                        .anchor(egui::Align2::CENTER_BOTTOM, [0.0, -76.0])
                        .show(ctx, |ui| {
                            egui::Frame::window(ui.style())
                                .fill(egui::Color32::from_rgba_unmultiplied(18, 22, 32, 235))
                                .stroke(egui::Stroke::new(1.5_f32, gold))
                                .inner_margin(egui::Margin::symmetric(18, 10))
                                .show(ui, |ui| {
                                    ui.label(egui::RichText::new(prompt).size(16.0).strong().color(gold));
                                });
                        });
                }

                egui::Area::new(egui::Id::new("drive_hud"))
                    .anchor(egui::Align2::RIGHT_BOTTOM, [-16.0, -16.0])
                    .show(ctx, |ui| {
                        egui::Frame::window(ui.style())
                            .inner_margin(egui::Margin::symmetric(16, 12))
                            .show(ui, |ui| {
                                ui.horizontal(|ui| {
                                    ui.label(egui::RichText::new(p_mode.label()).strong().color(gold));
                                    if p_mode == PlayerMode::Driving {
                                        ui.label(egui::RichText::new("·").color(muted));
                                        if ui.small_button(format!("{} [C]", p_cam_lbl)).clicked() {
                                            do_next_cam = true;
                                        }
                                    }
                                });
                                match p_mode {
                                    PlayerMode::Driving => {
                                        ui.horizontal(|ui| {
                                            ui.label(egui::RichText::new(format!("{:3.0}", p_kmh)).size(34.0).strong().color(egui::Color32::WHITE));
                                            ui.vertical(|ui| {
                                                ui.add_space(6.0);
                                                ui.label(egui::RichText::new("km/h").small().color(muted));
                                                ui.label(egui::RichText::new(format!("{} · {:.0} RPM", p_gear, p_rpm)).small().color(gold));
                                            });
                                        });
                                        ui.small(p_car_name);
                                        ui.small(egui::RichText::new("WASD: Sur · Space: El Freni · H: Korna · F: In · G: Garaj").color(muted));
                                    }
                                    PlayerMode::Walking => {
                                        ui.small(egui::RichText::new("WASD: Yuru · Shift: Kos · Space: Zipla").color(egui::Color32::WHITE));
                                        ui.small(egui::RichText::new("F: Araca Bin · G: Arac Cagir · V: Serbest Uc").color(muted));
                                    }
                                    PlayerMode::FreeCam => {
                                        ui.small(egui::RichText::new("WASD + Space/Q: Uc · Shift: Hizlan").color(egui::Color32::WHITE));
                                        ui.small(egui::RichText::new("F: Yaya In · G: Arac Cagir · V: Suruse Don").color(muted));
                                    }
                                }
                            });
                    });
            }
        });

        gpu.egui_state.handle_platform_output(&gpu.window, full_output.platform_output);
        let tris = gpu.egui_ctx.tessellate(full_output.shapes, full_output.pixels_per_point);
        let screen_desc = egui_wgpu::ScreenDescriptor {
            size_in_pixels: [gpu.config.width, gpu.config.height],
            pixels_per_point: full_output.pixels_per_point,
        };
        for (id, delta) in &full_output.textures_delta.set {
            gpu.egui_renderer.update_texture(&gpu.device, &gpu.queue, *id, delta);
        }
        gpu.egui_renderer.update_buffers(&gpu.device, &gpu.queue, &mut encoder, &tris, &screen_desc);
        {
            let rp = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("egui-pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &view,
                    resolve_target: None,
                    ops: wgpu::Operations { load: wgpu::LoadOp::Load, store: wgpu::StoreOp::Store },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
            });
            let mut rp_static = rp.forget_lifetime();
            gpu.egui_renderer.render(&mut rp_static, &tris, &screen_desc);
        }
        for id in &full_output.textures_delta.free {
            gpu.egui_renderer.free_texture(id);
        }

        gpu.queue.submit(Some(encoder.finish()));
        output.present();

        // Apply UI state mutations
        self.settings_open = settings_open;
        self.garage_open = garage_open;
        self.settings_tab = settings_tab;
        if settings_dirty {
            self.settings = s_edit;
            self.sync_settings_to_gpu();
        }
        if start_play {
            let from_menu = self.screen == AppScreen::MainMenu;
            self.screen = AppScreen::Playing;
            self.settings_open = false;
            self.garage_open = false;
            if from_menu && self.player.needs_initial_spawn {
                if !self.player.place_on_nearest_road(-325.0, -1260.0, &self.heights, &self.traffic) {
                    self.pending_road_snap = Some((-325.0, -1260.0));
                }
            }
        }
        if go_main_menu {
            self.screen = AppScreen::MainMenu;
            self.settings_open = false;
            self.garage_open = false;
            self.drag_look = false;
        }
        if quit_app {
            event_loop.exit();
            return;
        }
        if do_enter_exit {
            let prev = self.player.mode;
            self.status_msg = self.player.toggle_enter_exit(&self.heights, &mut self.traffic, &self.camera);
            if self.player.mode != prev {
                if let Some(ref a) = self.audio {
                    a.trigger_door_sfx();
                }
            }
        }
        if do_next_cam {
            self.player.drive_cam = self.player.drive_cam.next();
            self.status_msg = format!("Kamera: {}", self.player.drive_cam.label());
        }
        if do_toggle_freecam {
            self.status_msg = self.player.toggle_freecam(&self.heights, &self.traffic, &mut self.camera);
        }
        if let Some((kind, ci)) = pick_garage {
            self.status_msg = self.player.select_garage_car(kind, ci, &self.heights, &self.traffic, &self.camera);
        }
        if next_tod {
            self.settings.tod_idx = (self.settings.tod_idx + 1) % TOD_PRESETS.len();
            self.sync_settings_to_gpu();
            self.status_msg = format!("Atmosfer: {}", TOD_PRESETS[self.settings.tod_idx].name);
        }
        if let Some(i) = jump_to {
            let s = &shots[i];
            self.camera = resolve_shot_pose(s, &self.heights);
            self.camera.fov_y_deg = self.settings.fov;
            self.settings.tod_idx = s.tod;
            self.sync_settings_to_gpu();
            if self.player.mode != PlayerMode::FreeCam {
                self.pending_road_snap = Some((self.camera.pos.x, self.camera.pos.z));
            }
            self.status_msg = format!("Isinlandi: {}", s.name);
        }
        if take_shot {
            let path = self.root.shots_dir.join("native-live/capture.png");
            if let Some(gpu) = &mut self.gpu {
                if gpu.renderer.capture_png(&gpu.device, &gpu.queue, &self.camera, elapsed, &self.render_cars, self.transit.instances(), &path).is_ok() {
                    self.status_msg = format!("Kaydedildi: {:?}", path);
                }
            }
        }
        if trigger_check {
            self.update_checking = true;
            self.update_status = "GitHub surumleri kontrol ediliyor...".into();
            check_releases_async(self.settings.effective_github_token(), self.tx_upd.clone());
        }
        if let Some((url, api_url, tag, sz)) = trigger_install {
            self.downloading = true;
            self.download_pct = 0.01;
            download_and_install_async(url, api_url, self.settings.effective_github_token(), tag, sz, self.tx_upd.clone());
        }
    }
}

impl ApplicationHandler for App {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.gpu.is_some() {
            return;
        }
        let attrs = Window::default_attributes()
            .with_title(format!("Yedi Tepe Istanbul — Native v{}", APP_VERSION))
            .with_inner_size(PhysicalSize::new(1280, 720));
        let window = Arc::new(event_loop.create_window(attrs).expect("create window"));
        let size = window.inner_size();

        let instance = wgpu::Instance::new(&wgpu::InstanceDescriptor::default());
        let surface = instance.create_surface(window.clone()).expect("surface");
        let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            compatible_surface: Some(&surface),
            force_fallback_adapter: false,
        }))
        .expect("GPU adapter");
        let adapter_info = adapter.get_info();

        let (device, queue) = pollster::block_on(adapter.request_device(
            &wgpu::DeviceDescriptor {
                label: Some("yt-dev"),
                required_features: wgpu::Features::empty(),
                required_limits: wgpu::Limits::default(),
                memory_hints: wgpu::MemoryHints::Performance,
            },
            None,
        ))
        .expect("GPU device");

        let caps = surface.get_capabilities(&adapter);
        let format = caps.formats.iter().copied().find(|f| f.is_srgb()).unwrap_or(caps.formats[0]);
        let present_mode = if self.settings.vsync {
            wgpu::PresentMode::Fifo
        } else if caps.present_modes.contains(&wgpu::PresentMode::Mailbox) {
            wgpu::PresentMode::Mailbox
        } else {
            wgpu::PresentMode::Fifo
        };
        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format,
            width: size.width.max(1),
            height: size.height.max(1),
            present_mode,
            alpha_mode: caps.alpha_modes[0],
            view_formats: vec![],
            desired_maximum_frame_latency: 2,
        };
        surface.configure(&device, &config);

        let mut renderer = Renderer::new(
            &device,
            &queue,
            format,
            config.width,
            config.height,
            self.index.range,
            &self.root.models_hq_dir(),
            format!("{} ({:?})", adapter_info.name, adapter_info.backend),
        );
        if let Ok(far) = FarTerrainData::load(&self.root.tiles_dir()) {
            let (v, i) = build_far_terrain(&far);
            renderer.set_far_terrain(&device, &v, &i);
        }
        {
            let (lv, li) = yt_world::landmarks::build_global_landmarks();
            renderer.set_landmarks(&device, &lv, &li);
        }

        let egui_ctx = egui::Context::default();
        Self::apply_egui_theme(&egui_ctx);
        let egui_state = egui_winit::State::new(
            egui_ctx.clone(),
            egui::ViewportId::ROOT,
            &window,
            Some(window.scale_factor() as f32),
            None,
            None,
        );
        let egui_renderer = egui_wgpu::Renderer::new(&device, format, None, 1, false);

        self.gpu = Some(GpuState {
            window,
            surface,
            config,
            present_modes: caps.present_modes,
            device,
            queue,
            renderer,
            egui_ctx,
            egui_state,
            egui_renderer,
        });
        self.sync_settings_to_gpu();
    }

    fn window_event(&mut self, event_loop: &ActiveEventLoop, _id: WindowId, event: WindowEvent) {
        if let Some(gpu) = &mut self.gpu {
            let resp = gpu.egui_state.on_window_event(&gpu.window, &event);
            if resp.consumed {
                return;
            }
        }
        match event {
            WindowEvent::CloseRequested => event_loop.exit(),
            WindowEvent::Resized(new_size) => {
                if let Some(gpu) = &mut self.gpu {
                    if new_size.width > 0 && new_size.height > 0 {
                        gpu.config.width = new_size.width;
                        gpu.config.height = new_size.height;
                        gpu.surface.configure(&gpu.device, &gpu.config);
                        gpu.renderer.resize(&gpu.device, new_size.width, new_size.height);
                    }
                }
            }
            WindowEvent::MouseInput { state, button: MouseButton::Right | MouseButton::Left, .. } => {
                self.drag_look = state == ElementState::Pressed;
            }
            WindowEvent::KeyboardInput { event, .. } => {
                if let PhysicalKey::Code(code) = event.physical_key {
                    match event.state {
                        ElementState::Pressed => {
                            self.keys.insert(code);
                            if !event.repeat {
                                match code {
                                    KeyCode::Escape => {
                                        if self.garage_open {
                                            self.garage_open = false;
                                        } else if self.settings_open {
                                            self.settings_open = false;
                                        } else if self.screen == AppScreen::Playing {
                                            self.screen = AppScreen::Paused;
                                            self.drag_look = false;
                                        } else if self.screen == AppScreen::Paused {
                                            self.screen = AppScreen::Playing;
                                        }
                                    }
                                    KeyCode::KeyF if self.screen == AppScreen::Playing && !self.settings_open => {
                                        let prev = self.player.mode;
                                        self.status_msg = self.player.toggle_enter_exit(&self.heights, &mut self.traffic, &self.camera);
                                        if self.player.mode != prev {
                                            if let Some(ref a) = self.audio {
                                                a.trigger_door_sfx();
                                            }
                                        }
                                    }
                                    KeyCode::KeyH if self.screen == AppScreen::Playing && !self.settings_open && !self.garage_open => {
                                        if let Some(ref a) = self.audio {
                                            a.trigger_horn();
                                        }
                                    }
                                    KeyCode::KeyC if self.screen == AppScreen::Playing && !self.settings_open && self.player.mode == PlayerMode::Driving => {
                                        self.player.drive_cam = self.player.drive_cam.next();
                                        self.status_msg = format!("Kamera: {}", self.player.drive_cam.label());
                                    }
                                    KeyCode::KeyG if self.screen == AppScreen::Playing && !self.settings_open => {
                                        self.garage_open = !self.garage_open;
                                        if self.garage_open {
                                            self.drag_look = false;
                                        }
                                    }
                                    KeyCode::KeyV if self.screen == AppScreen::Playing && !self.settings_open => {
                                        self.status_msg = self.player.toggle_freecam(&self.heights, &self.traffic, &mut self.camera);
                                    }
                                    KeyCode::KeyT if self.screen == AppScreen::Playing => {
                                        self.settings.tod_idx = (self.settings.tod_idx + 1) % TOD_PRESETS.len();
                                        self.sync_settings_to_gpu();
                                        self.status_msg = format!("Atmosfer: {}", TOD_PRESETS[self.settings.tod_idx].name);
                                    }
                                    KeyCode::F1 => {
                                        self.settings.apply_preset(Quality::High);
                                        self.sync_settings_to_gpu();
                                    }
                                    KeyCode::F2 => {
                                        self.settings.apply_preset(Quality::Medium);
                                        self.sync_settings_to_gpu();
                                    }
                                    KeyCode::F3 => {
                                        self.settings.apply_preset(Quality::Low);
                                        self.sync_settings_to_gpu();
                                    }
                                    KeyCode::F11 => {
                                        self.settings.fullscreen = !self.settings.fullscreen;
                                        self.sync_settings_to_gpu();
                                    }
                                    KeyCode::F9 if self.screen == AppScreen::Playing => {
                                        self.settings.show_hud_stats = !self.settings.show_hud_stats;
                                        self.settings.save();
                                    }
                                    _ => {}
                                }
                            }
                        }
                        ElementState::Released => {
                            self.keys.remove(&code);
                        }
                    }
                }
            }
            WindowEvent::RedrawRequested => {
                self.render_frame(event_loop);
                if let Some(gpu) = &self.gpu {
                    gpu.window.request_redraw();
                }
            }
            _ => {}
        }
    }

    fn device_event(&mut self, _event_loop: &ActiveEventLoop, _id: winit::event::DeviceId, event: DeviceEvent) {
        if self.screen != AppScreen::Playing || self.settings_open || self.garage_open {
            return;
        }
        if let DeviceEvent::MouseMotion { delta: (dx, dy) } = event {
            if self.drag_look {
                self.player.on_mouse_drag(
                    dx as f32,
                    dy as f32,
                    self.settings.mouse_sens,
                    self.settings.invert_y,
                    &mut self.camera,
                );
            }
        }
    }
}

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().collect();
    if let Some(pos) = args.iter().position(|a| a == "--shot-all") {
        let tag = args.get(pos + 1).map(|s| s.as_str()).unwrap_or("native-n1");
        let quality = if args.iter().any(|a| a == "--low") {
            Quality::Low
        } else if args.iter().any(|a| a == "--medium") {
            Quality::Medium
        } else {
            Quality::High
        };
        let (w, h) = if args.iter().any(|a| a == "--1080p") {
            (1920, 1080)
        } else {
            (1280, 720)
        };
        return run_shot_all(tag, quality, w, h);
    }

    let root = match AssetRoot::discover() {
        Ok(r) => r,
        Err(_) => {
            bootstrap::run_first_time_setup()?;
            return Ok(());
        }
    };
    let index = TileIndex::load(&root)?;
    let event_loop = EventLoop::new()?;
    event_loop.set_control_flow(ControlFlow::Poll);
    let mut app = App::new(root, index);
    event_loop.run_app(&mut app)?;
    Ok(())
}
