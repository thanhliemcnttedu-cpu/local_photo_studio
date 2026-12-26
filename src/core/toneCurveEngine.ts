import { ToneCurvePoint } from '../types/editor';

export function sortAndClampCurve(points: ToneCurvePoint[]): ToneCurvePoint[] {
  const cleaned = points
    .map((p) => ({
      x: Math.max(0, Math.min(1, p.x)),
      y: Math.max(0, Math.min(1, p.y)),
    }))
    .sort((a, b) => a.x - b.x);

  if (cleaned.length === 0) {
    return [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ];
  }
  if (cleaned.length === 1) {
    return cleaned[0].x < 0.5
      ? [cleaned[0], { x: 1, y: 1 }]
      : [{ x: 0, y: 0 }, cleaned[0]];
  }
  return cleaned;
}

/**
 * Generates a 256-entry LUT using monotone cubic Hermite interpolation
 * (Fritsch-Carlson method) so tone curves never overshoot or invert violently.
 */
export function buildCurveLUT(rawPoints: ToneCurvePoint[]): Uint8Array {
  const pts = sortAndClampCurve(rawPoints);
  const lut = new Uint8Array(256);

  const n = pts.length;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);

  const dxs: number[] = [];
  const dys: number[] = [];
  const ms: number[] = [];

  for (let i = 0; i < n - 1; i++) {
    const dx = Math.max(1e-5, xs[i + 1] - xs[i]);
    const dy = ys[i + 1] - ys[i];
    dxs.push(dx);
    dys.push(dy);
    ms.push(dy / dx);
  }

  const c1s: number[] = [ms[0]];
  for (let i = 0; i < dxs.length - 1; i++) {
    const m = ms[i];
    const mNext = ms[i + 1];
    if (m * mNext <= 0) {
      c1s.push(0);
    } else {
      const dx = dxs[i];
      const dxNext = dxs[i + 1];
      const common = dx + dxNext;
      c1s.push((3 * common) / ((common + dxNext) / m + (common + dx) / mNext));
    }
  }
  c1s.push(ms[ms.length - 1]);

  const c2s: number[] = [];
  const c3s: number[] = [];
  for (let i = 0; i < c1s.length - 1; i++) {
    const c1 = c1s[i];
    const m = ms[i];
    const invDx = 1 / dxs[i];
    const common = c1 + c1s[i + 1] - 2 * m;
    c2s.push((m - c1 - common) * invDx);
    c3s.push(common * invDx * invDx);
  }

  let seg = 0;
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    if (x <= xs[0]) {
      lut[i] = Math.round(Math.max(0, Math.min(1, ys[0])) * 255);
      continue;
    }
    if (x >= xs[n - 1]) {
      lut[i] = Math.round(Math.max(0, Math.min(1, ys[n - 1])) * 255);
      continue;
    }
    while (seg < n - 2 && x > xs[seg + 1]) {
      seg++;
    }
    const diff = x - xs[seg];
    const y = ys[seg] + c1s[seg] * diff + c2s[seg] * diff * diff + c3s[seg] * diff * diff * diff;
    lut[i] = Math.round(Math.max(0, Math.min(1, y)) * 255);
  }

  return lut;
}

export function buildCurveSvgPath(points: ToneCurvePoint[], size = 200): string {
  const lut = buildCurveLUT(points);
  const parts: string[] = [];
  for (let i = 0; i < 256; i += 4) {
    const x = (i / 255) * size;
    const y = (1 - lut[i] / 255) * size;
    parts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
  }
  const lastY = (1 - lut[255] / 255) * size;
  parts.push(`L${size.toFixed(1)},${lastY.toFixed(1)}`);
  return parts.join(' ');
}

export const CURVE_STYLE_PRESETS: Record<string, { labelVi: string; labelEn: string; points: ToneCurvePoint[] }> = {
  linear: {
    labelVi: 'Mặc định',
    labelEn: 'Linear',
    points: [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ],
  },
  matte: {
    labelVi: 'Matte',
    labelEn: 'Matte',
    points: [
      { x: 0, y: 0.1 },
      { x: 0.25, y: 0.27 },
      { x: 0.75, y: 0.76 },
      { x: 1, y: 0.94 },
    ],
  },
  film: {
    labelVi: 'Film Look',
    labelEn: 'Film Look',
    points: [
      { x: 0, y: 0.06 },
      { x: 0.22, y: 0.19 },
      { x: 0.52, y: 0.53 },
      { x: 0.82, y: 0.83 },
      { x: 1, y: 0.96 },
    ],
  },
  cinematic: {
    labelVi: 'Cinematic',
    labelEn: 'Cinematic',
    points: [
      { x: 0, y: 0.04 },
      { x: 0.28, y: 0.22 },
      { x: 0.72, y: 0.78 },
      { x: 1, y: 0.95 },
    ],
  },
  highContrast: {
    labelVi: 'Tương phản cao',
    labelEn: 'High Contrast',
    points: [
      { x: 0, y: 0 },
      { x: 0.25, y: 0.17 },
      { x: 0.5, y: 0.5 },
      { x: 0.75, y: 0.83 },
      { x: 1, y: 1 },
    ],
  },
  softContrast: {
    labelVi: 'Dịu nhẹ',
    labelEn: 'Soft Contrast',
    points: [
      { x: 0, y: 0.03 },
      { x: 0.25, y: 0.29 },
      { x: 0.75, y: 0.73 },
      { x: 1, y: 0.98 },
    ],
  },
};
