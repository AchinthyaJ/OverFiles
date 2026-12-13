use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum EntryKind {
    Directory,
    File,
    Symlink,
    Other,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub path: String,
    pub name: String,
    pub kind: EntryKind,
    pub is_hidden: bool,
    pub is_symlink: bool,
    pub symlink_target: Option<String>,
    pub size: u64,
    pub modified_ms: Option<i64>,
    pub created_ms: Option<i64>,
    pub accessed_ms: Option<i64>,
    pub mode: u32,
    pub permissions_text: String,
    pub owner: String,
    pub group: String,
    pub mime_type: String,
    pub extension: Option<String>,
    pub is_executable: bool,
    pub is_read_only: bool,
    pub has_thumbnail: bool,
    pub trash_original_path: Option<String>,
    pub trash_deleted_at_ms: Option<i64>,
    pub trash_info_name: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirChunk {
    pub request_id: u64,
    pub path: String,
    pub entries: Vec<FileEntry>,
    pub done: bool,
    pub total_so_far: usize,
    pub elapsed_ms: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct XdgDirs {
    pub home: String,
    pub desktop: Option<String>,
    pub documents: Option<String>,
    pub downloads: Option<String>,
    pub pictures: Option<String>,
    pub music: Option<String>,
    pub videos: Option<String>,
    pub trash: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MountInfo {
    pub id: String,
    pub name: String,
    pub mount_point: String,
    pub device: String,
    pub fs_type: String,
    pub total_bytes: u64,
    pub available_bytes: u64,
    pub used_bytes: u64,
    pub is_removable: bool,
    pub is_network: bool,
    pub is_read_only: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FileOpKind {
    Copy,
    Move,
    Trash,
    Delete,
    Restore,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ConflictAction {
    Overwrite,
    Skip,
    KeepBoth,
    Cancel,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictInfo {
    pub source_path: String,
    pub target_path: String,
    pub target_name: String,
    pub source_size: u64,
    pub target_size: u64,
    pub source_modified_ms: Option<i64>,
    pub target_modified_ms: Option<i64>,
    pub is_directory: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpProgressEvent {
    pub op_id: String,
    pub kind: FileOpKind,
    pub status: String, // "running" | "conflict" | "completed" | "cancelled" | "error"
    pub current_item: String,
    pub completed_items: usize,
    pub total_items: usize,
    pub bytes_done: u64,
    pub total_bytes: u64,
    pub conflict: Option<ConflictInfo>,
    pub error: Option<String>,
    pub affected_paths: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppAssociation {
    pub desktop_id: String,
    pub name: String,
    pub comment: Option<String>,
    pub exec: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub search_id: u64,
    pub entries: Vec<FileEntry>,
    pub done: bool,
    pub scanned: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FsWatchBatch {
    pub watched_path: String,
    pub changed_paths: Vec<String>,
    pub needs_full_reload: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoRecord {
    pub id: String,
    pub label: String,
    pub kind: String, // "rename" | "trash" | "create" | "move"
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemMetrics {
    pub rss_bytes: u64,
    pub startup_ms: u64,
    pub default_fm_id: Option<String>,
    pub is_default_fm: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileDetails {
    pub entry: FileEntry,
    pub child_count: Option<usize>,
    pub text_preview: Option<String>,
    pub image_dimensions: Option<(u32, u32)>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderSizeResult {
    pub total_bytes: u64,
    pub item_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZipEntryInfo {
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    pub compressed_size: u64,
    pub uncompressed_size: u64,
    pub compression_method: String,
    pub modified_ms: Option<i64>,
    pub crc32: u32,
    pub is_encrypted: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZipListing {
    pub archive_path: String,
    pub archive_size: u64,
    pub total_files: usize,
    pub total_dirs: usize,
    pub total_uncompressed: u64,
    pub total_compressed: u64,
    pub entries: Vec<ZipEntryInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZipEntryPreview {
    pub path: String,
    pub mime_type: String,
    pub size: u64,
    pub text: Option<String>,
    pub data_url: Option<String>,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfInfo {
    pub path: String,
    pub page_count: u32,
    pub title: Option<String>,
    pub author: Option<String>,
    pub page_width_pts: f64,
    pub page_height_pts: f64,
    pub file_size: u64,
    pub encrypted: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfSearchHit {
    pub page: u32,
    pub snippet: String,
    pub matches: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleTrackInfo {
    pub id: String,
    pub label: String,
    pub language: Option<String>,
    pub source_kind: String, // "file" | "embedded"
    pub path: String,
    pub stream_index: Option<u32>,
    pub is_matching: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaServerInfo {
    pub port: u16,
    pub token: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextFileContent {
    pub path: String,
    pub content: String,
    pub size: u64,
    pub line_count: usize,
    pub is_read_only: bool,
    pub lossy: bool,
}
