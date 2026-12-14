import { useEffect, useMemo, useState } from "react";
import { StaticIcon as HugeiconsIcon } from "@/components/StaticIcon";
import {
  Cancel01Icon,
  ComputerIcon,
  FolderOpenIcon,
  InformationCircleIcon,
  MouseLeftClick01Icon,
  PaintBoardIcon,
  Search01Icon,
  Settings02Icon,
  Shield01Icon,
} from "@/lib/icons";
import { GlassButton } from "@/components/static-ui/glass-button";
import { api } from "@/lib/ipc";
import type { AppAssociation } from "@/types/explorer";
import {
  ACCENT_PRESETS,
  type FileAssociationCategory,
  type Settings,
} from "@/types/settings";

const CATEGORIES = [
  { id: "general", label: "General", icon: Settings02Icon },
  { id: "appearance", label: "Appearance", icon: PaintBoardIcon },
  { id: "fileExplorer", label: "File Explorer", icon: FolderOpenIcon },
  { id: "fileAssociations", label: "File Associations", icon: MouseLeftClick01Icon },
  { id: "fileOperations", label: "File Operations", icon: Shield01Icon },
  { id: "advanced", label: "Advanced", icon: ComputerIcon },
  { id: "about", label: "About", icon: InformationCircleIcon },
] as const;

type CategoryId = (typeof CATEGORIES)[number]["id"];

const SEARCH_INDEX: { category: CategoryId; label: string }[] = [
  { category: "general", label: "Startup location" },
  { category: "general", label: "Click to open (single / double click)" },
  { category: "general", label: "Set as default file manager" },
  { category: "appearance", label: "Theme (light, dark, system)" },
  { category: "appearance", label: "Accent color" },
  { category: "appearance", label: "Interface scaling" },
  { category: "appearance", label: "Density (compact, comfortable, spacious)" },
  { category: "appearance", label: "Application font" },
  { category: "fileExplorer", label: "Default view" },
  { category: "fileExplorer", label: "Default sorting" },
  { category: "fileExplorer", label: "Show hidden files" },
  { category: "fileExplorer", label: "Thumbnails" },
  { category: "fileAssociations", label: "Images" },
  { category: "fileAssociations", label: "Text and code files" },
  { category: "fileAssociations", label: "PDF documents" },
  { category: "fileAssociations", label: "Videos" },
  { category: "fileAssociations", label: "Archives" },
  { category: "fileOperations", label: "Confirm before trash" },
  { category: "fileOperations", label: "Confirm before permanent deletion" },
  { category: "fileOperations", label: "File conflict behavior" },
  { category: "advanced", label: "Open configuration folder" },
  { category: "advanced", label: "Clear thumbnail cache" },
  { category: "advanced", label: "Debug logging" },
  { category: "advanced", label: "Reset all settings" },
  { category: "about", label: "Version" },
  { category: "about", label: "License" },
  { category: "about", label: "GitHub repository" },
];

function Row({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-6 py-3">
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-neutral-900 dark:text-neutral-100">
          {label}
        </div>
        {description && (
          <div className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
            {description}
          </div>
        )}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="relative h-5 w-9 shrink-0 cursor-pointer rounded-full transition-colors"
      style={{ backgroundColor: checked ? "var(--rf-accent)" : "rgba(128,128,128,0.35)" }}
    >
      <span
        className="absolute top-0.5 size-4 rounded-full bg-white shadow"
        style={{ left: checked ? "18px" : "2px" }}
      />
    </button>
  );
}

function Select<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      className="cursor-pointer rounded-lg border border-black/10 bg-white/80 px-2.5 py-1.5 text-[13px] text-neutral-900 outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 dark:border-white/15 dark:bg-white/10 dark:text-white"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mb-1 text-sm font-semibold tracking-tight text-neutral-800 dark:text-neutral-100">
      {children}
    </h3>
  );
}

const ASSOCIATION_LABELS: Record<FileAssociationCategory, { label: string; mime: string }> = {
  images: { label: "Images", mime: "image/png" },
  text: { label: "Text and source code files", mime: "text/plain" },
  pdf: { label: "PDF documents", mime: "application/pdf" },
  videos: { label: "Videos", mime: "video/mp4" },
  archives: { label: "Compressed archives", mime: "application/zip" },
};

function FileAssociationRow({
  category,
  settings,
  onUpdate,
}: {
  category: FileAssociationCategory;
  settings: Settings;
  onUpdate: (patch: Partial<Settings["fileAssociations"]>) => void;
}) {
  const { label, mime } = ASSOCIATION_LABELS[category];
  const assoc = settings.fileAssociations[category];
  const [apps, setApps] = useState<AppAssociation[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => {
    if (!pickerOpen) return;
    api.listAppsForMime(mime).then(setApps).catch(() => setApps([]));
  }, [pickerOpen, mime]);

  const chosenApp = apps.find((a) => a.desktopId === assoc.desktopId);

  return (
    <div className="border-b border-black/6 py-3 last:border-0 dark:border-white/8">
      <div className="flex items-center justify-between gap-6">
        <div className="text-[13px] font-medium text-neutral-900 dark:text-neutral-100">
          {label}
        </div>
        <Select
          value={assoc.mode}
          onChange={(mode) => onUpdate({ [category]: { ...assoc, mode } })}
          options={[
            { value: "internal", label: "Overfiles viewer" },
            { value: "external", label: "External app" },
          ]}
        />
      </div>
      {assoc.mode === "external" && (
        <div className="mt-2 flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
          <span>
            {assoc.desktopId
              ? `Opens with ${chosenApp?.name ?? assoc.desktopId}`
              : "Opens with the system default app"}
          </span>
          <button
            type="button"
            onClick={() => setPickerOpen((v) => !v)}
            className="cursor-pointer font-medium text-neutral-700 hover:underline dark:text-neutral-200"
          >
            Choose app…
          </button>
          {assoc.desktopId && (
            <button
              type="button"
              onClick={() => onUpdate({ [category]: { ...assoc, desktopId: null } })}
              className="cursor-pointer font-medium text-neutral-700 hover:underline dark:text-neutral-200"
            >
              Restore default
            </button>
          )}
        </div>
      )}
      {pickerOpen && assoc.mode === "external" && (
        <div className="mt-2 space-y-1 rounded-lg bg-black/5 p-2 dark:bg-white/6">
          {apps.length === 0 ? (
            <div className="px-2 py-1 text-xs text-neutral-500 dark:text-neutral-400">
              No associated applications found.
            </div>
          ) : (
            apps.map((app) => (
              <button
                key={app.desktopId}
                type="button"
                onClick={() => {
                  onUpdate({ [category]: { ...assoc, desktopId: app.desktopId } });
                  setPickerOpen(false);
                }}
                className={`block w-full cursor-pointer rounded-md px-2 py-1 text-left text-xs ${
                  assoc.desktopId === app.desktopId
                    ? "bg-black/10 font-semibold dark:bg-white/15"
                    : "hover:bg-black/5 dark:hover:bg-white/8"
                }`}
              >
                {app.name}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export function SettingsView({
  settings,
  onUpdate,
  onReset,
  onClose,
}: {
  settings: Settings;
  onUpdate: <K extends keyof Settings>(section: K, patch: Partial<Settings[K]>) => void;
  onReset: () => Promise<Settings>;
  onClose: () => void;
}) {
  const [category, setCategory] = useState<CategoryId>("general");
  const [query, setQuery] = useState("");
  const [configDir, setConfigDir] = useState<string | null>(null);
  const [appVersion] = useState("0.1.1");
  const [confirmReset, setConfirmReset] = useState(false);
  const [defaultFmStatus, setDefaultFmStatus] = useState<string | null>(null);

  useEffect(() => {
    api.getConfigDir().then(setConfigDir).catch(() => {});
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return SEARCH_INDEX.filter((item) => item.label.toLowerCase().includes(q));
  }, [query]);

  return (
    <div
      data-glass-skip=""
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-[min(720px,85vh)] w-full max-w-4xl overflow-hidden rounded-2xl border border-black/10 bg-white shadow-2xl dark:border-white/10 dark:bg-[#1c1c1c]">
        <div className="flex w-56 shrink-0 flex-col border-r border-black/8 p-3 dark:border-white/10">
          <div className="mb-3 flex items-center gap-1.5 rounded-lg border border-black/10 bg-black/5 px-2 py-1.5 text-xs dark:border-white/10 dark:bg-white/6">
            <HugeiconsIcon icon={Search01Icon} className="size-3.5 shrink-0 text-neutral-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search settings"
              className="w-full bg-transparent text-neutral-900 outline-none placeholder:text-neutral-400 dark:text-white"
            />
          </div>

          {searchResults ? (
            <div className="space-y-0.5 overflow-y-auto">
              {searchResults.length === 0 ? (
                <div className="px-2 py-1 text-xs text-neutral-500 dark:text-neutral-400">
                  No matches
                </div>
              ) : (
                searchResults.map((item, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setCategory(item.category);
                      setQuery("");
                    }}
                    className="block w-full cursor-pointer truncate rounded-lg px-2.5 py-1.5 text-left text-[13px] text-neutral-700 hover:bg-black/5 dark:text-neutral-200 dark:hover:bg-white/8"
                  >
                    {item.label}
                  </button>
                ))
              )}
            </div>
          ) : (
            <nav className="space-y-0.5 overflow-y-auto">
              {CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategory(c.id)}
                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-medium"
                  style={
                    category === c.id
                      ? {
                          backgroundColor: "color-mix(in srgb, var(--rf-accent) 16%, transparent)",
                          color: "var(--rf-accent)",
                        }
                      : undefined
                  }
                >
                  <HugeiconsIcon icon={c.icon} className="size-4 shrink-0" />
                  {c.label}
                </button>
              ))}
            </nav>
          )}
        </div>

        <div className="rf-scroll min-w-0 flex-1 overflow-y-auto p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold text-neutral-900 dark:text-white">
              {CATEGORIES.find((c) => c.id === category)?.label}
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-lg p-1.5 text-neutral-500 hover:bg-black/5 dark:hover:bg-white/10"
            >
              <HugeiconsIcon icon={Cancel01Icon} className="size-4" />
            </button>
          </div>

          {category === "general" && (
            <div>
              <SectionTitle>Startup</SectionTitle>
              <Row label="Default startup location">
                <Select
                  value={settings.general.startupLocation}
                  onChange={(v) => onUpdate("general", { startupLocation: v })}
                  options={[
                    { value: "home", label: "Home" },
                    { value: "homeDirectory", label: "Home Directory" },
                    { value: "lastVisited", label: "Last Visited Directory" },
                    { value: "custom", label: "Custom Path" },
                  ]}
                />
              </Row>
              {settings.general.startupLocation === "custom" && (
                <Row label="Custom startup path">
                  <input
                    value={settings.general.customStartupPath ?? ""}
                    onChange={(e) =>
                      onUpdate("general", { customStartupPath: e.target.value || null })
                    }
                    placeholder="/home/you/Projects"
                    className="w-64 rounded-lg border border-black/10 bg-white/80 px-2.5 py-1.5 text-[13px] text-neutral-900 outline-none dark:border-white/15 dark:bg-white/10 dark:text-white"
                  />
                </Row>
              )}

              <SectionTitle>
                <span className="mt-4 block">Navigation</span>
              </SectionTitle>
              <Row
                label="Click to open"
                description="Single-click opens files and folders instead of double-click"
              >
                <Select
                  value={settings.general.clickMode}
                  onChange={(v) => onUpdate("general", { clickMode: v })}
                  options={[
                    { value: "double", label: "Double-click" },
                    { value: "single", label: "Single-click" },
                  ]}
                />
              </Row>

              <SectionTitle>
                <span className="mt-4 block">System</span>
              </SectionTitle>
              <Row
                label="Default file manager"
                description="Open folders from other apps with Overfiles"
              >
                <GlassButton
                  size="sm"
                  material="tinted"
                  onClick={async () => {
                    try {
                      await api.installDesktopEntry(true);
                      setDefaultFmStatus("Overfiles set as default file manager");
                    } catch (e) {
                      setDefaultFmStatus(`Failed: ${String(e)}`);
                    }
                  }}
                >
                  Set as Default
                </GlassButton>
              </Row>
              {defaultFmStatus && (
                <div className="text-xs text-neutral-500 dark:text-neutral-400">{defaultFmStatus}</div>
              )}
            </div>
          )}

          {category === "appearance" && (
            <div>
              <SectionTitle>Theme</SectionTitle>
              <Row label="Appearance">
                <Select
                  value={settings.appearance.theme}
                  onChange={(v) => onUpdate("appearance", { theme: v })}
                  options={[
                    { value: "system", label: "System" },
                    { value: "light", label: "Light" },
                    { value: "dark", label: "Dark" },
                  ]}
                />
              </Row>
              <Row label="Accent color">
                <div className="flex items-center gap-1.5">
                  {ACCENT_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => onUpdate("appearance", { accentColor: c })}
                      className="size-6 cursor-pointer rounded-full ring-offset-2 ring-offset-white dark:ring-offset-[#1c1c1c]"
                      style={{
                        backgroundColor: c,
                        boxShadow: settings.appearance.accentColor === c ? `0 0 0 2px ${c}` : undefined,
                      }}
                    />
                  ))}
                  <input
                    type="color"
                    value={settings.appearance.accentColor}
                    onChange={(e) => onUpdate("appearance", { accentColor: e.target.value })}
                    className="size-6 cursor-pointer rounded-full border-0 bg-transparent p-0"
                  />
                </div>
              </Row>

              <SectionTitle>
                <span className="mt-4 block">Layout</span>
              </SectionTitle>
              <Row label="Density">
                <Select
                  value={settings.appearance.density}
                  onChange={(v) => onUpdate("appearance", { density: v })}
                  options={[
                    { value: "compact", label: "Compact" },
                    { value: "comfortable", label: "Comfortable" },
                    { value: "spacious", label: "Spacious" },
                  ]}
                />
              </Row>
              <Row label="Interface scaling" description={`${Math.round(settings.appearance.uiScale * 100)}%`}>
                <input
                  type="range"
                  min={0.85}
                  max={1.3}
                  step={0.05}
                  value={settings.appearance.uiScale}
                  onChange={(e) => onUpdate("appearance", { uiScale: Number(e.target.value) })}
                  className="w-40 cursor-pointer"
                  style={{ accentColor: "var(--rf-accent)" }}
                />
              </Row>
              <Row label="Sidebar width" description={`${Math.round(settings.appearance.sidebarWidth)}px`}>
                <input
                  type="range"
                  min={180}
                  max={380}
                  step={4}
                  value={settings.appearance.sidebarWidth}
                  onChange={(e) => onUpdate("appearance", { sidebarWidth: Number(e.target.value) })}
                  className="w-40 cursor-pointer"
                  style={{ accentColor: "var(--rf-accent)" }}
                />
              </Row>
              <Row label="Application font" description="Leave blank to use the system font">
                <input
                  value={settings.appearance.customFont ?? ""}
                  onChange={(e) => onUpdate("appearance", { customFont: e.target.value || null })}
                  placeholder="System default"
                  className="w-44 rounded-lg border border-black/10 bg-white/80 px-2.5 py-1.5 text-[13px] text-neutral-900 outline-none dark:border-white/15 dark:bg-white/10 dark:text-white"
                />
              </Row>
            </div>
          )}

          {category === "fileExplorer" && (
            <div>
              <SectionTitle>Browsing</SectionTitle>
              <Row label="Default view">
                <Select
                  value={settings.fileExplorer.defaultView}
                  onChange={(v) => onUpdate("fileExplorer", { defaultView: v })}
                  options={[
                    { value: "large", label: "Large icons" },
                    { value: "medium", label: "Medium icons" },
                    { value: "small", label: "Small icons" },
                    { value: "list", label: "List" },
                    { value: "details", label: "Details" },
                  ]}
                />
              </Row>
              <Row label="Default sort field">
                <Select
                  value={settings.fileExplorer.defaultSortField}
                  onChange={(v) => onUpdate("fileExplorer", { defaultSortField: v })}
                  options={[
                    { value: "name", label: "Name" },
                    { value: "modified", label: "Date modified" },
                    { value: "size", label: "Size" },
                    { value: "type", label: "Type" },
                  ]}
                />
              </Row>
              <Row label="Default sort direction">
                <Select
                  value={settings.fileExplorer.defaultSortDirection}
                  onChange={(v) => onUpdate("fileExplorer", { defaultSortDirection: v })}
                  options={[
                    { value: "asc", label: "Ascending" },
                    { value: "desc", label: "Descending" },
                  ]}
                />
              </Row>
              <Row label="Show hidden files">
                <Toggle
                  checked={settings.fileExplorer.showHidden}
                  onChange={(v) => onUpdate("fileExplorer", { showHidden: v })}
                />
              </Row>
              <Row label="Enable thumbnails" description="Show image/video previews instead of generic icons">
                <Toggle
                  checked={settings.fileExplorer.thumbnailsEnabled}
                  onChange={(v) => onUpdate("fileExplorer", { thumbnailsEnabled: v })}
                />
              </Row>
            </div>
          )}

          {category === "fileAssociations" && (
            <div>
              <SectionTitle>Open with</SectionTitle>
              <p className="mb-2 text-xs text-neutral-500 dark:text-neutral-400">
                Choose whether each file type opens in Overfiles' built-in viewer or an external
                application.
              </p>
              {(Object.keys(ASSOCIATION_LABELS) as FileAssociationCategory[]).map((cat) => (
                <FileAssociationRow
                  key={cat}
                  category={cat}
                  settings={settings}
                  onUpdate={(patch) => onUpdate("fileAssociations", patch)}
                />
              ))}
            </div>
          )}

          {category === "fileOperations" && (
            <div>
              <SectionTitle>Confirmations</SectionTitle>
              <Row label="Confirm before moving files to Trash">
                <Toggle
                  checked={settings.fileOperations.confirmTrash}
                  onChange={(v) => onUpdate("fileOperations", { confirmTrash: v })}
                />
              </Row>
              <Row label="Confirm before permanent deletion">
                <Toggle
                  checked={settings.fileOperations.confirmPermanentDelete}
                  onChange={(v) => onUpdate("fileOperations", { confirmPermanentDelete: v })}
                />
              </Row>
              <Row
                label="When files conflict"
                description="What to do when a copy or move would overwrite an existing file"
              >
                <Select
                  value={settings.fileOperations.conflictDefault}
                  onChange={(v) => onUpdate("fileOperations", { conflictDefault: v })}
                  options={[
                    { value: "ask", label: "Ask me" },
                    { value: "overwrite", label: "Always overwrite" },
                    { value: "skip", label: "Always skip" },
                    { value: "keepBoth", label: "Always keep both" },
                  ]}
                />
              </Row>
            </div>
          )}

          {category === "advanced" && (
            <div>
              <SectionTitle>Storage</SectionTitle>
              <Row label="Configuration folder" description={configDir ?? "Loading…"}>
                <GlassButton
                  size="sm"
                  material="tinted"
                  onClick={() => configDir && api.openPath(configDir)}
                >
                  Open
                </GlassButton>
              </Row>
              <Row label="Thumbnail cache" description="Delete all cached thumbnails">
                <GlassButton
                  size="sm"
                  material="tinted"
                  onClick={() => api.clearThumbnailCache()}
                >
                  Clear Cache
                </GlassButton>
              </Row>

              <SectionTitle>
                <span className="mt-4 block">Diagnostics</span>
              </SectionTitle>
              <Row label="Enable debug logging" description="Writes extra diagnostics to the terminal">
                <Toggle
                  checked={settings.advanced.debugLogging}
                  onChange={(v) => onUpdate("advanced", { debugLogging: v })}
                />
              </Row>

              <SectionTitle>
                <span className="mt-4 block">Reset</span>
              </SectionTitle>
              <Row label="Reset all settings to defaults">
                {confirmReset ? (
                  <div className="flex items-center gap-2">
                    <GlassButton size="sm" material="tinted" onClick={() => setConfirmReset(false)}>
                      Cancel
                    </GlassButton>
                    <GlassButton
                      size="sm"
                      material="tinted"
                      className="bg-red-600/90 text-white dark:bg-red-500/90"
                      onClick={async () => {
                        await onReset();
                        setConfirmReset(false);
                      }}
                    >
                      Confirm Reset
                    </GlassButton>
                  </div>
                ) : (
                  <GlassButton size="sm" material="tinted" onClick={() => setConfirmReset(true)}>
                    Reset…
                  </GlassButton>
                )}
              </Row>
            </div>
          )}

          {category === "about" && (
            <div className="flex flex-col items-center gap-1 pt-4 text-center">
              <img src="/icon.png" alt="" className="size-16 object-contain" />
              <div className="mt-2 text-lg font-semibold text-neutral-900 dark:text-white">
                Overfiles
              </div>
              <div className="text-sm text-neutral-500 dark:text-neutral-400">
                Version {appVersion}
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[13px]">
                <button
                  type="button"
                  className="cursor-pointer text-neutral-700 hover:underline dark:text-neutral-200"
                  onClick={() => api.openPath("https://github.com/AchinthyaJ/OverFiles")}
                >
                  GitHub Repository
                </button>
                <button
                  type="button"
                  className="cursor-pointer text-neutral-700 hover:underline dark:text-neutral-200"
                  onClick={() => api.openPath("https://github.com/AchinthyaJ/OverFiles/issues/new")}
                >
                  Report an Issue
                </button>
                <button
                  type="button"
                  className="cursor-pointer text-neutral-700 hover:underline dark:text-neutral-200"
                  onClick={() => api.openPath("https://github.com/AchinthyaJ/OverFiles/releases")}
                >
                  Release Notes
                </button>
              </div>
              <div className="mt-6 text-xs text-neutral-400 dark:text-neutral-500">
                Licensed under the MIT License
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
