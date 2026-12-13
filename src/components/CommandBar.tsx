import { memo } from "react";
import { StaticIcon as HugeiconsIcon } from "@/components/StaticIcon";
import { Add01Icon } from "@/lib/icons";
import { ArrowDataTransferVerticalIcon } from "@/lib/icons";
import { Copy01Icon } from "@/lib/icons";
import { Delete02Icon } from "@/lib/icons";
import { Edit02Icon } from "@/lib/icons";
import { FileAddIcon } from "@/lib/icons";
import { FolderAddIcon } from "@/lib/icons";
import { LayoutGridIcon } from "@/lib/icons";
import { Menu01Icon } from "@/lib/icons";
import { MoreHorizontalIcon } from "@/lib/icons";
import { FilePasteIcon } from "@/lib/icons";
import { RotateLeft01Icon } from "@/lib/icons";
import { Scissor01Icon } from "@/lib/icons";
import { Share01Icon } from "@/lib/icons";
import { SidebarRight01Icon } from "@/lib/icons";
import { GlassButton } from "@/components/static-ui/glass-button";
import { GlassButtonGroup } from "@/components/static-ui/glass-button-group";
import { GlassButtonGroupItem } from "@/components/static-ui/glass-button-group";
import { GlassButtonGroupSeparator } from "@/components/static-ui/glass-button-group";
import {
  GlassMenu,
  GlassMenuCheckboxItem,
  GlassMenuContent,
  GlassMenuItem,
  GlassMenuLabel,
  GlassMenuRadioGroup,
  GlassMenuRadioItem,
  GlassMenuSeparator,
  GlassMenuShortcut,
  GlassMenuSub,
  GlassMenuSubContent,
  GlassMenuSubTrigger,
  GlassMenuTrigger,
} from "@/components/static-ui/glass-menu";
import {
  VIRTUAL_TRASH,
  type SortDir,
  type SortField,
  type ThemeMode,
  type ViewMode,
} from "@/types/explorer";

interface CommandBarProps {
  currentPath: string;
  isVirtual: boolean;
  selectionCount: number;
  hasClipboard: boolean;
  canUndo: boolean;
  undoLabel: string | null;
  viewMode: ViewMode;
  sortField: SortField;
  sortDir: SortDir;
  showHidden: boolean;
  showDetailsPane: boolean;
  theme: ThemeMode;
  onNewFolder: () => void;
  onNewFile: () => void;
  onCut: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onRename: () => void;
  onSharePath: () => void;
  onTrash: () => void;
  onRestoreTrash: () => void;
  onEmptyTrash: () => void;
  onUndo: () => void;
  onViewChange: (v: ViewMode) => void;
  onSortFieldChange: (f: SortField) => void;
  onSortDirChange: (d: SortDir) => void;
  onToggleHidden: () => void;
  onToggleDetailsPane: () => void;
  onSelectAll: () => void;
  onInvertSelection: () => void;
  onOpenProperties: () => void;
  onThemeChange: (t: ThemeMode) => void;
  onOpenSystemDialog: () => void;
}

export const CommandBar = memo(function CommandBar({
  currentPath,
  isVirtual,
  selectionCount,
  hasClipboard,
  canUndo,
  undoLabel,
  viewMode,
  sortField,
  sortDir,
  showHidden,
  showDetailsPane,
  theme,
  onNewFolder,
  onNewFile,
  onCut,
  onCopy,
  onPaste,
  onRename,
  onSharePath,
  onTrash,
  onRestoreTrash,
  onEmptyTrash,
  onUndo,
  onViewChange,
  onSortFieldChange,
  onSortDirChange,
  onToggleHidden,
  onToggleDetailsPane,
  onSelectAll,
  onInvertSelection,
  onOpenProperties,
  onThemeChange,
  onOpenSystemDialog,
}: CommandBarProps) {
  const isTrash = currentPath === VIRTUAL_TRASH;

  return (
    <div className="flex h-10 shrink-0 items-center justify-between gap-2 px-3">
      <div className="flex min-w-0 items-center gap-2 overflow-x-auto py-1 [scrollbar-width:none]">
        {/* New Menu (40px md) */}
        <GlassMenu tempo="quick">
          <GlassButtonGroup
            size="md"
            material="tinted"
            aria-label="Create new"
            className="bg-white/80 dark:bg-white/12"
          >
            <GlassMenuTrigger asChild>
              <GlassButtonGroupItem disabled={isVirtual}>
                <HugeiconsIcon icon={Add01Icon} className="size-[18px] text-neutral-700 dark:text-neutral-200" />
                <span>New</span>
              </GlassButtonGroupItem>
            </GlassMenuTrigger>
          </GlassButtonGroup>
          <GlassMenuContent side="bottom" align="start">
            <GlassMenuItem onSelect={onNewFolder}>
              <HugeiconsIcon icon={FolderAddIcon} />
              <span>Folder</span>
              <GlassMenuShortcut>Ctrl+Shift+N</GlassMenuShortcut>
            </GlassMenuItem>
            <GlassMenuItem onSelect={onNewFile}>
              <HugeiconsIcon icon={FileAddIcon} />
              <span>Empty File</span>
            </GlassMenuItem>
          </GlassMenuContent>
        </GlassMenu>

        {/* Primary Selection & Clipboard Toolbar (40px md) */}
        <GlassButtonGroup
          size="md"
          aria-label="File actions"
          className="bg-white/75 dark:bg-white/10"
        >
          <GlassButtonGroupItem
            aria-label="Cut"
            disabled={selectionCount === 0 || isVirtual}
            onClick={onCut}
          >
            <HugeiconsIcon icon={Scissor01Icon} />
          </GlassButtonGroupItem>
          <GlassButtonGroupItem
            aria-label="Copy"
            disabled={selectionCount === 0 || isTrash}
            onClick={onCopy}
          >
            <HugeiconsIcon icon={Copy01Icon} />
          </GlassButtonGroupItem>
          <GlassButtonGroupItem
            aria-label="Paste"
            disabled={!hasClipboard || isVirtual}
            onClick={onPaste}
          >
            <HugeiconsIcon icon={FilePasteIcon} />
          </GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
          <GlassButtonGroupItem
            aria-label="Rename"
            disabled={selectionCount !== 1 || isVirtual}
            onClick={onRename}
          >
            <HugeiconsIcon icon={Edit02Icon} />
          </GlassButtonGroupItem>
          <GlassButtonGroupItem
            aria-label="Copy path to clipboard"
            disabled={selectionCount === 0}
            onClick={onSharePath}
          >
            <HugeiconsIcon icon={Share01Icon} />
          </GlassButtonGroupItem>
          <GlassButtonGroupItem
            aria-label={isTrash ? "Delete permanently" : "Move to Trash"}
            disabled={selectionCount === 0}
            onClick={onTrash}
          >
            <HugeiconsIcon icon={Delete02Icon} />
          </GlassButtonGroupItem>
        </GlassButtonGroup>

        {/* Trash contextual actions */}
        {isTrash && (
          <div className="flex items-center gap-2">
            <GlassButton
              size="md"
              material="tinted"
              disabled={selectionCount === 0}
              onClick={onRestoreTrash}
              className="bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-950"
            >
              Restore
            </GlassButton>
            <GlassButton
              size="md"
              material="tinted"
              onClick={onEmptyTrash}
              className="bg-white/80 text-rose-600 dark:bg-white/12 dark:text-rose-400"
            >
              Empty Trash
            </GlassButton>
          </div>
        )}

        {/* Undo button when reversible action exists */}
        {canUndo && !isTrash && (
          <GlassButton
            size="md"
            material="tinted"
            aria-label={undoLabel ? `Undo: ${undoLabel}` : "Undo"}
            onClick={onUndo}
            className="w-10 bg-white/75 !px-0 dark:bg-white/10"
          >
            <HugeiconsIcon icon={RotateLeft01Icon} />
          </GlassButton>
        )}
      </div>

      {/* Right side: Quick List/Grid Switcher, Sort, View, Details Toggle, Overflow */}
      <div className="flex shrink-0 items-center gap-2">
        <GlassButtonGroup
          size="md"
          material="tinted"
          aria-label="Quick view switcher"
          className="bg-white/75 dark:bg-white/10"
        >
          <GlassButtonGroupItem
            aria-label="List view"
            title="List / Details view"
            onClick={() => onViewChange("details")}
            className={
              viewMode === "details" || viewMode === "list"
                ? "bg-black/10 text-neutral-950 dark:bg-white/18 dark:text-white"
                : ""
            }
          >
            <HugeiconsIcon icon={Menu01Icon} />
            <span className="hidden lg:inline">List</span>
          </GlassButtonGroupItem>
          <GlassButtonGroupItem
            aria-label="Grid view"
            title="Grid view"
            onClick={() => onViewChange("large")}
            className={
              viewMode === "large" || viewMode === "medium" || viewMode === "small"
                ? "bg-black/10 text-neutral-950 dark:bg-white/18 dark:text-white"
                : ""
            }
          >
            <HugeiconsIcon icon={LayoutGridIcon} />
            <span className="hidden lg:inline">Grid</span>
          </GlassButtonGroupItem>
        </GlassButtonGroup>

        <GlassMenu tempo="quick">
          <GlassButtonGroup
            size="md"
            material="tinted"
            aria-label="Sort"
            className="bg-white/75 dark:bg-white/10"
          >
            <GlassMenuTrigger asChild>
              <GlassButtonGroupItem>
                <HugeiconsIcon icon={ArrowDataTransferVerticalIcon} />
                <span>Sort</span>
              </GlassButtonGroupItem>
            </GlassMenuTrigger>
          </GlassButtonGroup>
          <GlassMenuContent side="bottom" align="end">
            <GlassMenuRadioGroup
              value={sortField}
              onValueChange={(v) => onSortFieldChange(v as SortField)}
            >
              <GlassMenuLabel>Sort by</GlassMenuLabel>
              <GlassMenuRadioItem value="name">Name</GlassMenuRadioItem>
              <GlassMenuRadioItem value="modified">Date modified</GlassMenuRadioItem>
              <GlassMenuRadioItem value="type">Type</GlassMenuRadioItem>
              <GlassMenuRadioItem value="size">Size</GlassMenuRadioItem>
            </GlassMenuRadioGroup>
            <GlassMenuSeparator />
            <GlassMenuRadioGroup
              value={sortDir}
              onValueChange={(v) => onSortDirChange(v as SortDir)}
            >
              <GlassMenuLabel>Order</GlassMenuLabel>
              <GlassMenuRadioItem value="asc">Ascending</GlassMenuRadioItem>
              <GlassMenuRadioItem value="desc">Descending</GlassMenuRadioItem>
            </GlassMenuRadioGroup>
          </GlassMenuContent>
        </GlassMenu>

        <GlassMenu tempo="quick">
          <GlassButtonGroup
            size="md"
            material="tinted"
            aria-label="View"
            className="bg-white/75 dark:bg-white/10"
          >
            <GlassMenuTrigger asChild>
              <GlassButtonGroupItem>
                <HugeiconsIcon icon={LayoutGridIcon} />
                <span>View</span>
              </GlassButtonGroupItem>
            </GlassMenuTrigger>
          </GlassButtonGroup>
          <GlassMenuContent side="bottom" align="end">
            <GlassMenuRadioGroup
              value={viewMode}
              onValueChange={(v) => onViewChange(v as ViewMode)}
            >
              <GlassMenuLabel>Layout</GlassMenuLabel>
              <GlassMenuRadioItem value="large">Large icons</GlassMenuRadioItem>
              <GlassMenuRadioItem value="medium">Medium icons</GlassMenuRadioItem>
              <GlassMenuRadioItem value="small">Small icons</GlassMenuRadioItem>
              <GlassMenuRadioItem value="list">List</GlassMenuRadioItem>
              <GlassMenuRadioItem value="details">Details</GlassMenuRadioItem>
            </GlassMenuRadioGroup>
            <GlassMenuSeparator />
            <GlassMenuCheckboxItem
              value="showHidden"
              checked={showHidden}
              onCheckedChange={onToggleHidden}
            >
              Hidden files
              <GlassMenuShortcut>Ctrl+H</GlassMenuShortcut>
            </GlassMenuCheckboxItem>
            <GlassMenuCheckboxItem
              value="detailsPane"
              checked={showDetailsPane}
              onCheckedChange={onToggleDetailsPane}
            >
              Details & preview pane
            </GlassMenuCheckboxItem>
          </GlassMenuContent>
        </GlassMenu>

        <GlassButton
          size="md"
          material="tinted"
          aria-label="Toggle details pane"
          onClick={onToggleDetailsPane}
          className={`w-10 !px-0 ${
            showDetailsPane
              ? "bg-black/10 text-neutral-950 dark:bg-white/15 dark:text-white"
              : "bg-white/75 dark:bg-white/10"
          }`}
        >
          <HugeiconsIcon icon={SidebarRight01Icon} />
        </GlassButton>

        <GlassMenu tempo="quick">
          <GlassButtonGroup
            size="md"
            material="tinted"
            aria-label="More options"
            className="bg-white/75 dark:bg-white/10"
          >
            <GlassMenuTrigger asChild>
              <GlassButtonGroupItem aria-label="More options">
                <HugeiconsIcon icon={MoreHorizontalIcon} />
              </GlassButtonGroupItem>
            </GlassMenuTrigger>
          </GlassButtonGroup>
          <GlassMenuContent side="bottom" align="end">
            <GlassMenuItem onSelect={onSelectAll}>
              Select all
              <GlassMenuShortcut>Ctrl+A</GlassMenuShortcut>
            </GlassMenuItem>
            <GlassMenuItem onSelect={onInvertSelection}>
              Invert selection
            </GlassMenuItem>
            <GlassMenuItem
              disabled={selectionCount !== 1}
              onSelect={onOpenProperties}
            >
              Properties & permissions
              <GlassMenuShortcut>Alt+Enter</GlassMenuShortcut>
            </GlassMenuItem>
            <GlassMenuSeparator />
            <GlassMenuSub>
              <GlassMenuSubTrigger>Appearance</GlassMenuSubTrigger>
              <GlassMenuSubContent>
                <GlassMenuRadioGroup
                  value={theme}
                  onValueChange={(v) => onThemeChange(v as ThemeMode)}
                >
                  <GlassMenuRadioItem value="system">System</GlassMenuRadioItem>
                  <GlassMenuRadioItem value="light">Light</GlassMenuRadioItem>
                  <GlassMenuRadioItem value="dark">Dark</GlassMenuRadioItem>
                </GlassMenuRadioGroup>
              </GlassMenuSubContent>
            </GlassMenuSub>
            <GlassMenuItem onSelect={onOpenSystemDialog}>
              System integration
            </GlassMenuItem>
          </GlassMenuContent>
        </GlassMenu>
      </div>
    </div>
  );
});
