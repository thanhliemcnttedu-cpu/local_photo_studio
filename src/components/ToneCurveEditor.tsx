import React, { useMemo, useRef, useState } from 'react';
import { CURVE_STYLE_PRESETS, buildCurveSvgPath, sortAndClampCurve } from '../core/toneCurveEngine';
import { createLinearCurve } from '../core/defaults';
import { HistogramData, ToneCurveChannelKey, ToneCurvePoint } from '../types/editor';

interface ToneCurveEditorProps {
  curves: Record<ToneCurveChannelKey, ToneCurvePoint[]>;
  histogram: HistogramData | null;
  lang: 'vi' | 'en';
  onChange: (channel: ToneCurveChannelKey, points: ToneCurvePoint[], commit?: boolean) => void;
  onResetChannel: (channel: ToneCurveChannelKey) => void;
}

const CHANNEL_META: Record<ToneCurveChannelKey, { label: string; color: string }> = {
  rgb: { label: 'RGB', color: '#eceef1' },
  red: { label: 'R', color: '#df5c5c' },
  green: { label: 'G', color: '#58b86b' },
  blue: { label: 'B', color: '#5694e6' },
};

const SIZE = 200;

export const ToneCurveEditor: React.FC<ToneCurveEditorProps> = ({
  curves,
  histogram,
  lang,
  onChange,
  onResetChannel,
}) => {
  const [channel, setChannel] = useState<ToneCurveChannelKey>('rgb');
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const points = curves[channel];
  const pathD = useMemo(() => buildCurveSvgPath(points, SIZE), [points]);

  const histogramPath = useMemo(() => {
    if (!histogram || histogram.max <= 0) return '';
    const arr =
      channel === 'rgb'
        ? histogram.luma
        : channel === 'red'
          ? histogram.r
          : channel === 'green'
            ? histogram.g
            : histogram.b;
    const pts: string[] = [`M0,${SIZE}`];
    for (let i = 0; i < 256; i += 4) {
      const x = (i / 255) * SIZE;
      const y = SIZE - Math.min(1, arr[i] / histogram.max) * SIZE * 0.85;
      pts.push(`L${x.toFixed(1)},${y.toFixed(1)}`);
    }
    pts.push(`L${SIZE},${SIZE} Z`);
    return pts.join(' ');
  }, [histogram, channel]);

  const toNormalized = (e: React.PointerEvent): ToneCurvePoint => {
    const rect = svgRef.current!.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button === 2) return;
    const pos = toNormalized(e);
    // Find nearest point
    let nearest = -1;
    let bestDist = 0.065;
    points.forEach((pt, idx) => {
      const d = Math.hypot(pt.x - pos.x, pt.y - pos.y);
      if (d < bestDist) {
        bestDist = d;
        nearest = idx;
      }
    });

    if (nearest >= 0) {
      setDragIdx(nearest);
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
    } else {
      const next = sortAndClampCurve([...points, pos]);
      const inserted = next.findIndex((p) => Math.abs(p.x - pos.x) < 0.001 && Math.abs(p.y - pos.y) < 0.001);
      onChange(channel, next, false);
      setDragIdx(inserted >= 0 ? inserted : null);
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (dragIdx === null) return;
    const pos = toNormalized(e);
    const next = points.map((pt, i) => {
      if (i !== dragIdx) return pt;
      const minX = i === 0 ? 0 : points[i - 1].x + 0.02;
      const maxX = i === points.length - 1 ? 1 : points[i + 1].x - 0.02;
      return {
        x: Math.max(minX, Math.min(maxX, pos.x)),
        y: pos.y,
      };
    });
    onChange(channel, next, false);
  };

  const handlePointerUp = () => {
    if (dragIdx !== null) {
      setDragIdx(null);
      onChange(channel, points, true);
    }
  };

  const removePoint = (idx: number, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (points.length <= 2) return;
    if (idx === 0 || idx === points.length - 1) return;
    const next = points.filter((_, i) => i !== idx);
    onChange(channel, next, true);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1 rounded bg-[#141619] p-0.5">
          {(['rgb', 'red', 'green', 'blue'] as ToneCurveChannelKey[]).map((key) => {
            const active = channel === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setChannel(key)}
                className={`px-2 py-1 text-[11px] font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                  active ? 'bg-[#2a2e35] text-[#eceef1]' : 'text-[#8b93a1] hover:text-[#eceef1]'
                }`}
              >
                <span
                  className="inline-block h-1.5 w-1.5 rounded-full mr-1 align-middle"
                  style={{ backgroundColor: CHANNEL_META[key].color }}
                />
                {CHANNEL_META[key].label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => onResetChannel(channel)}
          className="text-[11px] text-[#8b93a1] hover:text-[#eceef1] transition-colors whitespace-nowrap shrink-0"
        >
          {lang === 'vi' ? 'Đặt lại' : 'Reset'}
        </button>
      </div>

      <div className="relative rounded border border-[#2b2f36] bg-[#121417] overflow-hidden select-none">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          className="w-full h-[180px] block cursor-crosshair touch-none"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onContextMenu={(e) => e.preventDefault()}
        >
          {/* Grid */}
          {[0.25, 0.5, 0.75].map((g) => (
            <g key={g}>
              <line x1={g * SIZE} y1={0} x2={g * SIZE} y2={SIZE} stroke="#23272e" strokeWidth="1" />
              <line x1={0} y1={g * SIZE} x2={SIZE} y2={g * SIZE} stroke="#23272e" strokeWidth="1" />
            </g>
          ))}
          {/* Diagonal baseline */}
          <line x1={0} y1={SIZE} x2={SIZE} y2={0} stroke="#313640" strokeDasharray="3 3" strokeWidth="1" />
          {/* Live Histogram backdrop */}
          {histogramPath && (
            <path d={histogramPath} fill={CHANNEL_META[channel].color} opacity="0.14" />
          )}
          {/* Spline curve */}
          <path
            d={pathD}
            fill="none"
            stroke={CHANNEL_META[channel].color}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          {/* Control Points */}
          {points.map((pt, idx) => (
            <circle
              key={`${idx}_${pt.x.toFixed(3)}`}
              cx={pt.x * SIZE}
              cy={(1 - pt.y) * SIZE}
              r={dragIdx === idx ? 5 : 4}
              fill={dragIdx === idx ? '#d9922a' : '#17191c'}
              stroke={CHANNEL_META[channel].color}
              strokeWidth="1.6"
              className="cursor-grab active:cursor-grabbing"
              onDoubleClick={(e) => removePoint(idx, e)}
              onContextMenu={(e) => removePoint(idx, e)}
            />
          ))}
        </svg>
      </div>

      <p className="text-[11px] text-[#78808e]">
        {lang === 'vi'
          ? 'Nhấp thêm điểm · Kéo để chỉnh · Nhấp đúp điểm giữa để xóa'
          : 'Click to add · Drag to adjust · Double-click middle point to remove'}
      </p>

      <div className="flex flex-wrap gap-1">
        {Object.entries(CURVE_STYLE_PRESETS).map(([key, preset]) => (
          <button
            key={key}
            type="button"
            onClick={() =>
              onChange(
                'rgb',
                key === 'linear' ? createLinearCurve() : preset.points.map((p) => ({ ...p })),
                true
              )
            }
            className="px-2 py-1 text-[11px] rounded bg-[#202328] hover:bg-[#2a2e35] text-[#c4cad4] transition-colors whitespace-nowrap shrink-0"
          >
            {lang === 'vi' ? preset.labelVi : preset.labelEn}
          </button>
        ))}
      </div>
    </div>
  );
};
