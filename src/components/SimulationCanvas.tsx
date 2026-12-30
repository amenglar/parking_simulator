import { useEffect, useRef, useState } from "react";
import type {
  CameraMode,
  ClearanceResult,
  ControlScheme,
  GroundArrow,
  Obstacle,
  OverlayOptions,
  Point,
  PredictiveArcResult,
  RadarSectorReading,
  Scenario,
  SimulationStep,
  VehiclePose,
  VehicleSpec,
} from "../types";
import {
  carPolygon,
  clamp,
  degToRad,
  distance,
  localToWorld,
  normalizeAngle,
  obstacleToPolygon,
  pointInPolygon,
  rotatePoint,
  targetZonePolygon,
  translateObstacle,
  vehicleCenter,
} from "../lib/geometry";

interface SimulationCanvasProps {
  scenario: Scenario;
  spec: VehicleSpec;
  pose: VehiclePose;
  history: SimulationStep[];
  selectedObstacleId: string | null;
  overlays: OverlayOptions;
  activeGear: "D" | "R";
  cameraMode: CameraMode;
  manualViewAngleDeg: number;
  controlScheme: ControlScheme;
  targetCommandAngle: number | null;
  activeClearancePoints: ClearanceResult[];
  predictiveArc: PredictiveArcResult | null;
  radarReadings: RadarSectorReading[];
  goalCompleted: boolean;
  onObstacleSelect: (obstacleId: string | null) => void;
  onScenarioChange: (scenario: Scenario) => void;
  onPoseChange: (pose: VehiclePose) => void;
  onRotateView: (deltaDeg: number) => void;
  onSnapViewToVehicle: () => void;
  onToggleCameraMode: () => void;
}

interface ViewTransform {
  scale: number;
  anchorX: number;
  anchorY: number;
  centerX: number;
  centerY: number;
  rotation: number;
  cos: number;
  sin: number;
}

interface CameraState {
  zoom: number;
  panX: number;
  panY: number;
}

interface FrozenCameraAnchor {
  anchorX: number;
  anchorY: number;
  rotation: number;
}

interface DragState {
  kind: "obstacle" | "vehicle-move" | "vehicle-rotate" | "pan";
  targetId?: string;
  offsetX: number;
  offsetY: number;
  headingOffset?: number;
  startClientX?: number;
  startClientY?: number;
  startPanX?: number;
  startPanY?: number;
  frozenCamera?: FrozenCameraAnchor;
}

const GRID_STEP = 1;
const A_PILLAR_COLOR = "#f59e0b";
const B_PILLAR_COLOR = "#3b82f6";
const C_PILLAR_COLOR = "#a855f7";

function drawPolygon(ctx: CanvasRenderingContext2D, points: Point[]): void {
  if (points.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) {
    ctx.lineTo(points[i].x, points[i].y);
  }
  ctx.closePath();
}

function drawPolyline(ctx: CanvasRenderingContext2D, points: Point[]): void {
  if (points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) {
    ctx.lineTo(points[i].x, points[i].y);
  }
}

function drawRoundedRectLocal(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawPillLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  bgColor: string,
  textColor = "#ffffff",
  fontSize = 12,
): void {
  ctx.save();
  ctx.font = `600 ${fontSize}px "JetBrains Mono", "SFMono-Regular", ui-monospace, monospace`;
  const metrics = ctx.measureText(text);
  const padX = 7;
  const padY = 4;
  const w = metrics.width + padX * 2;
  const h = fontSize + padY * 2;
  drawRoundedRectLocal(ctx, x - w / 2, y - h / 2, w, h, h / 2);
  ctx.fillStyle = bgColor;
  ctx.fill();
  ctx.fillStyle = textColor;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

function getTransform(
  canvas: HTMLCanvasElement,
  scenario: Scenario,
  spec: VehicleSpec,
  pose: VehiclePose,
  camera: CameraState,
  cameraMode: CameraMode,
  manualViewAngleDeg: number,
  frozenCamera?: FrozenCameraAnchor,
): ViewTransform {
  const padding = 44 * (window.devicePixelRatio || 1);
  const width = canvas.width;
  const height = canvas.height;
  const sceneWidth = Math.max(1, scenario.bounds.maxX - scenario.bounds.minX);
  const sceneHeight = Math.max(1, scenario.bounds.maxY - scenario.bounds.minY);

  let rotation: number;
  let anchorX: number;
  let anchorY: number;
  let baseScale: number;

  if (cameraMode === "head-up") {
    rotation = frozenCamera ? frozenCamera.rotation : normalizeAngle(Math.PI / 2 - pose.heading);
    if (frozenCamera) {
      anchorX = frozenCamera.anchorX;
      anchorY = frozenCamera.anchorY;
    } else {
      const center = vehicleCenter(spec, pose);
      anchorX = center.x;
      anchorY = center.y;
    }
    // Keep zoom constant while rotating in head-up mode so the scene never breathes
    baseScale = Math.min((width - padding * 2) / sceneWidth, (height - padding * 2) / sceneHeight);
  } else {
    rotation = degToRad(manualViewAngleDeg);
    anchorX = (scenario.bounds.minX + scenario.bounds.maxX) / 2;
    anchorY = (scenario.bounds.minY + scenario.bounds.maxY) / 2;
    const absCos = Math.abs(Math.cos(rotation));
    const absSin = Math.abs(Math.sin(rotation));
    const effWidth = Math.max(1, sceneWidth * absCos + sceneHeight * absSin);
    const effHeight = Math.max(1, sceneWidth * absSin + sceneHeight * absCos);
    baseScale = Math.min((width - padding * 2) / effWidth, (height - padding * 2) / effHeight);
  }

  const scale = baseScale * camera.zoom;
  const centerX = width / 2 + camera.panX;
  const centerY = height / 2 + camera.panY;

  return {
    scale,
    anchorX,
    anchorY,
    centerX,
    centerY,
    rotation,
    cos: Math.cos(rotation),
    sin: Math.sin(rotation),
  };
}

function worldToCanvas(point: Point, transform: ViewTransform): Point {
  const dx = point.x - transform.anchorX;
  const dy = point.y - transform.anchorY;
  const rx = dx * transform.cos - dy * transform.sin;
  const ry = dx * transform.sin + dy * transform.cos;
  return {
    x: transform.centerX + rx * transform.scale,
    y: transform.centerY - ry * transform.scale,
  };
}

function canvasToWorld(point: Point, transform: ViewTransform): Point {
  const rx = (point.x - transform.centerX) / transform.scale;
  const ry = (transform.centerY - point.y) / transform.scale;
  return {
    x: transform.anchorX + rx * transform.cos + ry * transform.sin,
    y: transform.anchorY - rx * transform.sin + ry * transform.cos,
  };
}

function eventPointToCanvas(
  event: Pick<React.MouseEvent<HTMLCanvasElement>, "clientX" | "clientY">,
  canvas: HTMLCanvasElement,
): Point {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / Math.max(1, rect.width);
  const scaleY = canvas.height / Math.max(1, rect.height);
  return {
    x: (event.clientX - rect.left) * scaleX,
    y: (event.clientY - rect.top) * scaleY,
  };
}

function drawArrow(ctx: CanvasRenderingContext2D, arrow: GroundArrow, view: ViewTransform): void {
  const bodyHalf = arrow.width * 0.24;
  const headLength = arrow.length * 0.36;
  const shaftLength = arrow.length - headLength;
  const localPoints: Point[] = [
    { x: -bodyHalf, y: -arrow.length / 2 },
    { x: -bodyHalf, y: shaftLength - arrow.length / 2 },
    { x: -arrow.width / 2, y: shaftLength - arrow.length / 2 },
    { x: 0, y: arrow.length / 2 },
    { x: arrow.width / 2, y: shaftLength - arrow.length / 2 },
    { x: bodyHalf, y: shaftLength - arrow.length / 2 },
    { x: bodyHalf, y: -arrow.length / 2 },
  ];
  const worldPoints = localPoints.map((point) => {
    const rotated = rotatePoint(point, arrow.rotation);
    return worldToCanvas({ x: arrow.x + rotated.x, y: arrow.y + rotated.y }, view);
  });
  drawPolygon(ctx, worldPoints);
  ctx.fillStyle = arrow.color;
  ctx.fill();
}

function drawParkedCar(
  ctx: CanvasRenderingContext2D,
  obstacle: Extract<Obstacle, { kind: "rect" }>,
  view: ViewTransform,
  isSelected: boolean,
): void {
  const center = worldToCanvas({ x: obstacle.x, y: obstacle.y }, view);
  // Determine visual length vs width so windshield aligns with longer axis
  const isHorizontal = obstacle.width >= obstacle.height;
  const lenPx = (isHorizontal ? obstacle.width : obstacle.height) * view.scale;
  const widPx = (isHorizontal ? obstacle.height : obstacle.width) * view.scale;
  const rotRad = (isHorizontal ? -obstacle.rotation : -(obstacle.rotation + Math.PI / 2)) - view.rotation;

  ctx.save();
  ctx.translate(center.x, center.y);
  ctx.rotate(rotRad);

  // Drop shadow
  ctx.shadowColor = "rgba(15, 23, 42, 0.26)";
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;

  // Main chassis
  const radius = Math.max(4, widPx * 0.2);
  drawRoundedRectLocal(ctx, -lenPx / 2, -widPx / 2, lenPx, widPx, radius);
  ctx.fillStyle = obstacle.color ?? "#5b6b7c";
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = isSelected ? 3.5 : 1.5;
  ctx.strokeStyle = isSelected ? "#f59e0b" : "rgba(15, 23, 42, 0.45)";
  ctx.stroke();

  // Windshield & rear glass
  const cabinLen = lenPx * 0.54;
  const cabinWid = widPx * 0.78;
  drawRoundedRectLocal(ctx, -cabinLen / 2 - lenPx * 0.04, -cabinWid / 2, cabinLen, cabinWid, radius * 0.65);
  ctx.fillStyle = "rgba(15, 23, 42, 0.42)";
  ctx.fill();

  // Roof highlight
  const roofLen = cabinLen * 0.52;
  const roofWid = cabinWid * 0.84;
  drawRoundedRectLocal(ctx, -roofLen / 2 - lenPx * 0.06, -roofWid / 2, roofLen, roofWid, radius * 0.45);
  ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
  ctx.fill();

  // Subtle side mirrors
  const mirrorX = lenPx * 0.14;
  const mirrorW = lenPx * 0.05;
  const mirrorH = widPx * 0.08;
  ctx.fillStyle = obstacle.color ?? "#5b6b7c";
  ctx.fillRect(mirrorX, -widPx / 2 - mirrorH * 0.85, mirrorW, mirrorH);
  ctx.fillRect(mirrorX, widPx / 2 - mirrorH * 0.15, mirrorW, mirrorH);

  // Subtle headlights & taillights
  ctx.fillStyle = "rgba(254, 240, 138, 0.72)";
  ctx.fillRect(lenPx / 2 - 3, -widPx * 0.36, 3, widPx * 0.2);
  ctx.fillRect(lenPx / 2 - 3, widPx * 0.16, 3, widPx * 0.2);
  ctx.fillStyle = "rgba(239, 68, 68, 0.65)";
  ctx.fillRect(-lenPx / 2, -widPx * 0.36, 3, widPx * 0.2);
  ctx.fillRect(-lenPx / 2, widPx * 0.16, 3, widPx * 0.2);

  ctx.restore();
}

function drawEgoVehicle(
  ctx: CanvasRenderingContext2D,
  spec: VehicleSpec,
  pose: VehiclePose,
  view: ViewTransform,
  overlays: OverlayOptions,
  activeGear: "D" | "R",
  isCollided: boolean,
  goalCompleted: boolean,
): void {
  const rearAxleCanvas = worldToCanvas({ x: pose.x, y: pose.y }, view);
  const scale = view.scale;

  // Draw mirror safety envelope first if enabled
  if (overlays.includeMirrors) {
    const mirrorPoly = carPolygon(spec, pose, true).map((p) => worldToCanvas(p, view));
    drawPolygon(ctx, mirrorPoly);
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = "rgba(245, 158, 11, 0.85)";
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.save();
  ctx.translate(rearAxleCanvas.x, rearAxleCanvas.y);
  // Canvas Y is inverted relative to math Y, so positive world angle rotates by -(heading + view.rotation)
  ctx.rotate(-(pose.heading + view.rotation));

  const frontPx = (spec.wheelbase + spec.frontOverhang) * scale;
  const rearPx = spec.rearOverhang * scale;
  const totalLenPx = frontPx + rearPx;
  const widthPx = spec.width * scale;
  const halfW = widthPx / 2;
  const wheelbasePx = spec.wheelbase * scale;

  // 4 wheels rendered beneath/around chassis
  const trackHalf = halfW * 0.82;
  const wheelLen = Math.min(0.68, spec.length * 0.145) * scale;
  const wheelWid = Math.min(0.24, spec.width * 0.13) * scale;
  const wheelPositions = [
    { x: wheelbasePx, y: -trackHalf, steer: -degToRad(pose.steeringDeg), front: true },
    { x: wheelbasePx, y: trackHalf, steer: -degToRad(pose.steeringDeg), front: true },
    { x: 0, y: -trackHalf, steer: 0, front: false },
    { x: 0, y: trackHalf, steer: 0, front: false },
  ];

  for (const w of wheelPositions) {
    ctx.save();
    ctx.translate(w.x, w.y);
    ctx.rotate(w.steer);
    drawRoundedRectLocal(ctx, -wheelLen / 2, -wheelWid / 2, wheelLen, wheelWid, Math.max(2, wheelWid * 0.3));
    ctx.fillStyle = w.front ? "#0ea5e9" : "#1e293b";
    ctx.fill();
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  // Chassis shadow
  ctx.shadowColor = "rgba(15, 23, 42, 0.32)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;

  // Chassis fill
  const bodyColor = isCollided ? "#dc2626" : goalCompleted ? "#0d9468" : "#0f4c81";
  const bodyStroke = isCollided ? "#fca5a5" : goalCompleted ? "#6ee7b7" : "#bae6fd";
  const cornerR = Math.max(6, widthPx * 0.22);

  drawRoundedRectLocal(ctx, -rearPx, -halfW, totalLenPx, widthPx, cornerR);
  ctx.fillStyle = bodyColor;
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = bodyStroke;
  ctx.stroke();

  // Hood contour & front directional chevron
  ctx.beginPath();
  ctx.moveTo(frontPx - totalLenPx * 0.05, 0);
  ctx.lineTo(frontPx - totalLenPx * 0.17, -halfW * 0.45);
  ctx.lineTo(frontPx - totalLenPx * 0.17, halfW * 0.45);
  ctx.closePath();
  ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
  ctx.fill();

  // Cabin glass
  const cabinStart = -rearPx + totalLenPx * 0.16;
  const cabinLen = totalLenPx * 0.56;
  const cabinW = widthPx * 0.78;
  drawRoundedRectLocal(ctx, cabinStart, -cabinW / 2, cabinLen, cabinW, cornerR * 0.55);
  ctx.fillStyle = "rgba(15, 23, 42, 0.55)";
  ctx.fill();

  // Roof panel
  const roofStart = cabinStart + cabinLen * 0.2;
  const roofLen = cabinLen * 0.52;
  const roofW = cabinW * 0.82;
  drawRoundedRectLocal(ctx, roofStart, -roofW / 2, roofLen, roofW, cornerR * 0.4);
  ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
  ctx.fill();

  // Side mirrors
  const mirrorExtend = ((spec.mirrorExtension ?? 0.24) / 2) * scale;
  const mirrorX = wheelbasePx * 0.72;
  ctx.fillStyle = bodyColor;
  ctx.strokeStyle = bodyStroke;
  ctx.lineWidth = 1.2;
  drawRoundedRectLocal(ctx, mirrorX - 4, -halfW - mirrorExtend, 8, mirrorExtend + 2, 2);
  ctx.fill();
  ctx.stroke();
  drawRoundedRectLocal(ctx, mirrorX - 4, halfW - 2, 8, mirrorExtend + 2, 2);
  ctx.fill();
  ctx.stroke();

  // Headlights (subtle glow when in D gear)
  ctx.fillStyle = activeGear === "D" ? "#fef08a" : "rgba(254, 240, 138, 0.65)";
  ctx.fillRect(frontPx - 4, -halfW * 0.72, 4, halfW * 0.36);
  ctx.fillRect(frontPx - 4, halfW * 0.36, 4, halfW * 0.36);

  // Reverse / brake lights (bright white+red when in R gear)
  ctx.fillStyle = activeGear === "R" ? "#ffffff" : "#ef4444";
  ctx.fillRect(-rearPx, -halfW * 0.74, 4, halfW * 0.38);
  ctx.fillRect(-rearPx, halfW * 0.36, 4, halfW * 0.38);

  // Rear axle reference dot
  ctx.beginPath();
  ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
  ctx.fillStyle = "#f59e0b";
  ctx.fill();

  ctx.restore();

  // Optional A/B/C pillar visual reference cues
  if (overlays.showPillars) {
    const halfWWorld = spec.width / 2;
    const inset = Math.min(0.16, spec.width * 0.1);
    const xPositions = [
      { label: "A", x: spec.wheelbase * 0.72, color: A_PILLAR_COLOR },
      { label: "B", x: spec.wheelbase * 0.36, color: B_PILLAR_COLOR },
      { label: "C", x: -spec.rearOverhang + spec.length * 0.18, color: C_PILLAR_COLOR },
    ];
    for (const p of xPositions) {
      for (const sideY of [-halfWWorld + inset, halfWWorld - inset]) {
        const pt = worldToCanvas(localToWorld({ x: p.x, y: sideY }, pose), view);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "#0f172a";
        ctx.stroke();
      }
      // Label once on driver-left side to prevent clutter
      const labelPt = worldToCanvas(localToWorld({ x: p.x, y: halfWWorld + 0.22 }, pose), view);
      ctx.font = `700 ${Math.max(10, Math.min(12, view.scale * 0.22))}px "JetBrains Mono", sans-serif`;
      ctx.fillStyle = p.color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(p.label, labelPt.x, labelPt.y);
    }
  }
}

function drawRadarOverlay(
  ctx: CanvasRenderingContext2D,
  spec: VehicleSpec,
  pose: VehiclePose,
  radarReadings: RadarSectorReading[],
  view: ViewTransform,
): void {
  const centerWorld = localToWorld({ x: (spec.wheelbase + spec.frontOverhang - spec.rearOverhang) / 2, y: 0 }, pose);
  const centerCanvas = worldToCanvas(centerWorld, view);
  const baseRadius = Math.hypot(spec.length / 2, spec.width / 2) * view.scale + 8;

  const angleMap: Record<RadarSectorReading["id"], [number, number]> = {
    front: [-0.32, 0.32],
    "front-left": [-0.95, -0.35],
    left: [-2.18, -0.98],
    "rear-left": [-2.78, -2.22],
    rear: [2.82, 3.46],
    "rear-right": [2.22, 2.78],
    right: [0.98, 2.18],
    "front-right": [0.35, 0.95],
  };

  const colorMap: Record<RadarSectorReading["level"], string> = {
    safe: "rgba(16, 185, 129, 0.22)",
    caution: "rgba(234, 179, 8, 0.72)",
    warning: "rgba(249, 115, 22, 0.85)",
    danger: "rgba(220, 38, 38, 0.95)",
  };

  ctx.save();
  ctx.translate(centerCanvas.x, centerCanvas.y);
  ctx.rotate(-(pose.heading + view.rotation));

  for (const reading of radarReadings) {
    if (!Number.isFinite(reading.distance) || reading.distance > 1.8) continue;
    const [a1, a2] = angleMap[reading.id];
    const rings = reading.level === "danger" ? 3 : reading.level === "warning" ? 2 : 1;
    for (let ring = 0; ring < rings; ring += 1) {
      ctx.beginPath();
      ctx.arc(0, 0, baseRadius + ring * 6, a1, a2);
      ctx.strokeStyle = colorMap[reading.level];
      ctx.lineWidth = ring === 0 ? 4 : 2.5;
      ctx.lineCap = "round";
      ctx.stroke();
    }
  }
  ctx.restore();
}

function pickObstacle(worldPoint: Point, obstacles: Obstacle[]): string | null {
  let bestId: string | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const obstacle of obstacles) {
    if (obstacle.role === "wheel-stop") continue;
    if (obstacle.kind === "rect") {
      const poly = obstacleToPolygon(obstacle);
      if (pointInPolygon(worldPoint, poly)) {
        const d = distance(worldPoint, { x: obstacle.x, y: obstacle.y });
        if (d < bestDistance) {
          bestDistance = d;
          bestId = obstacle.id;
        }
      }
    } else {
      const d = distance(worldPoint, { x: obstacle.x, y: obstacle.y });
      if (d <= Math.max(obstacle.radius + 0.2, 0.4) && d < bestDistance) {
        bestDistance = d;
        bestId = obstacle.id;
      }
    }
  }
  return bestId;
}

function vehicleFrontCenter(spec: VehicleSpec, pose: VehiclePose): Point {
  return localToWorld({ x: spec.wheelbase + spec.frontOverhang, y: 0 }, pose);
}

function vehicleRotationHandlePoint(spec: VehicleSpec, pose: VehiclePose): Point {
  return localToWorld({ x: spec.wheelbase + spec.frontOverhang + Math.max(0.85, spec.length * 0.18), y: 0 }, pose);
}

function pointHitsVehicle(worldPoint: Point, spec: VehicleSpec, pose: VehiclePose): boolean {
  const polygon = carPolygon(spec, pose);
  if (pointInPolygon(worldPoint, polygon)) return true;
  return polygon.some((corner) => distance(worldPoint, corner) <= 0.35);
}

export function SimulationCanvas({
  scenario,
  spec,
  pose,
  history,
  selectedObstacleId,
  overlays,
  activeGear,
  cameraMode,
  manualViewAngleDeg,
  controlScheme,
  targetCommandAngle,
  activeClearancePoints,
  predictiveArc,
  radarReadings,
  goalCompleted,
  onObstacleSelect,
  onScenarioChange,
  onPoseChange,
  onRotateView,
  onSnapViewToVehicle,
  onToggleCameraMode,
}: SimulationCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [camera, setCamera] = useState<CameraState>({ zoom: 1, panX: 0, panY: 0 });
  const [cursorStyle, setCursorStyle] = useState<string>("default");
  const [viewportTick, setViewportTick] = useState(0);

  // Reset camera pan/zoom when switching scenario template or camera mode
  useEffect(() => {
    setCamera({ zoom: 1, panX: 0, panY: 0 });
  }, [scenario.templateId, cameraMode]);

  // Observe container resize so canvas stays sharp on window resize (especially Tauri desktop resize)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      setViewportTick((t) => t + 1);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const view = getTransform(
      canvas,
      scenario,
      spec,
      pose,
      camera,
      cameraMode,
      manualViewAngleDeg,
      dragState?.frozenCamera,
    );
    ctx.save();
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // 1. Base architectural asphalt/concrete surface
    ctx.fillStyle = "#262f3b";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Draw subtle scenario ground plate (polygon so it rotates cleanly)
    const groundPlate = [
      worldToCanvas({ x: scenario.bounds.minX, y: scenario.bounds.maxY }, view),
      worldToCanvas({ x: scenario.bounds.maxX, y: scenario.bounds.maxY }, view),
      worldToCanvas({ x: scenario.bounds.maxX, y: scenario.bounds.minY }, view),
      worldToCanvas({ x: scenario.bounds.minX, y: scenario.bounds.minY }, view),
    ];
    drawPolygon(ctx, groundPlate);
    ctx.fillStyle = "#303a47";
    ctx.fill();

    // Scenario-specific lane surface shading (polygon so it rotates cleanly)
    if (scenario.templateId === "garage-reverse") {
      const laneTop = scenario.layout.laneWidth / 2;
      const laneBottom = -scenario.layout.laneWidth / 2;
      const lanePoly = [
        worldToCanvas({ x: scenario.bounds.minX, y: laneTop }, view),
        worldToCanvas({ x: scenario.bounds.maxX, y: laneTop }, view),
        worldToCanvas({ x: scenario.bounds.maxX, y: laneBottom }, view),
        worldToCanvas({ x: scenario.bounds.minX, y: laneBottom }, view),
      ];
      drawPolygon(ctx, lanePoly);
      ctx.fillStyle = "#232b35";
      ctx.fill();
    }

    // 2. Subtle 1m engineering grid
    const minGX = Math.floor(scenario.bounds.minX) - 2;
    const maxGX = Math.ceil(scenario.bounds.maxX) + 2;
    const minGY = Math.floor(scenario.bounds.minY) - 2;
    const maxGY = Math.ceil(scenario.bounds.maxY) + 2;
    for (let x = minGX; x <= maxGX; x += GRID_STEP) {
      const from = worldToCanvas({ x, y: minGY }, view);
      const to = worldToCanvas({ x, y: maxGY }, view);
      ctx.strokeStyle = x % 5 === 0 ? "rgba(148, 163, 184, 0.16)" : "rgba(148, 163, 184, 0.065)";
      ctx.lineWidth = x === 0 ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    }
    for (let y = minGY; y <= maxGY; y += GRID_STEP) {
      const from = worldToCanvas({ x: minGX, y }, view);
      const to = worldToCanvas({ x: maxGX, y }, view);
      ctx.strokeStyle = y % 5 === 0 ? "rgba(148, 163, 184, 0.16)" : "rgba(148, 163, 184, 0.065)";
      ctx.lineWidth = y === 0 ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    }

    // 3. Target Zone highlight
    if (scenario.targetZone && overlays.showTargetGuide) {
      const tz = scenario.targetZone;
      const poly = targetZonePolygon(tz).map((p) => worldToCanvas(p, view));
      drawPolygon(ctx, poly);
      ctx.fillStyle = goalCompleted ? "rgba(16, 185, 129, 0.28)" : "rgba(16, 185, 129, 0.13)";
      ctx.fill();
      ctx.setLineDash([8, 6]);
      ctx.lineWidth = goalCompleted ? 3 : 2;
      ctx.strokeStyle = goalCompleted ? "#34d399" : "rgba(52, 211, 153, 0.78)";
      ctx.stroke();
      ctx.setLineDash([]);

      // Target centerline alignment guide
      const axisStart = worldToCanvas(localToWorld({ x: -tz.width * 0.42, y: 0 }, tz), view);
      const axisEnd = worldToCanvas(localToWorld({ x: tz.width * 0.42, y: 0 }, tz), view);
      ctx.beginPath();
      ctx.moveTo(axisStart.x, axisStart.y);
      ctx.lineTo(axisEnd.x, axisEnd.y);
      ctx.strokeStyle = "rgba(52, 211, 153, 0.48)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Target label badge
      const labelPos = worldToCanvas({ x: tz.x, y: tz.y }, view);
      drawPillLabel(
        ctx,
        goalCompleted ? `✓ ${tz.label}` : tz.label,
        labelPos.x,
        labelPos.y,
        goalCompleted ? "rgba(5, 150, 105, 0.92)" : "rgba(15, 23, 42, 0.75)",
        goalCompleted ? "#ffffff" : "#6ee7b7",
        11 * dpr,
      );
    }

    // 4. Parking & lane markings
    for (const line of scenario.parkingLines) {
      const start = worldToCanvas({ x: line.x1, y: line.y1 }, view);
      const end = worldToCanvas({ x: line.x2, y: line.y2 }, view);
      if (line.style === "slot" || !line.style) {
        ctx.setLineDash([]);
        ctx.strokeStyle = "rgba(248, 250, 252, 0.86)";
        ctx.lineWidth = 2.2 * dpr;
      } else if (line.style === "lane-edge") {
        ctx.setLineDash([12 * dpr, 10 * dpr]);
        ctx.strokeStyle = "rgba(250, 204, 21, 0.58)";
        ctx.lineWidth = 2 * dpr;
      } else {
        ctx.setLineDash([]);
        ctx.strokeStyle = "rgba(148, 163, 184, 0.45)";
        ctx.lineWidth = 2 * dpr;
      }
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    for (const arrow of scenario.arrows) {
      drawArrow(ctx, arrow, view);
    }

    // 5. History swept envelope & rear axle path
    if (overlays.showSweptEnvelope && history.length > 0) {
      for (const step of history) {
        if (step.action !== "forward" && step.action !== "reverse") continue;
        // Sample every 2nd sub-sample for smooth, crisp visual density
        for (let idx = 0; idx < step.samples.length; idx += 2) {
          const sample = step.samples[idx];
          const polygon = carPolygon(spec, sample).map((p) => worldToCanvas(p, view));
          drawPolygon(ctx, polygon);
          ctx.fillStyle = step.collided ? "rgba(239, 68, 68, 0.08)" : "rgba(245, 158, 11, 0.065)";
          ctx.fill();
        }
      }
      const centerTrack = history
        .flatMap((step) => step.samples)
        .map((sample) => worldToCanvas({ x: sample.x, y: sample.y }, view));
      if (centerTrack.length > 1) {
        drawPolyline(ctx, centerTrack);
        ctx.strokeStyle = "#f59e0b";
        ctx.lineWidth = 2.4 * dpr;
        ctx.stroke();
      }
    }

    // 6. Predictive steering guide arcs (like 360 surround camera dynamic lines)
    if (overlays.showPrediction && predictiveArc) {
      const arcColor = predictiveArc.willCollide ? "rgba(239, 68, 68, 0.85)" : "rgba(56, 189, 248, 0.85)";
      const rearArcColor = predictiveArc.willCollide ? "rgba(249, 115, 22, 0.65)" : "rgba(52, 211, 153, 0.72)";

      ctx.save();
      ctx.lineWidth = 2.2 * dpr;
      ctx.setLineDash([8 * dpr, 5 * dpr]);
      // Front corner arcs
      ctx.strokeStyle = arcColor;
      drawPolyline(
        ctx,
        predictiveArc.frontLeftPath.map((p) => worldToCanvas(p, view)),
      );
      ctx.stroke();
      drawPolyline(
        ctx,
        predictiveArc.frontRightPath.map((p) => worldToCanvas(p, view)),
      );
      ctx.stroke();

      // Rear corner arcs (inner wheel path!)
      ctx.strokeStyle = rearArcColor;
      ctx.lineWidth = 1.8 * dpr;
      ctx.setLineDash([4 * dpr, 4 * dpr]);
      drawPolyline(
        ctx,
        predictiveArc.rearLeftPath.map((p) => worldToCanvas(p, view)),
      );
      ctx.stroke();
      drawPolyline(
        ctx,
        predictiveArc.rearRightPath.map((p) => worldToCanvas(p, view)),
      );
      ctx.stroke();
      ctx.setLineDash([]);

      // Ghost pose at end of preview
      const endPose = predictiveArc.poses[predictiveArc.poses.length - 1];
      if (endPose) {
        const endPoly = carPolygon(spec, endPose, overlays.includeMirrors).map((p) => worldToCanvas(p, view));
        drawPolygon(ctx, endPoly);
        ctx.strokeStyle = predictiveArc.willCollide ? "rgba(239, 68, 68, 0.45)" : "rgba(56, 189, 248, 0.35)";
        ctx.lineWidth = 1.4 * dpr;
        ctx.stroke();
      }

      // Collision prediction marker
      if (predictiveArc.willCollide && predictiveArc.collisionPoint) {
        const cp = worldToCanvas(predictiveArc.collisionPoint, view);
        const s = 7 * dpr;
        ctx.strokeStyle = "#ef4444";
        ctx.lineWidth = 3 * dpr;
        ctx.beginPath();
        ctx.moveTo(cp.x - s, cp.y - s);
        ctx.lineTo(cp.x + s, cp.y + s);
        ctx.moveTo(cp.x + s, cp.y - s);
        ctx.lineTo(cp.x - s, cp.y + s);
        ctx.stroke();

        const distText =
          predictiveArc.collisionDistance !== null
            ? `预警 ${predictiveArc.collisionDistance.toFixed(1)}m 碰撞`
            : "路径碰撞预警";
        drawPillLabel(ctx, distText, cp.x, cp.y - 18 * dpr, "rgba(220, 38, 38, 0.94)", "#ffffff", 11 * dpr);
      }
      ctx.restore();
    }

    // 7. Instantaneous Center of Rotation (ICR) educational overlay
    if (overlays.showIcr && predictiveArc?.icr && predictiveArc.turningRadius) {
      const icrPt = worldToCanvas(predictiveArc.icr, view);
      const rearPt = worldToCanvas({ x: pose.x, y: pose.y }, view);
      const corners = carPolygon(spec, pose);
      // Connect ICR to rear axle center and front outer corner
      ctx.save();
      ctx.setLineDash([5 * dpr, 5 * dpr]);
      ctx.strokeStyle = "rgba(168, 85, 247, 0.72)";
      ctx.lineWidth = 1.6 * dpr;
      ctx.beginPath();
      ctx.moveTo(icrPt.x, icrPt.y);
      ctx.lineTo(rearPt.x, rearPt.y);
      ctx.stroke();

      const outerCorner =
        distance(predictiveArc.icr, corners[0]) > distance(predictiveArc.icr, corners[1]) ? corners[0] : corners[1];
      const outerPt = worldToCanvas(outerCorner, view);
      ctx.beginPath();
      ctx.moveTo(icrPt.x, icrPt.y);
      ctx.lineTo(outerPt.x, outerPt.y);
      ctx.strokeStyle = "rgba(236, 72, 153, 0.65)";
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.arc(icrPt.x, icrPt.y, 5 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = "#a855f7";
      ctx.fill();
      drawPillLabel(
        ctx,
        `ICR R=${predictiveArc.turningRadius.toFixed(2)}m`,
        icrPt.x,
        icrPt.y - 14 * dpr,
        "rgba(88, 28, 135, 0.9)",
        "#f3e8ff",
        10.5 * dpr,
      );
      ctx.restore();
    }

    // 8. Obstacles (pillars, walls, curbs, parked cars, cones, wheel stops)
    for (const obstacle of scenario.obstacles) {
      const isSelected = obstacle.id === selectedObstacleId;
      if (obstacle.kind === "rect") {
        if (obstacle.role === "parked-car") {
          drawParkedCar(ctx, obstacle, view, isSelected);
          continue;
        }
        const polygon = obstacleToPolygon(obstacle).map((point) => worldToCanvas(point, view));
        drawPolygon(ctx, polygon);

        if (obstacle.role === "wheel-stop") {
          ctx.fillStyle = "#1f2937";
          ctx.fill();
          const center = worldToCanvas({ x: obstacle.x, y: obstacle.y }, view);
          const sw = (obstacle.width * view.scale) / 5;
          const sh = obstacle.height * view.scale;
          ctx.save();
          ctx.translate(center.x, center.y);
          ctx.rotate(-(obstacle.rotation + view.rotation));
          ctx.fillStyle = "#facc15";
          ctx.fillRect(-sw * 1.5, -sh / 2, sw, sh);
          ctx.fillRect(sw * 0.5, -sh / 2, sw, sh);
          ctx.restore();
          continue;
        }

        if (obstacle.role === "pillar") {
          ctx.fillStyle = "#cbd5e1";
          ctx.fill();
          ctx.lineWidth = isSelected ? 3.5 * dpr : 1.8 * dpr;
          ctx.strokeStyle = isSelected ? "#f59e0b" : "#475569";
          ctx.stroke();

          // Yellow-black hazard warning band on concrete pillar (rotates with obstacle & view)
          const center = worldToCanvas({ x: obstacle.x, y: obstacle.y }, view);
          const pw = obstacle.width * view.scale;
          const ph = obstacle.height * view.scale;
          const stripH = Math.max(4, ph * 0.26);
          ctx.save();
          ctx.translate(center.x, center.y);
          ctx.rotate(-(obstacle.rotation + view.rotation));
          ctx.fillStyle = "#111827";
          ctx.fillRect(-pw / 2 + 2, ph / 2 - stripH - 2, pw - 4, stripH);
          ctx.fillStyle = "#facc15";
          ctx.fillRect(-pw / 6, ph / 2 - stripH - 2, pw / 3, stripH);
          ctx.restore();
        } else if (obstacle.role === "curb") {
          ctx.fillStyle = "#64748b";
          ctx.fill();
          ctx.lineWidth = isSelected ? 3 * dpr : 2 * dpr;
          ctx.strokeStyle = isSelected ? "#f59e0b" : "#94a3b8";
          ctx.stroke();
        } else {
          // Wall
          ctx.fillStyle = "#475569";
          ctx.fill();
          ctx.lineWidth = isSelected ? 3 * dpr : 1.5 * dpr;
          ctx.strokeStyle = isSelected ? "#f59e0b" : "#1e293b";
          ctx.stroke();
        }
      } else {
        const center = worldToCanvas({ x: obstacle.x, y: obstacle.y }, view);
        const rPx = obstacle.radius * view.scale;
        if (obstacle.role === "cone") {
          // High-visibility traffic cone
          ctx.beginPath();
          ctx.arc(center.x, center.y, rPx, 0, Math.PI * 2);
          ctx.fillStyle = "#f97316";
          ctx.fill();
          ctx.lineWidth = isSelected ? 3 * dpr : 1.5 * dpr;
          ctx.strokeStyle = isSelected ? "#fde047" : "#7c2d12";
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(center.x, center.y, rPx * 0.56, 0, Math.PI * 2);
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = Math.max(2, rPx * 0.2);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(center.x, center.y, rPx, 0, Math.PI * 2);
          ctx.fillStyle = "#94a3b8";
          ctx.fill();
          ctx.lineWidth = isSelected ? 3.5 * dpr : 2 * dpr;
          ctx.strokeStyle = isSelected ? "#f59e0b" : "#334155";
          ctx.stroke();
        }
      }
    }

    // 9. Virtual 360° radar arcs around vehicle
    if (overlays.showRadar) {
      drawRadarOverlay(ctx, spec, pose, radarReadings, view);
    }

    // 10. Ego Vehicle
    const isCurrentlyCollided = activeClearancePoints.some((c) => c.collided);
    drawEgoVehicle(ctx, spec, pose, view, overlays, activeGear, isCurrentlyCollided, goalCompleted);

    // 10b. Control-scheme visual cues around the vehicle
    if (controlScheme === "screen-smart" && targetCommandAngle !== null) {
      const centerWorld = vehicleCenter(spec, pose);
      const startPt = worldToCanvas(centerWorld, view);
      const arrowLen = Math.max(1.9, spec.length * 0.55);
      const endWorld = {
        x: centerWorld.x + Math.cos(targetCommandAngle) * arrowLen,
        y: centerWorld.y + Math.sin(targetCommandAngle) * arrowLen,
      };
      const endPt = worldToCanvas(endWorld, view);
      const screenAngle = Math.atan2(endPt.y - startPt.y, endPt.x - startPt.x);
      const headSize = 10 * dpr;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(startPt.x, startPt.y);
      ctx.lineTo(endPt.x, endPt.y);
      ctx.strokeStyle = activeGear === "R" ? "rgba(251, 146, 60, 0.92)" : "rgba(56, 189, 248, 0.92)";
      ctx.lineWidth = 3 * dpr;
      ctx.setLineDash([7 * dpr, 4 * dpr]);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.moveTo(endPt.x, endPt.y);
      ctx.lineTo(endPt.x - headSize * Math.cos(screenAngle - 0.5), endPt.y - headSize * Math.sin(screenAngle - 0.5));
      ctx.lineTo(endPt.x - headSize * Math.cos(screenAngle + 0.5), endPt.y - headSize * Math.sin(screenAngle + 0.5));
      ctx.closePath();
      ctx.fillStyle = activeGear === "R" ? "#fb923c" : "#38bdf8";
      ctx.fill();
      ctx.restore();
    } else if (controlScheme === "rotation-gear") {
      // Subtle Q (CCW) / E (CW) steering rotation labels flanking the front wheels
      const leftCue = worldToCanvas(localToWorld({ x: spec.wheelbase + 0.15, y: spec.width / 2 + 0.62 }, pose), view);
      const rightCue = worldToCanvas(localToWorld({ x: spec.wheelbase + 0.15, y: -(spec.width / 2 + 0.62) }, pose), view);
      drawPillLabel(ctx, "↺ Q", leftCue.x, leftCue.y, "rgba(15, 23, 42, 0.72)", "#7dd3fc", 9.5 * dpr);
      drawPillLabel(ctx, "E ↻", rightCue.x, rightCue.y, "rgba(15, 23, 42, 0.72)", "#fdba74", 9.5 * dpr);
    }

    // Rotation handle in front of ego car
    const rotationAnchor = worldToCanvas(vehicleFrontCenter(spec, pose), view);
    const rotationHandle = worldToCanvas(vehicleRotationHandlePoint(spec, pose), view);
    ctx.beginPath();
    ctx.moveTo(rotationAnchor.x, rotationAnchor.y);
    ctx.lineTo(rotationHandle.x, rotationHandle.y);
    ctx.strokeStyle = "rgba(249, 115, 22, 0.85)";
    ctx.lineWidth = 1.8 * dpr;
    ctx.setLineDash([5 * dpr, 4 * dpr]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(rotationHandle.x, rotationHandle.y, 6.5 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = "#fff7ed";
    ctx.fill();
    ctx.lineWidth = 2.4 * dpr;
    ctx.strokeStyle = "#f97316";
    ctx.stroke();

    // 11. Nearest clearance dimension lines & numeric distance labels
    if (overlays.showClearanceLines) {
      for (const clearance of activeClearancePoints) {
        if (!clearance.carPoint || !clearance.obstaclePoint || clearance.distance > 2.6) continue;
        const a = worldToCanvas(clearance.carPoint, view);
        const b = worldToCanvas(clearance.obstaclePoint, view);
        const isDanger = clearance.collided || clearance.distance <= 0.25;
        const isWarn = !isDanger && clearance.distance <= 0.55;
        const color = isDanger ? "#ef4444" : isWarn ? "#f97316" : "#38bdf8";

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = color;
        ctx.lineWidth = (isDanger ? 2.6 : 1.8) * dpr;
        ctx.setLineDash([6 * dpr, 4 * dpr]);
        ctx.stroke();
        ctx.setLineDash([]);

        for (const pt of [a, b]) {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 3.5 * dpr, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.fill();
        }

        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2;
        drawPillLabel(
          ctx,
          clearance.collided ? "碰撞" : `${clearance.distance.toFixed(2)}m`,
          midX,
          midY - 10 * dpr,
          isDanger ? "rgba(220, 38, 38, 0.92)" : isWarn ? "rgba(234, 88, 12, 0.9)" : "rgba(15, 23, 42, 0.85)",
          "#ffffff",
          10.5 * dpr,
        );
      }
    }

    ctx.restore();
  }, [
    activeClearancePoints,
    activeGear,
    camera,
    cameraMode,
    controlScheme,
    dragState?.frozenCamera,
    goalCompleted,
    history,
    manualViewAngleDeg,
    overlays,
    pose,
    predictiveArc,
    radarReadings,
    scenario,
    selectedObstacleId,
    spec,
    targetCommandAngle,
    viewportTick,
  ]);

  function handleWheel(event: React.WheelEvent<HTMLCanvasElement>): void {
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.12 : 0.89;
    setCamera((prev) => ({
      ...prev,
      zoom: clamp(prev.zoom * factor, 0.55, 3.2),
    }));
  }

  function handleMouseDown(event: React.MouseEvent<HTMLCanvasElement>): void {
    const canvas = canvasRef.current;
    if (!canvas) return;
    event.preventDefault();

    // Middle-click, right-click, or Shift+click pans camera
    if (event.button === 1 || event.button === 2 || event.shiftKey) {
      setDragState({
        kind: "pan",
        offsetX: 0,
        offsetY: 0,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startPanX: camera.panX,
        startPanY: camera.panY,
      });
      setCursorStyle("grabbing");
      return;
    }

    const localPoint = eventPointToCanvas(event, canvas);
    const view = getTransform(canvas, scenario, spec, pose, camera, cameraMode, manualViewAngleDeg);
    const worldPoint = canvasToWorld(localPoint, view);
    const frozenCamera: FrozenCameraAnchor | undefined =
      cameraMode === "head-up"
        ? { anchorX: view.anchorX, anchorY: view.anchorY, rotation: view.rotation }
        : undefined;

    const rotationHandlePoint = vehicleRotationHandlePoint(spec, pose);
    if (distance(worldPoint, rotationHandlePoint) <= 0.55) {
      setDragState({
        kind: "vehicle-rotate",
        offsetX: 0,
        offsetY: 0,
        headingOffset: normalizeAngle(Math.atan2(worldPoint.y - pose.y, worldPoint.x - pose.x) - pose.heading),
        frozenCamera,
      });
      setCursorStyle("grabbing");
      onObstacleSelect(null);
      return;
    }

    if (pointHitsVehicle(worldPoint, spec, pose)) {
      setDragState({
        kind: "vehicle-move",
        offsetX: worldPoint.x - pose.x,
        offsetY: worldPoint.y - pose.y,
        frozenCamera,
      });
      setCursorStyle("grabbing");
      onObstacleSelect(null);
      return;
    }

    const pickedId = pickObstacle(worldPoint, scenario.obstacles);
    onObstacleSelect(pickedId);
    if (!pickedId) {
      // Allow dragging empty background to pan smoothly
      setDragState({
        kind: "pan",
        offsetX: 0,
        offsetY: 0,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startPanX: camera.panX,
        startPanY: camera.panY,
      });
      setCursorStyle("grabbing");
      return;
    }
    const obstacle = scenario.obstacles.find((item) => item.id === pickedId);
    if (!obstacle) return;
    setDragState({
      kind: "obstacle",
      targetId: obstacle.id,
      offsetX: worldPoint.x - obstacle.x,
      offsetY: worldPoint.y - obstacle.y,
    });
    setCursorStyle("grabbing");
  }

  function handleMouseMove(event: React.MouseEvent<HTMLCanvasElement>): void {
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (!dragState) {
      const localPoint = eventPointToCanvas(event, canvas);
      const view = getTransform(canvas, scenario, spec, pose, camera, cameraMode, manualViewAngleDeg);
      const worldPoint = canvasToWorld(localPoint, view);
      if (
        distance(worldPoint, vehicleRotationHandlePoint(spec, pose)) <= 0.55 ||
        pointHitsVehicle(worldPoint, spec, pose) ||
        pickObstacle(worldPoint, scenario.obstacles)
      ) {
        setCursorStyle("grab");
      } else {
        setCursorStyle("default");
      }
      return;
    }

    event.preventDefault();
    if (dragState.kind === "pan") {
      const dpr = window.devicePixelRatio || 1;
      const dx = (event.clientX - (dragState.startClientX ?? 0)) * dpr;
      const dy = (event.clientY - (dragState.startClientY ?? 0)) * dpr;
      setCamera((prev) => ({
        ...prev,
        panX: (dragState.startPanX ?? 0) + dx,
        panY: (dragState.startPanY ?? 0) + dy,
      }));
      return;
    }

    const localPoint = eventPointToCanvas(event, canvas);
    const view = getTransform(
      canvas,
      scenario,
      spec,
      pose,
      camera,
      cameraMode,
      manualViewAngleDeg,
      dragState.frozenCamera,
    );
    const worldPoint = canvasToWorld(localPoint, view);

    if (dragState.kind === "obstacle" && dragState.targetId) {
      const nextObstacles = scenario.obstacles.map((obstacle) =>
        obstacle.id === dragState.targetId
          ? translateObstacle(obstacle, worldPoint.x - dragState.offsetX, worldPoint.y - dragState.offsetY)
          : obstacle,
      );
      onScenarioChange({ ...scenario, obstacles: nextObstacles });
      return;
    }

    if (dragState.kind === "vehicle-rotate") {
      const pointerAngle = Math.atan2(worldPoint.y - pose.y, worldPoint.x - pose.x);
      const nextHeading = normalizeAngle(pointerAngle - (dragState.headingOffset ?? 0));
      onPoseChange({ ...pose, heading: nextHeading });
      return;
    }

    onPoseChange({
      ...pose,
      x: worldPoint.x - dragState.offsetX,
      y: worldPoint.y - dragState.offsetY,
    });
  }

  function handleMouseUp(): void {
    setDragState(null);
    setCursorStyle("default");
  }

  const activeCompassDeg =
    cameraMode === "head-up" ? -Math.round(((Math.PI / 2 - pose.heading) * 180) / Math.PI) : -manualViewAngleDeg;

  return (
    <div className="canvas-viewport">
      <canvas
        ref={canvasRef}
        className="simulation-canvas"
        style={{ cursor: cursorStyle }}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onContextMenu={(e) => e.preventDefault()}
      />
      {(cameraMode === "head-up" || manualViewAngleDeg !== 0) && (
        <button
          type="button"
          className="canvas-compass-chip"
          title={cameraMode === "head-up" ? "当前为车头朝上跟随视角，点击切换回固定俯视 (V)" : "点击恢复默认北向上视角"}
          onClick={() => {
            if (cameraMode === "head-up") {
              onToggleCameraMode();
            } else {
              onRotateView(-manualViewAngleDeg);
            }
          }}
        >
          <span className="compass-arrow" style={{ transform: `rotate(${activeCompassDeg}deg)` }}>
            ▲
          </span>
          <span>{cameraMode === "head-up" ? "车头朝上" : `视角 ${manualViewAngleDeg}°`}</span>
        </button>
      )}
      <div className="canvas-camera-bar">
        <div className="canvas-rotate-controls">
          <button
            type="button"
            className="zoom-btn"
            title="画布逆时针旋转 90° ([)"
            onClick={() => onRotateView(90)}
          >
            ↺ 90°
          </button>
          <button
            type="button"
            className="zoom-btn zoom-label"
            title="一键旋转画布使车头大致朝上（静态不跟随）"
            onClick={onSnapViewToVehicle}
          >
            对齐车头
          </button>
          <button
            type="button"
            className="zoom-btn"
            title="画布顺时针旋转 90° (])"
            onClick={() => onRotateView(-90)}
          >
            ↻ 90°
          </button>
        </div>
        <div className="canvas-zoom-controls">
          <button
            type="button"
            className="zoom-btn"
            title="放大视野"
            onClick={() => setCamera((c) => ({ ...c, zoom: clamp(c.zoom * 1.18, 0.55, 3.2) }))}
          >
            +
          </button>
          <button
            type="button"
            className="zoom-btn zoom-label"
            title="重置居中视野"
            onClick={() => setCamera({ zoom: 1, panX: 0, panY: 0 })}
          >
            {Math.round(camera.zoom * 100)}%
          </button>
          <button
            type="button"
            className="zoom-btn"
            title="缩小视野"
            onClick={() => setCamera((c) => ({ ...c, zoom: clamp(c.zoom * 0.85, 0.55, 3.2) }))}
          >
            −
          </button>
        </div>
      </div>
      <div className="canvas-legend-chip">
        <span>滚轮缩放 · 拖动空白平移 · 拖动车辆/橘点旋转 · [ / ] 旋转视角 · V 切换车头朝上</span>
      </div>
    </div>
  );
}
