//! Manual GitHub Releases update checker and verified NSIS installer launcher.
//!
//! Never polls in the background: checks run only when the user clicks "Check for
//! updates" in Settings -> About. All requests target fixed GitHub hosts over
//! HTTPS with strict redirect validation and bounded reads.

use serde::Serialize;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::Emitter;
use url::Url;

const RELEASES_API_URL: &str =
    "https://api.github.com/repos/dkj-duan/dynamic-Island/releases/latest";
const RELEASE_PAGE_PREFIX: &str = "https://github.com/dkj-duan/dynamic-Island/releases";
const DOWNLOAD_PREFIX: &str = "https://github.com/dkj-duan/dynamic-Island/releases/download/";
const MAX_API_BYTES: usize = 256 * 1024;
const MAX_INSTALLER_BYTES: u64 = 150 * 1024 * 1024;
const MAX_REDIRECTS: usize = 5;

static DOWNLOADING: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub release_url: String,
    pub download_url: Option<String>,
    pub asset_name: Option<String>,
    pub asset_size: Option<u64>,
    pub notes: String,
    pub published_at: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateDownloadProgress {
    downloaded: u64,
    total: Option<u64>,
}

pub fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let trimmed = raw.trim().strip_prefix(['v', 'V']).unwrap_or(raw.trim());
    let mut parts = trimmed.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next()?.parse::<u64>().ok()?;
    let patch = parts.next()?.parse::<u64>().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

pub fn is_newer(latest: &str, current: &str) -> bool {
    match (parse_semver(latest), parse_semver(current)) {
        (Some(next), Some(curr)) => next > curr,
        _ => false,
    }
}

pub fn is_trusted_release_page(url: &str) -> bool {
    url.starts_with(RELEASE_PAGE_PREFIX)
        && Url::parse(url).is_ok_and(|parsed| {
            parsed.scheme() == "https" && parsed.host_str() == Some("github.com")
        })
}

pub fn is_trusted_download_url(url: &str) -> bool {
    url.starts_with(DOWNLOAD_PREFIX)
        && Url::parse(url).is_ok_and(|parsed| {
            parsed.scheme() == "https" && parsed.host_str() == Some("github.com")
        })
}

pub fn is_trusted_redirect_url(url: &str) -> bool {
    Url::parse(url).is_ok_and(|parsed| {
        if parsed.scheme() != "https" {
            return false;
        }
        match parsed.host_str() {
            Some("github.com") => true,
            Some(host) => host.ends_with(".githubusercontent.com") && host.len() > 22,
            None => false,
        }
    })
}

pub fn safe_installer_name(name: &str) -> Option<String> {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || trimmed.len() > 128
        || !trimmed.to_ascii_lowercase().ends_with(".exe")
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
        || trimmed.chars().any(|ch| ch.is_control() || ch == ':')
    {
        return None;
    }
    Some(trimmed.to_string())
}

fn trim_notes(body: &str) -> String {
    let cleaned = body.trim();
    if cleaned.chars().count() <= 600 {
        cleaned.to_string()
    } else {
        let head: String = cleaned.chars().take(600).collect();
        format!("{head}…")
    }
}

fn parse_release_payload(
    current_version: &str,
    payload: &serde_json::Value,
) -> Result<UpdateInfo, String> {
    let tag = payload["tag_name"]
        .as_str()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or("未获取到有效版本信息")?;
    let latest_version = tag.strip_prefix(['v', 'V']).unwrap_or(tag).to_string();
    if parse_semver(&latest_version).is_none() {
        return Err("发布版本号格式无效".into());
    }
    let release_url = payload["html_url"]
        .as_str()
        .filter(|url| is_trusted_release_page(url))
        .unwrap_or(RELEASE_PAGE_PREFIX)
        .to_string();

    let assets = payload["assets"].as_array();
    let chosen_asset = assets.and_then(|list| {
        list.iter()
            .find(|item| {
                item["name"]
                    .as_str()
                    .is_some_and(|name| name.to_ascii_lowercase().ends_with("-setup.exe"))
            })
            .or_else(|| {
                list.iter().find(|item| {
                    item["name"]
                        .as_str()
                        .is_some_and(|name| name.to_ascii_lowercase().ends_with(".exe"))
                })
            })
    });

    let (download_url, asset_name, asset_size) = match chosen_asset {
        Some(asset) => {
            let url = asset["browser_download_url"]
                .as_str()
                .filter(|url| is_trusted_download_url(url))
                .map(ToString::to_string);
            let name = asset["name"].as_str().and_then(safe_installer_name);
            let size = asset["size"]
                .as_u64()
                .filter(|bytes| *bytes > 0 && *bytes <= MAX_INSTALLER_BYTES);
            if url.is_some() && name.is_some() {
                (url, name, size)
            } else {
                (None, None, None)
            }
        }
        None => (None, None, None),
    };

    let notes = payload["body"].as_str().map(trim_notes).unwrap_or_default();
    let published_at = payload["published_at"]
        .as_str()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string);

    Ok(UpdateInfo {
        current_version: current_version.to_string(),
        has_update: is_newer(&latest_version, current_version),
        latest_version,
        release_url,
        download_url,
        asset_name,
        asset_size,
        notes,
        published_at,
    })
}

fn fetch_latest_release(current_version: &str) -> Result<UpdateInfo, String> {
    let agent = crate::http::agent()?;
    let user_agent = format!("dynamic-island/{current_version}");
    let response = match agent
        .get(RELEASES_API_URL)
        .timeout(Duration::from_secs(10))
        .set("Accept", "application/vnd.github+json")
        .set("User-Agent", &user_agent)
        .call()
    {
        Ok(resp) => resp,
        Err(ureq::Error::Status(404, _)) => {
            return Ok(UpdateInfo {
                current_version: current_version.to_string(),
                latest_version: current_version.to_string(),
                has_update: false,
                release_url: RELEASE_PAGE_PREFIX.to_string(),
                download_url: None,
                asset_name: None,
                asset_size: None,
                notes: String::new(),
                published_at: None,
            });
        }
        Err(ureq::Error::Status(403, _)) => {
            return Err("GitHub 接口请求受限，请稍后再试".into());
        }
        Err(_) => {
            return Err("无法连接 GitHub 检查更新，请检查网络".into());
        }
    };

    let mut bytes = Vec::new();
    response
        .into_reader()
        .take(MAX_API_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "读取更新响应失败")?;
    if bytes.len() > MAX_API_BYTES {
        return Err("更新响应体积超出限制".into());
    }
    let payload: serde_json::Value =
        serde_json::from_slice(&bytes).map_err(|_| "更新响应格式无效")?;
    parse_release_payload(current_version, &payload)
}

fn follow_trusted_download(initial_url: &str, user_agent: &str) -> Result<ureq::Response, String> {
    if !is_trusted_download_url(initial_url) {
        return Err("更新下载地址不在受信任范围内".into());
    }
    let agent = crate::http::agent()?;
    let mut current = initial_url.to_string();
    for _ in 0..=MAX_REDIRECTS {
        let response = agent
            .get(&current)
            .timeout(Duration::from_secs(60))
            .set("User-Agent", user_agent)
            .call()
            .map_err(|_| "下载安装包失败，请检查网络后重试")?;
        if (300..400).contains(&response.status()) {
            let location = response.header("location").ok_or("更新重定向地址缺失")?;
            let resolved = Url::parse(&current)
                .and_then(|base| base.join(location))
                .map(|url| url.to_string())
                .map_err(|_| "更新重定向地址无效")?;
            if !is_trusted_redirect_url(&resolved) {
                return Err("已拒绝不受信任的更新重定向地址".into());
            }
            current = resolved;
            continue;
        }
        return Ok(response);
    }
    Err("更新下载重定向次数过多".into())
}

fn download_installer(
    app: &tauri::AppHandle,
    download_url: &str,
    asset_name: &str,
    current_version: &str,
) -> Result<PathBuf, String> {
    let safe_name = safe_installer_name(asset_name).ok_or("安装包文件名无效")?;
    let user_agent = format!("dynamic-island/{current_version}");
    let response = follow_trusted_download(download_url, &user_agent)?;
    let total = response
        .header("content-length")
        .and_then(|value| value.parse::<u64>().ok())
        .filter(|bytes| *bytes > 0 && *bytes <= MAX_INSTALLER_BYTES);
    if response
        .header("content-length")
        .and_then(|value| value.parse::<u64>().ok())
        .is_some_and(|bytes| bytes > MAX_INSTALLER_BYTES)
    {
        return Err("安装包体积超出安全限制".into());
    }

    let dir = std::env::temp_dir().join("dynamic-island-updates");
    fs::create_dir_all(&dir).map_err(|_| "无法创建临时下载目录")?;
    let target = dir.join(&safe_name);
    let partial = dir.join(format!("{safe_name}.part"));
    let mut file = File::create(&partial).map_err(|_| "无法创建安装包临时文件")?;

    let mut reader = response.into_reader();
    let mut buffer = [0u8; 32 * 1024];
    let mut downloaded = 0u64;
    let mut header = [0u8; 2];
    let mut header_len = 0usize;
    let mut last_emit = Instant::now();

    let copy_result: Result<(), String> = (|| {
        loop {
            let read = reader
                .read(&mut buffer)
                .map_err(|_| "下载安装包时网络中断，请重试")?;
            if read == 0 {
                break;
            }
            if header_len < 2 {
                let take = (2 - header_len).min(read);
                header[header_len..header_len + take].copy_from_slice(&buffer[..take]);
                header_len += take;
            }
            downloaded = downloaded
                .checked_add(read as u64)
                .ok_or("安装包体积超出限制")?;
            if downloaded > MAX_INSTALLER_BYTES {
                return Err("安装包体积超出安全限制".into());
            }
            file.write_all(&buffer[..read])
                .map_err(|_| "写入安装包失败，请检查磁盘空间")?;
            if last_emit.elapsed() >= Duration::from_millis(120) {
                last_emit = Instant::now();
                let _ = app.emit_to(
                    "main",
                    "update-download-progress",
                    UpdateDownloadProgress { downloaded, total },
                );
            }
        }
        file.flush().map_err(|_| "保存安装包失败")?;
        Ok(())
    })();

    drop(file);
    if let Err(error) = copy_result {
        let _ = fs::remove_file(&partial);
        return Err(error);
    }

    if downloaded < 1024 || header != *b"MZ" {
        let _ = fs::remove_file(&partial);
        return Err("下载的安装包格式校验失败".into());
    }

    let _ = fs::remove_file(&target);
    fs::rename(&partial, &target).map_err(|_| "无法完成安装包保存")?;
    let _ = app.emit_to(
        "main",
        "update-download-progress",
        UpdateDownloadProgress {
            downloaded,
            total: Some(downloaded),
        },
    );
    Ok(target)
}

#[tauri::command]
pub async fn check_app_update(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
) -> Result<UpdateInfo, String> {
    crate::require_window(&window, &["main"])?;
    let current = app.package_info().version.to_string();
    tauri::async_runtime::spawn_blocking(move || fetch_latest_release(&current))
        .await
        .map_err(|_| "检查更新任务失败".to_string())?
}

#[tauri::command]
pub async fn download_and_install_update(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    download_url: String,
    asset_name: String,
) -> Result<(), String> {
    crate::require_window(&window, &["main"])?;
    if !is_trusted_download_url(&download_url) {
        return Err("更新下载地址不在受信任范围内".into());
    }
    if safe_installer_name(&asset_name).is_none() {
        return Err("安装包文件名无效".into());
    }
    if DOWNLOADING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("正在下载更新，请稍候".into());
    }
    struct DownloadGuard;
    impl Drop for DownloadGuard {
        fn drop(&mut self) {
            DOWNLOADING.store(false, Ordering::SeqCst);
        }
    }

    let current = app.package_info().version.to_string();
    let app_for_task = app.clone();
    let installer = tauri::async_runtime::spawn_blocking(move || {
        let _guard = DownloadGuard;
        download_installer(&app_for_task, &download_url, &asset_name, &current)
    })
    .await
    .map_err(|_| "更新下载任务失败".to_string())??;

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new(&installer)
            .spawn()
            .map_err(|_| "无法启动安装程序，请手动前往发布页下载")?;
        let app_for_exit = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(350));
            app_for_exit.exit(0);
        });
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = installer;
        Err("自动启动安装程序仅支持 Windows".into())
    }
}

#[tauri::command]
pub fn open_release_page(window: tauri::WebviewWindow, url: String) -> Result<(), String> {
    crate::require_window(&window, &["main"])?;
    if !is_trusted_release_page(&url) {
        return Err("发布页链接不在受信任范围内".into());
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", &url])
            .spawn()
            .map(|_| ())
            .map_err(|_| "无法打开浏览器".into())
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("打开浏览器仅支持 Windows".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn semver_compares_versions_and_rejects_malformed_tags() {
        assert_eq!(parse_semver("v0.3.0"), Some((0, 3, 0)));
        assert_eq!(parse_semver("0.2.72"), Some((0, 2, 72)));
        assert_eq!(parse_semver("v0.3.0-beta.1"), None);
        assert_eq!(parse_semver("0.3"), None);
        assert!(is_newer("v0.3.0", "0.2.72"));
        assert!(!is_newer("0.3.0", "0.3.0"));
        assert!(!is_newer("0.2.71", "0.2.72"));
    }

    #[test]
    fn validates_trusted_github_urls_and_safe_asset_names() {
        assert!(is_trusted_release_page(
            "https://github.com/dkj-duan/dynamic-Island/releases/tag/v0.3.0"
        ));
        assert!(!is_trusted_release_page("https://example.com/releases"));
        assert!(is_trusted_download_url(
            "https://github.com/dkj-duan/dynamic-Island/releases/download/v0.3.0/Dynamic.Island_0.3.0_x64-setup.exe"
        ));
        assert!(!is_trusted_download_url(
            "http://github.com/dkj-duan/dynamic-Island/releases/download/v0.3.0/a.exe"
        ));
        assert!(!is_trusted_download_url(
            "https://github.com/other/repo/releases/download/v0.3.0/a.exe"
        ));
        assert!(is_trusted_redirect_url(
            "https://objects.githubusercontent.com/github-production-release-asset/foo"
        ));
        assert!(is_trusted_redirect_url(
            "https://release-assets.githubusercontent.com/foo"
        ));
        assert!(!is_trusted_redirect_url("https://evil.com/payload.exe"));
        assert!(!is_trusted_redirect_url(
            "https://githubusercontent.com/foo"
        ));

        assert_eq!(
            safe_installer_name("Dynamic Island_0.3.0_x64-setup.exe"),
            Some("Dynamic Island_0.3.0_x64-setup.exe".into())
        );
        assert_eq!(safe_installer_name("..\\evil.exe"), None);
        assert_eq!(safe_installer_name("dir/setup.exe"), None);
        assert_eq!(safe_installer_name("notes.txt"), None);
    }

    #[test]
    fn parses_release_payload_and_drops_untrusted_assets() {
        let payload = json!({
            "tag_name": "v0.3.0",
            "html_url": "https://github.com/dkj-duan/dynamic-Island/releases/tag/v0.3.0",
            "published_at": "2026-12-27T00:00:00Z",
            "body": "新增功能与优化",
            "assets": [
                {
                    "name": "Dynamic Island_0.3.0_x64-setup.exe",
                    "size": 12345678,
                    "browser_download_url": "https://github.com/dkj-duan/dynamic-Island/releases/download/v0.3.0/Dynamic.Island_0.3.0_x64-setup.exe"
                }
            ]
        });
        let info = parse_release_payload("0.2.72", &payload).unwrap();
        assert!(info.has_update);
        assert_eq!(info.latest_version, "0.3.0");
        assert_eq!(
            info.asset_name.as_deref(),
            Some("Dynamic Island_0.3.0_x64-setup.exe")
        );
        assert_eq!(info.asset_size, Some(12345678));

        let untrusted = json!({
            "tag_name": "v0.3.1",
            "html_url": "https://evil.example/fake",
            "assets": [
                {
                    "name": "setup.exe",
                    "size": 1024,
                    "browser_download_url": "https://evil.example/setup.exe"
                }
            ]
        });
        let safe = parse_release_payload("0.3.0", &untrusted).unwrap();
        assert_eq!(safe.release_url, RELEASE_PAGE_PREFIX);
        assert_eq!(safe.download_url, None);
        assert_eq!(safe.asset_name, None);
    }
}
