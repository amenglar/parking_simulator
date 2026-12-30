import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RadarDiagram } from "./components/RadarDiagram";
import { SimulationCanvas } from "./components/SimulationCanvas";
import { SteeringWheelControl } from "./components/SteeringWheelControl";
import {
  deleteScenarioSlot,
  exportScenarioJson,
  getDesktopInfo,
  importScenarioJsonDesktop,
  isDesktopRuntime,
  listSavedScenarioSlots,
  saveScenarioSlot,
} from "./lib/desktop";
import {
  CONTROL_SCHEMES,
  computeScreenSmartControl,
  computeSnapViewAngleDeg,
  getControlHint,
  getControlSchemeInfo,
  slewSteering,
} from "./lib/controls";
import { clamp, degToRad, normalizeAngle, radToDeg, turningMetrics } from "./lib/geometry";
import { createScenario, getDefaultVehicleSpec, scenarioTemplates, vehiclePresets } from "./lib/scenarios";
import {
  computePredictiveArc,
  computeRadarSectors,
  computeTopClearances,
  evaluateGoal,
  evaluatePose,
  rebuildHistoryEvaluation,
  scenarioCollisionSummary,
  simulateStep,
} from "./lib/simulation";
import {
  STORAGE_VERSION,
  clearPersistedState,
  defaultOverlayOptions,
  fromImportFile,
  loadPersistedState,
  savePersistedState,
  toExportPayload,
} from "./lib/storage";
import type {
  CameraMode,
  ControlAction,
  ControlScheme,
  DriveMode,
  Obstacle,
  OverlayOptions,
  PersistedState,
  SavedScenarioSlot,
  Scenario,
  ScenarioLayout,
  ScenarioTemplateId,
  SimulationStep,
  VehiclePose,
  VehicleSpec,
} from "./types";

type InspectorTab = "coach" | "scene" | "vehicle" | "replay";

function createDefaultState(): PersistedState {
  const vehicleSpec = getDefaultVehicleSpec();
  const scenario = createScenario("garage-reverse");
  return {
    version: STORAGE_VERSION,
    vehicleSpec,
    scenario,
    currentPose: scenario.vehicleStart,
    history: [],
    driveMode: "smooth",
    controlScheme: "vehicle",
    cameraMode: "fixed",
    overlays: { ...defaultOverlayOptions },
  };
}

function syncVehicleSpec(nextSpec: VehicleSpec, changedKey: keyof VehicleSpec): VehicleSpec {
  if (changedKey === "length") {
    const frontOverhang = Math.max(0.2, nextSpec.length - nextSpec.wheelbase - nextSpec.rearOverhang);
    return {
      ...nextSpec,
      frontOverhang: Number(frontOverhang.toFixed(2)),
      length: Number((nextSpec.wheelbase + nextSpec.rearOverhang + frontOverhang).toFixed(2)),
    };
  }
  if (changedKey === "wheelbase" || changedKey === "frontOverhang" || changedKey === "rearOverhang") {
    return {
      ...nextSpec,
      length: Number((nextSpec.wheelbase + nextSpec.frontOverhang + nextSpec.rearOverhang).toFixed(2)),
    };
  }
  return nextSpec;
}

function formatDistance(value: number): string {
  if (!Number.isFinite(value)) return "--";
  return `${value.toFixed(2)} m`;
}

function formatActionLabel(action: SimulationStep["action"]): string {
  switch (action) {
    case "forward":
      return "前进";
    case "reverse":
      return "倒车";
    case "steer-left":
      return "左打轮";
    case "steer-right":
      return "右打轮";
    case "steer-center":
      return "回正";
  }
}

export default function App() {
  const persisted = useMemo(() => loadPersistedState() ?? createDefaultState(), []);
  const [vehicleSpec, setVehicleSpec] = useState<VehicleSpec>(persisted.vehicleSpec);
  const [scenario, setScenario] = useState<Scenario>(persisted.scenario);
  const [currentPose, setCurrentPose] = useState<VehiclePose>(persisted.currentPose);
  const [history, setHistory] = useState<SimulationStep[]>(persisted.history);
  const [driveMode, setDriveMode] = useState<DriveMode>(persisted.driveMode ?? "smooth");
  const [controlScheme, setControlScheme] = useState<ControlScheme>(persisted.controlScheme ?? "vehicle");
  const [cameraMode, setCameraMode] = useState<CameraMode>(persisted.cameraMode ?? "fixed");
  const [manualViewAngleDeg, setManualViewAngleDeg] = useState<number>(0);
  const [targetCommandAngle, setTargetCommandAngle] = useState<number | null>(null);
  const [overlays, setOverlays] = useState<OverlayOptions>(persisted.overlays ?? { ...defaultOverlayOptions });
  const [activeGear, setActiveGear] = useState<"D" | "R">("R");
  const [activeTab, setActiveTab] = useState<InspectorTab>("coach");
  const [selectedObstacleId, setSelectedObstacleId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>(() =>
    getControlHint(persisted.controlScheme ?? "vehicle", persisted.driveMode ?? "smooth"),
  );
  const [importError, setImportError] = useState<string>("");
  const [savedSlots, setSavedSlots] = useState<SavedScenarioSlot[]>([]);
  const [slotNameInput, setSlotNameInput] = useState<string>("");
  const [desktopBadge, setDesktopBadge] = useState<string>(isDesktopRuntime() ? "Tauri 桌面版" : "Web 模式");

  // Replay state
  const [replayIndex, setReplayIndex] = useState<number | null>(null);
  const [isReplaying, setIsReplaying] = useState<boolean>(false);

  const importRef = useRef<HTMLInputElement | null>(null);
  const heldKeysRef = useRef<Set<string>>(new Set());
  const smoothAccumDistRef = useRef<number>(0);
  const smoothSamplesRef = useRef<VehiclePose[]>([]);
  const smoothDirRef = useRef<"forward" | "reverse" | null>(null);

  // Latest-state refs so keyboard / RAF loops never re-bind on every pose change
  const poseRef = useRef(currentPose);
  const scenarioRef = useRef(scenario);
  const specRef = useRef(vehicleSpec);
  const overlaysRef = useRef(overlays);
  const driveModeRef = useRef(driveMode);
  const controlSchemeRef = useRef(controlScheme);
  const cameraModeRef = useRef(cameraMode);
  const manualViewAngleRef = useRef(manualViewAngleDeg);
  const activeGearRef = useRef(activeGear);
  const replayIndexRef = useRef(replayIndex);

  poseRef.current = currentPose;
  scenarioRef.current = scenario;
  specRef.current = vehicleSpec;
  overlaysRef.current = overlays;
  driveModeRef.current = driveMode;
  controlSchemeRef.current = controlScheme;
  cameraModeRef.current = cameraMode;
  manualViewAngleRef.current = manualViewAngleDeg;
  activeGearRef.current = activeGear;
  replayIndexRef.current = replayIndex;

  // Load desktop metadata & saved slots on mount
  useEffect(() => {
    void getDesktopInfo().then((info) => {
      setDesktopBadge(info.runtime === "tauri" ? `Tauri Desktop · ${info.platform}` : "Web 浏览器模式");
    });
    void listSavedScenarioSlots().then(setSavedSlots);
  }, []);

  // Persist working state
  useEffect(() => {
    savePersistedState({
      version: STORAGE_VERSION,
      vehicleSpec,
      scenario,
      currentPose,
      history,
      driveMode,
      controlScheme,
      cameraMode,
      overlays,
    });
  }, [cameraMode, controlScheme, currentPose, driveMode, history, overlays, scenario, vehicleSpec]);

  // Display pose switches to replay pose when scrubbing history
  const displayPose = useMemo<VehiclePose>(() => {
    if (replayIndex === null) return currentPose;
    if (replayIndex <= 0) return scenario.vehicleStart;
    return history[replayIndex - 1]?.pose ?? currentPose;
  }, [currentPose, history, replayIndex, scenario.vehicleStart]);

  const displayHistory = useMemo<SimulationStep[]>(() => {
    if (replayIndex === null) return history;
    return history.slice(0, replayIndex);
  }, [history, replayIndex]);

  const currentClearance = useMemo(
    () => evaluatePose(vehicleSpec, displayPose, scenario.obstacles, overlays.includeMirrors),
    [displayPose, overlays.includeMirrors, scenario.obstacles, vehicleSpec],
  );

  const highlightedClearances = useMemo(
    () => computeTopClearances(vehicleSpec, displayPose, scenario.obstacles, 3, overlays.includeMirrors),
    [displayPose, overlays.includeMirrors, scenario.obstacles, vehicleSpec],
  );

  const radarReadings = useMemo(
    () => computeRadarSectors(vehicleSpec, displayPose, scenario.obstacles, overlays.includeMirrors),
    [displayPose, overlays.includeMirrors, scenario.obstacles, vehicleSpec],
  );

  const predictiveArc = useMemo(() => {
    if (!overlays.showPrediction && !overlays.showIcr) return null;
    return computePredictiveArc(
      displayPose,
      vehicleSpec,
      scenario.obstacles,
      activeGear === "D" ? "forward" : "reverse",
      3.4,
      overlays.includeMirrors,
    );
  }, [activeGear, displayPose, overlays.includeMirrors, overlays.showIcr, overlays.showPrediction, scenario.obstacles, vehicleSpec]);

  const goalEval = useMemo(
    () => evaluateGoal(vehicleSpec, displayPose, scenario, displayHistory, overlays.includeMirrors),
    [displayHistory, displayPose, overlays.includeMirrors, scenario, vehicleSpec],
  );

  const collisionSummary = useMemo(() => scenarioCollisionSummary(history), [history]);
  const carTurningMetrics = useMemo(() => turningMetrics(vehicleSpec), [vehicleSpec]);

  const selectedObstacle = useMemo(
    () => scenario.obstacles.find((obstacle) => obstacle.id === selectedObstacleId) ?? null,
    [scenario.obstacles, selectedObstacleId],
  );

  const matchedPresetId = vehiclePresets.find((preset) => preset.spec.id === vehicleSpec.id)?.id ?? "custom";

  const exitReplay = useCallback(() => {
    setIsReplaying(false);
    setReplayIndex(null);
  }, []);

  const resetSimulation = useCallback(
    (nextScenario = scenarioRef.current, nextPose = nextScenario.vehicleStart) => {
      exitReplay();
      smoothAccumDistRef.current = 0;
      smoothSamplesRef.current = [];
      smoothDirRef.current = null;
      setHistory([]);
      setCurrentPose(nextPose);
    },
    [exitReplay],
  );

  const applyScenario = useCallback(
    (nextScenario: Scenario, keepPose = false) => {
      exitReplay();
      setScenario(nextScenario);
      setSelectedObstacleId((current) =>
        nextScenario.obstacles.some((obstacle) => obstacle.id === current) ? current : null,
      );
      if (!keepPose) {
        resetSimulation(nextScenario, nextScenario.vehicleStart);
      }
    },
    [exitReplay, resetSimulation],
  );

  const handleTemplateChange = useCallback(
    (templateId: ScenarioTemplateId) => {
      const next = createScenario(templateId);
      const nextGear = templateId === "garage-reverse" || templateId === "parallel-parking" ? "R" : "D";
      activeGearRef.current = nextGear;
      setActiveGear(nextGear);
      setManualViewAngleDeg(0);
      applyScenario(next);
      setStatusMessage(`已切换至「${next.name}」`);
    },
    [applyScenario],
  );

  const handleToggleGear = useCallback(() => {
    const nextGear: "D" | "R" = activeGearRef.current === "D" ? "R" : "D";
    activeGearRef.current = nextGear;
    setActiveGear(nextGear);
    setStatusMessage(nextGear === "D" ? "已切至 D 前进挡" : "已切至 R 倒车挡");
  }, []);

  const handleControlSchemeChange = useCallback((nextScheme: ControlScheme) => {
    heldKeysRef.current.clear();
    setTargetCommandAngle(null);
    controlSchemeRef.current = nextScheme;
    setControlScheme(nextScheme);
    const info = getControlSchemeInfo(nextScheme);
    setStatusMessage(`已切换「${info.label}」：${info.shortDesc}`);
  }, []);

  const handleCameraModeChange = useCallback((nextMode: CameraMode) => {
    cameraModeRef.current = nextMode;
    setCameraMode(nextMode);
    if (nextMode === "head-up") {
      setStatusMessage("已切换「车头朝上」跟随视角：车头始终朝上，按 V 可切回固定俯视");
    } else {
      setStatusMessage("已切换「固定俯视」视角：可用 [ / ] 或画布右下角按 90° 旋转");
    }
  }, []);

  const handleToggleCameraMode = useCallback(() => {
    handleCameraModeChange(cameraModeRef.current === "head-up" ? "fixed" : "head-up");
  }, [handleCameraModeChange]);

  const handleRotateView = useCallback((deltaDeg: number) => {
    if (cameraModeRef.current === "head-up") {
      cameraModeRef.current = "fixed";
      setCameraMode("fixed");
    }
    setManualViewAngleDeg((prev) => {
      const next = (((prev + deltaDeg) % 360) + 360) % 360;
      manualViewAngleRef.current = next;
      setStatusMessage(next === 0 ? "画布已恢复默认北向上视角 (0°)" : `画布视角已旋转至 ${next}°`);
      return next;
    });
  }, []);

  const handleSnapViewToVehicle = useCallback(() => {
    const snapped = computeSnapViewAngleDeg(poseRef.current.heading);
    cameraModeRef.current = "fixed";
    setCameraMode("fixed");
    manualViewAngleRef.current = snapped;
    setManualViewAngleDeg(snapped);
    setStatusMessage(`已按当前车头朝向对齐画布视角（${snapped}°，静态不跟随）`);
  }, []);

  const handleAction = useCallback(
    (action: ControlAction) => {
      exitReplay();
      if (action === "reset") {
        resetSimulation();
        setStatusMessage("已重置车辆到起始位置");
        return;
      }
      if (action === "forward") {
        activeGearRef.current = "D";
        setActiveGear("D");
      }
      if (action === "reverse") {
        activeGearRef.current = "R";
        setActiveGear("R");
      }

      const step = simulateStep(
        action,
        poseRef.current,
        specRef.current,
        scenarioRef.current,
        undefined,
        overlaysRef.current.includeMirrors,
      );
      poseRef.current = step.pose;
      setCurrentPose(step.pose);
      setHistory((current) => [...current, step]);
      if (step.collided) {
        setStatusMessage(`发生刮蹭：${step.clearance.obstacleName ?? "障碍物"}，可按 Backspace 撤销`);
      }
    },
    [exitReplay, resetSimulation],
  );

  const handleUndo = useCallback(() => {
    exitReplay();
    setHistory((current) => {
      if (current.length === 0) {
        setCurrentPose(scenarioRef.current.vehicleStart);
        setStatusMessage("已在起点位置");
        return [];
      }
      const nextHistory = current.slice(0, -1);
      const nextPose = nextHistory[nextHistory.length - 1]?.pose ?? scenarioRef.current.vehicleStart;
      poseRef.current = nextPose;
      setCurrentPose(nextPose);
      setStatusMessage(`已撤销一步（剩余 ${nextHistory.length} 步）`);
      return nextHistory;
    });
  }, [exitReplay]);

  const handleDirectSteering = useCallback(
    (nextDeg: number) => {
      exitReplay();
      const clamped = clamp(nextDeg, -specRef.current.maxSteeringDeg, specRef.current.maxSteeringDeg);
      const nextPose = { ...poseRef.current, steeringDeg: clamped };
      poseRef.current = nextPose;
      setCurrentPose(nextPose);
    },
    [exitReplay],
  );

  // Smooth RAF driving loop & unified keyboard handler (zero re-bind jank)
  const targetCommandAngleRef = useRef<number | null>(null);
  targetCommandAngleRef.current = targetCommandAngle;

  useEffect(() => {
    let rafId: number | null = null;
    let lastTimestamp = performance.now();

    function shouldIgnoreKeyboard(target: EventTarget | null): boolean {
      if (!(target instanceof HTMLElement)) return false;
      return (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable
      );
    }

    function setCommandAngleIfChanged(nextAngle: number | null): void {
      const prev = targetCommandAngleRef.current;
      if (prev === nextAngle) return;
      if (prev !== null && nextAngle !== null && Math.abs(prev - nextAngle) < 1e-4) return;
      targetCommandAngleRef.current = nextAngle;
      setTargetCommandAngle(nextAngle);
    }

    function getActiveViewRotationRad(pose: VehiclePose): number {
      return cameraModeRef.current === "head-up"
        ? normalizeAngle(Math.PI / 2 - pose.heading)
        : degToRad(manualViewAngleRef.current);
    }

    function readScreenDirectionInput(keys: Set<string>): { inputX: number; inputY: number } {
      const inputX =
        (keys.has("arrowright") || keys.has("d") ? 1 : 0) - (keys.has("arrowleft") || keys.has("a") ? 1 : 0);
      const inputY =
        (keys.has("arrowup") || keys.has("w") ? 1 : 0) - (keys.has("arrowdown") || keys.has("s") ? 1 : 0);
      return { inputX, inputY };
    }

    function clearMotionKeys(keys: Set<string>): void {
      for (const k of ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", " "]) {
        keys.delete(k);
      }
      setCommandAngleIfChanged(null);
    }

    function commitSmoothSegment(finalPose: VehiclePose, collided: boolean): void {
      const dir = smoothDirRef.current;
      if (!dir || smoothSamplesRef.current.length === 0) return;
      const clearance = evaluatePose(
        specRef.current,
        finalPose,
        scenarioRef.current.obstacles,
        overlaysRef.current.includeMirrors,
      );
      const step: SimulationStep = {
        id: `${dir}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        action: dir,
        pose: finalPose,
        samples: [...smoothSamplesRef.current],
        collided: collided || clearance.collided,
        clearance,
        distanceDelta: dir === "forward" ? smoothAccumDistRef.current : -smoothAccumDistRef.current,
      };
      setHistory((prev) => [...prev, step]);
      smoothAccumDistRef.current = 0;
      smoothSamplesRef.current = [];
    }

    function tick(now: number): void {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTimestamp) / 1000));
      lastTimestamp = now;

      const keys = heldKeysRef.current;
      if (driveModeRef.current === "smooth" && keys.size > 0 && replayIndexRef.current === null) {
        const creep = keys.has("shift");
        const steerRate = creep ? 28 : 56; // deg/sec
        const smartSteerRate = creep ? 95 : 185; // deg/sec
        const fwdSpeed = creep ? 0.95 : 2.25; // m/sec
        const revSpeed = creep ? 0.8 : 1.75; // m/sec

        let pose = poseRef.current;
        let poseChanged = false;
        let driveDir: "forward" | "reverse" | null = null;
        const scheme = controlSchemeRef.current;

        if (scheme === "screen-smart") {
          const { inputX, inputY } = readScreenDirectionInput(keys);
          if (inputX !== 0 || inputY !== 0) {
            const cmd = computeScreenSmartControl(
              inputX,
              inputY,
              pose,
              getActiveViewRotationRad(pose),
              activeGearRef.current,
              specRef.current.maxSteeringDeg,
            );
            if (cmd) {
              setCommandAngleIfChanged(cmd.targetWorldAngle);
              const nextSteer = slewSteering(pose.steeringDeg, cmd.targetSteeringDeg, smartSteerRate, dt);
              if (Math.abs(nextSteer - pose.steeringDeg) > 1e-4) {
                pose = { ...pose, steeringDeg: nextSteer };
                poseChanged = true;
              }
              driveDir = cmd.direction;
            }
          } else {
            setCommandAngleIfChanged(null);
            // Allow manual Q/E steering fine-tuning when no direction key is held
            const leftHeld = keys.has("q");
            const rightHeld = keys.has("e");
            if (leftHeld !== rightHeld) {
              const delta = (leftHeld ? 1 : -1) * steerRate * dt;
              pose = {
                ...pose,
                steeringDeg: clamp(
                  pose.steeringDeg + delta,
                  -specRef.current.maxSteeringDeg,
                  specRef.current.maxSteeringDeg,
                ),
              };
              poseChanged = true;
            }
          }
        } else if (scheme === "rotation-gear") {
          setCommandAngleIfChanged(null);
          const leftHeld = keys.has("q") || keys.has("a") || keys.has("arrowleft");
          const rightHeld = keys.has("e") || keys.has("d") || keys.has("arrowright");
          if (leftHeld !== rightHeld) {
            const delta = (leftHeld ? 1 : -1) * steerRate * dt;
            pose = {
              ...pose,
              steeringDeg: clamp(
                pose.steeringDeg + delta,
                -specRef.current.maxSteeringDeg,
                specRef.current.maxSteeringDeg,
              ),
            };
            poseChanged = true;
          }

          const throttleHeld = keys.has(" ") || keys.has("w") || keys.has("arrowup");
          const counterThrottleHeld = keys.has("s") || keys.has("arrowdown");
          if (throttleHeld !== counterThrottleHeld) {
            const gearForward = activeGearRef.current === "D";
            if (throttleHeld) {
              driveDir = gearForward ? "forward" : "reverse";
            } else {
              driveDir = gearForward ? "reverse" : "forward";
            }
          }
        } else {
          // Classic vehicle-local scheme
          setCommandAngleIfChanged(null);
          const leftHeld = keys.has("a") || keys.has("arrowleft") || keys.has("q");
          const rightHeld = keys.has("d") || keys.has("arrowright") || keys.has("e");
          if (leftHeld && !rightHeld) {
            pose = {
              ...pose,
              steeringDeg: clamp(
                pose.steeringDeg + steerRate * dt,
                -specRef.current.maxSteeringDeg,
                specRef.current.maxSteeringDeg,
              ),
            };
            poseChanged = true;
          } else if (rightHeld && !leftHeld) {
            pose = {
              ...pose,
              steeringDeg: clamp(
                pose.steeringDeg - steerRate * dt,
                -specRef.current.maxSteeringDeg,
                specRef.current.maxSteeringDeg,
              ),
            };
            poseChanged = true;
          }

          const fwdHeld = keys.has("w") || keys.has("arrowup");
          const revHeld = keys.has("s") || keys.has("arrowdown");
          if (fwdHeld !== revHeld) {
            driveDir = fwdHeld ? "forward" : "reverse";
          }
        }

        if (driveDir) {
          if (smoothDirRef.current && smoothDirRef.current !== driveDir) {
            commitSmoothSegment(pose, false);
          }
          smoothDirRef.current = driveDir;
          if (scheme !== "rotation-gear") {
            const nextGear: "D" | "R" = driveDir === "forward" ? "D" : "R";
            if (activeGearRef.current !== nextGear) {
              activeGearRef.current = nextGear;
              setActiveGear(nextGear);
            }
          }

          const moveDist = (driveDir === "forward" ? fwdSpeed : revSpeed) * dt;
          const stepRes = simulateStep(
            driveDir,
            pose,
            specRef.current,
            scenarioRef.current,
            moveDist,
            overlaysRef.current.includeMirrors,
          );
          pose = stepRes.pose;
          poseChanged = true;
          smoothAccumDistRef.current += moveDist;
          smoothSamplesRef.current.push(pose);

          if (stepRes.collided) {
            commitSmoothSegment(pose, true);
            setStatusMessage(`已触发碰撞停止：${stepRes.clearance.obstacleName ?? "障碍物"}（Backspace 可撤销）`);
            clearMotionKeys(keys);
          } else if (smoothAccumDistRef.current >= 0.34) {
            commitSmoothSegment(pose, false);
          }
        } else if (smoothSamplesRef.current.length > 0) {
          commitSmoothSegment(pose, false);
          smoothDirRef.current = null;
        }

        if (poseChanged) {
          poseRef.current = pose;
          setCurrentPose(pose);
        }
      }

      if (keys.size > 0 && driveModeRef.current === "smooth") {
        rafId = window.requestAnimationFrame(tick);
      } else {
        setCommandAngleIfChanged(null);
        if (smoothSamplesRef.current.length > 0) {
          commitSmoothSegment(poseRef.current, false);
          smoothDirRef.current = null;
        }
        rafId = null;
      }
    }

    function ensureSmoothLoop(): void {
      if (rafId !== null) return;
      lastTimestamp = performance.now();
      rafId = window.requestAnimationFrame(tick);
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (shouldIgnoreKeyboard(event.target)) return;
      const rawKey = event.key.toLowerCase();
      const key = rawKey === "spacebar" ? " " : rawKey;
      const scheme = controlSchemeRef.current;

      // Global camera & utility hotkeys
      if (key === "v") {
        event.preventDefault();
        handleToggleCameraMode();
        return;
      }
      if (key === "[") {
        event.preventDefault();
        handleRotateView(90);
        return;
      }
      if (key === "]") {
        event.preventDefault();
        handleRotateView(-90);
        return;
      }
      if (key === "backspace") {
        event.preventDefault();
        handleUndo();
        return;
      }
      if (key === "r") {
        event.preventDefault();
        handleAction("reset");
        return;
      }

      // Gear shift hotkey (rotation-gear uses F/Tab; screen-smart also allows F)
      if ((scheme === "rotation-gear" && (key === "f" || key === "tab")) || (scheme === "screen-smart" && key === "f")) {
        event.preventDefault();
        handleToggleGear();
        return;
      }

      // Center steering hotkey (C in rotation-gear, Space in vehicle / screen-smart)
      if ((scheme === "rotation-gear" && key === "c") || (scheme !== "rotation-gear" && key === " ")) {
        event.preventDefault();
        if (driveModeRef.current === "smooth") {
          handleDirectSteering(0);
          setStatusMessage("方向已快速回正");
        } else {
          handleAction("steer-center");
        }
        return;
      }

      // Driving keys per scheme
      const isArrowOrWasd = ["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d"].includes(key);
      const isSteerQE = key === "q" || key === "e";
      const isRotationThrottle = scheme === "rotation-gear" && key === " ";

      if (isArrowOrWasd || isSteerQE || isRotationThrottle || key === "shift") {
        if (key !== "shift") event.preventDefault();

        if (driveModeRef.current === "smooth") {
          heldKeysRef.current.add(key);
          ensureSmoothLoop();
          return;
        }

        // Step mode dispatch
        if (key === "shift") return;

        if (scheme === "screen-smart") {
          if (isArrowOrWasd) {
            heldKeysRef.current.add(key);
            const { inputX, inputY } = readScreenDirectionInput(heldKeysRef.current);
            const cmd = computeScreenSmartControl(
              inputX,
              inputY,
              poseRef.current,
              getActiveViewRotationRad(poseRef.current),
              activeGearRef.current,
              specRef.current.maxSteeringDeg,
            );
            if (cmd) {
              setCommandAngleIfChanged(cmd.targetWorldAngle);
              poseRef.current = { ...poseRef.current, steeringDeg: cmd.targetSteeringDeg };
              handleAction(cmd.direction);
            }
          } else if (key === "q") {
            handleAction("steer-left");
          } else if (key === "e") {
            handleAction("steer-right");
          }
        } else if (scheme === "rotation-gear") {
          if (key === "q" || key === "a" || key === "arrowleft") {
            handleAction("steer-left");
          } else if (key === "e" || key === "d" || key === "arrowright") {
            handleAction("steer-right");
          } else if (key === " " || key === "w" || key === "arrowup") {
            handleAction(activeGearRef.current === "D" ? "forward" : "reverse");
          } else if (key === "s" || key === "arrowdown") {
            handleAction(activeGearRef.current === "D" ? "reverse" : "forward");
          }
        } else {
          if (key === "arrowup" || key === "w") handleAction("forward");
          else if (key === "arrowdown" || key === "s") handleAction("reverse");
          else if (key === "arrowleft" || key === "a" || key === "q") handleAction("steer-left");
          else if (key === "arrowright" || key === "d" || key === "e") handleAction("steer-right");
        }
      }
    }

    function handleKeyUp(event: KeyboardEvent): void {
      const rawKey = event.key.toLowerCase();
      const key = rawKey === "spacebar" ? " " : rawKey;
      heldKeysRef.current.delete(key);
      if (controlSchemeRef.current === "screen-smart") {
        const { inputX, inputY } = readScreenDirectionInput(heldKeysRef.current);
        if (inputX === 0 && inputY === 0) {
          setCommandAngleIfChanged(null);
        }
      }
    }

    function handleBlur(): void {
      heldKeysRef.current.clear();
      setCommandAngleIfChanged(null);
    }

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [handleAction, handleDirectSteering, handleRotateView, handleToggleCameraMode, handleToggleGear, handleUndo]);

  // Replay timer
  useEffect(() => {
    if (!isReplaying) return;
    if (history.length === 0) {
      setIsReplaying(false);
      return;
    }
    const timer = window.setInterval(() => {
      setReplayIndex((prev) => {
        const current = prev ?? 0;
        if (current >= history.length) {
          setIsReplaying(false);
          return history.length;
        }
        return current + 1;
      });
    }, 240);
    return () => window.clearInterval(timer);
  }, [history.length, isReplaying]);

  function handleLayoutChange<K extends keyof ScenarioLayout>(key: K, value: number): void {
    if (!Number.isFinite(value)) return;
    const nextScenario = createScenario(scenario.templateId, {
      ...scenario.layout,
      [key]: value,
    });
    applyScenario(nextScenario);
  }

  function handleVehicleSpecChange<K extends keyof VehicleSpec>(key: K, value: VehicleSpec[K]): void {
    const nextSpec = syncVehicleSpec({ ...vehicleSpec, [key]: value }, key);
    setVehicleSpec(nextSpec);
    setHistory((current) => rebuildHistoryEvaluation(current, scenario, nextSpec, overlays.includeMirrors));
  }

  function updateScenarioObstacle(nextObstacle: Obstacle): void {
    const nextScenario: Scenario = {
      ...scenario,
      obstacles: scenario.obstacles.map((o) => (o.id === nextObstacle.id ? nextObstacle : o)),
    };
    applyScenario(nextScenario, true);
  }

  function addObstacle(kind: "pillar" | "cone" | "parked-car" | "wall"): void {
    const cx = Number(((scenario.bounds.minX + scenario.bounds.maxX) / 2).toFixed(2));
    const cy = Number(((scenario.bounds.minY + scenario.bounds.maxY) / 2).toFixed(2));
    const uid = `custom-${kind}-${Date.now().toString(36)}`;
    let nextObs: Obstacle;

    if (kind === "cone") {
      nextObs = { id: uid, name: "自定义雪糕筒", kind: "circle", x: cx, y: cy, radius: 0.24, role: "cone", collidable: true };
    } else if (kind === "parked-car") {
      nextObs = {
        id: uid,
        name: "自定义停放车辆",
        kind: "rect",
        x: cx,
        y: cy,
        width: 4.55,
        height: 1.84,
        rotation: 0,
        role: "parked-car",
        collidable: true,
        color: "#64748b",
      };
    } else if (kind === "wall") {
      nextObs = { id: uid, name: "自定义墙体", kind: "rect", x: cx, y: cy, width: 3.6, height: 0.28, rotation: 0, role: "wall", collidable: true };
    } else {
      nextObs = {
        id: uid,
        name: "自定义立柱",
        kind: "rect",
        x: cx,
        y: cy,
        width: scenario.layout.columnSize,
        height: scenario.layout.columnSize,
        rotation: 0,
        role: "pillar",
        collidable: true,
      };
    }

    const nextScenario: Scenario = { ...scenario, obstacles: [...scenario.obstacles, nextObs] };
    applyScenario(nextScenario, true);
    setSelectedObstacleId(nextObs.id);
    setStatusMessage(`已添加「${nextObs.name}」，可直接在画布中拖动调整位置`);
  }

  function removeSelectedObstacle(): void {
    if (!selectedObstacleId) return;
    const nextScenario: Scenario = {
      ...scenario,
      obstacles: scenario.obstacles.filter((o) => o.id !== selectedObstacleId),
    };
    setSelectedObstacleId(null);
    applyScenario(nextScenario, true);
    setStatusMessage("已删除所选障碍物");
  }

  function updateVehicleStart(nextPartial: Partial<VehiclePose>): void {
    const nextScenario: Scenario = {
      ...scenario,
      vehicleStart: { ...scenario.vehicleStart, ...nextPartial },
    };
    applyScenario(nextScenario);
  }

  function toggleOverlay(key: keyof OverlayOptions): void {
    setOverlays((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (key === "includeMirrors") {
        setHistory((curr) => rebuildHistoryEvaluation(curr, scenario, vehicleSpec, next.includeMirrors));
      }
      return next;
    });
  }

  async function handleExport(): Promise<void> {
    const payload = toExportPayload({
      version: STORAGE_VERSION,
      vehicleSpec,
      scenario,
      currentPose,
      history,
      driveMode,
      controlScheme,
      cameraMode,
      overlays,
    });
    const res = await exportScenarioJson(`${scenario.templateId}-scenario.json`, payload);
    setStatusMessage(res.message);
  }

  async function handleImportClick(): Promise<void> {
    if (isDesktopRuntime()) {
      try {
        const imported = await importScenarioJsonDesktop();
        if (!imported) return;
        setVehicleSpec(imported.vehicleSpec);
        setScenario(imported.scenario);
        setCurrentPose(imported.currentPose);
        setHistory(imported.history);
        if (imported.overlays) setOverlays(imported.overlays);
        setSelectedObstacleId(null);
        setImportError("");
        setStatusMessage("已从本地文件导入场景方案");
      } catch (err) {
        setImportError(err instanceof Error ? err.message : "桌面导入失败");
      }
      return;
    }
    importRef.current?.click();
  }

  async function handleFileInputImport(event: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const payload = await fromImportFile(file);
      setVehicleSpec(payload.vehicleSpec);
      setScenario(payload.scenario);
      setCurrentPose(payload.currentPose);
      setHistory(payload.history);
      if (payload.overlays) setOverlays(payload.overlays);
      setSelectedObstacleId(null);
      setImportError("");
      setStatusMessage(`已导入「${file.name}」`);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : "导入失败");
    } finally {
      if (importRef.current) importRef.current.value = "";
    }
  }

  async function handleSaveSlot(): Promise<void> {
    const trimmed = slotNameInput.trim() || `${scenario.name} · ${new Date().toLocaleTimeString("zh-CN", { hour12: false })}`;
    const slot: SavedScenarioSlot = {
      id: `slot-${Date.now()}`,
      name: trimmed,
      savedAt: new Date().toISOString(),
      templateId: scenario.templateId,
      state: {
        version: STORAGE_VERSION,
        vehicleSpec,
        scenario,
        currentPose,
        history,
        driveMode,
        controlScheme,
        cameraMode,
        overlays,
      },
    };
    const updated = await saveScenarioSlot(slot);
    setSavedSlots(updated);
    setSlotNameInput("");
    setStatusMessage(`已保存方案「${trimmed}」`);
  }

  function handleLoadSlot(slot: SavedScenarioSlot): void {
    exitReplay();
    setVehicleSpec(slot.state.vehicleSpec);
    setScenario(slot.state.scenario);
    setCurrentPose(slot.state.currentPose);
    setHistory(slot.state.history);
    if (slot.state.overlays) setOverlays(slot.state.overlays);
    setSelectedObstacleId(null);
    setStatusMessage(`已载入方案「${slot.name}」`);
  }

  async function handleDeleteSlot(id: string): Promise<void> {
    const updated = await deleteScenarioSlot(id);
    setSavedSlots(updated);
    setStatusMessage("已移除保存的方案");
  }

  function handleHardReset(): void {
    clearPersistedState();
    const def = createDefaultState();
    exitReplay();
    setVehicleSpec(def.vehicleSpec);
    setScenario(def.scenario);
    setCurrentPose(def.currentPose);
    setHistory([]);
    setDriveMode("smooth");
    setControlScheme("vehicle");
    setCameraMode("fixed");
    setManualViewAngleDeg(0);
    setTargetCommandAngle(null);
    setOverlays({ ...defaultOverlayOptions });
    setSelectedObstacleId(null);
    setImportError("");
    setStatusMessage("已恢复默认出厂配置");
  }

  const clearanceBadgeClass = currentClearance.collided
    ? "danger"
    : currentClearance.distance <= 0.35
      ? "warning"
      : currentClearance.distance <= 0.75
        ? "caution"
        : "safe";

  return (
    <div className="studio-app">
      <header className="studio-header">
        <div className="brand-block">
          <div className="brand-mark" aria-hidden="true">
            <span>P</span>
          </div>
          <div>
            <h1>泊车与避障几何实训台</h1>
            <p className="brand-sub">Ackermann 运动学 · 360° 虚拟雷达 · 多场景驾驶教学</p>
          </div>
        </div>

        <nav className="scenario-pills" aria-label="练习场景">
          {scenarioTemplates.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              className={`scenario-pill ${scenario.templateId === tpl.id ? "active" : ""}`}
              onClick={() => handleTemplateChange(tpl.id)}
            >
              <span>{tpl.shortName}</span>
              <small>{tpl.difficulty}</small>
            </button>
          ))}
        </nav>

        <div className="header-tools">
          <span className="runtime-badge">{desktopBadge}</span>
          <div className="mode-toggle" title="切换平滑实时驾驶或步进工程推演">
            <button
              type="button"
              className={driveMode === "smooth" ? "active" : ""}
              onClick={() => {
                heldKeysRef.current.clear();
                setDriveMode("smooth");
                setStatusMessage(`已切换平滑驾驶：${getControlHint(controlScheme, "smooth")}`);
              }}
            >
              平滑驾驶
            </button>
            <button
              type="button"
              className={driveMode === "step" ? "active" : ""}
              onClick={() => {
                heldKeysRef.current.clear();
                setTargetCommandAngle(null);
                setDriveMode("step");
                setStatusMessage(`已切换步进推演：${getControlHint(controlScheme, "step")}`);
              }}
            >
              步进推演
            </button>
          </div>
          <button type="button" className="tool-btn" onClick={() => void handleExport()}>
            导出
          </button>
          <button type="button" className="tool-btn" onClick={() => void handleImportClick()}>
            导入
          </button>
          <button type="button" className="tool-btn subtle" onClick={handleHardReset}>
            重置全部
          </button>
          <input ref={importRef} type="file" accept="application/json" hidden onChange={(e) => void handleFileInputImport(e)} />
        </div>
      </header>

      <main className="studio-main">
        {/* Left/Center Primary Driving Stage */}
        <section className="driving-stage">
          {/* Top HUD bar */}
          <div className="stage-hud-top">
            <div className="hud-telemetry">
              <button
                type="button"
                className={`gear-badge gear-${activeGear}`}
                title="点击切换 D 前进挡 / R 倒车挡（旋转+挡位模式可按 F 或 Tab 切挡）"
                onClick={handleToggleGear}
              >
                {activeGear === "D" ? "D 前进挡" : "R 倒车挡"}
              </button>
              <span className={`clearance-pill ${clearanceBadgeClass}`}>
                {currentClearance.collided
                  ? `碰撞: ${currentClearance.obstacleName ?? "障碍"}`
                  : `最近净距: ${formatDistance(currentClearance.distance)}`}
              </span>
              {goalEval.hasTarget ? (
                <span className={`goal-pill ${goalEval.completed ? "done" : ""}`}>
                  {goalEval.completed ? `✓ 达标 (${goalEval.score}分)` : `入框进度 ${Math.round(goalEval.inBoxRatio * 100)}%`}
                </span>
              ) : null}
              <span className="coord-pill">
                朝向 {radToDeg(displayPose.heading).toFixed(1)}° · 步数 {history.length}
              </span>
            </div>

            <div className="hud-overlays">
              <button
                type="button"
                className={`layer-chip ${overlays.showPrediction ? "on" : ""}`}
                onClick={() => toggleOverlay("showPrediction")}
              >
                预测弧线
              </button>
              <button
                type="button"
                className={`layer-chip ${overlays.showRadar ? "on" : ""}`}
                onClick={() => toggleOverlay("showRadar")}
              >
                360°雷达
              </button>
              <button
                type="button"
                className={`layer-chip ${overlays.showSweptEnvelope ? "on" : ""}`}
                onClick={() => toggleOverlay("showSweptEnvelope")}
              >
                扫掠轨迹
              </button>
              <button
                type="button"
                className={`layer-chip ${overlays.showIcr ? "on" : ""}`}
                onClick={() => toggleOverlay("showIcr")}
                title="显示瞬时转向中心与转弯半径，直观理解内轮差"
              >
                内轮差/ICR
              </button>
              <button
                type="button"
                className={`layer-chip ${overlays.showPillars ? "on" : ""}`}
                onClick={() => toggleOverlay("showPillars")}
              >
                A/B/C柱
              </button>
              <button
                type="button"
                className={`layer-chip ${overlays.includeMirrors ? "on warn" : ""}`}
                onClick={() => toggleOverlay("includeMirrors")}
                title="在碰撞与距离计算中计入左右外后视镜外扩宽度"
              >
                含后视镜
              </button>
            </div>
          </div>

          {/* Control scheme & camera mode switcher strip */}
          <div className="stage-control-strip">
            <div className="control-group">
              <span className="control-group-label">操控方式</span>
              <div className="segmented-pills" role="radiogroup" aria-label="键盘操控方式">
                {CONTROL_SCHEMES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={controlScheme === item.id}
                    className={controlScheme === item.id ? "active" : ""}
                    title={item.shortDesc}
                    onClick={() => handleControlSchemeChange(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="control-group">
              <span className="control-group-label">画布视角</span>
              <div className="segmented-pills" role="radiogroup" aria-label="画布视角模式">
                <button
                  type="button"
                  role="radio"
                  aria-checked={cameraMode === "fixed"}
                  className={cameraMode === "fixed" ? "active" : ""}
                  title="固定全局俯视图，可用 [ / ] 或右下角按钮按 90° 手动旋转"
                  onClick={() => handleCameraModeChange("fixed")}
                >
                  固定俯视
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={cameraMode === "head-up"}
                  className={cameraMode === "head-up" ? "active" : ""}
                  title="车头始终朝向屏幕正上方，键盘上下左右与视线完全一致 (快捷键 V)"
                  onClick={() => handleCameraModeChange("head-up")}
                >
                  车头朝上 (V)
                </button>
              </div>
            </div>

            <span className="control-scheme-tip">{getControlSchemeInfo(controlScheme).shortDesc}</span>
          </div>

          {/* Interactive Canvas */}
          <SimulationCanvas
            scenario={scenario}
            spec={vehicleSpec}
            pose={displayPose}
            history={displayHistory}
            selectedObstacleId={selectedObstacleId}
            overlays={overlays}
            activeGear={activeGear}
            cameraMode={cameraMode}
            manualViewAngleDeg={manualViewAngleDeg}
            controlScheme={controlScheme}
            targetCommandAngle={targetCommandAngle}
            activeClearancePoints={highlightedClearances}
            predictiveArc={predictiveArc}
            radarReadings={radarReadings}
            goalCompleted={goalEval.completed}
            onObstacleSelect={(id) => {
              setSelectedObstacleId(id);
              if (id) setActiveTab("scene");
            }}
            onScenarioChange={(next) => applyScenario(next, true)}
            onPoseChange={(nextPose) => {
              exitReplay();
              setCurrentPose(nextPose);
              setHistory([]);
              setStatusMessage("已手动摆放车辆位置（可继续驾驶验证）");
            }}
            onRotateView={handleRotateView}
            onSnapViewToVehicle={handleSnapViewToVehicle}
            onToggleCameraMode={handleToggleCameraMode}
          />

          {/* Compact Cockpit Control Deck */}
          <div className="cockpit-deck">
            <SteeringWheelControl
              steeringDeg={displayPose.steeringDeg}
              maxSteeringDeg={vehicleSpec.maxSteeringDeg}
              centerShortcutLabel={controlScheme === "rotation-gear" ? "C" : "Space"}
              onSteeringChange={handleDirectSteering}
            />

            <div className="pedal-controls">
              <button
                type="button"
                className={`pedal-btn forward ${activeGear === "D" ? "gear-active" : ""}`}
                onClick={() => handleAction("forward")}
              >
                <strong>前进一步</strong>
                <small>
                  {controlScheme === "rotation-gear"
                    ? activeGear === "D"
                      ? "Space / W"
                      : "S / F切D挡"
                    : controlScheme === "screen-smart"
                      ? "方向键前进"
                      : "W / ↑"}
                </small>
              </button>
              <button
                type="button"
                className={`pedal-btn reverse ${activeGear === "R" ? "gear-active" : ""}`}
                onClick={() => handleAction("reverse")}
              >
                <strong>倒车一步</strong>
                <small>
                  {controlScheme === "rotation-gear"
                    ? activeGear === "R"
                      ? "Space / W"
                      : "S / F切R挡"
                    : controlScheme === "screen-smart"
                      ? "方向键倒车"
                      : "S / ↓"}
                </small>
              </button>
            </div>

            <div className="deck-utilities">
              <button type="button" className="util-btn" onClick={handleUndo}>
                撤销 (⌫)
              </button>
              <button
                type="button"
                className="util-btn"
                onClick={() => {
                  exitReplay();
                  setHistory([]);
                  setStatusMessage("已清空历史扫掠轨迹，保留当前车辆位置");
                }}
              >
                清除轨迹
              </button>
              <button type="button" className="util-btn accent" onClick={() => handleAction("reset")}>
                回起点 (R)
              </button>
            </div>
          </div>

          <div className="status-footer">
            <span>{statusMessage}</span>
            {predictiveArc?.willCollide ? (
              <strong className="footer-alert">
                当前转角继续{activeGear === "D" ? "前进" : "倒车"}约{" "}
                {predictiveArc.collisionDistance?.toFixed(2) ?? "--"}m 将蹭到「
                {predictiveArc.collisionObstacleName ?? "障碍物"}」
              </strong>
            ) : (
              <span className="footer-hint">{getControlHint(controlScheme, driveMode)}</span>
            )}
          </div>
        </section>

        {/* Right Tabbed Inspector */}
        <aside className="studio-inspector">
          <div className="inspector-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "coach"}
              className={activeTab === "coach" ? "active" : ""}
              onClick={() => setActiveTab("coach")}
            >
              教学评估
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "scene"}
              className={activeTab === "scene" ? "active" : ""}
              onClick={() => setActiveTab("scene")}
            >
              场景障碍
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "vehicle"}
              className={activeTab === "vehicle" ? "active" : ""}
              onClick={() => setActiveTab("vehicle")}
            >
              车型参数
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "replay"}
              className={activeTab === "replay" ? "active" : ""}
              onClick={() => setActiveTab("replay")}
            >
              轨迹复盘
            </button>
          </div>

          <div className="inspector-body">
            {activeTab === "coach" ? (
              <>
                <section className="card">
                  <div className="card-head">
                    <h2>{scenario.name}</h2>
                    <span className={`badge-diff diff-${scenario.difficulty}`}>{scenario.difficulty}</span>
                  </div>
                  <p className="card-desc">{scenario.subtitle}</p>

                  <div className={`score-banner ${currentClearance.collided ? "risk" : goalEval.completed ? "pass" : "active"}`}>
                    <div className="score-main">
                      <span>{currentClearance.collided ? "发生刮蹭" : goalEval.completed ? "入库达标" : "训练评分"}</span>
                      <strong>{goalEval.score}</strong>
                    </div>
                    <div className="score-metrics">
                      <div>
                        <small>偏角误差</small>
                        <b>{goalEval.headingErrorDeg.toFixed(1)}°</b>
                      </div>
                      <div>
                        <small>居中偏差</small>
                        <b>{goalEval.centerOffset.toFixed(2)}m</b>
                      </div>
                      <div>
                        <small>换向/揉库</small>
                        <b>{goalEval.directionChanges} 次</b>
                      </div>
                      <div>
                        <small>全程最小净距</small>
                        <b>{formatDistance(goalEval.minClearance)}</b>
                      </div>
                    </div>
                  </div>

                  <div className="feedback-list">
                    {goalEval.feedback.map((msg, i) => (
                      <p key={i} className="feedback-item">
                        {msg}
                      </p>
                    ))}
                  </div>
                </section>

                <section className="card">
                  <div className="card-head">
                    <h2>360° 虚拟泊车雷达</h2>
                    <span>8方位实时测距</span>
                  </div>
                  <RadarDiagram readings={radarReadings} />
                </section>

                <section className="card">
                  <div className="card-head">
                    <h2>分步教练指南</h2>
                    <span>点位与防蹭原理</span>
                  </div>
                  <ol className="coaching-steps">
                    {scenario.coachingTips.map((tip) => (
                      <li key={tip.id} className="coaching-card">
                        <div className="coaching-stage">{tip.stage}</div>
                        <strong>{tip.title}</strong>
                        <p>{tip.detail}</p>
                        <span className="coaching-cue">{tip.cue}</span>
                      </li>
                    ))}
                  </ol>
                </section>
              </>
            ) : null}

            {activeTab === "scene" ? (
              <>
                <section className="card">
                  <div className="card-head">
                    <h2>场地几何尺寸</h2>
                    <span>单位：米</span>
                  </div>
                  <div className="form-grid-2">
                    <label className="field">
                      <span>车位/门宽</span>
                      <input
                        type="number"
                        min={2.1}
                        max={3.8}
                        step={0.05}
                        value={scenario.layout.slotWidth}
                        onChange={(e) => handleLayoutChange("slotWidth", Number(e.target.value))}
                      />
                    </label>
                    <label className="field">
                      <span>车位深度/长度</span>
                      <input
                        type="number"
                        min={4.6}
                        max={8.0}
                        step={0.1}
                        value={scenario.layout.slotDepth}
                        onChange={(e) => handleLayoutChange("slotDepth", Number(e.target.value))}
                      />
                    </label>
                    <label className="field">
                      <span>通道宽度</span>
                      <input
                        type="number"
                        min={2.9}
                        max={8.0}
                        step={0.1}
                        value={scenario.layout.laneWidth}
                        onChange={(e) => handleLayoutChange("laneWidth", Number(e.target.value))}
                      />
                    </label>
                    <label className="field">
                      <span>柱子/桩桶尺寸</span>
                      <input
                        type="number"
                        min={0.2}
                        max={0.9}
                        step={0.05}
                        value={scenario.layout.columnSize}
                        onChange={(e) => handleLayoutChange("columnSize", Number(e.target.value))}
                      />
                    </label>
                  </div>
                </section>

                <section className="card">
                  <div className="card-head">
                    <h2>障碍物工具箱</h2>
                    <span>支持画布拖拽</span>
                  </div>
                  <div className="toolbox-grid">
                    <button type="button" className="box-btn" onClick={() => addObstacle("pillar")}>
                      + 结构立柱
                    </button>
                    <button type="button" className="box-btn" onClick={() => addObstacle("parked-car")}>
                      + 停放邻车
                    </button>
                    <button type="button" className="box-btn" onClick={() => addObstacle("cone")}>
                      + 雪糕筒
                    </button>
                    <button type="button" className="box-btn" onClick={() => addObstacle("wall")}>
                      + 墙体护栏
                    </button>
                  </div>

                  {selectedObstacle ? (
                    <div className="selected-editor">
                      <div className="selected-head">
                        <strong>编辑：{selectedObstacle.name}</strong>
                        <button type="button" className="danger-link" onClick={removeSelectedObstacle}>
                          删除障碍
                        </button>
                      </div>
                      <div className="form-grid-2">
                        <label className="field">
                          <span>X 坐标</span>
                          <input
                            type="number"
                            step={0.05}
                            value={Number(selectedObstacle.x.toFixed(2))}
                            onChange={(e) => updateScenarioObstacle({ ...selectedObstacle, x: Number(e.target.value) })}
                          />
                        </label>
                        <label className="field">
                          <span>Y 坐标</span>
                          <input
                            type="number"
                            step={0.05}
                            value={Number(selectedObstacle.y.toFixed(2))}
                            onChange={(e) => updateScenarioObstacle({ ...selectedObstacle, y: Number(e.target.value) })}
                          />
                        </label>
                        {selectedObstacle.kind === "rect" ? (
                          <>
                            <label className="field">
                              <span>宽度 (X)</span>
                              <input
                                type="number"
                                min={0.15}
                                step={0.05}
                                value={Number(selectedObstacle.width.toFixed(2))}
                                onChange={(e) =>
                                  updateScenarioObstacle({ ...selectedObstacle, width: Math.max(0.1, Number(e.target.value)) })
                                }
                              />
                            </label>
                            <label className="field">
                              <span>高度 (Y)</span>
                              <input
                                type="number"
                                min={0.15}
                                step={0.05}
                                value={Number(selectedObstacle.height.toFixed(2))}
                                onChange={(e) =>
                                  updateScenarioObstacle({ ...selectedObstacle, height: Math.max(0.1, Number(e.target.value)) })
                                }
                              />
                            </label>
                            <label className="field span-2">
                              <span>旋转角度 ({radToDeg(selectedObstacle.rotation).toFixed(0)}°)</span>
                              <input
                                type="range"
                                min={-180}
                                max={180}
                                step={5}
                                value={Math.round(radToDeg(selectedObstacle.rotation))}
                                onChange={(e) =>
                                  updateScenarioObstacle({
                                    ...selectedObstacle,
                                    rotation: degToRad(Number(e.target.value)),
                                  })
                                }
                              />
                            </label>
                          </>
                        ) : (
                          <label className="field span-2">
                            <span>圆半径</span>
                            <input
                              type="number"
                              min={0.1}
                              step={0.02}
                              value={Number(selectedObstacle.radius.toFixed(2))}
                              onChange={(e) =>
                                updateScenarioObstacle({ ...selectedObstacle, radius: Math.max(0.08, Number(e.target.value)) })
                              }
                            />
                          </label>
                        )}
                      </div>
                    </div>
                  ) : (
                    <p className="muted-note">点击画布中任意柱子、停放车、雪糕筒或墙体，即可微调尺寸、角度或删除。</p>
                  )}
                </section>

                <section className="card">
                  <div className="card-head">
                    <h2>起始车位设置</h2>
                    <span>重置时生效</span>
                  </div>
                  <div className="form-grid-3">
                    <label className="field">
                      <span>起点 X</span>
                      <input
                        type="number"
                        step={0.1}
                        value={Number(scenario.vehicleStart.x.toFixed(2))}
                        onChange={(e) => updateVehicleStart({ x: Number(e.target.value) })}
                      />
                    </label>
                    <label className="field">
                      <span>起点 Y</span>
                      <input
                        type="number"
                        step={0.1}
                        value={Number(scenario.vehicleStart.y.toFixed(2))}
                        onChange={(e) => updateVehicleStart({ y: Number(e.target.value) })}
                      />
                    </label>
                    <label className="field">
                      <span>朝向角°</span>
                      <input
                        type="number"
                        step={5}
                        value={Math.round(radToDeg(scenario.vehicleStart.heading))}
                        onChange={(e) => updateVehicleStart({ heading: degToRad(Number(e.target.value)) })}
                      />
                    </label>
                  </div>
                </section>

                <section className="card">
                  <div className="card-head">
                    <h2>我的场景方案库</h2>
                    <span>{isDesktopRuntime() ? "本地磁盘存储" : "浏览器缓存"}</span>
                  </div>
                  <div className="slot-save-row">
                    <input
                      type="text"
                      placeholder="输入方案名称，如：我家B2-08柱子位"
                      value={slotNameInput}
                      onChange={(e) => setSlotNameInput(e.target.value)}
                    />
                    <button type="button" className="primary-sm-btn" onClick={() => void handleSaveSlot()}>
                      保存当前
                    </button>
                  </div>
                  {savedSlots.length === 0 ? (
                    <p className="muted-note">暂无保存方案。搭建好自家车库尺寸后可随时存档复用。</p>
                  ) : (
                    <div className="slot-list">
                      {savedSlots.map((slot) => (
                        <div key={slot.id} className="slot-item">
                          <div>
                            <strong>{slot.name}</strong>
                            <small>{new Date(slot.savedAt).toLocaleString("zh-CN")}</small>
                          </div>
                          <div className="slot-actions">
                            <button type="button" onClick={() => handleLoadSlot(slot)}>
                              载入
                            </button>
                            <button type="button" className="danger-link" onClick={() => void handleDeleteSlot(slot.id)}>
                              删除
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </>
            ) : null}

            {activeTab === "vehicle" ? (
              <>
                <section className="card">
                  <div className="card-head">
                    <h2>车型快速切换</h2>
                    <span>对比轴距与转弯半径</span>
                  </div>
                  <div className="preset-cards">
                    {vehiclePresets.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        className={`preset-card ${matchedPresetId === preset.id ? "active" : ""}`}
                        onClick={() => {
                          setVehicleSpec({ ...preset.spec });
                          setHistory((curr) =>
                            rebuildHistoryEvaluation(curr, scenario, preset.spec, overlays.includeMirrors),
                          );
                          setStatusMessage(`已切换车型：${preset.name}`);
                        }}
                      >
                        <div className="preset-top">
                          <strong>{preset.name}</strong>
                          <span>
                            {preset.spec.length.toFixed(2)}×{preset.spec.width.toFixed(2)}m
                          </span>
                        </div>
                        <small>{preset.tagline}</small>
                      </button>
                    ))}
                  </div>
                </section>

                <section className="card">
                  <div className="card-head">
                    <h2>运动学核心指标</h2>
                    <span>满舵理论值</span>
                  </div>
                  <div className="kpi-grid">
                    <div className="kpi-box">
                      <span>最小外转弯半径</span>
                      <strong>{carTurningMetrics.outerFrontRadius.toFixed(2)} m</strong>
                    </div>
                    <div className="kpi-box">
                      <span>后轴转弯半径</span>
                      <strong>{carTurningMetrics.rearAxleRadius.toFixed(2)} m</strong>
                    </div>
                    <div className="kpi-box highlight">
                      <span>满舵内轮差</span>
                      <strong>{carTurningMetrics.innerWheelDiff.toFixed(2)} m</strong>
                    </div>
                    <div className="kpi-box">
                      <span>含后视镜总宽</span>
                      <strong>{(vehicleSpec.width + (vehicleSpec.mirrorExtension ?? 0.24)).toFixed(2)} m</strong>
                    </div>
                  </div>
                </section>

                <section className="card">
                  <div className="card-head">
                    <h2>车辆精确尺寸微调</h2>
                    <span>支持 1:1 实车录入</span>
                  </div>
                  <div className="form-grid-2">
                    <label className="field">
                      <span>车长 (m)</span>
                      <input
                        type="number"
                        step={0.01}
                        value={vehicleSpec.length}
                        onChange={(e) => handleVehicleSpecChange("length", Number(e.target.value))}
                      />
                    </label>
                    <label className="field">
                      <span>车宽 (m)</span>
                      <input
                        type="number"
                        step={0.01}
                        value={vehicleSpec.width}
                        onChange={(e) => handleVehicleSpecChange("width", Number(e.target.value))}
                      />
                    </label>
                    <label className="field">
                      <span>轴距 (m)</span>
                      <input
                        type="number"
                        step={0.01}
                        value={vehicleSpec.wheelbase}
                        onChange={(e) => handleVehicleSpecChange("wheelbase", Number(e.target.value))}
                      />
                    </label>
                    <label className="field">
                      <span>前悬 (m)</span>
                      <input
                        type="number"
                        step={0.01}
                        value={vehicleSpec.frontOverhang}
                        onChange={(e) => handleVehicleSpecChange("frontOverhang", Number(e.target.value))}
                      />
                    </label>
                    <label className="field">
                      <span>后悬 (m)</span>
                      <input
                        type="number"
                        step={0.01}
                        value={vehicleSpec.rearOverhang}
                        onChange={(e) => handleVehicleSpecChange("rearOverhang", Number(e.target.value))}
                      />
                    </label>
                    <label className="field">
                      <span>最大前轮转角 (°)</span>
                      <input
                        type="number"
                        min={20}
                        max={45}
                        step={1}
                        value={vehicleSpec.maxSteeringDeg}
                        onChange={(e) => handleVehicleSpecChange("maxSteeringDeg", Number(e.target.value))}
                      />
                    </label>
                    <label className="field">
                      <span>步进距离 (m)</span>
                      <input
                        type="number"
                        min={0.1}
                        max={1.0}
                        step={0.05}
                        value={vehicleSpec.stepDistance}
                        onChange={(e) => handleVehicleSpecChange("stepDistance", Number(e.target.value))}
                      />
                    </label>
                    <label className="field">
                      <span>单步转角 (°)</span>
                      <input
                        type="number"
                        min={1}
                        max={15}
                        step={1}
                        value={vehicleSpec.steeringStepDeg}
                        onChange={(e) => handleVehicleSpecChange("steeringStepDeg", Number(e.target.value))}
                      />
                    </label>
                  </div>
                </section>
              </>
            ) : null}

            {activeTab === "replay" ? (
              <section className="card replay-card">
                <div className="card-head">
                  <h2>过程回放与轨迹复盘</h2>
                  <span>
                    {collisionSummary.collided ? `第 ${collisionSummary.collisionStep} 步曾刮蹭` : "全程零碰撞"}
                  </span>
                </div>

                {history.length > 0 ? (
                  <div className="replay-player">
                    <div className="replay-controls">
                      <button
                        type="button"
                        className="primary-sm-btn"
                        onClick={() => {
                          if (isReplaying) {
                            setIsReplaying(false);
                          } else {
                            if (replayIndex === null || replayIndex >= history.length) {
                              setReplayIndex(0);
                            }
                            setIsReplaying(true);
                          }
                        }}
                      >
                        {isReplaying ? "暂停回放" : "播放回放"}
                      </button>
                      {replayIndex !== null ? (
                        <button type="button" className="tool-btn" onClick={exitReplay}>
                          回到实时驾驶
                        </button>
                      ) : null}
                      <span className="replay-counter">
                        {replayIndex === null ? history.length : replayIndex} / {history.length}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={history.length}
                      value={replayIndex === null ? history.length : replayIndex}
                      onChange={(e) => {
                        setIsReplaying(false);
                        const val = Number(e.target.value);
                        setReplayIndex(val === history.length ? null : val);
                      }}
                    />
                  </div>
                ) : null}

                <div className="history-list">
                  {history.length === 0 ? (
                    <p className="muted-note">尚未产生驾驶记录。使用键盘 WASD 或底部按钮开始练习，每步轨迹都将记录于此。</p>
                  ) : (
                    history
                      .slice()
                      .reverse()
                      .map((step, revIdx) => {
                        const stepNum = history.length - revIdx;
                        const isSelected = replayIndex === stepNum;
                        return (
                          <button
                            key={step.id}
                            type="button"
                            className={`history-row ${step.collided ? "collided" : ""} ${isSelected ? "selected" : ""}`}
                            onClick={() => {
                              setIsReplaying(false);
                              setReplayIndex(stepNum === history.length ? null : stepNum);
                            }}
                          >
                            <span className="step-num">#{stepNum}</span>
                            <span className="step-act">{formatActionLabel(step.action)}</span>
                            <span className="step-obs">{step.clearance.obstacleName ?? "安全"}</span>
                            <strong className="step-dist">{formatDistance(step.clearance.distance)}</strong>
                          </button>
                        );
                      })
                  )}
                </div>
                {importError ? <p className="error-text">{importError}</p> : null}
              </section>
            ) : null}
          </div>
        </aside>
      </main>
    </div>
  );
}
