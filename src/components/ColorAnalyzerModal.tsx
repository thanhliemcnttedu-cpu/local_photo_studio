import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  ClipboardCopy,
  Code2,
  Copy,
  FileText,
  ImagePlus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  ColorAnalysisResult,
  analyzeReferenceImageData,
  computeMatchedColorParams,
  extractAnalysisImageData,
  formatColorFormulaJson,
  formatColorFormulaText,
} from '../core/colorAnalyzer';
import {
  HSL_KEYS,
  HSL_LABELS,
  createDefaultParams,
  mergePartialParams,
  uid,
} from '../core/defaults';
import { imageWorkerClient } from '../core/workerClient';
import { EditParams, PhotoItem, SavedReferenceLook, SyncGroups } from '../types/editor';

const KEY_ANALYZER_PREFS = 'lpsp_analyzer_prefs_v1';

interface ColorAnalyzerModalProps {
  photos: PhotoItem[];
  activePhoto: PhotoItem | null;
  selectedCount: number;
  savedLooks: SavedReferenceLook[];
  lang: 'vi' | 'en';
  onClose: () => void;
  onApplyParams: (params: EditParams, groups: SyncGroups, sourceName: string, applyToSelected: boolean) => void;
  onCopyToClipboard: (params: EditParams, groups: SyncGroups, sourceName: string) => void;
  onSaveAsPreset: (name: string, params: EditParams, groups: SyncGroups, moodLabel: string) => void;
  onSaveReferenceLook: (look: SavedReferenceLook) => void;
  onDeleteReferenceLook: (id: string) => void;
  onNotify: (msg: string) => void;
}

const COLOR_ANALYZER_GROUPS: (keyof SyncGroups)[] = [
  'whiteBalance',
  'light',
  'color',
  'grading',
  'hsl',
  'curves',
];

const GROUP_SHORT_LABELS: Record<keyof SyncGroups, { vi: string; en: string }> = {
  whiteBalance: { vi: 'Cân bằng trắng', en: 'White Balance' },
  light: { vi: 'Ánh sáng & Tương phản', en: 'Light & Contrast' },
  color: { vi: 'Màu sắc (Vib / Sat)', en: 'Color (Vib / Sat)' },
  grading: { vi: 'Phân màu 3 vùng (Grading)', en: 'Color Grading' },
  hsl: { vi: 'Trộn màu HSL (8 dải)', en: 'HSL Mixer' },
  curves: { vi: 'Đường cong sắc độ (Curve)', en: 'Tone Curve' },
  detail: { vi: 'Chi tiết', en: 'Detail' },
  crop: { vi: 'Cắt & xoay', en: 'Crop' },
  masks: { vi: 'Mặt nạ', en: 'Masks' },
};

function loadImgElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = src;
  });
}

function createInitialGroups(): SyncGroups {
  return {
    whiteBalance: true,
    light: true,
    color: true,
    hsl: true,
    grading: true,
    curves: true,
    detail: false,
    crop: false,
    masks: false,
  };
}

function makeThumbnailDataUrl(src: string): Promise<string> {
  return loadImgElement(src)
    .then((img) => {
      const c = document.createElement('canvas');
      const maxEdge = 160;
      const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      c.width = Math.max(24, Math.round((img.naturalWidth || 100) * scale));
      c.height = Math.max(24, Math.round((img.naturalHeight || 100) * scale));
      const ctx = c.getContext('2d');
      ctx?.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.72);
    })
    .catch(() => '');
}

function loadAnalyzerPrefs(): { mode: 'relative' | 'absolute'; strength: number; groups: SyncGroups } {
  try {
    const raw = localStorage.getItem(KEY_ANALYZER_PREFS);
    if (!raw) return { mode: 'relative', strength: 85, groups: createInitialGroups() };
    const p = JSON.parse(raw) as Partial<{ mode: 'relative' | 'absolute'; strength: number; groups: SyncGroups }>;
    return {
      mode: p.mode === 'absolute' ? 'absolute' : 'relative',
      strength: typeof p.strength === 'number' ? p.strength : 85,
      groups: p.groups ? { ...createInitialGroups(), ...p.groups } : createInitialGroups(),
    };
  } catch {
    return { mode: 'relative', strength: 85, groups: createInitialGroups() };
  }
}

export const ColorAnalyzerModal: React.FC<ColorAnalyzerModalProps> = ({
  photos,
  activePhoto,
  selectedCount,
  savedLooks,
  lang,
  onClose,
  onApplyParams,
  onCopyToClipboard,
  onSaveAsPreset,
  onSaveReferenceLook,
  onDeleteReferenceLook,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeSampleRef = useRef<ImageData | null>(null);
  const refObjectUrlRef = useRef<string | null>(null);
  const previewSeqRef = useRef(0);

  const initPrefs = useMemo(() => loadAnalyzerPrefs(), []);

  const [refSrc, setRefSrc] = useState<string | null>(null);
  const [refName, setRefName] = useState<string>('');
  const [refSelectedId, setRefSelectedId] = useState<string | null>(null);
  const [activeLookId, setActiveLookId] = useState<string | null>(null);
  const [refAnalysis, setRefAnalysis] = useState<ColorAnalysisResult | null>(null);
  const [targetAnalysis, setTargetAnalysis] = useState<ColorAnalysisResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const [mode, setMode] = useState<'relative' | 'absolute'>(initPrefs.mode);
  const [strength, setStrength] = useState<number>(initPrefs.strength);
  const [groups, setGroups] = useState<SyncGroups>(initPrefs.groups);
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const [applyToSelected, setApplyToSelected] = useState<boolean>(selectedCount > 1);
  const [presetNameInput, setPresetNameInput] = useState('');
  const [showPresetInput, setShowPresetInput] = useState(false);
  const [saveTargetKind, setSaveTargetKind] = useState<'look' | 'preset'>('look');

  // Persist user's last analyzer mode/strength/groups automatically
  useEffect(() => {
    try {
      localStorage.setItem(KEY_ANALYZER_PREFS, JSON.stringify({ mode, strength, groups }));
    } catch {
      // ignore
    }
  }, [groups, mode, strength]);

  // Clean up local reference object URL when unmounting
  useEffect(() => {
    return () => {
      if (refObjectUrlRef.current) {
        URL.revokeObjectURL(refObjectUrlRef.current);
      }
    };
  }, []);

  // Analyze currently active photo once so Relative Color Match & Live Preview work instantaneously
  useEffect(() => {
    if (!activePhoto) {
      activeSampleRef.current = null;
      setTargetAnalysis(null);
      return;
    }
    let cancelled = false;
    loadImgElement(activePhoto.src)
      .then((img) => {
        if (cancelled) return;
        const small = extractAnalysisImageData(img, 180);
        if (small) {
          setTargetAnalysis(analyzeReferenceImageData(small, activePhoto.name));
        }
        const previewData = extractAnalysisImageData(img, 380);
        activeSampleRef.current = previewData;
      })
      .catch(() => {
        if (!cancelled) {
          activeSampleRef.current = null;
          setTargetAnalysis(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activePhoto?.id, activePhoto?.src, activePhoto?.name]);

  // Run reference analysis whenever a photo source is picked
  const analyzeSource = useCallback(
    async (src: string, name: string, libraryId: string | null) => {
      setAnalyzing(true);
      setRefSrc(src);
      setRefName(name);
      setRefSelectedId(libraryId);
      try {
        const img = await loadImgElement(src);
        const sample = extractAnalysisImageData(img, 200);
        if (!sample) throw new Error('Cannot extract pixel data');
        const result = analyzeReferenceImageData(sample, name);
        setRefAnalysis(result);
        setPresetNameInput(
          lang === 'vi'
            ? `Màu từ ${name.replace(/\.[^.]+$/, '').slice(0, 22)}`
            : `Look: ${name.replace(/\.[^.]+$/, '').slice(0, 22)}`
        );
      } catch {
        onNotify(lang === 'vi' ? 'Không thể phân tích ảnh mẫu này.' : 'Could not analyze reference image.');
        setRefAnalysis(null);
      } finally {
        setAnalyzing(false);
      }
    },
    [lang, onNotify]
  );

  const loadSavedLook = useCallback(
    (look: SavedReferenceLook) => {
      try {
        const parsed = JSON.parse(look.analysisJson) as ColorAnalysisResult;
        setActiveLookId(look.id);
        setRefSelectedId(null);
        setRefSrc(look.thumbnailDataUrl || null);
        setRefName(look.sourceName);
        setRefAnalysis(parsed);
        setMode(look.mode);
        setStrength(look.strength);
        setGroups({ ...createInitialGroups(), ...look.groups });
        setPresetNameInput(look.name);
        onNotify(
          lang === 'vi' ? `Đã tải mẫu màu "${look.name}".` : `Loaded color look "${look.name}".`
        );
      } catch {
        onNotify(lang === 'vi' ? 'Không thể đọc mẫu màu đã lưu.' : 'Failed to load saved look.');
      }
    },
    [lang, onNotify]
  );

  // Pick a default library photo other than activePhoto if available so modal feels immediately alive
  useEffect(() => {
    if (refSrc || refAnalysis || photos.length === 0) return;
    if (savedLooks.length > 0) {
      loadSavedLook(savedLooks[0]);
      return;
    }
    const candidate = photos.find((p) => p.id !== activePhoto?.id) || photos[0];
    if (candidate) {
      void analyzeSource(candidate.src, candidate.name, candidate.id);
    }
  }, [activePhoto?.id, analyzeSource, loadSavedLook, photos, refAnalysis, refSrc, savedLooks]);

  const handleUploadFile = useCallback(
    (file: File | undefined) => {
      if (!file || !file.type.startsWith('image/')) return;
      if (refObjectUrlRef.current) {
        URL.revokeObjectURL(refObjectUrlRef.current);
      }
      const url = URL.createObjectURL(file);
      refObjectUrlRef.current = url;
      void analyzeSource(url, file.name, null);
    },
    [analyzeSource]
  );

  // Computed matched EditParams reflecting current mode + strength
  const matchedParams = useMemo(() => {
    if (!refAnalysis) return null;
    return computeMatchedColorParams(
      refAnalysis,
      targetAnalysis,
      strength,
      activePhoto ? mode : 'absolute'
    );
  }, [activePhoto, mode, refAnalysis, strength, targetAnalysis]);

  // Filtered params containing only checked groups (for preview / copy / apply)
  const scopedParams = useMemo(() => {
    if (!matchedParams) return null;
    return mergePartialParams(createDefaultParams(), matchedParams, groups);
  }, [groups, matchedParams]);

  // Render live miniature preview of activePhoto with matched color params applied
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    const srcData = activeSampleRef.current;
    if (!canvas || !srcData || !scopedParams) return;

    const seq = ++previewSeqRef.current;
    const copy = new ImageData(new Uint8ClampedArray(srcData.data), srcData.width, srcData.height);

    void imageWorkerClient
      .processAsync(copy, scopedParams, { skipGrain: true })
      .then((processed) => {
        if (seq !== previewSeqRef.current || !previewCanvasRef.current) return;
        const c = previewCanvasRef.current;
        c.width = processed.width;
        c.height = processed.height;
        const ctx = c.getContext('2d');
        ctx?.putImageData(processed, 0, 0);
      });
  }, [scopedParams, targetAnalysis]);

  const handleCopyHex = (hex: string) => {
    void navigator.clipboard?.writeText(hex);
    setCopiedHex(hex);
    onNotify(lang === 'vi' ? `Đã sao chép mã màu ${hex}` : `Copied ${hex}`);
    window.setTimeout(() => setCopiedHex(null), 1400);
  };

  const handleCopyText = () => {
    if (!refAnalysis || !matchedParams) return;
    const text = formatColorFormulaText(refAnalysis, matchedParams, groups, lang);
    void navigator.clipboard?.writeText(text);
    onNotify(lang === 'vi' ? 'Đã sao chép công thức màu (dạng văn bản).' : 'Copied color recipe text.');
  };

  const handleCopyJson = () => {
    if (!refAnalysis || !matchedParams) return;
    const json = formatColorFormulaJson(refAnalysis, matchedParams, groups);
    void navigator.clipboard?.writeText(json);
    onNotify(lang === 'vi' ? 'Đã sao chép thông số JSON.' : 'Copied color parameters JSON.');
  };

  const toggleGroup = (key: keyof SyncGroups) => {
    setGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const activeHslCount = matchedParams
    ? HSL_KEYS.filter(
        (k) =>
          Math.abs(matchedParams.hsl[k].hue) >= 2 ||
          Math.abs(matchedParams.hsl[k].saturation) >= 2 ||
          Math.abs(matchedParams.hsl[k].luminance) >= 2
      ).length
    : 0;

  const fmt = (n: number) => (n > 0 ? `+${n}` : `${n}`);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-4xl rounded-md bg-[#191c20] border border-[#30353e] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-4 py-3 border-b border-[#282c33] bg-[#16181c]">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 text-[#e5a13d] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-[13px] font-semibold text-[#eceef1] truncate">
                {lang === 'vi'
                  ? 'Phân tích màu ảnh mẫu & Sao chép thông số'
                  : 'Reference Color Analyzer & Copy Parameters'}
              </h3>
              <p className="text-[11px] text-[#8b93a1] truncate">
                {lang === 'vi'
                  ? 'Xử lý trực tiếp trên máy · Không tải ảnh lên mạng'
                  : '100% local offline pixel analysis · No uploads'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-[#8b93a1] hover:text-[#eceef1] hover:bg-[#24282e]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 text-[12px]">
          {/* Left Column: Reference Picker + Live Match Preview */}
          <div className="lg:col-span-5 space-y-3">
            {/* Hidden file input */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                handleUploadFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            {/* Saved Reference Color Looks (offline IndexedDB) */}
            {savedLooks.length > 0 && (
              <div className="rounded border border-[#2b2f36] bg-[#131518] p-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-[#e5a13d]">
                    {lang === 'vi'
                      ? `Mẫu màu ảnh mẫu đã lưu (${savedLooks.length})`
                      : `Saved Color Looks (${savedLooks.length})`}
                  </span>
                </div>
                <div className="flex items-stretch gap-1.5 overflow-x-auto pb-1">
                  {savedLooks.map((look) => {
                    const isSel = activeLookId === look.id;
                    return (
                      <div
                        key={look.id}
                        className={`group relative w-24 shrink-0 rounded border overflow-hidden cursor-pointer transition-colors ${
                          isSel
                            ? 'border-[#d9922a] bg-[#24201a]'
                            : 'border-[#292e36] bg-[#191c20] hover:border-[#414957]'
                        }`}
                        onClick={() => loadSavedLook(look)}
                      >
                        <div className="h-11 w-full bg-[#0e1012] overflow-hidden">
                          {look.thumbnailDataUrl && (
                            <img
                              src={look.thumbnailDataUrl}
                              alt={look.name}
                              className="w-full h-full object-cover"
                            />
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteReferenceLook(look.id);
                            if (activeLookId === look.id) setActiveLookId(null);
                          }}
                          className="absolute top-0.5 right-0.5 p-0.5 rounded bg-black/75 text-[#cfd5df] hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity"
                          title="Xóa mẫu"
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                        </button>
                        <div className="px-1 py-0.5 space-y-0.5">
                          <div className="text-[10px] font-medium text-[#eceef1] truncate">
                            {look.name}
                          </div>
                          <div className="flex items-center gap-0.5">
                            {look.paletteHex.slice(0, 5).map((hx) => (
                              <span
                                key={hx}
                                className="w-2.5 h-1.5 rounded-[1px]"
                                style={{ backgroundColor: hx }}
                              />
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Drop zone / Reference preview */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                handleUploadFile(e.dataTransfer.files?.[0]);
              }}
              className={`rounded border p-2.5 space-y-2 transition-colors ${
                isDragging
                  ? 'border-[#d9922a] bg-[#d9922a]/10'
                  : 'border-[#2b2f36] bg-[#131518]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#b8bfca] truncate">
                  {lang === 'vi' ? 'Ảnh mẫu tham chiếu' : 'Reference Photo'}
                </span>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-[#22252b] hover:bg-[#2d323a] text-[#eceef1] shrink-0"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-[#e5a13d]" />
                  <span>{lang === 'vi' ? 'Chọn từ máy…' : 'Browse…'}</span>
                </button>
              </div>

              {refSrc ? (
                <div className="relative rounded overflow-hidden bg-[#0e1012] aspect-[16/10] flex items-center justify-center border border-[#252930]">
                  <img
                    src={refSrc}
                    alt={refName}
                    className="w-full h-full object-contain"
                  />
                  <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 text-[10px] bg-black/70 text-[#eceef1] rounded-sm max-w-[90%] truncate">
                    {refName}
                  </span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full aspect-[16/10] rounded border border-dashed border-[#343943] flex flex-col items-center justify-center gap-1.5 text-[#8b93a1] hover:text-[#eceef1] hover:border-[#d9922a]"
                >
                  <ImagePlus className="w-5 h-5" />
                  <span className="text-[11px]">
                    {lang === 'vi' ? 'Kéo thả hoặc nhấn chọn ảnh mẫu' : 'Drop or pick a reference photo'}
                  </span>
                </button>
              )}

              {/* Library quick picker */}
              {photos.length > 0 && (
                <div className="space-y-1 pt-0.5">
                  <div className="text-[10px] text-[#78808e]">
                    {lang === 'vi' ? 'Hoặc chọn nhanh từ thư viện:' : 'Or pick from library:'}
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {photos.map((p) => {
                      const active = refSelectedId === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => void analyzeSource(p.src, p.name, p.id)}
                          title={p.name}
                          className={`relative w-12 h-9 shrink-0 rounded-sm overflow-hidden border transition-all ${
                            active
                              ? 'border-[#d9922a] ring-1 ring-[#d9922a]'
                              : 'border-[#2b2f36] opacity-75 hover:opacity-100'
                          }`}
                        >
                          <img src={p.src} alt={p.name} className="w-full h-full object-cover" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Live matched preview on active photo */}
            {activePhoto && (
              <div className="rounded border border-[#2b2f36] bg-[#131518] p-2.5 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#b8bfca] font-medium truncate">
                    {lang === 'vi' ? 'Xem trước trên ảnh đang mở' : 'Live match preview'}
                  </span>
                  <span className="font-mono tabular-nums text-[#e5a13d]">{strength}%</span>
                </div>
                <div className="relative rounded overflow-hidden bg-[#0e1012] aspect-[16/10] flex items-center justify-center border border-[#252930]">
                  <canvas
                    ref={previewCanvasRef}
                    className="max-w-full max-h-full object-contain"
                  />
                  <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 text-[10px] bg-black/70 text-[#f0b44c] rounded-sm max-w-[90%] truncate">
                    {activePhoto.name}
                  </span>
                </div>

                {/* Mode toggle & Strength slider */}
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded bg-[#0f1012] border border-[#262a31]">
                  <button
                    type="button"
                    onClick={() => setMode('relative')}
                    className={`py-1 text-[11px] font-medium rounded-sm transition-colors ${
                      mode === 'relative'
                        ? 'bg-[#2a2e35] text-[#eceef1]'
                        : 'text-[#8b93a1] hover:text-[#eceef1]'
                    }`}
                  >
                    {lang === 'vi' ? 'Khớp theo ảnh gốc' : 'Match Target'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('absolute')}
                    className={`py-1 text-[11px] font-medium rounded-sm transition-colors ${
                      mode === 'absolute'
                        ? 'bg-[#2a2e35] text-[#eceef1]'
                        : 'text-[#8b93a1] hover:text-[#eceef1]'
                    }`}
                  >
                    {lang === 'vi' ? 'Công thức ảnh mẫu' : 'Pure Recipe'}
                  </button>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-[#9aa2af]">
                    <span>{lang === 'vi' ? 'Cường độ áp dụng' : 'Strength'}</span>
                    <span className="font-mono tabular-nums text-[#dfe3ea]">{strength}%</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    step={5}
                    value={strength}
                    onChange={(e) => setStrength(Number(e.target.value))}
                    className="studio-slider"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Color Analysis Report + Parameter Checklist */}
          <div className="lg:col-span-7 space-y-3">
            {analyzing || !refAnalysis || !matchedParams ? (
              <div className="h-full min-h-[260px] rounded border border-[#2b2f36] bg-[#131518] flex items-center justify-center text-[#8b93a1]">
                {analyzing
                  ? lang === 'vi'
                    ? 'Đang phân tích phổ màu ảnh mẫu…'
                    : 'Analyzing reference color profile…'
                  : lang === 'vi'
                    ? 'Hãy chọn một ảnh mẫu để bắt đầu phân tích.'
                    : 'Select a reference image to analyze.'}
              </div>
            ) : (
              <>
                {/* Mood & Lighting Summary */}
                <div className="rounded border border-[#2b2f36] bg-[#131518] p-3 space-y-2.5">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="space-y-0.5">
                      <div className="text-[11px] text-[#8b93a1]">
                        {lang === 'vi' ? 'Phong cách màu nhận diện' : 'Detected Look'}
                      </div>
                      <div className="text-[13px] font-semibold text-[#eceef1]">
                        {refAnalysis.moodTag[lang]} ·{' '}
                        <span className="text-[#e5a13d] font-medium">{refAnalysis.keyTag[lang]}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-[#cfd5df]">
                      <span>
                        {lang === 'vi' ? 'Ấm' : 'Warm'}:{' '}
                        <strong className={refAnalysis.warmth >= 0 ? 'text-[#f0b44c]' : 'text-[#6ba4e8]'}>
                          {fmt(refAnalysis.warmth)}
                        </strong>
                      </span>
                      <span>
                        {lang === 'vi' ? 'Bão hòa' : 'Sat'}:{' '}
                        <strong>{Math.round(refAnalysis.avgSat)}%</strong>
                      </span>
                      <span>
                        {lang === 'vi' ? 'Độ sáng' : 'Luma'}:{' '}
                        <strong>{Math.round(refAnalysis.avgLuma * 100)}%</strong>
                      </span>
                    </div>
                  </div>

                  {/* Dominant 6 Color Palette */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-[#8b93a1]">
                      <span>
                        {lang === 'vi'
                          ? 'Bảng màu chủ đạo (nhấn để copy mã HEX)'
                          : 'Dominant palette (click to copy HEX)'}
                      </span>
                    </div>
                    <div className="grid grid-cols-6 gap-1.5">
                      {refAnalysis.palette.map((sw) => (
                        <button
                          key={sw.hex}
                          type="button"
                          onClick={() => handleCopyHex(sw.hex)}
                          className="group text-left rounded overflow-hidden border border-[#2b2f36] hover:border-[#d9922a] transition-colors bg-[#191c20]"
                          title={`Copy ${sw.hex} (${sw.percent}%)`}
                        >
                          <div
                            className="h-8 w-full flex items-center justify-center"
                            style={{ backgroundColor: sw.hex }}
                          >
                            {copiedHex === sw.hex && (
                              <Check className="w-3.5 h-3.5 text-white drop-shadow" />
                            )}
                          </div>
                          <div className="px-1 py-0.5 leading-tight">
                            <div className="text-[10px] font-mono tabular-nums text-[#dfe3ea] truncate">
                              {sw.hex}
                            </div>
                            <div className="text-[9px] font-mono tabular-nums text-[#7c8492]">
                              {sw.percent}%
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 3-Way Tonal Zones (Shadows / Midtones / Highlights) */}
                  <div className="grid grid-cols-3 gap-2 pt-1 border-t border-[#22262c]">
                    {(
                      [
                        { key: 'shadows', label: lang === 'vi' ? 'Vùng tối' : 'Shadows' },
                        { key: 'midtones', label: lang === 'vi' ? 'Trung gian' : 'Midtones' },
                        { key: 'highlights', label: lang === 'vi' ? 'Vùng sáng' : 'Highlights' },
                      ] as const
                    ).map(({ key, label }) => {
                      const z = refAnalysis.zones[key];
                      return (
                        <div key={key} className="flex items-center gap-2 bg-[#181b20] rounded px-2 py-1.5 border border-[#252930]">
                          <span
                            className="w-4 h-4 rounded-full shrink-0 border border-white/25"
                            style={{ backgroundColor: z.hex }}
                          />
                          <div className="min-w-0 leading-tight">
                            <div className="text-[10px] text-[#9aa2af] truncate">{label}</div>
                            <div className="text-[10px] font-mono tabular-nums text-[#dfe3ea]">
                              {z.pixelShare}% · H{z.hue}°
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Extracted Parameters Checklist */}
                <div className="rounded border border-[#2b2f36] bg-[#131518] p-3 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[#dfe3ea]">
                      {lang === 'vi' ? 'Nhóm thông số màu trích xuất' : 'Extracted color parameters'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const allOn = COLOR_ANALYZER_GROUPS.every((k) => groups[k]);
                        const next = { ...groups };
                        for (const k of COLOR_ANALYZER_GROUPS) next[k] = !allOn;
                        setGroups(next);
                      }}
                      className="text-[#e5a13d] hover:underline"
                    >
                      {COLOR_ANALYZER_GROUPS.every((k) => groups[k])
                        ? lang === 'vi'
                          ? 'Bỏ chọn tất cả'
                          : 'Clear all'
                        : lang === 'vi'
                          ? 'Chọn tất cả'
                          : 'Select all'}
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {COLOR_ANALYZER_GROUPS.map((gKey) => {
                      let summary = '';
                      if (gKey === 'whiteBalance') {
                        summary = `Temp ${fmt(matchedParams.temperature)} · Tint ${fmt(matchedParams.tint)}`;
                      } else if (gKey === 'light') {
                        summary = `EV ${fmt(matchedParams.exposure)} · Ctr ${fmt(matchedParams.contrast)} · H ${fmt(matchedParams.highlights)} · S ${fmt(matchedParams.shadows)}`;
                      } else if (gKey === 'color') {
                        summary = `Vib ${fmt(matchedParams.vibrance)} · Sat ${fmt(matchedParams.saturation)}`;
                      } else if (gKey === 'grading') {
                        const g = matchedParams.grading;
                        summary = `Sh S${g.shadows.saturation} · Mid S${g.midtones.saturation} · Hi S${g.highlights.saturation}`;
                      } else if (gKey === 'hsl') {
                        summary =
                          activeHslCount > 0
                            ? `${activeHslCount} ${lang === 'vi' ? 'kênh màu' : 'channels'} (` +
                              HSL_KEYS.filter(
                                (k) =>
                                  Math.abs(matchedParams.hsl[k].hue) >= 2 ||
                                  Math.abs(matchedParams.hsl[k].saturation) >= 2
                              )
                                .slice(0, 3)
                                .map((k) => HSL_LABELS[k][lang])
                                .join(', ') +
                              (activeHslCount > 3 ? '…' : '') +
                              ')'
                            : lang === 'vi'
                              ? 'Giữ nguyên'
                              : 'Neutral';
                      } else if (gKey === 'curves') {
                        summary = `${matchedParams.curves.rgb.length} ${lang === 'vi' ? 'điểm cong RGB' : 'RGB points'}`;
                      }

                      return (
                        <label
                          key={gKey}
                          className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border cursor-pointer transition-colors ${
                            groups[gKey]
                              ? 'bg-[#1c2026] border-[#343a45] text-[#eceef1]'
                              : 'bg-[#15171b] border-[#22262c] text-[#7c8492]'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={groups[gKey]}
                              onChange={() => toggleGroup(gKey)}
                              className="accent-[#d9922a] shrink-0"
                            />
                            <span className="truncate font-medium">
                              {GROUP_SHORT_LABELS[gKey][lang]}
                            </span>
                          </span>
                          <span className="font-mono tabular-nums text-[10px] text-[#9aa2af] shrink-0">
                            {summary}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Quick Save as Reference Look OR Preset Inline Input */}
                {showPresetInput && (
                  <div className="flex items-center gap-2 rounded border border-[#d9922a]/50 bg-[#1a1d22] p-2">
                    <span className="text-[10px] font-medium text-[#e5a13d] shrink-0">
                      {saveTargetKind === 'look'
                        ? lang === 'vi'
                          ? 'Tên mẫu màu:'
                          : 'Look name:'
                        : 'Preset:'}
                    </span>
                    <input
                      type="text"
                      value={presetNameInput}
                      onChange={(e) => setPresetNameInput(e.target.value)}
                      placeholder={lang === 'vi' ? 'Nhập tên để lưu…' : 'Enter name…'}
                      className="flex-1 px-2.5 py-1 rounded bg-[#111316] border border-[#2b2f36] text-[#eceef1] focus:outline-none focus:border-[#d9922a]"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const clean = presetNameInput.trim();
                        if (!clean || !matchedParams || !refAnalysis) return;
                        if (saveTargetKind === 'look') {
                          const thumb = refSrc ? await makeThumbnailDataUrl(refSrc) : '';
                          const look: SavedReferenceLook = {
                            id: uid('look'),
                            name: clean,
                            sourceName: refAnalysis.sourceName,
                            thumbnailDataUrl: thumb,
                            moodLabel: refAnalysis.moodTag[lang],
                            paletteHex: refAnalysis.palette.map((s) => s.hex),
                            mode,
                            strength,
                            groups: { ...groups },
                            analysisJson: JSON.stringify(refAnalysis),
                            params: matchedParams,
                            createdAt: Date.now(),
                          };
                          onSaveReferenceLook(look);
                          setActiveLookId(look.id);
                        } else {
                          onSaveAsPreset(clean, matchedParams, groups, refAnalysis.moodTag[lang]);
                        }
                        setShowPresetInput(false);
                      }}
                      className="px-3 py-1 rounded bg-[#d9922a] hover:bg-[#e5a13d] text-[#111214] font-semibold"
                    >
                      {lang === 'vi' ? 'Lưu' : 'Save'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowPresetInput(false)}
                      className="px-2 py-1 rounded text-[#9aa2af] hover:text-[#eceef1]"
                    >
                      {lang === 'vi' ? 'Hủy' : 'Cancel'}
                    </button>
                  </div>
                )}

                {/* Copy Helpers Row */}
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onCopyToClipboard(matchedParams, groups, refAnalysis.sourceName)}
                    className="py-1.5 inline-flex items-center justify-center gap-1.5 rounded bg-[#22252b] hover:bg-[#2d323a] text-[#eceef1] font-medium transition-colors"
                  >
                    <ClipboardCopy className="w-3.5 h-3.5 text-[#e5a13d]" />
                    <span className="truncate">
                      {lang === 'vi' ? 'Chép để dán (Ctrl+V)' : 'Copy to App'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyText}
                    className="py-1.5 inline-flex items-center justify-center gap-1.5 rounded bg-[#22252b] hover:bg-[#2d323a] text-[#dfe3ea] transition-colors"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span className="truncate">{lang === 'vi' ? 'Copy Text' : 'Copy Text'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyJson}
                    className="py-1.5 inline-flex items-center justify-center gap-1.5 rounded bg-[#22252b] hover:bg-[#2d323a] text-[#dfe3ea] transition-colors"
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    <span className="truncate">Copy JSON</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="shrink-0 flex items-center justify-between flex-wrap gap-2 px-4 py-3 border-t border-[#282c33] bg-[#16181c] text-[12px]">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={!matchedParams || !refAnalysis}
              onClick={() => {
                setSaveTargetKind('look');
                setShowPresetInput(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#22252b] hover:bg-[#2c3038] border border-[#343a45] text-[#eceef1] disabled:opacity-40"
            >
              <BookmarkPlus className="w-3.5 h-3.5 text-[#e5a13d]" />
              <span>{lang === 'vi' ? 'Lưu mẫu màu' : 'Save Color Look'}</span>
            </button>
            <button
              type="button"
              disabled={!matchedParams}
              onClick={() => {
                setSaveTargetKind('preset');
                setShowPresetInput(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#22252b] hover:bg-[#2c3038] text-[#dfe3ea] disabled:opacity-40"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#e5a13d]" />
              <span>{lang === 'vi' ? 'Lưu thành Preset' : 'Save Preset'}</span>
            </button>

            {selectedCount > 1 && (
              <label className="flex items-center gap-1.5 text-[11px] text-[#b8bfca] cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyToSelected}
                  onChange={(e) => setApplyToSelected(e.target.checked)}
                  className="accent-[#d9922a]"
                />
                <span>
                  {lang === 'vi'
                    ? `Áp dụng cho cả ${selectedCount} ảnh đang chọn`
                    : `Apply to all ${selectedCount} selected`}
                </span>
              </label>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded bg-[#22252b] hover:bg-[#2c3038] text-[#cfd5df]"
            >
              {lang === 'vi' ? 'Đóng' : 'Close'}
            </button>
            <button
              type="button"
              disabled={!matchedParams || !activePhoto}
              onClick={() => {
                if (!matchedParams || !refAnalysis) return;
                onApplyParams(matchedParams, groups, refAnalysis.sourceName, applyToSelected);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-[#d9922a] hover:bg-[#e5a13d] text-[#111214] font-semibold disabled:opacity-40"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>
                {lang === 'vi'
                  ? applyToSelected && selectedCount > 1
                    ? `Áp dụng màu (${selectedCount} ảnh)`
                    : 'Áp dụng màu ngay'
                  : applyToSelected && selectedCount > 1
                    ? `Apply Color (${selectedCount})`
                    : 'Apply Color'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
