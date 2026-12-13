import { StaticIcon as HugeiconsIcon } from "@/components/StaticIcon";
import { Cancel01Icon } from "@/lib/icons";
import { Shield01Icon } from "@/lib/icons";
import { useEffect, useState } from "react";
import { FileIcon, getFriendlyTypeLabel } from "@/components/FileIcon";
import { GlassButton } from "@/components/static-ui/glass-button";
import { api, formatBytes, formatDate, isImageEntry, thumbUrl } from "@/lib/ipc";
import type { FileDetails, FileEntry } from "@/types/explorer";

interface DetailsPaneProps {
  selectedEntries: FileEntry[];
  onClose: () => void;
  onOpenProperties: () => void;
}

export function DetailsPane({
  selectedEntries,
  onClose,
  onOpenProperties,
}: DetailsPaneProps) {
  const [details, setDetails] = useState<FileDetails | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const single = selectedEntries.length === 1 ? selectedEntries[0] : null;

  useEffect(() => {
    setPreviewFailed(false);
    if (!single) {
      setDetails(null);
      return;
    }
    let cancelled = false;
    api
      .getFileDetails(single.path)
      .then((res) => {
        if (!cancelled) setDetails(res);
      })
      .catch(() => {
        if (!cancelled) setDetails(null);
      });
    return () => {
      cancelled = true;
    };
  }, [single?.path]);

  const totalSize = selectedEntries.reduce((sum, e) => sum + e.size, 0);

  return (
    <aside className="flex min-h-0 w-76 shrink-0 flex-col rounded-2xl border border-black/8 bg-white/78 p-4 dark:border-white/10 dark:bg-[#181818]/84">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-xs font-semibold tracking-wide text-neutral-500 uppercase dark:text-neutral-400">
          Inspector
        </span>
        <button
          type="button"
          aria-label="Close details pane"
          onClick={onClose}
          className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-neutral-500 hover:bg-black/8 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-white"
        >
          <HugeiconsIcon icon={Cancel01Icon} className="size-3.5" />
        </button>
      </div>

      {selectedEntries.length === 0 ? (
        <div className="flex flex-1 items-center justify-center text-center text-xs text-neutral-500 dark:text-neutral-400">
          Select a file or folder to inspect its preview and metadata.
        </div>
      ) : selectedEntries.length > 1 ? (
        <div className="flex flex-1 flex-col gap-3">
          <div className="rounded-2xl border border-black/6 bg-white/60 p-4 text-center dark:border-white/8 dark:bg-white/5">
            <div className="text-lg font-semibold text-neutral-900 dark:text-white">
              {selectedEntries.length} items selected
            </div>
            <div className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
              Total file size: {formatBytes(totalSize)}
            </div>
          </div>
        </div>
      ) : single ? (
        <div className="rf-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-0.5">
          {/* Preview Box */}
          <div className="flex flex-col items-center justify-center rounded-2xl border border-black/6 bg-white/55 p-4 dark:border-white/8 dark:bg-white/5">
            {(single.hasThumbnail || isImageEntry(single)) && !previewFailed ? (
              <img
                src={thumbUrl(single.path, 384, single.modifiedMs)}
                alt={single.name}
                onError={() => setPreviewFailed(true)}
                className="max-h-44 max-w-full rounded-xl object-contain shadow-xs"
              />
            ) : (
              <FileIcon entry={single} size="xl" />
            )}
            <div className="mt-3 w-full text-center text-sm font-semibold break-all text-neutral-900 dark:text-white">
              {single.name}
            </div>
            <div className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
              {getFriendlyTypeLabel(single)}
            </div>
          </div>

          {/* Text Preview */}
          {details?.textPreview && (
            <div className="rounded-xl border border-black/6 bg-black/3 p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-neutral-700 dark:border-white/8 dark:bg-black/30 dark:text-neutral-200">
              {details.textPreview.slice(0, 1200)}
            </div>
          )}

          {/* Metadata rows (leading label, trailing value) */}
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-neutral-500 dark:text-neutral-400">Size</span>
              <span className="font-medium text-neutral-900 dark:text-white">
                {single.kind === "directory"
                  ? details?.childCount !== null && details?.childCount !== undefined
                    ? `${details.childCount} items`
                    : "Folder"
                  : formatBytes(single.size)}
              </span>
            </div>
            {details?.imageDimensions && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500 dark:text-neutral-400">Dimensions</span>
                <span className="font-medium text-neutral-900 dark:text-white">
                  {details.imageDimensions[0]} × {details.imageDimensions[1]}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-neutral-500 dark:text-neutral-400">Modified</span>
              <span className="font-medium text-neutral-900 dark:text-white">
                {formatDate(single.modifiedMs)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-neutral-500 dark:text-neutral-400">Created</span>
              <span className="font-medium text-neutral-900 dark:text-white">
                {formatDate(single.createdMs)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-neutral-500 dark:text-neutral-400">MIME</span>
              <span className="truncate font-mono text-[11px] text-neutral-800 dark:text-neutral-200">
                {single.mimeType}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-neutral-500 dark:text-neutral-400">Permissions</span>
              <span className="font-mono text-[11px] font-medium text-neutral-900 dark:text-white">
                {single.permissionsText} ({single.mode.toString(8).padStart(3, "0")})
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-neutral-500 dark:text-neutral-400">Owner</span>
              <span className="font-medium text-neutral-900 dark:text-white">
                {single.owner}:{single.group}
              </span>
            </div>
            {single.symlinkTarget && (
              <div className="flex flex-col gap-0.5 pt-1">
                <span className="text-neutral-500 dark:text-neutral-400">Symlink target</span>
                <span className="font-mono text-[11px] break-all text-neutral-800 dark:text-neutral-200">
                  {single.symlinkTarget}
                </span>
              </div>
            )}
            {single.trashOriginalPath && (
              <div className="flex flex-col gap-0.5 pt-1">
                <span className="text-neutral-500 dark:text-neutral-400">Original path</span>
                <span className="font-mono text-[11px] break-all text-neutral-800 dark:text-neutral-200">
                  {single.trashOriginalPath}
                </span>
              </div>
            )}
          </div>

          <div className="pt-1">
            <GlassButton
              size="md"
              material="tinted"
              icon={<HugeiconsIcon icon={Shield01Icon} />}
              onClick={onOpenProperties}
              className="w-full bg-white/80 dark:bg-white/10"
            >
              Permissions & Apps
            </GlassButton>
          </div>
        </div>
      ) : null}
    </aside>
  );
}
