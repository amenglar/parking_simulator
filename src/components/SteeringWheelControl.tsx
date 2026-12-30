interface SteeringWheelControlProps {
  steeringDeg: number;
  maxSteeringDeg: number;
  centerShortcutLabel?: string;
  onSteeringChange: (nextDeg: number) => void;
}

export function SteeringWheelControl({
  steeringDeg,
  maxSteeringDeg,
  centerShortcutLabel = "Space",
  onSteeringChange,
}: SteeringWheelControlProps) {
  // Real steering wheel ratio: full lock (~1.5 turns = 540 deg) maps to maxSteeringDeg
  const wheelVisualDeg = -(steeringDeg / Math.max(1, maxSteeringDeg)) * 540;
  const turns = Math.abs(wheelVisualDeg / 360);
  const dirLabel =
    Math.abs(steeringDeg) < 0.5
      ? "方向回正"
      : steeringDeg > 0
        ? `向左 ${turns.toFixed(2)} 圈`
        : `向右 ${turns.toFixed(2)} 圈`;

  return (
    <div className="steering-widget">
      <div className="steering-wheel-visual" title="方向盘实时角度（满舵约 1.5 圈）">
        <svg viewBox="0 0 64 64" className="wheel-svg" style={{ transform: `rotate(${wheelVisualDeg}deg)` }}>
          <circle cx="32" cy="32" r="26" fill="none" stroke="currentColor" strokeWidth="6" />
          {/* Top center red 12-o'clock reference tape */}
          <rect x="29.5" y="3" width="5" height="7" rx="2" fill="#f97316" />
          <line x1="10" y1="32" x2="54" y2="32" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
          <line x1="32" y1="32" x2="32" y2="55" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
          <circle cx="32" cy="32" r="7" fill="currentColor" />
        </svg>
      </div>

      <div className="steering-slider-group">
        <div className="steering-meta">
          <span className="steering-dir">{dirLabel}</span>
          <span className="steering-deg">前轮 {steeringDeg > 0 ? `+${steeringDeg.toFixed(0)}°` : `${steeringDeg.toFixed(0)}°`}</span>
        </div>
        <input
          type="range"
          className="steering-range"
          min={-maxSteeringDeg}
          max={maxSteeringDeg}
          step={1}
          value={-steeringDeg}
          aria-label="方向盘转角"
          onChange={(e) => onSteeringChange(-Number(e.target.value))}
        />
        <div className="steering-quick-btns">
          <button type="button" onClick={() => onSteeringChange(maxSteeringDeg)}>
            左打满
          </button>
          <button type="button" onClick={() => onSteeringChange(Math.round(maxSteeringDeg * 0.5))}>
            左半舵
          </button>
          <button type="button" className="center-btn" onClick={() => onSteeringChange(0)}>
            回正 ({centerShortcutLabel})
          </button>
          <button type="button" onClick={() => onSteeringChange(-Math.round(maxSteeringDeg * 0.5))}>
            右半舵
          </button>
          <button type="button" onClick={() => onSteeringChange(-maxSteeringDeg)}>
            右打满
          </button>
        </div>
      </div>
    </div>
  );
}
