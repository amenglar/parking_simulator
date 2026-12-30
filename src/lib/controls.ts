import type { CameraMode, ControlScheme, DriveMode, VehiclePose } from "../types";
import { clamp, normalizeAngle, radToDeg } from "./geometry";

export interface ScreenSmartCommand {
  direction: "forward" | "reverse";
  targetSteeringDeg: number;
  targetWorldAngle: number;
}

export interface ControlSchemeInfo {
  id: ControlScheme;
  label: string;
  shortDesc: string;
  hintSmooth: string;
  hintStep: string;
}

export const CONTROL_SCHEMES: ControlSchemeInfo[] = [
  {
    id: "vehicle",
    label: "车身驾驶",
    shortDesc: "W/S 或 ↑/↓ 按车头前后行驶，A/D 或 ←/→ 打方向盘，Space 回正",
    hintSmooth: "W/S 或 ↑/↓ 前进倒车 · A/D 或 ←/→ 打方向 · Space 回正 · Shift 慢速微调",
    hintStep: "步进模式：W/S 或 ↑/↓ 单步前后 · A/D 或 ←/→ 单步打轮 · Space 回正",
  },
  {
    id: "screen-smart",
    label: "屏幕方向",
    shortDesc: "↑↓←→ / WASD 直接指向屏幕目标方向（支持8方向斜向），自动换挡并转向",
    hintSmooth: "长按 ↑↓←→ / WASD 指向屏幕移动方向（支持斜向双键）· Q/E 微调轮角 · F 切挡 · Shift 慢速",
    hintStep: "步进模式：按 ↑↓←→ / WASD 沿屏幕方向单步走 · Q/E 微调轮角 · Space 回正",
  },
  {
    id: "rotation-gear",
    label: "旋转+挡位",
    shortDesc: "Q/E（或 A/D）按 ↺/↻ 旋转打轮，F/Tab 切 D/R 挡，Space 油门踏板，C 回正",
    hintSmooth: "Q/E ↺/↻ 打轮 · F/Tab 切 D/R 挡 · Space/W 踩油门 · S 反向微调 · C 回正 · Shift 慢速",
    hintStep: "步进模式：Q/E ↺/↻ 单步打轮 · F/Tab 切 D/R 挡 · Space/W 走一步 · C 回正",
  },
];

export function getControlSchemeInfo(scheme: ControlScheme): ControlSchemeInfo {
  return CONTROL_SCHEMES.find((item) => item.id === scheme) ?? CONTROL_SCHEMES[0];
}

export function getControlHint(scheme: ControlScheme, driveMode: DriveMode): string {
  const info = getControlSchemeInfo(scheme);
  return driveMode === "smooth" ? info.hintSmooth : info.hintStep;
}

export function getCameraModeLabel(mode: CameraMode): string {
  return mode === "head-up" ? "车头朝上" : "固定俯视";
}

/**
 * Computes Ackermann steering angle and forward/reverse gear from a screen-space
 * directional input vector (inputX: right=+1, inputY: up=+1), accounting for any
 * canvas view rotation (counter-clockwise radians in math space).
 *
 * Around the +/-90° perpendicular boundary, prefers `preferredGear` (with a small
 * hysteresis margin) so pressing straight down into a perpendicular garage bay
 * naturally reverses when in R gear or drives forward when in D gear.
 */
export function computeScreenSmartControl(
  inputX: number,
  inputY: number,
  pose: Pick<VehiclePose, "heading">,
  viewRotationRad: number,
  preferredGear: "D" | "R",
  maxSteeringDeg: number,
): ScreenSmartCommand | null {
  if (inputX === 0 && inputY === 0) {
    return null;
  }

  const screenAngle = Math.atan2(inputY, inputX);
  const targetWorldAngle = normalizeAngle(screenAngle - viewRotationRad);
  const deltaFwd = normalizeAngle(targetWorldAngle - pose.heading);
  const absDeltaFwdDeg = Math.abs(radToDeg(deltaFwd));

  // Hysteresis around 90 degrees so near-perpendicular presses honor activeGear
  const reverseThresholdDeg = preferredGear === "R" ? 82 : 98;
  const direction: "forward" | "reverse" = absDeltaFwdDeg > reverseThresholdDeg ? "reverse" : "forward";

  const STEER_GAIN = 1.5;
  const DEADZONE_DEG = 1.5;

  if (direction === "forward") {
    const errorDeg = radToDeg(deltaFwd);
    const targetSteeringDeg =
      Math.abs(errorDeg) <= DEADZONE_DEG
        ? 0
        : clamp(errorDeg * STEER_GAIN, -maxSteeringDeg, maxSteeringDeg);
    return {
      direction,
      targetSteeringDeg,
      targetWorldAngle,
    };
  }

  // Reversing: align rear heading (heading + PI) toward targetWorldAngle.
  // Note: in Ackermann kinematics, reversing with positive steeringDeg (left steer)
  // decreases heading (clockwise), swinging the rear clockwise (smaller angle).
  const rearHeading = normalizeAngle(pose.heading + Math.PI);
  const deltaRev = normalizeAngle(targetWorldAngle - rearHeading);
  const errorDeg = radToDeg(deltaRev);
  const targetSteeringDeg =
    Math.abs(errorDeg) <= DEADZONE_DEG
      ? 0
      : clamp(-errorDeg * STEER_GAIN, -maxSteeringDeg, maxSteeringDeg);

  return {
    direction,
    targetSteeringDeg,
    targetWorldAngle,
  };
}

/**
 * Returns the nearest 90-degree CCW view rotation (0 | 90 | 180 | 270) that orients
 * the vehicle's nose closest to screen-UP (+90° in math space).
 */
export function computeSnapViewAngleDeg(headingRad: number): number {
  const desiredDeg = 90 - radToDeg(headingRad);
  const snapped = Math.round(desiredDeg / 90) * 90;
  return ((snapped % 360) + 360) % 360;
}

/**
 * Advances current steering angle smoothly toward targetSteeringDeg at `rateDegPerSec`.
 */
export function slewSteering(
  currentDeg: number,
  targetDeg: number,
  rateDegPerSec: number,
  dt: number,
): number {
  const diff = targetDeg - currentDeg;
  const maxStep = rateDegPerSec * dt;
  if (Math.abs(diff) <= maxStep) {
    return targetDeg;
  }
  return currentDeg + Math.sign(diff) * maxStep;
}
