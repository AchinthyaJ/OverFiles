import { Channel, invoke } from "@tauri-apps/api/core";
import type {
  AppAssociation,
  ClipboardMode,
  ClipboardState,
  ConflictAction,
  DirChunk,
  FileDetails,
  FileEntry,
  FileOpKind,
  FolderSizeResult,
  MediaServerInfo,
  MountInfo,
  OpProgressEvent,
  PdfInfo,
  PdfSearchHit,
  SearchHit,
  SubtitleTrackInfo,
  TextFileContent,
  UndoRecord,
  XdgDirs,
  ZipEntryPreview,
  ZipListing,
} from "@/types/explorer";
import { VIRTUAL_HOME, VIRTUAL_RECENT, VIRTUAL_TRASH } from "@/types/explorer";
import type { Settings } from "@/types/settings";

export const api = {
  markStartupReady: () => invoke<number>("mark_startup_ready"),
  startupCheckpoint: (label: string) => invoke<void>("startup_checkpoint", { label }).catch(() => {}),
  getInitialPath: () => invoke<string | null>("get_initial_path"),
  getXdgDirs: () => invoke<XdgDirs>("get_xdg_dirs"),
  listMounts: () => invoke<MountInfo[]>("list_mounts"),

  listDirectory: (
    tabId: string,
    path: string,
    requestId: number,
    showHidden: boolean,
    onChunk: (chunk: DirChunk) => void,
  ) => {
    const channel = new Channel<DirChunk>();
    channel.onmessage = onChunk;
    return invoke<void>("list_directory", {
      tabId,
      path,
      requestId,
      showHidden,
      onChunk: channel,
    });
  },

  searchDirectory: (
    root: string,
    query: string,
    searchId: number,
    showHidden: boolean,
    onHit: (hit: SearchHit) => void,
  ) => {
    const channel = new Channel<SearchHit>();
    channel.onmessage = onHit;
    return invoke<void>("search_directory", {
      root,
      query,
      searchId,
      showHidden,
      onHit: channel,
    });
  },

  cancelSearch: (searchId: number) => invoke<void>("cancel_search", { searchId }),
  watchDirectory: (path: string) => invoke<void>("watch_directory", { path }),
  createFolder: (parent: string, name: string) =>
    invoke<FileEntry>("cmd_create_folder", { parent, name }),
  createFile: (parent: string, name: string) =>
    invoke<FileEntry>("cmd_create_file", { parent, name }),
  renameEntry: (path: string, newName: string) =>
    invoke<FileEntry>("cmd_rename_entry", { path, newName }),
  setPermissions: (path: string, mode: number) =>
    invoke<FileEntry>("cmd_set_permissions", { path, mode }),
  getFileDetails: (path: string) =>
    invoke<FileDetails>("cmd_get_file_details", { path }),
  calculateFolderSize: (path: string) =>
    invoke<FolderSizeResult>("cmd_calculate_folder_size", { path }),
  listZipContents: (path: string) =>
    invoke<ZipListing>("cmd_list_zip_contents", { path }),
  previewZipEntry: (archivePath: string, entryPath: string) =>
    invoke<ZipEntryPreview>("cmd_preview_zip_entry", { archivePath, entryPath }),
  extractZip: (archivePath: string, destDir: string, entryPaths?: string[] | null) =>
    invoke<string[]>("cmd_extract_zip", {
      archivePath,
      destDir,
      entryPaths: entryPaths ?? null,
    }),

  getPdfInfo: (path: string) => invoke<PdfInfo>("cmd_get_pdf_info", { path }),
  searchPdf: (path: string, query: string) =>
    invoke<PdfSearchHit[]>("cmd_search_pdf", { path, query }),
  extractPdfPageText: (path: string, page: number) =>
    invoke<string>("cmd_extract_pdf_page_text", { path, page }),
  loadPdfAnnotations: (path: string) =>
    invoke<string>("cmd_load_pdf_annotations", { path }),
  savePdfAnnotations: (path: string, json: string) =>
    invoke<void>("cmd_save_pdf_annotations", { path, json }),

  saveImageData: (path: string, dataUrl: string) =>
    invoke<FileEntry>("cmd_save_image_data", { path, dataUrl }),
  listVideoSubtitles: (videoPath: string) =>
    invoke<SubtitleTrackInfo[]>("cmd_list_video_subtitles", { videoPath }),
  loadSubtitleVtt: (sourceKind: string, path: string, streamIndex?: number | null) =>
    invoke<string>("cmd_load_subtitle_vtt", {
      sourceKind,
      path,
      streamIndex: streamIndex ?? null,
    }),
  getMediaServerInfo: () => invoke<MediaServerInfo>("get_media_server_info"),
  readTextFile: (path: string) => invoke<TextFileContent>("cmd_read_text_file", { path }),
  saveTextFile: (path: string, content: string) =>
    invoke<FileEntry>("cmd_save_text_file", { path, content }),

  startFileOperation: (
    opId: string,
    kind: FileOpKind,
    sources: string[],
    destDir: string | null,
    onProgress: (ev: OpProgressEvent) => void,
  ) => {
    const channel = new Channel<OpProgressEvent>();
    channel.onmessage = onProgress;
    return invoke<void>("start_file_operation", {
      opId,
      kind,
      sources,
      destDir,
      onProgress: channel,
    });
  },

  cancelOperation: (opId: string) => invoke<void>("cancel_operation", { opId }),
  resolveConflict: (opId: string, action: ConflictAction, applyToAll: boolean) =>
    invoke<void>("resolve_conflict", { opId, action, applyToAll }),
  emptyTrash: () => invoke<number>("cmd_empty_trash"),
  undoLastOperation: () => invoke<string>("undo_last_operation"),
  listUndoRecords: () => invoke<UndoRecord[]>("list_undo_records"),

  clipboardSet: (mode: ClipboardMode, paths: string[]) =>
    invoke<void>("clipboard_set", { mode, paths }),
  clipboardGet: () => invoke<ClipboardState | null>("clipboard_get"),
  clipboardClear: () => invoke<void>("clipboard_clear"),

  openPath: (path: string) => invoke<void>("open_path", { path }),
  openInTerminal: (path: string) => invoke<void>("cmd_open_in_terminal", { path }),
  openWithApp: (path: string, desktopId: string) =>
    invoke<void>("open_with_app", { path, desktopId }),
  listAppsForMime: (mime: string) =>
    invoke<AppAssociation[]>("list_apps_for_mime", { mime }),
  setDefaultApp: (mime: string, desktopId: string) =>
    invoke<void>("set_default_app", { mime, desktopId }),
  installDesktopEntry: (setDefault: boolean) =>
    invoke<string>("install_desktop_entry", { setDefault }),
  pathExists: (path: string) => invoke<boolean>("path_exists", { path }),

  getSettings: () => invoke<Settings>("get_settings"),
  saveSettings: (settings: Settings) => invoke<Settings>("save_settings", { settings }),
  resetSettings: () => invoke<Settings>("reset_settings"),
  getConfigDir: () => invoke<string>("get_config_dir"),
  clearThumbnailCache: () => invoke<void>("clear_thumbnail_cache"),
};

export function thumbUrl(path: string, size = 192, version?: number | null): string {
  const v = version ? `&v=${version}` : "";
  return `thumb://localhost/${size}?path=${encodeURIComponent(path)}&size=${size}${v}`;
}

export function mediaUrl(path: string, version?: number | null): string {
  const v = version ? `&v=${version}` : "";
  return `media://localhost/file?path=${encodeURIComponent(path)}${v}`;
}

export function httpVideoUrl(
  server: MediaServerInfo,
  path: string,
  transcode = false,
  startSec = 0,
): string {
  const route = transcode ? "transcode" : "media";
  const start = transcode && startSec > 0 ? `&start=${startSec.toFixed(2)}` : "";
  return `http://127.0.0.1:${server.port}/${route}?token=${encodeURIComponent(server.token)}&path=${encodeURIComponent(path)}${start}`;
}

export function pdfPageUrl(
  path: string,
  page: number,
  dpi = 144,
  version?: number | null,
): string {
  const v = version ? `&v=${version}` : "";
  return `pdf://localhost/page?path=${encodeURIComponent(path)}&page=${page}&dpi=${dpi}${v}`;
}

const IMAGE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "jfif",
  "webp",
  "gif",
  "bmp",
  "ico",
  "svg",
  "avif",
  "apng",
  "tif",
  "tiff",
]);

const VIDEO_EXTENSIONS = new Set([
  "mp4",
  "m4v",
  "webm",
  "mkv",
  "mov",
  "avi",
  "ogv",
  "wmv",
  "flv",
  "3gp",
]);

export function isImageEntry(entry: FileEntry): boolean {
  if (entry.kind === "directory") return false;
  if (entry.mimeType.startsWith("image/")) return true;
  return Boolean(entry.extension && IMAGE_EXTENSIONS.has(entry.extension.toLowerCase()));
}

export function isVideoEntry(entry: FileEntry): boolean {
  if (entry.kind === "directory") return false;
  if (entry.mimeType.startsWith("video/")) return true;
  return Boolean(entry.extension && VIDEO_EXTENSIONS.has(entry.extension.toLowerCase()));
}

export function isPdfEntry(entry: FileEntry): boolean {
  if (entry.kind === "directory") return false;
  return entry.extension?.toLowerCase() === "pdf" || entry.mimeType === "application/pdf";
}

const ARCHIVE_SUFFIXES = [
  ".zip",
  ".cbz",
  ".jar",
  ".tar",
  ".tar.gz",
  ".tgz",
  ".tar.bz2",
  ".tbz2",
  ".tar.xz",
  ".txz",
  ".tar.zst",
  ".tzst",
  ".7z",
  ".rar",
];

export function isArchiveEntry(entry: FileEntry): boolean {
  if (entry.kind === "directory") return false;
  const lower = entry.name.toLowerCase();
  if (ARCHIVE_SUFFIXES.some((s) => lower.endsWith(s))) return true;
  return (
    entry.mimeType === "application/zip" ||
    entry.mimeType === "application/x-zip-compressed" ||
    entry.mimeType === "application/x-7z-compressed" ||
    entry.mimeType === "application/x-tar" ||
    entry.mimeType === "application/gzip" ||
    entry.mimeType === "application/x-rar-compressed" ||
    entry.mimeType === "application/vnd.rar"
  );
}

export const isZipEntry = isArchiveEntry;

const TEXT_EXTENSIONS = new Set([
  "txt",
  "md",
  "markdown",
  "log",
  "csv",
  "tsv",
  "json",
  "jsonl",
  "toml",
  "yaml",
  "yml",
  "ini",
  "conf",
  "cfg",
  "env",
  "rs",
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "py",
  "go",
  "c",
  "cpp",
  "cc",
  "h",
  "hpp",
  "java",
  "kt",
  "rb",
  "php",
  "sh",
  "bash",
  "zsh",
  "fish",
  "css",
  "scss",
  "less",
  "html",
  "htm",
  "xml",
  "sql",
  "srt",
  "vtt",
  "gitignore",
  "dockerignore",
  "editorconfig",
]);

const TEXT_EXACT_NAMES = new Set([
  "readme",
  "license",
  "licence",
  "makefile",
  "dockerfile",
  "changelog",
  "authors",
  ".gitignore",
  ".env",
]);

export function isTextEntry(entry: FileEntry): boolean {
  if (entry.kind === "directory") return false;
  if (entry.mimeType.startsWith("text/")) return true;
  if (
    entry.mimeType === "application/json" ||
    entry.mimeType === "application/javascript" ||
    entry.mimeType === "application/typescript" ||
    entry.mimeType === "application/xml" ||
    entry.mimeType === "application/toml" ||
    entry.mimeType === "application/x-yaml" ||
    entry.mimeType === "application/x-sh" ||
    entry.mimeType === "application/x-shellscript"
  ) {
    return true;
  }
  if (entry.extension && TEXT_EXTENSIONS.has(entry.extension.toLowerCase())) {
    return true;
  }
  return TEXT_EXACT_NAMES.has(entry.name.toLowerCase());
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / 1024 ** idx;
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatDate(ms: number | null): string {
  if (!ms) return "—";
  return dateFormatter.format(ms);
}

export function getDisplayNameForPath(path: string): string {
  if (path === VIRTUAL_HOME) return "Home";
  if (path === VIRTUAL_RECENT) return "Recent";
  if (path === VIRTUAL_TRASH) return "Trash";
  if (path === "/") return "/";
  const parts = path.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

export function getParentPath(path: string): string | null {
  if (path.startsWith("overfiles://") || path === "/") return null;
  const trimmed = path.replace(/\/+$/, "");
  const idx = trimmed.lastIndexOf("/");
  if (idx <= 0) return "/";
  return trimmed.slice(0, idx);
}

export function isVirtualPath(path: string): boolean {
  return path.startsWith("overfiles://");
}
