import { EditParams, HslColorKey, SyncGroups, ToneCurvePoint } from '../types/editor';
import {
  HSL_KEYS,
  HSL_LABELS,
  createDefaultParams,
  createLinearCurve,
} from './defaults';

export interface DominantSwatch {
  hex: string;
  r: number;
  g: number;
  b: number;
  percent: number;
  hue: number;
  sat: number;
  luma: number;
}

export interface ZoneCast {
  hue: number; // 0..360
  sat: number; // 0..100
  hex: string;
  meanLuma: number; // 0..1
  pixelShare: number; // 0..100
}

export interface ColorAnalysisResult {
  sourceName: string;
  palette: DominantSwatch[];
  avgLuma: number; // 0..1
  lumaStd: number; // 0..0.5
  p2: number; // 2nd percentile luma
  p50: number; // median luma
  p98: number; // 98th percentile luma
  avgSat: number; // 0..100
  vibranceSpread: number; // 0..100
  warmth: number; // -100..100 (cool..warm)
  tintBias: number; // -100..100 (green..magenta)
  meanR: number; // 0..1
  meanG: number; // 0..1
  meanB: number; // 0..1
  zones: {
    shadows: ZoneCast;
    midtones: ZoneCast;
    highlights: ZoneCast;
  };
  hslShare: Record<HslColorKey, number>; // % share of chromatic pixels
  hslMeanSat: Record<HslColorKey, number>; // 0..100
  hslHueBias: Record<HslColorKey, number>; // -100..100 offset from center hue
  hslMeanLuma: Record<HslColorKey, number>; // 0..1
  moodTag: { vi: string; en: string };
  keyTag: { vi: string; en: string };
  suggestedParams: EditParams;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function toHexByte(n: number): string {
  return Math.round(clamp(n, 0, 255))
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d < 1e-5) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return [h * 360, s, l];
}

function hslToRgb255(hue: number, sat: number, luma: number): [number, number, number] {
  const h = ((hue % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * luma - 1)) * sat;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = luma - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

function hueDelta(hue: number, center: number): number {
  let d = hue - center;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

function nearestHslKey(hue: number): HslColorKey {
  let best: HslColorKey = 'red';
  let bestDist = 360;
  for (const key of HSL_KEYS) {
    const dist = Math.abs(hueDelta(hue, HSL_LABELS[key].centerHue));
    if (dist < bestDist) {
      bestDist = dist;
      best = key;
    }
  }
  return best;
}

/**
 * Deterministic fast k-means++ style dominant color extractor (6 swatches).
 */
function extractDominantPalette(
  samples: { r: number; g: number; b: number; luma: number }[],
  k = 6
): DominantSwatch[] {
  if (samples.length === 0) return [];
  const count = Math.min(k, samples.length);

  // Pick evenly spread seeds by luminance + chroma to stay deterministic
  const sorted = [...samples].sort((a, b) => a.luma - b.luma);
  const centroids: [number, number, number][] = [];
  for (let i = 0; i < count; i++) {
    const idx = Math.floor(((i + 0.5) / count) * (sorted.length - 1));
    const s = sorted[idx];
    centroids.push([s.r, s.g, s.b]);
  }

  const assignments = new Uint8Array(samples.length);

  for (let iter = 0; iter < 8; iter++) {
    const sumR = new Float64Array(count);
    const sumG = new Float64Array(count);
    const sumB = new Float64Array(count);
    const counts = new Uint32Array(count);

    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      let bestC = 0;
      let bestD = Infinity;
      for (let c = 0; c < count; c++) {
        const dr = s.r - centroids[c][0];
        const dg = s.g - centroids[c][1];
        const db = s.b - centroids[c][2];
        const d = dr * dr + dg * dg + db * db;
        if (d < bestD) {
          bestD = d;
          bestC = c;
        }
      }
      assignments[i] = bestC;
      sumR[bestC] += s.r;
      sumG[bestC] += s.g;
      sumB[bestC] += s.b;
      counts[bestC]++;
    }

    for (let c = 0; c < count; c++) {
      if (counts[c] > 0) {
        centroids[c] = [sumR[c] / counts[c], sumG[c] / counts[c], sumB[c] / counts[c]];
      }
    }
  }

  const finalCounts = new Uint32Array(count);
  for (let i = 0; i < samples.length; i++) {
    finalCounts[assignments[i]]++;
  }

  const total = samples.length;
  const swatches: DominantSwatch[] = [];
  for (let c = 0; c < count; c++) {
    if (finalCounts[c] === 0) continue;
    const [r, g, b] = centroids[c];
    const [hue, sat, luma] = rgbToHsl(r / 255, g / 255, b / 255);
    swatches.push({
      hex: rgbToHex(r, g, b),
      r: Math.round(r),
      g: Math.round(g),
      b: Math.round(b),
      percent: Math.round((finalCounts[c] / total) * 100),
      hue: Math.round(hue),
      sat: Math.round(sat * 100),
      luma: Math.round(luma * 100),
    });
  }

  return swatches.sort((a, b) => b.percent - a.percent);
}

function buildZoneCast(
  sumR: number,
  sumG: number,
  sumB: number,
  sumLuma: number,
  count: number,
  total: number
): ZoneCast {
  if (count === 0) {
    return { hue: 0, sat: 0, hex: '#808080', meanLuma: 0.5, pixelShare: 0 };
  }
  const mr = sumR / count;
  const mg = sumG / count;
  const mb = sumB / count;
  const meanLuma = sumLuma / count;
  const [hue, sat] = rgbToHsl(mr, mg, mb);
  return {
    hue: Math.round(hue),
    sat: Math.round(clamp(sat * 100, 0, 100)),
    hex: rgbToHex(mr * 255, mg * 255, mb * 255),
    meanLuma,
    pixelShare: Math.round((count / Math.max(1, total)) * 100),
  };
}

function buildFilmCurve(p2: number, p50: number, p98: number, lumaStd: number): ToneCurvePoint[] {
  // Subtle fade if shadows are lifted in the reference image
  const blackLift = p2 > 0.055 ? clamp((p2 - 0.04) * 0.55, 0, 0.14) : 0;
  // Slight highlight roll-off if highlights sit below pure white
  const whiteCap = p98 < 0.91 ? clamp(1 - (0.94 - p98) * 0.45, 0.88, 1) : 1;

  // Gentle S-curve slope based on contrast standard deviation
  const sOffset = clamp((lumaStd - 0.21) * 0.22, -0.06, 0.07);
  const midLift = clamp((p50 - 0.48) * 0.18, -0.05, 0.05);

  const q1Y = clamp(0.25 - sOffset + blackLift * 0.5, 0.14, 0.36);
  const mY = clamp(0.5 + midLift, 0.41, 0.59);
  const q3Y = clamp(0.75 + sOffset * 0.85, 0.64, 0.86);

  if (
    blackLift < 0.008 &&
    whiteCap > 0.992 &&
    Math.abs(q1Y - 0.25) < 0.01 &&
    Math.abs(mY - 0.5) < 0.01 &&
    Math.abs(q3Y - 0.75) < 0.01
  ) {
    return createLinearCurve();
  }

  return [
    { x: 0, y: Number(blackLift.toFixed(3)) },
    { x: 0.25, y: Number(q1Y.toFixed(3)) },
    { x: 0.5, y: Number(mY.toFixed(3)) },
    { x: 0.75, y: Number(q3Y.toFixed(3)) },
    { x: 1, y: Number(whiteCap.toFixed(3)) },
  ];
}

function buildSuggestedParams(
  avgLuma: number,
  lumaStd: number,
  p2: number,
  p98: number,
  avgSat: number,
  vibranceSpread: number,
  warmth: number,
  tintBias: number,
  zones: ColorAnalysisResult['zones'],
  hslShare: Record<HslColorKey, number>,
  hslMeanSat: Record<HslColorKey, number>,
  hslHueBias: Record<HslColorKey, number>
): EditParams {
  const params = createDefaultParams();

  // White balance recipe (moderated for natural results)
  params.temperature = Math.round(clamp(warmth * 0.75, -60, 60));
  params.tint = Math.round(clamp(tintBias * 0.65, -45, 45));

  // Exposure & tonal contrast
  params.exposure = Number(clamp((avgLuma - 0.48) * 1.45, -1.6, 1.6).toFixed(2));
  params.contrast = Math.round(clamp((lumaStd - 0.22) * 195, -35, 45));
  params.shadows = Math.round(clamp((p2 - 0.04) * 260, -25, 45));
  params.highlights = Math.round(clamp((p98 - 0.92) * 180, -45, 30));
  params.blacks = Math.round(clamp((0.045 - p2) * 190, -30, 30));
  params.whites = Math.round(clamp((p98 - 0.90) * 160, -30, 30));

  // Saturation & vibrance
  params.saturation = Math.round(clamp((avgSat - 30) * 1.1, -45, 40));
  params.vibrance = Math.round(clamp((vibranceSpread - 24) * 0.95, -30, 40));

  // 3-way split toning color grading
  const mapWheel = (z: ZoneCast, maxSat: number) => {
    const clampedSat = Math.round(clamp((z.sat - 6) * 0.65, 0, maxSat));
    return {
      hue: clampedSat > 2 ? z.hue : 0,
      saturation: clampedSat > 2 ? clampedSat : 0,
      luminance: Math.round(clamp((z.meanLuma - (z === zones.shadows ? 0.16 : z === zones.highlights ? 0.82 : 0.5)) * 28, -20, 20)),
    };
  };

  params.grading = {
    shadows: mapWheel(zones.shadows, 42),
    midtones: mapWheel(zones.midtones, 26),
    highlights: mapWheel(zones.highlights, 36),
    global: { hue: 0, saturation: 0, luminance: 0 },
    blending: 55,
    balance: Math.round(clamp((zones.highlights.pixelShare - zones.shadows.pixelShare) * 0.6, -40, 40)),
  };

  // HSL shifts weighted by how prominent each color family is in the reference photo
  for (const key of HSL_KEYS) {
    const share = hslShare[key];
    if (share < 3) continue;
    const weight = clamp(share / 24, 0.25, 1);
    const satBoost = (hslMeanSat[key] - 42) * 0.6 * weight;
    params.hsl[key] = {
      hue: Math.round(clamp(hslHueBias[key] * 0.55 * weight, -35, 35)),
      saturation: Math.round(clamp(satBoost, -45, 45)),
      luminance: 0,
    };
  }

  // Filmic tone curve derived from dynamic range & shadow floor
  params.curves.rgb = buildFilmCurve(p2, avgLuma, p98, lumaStd);

  return params;
}

/**
 * Downsample an HTMLImageElement onto an offscreen canvas (max 180px edge) and return ImageData.
 */
export function extractAnalysisImageData(
  img: HTMLImageElement,
  maxEdge = 180
): ImageData | null {
  const nw = img.naturalWidth || img.width;
  const nh = img.naturalHeight || img.height;
  if (!nw || !nh) return null;
  const scale = Math.min(1, maxEdge / Math.max(nw, nh));
  const w = Math.max(16, Math.round(nw * scale));
  const h = Math.max(16, Math.round(nh * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

/**
 * 100% offline color profile analysis from ImageData.
 */
export function analyzeReferenceImageData(
  imageData: ImageData,
  sourceName: string
): ColorAnalysisResult {
  const { data, width, height } = imageData;
  const totalPixels = width * height;
  const stride = Math.max(1, Math.floor(totalPixels / 6000));

  const lumaHist = new Uint32Array(256);
  const samples: { r: number; g: number; b: number; luma: number }[] = [];

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumLuma = 0;
  let sumLumaSq = 0;
  let sumSat = 0;
  let satHighCount = 0;
  let n = 0;

  // Zones: shadows (<0.3), midtones (0.3..0.7), highlights (>0.7)
  let sR = 0, sG = 0, sB = 0, sL = 0, sN = 0;
  let mR = 0, mG = 0, mB = 0, mL = 0, mN = 0;
  let hR = 0, hG = 0, hB = 0, hL = 0, hN = 0;

  const hslCount: Record<HslColorKey, number> = {
    red: 0, orange: 0, yellow: 0, green: 0, aqua: 0, blue: 0, purple: 0, magenta: 0,
  };
  const hslSatSum: Record<HslColorKey, number> = {
    red: 0, orange: 0, yellow: 0, green: 0, aqua: 0, blue: 0, purple: 0, magenta: 0,
  };
  const hslHueBiasSum: Record<HslColorKey, number> = {
    red: 0, orange: 0, yellow: 0, green: 0, aqua: 0, blue: 0, purple: 0, magenta: 0,
  };
  const hslLumaSum: Record<HslColorKey, number> = {
    red: 0, orange: 0, yellow: 0, green: 0, aqua: 0, blue: 0, purple: 0, magenta: 0,
  };
  let chromaticTotal = 0;

  for (let i = 0; i < totalPixels; i += stride) {
    const idx = i * 4;
    const a = data[idx + 3];
    if (a < 32) continue;

    const r255 = data[idx];
    const g255 = data[idx + 1];
    const b255 = data[idx + 2];
    const r = r255 / 255;
    const g = g255 / 255;
    const b = b255 / 255;

    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const [hue, sat] = rgbToHsl(r, g, b);

    samples.push({ r: r255, g: g255, b: b255, luma });
    lumaHist[Math.min(255, Math.floor(luma * 255))]++;

    sumR += r;
    sumG += g;
    sumB += b;
    sumLuma += luma;
    sumLumaSq += luma * luma;
    sumSat += sat;
    if (sat > 0.35) satHighCount++;
    n++;

    if (luma < 0.30) {
      sR += r; sG += g; sB += b; sL += luma; sN++;
    } else if (luma > 0.70) {
      hR += r; hG += g; hB += b; hL += luma; hN++;
    } else {
      mR += r; mG += g; mB += b; mL += luma; mN++;
    }

    if (sat > 0.14) {
      const key = nearestHslKey(hue);
      hslCount[key]++;
      hslSatSum[key] += sat * 100;
      hslHueBiasSum[key] += hueDelta(hue, HSL_LABELS[key].centerHue) * (100 / 35);
      hslLumaSum[key] += luma;
      chromaticTotal++;
    }
  }

  const safeN = Math.max(1, n);
  const meanR = sumR / safeN;
  const meanG = sumG / safeN;
  const meanB = sumB / safeN;
  const avgLuma = sumLuma / safeN;
  const variance = Math.max(0, sumLumaSq / safeN - avgLuma * avgLuma);
  const lumaStd = Math.sqrt(variance);
  const avgSat = (sumSat / safeN) * 100;
  const vibranceSpread = (satHighCount / safeN) * 100;

  // Percentiles from histogram
  const findPct = (p: number) => {
    const target = p * safeN;
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += lumaHist[i];
      if (acc >= target) return i / 255;
    }
    return 1;
  };
  const p2 = findPct(0.02);
  const p50 = findPct(0.5);
  const p98 = findPct(0.98);

  // Warmth (R - B normalized) & Tint ((R+B)/2 - G normalized)
  const warmth = Math.round(clamp(((meanR - meanB) / Math.max(0.18, avgLuma)) * 125, -100, 100));
  const tintBias = Math.round(
    clamp((((meanR + meanB) * 0.5 - meanG) / Math.max(0.18, avgLuma)) * 165, -100, 100)
  );

  const zones = {
    shadows: buildZoneCast(sR, sG, sB, sL, sN, safeN),
    midtones: buildZoneCast(mR, mG, mB, mL, mN, safeN),
    highlights: buildZoneCast(hR, hG, hB, hL, hN, safeN),
  };

  const hslShare = {} as Record<HslColorKey, number>;
  const hslMeanSat = {} as Record<HslColorKey, number>;
  const hslHueBias = {} as Record<HslColorKey, number>;
  const hslMeanLuma = {} as Record<HslColorKey, number>;

  for (const key of HSL_KEYS) {
    const c = hslCount[key];
    hslShare[key] = chromaticTotal > 0 ? Math.round((c / chromaticTotal) * 100) : 0;
    hslMeanSat[key] = c > 0 ? Math.round(hslSatSum[key] / c) : 0;
    hslHueBias[key] = c > 0 ? Math.round(clamp(hslHueBiasSum[key] / c, -100, 100)) : 0;
    hslMeanLuma[key] = c > 0 ? hslLumaSum[key] / c : 0.5;
  }

  // Palette extraction
  const palette = extractDominantPalette(samples, 6);

  // Human-readable mood & lighting key labels
  let moodTag = { vi: 'Trung tính cân bằng', en: 'Neutral Balanced' };
  if (avgSat < 15) moodTag = { vi: 'Đơn sắc / Mộc', en: 'Muted / Minimal' };
  else if (warmth > 18 && avgSat >= 24) moodTag = { vi: 'Ấm áp rực nắng', en: 'Warm Golden' };
  else if (warmth > 14 && p2 > 0.06) moodTag = { vi: 'Phim cổ điển ấm', en: 'Warm Vintage Film' };
  else if (warmth < -14 && lumaStd > 0.21) moodTag = { vi: 'Lạnh điện ảnh', en: 'Cool Cinematic' };
  else if (warmth < -10) moodTag = { vi: 'Trong trẻo mát dịu', en: 'Crisp & Cool' };
  else if (avgSat > 42) moodTag = { vi: 'Rực rỡ sống động', en: 'Vibrant & Vivid' };

  let keyTag = { vi: 'Độ sáng cân bằng', en: 'Balanced Key' };
  if (avgLuma > 0.62) keyTag = { vi: 'High-Key (Sáng trong)', en: 'High-Key (Bright)' };
  else if (avgLuma < 0.34) keyTag = { vi: 'Low-Key (Trầm sâu)', en: 'Low-Key (Moody)' };
  else if (lumaStd > 0.27) keyTag = { vi: 'Tương phản cao', en: 'High Contrast' };
  else if (lumaStd < 0.17) keyTag = { vi: 'Dịu mắt mềm mại', en: 'Soft & Flat' };

  const suggestedParams = buildSuggestedParams(
    avgLuma,
    lumaStd,
    p2,
    p98,
    avgSat,
    vibranceSpread,
    warmth,
    tintBias,
    zones,
    hslShare,
    hslMeanSat,
    hslHueBias
  );

  return {
    sourceName,
    palette,
    avgLuma,
    lumaStd,
    p2,
    p50,
    p98,
    avgSat,
    vibranceSpread,
    warmth,
    tintBias,
    meanR,
    meanG,
    meanB,
    zones,
    hslShare,
    hslMeanSat,
    hslHueBias,
    hslMeanLuma,
    moodTag,
    keyTag,
    suggestedParams,
  };
}

/**
 * Computes relative edit parameters that shift `target` toward `ref` color distribution,
 * scaled by `strengthPercent` (0..100).
 */
export function computeMatchedColorParams(
  ref: ColorAnalysisResult,
  target: ColorAnalysisResult | null,
  strengthPercent: number,
  mode: 'relative' | 'absolute'
): EditParams {
  const t = clamp(strengthPercent / 100, 0, 1);
  const out = createDefaultParams();

  if (mode === 'absolute' || !target) {
    const s = ref.suggestedParams;
    out.temperature = Math.round(s.temperature * t);
    out.tint = Math.round(s.tint * t);
    out.exposure = Number((s.exposure * t).toFixed(2));
    out.contrast = Math.round(s.contrast * t);
    out.highlights = Math.round(s.highlights * t);
    out.shadows = Math.round(s.shadows * t);
    out.whites = Math.round(s.whites * t);
    out.blacks = Math.round(s.blacks * t);
    out.vibrance = Math.round(s.vibrance * t);
    out.saturation = Math.round(s.saturation * t);

    for (const key of HSL_KEYS) {
      out.hsl[key] = {
        hue: Math.round(s.hsl[key].hue * t),
        saturation: Math.round(s.hsl[key].saturation * t),
        luminance: Math.round(s.hsl[key].luminance * t),
      };
    }

    for (const zone of ['shadows', 'midtones', 'highlights', 'global'] as const) {
      out.grading[zone] = {
        hue: s.grading[zone].hue,
        saturation: Math.round(s.grading[zone].saturation * t),
        luminance: Math.round(s.grading[zone].luminance * t),
      };
    }
    out.grading.blending = s.grading.blending;
    out.grading.balance = Math.round(s.grading.balance * t);
    out.curves.rgb = s.curves.rgb.map((pt) => ({
      x: pt.x,
      y: Number((pt.x + (pt.y - pt.x) * t).toFixed(3)),
    }));
    return out;
  }

  // Relative transfer: shift target stats toward reference stats
  const dTemp = clamp((ref.warmth - target.warmth) * 0.85, -75, 75);
  const dTint = clamp((ref.tintBias - target.tintBias) * 0.72, -55, 55);
  const dExp = clamp((ref.avgLuma - target.avgLuma) * 2.15, -2.0, 2.0);
  const dContrast = clamp((ref.lumaStd - target.lumaStd) * 260, -55, 65);
  const dShadows = clamp((ref.p2 - target.p2) * 320, -45, 55);
  const dHighlights = clamp((ref.p98 - target.p98) * 210, -55, 45);
  const dBlacks = clamp((ref.p2 - target.p2) * 220, -35, 35);
  const dWhites = clamp((ref.p98 - target.p98) * 190, -35, 35);
  const dSat = clamp((ref.avgSat - target.avgSat) * 1.45, -65, 55);
  const dVib = clamp((ref.vibranceSpread - target.vibranceSpread) * 1.05, -45, 45);

  out.temperature = Math.round(dTemp * t);
  out.tint = Math.round(dTint * t);
  out.exposure = Number((dExp * t).toFixed(2));
  out.contrast = Math.round(dContrast * t);
  out.shadows = Math.round(dShadows * t);
  out.highlights = Math.round(dHighlights * t);
  out.blacks = Math.round(dBlacks * t);
  out.whites = Math.round(dWhites * t);
  out.saturation = Math.round(dSat * t);
  out.vibrance = Math.round(dVib * t);

  // Relative 3-way color grading cast shift
  const mapRelWheel = (refZ: ZoneCast, tgtZ: ZoneCast, maxSat: number) => {
    const [rr, rg, rb] = hslToRgb255(refZ.hue, refZ.sat / 100, 0.5);
    const [tr, tg, tb] = hslToRgb255(tgtZ.hue, tgtZ.sat / 100, 0.5);
    const dr = (rr - tr) / 255;
    const dg = (rg - tg) / 255;
    const db = (rb - tb) / 255;
    const [h, s] = rgbToHsl(clamp(0.5 + dr * 0.6, 0, 1), clamp(0.5 + dg * 0.6, 0, 1), clamp(0.5 + db * 0.6, 0, 1));
    const satVal = Math.round(clamp(s * 95 * t, 0, maxSat));
    return {
      hue: satVal > 2 ? Math.round(h) : 0,
      saturation: satVal > 2 ? satVal : 0,
      luminance: Math.round(clamp((refZ.meanLuma - tgtZ.meanLuma) * 35 * t, -25, 25)),
    };
  };

  out.grading = {
    shadows: mapRelWheel(ref.zones.shadows, target.zones.shadows, 48),
    midtones: mapRelWheel(ref.zones.midtones, target.zones.midtones, 30),
    highlights: mapRelWheel(ref.zones.highlights, target.zones.highlights, 42),
    global: { hue: 0, saturation: 0, luminance: 0 },
    blending: 55,
    balance: Math.round(clamp((ref.zones.highlights.pixelShare - ref.zones.shadows.pixelShare) * 0.5 * t, -40, 40)),
  };

  // Relative HSL adjustments
  for (const key of HSL_KEYS) {
    const refShare = ref.hslShare[key];
    const tgtShare = target.hslShare[key];
    if (refShare < 3 && tgtShare < 3) continue;
    const weight = clamp(Math.max(refShare, tgtShare) / 22, 0.25, 1);
    const satDelta = (ref.hslMeanSat[key] - target.hslMeanSat[key]) * 0.72 * weight;
    const hueShift = (ref.hslHueBias[key] - target.hslHueBias[key]) * 0.5 * weight;
    const lumShift = (ref.hslMeanLuma[key] - target.hslMeanLuma[key]) * 45 * weight;
    out.hsl[key] = {
      hue: Math.round(clamp(hueShift * t, -35, 35)),
      saturation: Math.round(clamp(satDelta * t, -50, 50)),
      luminance: Math.round(clamp(lumShift * t, -30, 30)),
    };
  }

  // Blend reference film curve scaled by strength
  const baseCurve = ref.suggestedParams.curves.rgb;
  out.curves.rgb = baseCurve.map((pt) => ({
    x: pt.x,
    y: Number((pt.x + (pt.y - pt.x) * t).toFixed(3)),
  }));

  return out;
}

/**
 * Formats color parameters & dominant palette as readable text ready to paste anywhere.
 */
export function formatColorFormulaText(
  analysis: ColorAnalysisResult,
  params: EditParams,
  groups: SyncGroups,
  lang: 'vi' | 'en'
): string {
  const lines: string[] = [];
  lines.push(
    lang === 'vi'
      ? `=== CÔNG THỨC MÀU TỪ ẢNH MẪU: ${analysis.sourceName} ===`
      : `=== COLOR RECIPE FROM REFERENCE: ${analysis.sourceName} ===`
  );
  lines.push(
    `${lang === 'vi' ? 'Phong cách' : 'Mood'}: ${analysis.moodTag[lang]} · ${analysis.keyTag[lang]}`
  );
  lines.push(
    `${lang === 'vi' ? 'Bảng màu chủ đạo' : 'Dominant Palette'}: ${analysis.palette
      .map((s) => `${s.hex} (${s.percent}%)`)
      .join(' | ')}`
  );
  lines.push('');

  const fmt = (n: number) => (n > 0 ? `+${n}` : `${n}`);

  if (groups.whiteBalance) {
    lines.push(
      lang === 'vi'
        ? `[Cân bằng trắng] Temp: ${fmt(params.temperature)} | Tint: ${fmt(params.tint)}`
        : `[White Balance] Temp: ${fmt(params.temperature)} | Tint: ${fmt(params.tint)}`
    );
  }
  if (groups.light) {
    lines.push(
      lang === 'vi'
        ? `[Ánh sáng] EV: ${fmt(params.exposure)} | Contrast: ${fmt(params.contrast)} | Highlights: ${fmt(params.highlights)} | Shadows: ${fmt(params.shadows)} | Whites: ${fmt(params.whites)} | Blacks: ${fmt(params.blacks)}`
        : `[Light] EV: ${fmt(params.exposure)} | Contrast: ${fmt(params.contrast)} | Highlights: ${fmt(params.highlights)} | Shadows: ${fmt(params.shadows)} | Whites: ${fmt(params.whites)} | Blacks: ${fmt(params.blacks)}`
    );
  }
  if (groups.color) {
    lines.push(
      lang === 'vi'
        ? `[Màu sắc] Vibrance: ${fmt(params.vibrance)} | Saturation: ${fmt(params.saturation)}`
        : `[Color] Vibrance: ${fmt(params.vibrance)} | Saturation: ${fmt(params.saturation)}`
    );
  }
  if (groups.grading) {
    const g = params.grading;
    lines.push(
      `[Color Grading] Shadows: H${g.shadows.hue}°/S${g.shadows.saturation} | Midtones: H${g.midtones.hue}°/S${g.midtones.saturation} | Highlights: H${g.highlights.hue}°/S${g.highlights.saturation}`
    );
  }
  if (groups.hsl) {
    const activeHsl = HSL_KEYS.filter(
      (k) => params.hsl[k].hue !== 0 || params.hsl[k].saturation !== 0 || params.hsl[k].luminance !== 0
    );
    if (activeHsl.length > 0) {
      lines.push(
        `[HSL] ` +
          activeHsl
            .map(
              (k) =>
                `${HSL_LABELS[k][lang]}(H${fmt(params.hsl[k].hue)}/S${fmt(params.hsl[k].saturation)}/L${fmt(params.hsl[k].luminance)})`
            )
            .join(', ')
      );
    }
  }
  return lines.join('\n');
}

export function formatColorFormulaJson(
  analysis: ColorAnalysisResult,
  params: EditParams,
  groups: SyncGroups
): string {
  const subset: Partial<EditParams> = {};
  if (groups.whiteBalance) {
    subset.temperature = params.temperature;
    subset.tint = params.tint;
  }
  if (groups.light) {
    subset.exposure = params.exposure;
    subset.contrast = params.contrast;
    subset.highlights = params.highlights;
    subset.shadows = params.shadows;
    subset.whites = params.whites;
    subset.blacks = params.blacks;
  }
  if (groups.color) {
    subset.vibrance = params.vibrance;
    subset.saturation = params.saturation;
  }
  if (groups.hsl) subset.hsl = params.hsl;
  if (groups.grading) subset.grading = params.grading;
  if (groups.curves) subset.curves = params.curves;

  return JSON.stringify(
    {
      source: analysis.sourceName,
      mood: analysis.moodTag.vi,
      palette: analysis.palette.map((s) => ({ hex: s.hex, percent: s.percent })),
      params: subset,
    },
    null,
    2
  );
}
