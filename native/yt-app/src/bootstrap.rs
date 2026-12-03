use anyhow::Result;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::mpsc::{self, Receiver, Sender};
use winit::application::ApplicationHandler;
use winit::dpi::PhysicalSize;
use winit::event::WindowEvent;
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop};
use winit::window::{Window, WindowId};
use yt_data::AssetRoot;

use crate::updater::{APP_VERSION, ASSETS_ZIP_URL};

enum BootMsg {
    Progress(f32, String),
    Done(AssetRoot),
    Error(String),
}

fn spawn_download_and_extract(install_root: PathBuf, tx: Sender<BootMsg>) {
    std::thread::spawn(move || {
        let zip_path = install_root.join("istanbul-data.zip.part");
        let _ = tx.send(BootMsg::Progress(
            0.01,
            "Istanbul harita ve 3B arac paketine baglaniliyor...".into(),
        ));

        let resp = match ureq::get(ASSETS_ZIP_URL)
            .set("User-Agent", &format!("YediTepe-Istanbul-Native/{}", APP_VERSION))
            .call()
        {
            Ok(r) => r,
            Err(e) => {
                let _ = tx.send(BootMsg::Error(format!(
                    "Indirme baslatilamadi (internet baglantini kontrol et): {}",
                    e
                )));
                return;
            }
        };

        let total = resp
            .header("Content-Length")
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(86 * 1024 * 1024);

        if let Err(e) = fs::create_dir_all(&install_root) {
            let _ = tx.send(BootMsg::Error(format!("Klasor olusturulamadi: {}", e)));
            return;
        }

        let mut file = match File::create(&zip_path) {
            Ok(f) => f,
            Err(e) => {
                let _ = tx.send(BootMsg::Error(format!("Gecici dosya yazilamadi: {}", e)));
                return;
            }
        };

        let mut reader = resp.into_reader();
        let mut buf = [0u8; 65536];
        let mut written = 0u64;
        let mut last_report = 0u64;
        loop {
            match reader.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    if let Err(e) = file.write_all(&buf[..n]) {
                        let _ = tx.send(BootMsg::Error(format!("Disk yazma hatasi: {}", e)));
                        return;
                    }
                    written += n as u64;
                    if written - last_report >= 262_144 || written >= total {
                        last_report = written;
                        let frac = (written as f32 / total.max(1) as f32).clamp(0.0, 1.0);
                        let _ = tx.send(BootMsg::Progress(
                            frac * 0.72,
                            format!(
                                "Istanbul harita paketi indiriliyor... {:.1} / {:.1} MB",
                                written as f64 / (1024.0 * 1024.0),
                                total as f64 / (1024.0 * 1024.0)
                            ),
                        ));
                    }
                }
                Err(e) => {
                    let _ = tx.send(BootMsg::Error(format!("Ag okuma hatasi: {}", e)));
                    return;
                }
            }
        }
        drop(file);

        let _ = tx.send(BootMsg::Progress(
            0.74,
            "Harita karolari ve 3B araclar cikariliyor...".into(),
        ));

        let zfile = match File::open(&zip_path) {
            Ok(f) => f,
            Err(e) => {
                let _ = tx.send(BootMsg::Error(format!("Indirilen paket acilamadi: {}", e)));
                return;
            }
        };
        let mut archive = match zip::ZipArchive::new(zfile) {
            Ok(a) => a,
            Err(e) => {
                let _ = fs::remove_file(&zip_path);
                let _ = tx.send(BootMsg::Error(format!("Paket bozuk gorunuyor: {}", e)));
                return;
            }
        };

        let count = archive.len();
        for i in 0..count {
            let mut entry = match archive.by_index(i) {
                Ok(e) => e,
                Err(e) => {
                    let _ = tx.send(BootMsg::Error(format!("Arsiv okuma hatasi: {}", e)));
                    return;
                }
            };
            let Some(enclosed) = entry.enclosed_name() else {
                continue;
            };
            let out_path = install_root.join(enclosed);
            if entry.is_dir() {
                let _ = fs::create_dir_all(&out_path);
            } else {
                if let Some(parent) = out_path.parent() {
                    let _ = fs::create_dir_all(parent);
                }
                let mut out_f = match File::create(&out_path) {
                    Ok(f) => f,
                    Err(e) => {
                        let _ = tx.send(BootMsg::Error(format!("Dosya cikarilamadi ({:?}): {}", out_path, e)));
                        return;
                    }
                };
                if let Err(e) = std::io::copy(&mut entry, &mut out_f) {
                    let _ = tx.send(BootMsg::Error(format!("Cikarma hatasi: {}", e)));
                    return;
                }
            }
            if i % 80 == 0 || i + 1 == count {
                let frac = (i + 1) as f32 / count.max(1) as f32;
                let _ = tx.send(BootMsg::Progress(
                    0.74 + frac * 0.25,
                    format!("Harita dosyalari kuruluyor... ({} / {})", i + 1, count),
                ));
            }
        }
        drop(archive);
        let _ = fs::remove_file(&zip_path);

        if !Path::new(&install_root).join("public/tiles/index.json").exists() {
            let _ = tx.send(BootMsg::Error("Kurulum tamamlandi ancak tiles/index.json bulunamadi".into()));
            return;
        }
        let _ = tx.send(BootMsg::Done(AssetRoot::from_root(install_root)));
    });
}

struct BootGpu {
    window: Arc<Window>,
    surface: wgpu::Surface<'static>,
    config: wgpu::SurfaceConfiguration,
    device: wgpu::Device,
    queue: wgpu::Queue,
    egui_ctx: egui::Context,
    egui_state: egui_winit::State,
    egui_renderer: egui_wgpu::Renderer,
}

struct BootstrapApp {
    install_root: PathBuf,
    tx: Sender<BootMsg>,
    rx: Receiver<BootMsg>,
    gpu: Option<BootGpu>,
    progress: f32,
    status: String,
    error: Option<String>,
    result: Option<AssetRoot>,
}

impl ApplicationHandler for BootstrapApp {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.gpu.is_some() {
            return;
        }
        let attrs = Window::default_attributes()
            .with_title(format!("Yedi Tepe Istanbul v{} — Ilk Kurulum", APP_VERSION))
            .with_inner_size(PhysicalSize::new(560, 260))
            .with_resizable(false);
        let window = Arc::new(event_loop.create_window(attrs).expect("boot window"));
        let size = window.inner_size();

        let instance = wgpu::Instance::new(&wgpu::InstanceDescriptor::default());
        let surface = instance.create_surface(window.clone()).expect("boot surface");
        let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            compatible_surface: Some(&surface),
            force_fallback_adapter: false,
        }))
        .expect("GPU adapter");
        let (device, queue) = pollster::block_on(adapter.request_device(
            &wgpu::DeviceDescriptor::default(),
            None,
        ))
        .expect("GPU device");

        let caps = surface.get_capabilities(&adapter);
        let format = caps.formats.iter().copied().find(|f| f.is_srgb()).unwrap_or(caps.formats[0]);
        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format,
            width: size.width.max(1),
            height: size.height.max(1),
            present_mode: wgpu::PresentMode::Fifo,
            alpha_mode: caps.alpha_modes[0],
            view_formats: vec![],
            desired_maximum_frame_latency: 2,
        };
        surface.configure(&device, &config);

        let egui_ctx = egui::Context::default();
        let mut visuals = egui::Visuals::dark();
        visuals.panel_fill = egui::Color32::from_rgb(12, 15, 22);
        egui_ctx.set_visuals(visuals);
        let egui_state = egui_winit::State::new(
            egui_ctx.clone(),
            egui::ViewportId::ROOT,
            &window,
            Some(window.scale_factor() as f32),
            None,
            None,
        );
        let egui_renderer = egui_wgpu::Renderer::new(&device, format, None, 1, false);

        self.gpu = Some(BootGpu {
            window,
            surface,
            config,
            device,
            queue,
            egui_ctx,
            egui_state,
            egui_renderer,
        });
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
            WindowEvent::RedrawRequested => {
                while let Ok(msg) = self.rx.try_recv() {
                    match msg {
                        BootMsg::Progress(p, s) => {
                            self.progress = p;
                            self.status = s;
                        }
                        BootMsg::Done(root) => {
                            self.result = Some(root);
                            if let Ok(exe) = std::env::current_exe() {
                                let _ = std::process::Command::new(exe).spawn();
                            }
                            event_loop.exit();
                            return;
                        }
                        BootMsg::Error(e) => {
                            self.error = Some(e);
                        }
                    }
                }

                let mut retry = false;
                let mut quit = false;
                let Some(gpu) = &mut self.gpu else { return; };

                let output = match gpu.surface.get_current_texture() {
                    Ok(o) => o,
                    Err(_) => return,
                };
                let view = output.texture.create_view(&wgpu::TextureViewDescriptor::default());
                let raw_input = gpu.egui_state.take_egui_input(&gpu.window);

                let gold = egui::Color32::from_rgb(240, 180, 76);
                let muted = egui::Color32::from_rgb(165, 174, 190);
                let progress = self.progress;
                let status = self.status.clone();
                let err = self.error.clone();
                let dir_str = self.install_root.to_string_lossy().to_string();

                let full_output = gpu.egui_ctx.run(raw_input, |ctx| {
                    egui::CentralPanel::default().show(ctx, |ui| {
                        ui.add_space(12.0);
                        ui.label(egui::RichText::new("YEDI TEPE ISTANBUL").size(28.0).strong().color(gold));
                        ui.label(
                            egui::RichText::new("Tek Seferlik Ilk Kurulum · Harita & 3B Arac Paketi (~86 MB)")
                                .size(13.0)
                                .color(muted),
                        );
                        ui.add_space(18.0);
                        if let Some(ref e) = err {
                            ui.label(egui::RichText::new(e).color(egui::Color32::from_rgb(245, 120, 115)));
                            ui.add_space(14.0);
                            ui.horizontal(|ui| {
                                if ui.button("Tekrar Dene").clicked() {
                                    retry = true;
                                }
                                if ui.button("Cikis").clicked() {
                                    quit = true;
                                }
                            });
                        } else {
                            ui.label(egui::RichText::new(&status).color(egui::Color32::WHITE));
                            ui.add_space(10.0);
                            ui.add(egui::ProgressBar::new(progress).show_percentage().animate(true));
                            ui.add_space(12.0);
                            ui.small(
                                egui::RichText::new(format!("Kurulum konumu: {}\\public", dir_str))
                                    .color(muted),
                            );
                            ui.small(
                                egui::RichText::new("Sonraki acilislarda bu adim atlanir, oyun dogrudan baslar.")
                                    .color(muted),
                            );
                        }
                    });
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
                let mut encoder = gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("boot-enc") });
                gpu.egui_renderer.update_buffers(&gpu.device, &gpu.queue, &mut encoder, &tris, &screen_desc);
                {
                    let rp = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                        label: Some("boot-egui"),
                        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                            view: &view,
                            resolve_target: None,
                            ops: wgpu::Operations {
                                load: wgpu::LoadOp::Clear(wgpu::Color { r: 0.047, g: 0.058, b: 0.086, a: 1.0 }),
                                store: wgpu::StoreOp::Store,
                            },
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
                gpu.window.request_redraw();

                if retry {
                    self.error = None;
                    self.progress = 0.01;
                    self.status = "Yeniden baglaniliyor...".into();
                    spawn_download_and_extract(self.install_root.clone(), self.tx.clone());
                }
                if quit {
                    event_loop.exit();
                }
            }
            _ => {}
        }
    }
}

/// Runs a sleek first-time GUI installer to download & extract `istanbul-data.zip` next to `yt-app.exe`,
/// then automatically relaunches `yt-app.exe` so the full 3D app opens in a fresh EventLoop.
pub fn run_first_time_setup() -> Result<()> {
    let install_root = AssetRoot::standalone_install_root();
    let (tx, rx) = mpsc::channel();
    spawn_download_and_extract(install_root.clone(), tx.clone());

    let mut app = BootstrapApp {
        install_root,
        tx,
        rx,
        gpu: None,
        progress: 0.01,
        status: "Istanbul harita paketi hazirlaniyor...".into(),
        error: None,
        result: None,
    };
    let el = EventLoop::new()?;
    el.set_control_flow(ControlFlow::Poll);
    el.run_app(&mut app)?;
    Ok(())
}
