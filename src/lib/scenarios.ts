import type {
  CoachingTip,
  GroundArrow,
  Obstacle,
  ParkingLine,
  Scenario,
  ScenarioLayout,
  ScenarioTemplateId,
  TargetZone,
  VehiclePose,
  VehiclePreset,
  VehicleSpec,
} from "../types";
import { degToRad } from "./geometry";

export const vehiclePresets: VehiclePreset[] = [
  {
    id: "micro-ev",
    name: "微型代步电车",
    tagline: "短轴距 · 转弯半径小 · 新手入门首选",
    spec: {
      id: "micro-ev",
      name: "微型代步电车",
      category: "微型车",
      length: 3.78,
      width: 1.71,
      wheelbase: 2.5,
      frontOverhang: 0.68,
      rearOverhang: 0.6,
      maxSteeringDeg: 36,
      stepDistance: 0.3,
      steeringStepDeg: 5,
      mirrorExtension: 0.22,
    },
  },
  {
    id: "compact-sedan",
    name: "紧凑型轿车",
    tagline: "驾考/家用标准尺寸 · 均衡好练",
    spec: {
      id: "compact-sedan",
      name: "紧凑型轿车",
      category: "紧凑轿车",
      length: 4.58,
      width: 1.8,
      wheelbase: 2.7,
      frontOverhang: 0.96,
      rearOverhang: 0.92,
      maxSteeringDeg: 34,
      stepDistance: 0.35,
      steeringStepDeg: 5,
      mirrorExtension: 0.24,
    },
  },
  {
    id: "family-suv",
    name: "家用中型 SUV",
    tagline: "车宽较宽 · 侧边净距与后视镜判断关键",
    spec: {
      id: "family-suv",
      name: "家用中型 SUV",
      category: "SUV",
      length: 4.82,
      width: 1.92,
      wheelbase: 2.82,
      frontOverhang: 0.98,
      rearOverhang: 1.02,
      maxSteeringDeg: 33,
      stepDistance: 0.35,
      steeringStepDeg: 5,
      mirrorExtension: 0.28,
    },
  },
  {
    id: "large-sedan",
    name: "中大型长轴轿车",
    tagline: "3米轴距 · 窄巷内轮差与车头外摆明显",
    spec: {
      id: "large-sedan",
      name: "中大型长轴轿车",
      category: "中大型车",
      length: 5.02,
      width: 1.89,
      wheelbase: 3.0,
      frontOverhang: 0.99,
      rearOverhang: 1.03,
      maxSteeringDeg: 32,
      stepDistance: 0.35,
      steeringStepDeg: 4,
      mirrorExtension: 0.26,
    },
  },
  {
    id: "mpv-long",
    name: "七座长轴 MPV",
    tagline: "5.25m 车长 · 挑战极限窄位与借道转弯",
    spec: {
      id: "mpv-long",
      name: "七座长轴 MPV",
      category: "MPV",
      length: 5.25,
      width: 1.96,
      wheelbase: 3.12,
      frontOverhang: 1.01,
      rearOverhang: 1.12,
      maxSteeringDeg: 31,
      stepDistance: 0.35,
      steeringStepDeg: 4,
      mirrorExtension: 0.3,
    },
  },
];

export interface ScenarioTemplateMeta {
  id: ScenarioTemplateId;
  shortName: string;
  name: string;
  category: Scenario["category"];
  difficulty: Scenario["difficulty"];
}

export const scenarioTemplates: ScenarioTemplateMeta[] = [
  {
    id: "garage-reverse",
    shortName: "倒车入库",
    name: "地下车库垂直倒车入库",
    category: "停车训练",
    difficulty: "入门",
  },
  {
    id: "parallel-parking",
    shortName: "侧方停车",
    name: "路边前后车夹击侧方停车",
    category: "停车训练",
    difficulty: "进阶",
  },
  {
    id: "angled-parking",
    shortName: "斜列停车",
    name: "45° 斜列式车位入库",
    category: "停车训练",
    difficulty: "入门",
  },
  {
    id: "narrow-turn-avoidance",
    shortName: "窄巷转弯",
    name: "窄巷 90° 转弯与内轮差避障",
    category: "避障训练",
    difficulty: "进阶",
  },
  {
    id: "slalom-avoidance",
    shortName: "桩桶避障",
    name: "S 弯与限宽门综合避障道",
    category: "避障训练",
    difficulty: "挑战",
  },
  {
    id: "custom-sandbox",
    shortName: "自由沙盒",
    name: "自定义场地与障碍沙盒",
    category: "自由沙盒",
    difficulty: "自由",
  },
];

const defaultLayoutByTemplate: Record<ScenarioTemplateId, ScenarioLayout> = {
  "garage-reverse": {
    slotWidth: 2.65,
    slotDepth: 5.4,
    laneWidth: 5.6,
    wallThickness: 0.28,
    columnSize: 0.48,
    columnOffset: 0.35,
  },
  "parallel-parking": {
    slotWidth: 2.35,
    slotDepth: 6.3,
    laneWidth: 4.4,
    wallThickness: 0.28,
    columnSize: 0.4,
    columnOffset: 0.25,
  },
  "angled-parking": {
    slotWidth: 2.6,
    slotDepth: 5.4,
    laneWidth: 4.8,
    wallThickness: 0.28,
    columnSize: 0.45,
    columnOffset: 0.3,
  },
  "narrow-turn-avoidance": {
    slotWidth: 2.6,
    slotDepth: 5.4,
    laneWidth: 3.45,
    wallThickness: 0.32,
    columnSize: 0.5,
    columnOffset: 0.3,
  },
  "slalom-avoidance": {
    slotWidth: 2.6,
    slotDepth: 5.2,
    laneWidth: 3.6,
    wallThickness: 0.28,
    columnSize: 0.36,
    columnOffset: 0.3,
  },
  "custom-sandbox": {
    slotWidth: 2.65,
    slotDepth: 5.4,
    laneWidth: 5.8,
    wallThickness: 0.28,
    columnSize: 0.48,
    columnOffset: 0.3,
  },
};

function garageReverseScenario(layout: ScenarioLayout): Scenario {
  const moduleCount = 3;
  const slotsPerModule = 2;
  const slotGap = 0.22;
  const moduleGap = 1.05;
  const laneGap = 0.36;
  const sideMargin = 1.2;

  const slotXPositions: Array<{ x0: number; x1: number; moduleIndex: number; slotIndex: number }> = [];
  let cursorX = 0;
  for (let moduleIndex = 0; moduleIndex < moduleCount; moduleIndex += 1) {
    for (let slotIndex = 0; slotIndex < slotsPerModule; slotIndex += 1) {
      const x0 = cursorX;
      const x1 = x0 + layout.slotWidth;
      slotXPositions.push({ x0, x1, moduleIndex, slotIndex });
      cursorX = x1 + (slotIndex === slotsPerModule - 1 ? moduleGap : slotGap);
    }
  }
  const blockWidth = cursorX - moduleGap;
  const laneHeight = layout.laneWidth;
  const topRowBottom = laneHeight / 2 + laneGap;
  const topRowTop = topRowBottom + layout.slotDepth;
  const bottomRowTop = -laneHeight / 2 - laneGap;
  const bottomRowBottom = bottomRowTop - layout.slotDepth;

  const bounds = {
    minX: -sideMargin,
    maxX: blockWidth + sideMargin,
    minY: bottomRowBottom - 1.0,
    maxY: topRowTop + 1.0,
  };

  const parkingLines: ParkingLine[] = [];
  const obstacles: Obstacle[] = [];
  const arrows: GroundArrow[] = [
    {
      id: "lane-arrow-left",
      name: "主通道左向箭头",
      x: blockWidth * 0.25,
      y: 0,
      length: 2.1,
      width: 0.8,
      rotation: degToRad(90),
      color: "rgba(255,255,255,0.65)",
    },
    {
      id: "lane-arrow-right",
      name: "主通道右向箭头",
      x: blockWidth * 0.78,
      y: 0,
      length: 2.1,
      width: 0.8,
      rotation: degToRad(-90),
      color: "rgba(255,255,255,0.65)",
    },
  ];

  // Target slot: top row, slot index 2 (middle module left slot, bounded by left pillar & right neighbor car)
  const targetSlotIndex = 2;
  const targetSlot = slotXPositions[targetSlotIndex];
  const halfColumn = layout.columnSize / 2;
  const wheelStopWidth = Math.min(1.45, layout.slotWidth * 0.56);
  const wheelStopHeight = 0.16;

  function gapCenterXForIndex(gapIndex: number): number {
    if (gapIndex === 0) {
      return slotXPositions[0].x0 - moduleGap / 2 + halfColumn;
    }
    if (gapIndex === moduleCount) {
      return blockWidth + moduleGap / 2 - halfColumn;
    }
    const leftSlot = slotXPositions[gapIndex * slotsPerModule - 1];
    const rightSlot = slotXPositions[gapIndex * slotsPerModule];
    return (leftSlot.x1 + rightSlot.x0) / 2;
  }

  for (const slot of slotXPositions) {
    const index = slot.moduleIndex * slotsPerModule + slot.slotIndex;
    const x0 = slot.x0;
    const x1 = slot.x1;
    const slotCenterX = (x0 + x1) / 2;

    parkingLines.push(
      { id: `top-slot-left-${index}`, name: `上排车位 ${index + 1} 左线`, x1: x0, y1: topRowBottom, x2: x0, y2: topRowTop, style: "slot" },
      { id: `top-slot-right-${index}`, name: `上排车位 ${index + 1} 右线`, x1, y1: topRowBottom, x2: x1, y2: topRowTop, style: "slot" },
      { id: `top-slot-back-${index}`, name: `上排车位 ${index + 1} 后线`, x1: x0, y1: topRowTop, x2: x1, y2: topRowTop, style: "slot" },
      { id: `bottom-slot-left-${index}`, name: `下排车位 ${index + 1} 左线`, x1: x0, y1: bottomRowBottom, x2: x0, y2: bottomRowTop, style: "slot" },
      { id: `bottom-slot-right-${index}`, name: `下排车位 ${index + 1} 右线`, x1, y1: bottomRowBottom, x2: x1, y2: bottomRowTop, style: "slot" },
      { id: `bottom-slot-back-${index}`, name: `下排车位 ${index + 1} 后线`, x1: x0, y1: bottomRowBottom, x2: x1, y2: bottomRowBottom, style: "slot" },
    );

    obstacles.push(
      {
        id: `top-wheel-stop-${index}`,
        name: `上排限位器 ${index + 1}`,
        kind: "rect",
        x: slotCenterX,
        y: topRowTop - 0.55,
        width: wheelStopWidth,
        height: wheelStopHeight,
        rotation: 0,
        role: "wheel-stop",
        collidable: false,
      },
      {
        id: `bottom-wheel-stop-${index}`,
        name: `下排限位器 ${index + 1}`,
        kind: "rect",
        x: slotCenterX,
        y: bottomRowBottom + 0.55,
        width: wheelStopWidth,
        height: wheelStopHeight,
        rotation: 0,
        role: "wheel-stop",
        collidable: false,
      },
    );

    // Place realistic parked cars in adjacent slots so learners practice real spacing
    if (index === targetSlotIndex + 1) {
      obstacles.push({
        id: "parked-neighbor-right",
        name: "右侧停放邻车",
        kind: "rect",
        x: slotCenterX,
        y: topRowBottom + layout.slotDepth * 0.48,
        width: 1.84,
        height: 4.55,
        rotation: 0,
        role: "parked-car",
        collidable: true,
        color: "#64748b",
      });
    } else if (index === targetSlotIndex - 1) {
      obstacles.push({
        id: "parked-neighbor-left",
        name: "左侧隔柱邻车",
        kind: "rect",
        x: slotCenterX,
        y: topRowBottom + layout.slotDepth * 0.48,
        width: 1.82,
        height: 4.45,
        rotation: 0,
        role: "parked-car",
        collidable: true,
        color: "#475569",
      });
    }
    if (index === targetSlotIndex || index === targetSlotIndex + 1) {
      obstacles.push({
        id: `parked-opposite-${index}`,
        name: `对面停放车辆 ${index + 1}`,
        kind: "rect",
        x: slotCenterX,
        y: bottomRowTop - layout.slotDepth * 0.48,
        width: 1.84,
        height: 4.5,
        rotation: 0,
        role: "parked-car",
        collidable: true,
        color: index === targetSlotIndex ? "#52606d" : "#718096",
      });
    }
  }

  for (let gapIndex = 0; gapIndex <= moduleCount; gapIndex += 1) {
    const gapCenterX = gapCenterXForIndex(gapIndex);
    const isTargetLeft = gapIndex === 1;
    const isTargetRight = gapIndex === 2;
    obstacles.push(
      {
        id: isTargetLeft
          ? "target-left-pillar"
          : isTargetRight
            ? "target-right-pillar"
            : `top-gap-pillar-${gapIndex}`,
        name: isTargetLeft
          ? "目标位左侧入口立柱"
          : isTargetRight
            ? "模块右侧立柱"
            : `上排结构柱 ${gapIndex + 1}`,
        kind: "rect",
        x: gapCenterX,
        y: topRowBottom + halfColumn + 0.08,
        width: layout.columnSize,
        height: layout.columnSize,
        rotation: 0,
        role: "pillar",
        collidable: true,
      },
      {
        id: `bottom-gap-pillar-${gapIndex}`,
        name: `下排结构柱 ${gapIndex + 1}`,
        kind: "rect",
        x: gapCenterX,
        y: bottomRowTop - halfColumn - 0.08,
        width: layout.columnSize,
        height: layout.columnSize,
        rotation: 0,
        role: "pillar",
        collidable: true,
      },
    );
  }

  // Back wall behind top row
  obstacles.push({
    id: "garage-top-wall",
    name: "车库北侧墙体",
    kind: "rect",
    x: blockWidth / 2,
    y: topRowTop + layout.wallThickness / 2 + 0.06,
    width: blockWidth + sideMargin * 1.4,
    height: layout.wallThickness,
    rotation: 0,
    role: "wall",
    collidable: true,
  });

  parkingLines.push(
    { id: "lane-top-edge", name: "通道上边界", x1: bounds.minX + 0.2, y1: laneHeight / 2, x2: bounds.maxX - 0.2, y2: laneHeight / 2, style: "guide" },
    { id: "lane-bottom-edge", name: "通道下边界", x1: bounds.minX + 0.2, y1: -laneHeight / 2, x2: bounds.maxX - 0.2, y2: -laneHeight / 2, style: "guide" },
    { id: "lane-divider-1", name: "中线 1", x1: blockWidth * 0.12, y1: 0, x2: blockWidth * 0.22, y2: 0, style: "lane-edge" },
    { id: "lane-divider-2", name: "中线 2", x1: blockWidth * 0.44, y1: 0, x2: blockWidth * 0.56, y2: 0, style: "lane-edge" },
    { id: "lane-divider-3", name: "中线 3", x1: blockWidth * 0.78, y1: 0, x2: blockWidth * 0.88, y2: 0, style: "lane-edge" },
  );

  const targetCenterX = (targetSlot.x0 + targetSlot.x1) / 2;
  const targetCenterY = topRowBottom + layout.slotDepth / 2;
  const targetZone: TargetZone = {
    id: "target-bay",
    label: "目标车位 B03",
    x: targetCenterX,
    y: targetCenterY,
    width: layout.slotDepth,
    height: layout.slotWidth,
    heading: degToRad(-90),
    allowReverseHeading: true,
    tolerancePos: 0.45,
    toleranceDeg: 7,
  };

  // Start vehicle in the lane to the right of the target bay, ready for standard right/left reverse
  const vehicleStart: VehiclePose = {
    x: targetCenterX + 4.8,
    y: -0.4,
    heading: degToRad(180),
    steeringDeg: 0,
  };

  const coachingTips: CoachingTip[] = [
    {
      id: "gr-1",
      stage: "阶段 1 · 定位起步",
      title: "保持 1.2~1.5m 横向间距，驶过目标车位中心线",
      detail: "沿主通道缓慢行驶，让车辆与上排车位线保持约 1.5 米距离，给车尾留出足够转向半径。",
      cue: "参考点：B 柱超过目标车位左侧立柱约 0.5~1 米",
    },
    {
      id: "gr-2",
      stage: "阶段 2 · 打轮入库",
      title: "挂倒挡向右打满方向，开启预测弧线观察内轮差",
      detail: "观察右后轮轨迹贴近目标位右邻车角，同时注意左前角不要扫到下排停放车辆。",
      cue: "防蹭要点：预测线贴柱时立即回半圈，不要硬倒",
    },
    {
      id: "gr-3",
      stage: "阶段 3 · 回正入位",
      title: "车身与两侧车位线平行后迅速回正方向",
      detail: "当后视镜看到车身与立柱、邻车两侧等距且平行时按 Space 回正，直线慢倒至限位器前停稳。",
      cue: "完成标准：车身全入框，偏角 < 7°，两侧余量均衡",
    },
  ];

  return {
    id: "garage-reverse",
    name: "地下车库垂直倒车入库",
    subtitle: "经典双柱+邻车地下车库，练习倒车入库与车头外摆控制",
    difficulty: "入门",
    category: "停车训练",
    templateId: "garage-reverse",
    bounds,
    layout,
    obstacles,
    parkingLines,
    arrows,
    vehicleStart,
    targetZone,
    coachingTips,
  };
}

function parallelParkingScenario(layout: ScenarioLayout): Scenario {
  const pocketLength = Math.max(5.4, layout.slotDepth);
  const bayWidth = Math.max(2.15, layout.slotWidth);
  const laneWidth = Math.max(3.6, layout.laneWidth);

  const frontCarLen = 4.55;
  const rearCarLen = 4.55;
  const parkedCarWidth = 1.84;

  const pocketLeftX = 0;
  const pocketRightX = pocketLength;
  const curbY = 0;
  const bayCenterY = curbY + bayWidth / 2;

  const bounds = {
    minX: -frontCarLen - 2.6,
    maxX: pocketLength + rearCarLen + 2.8,
    minY: -1.2,
    maxY: bayWidth + laneWidth + 1.4,
  };

  const obstacles: Obstacle[] = [
    {
      id: "curb-bottom",
      name: "路缘石 / 人行道边缘",
      kind: "rect",
      x: (bounds.minX + bounds.maxX) / 2,
      y: curbY - layout.wallThickness / 2,
      width: bounds.maxX - bounds.minX,
      height: layout.wallThickness,
      rotation: 0,
      role: "curb",
      collidable: true,
    },
    {
      id: "road-opposite-wall",
      name: "对向车道护栏",
      kind: "rect",
      x: (bounds.minX + bounds.maxX) / 2,
      y: bayWidth + laneWidth + layout.wallThickness / 2,
      width: bounds.maxX - bounds.minX,
      height: layout.wallThickness,
      rotation: 0,
      role: "wall",
      collidable: true,
    },
    {
      id: "parallel-rear-car",
      name: "后方已停车辆",
      kind: "rect",
      x: pocketLeftX - rearCarLen / 2 - 0.15,
      y: bayCenterY,
      width: rearCarLen,
      height: parkedCarWidth,
      rotation: 0,
      role: "parked-car",
      collidable: true,
      color: "#475569",
    },
    {
      id: "parallel-front-car",
      name: "前方已停车辆",
      kind: "rect",
      x: pocketRightX + frontCarLen / 2 + 0.15,
      y: bayCenterY,
      width: frontCarLen,
      height: parkedCarWidth,
      rotation: 0,
      role: "parked-car",
      collidable: true,
      color: "#64748b",
    },
  ];

  const parkingLines: ParkingLine[] = [
    { id: "p-slot-front", name: "车位前线", x1: pocketRightX, y1: curbY, x2: pocketRightX, y2: curbY + bayWidth, style: "slot" },
    { id: "p-slot-rear", name: "车位后线", x1: pocketLeftX, y1: curbY, x2: pocketLeftX, y2: curbY + bayWidth, style: "slot" },
    { id: "p-slot-outer", name: "车位外边线", x1: pocketLeftX, y1: curbY + bayWidth, x2: pocketRightX, y2: curbY + bayWidth, style: "slot" },
    { id: "p-lane-divider", name: "车道中心虚线", x1: bounds.minX + 0.5, y1: bayWidth + laneWidth / 2, x2: bounds.maxX - 0.5, y2: bayWidth + laneWidth / 2, style: "lane-edge" },
  ];

  const arrows: GroundArrow[] = [
    {
      id: "parallel-arrow",
      name: "前行方向箭头",
      x: pocketLeftX - 2.0,
      y: bayWidth + laneWidth * 0.45,
      length: 2.2,
      width: 0.78,
      rotation: degToRad(-90),
      color: "rgba(255,255,255,0.65)",
    },
  ];

  const targetZone: TargetZone = {
    id: "parallel-target",
    label: "侧方停车位",
    x: pocketLength / 2,
    y: bayCenterY,
    width: pocketLength,
    height: bayWidth,
    heading: 0,
    allowReverseHeading: false,
    tolerancePos: 0.5,
    toleranceDeg: 6,
  };

  // Classic starting position: parallel to front parked car, rear axle aligned near front car's rear axle, ~0.75m lateral gap
  const vehicleStart: VehiclePose = {
    x: pocketRightX + 0.9,
    y: bayWidth + 1.35,
    heading: 0,
    steeringDeg: 0,
  };

  const coachingTips: CoachingTip[] = [
    {
      id: "pp-1",
      stage: "阶段 1 · 并排对位",
      title: "与前车保持 0.6~0.9m 侧距，车尾大致平齐",
      detail: "起点已摆放于标准侧方入库位置。观察右侧雷达确保不贴近前车后视镜。",
      cue: "口诀：先向右打满倒车，把车尾切入车位",
    },
    {
      id: "pp-2",
      stage: "阶段 2 · 45° 斜切回正",
      title: "车身与路缘成约 40°~45° 时方向回正并直线慢倒",
      detail: "向右打满（D 键）缓慢倒车；当右后轮接近车位外边线或车身倾斜约 45° 时按 Space 回正直倒。",
      cue: "关键点：车头右侧避开前车左后角后再反打",
    },
    {
      id: "pp-3",
      stage: "阶段 3 · 向左打满拉直",
      title: "左后轮压近车位外线时向左打满方向，拉平车身",
      detail: "持续观察后方雷达与右侧路缘石，车身平行后回正微调前后居中即可完成。",
      cue: "进阶练习：缩短“车位深度”到 5.6m 挑战极限侧方",
    },
  ];

  return {
    id: "parallel-parking",
    name: "路边前后车夹击侧方停车",
    subtitle: "训练 S 型反打方向时机、前车尾角避让与路缘石距离感",
    difficulty: "进阶",
    category: "停车训练",
    templateId: "parallel-parking",
    bounds,
    layout,
    obstacles,
    parkingLines,
    arrows,
    vehicleStart,
    targetZone,
    coachingTips,
  };
}

function angledParkingScenario(layout: ScenarioLayout): Scenario {
  const angleRad = degToRad(45);
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);
  const slotPitch = layout.slotWidth / sinA;
  const bayDepthProj = layout.slotDepth * sinA;
  const laneBottom = -layout.laneWidth / 2;
  const laneTop = layout.laneWidth / 2;

  const slotCount = 5;
  const startX = -1.0;

  const parkingLines: ParkingLine[] = [
    { id: "ang-lane-bottom", name: "通道下边线", x1: -4, y1: laneBottom, x2: startX + slotPitch * slotCount + 4, y2: laneBottom, style: "guide" },
    { id: "ang-lane-top", name: "通道上边线", x1: -4, y1: laneTop, x2: startX + slotPitch * slotCount + 4, y2: laneTop, style: "guide" },
  ];

  const obstacles: Obstacle[] = [
    {
      id: "ang-bottom-curb",
      name: "下侧通道护栏",
      kind: "rect",
      x: (startX + slotPitch * slotCount) / 2,
      y: laneBottom - layout.wallThickness / 2 - 0.15,
      width: slotPitch * slotCount + 9,
      height: layout.wallThickness,
      rotation: 0,
      role: "wall",
      collidable: true,
    },
    {
      id: "ang-top-wall",
      name: "车位后方墙体",
      kind: "rect",
      x: (startX + slotPitch * slotCount) / 2 + 1.8,
      y: laneTop + bayDepthProj + layout.wallThickness / 2 + 0.55,
      width: slotPitch * slotCount + 9,
      height: layout.wallThickness,
      rotation: 0,
      role: "wall",
      collidable: true,
    },
  ];

  let targetZone: TargetZone | undefined;

  for (let i = 0; i <= slotCount; i += 1) {
    const baseX = startX + i * slotPitch;
    const baseY = laneTop + 0.25;
    const tipX = baseX + layout.slotDepth * cosA;
    const tipY = baseY + layout.slotDepth * sinA;
    parkingLines.push({
      id: `ang-line-${i}`,
      name: `斜车位标线 ${i + 1}`,
      x1: baseX,
      y1: baseY,
      x2: tipX,
      y2: tipY,
      style: "slot",
    });

    if (i < slotCount) {
      const midBaseX = baseX + slotPitch / 2;
      const centerX = midBaseX + (layout.slotDepth * 0.5) * cosA;
      const centerY = baseY + (layout.slotDepth * 0.5) * sinA;

      if (i === 2) {
        targetZone = {
          id: "angled-target",
          label: "45° 目标车位 A03",
          x: centerX,
          y: centerY,
          width: layout.slotDepth,
          height: layout.slotWidth,
          heading: angleRad,
          allowReverseHeading: true,
          tolerancePos: 0.45,
          toleranceDeg: 7,
        };
      } else if (i === 1 || i === 3) {
        obstacles.push({
          id: `ang-parked-${i}`,
          name: i === 1 ? "左侧斜停邻车" : "右侧斜停邻车",
          kind: "rect",
          x: centerX,
          y: centerY,
          width: 4.5,
          height: 1.82,
          rotation: angleRad,
          role: "parked-car",
          collidable: true,
          color: i === 1 ? "#52606d" : "#64748b",
        });
      }
    }
  }

  // Add a pillar near bay 1 entrance
  obstacles.push({
    id: "ang-pillar-1",
    name: "斜车位区结构柱",
    kind: "rect",
    x: startX + slotPitch * 1 - 0.15,
    y: laneTop + 0.45,
    width: layout.columnSize,
    height: layout.columnSize,
    rotation: 0,
    role: "pillar",
    collidable: true,
  });

  const bounds = {
    minX: -4.2,
    maxX: startX + slotPitch * slotCount + 4.2,
    minY: laneBottom - 1.2,
    maxY: laneTop + bayDepthProj + 1.6,
  };

  const arrows: GroundArrow[] = [
    {
      id: "ang-arrow-1",
      name: "单向导流箭头",
      x: 1.2,
      y: 0,
      length: 2.2,
      width: 0.8,
      rotation: degToRad(-90),
      color: "rgba(255,255,255,0.68)",
    },
    {
      id: "ang-arrow-2",
      name: "单向导流箭头 2",
      x: 11.5,
      y: 0,
      length: 2.2,
      width: 0.8,
      rotation: degToRad(-90),
      color: "rgba(255,255,255,0.68)",
    },
  ];

  const vehicleStart: VehiclePose = {
    x: -1.6,
    y: -0.4,
    heading: 0,
    steeringDeg: 0,
  };

  const coachingTips: CoachingTip[] = [
    {
      id: "ag-1",
      stage: "阶段 1 · 提前外靠",
      title: "尽量贴近通道下侧边缘行驶，增大转入弧度",
      detail: "斜列式车位最容易发生内侧后门蹭到左侧邻车车尾，入位前贴通道外侧走可大幅降低内轮差风险。",
      cue: "支持正向一盘入库，也可过库后倒车入库",
    },
    {
      id: "ag-2",
      stage: "阶段 2 · 顺势切入",
      title: "车头越过左邻车车尾后向左打方向，观察预测线对齐 45°",
      detail: "通过预测轨迹弧线确认左后轮能安全绕过左车角，且右前角不触碰右车侧面。",
      cue: "看点：左侧后视镜与左车尾线齐平时打轮",
    },
    {
      id: "ag-3",
      stage: "阶段 3 · 回正停稳",
      title: "车身与斜线平行后回正，注意前方墙体雷达提示",
      detail: "斜车位前端往往是墙体或立柱，看前方雷达绿/黄/红变化及时停车。",
      cue: "挑战：尝试倒车入斜位，出库视野会更安全",
    },
  ];

  return {
    id: "angled-parking",
    name: "45° 斜列式车位入库",
    subtitle: "商业地库与服务区常见斜车位，练习顺向切入与防内侧刮蹭",
    difficulty: "入门",
    category: "停车训练",
    templateId: "angled-parking",
    bounds,
    layout,
    obstacles,
    parkingLines,
    arrows,
    vehicleStart,
    targetZone,
    coachingTips,
  };
}

function narrowTurnAvoidanceScenario(layout: ScenarioLayout): Scenario {
  const laneW = Math.max(2.9, Math.min(4.8, layout.laneWidth));
  const wallT = layout.wallThickness;
  const horizLen = 11.5;
  const vertLen = 10.5;

  const bounds = {
    minX: -2.0,
    maxX: horizLen + laneW + 1.8,
    minY: -1.6,
    maxY: vertLen + laneW + 1.6,
  };

  // L-shaped corridor: enters from left (y in [0, laneW]), turns 90° left (up) into x in [horizLen, horizLen + laneW]
  const obstacles: Obstacle[] = [
    // Bottom outer wall along horizontal segment
    {
      id: "nt-bottom-wall",
      name: "入口下侧外墙",
      kind: "rect",
      x: (horizLen + laneW) / 2,
      y: -wallT / 2,
      width: horizLen + laneW + wallT * 2,
      height: wallT,
      rotation: 0,
      role: "wall",
      collidable: true,
    },
    // Right outer wall along vertical segment
    {
      id: "nt-right-wall",
      name: "转弯外侧挡墙",
      kind: "rect",
      x: horizLen + laneW + wallT / 2,
      y: (vertLen + laneW) / 2,
      width: wallT,
      height: vertLen + laneW + wallT * 2,
      rotation: 0,
      role: "wall",
      collidable: true,
    },
    // Top inner wall along horizontal segment
    {
      id: "nt-inner-horiz-wall",
      name: "内角水平墙体",
      kind: "rect",
      x: horizLen / 2,
      y: laneW + wallT / 2,
      width: horizLen,
      height: wallT,
      rotation: 0,
      role: "wall",
      collidable: true,
    },
    // Left inner wall along vertical segment
    {
      id: "nt-inner-vert-wall",
      name: "内角垂直墙体",
      kind: "rect",
      x: horizLen - wallT / 2,
      y: laneW + vertLen / 2,
      width: wallT,
      height: vertLen,
      rotation: 0,
      role: "wall",
      collidable: true,
    },
    // Inner corner hazard pillar (classic underground ramp scrape point!)
    {
      id: "nt-corner-pillar",
      name: "内拐角高危立柱",
      kind: "rect",
      x: horizLen - layout.columnSize * 0.25,
      y: laneW + layout.columnSize * 0.25,
      width: layout.columnSize,
      height: layout.columnSize,
      rotation: 0,
      role: "pillar",
      collidable: true,
    },
    // Roadside parked/obstacle car before the corner forcing an offset line
    {
      id: "nt-roadside-cone",
      name: "通道占道雪糕筒",
      kind: "circle",
      x: 4.8,
      y: laneW - 0.55,
      radius: 0.26,
      role: "cone",
      collidable: true,
    },
    {
      id: "nt-exit-pillar",
      name: "出口侧边立柱",
      kind: "rect",
      x: horizLen + laneW - 0.24,
      y: laneW + 4.4,
      width: 0.42,
      height: 0.42,
      rotation: 0,
      role: "pillar",
      collidable: true,
    },
  ];

  const parkingLines: ParkingLine[] = [
    { id: "nt-center-1", name: "引导中线 1", x1: 0.5, y1: laneW / 2, x2: horizLen, y2: laneW / 2, style: "lane-edge" },
    { id: "nt-center-2", name: "引导中线 2", x1: horizLen + laneW / 2, y1: laneW, x2: horizLen + laneW / 2, y2: laneW + vertLen - 0.5, style: "lane-edge" },
  ];

  const arrows: GroundArrow[] = [
    {
      id: "nt-arrow-1",
      name: "直行借道箭头",
      x: 2.2,
      y: laneW * 0.45,
      length: 2.0,
      width: 0.75,
      rotation: degToRad(-90),
      color: "rgba(255,255,255,0.68)",
    },
    {
      id: "nt-arrow-2",
      name: "转出方向箭头",
      x: horizLen + laneW / 2,
      y: laneW + 2.2,
      length: 2.0,
      width: 0.75,
      rotation: 0,
      color: "rgba(255,255,255,0.68)",
    },
  ];

  const targetZone: TargetZone = {
    id: "nt-target",
    label: "安全通过终点区",
    x: horizLen + laneW / 2,
    y: laneW + vertLen - 2.6,
    width: 5.2,
    height: Math.min(laneW - 0.4, 2.65),
    heading: degToRad(90),
    allowReverseHeading: false,
    tolerancePos: 0.65,
    toleranceDeg: 10,
  };

  const vehicleStart: VehiclePose = {
    x: 0.8,
    y: laneW / 2,
    heading: 0,
    steeringDeg: 0,
  };

  const coachingTips: CoachingTip[] = [
    {
      id: "nt-1",
      stage: "阶段 1 · 提前借道",
      title: "左转弯前先靠右侧外墙走，切忌贴着内角拐弯",
      detail: "开启“ICR 转向中心”图层可以直观看到：后内轮的转弯半径远小于前内轮，贴内侧走必蹭后门。",
      cue: "铁律：转左先靠右，留足内轮差安全余量",
    },
    {
      id: "nt-2",
      stage: "阶段 2 · 晚打方向",
      title: "等 B 柱/后视镜接近内角立柱延长线再大角度左打",
      detail: "太早打轮会蹭内角柱，太晚打轮会顶外侧挡墙。利用动态预测弧线找到一次通过的黄金打轮点。",
      cue: "观察右前角与外墙距离，窄通道可倒一把再过",
    },
    {
      id: "nt-3",
      stage: "阶段 3 · 避让出口柱",
      title: "车头摆正后及时回正，避开右侧出口立柱驶入终点",
      detail: "尝试把“通道宽度”调窄到 3.1m 或换用“七座长轴 MPV”，体会轴距对内轮差的巨大影响。",
      cue: "提示：若一次转不过，倒车微调是安全的正确策略",
    },
  ];

  return {
    id: "narrow-turn-avoidance",
    name: "窄巷 90° 转弯与内轮差避障",
    subtitle: "模拟老旧小区与地库螺旋直角弯，彻底掌握“借道+晚打轮”",
    difficulty: "进阶",
    category: "避障训练",
    templateId: "narrow-turn-avoidance",
    bounds,
    layout,
    obstacles,
    parkingLines,
    arrows,
    vehicleStart,
    targetZone,
    coachingTips,
  };
}

function slalomAvoidanceScenario(layout: ScenarioLayout): Scenario {
  const gateWidth = Math.max(2.35, Math.min(3.5, layout.slotWidth + 0.1));
  const coneR = Math.max(0.18, Math.min(0.35, layout.columnSize * 0.6));
  const bounds = {
    minX: -1.5,
    maxX: 24.5,
    minY: -5.2,
    maxY: 5.2,
  };

  const obstacles: Obstacle[] = [
    // Upper & lower boundary curbs
    { id: "sl-top-wall", name: "训练场上边界", kind: "rect", x: 11.5, y: 4.5, width: 25.5, height: 0.28, rotation: 0, role: "wall", collidable: true },
    { id: "sl-bottom-wall", name: "训练场下边界", kind: "rect", x: 11.5, y: -4.5, width: 25.5, height: 0.28, rotation: 0, role: "wall", collidable: true },
    // Narrow width gate 1
    { id: "sl-gate1-top", name: "限宽门 1 上桩", kind: "circle", x: 5.2, y: gateWidth / 2 + coneR, radius: coneR, role: "cone", collidable: true },
    { id: "sl-gate1-bot", name: "限宽门 1 下桩", kind: "circle", x: 5.2, y: -gateWidth / 2 - coneR, radius: coneR, role: "cone", collidable: true },
    // Staggered S-curve slalom cones + parked obstacle car
    { id: "sl-cone-a", name: "S弯障碍桩 A", kind: "circle", x: 9.2, y: 1.5, radius: coneR * 1.15, role: "cone", collidable: true },
    { id: "sl-cone-b", name: "S弯障碍桩 B", kind: "circle", x: 10.6, y: 0.6, radius: coneR * 1.15, role: "cone", collidable: true },
    { id: "sl-parked-mid", name: "路中违停障碍车", kind: "rect", x: 13.8, y: -2.4, width: 4.3, height: 1.8, rotation: 0, role: "parked-car", collidable: true, color: "#64748b" },
    { id: "sl-cone-c", name: "绕行引导桩 C", kind: "circle", x: 15.8, y: 2.35, radius: coneR * 1.1, role: "cone", collidable: true },
    // Narrow width gate 2
    { id: "sl-gate2-top", name: "限宽门 2 上桩", kind: "circle", x: 18.4, y: 0.5 + gateWidth / 2 + coneR, radius: coneR, role: "cone", collidable: true },
    { id: "sl-gate2-bot", name: "限宽门 2 下桩", kind: "circle", x: 18.4, y: 0.5 - gateWidth / 2 - coneR, radius: coneR, role: "cone", collidable: true },
  ];

  const parkingLines: ParkingLine[] = [
    { id: "sl-start-line", name: "出发线", x1: 2.8, y1: -3.5, x2: 2.8, y2: 3.5, style: "guide" },
    { id: "sl-guide-1", name: "引导虚线", x1: 3.2, y1: 0, x2: 6.5, y2: 0, style: "lane-edge" },
  ];

  const arrows: GroundArrow[] = [
    { id: "sl-arrow-1", name: "行进箭头", x: 1.5, y: 0, length: 1.8, width: 0.7, rotation: degToRad(-90), color: "rgba(255,255,255,0.65)" },
  ];

  const targetZone: TargetZone = {
    id: "sl-target",
    label: "避障终点泊车区",
    x: 21.8,
    y: 0.5,
    width: 5.2,
    height: 2.7,
    heading: 0,
    allowReverseHeading: false,
    tolerancePos: 0.65,
    toleranceDeg: 10,
  };

  const vehicleStart: VehiclePose = {
    x: 0.2,
    y: 0,
    heading: 0,
    steeringDeg: 0,
  };

  const coachingTips: CoachingTip[] = [
    {
      id: "sl-1",
      stage: "阶段 1 · 限宽门车感",
      title: "对准限宽门中线匀速通过，建立车身宽度与 A 柱位置感",
      detail: "打开“含后视镜宽度”开关可以模拟真实外后视镜宽度的严苛限宽门挑战。",
      cue: "技巧：看远不看近，车身摆正再入限宽门",
    },
    {
      id: "sl-2",
      stage: "阶段 2 · S弯连续绕障",
      title: "绕过障碍桩和路中违停车时提前微调方向，避免急打急回",
      detail: "先向右下方轻微绕开桩 A/B，再提前向左拉起车头从违停车上方绕过，注意右后轮别扫到违停车前角。",
      cue: "看360°雷达左右侧提示，保持两侧 > 0.35m 余量",
    },
    {
      id: "sl-3",
      stage: "阶段 3 · 二次穿门停稳",
      title: "提前对正第二道限宽门中心，平顺驶入终点框",
      detail: "进入限宽门 2 前务必留出半车位直道让车身回正，斜着进限宽门最容易蹭后角。",
      cue: "挑战：全程零碰撞、零倒车一气呵成通关",
    },
  ];

  return {
    id: "slalom-avoidance",
    name: "S 弯与限宽门综合避障道",
    subtitle: "训练车身宽度感知、连续转向节奏与违停车动态绕障",
    difficulty: "挑战",
    category: "避障训练",
    templateId: "slalom-avoidance",
    bounds,
    layout,
    obstacles,
    parkingLines,
    arrows,
    vehicleStart,
    targetZone,
    coachingTips,
  };
}

function customSandboxScenario(layout: ScenarioLayout): Scenario {
  const bounds = {
    minX: -10,
    maxX: 10,
    minY: -7,
    maxY: 7,
  };

  const obstacles: Obstacle[] = [
    { id: "sb-pillar-1", name: "自定义立柱 1", kind: "rect", x: 1.6, y: 2.2, width: layout.columnSize, height: layout.columnSize, rotation: 0, role: "pillar", collidable: true },
    { id: "sb-pillar-2", name: "自定义立柱 2", kind: "rect", x: 4.5, y: 2.2, width: layout.columnSize, height: layout.columnSize, rotation: 0, role: "pillar", collidable: true },
    { id: "sb-car-1", name: "参考停放车", kind: "rect", x: 6.2, y: 4.4, width: 1.84, height: 4.6, rotation: 0, role: "parked-car", collidable: true, color: "#64748b" },
    { id: "sb-cone-1", name: "参考雪糕筒", kind: "circle", x: -2.0, y: -2.2, radius: 0.25, role: "cone", collidable: true },
  ];

  const parkingLines: ParkingLine[] = [
    { id: "sb-slot-l", name: "参考位左线", x1: 1.85, y1: 2.0, x2: 1.85, y2: 2.0 + layout.slotDepth, style: "slot" },
    { id: "sb-slot-r", name: "参考位右线", x1: 1.85 + layout.slotWidth, y1: 2.0, x2: 1.85 + layout.slotWidth, y2: 2.0 + layout.slotDepth, style: "slot" },
    { id: "sb-slot-b", name: "参考位后线", x1: 1.85, y1: 2.0 + layout.slotDepth, x2: 1.85 + layout.slotWidth, y2: 2.0 + layout.slotDepth, style: "slot" },
  ];

  const targetZone: TargetZone = {
    id: "sb-target",
    label: "自定义目标区",
    x: 1.85 + layout.slotWidth / 2,
    y: 2.0 + layout.slotDepth / 2,
    width: layout.slotDepth,
    height: layout.slotWidth,
    heading: degToRad(-90),
    allowReverseHeading: true,
    tolerancePos: 0.5,
    toleranceDeg: 8,
  };

  const vehicleStart: VehiclePose = {
    x: -4.2,
    y: -0.6,
    heading: 0,
    steeringDeg: 0,
  };

  const coachingTips: CoachingTip[] = [
    {
      id: "sb-1",
      stage: "自由搭建",
      title: "还原你家地库或小区最难停的真实车位",
      detail: "在右侧“场景与障碍”面板一键添加立柱、墙体、雪糕筒或停放车辆，并在画布中直接拖动和微调尺寸、角度。",
      cue: "支持保存为本地方案库或导出 JSON 分享给朋友",
    },
    {
      id: "sb-2",
      stage: "方案验证",
      title: "切换不同车型参数测试换车前能否顺利停入",
      detail: "打算换长轴距 SUV 或 MPV？直接载入目标车型长宽高与轴距，实测会不会蹭到自家车位柱子。",
      cue: "打开“含后视镜宽度”获得更保守的实车安全评估",
    },
  ];

  return {
    id: "custom-sandbox",
    name: "自定义场地与障碍沙盒",
    subtitle: "自由增删、拖动、旋转各类障碍物，1:1 复刻你的真实车位",
    difficulty: "自由",
    category: "自由沙盒",
    templateId: "custom-sandbox",
    bounds,
    layout,
    obstacles,
    parkingLines,
    arrows: [],
    vehicleStart,
    targetZone,
    coachingTips,
  };
}

export function createScenario(templateId: ScenarioTemplateId, layout?: Partial<ScenarioLayout>): Scenario {
  const safeTemplateId: ScenarioTemplateId =
    templateId in defaultLayoutByTemplate ? templateId : "garage-reverse";
  const mergedLayout = { ...defaultLayoutByTemplate[safeTemplateId], ...layout };
  switch (safeTemplateId) {
    case "parallel-parking":
      return parallelParkingScenario(mergedLayout);
    case "angled-parking":
      return angledParkingScenario(mergedLayout);
    case "narrow-turn-avoidance":
      return narrowTurnAvoidanceScenario(mergedLayout);
    case "slalom-avoidance":
      return slalomAvoidanceScenario(mergedLayout);
    case "custom-sandbox":
      return customSandboxScenario(mergedLayout);
    case "garage-reverse":
    default:
      return garageReverseScenario(mergedLayout);
  }
}

export function getDefaultVehicleSpec(): VehicleSpec {
  return { ...vehiclePresets[1].spec };
}

export function scenarioTemplateName(templateId: ScenarioTemplateId): string {
  return scenarioTemplates.find((item) => item.id === templateId)?.name ?? "地下车库垂直倒车入库";
}
