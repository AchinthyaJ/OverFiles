import { api } from "./ipc";
import { VIRTUAL_HOME } from "@/types/explorer";

// Start the IPC calls during module evaluation, before React constructs the UI.
async function loadStartup() {
  const sidebar = Promise.all([
    api.listMounts().catch(() => []),
    api.clipboardGet().catch(() => null),
    api.listUndoRecords().catch(() => []),
  ]);
  const [settings, cliPath, xdg] = await Promise.all([
    api.getSettings().catch(() => null),
    api.getInitialPath().catch(() => null),
    api.getXdgDirs().catch(() => null),
  ]);

  const general = settings?.general;
  const preferred = general?.startupLocation === "homeDirectory" ? xdg?.home
    : general?.startupLocation === "lastVisited" ? general.lastVisitedPath
    : general?.startupLocation === "custom" ? general.customStartupPath
    : null;
  const path = cliPath || preferred || VIRTUAL_HOME;
  const history = cliPath || path === VIRTUAL_HOME ? [path] : [VIRTUAL_HOME, path];
  return { settings, xdg, path, history, sidebar };
}

export const startup = loadStartup();
export type Startup = Awaited<typeof startup>;
