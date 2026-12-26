import { HSL_KEYS, HSL_LABELS } from './defaults';
import { HslChannel, HslColorKey } from '../types/editor';

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = r > g ? (r > b ? r : b) : g > b ? g : b;
  const min = r < g ? (r < b ? r : b) : g < b ? g : b;
  const l = (max + min) * 0.5;

  if (max === min) {
    return [0, 0, l];
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;

  if (max === r) {
    h = (g - b) / d + (g < b ? 6 : 0);
  } else if (max === g) {
    h = (b - r) / d + 2;
  } else {
    h = (r - g) / d + 4;
  }

  return [h * 60, s, l];
}

function hueToRgb(p: number, q: number, t: number): number {
  let tt = t;
  if (tt < 0) tt += 1;
  if (tt > 1) tt -= 1;
  if (tt < 1 / 6) return p + (q - p) * 6 * tt;
  if (tt < 1 / 2) return q;
  if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
  return p;
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s <= 0.0001) {
    return [l, l, l];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hn = ((h % 360) + 360) % 360 / 360;
  return [
    hueToRgb(p, q, hn + 1 / 3),
    hueToRgb(p, q, hn),
    hueToRgb(p, q, hn - 1 / 3),
  ];
}

function shortestHueDist(h1: number, h2: number): number {
  let d = Math.abs(h1 - h2) % 360;
  if (d > 180) d = 360 - d;
  return d;
}

export interface CompiledHslTable {
  active: boolean;
  bands: {
    centerHue: number;
    halfWidth: number;
    hueShift: number; // degrees
    satDelta: number; // -1..1
    lumDelta: number; // -1..1
  }[];
}

export function compileHslTable(hsl: Record<HslColorKey, HslChannel>): CompiledHslTable {
  const halfWidths: Record<HslColorKey, number> = {
    red: 34,
    orange: 32,
    yellow: 36,
    green: 55,
    aqua: 45,
    blue: 48,
    purple: 45,
    magenta: 42,
  };

  const bands: CompiledHslTable['bands'] = [];
  for (const key of HSL_KEYS) {
    const ch = hsl[key];
    if (Math.abs(ch.hue) > 0.1 || Math.abs(ch.saturation) > 0.1 || Math.abs(ch.luminance) > 0.1) {
      bands.push({
        centerHue: HSL_LABELS[key].centerHue,
        halfWidth: halfWidths[key],
        hueShift: (ch.hue / 100) * 32,
        satDelta: ch.saturation / 100,
        lumDelta: (ch.luminance / 100) * 0.42,
      });
    }
  }
  return {
    active: bands.length > 0,
    bands,
  };
}

export function applyHslToPixel(
  r: number,
  g: number,
  b: number,
  table: CompiledHslTable
): [number, number, number] {
  const [h, s, l] = rgbToHsl(r, g, b);
  if (s < 0.03) return [r, g, b];

  let dh = 0;
  let ds = 0;
  let dl = 0;
  let totalW = 0;

  for (let i = 0; i < table.bands.length; i++) {
    const band = table.bands[i];
    const dist = shortestHueDist(h, band.centerHue);
    if (dist < band.halfWidth) {
      const ratio = 1 - dist / band.halfWidth;
      // smooth raised cosine falloff
      const w = ratio * ratio * (3 - 2 * ratio);
      dh += band.hueShift * w;
      ds += band.satDelta * w;
      dl += band.lumDelta * w;
      totalW += w;
    }
  }

  if (totalW <= 0.0001) return [r, g, b];

  // Damp adjustments gently on very desaturated neutrals to prevent banding
  const satMask = Math.min(1, s * 2.6);
  const newH = (h + dh * satMask + 360) % 360;
  const newS = Math.max(0, Math.min(1, s + (ds >= 0 ? ds * (1 - s * 0.25) : ds * s)));
  const lumMask = 1 - Math.abs(l * 2 - 1) * 0.35;
  const newL = Math.max(0, Math.min(1, l + dl * satMask * lumMask));

  return hslToRgb(newH, newS, newL);
}
