use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::util::{percent_decode, percent_encode_path};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ClipboardMode {
    Copy,
    Cut,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardState {
    pub mode: ClipboardMode,
    pub paths: Vec<String>,
}

pub struct ClipboardManager {
    inner: Mutex<Option<ClipboardState>>,
}

impl ClipboardManager {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(None),
        }
    }

    pub fn set_files(&self, app: &AppHandle, mode: ClipboardMode, paths: Vec<String>) {
        if let Ok(mut guard) = self.inner.lock() {
            *guard = Some(ClipboardState {
                mode,
                paths: paths.clone(),
            });
        }

        // Also publish to native Linux GTK/Wayland/X11 clipboard using standard
        // x-special/gnome-copied-files + text/uri-list + UTF8_STRING
        let prefix = match mode {
            ClipboardMode::Copy => "copy",
            ClipboardMode::Cut => "cut",
        };
        let uris: Vec<String> = paths
            .iter()
            .map(|p| format!("file://{}", percent_encode_path(p)))
            .collect();
        let gnome_payload = format!("{prefix}\n{}", uris.join("\n"));
        let uri_list = format!("{}\r\n", uris.join("\r\n"));
        let plain_paths = paths.join("\n");

        let _ = app.run_on_main_thread(move || {
            let clipboard = gtk::Clipboard::get(&gdk::SELECTION_CLIPBOARD);
            let targets = [
                gtk::TargetEntry::new("x-special/gnome-copied-files", gtk::TargetFlags::empty(), 0),
                gtk::TargetEntry::new("text/uri-list", gtk::TargetFlags::empty(), 1),
                gtk::TargetEntry::new("UTF8_STRING", gtk::TargetFlags::empty(), 2),
                gtk::TargetEntry::new("text/plain", gtk::TargetFlags::empty(), 2),
            ];
            clipboard.set_with_data(&targets, move |_cb, selection, info| {
                match info {
                    0 => {
                        let atom = gdk::Atom::intern("x-special/gnome-copied-files");
                        selection.set(&atom, 8, gnome_payload.as_bytes());
                    }
                    1 => {
                        let atom = gdk::Atom::intern("text/uri-list");
                        selection.set(&atom, 8, uri_list.as_bytes());
                    }
                    _ => {
                        selection.set_text(&plain_paths);
                    }
                }
            });
        });
    }

    pub async fn get_files(&self, app: &AppHandle) -> Option<ClipboardState> {
        let (tx, rx) = tokio::sync::oneshot::channel();
        let dispatched = app.run_on_main_thread(move || {
            let clipboard = gtk::Clipboard::get(&gdk::SELECTION_CLIPBOARD);
            let gnome_atom = gdk::Atom::intern("x-special/gnome-copied-files");
            // GTK requests are asynchronous: never block its event loop waiting
            // for another application's clipboard owner to respond.
            clipboard.request_contents(&gnome_atom, move |clipboard, selection| {
                let data = String::from_utf8_lossy(selection.data().as_slice()).into_owned();
                let mut lines = data.lines();
                let mode = if lines.next().unwrap_or("").trim() == "cut" {
                    ClipboardMode::Cut
                } else {
                    ClipboardMode::Copy
                };
                let paths: Vec<String> = lines
                    .filter_map(|line| line.trim().strip_prefix("file://"))
                    .map(percent_decode)
                    .collect();
                if !paths.is_empty() {
                    let _ = tx.send(Some(ClipboardState { mode, paths }));
                    return;
                }
                let uri_atom = gdk::Atom::intern("text/uri-list");
                clipboard.request_contents(&uri_atom, move |_, selection| {
                    let data = String::from_utf8_lossy(selection.data().as_slice()).into_owned();
                    let paths: Vec<String> = data.lines()
                        .filter_map(|line| line.trim().strip_prefix("file://"))
                        .map(percent_decode)
                        .collect();
                    let result = if paths.is_empty() { None } else {
                        Some(ClipboardState { mode: ClipboardMode::Copy, paths })
                    };
                    let _ = tx.send(result);
                });
            });
        });
        if dispatched.is_ok() {
            if let Ok(Ok(Some(state))) = tokio::time::timeout(
                std::time::Duration::from_millis(250), rx,
            ).await {
                return Some(state);
            }
        }
        self.inner.lock().ok().and_then(|g| g.clone())
    }

    pub fn clear(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            *guard = None;
        }
    }
}
