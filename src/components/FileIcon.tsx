import { StaticIcon as HugeiconsIcon } from "@/components/StaticIcon";
import { Archive02Icon } from "@/lib/icons";
import { CodeIcon } from "@/lib/icons";
import { File02Icon } from "@/lib/icons";
import { FileMusicIcon } from "@/lib/icons";
import { FileVideoIcon } from "@/lib/icons";
import { Folder01Icon } from "@/lib/icons";
import { Image02Icon } from "@/lib/icons";
import { Link02Icon } from "@/lib/icons";
import { Pdf01Icon } from "@/lib/icons";
import { SourceCodeIcon } from "@/lib/icons";
import { ComputerTerminal01Icon } from "@/lib/icons";
import { TextIcon } from "@/lib/icons";
import { memo, useEffect, useState } from "react";
import { isImageEntry, thumbUrl } from "@/lib/ipc";
import type { FileEntry } from "@/types/explorer";

interface FileIconProps {
  entry: FileEntry;
  size?: "sm" | "md" | "lg" | "xl";
  preferThumbnail?: boolean;
}

const sizeClasses = {
  sm: "size-4",
  md: "size-5",
  lg: "size-11",
  xl: "size-14",
};

const thumbWrapClasses = {
  sm: "size-6 rounded-md",
  md: "size-7 rounded-lg",
  lg: "size-14 rounded-xl",
  xl: "size-20 rounded-2xl",
};

export const FileIcon = memo(function FileIcon({
  entry,
  size = "md",
  preferThumbnail = false,
}: FileIconProps) {
  const [thumbFailed, setThumbFailed] = useState(false);

  useEffect(() => {
    setThumbFailed(false);
  }, [entry.path, entry.modifiedMs]);

  if (preferThumbnail && (entry.hasThumbnail || isImageEntry(entry)) && !thumbFailed) {
    const px = size === "xl" ? 256 : size === "lg" ? 192 : 64;
    return (
      <div
        className={`relative shrink-0 overflow-hidden bg-black/5 ring-1 ring-black/10 dark:bg-white/5 dark:ring-white/10 ${thumbWrapClasses[size]}`}
      >
        <img
          src={thumbUrl(entry.path, px, entry.modifiedMs)}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setThumbFailed(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  const cls = `${sizeClasses[size]} shrink-0`;

  if (entry.kind === "directory") {
    return (
      <span className="relative inline-flex shrink-0 items-center justify-center text-yellow-500 dark:text-yellow-400">
        <HugeiconsIcon icon={Folder01Icon} className={cls} />
        {entry.isSymlink && (
          <HugeiconsIcon
            icon={Link02Icon}
            className="absolute -right-1 -bottom-0.5 size-3 rounded-full bg-white/90 p-0.5 text-neutral-700 dark:bg-neutral-900/90 dark:text-neutral-200"
          />
        )}
      </span>
    );
  }

  const mime = entry.mimeType;
  const ext = entry.extension ?? "";

  let icon = File02Icon;
  let color = "text-neutral-500 dark:text-neutral-400";

  if (mime.startsWith("image/")) {
    icon = Image02Icon;
    color = "text-emerald-500 dark:text-emerald-400";
  } else if (mime.startsWith("video/")) {
    icon = FileVideoIcon;
    color = "text-purple-500 dark:text-purple-400";
  } else if (mime.startsWith("audio/")) {
    icon = FileMusicIcon;
    color = "text-pink-500 dark:text-pink-400";
  } else if (mime === "application/pdf") {
    icon = Pdf01Icon;
    color = "text-rose-500 dark:text-rose-400";
  } else if (
    mime.includes("zip") ||
    mime.includes("tar") ||
    mime.includes("gzip") ||
    mime.includes("zstd") ||
    mime.includes("7z") ||
    ["zip", "tar", "gz", "xz", "zst", "bz2", "7z", "rar"].includes(ext)
  ) {
    icon = Archive02Icon;
    color = "text-amber-500 dark:text-amber-400";
  } else if (
    ["rs", "ts", "tsx", "js", "jsx", "py", "go", "c", "cpp", "h", "hpp", "css", "html", "json", "toml", "yaml", "yml"].includes(ext)
  ) {
    icon = ext === "rs" || ext === "ts" || ext === "tsx" ? SourceCodeIcon : CodeIcon;
    color = "text-sky-500 dark:text-sky-400";
  } else if (entry.isExecutable || ["sh", "bash", "zsh", "fish", "appimage"].includes(ext)) {
    icon = ComputerTerminal01Icon;
    color = "text-teal-500 dark:text-teal-400";
  } else if (mime.startsWith("text/") || ["md", "txt", "log", "conf", "ini"].includes(ext)) {
    icon = TextIcon;
    color = "text-slate-600 dark:text-slate-300";
  }

  return (
    <span className={`relative inline-flex shrink-0 items-center justify-center ${color}`}>
      <HugeiconsIcon icon={icon} className={cls} />
      {entry.isSymlink && (
        <HugeiconsIcon
          icon={Link02Icon}
          className="absolute -right-1 -bottom-0.5 size-3 rounded-full bg-white/90 p-0.5 text-neutral-700 dark:bg-neutral-900/90 dark:text-neutral-200"
        />
      )}
    </span>
  );
});

export function getFriendlyTypeLabel(entry: FileEntry): string {
  if (entry.kind === "directory") {
    return entry.isSymlink ? "Folder (Shortcut)" : "Folder";
  }
  if (entry.extension) {
    return `${entry.extension.toUpperCase()} File`;
  }
  if (entry.mimeType && entry.mimeType !== "application/octet-stream") {
    return entry.mimeType;
  }
  return "File";
}
