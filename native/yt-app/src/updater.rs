use serde::Deserialize;
use std::io::{Read, Write};
use std::sync::mpsc::Sender;

pub const APP_VERSION: &str = match option_env!("YT_APP_VERSION") {
    Some(v) => v,
    None => env!("CARGO_PKG_VERSION"),
};
pub const GITHUB_REPO: &str = "Cqxet/yeditepe-istanbul-releases";
pub const ASSETS_ZIP_URL: &str =
    "https://github.com/Cqxet/yeditepe-istanbul-releases/releases/download/assets-v1/istanbul-data.zip";

#[derive(Clone, Debug)]
pub struct ReleaseInfo {
    pub tag_name: String,
    pub name: String,
    pub published_at: String,
    pub body: String,
    pub html_url: String,
    /// Public browser URL (or API asset URL for private repos with Bearer token)
    pub exe_url: Option<String>,
    pub exe_api_url: Option<String>,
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
    url: String,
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

fn parse_build_num(tag: &str) -> u32 {
    tag.split("-build.")
        .nth(1)
        .and_then(|s| s.parse::<u32>().ok())
        .unwrap_or(0)
}

pub fn is_newer_version(remote_tag: &str, local_ver: &str) -> bool {
    let rc = remote_tag.trim().trim_start_matches('v').trim_start_matches('V');
    let lc = local_ver.trim().trim_start_matches('v').trim_start_matches('V');
    if rc == lc {
        return false;
    }
    let r = normalize_ver(rc);
    let l = normalize_ver(lc);
    let n = r.len().max(l.len());
    for i in 0..n {
        let rv = *r.get(i).unwrap_or(&0);
        let lv = *l.get(i).unwrap_or(&0);
        if rv != lv {
            return rv > lv;
        }
    }
    parse_build_num(rc) > parse_build_num(lc)
}

pub fn check_releases_async(token: Option<String>, tx: Sender<UpdateMsg>) {
    std::thread::spawn(move || {
        let url = format!("https://api.github.com/repos/{}/releases?per_page=20", GITHUB_REPO);
        let has_token = token.as_deref().is_some_and(|t| !t.is_empty());
        let mut req = ureq::get(&url)
            .set("User-Agent", &format!("YediTepe-Istanbul-Native/{}", APP_VERSION))
            .set("Accept", "application/vnd.github+json");
        if let Some(ref tok) = token {
            req = req.set("Authorization", &format!("Bearer {}", tok));
        }

        let msg = match req.call() {
            Ok(resp) => match resp.into_json::<Vec<GhRelease>>() {
                Ok(list) => {
                    let releases: Vec<ReleaseInfo> = list
                        .into_iter()
                        .filter(|r| !r.draft && !r.tag_name.to_lowercase().starts_with("assets-"))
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
                                exe_api_url: exe_asset.map(|a| a.url.clone()),
                                exe_size: exe_asset.map(|a| a.size).unwrap_or(0),
                                prerelease: r.prerelease,
                            }
                        })
                        .collect();
                    UpdateMsg::Checked(Ok(releases))
                }
                Err(e) => UpdateMsg::Checked(Err(format!("Surum verisi okunamadi: {}", e))),
            },
            Err(ureq::Error::Status(404, _)) => {
                let _ = has_token;
                UpdateMsg::Checked(Err("Surum deposuna ulasilamadi (henuz surum yayinlanmamis olabilir)".into()))
            }
            Err(ureq::Error::Status(403, _)) => {
                UpdateMsg::Checked(Err("GitHub API istek limiti doldu, biraz sonra tekrar dene".into()))
            }
            Err(ureq::Error::Status(401, _)) => {
                UpdateMsg::Checked(Err("GitHub kimlik dogrulama hatasi".into()))
            }
            Err(e) => UpdateMsg::Checked(Err(format!("Ag hatasi: {}", e))),
        };
        let _ = tx.send(msg);
    });
}

/// Download target release `.exe` (supports Private repos via GitHub Asset API + Bearer token) and self-swap on Windows.
pub fn download_and_install_async(
    public_url: String,
    api_url: Option<String>,
    token: Option<String>,
    tag: String,
    total_hint: u64,
    tx: Sender<UpdateMsg>,
) {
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

        // Private repos require GitHub's asset API endpoint with Accept: application/octet-stream + Bearer token.
        // GitHub responds with a 302 redirect to a signed CDN URL; follow it WITHOUT the Authorization header
        // so the CDN doesn't reject dual authentication.
        let ua = format!("YediTepe-Istanbul-Native/{}", APP_VERSION);
        let use_api = token.is_some() && api_url.is_some();
        let resp = if use_api {
            let no_redir = ureq::AgentBuilder::new().redirects(0).build();
            let mut req = no_redir
                .get(&api_url.unwrap())
                .set("User-Agent", &ua)
                .set("Accept", "application/octet-stream");
            if let Some(ref tok) = token {
                req = req.set("Authorization", &format!("Bearer {}", tok));
            }
            match req.call() {
                Ok(r) if (300..400).contains(&r.status()) => {
                    if let Some(loc) = r.header("Location") {
                        match ureq::get(loc).set("User-Agent", &ua).call() {
                            Ok(r2) => r2,
                            Err(e) => {
                                let _ = tx.send(UpdateMsg::DownloadFinished(Err(format!("Indirme hatasi: {}", e))));
                                return;
                            }
                        }
                    } else {
                        let _ = tx.send(UpdateMsg::DownloadFinished(Err("Yonlendirme adresi alinamadi".into())));
                        return;
                    }
                }
                Ok(r) => r,
                Err(e) => {
                    let _ = tx.send(UpdateMsg::DownloadFinished(Err(format!("Indirme hatasi: {}", e))));
                    return;
                }
            }
        } else {
            match ureq::get(&public_url).set("User-Agent", &ua).call() {
                Ok(r) => r,
                Err(e) => {
                    let _ = tx.send(UpdateMsg::DownloadFinished(Err(format!("Indirme hatasi: {}", e))));
                    return;
                }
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
