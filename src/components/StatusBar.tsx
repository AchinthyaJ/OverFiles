import { memo } from "react";
import { StaticIcon as HugeiconsIcon } from "@/components/StaticIcon";
import { Cancel01Icon } from "@/lib/icons";
import { LayoutGridIcon } from "@/lib/icons";
import { Menu01Icon } from "@/lib/icons";
import { formatBytes } from "@/lib/ipc";
import type { OpProgressEvent, ViewMode } from "@/types/explorer";

interface StatusBarProps {
  totalItems: number | null;
  selectedCount: number;
  selectedBytes: number;
  loading: boolean;
  activeOp: OpProgressEvent | null;
  viewMode: ViewMode;
  onCancelOp: (opId: string) => void;
  onViewChange: (v: ViewMode) => void;
}

export const StatusBar = memo(function StatusBar({
  totalItems,
  selectedCount,
  selectedBytes,
  loading,
  activeOp,
  viewMode,
  onCancelOp,
  onViewChange,
}: StatusBarProps) {
  const pct =
    activeOp && activeOp.totalBytes > 0
      ? Math.min(100, Math.round((activeOp.bytesDone / activeOp.totalBytes) * 100))
      : activeOp && activeOp.totalItems > 0
        ? Math.min(100, Math.round((activeOp.completedItems / activeOp.totalItems) * 100))
        : 0;

  return (
    <footer className="flex h-8 shrink-0 items-center justify-between gap-4 px-4 text-xs text-neutral-600 dark:text-neutral-300">
      <div className="flex items-center gap-2.5">
        {totalItems !== null && (
          <span className={selectedCount > 0 ? "text-neutral-500 dark:text-neutral-400" : ""}>
            {totalItems.toLocaleString()} item{totalItems === 1 ? "" : "s"}
          </span>
        )}
        {selectedCount > 0 && (
          <span className="font-medium text-neutral-900 dark:text-neutral-50">
            {selectedCount.toLocaleString()} selected
            {selectedBytes > 0 ? ` (${formatBytes(selectedBytes)})` : ""}
          </span>
        )}
        {loading && (
          <span className="text-neutral-700 dark:text-neutral-200">Loading…</span>
        )}
      </div>

      {/* Active background operation progress */}
      {activeOp && (activeOp.status === "running" || activeOp.status === "conflict") && (
        <div className="flex items-center gap-2.5 rounded-full border border-black/8 bg-white/75 px-3 py-0.5 dark:border-white/10 dark:bg-white/10">
          <span className="max-w-44 truncate font-medium text-neutral-800 dark:text-neutral-100">
            {activeOp.kind}: {activeOp.currentItem || `${activeOp.completedItems}/${activeOp.totalItems}`}
          </span>
          <div className="h-1.5 w-24 overflow-hidden rounded-full bg-black/10 dark:bg-white/15">
            <div
              style={{ width: `${pct}%` }}
              className="h-full rounded-full bg-neutral-700 dark:bg-neutral-300 transition-[width] duration-150"
            />
          </div>
          <span className="tabular-nums text-[11px]">{pct}%</span>
          <button
            type="button"
            aria-label="Cancel operation"
            onClick={() => onCancelOp(activeOp.opId)}
            className="inline-flex size-4 cursor-pointer items-center justify-center rounded-full hover:bg-black/10 dark:hover:bg-white/15"
          >
            <HugeiconsIcon icon={Cancel01Icon} className="size-3" />
          </button>
        </div>
      )}

      {/* Quick View Switcher */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label="Details view"
          onClick={() => onViewChange("details")}
          className={`inline-flex size-6 cursor-pointer items-center justify-center rounded-md transition ${
            viewMode === "details"
              ? "bg-black/10 text-neutral-950 dark:bg-white/15 dark:text-white"
              : "hover:bg-black/8 dark:hover:bg-white/10"
          }`}
        >
          <HugeiconsIcon icon={Menu01Icon} className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="Large icons view"
          onClick={() => onViewChange("large")}
          className={`inline-flex size-6 cursor-pointer items-center justify-center rounded-md transition ${
            viewMode === "large"
              ? "bg-black/10 text-neutral-950 dark:bg-white/15 dark:text-white"
              : "hover:bg-black/8 dark:hover:bg-white/10"
          }`}
        >
          <HugeiconsIcon icon={LayoutGridIcon} className="size-3.5" />
        </button>
      </div>
    </footer>
  );
});
