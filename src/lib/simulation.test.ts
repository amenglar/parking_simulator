import { describe, expect, test } from "vitest";
import { computeScreenSmartControl, computeSnapViewAngleDeg, slewSteering } from "./controls";
import { carPolygon, degToRad, distance, turningMetrics } from "./geometry";
import { createScenario, getDefaultVehicleSpec, scenarioTemplates, vehiclePresets } from "./scenarios";
import {
  advancePose,
  computePredictiveArc,
  computeRadarSectors,
  evaluateGoal,
  evaluatePose,
  simulateStep,
  stepAckermann,
} from "./simulation";
import { migratePersistedState } from "./storage";

describe("geometry and Ackermann kinematics", () => {
  test("car polygon matches configured width and mirror extension", () => {
    const spec = getDefaultVehicleSpec();
    const scenario = createScenario("garage-reverse");
    const basePoly = carPolygon(spec, scenario.vehicleStart, false);
    const mirrorPoly = carPolygon(spec, scenario.vehicleStart, true);

    expect(distance(basePoly[0], basePoly[1])).toBeCloseTo(spec.width, 5);
    expect(distance(mirrorPoly[0], mirrorPoly[1])).toBeCloseTo(spec.width + (spec.mirrorExtension ?? 0.24), 5);
  });

  test("exact Ackermann integration closes a full 360-degree turn", () => {
    const spec = getDefaultVehicleSpec();
    const steerDeg = 30;
    const radius = spec.wheelbase / Math.tan(degToRad(steerDeg));
    const circumference = 2 * Math.PI * radius;
    const start = { x: 2.0, y: -1.5, heading: 0.4, steeringDeg: steerDeg };

    const end = stepAckermann(start, spec, circumference);
    expect(end.x).toBeCloseTo(start.x, 5);
    expect(end.y).toBeCloseTo(start.y, 5);
  });

  test("longer wheelbase produces larger inner wheel difference", () => {
    const micro = vehiclePresets.find((p) => p.id === "micro-ev")!.spec;
    const mpv = vehiclePresets.find((p) => p.id === "mpv-long")!.spec;
    const mMicro = turningMetrics(micro);
    const mMpv = turningMetrics(mpv);

    expect(mMpv.outerFrontRadius).toBeGreaterThan(mMicro.outerFrontRadius);
    expect(mMpv.innerWheelDiff).toBeGreaterThan(mMicro.innerWheelDiff);
  });

  test("forward arc changes heading when steering is applied", () => {
    const spec = getDefaultVehicleSpec();
    const scenario = createScenario("garage-reverse");
    const pose = { ...scenario.vehicleStart, steeringDeg: 20 };
    const samples = advancePose(pose, spec, spec.stepDistance);
    expect(samples[samples.length - 1]?.heading).not.toBeCloseTo(pose.heading, 6);
  });
});

describe("scenarios and collision/radar/goal evaluation", () => {
  test("all scenario templates start collision-free for default vehicle", () => {
    const spec = getDefaultVehicleSpec();
    for (const tpl of scenarioTemplates) {
      const scenario = createScenario(tpl.id);
      const clearance = evaluatePose(spec, scenario.vehicleStart, scenario.obstacles, true);
      expect(clearance.collided, `template ${tpl.id} collided at start`).toBe(false);
      expect(scenario.coachingTips.length).toBeGreaterThan(0);
    }
  });

  test("collision detection catches pillar contact", () => {
    const spec = getDefaultVehicleSpec();
    const scenario = createScenario("garage-reverse");
    const targetPillar = scenario.obstacles.find((obstacle) => obstacle.id === "target-left-pillar");
    expect(targetPillar).toBeTruthy();
    const collisionPose = {
      ...scenario.vehicleStart,
      x: targetPillar!.x + 0.2,
      y: targetPillar!.y,
      heading: 0,
    };
    const clearance = evaluatePose(spec, collisionPose, scenario.obstacles);
    expect(clearance.collided).toBe(true);
  });

  test("predictive arc warns before hitting obstacle ahead", () => {
    const spec = getDefaultVehicleSpec();
    const scenario = createScenario("narrow-turn-avoidance");
    const straightIntoWallPose = {
      x: 11.2,
      y: 1.5,
      heading: 0,
      steeringDeg: 0,
    };
    const prediction = computePredictiveArc(straightIntoWallPose, spec, scenario.obstacles, "forward", 4.0);
    expect(prediction.willCollide).toBe(true);
    expect(prediction.collisionDistance).not.toBeNull();
  });

  test("360 radar detects nearby front obstacle in front sector", () => {
    const spec = getDefaultVehicleSpec();
    const pose = { x: 0, y: 0, heading: 0, steeringDeg: 0 };
    const frontWall = [
      {
        id: "front-box",
        name: "前方障碍",
        kind: "rect" as const,
        x: spec.wheelbase + spec.frontOverhang + 0.4,
        y: 0,
        width: 0.4,
        height: 1.0,
        rotation: 0,
        role: "wall" as const,
        collidable: true,
      },
    ];
    const readings = computeRadarSectors(spec, pose, frontWall);
    const front = readings.find((r) => r.id === "front");
    expect(front).toBeTruthy();
    expect(front!.distance).toBeCloseTo(0.2, 2);
    expect(front!.level).toBe("danger");
  });

  test("goal evaluation scores perfect parking inside target zone", () => {
    const spec = getDefaultVehicleSpec();
    const scenario = createScenario("parallel-parking");
    const tz = scenario.targetZone!;
    // Center of car offset from rear axle is (wheelbase + frontOverhang - rearOverhang) / 2
    const axleToCenter = (spec.wheelbase + spec.frontOverhang - spec.rearOverhang) / 2;
    const perfectPose = {
      x: tz.x - axleToCenter * Math.cos(tz.heading),
      y: tz.y - axleToCenter * Math.sin(tz.heading),
      heading: tz.heading,
      steeringDeg: 0,
    };
    const evalResult = evaluateGoal(spec, perfectPose, scenario, []);
    expect(evalResult.completed).toBe(true);
    expect(evalResult.score).toBeGreaterThanOrEqual(90);
  });

  test("simulate step returns populated history sample list", () => {
    const spec = getDefaultVehicleSpec();
    const scenario = createScenario("garage-reverse");
    const step = simulateStep("forward", scenario.vehicleStart, spec, scenario);
    expect(step.samples.length).toBeGreaterThan(0);
  });

  test("legacy garage-bay state migrates cleanly to garage-reverse", () => {
    const migrated = migratePersistedState({
      version: 6,
      scenario: { templateId: "garage-bay" },
    });
    expect(migrated).not.toBeNull();
    expect(migrated!.scenario.templateId).toBe("garage-reverse");
    expect(migrated!.controlScheme).toBe("vehicle");
    expect(migrated!.cameraMode).toBe("fixed");
  });
});

describe("multi-mode keyboard controls and camera rotation", () => {
  test("screen-smart drives straight forward/reverse along current vehicle heading", () => {
    const pose = { x: 0, y: 0, heading: 0, steeringDeg: 0 };
    const fwd = computeScreenSmartControl(1, 0, pose, 0, "D", 34);
    expect(fwd).not.toBeNull();
    expect(fwd!.direction).toBe("forward");
    expect(fwd!.targetSteeringDeg).toBeCloseTo(0, 4);

    const rev = computeScreenSmartControl(-1, 0, pose, 0, "D", 34);
    expect(rev).not.toBeNull();
    expect(rev!.direction).toBe("reverse");
    expect(rev!.targetSteeringDeg).toBeCloseTo(0, 4);
  });

  test("screen-smart reverse-into-bottom-bay swings rear downward with Ackermann kinematics", () => {
    const spec = getDefaultVehicleSpec();
    const pose = { x: 0, y: 0, heading: 0, steeringDeg: 0 };
    // Car faces right; user presses down-left (-1, -1) to reverse rear downward into lower bay
    const cmd = computeScreenSmartControl(-1, -1, pose, 0, "R", spec.maxSteeringDeg);
    expect(cmd).not.toBeNull();
    expect(cmd!.direction).toBe("reverse");
    expect(cmd!.targetSteeringDeg).toBeLessThan(0); // right steer swings rear downward when facing right

    const steeredPose = { ...pose, steeringDeg: cmd!.targetSteeringDeg };
    const moved = stepAckermann(steeredPose, spec, -1.0);
    expect(moved.y).toBeLessThan(pose.y);
    expect(moved.x).toBeLessThan(pose.x);
  });

  test("screen-smart respects activeGear at perpendicular 90-degree press", () => {
    const pose = { x: 0, y: 0, heading: 0, steeringDeg: 0 };
    const inReverse = computeScreenSmartControl(0, -1, pose, 0, "R", 34);
    expect(inReverse!.direction).toBe("reverse");
    expect(inReverse!.targetSteeringDeg).toBeCloseTo(-34, 4);

    const inDrive = computeScreenSmartControl(0, -1, pose, 0, "D", 34);
    expect(inDrive!.direction).toBe("forward");
    expect(inDrive!.targetSteeringDeg).toBeCloseTo(-34, 4);
  });

  test("screen-smart adapts to head-up view rotation so screen-up is always forward", () => {
    const pose = { x: 0, y: 0, heading: 0, steeringDeg: 0 };
    const headUpRotation = Math.PI / 2 - pose.heading; // +90° CCW puts nose pointing screen-up
    const up = computeScreenSmartControl(0, 1, pose, headUpRotation, "D", 34);
    expect(up!.direction).toBe("forward");
    expect(up!.targetSteeringDeg).toBeCloseTo(0, 4);

    const upLeft = computeScreenSmartControl(-1, 1, pose, headUpRotation, "D", 34);
    expect(upLeft!.direction).toBe("forward");
    expect(upLeft!.targetSteeringDeg).toBeGreaterThan(0); // left steer
  });

  test("snap view angle computes nearest 90-degree rotation to point car upward", () => {
    expect(computeSnapViewAngleDeg(degToRad(0))).toBe(90);
    expect(computeSnapViewAngleDeg(degToRad(90))).toBe(0);
    expect(computeSnapViewAngleDeg(degToRad(180))).toBe(270);
    expect(computeSnapViewAngleDeg(degToRad(-90))).toBe(180);
  });

  test("slewSteering advances smoothly and snaps cleanly at target", () => {
    expect(slewSteering(0, 30, 100, 0.1)).toBeCloseTo(10, 5);
    expect(slewSteering(26, 30, 100, 0.1)).toBeCloseTo(30, 5);
    expect(slewSteering(10, -20, 100, 0.1)).toBeCloseTo(0, 5);
  });
});
