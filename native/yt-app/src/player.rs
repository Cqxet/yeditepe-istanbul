use glam::Vec3;
use std::collections::{HashMap, HashSet};
use winit::keyboard::KeyCode;
use yt_data::TILE_SIZE;
use yt_render::Camera;
use yt_world::collision::CollisionWorld;
use yt_world::{CarSpawn, TrafficSim, srgb_hex};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum PlayerMode {
    Driving,
    Walking,
    FreeCam,
}

impl PlayerMode {
    pub fn label(self) -> &'static str {
        match self {
            PlayerMode::Driving => "ARAC SURUSU",
            PlayerMode::Walking => "YAYA MODU",
            PlayerMode::FreeCam => "SERBEST KAMERA",
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum DriveCamMode {
    Chase,
    Cockpit,
    FarChase,
}

impl DriveCamMode {
    pub fn next(self) -> Self {
        match self {
            DriveCamMode::Chase => DriveCamMode::Cockpit,
            DriveCamMode::Cockpit => DriveCamMode::FarChase,
            DriveCamMode::FarChase => DriveCamMode::Chase,
        }
    }
    pub fn label(self) -> &'static str {
        match self {
            DriveCamMode::Chase => "3. Sahis Takip",
            DriveCamMode::Cockpit => "1. Sahis Kokpit",
            DriveCamMode::FarChase => "Genis Kamera",
        }
    }
}

pub struct CarSpec {
    pub kind: u32,
    pub name: &'static str,
    pub vmax_ms: f32,
    pub accel: f32,
    pub steer_rate: f32,
}

pub const CAR_CATALOG: [CarSpec; 10] = [
    CarSpec { kind: 0, name: "Istanbul Taksi / Sedan", vmax_ms: 52.0, accel: 13.5, steer_rate: 2.35 },
    CarSpec { kind: 1, name: "Hatchback (Leon / Golf)", vmax_ms: 58.0, accel: 15.5, steer_rate: 2.55 },
    CarSpec { kind: 2, name: "Compact (Clio / Polo)", vmax_ms: 50.0, accel: 13.0, steer_rate: 2.65 },
    CarSpec { kind: 3, name: "Spor Coupe", vmax_ms: 68.0, accel: 18.5, steer_rate: 2.60 },
    CarSpec { kind: 4, name: "Super Spor", vmax_ms: 80.0, accel: 22.0, steer_rate: 2.70 },
    CarSpec { kind: 5, name: "SUV (Togg T10X)", vmax_ms: 54.0, accel: 14.5, steer_rate: 2.20 },
    CarSpec { kind: 6, name: "Offroad (Duster / 4x4)", vmax_ms: 48.0, accel: 12.5, steer_rate: 2.15 },
    CarSpec { kind: 7, name: "Pickup (Ranger)", vmax_ms: 49.0, accel: 12.8, steer_rate: 2.10 },
    CarSpec { kind: 8, name: "Minivan (Doblo / Vito)", vmax_ms: 46.0, accel: 11.5, steer_rate: 2.05 },
    CarSpec { kind: 9, name: "Station Wagon", vmax_ms: 54.0, accel: 14.0, steer_rate: 2.25 },
];

pub const GARAGE_COLORS: [(&str, u32); 8] = [
    ("Sari Taksi", 0xf2b01e),
    ("Turkuaz Taksi", 0x1f9ea8),
    ("Inci Beyaz", 0xf2f2f0),
    ("Gece Siyahi", 0x17191d),
    ("Kirmizi", 0xb82222),
    ("Lacivert", 0x1e4780),
    ("Gumus Gri", 0x9aa2ab),
    ("Spor Turuncu", 0xe06a22),
];

#[derive(Clone, Debug)]
pub struct PlayerCar {
    pub present: bool,
    pub pos: Vec3,
    pub heading: f32,
    pub pitch: f32,
    pub speed: f32, // m/s (negative = reverse)
    pub steer: f32, // -1..1
    pub kind: u32,  // 0..9 HQ PBR model index
    pub color: [f32; 3],
    pub color_idx: usize,
}

impl PlayerCar {
    pub fn as_spawn(&self) -> CarSpawn {
        CarSpawn {
            pos: self.pos.to_array(),
            heading: self.heading,
            color: self.color,
            kind: self.kind,
            pitch: self.pitch,
        }
    }
}

pub struct PlayerState {
    pub mode: PlayerMode,
    pub drive_cam: DriveCamMode,
    pub car: PlayerCar,
    pub walk_pos: Vec3,
    pub walk_vy: f32,
    pub on_ground: bool,
    pub walk_yaw: f32,
    pub walk_pitch: f32,
    pub cam_orbit_yaw: f32,
    pub cam_orbit_pitch: f32,
    pub cam_orbit_idle: f32,
    pub cam_smooth_pos: Vec3,
    pub cam_smooth_init: bool,
    pub needs_initial_spawn: bool,
    pub nearby_car_prompt: Option<String>,
    pub last_throttle: f32,
    pub last_braking: bool,
    pub last_handbrake: bool,
    pub last_walk_speed: f32,
}

impl PlayerState {
    pub fn new() -> Self {
        Self {
            mode: PlayerMode::Driving,
            drive_cam: DriveCamMode::Chase,
            car: PlayerCar {
                present: false,
                pos: Vec3::new(-325.0, 6.0, -1260.0),
                heading: 0.4,
                pitch: 0.0,
                speed: 0.0,
                steer: 0.0,
                kind: 0,
                color: srgb_hex(GARAGE_COLORS[0].1),
                color_idx: 0,
            },
            walk_pos: Vec3::new(-325.0, 6.0, -1260.0),
            walk_vy: 0.0,
            on_ground: true,
            walk_yaw: 0.4,
            walk_pitch: -0.05,
            cam_orbit_yaw: 0.0,
            cam_orbit_pitch: 0.16,
            cam_orbit_idle: 5.0,
            cam_smooth_pos: Vec3::new(-325.0, 12.0, -1270.0),
            cam_smooth_init: false,
            needs_initial_spawn: true,
            nearby_car_prompt: None,
            last_throttle: 0.0,
            last_braking: false,
            last_handbrake: false,
            last_walk_speed: 0.0,
        }
    }

    pub fn spec(&self) -> &'static CarSpec {
        &CAR_CATALOG[(self.car.kind as usize) % CAR_CATALOG.len()]
    }

    pub fn speed_kmh(&self) -> f32 {
        (self.car.speed * 3.6).abs()
    }

    pub fn gear_label(&self) -> &'static str {
        if self.car.speed < -0.4 {
            "R"
        } else if self.car.speed.abs() < 0.4 {
            "N"
        } else {
            "D"
        }
    }

    /// Sample exact terrain height from loaded tile heightmaps.
    pub fn sample_terrain(x: f32, z: f32, heights: &HashMap<(i32, i32), Vec<f32>>) -> Option<f32> {
        let tx = (x / TILE_SIZE).floor() as i32;
        let tz = (z / TILE_SIZE).floor() as i32;
        let h = heights.get(&(tx, tz))?;
        let ox = tx as f32 * TILE_SIZE;
        let oz = tz as f32 * TILE_SIZE;
        let u = ((x - ox) / yt_data::GRID_CELL).clamp(0.0, yt_data::GRID_CELLS as f32 - 0.001);
        let v = ((z - oz) / yt_data::GRID_CELL).clamp(0.0, yt_data::GRID_CELLS as f32 - 0.001);
        let i = (u as usize).min(yt_data::GRID_CELLS - 1);
        let j = (v as usize).min(yt_data::GRID_CELLS - 1);
        let fu = u - i as f32;
        let fv = v - j as f32;
        let k = j * yt_data::GRID_N + i;
        let y = if fu + fv <= 1.0 {
            h[k] * (1.0 - fu - fv) + h[k + 1] * fu + h[k + yt_data::GRID_N] * fv
        } else {
            h[k + yt_data::GRID_N + 1] * (fu + fv - 1.0)
                + h[k + 1] * (1.0 - fv)
                + h[k + yt_data::GRID_N] * (1.0 - fu)
        };
        Some(y)
    }

    /// Combined surface height: prefers road/bridge deck when on a road, else terrain height.
    /// Returns `(surface_y, is_water)`.
    pub fn sample_surface(
        x: f32,
        z: f32,
        ref_y: f32,
        heights: &HashMap<(i32, i32), Vec<f32>>,
        traffic: &TrafficSim,
    ) -> (f32, bool) {
        if let Some((ry, _is_bridge)) = traffic.sample_road_height(x, z, ref_y) {
            return (ry, false);
        }
        if let Some(ty) = Self::sample_terrain(x, z, heights) {
            if ty < -0.15 {
                return (ty, true);
            }
            return (ty, false);
        }
        (ref_y, false)
    }

    /// Place the player cleanly on the nearest road near `(x, z)` (used on initial Play & teleports).
    pub fn place_on_nearest_road(
        &mut self,
        x: f32,
        z: f32,
        heights: &HashMap<(i32, i32), Vec<f32>>,
        traffic: &TrafficSim,
    ) -> bool {
        if let Some((pos, heading)) = traffic.nearest_road_spawn(x, z) {
            self.car.present = true;
            self.car.pos = pos;
            self.car.heading = heading;
            self.car.pitch = 0.0;
            self.car.speed = 0.0;
            self.car.steer = 0.0;
            self.walk_pos = pos + Vec3::new(-heading.cos() * 2.4, 0.0, heading.sin() * 2.4);
            self.walk_yaw = heading;
            self.walk_pitch = -0.05;
            self.cam_orbit_yaw = 0.0;
            self.cam_orbit_pitch = 0.16;
            self.cam_smooth_init = false;
            self.needs_initial_spawn = false;
            return true;
        }
        if let Some(ty) = Self::sample_terrain(x, z, heights) {
            let y = ty.max(0.5);
            let pos = Vec3::new(x, y, z);
            self.car.present = true;
            self.car.pos = pos;
            self.car.speed = 0.0;
            self.car.pitch = 0.0;
            self.walk_pos = pos;
            self.cam_smooth_init = false;
            self.needs_initial_spawn = false;
            return true;
        }
        false
    }

    pub fn on_mouse_drag(&mut self, dx: f32, dy: f32, sens: f32, invert_y: bool, camera: &mut Camera) {
        let s = 0.0026 * sens;
        let sy = if invert_y { 1.0 } else { -1.0 };
        match self.mode {
            PlayerMode::Driving => {
                self.cam_orbit_yaw -= dx * s;
                self.cam_orbit_pitch = (self.cam_orbit_pitch - dy * s * sy).clamp(-0.22, 0.85);
                self.cam_orbit_idle = 0.0;
            }
            PlayerMode::Walking => {
                self.walk_yaw -= dx * s;
                self.walk_pitch = (self.walk_pitch + dy * s * sy).clamp(-1.35, 1.35);
            }
            PlayerMode::FreeCam => {
                camera.yaw -= dx * s;
                camera.pitch = (camera.pitch + dy * s * sy).clamp(-1.48, 1.48);
            }
        }
    }

    /// `[F]` key: exit current car to walk, OR board the nearest car (your own parked car OR live AI traffic!).
    pub fn toggle_enter_exit(
        &mut self,
        heights: &HashMap<(i32, i32), Vec<f32>>,
        traffic: &mut TrafficSim,
        camera: &Camera,
    ) -> String {
        match self.mode {
            PlayerMode::Driving => {
                // Step out on driver's left side
                let left = Vec3::new(self.car.heading.cos(), 0.0, -self.car.heading.sin());
                let exit_xz = self.car.pos + left * 2.25;
                let (sy, is_water) = Self::sample_surface(exit_xz.x, exit_xz.z, self.car.pos.y, heights, traffic);
                let out_pos = if is_water {
                    self.car.pos + Vec3::new(0.0, 0.1, 0.0)
                } else {
                    Vec3::new(exit_xz.x, sy, exit_xz.z)
                };
                self.car.speed *= 0.2;
                self.walk_pos = out_pos;
                self.walk_vy = 0.0;
                self.on_ground = true;
                self.walk_yaw = self.car.heading;
                self.walk_pitch = -0.04;
                self.mode = PlayerMode::Walking;
                "Aractan indin (Yaya Modu — tekrar binmek icin F)".into()
            }
            PlayerMode::Walking => {
                let my_dist = if self.car.present {
                    self.car.pos.distance(self.walk_pos)
                } else {
                    999.0
                };
                let ai_near = traffic.peek_nearest_car(self.walk_pos, 9.5);
                let ai_dist = ai_near.map(|(d, _)| d).unwrap_or(999.0);

                if my_dist <= 8.5 && my_dist <= ai_dist {
                    self.mode = PlayerMode::Driving;
                    self.cam_orbit_yaw = 0.0;
                    self.cam_orbit_pitch = 0.16;
                    self.cam_smooth_init = false;
                    format!("Araca bindin: {}", self.spec().name)
                } else if ai_dist <= 9.5 {
                    if let Some(stolen) = traffic.take_nearest_car(self.walk_pos, 9.5) {
                        self.car.present = true;
                        self.car.pos = Vec3::from(stolen.pos);
                        self.car.heading = stolen.heading;
                        self.car.pitch = stolen.pitch;
                        self.car.speed = 0.0;
                        self.car.steer = 0.0;
                        self.car.kind = stolen.kind;
                        self.car.color = stolen.color;
                        self.mode = PlayerMode::Driving;
                        self.cam_orbit_yaw = 0.0;
                        self.cam_orbit_pitch = 0.16;
                        self.cam_smooth_init = false;
                        format!("Trafik aracina bindin: {}", self.spec().name)
                    } else {
                        "Yakinda binilecek arac yok (G ile arac cagir)".into()
                    }
                } else {
                    "Yakinda arac yok — bir araca yaklas veya [G] ile arac cagir".into()
                }
            }
            PlayerMode::FreeCam => {
                // Drop from free camera straight to walking on ground/road below
                let (sy, is_water) = Self::sample_surface(camera.pos.x, camera.pos.z, camera.pos.y, heights, traffic);
                if is_water {
                    if self.place_on_nearest_road(camera.pos.x, camera.pos.z, heights, traffic) {
                        self.mode = PlayerMode::Walking;
                        return "En yakin yola inildi (Yaya Modu)".into();
                    }
                }
                self.walk_pos = Vec3::new(camera.pos.x, sy.max(0.3), camera.pos.z);
                self.walk_vy = 0.0;
                self.on_ground = true;
                self.walk_yaw = camera.yaw;
                self.walk_pitch = camera.pitch.clamp(-1.2, 1.2);
                self.mode = PlayerMode::Walking;
                "Yaya Moduna gecildi (Araca binmek icin F, arac cagirmak icin G)".into()
            }
        }
    }

    /// `[V]` key: cycle between Play (Driving/Walking) and FreeCam.
    pub fn toggle_freecam(
        &mut self,
        heights: &HashMap<(i32, i32), Vec<f32>>,
        traffic: &TrafficSim,
        camera: &mut Camera,
    ) -> String {
        if self.mode == PlayerMode::FreeCam {
            if self.car.present && self.car.pos.distance(camera.pos) < 80.0 {
                self.mode = PlayerMode::Driving;
                self.cam_smooth_init = false;
                "Arac Surusune donuldu".into()
            } else {
                let (sy, is_water) = Self::sample_surface(camera.pos.x, camera.pos.z, camera.pos.y, heights, traffic);
                if is_water {
                    let _ = self.place_on_nearest_road(camera.pos.x, camera.pos.z, heights, traffic);
                } else {
                    self.walk_pos = Vec3::new(camera.pos.x, sy.max(0.3), camera.pos.z);
                    self.walk_yaw = camera.yaw;
                    self.walk_pitch = camera.pitch.clamp(-1.2, 1.2);
                }
                self.mode = PlayerMode::Walking;
                "Yaya Moduna gecildi".into()
            }
        } else {
            self.mode = PlayerMode::FreeCam;
            "Serbest Ucus Kamerasi (Donmek icin V veya F)".into()
        }
    }

    /// Choose a car model & color from Garage (`[G]`): swaps immediately or spawns right in front & boards.
    pub fn select_garage_car(
        &mut self,
        kind: u32,
        color_idx: usize,
        heights: &HashMap<(i32, i32), Vec<f32>>,
        traffic: &TrafficSim,
        camera: &Camera,
    ) -> String {
        let ci = color_idx % GARAGE_COLORS.len();
        self.car.kind = kind % (CAR_CATALOG.len() as u32);
        self.car.color_idx = ci;
        self.car.color = srgb_hex(GARAGE_COLORS[ci].1);

        if self.mode != PlayerMode::Driving {
            let base = if self.mode == PlayerMode::Walking {
                self.walk_pos
            } else {
                camera.pos
            };
            let yaw = if self.mode == PlayerMode::Walking {
                self.walk_yaw
            } else {
                camera.yaw
            };
            let fwd = Vec3::new(yaw.sin(), 0.0, yaw.cos());
            let target = base + fwd * 4.0;
            let (sy, is_water) = Self::sample_surface(target.x, target.z, base.y, heights, traffic);
            if is_water {
                let _ = self.place_on_nearest_road(base.x, base.z, heights, traffic);
            } else {
                self.car.present = true;
                self.car.pos = Vec3::new(target.x, sy + 0.03, target.z);
                self.car.heading = yaw;
                self.car.pitch = 0.0;
                self.car.speed = 0.0;
                self.car.steer = 0.0;
            }
            self.mode = PlayerMode::Driving;
            self.cam_orbit_yaw = 0.0;
            self.cam_orbit_pitch = 0.16;
            self.cam_smooth_init = false;
        }
        format!("Garaj: {} ({})", self.spec().name, GARAGE_COLORS[ci].0)
    }

    /// Main per-frame update while Playing.
    #[allow(clippy::too_many_arguments)]
    pub fn update(
        &mut self,
        dt: f32,
        keys: &HashSet<KeyCode>,
        fly_speed: f32,
        heights: &HashMap<(i32, i32), Vec<f32>>,
        traffic: &TrafficSim,
        collision: &CollisionWorld,
        camera: &mut Camera,
    ) {
        let dt = dt.clamp(0.0005, 0.05);
        self.last_throttle = 0.0;
        self.last_braking = false;
        self.last_handbrake = false;
        self.last_walk_speed = 0.0;

        // Initial automatic road spawn as soon as the first tiles load
        if self.needs_initial_spawn && traffic.has_roads() {
            let _ = self.place_on_nearest_road(-325.0, -1260.0, heights, traffic);
        }

        // Update interaction prompt for nearby vehicles while walking
        if self.mode == PlayerMode::Walking {
            let my_d = if self.car.present { self.car.pos.distance(self.walk_pos) } else { 999.0 };
            let ai_near = traffic.peek_nearest_car(self.walk_pos, 9.5);
            if my_d <= 8.5 && my_d <= ai_near.map(|a| a.0).unwrap_or(999.0) {
                self.nearby_car_prompt = Some(format!("[F] Araca Bin — {}", self.spec().name));
            } else if let Some((_, k)) = ai_near {
                let name = CAR_CATALOG[(k as usize) % CAR_CATALOG.len()].name;
                self.nearby_car_prompt = Some(format!("[F] Trafik Aracina Bin — {}", name));
            } else {
                self.nearby_car_prompt = None;
            }
        } else {
            self.nearby_car_prompt = None;
        }

        match self.mode {
            PlayerMode::Driving => self.update_driving(dt, keys, heights, traffic, collision, camera),
            PlayerMode::Walking => self.update_walking(dt, keys, heights, traffic, collision, camera),
            PlayerMode::FreeCam => self.update_freecam(dt, keys, fly_speed, camera),
        }
    }

    fn update_driving(
        &mut self,
        dt: f32,
        keys: &HashSet<KeyCode>,
        heights: &HashMap<(i32, i32), Vec<f32>>,
        traffic: &TrafficSim,
        collision: &CollisionWorld,
        camera: &mut Camera,
    ) {
        let spec = self.spec();
        let throttle = keys.contains(&KeyCode::KeyW) || keys.contains(&KeyCode::ArrowUp);
        let brake_rev = keys.contains(&KeyCode::KeyS) || keys.contains(&KeyCode::ArrowDown);
        let left_k = keys.contains(&KeyCode::KeyA) || keys.contains(&KeyCode::ArrowLeft);
        let right_k = keys.contains(&KeyCode::KeyD) || keys.contains(&KeyCode::ArrowRight);
        let handbrake = keys.contains(&KeyCode::Space);
        let boost = keys.contains(&KeyCode::ShiftLeft) || keys.contains(&KeyCode::ShiftRight);

        self.last_throttle = if throttle { if boost { 1.0 } else { 0.85 } } else if brake_rev && self.car.speed < -0.2 { 0.5 } else { 0.0 };
        self.last_braking = brake_rev && self.car.speed > 0.5;
        self.last_handbrake = handbrake;

        let vmax = if boost { spec.vmax_ms * 1.25 } else { spec.vmax_ms };
        let accel = if boost { spec.accel * 1.45 } else { spec.accel };

        if handbrake {
            let dec = 22.0 * dt;
            if self.car.speed.abs() <= dec {
                self.car.speed = 0.0;
            } else {
                self.car.speed -= self.car.speed.signum() * dec;
            }
        } else if throttle {
            if self.car.speed < -0.5 {
                self.car.speed = (self.car.speed + 24.0 * dt).min(0.0);
            } else {
                let frac = (1.0 - (self.car.speed / vmax).clamp(0.0, 1.0)).max(0.12);
                self.car.speed = (self.car.speed + accel * frac * dt).min(vmax);
            }
        } else if brake_rev {
            if self.car.speed > 0.5 {
                self.car.speed = (self.car.speed - 25.0 * dt).max(0.0);
            } else {
                self.car.speed = (self.car.speed - 9.0 * dt).max(-13.5);
            }
        } else {
            // Natural rolling & aerodynamic drag
            let drag = (2.6 + self.car.speed.abs() * 0.14) * dt;
            if self.car.speed.abs() <= drag {
                self.car.speed = 0.0;
            } else {
                self.car.speed -= self.car.speed.signum() * drag;
            }
        }

        // Smooth speed-sensitive steering
        let steer_in = (if left_k { 1.0 } else { 0.0 }) - (if right_k { 1.0 } else { 0.0 });
        let steer_lerp = if steer_in != 0.0 { (dt * 9.0).min(1.0) } else { (dt * 12.0).min(1.0) };
        self.car.steer += (steer_in - self.car.steer) * steer_lerp;

        let spd_abs = self.car.speed.abs();
        if spd_abs > 0.15 {
            let turn_factor = (spd_abs / 5.0).min(1.0) * (1.0 / (1.0 + spd_abs * 0.022));
            let hb_mul = if handbrake { 1.45 } else { 1.0 };
            let dir_sign = if self.car.speed >= 0.0 { 1.0 } else { -1.0 };
            self.car.heading += self.car.steer * spec.steer_rate * turn_factor * hb_mul * dir_sign * dt;
        }

        // Integrate horizontal motion
        let fwd = Vec3::new(self.car.heading.sin(), 0.0, self.car.heading.cos());
        let mut next_x = self.car.pos.x + fwd.x * self.car.speed * dt;
        let mut next_z = self.car.pos.z + fwd.z * self.car.speed * dt;

        // Soft bumper collision with live AI traffic cars
        for other in traffic.spawns() {
            let dx = next_x - other.pos[0];
            let dz = next_z - other.pos[2];
            let dy = (self.car.pos.y - other.pos[1]).abs();
            if dy < 2.2 {
                let d2 = dx * dx + dz * dz;
                let min_r = 3.2_f32;
                if d2 > 1e-4 && d2 < min_r * min_r {
                    let d = d2.sqrt();
                    let push = (min_r - d) * 0.65;
                    next_x += (dx / d) * push;
                    next_z += (dz / d) * push;
                    self.car.speed *= 0.65;
                }
            }
        }

        // Real 2D polygon building collision (OBB + smooth wall slide, respects bridge height!)
        let vel = fwd * self.car.speed;
        let contact = collision.resolve_vehicle_with_velocity(
            Vec3::new(next_x, self.car.pos.y, next_z),
            self.car.heading,
            0.95,
            2.20,
            vel,
        );
        if contact.impact > 0.0 || contact.normal != Vec3::ZERO {
            next_x = contact.pos.x;
            next_z = contact.pos.z;
            self.car.speed = contact.velocity.dot(fwd);
        }

        let (surf_y, is_water) = Self::sample_surface(next_x, next_z, self.car.pos.y, heights, traffic);
        if is_water {
            // Shore boundary: keep car safely on dry land/bridge instead of plunging into the Bosphorus
            self.car.speed *= -0.25;
        } else {
            self.car.pos.x = next_x;
            self.car.pos.z = next_z;
            let target_y = surf_y + 0.02;
            self.car.pos.y += (target_y - self.car.pos.y) * (dt * 18.0).min(1.0);
        }

        // Compute realistic front-to-rear slope pitch
        let front_pt = self.car.pos + fwd * 1.9;
        let rear_pt = self.car.pos - fwd * 1.9;
        let (fy, fw) = Self::sample_surface(front_pt.x, front_pt.z, self.car.pos.y, heights, traffic);
        let (ry, rw) = Self::sample_surface(rear_pt.x, rear_pt.z, self.car.pos.y, heights, traffic);
        let target_pitch = if !fw && !rw {
            (fy - ry).atan2(3.8).clamp(-0.34, 0.34)
        } else {
            0.0
        };
        self.car.pitch += (target_pitch - self.car.pitch) * (dt * 10.0).min(1.0);

        // Gently recenter orbit camera behind car when moving & not dragging mouse
        self.cam_orbit_idle += dt;
        if self.cam_orbit_idle > 1.2 && self.car.speed > 2.5 {
            self.cam_orbit_yaw *= (1.0 - dt * 2.4).max(0.0);
        }

        // Update Camera for current DriveCamMode
        match self.drive_cam {
            DriveCamMode::Chase | DriveCamMode::FarChase => {
                let (dist, height, look_h) = if self.drive_cam == DriveCamMode::Chase {
                    (7.4 + (spd_abs * 0.045).min(2.2), 2.55, 1.35)
                } else {
                    (11.8 + (spd_abs * 0.06).min(3.0), 4.25, 1.55)
                };
                let yaw = self.car.heading + self.cam_orbit_yaw;
                let cp = self.cam_orbit_pitch.clamp(-0.15, 0.80);
                let back = Vec3::new(-yaw.sin() * cp.cos(), cp.sin(), -yaw.cos() * cp.cos());
                let desired = self.car.pos + Vec3::Y * height + back * dist;
                let (ground_cam, _) = Self::sample_surface(desired.x, desired.z, desired.y, heights, traffic);
                let clamped = Vec3::new(desired.x, desired.y.max(ground_cam + 0.9), desired.z);
                if !self.cam_smooth_init {
                    self.cam_smooth_pos = clamped;
                    self.cam_smooth_init = true;
                } else {
                    let k = (dt * 11.0).min(1.0);
                    self.cam_smooth_pos += (clamped - self.cam_smooth_pos) * k;
                }
                let look_target = self.car.pos + Vec3::Y * look_h + fwd * 3.0;
                let d = look_target - self.cam_smooth_pos;
                camera.pos = self.cam_smooth_pos;
                camera.yaw = d.x.atan2(d.z);
                camera.pitch = d.y.atan2(d.x.hypot(d.z).max(1e-4)).clamp(-1.4, 1.4);
            }
            DriveCamMode::Cockpit => {
                let driver_pos = self.car.pos + fwd * 0.48 + Vec3::Y * 1.28;
                camera.pos = driver_pos;
                let head_yaw = self.car.heading + self.cam_orbit_yaw.clamp(-1.35, 1.35);
                let head_pitch = (self.car.pitch * 0.75 - (self.cam_orbit_pitch - 0.16)).clamp(-0.6, 0.6);
                camera.yaw = head_yaw;
                camera.pitch = head_pitch;
            }
        }
    }

    fn update_walking(
        &mut self,
        dt: f32,
        keys: &HashSet<KeyCode>,
        heights: &HashMap<(i32, i32), Vec<f32>>,
        traffic: &TrafficSim,
        collision: &CollisionWorld,
        camera: &mut Camera,
    ) {
        // Optional arrow-key turning for keyboard-only convenience
        let turn_l = keys.contains(&KeyCode::ArrowLeft);
        let turn_r = keys.contains(&KeyCode::ArrowRight);
        if turn_l { self.walk_yaw += 2.2 * dt; }
        if turn_r { self.walk_yaw -= 2.2 * dt; }

        let fwd = Vec3::new(self.walk_yaw.sin(), 0.0, self.walk_yaw.cos());
        let right = Vec3::new(-self.walk_yaw.cos(), 0.0, self.walk_yaw.sin());
        let mut mv = Vec3::ZERO;
        if keys.contains(&KeyCode::KeyW) || keys.contains(&KeyCode::ArrowUp) { mv += fwd; }
        if keys.contains(&KeyCode::KeyS) || keys.contains(&KeyCode::ArrowDown) { mv -= fwd; }
        if keys.contains(&KeyCode::KeyD) { mv += right; }
        if keys.contains(&KeyCode::KeyA) { mv -= right; }

        let sprint = keys.contains(&KeyCode::ShiftLeft) || keys.contains(&KeyCode::ShiftRight);
        let walk_spd = if sprint { 10.2 } else { 4.8 };

        if mv.length_squared() > 0.0 {
            let step = mv.normalize() * walk_spd * dt;
            let desired = Vec3::new(self.walk_pos.x + step.x, self.walk_pos.y, self.walk_pos.z + step.z);
            let (slid, _, _) = collision.resolve_circle(desired, 0.48);
            let (_, is_water) = Self::sample_surface(slid.x, slid.z, self.walk_pos.y, heights, traffic);
            if !is_water {
                let moved = (slid.x - self.walk_pos.x).hypot(slid.z - self.walk_pos.z) / dt.max(1e-4);
                self.walk_pos.x = slid.x;
                self.walk_pos.z = slid.z;
                if self.on_ground {
                    self.last_walk_speed = moved;
                }
            }
        }

        // Jump & gravity
        if keys.contains(&KeyCode::Space) && self.on_ground {
            self.walk_vy = 6.6;
            self.on_ground = false;
        }
        self.walk_vy -= 18.5 * dt;
        self.walk_pos.y += self.walk_vy * dt;

        let (surf_y, is_water) = Self::sample_surface(self.walk_pos.x, self.walk_pos.z, self.walk_pos.y, heights, traffic);
        let floor_y = if is_water { 0.3 } else { surf_y };
        if self.walk_pos.y <= floor_y + 0.05 {
            self.walk_pos.y = floor_y;
            self.walk_vy = 0.0;
            self.on_ground = true;
        } else if self.on_ground && (self.walk_pos.y - floor_y).abs() < 1.2 {
            // Smoothly follow downhill slopes/ramps without mini-falling
            self.walk_pos.y = floor_y;
            self.walk_vy = 0.0;
        }

        // 1st-person eye height with subtle walk head-bob
        let bob = if self.on_ground && mv.length_squared() > 0.0 {
            let freq = if sprint { 13.0 } else { 8.5 };
            ((self.walk_pos.x + self.walk_pos.z) * freq * 0.28).sin() * 0.045
        } else {
            0.0
        };
        camera.pos = self.walk_pos + Vec3::Y * (1.72 + bob);
        camera.yaw = self.walk_yaw;
        camera.pitch = self.walk_pitch;
    }

    fn update_freecam(&self, dt: f32, keys: &HashSet<KeyCode>, fly_speed: f32, camera: &mut Camera) {
        let boost = if keys.contains(&KeyCode::ShiftLeft) || keys.contains(&KeyCode::ShiftRight) {
            fly_speed * 3.4
        } else if keys.contains(&KeyCode::ControlLeft) {
            fly_speed * 0.3
        } else {
            fly_speed
        };
        let mut mv = Vec3::ZERO;
        let fwd = camera.forward();
        let right = camera.right();
        if keys.contains(&KeyCode::KeyW) { mv += fwd; }
        if keys.contains(&KeyCode::KeyS) { mv -= fwd; }
        if keys.contains(&KeyCode::KeyD) { mv += right; }
        if keys.contains(&KeyCode::KeyA) { mv -= right; }
        if keys.contains(&KeyCode::Space) || keys.contains(&KeyCode::KeyE) { mv += Vec3::Y; }
        if keys.contains(&KeyCode::KeyQ) { mv -= Vec3::Y; }
        if mv.length_squared() > 0.0 {
            camera.pos += mv.normalize() * boost * dt;
            camera.pos.y = camera.pos.y.max(2.0);
        }
    }

    /// Position of the player (car or pedestrian) so AI traffic brakes when the player is ahead!
    pub fn obstacle_pos(&self) -> Option<Vec3> {
        match self.mode {
            PlayerMode::Driving => Some(self.car.pos),
            PlayerMode::Walking => Some(self.walk_pos),
            PlayerMode::FreeCam => None,
        }
    }

    /// Whether the player's own vehicle should be rendered in the 3D scene this frame.
    pub fn visible_car_spawn(&self) -> Option<CarSpawn> {
        if !self.car.present {
            return None;
        }
        if self.mode == PlayerMode::Driving && self.drive_cam == DriveCamMode::Cockpit {
            return None; // Don't clip inside car roof in 1st-person cockpit view
        }
        Some(self.car.as_spawn())
    }
}
