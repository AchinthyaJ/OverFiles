import type { SortDir, SortField, ThemeMode, ViewMode } from "@/types/explorer";

export type StartupLocation = "home" | "homeDirectory" | "lastVisited" | "custom";
export type ClickMode = "single" | "double";
export type Density = "compact" | "comfortable" | "spacious";
export type AssociationMode = "internal" | "external";
export type ConflictDefault = "ask" | "overwrite" | "skip" | "keepBoth";

export interface FileAssociation {
  mode: AssociationMode;
  desktopId: string | null;
}

export interface FileAssociationSettings {
  images: FileAssociation;
  text: FileAssociation;
  pdf: FileAssociation;
  videos: FileAssociation;
  archives: FileAssociation;
}

export interface GeneralSettings {
  startupLocation: StartupLocation;
  customStartupPath: string | null;
  lastVisitedPath: string | null;
  clickMode: ClickMode;
}

export interface AppearanceSettings {
  theme: ThemeMode;
  accentColor: string;
  uiScale: number;
  density: Density;
  sidebarWidth: number;
  customFont: string | null;
}

export interface FileExplorerSettings {
  defaultView: ViewMode;
  defaultSortField: SortField;
  defaultSortDirection: SortDir;
  showHidden: boolean;
  thumbnailsEnabled: boolean;
}

export interface FileOperationsSettings {
  confirmTrash: boolean;
  confirmPermanentDelete: boolean;
  conflictDefault: ConflictDefault;
}

export interface AdvancedSettings {
  debugLogging: boolean;
}

export interface Settings {
  schemaVersion: number;
  general: GeneralSettings;
  appearance: AppearanceSettings;
  fileExplorer: FileExplorerSettings;
  fileAssociations: FileAssociationSettings;
  fileOperations: FileOperationsSettings;
  advanced: AdvancedSettings;
}

export type FileAssociationCategory = keyof FileAssociationSettings;

export const ACCENT_PRESETS = [
  "#0ea5e9",
  "#6366f1",
  "#8b5cf6",
  "#ec4899",
  "#ef4444",
  "#f97316",
  "#eab308",
  "#22c55e",
  "#14b8a6",
  "#64748b",
] as const;
