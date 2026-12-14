import { StaticIcon as HugeiconsIcon } from "@/components/StaticIcon";
import { ArrowDown01Icon } from "@/lib/icons";
import { ArrowRight01Icon } from "@/lib/icons";
import { ComputerIcon } from "@/lib/icons";
import { Delete02Icon } from "@/lib/icons";
import { ComputerDesk01Icon } from "@/lib/icons";
import { DocumentAttachmentIcon } from "@/lib/icons";
import { Download01Icon } from "@/lib/icons";
import { Folder01Icon } from "@/lib/icons";
import { Globe02Icon } from "@/lib/icons";
import { HardDriveIcon } from "@/lib/icons";
import { Home01Icon } from "@/lib/icons";
import { Image02Icon } from "@/lib/icons";
import { MusicNote01Icon } from "@/lib/icons";
import { PinIcon } from "@/lib/icons";
import { Time02Icon } from "@/lib/icons";
import { UsbConnected01Icon } from "@/lib/icons";
import { Video01Icon } from "@/lib/icons";
import { memo, useState } from "react";
import { formatBytes, getDisplayNameForPath } from "@/lib/ipc";
import {
  VIRTUAL_HOME,
  VIRTUAL_RECENT,
  VIRTUAL_TRASH,
  type MountInfo,
  type XdgDirs,
} from "@/types/explorer";
import type { Density } from "@/types/settings";

interface SidebarProps {
  width: number;
  onWidthChange: (w: number) => void;
  currentPath: string;
  xdg: XdgDirs | null;
  mounts: MountInfo[];
  pinnedPaths: string[];
  onNavigate: (path: string) => void;
  onUnpin: (path: string) => void;
  onDropOnPath: (targetPath: string, sourcePaths: string[], copy: boolean) => void;
  density?: Density;
}

const DENSITY_PADDING: Record<Density, string> = {
  compact: "py-1",
  comfortable: "py-1.5",
  spacious: "py-2",
};

export const Sidebar = memo(function Sidebar({
  width,
  onWidthChange,
  currentPath,
  xdg,
  mounts,
  pinnedPaths,
  onNavigate,
  onUnpin,
  onDropOnPath,
  density = "comfortable",
}: SidebarProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [dragOverPath, setDragOverPath] = useState<string | null>(null);

  const toggleSection = (key: string) =>
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = width;
    const onMove = (ev: PointerEvent) => {
      const next = Math.min(380, Math.max(180, startWidth + (ev.clientX - startX)));
      onWidthChange(next);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const navItemClass = (path: string) => {
    const active = currentPath === path;
    const dropTarget = dragOverPath === path;
    return `group flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 ${DENSITY_PADDING[density]} text-left text-[13px] transition outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 dark:focus-visible:ring-neutral-400 ${
      dropTarget
        ? "bg-black/12 text-neutral-950 ring-1 ring-black/40 dark:bg-white/20 dark:ring-white/50 dark:text-white"
        : active
          ? "font-semibold"
          : "font-medium text-neutral-700 hover:bg-black/5 dark:text-neutral-200 dark:hover:bg-white/7"
    }`;
  };

  const navItemStyle = (path: string): { backgroundColor: string; color: string } | undefined =>
    currentPath === path && dragOverPath !== path
      ? {
          backgroundColor: "color-mix(in srgb, var(--rf-accent) 16%, transparent)",
          color: "var(--rf-accent)",
        }
      : undefined;

  const makeDropHandlers = (targetPath: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (targetPath.startsWith("overfiles://") && targetPath !== VIRTUAL_TRASH) return;
      e.preventDefault();
      setDragOverPath(targetPath);
    },
    onDragLeave: () => setDragOverPath((p) => (p === targetPath ? null : p)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDragOverPath(null);
      const raw = e.dataTransfer.getData("application/x-overfiles-paths");
      if (!raw) return;
      try {
        const paths = JSON.parse(raw) as string[];
        onDropOnPath(targetPath, paths, e.ctrlKey);
      } catch {
        // ignore
      }
    },
  });

  const userFolders = xdg
    ? [
        { label: "Home Folder", path: xdg.home, icon: Folder01Icon },
        xdg.desktop && { label: "Desktop", path: xdg.desktop, icon: ComputerDesk01Icon },
        xdg.documents && { label: "Documents", path: xdg.documents, icon: DocumentAttachmentIcon },
        xdg.downloads && { label: "Downloads", path: xdg.downloads, icon: Download01Icon },
        xdg.pictures && { label: "Pictures", path: xdg.pictures, icon: Image02Icon },
        xdg.music && { label: "Music", path: xdg.music, icon: MusicNote01Icon },
        xdg.videos && { label: "Videos", path: xdg.videos, icon: Video01Icon },
      ].filter((x): x is { label: string; path: string; icon: typeof Folder01Icon } => Boolean(x))
    : [];

  const localMounts = mounts.filter((m) => !m.isNetwork);
  const networkMounts = mounts.filter((m) => m.isNetwork);

  const SectionHeader = ({ id, title }: { id: string; title: string }) => {
    const isCollapsed = !!collapsed[id];
    return (
      <button
        type="button"
        onClick={() => toggleSection(id)}
        className="mt-3 mb-1 flex w-full cursor-pointer items-center gap-1.5 px-2 text-[11px] font-semibold tracking-wide text-neutral-500 uppercase hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
      >
        <HugeiconsIcon
          icon={isCollapsed ? ArrowRight01Icon : ArrowDown01Icon}
          className="size-3 shrink-0"
        />
        <span>{title}</span>
      </button>
    );
  };

  return (
    <aside
      style={{ width }}
      className="relative flex min-h-0 shrink-0 flex-col rounded-2xl border border-black/8 bg-white/78 p-2.5 dark:border-white/10 dark:bg-[#181818]/84"
    >
      <div className="rf-scroll min-h-0 flex-1 overflow-y-auto pr-0.5">
        {/* Top Quick Destinations */}
        <div className="space-y-0.5">
          <button
            type="button"
            onClick={() => onNavigate(VIRTUAL_HOME)}
            className={navItemClass(VIRTUAL_HOME)}
            style={navItemStyle(VIRTUAL_HOME)}
          >
            <HugeiconsIcon icon={Home01Icon} className="size-4 shrink-0 text-yellow-500 dark:text-yellow-400" />
            <span className="truncate">Home</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate(VIRTUAL_RECENT)}
            className={navItemClass(VIRTUAL_RECENT)}
            style={navItemStyle(VIRTUAL_RECENT)}
          >
            <HugeiconsIcon icon={Time02Icon} className="size-4 shrink-0 text-amber-500" />
            <span className="truncate">Recent</span>
          </button>
        </div>

        {/* Pinned Quick Access */}
        {pinnedPaths.length > 0 && (
          <>
            <SectionHeader id="pinned" title="Quick Access" />
            {!collapsed.pinned && (
              <div className="space-y-0.5">
                {pinnedPaths.map((p) => (
                  <div key={p} className="group relative flex items-center">
                    <button
                      type="button"
                      onClick={() => onNavigate(p)}
                      {...makeDropHandlers(p)}
                      className={`${navItemClass(p)} pr-7`}
                      style={navItemStyle(p)}
                    >
                      <HugeiconsIcon icon={PinIcon} className="size-4 shrink-0 text-neutral-500 dark:text-neutral-400" />
                      <span className="truncate">{getDisplayNameForPath(p)}</span>
                    </button>
                    <button
                      type="button"
                      title="Unpin from Quick Access"
                      onClick={() => onUnpin(p)}
                      className="absolute right-1.5 hidden rounded-md px-1.5 py-0.5 text-[11px] text-neutral-500 group-hover:inline-flex hover:bg-black/10 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-white/15 dark:hover:text-white"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* XDG User Directories */}
        <SectionHeader id="places" title="Places" />
        {!collapsed.places && (
          <div className="space-y-0.5">
            {userFolders.map((item) => (
              <button
                key={item.path}
                type="button"
                onClick={() => onNavigate(item.path)}
                {...makeDropHandlers(item.path)}
                className={navItemClass(item.path)}
                style={navItemStyle(item.path)}
              >
                <HugeiconsIcon icon={item.icon} className="size-4 shrink-0 text-yellow-500 dark:text-yellow-400" />
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </div>
        )}

        {/* Mounted Drives & Partitions */}
        <SectionHeader id="drives" title="Drives" />
        {!collapsed.drives && (
          <div className="space-y-1">
            {localMounts.map((mount) => {
              const pct =
                mount.totalBytes > 0
                  ? Math.round((mount.usedBytes / mount.totalBytes) * 100)
                  : 0;
              return (
                <button
                  key={mount.id}
                  type="button"
                  onClick={() => onNavigate(mount.mountPoint)}
                  {...makeDropHandlers(mount.mountPoint)}
                  className={`${navItemClass(mount.mountPoint)} flex-col items-stretch gap-1 py-2`}
                  style={navItemStyle(mount.mountPoint)}
                >
                  <div className="flex items-center gap-2">
                    <HugeiconsIcon
                      icon={
                        mount.isRemovable
                          ? UsbConnected01Icon
                          : mount.mountPoint === "/"
                            ? ComputerIcon
                            : HardDriveIcon
                      }
                      className="size-4 shrink-0 text-slate-500 dark:text-slate-300"
                    />
                    <span className="min-w-0 flex-1 truncate">{mount.name}</span>
                  </div>
                  {mount.totalBytes > 0 && (
                    <div className="pl-6">
                      <div className="h-1 w-full overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
                        <div
                          style={{ width: `${pct}%` }}
                          className={`h-full rounded-full ${
                            pct > 90 ? "bg-rose-500" : "bg-neutral-700 dark:bg-neutral-300"
                          }`}
                        />
                      </div>
                      <div className="mt-0.5 text-[10px] text-neutral-500 dark:text-neutral-400">
                        {formatBytes(mount.availableBytes)} free of {formatBytes(mount.totalBytes)}
                      </div>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Network Locations (hidden entirely when there are none to show) */}
        {networkMounts.length > 0 && (
          <>
            <SectionHeader id="network" title="Network" />
            {!collapsed.network && (
              <div className="space-y-0.5">
                {networkMounts.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onNavigate(m.mountPoint)}
                    {...makeDropHandlers(m.mountPoint)}
                    className={navItemClass(m.mountPoint)}
                    style={navItemStyle(m.mountPoint)}
                  >
                    <HugeiconsIcon icon={Globe02Icon} className="size-4 shrink-0 text-teal-500" />
                    <span className="truncate">{m.name}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {/* Trash */}
        <div className="mt-3 border-t border-black/6 pt-2 dark:border-white/8">
          <button
            type="button"
            onClick={() => onNavigate(VIRTUAL_TRASH)}
            {...makeDropHandlers(VIRTUAL_TRASH)}
            className={navItemClass(VIRTUAL_TRASH)}
            style={navItemStyle(VIRTUAL_TRASH)}
          >
            <HugeiconsIcon icon={Delete02Icon} className="size-4 shrink-0 text-rose-500" />
            <span className="truncate">Trash</span>
          </button>
        </div>
      </div>

      {/* Resizable edge handle */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        onPointerDown={startResize}
        className="absolute top-2 -right-1.5 bottom-2 w-2.5 cursor-col-resize rounded-full transition hover:bg-black/20 dark:hover:bg-white/25"
      />
    </aside>
  );
});
