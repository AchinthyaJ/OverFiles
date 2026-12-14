import { useEffect, useRef, useState } from "react";
import { Checkbox } from "@/components/static-ui/controls/Checkbox";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from "@/components/static-ui/glass-dialog";
import { GlassInput } from "@/components/static-ui/glass-input";
import { GlassButton } from "@/components/static-ui/glass-button";
import { FileIcon, getFriendlyTypeLabel } from "@/components/FileIcon";
import { api, formatBytes, formatDate, getParentPath } from "@/lib/ipc";
import type {
  AppAssociation,
  ConflictAction,
  ConflictInfo,
  FileDetails,
  FileEntry,
} from "@/types/explorer";

function pickDefaultEntryName(mode: "folder" | "file", existingNames: Set<string>): string {
  const base = mode === "folder" ? "New Folder" : "untitled";
  const ext = mode === "folder" ? "" : ".txt";
  const candidate0 = `${base}${ext}`;
  if (!existingNames.has(candidate0.toLowerCase())) return candidate0;
  for (let i = 2; i < 1000; i++) {
    const cand = `${base} ${i}${ext}`;
    if (!existingNames.has(cand.toLowerCase())) return cand;
  }
  return candidate0;
}

/* ─── Create Folder / File Dialog ─── */
export function CreateEntryDialog({
  open,
  mode,
  existingNames,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  mode: "folder" | "file";
  existingNames?: Set<string>;
  onOpenChange: (o: boolean) => void;
  onSubmit: (name: string) => Promise<void> | void;
}) {
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const def = pickDefaultEntryName(mode, existingNames ?? new Set());
    setName(def);
    setErr(null);
    setSubmitting(false);
    requestAnimationFrame(() => {
      const inp = inputRef.current;
      if (!inp) return;
      inp.focus();
      const dot = mode === "file" ? def.lastIndexOf(".") : -1;
      inp.setSelectionRange(0, dot > 0 ? dot : def.length);
    });
  }, [open, mode, existingNames]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onOpenChange(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  if (!open) return null;

  const submitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setErr(mode === "folder" ? "Enter a folder name." : "Enter a file name.");
      return;
    }
    setSubmitting(true);
    setErr(null);
    try {
      await onSubmit(trimmed);
      onOpenChange(false);
    } catch (error) {
      setErr(String(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={mode === "folder" ? "New Folder" : "New File"}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onOpenChange(false);
      }}
      className="fixed inset-0 z-90 flex items-center justify-center bg-black/45 p-4"
    >
      <div className="w-[min(26rem,calc(100%-2rem))] rounded-2xl border border-black/10 bg-white/98 p-5 text-neutral-900 shadow-2xl dark:border-white/15 dark:bg-[#222222]/98 dark:text-white">
        <h2 className="mb-3 text-base font-semibold">
          {mode === "folder" ? "New Folder" : "New File"}
        </h2>
        <form onSubmit={submitForm} className="flex flex-col gap-3">
          <input
            ref={inputRef}
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (err) setErr(null);
            }}
            placeholder={mode === "folder" ? "Folder name" : "File name"}
            disabled={submitting}
            className="h-9 w-full rounded-xl border border-black/15 bg-white px-3 text-sm text-neutral-900 outline-none focus:border-neutral-600 dark:border-white/18 dark:bg-neutral-900 dark:text-white dark:focus:border-neutral-300"
          />
          {err && (
            <div className="text-xs font-medium text-rose-500">{err}</div>
          )}
          <div className="mt-1 flex justify-end gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
              className="h-9 cursor-pointer rounded-xl bg-black/6 px-4 text-xs font-semibold hover:bg-black/12 dark:bg-white/10 dark:hover:bg-white/16"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-9 cursor-pointer rounded-xl bg-neutral-900 px-4 text-xs font-semibold text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
            >
              {submitting ? "Creating…" : "Create"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ─── Conflict Resolution Dialog ─── */
export function ConflictDialog({
  conflict,
  onResolve,
}: {
  conflict: { opId: string; info: ConflictInfo } | null;
  onResolve: (opId: string, action: ConflictAction, applyAll: boolean) => void;
}) {
  const [applyAll, setApplyAll] = useState(false);

  useEffect(() => {
    setApplyAll(false);
  }, [conflict?.opId, conflict?.info.targetPath]);

  return (
    <GlassDialog alert open={Boolean(conflict)}>
      <GlassDialogContent>
        <GlassDialogTitle>
          Replace “{conflict?.info.targetName}”?
        </GlassDialogTitle>
        <GlassDialogDescription>
          An item with the same name already exists in the destination.
          {conflict && (
            <span className="mt-2 block text-xs opacity-80">
              Source: {formatBytes(conflict.info.sourceSize)} ·{" "}
              {formatDate(conflict.info.sourceModifiedMs)}
              <br />
              Existing: {formatBytes(conflict.info.targetSize)} ·{" "}
              {formatDate(conflict.info.targetModifiedMs)}
            </span>
          )}
        </GlassDialogDescription>
        <div className="py-1">
          <Checkbox
            checked={applyAll}
            onChange={setApplyAll}
            label="Apply to all remaining conflicts"
            size="sm"
          />
        </div>
        <GlassDialogFooter stack>
          <GlassDialogClose
            onClick={() => conflict && onResolve(conflict.opId, "cancel", false)}
          >
            Cancel
          </GlassDialogClose>
          <GlassDialogClose
            onClick={() => conflict && onResolve(conflict.opId, "skip", applyAll)}
          >
            Skip
          </GlassDialogClose>
          <GlassDialogClose
            onClick={() => conflict && onResolve(conflict.opId, "keepBoth", applyAll)}
          >
            Keep Both
          </GlassDialogClose>
          <GlassDialogClose
            variant="solid"
            onClick={() => conflict && onResolve(conflict.opId, "overwrite", applyAll)}
          >
            Replace
          </GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}

/* ─── Properties & Permissions Dialog ─── */
type PropertiesTab = "general" | "permissions" | "openWith";

const PERMISSION_ROWS = [
  ["Owner", 0o400, 0o200, 0o100],
  ["Group", 0o040, 0o020, 0o010],
  ["Others", 0o004, 0o002, 0o001],
] as const;

export function PropertiesDialog({
  entry,
  onClose,
  onUpdated,
}: {
  entry: FileEntry | null;
  onClose: () => void;
  onUpdated: (updated: FileEntry) => void;
}) {
  const [tab, setTab] = useState<PropertiesTab>("general");

  // General tab: rename + on-demand folder size
  const [nameDraft, setNameDraft] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [renameErr, setRenameErr] = useState<string | null>(null);
  const [details, setDetails] = useState<FileDetails | null>(null);
  const [folderSize, setFolderSize] = useState<{ totalBytes: number; itemCount: number } | null>(null);
  const [calculating, setCalculating] = useState(false);

  // Permissions tab
  const [mode, setMode] = useState(0);
  const [savingPerms, setSavingPerms] = useState(false);
  const [permsErr, setPermsErr] = useState<string | null>(null);
  const [permsSaved, setPermsSaved] = useState(false);

  // Open With tab
  const [apps, setApps] = useState<AppAssociation[]>([]);
  const [settingDefault, setSettingDefault] = useState<string | null>(null);

  useEffect(() => {
    if (!entry) return;
    setTab("general");
    setNameDraft(entry.name);
    setRenameErr(null);
    setMode(entry.mode & 0o777);
    setPermsErr(null);
    setPermsSaved(false);
    setFolderSize(null);
    setDetails(null);
    api.getFileDetails(entry.path).then(setDetails).catch(() => setDetails(null));
    api.listAppsForMime(entry.mimeType).then(setApps).catch(() => setApps([]));
  }, [entry]);

  if (!entry) {
    return (
      <GlassDialog open={false} onOpenChange={(o) => !o && onClose()}>
        <GlassDialogContent>
          <GlassDialogTitle>Properties</GlassDialogTitle>
        </GlassDialogContent>
      </GlassDialog>
    );
  }

  const isDirectory = entry.kind === "directory";

  const commitRename = async () => {
    const trimmed = nameDraft.trim();
    if (!trimmed || trimmed === entry.name) {
      setNameDraft(entry.name);
      return;
    }
    setRenaming(true);
    setRenameErr(null);
    try {
      const updated = await api.renameEntry(entry.path, trimmed);
      onUpdated(updated);
    } catch (e) {
      setRenameErr(String(e));
      setNameDraft(entry.name);
    } finally {
      setRenaming(false);
    }
  };

  const runCalculateSize = async () => {
    setCalculating(true);
    try {
      const result = await api.calculateFolderSize(entry.path);
      if (result) setFolderSize({ totalBytes: result.totalBytes, itemCount: result.itemCount });
    } catch {
      // ignore: leave the last known size in place
    } finally {
      setCalculating(false);
    }
  };

  const toggleBit = (bit: number) => {
    setPermsSaved(false);
    setMode((m) => m ^ bit);
  };

  const savePermissions = async () => {
    setSavingPerms(true);
    setPermsErr(null);
    try {
      const updated = await api.setPermissions(entry.path, mode);
      onUpdated(updated);
      setPermsSaved(true);
    } catch (e) {
      setPermsErr(String(e));
    } finally {
      setSavingPerms(false);
    }
  };

  const setAsDefaultApp = async (desktopId: string) => {
    setSettingDefault(desktopId);
    try {
      await api.setDefaultApp(entry.mimeType, desktopId);
      const refreshed = await api.listAppsForMime(entry.mimeType);
      setApps(refreshed);
    } catch {
      // ignore: association just won't update
    } finally {
      setSettingDefault(null);
    }
  };

  const tabs: { id: PropertiesTab; label: string }[] = [
    { id: "general", label: "General" },
    { id: "permissions", label: "Permissions" },
    { id: "openWith", label: "Open With" },
  ];

  return (
    <GlassDialog open={Boolean(entry)} onOpenChange={(o) => !o && onClose()}>
      <GlassDialogContent className="w-[min(30rem,calc(100%-2rem))]">
        <GlassDialogTitle>{entry.name}</GlassDialogTitle>

        {/* Section tabs */}
        <div className="-mt-1 flex gap-1 rounded-xl bg-black/5 p-1 text-xs font-medium dark:bg-white/6">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex-1 cursor-pointer rounded-lg px-2 py-1.5 transition ${
                tab === t.id
                  ? "bg-white text-neutral-950 shadow-xs dark:bg-neutral-700 dark:text-white"
                  : "text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex min-h-0 max-h-[55vh] flex-col gap-4 overflow-y-auto pr-1 text-xs">
          {tab === "general" && (
            <>
              {/* Icon + editable name */}
              <div className="flex items-center gap-3 rounded-2xl bg-black/5 p-3 dark:bg-white/6">
                {entry.hasThumbnail ? (
                  <FileIcon entry={entry} size="lg" preferThumbnail />
                ) : (
                  <FileIcon entry={entry} size="lg" />
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <GlassInput
                    size="sm"
                    value={nameDraft}
                    onValueChange={setNameDraft}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                      if (e.key === "Escape") setNameDraft(entry.name);
                    }}
                    onBlur={commitRename}
                    disabled={renaming}
                    aria-label="Name"
                    className="w-full"
                  />
                  <span className="text-[11px] opacity-60">{getFriendlyTypeLabel(entry)}</span>
                </div>
              </div>
              {renameErr && <div className="text-rose-500">{renameErr}</div>}

              {/* What people actually look at day to day: kept at full weight. */}
              <div className="space-y-1.5 rounded-2xl bg-black/5 p-3 dark:bg-white/6">
                <div className="flex justify-between gap-3">
                  <span className="text-neutral-500 dark:text-neutral-400">Location</span>
                  <span className="truncate font-medium">{getParentPath(entry.path) ?? "/"}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-neutral-500 dark:text-neutral-400">Size</span>
                  <span className="text-right font-medium">
                    {isDirectory ? (
                      folderSize ? (
                        `${formatBytes(folderSize.totalBytes)} (${folderSize.itemCount.toLocaleString()} items)`
                      ) : (
                        <button
                          type="button"
                          onClick={runCalculateSize}
                          disabled={calculating}
                          className="cursor-pointer font-semibold text-neutral-900 underline decoration-dotted disabled:opacity-50 dark:text-white"
                        >
                          {calculating
                            ? "Calculating…"
                            : details?.childCount !== null && details?.childCount !== undefined
                              ? `${details.childCount} items · Calculate size`
                              : "Calculate size"}
                        </button>
                      )
                    ) : (
                      formatBytes(entry.size)
                    )}
                  </span>
                </div>
                {details?.imageDimensions && (
                  <div className="flex justify-between gap-3">
                    <span className="text-neutral-500 dark:text-neutral-400">Dimensions</span>
                    <span className="font-medium">
                      {details.imageDimensions[0]} × {details.imageDimensions[1]}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <span className="text-neutral-500 dark:text-neutral-400">Created</span>
                  <span className="font-medium">{formatDate(entry.createdMs)}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-neutral-500 dark:text-neutral-400">Modified</span>
                  <span className="font-medium">{formatDate(entry.modifiedMs)}</span>
                </div>
                {entry.trashOriginalPath && (
                  <div className="flex flex-col gap-0.5 pt-1">
                    <span className="text-neutral-500 dark:text-neutral-400">Original location</span>
                    <span className="truncate font-medium">{entry.trashOriginalPath}</span>
                  </div>
                )}
                {entry.trashDeletedAtMs !== null && entry.trashDeletedAtMs !== undefined && (
                  <div className="flex justify-between gap-3">
                    <span className="text-neutral-500 dark:text-neutral-400">Deleted</span>
                    <span className="font-medium">{formatDate(entry.trashDeletedAtMs)}</span>
                  </div>
                )}
              </div>

              {/* Rarely needed, technical detail: visually quieter so it doesn't compete. */}
              <div className="space-y-1 rounded-2xl px-3 text-[11px] text-neutral-400 dark:text-neutral-500">
                <div className="flex justify-between gap-3">
                  <span>Full path</span>
                  <span className="truncate font-mono">{entry.path}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span>MIME type</span>
                  <span className="truncate font-mono">{entry.mimeType}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span>Accessed</span>
                  <span>{formatDate(entry.accessedMs)}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span>Owner</span>
                  <span>
                    {entry.owner}:{entry.group}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span>Permissions</span>
                  <span className="font-mono">
                    {entry.permissionsText} (0{entry.mode.toString(8).padStart(3, "0")})
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span>Attributes</span>
                  <span className="text-right">
                    {[
                      entry.isReadOnly && "Read-only",
                      entry.isExecutable && "Executable",
                      entry.isHidden && "Hidden",
                      entry.isSymlink && "Symbolic link",
                    ]
                      .filter(Boolean)
                      .join(", ") || "None"}
                  </span>
                </div>
                {entry.symlinkTarget && (
                  <div className="flex flex-col gap-0.5 pt-1">
                    <span>Links to</span>
                    <span className="truncate font-mono">{entry.symlinkTarget}</span>
                  </div>
                )}
              </div>

              {details?.textPreview && (
                <div>
                  <div className="mb-1.5 font-semibold">Preview</div>
                  <div className="rounded-xl border border-black/6 bg-black/3 p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-neutral-700 dark:border-white/8 dark:bg-black/30 dark:text-neutral-200">
                    {details.textPreview.slice(0, 1200)}
                  </div>
                </div>
              )}
            </>
          )}

          {tab === "permissions" && (
            <>
              <div className="space-y-1.5 rounded-2xl bg-black/5 p-3 dark:bg-white/6">
                <div className="flex justify-between gap-3">
                  <span className="opacity-65">Owner</span>
                  <span>
                    {entry.owner}:{entry.group}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="opacity-65">Octal mode</span>
                  <span className="font-mono opacity-90">
                    0{mode.toString(8).padStart(3, "0")}
                  </span>
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between font-semibold">
                  <span>POSIX Permissions</span>
                  {permsSaved && <span className="text-emerald-600 dark:text-emerald-400">Saved</span>}
                </div>
                <div className="grid grid-cols-4 gap-2 rounded-2xl bg-black/5 p-3 dark:bg-white/6">
                  <span className="font-medium opacity-70">Scope</span>
                  <span className="text-center font-medium opacity-70">Read</span>
                  <span className="text-center font-medium opacity-70">Write</span>
                  <span className="text-center font-medium opacity-70">Exec</span>

                  {PERMISSION_ROWS.map(([label, r, w, x]) => (
                    <div key={label} className="contents">
                      <span className="flex items-center font-medium">{label}</span>
                      {[r, w, x].map((bit) => (
                        <div key={bit} className="flex justify-center">
                          <Checkbox
                            size="sm"
                            checked={(mode & bit) !== 0}
                            onChange={() => toggleBit(bit)}
                            aria-label={`${label} ${bit}`}
                          />
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </div>

              {permsErr && <div className="text-rose-500">{permsErr}</div>}

              <GlassButton
                size="md"
                material="tinted"
                disabled={savingPerms}
                onClick={savePermissions}
                className="w-full bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-950"
              >
                {savingPerms ? "Saving…" : "Save Permissions"}
              </GlassButton>
            </>
          )}

          {tab === "openWith" && (
            <>
              {apps.length === 0 ? (
                <div className="rounded-2xl bg-black/5 p-4 text-center text-neutral-500 dark:bg-white/6 dark:text-neutral-400">
                  No associated applications found.
                </div>
              ) : (
                <div className="space-y-1">
                  {apps.map((app) => (
                    <div
                      key={app.desktopId}
                      className="flex items-center justify-between gap-2 rounded-xl bg-black/5 px-3 py-2 dark:bg-white/6"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium">{app.name}</div>
                        {app.isDefault && (
                          <div className="text-[10px] text-neutral-500 dark:text-neutral-400">Default</div>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        {!app.isDefault && (
                          <button
                            type="button"
                            disabled={settingDefault === app.desktopId}
                            onClick={() => setAsDefaultApp(app.desktopId)}
                            className="cursor-pointer text-neutral-600 hover:underline disabled:opacity-50 dark:text-neutral-300"
                          >
                            {settingDefault === app.desktopId ? "Setting…" : "Set as default"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => api.openWithApp(entry.path, app.desktopId)}
                          className="cursor-pointer font-semibold text-neutral-900 hover:underline dark:text-white"
                        >
                          Launch
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        <GlassDialogFooter>
          <GlassDialogClose variant="solid">Done</GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}

/* ─── System Integration Dialog ─── */
export function SystemDialog({
  open,
  onOpenChange,
  onNotify,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onNotify: (msg: string) => void;
}) {
  const installDesktop = async (setDefault: boolean) => {
    try {
      const path = await api.installDesktopEntry(setDefault);
      onNotify(
        setDefault
          ? `Registered Overfiles as default file manager (${path})`
          : `Installed desktop entry at ${path}`,
      );
    } catch (e) {
      onNotify(`Failed: ${String(e)}`);
    }
  };

  return (
    <GlassDialog open={open} onOpenChange={onOpenChange}>
      <GlassDialogContent>
        <GlassDialogTitle>System Integration</GlassDialogTitle>
        <GlassDialogDescription>
          Add Overfiles to your desktop's app launcher, and optionally make it
          the default file manager.
        </GlassDialogDescription>
        <div className="flex flex-wrap gap-2 py-1">
          <GlassButton
            size="md"
            material="tinted"
            onClick={() => installDesktop(false)}
            className="bg-white/80 dark:bg-white/12"
          >
            Install .desktop Entry
          </GlassButton>
          <GlassButton
            size="md"
            material="tinted"
            onClick={() => installDesktop(true)}
            className="bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-950"
          >
            Set as Default File Manager
          </GlassButton>
        </div>
        <GlassDialogFooter>
          <GlassDialogClose variant="solid">Done</GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}

export function ConfirmDialog({ title, description, actionLabel, onConfirm, onClose }: {
  title: string;
  description: string;
  actionLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <GlassDialog alert open onOpenChange={(open) => !open && onClose()}>
      <GlassDialogContent>
        <GlassDialogTitle>{title}</GlassDialogTitle>
        <GlassDialogDescription>{description}</GlassDialogDescription>
        <GlassDialogFooter>
          <GlassDialogClose onClick={onClose}>Cancel</GlassDialogClose>
          <GlassDialogClose variant="solid" onClick={() => { onConfirm(); onClose(); }}>
            {actionLabel}
          </GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}
