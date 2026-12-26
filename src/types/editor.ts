export type HslColorKey =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'aqua'
  | 'blue'
  | 'purple'
  | 'magenta';

export interface HslChannel {
  hue: number; // -100 to 100
  saturation: number; // -100 to 100
  luminance: number; // -100 to 100
}

export interface ColorGradeWheel {
  hue: number; // 0 to 360
  saturation: number; // 0 to 100
  luminance: number; // -100 to 100
}

export interface ToneCurvePoint {
  x: number; // 0 to 1
  y: number; // 0 to 1
}

export type ToneCurveChannelKey = 'rgb' | 'red' | 'green' | 'blue';

export type CropAspectKey =
  | 'free'
  | 'original'
  | '1:1'
  | '4:3'
  | '3:2'
  | '5:4'
  | '16:9'
  | '3:4'
  | '2:3'
  | '4:5'
  | '9:16';

export interface CropSettings {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  width: number; // normalized 0..1
  height: number; // normalized 0..1
  aspect: CropAspectKey;
  straighten: number; // -45 to 45 deg
  rotate: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
}

export interface EditParams {
  // White balance
  temperature: number; // -100 to 100
  tint: number; // -100 to 100

  // Light
  exposure: number; // -5 to +5 EV
  contrast: number; // -100 to 100
  highlights: number; // -100 to 100
  shadows: number; // -100 to 100
  whites: number; // -100 to 100
  blacks: number; // -100 to 100

  // Color
  vibrance: number; // -100 to 100
  saturation: number; // -100 to 100

  // HSL Mixer
  hsl: Record<HslColorKey, HslChannel>;

  // Color Grading
  grading: {
    shadows: ColorGradeWheel;
    midtones: ColorGradeWheel;
    highlights: ColorGradeWheel;
    global: ColorGradeWheel;
    blending: number; // 0 to 100
    balance: number; // -100 to 100
  };

  // Tone Curve
  curves: Record<ToneCurveChannelKey, ToneCurvePoint[]>;

  // Detail & Effects
  sharpening: number; // 0 to 100
  noiseReduction: number; // 0 to 100
  texture: number; // -100 to 100
  clarity: number; // -100 to 100
  dehaze: number; // -100 to 100
  vignette: number; // -100 to 100
  grain: number; // 0 to 100

  // Crop & Transform
  crop: CropSettings;

  // Local Adjustment Masks (Radial & Linear Gradient)
  masks: MaskItem[];
}

export type MaskType = 'radial' | 'linear';

export interface MaskAdjustments {
  exposure: number; // -3 to 3 EV
  contrast: number; // -100 to 100
  highlights: number; // -100 to 100
  shadows: number; // -100 to 100
  temperature: number; // -100 to 100
  tint: number; // -100 to 100
  saturation: number; // -100 to 100
}

export interface MaskItem {
  id: string;
  name: string;
  type: MaskType;
  enabled: boolean;
  invert: boolean;
  // Normalized 0..1 coordinates
  x: number; // center x (radial) or start x (linear)
  y: number; // center y (radial) or start y (linear)
  x2: number; // end x (linear)
  y2: number; // end y (linear)
  rx: number; // radial x radius
  ry: number; // radial y radius
  feather: number; // 0..100
  adjustments: MaskAdjustments;
}

export interface SyncGroups {
  whiteBalance: boolean;
  light: boolean;
  color: boolean;
  hsl: boolean;
  grading: boolean;
  curves: boolean;
  detail: boolean;
  crop: boolean;
  masks: boolean;
}

export interface HistoryEntry {
  id: string;
  label: string;
  timestamp: number;
  params: EditParams;
}

export type ImageFormat = 'JPG' | 'PNG' | 'BMP' | 'TIFF' | 'CR3';

export interface PhotoItem {
  id: string;
  name: string;
  folder: string;
  format: ImageFormat;
  sizeBytes: number;
  width: number;
  height: number;
  createdAt: number;
  favorite: boolean;
  rating: number; // 0 to 5
  src: string; // Object URL or bundled asset path
  isLocalFile?: boolean;
  params: EditParams;
  basePresetId: string | null;
  presetAmount: number; // 0 to 100
  presetSourceParams?: EditParams | null;
  history: HistoryEntry[];
  historyIndex: number;
  thumbnailUrl?: string;
}

export type PresetGroup =
  | 'Portrait'
  | 'Landscape'
  | 'Wedding'
  | 'Cinematic'
  | 'Vintage'
  | 'Film'
  | 'Bright'
  | 'Professional'
  | 'School Event'
  | 'Custom';

export interface PresetItem {
  id: string;
  version: string;
  name: string;
  description: string;
  group: PresetGroup;
  author: string;
  favorite: boolean;
  isDefault?: boolean;
  createdAt: number;
  includedGroups: SyncGroups;
  params: Partial<EditParams>;
}

export interface CollectionItem {
  id: string;
  name: string;
  photoIds: string[];
  createdAt: number;
}

export type ExportFormat = 'JPEG' | 'PNG' | 'WEBP' | 'TIFF' | 'BMP';

export type ExportResizeMode = 'original' | 'maxWidth' | 'maxHeight' | 'percent';

export type WatermarkPosition = 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight' | 'center';

export interface WatermarkSettings {
  enabled: boolean;
  type: 'text' | 'logo';
  text: string;
  logoDataUrl?: string;
  color: string;
  opacity: number; // 5 to 100
  sizePercent: number; // 5 to 40
  marginPercent: number; // 1 to 12
  position: WatermarkPosition;
}

export type StampAnchor =
  | 'topLeft'
  | 'topCenter'
  | 'topRight'
  | 'middleLeft'
  | 'center'
  | 'middleRight'
  | 'bottomLeft'
  | 'bottomCenter'
  | 'bottomRight'
  | 'free';

export type StampTextStyle =
  | 'solidShadow'
  | 'outlineOnly'
  | 'solidOutline'
  | 'pressBadge';

export interface StampLayer {
  id: string;
  kind: 'text' | 'logo';
  name: string;
  visible: boolean;
  anchor: StampAnchor;
  x: number; // normalized center X (0..1) used when anchor === 'free'
  y: number; // normalized center Y (0..1) used when anchor === 'free'
  sizePercent: number; // text height % of short edge OR logo width % of image width
  opacity: number; // 5..100
  sharpness: number; // 0..100 (crispness / contrast / shadow edge)
  marginPercent: number; // 0..15
  // Text-only props
  text?: string;
  fontFamily?: string;
  bold?: boolean;
  italic?: boolean;
  textStyle?: StampTextStyle;
  color?: string;
  strokeColor?: string;
  strokeWidth?: number; // relative 0.5..8
  // Logo-only props
  logoDataUrl?: string;
  logoName?: string;
}

export interface StampPositionOverride {
  anchor: StampAnchor;
  x: number;
  y: number;
  sizePercent: number;
}

export interface StampConfig {
  enabled: boolean;
  layers: StampLayer[];
  autoRememberPerPhoto: boolean;
  perPhotoPositions: Record<string, Record<string, StampPositionOverride>>;
}

export interface StampTemplate {
  id: string;
  name: string;
  layers: StampLayer[];
  createdAt: number;
}

export interface SavedReferenceLook {
  id: string;
  name: string;
  sourceName: string;
  thumbnailDataUrl: string;
  moodLabel: string;
  paletteHex: string[];
  mode: 'relative' | 'absolute';
  strength: number;
  groups: SyncGroups;
  analysisJson: string; // serialized ColorAnalysisResult
  params: EditParams;
  createdAt: number;
}

export interface ExportSettings {
  format: ExportFormat;
  jpegQuality: number; // 1 to 100
  resizeMode: ExportResizeMode;
  resizeValue: number;
  dpi: number;
  folderName: string;
  prefix: string;
  suffix: string;
  namingPattern: string; // e.g. "{name}_edited" or "{folder}_{seq}"
  avoidOverwrite: boolean;
  mode: 'folder' | 'zip' | 'individual';
  scope: 'selected' | 'all' | 'favorites';
  autoCreateSubfolder?: boolean;
  ultraSharp?: boolean;
  ensureMin2K?: boolean;
  destinationFolderLabel?: string;
  watermark: WatermarkSettings;
}

export type JobStatus = 'pending' | 'processing' | 'done' | 'error' | 'cancelled';

export interface ExportJob {
  id: string;
  batchId: string;
  photoId: string;
  photoName: string;
  outputName: string;
  format: ExportFormat;
  status: JobStatus;
  error?: string;
  createdAt: number;
}

export interface AppSettings {
  previewMaxEdge: 960 | 1280 | 1600 | 2048;
  concurrency: number; // 1 to 4
  autoSaveSession: boolean;
  language: 'vi' | 'en';
  confirmOverwrite: boolean;
}

export type SidebarTab =
  | 'library'
  | 'folders'
  | 'collections'
  | 'presets'
  | 'history'
  | 'queue';

export type ViewMode = 'single' | 'split' | 'sideBySide' | 'original';

export type LibraryLayout = 'grid' | 'list';

export type SortKey = 'name' | 'size' | 'date';

export interface HistogramData {
  r: Uint32Array;
  g: Uint32Array;
  b: Uint32Array;
  luma: Uint32Array;
  max: number;
}
