import type { PersistedState, SavedScenarioSlot } from "../types";
import { loadLocalSlots, parseImportedJson, saveLocalSlots } from "./storage";

interface TauriGlobal {
  core?: {
    invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
}

interface DesktopAppInfo {
  runtime: "tauri" | "web";
  appVersion: string;
  platform: string;
  storageDir?: string;
}

function getTauriInvoke(): (<T>(cmd: string, args?: Record<string, unknown>) => Promise<T>) | null {
  if (typeof window === "undefined") {
    return null;
  }
  const win = window as Window & {
    __TAURI__?: TauriGlobal;
    __TAURI_INTERNALS__?: { invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T> };
  };
  if (win.__TAURI__?.core?.invoke) {
    return win.__TAURI__.core.invoke;
  }
  if (win.__TAURI_INTERNALS__?.invoke) {
    return win.__TAURI_INTERNALS__.invoke;
  }
  return null;
}

export function isDesktopRuntime(): boolean {
  return getTauriInvoke() !== null;
}

export async function getDesktopInfo(): Promise<DesktopAppInfo> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return {
      runtime: "web",
      appVersion: "2.0.0-web",
      platform: typeof navigator !== "undefined" ? navigator.platform || "browser" : "browser",
    };
  }
  try {
    const info = await invoke<{ app_version: string; platform: string; storage_dir: string }>("get_app_info");
    return {
      runtime: "tauri",
      appVersion: info.app_version,
      platform: info.platform,
      storageDir: info.storage_dir,
    };
  } catch {
    return {
      runtime: "tauri",
      appVersion: "2.0.0-desktop",
      platform: "desktop",
    };
  }
}

export async function listSavedScenarioSlots(): Promise<SavedScenarioSlot[]> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return loadLocalSlots();
  }
  try {
    const rawItems = await invoke<string[]>("list_saved_scenarios");
    const slots: SavedScenarioSlot[] = [];
    for (const raw of rawItems) {
      try {
        const parsed = JSON.parse(raw) as SavedScenarioSlot;
        if (parsed?.id && parsed?.state) {
          slots.push(parsed);
        }
      } catch {
        // Skip malformed slot files
      }
    }
    return slots.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } catch {
    return loadLocalSlots();
  }
}

export async function saveScenarioSlot(slot: SavedScenarioSlot): Promise<SavedScenarioSlot[]> {
  const invoke = getTauriInvoke();
  if (invoke) {
    try {
      await invoke("save_scenario_slot", {
        id: slot.id,
        payloadJson: JSON.stringify(slot, null, 2),
      });
      return listSavedScenarioSlots();
    } catch {
      // Fallback to localStorage if desktop IO fails
    }
  }
  const existing = loadLocalSlots().filter((item) => item.id !== slot.id);
  const next = [slot, ...existing].slice(0, 24);
  saveLocalSlots(next);
  return next;
}

export async function deleteScenarioSlot(id: string): Promise<SavedScenarioSlot[]> {
  const invoke = getTauriInvoke();
  if (invoke) {
    try {
      await invoke("delete_scenario_slot", { id });
      return listSavedScenarioSlots();
    } catch {
      // Fallback
    }
  }
  const next = loadLocalSlots().filter((item) => item.id !== id);
  saveLocalSlots(next);
  return next;
}

export async function exportScenarioJson(
  defaultFilename: string,
  jsonContent: string,
): Promise<{ saved: boolean; message: string }> {
  const invoke = getTauriInvoke();
  if (invoke) {
    try {
      const savedPath = await invoke<string | null>("export_json_file", {
        defaultName: defaultFilename,
        content: jsonContent,
      });
      if (!savedPath) {
        return { saved: false, message: "已取消导出" };
      }
      return { saved: true, message: `已导出至 ${savedPath}` };
    } catch (error) {
      return {
        saved: false,
        message: error instanceof Error ? error.message : "桌面端导出失败",
      };
    }
  }

  const blob = new Blob([jsonContent], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = defaultFilename;
  anchor.click();
  URL.revokeObjectURL(url);
  return { saved: true, message: `已下载 ${defaultFilename}` };
}

export async function importScenarioJsonDesktop(): Promise<PersistedState | null> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return null;
  }
  const content = await invoke<string | null>("import_json_file");
  if (!content) {
    return null;
  }
  return parseImportedJson(content);
}
