use std::collections::{HashMap, VecDeque};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use tauri::ipc::Channel;
use tokio::sync::oneshot;

use crate::models::{
    ConflictAction, ConflictInfo, DirChunk, EntryKind, FileDetails, FileEntry, FileOpKind,
    FolderSizeResult, OpProgressEvent, SearchHit, UndoRecord,
};
use crate::trash::{
    copy_recursive_blocking, delete_trash_item, list_trash_entries, move_to_trash,
    remove_path_blocking, restore_from_trash,
};
use crate::util::{build_file_entry, system_time_to_ms};
use crate::xdg::read_recent_files;

#[derive(Debug, Clone)]
pub enum UndoAction {
    Rename {
        current_path: PathBuf,
        original_path: PathBuf,
    },
    Trashed {
        items: Vec<(PathBuf, PathBuf)>, // (trash_file_path, original_path)
    },
    Created {
        path: PathBuf,
    },
    Moved {
        moves: Vec<(PathBuf, PathBuf)>, // (current_dest, original_src)
    },
}

#[derive(Debug, Clone)]
pub struct UndoEntry {
    pub id: String,
    pub label: String,
    pub kind: String,
    pub action: UndoAction,
}

pub struct OperationState {
    pub dir_cancels: Mutex<HashMap<String, Arc<AtomicBool>>>,
    pub search_cancels: Mutex<HashMap<u64, Arc<AtomicBool>>>,
    pub op_cancels: Mutex<HashMap<String, Arc<AtomicBool>>>,
    pub conflict_waiters: Mutex<HashMap<String, oneshot::Sender<(ConflictAction, bool)>>>,
    pub undo_stack: Mutex<Vec<UndoEntry>>,
}

impl OperationState {
    pub fn new() -> Self {
        Self {
            dir_cancels: Mutex::new(HashMap::new()),
            search_cancels: Mutex::new(HashMap::new()),
            op_cancels: Mutex::new(HashMap::new()),
            conflict_waiters: Mutex::new(HashMap::new()),
            undo_stack: Mutex::new(Vec::new()),
        }
    }

    pub fn push_undo(&self, entry: UndoEntry) {
        if let Ok(mut stack) = self.undo_stack.lock() {
            stack.push(entry);
            if stack.len() > 50 {
                stack.remove(0);
            }
        }
    }

    pub fn list_undo(&self) -> Vec<UndoRecord> {
        self.undo_stack
            .lock()
            .map(|s| {
                s.iter()
                    .rev()
                    .map(|u| UndoRecord {
                        id: u.id.clone(),
                        label: u.label.clone(),
                        kind: u.kind.clone(),
                    })
                    .collect()
            })
            .unwrap_or_default()
    }
}

pub async fn list_directory_stream(
    state: Arc<OperationState>,
    tab_id: String,
    path: String,
    request_id: u64,
    show_hidden: bool,
    on_chunk: Channel<DirChunk>,
) -> Result<(), String> {
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut map = state.dir_cancels.lock().map_err(|e| e.to_string())?;
        if let Some(prev) = map.insert(tab_id.clone(), cancel.clone()) {
            prev.store(true, Ordering::Relaxed);
        }
    }

    let path_clone = path;
    let worker_cancel = cancel.clone();
    let result = tokio::task::spawn_blocking(move || {
        let cancel = worker_cancel;
        let start = Instant::now();

        if path_clone == "overfiles://trash" {
            let entries = list_trash_entries()?;
            let total = entries.len();
            let _ = on_chunk.send(DirChunk {
                request_id,
                path: path_clone,
                entries,
                done: true,
                total_so_far: total,
                elapsed_ms: start.elapsed().as_secs_f64() * 1000.0,
            });
            return Ok(());
        }

        if path_clone == "overfiles://recent" {
            // Matches the Home screen's Recent list, which only ever shows the newest 20.
            let entries = read_recent_files(20);
            let total = entries.len();
            let _ = on_chunk.send(DirChunk {
                request_id,
                path: path_clone,
                entries,
                done: true,
                total_so_far: total,
                elapsed_ms: start.elapsed().as_secs_f64() * 1000.0,
            });
            return Ok(());
        }

        let dir_path = Path::new(&path_clone);
        let rd = fs::read_dir(dir_path).map_err(|e| format!("Cannot read directory: {e}"))?;

        let mut batch: Vec<FileEntry> = Vec::with_capacity(200);
        let mut total_so_far = 0usize;
        let mut first_chunk_sent = false;

        for item in rd {
            if cancel.load(Ordering::Relaxed) {
                return Ok(());
            }
            let Ok(dir_entry) = item else { continue };
            if !show_hidden && dir_entry.file_name().as_encoded_bytes().starts_with(b".") {
                continue;
            }
            let entry_path = dir_entry.path();
            let Ok(meta) = dir_entry.metadata() else {
                continue;
            };
            // Avoid magic-byte disk reads during directory enumeration for peak speed
            batch.push(build_file_entry(&entry_path, &meta, false));
            total_so_far += 1;

            let threshold = if !first_chunk_sent { 150 } else { 600 };
            if batch.len() >= threshold {
                first_chunk_sent = true;
                let chunk_entries = std::mem::replace(&mut batch, Vec::with_capacity(600));
                if on_chunk
                    .send(DirChunk {
                        request_id,
                        path: path_clone.clone(),
                        entries: chunk_entries,
                        done: false,
                        total_so_far,
                        elapsed_ms: start.elapsed().as_secs_f64() * 1000.0,
                    })
                    .is_err()
                {
                    return Ok(());
                }
            }
        }

        if !cancel.load(Ordering::Relaxed) {
            let _ = on_chunk.send(DirChunk {
                request_id,
                path: path_clone,
                entries: batch,
                done: true,
                total_so_far,
                elapsed_ms: start.elapsed().as_secs_f64() * 1000.0,
            });
        }
        Ok(())
    })
    .await;
    // Tab and breadcrumb IDs accumulate over time. Never remove a newer request.
    if let Ok(mut map) = state.dir_cancels.lock() {
        if map.get(&tab_id).is_some_and(|flag| Arc::ptr_eq(flag, &cancel)) {
            map.remove(&tab_id);
        }
    }
    result.map_err(|e| e.to_string())?
}

pub async fn search_directory_stream(
    state: Arc<OperationState>,
    root: String,
    query: String,
    search_id: u64,
    show_hidden: bool,
    on_hit: Channel<SearchHit>,
) -> Result<(), String> {
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut map = state.search_cancels.lock().map_err(|e| e.to_string())?;
        for prev in map.values() {
            prev.store(true, Ordering::Relaxed);
        }
        map.clear();
        map.insert(search_id, cancel.clone());
    }

    let q_lower = query.trim().to_ascii_lowercase();
    if q_lower.is_empty() {
        let _ = on_hit.send(SearchHit {
            search_id,
            entries: Vec::new(),
            done: true,
            scanned: 0,
        });
        return Ok(());
    }

    tokio::task::spawn_blocking(move || {
        let mut queue = VecDeque::new();
        queue.push_back(PathBuf::from(&root));

        let mut scanned = 0usize;
        let mut matched_total = 0usize;
        let mut batch = Vec::with_capacity(40);
        const MAX_RESULTS: usize = 500;
        const MAX_SCAN: usize = 120_000;

        while let Some(dir) = queue.pop_front() {
            if cancel.load(Ordering::Relaxed) || matched_total >= MAX_RESULTS || scanned >= MAX_SCAN {
                break;
            }
            let Ok(rd) = fs::read_dir(&dir) else { continue };
            for item in rd.flatten() {
                if cancel.load(Ordering::Relaxed) || matched_total >= MAX_RESULTS || scanned >= MAX_SCAN {
                    break;
                }
                scanned += 1;
                let name = item.file_name();
                let name_str = name.to_string_lossy();
                if !show_hidden && name_str.starts_with('.') {
                    continue;
                }
                // Linux usually supplies the file type in readdir. Only stat hits,
                // and never follow symlinks while descending the directory tree.
                if item.file_type().is_ok_and(|kind| kind.is_dir()) {
                    queue.push_back(item.path());
                }

                if name_str.to_ascii_lowercase().contains(&q_lower) {
                    let Ok(meta) = item.metadata() else { continue };
                    batch.push(build_file_entry(&item.path(), &meta, false));
                    matched_total += 1;
                    if batch.len() >= 30 {
                        let send_vec = std::mem::replace(&mut batch, Vec::with_capacity(40));
                        let _ = on_hit.send(SearchHit {
                            search_id,
                            entries: send_vec,
                            done: false,
                            scanned,
                        });
                    }
                }
            }
        }

        if !cancel.load(Ordering::Relaxed) {
            let _ = on_hit.send(SearchHit {
                search_id,
                entries: batch,
                done: true,
                scanned,
            });
        }
    })
    .await
    .map_err(|e| e.to_string())?;

    Ok(())
}

pub fn create_folder(parent: &str, name: &str) -> Result<FileEntry, String> {
    let clean = name.trim();
    if clean.is_empty() || clean.contains('/') {
        return Err("Invalid folder name".to_string());
    }
    let target = Path::new(parent).join(clean);
    fs::create_dir(&target).map_err(|e| format!("Failed to create folder: {e}"))?;
    let meta = fs::symlink_metadata(&target).map_err(|e| e.to_string())?;
    Ok(build_file_entry(&target, &meta, false))
}

pub fn create_file(parent: &str, name: &str) -> Result<FileEntry, String> {
    let clean = name.trim();
    if clean.is_empty() || clean.contains('/') {
        return Err("Invalid file name".to_string());
    }
    let target = Path::new(parent).join(clean);
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&target)
        .map_err(|e| format!("Failed to create file: {e}"))?;
    let meta = fs::symlink_metadata(&target).map_err(|e| e.to_string())?;
    Ok(build_file_entry(&target, &meta, true))
}

pub fn rename_entry(path: &str, new_name: &str) -> Result<FileEntry, String> {
    let clean = new_name.trim();
    if clean.is_empty() || clean.contains('/') {
        return Err("Invalid name".to_string());
    }
    let src = Path::new(path);
    let parent = src
        .parent()
        .ok_or_else(|| "Cannot determine parent directory".to_string())?;
    let dest = parent.join(clean);
    if dest == src {
        let meta = fs::symlink_metadata(src).map_err(|e| e.to_string())?;
        return Ok(build_file_entry(src, &meta, true));
    }
    if dest.exists() || fs::symlink_metadata(&dest).is_ok() {
        return Err(format!("An item named \"{clean}\" already exists"));
    }
    fs::rename(src, &dest).map_err(|e| format!("Failed to rename: {e}"))?;
    let meta = fs::symlink_metadata(&dest).map_err(|e| e.to_string())?;
    Ok(build_file_entry(&dest, &meta, true))
}

pub fn set_entry_permissions(path: &str, mode: u32) -> Result<FileEntry, String> {
    let p = Path::new(path);
    let perms = fs::Permissions::from_mode(mode & 0o7777);
    fs::set_permissions(p, perms).map_err(|e| format!("Failed to update permissions: {e}"))?;
    let meta = fs::symlink_metadata(p).map_err(|e| e.to_string())?;
    Ok(build_file_entry(p, &meta, true))
}

pub async fn get_file_details(path: String) -> Result<FileDetails, String> {
    tokio::task::spawn_blocking(move || {
        let p = Path::new(&path);
        let meta = fs::symlink_metadata(p).map_err(|e| e.to_string())?;
        let entry = build_file_entry(p, &meta, true);

        let child_count = if entry.kind == EntryKind::Directory {
            fs::read_dir(p).ok().map(|rd| rd.count())
        } else {
            None
        };

        let image_dimensions = if entry.has_thumbnail && entry.mime_type != "image/svg+xml" {
            image::image_dimensions(p).ok()
        } else {
            None
        };

        let text_preview = if entry.kind == EntryKind::File
            && (entry.mime_type.starts_with("text/")
                || matches!(
                    entry.mime_type.as_str(),
                    "application/json"
                        | "application/xml"
                        | "application/javascript"
                        | "application/x-sh"
                        | "application/toml"
                        | "application/yaml"
                ))
        {
            File::open(p).ok().and_then(|mut f| {
                let mut buf = vec![0u8; 4096];
                let n = f.read(&mut buf).ok()?;
                buf.truncate(n);
                if buf.contains(&0) {
                    return None;
                }
                Some(String::from_utf8_lossy(&buf).into_owned())
            })
        } else {
            None
        };

        Ok(FileDetails {
            entry,
            child_count,
            text_preview,
            image_dimensions,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

fn measure_tree_bytes_and_items(paths: &[PathBuf]) -> (u64, usize) {
    let mut bytes = 0u64;
    let mut count = 0usize;
    let mut stack: Vec<PathBuf> = paths.to_vec();
    while let Some(p) = stack.pop() {
        let Ok(meta) = fs::symlink_metadata(&p) else { continue };
        if meta.is_dir() && !meta.file_type().is_symlink() {
            count += 1;
            if let Ok(rd) = fs::read_dir(&p) {
                for entry in rd.flatten() {
                    stack.push(entry.path());
                }
            }
        } else {
            count += 1;
            bytes = bytes.saturating_add(meta.len());
        }
    }
    (bytes, count.max(paths.len()))
}

pub async fn calculate_folder_size(path: String) -> Result<FolderSizeResult, String> {
    tokio::task::spawn_blocking(move || {
        let (total_bytes, item_count) = measure_tree_bytes_and_items(&[PathBuf::from(&path)]);
        // Exclude the folder itself from the item count; callers only want its contents.
        Ok(FolderSizeResult {
            total_bytes,
            item_count: item_count.saturating_sub(1),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

fn unique_keep_both_path(target: &Path) -> PathBuf {
    let parent = target.parent().unwrap_or_else(|| Path::new("/"));
    let file_name = target
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "item".to_string());
    let is_dir = target.is_dir();
    let stem = target
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| file_name.clone());
    let ext = target
        .extension()
        .map(|e| e.to_string_lossy().into_owned());

    let mut idx = 1u32;
    loop {
        let candidate_name = if idx == 1 {
            match &ext {
                Some(e) if !is_dir => format!("{stem} (copy).{e}"),
                _ => format!("{file_name} (copy)"),
            }
        } else {
            match &ext {
                Some(e) if !is_dir => format!("{stem} (copy {idx}).{e}"),
                _ => format!("{file_name} (copy {idx})"),
            }
        };
        let cand = parent.join(candidate_name);
        if !cand.exists() && fs::symlink_metadata(&cand).is_err() {
            return cand;
        }
        idx += 1;
    }
}

pub async fn run_file_operation(
    state: Arc<OperationState>,
    op_id: String,
    kind: FileOpKind,
    sources: Vec<String>,
    dest_dir: Option<String>,
    on_progress: Channel<OpProgressEvent>,
) -> Result<(), String> {
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut map = state.op_cancels.lock().map_err(|e| e.to_string())?;
        map.insert(op_id.clone(), cancel.clone());
    }

    let src_paths: Vec<PathBuf> = sources.iter().map(PathBuf::from).collect();
    let (total_bytes, total_items) =
        tokio::task::spawn_blocking({
            let p = src_paths.clone();
            move || measure_tree_bytes_and_items(&p)
        })
        .await
        .unwrap_or((0, sources.len()));

    let mut completed_items = 0usize;
    let mut bytes_done = 0u64;
    let mut apply_all_conflict: Option<ConflictAction> = None;
    let mut affected_paths = Vec::new();
    let mut trashed_undo = Vec::new();
    let mut moved_undo = Vec::new();

    for src in &src_paths {
        if cancel.load(Ordering::Relaxed) {
            let _ = on_progress.send(OpProgressEvent {
                op_id: op_id.clone(),
                kind,
                status: "cancelled".into(),
                current_item: String::new(),
                completed_items,
                total_items,
                bytes_done,
                total_bytes,
                conflict: None,
                error: None,
                affected_paths,
            });
            cleanup_op(&state, &op_id);
            return Ok(());
        }

        let name = src
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| src.to_string_lossy().into_owned());

        let _ = on_progress.send(OpProgressEvent {
            op_id: op_id.clone(),
            kind,
            status: "running".into(),
            current_item: name.clone(),
            completed_items,
            total_items,
            bytes_done,
            total_bytes,
            conflict: None,
            error: None,
            affected_paths: Vec::new(),
        });

        match kind {
            FileOpKind::Trash => {
                let src_clone = src.clone();
                let res = tokio::task::spawn_blocking(move || move_to_trash(&src_clone))
                    .await
                    .map_err(|e| e.to_string())?;
                match res {
                    Ok((trash_file, _)) => {
                        completed_items += 1;
                        affected_paths.push(src.to_string_lossy().into_owned());
                        trashed_undo.push((trash_file, src.clone()));
                    }
                    Err(err) => {
                        emit_error(&on_progress, &op_id, kind, &name, completed_items, total_items, bytes_done, total_bytes, err);
                        cleanup_op(&state, &op_id);
                        return Ok(());
                    }
                }
            }
            FileOpKind::Delete => {
                let src_clone = src.clone();
                let is_trash_item = src
                    .to_string_lossy()
                    .contains("/Trash/files/");
                let res = tokio::task::spawn_blocking(move || {
                    if is_trash_item {
                        delete_trash_item(&src_clone)
                    } else {
                        remove_path_blocking(&src_clone)
                    }
                })
                .await
                .map_err(|e| e.to_string())?;
                match res {
                    Ok(()) => {
                        completed_items += 1;
                        affected_paths.push(src.to_string_lossy().into_owned());
                    }
                    Err(err) => {
                        emit_error(&on_progress, &op_id, kind, &name, completed_items, total_items, bytes_done, total_bytes, err);
                        cleanup_op(&state, &op_id);
                        return Ok(());
                    }
                }
            }
            FileOpKind::Restore => {
                let src_clone = src.clone();
                let res = tokio::task::spawn_blocking(move || restore_from_trash(&src_clone))
                    .await
                    .map_err(|e| e.to_string())?;
                match res {
                    Ok(restored) => {
                        completed_items += 1;
                        affected_paths.push(restored.to_string_lossy().into_owned());
                    }
                    Err(err) => {
                        emit_error(&on_progress, &op_id, kind, &name, completed_items, total_items, bytes_done, total_bytes, err);
                        cleanup_op(&state, &op_id);
                        return Ok(());
                    }
                }
            }
            FileOpKind::Copy | FileOpKind::Move => {
                let Some(ref dest_root) = dest_dir else {
                    emit_error(&on_progress, &op_id, kind, &name, completed_items, total_items, bytes_done, total_bytes, "Missing destination directory".into());
                    cleanup_op(&state, &op_id);
                    return Ok(());
                };
                let mut target = Path::new(dest_root).join(&name);

                // If pasting into the same folder during Copy, automatically KeepBoth (like Windows/macOS)
                if kind == FileOpKind::Copy && target == *src {
                    target = unique_keep_both_path(&target);
                } else if kind == FileOpKind::Move && target == *src {
                    completed_items += 1;
                    continue;
                } else if target.exists() || fs::symlink_metadata(&target).is_ok() {
                    let action = if let Some(cached) = apply_all_conflict {
                        cached
                    } else {
                        let src_meta = fs::symlink_metadata(src).ok();
                        let dst_meta = fs::symlink_metadata(&target).ok();
                        let conflict = ConflictInfo {
                            source_path: src.to_string_lossy().into_owned(),
                            target_path: target.to_string_lossy().into_owned(),
                            target_name: name.clone(),
                            source_size: src_meta.as_ref().map(|m| m.len()).unwrap_or(0),
                            target_size: dst_meta.as_ref().map(|m| m.len()).unwrap_or(0),
                            source_modified_ms: src_meta
                                .as_ref()
                                .and_then(|m| system_time_to_ms(m.modified())),
                            target_modified_ms: dst_meta
                                .as_ref()
                                .and_then(|m| system_time_to_ms(m.modified())),
                            is_directory: src_meta.as_ref().map(|m| m.is_dir()).unwrap_or(false),
                        };

                        let (tx, rx) = oneshot::channel();
                        {
                            let mut waiters = state.conflict_waiters.lock().map_err(|e| e.to_string())?;
                            waiters.insert(op_id.clone(), tx);
                        }
                        let _ = on_progress.send(OpProgressEvent {
                            op_id: op_id.clone(),
                            kind,
                            status: "conflict".into(),
                            current_item: name.clone(),
                            completed_items,
                            total_items,
                            bytes_done,
                            total_bytes,
                            conflict: Some(conflict),
                            error: None,
                            affected_paths: Vec::new(),
                        });
                        match rx.await {
                            Ok((act, apply_all)) => {
                                if apply_all {
                                    apply_all_conflict = Some(act);
                                }
                                act
                            }
                            Err(_) => ConflictAction::Cancel,
                        }
                    };

                    match action {
                        ConflictAction::Skip => {
                            completed_items += 1;
                            continue;
                        }
                        ConflictAction::KeepBoth => {
                            target = unique_keep_both_path(&target);
                        }
                        ConflictAction::Overwrite => {
                            let target_rm = target.clone();
                            let _ = tokio::task::spawn_blocking(move || {
                                if target_rm.exists() || fs::symlink_metadata(&target_rm).is_ok() {
                                    remove_path_blocking(&target_rm)
                                } else {
                                    Ok(())
                                }
                            })
                            .await;
                        }
                        ConflictAction::Cancel => {
                            let _ = on_progress.send(OpProgressEvent {
                                op_id: op_id.clone(),
                                kind,
                                status: "cancelled".into(),
                                current_item: name,
                                completed_items,
                                total_items,
                                bytes_done,
                                total_bytes,
                                conflict: None,
                                error: None,
                                affected_paths,
                            });
                            cleanup_op(&state, &op_id);
                            return Ok(());
                        }
                    }
                }

                let src_c = src.clone();
                let dst_c = target.clone();
                let cancel_c = cancel.clone();
                let progress_c = on_progress.clone();
                let op_id_c = op_id.clone();

                let op_res = tokio::task::spawn_blocking(move || -> Result<u64, String> {
                    if kind == FileOpKind::Move && fs::rename(&src_c, &dst_c).is_ok() {
                        let (_, _) = measure_tree_bytes_and_items(&[dst_c]);
                        return Ok(0);
                    }
                    let copied = copy_with_progress(
                        &src_c,
                        &dst_c,
                        &cancel_c,
                        &progress_c,
                        &op_id_c,
                        kind,
                        completed_items,
                        total_items,
                        bytes_done,
                        total_bytes,
                    )?;
                    if kind == FileOpKind::Move {
                        remove_path_blocking(&src_c)?;
                    }
                    Ok(copied)
                })
                .await
                .map_err(|e| e.to_string())?;

                match op_res {
                    Ok(copied) => {
                        bytes_done = bytes_done.saturating_add(copied);
                        completed_items += 1;
                        affected_paths.push(target.to_string_lossy().into_owned());
                        if kind == FileOpKind::Move {
                            moved_undo.push((target, src.clone()));
                        }
                    }
                    Err(err) if err == "Cancelled" => {
                        let _ = on_progress.send(OpProgressEvent {
                            op_id: op_id.clone(),
                            kind,
                            status: "cancelled".into(),
                            current_item: name,
                            completed_items,
                            total_items,
                            bytes_done,
                            total_bytes,
                            conflict: None,
                            error: None,
                            affected_paths,
                        });
                        cleanup_op(&state, &op_id);
                        return Ok(());
                    }
                    Err(err) => {
                        emit_error(&on_progress, &op_id, kind, &name, completed_items, total_items, bytes_done, total_bytes, err);
                        cleanup_op(&state, &op_id);
                        return Ok(());
                    }
                }
            }
        }
    }

    if !trashed_undo.is_empty() {
        let count = trashed_undo.len();
        state.push_undo(UndoEntry {
            id: op_id.clone(),
            label: format!("Trash {count} item{}", if count == 1 { "" } else { "s" }),
            kind: "trash".into(),
            action: UndoAction::Trashed {
                items: trashed_undo,
            },
        });
    } else if !moved_undo.is_empty() {
        let count = moved_undo.len();
        state.push_undo(UndoEntry {
            id: op_id.clone(),
            label: format!("Move {count} item{}", if count == 1 { "" } else { "s" }),
            kind: "move".into(),
            action: UndoAction::Moved { moves: moved_undo },
        });
    }

    let _ = on_progress.send(OpProgressEvent {
        op_id: op_id.clone(),
        kind,
        status: "completed".into(),
        current_item: String::new(),
        completed_items: total_items.max(completed_items),
        total_items: total_items.max(completed_items),
        bytes_done: total_bytes.max(bytes_done),
        total_bytes,
        conflict: None,
        error: None,
        affected_paths,
    });
    cleanup_op(&state, &op_id);
    Ok(())
}

fn copy_with_progress(
    src: &Path,
    dst: &Path,
    cancel: &AtomicBool,
    on_progress: &Channel<OpProgressEvent>,
    op_id: &str,
    kind: FileOpKind,
    completed_items: usize,
    total_items: usize,
    base_bytes_done: u64,
    total_bytes: u64,
) -> Result<u64, String> {
    if cancel.load(Ordering::Relaxed) {
        return Err("Cancelled".into());
    }
    let meta = fs::symlink_metadata(src).map_err(|e| e.to_string())?;
    if meta.file_type().is_symlink() {
        let target = fs::read_link(src).map_err(|e| e.to_string())?;
        std::os::unix::fs::symlink(target, dst).map_err(|e| e.to_string())?;
        return Ok(0);
    }
    if meta.is_dir() {
        fs::create_dir_all(dst).map_err(|e| e.to_string())?;
        let mut total = 0u64;
        for entry in fs::read_dir(src).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            total = total.saturating_add(copy_with_progress(
                &entry.path(),
                &dst.join(entry.file_name()),
                cancel,
                on_progress,
                op_id,
                kind,
                completed_items,
                total_items,
                base_bytes_done + total,
                total_bytes,
            )?);
        }
        let _ = fs::set_permissions(dst, meta.permissions());
        return Ok(total);
    }

    let mut reader = File::open(src).map_err(|e| e.to_string())?;
    let mut writer = File::create(dst).map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; 256 * 1024];
    let mut file_copied = 0u64;
    let mut last_emit = Instant::now();
    let item_name = src
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();

    loop {
        if cancel.load(Ordering::Relaxed) {
            drop(writer);
            let _ = fs::remove_file(dst);
            return Err("Cancelled".into());
        }
        let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        writer.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        file_copied += n as u64;

        if last_emit.elapsed().as_millis() >= 60 {
            last_emit = Instant::now();
            let _ = on_progress.send(OpProgressEvent {
                op_id: op_id.to_string(),
                kind,
                status: "running".into(),
                current_item: item_name.clone(),
                completed_items,
                total_items,
                bytes_done: base_bytes_done + file_copied,
                total_bytes,
                conflict: None,
                error: None,
                affected_paths: Vec::new(),
            });
        }
    }

    let _ = fs::set_permissions(dst, meta.permissions());
    Ok(file_copied)
}

fn emit_error(
    on_progress: &Channel<OpProgressEvent>,
    op_id: &str,
    kind: FileOpKind,
    current_item: &str,
    completed_items: usize,
    total_items: usize,
    bytes_done: u64,
    total_bytes: u64,
    error: String,
) {
    let _ = on_progress.send(OpProgressEvent {
        op_id: op_id.to_string(),
        kind,
        status: "error".into(),
        current_item: current_item.to_string(),
        completed_items,
        total_items,
        bytes_done,
        total_bytes,
        conflict: None,
        error: Some(error),
        affected_paths: Vec::new(),
    });
}

fn cleanup_op(state: &OperationState, op_id: &str) {
    if let Ok(mut map) = state.op_cancels.lock() {
        map.remove(op_id);
    }
    if let Ok(mut w) = state.conflict_waiters.lock() {
        w.remove(op_id);
    }
}

pub fn perform_undo(state: &OperationState) -> Result<String, String> {
    let entry = {
        let mut stack = state.undo_stack.lock().map_err(|e| e.to_string())?;
        stack.pop().ok_or_else(|| "Nothing to undo".to_string())?
    };

    match entry.action {
        UndoAction::Rename {
            current_path,
            original_path,
        } => {
            fs::rename(&current_path, &original_path)
                .map_err(|e| format!("Cannot undo rename: {e}"))?;
        }
        UndoAction::Trashed { items } => {
            for (trash_file, _) in items {
                restore_from_trash(&trash_file)?;
            }
        }
        UndoAction::Created { path } => {
            let _ = move_to_trash(&path)?;
        }
        UndoAction::Moved { moves } => {
            for (current_dest, original_src) in moves {
                if fs::rename(&current_dest, &original_src).is_err() {
                    copy_recursive_blocking(&current_dest, &original_src)?;
                    remove_path_blocking(&current_dest)?;
                }
            }
        }
    }

    Ok(entry.label)
}
