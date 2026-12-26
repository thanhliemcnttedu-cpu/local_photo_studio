import { EditParams, HistogramData } from '../types/editor';
import { createDefaultParams, isCurveDefault } from './defaults';
import { applyHslToPixel, compileHslTable, hslToRgb } from './hslProcessor';
import { buildCurveLUT } from './toneCurveEngine';

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

/**
 * Separable fast box blur operating on a single luminance Float32Array plane.
 */
function boxBlurLuma(src: Float32Array, width: number, height: number, radius: number): Float32Array {
  const r = Math.max(1, Math.min(20, Math.round(radius)));
  const tmp = new Float32Array(src.length);
  const dst = new Float32Array(src.length);
  const inv = 1 / (2 * r + 1);

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let sum = src[row] * (r + 1);
    for (let x = 1; x <= r; x++) {
      sum += src[row + Math.min(width - 1, x)];
    }
    for (let x = 0; x < width; x++) {
      tmp[row + x] = sum * inv;
      const addIdx = Math.min(width - 1, x + r + 1);
      const subIdx = Math.max(0, x - r);
      sum += src[row + addIdx] - src[row + subIdx];
    }
  }

  // Vertical pass
  for (let x = 0; x < width; x++) {
    let sum = tmp[x] * (r + 1);
    for (let y = 1; y <= r; y++) {
      sum += tmp[Math.min(height - 1, y) * width + x];
    }
    for (let y = 0; y < height; y++) {
      dst[y * width + x] = sum * inv;
      const addY = Math.min(height - 1, y + r + 1);
      const subY = Math.max(0, y - r);
      sum += tmp[addY * width + x] - tmp[subY * width + x];
    }
  }

  return dst;
}

function wheelToRgbOffset(hue: number, sat: number): [number, number, number] {
  if (sat <= 0.1) return [0, 0, 0];
  const [r, g, b] = hslToRgb(hue, Math.min(1, sat / 100), 0.5);
  // Zero-mean tint vector scaled by saturation
  const mean = (r + g + b) / 3;
  const strength = (sat / 100) * 0.42;
  return [(r - mean) * strength, (g - mean) * strength, (b - mean) * strength];
}

// Fast deterministic pseudo-random hash for organic film grain
function hash2D(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295 - 0.5;
}

export function processImageData(
  source: ImageData,
  params: EditParams,
  options?: { skipGrain?: boolean }
): ImageData {
  const { width, height, data } = source;
  const out = new Uint8ClampedArray(data.length);
  const pixelCount = width * height;

  // Precompute parameters
  const expMul = Math.pow(2, params.exposure);
  const temp = params.temperature / 100; // warm/cool
  const tint = params.tint / 100; // green/magenta
  const wbR = 1 + temp * 0.28 + tint * 0.11;
  const wbG = 1 - tint * 0.14;
  const wbB = 1 - temp * 0.28 + tint * 0.11;

  const contrast = params.contrast / 100;
  const contrastSlope = contrast >= 0 ? 1 + contrast * 0.95 : 1 + contrast * 0.6;
  const highlights = params.highlights / 100;
  const shadows = params.shadows / 100;
  const whites = params.whites / 100;
  const blacks = params.blacks / 100;
  const dehaze = params.dehaze / 100;
  const vibrance = params.vibrance / 100;
  const saturation = params.saturation / 100;

  const hasRgbCurve = !isCurveDefault(params.curves.rgb);
  const hasRedCurve = !isCurveDefault(params.curves.red);
  const hasGreenCurve = !isCurveDefault(params.curves.green);
  const hasBlueCurve = !isCurveDefault(params.curves.blue);
  const lutRgb = hasRgbCurve ? buildCurveLUT(params.curves.rgb) : null;
  const lutR = hasRedCurve ? buildCurveLUT(params.curves.red) : null;
  const lutG = hasGreenCurve ? buildCurveLUT(params.curves.green) : null;
  const lutB = hasBlueCurve ? buildCurveLUT(params.curves.blue) : null;

  const hslTable = compileHslTable(params.hsl);

  const gS = params.grading.shadows;
  const gM = params.grading.midtones;
  const gH = params.grading.highlights;
  const gG = params.grading.global;
  const hasGrading =
    gS.saturation > 0.1 ||
    gM.saturation > 0.1 ||
    gH.saturation > 0.1 ||
    gG.saturation > 0.1 ||
    Math.abs(gS.luminance) > 0.1 ||
    Math.abs(gM.luminance) > 0.1 ||
    Math.abs(gH.luminance) > 0.1 ||
    Math.abs(gG.luminance) > 0.1;

  const offS = wheelToRgbOffset(gS.hue, gS.saturation);
  const offM = wheelToRgbOffset(gM.hue, gM.saturation);
  const offH = wheelToRgbOffset(gH.hue, gH.saturation);
  const offG = wheelToRgbOffset(gG.hue, gG.saturation);
  const lumS = (gS.luminance / 100) * 0.22;
  const lumM = (gM.luminance / 100) * 0.22;
  const lumH = (gH.luminance / 100) * 0.22;
  const lumG = (gG.luminance / 100) * 0.22;
  const blendNorm = Math.max(0.15, params.grading.blending / 100);
  const balanceShift = (params.grading.balance / 100) * 0.28;

  const vignette = params.vignette / 100;
  const grain = options?.skipGrain ? 0 : params.grain / 100;
  const hasVignette = Math.abs(vignette) > 0.005;
  const hasGrain = grain > 0.005;
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const invDiag = 1 / Math.sqrt(halfW * halfW + halfH * halfH);
  const activeMasks = (params.masks || []).filter((m) => m.enabled);

  // Per-pixel color & tone pipeline
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i] / 255;
    let g = data[i + 1] / 255;
    let b = data[i + 2] / 255;
    const a = data[i + 3];

    // 1. White balance & Exposure
    r = r * wbR * expMul;
    g = g * wbG * expMul;
    b = b * wbB * expMul;

    // 2. Dehaze (atmospheric contrast + black point anchor)
    if (Math.abs(dehaze) > 0.005) {
      if (dehaze > 0) {
        const lift = dehaze * 0.16;
        const slope = 1 + dehaze * 0.28;
        r = (r - lift) * slope;
        g = (g - lift) * slope;
        b = (b - lift) * slope;
      } else {
        const haze = -dehaze * 0.28;
        r = r * (1 - haze) + haze * 0.92;
        g = g * (1 - haze) + haze * 0.94;
        b = b * (1 - haze) + haze * 0.98;
      }
    }

    r = clamp01(r);
    g = clamp01(g);
    b = clamp01(b);

    // 3. Tone regions: Highlights, Shadows, Whites, Blacks
    if (
      Math.abs(highlights) > 0.005 ||
      Math.abs(shadows) > 0.005 ||
      Math.abs(whites) > 0.005 ||
      Math.abs(blacks) > 0.005
    ) {
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      let delta = 0;

      if (shadows !== 0) {
        const w = Math.pow(1 - luma, 2.2) * (1 - Math.pow(1 - luma, 6) * 0.25);
        delta += shadows * 0.42 * w;
      }
      if (highlights !== 0) {
        const w = Math.pow(luma, 2.0);
        delta += highlights * 0.42 * w;
      }
      if (whites !== 0) {
        const w = Math.pow(luma, 3.8);
        delta += whites * 0.36 * w;
      }
      if (blacks !== 0) {
        const w = Math.pow(1 - luma, 3.8);
        delta += blacks * 0.36 * w;
      }

      if (delta !== 0) {
        // Apply tone delta preserving chromatic ratios
        const scale = luma > 0.001 ? Math.max(0, (luma + delta) / luma) : 1;
        if (delta > 0 && luma < 0.08) {
          r = r + delta * 0.7 + (r * scale - r) * 0.3;
          g = g + delta * 0.7 + (g * scale - g) * 0.3;
          b = b + delta * 0.7 + (b * scale - b) * 0.3;
        } else {
          r = r * scale * 0.8 + (r + delta) * 0.2;
          g = g * scale * 0.8 + (g + delta) * 0.2;
          b = b * scale * 0.8 + (b + delta) * 0.2;
        }
        r = clamp01(r);
        g = clamp01(g);
        b = clamp01(b);
      }
    }

    // 4. Contrast (gentle S-curve around midpoint)
    if (Math.abs(contrast) > 0.005) {
      r = clamp01((r - 0.5) * contrastSlope + 0.5);
      g = clamp01((g - 0.5) * contrastSlope + 0.5);
      b = clamp01((b - 0.5) * contrastSlope + 0.5);
    }

    // 5. Tone Curves (RGB then R/G/B)
    if (lutRgb) {
      r = lutRgb[Math.round(r * 255)] / 255;
      g = lutRgb[Math.round(g * 255)] / 255;
      b = lutRgb[Math.round(b * 255)] / 255;
    }
    if (lutR) r = lutR[Math.round(r * 255)] / 255;
    if (lutG) g = lutG[Math.round(g * 255)] / 255;
    if (lutB) b = lutB[Math.round(b * 255)] / 255;

    // 6. Color Grading (Shadows / Midtones / Highlights / Global)
    if (hasGrading) {
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const mid = clamp01(0.5 + balanceShift);
      const span = 0.25 + blendNorm * 0.45;
      const wShadow = clamp01((mid - l) / span);
      const wHighlight = clamp01((l - mid) / span);
      const wMid = clamp01(1 - wShadow * 0.85 - wHighlight * 0.85);

      const dr = offS[0] * wShadow + offM[0] * wMid + offH[0] * wHighlight + offG[0] + lumS * wShadow + lumM * wMid + lumH * wHighlight + lumG;
      const dg = offS[1] * wShadow + offM[1] * wMid + offH[1] * wHighlight + offG[1] + lumS * wShadow + lumM * wMid + lumH * wHighlight + lumG;
      const db = offS[2] * wShadow + offM[2] * wMid + offH[2] * wHighlight + offG[2] + lumS * wShadow + lumM * wMid + lumH * wHighlight + lumG;

      r = clamp01(r + dr);
      g = clamp01(g + dg);
      b = clamp01(b + db);
    }

    // 7. HSL Selective Mixer
    if (hslTable.active) {
      [r, g, b] = applyHslToPixel(r, g, b, hslTable);
    }

    // 8. Vibrance & Saturation
    if (Math.abs(vibrance) > 0.005 || Math.abs(saturation) > 0.005) {
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const satCurr = maxC - minC;

      let mult = 1 + saturation * 0.9;
      if (vibrance !== 0) {
        // Protect skin tones slightly and boost muted colors more
        const skinProtect = r > g && g > b && r - b > 0.08 ? 0.55 : 1.0;
        const vibWeight = (1 - Math.min(1, satCurr * 1.4)) * skinProtect;
        mult += vibrance * 0.85 * vibWeight;
      }
      if (dehaze > 0) {
        mult += dehaze * 0.14;
      }

      r = clamp01(luma + (r - luma) * mult);
      g = clamp01(luma + (g - luma) * mult);
      b = clamp01(luma + (b - luma) * mult);
    }

    // 9. Vignette & Film Grain
    if (hasVignette || hasGrain) {
      const pIdx = i >> 2;
      const px = pIdx % width;
      const py = (pIdx / width) | 0;

      if (hasVignette) {
        const dx = px - halfW;
        const dy = py - halfH;
        const dist = Math.sqrt(dx * dx + dy * dy) * invDiag;
        const falloff = Math.max(0, (dist - 0.34) / 0.66);
        const vigFactor = 1 + vignette * 0.88 * falloff * falloff;
        r = clamp01(r * vigFactor);
        g = clamp01(g * vigFactor);
        b = clamp01(b * vigFactor);
      }

      if (hasGrain) {
        const n = hash2D(px, py) * grain * 0.18;
        r = clamp01(r + n);
        g = clamp01(g + n);
        b = clamp01(b + n);
      }
    }

    // 10. Local Adjustment Masks (Radial & Linear Gradient)
    if (activeMasks.length > 0) {
      const pIdx = i >> 2;
      const nx = (pIdx % width) / Math.max(1, width - 1);
      const ny = ((pIdx / width) | 0) / Math.max(1, height - 1);

      for (let mIdx = 0; mIdx < activeMasks.length; mIdx++) {
        const m = activeMasks[mIdx];
        let w = 0;
        if (m.type === 'radial') {
          const rx = Math.max(0.02, m.rx);
          const ry = Math.max(0.02, m.ry);
          const d = Math.hypot((nx - m.x) / rx, (ny - m.y) / ry);
          const inner = Math.max(0, 1 - m.feather / 100);
          if (d <= inner) w = 1;
          else if (d < 1) {
            const t = (1 - d) / Math.max(0.001, 1 - inner);
            w = t * t * (3 - 2 * t);
          } else {
            w = 0;
          }
        } else {
          // Linear gradient from (x,y) = 100% strength to (x2,y2) = 0% strength
          const vx = m.x2 - m.x;
          const vy = m.y2 - m.y;
          const lenSq = Math.max(1e-5, vx * vx + vy * vy);
          const proj = ((nx - m.x) * vx + (ny - m.y) * vy) / lenSq;
          const featherHalf = Math.max(0.02, (m.feather / 100) * 0.5);
          const start = 0.5 - featherHalf;
          const end = 0.5 + featherHalf;
          if (proj <= start) w = 1;
          else if (proj >= end) w = 0;
          else {
            const t = 1 - (proj - start) / Math.max(0.001, end - start);
            w = t * t * (3 - 2 * t);
          }
        }

        if (m.invert) w = 1 - w;
        if (w <= 0.002) continue;

        const adj = m.adjustments;
        if (Math.abs(adj.exposure) > 0.005) {
          const mul = Math.pow(2, adj.exposure * w);
          r = clamp01(r * mul);
          g = clamp01(g * mul);
          b = clamp01(b * mul);
        }
        if (Math.abs(adj.temperature) > 0.5 || Math.abs(adj.tint) > 0.5) {
          const mt = (adj.temperature / 100) * w;
          const mti = (adj.tint / 100) * w;
          r = clamp01(r * (1 + mt * 0.25 + mti * 0.1));
          g = clamp01(g * (1 - mti * 0.12));
          b = clamp01(b * (1 - mt * 0.25 + mti * 0.1));
        }
        if (Math.abs(adj.shadows) > 0.5 || Math.abs(adj.highlights) > 0.5) {
          const ml = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          const d =
            ((adj.shadows / 100) * 0.36 * Math.pow(1 - ml, 2) +
              (adj.highlights / 100) * 0.36 * Math.pow(ml, 2)) *
            w;
          r = clamp01(r + d);
          g = clamp01(g + d);
          b = clamp01(b + d);
        }
        if (Math.abs(adj.contrast) > 0.5) {
          const slope = 1 + (adj.contrast / 100) * 0.75 * w;
          r = clamp01((r - 0.5) * slope + 0.5);
          g = clamp01((g - 0.5) * slope + 0.5);
          b = clamp01((b - 0.5) * slope + 0.5);
        }
        if (Math.abs(adj.saturation) > 0.5) {
          const ml = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          const satM = 1 + (adj.saturation / 100) * 0.9 * w;
          r = clamp01(ml + (r - ml) * satM);
          g = clamp01(ml + (g - ml) * satM);
          b = clamp01(ml + (b - ml) * satM);
        }
      }
    }

    out[i] = clamp255(r * 255);
    out[i + 1] = clamp255(g * 255);
    out[i + 2] = clamp255(b * 255);
    out[i + 3] = a;
  }

  // Spatial passes: Clarity, Texture, Noise Reduction, Sharpening
  const hasClarity = Math.abs(params.clarity) > 0.5;
  const hasTexture = Math.abs(params.texture) > 0.5;
  const hasNR = params.noiseReduction > 0.5;
  const hasSharpen = params.sharpening > 0.5;

  if (hasClarity || hasTexture || hasNR || hasSharpen) {
    const lumaPlane = new Float32Array(pixelCount);
    for (let p = 0; p < pixelCount; p++) {
      const idx = p * 4;
      lumaPlane[p] = 0.2126 * out[idx] + 0.7152 * out[idx + 1] + 0.0722 * out[idx + 2];
    }

    const blurFine = hasSharpen || hasTexture || hasNR ? boxBlurLuma(lumaPlane, width, height, 1.5) : null;
    const blurWide = hasClarity ? boxBlurLuma(lumaPlane, width, height, Math.max(4, Math.min(12, Math.round(Math.min(width, height) * 0.012)))) : null;

    const clarityAmt = (params.clarity / 100) * 0.65;
    const textureAmt = (params.texture / 100) * 0.55;
    const sharpAmt = (params.sharpening / 100) * 1.15;
    const nrAmt = params.noiseReduction / 100;

    for (let p = 0; p < pixelCount; p++) {
      const idx = p * 4;
      const lum = lumaPlane[p];
      let delta = 0;

      if (blurFine && hasNR) {
        const diff = lum - blurFine[p];
        // Edge-preserving threshold so real edges stay crisp
        const edgeThreshold = 14 + nrAmt * 22;
        if (Math.abs(diff) < edgeThreshold) {
          delta -= diff * nrAmt * 0.78;
        }
      }
      if (blurFine && hasTexture) {
        delta += (lum - blurFine[p]) * textureAmt;
      }
      if (blurFine && hasSharpen) {
        const diff = lum - blurFine[p];
        if (Math.abs(diff) > 2.2) {
          delta += diff * sharpAmt;
        }
      }
      if (blurWide && hasClarity) {
        // Midtone-weighted local contrast
        const normL = lum / 255;
        const midWeight = 1 - Math.abs(normL * 2 - 1) * 0.55;
        delta += (lum - blurWide[p]) * clarityAmt * midWeight;
      }

      if (delta !== 0) {
        out[idx] = clamp255(out[idx] + delta);
        out[idx + 1] = clamp255(out[idx + 1] + delta);
        out[idx + 2] = clamp255(out[idx + 2] + delta);
      }
    }
  }

  return new ImageData(out, width, height);
}

export function computeHistogram(imageData: ImageData): HistogramData {
  const r = new Uint32Array(256);
  const g = new Uint32Array(256);
  const b = new Uint32Array(256);
  const luma = new Uint32Array(256);
  const data = imageData.data;

  // Subsample large previews slightly for fast real-time histograms
  const stride = data.length > 4 * 500000 ? 16 : 4;
  for (let i = 0; i < data.length; i += stride) {
    const rv = data[i];
    const gv = data[i + 1];
    const bv = data[i + 2];
    const lv = Math.min(255, Math.round(0.2126 * rv + 0.7152 * gv + 0.0722 * bv));
    r[rv]++;
    g[gv]++;
    b[bv]++;
    luma[lv]++;
  }

  let max = 1;
  // Ignore extreme 0 and 255 spikes so histogram curve stays informative
  for (let i = 2; i < 254; i++) {
    if (luma[i] > max) max = luma[i];
    if (r[i] > max) max = r[i];
    if (g[i] > max) max = g[i];
    if (b[i] > max) max = b[i];
  }
  return { r, g, b, luma, max };
}

/**
 * Statistical Auto White Balance (Gray-World illuminant estimation).
 */
export function computeAutoWhiteBalance(imageData: ImageData): { temperature: number; tint: number } {
  const data = imageData.data;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;

  for (let i = 0; i < data.length; i += 16) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    // Sample mid-tones, avoiding clipped highlights and crushed shadows
    if (l > 24 && l < 232) {
      sumR += r;
      sumG += g;
      sumB += b;
      count++;
    }
  }
  if (count === 0) return { temperature: 0, tint: 0 };
  const avgR = sumR / count;
  const avgG = sumG / count;
  const avgB = sumB / count;
  const avg = (avgR + avgG + avgB) / 3;

  // Compute gentle correction towards neutral gray
  const tempCorr = ((avgB - avgR) / Math.max(25, avg)) * 75;
  const tintCorr = ((avgG - (avgR + avgB) * 0.5) / Math.max(25, avg)) * 70;

  return {
    temperature: Math.round(Math.max(-45, Math.min(45, tempCorr))),
    tint: Math.round(Math.max(-35, Math.min(35, tintCorr))),
  };
}

/**
 * Statistical Auto Light (Luminance percentile & dynamic range analysis).
 */
export function computeAutoLight(imageData: ImageData): Pick<EditParams, 'exposure' | 'contrast' | 'highlights' | 'shadows' | 'whites' | 'blacks'> {
  const hist = computeHistogram(imageData);
  let total = 0;
  for (let i = 0; i < 256; i++) total += hist.luma[i];
  if (total === 0) {
    return { exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0 };
  }

  let acc = 0;
  let p2 = 0;
  let p10 = 0;
  let p50 = 128;
  let p90 = 240;
  let p98 = 255;
  for (let i = 0; i < 256; i++) {
    acc += hist.luma[i];
    const ratio = acc / total;
    if (ratio >= 0.02 && p2 === 0) p2 = i;
    if (ratio >= 0.1 && p10 === 0) p10 = i;
    if (ratio >= 0.5 && p50 === 128) p50 = i;
    if (ratio >= 0.9 && p90 === 240) p90 = i;
    if (ratio >= 0.98 && p98 === 255) p98 = i;
  }

  const exposure = Math.max(-1.6, Math.min(1.8, (124 - p50) / 92));
  const shadows = p10 < 52 ? Math.min(55, Math.round((52 - p10) * 1.1)) : -Math.min(15, Math.round((p10 - 65) * 0.25));
  const highlights = p90 > 205 ? -Math.min(55, Math.round((p90 - 205) * 1.15)) : Math.min(22, Math.round((195 - p90) * 0.35));
  const blacks = p2 > 18 ? -Math.min(35, Math.round((p2 - 12) * 0.9)) : 0;
  const whites = p98 < 238 ? Math.min(38, Math.round((244 - p98) * 0.85)) : 0;
  const spread = p90 - p10;
  const contrast = spread < 150 ? Math.min(28, Math.round((165 - spread) * 0.35)) : 6;

  return {
    exposure: Math.round(exposure * 20) / 20,
    contrast,
    highlights,
    shadows,
    whites,
    blacks,
  };
}

/**
 * Auto Color combines Auto WB + intelligent Vibrance/Saturation + subtle Clarity.
 */
export function computeAutoColor(imageData: ImageData): Partial<EditParams> {
  const wb = computeAutoWhiteBalance(imageData);
  const data = imageData.data;
  let satSum = 0;
  let count = 0;
  for (let i = 0; i < data.length; i += 16) {
    const r = data[i] / 255;
    const g = data[i + 1] / 255;
    const b = data[i + 2] / 255;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    if (mx > 0.08 && mx < 0.96) {
      satSum += mx - mn;
      count++;
    }
  }
  const meanSat = count > 0 ? satSum / count : 0.25;
  const vibrance = Math.round(Math.max(-10, Math.min(36, (0.31 - meanSat) * 135)));
  const saturation = Math.round(Math.max(-6, Math.min(14, (0.28 - meanSat) * 40)));

  return {
    temperature: wb.temperature,
    tint: wb.tint,
    vibrance,
    saturation,
    clarity: 10,
  };
}

export type ExposureRescueDiagnosis = 'overexposed' | 'underexposed' | 'balanced';

export interface ExposureRescueResult {
  diagnosis: ExposureRescueDiagnosis;
  avgLuma: number; // 0..1
  highlightClipPct: number; // % pixels > 240
  shadowCrushPct: number; // % pixels < 28
  patch: Partial<EditParams>;
  summaryVi: string;
  summaryEn: string;
}

/**
 * Intelligent Exposure Rescue for severely overexposed (blown highlights) or
 * underexposed (too dark) camera photos. Computes per-photo histogram recovery.
 */
export function computeExposureRescue(imageData: ImageData): ExposureRescueResult {
  const hist = computeHistogram(imageData);
  let total = 0;
  let lumaSum = 0;
  let clippedHigh = 0;
  let crushedLow = 0;

  for (let i = 0; i < 256; i++) {
    const c = hist.luma[i];
    total += c;
    lumaSum += c * i;
    if (i >= 240) clippedHigh += c;
    if (i <= 28) crushedLow += c;
  }

  if (total === 0) {
    return {
      diagnosis: 'balanced',
      avgLuma: 0.5,
      highlightClipPct: 0,
      shadowCrushPct: 0,
      patch: {},
      summaryVi: 'Không đủ dữ liệu điểm ảnh để phân tích.',
      summaryEn: 'Not enough pixel data.',
    };
  }

  const avgLuma = lumaSum / total / 255;
  const highlightClipPct = (clippedHigh / total) * 100;
  const shadowCrushPct = (crushedLow / total) * 100;

  let acc = 0;
  let p2 = 0;
  let p50 = 128;
  let p95 = 245;
  for (let i = 0; i < 256; i++) {
    acc += hist.luma[i];
    const r = acc / total;
    if (r >= 0.02 && p2 === 0) p2 = i;
    if (r >= 0.5 && p50 === 128) p50 = i;
    if (r >= 0.95 && p95 === 245) p95 = i;
  }

  // Case 1: Overexposed / Blown highlights
  if (avgLuma > 0.62 || highlightClipPct > 10 || (p95 >= 248 && p50 > 152)) {
    const severity = Math.max(
      0,
      Math.min(1, (avgLuma - 0.54) * 2.4 + (highlightClipPct / 100) * 1.4)
    );
    const exposure = Number((-0.45 - severity * 1.35).toFixed(2));
    const highlights = Math.round(-50 - severity * 45);
    const whites = Math.round(-22 - severity * 42);
    const shadows = Math.round(10 + severity * 18);
    const contrast = Math.round(6 + severity * 10);
    const dehaze = Math.round(6 + severity * 14);
    const vibrance = Math.round(8 + severity * 12);

    return {
      diagnosis: 'overexposed',
      avgLuma,
      highlightClipPct,
      shadowCrushPct,
      patch: {
        exposure,
        highlights,
        whites,
        shadows,
        contrast,
        dehaze,
        vibrance,
      },
      summaryVi: `Phát hiện cháy sáng (${highlightClipPct.toFixed(0)}% điểm trắng gắt) → Đã hạ ${exposure} EV, cứu Highlights ${highlights}.`,
      summaryEn: `Overexposed (${highlightClipPct.toFixed(0)}% clipped) → Lowered ${exposure} EV, recovered Highlights ${highlights}.`,
    };
  }

  // Case 2: Underexposed / Too dark
  if (avgLuma < 0.36 || shadowCrushPct > 28 || p50 < 88) {
    const severity = Math.max(
      0,
      Math.min(1, (0.42 - avgLuma) * 2.6 + (shadowCrushPct / 100) * 0.9)
    );
    const exposure = Number((0.45 + severity * 1.65).toFixed(2));
    const shadows = Math.round(38 + severity * 48);
    const blacks = Math.round(10 + severity * 24);
    const highlights = Math.round(-12 - severity * 26);
    const contrast = Math.round(4 + severity * 8);
    const vibrance = Math.round(6 + severity * 10);
    const noiseReduction = Math.round(10 + severity * 18);

    return {
      diagnosis: 'underexposed',
      avgLuma,
      highlightClipPct,
      shadowCrushPct,
      patch: {
        exposure,
        shadows,
        blacks,
        highlights,
        contrast,
        vibrance,
        noiseReduction,
      },
      summaryVi: `Phát hiện ảnh tối (${shadowCrushPct.toFixed(0)}% vùng tối sâu) → Đã nâng +${exposure} EV, kéo Shadows +${shadows}.`,
      summaryEn: `Underexposed (${shadowCrushPct.toFixed(0)}% dark) → Boosted +${exposure} EV, lifted Shadows +${shadows}.`,
    };
  }

  // Case 3: Already balanced — subtle polish
  const auto = computeAutoLight(imageData);
  return {
    diagnosis: 'balanced',
    avgLuma,
    highlightClipPct,
    shadowCrushPct,
    patch: auto,
    summaryVi: `Ánh sáng khá ổn định → Đã tinh chỉnh nhẹ (EV ${auto.exposure >= 0 ? '+' : ''}${auto.exposure}).`,
    summaryEn: `Balanced lighting → Applied fine-tune (EV ${auto.exposure >= 0 ? '+' : ''}${auto.exposure}).`,
  };
}

/**
 * Renders an HTMLImageElement with Crop, Straighten, Rotate, Flip and pixel pipeline onto a canvas.
 */
export function renderEditedCanvas(
  img: HTMLImageElement,
  params: EditParams,
  maxEdge?: number,
  options?: { applyCrop?: boolean; skipGrain?: boolean }
): HTMLCanvasElement {
  const applyCrop = options?.applyCrop !== false;
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;

  // Step 1: Rotate & Flip & Straighten
  const rot = applyCrop ? params.crop.rotate : 0;
  const flipH = applyCrop ? params.crop.flipH : false;
  const flipV = applyCrop ? params.crop.flipV : false;
  const straightenRad = applyCrop ? (params.crop.straighten * Math.PI) / 180 : 0;

  const swapDims = rot === 90 || rot === 270;
  const orientedW = swapDims ? natH : natW;
  const orientedH = swapDims ? natW : natH;

  // Compute scale factor to fit maxEdge cleanly
  const scale = maxEdge && Math.max(orientedW, orientedH) > maxEdge ? maxEdge / Math.max(orientedW, orientedH) : 1;
  const fullW = Math.max(1, Math.round(orientedW * scale));
  const fullH = Math.max(1, Math.round(orientedH * scale));

  // Crop region
  const cx = applyCrop ? params.crop.x : 0;
  const cy = applyCrop ? params.crop.y : 0;
  const cw = applyCrop ? Math.max(0.05, Math.min(1 - cx, params.crop.width)) : 1;
  const ch = applyCrop ? Math.max(0.05, Math.min(1 - cy, params.crop.height)) : 1;

  const outW = Math.max(1, Math.round(fullW * cw));
  const outH = Math.max(1, Math.round(fullH * ch));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = outW;
  workCanvas.height = outH;
  const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return workCanvas;

  // Draw oriented image cropped to destination
  ctx.save();
  ctx.translate(-cx * fullW, -cy * fullH);
  ctx.translate(fullW / 2, fullH / 2);

  if (Math.abs(straightenRad) > 0.0005) {
    // Zoom slightly to avoid empty black corners when straightening
    const absCos = Math.abs(Math.cos(straightenRad));
    const absSin = Math.abs(Math.sin(straightenRad));
    const zScale = Math.max(
      (fullW * absCos + fullH * absSin) / fullW,
      (fullW * absSin + fullH * absCos) / fullH
    );
    ctx.rotate(straightenRad);
    ctx.scale(zScale, zScale);
  }

  ctx.rotate((rot * Math.PI) / 180);
  ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);

  const drawW = swapDims ? fullH : fullW;
  const drawH = swapDims ? fullW : fullH;
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  // Step 2: Run full color/light/HSL/grading/curve/detail engine
  const srcData = ctx.getImageData(0, 0, outW, outH);
  const processed = processImageData(srcData, params, { skipGrain: options?.skipGrain });
  ctx.putImageData(processed, 0, 0);

  return workCanvas;
}

export function createQuickPreviewParams(): EditParams {
  return createDefaultParams();
}
