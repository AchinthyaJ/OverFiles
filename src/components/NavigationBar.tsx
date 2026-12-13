import { StaticIcon as HugeiconsIcon } from "@/components/StaticIcon";
import { ArrowLeft01Icon } from "@/lib/icons";
import { ArrowRight01Icon } from "@/lib/icons";
import { ArrowUp01Icon } from "@/lib/icons";
import { Delete02Icon } from "@/lib/icons";
import { Folder01Icon } from "@/lib/icons";
import { Home01Icon } from "@/lib/icons";
import { RefreshIcon } from "@/lib/icons";
import { Time02Icon } from "@/lib/icons";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { GlassButtonGroup } from "@/components/static-ui/glass-button-group";
import { GlassButtonGroupItem } from "@/components/static-ui/glass-button-group";
import { GlassInput } from "@/components/static-ui/glass-input";
import {
  GlassSearch,
  type GlassSearchItem,
  type GlassSearchLayer,
} from "@/components/static-ui/glass-search";
import { api, getDisplayNameForPath, isVirtualPath } from "@/lib/ipc";
import {
  VIRTUAL_HOME,
  VIRTUAL_RECENT,
  VIRTUAL_TRASH,
  type FileEntry,
} from "@/types/explorer";

interface NavigationBarProps {
  currentPath: string;
  canGoBack: boolean;
  canGoForward: boolean;
  canGoUp: boolean;
  entries: FileEntry[];
  showHidden: boolean;
  editingPathSignal: number;
  onBack: () => void;
  onForward: () => void;
  onUp: () => void;
  onRefresh: () => void;
  onNavigate: (path: string) => void;
  onOpenSearchHit: (entry: FileEntry) => void;
  onDropOnPath?: (targetPath: string, sourcePaths: string[], copy: boolean) => void;
}

interface BreadcrumbSegment {
  label: string;
  path: string;
}

function buildBreadcrumbs(path: string): BreadcrumbSegment[] {
  if (path === VIRTUAL_HOME) return [{ label: "Home", path: VIRTUAL_HOME }];
  if (path === VIRTUAL_RECENT) return [{ label: "Recent", path: VIRTUAL_RECENT }];
  if (path === VIRTUAL_TRASH) return [{ label: "Trash", path: VIRTUAL_TRASH }];

  const segments: BreadcrumbSegment[] = [{ label: "/", path: "/" }];
  const parts = path.split("/").filter(Boolean);
  let acc = "";
  for (const part of parts) {
    acc += `/${part}`;
    segments.push({ label: part, path: acc });
  }
  return segments;
}

function SegmentMenu({
  segment,
  showHidden,
  onNavigate,
}: {
  segment: BreadcrumbSegment;
  showHidden: boolean;
  onNavigate: (path: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [subfolders, setSubfolders] = useState<FileEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);

  const toggleOpen = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    setPos({ x: rect.left, y: rect.bottom + 6 });
    const next = !open;
    setOpen(next);
    if (next && !loaded && !isVirtualPath(segment.path)) {
      const collected: FileEntry[] = [];
      api
        .listDirectory(`crumb-${segment.path}`, segment.path, Date.now(), showHidden, (chunk) => {
          for (const item of chunk.entries) {
            if (item.kind === "directory") collected.push(item);
          }
          if (chunk.done) {
            collected.sort((a, b) => a.name.localeCompare(b.name));
            setSubfolders(collected.slice(0, 60));
            setLoaded(true);
          }
        })
        .catch(() => {});
    }
  };

  if (isVirtualPath(segment.path)) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        aria-label={`Browse subfolders of ${segment.label}`}
        onClick={toggleOpen}
        className="inline-flex h-7 w-5 shrink-0 cursor-pointer items-center justify-center rounded-md text-neutral-500 transition hover:bg-black/8 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-white/12 dark:hover:text-white"
      >
        <HugeiconsIcon icon={ArrowRight01Icon} className="size-3.5" />
      </button>
      {open && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{ position: "fixed", left: pos.x, top: pos.y, zIndex: 70 }}
          className="rf-scroll max-h-72 w-56 overflow-y-auto rounded-2xl border border-black/10 bg-white/95 p-1.5 shadow-xl dark:border-white/12 dark:bg-neutral-900/95"
        >
          {subfolders.length === 0 ? (
            <div className="px-3 py-2 text-xs text-neutral-500 dark:text-neutral-400">
              {loaded ? "No subfolders" : "Loading..."}
            </div>
          ) : (
            subfolders.map((folder) => (
              <button
                key={folder.path}
                type="button"
                onClick={() => {
                  setOpen(false);
                  onNavigate(folder.path);
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-sm font-medium text-neutral-800 hover:bg-black/6 dark:text-neutral-100 dark:hover:bg-white/10"
              >
                <HugeiconsIcon icon={Folder01Icon} className="size-[18px] shrink-0 text-yellow-500 dark:text-yellow-400" />
                <span className="truncate">{folder.name}</span>
              </button>
            ))
          )}
        </div>
      )}
    </>
  );
}

export const NavigationBar = memo(function NavigationBar({
  currentPath,
  canGoBack,
  canGoForward,
  canGoUp,
  entries,
  showHidden,
  editingPathSignal,
  onBack,
  onForward,
  onUp,
  onRefresh,
  onNavigate,
  onOpenSearchHit,
  onDropOnPath,
}: NavigationBarProps) {
  const [editingPath, setEditingPath] = useState(false);
  const [pathDraft, setPathDraft] = useState(currentPath);
  const [pathError, setPathError] = useState(false);
  const [dragOverCrumb, setDragOverCrumb] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const searchResultsMap = useRef<Map<string, FileEntry>>(new Map());

  useEffect(() => {
    setPathDraft(currentPath);
    setEditingPath(false);
    setPathError(false);
  }, [currentPath]);

  useEffect(() => {
    if (editingPathSignal > 0) {
      setPathDraft(currentPath);
      setEditingPath(true);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [editingPathSignal, currentPath]);

  const segments = useMemo(() => buildBreadcrumbs(currentPath), [currentPath]);

  const submitPath = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pathDraft.trim();
    if (!trimmed) return;
    const ok = await api.pathExists(trimmed).catch(() => false);
    if (ok) {
      setEditingPath(false);
      setPathError(false);
      onNavigate(trimmed);
    } else {
      setPathError(true);
    }
  };

  // Search layers for GlassSearch (36px row height)
  const searchLayers: GlassSearchLayer[] = useMemo(() => {
    const localItems: GlassSearchItem[] = entries.slice(0, 300).map((entry) => {
      searchResultsMap.current.set(entry.path, entry);
      return {
        value: entry.path,
        label: entry.name,
        description: entry.kind === "directory" ? "Folder" : entry.mimeType,
        keywords: entry.extension ? [entry.extension] : undefined,
      };
    });

    const layers: GlassSearchLayer[] = [
      {
        value: "folder",
        label: "This folder",
        icon: <HugeiconsIcon icon={Folder01Icon} className="size-[18px]" />,
        items: localItems,
      },
    ];

    if (!isVirtualPath(currentPath)) {
      layers.push({
        value: "subfolders",
        label: `In ${getDisplayNameForPath(currentPath)}`,
        icon: <HugeiconsIcon icon={Time02Icon} className="size-[18px]" />,
        search: (query, signal) =>
          new Promise<GlassSearchItem[]>((resolve) => {
            if (!query.trim()) {
              resolve([]);
              return;
            }
            const searchId = Date.now() + Math.floor(Math.random() * 1000);
            const found: GlassSearchItem[] = [];
            let settled = false;
            const finish = () => {
              if (!settled) {
                settled = true;
                resolve(found);
              }
            };
            signal.addEventListener("abort", finish, { once: true });

            api
              .searchDirectory(currentPath, query, searchId, showHidden, (hit) => {
                if (signal.aborted) return;
                for (const entry of hit.entries) {
                  searchResultsMap.current.set(entry.path, entry);
                  found.push({
                    value: entry.path,
                    label: entry.name,
                    description: entry.path,
                  });
                }
                if (hit.done) finish();
              })
              .catch(finish);
          }),
      });
    }

    return layers;
  }, [entries, currentPath, showHidden]);

  const leadingIcon =
    currentPath === VIRTUAL_HOME
      ? Home01Icon
      : currentPath === VIRTUAL_RECENT
        ? Time02Icon
        : currentPath === VIRTUAL_TRASH
          ? Delete02Icon
          : Folder01Icon;

  return (
    <div className="flex h-11 shrink-0 items-center gap-2 px-3">
      {/* Navigation controls: 36px (lg) to match GlassSearch row height */}
      <GlassButtonGroup
        size="lg"
        aria-label="Navigation"
        className="shrink-0 bg-white/75 dark:bg-white/10"
      >
        <GlassButtonGroupItem
          aria-label="Back"
          disabled={!canGoBack}
          onClick={onBack}
        >
          <HugeiconsIcon icon={ArrowLeft01Icon} />
        </GlassButtonGroupItem>
        <GlassButtonGroupItem
          aria-label="Forward"
          disabled={!canGoForward}
          onClick={onForward}
        >
          <HugeiconsIcon icon={ArrowRight01Icon} />
        </GlassButtonGroupItem>
        <GlassButtonGroupItem
          aria-label="Up to parent folder"
          disabled={!canGoUp}
          onClick={onUp}
        >
          <HugeiconsIcon icon={ArrowUp01Icon} />
        </GlassButtonGroupItem>
        <GlassButtonGroupItem aria-label="Refresh" onClick={onRefresh}>
          <HugeiconsIcon icon={RefreshIcon} />
        </GlassButtonGroupItem>
      </GlassButtonGroup>

      {/* Interactive Breadcrumb Address Bar / Direct Path Input (36px) */}
      <div className="min-w-0 flex-1">
        {editingPath ? (
          <form onSubmit={submitPath} className="w-full">
            <GlassInput
              ref={inputRef}
              size="lg"
              material="tinted"
              value={pathDraft}
              onValueChange={(v) => {
                setPathDraft(v);
                if (pathError) setPathError(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setEditingPath(false);
                  setPathDraft(currentPath);
                }
              }}
              onBlur={() => {
                setEditingPath(false);
                setPathDraft(currentPath);
              }}
              start={<HugeiconsIcon icon={leadingIcon} className="text-yellow-500 dark:text-yellow-400" />}
              className={`w-full bg-white/85 dark:bg-white/12 ${pathError ? "ring-2 ring-rose-500" : ""}`}
              aria-label="Address bar path"
              placeholder="Enter folder path..."
            />
          </form>
        ) : (
          <div
            role="button"
            tabIndex={0}
            aria-label="Address bar, click to type a path"
            onClick={(e) => {
              if ((e.target as HTMLElement).closest("[data-crumb]")) return;
              setPathDraft(currentPath);
              setEditingPath(true);
              requestAnimationFrame(() => {
                inputRef.current?.focus();
                inputRef.current?.select();
              });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                setEditingPath(true);
              }
            }}
            className="flex h-9 w-full cursor-text items-center gap-1 overflow-x-auto rounded-[10px] border border-black/8 bg-white/80 px-3 shadow-xs transition hover:bg-white/92 dark:border-white/10 dark:bg-white/10 dark:hover:bg-white/14 [scrollbar-width:none]"
          >
            <HugeiconsIcon
              icon={leadingIcon}
              className="mr-1 size-[18px] shrink-0 text-yellow-500 dark:text-yellow-400"
            />
            {segments.map((seg, i) => {
              const isLast = i === segments.length - 1;
              return (
                <div
                  key={seg.path}
                  data-crumb
                  onDragOver={(e) => {
                    if (!isVirtualPath(seg.path)) {
                      e.preventDefault();
                      setDragOverCrumb(seg.path);
                    }
                  }}
                  onDragLeave={() => setDragOverCrumb(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverCrumb(null);
                    const raw = e.dataTransfer.getData("application/x-overfiles-paths");
                    if (raw && onDropOnPath && !isVirtualPath(seg.path)) {
                      try {
                        const paths = JSON.parse(raw) as string[];
                        onDropOnPath(seg.path, paths, e.ctrlKey);
                      } catch {
                        // ignore invalid drag payload
                      }
                    }
                  }}
                  className={`flex shrink-0 items-center rounded-[10px] px-1 py-0.5 transition ${
                    dragOverCrumb === seg.path ? "bg-black/12 ring-1 ring-black/40 dark:bg-white/20 dark:ring-white/50" : ""
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onNavigate(seg.path)}
                    className={`cursor-pointer rounded-[10px] px-2 py-1 text-sm transition ${
                      isLast
                        ? "font-semibold text-neutral-900 dark:text-white"
                        : "font-medium text-neutral-600 hover:bg-black/6 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-white/10 dark:hover:text-white"
                    }`}
                  >
                    {seg.label}
                  </button>
                  {!isLast && (
                    <SegmentMenu
                      segment={seg}
                      showHidden={showHidden}
                      onNavigate={onNavigate}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Liquid Glass Search Field (always 36px tall) */}
      <GlassSearch
        label="Search files"
        material="tinted"
        placeholder={`Search ${getDisplayNameForPath(currentPath)}`}
        layers={searchLayers}
        tempo="quick"
        className="w-64 shrink-0 bg-white/80 dark:bg-white/10 lg:w-72"
        onAction={(item) => {
          const hit = searchResultsMap.current.get(item.value);
          if (hit) {
            onOpenSearchHit(hit);
          }
        }}
      />
    </div>
  );
});
