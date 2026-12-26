import React, { useRef } from 'react';
import { ColorGradeWheel } from '../types/editor';

interface ColorWheelProps {
  label: string;
  value: ColorGradeWheel;
  onChange: (next: ColorGradeWheel, commit?: boolean) => void;
  onReset: () => void;
  size?: number;
}

export const ColorWheel: React.FC<ColorWheelProps> = ({
  label,
  value,
  onChange,
  onReset,
  size = 112,
}) => {
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const dragging = useRef(false);

  const radius = size / 2;
  const puckRadius = 5;
  const rad = (value.hue * Math.PI) / 180;
  const dist = (Math.min(100, value.saturation) / 100) * (radius - puckRadius - 2);
  const puckX = radius + Math.cos(rad) * dist;
  const puckY = radius + Math.sin(rad) * dist;

  const updateFromPointer = (e: React.PointerEvent, commit: boolean) => {
    const rect = wheelRef.current!.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    const maxR = rect.width / 2 - puckRadius - 2;
    const len = Math.min(maxR, Math.hypot(dx, dy));
    let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (angle < 0) angle += 360;
    const sat = Math.round((len / maxR) * 100);
    onChange({ ...value, hue: Math.round(angle), saturation: sat }, commit);
  };

  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="w-full flex items-center justify-between px-0.5">
        <span className="text-[11px] font-medium text-[#b8bfca] truncate">{label}</span>
        <button
          type="button"
          onClick={onReset}
          className="text-[10px] text-[#7c8492] hover:text-[#eceef1] transition-colors shrink-0"
          title="Reset"
        >
          ↺
        </button>
      </div>

      <div
        ref={wheelRef}
        style={{
          width: size,
          height: size,
          background:
            'radial-gradient(circle, rgba(130,134,142,0.88) 0%, rgba(130,134,142,0) 68%), conic-gradient(from 90deg, #ff3b30, #ffcc00, #34c759, #00c7be, #007aff, #af52de, #ff2d55, #ff3b30)',
        }}
        className="relative rounded-full border border-[#323740] cursor-crosshair select-none touch-none shadow-inner"
        onPointerDown={(e) => {
          dragging.current = true;
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
          updateFromPointer(e, false);
        }}
        onPointerMove={(e) => {
          if (!dragging.current) return;
          updateFromPointer(e, false);
        }}
        onPointerUp={(e) => {
          if (!dragging.current) return;
          dragging.current = false;
          updateFromPointer(e, true);
        }}
        onDoubleClick={onReset}
      >
        <div
          className="absolute inset-0 rounded-full pointer-events-none"
          style={{
            background: 'radial-gradient(circle, rgba(20,22,25,0.22) 0%, rgba(0,0,0,0.28) 100%)',
          }}
        />
        <div
          className="absolute w-2.5 h-2.5 rounded-full border-[1.5px] border-white bg-[#17191c]/80 shadow pointer-events-none"
          style={{
            left: puckX - puckRadius,
            top: puckY - puckRadius,
          }}
        />
      </div>

      <div className="w-full space-y-1">
        <input
          type="range"
          min={-100}
          max={100}
          value={value.luminance}
          onChange={(e) => onChange({ ...value, luminance: Number(e.target.value) }, false)}
          onMouseUp={() => onChange(value, true)}
          onTouchEnd={() => onChange(value, true)}
          className="studio-slider"
          aria-label={`${label} Luminance`}
        />
        <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[#7c8492]">
          <span>{value.hue}°</span>
          <span>S{value.saturation}</span>
          <span>L{value.luminance > 0 ? `+${value.luminance}` : value.luminance}</span>
        </div>
      </div>
    </div>
  );
};
