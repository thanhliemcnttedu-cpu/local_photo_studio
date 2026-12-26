import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronRight,
  Copy,
  CopyCheck,
  FlipHorizontal2,
  FlipVertical2,
  RectangleHorizontal,
  RectangleVertical,
  RotateCcw,
  RotateCw,
  ClipboardPaste,
  RefreshCw,
  Circle,
  Minus as LinearIcon,
  Eye,
  EyeOff,
  Square,
  Trash2,
  Pipette,
  SunMedium,
  Stamp,
} from 'lucide-react';
import {
  FLIP_ASPECT_MAP,
  LANDSCAPE_ASPECTS,
  PORTRAIT_ASPECTS,
  computeCenteredCrop,
  getCropOrientation,
} from '../core/cropUtils';
import {
  DEFAULT_CROP,
  HSL_KEYS,
  HSL_LABELS,
  createLinearCurve,
  createMaskItem,
} from '../core/defaults';
import {
  CropAspectKey,
  CropSettings,
  EditParams,
  HistogramData,
  HslColorKey,
  MaskItem,
  PresetItem,
  ToneCurveChannelKey,
  ToneCurvePoint,
} from '../types/editor';
import { ColorWheel } from './ColorWheel';
import { ToneCurveEditor } from './ToneCurveEditor';

interface RightPanelProps {
  params: EditParams;
  activePreset: PresetItem | null;
  presetAmount: number;
  histogram: HistogramData | null;
  hasClipboard: boolean;
  autoSync: boolean;
  selectedCount: number;
  cropMode: boolean;
  photoWidth?: number;
  photoHeight?: number;
  lang: 'vi' | 'en';
  onChangeParams: (next: EditParams, label: string, commit?: boolean) => void;
  onPresetAmountChange: (amount: number, commit?: boolean) => void;
  onAutoLight: () => void;
  onAutoColor: () => void;
  onAutoWB: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onOpenSync: () => void;
  onToggleAutoSync: () => void;
  onResetAll: () => void;
  onToggleCropMode: () => void;
  onApplyCropToSelected?: () => void;
  onOpenColorAnalyzer: () => void;
  onRescueExposure: () => void;
  onOpenStampStudio: () => void;
  activeMaskId: string | null;
  onSelectMaskId: (id: string | null) => void;
}

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  formatValue?: (v: number) => string;
  trackStyle?: React.CSSProperties;
  onChange: (val: number, commit: boolean) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  defaultValue = 0,
  formatValue,
  trackStyle,
  onChange,
}) => {
  const formatted = formatValue
    ? formatValue(value)
    : value > 0
      ? `+${value}`
      : `${value}`;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <button
          type="button"
          onDoubleClick={() => onChange(defaultValue, true)}
          className="text-[#b8bfca] hover:text-[#eceef1] transition-colors text-left truncate"
          title="Nhấp đúp để đặt lại"
        >
          {label}
        </button>
        <span className="font-mono tabular-nums text-[#cfd5df] shrink-0 ml-2">
          {formatted}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={trackStyle}
        onChange={(e) => onChange(Number(e.target.value), false)}
        onPointerUp={(e) => onChange(Number((e.target as HTMLInputElement).value), true)}
        onKeyUp={(e) => onChange(Number((e.target as HTMLInputElement).value), true)}
        className="studio-slider"
      />
    </div>
  );
};

interface SectionProps {
  title: string;
  open: boolean;
  onToggle: () => void;
  onReset?: () => void;
  children: React.ReactNode;
}

const AccordionSection: React.FC<SectionProps> = ({
  title,
  open,
  onToggle,
  onReset,
  children,
}) => (
  <div className="border-b border-[#252930]">
    <div className="flex items-center justify-between px-3 py-2 hover:bg-[#1e2126] transition-colors">
      <button
        type="button"
        onClick={onToggle}
        className="flex items-center gap-1.5 text-[12px] font-semibold text-[#dfe3ea] flex-1 text-left"
      >
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 text-[#7c8492]" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-[#7c8492]" />
        )}
        <span className="truncate">{title}</span>
      </button>
      {onReset && (
        <button
          type="button"
          onClick={onReset}
          className="text-[11px] text-[#78808e] hover:text-[#eceef1] transition-colors px-1"
          title="Reset"
        >
          ↺
        </button>
      )}
    </div>
    {open && <div className="px-3 pb-3 pt-1 space-y-2.5">{children}</div>}
  </div>
);

export const RightPanel: React.FC<RightPanelProps> = ({
  params,
  activePreset,
  presetAmount,
  histogram,
  hasClipboard,
  autoSync,
  selectedCount,
  cropMode,
  photoWidth = 0,
  photoHeight = 0,
  lang,
  onChangeParams,
  onPresetAmountChange,
  onAutoLight,
  onAutoColor,
  onAutoWB,
  onCopy,
  onPaste,
  onOpenSync,
  onToggleAutoSync,
  onResetAll,
  onToggleCropMode,
  onApplyCropToSelected,
  onOpenColorAnalyzer,
  onRescueExposure,
  onOpenStampStudio,
  activeMaskId,
  onSelectMaskId,
}) => {
  const [openSections, setOpenSections] = useState({
    wb: true,
    light: true,
    color: true,
    hsl: false,
    grading: false,
    curve: false,
    detail: false,
    masks: false,
    crop: false,
  });

  const [hslTab, setHslTab] = useState<'hue' | 'saturation' | 'luminance'>('hue');
  const [activeHslColor, setActiveHslColor] = useState<HslColorKey | 'all'>('all');

  const toggle = (key: keyof typeof openSections) =>
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));

  // Tự động mở mục Cắt, xoay & biến đổi khi người dùng bật chế độ Cắt trên thanh công cụ
  useEffect(() => {
    if (cropMode) {
      setOpenSections((prev) => (prev.crop ? prev : { ...prev, crop: true }));
    }
  }, [cropMode]);

  const orientedW =
    params.crop.rotate === 90 || params.crop.rotate === 270 ? photoHeight : photoWidth;
  const orientedH =
    params.crop.rotate === 90 || params.crop.rotate === 270 ? photoWidth : photoHeight;

  const patch = (partial: Partial<EditParams>, label: string, commit = false) => {
    onChangeParams({ ...params, ...partial }, label, commit);
  };

  const patchHsl = (color: HslColorKey, field: 'hue' | 'saturation' | 'luminance', value: number, commit: boolean) => {
    onChangeParams(
      {
        ...params,
        hsl: {
          ...params.hsl,
          [color]: { ...params.hsl[color], [field]: value },
        },
      },
      `HSL ${HSL_LABELS[color][lang]}`,
      commit
    );
  };

  const handleCurveChange = (channel: ToneCurveChannelKey, points: ToneCurvePoint[], commit = true) => {
    onChangeParams(
      {
        ...params,
        curves: {
          ...params.curves,
          [channel]: points,
        },
      },
      `Tone Curve (${channel.toUpperCase()})`,
      commit
    );
  };

  const applyAspect = (aspect: CropAspectKey) => {
    const next: CropSettings = computeCenteredCrop(params.crop, aspect, orientedW, orientedH);
    onChangeParams({ ...params, crop: next }, `Crop ${aspect}`, true);
  };

  const flipCropOrientation = () => {
    const mapped = FLIP_ASPECT_MAP[params.crop.aspect];
    if (mapped) {
      applyAspect(mapped);
      return;
    }
    const orient = getCropOrientation(params.crop, orientedW || 1600, orientedH || 1067);
    applyAspect(orient === 'landscape' ? '2:3' : '3:2');
  };

  return (
    <aside className="w-[292px] lg:w-[310px] shrink-0 flex flex-col bg-[#17191c] border-l border-[#2b2f36] overflow-hidden select-none">
      {/* Header & Auto actions */}
      <div className="shrink-0 p-3 border-b border-[#252930] space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-[12px] font-semibold text-[#eceef1]">
            {lang === 'vi' ? 'Bảng chỉnh sửa' : 'Adjustments'}
          </h2>
          {autoSync && selectedCount > 1 && (
            <span className="text-[11px] font-medium text-[#e5a13d] tabular-nums">
              Auto Sync · {selectedCount}
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={onAutoLight}
            className="px-2 py-1.5 text-[11px] font-medium rounded bg-[#22252b] hover:bg-[#2c3038] text-[#dfe3ea] transition-colors whitespace-nowrap"
          >
            {lang === 'vi' ? 'Tự cân sáng' : 'Auto Light'}
          </button>
          <button
            type="button"
            onClick={onAutoColor}
            className="px-2 py-1.5 text-[11px] font-medium rounded bg-[#22252b] hover:bg-[#2c3038] text-[#dfe3ea] transition-colors whitespace-nowrap"
          >
            {lang === 'vi' ? 'Tự chỉnh màu' : 'Auto Color'}
          </button>
          <button
            type="button"
            onClick={onAutoWB}
            className="px-2 py-1.5 text-[11px] font-medium rounded bg-[#22252b] hover:bg-[#2c3038] text-[#dfe3ea] transition-colors whitespace-nowrap"
          >
            {lang === 'vi' ? 'Auto WB' : 'Auto WB'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onRescueExposure}
            className="px-2 py-1.5 inline-flex items-center justify-center gap-1 text-[11px] font-medium rounded bg-[#2a241b] hover:bg-[#362d20] border border-[#4d3c23] text-[#f0b44c] transition-colors whitespace-nowrap"
            title={lang === 'vi' ? 'Tự động phát hiện cháy sáng hoặc tối quá và kéo lại ánh sáng' : 'Auto recover blown highlights or dark photos'}
          >
            <SunMedium className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{lang === 'vi' ? 'Cứu cháy / tối' : 'Rescue EV'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenStampStudio}
            className="px-2 py-1.5 inline-flex items-center justify-center gap-1 text-[11px] font-medium rounded bg-[#20242b] hover:bg-[#2a303a] border border-[#303640] text-[#eceef1] transition-colors whitespace-nowrap"
            title={lang === 'vi' ? 'Đóng dấu chữ & nhiều logo hàng loạt' : 'Batch text & logo stamp studio'}
          >
            <Stamp className="w-3.5 h-3.5 text-[#e5a13d] shrink-0" />
            <span className="truncate">{lang === 'vi' ? 'Đóng dấu ảnh' : 'Stamp'}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenColorAnalyzer}
          className="w-full px-2.5 py-1.5 inline-flex items-center justify-center gap-1.5 text-[11px] font-medium rounded bg-[#20242b] hover:bg-[#2a303a] border border-[#303640] text-[#eceef1] transition-colors"
        >
          <Pipette className="w-3.5 h-3.5 text-[#e5a13d] shrink-0" />
          <span className="truncate">
            {lang === 'vi' ? 'Phân tích & chép màu ảnh mẫu…' : 'Analyze & Copy Color…'}
          </span>
        </button>

        {activePreset && (
          <div className="pt-1 space-y-1 border-t border-[#252930]">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#a1a8b3] truncate">
                {lang === 'vi' ? 'Cường độ Preset' : 'Preset Amount'}:{' '}
                <strong className="text-[#eceef1] font-medium">{activePreset.name}</strong>
              </span>
              <span className="font-mono tabular-nums text-[#e5a13d] ml-2 shrink-0">
                {presetAmount}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={presetAmount}
              onChange={(e) => onPresetAmountChange(Number(e.target.value), false)}
              onPointerUp={(e) => onPresetAmountChange(Number((e.target as HTMLInputElement).value), true)}
              className="studio-slider"
            />
          </div>
        )}
      </div>

      {/* Scrollable adjustment groups */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden">
        {/* White Balance */}
        <AccordionSection
          title={lang === 'vi' ? 'Cân bằng trắng' : 'White Balance'}
          open={openSections.wb}
          onToggle={() => toggle('wb')}
          onReset={() => patch({ temperature: 0, tint: 0 }, 'Reset WB', true)}
        >
          <SliderRow
            label={lang === 'vi' ? 'Nhiệt độ màu (Temp)' : 'Temperature'}
            value={params.temperature}
            min={-100}
            max={100}
            trackStyle={{
              background: 'linear-gradient(90deg, #3c6ea8 0%, #3a3e46 50%, #c9923a 100%)',
            }}
            onChange={(v, c) => patch({ temperature: v }, 'Temperature', c)}
          />
          <SliderRow
            label={lang === 'vi' ? 'Sắc thái (Tint)' : 'Tint'}
            value={params.tint}
            min={-100}
            max={100}
            trackStyle={{
              background: 'linear-gradient(90deg, #439b59 0%, #3a3e46 50%, #a84e8e 100%)',
            }}
            onChange={(v, c) => patch({ tint: v }, 'Tint', c)}
          />
        </AccordionSection>

        {/* Light */}
        <AccordionSection
          title={lang === 'vi' ? 'Ánh sáng' : 'Light'}
          open={openSections.light}
          onToggle={() => toggle('light')}
          onReset={() =>
            patch(
              { exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0 },
              'Reset Light',
              true
            )
          }
        >
          <SliderRow
            label={lang === 'vi' ? 'Phơi sáng (Exposure)' : 'Exposure'}
            value={params.exposure}
            min={-5}
            max={5}
            step={0.05}
            formatValue={(v) => `${v > 0 ? '+' : ''}${v.toFixed(2)} EV`}
            onChange={(v, c) => patch({ exposure: v }, 'Exposure', c)}
          />
          <SliderRow
            label={lang === 'vi' ? 'Tương phản (Contrast)' : 'Contrast'}
            value={params.contrast}
            min={-100}
            max={100}
            onChange={(v, c) => patch({ contrast: v }, 'Contrast', c)}
          />
          <SliderRow
            label={lang === 'vi' ? 'Vùng sáng (Highlights)' : 'Highlights'}
            value={params.highlights}
            min={-100}
            max={100}
            onChange={(v, c) => patch({ highlights: v }, 'Highlights', c)}
          />
          <SliderRow
            label={lang === 'vi' ? 'Vùng tối (Shadows)' : 'Shadows'}
            value={params.shadows}
            min={-100}
            max={100}
            onChange={(v, c) => patch({ shadows: v }, 'Shadows', c)}
          />
          <SliderRow
            label={lang === 'vi' ? 'Điểm trắng (Whites)' : 'Whites'}
            value={params.whites}
            min={-100}
            max={100}
            onChange={(v, c) => patch({ whites: v }, 'Whites', c)}
          />
          <SliderRow
            label={lang === 'vi' ? 'Điểm đen (Blacks)' : 'Blacks'}
            value={params.blacks}
            min={-100}
            max={100}
            onChange={(v, c) => patch({ blacks: v }, 'Blacks', c)}
          />
        </AccordionSection>

        {/* Color */}
        <AccordionSection
          title={lang === 'vi' ? 'Màu sắc' : 'Color'}
          open={openSections.color}
          onToggle={() => toggle('color')}
          onReset={() => patch({ vibrance: 0, saturation: 0 }, 'Reset Color', true)}
        >
          <SliderRow
            label={lang === 'vi' ? 'Độ rực (Vibrance)' : 'Vibrance'}
            value={params.vibrance}
            min={-100}
            max={100}
            onChange={(v, c) => patch({ vibrance: v }, 'Vibrance', c)}
          />
          <SliderRow
            label={lang === 'vi' ? 'Bão hòa (Saturation)' : 'Saturation'}
            value={params.saturation}
            min={-100}
            max={100}
            onChange={(v, c) => patch({ saturation: v }, 'Saturation', c)}
          />
        </AccordionSection>

        {/* HSL Color Mixer */}
        <AccordionSection
          title={lang === 'vi' ? 'Trộn màu (HSL Mixer)' : 'Color Mixer (HSL)'}
          open={openSections.hsl}
          onToggle={() => toggle('hsl')}
          onReset={() => {
            const emptyHsl = { ...params.hsl };
            for (const k of HSL_KEYS) emptyHsl[k] = { hue: 0, saturation: 0, luminance: 0 };
            patch({ hsl: emptyHsl }, 'Reset HSL', true);
          }}
        >
          <div className="flex items-center gap-1 p-0.5 rounded bg-[#141619]">
            {([
              { id: 'hue', label: 'Hue' },
              { id: 'saturation', label: 'Sat' },
              { id: 'luminance', label: 'Lum' },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setHslTab(tab.id)}
                className={`flex-1 py-1 text-[11px] font-medium rounded-sm transition-colors ${
                  hslTab === tab.id ? 'bg-[#2a2e35] text-[#eceef1]' : 'text-[#8b93a1] hover:text-[#eceef1]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-1 py-0.5">
            <button
              type="button"
              onClick={() => setActiveHslColor('all')}
              className={`px-1.5 py-0.5 text-[10px] rounded-sm ${
                activeHslColor === 'all' ? 'bg-[#2a2e35] text-[#eceef1]' : 'text-[#8b93a1] hover:text-[#eceef1]'
              }`}
            >
              {lang === 'vi' ? 'Tất cả' : 'All'}
            </button>
            {HSL_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveHslColor(key)}
                title={HSL_LABELS[key][lang]}
                className={`w-4 h-4 rounded-full transition-transform ${
                  activeHslColor === key ? 'ring-2 ring-white scale-110' : 'opacity-80 hover:opacity-100'
                }`}
                style={{ backgroundColor: HSL_LABELS[key].swatch }}
              />
            ))}
          </div>

          <div className="space-y-2">
            {(activeHslColor === 'all' ? HSL_KEYS : [activeHslColor]).map((key) => (
              <SliderRow
                key={key}
                label={HSL_LABELS[key][lang]}
                value={params.hsl[key][hslTab]}
                min={-100}
                max={100}
                onChange={(v, c) => patchHsl(key, hslTab, v, c)}
                trackStyle={{
                  background: `linear-gradient(90deg, #2d3138 0%, ${HSL_LABELS[key].swatch}66 50%, #2d3138 100%)`,
                }}
              />
            ))}
          </div>
        </AccordionSection>

        {/* Color Grading */}
        <AccordionSection
          title={lang === 'vi' ? 'Phân màu (Color Grading)' : 'Color Grading'}
          open={openSections.grading}
          onToggle={() => toggle('grading')}
          onReset={() =>
            patch(
              {
                grading: {
                  shadows: { hue: 0, saturation: 0, luminance: 0 },
                  midtones: { hue: 0, saturation: 0, luminance: 0 },
                  highlights: { hue: 0, saturation: 0, luminance: 0 },
                  global: { hue: 0, saturation: 0, luminance: 0 },
                  blending: 50,
                  balance: 0,
                },
              },
              'Reset Grading',
              true
            )
          }
        >
          <div className="grid grid-cols-2 gap-3 pt-1">
            <ColorWheel
              label={lang === 'vi' ? 'Vùng tối' : 'Shadows'}
              value={params.grading.shadows}
              onChange={(w, c) =>
                patch({ grading: { ...params.grading, shadows: w } }, 'Grading Shadows', c)
              }
              onReset={() =>
                patch(
                  { grading: { ...params.grading, shadows: { hue: 0, saturation: 0, luminance: 0 } } },
                  'Reset Shadows Wheel',
                  true
                )
              }
            />
            <ColorWheel
              label={lang === 'vi' ? 'Trung gian' : 'Midtones'}
              value={params.grading.midtones}
              onChange={(w, c) =>
                patch({ grading: { ...params.grading, midtones: w } }, 'Grading Midtones', c)
              }
              onReset={() =>
                patch(
                  { grading: { ...params.grading, midtones: { hue: 0, saturation: 0, luminance: 0 } } },
                  'Reset Midtones Wheel',
                  true
                )
              }
            />
            <ColorWheel
              label={lang === 'vi' ? 'Vùng sáng' : 'Highlights'}
              value={params.grading.highlights}
              onChange={(w, c) =>
                patch({ grading: { ...params.grading, highlights: w } }, 'Grading Highlights', c)
              }
              onReset={() =>
                patch(
                  { grading: { ...params.grading, highlights: { hue: 0, saturation: 0, luminance: 0 } } },
                  'Reset Highlights Wheel',
                  true
                )
              }
            />
            <ColorWheel
              label={lang === 'vi' ? 'Tổng thể' : 'Global'}
              value={params.grading.global}
              onChange={(w, c) =>
                patch({ grading: { ...params.grading, global: w } }, 'Grading Global', c)
              }
              onReset={() =>
                patch(
                  { grading: { ...params.grading, global: { hue: 0, saturation: 0, luminance: 0 } } },
                  'Reset Global Wheel',
                  true
                )
              }
            />
          </div>

          <div className="pt-2 space-y-2 border-t border-[#252930]">
            <SliderRow
              label={lang === 'vi' ? 'Hòa trộn (Blending)' : 'Blending'}
              value={params.grading.blending}
              min={0}
              max={100}
              defaultValue={50}
              formatValue={(v) => `${v}`}
              onChange={(v, c) =>
                patch({ grading: { ...params.grading, blending: v } }, 'Grading Blending', c)
              }
            />
            <SliderRow
              label={lang === 'vi' ? 'Cân bằng (Balance)' : 'Balance'}
              value={params.grading.balance}
              min={-100}
              max={100}
              onChange={(v, c) =>
                patch({ grading: { ...params.grading, balance: v } }, 'Grading Balance', c)
              }
            />
          </div>
        </AccordionSection>

        {/* Tone Curve */}
        <AccordionSection
          title={lang === 'vi' ? 'Đường cong sắc độ (Tone Curve)' : 'Tone Curve'}
          open={openSections.curve}
          onToggle={() => toggle('curve')}
          onReset={() =>
            patch(
              {
                curves: {
                  rgb: createLinearCurve(),
                  red: createLinearCurve(),
                  green: createLinearCurve(),
                  blue: createLinearCurve(),
                },
              },
              'Reset Curves',
              true
            )
          }
        >
          <ToneCurveEditor
            curves={params.curves}
            histogram={histogram}
            lang={lang}
            onChange={handleCurveChange}
            onResetChannel={(ch) => handleCurveChange(ch, createLinearCurve(), true)}
          />
        </AccordionSection>

        {/* Detail & Effects */}
        <AccordionSection
          title={lang === 'vi' ? 'Chi tiết & Hiệu ứng' : 'Detail & Effects'}
          open={openSections.detail}
          onToggle={() => toggle('detail')}
          onReset={() =>
            patch(
              {
                sharpening: 0,
                noiseReduction: 0,
                texture: 0,
                clarity: 0,
                dehaze: 0,
                vignette: 0,
                grain: 0,
              },
              'Reset Detail',
              true
            )
          }
        >
          <SliderRow
            label={lang === 'vi' ? 'Làm nét (Sharpening)' : 'Sharpening'}
            value={params.sharpening}
            min={0}
            max={100}
            formatValue={(v) => `${v}`}
            onChange={(v, c) => patch({ sharpening: v }, 'Sharpening', c)}
          />
          <SliderRow
            label={lang === 'vi' ? 'Giảm nhiễu (Noise Red.)' : 'Noise Reduction'}
            value={params.noiseReduction}
            min={0}
            max={100}
            formatValue={(v) => `${v}`}
            onChange={(v, c) => patch({ noiseReduction: v }, 'Noise Reduction', c)}
          />
          <SliderRow
            label={lang === 'vi' ? 'Kết cấu (Texture)' : 'Texture'}
            value={params.texture}
            min={-100}
            max={100}
            onChange={(v, c) => patch({ texture: v }, 'Texture', c)}
          />
          <SliderRow
            label={lang === 'vi' ? 'Độ rõ (Clarity)' : 'Clarity'}
            value={params.clarity}
            min={-100}
            max={100}
            onChange={(v, c) => patch({ clarity: v }, 'Clarity', c)}
          />
          <SliderRow
            label={lang === 'vi' ? 'Khử sương mù (Dehaze)' : 'Dehaze'}
            value={params.dehaze}
            min={-100}
            max={100}
            onChange={(v, c) => patch({ dehaze: v }, 'Dehaze', c)}
          />
          <SliderRow
            label={lang === 'vi' ? 'Tối / sáng viền (Vignette)' : 'Vignette'}
            value={params.vignette}
            min={-100}
            max={100}
            onChange={(v, c) => patch({ vignette: v }, 'Vignette', c)}
          />
          <SliderRow
            label={lang === 'vi' ? 'Hạt film (Grain)' : 'Grain'}
            value={params.grain}
            min={0}
            max={100}
            formatValue={(v) => `${v}`}
            onChange={(v, c) => patch({ grain: v }, 'Grain', c)}
          />
        </AccordionSection>

        {/* Local Adjustment Masks (Radial & Linear Gradient) */}
        <AccordionSection
          title={lang === 'vi' ? 'Mặt nạ vùng chọn (Masking)' : 'Local Masks'}
          open={openSections.masks}
          onToggle={() => toggle('masks')}
          onReset={() => {
            onSelectMaskId(null);
            patch({ masks: [] }, 'Clear Masks', true);
          }}
        >
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                const m = createMaskItem('radial', (params.masks?.length || 0) + 1);
                patch({ masks: [...(params.masks || []), m] }, 'Add Radial Mask', true);
                onSelectMaskId(m.id);
              }}
              className="py-1.5 inline-flex items-center justify-center gap-1 text-[11px] font-medium rounded bg-[#22252b] hover:bg-[#2c3038] text-[#dfe3ea]"
            >
              <Circle className="w-3 h-3 text-[#e5a13d]" />
              <span>{lang === 'vi' ? 'Vùng tròn' : 'Radial'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const m = createMaskItem('linear', (params.masks?.length || 0) + 1);
                patch({ masks: [...(params.masks || []), m] }, 'Add Linear Mask', true);
                onSelectMaskId(m.id);
              }}
              className="py-1.5 inline-flex items-center justify-center gap-1 text-[11px] font-medium rounded bg-[#22252b] hover:bg-[#2c3038] text-[#dfe3ea]"
            >
              <LinearIcon className="w-3 h-3 text-[#e5a13d]" />
              <span>{lang === 'vi' ? 'Dải chuyển' : 'Linear'}</span>
            </button>
          </div>

          {(params.masks || []).length === 0 ? (
            <p className="text-[11px] text-[#78808e]">
              {lang === 'vi'
                ? 'Thêm vùng tròn hoặc dải chuyển để chỉnh sáng/màu từng khu vực.'
                : 'Add a radial or linear mask for local adjustments.'}
            </p>
          ) : (
            <div className="space-y-2">
              <div className="space-y-1">
                {(params.masks || []).map((m) => {
                  const isSel = activeMaskId === m.id;
                  return (
                    <div
                      key={m.id}
                      onClick={() => onSelectMaskId(isSel ? null : m.id)}
                      className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded text-[11px] cursor-pointer border transition-colors ${
                        isSel
                          ? 'bg-[#d9922a]/16 border-[#d9922a]/70 text-[#eceef1]'
                          : 'bg-[#1d2025] border-[#262a31] text-[#b8bfca] hover:border-[#39404b]'
                      }`}
                    >
                      <span className="truncate">{m.name}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const next = (params.masks || []).map((item) =>
                              item.id === m.id ? { ...item, enabled: !item.enabled } : item
                            );
                            patch({ masks: next }, 'Toggle Mask', true);
                          }}
                          className="p-0.5 hover:text-white"
                        >
                          {m.enabled ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3 opacity-50" />}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const next = (params.masks || []).filter((item) => item.id !== m.id);
                            patch({ masks: next }, 'Delete Mask', true);
                            if (activeMaskId === m.id) onSelectMaskId(next[0]?.id || null);
                          }}
                          className="p-0.5 hover:text-red-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {(() => {
                const m = (params.masks || []).find((x) => x.id === activeMaskId);
                if (!m) return null;
                const updateMask = (updated: MaskItem, commit = false) => {
                  const next = (params.masks || []).map((item) =>
                    item.id === m.id ? updated : item
                  );
                  patch({ masks: next }, 'Edit Mask', commit);
                };
                return (
                  <div className="pt-2 space-y-2 border-t border-[#252930]">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#e5a13d] font-medium truncate">{m.name}</span>
                      <label className="flex items-center gap-1.5 text-[#a8b0bc] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={m.invert}
                          onChange={(e) => updateMask({ ...m, invert: e.target.checked }, true)}
                          className="accent-[#d9922a]"
                        />
                        <span>{lang === 'vi' ? 'Đảo vùng' : 'Invert'}</span>
                      </label>
                    </div>
                    <SliderRow
                      label={lang === 'vi' ? 'Làm mềm biên (Feather)' : 'Feather'}
                      value={m.feather}
                      min={0}
                      max={100}
                      defaultValue={55}
                      formatValue={(v) => `${v}`}
                      onChange={(v, c) => updateMask({ ...m, feather: v }, c)}
                    />
                    <SliderRow
                      label={lang === 'vi' ? 'Phơi sáng vùng' : 'Exposure'}
                      value={m.adjustments.exposure}
                      min={-3}
                      max={3}
                      step={0.05}
                      formatValue={(v) => `${v > 0 ? '+' : ''}${v.toFixed(2)} EV`}
                      onChange={(v, c) =>
                        updateMask({ ...m, adjustments: { ...m.adjustments, exposure: v } }, c)
                      }
                    />
                    <SliderRow
                      label={lang === 'vi' ? 'Tương phản' : 'Contrast'}
                      value={m.adjustments.contrast}
                      min={-100}
                      max={100}
                      onChange={(v, c) =>
                        updateMask({ ...m, adjustments: { ...m.adjustments, contrast: v } }, c)
                      }
                    />
                    <SliderRow
                      label={lang === 'vi' ? 'Vùng sáng' : 'Highlights'}
                      value={m.adjustments.highlights}
                      min={-100}
                      max={100}
                      onChange={(v, c) =>
                        updateMask({ ...m, adjustments: { ...m.adjustments, highlights: v } }, c)
                      }
                    />
                    <SliderRow
                      label={lang === 'vi' ? 'Vùng tối' : 'Shadows'}
                      value={m.adjustments.shadows}
                      min={-100}
                      max={100}
                      onChange={(v, c) =>
                        updateMask({ ...m, adjustments: { ...m.adjustments, shadows: v } }, c)
                      }
                    />
                    <SliderRow
                      label={lang === 'vi' ? 'Nhiệt độ màu' : 'Temperature'}
                      value={m.adjustments.temperature}
                      min={-100}
                      max={100}
                      onChange={(v, c) =>
                        updateMask({ ...m, adjustments: { ...m.adjustments, temperature: v } }, c)
                      }
                    />
                    <SliderRow
                      label={lang === 'vi' ? 'Bão hòa' : 'Saturation'}
                      value={m.adjustments.saturation}
                      min={-100}
                      max={100}
                      onChange={(v, c) =>
                        updateMask({ ...m, adjustments: { ...m.adjustments, saturation: v } }, c)
                      }
                    />
                  </div>
                );
              })()}
            </div>
          )}
        </AccordionSection>

        {/* Crop & Transform */}
        <AccordionSection
          title={lang === 'vi' ? 'Cắt, xoay & biến đổi' : 'Crop & Transform'}
          open={openSections.crop}
          onToggle={() => toggle('crop')}
          onReset={() => patch({ crop: { ...DEFAULT_CROP } }, 'Reset Crop', true)}
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onToggleCropMode}
              className={`flex-1 py-1.5 text-[11px] font-medium rounded transition-colors ${
                cropMode
                  ? 'bg-[#d9922a] text-[#111214] font-semibold'
                  : 'bg-[#22252b] hover:bg-[#2c3038] text-[#dfe3ea]'
              }`}
            >
              {cropMode
                ? lang === 'vi'
                  ? 'Áp dụng khung cắt'
                  : 'Done Cropping'
                : lang === 'vi'
                  ? 'Mở khung cắt ảnh'
                  : 'Edit Crop'}
            </button>
          </div>

          {/* Chuyển nhanh hướng khung: Ngang / Dọc / Vuông + Đảo hướng */}
          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              onClick={() => applyAspect('3:2')}
              className={`py-1.5 px-1 text-[11px] rounded inline-flex items-center justify-center gap-1 transition-colors ${
                LANDSCAPE_ASPECTS.includes(params.crop.aspect)
                  ? 'bg-[#2e333c] text-[#f0b44c] font-medium'
                  : 'bg-[#202328] text-[#cfd5df] hover:bg-[#2a2e35]'
              }`}
              title={lang === 'vi' ? 'Chuyển sang khung ảnh ngang (3:2)' : 'Landscape (3:2)'}
            >
              <RectangleHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span>{lang === 'vi' ? 'Ngang' : 'Land'}</span>
            </button>
            <button
              type="button"
              onClick={() => applyAspect('2:3')}
              className={`py-1.5 px-1 text-[11px] rounded inline-flex items-center justify-center gap-1 transition-colors ${
                PORTRAIT_ASPECTS.includes(params.crop.aspect)
                  ? 'bg-[#2e333c] text-[#f0b44c] font-medium'
                  : 'bg-[#202328] text-[#cfd5df] hover:bg-[#2a2e35]'
              }`}
              title={lang === 'vi' ? 'Chuyển sang khung ảnh dọc (2:3)' : 'Portrait (2:3)'}
            >
              <RectangleVertical className="w-3.5 h-3.5 shrink-0" />
              <span>{lang === 'vi' ? 'Dọc' : 'Port'}</span>
            </button>
            <button
              type="button"
              onClick={() => applyAspect('1:1')}
              className={`py-1.5 px-1 text-[11px] rounded inline-flex items-center justify-center gap-1 transition-colors ${
                params.crop.aspect === '1:1'
                  ? 'bg-[#2e333c] text-[#f0b44c] font-medium'
                  : 'bg-[#202328] text-[#cfd5df] hover:bg-[#2a2e35]'
              }`}
              title={lang === 'vi' ? 'Chuyển sang khung ảnh vuông (1:1)' : 'Square (1:1)'}
            >
              <Square className="w-3 h-3 shrink-0" />
              <span>{lang === 'vi' ? 'Vuông' : 'Square'}</span>
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center gap-1 flex-wrap">
              {(['free', 'original', '1:1'] as CropAspectKey[]).map((ar) => (
                <button
                  key={ar}
                  type="button"
                  onClick={() => applyAspect(ar)}
                  className={`px-2 py-1 text-[11px] rounded transition-colors ${
                    params.crop.aspect === ar
                      ? 'bg-[#2e333c] text-[#eceef1]'
                      : 'bg-[#202328] text-[#9aa2af] hover:text-[#eceef1]'
                  }`}
                >
                  {ar === 'free'
                    ? lang === 'vi'
                      ? 'Tự do'
                      : 'Free'
                    : ar === 'original'
                      ? lang === 'vi'
                        ? 'Gốc'
                        : 'Orig'
                      : ar}
                </button>
              ))}
              <button
                type="button"
                onClick={flipCropOrientation}
                className="px-2 py-1 text-[11px] rounded inline-flex items-center gap-1 bg-[#202328] hover:bg-[#2a2e35] text-[#cfd5df] ml-auto"
                title={lang === 'vi' ? 'Đảo chiều Dọc ↔ Ngang' : 'Swap orientation'}
              >
                <ArrowLeftRight className="w-3 h-3" />
                <span>{lang === 'vi' ? 'Đảo' : 'Swap'}</span>
              </button>
            </div>

            <div className="space-y-1">
              <span className="text-[10px] text-[#7c8492] block">
                {lang === 'vi' ? 'Tỷ lệ ngang' : 'Landscape'}
              </span>
              <div className="grid grid-cols-4 gap-1">
                {LANDSCAPE_ASPECTS.map((ar) => (
                  <button
                    key={ar}
                    type="button"
                    onClick={() => applyAspect(ar)}
                    className={`py-1 text-[11px] rounded transition-colors ${
                      params.crop.aspect === ar
                        ? 'bg-[#2e333c] text-[#f0b44c] font-medium'
                        : 'bg-[#202328] text-[#9aa2af] hover:text-[#eceef1]'
                    }`}
                  >
                    {ar}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <span className="text-[10px] text-[#7c8492] block">
                {lang === 'vi' ? 'Tỷ lệ dọc' : 'Portrait'}
              </span>
              <div className="grid grid-cols-4 gap-1">
                {PORTRAIT_ASPECTS.map((ar) => (
                  <button
                    key={ar}
                    type="button"
                    onClick={() => applyAspect(ar)}
                    className={`py-1 text-[11px] rounded transition-colors ${
                      params.crop.aspect === ar
                        ? 'bg-[#2e333c] text-[#f0b44c] font-medium'
                        : 'bg-[#202328] text-[#9aa2af] hover:text-[#eceef1]'
                    }`}
                  >
                    {ar}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {selectedCount > 1 && onApplyCropToSelected && (
            <button
              type="button"
              onClick={onApplyCropToSelected}
              className="w-full py-1.5 inline-flex items-center justify-center gap-1.5 text-[11px] font-medium rounded bg-[#2a241b] hover:bg-[#362d20] border border-[#4d3c23] text-[#f0b44c] transition-colors"
            >
              <CopyCheck className="w-3.5 h-3.5 shrink-0" />
              <span>
                {lang === 'vi'
                  ? `Áp dụng cắt cho ${selectedCount} ảnh đã chọn`
                  : `Apply crop to ${selectedCount} selected`}
              </span>
            </button>
          )}

          <SliderRow
            label={lang === 'vi' ? 'Căn thẳng (Straighten)' : 'Straighten'}
            value={params.crop.straighten}
            min={-45}
            max={45}
            step={0.5}
            formatValue={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}°`}
            onChange={(v, c) =>
              patch({ crop: { ...params.crop, straighten: v } }, 'Straighten', c)
            }
          />

          <div className="grid grid-cols-4 gap-1.5 pt-1">
            <button
              type="button"
              onClick={() =>
                patch(
                  {
                    crop: {
                      ...params.crop,
                      rotate: (((params.crop.rotate + 270) % 360) as 0 | 90 | 180 | 270),
                    },
                  },
                  'Rotate Left',
                  true
                )
              }
              className="py-1.5 flex items-center justify-center rounded bg-[#202328] hover:bg-[#2a2e35] text-[#cfd5df]"
              title={lang === 'vi' ? 'Xoay trái 90°' : 'Rotate Left'}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                patch(
                  {
                    crop: {
                      ...params.crop,
                      rotate: (((params.crop.rotate + 90) % 360) as 0 | 90 | 180 | 270),
                    },
                  },
                  'Rotate Right',
                  true
                )
              }
              className="py-1.5 flex items-center justify-center rounded bg-[#202328] hover:bg-[#2a2e35] text-[#cfd5df]"
              title={lang === 'vi' ? 'Xoay phải 90°' : 'Rotate Right'}
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                patch(
                  { crop: { ...params.crop, flipH: !params.crop.flipH } },
                  'Flip Horizontal',
                  true
                )
              }
              className={`py-1.5 flex items-center justify-center rounded transition-colors ${
                params.crop.flipH
                  ? 'bg-[#2f3540] text-[#f0b44c]'
                  : 'bg-[#202328] hover:bg-[#2a2e35] text-[#cfd5df]'
              }`}
              title={lang === 'vi' ? 'Lật ngang' : 'Flip Horizontal'}
            >
              <FlipHorizontal2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                patch(
                  { crop: { ...params.crop, flipV: !params.crop.flipV } },
                  'Flip Vertical',
                  true
                )
              }
              className={`py-1.5 flex items-center justify-center rounded transition-colors ${
                params.crop.flipV
                  ? 'bg-[#2f3540] text-[#f0b44c]'
                  : 'bg-[#202328] hover:bg-[#2a2e35] text-[#cfd5df]'
              }`}
              title={lang === 'vi' ? 'Lật dọc' : 'Flip Vertical'}
            >
              <FlipVertical2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </AccordionSection>
      </div>

      {/* Bottom Sticky Batch Action Bar */}
      <div className="shrink-0 p-2.5 border-t border-[#2b2f36] bg-[#141619] space-y-2">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <label className="flex items-center gap-2 cursor-pointer text-[#b8bfca]">
            <button
              type="button"
              role="switch"
              aria-checked={autoSync}
              onClick={onToggleAutoSync}
              className={`relative w-8 h-4 rounded-full transition-colors ${
                autoSync ? 'bg-[#d9922a]' : 'bg-[#2f343d]'
              }`}
            >
              <span
                className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform ${
                  autoSync ? 'left-4.5' : 'left-0.5'
                }`}
              />
            </button>
            <span>Auto Sync</span>
          </label>
          <button
            type="button"
            onClick={onResetAll}
            className="text-[11px] text-[#9aa2af] hover:text-[#eceef1] transition-colors"
          >
            {lang === 'vi' ? 'Khôi phục gốc' : 'Reset All'}
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={onCopy}
            className="py-1.5 inline-flex items-center justify-center gap-1 text-[11px] font-medium rounded bg-[#22252b] hover:bg-[#2c3038] text-[#dfe3ea] transition-colors"
          >
            <Copy className="w-3 h-3" />
            <span>{lang === 'vi' ? 'Sao chép' : 'Copy'}</span>
          </button>
          <button
            type="button"
            disabled={!hasClipboard}
            onClick={onPaste}
            className={`py-1.5 inline-flex items-center justify-center gap-1 text-[11px] font-medium rounded transition-colors ${
              hasClipboard
                ? 'bg-[#22252b] hover:bg-[#2c3038] text-[#dfe3ea]'
                : 'bg-[#1c1e22] text-[#555c69] cursor-not-allowed'
            }`}
          >
            <ClipboardPaste className="w-3 h-3" />
            <span>{lang === 'vi' ? 'Dán' : 'Paste'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenSync}
            disabled={selectedCount < 2}
            className={`py-1.5 inline-flex items-center justify-center gap-1 text-[11px] font-semibold rounded transition-colors ${
              selectedCount >= 2
                ? 'bg-[#d9922a] hover:bg-[#e5a13d] text-[#111214]'
                : 'bg-[#1c1e22] text-[#555c69] cursor-not-allowed'
            }`}
          >
            <RefreshCw className="w-3 h-3" />
            <span>{lang === 'vi' ? 'Đồng bộ' : 'Sync'}</span>
          </button>
        </div>
      </div>
    </aside>
  );
};
