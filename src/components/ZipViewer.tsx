import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StaticIcon as HugeiconsIcon } from "@/components/StaticIcon";
import { FolderPickerDialog } from "@/components/FolderPickerDialog";
import { Checkbox } from "@/components/static-ui/controls/Checkbox";
import {
  Archive02Icon,
  ArrowUp01Icon,
  Cancel01Icon,
  CodeIcon,
  Download01Icon,
  File02Icon,
  Folder01Icon,
  FolderOpenIcon,
  Image02Icon,
  Share01Icon,
  TextIcon,
} from "@/lib/icons";
import { api, formatBytes, formatDate, getParentPath } from "@/lib/ipc";
import { toast } from "@/components/static-ui/glass-toast";
import type {
  FileEntry,
  MountInfo,
  XdgDirs,
  ZipEntryInfo,
  ZipEntryPreview,
  ZipListing,
} from "@/types/explorer";

interface ZipViewerProps {
  entry: FileEntry;
  xdg: XdgDirs | null;
  mounts: MountInfo[];
  onNavigateFolder: (folderPath: string, options?: { newTab?: boolean }) => void;
  onRefreshCurrentDir: () => void;
}

type ZipSortField = "name" | "size" | "compressed" | "modified";

function getArchiveEntryIcon(item: ZipEntryInfo) {
  if (item.isDir) return { icon: Folder01Icon, color: "text-yellow-500 dark:text-yellow-400" };
  const ext = item.name.includes(".")
    ? item.name.split(".").pop()?.toLowerCase() ?? ""
    : "";
  if (["png", "jpg", "jpeg", "webp", "gif", "bmp", "svg", "ico", "avif"].includes(ext)) {
    return { icon: Image02Icon, color: "text-emerald-500 dark:text-emerald-400" };
  }
  if (
    [
      "rs",
      "ts",
      "tsx",
      "js",
      "jsx",
      "py",
      "go",
      "c",
      "cpp",
      "json",
      "toml",
      "yaml",
      "yml",
      "html",
      "css",
    ].includes(ext)
  ) {
    return { icon: CodeIcon, color: "text-sky-500 dark:text-sky-400" };
  }
  if (["txt", "md", "log", "csv", "ini", "conf"].includes(ext)) {
    return { icon: TextIcon, color: "text-slate-600 dark:text-slate-300" };
  }
  if (["zip", "tar", "gz", "7z", "rar", "xz", "zst"].includes(ext)) {
    return { icon: Archive02Icon, color: "text-amber-500 dark:text-amber-400" };
  }
  return { icon: File02Icon, color: "text-neutral-500 dark:text-neutral-400" };
}

function getParentZipDir(path: string): string {
  const idx = path.lastIndexOf("/");
  return idx < 0 ? "" : path.slice(0, idx);
}

function archiveStem(name: string): string {
  return (
    name
      .replace(/\.(tar\.(gz|bz2|xz|zst)|tgz|tbz2|txz|tzst|zip|cbz|jar|7z|rar)$/i, "")
      .trim() || "extracted"
  );
}

export function ZipViewer({
  entry,
  xdg,
  mounts,
  onNavigateFolder,
  onRefreshCurrentDir,
}: ZipViewerProps) {
  const [listing, setListing] = useState<ZipListing | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [zipDir, setZipDir] = useState("");
  const [flatMode, setFlatMode] = useState(false);
  const [filter, setFilter] = useState("");
  const [sortField, setSortField] = useState<ZipSortField>("name");
  const [sortAsc, setSortAsc] = useState(true);

  const [selectedItem, setSelectedItem] = useState<ZipEntryInfo | null>(null);
  const [checkedPaths, setCheckedPaths] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<ZipEntryPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const [listScrollTop, setListScrollTop] = useState(0);
  const [listViewH, setListViewH] = useState(480);
  const scrollFrame = useRef(0);

  useEffect(() => () => cancelAnimationFrame(scrollFrame.current), []);

  useEffect(() => {
    const el = listScrollRef.current;
    if (!el) return;
    const upd = () => setListViewH(el.clientHeight);
    upd();
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (listScrollRef.current) listScrollRef.current.scrollTop = 0;
    setListScrollTop(0);
  }, [zipDir, flatMode, filter, entry.path]);

  const [pickerState, setPickerState] = useState<{
    open: boolean;
    targets: string[] | null;
    createSubfolder: boolean;
    openAfter: boolean;
  }>({
    open: false,
    targets: null,
    createSubfolder: true,
    openAfter: true,
  });

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setListing(null);
    setZipDir("");
    setSelectedItem(null);
    setCheckedPaths(new Set());
    setPreview(null);
    api
      .listZipContents(entry.path)
      .then((res) => {
        if (!cancelled) {
          setListing(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(String(err));
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [entry.path]);

  useEffect(() => {
    if (!selectedItem || selectedItem.isDir) {
      setPreview(null);
      setPreviewError(null);
      setPreviewLoading(false);
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError(null);
    api
      .previewZipEntry(entry.path, selectedItem.path)
      .then((res) => {
        if (!cancelled) {
          setPreview(res);
          setPreviewLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setPreview(null);
          setPreviewError(String(err));
          setPreviewLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [entry.path, selectedItem]);

  const goUpInZip = useCallback(() => {
    if (!zipDir) return;
    setZipDir(getParentZipDir(zipDir));
  }, [zipDir]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA");
      if (e.key === "Backspace" && !inInput && !flatMode && zipDir && !pickerState.open) {
        e.preventDefault();
        goUpInZip();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [flatMode, zipDir, goUpInZip, pickerState.open]);

  const visibleEntries = useMemo(() => {
    if (!listing) return [];
    const q = filter.trim().toLowerCase();
    const filtered = listing.entries.filter((item) => {
      if (q) {
        const inDir = flatMode || !zipDir || item.path.startsWith(`${zipDir}/`);
        return inDir && item.path.toLowerCase().includes(q);
      }
      if (flatMode) return !item.isDir;
      return getParentZipDir(item.path) === zipDir;
    });

    const mult = sortAsc ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      let cmp = 0;
      if (sortField === "name") cmp = a.name.localeCompare(b.name, undefined, { numeric: true });
      else if (sortField === "size") cmp = a.uncompressedSize - b.uncompressedSize;
      else if (sortField === "compressed") cmp = a.compressedSize - b.compressedSize;
      else if (sortField === "modified") cmp = (a.modifiedMs ?? 0) - (b.modifiedMs ?? 0);
      if (cmp === 0) cmp = a.name.localeCompare(b.name, undefined, { numeric: true });
      return cmp * mult;
    });
  }, [listing, filter, flatMode, zipDir, sortField, sortAsc]);

  const breadcrumbs = useMemo(() => {
    const parts = zipDir ? zipDir.split("/") : [];
    const segs: { label: string; path: string }[] = [{ label: entry.name, path: "" }];
    let acc = "";
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      segs.push({ label: part, path: acc });
    }
    return segs;
  }, [zipDir, entry.name]);

  const toggleSort = (field: ZipSortField) => {
    if (sortField === field) setSortAsc((v) => !v);
    else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  const toggleChecked = (path: string) => {
    setCheckedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const runExtraction = async (
    destDir: string,
    targets: string[] | null,
    openAfter: boolean,
  ) => {
    setExtracting(true);
    try {
      const files = await api.extractZip(entry.path, destDir, targets);
      onRefreshCurrentDir();
      toast.success(
        `Extracted ${files.length} item${files.length === 1 ? "" : "s"} to ${destDir}`,
        {
          action: {
            label: "Open in Tab",
            onAction: () => onNavigateFolder(destDir, { newTab: true }),
          },
        },
      );
      if (openAfter) {
        onNavigateFolder(destDir, { newTab: true });
      }
    } catch (e) {
      toast.error(`Extraction failed: ${String(e)}`);
    } finally {
      setExtracting(false);
    }
  };

  const handleQuickExtractAll = () => {
    const parent = getParentPath(entry.path);
    if (!parent) return;
    const dest = `${parent}/${archiveStem(entry.name)}`;
    runExtraction(dest, null, false);
  };

  const savingsPct =
    listing && listing.totalUncompressed > 0
      ? Math.max(
          0,
          Math.round(
            ((listing.totalUncompressed - listing.totalCompressed) /
              listing.totalUncompressed) *
              100,
          ),
        )
      : 0;

  const checkedList = Array.from(checkedPaths);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-white/60 text-neutral-900 dark:bg-[#161616] dark:text-neutral-100 select-none">
      {/* Header */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-black/8 bg-white/85 px-4 py-2.5 dark:border-white/10 dark:bg-[#1c1c1c]/95">
        <div className="flex min-w-0 items-center gap-2.5">
          <HugeiconsIcon
            icon={Archive02Icon}
            className="size-5 shrink-0 text-amber-500 dark:text-amber-400"
          />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{entry.name}</div>
            <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
              {listing
                ? `${listing.totalFiles.toLocaleString()} files, ${listing.totalDirs.toLocaleString()} folders · ${formatBytes(listing.totalUncompressed)} uncompressed (${savingsPct}% saved)`
                : formatBytes(entry.size)}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {checkedList.length > 0 && (
            <button
              type="button"
              disabled={extracting || !listing}
              onClick={() =>
                setPickerState({
                  open: true,
                  targets: checkedList,
                  createSubfolder: false,
                  openAfter: true,
                })
              }
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-amber-500 px-3 text-xs font-semibold text-white hover:bg-amber-600 disabled:opacity-50"
            >
              <HugeiconsIcon icon={Download01Icon} className="size-3.5" />
              <span>Extract Selected ({checkedList.length})…</span>
            </button>
          )}

          <button
            type="button"
            disabled={extracting || !listing}
            onClick={handleQuickExtractAll}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-black/6 px-3 text-xs font-medium hover:bg-black/10 disabled:opacity-50 dark:bg-white/10 dark:hover:bg-white/16"
          >
            <HugeiconsIcon icon={Download01Icon} className="size-3.5" />
            <span>{extracting ? "Extracting…" : "Extract Here"}</span>
          </button>

          <button
            type="button"
            disabled={extracting || !listing}
            onClick={() =>
              setPickerState({
                open: true,
                targets: null,
                createSubfolder: true,
                openAfter: true,
              })
            }
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-neutral-900 px-3 text-xs font-semibold text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-950 dark:hover:bg-neutral-200"
          >
            <HugeiconsIcon icon={FolderOpenIcon} className="size-3.5" />
            <span>Extract To…</span>
          </button>

          <button
            type="button"
            onClick={() => api.openPath(entry.path).catch(() => {})}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-black/6 px-2.5 text-xs font-medium hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/16"
          >
            <HugeiconsIcon icon={Share01Icon} className="size-3.5" />
            <span className="hidden sm:inline">Open Externally</span>
          </button>
        </div>
      </header>

      {/* Sub-toolbar: Breadcrumbs, View Mode, Search */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-black/8 bg-black/2 px-4 py-2 dark:border-white/8 dark:bg-white/3">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
          <button
            type="button"
            disabled={flatMode || !zipDir}
            onClick={goUpInZip}
            title="Up one folder"
            className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-black/8 disabled:cursor-default disabled:opacity-35 dark:hover:bg-white/10"
          >
            <HugeiconsIcon icon={ArrowUp01Icon} className="size-3.5" />
          </button>
          {!flatMode ? (
            <div className="flex items-center gap-1 text-xs">
              {breadcrumbs.map((seg, i) => (
                <div key={seg.path} className="flex items-center gap-1">
                  {i > 0 && (
                    <span className="text-neutral-400 dark:text-neutral-500">/</span>
                  )}
                  <button
                    type="button"
                    onClick={() => setZipDir(seg.path)}
                    className={`cursor-pointer rounded-md px-1.5 py-0.5 hover:bg-black/8 dark:hover:bg-white/10 ${
                      i === breadcrumbs.length - 1
                        ? "font-semibold text-neutral-900 dark:text-white"
                        : "text-neutral-600 dark:text-neutral-300"
                    }`}
                  >
                    {seg.label}
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <span className="px-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-300">
              Showing all files ({visibleEntries.length})
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {checkedList.length > 0 && (
            <button
              type="button"
              onClick={() => setCheckedPaths(new Set())}
              className="cursor-pointer rounded-md px-2 py-1 text-[11px] text-neutral-500 hover:bg-black/6 dark:hover:bg-white/10"
            >
              Clear selection
            </button>
          )}
          <div className="flex rounded-lg bg-black/6 p-0.5 text-[11px] font-medium dark:bg-white/8">
            <button
              type="button"
              onClick={() => setFlatMode(false)}
              className={`cursor-pointer rounded-md px-2 py-1 ${
                !flatMode
                  ? "bg-white text-neutral-900 shadow-xs dark:bg-neutral-700 dark:text-white"
                  : "text-neutral-600 dark:text-neutral-300"
              }`}
            >
              Folders
            </button>
            <button
              type="button"
              onClick={() => setFlatMode(true)}
              className={`cursor-pointer rounded-md px-2 py-1 ${
                flatMode
                  ? "bg-white text-neutral-900 shadow-xs dark:bg-neutral-700 dark:text-white"
                  : "text-neutral-600 dark:text-neutral-300"
              }`}
            >
              All Files
            </button>
          </div>

          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter archive…"
            className="h-7 w-44 rounded-lg border border-black/10 bg-white px-2.5 text-xs outline-none focus:border-neutral-500 dark:border-white/12 dark:bg-neutral-900 dark:focus:border-neutral-400"
          />
        </div>
      </div>

      {/* Body */}
      <div className="flex min-h-0 flex-1">
        {/* Entries Table */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-8 shrink-0 items-center border-b border-black/8 px-3 text-[11px] font-semibold text-neutral-500 dark:border-white/8 dark:text-neutral-400">
            <div className="mr-2 flex w-5 shrink-0 items-center justify-center">
              <Checkbox
                size="sm"
                checked={
                  visibleEntries.length > 0 &&
                  visibleEntries.every((e) => checkedPaths.has(e.path))
                }
                onChange={(checked) => {
                  if (checked) {
                    setCheckedPaths(new Set(visibleEntries.map((e) => e.path)));
                  } else {
                    setCheckedPaths(new Set());
                  }
                }}
                aria-label="Select all visible archive entries"
              />
            </div>
            <button
              type="button"
              onClick={() => toggleSort("name")}
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-1 text-left hover:text-neutral-900 dark:hover:text-white"
            >
              <span>Name</span>
              {sortField === "name" && <span>{sortAsc ? "↑" : "↓"}</span>}
            </button>
            <button
              type="button"
              onClick={() => toggleSort("size")}
              className="w-22 shrink-0 cursor-pointer text-right hover:text-neutral-900 dark:hover:text-white"
            >
              Size {sortField === "size" ? (sortAsc ? "↑" : "↓") : ""}
            </button>
            <button
              type="button"
              onClick={() => toggleSort("compressed")}
              className="hidden w-24 shrink-0 cursor-pointer text-right sm:block hover:text-neutral-900 dark:hover:text-white"
            >
              Packed {sortField === "compressed" ? (sortAsc ? "↑" : "↓") : ""}
            </button>
            <button
              type="button"
              onClick={() => toggleSort("modified")}
              className="hidden w-36 shrink-0 cursor-pointer text-right md:block hover:text-neutral-900 dark:hover:text-white"
            >
              Modified {sortField === "modified" ? (sortAsc ? "↑" : "↓") : ""}
            </button>
            <span className="w-20 shrink-0" />
          </div>

          <div
            ref={listScrollRef}
            onScroll={() => {
              if (scrollFrame.current) return;
              scrollFrame.current = requestAnimationFrame(() => {
                scrollFrame.current = 0;
                const next = listScrollRef.current?.scrollTop ?? 0;
                setListScrollTop((prev) =>
                  Math.floor(prev / 32) === Math.floor(next / 32) ? prev : next,
                );
              });
            }}
            className="rf-scroll min-h-0 flex-1 overflow-y-auto p-1.5"
          >
            {loading ? (
              <div className="flex h-48 items-center justify-center text-xs text-neutral-500">
                Reading archive…
              </div>
            ) : error ? (
              <div className="flex h-48 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-rose-500">
                <div>{error}</div>
              </div>
            ) : visibleEntries.length === 0 ? (
              <div className="flex h-48 items-center justify-center text-xs text-neutral-500">
                {filter ? "No matching entries in archive." : "This folder is empty."}
              </div>
            ) : (() => {
              const rowH = 32;
              const startIdx = Math.max(0, Math.floor(listScrollTop / rowH) - 4);
              const endIdx = Math.min(
                visibleEntries.length,
                Math.ceil((listScrollTop + listViewH) / rowH) + 6,
              );
              const topPad = startIdx * rowH;
              const bottomPad = Math.max(0, (visibleEntries.length - endIdx) * rowH);
              const slice = visibleEntries.slice(startIdx, endIdx);
              return (
                <>
                  {topPad > 0 && <div style={{ height: topPad }} />}
                  {slice.map((item) => {
                    const { icon, color } = getArchiveEntryIcon(item);
                    const isSelected = selectedItem?.path === item.path;
                    const isChecked = checkedPaths.has(item.path);
                    return (
                      <div
                        key={item.path}
                        onClick={() => setSelectedItem(item)}
                        onDoubleClick={() => {
                          if (item.isDir) {
                            setFlatMode(false);
                            setFilter("");
                            setZipDir(item.path);
                            setSelectedItem(null);
                          }
                        }}
                        className={`group flex h-8 cursor-pointer items-center rounded-lg px-2 text-xs ${
                          isSelected
                            ? "bg-black/10 ring-1 ring-black/20 dark:bg-white/14 dark:ring-white/30"
                            : "hover:bg-black/5 dark:hover:bg-white/7"
                        }`}
                      >
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="mr-2 flex w-5 shrink-0 items-center justify-center"
                        >
                          <Checkbox
                            size="sm"
                            checked={isChecked}
                            onChange={() => toggleChecked(item.path)}
                            aria-label={`Select ${item.name}`}
                          />
                        </div>
                        <div className="flex min-w-0 flex-1 items-center gap-2 pr-2">
                          <HugeiconsIcon
                            icon={icon}
                            className={`size-4 shrink-0 ${color}`}
                          />
                          <span className="truncate font-medium">
                            {flatMode || filter ? item.path : item.name}
                          </span>
                          {item.isEncrypted && (
                            <span className="rounded bg-amber-500/15 px-1 py-0.2 text-[10px] text-amber-600 dark:text-amber-400">
                              Encrypted
                            </span>
                          )}
                        </div>
                        <div className="w-22 shrink-0 text-right tabular-nums text-neutral-500 dark:text-neutral-400">
                          {item.isDir ? "—" : formatBytes(item.uncompressedSize)}
                        </div>
                        <div className="hidden w-24 shrink-0 text-right tabular-nums text-neutral-500 sm:block dark:text-neutral-400">
                          {item.isDir ? "—" : formatBytes(item.compressedSize)}
                        </div>
                        <div className="hidden w-36 shrink-0 text-right text-[11px] text-neutral-500 md:block dark:text-neutral-400">
                          {formatDate(item.modifiedMs)}
                        </div>
                        <div className="flex w-20 shrink-0 justify-end">
                          <button
                            type="button"
                            disabled={extracting}
                            title={`Extract ${item.name} to folder…`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setPickerState({
                                open: true,
                                targets: [item.path],
                                createSubfolder: false,
                                openAfter: false,
                              });
                            }}
                            className="cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-medium text-neutral-600 opacity-0 group-hover:opacity-100 hover:bg-black/10 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-white/12 dark:hover:text-white"
                          >
                            Extract…
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {bottomPad > 0 && <div style={{ height: bottomPad }} />}
                </>
              );
            })()}
          </div>
        </div>

        {/* Entry Preview Side Panel */}
        {selectedItem && (
          <aside className="flex w-76 shrink-0 flex-col border-l border-black/8 bg-black/2 p-3 dark:border-white/8 dark:bg-white/3">
            <div className="mb-2 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold">
                  {selectedItem.name}
                </div>
                <div className="truncate font-mono text-[10px] text-neutral-500 dark:text-neutral-400">
                  {selectedItem.path}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                aria-label="Close entry preview"
                className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-black/8 dark:hover:bg-white/10"
              >
                <HugeiconsIcon icon={Cancel01Icon} className="size-3.5" />
              </button>
            </div>

            <div className="mb-3 space-y-1 rounded-xl bg-black/4 p-2.5 text-[11px] dark:bg-white/5">
              <div className="flex justify-between">
                <span className="text-neutral-500">Type</span>
                <span className="font-medium">
                  {selectedItem.isDir ? "Folder" : selectedItem.compressionMethod}
                </span>
              </div>
              {!selectedItem.isDir && (
                <>
                  <div className="flex justify-between">
                    <span className="text-neutral-500">Uncompressed</span>
                    <span className="font-medium tabular-nums">
                      {formatBytes(selectedItem.uncompressedSize)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-500">Compressed</span>
                    <span className="font-medium tabular-nums">
                      {formatBytes(selectedItem.compressedSize)}
                    </span>
                  </div>
                  {selectedItem.crc32 > 0 && (
                    <div className="flex justify-between">
                      <span className="text-neutral-500">CRC-32</span>
                      <span className="font-mono">
                        {selectedItem.crc32.toString(16).toUpperCase().padStart(8, "0")}
                      </span>
                    </div>
                  )}
                </>
              )}
            </div>

            {!selectedItem.isDir && (
              <div className="rf-scroll min-h-0 flex-1 overflow-y-auto rounded-xl border border-black/8 bg-white/80 p-2.5 dark:border-white/8 dark:bg-black/35">
                {previewLoading ? (
                  <div className="flex h-24 items-center justify-center text-xs text-neutral-500">
                    Loading preview…
                  </div>
                ) : previewError ? (
                  <div className="text-xs text-rose-500">{previewError}</div>
                ) : preview?.dataUrl ? (
                  <img
                    src={preview.dataUrl}
                    alt={selectedItem.name}
                    className="max-h-64 w-full rounded-lg object-contain"
                  />
                ) : preview?.text !== null && preview?.text !== undefined ? (
                  <pre className="font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-neutral-800 dark:text-neutral-200">
                    {preview.text}
                    {preview.truncated ? "\n\n… (preview truncated at 256 KB)" : ""}
                  </pre>
                ) : (
                  <div className="flex h-24 items-center justify-center text-center text-xs text-neutral-500">
                    Binary file ({preview?.mimeType ?? "application/octet-stream"}).
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              disabled={extracting}
              onClick={() =>
                setPickerState({
                  open: true,
                  targets: [selectedItem.path],
                  createSubfolder: false,
                  openAfter: true,
                })
              }
              className="mt-3 inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-neutral-900 text-xs font-semibold text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-950 dark:hover:bg-neutral-200"
            >
              <HugeiconsIcon icon={Download01Icon} className="size-3.5" />
              <span>Extract {selectedItem.isDir ? "Folder" : "File"} To…</span>
            </button>
          </aside>
        )}
      </div>

      {/* Destination Folder Picker */}
      <FolderPickerDialog
        open={pickerState.open}
        initialPath={getParentPath(entry.path) ?? xdg?.home ?? "/"}
        title={
          pickerState.targets
            ? `Extract ${pickerState.targets.length} item${pickerState.targets.length === 1 ? "" : "s"} to…`
            : `Extract "${entry.name}" to…`
        }
        confirmLabel="Extract Here"
        xdg={xdg}
        mounts={mounts}
        onClose={() => setPickerState((p) => ({ ...p, open: false }))}
        onSelect={(selectedDir) => {
          const finalDest =
            pickerState.createSubfolder && !pickerState.targets
              ? `${selectedDir.replace(/\/+$/, "")}/${archiveStem(entry.name)}`
              : selectedDir;
          const targets = pickerState.targets;
          const openAfter = pickerState.openAfter;
          setPickerState((p) => ({ ...p, open: false }));
          runExtraction(finalDest, targets, openAfter);
        }}
      />
    </div>
  );
}
