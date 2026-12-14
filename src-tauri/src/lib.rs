mod clipboard;
mod fs_ops;
mod http_media;
mod media_ops;
mod models;
mod mounts;
mod pdf_ops;
pub mod settings;
mod thumbnails;
mod trash;
mod util;
mod watcher;
mod xdg;
mod zip_ops;
#[cfg(test)]
mod tests;

use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::sync::{Arc, LazyLock, OnceLock};
use std::time::Instant;

use tauri::http::{
    header::{ACCEPT_RANGES, ACCESS_CONTROL_ALLOW_ORIGIN, CONTENT_LENGTH, CONTENT_RANGE, CONTENT_TYPE, RANGE},
    Response, StatusCode,
};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};

use crate::clipboard::{ClipboardManager, ClipboardMode, ClipboardState};
use crate::fs_ops::{
    calculate_folder_size, create_file, create_folder, get_file_details, list_directory_stream,
    perform_undo, rename_entry, run_file_operation, search_directory_stream,
    set_entry_permissions, OperationState, UndoAction, UndoEntry,
};
use crate::models::{
    AppAssociation, ConflictAction, DirChunk, FileDetails, FileEntry, FileOpKind,
    FolderSizeResult, MediaServerInfo, MountInfo, OpProgressEvent, PdfInfo, PdfSearchHit,
    SearchHit, SubtitleTrackInfo, SystemMetrics, TextFileContent, UndoRecord, XdgDirs,
    ZipEntryPreview, ZipListing,
};
use crate::pdf_ops::PdfService;
use crate::settings::{Settings, SettingsStore};
use crate::thumbnails::ThumbnailService;
use crate::util::{detect_mime, percent_decode};
use crate::watcher::WatchService;

static PROCESS_START: OnceLock<Instant> = OnceLock::new();
static STARTUP_MS: OnceLock<u64> = OnceLock::new();

#[tauri::command]
fn mark_startup_ready() -> u64 {
    *STARTUP_MS.get_or_init(|| {
        let ms = PROCESS_START.get().map(|t| t.elapsed().as_millis() as u64).unwrap_or(0);
        eprintln!("[Overfiles] Startup to ready: {ms} ms (target < 1000 ms)");
        ms
    })
}

#[tauri::command]
fn startup_checkpoint(label: String) {
    let ms = PROCESS_START.get().map(|t| t.elapsed().as_millis() as u64).unwrap_or(0);
    eprintln!("[Overfiles] checkpoint {label}: {ms} ms");
}

pub struct AppState {
    pub ops: Arc<OperationState>,
    pub thumbs: Arc<ThumbnailService>,
    pub pdfs: Arc<LazyLock<PdfService>>,
    pub media_server: OnceLock<MediaServerInfo>,
    pub clipboard: Arc<ClipboardManager>,
    pub watcher: OnceLock<Arc<WatchService>>,
    pub initial_path: Option<String>,
    pub settings: Arc<SettingsStore>,
}

#[tauri::command]
fn get_media_server_info(state: State<'_, AppState>) -> MediaServerInfo {
    state.media_server.get_or_init(|| {
        http_media::start_media_server().unwrap_or(MediaServerInfo {
            port: 0,
            token: String::new(),
        })
    }).clone()
}

#[tauri::command]
fn get_initial_path(state: State<'_, AppState>) -> Option<String> {
    state.initial_path.clone()
}

#[tauri::command]
async fn get_xdg_dirs() -> Result<XdgDirs, String> {
    tokio::task::spawn_blocking(xdg::detect_xdg_dirs)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_mounts() -> Vec<MountInfo> {
    tokio::task::spawn_blocking(mounts::list_mounts)
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn list_directory(
    state: State<'_, AppState>,
    tab_id: String,
    path: String,
    request_id: u64,
    show_hidden: bool,
    on_chunk: Channel<DirChunk>,
) -> Result<(), String> {
    list_directory_stream(
        state.ops.clone(),
        tab_id,
        path,
        request_id,
        show_hidden,
        on_chunk,
    )
    .await
}

#[tauri::command]
async fn search_directory(
    state: State<'_, AppState>,
    root: String,
    query: String,
    search_id: u64,
    show_hidden: bool,
    on_hit: Channel<SearchHit>,
) -> Result<(), String> {
    search_directory_stream(
        state.ops.clone(),
        root,
        query,
        search_id,
        show_hidden,
        on_hit,
    )
    .await
}

#[tauri::command]
fn cancel_search(state: State<'_, AppState>, search_id: u64) {
    if let Ok(mut searches) = state.ops.search_cancels.lock() {
        if let Some(cancel) = searches.remove(&search_id) {
            cancel.store(true, Ordering::Relaxed);
        }
    }
}

#[tauri::command]
fn watch_directory(app: AppHandle, state: State<'_, AppState>, path: String) -> Result<(), String> {
    if path.starts_with("overfiles://") && state.watcher.get().is_none() {
        return Ok(());
    }
    state.watcher.get_or_init(|| WatchService::new(app)).watch_directory(&path)
}

#[tauri::command]
fn cmd_create_folder(
    state: State<'_, AppState>,
    parent: String,
    name: String,
) -> Result<FileEntry, String> {
    let entry = create_folder(&parent, &name)?;
    state.ops.push_undo(UndoEntry {
        id: format!("mkdir-{}", entry.name),
        label: format!("Create folder \"{}\"", entry.name),
        kind: "create".into(),
        action: UndoAction::Created {
            path: PathBuf::from(&entry.path),
        },
    });
    Ok(entry)
}

#[tauri::command]
fn cmd_create_file(
    state: State<'_, AppState>,
    parent: String,
    name: String,
) -> Result<FileEntry, String> {
    let entry = create_file(&parent, &name)?;
    state.ops.push_undo(UndoEntry {
        id: format!("mkfile-{}", entry.name),
        label: format!("Create file \"{}\"", entry.name),
        kind: "create".into(),
        action: UndoAction::Created {
            path: PathBuf::from(&entry.path),
        },
    });
    Ok(entry)
}

#[tauri::command]
fn cmd_rename_entry(
    state: State<'_, AppState>,
    path: String,
    new_name: String,
) -> Result<FileEntry, String> {
    let entry = rename_entry(&path, &new_name)?;
    if entry.path != path {
        state.ops.push_undo(UndoEntry {
            id: format!("rename-{}", entry.name),
            label: format!("Rename to \"{}\"", entry.name),
            kind: "rename".into(),
            action: UndoAction::Rename {
                current_path: PathBuf::from(&entry.path),
                original_path: PathBuf::from(&path),
            },
        });
    }
    Ok(entry)
}

#[tauri::command]
fn cmd_set_permissions(path: String, mode: u32) -> Result<FileEntry, String> {
    set_entry_permissions(&path, mode)
}

#[tauri::command]
async fn cmd_get_file_details(path: String) -> Result<FileDetails, String> {
    get_file_details(path).await
}

#[tauri::command]
async fn cmd_calculate_folder_size(path: String) -> Result<FolderSizeResult, String> {
    calculate_folder_size(path).await
}

#[tauri::command]
async fn cmd_list_zip_contents(path: String) -> Result<ZipListing, String> {
    zip_ops::list_zip_contents(path).await
}

#[tauri::command]
async fn cmd_preview_zip_entry(
    archive_path: String,
    entry_path: String,
) -> Result<ZipEntryPreview, String> {
    zip_ops::preview_zip_entry(archive_path, entry_path).await
}

#[tauri::command]
async fn cmd_extract_zip(
    archive_path: String,
    dest_dir: String,
    entry_paths: Option<Vec<String>>,
) -> Result<Vec<String>, String> {
    zip_ops::extract_zip(archive_path, dest_dir, entry_paths).await
}

#[tauri::command]
async fn cmd_get_pdf_info(state: State<'_, AppState>, path: String) -> Result<PdfInfo, String> {
    state.pdfs.get_info(std::path::Path::new(&path)).await
}

#[tauri::command]
async fn cmd_search_pdf(path: String, query: String) -> Result<Vec<PdfSearchHit>, String> {
    pdf_ops::search_pdf_text(path, query).await
}

#[tauri::command]
async fn cmd_extract_pdf_page_text(path: String, page: u32) -> Result<String, String> {
    pdf_ops::extract_pdf_page_text(path, page).await
}

#[tauri::command]
fn cmd_load_pdf_annotations(state: State<'_, AppState>, path: String) -> Result<String, String> {
    state.pdfs.load_annotations(std::path::Path::new(&path))
}

#[tauri::command]
fn cmd_save_pdf_annotations(
    state: State<'_, AppState>,
    path: String,
    json: String,
) -> Result<(), String> {
    state.pdfs.save_annotations(std::path::Path::new(&path), &json)
}

#[tauri::command]
async fn cmd_save_image_data(path: String, data_url: String) -> Result<FileEntry, String> {
    media_ops::save_data_url_file(path, data_url).await
}

#[tauri::command]
async fn cmd_list_video_subtitles(video_path: String) -> Result<Vec<SubtitleTrackInfo>, String> {
    media_ops::list_video_subtitles(video_path).await
}

#[tauri::command]
async fn cmd_load_subtitle_vtt(
    source_kind: String,
    path: String,
    stream_index: Option<u32>,
) -> Result<String, String> {
    media_ops::load_subtitle_vtt(source_kind, path, stream_index).await
}

#[tauri::command]
async fn cmd_read_text_file(path: String) -> Result<TextFileContent, String> {
    media_ops::read_text_file(path).await
}

#[tauri::command]
async fn cmd_save_text_file(path: String, content: String) -> Result<FileEntry, String> {
    media_ops::save_text_file(path, content).await
}

#[tauri::command]
fn set_default_app(mime: String, desktop_id: String) -> Result<(), String> {
    xdg::set_mimeapps_default(&mime, &desktop_id)
}

#[tauri::command]
async fn start_file_operation(
    state: State<'_, AppState>,
    op_id: String,
    kind: FileOpKind,
    sources: Vec<String>,
    dest_dir: Option<String>,
    on_progress: Channel<OpProgressEvent>,
) -> Result<(), String> {
    run_file_operation(
        state.ops.clone(),
        op_id,
        kind,
        sources,
        dest_dir,
        on_progress,
    )
    .await
}

#[tauri::command]
fn cancel_operation(state: State<'_, AppState>, op_id: String) -> Result<(), String> {
    if let Ok(map) = state.ops.op_cancels.lock() {
        if let Some(flag) = map.get(&op_id) {
            flag.store(true, Ordering::Relaxed);
        }
    }
    if let Ok(mut waiters) = state.ops.conflict_waiters.lock() {
        if let Some(tx) = waiters.remove(&op_id) {
            let _ = tx.send((ConflictAction::Cancel, false));
        }
    }
    Ok(())
}

#[tauri::command]
fn resolve_conflict(
    state: State<'_, AppState>,
    op_id: String,
    action: ConflictAction,
    apply_to_all: bool,
) -> Result<(), String> {
    let mut waiters = state.ops.conflict_waiters.lock().map_err(|e| e.to_string())?;
    if let Some(tx) = waiters.remove(&op_id) {
        let _ = tx.send((action, apply_to_all));
    }
    Ok(())
}

#[tauri::command]
async fn cmd_empty_trash() -> Result<usize, String> {
    tokio::task::spawn_blocking(trash::empty_trash)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn undo_last_operation(state: State<'_, AppState>) -> Result<String, String> {
    let ops = state.ops.clone();
    tokio::task::spawn_blocking(move || perform_undo(&ops))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn list_undo_records(state: State<'_, AppState>) -> Vec<UndoRecord> {
    state.ops.list_undo()
}

#[tauri::command]
fn clipboard_set(
    app: AppHandle,
    state: State<'_, AppState>,
    mode: ClipboardMode,
    paths: Vec<String>,
) {
    state.clipboard.set_files(&app, mode, paths);
}

#[tauri::command]
async fn clipboard_get(app: AppHandle, state: State<'_, AppState>) -> Result<Option<ClipboardState>, String> {
    let clipboard = state.clipboard.clone();
    Ok(clipboard.get_files(&app).await)
}

#[tauri::command]
fn clipboard_clear(state: State<'_, AppState>) {
    state.clipboard.clear();
}

#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    xdg::open_with_default(&path)
}

#[tauri::command]
fn cmd_open_in_terminal(path: String) -> Result<(), String> {
    xdg::open_in_terminal(&path)
}

#[tauri::command]
fn open_with_app(path: String, desktop_id: String) -> Result<(), String> {
    xdg::open_with_desktop_id(&path, &desktop_id)
}

#[tauri::command]
async fn list_apps_for_mime(mime: String) -> Vec<AppAssociation> {
    tokio::task::spawn_blocking(move || xdg::list_apps_for_mime(&mime))
        .await
        .unwrap_or_default()
}

#[tauri::command]
fn install_desktop_entry(set_default: bool) -> Result<String, String> {
    xdg::install_and_set_default_file_manager(set_default)
}

#[tauri::command]
fn path_exists(path: String) -> bool {
    if path.starts_with("overfiles://") {
        return true;
    }
    let p = std::path::Path::new(&path);
    p.is_dir()
}

#[tauri::command]
fn get_system_metrics() -> SystemMetrics {
    let rss_bytes = read_rss_bytes();
    let startup_ms = STARTUP_MS.get().copied().unwrap_or(0);
    let default_fm_id = xdg::get_default_file_manager();
    let is_default_fm = default_fm_id.as_deref() == Some("overfiles.desktop");
    SystemMetrics {
        rss_bytes,
        startup_ms,
        default_fm_id,
        is_default_fm,
    }
}

fn read_rss_bytes() -> u64 {
    let Ok(statm) = fs::read_to_string("/proc/self/statm") else {
        return 0;
    };
    let pages = statm
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0);
    let page_size = unsafe { libc::sysconf(libc::_SC_PAGESIZE) as u64 };
    pages.saturating_mul(page_size.max(4096))
}

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> Settings {
    state.settings.get()
}

#[tauri::command]
fn save_settings(state: State<'_, AppState>, settings: Settings) -> Result<Settings, String> {
    state.settings.save(settings)
}

#[tauri::command]
fn reset_settings(state: State<'_, AppState>) -> Result<Settings, String> {
    state.settings.reset()
}

#[tauri::command]
fn get_config_dir() -> String {
    settings::config_dir_path()
}

#[tauri::command]
fn clear_thumbnail_cache(state: State<'_, AppState>) -> Result<(), String> {
    settings::clear_dir(&state.thumbs.cache_dir())
}

fn parse_byte_range(header: &str, total: u64) -> Option<(u64, u64)> {
    let spec = header.trim().strip_prefix("bytes=")?;
    let first = spec.split(',').next()?.trim();
    let (start_s, end_s) = first.split_once('-')?;
    const MAX_CHUNK: u64 = 4 * 1024 * 1024;
    if start_s.is_empty() {
        let suffix: u64 = end_s.parse().ok()?;
        if suffix == 0 || total == 0 {
            return None;
        }
        let start = total.saturating_sub(suffix);
        let end = total - 1;
        return Some((start, end));
    }
    let start: u64 = start_s.parse().ok()?;
    if start >= total {
        return None;
    }
    let end = if end_s.is_empty() {
        (start + MAX_CHUNK - 1).min(total - 1)
    } else {
        let requested_end: u64 = end_s.parse().ok()?;
        if requested_end < start {
            return None;
        }
        requested_end.min(total - 1).min(start + 16 * 1024 * 1024 - 1)
    };
    Some((start, end))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    PROCESS_START.get_or_init(Instant::now);

    let initial_path = std::env::args()
        .nth(1)
        .and_then(|arg| {
            let p = arg.strip_prefix("file://").map(percent_decode).unwrap_or(arg);
            let pb = PathBuf::from(&p);
            if pb.is_dir() {
                Some(pb.to_string_lossy().into_owned())
            } else {
                None
            }
        });

    let thumbs = Arc::new(ThumbnailService::new());
    let thumbs_proto = thumbs.clone();
    let pdfs: Arc<LazyLock<PdfService>> = Arc::new(LazyLock::new(PdfService::new));
    let pdfs_proto = pdfs.clone();

    tauri::Builder::default()
        .register_asynchronous_uri_scheme_protocol("thumb", move |_ctx, request, responder| {
            let thumbs = thumbs_proto.clone();
            let uri = request.uri().to_string();
            tauri::async_runtime::spawn(async move {
                let query = uri.split_once('?').map(|(_, q)| q).unwrap_or("");
                let mut file_path = None;
                let mut size: u32 = 192;
                for pair in query.split('&') {
                    if let Some((k, v)) = pair.split_once('=') {
                        match k {
                            "path" => file_path = Some(percent_decode(v)),
                            "size" => size = v.parse().unwrap_or(192),
                            _ => {}
                        }
                    }
                }

                let Some(path_str) = file_path else {
                    let resp = Response::builder()
                        .status(StatusCode::BAD_REQUEST)
                        .body(Vec::new())
                        .unwrap();
                    responder.respond(resp);
                    return;
                };

                match thumbs.get_or_generate(std::path::Path::new(&path_str), size).await {
                    Ok((bytes, mime)) => {
                        let resp = Response::builder()
                            .status(StatusCode::OK)
                            .header(CONTENT_TYPE, mime)
                            .header(ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                            .header("Cache-Control", "public, max-age=86400")
                            .body(bytes)
                            .unwrap();
                        responder.respond(resp);
                    }
                    Err(_) => {
                        let resp = Response::builder()
                            .status(StatusCode::NOT_FOUND)
                            .body(Vec::new())
                            .unwrap();
                        responder.respond(resp);
                    }
                }
            });
        })
        .register_asynchronous_uri_scheme_protocol("media", move |_ctx, request, responder| {
            let uri = request.uri().to_string();
            let range_hdr = request
                .headers()
                .get(RANGE)
                .and_then(|v| v.to_str().ok())
                .map(|s| s.to_string());
            tauri::async_runtime::spawn(async move {
                let query = uri.split_once('?').map(|(_, q)| q).unwrap_or("");
                let mut file_path = None;
                for pair in query.split('&') {
                    if let Some((k, v)) = pair.split_once('=') {
                        if k == "path" {
                            file_path = Some(percent_decode(v));
                        }
                    }
                }
                let Some(path_str) = file_path else {
                    responder.respond(
                        Response::builder()
                            .status(StatusCode::BAD_REQUEST)
                            .body(Vec::new())
                            .unwrap(),
                    );
                    return;
                };

                let resp = tokio::task::spawn_blocking(move || {
                    let path = std::path::Path::new(&path_str);
                    let Ok(meta) = fs::metadata(path) else {
                        return Response::builder()
                            .status(StatusCode::NOT_FOUND)
                            .body(Vec::new())
                            .unwrap();
                    };
                    if !meta.is_file() {
                        return Response::builder()
                            .status(StatusCode::NOT_FOUND)
                            .body(Vec::new())
                            .unwrap();
                    }
                    let total = meta.len();
                    let mime = detect_mime(path, false, true);

                    if total == 0 {
                        return Response::builder()
                            .status(StatusCode::OK)
                            .header(CONTENT_TYPE, mime)
                            .header(CONTENT_LENGTH, "0")
                            .header(ACCEPT_RANGES, "bytes")
                            .header(ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                            .body(Vec::new())
                            .unwrap();
                    }

                    let Ok(mut f) = File::open(path) else {
                        return Response::builder()
                            .status(StatusCode::INTERNAL_SERVER_ERROR)
                            .body(Vec::new())
                            .unwrap();
                    };

                    if let Some(ref range_str) = range_hdr {
                        let Some((start, end)) = parse_byte_range(range_str, total) else {
                            return Response::builder()
                                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                                .header(CONTENT_RANGE, format!("bytes */{total}"))
                                .header(ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                                .body(Vec::new())
                                .unwrap();
                        };
                        let len = (end - start + 1) as usize;
                        if f.seek(SeekFrom::Start(start)).is_err() {
                            return Response::builder()
                                .status(StatusCode::INTERNAL_SERVER_ERROR)
                                .body(Vec::new())
                                .unwrap();
                        }
                        let mut buf = vec![0u8; len];
                        if f.read_exact(&mut buf).is_err() {
                            return Response::builder()
                                .status(StatusCode::INTERNAL_SERVER_ERROR)
                                .body(Vec::new())
                                .unwrap();
                        }
                        return Response::builder()
                            .status(StatusCode::PARTIAL_CONTENT)
                            .header(CONTENT_TYPE, mime)
                            .header(CONTENT_LENGTH, len.to_string())
                            .header(CONTENT_RANGE, format!("bytes {start}-{end}/{total}"))
                            .header(ACCEPT_RANGES, "bytes")
                            .header(ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                            .body(buf)
                            .unwrap();
                    }

                    if total <= 64 * 1024 * 1024 {
                        let mut buf = Vec::with_capacity(total as usize);
                        if f.read_to_end(&mut buf).is_err() {
                            return Response::builder()
                                .status(StatusCode::INTERNAL_SERVER_ERROR)
                                .body(Vec::new())
                                .unwrap();
                        }
                        Response::builder()
                            .status(StatusCode::OK)
                            .header(CONTENT_TYPE, mime)
                            .header(CONTENT_LENGTH, buf.len().to_string())
                            .header(ACCEPT_RANGES, "bytes")
                            .header(ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                            .body(buf)
                            .unwrap()
                    } else {
                        let end = (4 * 1024 * 1024 - 1).min(total - 1);
                        let len = (end + 1) as usize;
                        let mut buf = vec![0u8; len];
                        if f.read_exact(&mut buf).is_err() {
                            return Response::builder()
                                .status(StatusCode::INTERNAL_SERVER_ERROR)
                                .body(Vec::new())
                                .unwrap();
                        }
                        Response::builder()
                            .status(StatusCode::PARTIAL_CONTENT)
                            .header(CONTENT_TYPE, mime)
                            .header(CONTENT_LENGTH, len.to_string())
                            .header(CONTENT_RANGE, format!("bytes 0-{end}/{total}"))
                            .header(ACCEPT_RANGES, "bytes")
                            .header(ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                            .body(buf)
                            .unwrap()
                    }
                })
                .await
                .unwrap_or_else(|_| {
                    Response::builder()
                        .status(StatusCode::INTERNAL_SERVER_ERROR)
                        .body(Vec::new())
                        .unwrap()
                });

                responder.respond(resp);
            });
        })
        .register_asynchronous_uri_scheme_protocol("pdf", move |_ctx, request, responder| {
            let pdfs = pdfs_proto.clone();
            let uri = request.uri().to_string();
            tauri::async_runtime::spawn(async move {
                let query = uri.split_once('?').map(|(_, q)| q).unwrap_or("");
                let mut file_path = None;
                let mut page: u32 = 1;
                let mut dpi: u32 = 144;
                for pair in query.split('&') {
                    if let Some((k, v)) = pair.split_once('=') {
                        match k {
                            "path" => file_path = Some(percent_decode(v)),
                            "page" => page = v.parse().unwrap_or(1),
                            "dpi" => dpi = v.parse().unwrap_or(144),
                            _ => {}
                        }
                    }
                }
                let Some(path_str) = file_path else {
                    responder.respond(
                        Response::builder()
                            .status(StatusCode::BAD_REQUEST)
                            .body(Vec::new())
                            .unwrap(),
                    );
                    return;
                };
                match pdfs.render_page(std::path::Path::new(&path_str), page, dpi).await {
                    Ok(bytes) => {
                        responder.respond(
                            Response::builder()
                                .status(StatusCode::OK)
                                .header(CONTENT_TYPE, "image/jpeg")
                                .header(ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                                .header("Cache-Control", "public, max-age=86400")
                                .body(bytes)
                                .unwrap(),
                        );
                    }
                    Err(_) => {
                        responder.respond(
                            Response::builder()
                                .status(StatusCode::NOT_FOUND)
                                .body(Vec::new())
                                .unwrap(),
                        );
                    }
                }
            });
        })
        .setup(move |app| {
            eprintln!(
                "[Overfiles] checkpoint rust-setup-start: {} ms",
                PROCESS_START.get().map(|t| t.elapsed().as_millis()).unwrap_or(0)
            );
            app.manage(AppState {
                ops: Arc::new(OperationState::new()),
                thumbs: thumbs.clone(),
                pdfs: pdfs.clone(),
                media_server: OnceLock::new(),
                clipboard: Arc::new(ClipboardManager::new()),
                watcher: OnceLock::new(),
                initial_path,
                settings: Arc::new(SettingsStore::load()),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            mark_startup_ready,
            startup_checkpoint,
            get_initial_path,
            get_xdg_dirs,
            list_mounts,
            list_directory,
            search_directory,
            cancel_search,
            watch_directory,
            cmd_create_folder,
            cmd_create_file,
            cmd_rename_entry,
            cmd_set_permissions,
            cmd_get_file_details,
            cmd_calculate_folder_size,
            cmd_list_zip_contents,
            cmd_preview_zip_entry,
            cmd_extract_zip,
            cmd_get_pdf_info,
            cmd_search_pdf,
            cmd_extract_pdf_page_text,
            cmd_load_pdf_annotations,
            cmd_save_pdf_annotations,
            cmd_save_image_data,
            cmd_list_video_subtitles,
            cmd_load_subtitle_vtt,
            get_media_server_info,
            cmd_read_text_file,
            cmd_save_text_file,
            start_file_operation,
            cancel_operation,
            resolve_conflict,
            cmd_empty_trash,
            undo_last_operation,
            list_undo_records,
            clipboard_set,
            clipboard_get,
            clipboard_clear,
            open_path,
            cmd_open_in_terminal,
            open_with_app,
            list_apps_for_mime,
            install_desktop_entry,
            set_default_app,
            path_exists,
            get_system_metrics,
            get_settings,
            save_settings,
            reset_settings,
            get_config_dir,
            clear_thumbnail_cache,
        ])
        .run(tauri::generate_context!())
        .expect("error while running overfiles application");
}
