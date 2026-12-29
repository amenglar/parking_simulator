import type { RadarSectorReading } from "../types";

interface RadarDiagramProps {
  readings: RadarSectorReading[];
}

function formatSectorDist(dist: number): string {
  if (!Number.isFinite(dist) || dist > 2.5) return ">2.5m";
  return `${dist.toFixed(2)}m`;
}

export function RadarDiagram({ readings }: RadarDiagramProps) {
  const byId = new Map(readings.map((r) => [r.id, r]));

  const renderCell = (id: RadarSectorReading["id"], title: string) => {
    const r = byId.get(id);
    const level = r?.level ?? "safe";
    const dist = r?.distance ?? Number.POSITIVE_INFINITY;
    return (
      <div className={`radar-cell level-${level}`} title={r?.obstacleName ?? "安全范围"}>
        <span className="radar-pos">{title}</span>
        <strong className="radar-val">{formatSectorDist(dist)}</strong>
      </div>
    );
  };

  return (
    <div className="radar-grid-3x3">
      {renderCell("front-left", "左前")}
      {renderCell("front", "正前")}
      {renderCell("front-right", "右前")}

      {renderCell("left", "左侧")}
      <div className="radar-car-core">
        <span>车头 ↑</span>
        <small>360° 雷达</small>
      </div>
      {renderCell("right", "右侧")}

      {renderCell("rear-left", "左后")}
      {renderCell("rear", "正后")}
      {renderCell("rear-right", "右后")}
    </div>
  );
}
