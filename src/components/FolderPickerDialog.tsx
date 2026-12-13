import { useCallback, useEffect, useState } from "react";
import { StaticIcon as HugeiconsIcon } from "@/components/StaticIcon";
import {
  ArrowUp01Icon,
  Cancel01Icon,
  Folder01Icon,
  FolderAddIcon,
  HardDriveIcon,
  Home01Icon,
} from "@/lib/icons";
import { api, getParentPath } from "@/lib/ipc";
import type { FileEntry, MountInfo, XdgDirs } from "@/types/explorer";

interface FolderPickerDialogProps {
  open: boolean;
  initialPath: string;
  title?: string;
  confirmLabel?: string;
  xdg: XdgDirs | null;
  mounts: MountInfo[];
  onClose: () => void;
  onSelect: (folderPath: string) => void;
}

export function FolderPickerDialog({
  open,
  initialPath,
  title = "Select Destination Folder",
  confirmLabel = "Select Folder",
  xdg,
  mounts,
  onClose,
  onSelect,
}: FolderPickerDialogProps) {
  const [currentDir, setCurrentDir] = useState(initialPath || xdg?.home || "/");
  const [pathInput, setPathInput] = useState(initialPath || xdg?.home || "/");
  const [folders, setFolders] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("Extracted");

  useEffect(() => {
    if (!open) return;
    const start = initialPath || xdg?.home || "/";
    setCurrentDir(start);
    setPathInput(start);
    setCreatingFolder(false);
  }, [open, initialPath, xdg?.home]);

  const loadFolders = useCallback((dir: string) => {
    setLoading(true);
    setError(null);
    const collected: FileEntry[] = [];
    api
      .listDirectory(`picker-${dir}`, dir, Date.now(), false, (chunk) => {
        for (const item of chunk.entries) {
          if (item.kind === "directory") collected.push(item);
        }
        if (chunk.done) {
          collected.sort((a, b) =>
            a.name.localeCompare(b.name, undefined, { numeric: true }),
          );
          setFolders(collected);
          setLoading(false);
        }
      })
      .catch((err) => {
        setFolders([]);
        setError(String(err));
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    if (open && currentDir) {
      loadFolders(currentDir);
    }
  }, [open, currentDir, loadFolders]);

  if (!open) return null;

  const navigate = (dir: string) => {
    setCurrentDir(dir);
    setPathInput(dir);
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newFolderName.trim();
    if (!name) return;
    try {
      const created = await api.createFolder(currentDir, name);
      setCreatingFolder(false);
      setNewFolderName("Extracted");
      navigate(created.path);
    } catch (err) {
      setError(String(err));
    }
  };

  const shortcuts = [
    ...(xdg?.home ? [{ label: "Home", path: xdg.home }] : []),
    ...(xdg?.desktop ? [{ label: "Desktop", path: xdg.desktop }] : []),
    ...(xdg?.documents ? [{ label: "Documents", path: xdg.documents }] : []),
    ...(xdg?.downloads ? [{ label: "Downloads", path: xdg.downloads }] : []),
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-85 flex items-center justify-center bg-black/50 p-4 select-none"
    >
      <div className="flex h-[min(34rem,82vh)] w-[min(44rem,94vw)] flex-col overflow-hidden rounded-2xl border border-black/10 bg-white/96 text-neutral-900 shadow-2xl dark:border-white/12 dark:bg-[#1a1a1a]/96 dark:text-neutral-100">
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-black/8 px-4 dark:border-white/10">
          <span className="text-sm font-semibold">{title}</span>
          <button
            type="button"
            aria-label="Close folder picker"
            onClick={onClose}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg hover:bg-black/8 dark:hover:bg-white/10"
          >
            <HugeiconsIcon icon={Cancel01Icon} className="size-4" />
          </button>
        </header>

        {/* Path Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (pathInput.trim()) navigate(pathInput.trim());
          }}
          className="flex shrink-0 items-center gap-2 border-b border-black/8 bg-black/2 px-3 py-2 dark:border-white/8 dark:bg-white/3"
        >
          <button
            type="button"
            title="Parent folder"
            disabled={!getParentPath(currentDir)}
            onClick={() => {
              const p = getParentPath(currentDir);
              if (p) navigate(p);
            }}
            className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-black/8 disabled:opacity-35 dark:hover:bg-white/10"
          >
            <HugeiconsIcon icon={ArrowUp01Icon} className="size-4" />
          </button>
          <input
            type="text"
            value={pathInput}
            onChange={(e) => setPathInput(e.target.value)}
            className="h-7 min-w-0 flex-1 rounded-lg border border-black/10 bg-white px-2.5 font-mono text-xs outline-none focus:border-neutral-500 dark:border-white/12 dark:bg-neutral-900"
          />
          <button
            type="button"
            title="Create new folder here"
            onClick={() => setCreatingFolder((v) => !v)}
            className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-black/6 px-2.5 text-xs font-medium hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/16"
          >
            <HugeiconsIcon icon={FolderAddIcon} className="size-3.5" />
            <span>New Folder</span>
          </button>
        </form>

        {creatingFolder && (
          <form
            onSubmit={handleCreateFolder}
            className="flex shrink-0 items-center gap-2 border-b border-black/8 bg-amber-500/8 px-3 py-2 dark:border-white/8"
          >
            <input
              type="text"
              autoFocus
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Folder name"
              className="h-7 min-w-0 flex-1 rounded-lg border border-black/12 bg-white px-2.5 text-xs outline-none dark:border-white/15 dark:bg-neutral-900"
            />
            <button
              type="submit"
              className="h-7 cursor-pointer rounded-lg bg-neutral-900 px-3 text-xs font-semibold text-white dark:bg-neutral-100 dark:text-neutral-950"
            >
              Create
            </button>
            <button
              type="button"
              onClick={() => setCreatingFolder(false)}
              className="h-7 cursor-pointer rounded-lg px-2 text-xs hover:bg-black/8 dark:hover:bg-white/10"
            >
              Cancel
            </button>
          </form>
        )}

        {/* Sidebar + Folder List */}
        <div className="flex min-h-0 flex-1">
          <aside className="rf-scroll w-44 shrink-0 overflow-y-auto border-r border-black/8 p-2 text-xs dark:border-white/8">
            <div className="mb-1 px-2 text-[10px] font-semibold tracking-wide text-neutral-500 uppercase">
              Places
            </div>
            {shortcuts.map((s) => (
              <button
                key={s.path}
                type="button"
                onClick={() => navigate(s.path)}
                className={`flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left ${
                  currentDir === s.path
                    ? "bg-black/10 font-semibold dark:bg-white/14"
                    : "hover:bg-black/5 dark:hover:bg-white/8"
                }`}
              >
                <HugeiconsIcon icon={Home01Icon} className="size-3.5 text-yellow-500" />
                <span className="truncate">{s.label}</span>
              </button>
            ))}

            {mounts.length > 0 && (
              <>
                <div className="mt-3 mb-1 px-2 text-[10px] font-semibold tracking-wide text-neutral-500 uppercase">
                  Drives
                </div>
                {mounts.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => navigate(m.mountPoint)}
                    className={`flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left ${
                      currentDir === m.mountPoint
                        ? "bg-black/10 font-semibold dark:bg-white/14"
                        : "hover:bg-black/5 dark:hover:bg-white/8"
                    }`}
                  >
                    <HugeiconsIcon icon={HardDriveIcon} className="size-3.5 text-slate-500" />
                    <span className="truncate">{m.name}</span>
                  </button>
                ))}
              </>
            )}
          </aside>

          <div className="rf-scroll min-h-0 flex-1 overflow-y-auto p-2">
            {loading ? (
              <div className="flex h-full items-center justify-center text-xs text-neutral-500">
                Loading folders…
              </div>
            ) : error ? (
              <div className="p-4 text-xs text-rose-500">{error}</div>
            ) : folders.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-neutral-500">
                No subfolders here.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-0.5">
                {folders.map((folder) => (
                  <button
                    key={folder.path}
                    type="button"
                    onDoubleClick={() => navigate(folder.path)}
                    onClick={() => setPathInput(folder.path)}
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-black/6 dark:hover:bg-white/10"
                  >
                    <HugeiconsIcon
                      icon={Folder01Icon}
                      className="size-4 shrink-0 text-yellow-500 dark:text-yellow-400"
                    />
                    <span className="truncate font-medium">{folder.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-black/8 px-4 py-3 dark:border-white/10">
          <div className="min-w-0 truncate font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
            Destination: {pathInput || currentDir}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 cursor-pointer rounded-lg px-3 text-xs font-medium hover:bg-black/8 dark:hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onSelect(pathInput.trim() || currentDir)}
              className="h-8 cursor-pointer rounded-lg bg-neutral-900 px-3.5 text-xs font-semibold text-white hover:bg-neutral-800 dark:bg-neutral-100 dark:text-neutral-950 dark:hover:bg-neutral-200"
            >
              {confirmLabel}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
