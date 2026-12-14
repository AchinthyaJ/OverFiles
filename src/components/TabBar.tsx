import { StaticIcon as HugeiconsIcon } from "@/components/StaticIcon";
import { Add01Icon } from "@/lib/icons";
import { Archive02Icon } from "@/lib/icons";
import { Cancel01Icon } from "@/lib/icons";
import { Delete02Icon } from "@/lib/icons";
import { FileVideoIcon } from "@/lib/icons";
import { Folder01Icon } from "@/lib/icons";
import { Home01Icon } from "@/lib/icons";
import { Image02Icon } from "@/lib/icons";
import { Maximize01Icon } from "@/lib/icons";
import { Minimize01Icon } from "@/lib/icons";
import { MinusSignIcon } from "@/lib/icons";
import { Pdf01Icon } from "@/lib/icons";
import { TextIcon } from "@/lib/icons";
import { Time02Icon } from "@/lib/icons";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { memo, useEffect, useState } from "react";
import { GlassButton } from "@/components/static-ui/glass-button";
import { GlassButtonGroup } from "@/components/static-ui/glass-button-group";
import { GlassButtonGroupItem } from "@/components/static-ui/glass-button-group";
import { getDisplayNameForPath } from "@/lib/ipc";
import {
  VIRTUAL_HOME,
  VIRTUAL_RECENT,
  VIRTUAL_TRASH,
  type TabState,
} from "@/types/explorer";

interface TabBarProps {
  tabs: TabState[];
  activeTabId: string;
  onSelectTab: (id: string) => void;
  onNewTab: () => void;
  onCloseTab: (id: string) => void;
  onReorderTabs: (fromId: string, toId: string) => void;
}

export const TabBar = memo(function TabBar({
  tabs,
  activeTabId,
  onSelectTab,
  onNewTab,
  onCloseTab,
  onReorderTabs,
}: TabBarProps) {
  const [isMaximized, setIsMaximized] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  useEffect(() => {
    const win = getCurrentWindow();
    win.isMaximized().then(setIsMaximized).catch(() => {});
    const unlistenPromise = win.onResized(() => {
      win.isMaximized().then(setIsMaximized).catch(() => {});
    });
    return () => {
      unlistenPromise.then((u) => u()).catch(() => {});
    };
  }, []);

  const handleMinimize = () => {
    getCurrentWindow().minimize().catch(() => {});
  };

  const handleToggleMax = async () => {
    const win = getCurrentWindow();
    await win.toggleMaximize().catch(() => {});
    setIsMaximized(await win.isMaximized().catch(() => false));
  };

  const handleClose = () => {
    getCurrentWindow().close().catch(() => {});
  };

  return (
    <div
      data-tauri-drag-region
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest("button, [role='tab']")) return;
        handleToggleMax();
      }}
      className="flex h-10 shrink-0 items-center gap-2 px-3 pt-1"
    >
      {/* Brand mark */}
      <div
        data-tauri-drag-region
        className="flex shrink-0 items-center gap-1.5 pr-1 select-none"
      >
        <img
          src="/icon.png"
          alt=""
          draggable={false}
          className="size-8 shrink-0 object-contain"
        />
        <span className="bg-gradient-to-r from-sky-500 to-indigo-600 bg-clip-text text-[15px] font-bold tracking-tight text-transparent dark:from-sky-400 dark:to-indigo-400">
          Overfiles
        </span>
      </div>

      {/* Tabs strip */}
      <div
        data-tauri-drag-region
        className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto py-1 [scrollbar-width:none]"
      >
        {tabs.map((tab) => {
          const active = tab.id === activeTabId;
          const label = tab.viewer ? tab.viewer.entry.name : getDisplayNameForPath(tab.path);
          const tabIcon = tab.viewer
            ? tab.viewer.kind === "image"
              ? Image02Icon
              : tab.viewer.kind === "video"
                ? FileVideoIcon
                : tab.viewer.kind === "pdf"
                  ? Pdf01Icon
                  : tab.viewer.kind === "text"
                    ? TextIcon
                    : Archive02Icon
            : tab.path === VIRTUAL_HOME
              ? Home01Icon
              : tab.path === VIRTUAL_RECENT
                ? Time02Icon
                : tab.path === VIRTUAL_TRASH
                  ? Delete02Icon
                  : Folder01Icon;
          const iconColor = tab.viewer
            ? tab.viewer.kind === "image"
              ? "text-emerald-500 dark:text-emerald-400"
              : tab.viewer.kind === "video"
                ? "text-purple-500 dark:text-purple-400"
                : tab.viewer.kind === "pdf"
                  ? "text-rose-500 dark:text-rose-400"
                  : tab.viewer.kind === "text"
                    ? "text-slate-600 dark:text-slate-300"
                    : "text-amber-500 dark:text-amber-400"
            : "text-yellow-500 dark:text-yellow-400";

          return (
            <div
              key={tab.id}
              draggable
              onDragStart={() => setDraggingId(tab.id)}
              onDragOver={(e) => {
                if (draggingId && draggingId !== tab.id) {
                  e.preventDefault();
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (draggingId && draggingId !== tab.id) {
                  onReorderTabs(draggingId, tab.id);
                }
                setDraggingId(null);
              }}
              onDragEnd={() => setDraggingId(null)}
              onMouseDown={(e) => {
                if (e.button === 1 && tabs.length > 1) {
                  e.preventDefault();
                  onCloseTab(tab.id);
                }
              }}
              className="group relative flex shrink-0 items-center"
            >
              <GlassButton
                size="sm"
                material="tinted"
                pull={false}
                onClick={() => onSelectTab(tab.id)}
                className={
                  active
                    ? "max-w-52 min-w-28 justify-between bg-white/92 pr-7 pl-3 text-neutral-900 dark:bg-white/18 dark:text-white"
                    : "max-w-44 min-w-24 justify-between bg-white/55 pr-7 pl-3 text-neutral-700 dark:bg-white/7 dark:text-neutral-200"
                }
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <HugeiconsIcon
                    icon={tabIcon}
                    className={`size-[18px] shrink-0 ${iconColor}`}
                  />
                  <span className="truncate text-[13px] font-medium">{label}</span>
                </span>
              </GlassButton>
              {tabs.length > 1 && (
                <button
                  type="button"
                  aria-label={`Close ${label} tab`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseTab(tab.id);
                  }}
                  className="absolute right-1.5 z-10 inline-flex size-5 items-center justify-center rounded-md text-neutral-500 opacity-70 transition hover:bg-black/10 hover:text-neutral-900 hover:opacity-100 dark:text-neutral-300 dark:hover:bg-white/15 dark:hover:text-white"
                >
                  <HugeiconsIcon icon={Cancel01Icon} className="size-3" />
                </button>
              )}
            </div>
          );
        })}

        <GlassButton
          size="sm"
          material="tinted"
          aria-label="New tab"
          onClick={onNewTab}
          className="w-7 shrink-0 bg-white/65 !px-0 dark:bg-white/10"
        >
          <HugeiconsIcon icon={Add01Icon} />
        </GlassButton>
      </div>

      {/* Custom Window Controls */}
      <GlassButtonGroup
        size="sm"
        aria-label="Window controls"
        className="shrink-0 bg-white/65 dark:bg-white/10"
      >
        <GlassButtonGroupItem aria-label="Minimize window" onClick={handleMinimize}>
          <HugeiconsIcon icon={MinusSignIcon} />
        </GlassButtonGroupItem>
        <GlassButtonGroupItem
          aria-label={isMaximized ? "Restore window" : "Maximize window"}
          onClick={handleToggleMax}
        >
          <HugeiconsIcon icon={isMaximized ? Minimize01Icon : Maximize01Icon} />
        </GlassButtonGroupItem>
        <GlassButtonGroupItem
          aria-label="Close window"
          onClick={handleClose}
          className="hover:text-rose-500"
        >
          <HugeiconsIcon icon={Cancel01Icon} />
        </GlassButtonGroupItem>
      </GlassButtonGroup>
    </div>
  );
});
