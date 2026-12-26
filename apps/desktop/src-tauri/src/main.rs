//! Bifrost.app is a thin shell. The bundled `bifrost` binary does the real work: `bifrost app-start`
//! installs itself under Application Support, starts (or reuses) the background server and prints its URL.
//! The server outlives this window, so closing the app never stops a running deploy.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod links;

use links::Decision;
use std::path::PathBuf;
use std::process::Command;
use std::sync::OnceLock;
use tauri::webview::{DownloadEvent, NewWindowResponse};
use tauri::{Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

fn sidecar() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let dir = exe.parent().ok_or("no encontré la carpeta de la aplicación")?;
    Ok(dir.join("bifrost"))
}

/// Runs `bifrost app-start`, which answers one JSON line with the server URL or fails with a message.
fn start_server() -> Result<String, String> {
    let bin = sidecar()?;
    let out = Command::new(&bin)
        .arg("app-start")
        .output()
        .map_err(|e| format!("No pude ejecutar {}: {e}", bin.display()))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if err.is_empty() { format!("bifrost app-start terminó con {}", out.status) } else { err });
    }
    let stdout = String::from_utf8_lossy(&out.stdout);
    let line = stdout.lines().last().unwrap_or_default();
    let value: serde_json::Value = serde_json::from_str(line).map_err(|e| format!("Respuesta inválida de bifrost app-start: {e}"))?;
    value["url"].as_str().map(str::to_string).ok_or_else(|| "bifrost app-start no devolvió la URL".into())
}

/// The origin of the app's own server, known once `bifrost app-start` answers. Only it loads in the window.
static SERVER: OnceLock<Url> = OnceLock::new();

/// Opens http(s) links in the default browser and drops everything else (`file:`, `smb:`, other apps' schemes).
fn open_outside(url: &Url) {
    if links::external(url) == Decision::Browser {
        let _ = Command::new("/usr/bin/open").arg("-u").arg(url.as_str()).spawn();
    }
}

fn downloads_dir() -> PathBuf {
    std::env::var_os("HOME").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("/tmp")).join("Downloads")
}

fn show_error(window: &WebviewWindow, message: &str) {
    let text = serde_json::to_string(message).unwrap_or_else(|_| "\"Error desconocido\"".into());
    let _ = window.eval(&format!("window.bifrostError && window.bifrostError({text})"));
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Bifrost")
                .inner_size(1440.0, 900.0)
                .min_inner_size(960.0, 600.0)
                .disable_drag_drop_handler()
                .on_navigation(|url| match links::navigation(url, SERVER.get()) {
                    Decision::Stay => true,
                    Decision::Browser => {
                        open_outside(url);
                        false
                    }
                    Decision::Block => false,
                })
                .on_new_window(|url, _features| {
                    open_outside(&url);
                    NewWindowResponse::Deny
                })
                .on_download(|_webview, event| {
                    match event {
                        DownloadEvent::Requested { destination, .. } => {
                            let name = destination.file_name().map(|n| n.to_owned()).unwrap_or_else(|| "bifrost-descarga".into());
                            *destination = downloads_dir().join(name);
                        }
                        DownloadEvent::Finished { path: Some(path), success: true, .. } => {
                            let _ = Command::new("/usr/bin/open").arg("-R").arg(path).spawn();
                        }
                        _ => {}
                    }
                    true
                })
                .build()?;
            std::thread::spawn(move || match start_server() {
                Ok(url) => match Url::parse(&url) {
                    Ok(parsed) if matches!(parsed.scheme(), "http" | "https") && parsed.host_str().is_some() => {
                        let _ = SERVER.set(parsed.clone());
                        let _ = window.navigate(parsed);
                    }
                    Ok(_) => show_error(&window, &format!("URL inválida {url}: no es http")),
                    Err(e) => show_error(&window, &format!("URL inválida {url}: {e}")),
                },
                Err(message) => show_error(&window, &message),
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Bifrost");
}
