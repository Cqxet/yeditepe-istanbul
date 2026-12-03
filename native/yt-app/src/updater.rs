use serde::Deserialize;
use std::io::{Read, Write};
use std::sync::mpsc::Sender;

pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const GITHUB_REPO: &str = "Cqxet/yeditepe-istanbul";

#[derive(Clone, Debug)]
pub struct ReleaseInfo {
    pub tag_name: String,
    pub name: String,
    pub published_at: String,
    pub body: String,
    pub html_url: String,
    pub exe_url: Option<String>,
    pub exe_size: u64,
    pub prerelease: bool,
}

#[derive(Clone, Debug)]
pub enum UpdateMsg {
    Checked(Result<Vec<ReleaseInfo>, String>),
    DownloadProgress(f32, String),
    DownloadFinished(Result<String, String>),
}

#[derive(Deserialize)]
struct GhAsset {
    name: String,
    browser_download_url: String,
    size: u64,
}

#[derive(Deserialize)]
struct GhRelease {
    tag_name: String,
    name: Option<String>,
    published_at: Option<String>,
    body: Option<String>,
    html_url: String,
    #[serde(default)]
    prerelease: bool,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    assets: Vec<GhAsset>,
}

pub fn normalize_ver(tag: &str) -> Vec<u32> {
    let clean = tag.trim().trim_start_matches('v').trim_start_matches('V');
    let main = clean.split('-').next().unwrap_or(clean);
    main.split('.').map(|p| p.parse::<u32>().unwrap_or(0)).collect()
}

pub fn is_newer_version(remote_tag: &str, local_ver: &str) -> bool {
    let r = normalize_ver(remote_tag);
    let l = normalize_ver(local_ver);
    let n = r.len().max(l.len());
    for i in 0..n {
        let rv = *r.get(i).unwrap_or(&0);
        let lv = *l.get(i).unwrap_or(&0);
        if rv != lv {
            return rv > lv;
        }
    }
    // If semver matches but remote has a higher `-build.N` suffix than local (which has none), treat as newer
    if remote_tag.contains("-build.") && !local_ver.contains("-build.") {
        return true;
    }
    false
}

pub fn check_releases_async(tx: Sender<UpdateMsg>) {
    std::thread::spawn(move || {
        let url = format!("https://api.github.com/repos/{}/releases?per_page=20", GITHUB_REPO);
        let res = ureq::get(&url)
            .set("User-Agent", &format!("YediTepe-Istanbul-Native/{}", APP_VERSION))
            .set("Accept", "application/vnd.github+json")
            .call();

        let msg = match res {
            Ok(resp) => match resp.into_json::<Vec<GhRelease>>() {
                Ok(list) => {
                    let releases: Vec<ReleaseInfo> = list
                        .into_iter()
                        .filter(|r| !r.draft)
                        .map(|r| {
                            let exe_asset = r
                                .assets
                                .iter()
                                .find(|a| a.name.to_lowercase().ends_with(".exe"));
                            ReleaseInfo {
                                tag_name: r.tag_name.clone(),
                                name: r.name.filter(|s| !s.trim().is_empty()).unwrap_or(r.tag_name),
                                published_at: r
                                    .published_at
                                    .unwrap_or_default()
                                    .split('T')
                                    .next()
                                    .unwrap_or("")
                                    .to_string(),
                                body: r.body.unwrap_or_default(),
                                html_url: r.html_url,
                                exe_url: exe_asset.map(|a| a.browser_download_url.clone()),
                                exe_size: exe_asset.map(|a| a.size).unwrap_or(0),
                                prerelease: r.prerelease,
                            }
                        })
                        .collect();
                    UpdateMsg::Checked(Ok(releases))
                }
                Err(e) => UpdateMsg::Checked(Err(format!("JSON okunamadi: {}", e))),
            },
            Err(e) => UpdateMsg::Checked(Err(format!("GitHub baglanti hatasi: {}", e))),
        };
        let _ = tx.send(msg);
    });
}

/// Download target release `.exe` beside current executable and launch a safe Windows self-swap script.
pub fn download_and_install_async(url: String, tag: String, total_hint: u64, tx: Sender<UpdateMsg>) {
    std::thread::spawn(move || {
        let exe_path = match std::env::current_exe() {
            Ok(p) => p,
            Err(e) => {
                let _ = tx.send(UpdateMsg::DownloadFinished(Err(format!("Exe yolu alinamadi: {}", e))));
                return;
            }
        };
        let new_path = exe_path.with_extension("exe.new");
        let _ = tx.send(UpdateMsg::DownloadProgress(0.02, format!("{} indiriliyor...", tag)));

        let resp = match ureq::get(&url)
            .set("User-Agent", &format!("YediTepe-Istanbul-Native/{}", APP_VERSION))
            .call()
        {
            Ok(r) => r,
            Err(e) => {
                let _ = tx.send(UpdateMsg::DownloadFinished(Err(format!("Indirme hatasi: {}", e))));
                return;
            }
        };

        let total = resp
            .header("Content-Length")
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(total_hint);

        let mut file = match std::fs::File::create(&new_path) {
            Ok(f) => f,
            Err(e) => {
                let _ = tx.send(UpdateMsg::DownloadFinished(Err(format!("Dosya yazilamadi: {}", e))));
                return;
            }
        };

        let mut reader = resp.into_reader();
        let mut buf = [0u8; 65536];
        let mut written = 0u64;
        loop {
            match reader.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    if let Err(e) = file.write_all(&buf[..n]) {
                        let _ = tx.send(UpdateMsg::DownloadFinished(Err(format!("Yazma hatasi: {}", e))));
                        return;
                    }
                    written += n as u64;
                    let pct = if total > 0 {
                        (written as f32 / total as f32).clamp(0.0, 0.99)
                    } else {
                        0.5
                    };
                    let _ = tx.send(UpdateMsg::DownloadProgress(
                        pct,
                        format!("{} indiriliyor... {:.1} MB", tag, written as f64 / (1024.0 * 1024.0)),
                    ));
                }
                Err(e) => {
                    let _ = tx.send(UpdateMsg::DownloadFinished(Err(format!("Ag okuma hatasi: {}", e))));
                    return;
                }
            }
        }
        drop(file);

        // Windows self-updater script: waits for current process to exit, swaps exe, relaunches.
        let bat_path = exe_path.with_file_name("yt_apply_update.bat");
        let bat_body = format!(
            "@echo off\r\n\
             timeout /t 2 /nobreak >nul\r\n\
             move /y \"{}\" \"{}\" >nul\r\n\
             start \"\" \"{}\"\r\n\
             del \"%~f0\"\r\n",
            new_path.display(),
            exe_path.display(),
            exe_path.display()
        );
        if let Err(e) = std::fs::write(&bat_path, bat_body) {
            let _ = tx.send(UpdateMsg::DownloadFinished(Err(format!("Guncelleyici olusturulamadi: {}", e))));
            return;
        }

        let spawn_res = std::process::Command::new("cmd")
            .args(["/C", "start", "", "/min", &bat_path.to_string_lossy()])
            .spawn();
        match spawn_res {
            Ok(_) => {
                let _ = tx.send(UpdateMsg::DownloadFinished(Ok(format!(
                    "{} hazir — uygulama yeniden baslatiliyor...",
                    tag
                ))));
            }
            Err(e) => {
                let _ = tx.send(UpdateMsg::DownloadFinished(Err(format!("Guncelleme baslatilamadi: {}", e))));
            }
        }
    });
}
