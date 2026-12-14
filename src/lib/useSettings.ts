import { useCallback, useRef, useState } from "react";
import { api } from "@/lib/ipc";
import type { Settings } from "@/types/settings";

function deepMerge<T>(base: T, patch: Partial<T>): T {
  const next: T = { ...base };
  for (const key of Object.keys(patch) as (keyof T)[]) {
    const patchValue = patch[key];
    const baseValue = base[key];
    if (
      patchValue &&
      baseValue &&
      typeof patchValue === "object" &&
      typeof baseValue === "object" &&
      !Array.isArray(patchValue)
    ) {
      next[key] = deepMerge(baseValue, patchValue as Partial<typeof baseValue>);
    } else {
      next[key] = patchValue as T[keyof T];
    }
  }
  return next;
}

export function useSettings(initial: Settings | null) {
  const [settings, setSettings] = useState(initial);
  const settingsRef = useRef(initial);

  const update = useCallback(<K extends keyof Settings>(section: K, patch: Partial<Settings[K]>) => {
    const current = settingsRef.current;
    if (!current) return;
    // Hydrating saved preferences and no-op controls must not trigger fsync.
    const keys = Object.keys(patch) as (keyof Settings[K])[];
    if (keys.every((key) => Object.is(current[section][key], patch[key]))) return;
    const next: Settings = {
      ...current,
      [section]: deepMerge(current[section], patch),
    };
    settingsRef.current = next;
    setSettings(next);
    api.saveSettings(next).catch(() => {});
  }, []);

  const reset = useCallback(async () => {
    const next = await api.resetSettings();
    settingsRef.current = next;
    setSettings(next);
    return next;
  }, []);

  return { settings, update, reset };
}
