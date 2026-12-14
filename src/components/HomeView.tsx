import { StaticIcon as HugeiconsIcon } from "@/components/StaticIcon";
import { ComputerIcon } from "@/lib/icons";
import { ComputerDesk01Icon } from "@/lib/icons";
import { DocumentAttachmentIcon } from "@/lib/icons";
import { Download01Icon } from "@/lib/icons";
import { Folder01Icon } from "@/lib/icons";
import { HardDriveIcon } from "@/lib/icons";
import { Image02Icon } from "@/lib/icons";
import { MusicNote01Icon } from "@/lib/icons";
import { PinIcon } from "@/lib/icons";
import { UsbConnected01Icon } from "@/lib/icons";
import { Video01Icon } from "@/lib/icons";
import { FileIcon } from "@/components/FileIcon";
import { formatBytes, formatDate, getDisplayNameForPath } from "@/lib/ipc";
import type { FileEntry, MountInfo, XdgDirs } from "@/types/explorer";

interface HomeViewProps {
  xdg: XdgDirs | null;
  mounts: MountInfo[];
  pinnedPaths: string[];
  recentFiles: FileEntry[];
  onNavigate: (path: string, options?: { newTab?: boolean }) => void;
  onOpenEntry: (entry: FileEntry, options?: { newTab?: boolean }) => void;
}

export function HomeView({
  xdg,
  mounts,
  pinnedPaths,
  recentFiles,
  onNavigate,
  onOpenEntry,
}: HomeViewProps) {
  const quickCards = [
    ...(xdg?.desktop ? [{ label: "Desktop", path: xdg.desktop, icon: ComputerDesk01Icon }] : []),
    ...(xdg?.documents ? [{ label: "Documents", path: xdg.documents, icon: DocumentAttachmentIcon }] : []),
    ...(xdg?.downloads ? [{ label: "Downloads", path: xdg.downloads, icon: Download01Icon }] : []),
    ...(xdg?.pictures ? [{ label: "Pictures", path: xdg.pictures, icon: Image02Icon }] : []),
    ...(xdg?.music ? [{ label: "Music", path: xdg.music, icon: MusicNote01Icon }] : []),
    ...(xdg?.videos ? [{ label: "Videos", path: xdg.videos, icon: Video01Icon }] : []),
    ...pinnedPaths.map((p) => ({
      label: getDisplayNameForPath(p),
      path: p,
      icon: PinIcon,
    })),
  ];

  return (
    <div className="rf-scroll h-full overflow-y-auto p-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-7">
        {/* Quick Access Grid */}
        <section>
          <h2 className="mb-3 text-sm font-semibold tracking-tight text-neutral-800 dark:text-neutral-100">
            Quick Access
          </h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(128px,1fr))] gap-2.5">
            {quickCards.map((card) => (
              <button
                key={card.path}
                type="button"
                onClick={(e) => onNavigate(card.path, { newTab: e.ctrlKey || e.metaKey })}
                className="group flex cursor-pointer items-center gap-2.5 rounded-[18px] border border-black/6 bg-white/65 p-2.5 text-left transition hover:bg-white/90 hover:shadow-xs dark:border-white/8 dark:bg-white/6 dark:hover:bg-white/11"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-[12px] bg-black/5 text-yellow-500 dark:bg-white/8 dark:text-yellow-400 transition group-hover:scale-105">
                  <HugeiconsIcon icon={card.icon} className="size-5" />
                </span>
                <div className="min-w-0 truncate text-sm font-semibold text-neutral-900 dark:text-white">
                  {card.label}
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Devices & Drives */}
        <section>
          <h2 className="mb-3 text-sm font-semibold tracking-tight text-neutral-800 dark:text-neutral-100">
            Devices and Drives
          </h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
            {mounts.map((m) => {
              const pct =
                m.totalBytes > 0 ? Math.round((m.usedBytes / m.totalBytes) * 100) : 0;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={(e) => onNavigate(m.mountPoint, { newTab: e.ctrlKey || e.metaKey })}
                  className="flex cursor-pointer flex-col gap-2.5 rounded-2xl border border-black/6 bg-white/65 p-3 text-left transition hover:bg-white/90 dark:border-white/8 dark:bg-white/6 dark:hover:bg-white/11"
                >
                  <div className="flex items-center gap-2.5">
                    <HugeiconsIcon
                      icon={
                        m.isRemovable
                          ? UsbConnected01Icon
                          : m.mountPoint === "/"
                            ? ComputerIcon
                            : HardDriveIcon
                      }
                      className="size-6 shrink-0 text-slate-500 dark:text-slate-300"
                    />
                    <div className="min-w-0 flex-1 truncate text-sm font-semibold text-neutral-900 dark:text-white">
                      {m.name}
                    </div>
                  </div>
                  {m.totalBytes > 0 && (
                    <div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
                        <div
                          style={{ width: `${pct}%` }}
                          className={`h-full rounded-full ${
                            pct > 90 ? "bg-rose-500" : "bg-neutral-700 dark:bg-neutral-300"
                          }`}
                        />
                      </div>
                      <div className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                        {formatBytes(m.availableBytes)} free of {formatBytes(m.totalBytes)}
                      </div>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* Recent Files */}
        <section>
          <h2 className="mb-3 text-sm font-semibold tracking-tight text-neutral-800 dark:text-neutral-100">
            Recent
          </h2>
          {recentFiles.length === 0 ? (
            <div className="rounded-2xl border border-black/6 bg-white/50 p-6 text-center text-sm text-neutral-500 dark:border-white/8 dark:bg-white/4 dark:text-neutral-400">
              No recent XDG items recorded yet.
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-black/6 bg-white/60 dark:border-white/8 dark:bg-white/5">
              {recentFiles.slice(0, 20).map((entry) => (
                <button
                  key={entry.path}
                  type="button"
                  onDoubleClick={(e) => onOpenEntry(entry, { newTab: e.ctrlKey || e.metaKey })}
                  onClick={(e) => onOpenEntry(entry, { newTab: e.ctrlKey || e.metaKey })}
                  className="flex w-full cursor-pointer items-center gap-3 border-b border-black/5 px-3 py-2.5 text-left transition last:border-b-0 hover:bg-black/4 dark:border-white/6 dark:hover:bg-white/7"
                >
                  <FileIcon entry={entry} size="md" preferThumbnail />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-neutral-900 dark:text-white">
                    {entry.name}
                  </span>
                  <span className="shrink-0 text-right text-xs text-neutral-500 dark:text-neutral-400">
                    {formatDate(entry.modifiedMs)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
