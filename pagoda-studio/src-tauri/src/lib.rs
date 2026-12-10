//! Pagoda Studio shell.
//!
//! Starts the Python backend (Robot Framework engine, AI, workspace) on a free
//! local port with a random token, hands both to the UI through the
//! `backend_info` command, and stops the backend when the app quits.

use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{Manager, RunEvent};

#[derive(Clone, Serialize)]
struct BackendInfo {
    url: String,
    token: String,
}

struct Backend {
    info: BackendInfo,
    child: Mutex<Option<Child>>,
}

#[tauri::command]
fn backend_info(state: tauri::State<'_, Backend>) -> BackendInfo {
    state.info.clone()
}

fn free_port() -> u16 {
    TcpListener::bind("127.0.0.1:0")
        .and_then(|l| l.local_addr())
        .map(|a| a.port())
        .unwrap_or(5700)
}

/// Folder that contains the `pagoda_backend` package.
fn backend_dir(app: &tauri::App) -> PathBuf {
    if let Ok(dir) = std::env::var("PAGODA_BACKEND_DIR") {
        return PathBuf::from(dir);
    }
    let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("../backend");
    if cfg!(debug_assertions) || !app.path().resource_dir().map(|d| d.join("backend").exists()).unwrap_or(false) {
        return source;
    }
    app.path().resource_dir().expect("resource dir").join("backend")
}

/// Python interpreter: $PAGODA_PYTHON, then the backend virtualenv, then the system one.
fn python_bin(backend: &Path) -> PathBuf {
    if let Ok(py) = std::env::var("PAGODA_PYTHON") {
        return PathBuf::from(py);
    }
    let source_venv = Path::new(env!("CARGO_MANIFEST_DIR")).join("../backend/.venv");
    for venv in [backend.join(".venv"), source_venv] {
        let candidate = if cfg!(windows) { venv.join("Scripts/python.exe") } else { venv.join("bin/python") };
        if candidate.exists() {
            return candidate;
        }
    }
    PathBuf::from(if cfg!(windows) { "python" } else { "python3" })
}

fn spawn_backend(app: &tauri::App) -> Backend {
    let port = free_port();
    let token = uuid::Uuid::new_v4().simple().to_string();
    let dir = backend_dir(app);
    let python = python_bin(&dir);
    let child = Command::new(&python)
        .args(["-m", "pagoda_backend", "--port", &port.to_string(), "--token", &token, "--watch-stdin"])
        .current_dir(&dir)
        .stdin(Stdio::piped()) // closing it (app exit or crash) stops the backend
        .spawn();
    let child = match child {
        Ok(c) => Some(c),
        Err(err) => {
            eprintln!("failed to start backend with {}: {err}", python.display());
            None
        }
    };
    Backend {
        info: BackendInfo { url: format!("http://127.0.0.1:{port}"), token },
        child: Mutex::new(child),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let backend = spawn_backend(app);
            app.manage(backend);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![backend_info])
        .build(tauri::generate_context!())
        .expect("error while building Pagoda Studio")
        .run(|handle, event| {
            if let RunEvent::Exit = event {
                if let Some(mut child) = handle.state::<Backend>().child.lock().unwrap().take() {
                    let _ = child.kill();
                }
            }
        });
}
