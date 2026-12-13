import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Cancel01Icon } from "@/lib/icons";
import { StaticIcon as HugeiconsIcon } from "@/components/StaticIcon";
import { CommandBar } from "@/components/CommandBar";
import { DetailsPane } from "@/components/DetailsPane";
import { FileViewport } from "@/components/FileViewport";
import { HomeView } from "@/components/HomeView";
import {
  ConflictDialog,
  CreateEntryDialog,
  PropertiesDialog,
  SystemDialog,
} from "@/components/Modals";
import { NavigationBar } from "@/components/NavigationBar";
import { PdfViewer } from "@/components/PdfViewer";
import { PictureViewer } from "@/components/PictureViewer";
import { Sidebar } from "@/components/Sidebar";
import { TabBar } from "@/components/TabBar";
import { TextEditor } from "@/components/TextEditor";
import { VideoViewer } from "@/components/VideoViewer";
import { ZipViewer } from "@/components/ZipViewer";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from "@/components/static-ui/glass-dialog";
import { GlassToaster, toast } from "@/components/static-ui/glass-toast";
import {
  api,
  getParentPath,
  isArchiveEntry,
  isImageEntry,
  isPdfEntry,
  isTextEntry,
  isVideoEntry,
  isVirtualPath,
} from "@/lib/ipc";
import {
  VIRTUAL_HOME,
  VIRTUAL_RECENT,
  VIRTUAL_TRASH,
  type ClipboardState,
  type ConflictAction,
  type ConflictInfo,
  type FileEntry,
  type FileOpKind,
  type FsWatchBatch,
  type MediaServerInfo,
  type MountInfo,
  type OpProgressEvent,
  type SortDir,
  type SortField,
  type TabState,
  type ThemeMode,
  type UndoRecord,
  type ViewMode,
  type ViewerKind,
  type XdgDirs,
} from "@/types/explorer";

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

function sortEntries(
  items: FileEntry[],
  field: SortField,
  dir: SortDir,
): FileEntry[] {
  const mult = dir === "asc" ? 1 : -1;
  const useFastAscii = items.length > 2500;
  return [...items].sort((a, b) => {
    const aDir = a.kind === "directory" ? 0 : 1;
    const bDir = b.kind === "directory" ? 0 : 1;
    if (aDir !== bDir) return aDir - bDir;

    let cmp = 0;
    switch (field) {
      case "name":
        cmp = useFastAscii
          ? (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
          : collator.compare(a.name, b.name);
        break;
      case "modified":
        cmp = (a.modifiedMs ?? 0) - (b.modifiedMs ?? 0);
        break;
      case "size":
        cmp = a.size - b.size;
        break;
      case "type":
        cmp = collator.compare(a.extension ?? a.mimeType, b.extension ?? b.mimeType);
        break;
    }
    if (cmp === 0) cmp = useFastAscii ? (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) : collator.compare(a.name, b.name);
    return cmp * mult;
  });
}

function makeTabId(): string {
  return `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export default function App() {

  const [theme, setTheme] = useState<ThemeMode>(
    () => (localStorage.getItem("rf.theme") as ThemeMode) || "system",
  );
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem("rf.sidebarWidth"));
    return Number.isFinite(saved) && saved >= 180 && saved <= 380 ? saved : 236;
  });
  const [viewMode, setViewMode] = useState<ViewMode>(
    () => (localStorage.getItem("rf.viewMode") as ViewMode) || "details",
  );
  const [sortField, setSortField] = useState<SortField>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [showHidden, setShowHidden] = useState(false);
  const [showDetailsPane, setShowDetailsPane] = useState(false);
  const [pinnedPaths, setPinnedPaths] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem("rf.pinned");
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem("rf.theme", theme);
    const root = document.documentElement;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const isDark = theme === "dark" || (theme === "system" && mq.matches);
      root.classList.toggle("dark", isDark);
    };
    apply();
    if (theme === "system") {
      mq.addEventListener("change", apply);
      return () => mq.removeEventListener("change", apply);
    }
  }, [theme]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      localStorage.setItem("rf.sidebarWidth", String(sidebarWidth));
    }, 150);
    return () => window.clearTimeout(timer);
  }, [sidebarWidth]);

  useEffect(() => {
    localStorage.setItem("rf.viewMode", viewMode);
  }, [viewMode]);

  useEffect(() => {
    localStorage.setItem("rf.pinned", JSON.stringify(pinnedPaths));
  }, [pinnedPaths]);

  const [tabs, setTabs] = useState<TabState[]>(() => [
    {
      id: "tab-main",
      path: VIRTUAL_HOME,
      history: [VIRTUAL_HOME],
      historyIndex: 0,
      scrollTop: 0,
    },
  ]);
  const [activeTabId, setActiveTabId] = useState("tab-main");
  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId],
  );

  const [xdg, setXdg] = useState<XdgDirs | null>(null);
  const [mounts, setMounts] = useState<MountInfo[]>([]);
  const [mediaServer, setMediaServer] = useState<MediaServerInfo | null>(null);
  const [recentFiles, setRecentFiles] = useState<FileEntry[]>([]);
  const [undoRecords, setUndoRecords] = useState<UndoRecord[]>([]);
  const [clipboard, setClipboard] = useState<ClipboardState | null>(null);

  const [rawEntries, setRawEntries] = useState<FileEntry[]>([]);
  const [loadingDir, setLoadingDir] = useState(true);
  const [startupDataReady, setStartupDataReady] = useState(false);
  const startupReported = useRef(false);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [editingPathSignal, setEditingPathSignal] = useState(0);

  const [createDialog, setCreateDialog] = useState<"folder" | "file" | null>(null);
  const [propertiesEntry, setPropertiesEntry] = useState<FileEntry | null>(null);
  const [systemDialogOpen, setSystemDialogOpen] = useState(false);
  const [activeOp, setActiveOp] = useState<OpProgressEvent | null>(null);
  const [conflictPrompt, setConflictPrompt] = useState<{
    opId: string;
    info: ConflictInfo;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{
    title: string;
    description: string;
    actionLabel: string;
    onConfirm: () => void;
  } | null>(null);

  const dirRequestRef = useRef(0);
  const directoryCache = useRef(new Map<string, FileEntry[]>());
  const displayedDirectory = useRef('');
  const refreshTimerRef = useRef<number | null>(null);

  const sortedEntries = useMemo(
    () => sortEntries(rawEntries, sortField, sortDir),
    [rawEntries, sortField, sortDir],
  );

  const folderImages = useMemo(
    () => sortedEntries.filter(isImageEntry),
    [sortedEntries],
  );
  const folderVideos = useMemo(
    () => sortedEntries.filter(isVideoEntry),
    [sortedEntries],
  );

  const entriesByPath = useMemo(
    () => new Map(sortedEntries.map((entry) => [entry.path, entry])),
    [sortedEntries],
  );
  const selectedEntries = useMemo(() => {
    const selected: FileEntry[] = [];
    for (const path of selectedPaths) {
      const entry = entriesByPath.get(path);
      if (entry) selected.push(entry);
    }
    return selected;
  }, [entriesByPath, selectedPaths]);

  const cutPaths = useMemo(
    () =>
      clipboard?.mode === "cut" ? new Set(clipboard.paths) : new Set<string>(),
    [clipboard],
  );

  const refreshUndo = useCallback(() => {
    api.listUndoRecords().then(setUndoRecords).catch(() => {});
  }, []);

  const refreshMounts = useCallback(() => {
    api.listMounts().then(setMounts).catch(() => {});
  }, []);

  const loadDirectory = useCallback(
    (tabId: string, path: string, hidden: boolean) => {
      const reqId = ++dirRequestRef.current;
      const cacheKey = `${hidden}:${path}`;
      const changingDirectory = displayedDirectory.current !== cacheKey;
      displayedDirectory.current = cacheKey;
      if (changingDirectory) {
        setSelectedPaths(new Set());
        setRenamingPath(null);
      }
      if (path === VIRTUAL_HOME) {
        setRawEntries([]);
        setLoadingDir(true);
        api
          .listDirectory("home-recent", VIRTUAL_RECENT, Date.now(), false, (chunk) => {
            if (chunk.done && reqId === dirRequestRef.current) {
              setRecentFiles(chunk.entries);
              setLoadingDir(false);
            }
          })
          .catch(() => {
            if (reqId === dirRequestRef.current) setLoadingDir(false);
          });
        return;
      }

      setLoadingDir(true);
      const cached = directoryCache.current.get(cacheKey);
      if (changingDirectory) setRawEntries(cached ?? []);

      const buffer: FileEntry[] = [];
      let firstPainted = false;

      api
        .listDirectory(tabId, path, reqId, hidden, (chunk) => {
          if (chunk.requestId !== dirRequestRef.current) return;
          if (chunk.entries.length > 0) {
            buffer.push(...chunk.entries);
          }
          if ((!firstPainted && changingDirectory && !cached) || chunk.done) {
            firstPainted = true;
            setRawEntries([...buffer]);
          }
          if (chunk.done) {
            const cache = directoryCache.current;
            cache.delete(cacheKey);
            // Bound retained metadata; cached folders are always revalidated.
            if (buffer.length <= 20000) cache.set(cacheKey, [...buffer]);
            let retained = [...cache.values()].reduce((total, items) => total + items.length, 0);
            while (cache.size > 8 || retained > 40000) {
              const oldest = cache.keys().next().value!;
              retained -= cache.get(oldest)!.length;
              cache.delete(oldest);
            }
            const existing = new Set(buffer.map(entry => entry.path));
            setSelectedPaths(previous => {
              const next = new Set([...previous].filter(selected => existing.has(selected)));
              return next.size === previous.size ? previous : next;
            });
            setLoadingDir(false);
          }
        })
        .catch((err) => {
          if (reqId === dirRequestRef.current) {
            setLoadingDir(false);
            setRawEntries([]);
            toast.error(`Cannot open folder: ${String(err)}`);
          }
        });
    },
    [],
  );

  useEffect(() => {
    let alive = true;
    const dirsReady = api.getXdgDirs().then((dirs) => {
      if (alive) setXdg(dirs);
    }).catch(() => {});
    const mountsReady = api.listMounts().then((mnts) => {
      if (alive) setMounts(mnts);
    }).catch(() => {});
    const mediaReady = api.getMediaServerInfo().then((srv) => {
      if (alive) setMediaServer(srv);
    }).catch(() => {});
    const pathReady = api.getInitialPath()
      .then((initPath) => {
        if (!alive) return;
        if (initPath) {
          setTabs([
            {
              id: "tab-main",
              path: initPath,
              history: [initPath],
              historyIndex: 0,
              scrollTop: 0,
            },
          ]);
        }
      })
      .catch(() => {});
    refreshUndo();
    const clipboardReady = api
      .clipboardGet()
      .then((c) => {
        if (alive && c) setClipboard(c);
      })
      .catch(() => {});
    Promise.allSettled([dirsReady, mountsReady, mediaReady, pathReady, clipboardReady]).then(() => {
      if (alive) setStartupDataReady(true);
    });
    return () => {
      alive = false;
    };
  }, [refreshUndo]);

  useEffect(() => {
    if (activeTab.viewer) {
      setLoadingDir(false);
      return;
    }
    loadDirectory(activeTab.id, activeTab.path, showHidden);
    api.watchDirectory(activeTab.path).catch(() => {});
  }, [activeTab.id, activeTab.path, activeTab.viewer, showHidden, loadDirectory]);

  useEffect(() => {
    const unlisten = listen<FsWatchBatch>("fs-watch-batch", (ev) => {
      if (ev.payload.watchedPath !== activeTab.path) return;
      if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = window.setTimeout(() => {
        loadDirectory(activeTab.id, activeTab.path, showHidden);
      }, 90);
    });
    return () => {
      if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
      unlisten.then((u) => u()).catch(() => {});
    };
  }, [activeTab.id, activeTab.path, showHidden, loadDirectory]);

  useEffect(() => {
    if (!startupDataReady || loadingDir || startupReported.current) return;
    let secondFrame = 0;
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => {
        if (startupReported.current) return;
        startupReported.current = true;
        performance.mark("overfiles-ready");
        api.markStartupReady().catch(() => {});
      });
    });
    return () => {
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
    };
  }, [startupDataReady, loadingDir, activeTab.path]);

  const navigateTo = useCallback(
    (nextPath: string) => {
      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== activeTab.id) return t;
          if (t.path === nextPath && !t.viewer) return t;
          const trimmed = t.history.slice(0, t.historyIndex + 1);
          trimmed.push(nextPath);
          return {
            ...t,
            path: nextPath,
            history: trimmed,
            historyIndex: trimmed.length - 1,
            viewer: undefined,
          };
        }),
      );
    },
    [activeTab.id],
  );

  const goBack = useCallback(() => {
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== activeTab.id || t.historyIndex <= 0) return t;
        const idx = t.historyIndex - 1;
        return { ...t, historyIndex: idx, path: t.history[idx] };
      }),
    );
  }, [activeTab.id]);

  const goForward = useCallback(() => {
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== activeTab.id || t.historyIndex >= t.history.length - 1) {
          return t;
        }
        const idx = t.historyIndex + 1;
        return { ...t, historyIndex: idx, path: t.history[idx] };
      }),
    );
  }, [activeTab.id]);

  const goUp = useCallback(() => {
    const parent = getParentPath(activeTab.path);
    if (parent) navigateTo(parent);
  }, [activeTab.path, navigateTo]);

  const refresh = useCallback(() => {
    directoryCache.current.clear();
    if (!activeTab.viewer) {
      loadDirectory(activeTab.id, activeTab.path, showHidden);
    }
    refreshMounts();
  }, [activeTab.id, activeTab.path, activeTab.viewer, showHidden, loadDirectory, refreshMounts]);

  const addNewTab = useCallback(() => {
    const id = makeTabId();
    const startPath = xdg?.home ?? VIRTUAL_HOME;
    setTabs((prev) => [
      ...prev,
      { id, path: startPath, history: [startPath], historyIndex: 0, scrollTop: 0 },
    ]);
    setActiveTabId(id);
  }, [xdg]);

  const openInNewTab = useCallback((path: string) => {
    const id = makeTabId();
    setTabs((prev) => [
      ...prev,
      { id, path, history: [path], historyIndex: 0, scrollTop: 0 },
    ]);
    setActiveTabId(id);
  }, []);

  const openViewerTab = useCallback(
    (kind: ViewerKind, entry: FileEntry, siblings?: FileEntry[]) => {
      const id = makeTabId();
      setTabs((prev) => [
        ...prev,
        {
          id,
          path: entry.path,
          history: [entry.path],
          historyIndex: 0,
          scrollTop: 0,
          viewer: { kind, entry, siblings },
        },
      ]);
      setActiveTabId(id);
    },
    [],
  );

  const updateActiveViewerEntry = useCallback(
    (nextEntry: FileEntry, alsoAddSibling = false) => {
      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== activeTab.id || !t.viewer) return t;
          let nextSiblings = t.viewer.siblings;
          if (alsoAddSibling && nextSiblings) {
            const exists = nextSiblings.some((s) => s.path === nextEntry.path);
            nextSiblings = exists
              ? nextSiblings.map((s) => (s.path === nextEntry.path ? nextEntry : s))
              : [...nextSiblings, nextEntry];
          }
          return {
            ...t,
            path: nextEntry.path,
            viewer: { ...t.viewer, entry: nextEntry, siblings: nextSiblings },
          };
        }),
      );
    },
    [activeTab.id],
  );

  const handleHomeNavigate = useCallback(
    (path: string, options?: { newTab?: boolean }) => {
      if (options?.newTab) openInNewTab(path);
      else navigateTo(path);
    },
    [openInNewTab, navigateTo],
  );

  const closeTab = useCallback(
    (id: string) => {
      setTabs((prev) => {
        if (prev.length <= 1) return prev;
        const idx = prev.findIndex((t) => t.id === id);
        const next = prev.filter((t) => t.id !== id);
        if (id === activeTabId) {
          const fallback = next[Math.min(idx, next.length - 1)];
          setActiveTabId(fallback.id);
        }
        return next;
      });
    },
    [activeTabId],
  );

  const reorderTabs = useCallback((fromId: string, toId: string) => {
    setTabs((prev) => {
      const fromIdx = prev.findIndex((t) => t.id === fromId);
      const toIdx = prev.findIndex((t) => t.id === toId);
      if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy;
    });
  }, []);

  const handleUndo = useCallback(async () => {
    try {
      const label = await api.undoLastOperation();
      refreshUndo();
      loadDirectory(activeTab.id, activeTab.path, showHidden);
      toast.success(`Undid: ${label}`);
    } catch (e) {
      toast.error(String(e));
    }
  }, [activeTab.id, activeTab.path, showHidden, loadDirectory, refreshUndo]);

  const runOp = useCallback(
    (kind: FileOpKind, sources: string[], destDir: string | null) => {
      if (sources.length === 0) return;
      const opId = `op-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      api
        .startFileOperation(opId, kind, sources, destDir, (ev) => {
          setActiveOp(ev);
          if (ev.status === "conflict" && ev.conflict) {
            setConflictPrompt({ opId: ev.opId, info: ev.conflict });
          } else if (ev.status === "completed") {
            setConflictPrompt((c) => (c?.opId === ev.opId ? null : c));
            setActiveOp(null);
            if (kind === "move" && clipboard?.mode === "cut") {
              setClipboard(null);
              api.clipboardClear().catch(() => {});
            }
            refreshUndo();
            loadDirectory(activeTab.id, activeTab.path, showHidden);
            if (kind === "trash") {
              toast.success(
                `Moved ${sources.length} item${sources.length === 1 ? "" : "s"} to Trash`,
                {
                  action: {
                    label: "Undo",
                    onAction: () => handleUndo(),
                  },
                },
              );
            } else if (kind === "restore") {
              toast.success(`Restored ${sources.length} item${sources.length === 1 ? "" : "s"}`);
            }
          } else if (ev.status === "cancelled") {
            setConflictPrompt((c) => (c?.opId === ev.opId ? null : c));
            setActiveOp(null);
            loadDirectory(activeTab.id, activeTab.path, showHidden);
            toast.info("Operation cancelled");
          } else if (ev.status === "error") {
            setConflictPrompt((c) => (c?.opId === ev.opId ? null : c));
            setActiveOp(null);
            toast.error(ev.error || "File operation failed");
          }
        })
        .catch((err) => {
          setActiveOp(null);
          toast.error(String(err));
        });
    },
    [activeTab.id, activeTab.path, showHidden, clipboard, loadDirectory, refreshUndo, handleUndo],
  );

  useEffect(() => {
    const unlisten = getCurrentWindow().onDragDropEvent((event) => {
      if (
        event.payload.type === "drop" &&
        event.payload.paths.length > 0 &&
        !isVirtualPath(activeTab.path)
      ) {
        runOp("copy", event.payload.paths, activeTab.path);
      }
    });
    return () => {
      if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
      unlisten.then((u) => u()).catch(() => {});
    };
  }, [activeTab.path, runOp]);

  const handleCopy = useCallback((paths: string[]) => {
    if (paths.length === 0) return;
    const next: ClipboardState = { mode: "copy", paths };
    setClipboard(next);
    api.clipboardSet("copy", paths).catch(() => {});
    toast.info(`Copied ${paths.length} item${paths.length === 1 ? "" : "s"}`);
  }, []);

  const handleCut = useCallback((paths: string[]) => {
    if (paths.length === 0) return;
    const next: ClipboardState = { mode: "cut", paths };
    setClipboard(next);
    api.clipboardSet("cut", paths).catch(() => {});
  }, []);

  const handlePaste = useCallback(async () => {
    if (isVirtualPath(activeTab.path)) return;
    const cb = clipboard ?? (await api.clipboardGet().catch(() => null));
    if (!cb || cb.paths.length === 0) return;
    runOp(cb.mode === "cut" ? "move" : "copy", cb.paths, activeTab.path);
  }, [activeTab.path, clipboard, runOp]);

  const handleTrashOrDelete = useCallback(
    (paths: string[], forcePermanent = false) => {
      if (paths.length === 0) return;
      if (activeTab.path === VIRTUAL_TRASH || forcePermanent) {
        setConfirmDelete({
          title:
            paths.length === 1
              ? "Permanently delete this item?"
              : `Permanently delete ${paths.length} items?`,
          description: "This cannot be undone.",
          actionLabel: "Delete Permanently",
          onConfirm: () => runOp("delete", paths, null),
        });
      } else {
        runOp("trash", paths, null);
      }
    },
    [activeTab.path, runOp],
  );

  const handleEmptyTrash = useCallback(() => {
    setConfirmDelete({
      title: "Empty the Trash?",
      description: "All items in the Trash will be permanently erased.",
      actionLabel: "Empty Trash",
      onConfirm: async () => {
        try {
          const count = await api.emptyTrash();
          loadDirectory(activeTab.id, activeTab.path, showHidden);
          toast.success(`Emptied ${count} item${count === 1 ? "" : "s"} from Trash`);
        } catch (e) {
          toast.error(String(e));
        }
      },
    });
  }, [activeTab.id, activeTab.path, showHidden, loadDirectory]);

  const handleSelectionChange = useCallback((next: Set<string>) => {
    setSelectedPaths(next);
  }, []);

  const handleCancelRename = useCallback(() => setRenamingPath(null), []);
  const handleStartRename = useCallback((p: string) => setRenamingPath(p), []);

  const handleTrash = useCallback(
    (paths: string[]) => handleTrashOrDelete(paths, false),
    [handleTrashOrDelete],
  );
  const handlePermanentDelete = useCallback(
    (paths: string[]) => handleTrashOrDelete(paths, true),
    [handleTrashOrDelete],
  );
  const handleRestoreFromTrash = useCallback(
    (paths: string[]) => runOp("restore", paths, null),
    [runOp],
  );
  const handleOpenPropertiesFor = useCallback(
    (entry: FileEntry) => setPropertiesEntry(entry),
    [],
  );

  const handleOpenCurrentFolderProperties = useCallback(() => {
    if (isVirtualPath(activeTab.path)) return;
    api
      .getFileDetails(activeTab.path)
      .then((details) => setPropertiesEntry(details.entry))
      .catch((err) => toast.error(String(err)));
  }, [activeTab.path]);

  const handleOpenInTerminal = useCallback((path: string) => {
    api.openInTerminal(path).catch((err) => toast.error(String(err)));
  }, []);

  const handleExtractArchiveHere = useCallback(
    async (entry: FileEntry) => {
      const parent = getParentPath(entry.path);
      if (!parent) return;
      const stem =
        entry.name
          .replace(/\.(tar\.(gz|bz2|xz|zst)|tgz|tbz2|txz|tzst|zip|cbz|jar|7z|rar)$/i, "")
          .trim() || "extracted";
      const destDir = `${parent}/${stem}`;
      try {
        const files = await api.extractZip(entry.path, destDir, null);
        loadDirectory(activeTab.id, activeTab.path, showHidden);
        toast.success(`Extracted ${files.length} item${files.length === 1 ? "" : "s"} to ${stem}/`);
      } catch (err) {
        toast.error(`Extraction failed: ${String(err)}`);
      }
    },
    [activeTab.id, activeTab.path, showHidden, loadDirectory],
  );

  const handleNewFolderFromMenu = useCallback(() => setCreateDialog("folder"), []);
  const handleNewFileFromMenu = useCallback(() => setCreateDialog("file"), []);
  const handleSelectAllFromMenu = useCallback(
    () => setSelectedPaths(new Set(sortedEntries.map((x) => x.path))),
    [sortedEntries],
  );
  const handleToggleHiddenFromMenu = useCallback(() => setShowHidden((v) => !v), []);

  const handleOpenEntry = useCallback(
    (entry: FileEntry, options?: { newTab?: boolean }) => {
      if (entry.kind === "directory") {
        if (options?.newTab) openInNewTab(entry.path);
        else navigateTo(entry.path);
      } else if (isImageEntry(entry)) {
        const siblings =
          activeTab.path === VIRTUAL_HOME
            ? recentFiles.filter(isImageEntry)
            : folderImages;
        openViewerTab("image", entry, siblings);
      } else if (isVideoEntry(entry)) {
        const siblings =
          activeTab.path === VIRTUAL_HOME
            ? recentFiles.filter(isVideoEntry)
            : folderVideos;
        openViewerTab("video", entry, siblings);
      } else if (isPdfEntry(entry)) {
        openViewerTab("pdf", entry);
      } else if (isArchiveEntry(entry)) {
        openViewerTab("archive", entry);
      } else if (isTextEntry(entry)) {
        openViewerTab("text", entry);
      } else {
        api.openPath(entry.path).catch((err) => toast.error(String(err)));
      }
    },
    [
      activeTab.path,
      folderImages,
      folderVideos,
      navigateTo,
      openInNewTab,
      openViewerTab,
      recentFiles,
    ],
  );

  const handleOpenSearchHit = useCallback(
    (entry: FileEntry) => {
      if (entry.kind === "directory") {
        navigateTo(entry.path);
      } else {
        const parent = getParentPath(entry.path);
        if (parent && parent !== activeTab.path) {
          navigateTo(parent);
        }
        setSelectedPaths(new Set([entry.path]));
      }
    },
    [activeTab.path, navigateTo],
  );

  const handleCommitRename = useCallback(
    async (entry: FileEntry, newName: string) => {
      setRenamingPath(null);
      const trimmed = newName.trim();
      if (!trimmed || trimmed === entry.name) return;
      try {
        const updated = await api.renameEntry(entry.path, trimmed);
        refreshUndo();
        setRawEntries((prev) =>
          prev.map((item) => (item.path === entry.path ? updated : item)),
        );
        setSelectedPaths(new Set([updated.path]));
      } catch (e) {
        toast.error(String(e));
      }
    },
    [refreshUndo],
  );

  const existingNames = useMemo(
    () => new Set(rawEntries.map((e) => e.name.toLowerCase())),
    [rawEntries],
  );

  const handleCreate = useCallback(
    async (mode: "folder" | "file", name: string) => {
      if (isVirtualPath(activeTab.path)) return;
      const created =
        mode === "folder"
          ? await api.createFolder(activeTab.path, name)
          : await api.createFile(activeTab.path, name);
      directoryCache.current.clear();
      refreshUndo();
      setRawEntries((prev) =>
        prev.some((item) => item.path === created.path) ? prev : [...prev, created],
      );
      setSelectedPaths(new Set([created.path]));
    },
    [activeTab.path, refreshUndo],
  );

  const handleDropOnPath = useCallback(
    (targetPath: string, sources: string[], copy: boolean) => {
      if (targetPath === VIRTUAL_TRASH) {
        runOp("trash", sources, null);
      } else if (!isVirtualPath(targetPath)) {
        runOp(copy ? "copy" : "move", sources, targetPath);
      }
    },
    [runOp],
  );

  const togglePin = useCallback((path: string) => {
    setPinnedPaths((prev) =>
      prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path],
    );
  }, []);

  const copyPathsToText = useCallback((paths: string[]) => {
    if (paths.length === 0) return;
    navigator.clipboard
      ?.writeText(paths.join("\n"))
      .then(() => toast.info("Copied path to clipboard"))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l") {
        e.preventDefault();
        setEditingPathSignal((n) => n + 1);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "t") {
        e.preventDefault();
        addNewTab();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "w") {
        e.preventDefault();
        closeTab(activeTab.id);
        return;
      }
      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        goBack();
        return;
      }
      if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        goForward();
        return;
      }
      if (e.altKey && e.key === "ArrowUp") {
        e.preventDefault();
        goUp();
        return;
      }
      if (e.key === "F5") {
        e.preventDefault();
        refresh();
        return;
      }

      if (inInput || activeTab.viewer || createDialog || propertiesEntry || confirmDelete || systemDialogOpen) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "h") {
        e.preventDefault();
        setShowHidden((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSelectedPaths(new Set(sortedEntries.map((x) => x.path)));
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        e.preventDefault();
        handleCopy(Array.from(selectedPaths));
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "x") {
        e.preventDefault();
        if (!isVirtualPath(activeTab.path)) handleCut(Array.from(selectedPaths));
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
        e.preventDefault();
        handlePaste();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        handleUndo();
      } else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        if (!isVirtualPath(activeTab.path)) setCreateDialog("folder");
      } else if (e.key === "F2") {
        if (selectedPaths.size === 1 && !isVirtualPath(activeTab.path)) {
          e.preventDefault();
          setRenamingPath(Array.from(selectedPaths)[0]);
        }
      } else if (e.key === "Delete") {
        e.preventDefault();
        handleTrashOrDelete(Array.from(selectedPaths), e.shiftKey);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        goUp();
      } else if (e.key === "Enter" && e.altKey) {
        if (selectedEntries.length === 1) {
          e.preventDefault();
          setPropertiesEntry(selectedEntries[0]);
        }
      } else if (e.key === "Enter") {
        if (selectedEntries.length === 1) {
          e.preventDefault();
          handleOpenEntry(selectedEntries[0]);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeTab.id,
    activeTab.path,
    activeTab.viewer,
    addNewTab,
    closeTab,
    goBack,
    goForward,
    goUp,
    refresh,
    sortedEntries,
    selectedPaths,
    selectedEntries,
    handleCopy,
    handleCut,
    handlePaste,
    handleUndo,
    handleTrashOrDelete,
    handleOpenEntry,
    createDialog,
    propertiesEntry,
    confirmDelete,
    systemDialogOpen,
  ]);

  const handleSortHeaderClick = useCallback((field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("asc");
    }
  }, [sortField]);

  // Toolbar actions stay stable when selection changes; read the committed
  // selection when invoked instead of rebuilding every menu on every click.
  const selectionRef = useRef(selectedPaths);
  useLayoutEffect(() => { selectionRef.current = selectedPaths; }, [selectedPaths]);
  const commandActions = useMemo(() => ({
    onNewFolder: () => setCreateDialog("folder"),
    onNewFile: () => setCreateDialog("file"),
    onCut: () => handleCut([...selectionRef.current]),
    onCopy: () => handleCopy([...selectionRef.current]),
    onRename: () => {
      if (selectionRef.current.size === 1) setRenamingPath([...selectionRef.current][0]);
    },
    onSharePath: () => copyPathsToText([...selectionRef.current]),
    onTrash: () => handleTrashOrDelete([...selectionRef.current]),
    onRestoreTrash: () => runOp("restore", [...selectionRef.current], null),
    onToggleHidden: () => setShowHidden(value => !value),
    onToggleDetailsPane: () => setShowDetailsPane(value => !value),
    onSelectAll: () => setSelectedPaths(new Set(sortedEntries.map(entry => entry.path))),
    onInvertSelection: () => setSelectedPaths(previous =>
      new Set(sortedEntries.filter(entry => !previous.has(entry.path)).map(entry => entry.path))),
    onOpenProperties: () => {
      if (selectionRef.current.size !== 1) return;
      const entry = entriesByPath.get([...selectionRef.current][0]);
      if (entry) setPropertiesEntry(entry);
    },
    onOpenSystemDialog: () => setSystemDialogOpen(true),
  }), [handleCut, handleCopy, copyPathsToText, handleTrashOrDelete, runOp, sortedEntries, entriesByPath]);
  const unpinPath = useCallback((path: string) => {
    setPinnedPaths(previous => previous.filter(item => item !== path));
  }, []);

  const canGoBack = activeTab.historyIndex > 0;
  const canGoForward = activeTab.historyIndex < activeTab.history.length - 1;
  const canGoUp = getParentPath(activeTab.path) !== null;
  const isVirtual = isVirtualPath(activeTab.path);

  return (
    <div className="relative flex h-dvh w-screen flex-col overflow-hidden border border-black/10 bg-[#f2f2f2] text-neutral-900 dark:border-white/12 dark:bg-[#101010] dark:text-neutral-50">


      <TabBar
        tabs={tabs}
        activeTabId={activeTab.id}
        onSelectTab={setActiveTabId}
        onNewTab={addNewTab}
        onCloseTab={closeTab}
        onReorderTabs={reorderTabs}
      />

      <NavigationBar
        currentPath={activeTab.path}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        canGoUp={canGoUp}
        entries={sortedEntries}
        showHidden={showHidden}
        editingPathSignal={editingPathSignal}
        onBack={goBack}
        onForward={goForward}
        onUp={goUp}
        onRefresh={refresh}
        onNavigate={navigateTo}
        onOpenSearchHit={handleOpenSearchHit}
        onDropOnPath={handleDropOnPath}
      />

      {!activeTab.viewer && (
        <CommandBar
          currentPath={activeTab.path}
          isVirtual={isVirtual}
          selectionCount={selectedPaths.size}
          hasClipboard={Boolean(clipboard && clipboard.paths.length > 0)}
          canUndo={undoRecords.length > 0}
          undoLabel={undoRecords[0]?.label ?? null}
          viewMode={viewMode}
          sortField={sortField}
          sortDir={sortDir}
          showHidden={showHidden}
          showDetailsPane={showDetailsPane}
          theme={theme}
          {...commandActions}
          onPaste={handlePaste}
          onEmptyTrash={handleEmptyTrash}
          onUndo={handleUndo}
          onViewChange={setViewMode}
          onSortFieldChange={setSortField}
          onSortDirChange={setSortDir}
          onThemeChange={setTheme}
        />
      )}

      <main data-glass-skip="" className="flex min-h-0 flex-1 gap-3 px-3 pt-1 pb-2.5">
        {!activeTab.viewer && (
          <Sidebar
            width={sidebarWidth}
            onWidthChange={setSidebarWidth}
            currentPath={activeTab.path}
            xdg={xdg}
            mounts={mounts}
            pinnedPaths={pinnedPaths}
            onNavigate={navigateTo}
            onUnpin={unpinPath}
            onDropOnPath={handleDropOnPath}
          />
        )}

        <section
          className={`flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-black/8 dark:border-white/10 ${
            activeTab.viewer
              ? "bg-white dark:bg-[#141414]"
              : "bg-white/78 dark:bg-[#181818]/84"
          }`}
        >
          {activeTab.viewer ? (
            activeTab.viewer.kind === "image" ? (
              <PictureViewer
                entry={activeTab.viewer.entry}
                images={activeTab.viewer.siblings ?? [activeTab.viewer.entry]}
                onSelectEntry={(next) => updateActiveViewerEntry(next)}
                onSaved={(updated) => {
                  directoryCache.current.clear();
                  updateActiveViewerEntry(updated, true);
                }}
              />
            ) : activeTab.viewer.kind === "video" ? (
              <VideoViewer
                entry={activeTab.viewer.entry}
                videos={activeTab.viewer.siblings ?? [activeTab.viewer.entry]}
                mediaServer={mediaServer}
                onSelectEntry={(next) => updateActiveViewerEntry(next)}
                onRefreshCurrentDir={() => directoryCache.current.clear()}
              />
            ) : activeTab.viewer.kind === "pdf" ? (
              <PdfViewer entry={activeTab.viewer.entry} />
            ) : activeTab.viewer.kind === "text" ? (
              <TextEditor
                entry={activeTab.viewer.entry}
                onSaved={(updated) => {
                  directoryCache.current.clear();
                  updateActiveViewerEntry(updated);
                }}
              />
            ) : (
              <ZipViewer
                entry={activeTab.viewer.entry}
                xdg={xdg}
                mounts={mounts}
                onNavigateFolder={(folder, opts) => {
                  if (opts?.newTab) openInNewTab(folder);
                  else navigateTo(folder);
                }}
                onRefreshCurrentDir={() => directoryCache.current.clear()}
              />
            )
          ) : activeTab.path === VIRTUAL_HOME ? (
            <HomeView
              xdg={xdg}
              mounts={mounts}
              pinnedPaths={pinnedPaths}
              recentFiles={recentFiles}
              onNavigate={handleHomeNavigate}
              onOpenEntry={handleOpenEntry}
            />
          ) : (
            <FileViewport
              currentPath={activeTab.path}
              entries={sortedEntries}
              selectedPaths={selectedPaths}
              cutPaths={cutPaths}
              viewMode={viewMode}
              sortField={sortField}
              sortDir={sortDir}
              renamingPath={renamingPath}
              pinnedPaths={pinnedPaths}
              hasClipboard={Boolean(clipboard && clipboard.paths.length > 0)}
              showHidden={showHidden}
              onSelectionChange={handleSelectionChange}
              onOpenEntry={handleOpenEntry}
              onSortChange={handleSortHeaderClick}
              onCommitRename={handleCommitRename}
              onCancelRename={handleCancelRename}
              onStartRename={handleStartRename}
              onNewFolder={handleNewFolderFromMenu}
              onNewFile={handleNewFileFromMenu}
              onCut={handleCut}
              onCopy={handleCopy}
              onPaste={handlePaste}
              onTrash={handleTrash}
              onPermanentDelete={handlePermanentDelete}
              onRestore={handleRestoreFromTrash}
              onCopyPath={copyPathsToText}
              onTogglePin={togglePin}
              onOpenProperties={handleOpenPropertiesFor}
              onOpenFolderProperties={handleOpenCurrentFolderProperties}
              onOpenInTerminal={handleOpenInTerminal}
              onExtractArchiveHere={handleExtractArchiveHere}
              onSelectAll={handleSelectAllFromMenu}
              onRefresh={refresh}
              onToggleHidden={handleToggleHiddenFromMenu}
              onDropOnFolder={handleDropOnPath}
            />
          )}
        </section>

        {showDetailsPane && !activeTab.viewer && activeTab.path !== VIRTUAL_HOME && (
          <DetailsPane
            selectedEntries={selectedEntries}
            onClose={() => setShowDetailsPane(false)}
            onOpenProperties={() => {
              if (selectedEntries.length === 1) {
                setPropertiesEntry(selectedEntries[0]);
              }
            }}
          />
        )}
      </main>

      {activeOp && (activeOp.status === "running" || activeOp.status === "conflict") && (
        <div className="fixed right-4 bottom-4 z-50 flex items-center gap-2.5 rounded-full border border-black/10 bg-white/92 px-3 py-1.5 text-xs shadow-lg dark:border-white/12 dark:bg-neutral-900/92">
          <span className="max-w-48 truncate font-medium text-neutral-800 dark:text-neutral-100">
            {activeOp.kind}:{" "}
            {activeOp.currentItem || `${activeOp.completedItems}/${activeOp.totalItems}`}
          </span>
          <div className="h-1.5 w-24 overflow-hidden rounded-full bg-black/10 dark:bg-white/15">
            <div
              style={{
                width: `${
                  activeOp.totalBytes > 0
                    ? Math.min(100, Math.round((activeOp.bytesDone / activeOp.totalBytes) * 100))
                    : activeOp.totalItems > 0
                      ? Math.min(
                          100,
                          Math.round((activeOp.completedItems / activeOp.totalItems) * 100),
                        )
                      : 0
                }%`,
              }}
              className="h-full rounded-full bg-neutral-700 dark:bg-neutral-300"
            />
          </div>
          <button
            type="button"
            aria-label="Cancel operation"
            onClick={() => api.cancelOperation(activeOp.opId).catch(() => {})}
            className="inline-flex size-4 cursor-pointer items-center justify-center rounded-full hover:bg-black/10 dark:hover:bg-white/15"
          >
            <HugeiconsIcon icon={Cancel01Icon} className="size-3" />
          </button>
        </div>
      )}

      {createDialog && (<CreateEntryDialog
        open={createDialog !== null}
        mode={createDialog ?? "folder"}
        existingNames={existingNames}
        onOpenChange={(o) => !o && setCreateDialog(null)}
        onSubmit={(name) => handleCreate(createDialog, name)}
      />)}

      {conflictPrompt && (<ConflictDialog
        conflict={conflictPrompt}
        onResolve={(opId, action: ConflictAction, applyAll: boolean) => {
          setConflictPrompt(null);
          api.resolveConflict(opId, action, applyAll).catch(() => {});
        }}
      />)}

      {propertiesEntry && (<PropertiesDialog
        entry={propertiesEntry}
        onClose={() => setPropertiesEntry(null)}
        onUpdated={(updated) => {
          const previousPath = propertiesEntry.path;
          setRawEntries((prev) =>
            prev.map((item) => (item.path === previousPath ? updated : item)),
          );
          setSelectedPaths((prev) => {
            if (!prev.has(previousPath)) return prev;
            const next = new Set(prev);
            next.delete(previousPath);
            next.add(updated.path);
            return next;
          });
          setPropertiesEntry(updated);
        }}
      />)}

      {systemDialogOpen && (<SystemDialog
        open={systemDialogOpen}
        onOpenChange={setSystemDialogOpen}
        onNotify={(msg) => toast.success(msg)}
      />)}

      {confirmDelete && (<GlassDialog
        alert
        open={Boolean(confirmDelete)}
        onOpenChange={(o) => !o && setConfirmDelete(null)}
      >
        <GlassDialogContent>
          <GlassDialogTitle>{confirmDelete?.title}</GlassDialogTitle>
          <GlassDialogDescription>
            {confirmDelete?.description}
          </GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose onClick={() => setConfirmDelete(null)}>
              Cancel
            </GlassDialogClose>
            <GlassDialogClose
              variant="solid"
              onClick={() => {
                confirmDelete?.onConfirm();
                setConfirmDelete(null);
              }}
            >
              {confirmDelete?.actionLabel}
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>)}

      <GlassToaster side="bottom" align="end" />
    </div>
  );
}
