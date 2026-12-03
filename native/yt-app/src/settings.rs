use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use yt_render::{Quality, RenderOptions};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct AppSettings {
    pub quality: String, // "high" | "medium" | "low"
    pub shadows: bool,
    pub ao: bool,
    pub ssr: bool,
    pub bloom: bool,
    pub fxaa: bool,
    pub tile_radius: i32,
    pub far_density: f32,
    pub fov: f32,
    pub vsync: bool,
    pub fullscreen: bool,
    pub tod_idx: usize,
    pub mouse_sens: f32,
    pub invert_y: bool,
    pub fly_speed: f32,
    pub auto_update: bool,
    pub show_hud_stats: bool,
    pub github_token: String,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            quality: "high".to_string(),
            shadows: true,
            ao: true,
            ssr: true,
            bloom: true,
            fxaa: true,
            tile_radius: 2,
            far_density: 1.0,
            fov: 65.0,
            vsync: false,
            fullscreen: false,
            tod_idx: 0, // Gun Batimi
            mouse_sens: 1.0,
            invert_y: false,
            fly_speed: 65.0,
            auto_update: true,
            show_hud_stats: true,
            github_token: String::new(),
        }
    }
}

impl AppSettings {
    pub fn effective_github_token(&self) -> Option<String> {
        let t = self.github_token.trim();
        if !t.is_empty() {
            return Some(t.to_string());
        }
        std::env::var("YT_GITHUB_TOKEN")
            .or_else(|_| std::env::var("GITHUB_TOKEN"))
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    }
    pub fn quality_enum(&self) -> Quality {
        match self.quality.as_str() {
            "medium" => Quality::Medium,
            "low" => Quality::Low,
            _ => Quality::High,
        }
    }

    pub fn apply_preset(&mut self, q: Quality) {
        self.quality = match q {
            Quality::High => "high",
            Quality::Medium => "medium",
            Quality::Low => "low",
        }
        .to_string();
        let o = RenderOptions::from_quality(q);
        self.shadows = o.shadows;
        self.ao = o.ao;
        self.ssr = o.ssr;
        self.bloom = o.bloom;
        self.fxaa = o.fxaa;
        self.tile_radius = o.tile_radius;
        self.far_density = o.far_density;
    }

    pub fn to_render_options(&self) -> RenderOptions {
        RenderOptions {
            shadows: self.shadows,
            ao: self.ao,
            ssr: self.ssr,
            bloom: self.bloom,
            fxaa: self.fxaa,
            tile_radius: self.tile_radius.clamp(1, 2),
            far_density: self.far_density.clamp(0.2, 1.0),
        }
    }

    pub fn config_path() -> PathBuf {
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                return dir.join("yt-settings.json");
            }
        }
        PathBuf::from("yt-settings.json")
    }

    pub fn load() -> Self {
        let path = Self::config_path();
        if let Ok(text) = std::fs::read_to_string(&path) {
            if let Ok(s) = serde_json::from_str::<Self>(&text) {
                return s;
            }
        }
        Self::default()
    }

    pub fn save(&self) {
        let path = Self::config_path();
        if let Ok(json) = serde_json::to_string_pretty(self) {
            let _ = std::fs::write(path, json);
        }
    }
}
