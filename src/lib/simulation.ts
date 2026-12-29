import type {
  ClearanceResult,
  ControlAction,
  GoalEvaluation,
  Obstacle,
  Point,
  PredictiveArcResult,
  RadarAlertLevel,
  RadarSectorId,
  RadarSectorReading,
  Scenario,
  SimulationStep,
  VehiclePose,
  VehicleSpec,
} from "../types";
import {
  carPolygon,
  clamp,
  computeICR,
  degToRad,
  distance,
  effectiveVehicleWidth,
  localToWorld,
  normalizeAngle,
  obstacleDistance,
  pointInPolygon,
  radToDeg,
  shortestAngleDiff,
  targetZonePolygon,
  vehicleCenter,
  worldToLocal,
} from "./geometry";

/**
 * Exact Ackermann circular arc integration for bicycle kinematics.
 * Avoids Euler integration drift at large steering angles.
 */
export function stepAckermann(pose: VehiclePose, spec: VehicleSpec, signedDistance: number): VehiclePose {
  const steeringRad = degToRad(pose.steeringDeg);
  const tanDelta = Math.tan(steeringRad);

  if (Math.abs(tanDelta) < 1e-6) {
    return {
      ...pose,
      x: pose.x + signedDistance * Math.cos(pose.heading),
      y: pose.y + signedDistance * Math.sin(pose.heading),
    };
  }

  const radius = spec.wheelbase / tanDelta;
  const deltaHeading = signedDistance / radius;
  const nextHeading = pose.heading + deltaHeading;

  return {
    ...pose,
    x: pose.x + radius * (Math.sin(nextHeading) - Math.sin(pose.heading)),
    y: pose.y - radius * (Math.cos(nextHeading) - Math.cos(pose.heading)),
    heading: normalizeAngle(nextHeading),
  };
}

export function advancePose(
  pose: VehiclePose,
  spec: VehicleSpec,
  signedDistance: number,
  subSteps = 12,
): VehiclePose[] {
  const samples: VehiclePose[] = [];
  let nextPose = { ...pose };
  const perStep = signedDistance / subSteps;

  for (let index = 0; index < subSteps; index += 1) {
    nextPose = stepAckermann(nextPose, spec, perStep);
    samples.push(nextPose);
  }

  return samples;
}

export function evaluatePose(
  spec: VehicleSpec,
  pose: VehiclePose,
  obstacles: Obstacle[],
  includeMirrors = false,
): ClearanceResult {
  const polygon = carPolygon(spec, pose, includeMirrors);
  let best: ClearanceResult = {
    obstacleId: null,
    obstacleName: null,
    distance: Number.POSITIVE_INFINITY,
    collided: false,
  };

  for (const obstacle of obstacles) {
    if (!obstacle.collidable) {
      continue;
    }
    const result = obstacleDistance(polygon, obstacle);
    if (result.collided) {
      return {
        obstacleId: obstacle.id,
        obstacleName: obstacle.name,
        distance: 0,
        collided: true,
        carPoint: result.carPoint,
        obstaclePoint: result.obstaclePoint,
      };
    }
    if (result.distance < best.distance) {
      best = {
        obstacleId: obstacle.id,
        obstacleName: obstacle.name,
        distance: result.distance,
        collided: false,
        carPoint: result.carPoint,
        obstaclePoint: result.obstaclePoint,
      };
    }
  }

  return best;
}

export function computeTopClearances(
  spec: VehicleSpec,
  pose: VehiclePose,
  obstacles: Obstacle[],
  limit = 3,
  includeMirrors = false,
): ClearanceResult[] {
  const polygon = carPolygon(spec, pose, includeMirrors);
  return obstacles
    .filter((obstacle) => obstacle.collidable)
    .map((obstacle) => {
      const result = obstacleDistance(polygon, obstacle);
      return {
        obstacleId: obstacle.id,
        obstacleName: obstacle.name,
        distance: result.distance,
        collided: result.collided,
        carPoint: result.carPoint,
        obstaclePoint: result.obstaclePoint,
      };
    })
    .sort((a, b) => a.distance - b.distance)
    .slice(0, limit);
}

function nextSteering(pose: VehiclePose, spec: VehicleSpec, action: ControlAction): VehiclePose {
  if (action === "steer-left") {
    return {
      ...pose,
      steeringDeg: clamp(pose.steeringDeg + spec.steeringStepDeg, -spec.maxSteeringDeg, spec.maxSteeringDeg),
    };
  }
  if (action === "steer-right") {
    return {
      ...pose,
      steeringDeg: clamp(pose.steeringDeg - spec.steeringStepDeg, -spec.maxSteeringDeg, spec.maxSteeringDeg),
    };
  }
  return { ...pose, steeringDeg: 0 };
}

export function simulateStep(
  action: Exclude<ControlAction, "reset">,
  pose: VehiclePose,
  spec: VehicleSpec,
  scenario: Scenario,
  customDistance?: number,
  includeMirrors = false,
): SimulationStep {
  if (action === "steer-left" || action === "steer-right" || action === "steer-center") {
    const nextPose = nextSteering(pose, spec, action);
    const clearance = evaluatePose(spec, nextPose, scenario.obstacles, includeMirrors);
    return {
      id: `${action}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      action,
      pose: nextPose,
      samples: [nextPose],
      collided: clearance.collided,
      clearance,
      distanceDelta: 0,
    };
  }

  const stepDist = customDistance ?? spec.stepDistance;
  const signedDistance = action === "forward" ? stepDist : -stepDist;
  const subSteps = Math.max(4, Math.ceil(Math.abs(signedDistance) / 0.04));
  const samples = advancePose(pose, spec, signedDistance, subSteps);
  let lastClearance = evaluatePose(spec, pose, scenario.obstacles, includeMirrors);
  let collisionDetected = lastClearance.collided;
  let finalPose = pose;
  const safeSamples: VehiclePose[] = [];

  for (const sample of samples) {
    const clearance = evaluatePose(spec, sample, scenario.obstacles, includeMirrors);
    safeSamples.push(sample);
    lastClearance = clearance;
    finalPose = sample;
    if (clearance.collided) {
      collisionDetected = true;
      break;
    }
  }

  return {
    id: `${action}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    action,
    pose: finalPose,
    samples: safeSamples,
    collided: collisionDetected,
    clearance: lastClearance,
    distanceDelta: signedDistance,
  };
}

/**
 * Computes real-time predictive wheel & corner swept arcs for the current steering wheel angle.
 * Shows learners exactly where front/rear corners will travel and if a collision is imminent.
 */
export function computePredictiveArc(
  pose: VehiclePose,
  spec: VehicleSpec,
  obstacles: Obstacle[],
  direction: "forward" | "reverse",
  previewDistance = 3.2,
  includeMirrors = false,
): PredictiveArcResult {
  const signedDist = direction === "forward" ? previewDistance : -previewDistance;
  const steps = 28;
  const poses = [pose, ...advancePose(pose, spec, signedDist, steps)];
  const frontLeftPath: Point[] = [];
  const frontRightPath: Point[] = [];
  const rearLeftPath: Point[] = [];
  const rearRightPath: Point[] = [];
  const centerPath: Point[] = [];

  let willCollide = false;
  let collisionDistance: number | null = null;
  let collisionPoint: Point | undefined;
  let collisionObstacleName: string | null | undefined;

  for (let i = 0; i < poses.length; i += 1) {
    const p = poses[i];
    const corners = carPolygon(spec, p, includeMirrors);
    // corners: [0] front-right, [1] front-left, [2] rear-left, [3] rear-right
    frontRightPath.push(corners[0]);
    frontLeftPath.push(corners[1]);
    rearLeftPath.push(corners[2]);
    rearRightPath.push(corners[3]);
    centerPath.push({ x: p.x, y: p.y });

    if (i > 0 && !willCollide) {
      const clearance = evaluatePose(spec, p, obstacles, includeMirrors);
      if (clearance.collided) {
        willCollide = true;
        collisionDistance = (i / steps) * previewDistance;
        collisionPoint = clearance.carPoint ?? clearance.obstaclePoint;
        collisionObstacleName = clearance.obstacleName;
      }
    }
  }

  const icrInfo = computeICR(spec, pose);
  return {
    direction,
    poses,
    frontLeftPath,
    frontRightPath,
    rearLeftPath,
    rearRightPath,
    centerPath,
    willCollide,
    collisionDistance,
    collisionPoint,
    collisionObstacleName,
    icr: icrInfo?.icr ?? null,
    turningRadius: icrInfo ? Math.abs(icrInfo.radius) : null,
  };
}

const RADAR_SECTORS: Array<{ id: RadarSectorId; label: string }> = [
  { id: "front-left", label: "左前角" },
  { id: "front", label: "正前方" },
  { id: "front-right", label: "右前角" },
  { id: "right", label: "右侧身" },
  { id: "rear-right", label: "右后角" },
  { id: "rear", label: "正后方" },
  { id: "rear-left", label: "左后角" },
  { id: "left", label: "左侧身" },
];

function classifyRadarLevel(dist: number): RadarAlertLevel {
  if (dist <= 0.25) return "danger";
  if (dist <= 0.55) return "warning";
  if (dist <= 1.05) return "caution";
  return "safe";
}

function sectorLocalPolylines(spec: VehicleSpec, includeMirrors: boolean): Record<RadarSectorId, Point[]> {
  const frontX = spec.wheelbase + spec.frontOverhang;
  const rearX = -spec.rearOverhang;
  const halfW = effectiveVehicleWidth(spec, includeMirrors) / 2;
  const bumperMidY = halfW * 0.5;
  const cornerLen = Math.min(0.85, spec.length * 0.2);

  return {
    "front-left": [
      { x: frontX - cornerLen, y: halfW },
      { x: frontX, y: halfW },
      { x: frontX, y: bumperMidY },
    ],
    front: [
      { x: frontX, y: -bumperMidY },
      { x: frontX, y: bumperMidY },
    ],
    "front-right": [
      { x: frontX, y: -bumperMidY },
      { x: frontX, y: -halfW },
      { x: frontX - cornerLen, y: -halfW },
    ],
    right: [
      { x: rearX + cornerLen, y: -halfW },
      { x: frontX - cornerLen, y: -halfW },
    ],
    "rear-right": [
      { x: rearX + cornerLen, y: -halfW },
      { x: rearX, y: -halfW },
      { x: rearX, y: -bumperMidY },
    ],
    rear: [
      { x: rearX, y: -bumperMidY },
      { x: rearX, y: bumperMidY },
    ],
    "rear-left": [
      { x: rearX, y: bumperMidY },
      { x: rearX, y: halfW },
      { x: rearX + cornerLen, y: halfW },
    ],
    left: [
      { x: rearX + cornerLen, y: halfW },
      { x: frontX - cornerLen, y: halfW },
    ],
  };
}

/**
 * 360-degree 8-sector virtual ultrasonic parking radar (PDC).
 * Evaluates exact distance from each physical bumper/side sensor zone to all collidable obstacles.
 */
export function computeRadarSectors(
  spec: VehicleSpec,
  pose: VehiclePose,
  obstacles: Obstacle[],
  includeMirrors = false,
): RadarSectorReading[] {
  const collidables = obstacles.filter((o) => o.collidable);
  const localZones = sectorLocalPolylines(spec, includeMirrors);

  return RADAR_SECTORS.map(({ id, label }) => {
    const worldZone = localZones[id].map((pt) => localToWorld(pt, pose));
    let best: RadarSectorReading = {
      id,
      label,
      distance: Number.POSITIVE_INFINITY,
      level: "safe",
      obstacleName: null,
    };

    for (const obstacle of collidables) {
      const res = obstacleDistance(worldZone, obstacle);
      if (res.distance < best.distance) {
        best = {
          id,
          label,
          distance: res.distance,
          level: classifyRadarLevel(res.distance),
          obstacleName: obstacle.name,
          carPoint: res.carPoint,
          obstaclePoint: res.obstaclePoint,
        };
      }
    }

    return best;
  });
}

/**
 * Evaluates parking / obstacle avoidance goal completion and provides actionable coaching feedback.
 */
export function evaluateGoal(
  spec: VehicleSpec,
  pose: VehiclePose,
  scenario: Scenario,
  history: SimulationStep[],
  includeMirrors = false,
): GoalEvaluation {
  const target = scenario.targetZone;
  const currentClearance = evaluatePose(spec, pose, scenario.obstacles, includeMirrors);

  let directionChanges = 0;
  let lastDir: "forward" | "reverse" | null = null;
  let minClearance = currentClearance.distance;
  let everCollided = currentClearance.collided;

  for (const step of history) {
    if (step.collided) everCollided = true;
    if (Number.isFinite(step.clearance.distance)) {
      minClearance = Math.min(minClearance, step.clearance.distance);
    }
    if (step.action === "forward" || step.action === "reverse") {
      if (lastDir && lastDir !== step.action) {
        directionChanges += 1;
      }
      lastDir = step.action;
    }
  }

  if (!target) {
    return {
      hasTarget: false,
      completed: false,
      score: everCollided ? 0 : 100,
      inBoxRatio: 0,
      centerOffset: 0,
      headingErrorDeg: 0,
      directionChanges,
      minClearance,
      collided: everCollided,
      feedback: ["当前场景未设置目标车位框，自由练习中。"],
    };
  }

  const carCorners = carPolygon(spec, pose, false);
  const center = vehicleCenter(spec, pose);
  const zonePoly = targetZonePolygon(target);
  let insideCount = 0;
  for (const pt of [...carCorners, center]) {
    if (pointInPolygon(pt, zonePoly)) {
      insideCount += 1;
    }
  }
  const inBoxRatio = insideCount / 5;

  const localOffset = worldToLocal(center, { x: target.x, y: target.y, heading: target.heading });
  const centerOffset = Math.hypot(localOffset.x, localOffset.y);

  const forwardDiff = shortestAngleDiff(pose.heading, target.heading);
  const reverseDiff = shortestAngleDiff(pose.heading, normalizeAngle(target.heading + Math.PI));
  const headingDiffRad = target.allowReverseHeading ? Math.min(forwardDiff, reverseDiff) : forwardDiff;
  const headingErrorDeg = radToDeg(headingDiffRad);

  const tolPos = target.tolerancePos ?? 0.5;
  const tolDeg = target.toleranceDeg ?? 7;

  const allCornersInside = insideCount === 5;
  const completed =
    allCornersInside &&
    !currentClearance.collided &&
    headingErrorDeg <= tolDeg &&
    centerOffset <= tolPos + 0.35;

  // Score calculation (0 - 100)
  let score = 0;
  if (inBoxRatio > 0) {
    const coveragePart = inBoxRatio * 55;
    const alignPart = Math.max(0, 1 - headingErrorDeg / 25) * 20;
    const centerPart = Math.max(0, 1 - centerOffset / 1.5) * 15;
    const efficiencyPart = Math.max(0, 10 - Math.max(0, directionChanges - 1) * 2.5);
    score = Math.round(clamp(coveragePart + alignPart + centerPart + efficiencyPart, 0, 100));
  }
  if (everCollided) {
    score = Math.min(score, 35);
  }
  if (currentClearance.collided) {
    score = 0;
  }

  const feedback: string[] = [];
  if (currentClearance.collided) {
    feedback.push(`已与「${currentClearance.obstacleName ?? "障碍物"}」发生刮蹭，建议撤销几步并提前调整方向。`);
  } else if (completed) {
    if (everCollided) {
      feedback.push("已停入目标框，但过程中发生过碰撞；可重置挑战零刮蹭通关。");
    } else {
      feedback.push(
        `达标完成！居中偏差 ${centerOffset.toFixed(2)}m，偏角 ${headingErrorDeg.toFixed(1)}°，换向 ${directionChanges} 次，全程最小净距 ${Number.isFinite(minClearance) ? `${minClearance.toFixed(2)}m` : "--"}。`,
      );
    }
  } else {
    if (inBoxRatio < 0.4) {
      feedback.push(`距离目标「${target.label}」中心约 ${distance(center, { x: target.x, y: target.y }).toFixed(1)}m，请参考分步引导接近目标区。`);
    } else {
      if (insideCount < 5) {
        feedback.push(`已有 ${insideCount - (pointInPolygon(center, zonePoly) ? 1 : 0)}/4 个车角进入框内，继续微调使车身完全入框。`);
      }
      if (headingErrorDeg > tolDeg) {
        feedback.push(`当前车身偏角 ${headingErrorDeg.toFixed(1)}°（要求 ≤ ${tolDeg}°），请再修直方向。`);
      }
      if (Math.abs(localOffset.y) > 0.2) {
        feedback.push(`车身相对车位中线横向偏移 ${Math.abs(localOffset.y).toFixed(2)}m，可小幅前后挪车居中。`);
      }
    }
  }

  return {
    hasTarget: true,
    completed,
    score,
    inBoxRatio,
    centerOffset,
    headingErrorDeg,
    directionChanges,
    minClearance,
    collided: everCollided,
    feedback,
  };
}

export function rebuildHistoryEvaluation(
  history: SimulationStep[],
  scenario: Scenario,
  spec: VehicleSpec,
  includeMirrors = false,
): SimulationStep[] {
  return history.map((step) => {
    const evaluationPose = step.samples[step.samples.length - 1] ?? step.pose;
    const clearance = evaluatePose(spec, evaluationPose, scenario.obstacles, includeMirrors);
    return {
      ...step,
      pose: evaluationPose,
      collided: clearance.collided,
      clearance,
    };
  });
}

export function scenarioCollisionSummary(history: SimulationStep[]): { collided: boolean; collisionStep?: number } {
  const collisionIndex = history.findIndex((step) => step.collided);
  if (collisionIndex >= 0) {
    return { collided: true, collisionStep: collisionIndex + 1 };
  }
  return { collided: false };
}
