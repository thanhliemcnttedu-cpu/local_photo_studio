import {
  EditParams,
  HslColorKey,
  PresetItem,
  SyncGroups,
  ToneCurvePoint,
} from '../types/editor';
import {
  createDefaultParams,
  createLinearCurve,
  uid,
} from './defaults';

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Extracts an attribute value from Adobe XMP XML text (handles both rdf:Description attributes and child tags).
 */
function readXmpNumber(xml: string, key: string): number | undefined {
  // Match crs:Key="123" or crs:Key="-12.5"
  const attrRe = new RegExp(`(?:crs:|tiff:|exif:|xmp:)?${key}\\s*=\\s*"([^"]+)"`, 'i');
  const attrMatch = xml.match(attrRe);
  if (attrMatch) {
    const val = Number(attrMatch[1].replace(/^\+/, '').trim());
    if (!Number.isNaN(val) && Number.isFinite(val)) return val;
  }
  // Match <crs:Key>123</crs:Key>
  const tagRe = new RegExp(`<(?:crs:|tiff:|exif:|xmp:)?${key}[^>]*>([^<]+)</`, 'i');
  const tagMatch = xml.match(tagRe);
  if (tagMatch) {
    const val = Number(tagMatch[1].replace(/^\+/, '').trim());
    if (!Number.isNaN(val) && Number.isFinite(val)) return val;
  }
  return undefined;
}

function readXmpString(xml: string, key: string): string | undefined {
  const attrRe = new RegExp(`(?:crs:|dc:|xmp:)?${key}\\s*=\\s*"([^"]+)"`, 'i');
  const attrMatch = xml.match(attrRe);
  if (attrMatch) return attrMatch[1].trim();
  const tagRe = new RegExp(`<(?:crs:|dc:|xmp:)?${key}[^>]*>([^<]+)</`, 'i');
  const tagMatch = xml.match(tagRe);
  if (tagMatch) return tagMatch[1].trim();
  return undefined;
}

function readXmpCurve(xml: string, tagName: string): ToneCurvePoint[] | null {
  const blockRe = new RegExp(`<crs:${tagName}\\b[^>]*>([\\s\\S]*?)</crs:${tagName}>`, 'i');
  const blockMatch = xml.match(blockRe);
  if (!blockMatch) return null;

  const liRe = /<rdf:li>\s*([0-9.+-]+)\s*,\s*([0-9.+-]+)\s*<\/rdf:li>/gi;
  const pts: ToneCurvePoint[] = [];
  let m: RegExpExecArray | null;
  while ((m = liRe.exec(blockMatch[1])) !== null) {
    const xRaw = Number(m[1]);
    const yRaw = Number(m[2]);
    if (Number.isFinite(xRaw) && Number.isFinite(yRaw)) {
      pts.push({
        x: clamp(xRaw / 255, 0, 1),
        y: clamp(yRaw / 255, 0, 1),
      });
    }
  }
  if (pts.length < 2) return null;
  pts.sort((a, b) => a.x - b.x);
  return pts;
}

export interface ParsedXmpInfo {
  preset: PresetItem;
  rawTemperatureKelvin?: number;
  rawTint?: number;
  fieldCount: number;
  hasCurve: boolean;
  hasHsl: boolean;
  hasGrading: boolean;
  summary: string[];
}

const HSL_XMP_MAP: { key: HslColorKey; xmp: string }[] = [
  { key: 'red', xmp: 'Red' },
  { key: 'orange', xmp: 'Orange' },
  { key: 'yellow', xmp: 'Yellow' },
  { key: 'green', xmp: 'Green' },
  { key: 'aqua', xmp: 'Aqua' },
  { key: 'blue', xmp: 'Blue' },
  { key: 'purple', xmp: 'Purple' },
  { key: 'magenta', xmp: 'Magenta' },
];

/**
 * Parses an Adobe Lightroom / Camera Raw .XMP sidecar or preset file into a Local Photo Studio Pro PresetItem.
 * Runs 100% offline using pure regex/XML parsing.
 */
export function parseXmpToPreset(
  xmlText: string,
  fileName: string,
  customName?: string
): ParsedXmpInfo {
  const params: EditParams = createDefaultParams();
  let fieldCount = 0;
  const summary: string[] = [];

  // 1. White balance (supports both Incremental JPEG XMP & Kelvin RAW XMP)
  const incTemp = readXmpNumber(xmlText, 'IncrementalTemperature');
  const rawTemp = readXmpNumber(xmlText, 'Temperature');
  const asShotTemp = readXmpNumber(xmlText, 'AsShotTemperature') ?? readXmpNumber(xmlText, 'AsShotWhiteXY');
  let rawTemperatureKelvin: number | undefined;

  if (incTemp !== undefined) {
    params.temperature = Math.round(clamp(incTemp, -100, 100));
    fieldCount++;
  } else if (rawTemp !== undefined) {
    if (Math.abs(rawTemp) <= 150) {
      params.temperature = Math.round(clamp(rawTemp, -100, 100));
    } else {
      rawTemperatureKelvin = rawTemp;
      // Convert Kelvin relative to daylight 5500K (or AsShotTemperature if present)
      const baseline = asShotTemp && asShotTemp > 150 ? asShotTemp : 5500;
      params.temperature = Math.round(clamp((rawTemp - baseline) / 45, -100, 100));
    }
    fieldCount++;
  }
  if (params.temperature !== 0) {
    summary.push(`Temp ${params.temperature > 0 ? '+' : ''}${params.temperature}`);
  }

  const incTint = readXmpNumber(xmlText, 'IncrementalTint');
  const rawTint = readXmpNumber(xmlText, 'Tint');
  if (incTint !== undefined) {
    params.tint = Math.round(clamp(incTint, -100, 100));
    fieldCount++;
  } else if (rawTint !== undefined) {
    params.tint = Math.round(clamp(rawTint, -100, 100));
    fieldCount++;
  }

  // 2. Light / Tone
  const exposure = readXmpNumber(xmlText, 'Exposure2012') ?? readXmpNumber(xmlText, 'Exposure');
  if (exposure !== undefined) {
    params.exposure = Number(clamp(exposure, -5, 5).toFixed(2));
    fieldCount++;
    if (Math.abs(params.exposure) > 0.01) {
      summary.push(`EV ${params.exposure > 0 ? '+' : ''}${params.exposure}`);
    }
  }

  const contrast = readXmpNumber(xmlText, 'Contrast2012') ?? readXmpNumber(xmlText, 'Contrast');
  if (contrast !== undefined) {
    params.contrast = Math.round(clamp(contrast, -100, 100));
    fieldCount++;
    if (params.contrast !== 0) summary.push(`Ctr ${params.contrast > 0 ? '+' : ''}${params.contrast}`);
  }

  const highlights = readXmpNumber(xmlText, 'Highlights2012');
  if (highlights !== undefined) {
    params.highlights = Math.round(clamp(highlights, -100, 100));
    fieldCount++;
  }
  const shadows = readXmpNumber(xmlText, 'Shadows2012');
  if (shadows !== undefined) {
    params.shadows = Math.round(clamp(shadows, -100, 100));
    fieldCount++;
  }
  const whites = readXmpNumber(xmlText, 'Whites2012');
  if (whites !== undefined) {
    params.whites = Math.round(clamp(whites, -100, 100));
    fieldCount++;
  }
  const blacks = readXmpNumber(xmlText, 'Blacks2012');
  if (blacks !== undefined) {
    params.blacks = Math.round(clamp(blacks, -100, 100));
    fieldCount++;
  }

  // 3. Color Presence & Effects
  const vibrance = readXmpNumber(xmlText, 'Vibrance');
  if (vibrance !== undefined) {
    params.vibrance = Math.round(clamp(vibrance, -100, 100));
    fieldCount++;
  }
  const saturation = readXmpNumber(xmlText, 'Saturation');
  if (saturation !== undefined) {
    params.saturation = Math.round(clamp(saturation, -100, 100));
    fieldCount++;
  }
  const texture = readXmpNumber(xmlText, 'Texture');
  if (texture !== undefined) {
    params.texture = Math.round(clamp(texture, -100, 100));
    fieldCount++;
  }
  const clarity = readXmpNumber(xmlText, 'Clarity2012') ?? readXmpNumber(xmlText, 'Clarity');
  if (clarity !== undefined) {
    params.clarity = Math.round(clamp(clarity, -100, 100));
    fieldCount++;
  }
  const dehaze = readXmpNumber(xmlText, 'Dehaze');
  if (dehaze !== undefined) {
    params.dehaze = Math.round(clamp(dehaze, -100, 100));
    fieldCount++;
  }
  const sharpness = readXmpNumber(xmlText, 'Sharpness');
  if (sharpness !== undefined) {
    params.sharpening = Math.round(clamp(sharpness / 1.5, 0, 100));
    fieldCount++;
  }
  const nr = readXmpNumber(xmlText, 'LuminanceSmoothing');
  if (nr !== undefined) {
    params.noiseReduction = Math.round(clamp(nr, 0, 100));
    fieldCount++;
  }
  const vignette = readXmpNumber(xmlText, 'PostCropVignetteAmount');
  if (vignette !== undefined) {
    params.vignette = Math.round(clamp(vignette, -100, 100));
    fieldCount++;
  }
  const grain = readXmpNumber(xmlText, 'GrainAmount');
  if (grain !== undefined) {
    params.grain = Math.round(clamp(grain, 0, 100));
    fieldCount++;
  }

  // 4. HSL 8-band Mixer
  let hasHsl = false;
  for (const { key, xmp } of HSL_XMP_MAP) {
    const h = readXmpNumber(xmlText, `HueAdjustment${xmp}`);
    const s = readXmpNumber(xmlText, `SaturationAdjustment${xmp}`);
    const l = readXmpNumber(xmlText, `LuminanceAdjustment${xmp}`);
    if (h !== undefined || s !== undefined || l !== undefined) {
      params.hsl[key] = {
        hue: Math.round(clamp(h ?? 0, -100, 100)),
        saturation: Math.round(clamp(s ?? 0, -100, 100)),
        luminance: Math.round(clamp(l ?? 0, -100, 100)),
      };
      if (Math.abs(h ?? 0) > 0 || Math.abs(s ?? 0) > 0 || Math.abs(l ?? 0) > 0) {
        hasHsl = true;
        fieldCount++;
      }
    }
  }
  if (hasHsl) summary.push('HSL');

  // 5. Color Grading (PV2020) & Legacy Split Toning fallback
  let hasGrading = false;
  const gShadowH = readXmpNumber(xmlText, 'ColorGradeShadowHue') ?? readXmpNumber(xmlText, 'SplitToningShadowHue');
  const gShadowS = readXmpNumber(xmlText, 'ColorGradeShadowSat') ?? readXmpNumber(xmlText, 'SplitToningShadowSaturation');
  const gShadowL = readXmpNumber(xmlText, 'ColorGradeShadowLum');
  if (gShadowH !== undefined || gShadowS !== undefined || gShadowL !== undefined) {
    params.grading.shadows = {
      hue: Math.round(clamp(gShadowH ?? 0, 0, 360)),
      saturation: Math.round(clamp(gShadowS ?? 0, 0, 100)),
      luminance: Math.round(clamp(gShadowL ?? 0, -100, 100)),
    };
    if ((gShadowS ?? 0) > 0 || Math.abs(gShadowL ?? 0) > 0) hasGrading = true;
  }

  const gMidH = readXmpNumber(xmlText, 'ColorGradeMidtoneHue');
  const gMidS = readXmpNumber(xmlText, 'ColorGradeMidtoneSat');
  const gMidL = readXmpNumber(xmlText, 'ColorGradeMidtoneLum');
  if (gMidH !== undefined || gMidS !== undefined || gMidL !== undefined) {
    params.grading.midtones = {
      hue: Math.round(clamp(gMidH ?? 0, 0, 360)),
      saturation: Math.round(clamp(gMidS ?? 0, 0, 100)),
      luminance: Math.round(clamp(gMidL ?? 0, -100, 100)),
    };
    if ((gMidS ?? 0) > 0 || Math.abs(gMidL ?? 0) > 0) hasGrading = true;
  }

  const gHighH = readXmpNumber(xmlText, 'ColorGradeHighlightHue') ?? readXmpNumber(xmlText, 'SplitToningHighlightHue');
  const gHighS = readXmpNumber(xmlText, 'ColorGradeHighlightSat') ?? readXmpNumber(xmlText, 'SplitToningHighlightSaturation');
  const gHighL = readXmpNumber(xmlText, 'ColorGradeHighlightLum');
  if (gHighH !== undefined || gHighS !== undefined || gHighL !== undefined) {
    params.grading.highlights = {
      hue: Math.round(clamp(gHighH ?? 0, 0, 360)),
      saturation: Math.round(clamp(gHighS ?? 0, 0, 100)),
      luminance: Math.round(clamp(gHighL ?? 0, -100, 100)),
    };
    if ((gHighS ?? 0) > 0 || Math.abs(gHighL ?? 0) > 0) hasGrading = true;
  }

  const gGlobalH = readXmpNumber(xmlText, 'ColorGradeGlobalHue');
  const gGlobalS = readXmpNumber(xmlText, 'ColorGradeGlobalSat');
  const gGlobalL = readXmpNumber(xmlText, 'ColorGradeGlobalLum');
  if (gGlobalH !== undefined || gGlobalS !== undefined || gGlobalL !== undefined) {
    params.grading.global = {
      hue: Math.round(clamp(gGlobalH ?? 0, 0, 360)),
      saturation: Math.round(clamp(gGlobalS ?? 0, 0, 100)),
      luminance: Math.round(clamp(gGlobalL ?? 0, -100, 100)),
    };
    if ((gGlobalS ?? 0) > 0 || Math.abs(gGlobalL ?? 0) > 0) hasGrading = true;
  }

  const blending = readXmpNumber(xmlText, 'ColorGradeBlending');
  if (blending !== undefined) params.grading.blending = Math.round(clamp(blending, 0, 100));
  const balance = readXmpNumber(xmlText, 'ColorGradeBalance') ?? readXmpNumber(xmlText, 'SplitToningBalance');
  if (balance !== undefined) params.grading.balance = Math.round(clamp(balance, -100, 100));
  if (hasGrading) {
    fieldCount++;
    summary.push('Grading');
  }

  // 6. Tone Curves (PV2012)
  let hasCurve = false;
  const rgbCurve = readXmpCurve(xmlText, 'ToneCurvePV2012');
  const rCurve = readXmpCurve(xmlText, 'ToneCurvePV2012Red');
  const gCurve = readXmpCurve(xmlText, 'ToneCurvePV2012Green');
  const bCurve = readXmpCurve(xmlText, 'ToneCurvePV2012Blue');
  if (rgbCurve) { params.curves.rgb = rgbCurve; hasCurve = true; }
  if (rCurve) { params.curves.red = rCurve; hasCurve = true; }
  if (gCurve) { params.curves.green = gCurve; hasCurve = true; }
  if (bCurve) { params.curves.blue = bCurve; hasCurve = true; }
  if (hasCurve) {
    fieldCount++;
    summary.push('Curve');
  }

  // Bỏ qua tên profile ống kính như "Adobe (Canon EF 85mm f/1.8 USM)" thường nằm ở đầu file XMP sidecar
  const embeddedNameRaw = readXmpString(xmlText, 'Name') || readXmpString(xmlText, 'title');
  const embeddedName =
    embeddedNameRaw && !/^(adobe\s*\(|camera\s+default|color|standard)/i.test(embeddedNameRaw)
      ? embeddedNameRaw
      : undefined;
  const baseFileName = fileName.replace(/\.xmp$/i, '');
  const finalName = customName || (embeddedName && embeddedName.length < 48 ? embeddedName : baseFileName);

  const includedGroups: SyncGroups = {
    whiteBalance: incTemp !== undefined || rawTemp !== undefined || incTint !== undefined || rawTint !== undefined,
    light: exposure !== undefined || contrast !== undefined || highlights !== undefined || shadows !== undefined || whites !== undefined || blacks !== undefined,
    color: vibrance !== undefined || saturation !== undefined,
    hsl: hasHsl,
    grading: hasGrading,
    curves: hasCurve,
    detail: texture !== undefined || clarity !== undefined || dehaze !== undefined || sharpness !== undefined || nr !== undefined || vignette !== undefined || grain !== undefined,
    crop: false,
    masks: false,
  };

  // Ensure at least standard color groups are enabled if empty sidecar
  if (fieldCount === 0) {
    includedGroups.whiteBalance = true;
    includedGroups.light = true;
    includedGroups.color = true;
  }

  const preset: PresetItem = {
    id: uid('xmp'),
    version: '1.0',
    name: finalName,
    description: `Nhập từ ${fileName}${rawTemperatureKelvin ? ` (${rawTemperatureKelvin}K)` : ''}`,
    group: 'Custom',
    author: 'Adobe XMP Import',
    favorite: false,
    createdAt: Date.now(),
    includedGroups,
    params,
  };

  return {
    preset,
    rawTemperatureKelvin,
    rawTint,
    fieldCount,
    hasCurve,
    hasHsl,
    hasGrading,
    summary,
  };
}

/**
 * Exports a PresetItem as a Lightroom / Camera Raw compatible .XMP XML preset string.
 */
export function exportPresetToXmp(preset: PresetItem): string {
  const p = { ...createDefaultParams(), ...preset.params };
  const curveLines = (pts: ToneCurvePoint[] | undefined) => {
    const safe = pts && pts.length >= 2 ? pts : createLinearCurve();
    return safe
      .map((pt) => `      <rdf:li>${Math.round(pt.x * 255)}, ${Math.round(pt.y * 255)}</rdf:li>`)
      .join('\n');
  };

  const escapeXml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const hslAttrs = HSL_XMP_MAP.map(({ key, xmp }) => {
    const ch = p.hsl?.[key] ?? { hue: 0, saturation: 0, luminance: 0 };
    return `    crs:HueAdjustment${xmp}="${Math.round(ch.hue)}"\n    crs:SaturationAdjustment${xmp}="${Math.round(ch.saturation)}"\n    crs:LuminanceAdjustment${xmp}="${Math.round(ch.luminance)}"`;
  }).join('\n');

  const g = p.grading;

  return `<?xml version="1.0" encoding="UTF-8"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Local Photo Studio Pro 1.0">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about=""
      xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"
      crs:PresetType="Normal"
      crs:Version="16.0"
      crs:ProcessVersion="15.4"
      crs:HasSettings="True"
      crs:Name="${escapeXml(preset.name)}"
      crs:IncrementalTemperature="${Math.round(p.temperature)}"
      crs:IncrementalTint="${Math.round(p.tint)}"
      crs:Exposure2012="${p.exposure >= 0 ? '+' : ''}${p.exposure.toFixed(2)}"
      crs:Contrast2012="${Math.round(p.contrast)}"
      crs:Highlights2012="${Math.round(p.highlights)}"
      crs:Shadows2012="${Math.round(p.shadows)}"
      crs:Whites2012="${Math.round(p.whites)}"
      crs:Blacks2012="${Math.round(p.blacks)}"
      crs:Texture="${Math.round(p.texture)}"
      crs:Clarity2012="${Math.round(p.clarity)}"
      crs:Dehaze="${Math.round(p.dehaze)}"
      crs:Vibrance="${Math.round(p.vibrance)}"
      crs:Saturation="${Math.round(p.saturation)}"
      crs:Sharpness="${Math.round(p.sharpening * 1.5)}"
      crs:LuminanceSmoothing="${Math.round(p.noiseReduction)}"
      crs:PostCropVignetteAmount="${Math.round(p.vignette)}"
      crs:GrainAmount="${Math.round(p.grain)}"
      crs:ColorGradeShadowHue="${Math.round(g.shadows.hue)}"
      crs:ColorGradeShadowSat="${Math.round(g.shadows.saturation)}"
      crs:ColorGradeShadowLum="${Math.round(g.shadows.luminance)}"
      crs:ColorGradeMidtoneHue="${Math.round(g.midtones.hue)}"
      crs:ColorGradeMidtoneSat="${Math.round(g.midtones.saturation)}"
      crs:ColorGradeMidtoneLum="${Math.round(g.midtones.luminance)}"
      crs:ColorGradeHighlightHue="${Math.round(g.highlights.hue)}"
      crs:ColorGradeHighlightSat="${Math.round(g.highlights.saturation)}"
      crs:ColorGradeHighlightLum="${Math.round(g.highlights.luminance)}"
      crs:ColorGradeGlobalHue="${Math.round(g.global.hue)}"
      crs:ColorGradeGlobalSat="${Math.round(g.global.saturation)}"
      crs:ColorGradeGlobalLum="${Math.round(g.global.luminance)}"
      crs:ColorGradeBlending="${Math.round(g.blending)}"
      crs:ColorGradeBalance="${Math.round(g.balance)}"
${hslAttrs}>
      <crs:ToneCurvePV2012>
        <rdf:Seq>
${curveLines(p.curves?.rgb)}
        </rdf:Seq>
      </crs:ToneCurvePV2012>
      <crs:ToneCurvePV2012Red>
        <rdf:Seq>
${curveLines(p.curves?.red)}
        </rdf:Seq>
      </crs:ToneCurvePV2012Red>
      <crs:ToneCurvePV2012Green>
        <rdf:Seq>
${curveLines(p.curves?.green)}
        </rdf:Seq>
      </crs:ToneCurvePV2012Green>
      <crs:ToneCurvePV2012Blue>
        <rdf:Seq>
${curveLines(p.curves?.blue)}
        </rdf:Seq>
      </crs:ToneCurvePV2012Blue>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>
`;
}
