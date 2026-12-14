use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use notify::event::{AccessKind, AccessMode};
use notify::{Config, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter};
use tokio::sync::mpsc;

use crate::models::FsWatchBatch;

pub struct WatchService {
    inner: Mutex<WatchInner>,
    tx: mpsc::UnboundedSender<String>,
}

struct WatchInner {
    watcher: Option<RecommendedWatcher>,
    watched_path: Option<PathBuf>,
}

impl WatchService {
    pub fn new(app: AppHandle) -> Arc<Self> {
        let (tx, mut rx) = mpsc::unbounded_channel::<String>();
        let service = Arc::new(Self {
            inner: Mutex::new(WatchInner {
                watcher: None,
                watched_path: None,
            }),
            tx,
        });

        let svc_clone = service.clone();
        tauri::async_runtime::spawn(async move {
            let mut pending: HashSet<String> = HashSet::new();
            loop {
                let first = rx.recv().await;
                let Some(path) = first else { break };
                pending.insert(path);

                // Coalesce burst filesystem events over 120ms
                tokio::time::sleep(Duration::from_millis(120)).await;
                while let Ok(more) = rx.try_recv() {
                    pending.insert(more);
                    if pending.len() > 250 {
                        break;
                    }
                }

                let watched = svc_clone
                    .inner
                    .lock()
                    .ok()
                    .and_then(|g| g.watched_path.clone())
                    .map(|p| p.to_string_lossy().into_owned())
                    .unwrap_or_default();

                if !watched.is_empty() && !pending.is_empty() {
                    let changed: Vec<String> = pending.drain().collect();
                    let _ = app.emit(
                        "fs-watch-batch",
                        FsWatchBatch {
                            watched_path: watched,
                            needs_full_reload: changed.len() > 20,
                            changed_paths: changed,
                        },
                    );
                } else {
                    pending.clear();
                }
            }
        });

        service
    }

    pub fn watch_directory(&self, path: &str) -> Result<(), String> {
        if path.starts_with("overfiles://") {
            let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
            guard.watcher = None;
            guard.watched_path = None;
            return Ok(());
        }

        let target = PathBuf::from(path);
        if !target.is_dir() {
            return Ok(());
        }

        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        if guard.watched_path.as_ref() == Some(&target) && guard.watcher.is_some() {
            return Ok(());
        }

        let tx = self.tx.clone();
        let mut watcher = RecommendedWatcher::new(
            move |res: Result<Event, notify::Error>| {
                if let Ok(ev) = res {
                    // Reads by the directory listing and thumbnailer are not changes.
                    if matches!(
                        ev.kind,
                        EventKind::Access(
                            AccessKind::Read | AccessKind::Open(_) | AccessKind::Close(AccessMode::Read)
                        )
                    ) {
                        return;
                    }
                    for p in ev.paths {
                        let _ = tx.send(p.to_string_lossy().into_owned());
                    }
                }
            },
            Config::default(),
        )
        .map_err(|e| format!("Failed to create watcher: {e}"))?;

        watcher
            .watch(Path::new(path), RecursiveMode::NonRecursive)
            .map_err(|e| format!("Failed to watch directory: {e}"))?;

        guard.watcher = Some(watcher);
        guard.watched_path = Some(target);
        Ok(())
    }
}
