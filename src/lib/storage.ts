import { createScenario, getDefaultVehicleSpec } from "./scenarios";
import type {
  CameraMode,
  ControlScheme,
  OverlayOptions,
  PersistedState,
  SavedScenarioSlot,
  ScenarioTemplateId,
  VehicleSpec,
} from "../types";

const STORAGE_KEY = "parking-simulator-state-v2";
const SLOTS_STORAGE_KEY = "parking-simulator-saved-slots-v2";
export const STORAGE_VERSION = 8;

export const defaultOverlayOptions: OverlayOptions = {
  showPrediction: true,
  showSweptEnvelope: true,
  showRadar: true,
  showClearanceLines: true,
  showPillars: true,
  showIcr: false,
  showTargetGuide: true,
  includeMirrors: false,
};

function coerceVehicleSpec(input: unknown): VehicleSpec {
  const fallback = getDefaultVehicleSpec();
  if (!input || typeof input !== "object") {
    return fallback;
  }

  const candidate = input as Partial<VehicleSpec>;
  return {
    ...fallback,
    ...candidate,
  };
}

function coerceControlScheme(input: unknown): ControlScheme {
  if (input === "vehicle" || input === "screen-smart" || input === "rotation-gear") {
    return input;
  }
  return "vehicle";
}

function coerceCameraMode(input: unknown): CameraMode {
  if (input === "fixed" || input === "head-up") {
    return input;
  }
  return "fixed";
}

function coerceOverlays(input: unknown): OverlayOptions {
  if (!input || typeof input !== "object") {
    return { ...defaultOverlayOptions };
  }
  return {
    ...defaultOverlayOptions,
    ...(input as Partial<OverlayOptions>),
  };
}

function normalizeTemplateId(rawId?: string): ScenarioTemplateId {
  if (rawId === "garage-bay") {
    return "garage-reverse";
  }
  const validIds: ScenarioTemplateId[] = [
    "garage-reverse",
    "parallel-parking",
    "angled-parking",
    "narrow-turn-avoidance",
    "slalom-avoidance",
    "custom-sandbox",
  ];
  if (rawId && validIds.includes(rawId as ScenarioTemplateId)) {
    return rawId as ScenarioTemplateId;
  }
  return "garage-reverse";
}

export function migratePersistedState(raw: unknown): PersistedState | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  const parsed = raw as Partial<PersistedState> & {
    scenario?: { templateId?: string; layout?: PersistedState["scenario"]["layout"] };
  };
  const templateId = normalizeTemplateId(parsed.scenario?.templateId);
  const scenario = createScenario(templateId, parsed.scenario?.layout);
  const vehicleSpec = coerceVehicleSpec(parsed.vehicleSpec);

  return {
    version: STORAGE_VERSION,
    vehicleSpec,
    scenario,
    currentPose: scenario.vehicleStart,
    history: [],
    driveMode: parsed.driveMode ?? "smooth",
    controlScheme: coerceControlScheme(parsed.controlScheme),
    cameraMode: coerceCameraMode(parsed.cameraMode),
    overlays: coerceOverlays(parsed.overlays),
  };
}

export function loadPersistedState(): PersistedState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as PersistedState;
    if (parsed.version === STORAGE_VERSION && parsed.scenario?.templateId && Array.isArray(parsed.scenario.obstacles)) {
      return {
        ...parsed,
        vehicleSpec: coerceVehicleSpec(parsed.vehicleSpec),
        overlays: coerceOverlays(parsed.overlays),
        driveMode: parsed.driveMode ?? "smooth",
        controlScheme: coerceControlScheme(parsed.controlScheme),
        cameraMode: coerceCameraMode(parsed.cameraMode),
      };
    }
    return migratePersistedState(parsed);
  } catch {
    return null;
  }
}

export function savePersistedState(state: PersistedState): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...state,
        version: STORAGE_VERSION,
      }),
    );
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function clearPersistedState(): void {
  window.localStorage.removeItem(STORAGE_KEY);
}

export function toExportPayload(state: PersistedState): string {
  return JSON.stringify(
    {
      ...state,
      version: STORAGE_VERSION,
    },
    null,
    2,
  );
}

export function parseImportedJson(text: string): PersistedState {
  const parsed = JSON.parse(text) as PersistedState;
  if (parsed.version === STORAGE_VERSION && parsed.scenario?.obstacles) {
    return {
      ...parsed,
      vehicleSpec: coerceVehicleSpec(parsed.vehicleSpec),
      overlays: coerceOverlays(parsed.overlays),
      driveMode: parsed.driveMode ?? "smooth",
      controlScheme: coerceControlScheme(parsed.controlScheme),
      cameraMode: coerceCameraMode(parsed.cameraMode),
    };
  }
  const migrated = migratePersistedState(parsed);
  if (!migrated) {
    throw new Error("无法识别的 JSON 配置文件格式。");
  }
  return migrated;
}

export async function fromImportFile(file: File): Promise<PersistedState> {
  const text = await file.text();
  return parseImportedJson(text);
}

export function loadLocalSlots(): SavedScenarioSlot[] {
  try {
    const raw = window.localStorage.getItem(SLOTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedScenarioSlot[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalSlots(slots: SavedScenarioSlot[]): void {
  try {
    window.localStorage.setItem(SLOTS_STORAGE_KEY, JSON.stringify(slots));
  } catch {
    // Ignore quota errors
  }
}
