use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

use tauri::Manager;

struct Sidecar(Mutex<Option<Child>>);

fn repo_root() -> std::path::PathBuf {
    std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..")
}

fn start_sidecar() -> Result<(Child, u16), String> {
    let mut child = Command::new("node")
        .arg("src/sidecar/server.js")
        .current_dir(repo_root())
        .env("NODE_ENV", "development")
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .spawn()
        .map_err(|e| format!("failed to start node sidecar: {e}"))?;

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "sidecar stdout missing".to_string())?;
    let mut reader = BufReader::new(stdout);
    let mut line = String::new();
    let mut port = None;
    for _ in 0..40 {
        line.clear();
        let n = reader
            .read_line(&mut line)
            .map_err(|e| format!("read sidecar port: {e}"))?;
        if n == 0 {
            break;
        }
        if let Some(raw) = line.trim().strip_prefix("ELECTERM_SIDECAR_PORT=") {
            port = Some(
                raw.parse::<u16>()
                    .map_err(|e| format!("bad sidecar port: {e}"))?,
            );
            break;
        }
        eprintln!("[sidecar] {line}");
    }
    let port = port.ok_or_else(|| "sidecar did not announce a port".to_string())?;
    Ok((child, port))
}

#[tauri::command]
async fn open_dialog(app: tauri::AppHandle, opts: serde_json::Value) -> Result<serde_json::Value, String> {
    use tauri_plugin_dialog::DialogExt;
    let directory = opts.get("properties").and_then(|v| v.as_array()).map(|list| {
        list.iter().any(|p| p.as_str() == Some("openDirectory"))
    }).unwrap_or(false);
    let title = opts.get("title").and_then(|v| v.as_str()).unwrap_or("打开");
    let picked = if directory {
        app.dialog().file().set_title(title).blocking_pick_folder()
    } else {
        app.dialog().file().set_title(title).blocking_pick_file()
    };
    let file_paths = picked
        .map(|p| vec![p.to_string()])
        .unwrap_or_default();
    Ok(serde_json::json!({
        "canceled": file_paths.is_empty(),
        "filePaths": file_paths
    }))
}

#[tauri::command]
async fn save_dialog(app: tauri::AppHandle, opts: serde_json::Value) -> Result<serde_json::Value, String> {
    use tauri_plugin_dialog::DialogExt;
    let title = opts.get("title").and_then(|v| v.as_str()).unwrap_or("保存");
    let picked = app.dialog().file().set_title(title).blocking_save_file();
    let file_path = picked.map(|p| p.to_string()).unwrap_or_default();
    Ok(serde_json::json!({
        "canceled": file_path.is_empty(),
        "filePath": file_path
    }))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Sidecar(Mutex::new(None)))
        .setup(|app| {
            let (child, port) = start_sidecar()?;
            app.state::<Sidecar>().0.lock().map_err(|e| e.to_string())?.replace(child);
            let bridge = include_str!("../../src/client/shell/tauri-bridge.js");
            let script = format!("window.__ELECTERM_SIDECAR_PORT__ = {port};\n{bridge}");
            let url: url::Url = "http://127.0.0.1:5570/"
                .parse()
                .map_err(|e: url::ParseError| e.to_string())?;
            tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::External(url))
                .title("electerm")
                .inner_size(1200.0, 800.0)
                .min_inner_size(640.0, 480.0)
                .initialization_script(&script)
                .build()?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                if let Some(state) = window.try_state::<Sidecar>() {
                    if let Ok(mut guard) = state.0.lock() {
                        if let Some(child) = guard.as_mut() {
                            let _ = child.kill();
                        }
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![open_dialog, save_dialog])
        .run(tauri::generate_context!())
        .expect("error while running electerm tauri shell");
}
