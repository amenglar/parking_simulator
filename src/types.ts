export type ScenarioTemplateId =
  | "garage-reverse"
  | "parallel-parking"
  | "angled-parking"
  | "narrow-turn-avoidance"
  | "slalom-avoidance"
  | "custom-sandbox";

export type DriveMode = "smooth" | "step";

export type ControlScheme = "vehicle" | "screen-smart" | "rotation-gear";

export type CameraMode = "fixed" | "head-up";

export interface VehicleSpec {
  id: string;
  name: string;
  category?: string;
  length: number;
  width: number;
  wheelbase: number;
  frontOverhang: number;
  rearOverhang: number;
  maxSteeringDeg: number;
  stepDistance: number;
  steeringStepDeg: number;
  mirrorExtension?: number;
}

export interface VehiclePose {
  x: number;
  y: number;
  heading: number;
  steeringDeg: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export type ObstacleRole =
  | "pillar"
  | "wall"
  | "wheel-stop"
  | "parked-car"
  | "curb"
  | "cone";

export interface RectObstacle {
  id: string;
  name: string;
  kind: "rect";
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  role: ObstacleRole;
  collidable: boolean;
  color?: string;
}

export interface CircleObstacle {
  id: string;
  name: string;
  kind: "circle";
  x: number;
  y: number;
  radius: number;
  role: "pillar" | "cone";
  collidable: boolean;
  color?: string;
}

export type Obstacle = RectObstacle | CircleObstacle;

export interface ParkingLine {
  id: string;
  name: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  style?: "slot" | "lane-edge" | "guide" | "curb";
}

export interface GroundArrow {
  id: string;
  name: string;
  x: number;
  y: number;
  length: number;
  width: number;
  rotation: number;
  color: string;
}

export interface TargetZone {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  heading: number;
  allowReverseHeading?: boolean;
  tolerancePos?: number;
  toleranceDeg?: number;
}

export interface CoachingTip {
  id: string;
  stage: string;
  title: string;
  detail: string;
  cue: string;
}

export interface ScenarioLayout {
  slotWidth: number;
  slotDepth: number;
  laneWidth: number;
  wallThickness: number;
  columnSize: number;
  columnOffset: number;
}

export interface Scenario {
  id: string;
  name: string;
  subtitle: string;
  difficulty: "入门" | "进阶" | "挑战" | "自由";
  category: "停车训练" | "避障训练" | "自由沙盒";
  templateId: ScenarioTemplateId;
  bounds: Bounds;
  layout: ScenarioLayout;
  obstacles: Obstacle[];
  parkingLines: ParkingLine[];
  arrows: GroundArrow[];
  vehicleStart: VehiclePose;
  targetZone?: TargetZone;
  coachingTips: CoachingTip[];
}

export type ControlAction =
  | "forward"
  | "reverse"
  | "steer-left"
  | "steer-right"
  | "steer-center"
  | "reset";

export interface ClearanceResult {
  obstacleId: string | null;
  obstacleName: string | null;
  distance: number;
  collided: boolean;
  carPoint?: Point;
  obstaclePoint?: Point;
}

export interface SimulationStep {
  id: string;
  action: Exclude<ControlAction, "reset">;
  pose: VehiclePose;
  samples: VehiclePose[];
  collided: boolean;
  clearance: ClearanceResult;
  distanceDelta?: number;
}

export type RadarSectorId =
  | "front-left"
  | "front"
  | "front-right"
  | "right"
  | "rear-right"
  | "rear"
  | "rear-left"
  | "left";

export type RadarAlertLevel = "safe" | "caution" | "warning" | "danger";

export interface RadarSectorReading {
  id: RadarSectorId;
  label: string;
  distance: number;
  level: RadarAlertLevel;
  obstacleName: string | null;
  carPoint?: Point;
  obstaclePoint?: Point;
}

export interface PredictiveArcResult {
  direction: "forward" | "reverse";
  poses: VehiclePose[];
  frontLeftPath: Point[];
  frontRightPath: Point[];
  rearLeftPath: Point[];
  rearRightPath: Point[];
  centerPath: Point[];
  willCollide: boolean;
  collisionDistance: number | null;
  collisionPoint?: Point;
  collisionObstacleName?: string | null;
  icr: Point | null;
  turningRadius: number | null;
}

export interface GoalEvaluation {
  hasTarget: boolean;
  completed: boolean;
  score: number;
  inBoxRatio: number;
  centerOffset: number;
  headingErrorDeg: number;
  directionChanges: number;
  minClearance: number;
  collided: boolean;
  feedback: string[];
}

export interface OverlayOptions {
  showPrediction: boolean;
  showSweptEnvelope: boolean;
  showRadar: boolean;
  showClearanceLines: boolean;
  showPillars: boolean;
  showIcr: boolean;
  showTargetGuide: boolean;
  includeMirrors: boolean;
}

export interface PersistedState {
  version: number;
  vehicleSpec: VehicleSpec;
  scenario: Scenario;
  currentPose: VehiclePose;
  history: SimulationStep[];
  driveMode?: DriveMode;
  controlScheme?: ControlScheme;
  cameraMode?: CameraMode;
  overlays?: OverlayOptions;
}

export interface SavedScenarioSlot {
  id: string;
  name: string;
  savedAt: string;
  templateId: ScenarioTemplateId;
  state: PersistedState;
}

export interface VehiclePreset {
  id: string;
  name: string;
  tagline: string;
  spec: VehicleSpec;
}
