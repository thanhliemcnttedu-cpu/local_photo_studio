import {
  CropSettings,
  EditParams,
  HslColorKey,
  MaskItem,
  MaskType,
  PresetGroup,
  SyncGroups,
  ToneCurvePoint,
} from '../types/editor';

export const HSL_KEYS: HslColorKey[] = [
  'red',
  'orange',
  'yellow',
  'green',
  'aqua',
  'blue',
  'purple',
  'magenta',
];

export const HSL_LABELS: Record<HslColorKey, { vi: string; en: string; swatch: string; centerHue: number }> = {
  red: { vi: 'Đỏ', en: 'Red', swatch: '#df4a4a', centerHue: 0 },
  orange: { vi: 'Cam', en: 'Orange', swatch: '#e68a3e', centerHue: 30 },
  yellow: { vi: 'Vàng', en: 'Yellow', swatch: '#dfc544', centerHue: 60 },
  green: { vi: 'Xanh lá', en: 'Green', swatch: '#56b55d', centerHue: 120 },
  aqua: { vi: 'Ngọc', en: 'Aqua', swatch: '#3eb8b4', centerHue: 180 },
  blue: { vi: 'Xanh dương', en: 'Blue', swatch: '#4a85e0', centerHue: 225 },
  purple: { vi: 'Tím', en: 'Purple', swatch: '#8b63d9', centerHue: 275 },
  magenta: { vi: 'Hồng', en: 'Magenta', swatch: '#d95aa8', centerHue: 320 },
};

export const PRESET_GROUP_LABELS: Record<PresetGroup, { vi: string; en: string }> = {
  Portrait: { vi: 'Chân dung', en: 'Portrait' },
  Landscape: { vi: 'Phong cảnh', en: 'Landscape' },
  Wedding: { vi: 'Ảnh cưới', en: 'Wedding' },
  Cinematic: { vi: 'Điện ảnh', en: 'Cinematic' },
  Vintage: { vi: 'Cổ điển', en: 'Vintage' },
  Film: { vi: 'Màu phim', en: 'Film' },
  Bright: { vi: 'Trong trẻo', en: 'Bright' },
  Professional: { vi: 'Chuyên nghiệp', en: 'Professional' },
  'School Event': { vi: 'Sự kiện trường học', en: 'School Event' },
  Custom: { vi: 'Tự tạo', en: 'Custom' },
};

export const DEFAULT_CROP: CropSettings = {
  x: 0,
  y: 0,
  width: 1,
  height: 1,
  aspect: 'free',
  straighten: 0,
  rotate: 0,
  flipH: false,
  flipV: false,
};

export function createLinearCurve(): ToneCurvePoint[] {
  return [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ];
}

export function createDefaultParams(): EditParams {
  return {
    temperature: 0,
    tint: 0,
    exposure: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    whites: 0,
    blacks: 0,
    vibrance: 0,
    saturation: 0,
    hsl: {
      red: { hue: 0, saturation: 0, luminance: 0 },
      orange: { hue: 0, saturation: 0, luminance: 0 },
      yellow: { hue: 0, saturation: 0, luminance: 0 },
      green: { hue: 0, saturation: 0, luminance: 0 },
      aqua: { hue: 0, saturation: 0, luminance: 0 },
      blue: { hue: 0, saturation: 0, luminance: 0 },
      purple: { hue: 0, saturation: 0, luminance: 0 },
      magenta: { hue: 0, saturation: 0, luminance: 0 },
    },
    grading: {
      shadows: { hue: 0, saturation: 0, luminance: 0 },
      midtones: { hue: 0, saturation: 0, luminance: 0 },
      highlights: { hue: 0, saturation: 0, luminance: 0 },
      global: { hue: 0, saturation: 0, luminance: 0 },
      blending: 50,
      balance: 0,
    },
    curves: {
      rgb: createLinearCurve(),
      red: createLinearCurve(),
      green: createLinearCurve(),
      blue: createLinearCurve(),
    },
    sharpening: 0,
    noiseReduction: 0,
    texture: 0,
    clarity: 0,
    dehaze: 0,
    vignette: 0,
    grain: 0,
    crop: { ...DEFAULT_CROP },
    masks: [],
  };
}

export function createMaskItem(type: MaskType, index: number): MaskItem {
  return {
    id: uid('mask'),
    name: type === 'radial' ? `Vùng tròn ${index}` : `Dải chuyển ${index}`,
    type,
    enabled: true,
    invert: false,
    x: type === 'radial' ? 0.5 : 0.5,
    y: type === 'radial' ? 0.5 : 0.15,
    x2: 0.5,
    y2: 0.65,
    rx: 0.28,
    ry: 0.28,
    feather: 55,
    adjustments: {
      exposure: type === 'radial' ? 0.35 : -0.45,
      contrast: 0,
      highlights: 0,
      shadows: 0,
      temperature: 0,
      tint: 0,
      saturation: 0,
    },
  };
}

export const DEFAULT_SYNC_GROUPS: SyncGroups = {
  whiteBalance: true,
  light: true,
  color: true,
  hsl: true,
  grading: true,
  curves: true,
  detail: true,
  crop: false,
  masks: false,
};

export const PRESET_SYNC_GROUPS: SyncGroups = {
  whiteBalance: true,
  light: true,
  color: true,
  hsl: true,
  grading: true,
  curves: true,
  detail: true,
  crop: false,
  masks: false,
};

export function cloneParams(params: EditParams): EditParams {
  return {
    ...params,
    hsl: {
      red: { ...params.hsl.red },
      orange: { ...params.hsl.orange },
      yellow: { ...params.hsl.yellow },
      green: { ...params.hsl.green },
      aqua: { ...params.hsl.aqua },
      blue: { ...params.hsl.blue },
      purple: { ...params.hsl.purple },
      magenta: { ...params.hsl.magenta },
    },
    grading: {
      shadows: { ...params.grading.shadows },
      midtones: { ...params.grading.midtones },
      highlights: { ...params.grading.highlights },
      global: { ...params.grading.global },
      blending: params.grading.blending,
      balance: params.grading.balance,
    },
    curves: {
      rgb: params.curves.rgb.map((p) => ({ ...p })),
      red: params.curves.red.map((p) => ({ ...p })),
      green: params.curves.green.map((p) => ({ ...p })),
      blue: params.curves.blue.map((p) => ({ ...p })),
    },
    crop: { ...params.crop },
    masks: (params.masks || []).map((m) => ({
      ...m,
      adjustments: { ...m.adjustments },
    })),
  };
}

export function isCropDefault(crop: CropSettings): boolean {
  return (
    Math.abs(crop.x) < 0.001 &&
    Math.abs(crop.y) < 0.001 &&
    Math.abs(crop.width - 1) < 0.001 &&
    Math.abs(crop.height - 1) < 0.001 &&
    Math.abs(crop.straighten) < 0.05 &&
    crop.rotate === 0 &&
    !crop.flipH &&
    !crop.flipV
  );
}

export function isCurveDefault(points: ToneCurvePoint[]): boolean {
  if (points.length !== 2) return false;
  return (
    Math.abs(points[0].x) < 0.002 &&
    Math.abs(points[0].y) < 0.002 &&
    Math.abs(points[1].x - 1) < 0.002 &&
    Math.abs(points[1].y - 1) < 0.002
  );
}

export function hasEdits(params: EditParams): boolean {
  const numFields: (keyof EditParams)[] = [
    'temperature',
    'tint',
    'exposure',
    'contrast',
    'highlights',
    'shadows',
    'whites',
    'blacks',
    'vibrance',
    'saturation',
    'sharpening',
    'noiseReduction',
    'texture',
    'clarity',
    'dehaze',
    'vignette',
    'grain',
  ];
  for (const k of numFields) {
    if (Math.abs(params[k] as number) > 0.01) return true;
  }
  for (const key of HSL_KEYS) {
    const ch = params.hsl[key];
    if (Math.abs(ch.hue) > 0.1 || Math.abs(ch.saturation) > 0.1 || Math.abs(ch.luminance) > 0.1) {
      return true;
    }
  }
  for (const zone of ['shadows', 'midtones', 'highlights', 'global'] as const) {
    const w = params.grading[zone];
    if (Math.abs(w.saturation) > 0.1 || Math.abs(w.luminance) > 0.1) return true;
  }
  if (
    !isCurveDefault(params.curves.rgb) ||
    !isCurveDefault(params.curves.red) ||
    !isCurveDefault(params.curves.green) ||
    !isCurveDefault(params.curves.blue)
  ) {
    return true;
  }
  if (params.masks && params.masks.some((m) => m.enabled)) return true;
  return !isCropDefault(params.crop);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function interpolateCurve(target: ToneCurvePoint[], t: number): ToneCurvePoint[] {
  if (t >= 0.999) return target.map((p) => ({ ...p }));
  if (t <= 0.001) return createLinearCurve();
  return target.map((p) => ({
    x: p.x,
    y: lerp(p.x, p.y, t),
  }));
}

export function mergePartialParams(
  base: EditParams,
  patch: Partial<EditParams>,
  groups: SyncGroups
): EditParams {
  const next = cloneParams(base);

  if (groups.whiteBalance) {
    if (patch.temperature !== undefined) next.temperature = patch.temperature;
    if (patch.tint !== undefined) next.tint = patch.tint;
  }
  if (groups.light) {
    if (patch.exposure !== undefined) next.exposure = patch.exposure;
    if (patch.contrast !== undefined) next.contrast = patch.contrast;
    if (patch.highlights !== undefined) next.highlights = patch.highlights;
    if (patch.shadows !== undefined) next.shadows = patch.shadows;
    if (patch.whites !== undefined) next.whites = patch.whites;
    if (patch.blacks !== undefined) next.blacks = patch.blacks;
  }
  if (groups.color) {
    if (patch.vibrance !== undefined) next.vibrance = patch.vibrance;
    if (patch.saturation !== undefined) next.saturation = patch.saturation;
  }
  if (groups.hsl && patch.hsl) {
    for (const k of HSL_KEYS) {
      if (patch.hsl[k]) {
        next.hsl[k] = { ...patch.hsl[k] };
      }
    }
  }
  if (groups.grading && patch.grading) {
    next.grading = {
      shadows: { ...patch.grading.shadows },
      midtones: { ...patch.grading.midtones },
      highlights: { ...patch.grading.highlights },
      global: { ...patch.grading.global },
      blending: patch.grading.blending,
      balance: patch.grading.balance,
    };
  }
  if (groups.curves && patch.curves) {
    next.curves = {
      rgb: patch.curves.rgb.map((p) => ({ ...p })),
      red: patch.curves.red.map((p) => ({ ...p })),
      green: patch.curves.green.map((p) => ({ ...p })),
      blue: patch.curves.blue.map((p) => ({ ...p })),
    };
  }
  if (groups.detail) {
    if (patch.sharpening !== undefined) next.sharpening = patch.sharpening;
    if (patch.noiseReduction !== undefined) next.noiseReduction = patch.noiseReduction;
    if (patch.texture !== undefined) next.texture = patch.texture;
    if (patch.clarity !== undefined) next.clarity = patch.clarity;
    if (patch.dehaze !== undefined) next.dehaze = patch.dehaze;
    if (patch.vignette !== undefined) next.vignette = patch.vignette;
    if (patch.grain !== undefined) next.grain = patch.grain;
  }
  if (groups.crop && patch.crop) {
    next.crop = { ...patch.crop };
  }
  if (groups.masks && patch.masks) {
    next.masks = patch.masks.map((m) => ({
      ...m,
      adjustments: { ...m.adjustments },
    }));
  }
  return next;
}

export function blendWithAmount(
  presetFull: EditParams,
  amountPercent: number,
  keepCrop?: CropSettings
): EditParams {
  const t = Math.max(0, Math.min(1, amountPercent / 100));
  const neutral = createDefaultParams();
  const next = createDefaultParams();

  next.temperature = lerp(neutral.temperature, presetFull.temperature, t);
  next.tint = lerp(neutral.tint, presetFull.tint, t);
  next.exposure = lerp(neutral.exposure, presetFull.exposure, t);
  next.contrast = lerp(neutral.contrast, presetFull.contrast, t);
  next.highlights = lerp(neutral.highlights, presetFull.highlights, t);
  next.shadows = lerp(neutral.shadows, presetFull.shadows, t);
  next.whites = lerp(neutral.whites, presetFull.whites, t);
  next.blacks = lerp(neutral.blacks, presetFull.blacks, t);
  next.vibrance = lerp(neutral.vibrance, presetFull.vibrance, t);
  next.saturation = lerp(neutral.saturation, presetFull.saturation, t);

  for (const k of HSL_KEYS) {
    next.hsl[k] = {
      hue: lerp(0, presetFull.hsl[k].hue, t),
      saturation: lerp(0, presetFull.hsl[k].saturation, t),
      luminance: lerp(0, presetFull.hsl[k].luminance, t),
    };
  }

  for (const zone of ['shadows', 'midtones', 'highlights', 'global'] as const) {
    next.grading[zone] = {
      hue: presetFull.grading[zone].hue,
      saturation: lerp(0, presetFull.grading[zone].saturation, t),
      luminance: lerp(0, presetFull.grading[zone].luminance, t),
    };
  }
  next.grading.blending = presetFull.grading.blending;
  next.grading.balance = presetFull.grading.balance;

  next.curves = {
    rgb: interpolateCurve(presetFull.curves.rgb, t),
    red: interpolateCurve(presetFull.curves.red, t),
    green: interpolateCurve(presetFull.curves.green, t),
    blue: interpolateCurve(presetFull.curves.blue, t),
  };

  next.sharpening = lerp(0, presetFull.sharpening, t);
  next.noiseReduction = lerp(0, presetFull.noiseReduction, t);
  next.texture = lerp(0, presetFull.texture, t);
  next.clarity = lerp(0, presetFull.clarity, t);
  next.dehaze = lerp(0, presetFull.dehaze, t);
  next.vignette = lerp(0, presetFull.vignette, t);
  next.grain = lerp(0, presetFull.grain, t);

  next.crop = keepCrop ? { ...keepCrop } : { ...presetFull.crop };
  return next;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
