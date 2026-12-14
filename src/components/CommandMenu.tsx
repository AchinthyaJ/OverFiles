import type { ReactElement } from "react";
import { StaticIcon as HugeiconsIcon } from "@/components/StaticIcon";
import { FileAddIcon, FolderAddIcon } from "@/lib/icons";
import type { SortDir, SortField, ThemeMode, ViewMode } from "@/types/explorer";
import type { CommandBarProps } from "./CommandBar";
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

export default function CommandMenu({ name, actions, children }: {
  name: "new" | "sort" | "view" | "more";
  actions: CommandBarProps;
  children: ReactElement;
}) {
  const {
    selectionCount, viewMode, sortField, sortDir, showHidden, showDetailsPane, theme,
    onNewFolder, onNewFile, onSortFieldChange, onSortDirChange, onViewChange,
    onToggleHidden, onToggleDetailsPane, onSelectAll, onInvertSelection, onOpenProperties,
    onThemeChange, onOpenSystemDialog, onOpenSettings,
  } = actions;

  return (
    <GlassMenu tempo="quick" defaultOpen>
      <GlassMenuTrigger asChild>{children}</GlassMenuTrigger>
      {name === "new" && (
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
      )}
      {name === "sort" && (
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
      )}
      {name === "view" && (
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
      )}
      {name === "more" && (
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
          <GlassMenuSeparator />
          <GlassMenuItem onSelect={onOpenSettings}>
            Settings…
            <GlassMenuShortcut>Ctrl+,</GlassMenuShortcut>
          </GlassMenuItem>
        </GlassMenuContent>
      )}
    </GlassMenu>
  );
}
