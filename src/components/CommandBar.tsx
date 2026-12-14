import { cloneElement, lazy, memo, Suspense, useState, type ReactElement, type ButtonHTMLAttributes } from "react";
import { StaticIcon as HugeiconsIcon } from "@/components/StaticIcon";
import { Add01Icon } from "@/lib/icons";
import { ArrowDataTransferVerticalIcon } from "@/lib/icons";
import { Copy01Icon } from "@/lib/icons";
import { Delete02Icon } from "@/lib/icons";
import { Edit02Icon } from "@/lib/icons";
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
  VIRTUAL_TRASH,
  type SortDir,
  type SortField,
  type ThemeMode,
  type ViewMode,
} from "@/types/explorer";

export interface CommandBarProps {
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
  onOpenSettings: () => void;
}

const loadMenu = () => import("./CommandMenu");
const Menu = lazy(loadMenu);

function MenuButton({ name, actions, children }: {
  name: "new" | "sort" | "view" | "more";
  actions: CommandBarProps;
  children: ReactElement<ButtonHTMLAttributes<HTMLButtonElement>>;
}) {
  const [activated, setActivated] = useState(false);
  const trigger = cloneElement(children, {
    "aria-haspopup": "menu",
    "aria-expanded": false,
    onPointerEnter: () => { void loadMenu(); },
    onFocus: () => { void loadMenu(); },
    onClick: () => setActivated(true),
    onKeyDown: (event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        setActivated(true);
      }
    },
  });
  if (!activated) return trigger;
  return (
    <Suspense fallback={trigger}>
      <Menu name={name} actions={actions}>{children}</Menu>
    </Suspense>
  );
}

export const CommandBar = memo(function CommandBar(props: CommandBarProps) {
  const {
    currentPath, isVirtual, selectionCount, hasClipboard, canUndo, undoLabel, viewMode,
    showDetailsPane, onCut, onCopy, onPaste, onRename, onSharePath, onTrash, onRestoreTrash,
    onEmptyTrash, onUndo, onViewChange, onToggleDetailsPane,
  } = props;
  const isTrash = currentPath === VIRTUAL_TRASH;

  return (
    <div className="flex h-10 shrink-0 items-center justify-between gap-2 px-3">
      <div className="flex min-w-0 items-center gap-2 overflow-x-auto py-1 [scrollbar-width:none]">
        {/* New Menu (40px md) */}
        <GlassButtonGroup
          size="md"
          material="tinted"
          aria-label="Create new"
          className="bg-white/80 dark:bg-white/12"
        >
          <MenuButton name="new" actions={props}>
            <GlassButtonGroupItem disabled={isVirtual}>
              <HugeiconsIcon icon={Add01Icon} className="size-[18px] text-neutral-700 dark:text-neutral-200" />
              <span>New</span>
            </GlassButtonGroupItem>
          </MenuButton>
        </GlassButtonGroup>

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
            style={
              viewMode === "details" || viewMode === "list"
                ? { backgroundColor: "color-mix(in srgb, var(--rf-accent) 18%, transparent)", color: "var(--rf-accent)" }
                : undefined
            }
          >
            <HugeiconsIcon icon={Menu01Icon} />
            <span className="hidden lg:inline">List</span>
          </GlassButtonGroupItem>
          <GlassButtonGroupItem
            aria-label="Grid view"
            title="Grid view"
            onClick={() => onViewChange("large")}
            style={
              viewMode === "large" || viewMode === "medium" || viewMode === "small"
                ? { backgroundColor: "color-mix(in srgb, var(--rf-accent) 18%, transparent)", color: "var(--rf-accent)" }
                : undefined
            }
          >
            <HugeiconsIcon icon={LayoutGridIcon} />
            <span className="hidden lg:inline">Grid</span>
          </GlassButtonGroupItem>
        </GlassButtonGroup>

        <GlassButtonGroup
          size="md"
          material="tinted"
          aria-label="Sort"
          className="bg-white/75 dark:bg-white/10"
        >
          <MenuButton name="sort" actions={props}>
            <GlassButtonGroupItem>
              <HugeiconsIcon icon={ArrowDataTransferVerticalIcon} />
              <span>Sort</span>
            </GlassButtonGroupItem>
          </MenuButton>
        </GlassButtonGroup>

        <GlassButtonGroup
          size="md"
          material="tinted"
          aria-label="View"
          className="bg-white/75 dark:bg-white/10"
        >
          <MenuButton name="view" actions={props}>
            <GlassButtonGroupItem>
              <HugeiconsIcon icon={LayoutGridIcon} />
              <span>View</span>
            </GlassButtonGroupItem>
          </MenuButton>
        </GlassButtonGroup>

        <GlassButton
          size="md"
          material="tinted"
          aria-label="Toggle details pane"
          onClick={onToggleDetailsPane}
          className={`w-10 !px-0 ${showDetailsPane ? "" : "bg-white/75 dark:bg-white/10"}`}
          style={
            showDetailsPane
              ? { backgroundColor: "color-mix(in srgb, var(--rf-accent) 18%, transparent)", color: "var(--rf-accent)" }
              : undefined
          }
        >
          <HugeiconsIcon icon={SidebarRight01Icon} />
        </GlassButton>

        <GlassButtonGroup
          size="md"
          material="tinted"
          aria-label="More options"
          className="bg-white/75 dark:bg-white/10"
        >
          <MenuButton name="more" actions={props}>
            <GlassButtonGroupItem aria-label="More options">
              <HugeiconsIcon icon={MoreHorizontalIcon} />
            </GlassButtonGroupItem>
          </MenuButton>
        </GlassButtonGroup>
      </div>
    </div>
  );
});
