export type EntryKind = "directory" | "file" | "symlink" | "other";

export interface FileEntry {
  path: string;
  name: string;
  kind: EntryKind;
  isHidden: boolean;
  isSymlink: boolean;
  symlinkTarget: string | null;
  size: number;
  modifiedMs: number | null;
  createdMs: number | null;
  accessedMs: number | null;
  mode: number;
  permissionsText: string;
  owner: string;
  group: string;
  mimeType: string;
  extension: string | null;
  isExecutable: boolean;
  isReadOnly: boolean;
  hasThumbnail: boolean;
  trashOriginalPath: string | null;
  trashDeletedAtMs: number | null;
  trashInfoName: string | null;
}

export interface DirChunk {
  requestId: number;
  path: string;
  entries: FileEntry[];
  done: boolean;
  totalSoFar: number;
  elapsedMs: number;
}

export interface XdgDirs {
  home: string;
  desktop: string | null;
  documents: string | null;
  downloads: string | null;
  pictures: string | null;
  music: string | null;
  videos: string | null;
  trash: string;
}

export interface MountInfo {
  id: string;
  name: string;
  mountPoint: string;
  device: string;
  fsType: string;
  totalBytes: number;
  availableBytes: number;
  usedBytes: number;
  isRemovable: boolean;
  isNetwork: boolean;
  isReadOnly: boolean;
}

export type FileOpKind = "copy" | "move" | "trash" | "delete" | "restore";
export type ConflictAction = "overwrite" | "skip" | "keepBoth" | "cancel";

export interface ConflictInfo {
  sourcePath: string;
  targetPath: string;
  targetName: string;
  sourceSize: number;
  targetSize: number;
  sourceModifiedMs: number | null;
  targetModifiedMs: number | null;
  isDirectory: boolean;
}

export interface OpProgressEvent {
  opId: string;
  kind: FileOpKind;
  status: "running" | "conflict" | "completed" | "cancelled" | "error";
  currentItem: string;
  completedItems: number;
  totalItems: number;
  bytesDone: number;
  totalBytes: number;
  conflict: ConflictInfo | null;
  error: string | null;
  affectedPaths: string[];
}

export interface AppAssociation {
  desktopId: string;
  name: string;
  comment: string | null;
  exec: string;
  isDefault: boolean;
}

export interface SearchHit {
  searchId: number;
  entries: FileEntry[];
  done: boolean;
  scanned: number;
}

export interface FsWatchBatch {
  watchedPath: string;
  changedPaths: string[];
  needsFullReload: boolean;
}

export interface UndoRecord {
  id: string;
  label: string;
  kind: string;
}

export interface FileDetails {
  entry: FileEntry;
  childCount: number | null;
  textPreview: string | null;
  imageDimensions: [number, number] | null;
}

export interface FolderSizeResult {
  totalBytes: number;
  itemCount: number;
}

export interface ZipEntryInfo {
  path: string;
  name: string;
  isDir: boolean;
  compressedSize: number;
  uncompressedSize: number;
  compressionMethod: string;
  modifiedMs: number | null;
  crc32: number;
  isEncrypted: boolean;
}

export interface ZipListing {
  archivePath: string;
  archiveSize: number;
  totalFiles: number;
  totalDirs: number;
  totalUncompressed: number;
  totalCompressed: number;
  entries: ZipEntryInfo[];
}

export interface ZipEntryPreview {
  path: string;
  mimeType: string;
  size: number;
  text: string | null;
  dataUrl: string | null;
  truncated: boolean;
}

export interface PdfInfo {
  path: string;
  pageCount: number;
  title: string | null;
  author: string | null;
  pageWidthPts: number;
  pageHeightPts: number;
  fileSize: number;
  encrypted: boolean;
}

export interface PdfSearchHit {
  page: number;
  snippet: string;
  matches: number;
}

export interface SubtitleTrackInfo {
  id: string;
  label: string;
  language: string | null;
  sourceKind: "file" | "embedded";
  path: string;
  streamIndex: number | null;
  isMatching: boolean;
}

export interface MediaServerInfo {
  port: number;
  token: string;
}

export interface TextFileContent {
  path: string;
  content: string;
  size: number;
  lineCount: number;
  isReadOnly: boolean;
  lossy: boolean;
}

export type ClipboardMode = "copy" | "cut";

export interface ClipboardState {
  mode: ClipboardMode;
  paths: string[];
}

export type ViewMode = "large" | "medium" | "small" | "list" | "details";
export type SortField = "name" | "modified" | "type" | "size";
export type SortDir = "asc" | "desc";
export type ThemeMode = "system" | "light" | "dark";

export type ViewerKind = "image" | "video" | "pdf" | "archive" | "text";

export interface ViewerTabData {
  kind: ViewerKind;
  entry: FileEntry;
  siblings?: FileEntry[];
}

export interface TabState {
  id: string;
  path: string;
  history: string[];
  historyIndex: number;
  scrollTop: number;
  viewer?: ViewerTabData;
}

export const VIRTUAL_HOME = "overfiles://home";
export const VIRTUAL_RECENT = "overfiles://recent";
export const VIRTUAL_TRASH = "overfiles://trash";
