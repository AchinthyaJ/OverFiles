import { StaticIcon as HugeiconsIcon } from "@/components/StaticIcon";
import { ArrowDown01Icon } from "@/lib/icons";
import { ArrowUp01Icon } from "@/lib/icons";
import { CheckmarkCircle02Icon } from "@/lib/icons";
import { ComputerTerminal01Icon } from "@/lib/icons";
import { Copy01Icon } from "@/lib/icons";
import { Delete02Icon } from "@/lib/icons";
import { Download01Icon } from "@/lib/icons";
import { Edit02Icon } from "@/lib/icons";
import { FileAddIcon } from "@/lib/icons";
import { FolderAddIcon } from "@/lib/icons";
import { FolderOpenIcon } from "@/lib/icons";
import { PinIcon } from "@/lib/icons";
import { RefreshIcon } from "@/lib/icons";
import { RotateLeft01Icon } from "@/lib/icons";
import { Scissor01Icon } from "@/lib/icons";
import { Shield01Icon } from "@/lib/icons";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FileIcon, getFriendlyTypeLabel } from "@/components/FileIcon";
import { GlassCard } from "@/components/static-ui/glass-card";
import { api, formatBytes, formatDate, isArchiveEntry } from "@/lib/ipc";
import {
  VIRTUAL_TRASH,
  type AppAssociation,
  type FileEntry,
  type SortDir,
  type SortField,
  type ViewMode,
} from "@/types/explorer";
import type { Density } from "@/types/settings";

interface FileViewportProps {
  currentPath: string;
  entries: FileEntry[];
  indexMap: ReadonlyMap<string, number>;
  selectedPaths: Set<string>;
  cutPaths: Set<string>;
  viewMode: ViewMode;
  sortField: SortField;
  sortDir: SortDir;
  renamingPath: string | null;
  pinnedPaths: string[];
  hasClipboard: boolean;
  showHidden: boolean;
  onSelectionChange: (next: Set<string>, anchor?: string | null) => void;
  onOpenEntry: (entry: FileEntry, options?: { newTab?: boolean }) => void;
  onSortChange: (field: SortField) => void;
  onCommitRename: (entry: FileEntry, newName: string) => void;
  onCancelRename: () => void;
  onStartRename: (path: string) => void;
  onNewFolder: () => void;
  onNewFile: () => void;
  onCut: (paths: string[]) => void;
  onCopy: (paths: string[]) => void;
  onPaste: () => void;
  onTrash: (paths: string[]) => void;
  onPermanentDelete: (paths: string[]) => void;
  onRestore: (paths: string[]) => void;
  onCopyPath: (paths: string[]) => void;
  onTogglePin: (path: string) => void;
  onOpenProperties: (entry: FileEntry) => void;
  onOpenFolderProperties: () => void;
  onOpenInTerminal: (path: string) => void;
  onExtractArchiveHere: (entry: FileEntry) => void;
  onSelectAll: () => void;
  onRefresh: () => void;
  onToggleHidden: () => void;
  onDropOnFolder: (targetFolder: string, sources: string[], copy: boolean) => void;
  openOnSingleClick?: boolean;
  preferThumbnails?: boolean;
  density?: Density;
}

interface LayoutMetrics {
  cols: number;
  rowHeight: number;
  cellWidth: number;
  paddingX: number;
  paddingY: number;
  gap: number;
}

function getLayoutMetrics(
  viewMode: ViewMode,
  width: number,
  density: Density = "comfortable",
): LayoutMetrics {
  const paddingX = 16;
  const paddingY = 12;
  const innerW = Math.max(240, width - paddingX * 2);
  const scale = density === "compact" ? 0.82 : density === "spacious" ? 1.22 : 1;
  const rh = (px: number) => Math.round(px * scale);

  if (viewMode === "large") {
    const gap = 12;
    const minCell = 132;
    const cols = Math.max(1, Math.floor((innerW + gap) / (minCell + gap)));
    const cellWidth = (innerW - gap * (cols - 1)) / cols;
    return { cols, rowHeight: rh(148), cellWidth, paddingX, paddingY, gap };
  }
  if (viewMode === "medium") {
    const gap = 10;
    const minCell = 104;
    const cols = Math.max(1, Math.floor((innerW + gap) / (minCell + gap)));
    const cellWidth = (innerW - gap * (cols - 1)) / cols;
    return { cols, rowHeight: rh(118), cellWidth, paddingX, paddingY, gap };
  }
  if (viewMode === "small") {
    const gap = 8;
    const minCell = 210;
    const cols = Math.max(1, Math.floor((innerW + gap) / (minCell + gap)));
    const cellWidth = (innerW - gap * (cols - 1)) / cols;
    return { cols, rowHeight: rh(44), cellWidth, paddingX, paddingY, gap };
  }
  if (viewMode === "list") {
    const gap = 8;
    const minCell = 260;
    const cols = Math.max(1, Math.floor((innerW + gap) / (minCell + gap)));
    const cellWidth = (innerW - gap * (cols - 1)) / cols;
    return { cols, rowHeight: rh(36), cellWidth, paddingX, paddingY, gap };
  }
  // details
  return { cols: 1, rowHeight: rh(36), cellWidth: innerW, paddingX: 8, paddingY: 4, gap: 0 };
}

interface FileRowProps {
  entry: FileEntry;
  viewMode: ViewMode;
  top: number;
  left: number;
  width: number;
  height: number;
  isSelected: boolean;
  isCut: boolean;
  isRenaming: boolean;
  isDropTarget: boolean;
  canDropFolder: boolean;
  renameDraft: string;
  renameInputRef: React.RefObject<HTMLInputElement | null>;
  onRenameDraftChange: (value: string) => void;
  onCommitRename: (entry: FileEntry, newName: string) => void;
  onCancelRename: () => void;
  onClick: (entry: FileEntry, e: React.MouseEvent) => void;
  onDoubleClick: (entry: FileEntry, e: React.MouseEvent) => void;
  onContextMenu: (e: React.MouseEvent, entry: FileEntry) => void;
  onDragStart: (e: React.DragEvent, entry: FileEntry) => void;
  onDragOverFolder: (entry: FileEntry) => void;
  onDragLeaveFolder: (entry: FileEntry) => void;
  onDropFolder: (e: React.DragEvent, entry: FileEntry) => void;
  preferThumbnails: boolean;
}

const FileRow = memo(function FileRow({
  entry,
  viewMode,
  top,
  left,
  width,
  height,
  isSelected,
  isCut,
  isRenaming,
  isDropTarget,
  canDropFolder,
  renameDraft,
  renameInputRef,
  onRenameDraftChange,
  onCommitRename,
  onCancelRename,
  onClick,
  onDoubleClick,
  onContextMenu,
  onDragStart,
  onDragOverFolder,
  onDragLeaveFolder,
  onDropFolder,
  preferThumbnails,
}: FileRowProps) {
  return (
    <div
      data-file-item
      draggable={!isRenaming}
      onDragStart={(e) => onDragStart(e, entry)}
      onDragOver={(e) => {
        if (canDropFolder) {
          e.preventDefault();
          onDragOverFolder(entry);
        }
      }}
      onDragLeave={() => onDragLeaveFolder(entry)}
      onDrop={(e) => {
        if (canDropFolder) onDropFolder(e, entry);
      }}
      onClick={(e) => onClick(entry, e)}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (!isRenaming) onDoubleClick(entry, e);
      }}
      onContextMenu={(e) => onContextMenu(e, entry)}
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        width,
        height,
        // Positioned via a GPU-composited transform rather than top/left:
        // WebKitGTK repaints the whole stacking context on layout changes,
        // so scrolling (which mounts/unmounts rows at the overscan edges)
        // visibly redrew every still-on-screen row. A transform change is
        // compositor-only, so unaffected rows no longer repaint.
        transform: `translate3d(${left}px, ${top}px, 0)`,
        willChange: "transform",
        contain: "layout style paint",
        ...(isSelected && !isDropTarget
          ? {
              backgroundColor: "color-mix(in srgb, var(--rf-accent) 14%, transparent)",
              boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--rf-accent) 40%, transparent)",
            }
          : undefined),
      }}
      className={`group flex cursor-pointer rounded-xl ${
        isDropTarget
          ? "bg-black/12 ring-2 ring-black/40 dark:bg-white/20 dark:ring-white/50"
          : isSelected
            ? ""
            : "hover:bg-black/5 dark:hover:bg-white/7"
      } ${isCut ? "opacity-50" : ""} ${
        viewMode === "large" || viewMode === "medium"
          ? "flex-col items-center justify-start gap-2 px-2 pt-3 pb-2 text-center"
          : viewMode === "details"
            ? "items-center px-3"
            : "items-center gap-2.5 px-2.5"
      }`}
    >
      {viewMode === "large" || viewMode === "medium" ? (
        <>
          <div className="flex flex-1 items-center justify-center">
            <FileIcon
              entry={entry}
              size={viewMode === "large" ? "xl" : "lg"}
              preferThumbnail={preferThumbnails}
            />
          </div>
          {isRenaming ? (
            <input
              ref={renameInputRef}
              value={renameDraft}
              onChange={(e) => onRenameDraftChange(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") onCommitRename(entry, renameDraft);
                if (e.key === "Escape") onCancelRename();
              }}
              onBlur={() => onCommitRename(entry, renameDraft)}
              className="w-full rounded-md bg-white px-1.5 py-0.5 text-center text-xs text-neutral-900 ring-2 ring-neutral-600 dark:ring-neutral-300 outline-none dark:bg-neutral-800 dark:text-white"
            />
          ) : (
            <span className="line-clamp-2 w-full text-xs leading-tight font-medium break-words text-neutral-900 dark:text-neutral-100">
              {entry.name}
            </span>
          )}
        </>
      ) : viewMode === "details" ? (
        <>
          <div className="flex min-w-0 flex-1 items-center gap-2.5 pr-3">
            <FileIcon entry={entry} size="sm" preferThumbnail={preferThumbnails} />
            {isRenaming ? (
              <input
                ref={renameInputRef}
                value={renameDraft}
                onChange={(e) => onRenameDraftChange(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") onCommitRename(entry, renameDraft);
                  if (e.key === "Escape") onCancelRename();
                }}
                onBlur={() => onCommitRename(entry, renameDraft)}
                className="w-64 rounded-md bg-white px-1.5 py-0.5 text-xs text-neutral-900 ring-2 ring-neutral-600 dark:ring-neutral-300 outline-none dark:bg-neutral-800 dark:text-white"
              />
            ) : (
              <span className="truncate text-[13px] font-medium text-neutral-900 dark:text-neutral-100">
                {entry.name}
              </span>
            )}
          </div>
          <div className="w-44 shrink-0 text-xs text-neutral-500 dark:text-neutral-400">
            {formatDate(entry.modifiedMs)}
          </div>
          <div className="hidden w-32 shrink-0 truncate text-xs text-neutral-500 md:block dark:text-neutral-400">
            {getFriendlyTypeLabel(entry)}
          </div>
          <div className="w-24 shrink-0 text-right text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
            {entry.kind === "directory" ? "—" : formatBytes(entry.size)}
          </div>
        </>
      ) : (
        <>
          <FileIcon
            entry={entry}
            size={viewMode === "small" ? "md" : "sm"}
            preferThumbnail={preferThumbnails}
          />
          {isRenaming ? (
            <input
              ref={renameInputRef}
              value={renameDraft}
              onChange={(e) => onRenameDraftChange(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") onCommitRename(entry, renameDraft);
                if (e.key === "Escape") onCancelRename();
              }}
              onBlur={() => onCommitRename(entry, renameDraft)}
              className="min-w-0 flex-1 rounded-md bg-white px-1.5 py-0.5 text-xs text-neutral-900 ring-2 ring-neutral-600 dark:ring-neutral-300 outline-none dark:bg-neutral-800 dark:text-white"
            />
          ) : (
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-neutral-900 dark:text-neutral-100">
              {entry.name}
            </span>
          )}
        </>
      )}
    </div>
  );
});

export const FileViewport = memo(function FileViewport({
  currentPath,
  entries,
  indexMap,
  selectedPaths,
  cutPaths,
  viewMode,
  sortField,
  sortDir,
  renamingPath,
  pinnedPaths,
  hasClipboard,
  showHidden,
  onSelectionChange,
  onOpenEntry,
  onSortChange,
  onCommitRename,
  onCancelRename,
  onStartRename,
  onNewFolder,
  onNewFile,
  onCut,
  onCopy,
  onPaste,
  onTrash,
  onPermanentDelete,
  onRestore,
  onCopyPath,
  onTogglePin,
  onOpenProperties,
  onOpenFolderProperties,
  onOpenInTerminal,
  onExtractArchiveHere,
  onSelectAll,
  onRefresh,
  onToggleHidden,
  onDropOnFolder,
  openOnSingleClick = false,
  preferThumbnails = true,
  density = "comfortable",
}: FileViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 900, height: 600 });
  const [scrollTop, setScrollTop] = useState(0);
  const scrollFrame = useRef(0);
  const marqueeCleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => {
    cancelAnimationFrame(scrollFrame.current);
    marqueeCleanup.current?.();
  }, []);
  const [anchorPath, setAnchorPath] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);

  // Rubber-band marquee state
  const [marquee, setMarquee] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);

  // Context menu state
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    target: FileEntry | null;
  } | null>(null);
  const [openWithApps, setOpenWithApps] = useState<AppAssociation[]>([]);

  const isTrash = currentPath === VIRTUAL_TRASH;

  // Measure viewport
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const width = el.clientWidth;
      const height = el.clientHeight;
      setViewportSize(prev => prev.width === width && prev.height === height ? prev : { width, height });
    };
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reset scroll on directory change
  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = 0;
      setScrollTop(0);
    }
    setCtxMenu(null);
    cancelAnimationFrame(scrollFrame.current);
    scrollFrame.current = 0;
    marqueeCleanup.current?.();
    setMarquee(null);
  }, [currentPath]);

  // Focus inline rename input & select filename stem
  useEffect(() => {
    if (!renamingPath) return;
    const index = indexMap.get(renamingPath);
    const entry = index === undefined ? undefined : entries[index];
    if (!entry) return;
    setRenameDraft(entry.name);
    requestAnimationFrame(() => {
      const inp = renameInputRef.current;
      if (!inp) return;
      inp.focus();
      const dot = entry.kind !== "directory" ? entry.name.lastIndexOf(".") : -1;
      inp.setSelectionRange(0, dot > 0 ? dot : entry.name.length);
    });
  }, [renamingPath, entries, indexMap]);

  // Close context menu on outside click or Escape
  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [ctxMenu]);

  // Fetch MIME app associations when context menu opens for a file
  useEffect(() => {
    if (!ctxMenu?.target || ctxMenu.target.kind === "directory") {
      setOpenWithApps(previous => previous.length ? [] : previous);
      return;
    }
    let cancelled = false;
    api
      .listAppsForMime(ctxMenu.target.mimeType)
      .then((apps) => {
        if (!cancelled) setOpenWithApps(apps.slice(0, 8));
      })
      .catch(() => {
        if (!cancelled) setOpenWithApps([]);
      });
    return () => {
      cancelled = true;
    };
  }, [ctxMenu?.target]);

  const metrics = useMemo(
    () => getLayoutMetrics(viewMode, viewportSize.width, density),
    [viewMode, viewportSize.width, density],
  );

  const totalRows = Math.ceil(entries.length / metrics.cols);
  const rowStep = metrics.rowHeight + metrics.gap;
  const totalContentHeight =
    metrics.paddingY * 2 + Math.max(0, totalRows * rowStep - metrics.gap);

  const headerOffset = viewMode === "details" ? 36 : 0;
  const effectiveScrollTop = Math.max(0, scrollTop - headerOffset);
  const overscan = 3;
  const startRow = Math.max(0, Math.floor(effectiveScrollTop / rowStep) - overscan);
  const endRow = Math.min(
    totalRows,
    Math.ceil((effectiveScrollTop + viewportSize.height) / rowStep) + overscan,
  );

  const visibleIndices: number[] = [];
  for (let r = startRow; r < endRow; r++) {
    for (let c = 0; c < metrics.cols; c++) {
      const idx = r * metrics.cols + c;
      if (idx < entries.length) visibleIndices.push(idx);
    }
  }

  // Stable row handlers read committed selection so only changed rows repaint.
  const selection = useRef({ selectedPaths, anchorPath });
  useLayoutEffect(() => {
    selection.current = { selectedPaths, anchorPath };
  }, [selectedPaths, anchorPath]);

  const handleItemClick = useCallback(
    (entry: FileEntry, e: React.MouseEvent) => {
      e.stopPropagation();
      if (renamingPath === entry.path) return;

      const { selectedPaths, anchorPath } = selection.current;
      if (e.shiftKey && anchorPath && indexMap.has(anchorPath)) {
        const a = indexMap.get(anchorPath)!;
        const b = indexMap.get(entry.path)!;
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        const next = e.ctrlKey || e.metaKey ? new Set(selectedPaths) : new Set<string>();
        for (let i = lo; i <= hi; i++) next.add(entries[i].path);
        onSelectionChange(next, anchorPath);
        return;
      }

      if (e.ctrlKey || e.metaKey) {
        const next = new Set(selectedPaths);
        if (next.has(entry.path)) next.delete(entry.path);
        else next.add(entry.path);
        setAnchorPath(entry.path);
        onSelectionChange(next, entry.path);
        return;
      }

      setAnchorPath(entry.path);
      onSelectionChange(new Set([entry.path]), entry.path);
      if (openOnSingleClick) onOpenEntry(entry);
    },
    [renamingPath, indexMap, entries, onSelectionChange, openOnSingleClick, onOpenEntry],
  );

  // Keyboard grid navigation: arrow keys move the focused item (Down/Up by a
  // full row, so a grid view steps down visually instead of to the next flat
  // index); holding Shift extends the selection from the current anchor.
  const scrollIndexIntoView = useCallback(
    (idx: number) => {
      const el = containerRef.current;
      if (!el) return;
      const row = Math.floor(idx / metrics.cols);
      const itemTop = metrics.paddingY + row * rowStep + headerOffset;
      const itemBottom = itemTop + metrics.rowHeight;
      const viewTop = el.scrollTop + headerOffset;
      const viewBottom = el.scrollTop + viewportSize.height;
      if (itemTop < viewTop) {
        el.scrollTop = itemTop - headerOffset;
      } else if (itemBottom > viewBottom) {
        el.scrollTop = itemBottom - viewportSize.height;
      }
    },
    [metrics.cols, metrics.paddingY, metrics.rowHeight, rowStep, headerOffset, viewportSize.height],
  );

  const handleGridKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (renamingPath || entries.length === 0) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;

      let delta = 0;
      if (e.key === "ArrowDown") delta = metrics.cols;
      else if (e.key === "ArrowUp") delta = -metrics.cols;
      else if (e.key === "ArrowRight") delta = 1;
      else if (e.key === "ArrowLeft") delta = -1;
      else return;

      e.preventDefault();

      const anchorIdx = anchorPath && indexMap.has(anchorPath) ? indexMap.get(anchorPath)! : null;
      const firstSelected = selectedPaths.size > 0 ? selectedPaths.values().next().value : undefined;
      const fromIdx =
        anchorIdx ?? (firstSelected && indexMap.has(firstSelected) ? indexMap.get(firstSelected)! : 0);
      const nextIdx = Math.max(0, Math.min(entries.length - 1, fromIdx + delta));
      const nextEntry = entries[nextIdx];
      if (!nextEntry) return;

      if (e.shiftKey) {
        const baseAnchorIdx = anchorIdx ?? nextIdx;
        const [lo, hi] = baseAnchorIdx <= nextIdx ? [baseAnchorIdx, nextIdx] : [nextIdx, baseAnchorIdx];
        const next = new Set<string>();
        for (let i = lo; i <= hi; i++) next.add(entries[i].path);
        onSelectionChange(next, anchorPath ?? nextEntry.path);
      } else {
        setAnchorPath(nextEntry.path);
        onSelectionChange(new Set([nextEntry.path]), nextEntry.path);
      }
      scrollIndexIntoView(nextIdx);
    },
    [
      renamingPath,
      entries,
      metrics.cols,
      anchorPath,
      indexMap,
      selectedPaths,
      onSelectionChange,
      scrollIndexIntoView,
    ],
  );

  // Rubber-band marquee pointer tracking on empty area
  const handleContainerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    // Clicking a row or the empty area never focuses this div on its own
    // (it holds no native focusable content), so arrow-key navigation would
    // otherwise go nowhere: claim focus explicitly on every press.
    containerRef.current?.focus();
    if ((e.target as HTMLElement).closest("[data-file-item], [data-details-header]")) {
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const startX = e.clientX - rect.left + el.scrollLeft;
    const startY = e.clientY - rect.top + el.scrollTop - headerOffset;

    if (!e.ctrlKey && !e.shiftKey) {
      onSelectionChange(new Set(), null);
    }
    const baseSelection = e.ctrlKey ? new Set(selectedPaths) : new Set<string>();

    const computeHitSelection = (cx: number, cy: number) => {
      const minX = Math.min(startX, cx);
      const maxX = Math.max(startX, cx);
      const minY = Math.min(startY, cy);
      const maxY = Math.max(startY, cy);

      const next = new Set(baseSelection);
      const r0 = Math.max(0, Math.floor((minY - metrics.paddingY) / rowStep));
      const r1 = Math.min(totalRows - 1, Math.floor((maxY - metrics.paddingY) / rowStep));
      const colStep = metrics.cellWidth + metrics.gap;
      const c0 = Math.max(0, Math.floor((minX - metrics.paddingX) / colStep));
      const c1 = Math.min(metrics.cols - 1, Math.floor((maxX - metrics.paddingX) / colStep));

      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const idx = r * metrics.cols + c;
          if (idx >= 0 && idx < entries.length) {
            next.add(entries[idx].path);
          }
        }
      }
      onSelectionChange(next, anchorPath);
    };

    let moveFrame = 0;
    let curX = startX;
    let curY = startY;
    const updateMarquee = () => {
      moveFrame = 0;
      if (Math.hypot(curX - startX, curY - startY) < 4) return;
      setMarquee({ x1: startX, y1: startY, x2: curX, y2: curY });
      computeHitSelection(curX, curY);
    };
    const onMove = (ev: PointerEvent) => {
      curX = ev.clientX - rect.left + el.scrollLeft;
      curY = ev.clientY - rect.top + el.scrollTop - headerOffset;
      if (!moveFrame) moveFrame = requestAnimationFrame(updateMarquee);
    };

    const cleanup = () => {
      cancelAnimationFrame(moveFrame);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      marqueeCleanup.current = null;
    };
    const onUp = () => {
      if (moveFrame) {
        cancelAnimationFrame(moveFrame);
        updateMarquee();
      }
      cleanup();
      setMarquee(null);
    };
    marqueeCleanup.current?.();
    marqueeCleanup.current = cleanup;

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const openContextMenu = useCallback(
    (e: React.MouseEvent, target: FileEntry | null) => {
      e.preventDefault();
      e.stopPropagation();
      if (target && !selection.current.selectedPaths.has(target.path)) {
        setAnchorPath(target.path);
        onSelectionChange(new Set([target.path]), target.path);
      }
      const maxW = 248;
      const maxH = 480;
      const x = Math.min(e.clientX, window.innerWidth - maxW);
      const y = Math.min(e.clientY, window.innerHeight - maxH);
      setCtxMenu({ x: Math.max(8, x), y: Math.max(8, y), target });
    },
    [onSelectionChange],
  );

  // Drag & drop helpers
  const handleItemDragStart = useCallback(
    (e: React.DragEvent, entry: FileEntry) => {
      const { selectedPaths } = selection.current;
      const dragPaths = selectedPaths.has(entry.path)
        ? Array.from(selectedPaths)
        : [entry.path];
      e.dataTransfer.setData("application/x-overfiles-paths", JSON.stringify(dragPaths));
      e.dataTransfer.effectAllowed = "copyMove";
    },
    [],
  );

  const handleFolderDrop = useCallback(
    (folderPath: string, e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDragOverFolder(null);
      const raw = e.dataTransfer.getData("application/x-overfiles-paths");
      if (!raw) return;
      try {
        const paths = JSON.parse(raw) as string[];
        if (!paths.includes(folderPath)) {
          onDropOnFolder(folderPath, paths, e.ctrlKey);
        }
      } catch {
        // ignore
      }
    },
    [onDropOnFolder],
  );

  const handleRowDragOverFolder = useCallback((entry: FileEntry) => {
    setDragOverFolder(entry.path);
  }, []);

  const handleRowDragLeaveFolder = useCallback((entry: FileEntry) => {
    setDragOverFolder((p) => (p === entry.path ? null : p));
  }, []);

  const handleRowDropFolder = useCallback(
    (e: React.DragEvent, entry: FileEntry) => {
      handleFolderDrop(entry.path, e);
    },
    [handleFolderDrop],
  );

  const handleRowDoubleClick = useCallback(
    (entry: FileEntry, e: React.MouseEvent) => {
      onOpenEntry(entry, { newTab: e.ctrlKey || e.metaKey });
    },
    [onOpenEntry],
  );

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) return null;
    return (
      <HugeiconsIcon
        icon={sortDir === "asc" ? ArrowUp01Icon : ArrowDown01Icon}
        className="size-3.5 text-neutral-700 dark:text-neutral-200"
      />
    );
  };

  const selectedList = useMemo(() => ctxMenu ? Array.from(selectedPaths) : [], [selectedPaths, ctxMenu]);
  const ctxTarget = ctxMenu?.target ?? null;

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onScroll={() => {
        if (scrollFrame.current) return;
        scrollFrame.current = requestAnimationFrame(() => {
          scrollFrame.current = 0;
          const next = containerRef.current?.scrollTop ?? 0;
          setScrollTop((previous) =>
            Math.floor(Math.max(0, previous - headerOffset) / rowStep) ===
            Math.floor(Math.max(0, next - headerOffset) / rowStep) ? previous : next,
          );
        });
      }}
      onPointerDown={handleContainerPointerDown}
      onKeyDown={handleGridKeyDown}
      onContextMenu={(e) => openContextMenu(e, null)}
      onDragOver={(e) => {
        if (!currentPath.startsWith("overfiles://")) {
          e.preventDefault();
        }
      }}
      onDrop={(e) => {
        if (currentPath.startsWith("overfiles://")) return;
        const raw = e.dataTransfer.getData("application/x-overfiles-paths");
        if (raw) {
          e.preventDefault();
          try {
            const paths = JSON.parse(raw) as string[];
            onDropOnFolder(currentPath, paths, e.ctrlKey);
          } catch {
            // ignore
          }
        }
      }}
      className="rf-scroll relative min-h-0 flex-1 overflow-y-auto outline-none select-none"
    >
      {/* Details sticky header */}
      {viewMode === "details" && (
        <div
          data-details-header
          className="sticky top-0 z-10 flex h-9 items-center border-b border-black/8 bg-white/95 px-3 text-xs font-semibold text-neutral-600 dark:border-white/10 dark:bg-[#202020]/95 dark:text-neutral-300"
        >
          <button
            type="button"
            onClick={() => onSortChange("name")}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-1 text-left hover:text-neutral-900 dark:hover:text-white"
          >
            <span>Name</span>
            {renderSortIcon("name")}
          </button>
          <button
            type="button"
            onClick={() => onSortChange("modified")}
            className="flex w-44 shrink-0 cursor-pointer items-center gap-1 text-left hover:text-neutral-900 dark:hover:text-white"
          >
            <span>Date modified</span>
            {renderSortIcon("modified")}
          </button>
          <button
            type="button"
            onClick={() => onSortChange("type")}
            className="hidden w-32 shrink-0 cursor-pointer items-center gap-1 text-left md:flex hover:text-neutral-900 dark:hover:text-white"
          >
            <span>Type</span>
            {renderSortIcon("type")}
          </button>
          <button
            type="button"
            onClick={() => onSortChange("size")}
            className="flex w-24 shrink-0 cursor-pointer items-center justify-end gap-1 text-right hover:text-neutral-900 dark:hover:text-white"
          >
            {renderSortIcon("size")}
            <span>Size</span>
          </button>
        </div>
      )}

      {entries.length === 0 ? (
        <div className="flex h-64 items-center justify-center text-sm text-neutral-500 dark:text-neutral-400">
          {isTrash ? "Trash is empty." : "This folder is empty."}
        </div>
      ) : (
        <div
          className="relative w-full"
          style={{ height: totalContentHeight, contain: "layout style" }}
        >
          {visibleIndices.map((idx) => {
            const entry = entries[idx];
            const row = Math.floor(idx / metrics.cols);
            const col = idx % metrics.cols;
            const top = metrics.paddingY + row * rowStep;
            const left = metrics.paddingX + col * (metrics.cellWidth + metrics.gap);
            const isSelected = selectedPaths.has(entry.path);
            const isCut = cutPaths.has(entry.path);
            const isRenaming = renamingPath === entry.path;
            const isDropTarget = dragOverFolder === entry.path;
            const canDropFolder = entry.kind === "directory" && !currentPath.startsWith("overfiles://");

            return (
              <FileRow
                key={entry.path}
                entry={entry}
                viewMode={viewMode}
                top={top}
                left={left}
                width={metrics.cellWidth}
                height={metrics.rowHeight}
                isSelected={isSelected}
                isCut={isCut}
                isRenaming={isRenaming}
                isDropTarget={isDropTarget}
                canDropFolder={canDropFolder}
                renameDraft={isRenaming ? renameDraft : ""}
                renameInputRef={renameInputRef}
                onRenameDraftChange={setRenameDraft}
                onCommitRename={onCommitRename}
                onCancelRename={onCancelRename}
                onClick={handleItemClick}
                onDoubleClick={handleRowDoubleClick}
                onContextMenu={openContextMenu}
                onDragStart={handleItemDragStart}
                preferThumbnails={preferThumbnails}
                onDragOverFolder={handleRowDragOverFolder}
                onDragLeaveFolder={handleRowDragLeaveFolder}
                onDropFolder={handleRowDropFolder}
              />
            );
          })}

          {/* Rubber-band selection marquee */}
          {marquee && (
            <div
              aria-hidden
              style={{
                position: "absolute",
                left: Math.min(marquee.x1, marquee.x2),
                top: Math.min(marquee.y1, marquee.y2),
                width: Math.abs(marquee.x2 - marquee.x1),
                height: Math.abs(marquee.y2 - marquee.y1),
                borderColor: "color-mix(in srgb, var(--rf-accent) 55%, transparent)",
                backgroundColor: "color-mix(in srgb, var(--rf-accent) 12%, transparent)",
              }}
              className="pointer-events-none z-20 rounded-md border"
            />
          )}
        </div>
      )}

      {/* Floating Liquid Glass Right-Click Context Menu */}
      {ctxMenu && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{ position: "fixed", left: ctxMenu.x, top: ctxMenu.y, zIndex: 70 }}
        >
          <GlassCard
            material="tinted"
            className="rf-scroll max-h-[82vh] w-60 overflow-y-auto rounded-2xl bg-white/94 p-1.5 text-[13px] shadow-2xl dark:bg-neutral-900/94"
          >
            {ctxTarget ? (
              <div className="flex flex-col gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    onOpenEntry(ctxTarget);
                    setCtxMenu(null);
                  }}
                  className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left font-semibold hover:bg-black/8 dark:hover:bg-white/12"
                >
                  <HugeiconsIcon icon={FolderOpenIcon} className="size-4 text-yellow-500 dark:text-yellow-400" />
                  <span>Open</span>
                </button>

                {ctxTarget.kind === "directory" && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenEntry(ctxTarget, { newTab: true });
                      setCtxMenu(null);
                    }}
                    className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-black/8 dark:hover:bg-white/12"
                  >
                    <HugeiconsIcon icon={FolderOpenIcon} className="size-4 text-neutral-500 dark:text-neutral-300" />
                    <span>Open in New Tab</span>
                  </button>
                )}

                {!currentPath.startsWith("overfiles://") && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenInTerminal(ctxTarget.path);
                      setCtxMenu(null);
                    }}
                    className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-black/8 dark:hover:bg-white/12"
                  >
                    <HugeiconsIcon icon={ComputerTerminal01Icon} className="size-4 text-teal-600 dark:text-teal-400" />
                    <span>Open in Terminal</span>
                  </button>
                )}

                {isArchiveEntry(ctxTarget) && !isTrash && !currentPath.startsWith("overfiles://") && (
                  <button
                    type="button"
                    onClick={() => {
                      onExtractArchiveHere(ctxTarget);
                      setCtxMenu(null);
                    }}
                    className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-black/8 dark:hover:bg-white/12"
                  >
                    <HugeiconsIcon icon={Download01Icon} className="size-4 text-amber-500 dark:text-amber-400" />
                    <span>Extract Here</span>
                  </button>
                )}

                {ctxTarget.kind !== "directory" && openWithApps.length > 0 && (
                  <div className="my-0.5 border-y border-black/6 py-0.5 dark:border-white/8">
                    <div className="px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-neutral-500 uppercase dark:text-neutral-400">
                      Open With
                    </div>
                    {openWithApps.slice(0, 4).map((app) => (
                      <button
                        key={app.desktopId}
                        type="button"
                        onClick={() => {
                          api.openWithApp(ctxTarget.path, app.desktopId).catch(() => {});
                          setCtxMenu(null);
                        }}
                        className="flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-1 text-left text-xs hover:bg-black/8 dark:hover:bg-white/12"
                      >
                        <span className="truncate">{app.name}</span>
                        {app.isDefault && (
                          <span className="text-[10px] text-neutral-600 dark:text-neutral-300">Default</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}

                {!currentPath.startsWith("overfiles://") && (
                  <>
                    <div className="my-0.5 border-t border-black/6 dark:border-white/8" />
                    <button
                      type="button"
                      onClick={() => {
                        onNewFolder();
                        setCtxMenu(null);
                      }}
                      className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-black/8 dark:hover:bg-white/12"
                    >
                      <HugeiconsIcon icon={FolderAddIcon} className="size-4 text-yellow-500 dark:text-yellow-400" />
                      <span>New Folder</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onNewFile();
                        setCtxMenu(null);
                      }}
                      className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-black/8 dark:hover:bg-white/12"
                    >
                      <HugeiconsIcon icon={FileAddIcon} className="size-4" />
                      <span>New File</span>
                    </button>
                  </>
                )}

                {!isTrash && (
                  <>
                    <div className="my-0.5 border-t border-black/6 dark:border-white/8" />
                    <button
                      type="button"
                      onClick={() => {
                        onCut(selectedList);
                        setCtxMenu(null);
                      }}
                      className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-black/8 dark:hover:bg-white/12"
                    >
                      <HugeiconsIcon icon={Scissor01Icon} className="size-4" />
                      <span>Cut</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onCopy(selectedList);
                        setCtxMenu(null);
                      }}
                      className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-black/8 dark:hover:bg-white/12"
                    >
                      <HugeiconsIcon icon={Copy01Icon} className="size-4" />
                      <span>Copy</span>
                    </button>
                    {hasClipboard && !currentPath.startsWith("overfiles://") && (
                      <button
                        type="button"
                        onClick={() => {
                          onPaste();
                          setCtxMenu(null);
                        }}
                        className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-black/8 dark:hover:bg-white/12"
                      >
                        <HugeiconsIcon icon={Copy01Icon} className="size-4" />
                        <span>Paste into folder</span>
                      </button>
                    )}
                  </>
                )}

                {selectedList.length === 1 && !isTrash && (
                  <button
                    type="button"
                    onClick={() => {
                      onStartRename(ctxTarget.path);
                      setCtxMenu(null);
                    }}
                    className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-black/8 dark:hover:bg-white/12"
                  >
                    <HugeiconsIcon icon={Edit02Icon} className="size-4" />
                    <span>Rename</span>
                  </button>
                )}

                {ctxTarget.kind === "directory" && !isTrash && (
                  <button
                    type="button"
                    onClick={() => {
                      onTogglePin(ctxTarget.path);
                      setCtxMenu(null);
                    }}
                    className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-black/8 dark:hover:bg-white/12"
                  >
                    <HugeiconsIcon icon={PinIcon} className="size-4" />
                    <span>
                      {pinnedPaths.includes(ctxTarget.path)
                        ? "Unpin from Quick Access"
                        : "Pin to Quick Access"}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onCopyPath(selectedList);
                    setCtxMenu(null);
                  }}
                  className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-black/8 dark:hover:bg-white/12"
                >
                  <HugeiconsIcon icon={Copy01Icon} className="size-4" />
                  <span>Copy Path</span>
                </button>

                {selectedList.length === 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenProperties(ctxTarget);
                      setCtxMenu(null);
                    }}
                    className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-black/8 dark:hover:bg-white/12"
                  >
                    <HugeiconsIcon icon={Shield01Icon} className="size-4" />
                    <span>Properties</span>
                  </button>
                )}

                <div className="my-0.5 border-t border-black/6 dark:border-white/8" />

                {isTrash ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onRestore(selectedList);
                        setCtxMenu(null);
                      }}
                      className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-neutral-900 dark:text-white hover:bg-black/8 dark:hover:bg-white/12"
                    >
                      <HugeiconsIcon icon={RotateLeft01Icon} className="size-4" />
                      <span>Restore</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onPermanentDelete(selectedList);
                        setCtxMenu(null);
                      }}
                      className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-rose-500 hover:bg-black/8 dark:hover:bg-white/12"
                    >
                      <HugeiconsIcon icon={Delete02Icon} className="size-4" />
                      <span>Delete Permanently</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onTrash(selectedList);
                        setCtxMenu(null);
                      }}
                      className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-rose-500 hover:bg-black/8 dark:hover:bg-white/12"
                    >
                      <HugeiconsIcon icon={Delete02Icon} className="size-4" />
                      <span>Move to Trash</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onPermanentDelete(selectedList);
                        setCtxMenu(null);
                      }}
                      className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-rose-600 hover:bg-black/8 dark:text-rose-400 dark:hover:bg-white/12"
                    >
                      <HugeiconsIcon icon={Delete02Icon} className="size-4" />
                      <span>Delete Permanently</span>
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-0.5">
                {!currentPath.startsWith("overfiles://") && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onNewFolder();
                        setCtxMenu(null);
                      }}
                      className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left font-medium hover:bg-black/8 dark:hover:bg-white/12"
                    >
                      <HugeiconsIcon icon={FolderAddIcon} className="size-4 text-yellow-500 dark:text-yellow-400" />
                      <span>New Folder</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onNewFile();
                        setCtxMenu(null);
                      }}
                      className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left font-medium hover:bg-black/8 dark:hover:bg-white/12"
                    >
                      <HugeiconsIcon icon={FileAddIcon} className="size-4" />
                      <span>New File</span>
                    </button>
                    <div className="my-0.5 border-t border-black/6 dark:border-white/8" />
                  </>
                )}

                {hasClipboard && !currentPath.startsWith("overfiles://") && (
                  <button
                    type="button"
                    onClick={() => {
                      onPaste();
                      setCtxMenu(null);
                    }}
                    className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left font-medium hover:bg-black/8 dark:hover:bg-white/12"
                  >
                    <HugeiconsIcon icon={Copy01Icon} className="size-4" />
                    <span>Paste here</span>
                  </button>
                )}

                {!currentPath.startsWith("overfiles://") && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenInTerminal(currentPath);
                      setCtxMenu(null);
                    }}
                    className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-black/8 dark:hover:bg-white/12"
                  >
                    <HugeiconsIcon icon={ComputerTerminal01Icon} className="size-4 text-teal-600 dark:text-teal-400" />
                    <span>Open in Terminal</span>
                  </button>
                )}

                <div className="my-0.5 border-t border-black/6 dark:border-white/8" />

                <button
                  type="button"
                  onClick={() => {
                    onSelectAll();
                    setCtxMenu(null);
                  }}
                  className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-black/8 dark:hover:bg-white/12"
                >
                  <HugeiconsIcon icon={CheckmarkCircle02Icon} className="size-4" />
                  <span>Select All</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onRefresh();
                    setCtxMenu(null);
                  }}
                  className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-black/8 dark:hover:bg-white/12"
                >
                  <HugeiconsIcon icon={RefreshIcon} className="size-4" />
                  <span>Refresh</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onToggleHidden();
                    setCtxMenu(null);
                  }}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-black/8 dark:hover:bg-white/12"
                >
                  <span>{showHidden ? "Hide Hidden Files" : "Show Hidden Files"}</span>
                </button>

                <div className="my-0.5 border-t border-black/6 dark:border-white/8" />

                <button
                  type="button"
                  onClick={() => {
                    onCopyPath([currentPath]);
                    setCtxMenu(null);
                  }}
                  className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-black/8 dark:hover:bg-white/12"
                >
                  <HugeiconsIcon icon={Copy01Icon} className="size-4" />
                  <span>Copy Folder Path</span>
                </button>

                {!currentPath.startsWith("overfiles://") && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onTogglePin(currentPath);
                        setCtxMenu(null);
                      }}
                      className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-black/8 dark:hover:bg-white/12"
                    >
                      <HugeiconsIcon icon={PinIcon} className="size-4" />
                      <span>
                        {pinnedPaths.includes(currentPath)
                          ? "Unpin from Quick Access"
                          : "Pin to Quick Access"}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenFolderProperties();
                        setCtxMenu(null);
                      }}
                      className="flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-black/8 dark:hover:bg-white/12"
                    >
                      <HugeiconsIcon icon={Shield01Icon} className="size-4" />
                      <span>Folder Properties</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </GlassCard>
        </div>
      )}
    </div>
  );
});
