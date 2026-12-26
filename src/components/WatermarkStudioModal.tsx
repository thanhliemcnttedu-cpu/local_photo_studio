import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  FolderOpen,
  ImagePlus,
  Move,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Stamp,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import { renderEditedCanvas } from '../core/colorEngine';
import { uid } from '../core/defaults';
import {
  ExportDirectoryHandle,
  pickExportDirectory,
} from '../core/imageEncoders';
import {
  RenderedLayerBox,
  STAMP_FONT_OPTIONS,
  createDefaultLogoLayer,
  createDefaultStampConfig,
  createDefaultTextLayer,
  renderStampLayersToCanvas,
} from '../core/watermark';
import {
  ExportFormat,
  PhotoItem,
  StampAnchor,
  StampConfig,
  StampLayer,
  StampPositionOverride,
  StampTemplate,
  StampTextStyle,
} from '../types/editor';

export interface StampExportOptions {
  scope: 'single' | 'selected' | 'all';
  singlePhotoId?: string;
  format: ExportFormat;
  mode: 'folder' | 'zip' | 'individual';
  autoCreateSubfolder: boolean;
  folderName: string;
  ultraSharp: boolean;
  dirHandle?: ExportDirectoryHandle | null;
}

interface WatermarkStudioModalProps {
  photos: PhotoItem[];
  targetPhotos: PhotoItem[];
  initialConfig: StampConfig;
  templates: StampTemplate[];
  lang: 'vi' | 'en';
  onClose: () => void;
  onSaveConfig: (config: StampConfig) => void;
  onSaveTemplates: (templates: StampTemplate[]) => void;
  onExportWithStamp: (config: StampConfig, options: StampExportOptions) => void;
  onNotify: (msg: string) => void;
}

const NINE_GRID: StampAnchor[] = [
  'topLeft',
  'topCenter',
  'topRight',
  'middleLeft',
  'center',
  'middleRight',
  'bottomLeft',
  'bottomCenter',
  'bottomRight',
];

const TEXT_STYLE_LABELS: Record<StampTextStyle, { vi: string; en: string }> = {
  outlineOnly: { vi: 'Chữ trong suốt, chỉ có viền', en: 'Transparent Outline' },
  solidShadow: { vi: 'Chữ đặc có bóng đổ', en: 'Solid + Shadow' },
  solidOutline: { vi: 'Chữ đặc có viền', en: 'Solid + Outline' },
  pressBadge: { vi: 'Chữ nền hộp mờ (nhà báo)', en: 'Press Badge Box' },
};

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load error'));
    img.src = src;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Read failed'));
    reader.readAsDataURL(file);
  });
}

export const WatermarkStudioModal: React.FC<WatermarkStudioModalProps> = ({
  photos,
  targetPhotos,
  initialConfig,
  templates,
  lang,
  onClose,
  onSaveConfig,
  onSaveTemplates,
  onExportWithStamp,
  onNotify,
}) => {
  const previewList = targetPhotos.length > 0 ? targetPhotos : photos;
  const [previewIdx, setPreviewIdx] = useState(0);
  const currentPhoto = previewList[previewIdx] || previewList[0] || null;

  const [config, setConfig] = useState<StampConfig>(() => ({
    ...initialConfig,
    layers: initialConfig.layers.map((l) => ({ ...l })),
    perPhotoPositions: { ...(initialConfig.perPhotoPositions || {}) },
  }));
  const [activeLayerId, setActiveLayerId] = useState<string | null>(
    initialConfig.layers[0]?.id || null
  );
  const [templateName, setTemplateName] = useState('');
  const [showTemplateSave, setShowTemplateSave] = useState(false);
  const [loadedTemplateId, setLoadedTemplateId] = useState<string | null>(null);

  // Explicit 1-photo or multi-photo batch export options
  const [exportScope, setExportScope] = useState<'single' | 'selected' | 'all'>(
    targetPhotos.length > 1 ? 'selected' : 'single'
  );
  const [exportFormat, setExportFormat] = useState<ExportFormat>('JPEG');
  const [exportMode, setExportMode] = useState<'folder' | 'zip' | 'individual'>(
    targetPhotos.length > 1 ? 'zip' : 'individual'
  );
  const [autoCreateSubfolder, setAutoCreateSubfolder] = useState(true);
  const [ultraSharp, setUltraSharp] = useState(true);
  const [dirHandle, setDirHandle] = useState<ExportDirectoryHandle | null>(null);

  const handlePickStampFolder = async () => {
    const res = await pickExportDirectory();
    if (res.status === 'ok' && res.handle) {
      setDirHandle(res.handle);
      setExportMode('folder');
      onNotify(
        lang === 'vi'
          ? `Đã chọn thư mục xuất: ${res.handle.name}`
          : `Export folder selected: ${res.handle.name}`
      );
    } else if (res.status === 'unsupported') {
      onNotify(
        lang === 'vi'
          ? 'Trình duyệt này sẽ tải gói ZIP có sẵn thư mục con riêng.'
          : 'This browser will export a ZIP with the subfolder structure.'
      );
    }
  };

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const replaceLogoInputRef = useRef<HTMLInputElement | null>(null);
  const importTplRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const logoImagesRef = useRef<Record<string, HTMLImageElement>>({});
  const [logoTick, setLogoTick] = useState(0);
  const [baseReadyTick, setBaseReadyTick] = useState(0);
  const [layerBoxes, setLayerBoxes] = useState<RenderedLayerBox[]>([]);
  const [canvasDim, setCanvasDim] = useState<{ w: number; h: number }>({ w: 1, h: 1 });

  const dragRef = useRef<{
    mode: 'move' | 'resize';
    layerId: string;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    startSize: number;
    boxW: number;
    boxH: number;
  } | null>(null);

  const activeLayer = useMemo(
    () => config.layers.find((l) => l.id === activeLayerId) || config.layers[0] || null,
    [activeLayerId, config.layers]
  );

  // Load current preview photo WITH its non-destructive color edits applied
  useEffect(() => {
    if (!currentPhoto) return;
    let cancelled = false;
    loadImg(currentPhoto.src)
      .then((img) => {
        if (cancelled) return;
        const c = renderEditedCanvas(img, currentPhoto.params, 1100, {
          applyCrop: true,
          skipGrain: true,
        });
        baseCanvasRef.current = c;
        setCanvasDim({ w: c.width, h: c.height });
        setBaseReadyTick((t) => t + 1);
      })
      .catch(() => {
        // ignore
      });
    return () => {
      cancelled = true;
    };
  }, [currentPhoto]);

  // Preload all logo images
  useEffect(() => {
    let cancelled = false;
    const loaders = config.layers
      .filter((l) => l.kind === 'logo' && l.logoDataUrl)
      .map(async (l) => {
        if (logoImagesRef.current[l.id]?.src === l.logoDataUrl) return;
        try {
          const img = await loadImg(l.logoDataUrl!);
          if (!cancelled) {
            logoImagesRef.current[l.id] = img;
          }
        } catch {
          // ignore broken logo
        }
      });
    Promise.all(loaders).then(() => {
      if (!cancelled) setLogoTick((t) => t + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [config.layers]);

  // Render preview canvas with all visible stamp layers
  useEffect(() => {
    const canvas = canvasRef.current;
    const base = baseCanvasRef.current;
    if (!canvas || !base) return;
    canvas.width = base.width;
    canvas.height = base.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(base, 0, 0);

    const overrides = currentPhoto ? config.perPhotoPositions[currentPhoto.id] : undefined;
    const boxes = renderStampLayersToCanvas(canvas, config.layers, logoImagesRef.current, overrides);
    setLayerBoxes(boxes);
  }, [baseReadyTick, config.layers, config.perPhotoPositions, currentPhoto, logoTick]);

  // Helper to update a layer (honoring autoRememberPerPhoto for position/size changes)
  const updateLayer = useCallback(
    (layerId: string, patch: Partial<StampLayer>, isPosOrSize = false) => {
      setConfig((prev) => {
        if (isPosOrSize && prev.autoRememberPerPhoto && currentPhoto) {
          const targetLayer = prev.layers.find((l) => l.id === layerId);
          if (!targetLayer) return prev;
          const existingOv = prev.perPhotoPositions[currentPhoto.id]?.[layerId];
          const nextOv: StampPositionOverride = {
            anchor: patch.anchor ?? existingOv?.anchor ?? targetLayer.anchor,
            x: patch.x ?? existingOv?.x ?? targetLayer.x,
            y: patch.y ?? existingOv?.y ?? targetLayer.y,
            sizePercent: patch.sizePercent ?? existingOv?.sizePercent ?? targetLayer.sizePercent,
          };
          return {
            ...prev,
            perPhotoPositions: {
              ...prev.perPhotoPositions,
              [currentPhoto.id]: {
                ...(prev.perPhotoPositions[currentPhoto.id] || {}),
                [layerId]: nextOv,
              },
            },
          };
        }

        return {
          ...prev,
          layers: prev.layers.map((l) => (l.id === layerId ? { ...l, ...patch } : l)),
        };
      });
    },
    [currentPhoto]
  );

  // Get effective position/size values for the active layer on the current photo
  const effectiveActive = useMemo(() => {
    if (!activeLayer) return null;
    const ov = currentPhoto ? config.perPhotoPositions[currentPhoto.id]?.[activeLayer.id] : undefined;
    return {
      anchor: ov?.anchor ?? activeLayer.anchor,
      x: ov?.x ?? activeLayer.x,
      y: ov?.y ?? activeLayer.y,
      sizePercent: ov?.sizePercent ?? activeLayer.sizePercent,
    };
  }, [activeLayer, config.perPhotoPositions, currentPhoto]);

  const handleAddText = () => {
    const next = createDefaultTextLayer(config.layers.filter((l) => l.kind === 'text').length + 1);
    next.y = Math.min(0.88, 0.2 + config.layers.length * 0.14);
    next.anchor = config.layers.length === 0 ? 'bottomCenter' : 'free';
    setConfig((prev) => ({ ...prev, enabled: true, layers: [...prev.layers, next] }));
    setActiveLayerId(next.id);
  };

  const handleAddLogos = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;

    const added: StampLayer[] = [];
    const baseCount = config.layers.filter((l) => l.kind === 'logo').length;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      try {
        const dataUrl = await readFileAsDataUrl(f);
        const layer = createDefaultLogoLayer(
          dataUrl,
          f.name.replace(/\.[^.]+$/, ''),
          baseCount + i + 1
        );
        added.push(layer);
      } catch {
        // skip
      }
    }
    if (added.length > 0) {
      setConfig((prev) => ({ ...prev, enabled: true, layers: [...prev.layers, ...added] }));
      setActiveLayerId(added[added.length - 1].id);
      onNotify(
        lang === 'vi' ? `Đã thêm ${added.length} logo.` : `Added ${added.length} logo(s).`
      );
    }
  };

  const handleReplaceActiveLogo = async (file: File | undefined) => {
    if (!file || !activeLayer || activeLayer.kind !== 'logo') return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      updateLayer(activeLayer.id, {
        logoDataUrl: dataUrl,
        logoName: file.name.replace(/\.[^.]+$/, ''),
      });
    } catch {
      // ignore
    }
  };

  // Drag & resize pointer handlers directly on the preview overlay
  const startDrag = (
    e: React.PointerEvent,
    mode: 'move' | 'resize',
    box: RenderedLayerBox
  ) => {
    e.stopPropagation();
    const layer = config.layers.find((l) => l.id === box.id);
    if (!layer) return;
    setActiveLayerId(layer.id);

    const ov = currentPhoto ? config.perPhotoPositions[currentPhoto.id]?.[layer.id] : undefined;
    const centerX = (box.x + box.width / 2) / canvasDim.w;
    const centerY = (box.y + box.height / 2) / canvasDim.h;

    dragRef.current = {
      mode,
      layerId: layer.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: centerX,
      startY: centerY,
      startSize: ov?.sizePercent ?? layer.sizePercent,
      boxW: box.width,
      boxH: box.height,
    };
    stageRef.current?.setPointerCapture(e.pointerId);
  };

  const moveDrag = (e: React.PointerEvent) => {
    const d = dragRef.current;
    const stage = stageRef.current;
    if (!d || !stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dxNorm = (e.clientX - d.startClientX) / rect.width;
    const dyNorm = (e.clientY - d.startClientY) / rect.height;

    if (d.mode === 'move') {
      const nx = Math.max(0.02, Math.min(0.98, d.startX + dxNorm));
      const ny = Math.max(0.02, Math.min(0.98, d.startY + dyNorm));
      updateLayer(d.layerId, { anchor: 'free', x: nx, y: ny }, true);
    } else {
      const layer = config.layers.find((l) => l.id === d.layerId);
      const scaleFactor = 1 + (dxNorm * 2.2 + dyNorm * 1.4);
      const minSz = layer?.kind === 'logo' ? 3 : 1.5;
      const maxSz = layer?.kind === 'logo' ? 55 : 22;
      const nextSize = Number(Math.max(minSz, Math.min(maxSz, d.startSize * scaleFactor)).toFixed(2));
      updateLayer(d.layerId, { sizePercent: nextSize }, true);
    }
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  // Per-photo custom position helpers
  const saveCurrentPhotoPosition = () => {
    if (!currentPhoto) return;
    const map: Record<string, StampPositionOverride> = {};
    for (const l of config.layers) {
      const box = layerBoxes.find((b) => b.id === l.id);
      const cx = box ? (box.x + box.width / 2) / canvasDim.w : l.x;
      const cy = box ? (box.y + box.height / 2) / canvasDim.h : l.y;
      const ov = config.perPhotoPositions[currentPhoto.id]?.[l.id];
      map[l.id] = {
        anchor: ov?.anchor ?? l.anchor,
        x: ov?.x ?? cx,
        y: ov?.y ?? cy,
        sizePercent: ov?.sizePercent ?? l.sizePercent,
      };
    }
    setConfig((prev) => ({
      ...prev,
      perPhotoPositions: { ...prev.perPhotoPositions, [currentPhoto.id]: map },
    }));
    onNotify(lang === 'vi' ? 'Đã lưu vị trí riêng cho ảnh này.' : 'Saved custom position.');
  };

  const applyCurrentPositionToAllSelected = () => {
    if (!currentPhoto) return;
    const srcMap = config.perPhotoPositions[currentPhoto.id];
    const nextAll = { ...config.perPhotoPositions };
    for (const p of previewList) {
      if (srcMap) {
        nextAll[p.id] = { ...srcMap };
      } else {
        delete nextAll[p.id];
      }
    }
    setConfig((prev) => ({ ...prev, perPhotoPositions: nextAll }));
    onNotify(
      lang === 'vi'
        ? `Đã áp vị trí hiện tại cho ${previewList.length} ảnh.`
        : `Applied position to ${previewList.length} photos.`
    );
  };

  const savedPhotoCount = Object.keys(config.perPhotoPositions).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 backdrop-blur-[2px] p-3">
      <div className="w-full max-w-[1160px] h-[90vh] rounded-md bg-[#17191c] border border-[#30353e] shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-4 py-2.5 border-b border-[#282c33] bg-[#141619]">
          <div className="flex items-center gap-2 min-w-0">
            <Stamp className="w-4 h-4 text-[#e5a13d] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-[13px] font-semibold text-[#eceef1] truncate">
                {lang === 'vi'
                  ? 'Đóng dấu chữ & Logo hàng loạt (Nhà báo / Đơn vị tổ chức)'
                  : 'Batch Text & Multi-Logo Stamp Studio'}
              </h3>
              <p className="text-[11px] text-[#8b93a1] truncate">
                {lang === 'vi'
                  ? 'Kéo thả chữ/logo trực tiếp trên ảnh để định vị tự do · Kéo góc để phóng to/thu nhỏ · Hỗ trợ nhiều logo'
                  : 'Drag stamps freely on the preview · Drag corner handle to resize · Supports multiple logos'}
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

        {/* Main 2-column Workbench */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Left Controls */}
          <div className="w-[340px] lg:w-[365px] shrink-0 border-r border-[#262a31] overflow-y-auto p-3 space-y-3 text-[12px] bg-[#17191c]">
            {/* 1. Saved Templates (stored offline in IndexedDB + JSON backup/restore) */}
            <div className="rounded border border-[#282c33] bg-[#131518] p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold text-[#dfe3ea] truncate">
                  {lang === 'vi' ? '1 · Mẫu đóng dấu đã lưu' : '1 · Saved Templates'}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => importTplRef.current?.click()}
                    title={lang === 'vi' ? 'Nhập mẫu JSON từ máy' : 'Import templates JSON'}
                    className="p-1 rounded text-[#9aa2af] hover:text-[#eceef1] hover:bg-[#22252b]"
                  >
                    <Upload className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={templates.length === 0}
                    onClick={() => {
                      const blob = new Blob(
                        [JSON.stringify({ app: 'Local Photo Studio Pro', type: 'stamp_templates', templates }, null, 2)],
                        { type: 'application/json' }
                      );
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = 'Mau_dong_dau_anh.json';
                      a.click();
                      setTimeout(() => URL.revokeObjectURL(url), 1000);
                      onNotify(lang === 'vi' ? 'Đã xuất tệp mẫu đóng dấu JSON.' : 'Exported stamp templates JSON.');
                    }}
                    title={lang === 'vi' ? 'Xuất mẫu JSON để sao lưu' : 'Export templates JSON'}
                    className="p-1 rounded text-[#9aa2af] hover:text-[#eceef1] hover:bg-[#22252b] disabled:opacity-30"
                  >
                    <Download className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowTemplateSave((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] text-[#e5a13d] hover:underline ml-0.5"
                  >
                    <BookmarkPlus className="w-3 h-3" />
                    <span>{lang === 'vi' ? 'Lưu…' : 'Save…'}</span>
                  </button>
                </div>
              </div>

              <input
                ref={importTplRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  try {
                    const parsed = JSON.parse(await file.text());
                    const list: StampTemplate[] = Array.isArray(parsed) ? parsed : parsed.templates;
                    if (!Array.isArray(list) || list.length === 0) throw new Error('invalid');
                    const normalized = list.map((t) => ({
                      ...t,
                      id: uid('stpl'),
                      createdAt: Date.now(),
                    }));
                    onSaveTemplates([...normalized, ...templates]);
                    onNotify(lang === 'vi' ? `Đã nhập ${normalized.length} mẫu đóng dấu.` : `Imported ${normalized.length} template(s).`);
                  } catch {
                    onNotify(lang === 'vi' ? 'Tệp mẫu đóng dấu JSON không hợp lệ.' : 'Invalid JSON file.');
                  }
                }}
              />

              {showTemplateSave && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={templateName}
                    onChange={(e) => setTemplateName(e.target.value)}
                    placeholder={lang === 'vi' ? 'VD: Trường TH số 1 Tân Uyên' : 'Template name'}
                    className="flex-1 px-2 py-1 text-[11px] rounded bg-[#0f1012] border border-[#2b2f36] text-[#eceef1] focus:outline-none focus:border-[#d9922a]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const name = templateName.trim();
                      if (!name) return;
                      const tpl: StampTemplate = {
                        id: uid('stpl'),
                        name,
                        layers: config.layers.map((l) => ({ ...l })),
                        createdAt: Date.now(),
                      };
                      onSaveTemplates([tpl, ...templates]);
                      setLoadedTemplateId(tpl.id);
                      setTemplateName('');
                      setShowTemplateSave(false);
                      onNotify(lang === 'vi' ? `Đã lưu mẫu "${name}".` : `Saved template "${name}".`);
                    }}
                    className="px-2.5 py-1 text-[11px] font-semibold rounded bg-[#d9922a] text-[#111214]"
                  >
                    {lang === 'vi' ? 'Lưu' : 'Save'}
                  </button>
                </div>
              )}

              {templates.length === 0 ? (
                <p className="text-[10px] text-[#78808e]">
                  {lang === 'vi'
                    ? 'Chưa có mẫu nào. Thiết kế chữ/logo bên dưới rồi nhấn «Lưu…» để dùng lại không phải làm lại.'
                    : 'No saved templates yet.'}
                </p>
              ) : (
                <div className="space-y-1 max-h-32 overflow-y-auto">
                  {templates.map((t) => {
                    const isLoaded = loadedTemplateId === t.id;
                    return (
                      <div
                        key={t.id}
                        className={`flex items-center justify-between gap-1 px-2 py-1 rounded border transition-colors ${
                          isLoaded
                            ? 'bg-[#d9922a]/14 border-[#d9922a]/60'
                            : 'bg-[#1a1d22] border-[#262a31]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            const cloned = t.layers.map((l) => ({ ...l, id: uid(l.kind) }));
                            setConfig((prev) => ({ ...prev, enabled: true, layers: cloned }));
                            setActiveLayerId(cloned[0]?.id || null);
                            setLoadedTemplateId(t.id);
                            onNotify(lang === 'vi' ? `Đã tải mẫu "${t.name}".` : `Loaded "${t.name}".`);
                          }}
                          className="text-left text-[11px] text-[#eceef1] hover:text-[#f0b44c] truncate flex-1"
                        >
                          {t.name} ({t.layers.length})
                        </button>
                        {isLoaded && (
                          <button
                            type="button"
                            onClick={() => {
                              onSaveTemplates(
                                templates.map((x) =>
                                  x.id === t.id ? { ...x, layers: config.layers.map((l) => ({ ...l })) } : x
                                )
                              );
                              onNotify(lang === 'vi' ? `Đã cập nhật mẫu "${t.name}".` : `Updated "${t.name}".`);
                            }}
                            title={lang === 'vi' ? 'Ghi đè cập nhật mẫu này' : 'Update this template'}
                            className="text-[#e5a13d] hover:text-[#f5be6b] p-0.5"
                          >
                            <RefreshCw className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            onSaveTemplates(templates.filter((x) => x.id !== t.id));
                            if (loadedTemplateId === t.id) setLoadedTemplateId(null);
                          }}
                          className="text-[#78808e] hover:text-red-400 p-0.5"
                          title="Xóa mẫu"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 2. Layer List (Multi-Text & Multi-Logo) */}
            <div className="rounded border border-[#282c33] bg-[#131518] p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#dfe3ea]">
                  {lang === 'vi' ? '2 · Danh sách chữ & Logo' : '2 · Text & Logo Layers'}
                </span>
                <span className="text-[10px] font-mono text-[#7c8492]">
                  {config.layers.length} lớp
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={handleAddText}
                  className="py-1.5 inline-flex items-center justify-center gap-1 text-[11px] font-medium rounded bg-[#22252b] hover:bg-[#2c313a] text-[#eceef1]"
                >
                  <Type className="w-3.5 h-3.5 text-[#e5a13d]" />
                  <span>{lang === 'vi' ? '+ Thêm chữ' : '+ Add Text'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  className="py-1.5 inline-flex items-center justify-center gap-1 text-[11px] font-medium rounded bg-[#22252b] hover:bg-[#2c313a] text-[#eceef1]"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-[#e5a13d]" />
                  <span>{lang === 'vi' ? '+ Thêm Logo' : '+ Add Logo'}</span>
                </button>
              </div>

              <input
                ref={logoInputRef}
                type="file"
                multiple
                accept="image/png,image/webp,image/jpeg,image/svg+xml"
                className="hidden"
                onChange={(e) => {
                  void handleAddLogos(e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={replaceLogoInputRef}
                type="file"
                accept="image/png,image/webp,image/jpeg,image/svg+xml"
                className="hidden"
                onChange={(e) => {
                  void handleReplaceActiveLogo(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />

              <div className="space-y-1 max-h-36 overflow-y-auto">
                {config.layers.map((l) => {
                  const sel = activeLayer?.id === l.id;
                  return (
                    <div
                      key={l.id}
                      onClick={() => setActiveLayerId(l.id)}
                      className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded text-[11px] cursor-pointer border transition-colors ${
                        sel
                          ? 'bg-[#d9922a]/16 border-[#d9922a]/70 text-[#eceef1]'
                          : 'bg-[#1a1d22] border-[#262a31] text-[#b8bfca] hover:border-[#39404b]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        {l.kind === 'logo' ? (
                          l.logoDataUrl ? (
                            <img src={l.logoDataUrl} alt="" className="w-4 h-4 object-contain shrink-0" />
                          ) : (
                            <ImagePlus className="w-3.5 h-3.5 text-[#e5a13d] shrink-0" />
                          )
                        ) : (
                          <Type className="w-3.5 h-3.5 text-[#e5a13d] shrink-0" />
                        )}
                        <span className="truncate">
                          {l.kind === 'text' ? (l.text?.split('\n')[0] || l.name) : l.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            updateLayer(l.id, { visible: !l.visible });
                          }}
                          className="p-0.5 hover:text-white"
                          title="Ẩn/Hiện"
                        >
                          {l.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3 opacity-45" />}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const dup: StampLayer = {
                              ...l,
                              id: uid(l.kind),
                              name: `${l.name} (Copy)`,
                              anchor: 'free',
                              x: Math.min(0.9, l.x + 0.05),
                              y: Math.min(0.9, l.y + 0.05),
                            };
                            setConfig((prev) => ({ ...prev, layers: [...prev.layers, dup] }));
                            setActiveLayerId(dup.id);
                          }}
                          className="p-0.5 hover:text-white"
                          title="Nhân bản"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfig((prev) => {
                              const next = prev.layers.filter((x) => x.id !== l.id);
                              if (activeLayerId === l.id) setActiveLayerId(next[0]?.id || null);
                              return { ...prev, layers: next };
                            });
                          }}
                          className="p-0.5 hover:text-red-400"
                          title="Xóa"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 3. Active Layer Properties */}
            {activeLayer && effectiveActive && (
              <>
                <div className="rounded border border-[#282c33] bg-[#131518] p-2.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-[#dfe3ea]">
                      {activeLayer.kind === 'text'
                        ? lang === 'vi'
                          ? '3 · Chữ và kiểu chữ'
                          : '3 · Text & Style'
                        : lang === 'vi'
                          ? '3 · Logo / Ảnh ký (PNG)'
                          : '3 · Logo / Signature'}
                    </span>
                    {activeLayer.kind === 'logo' && (
                      <button
                        type="button"
                        onClick={() => replaceLogoInputRef.current?.click()}
                        className="text-[11px] text-[#e5a13d] hover:underline"
                      >
                        {lang === 'vi' ? 'Đổi ảnh…' : 'Replace…'}
                      </button>
                    )}
                  </div>

                  {activeLayer.kind === 'text' && (
                    <>
                      <textarea
                        rows={2}
                        value={activeLayer.text || ''}
                        onChange={(e) => updateLayer(activeLayer.id, { text: e.target.value })}
                        placeholder={lang === 'vi' ? 'Nhập nội dung đóng dấu…' : 'Stamp text…'}
                        className="w-full px-2 py-1.5 text-[12px] rounded bg-[#0f1012] border border-[#2b2f36] text-[#eceef1] focus:outline-none focus:border-[#d9922a] resize-none"
                      />

                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-0.5">
                          <label className="text-[10px] text-[#8b93a1]">
                            {lang === 'vi' ? 'Phông chữ' : 'Font'}
                          </label>
                          <select
                            value={activeLayer.fontFamily || STAMP_FONT_OPTIONS[0].value}
                            onChange={(e) =>
                              updateLayer(activeLayer.id, { fontFamily: e.target.value })
                            }
                            className="w-full px-1.5 py-1 text-[11px] rounded bg-[#0f1012] border border-[#2b2f36] text-[#eceef1]"
                          >
                            {STAMP_FONT_OPTIONS.map((f) => (
                              <option key={f.label} value={f.value}>
                                {f.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-0.5">
                          <label className="text-[10px] text-[#8b93a1]">
                            {lang === 'vi' ? 'Kiểu chữ' : 'Style'}
                          </label>
                          <select
                            value={activeLayer.textStyle || 'outlineOnly'}
                            onChange={(e) =>
                              updateLayer(activeLayer.id, {
                                textStyle: e.target.value as StampTextStyle,
                              })
                            }
                            className="w-full px-1.5 py-1 text-[11px] rounded bg-[#0f1012] border border-[#2b2f36] text-[#eceef1]"
                          >
                            {(Object.keys(TEXT_STYLE_LABELS) as StampTextStyle[]).map((st) => (
                              <option key={st} value={st}>
                                {TEXT_STYLE_LABELS[st][lang]}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-3 text-[11px]">
                          <label className="flex items-center gap-1 cursor-pointer text-[#cfd5df]">
                            <input
                              type="checkbox"
                              checked={activeLayer.bold !== false}
                              onChange={(e) =>
                                updateLayer(activeLayer.id, { bold: e.target.checked })
                              }
                              className="accent-[#d9922a]"
                            />
                            <span className="font-bold">Đậm</span>
                          </label>
                          <label className="flex items-center gap-1 cursor-pointer text-[#cfd5df]">
                            <input
                              type="checkbox"
                              checked={Boolean(activeLayer.italic)}
                              onChange={(e) =>
                                updateLayer(activeLayer.id, { italic: e.target.checked })
                              }
                              className="accent-[#d9922a]"
                            />
                            <span className="italic">Nghiêng</span>
                          </label>
                        </div>

                        <div className="flex items-center gap-2">
                          <label className="flex items-center gap-1 text-[10px] text-[#9aa2af]">
                            <span>{lang === 'vi' ? 'Màu' : 'Color'}</span>
                            <input
                              type="color"
                              value={activeLayer.color || '#FFFFFF'}
                              onChange={(e) =>
                                updateLayer(activeLayer.id, { color: e.target.value })
                              }
                              className="w-6 h-5 rounded bg-transparent cursor-pointer border border-[#343943]"
                            />
                          </label>
                          {activeLayer.textStyle === 'solidOutline' && (
                            <label className="flex items-center gap-1 text-[10px] text-[#9aa2af]">
                              <span>{lang === 'vi' ? 'Viền' : 'Stroke'}</span>
                              <input
                                type="color"
                                value={activeLayer.strokeColor || '#111214'}
                                onChange={(e) =>
                                  updateLayer(activeLayer.id, { strokeColor: e.target.value })
                                }
                                className="w-6 h-5 rounded bg-transparent cursor-pointer border border-[#343943]"
                              />
                            </label>
                          )}
                        </div>
                      </div>

                      {(activeLayer.textStyle === 'outlineOnly' ||
                        activeLayer.textStyle === 'solidOutline') && (
                        <div className="space-y-1">
                          <div className="flex justify-between text-[11px] text-[#9aa2af]">
                            <span>{lang === 'vi' ? 'Độ dày viền' : 'Stroke width'}</span>
                            <span className="font-mono tabular-nums text-[#dfe3ea]">
                              {(activeLayer.strokeWidth ?? 2.5).toFixed(1)}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.5}
                            max={6}
                            step={0.1}
                            value={activeLayer.strokeWidth ?? 2.5}
                            onChange={(e) =>
                              updateLayer(activeLayer.id, { strokeWidth: Number(e.target.value) })
                            }
                            className="studio-slider"
                          />
                        </div>
                      )}
                    </>
                  )}

                  {/* Shared Sliders: Size, Opacity, Sharpness, Margin */}
                  <div className="space-y-2 pt-1 border-t border-[#22262c]">
                    <div className="space-y-0.5">
                      <div className="flex justify-between text-[11px] text-[#9aa2af]">
                        <span>
                          {activeLayer.kind === 'logo'
                            ? lang === 'vi'
                              ? 'Rộng logo (%)'
                              : 'Logo width (%)'
                            : lang === 'vi'
                              ? 'Cỡ chữ (%)'
                              : 'Font size (%)'}
                        </span>
                        <span className="font-mono tabular-nums text-[#e5a13d]">
                          {effectiveActive.sizePercent.toFixed(1)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={activeLayer.kind === 'logo' ? 3 : 1.5}
                        max={activeLayer.kind === 'logo' ? 50 : 18}
                        step={0.2}
                        value={effectiveActive.sizePercent}
                        onChange={(e) =>
                          updateLayer(activeLayer.id, { sizePercent: Number(e.target.value) }, true)
                        }
                        className="studio-slider"
                      />
                    </div>

                    <div className="space-y-0.5">
                      <div className="flex justify-between text-[11px] text-[#9aa2af]">
                        <span>{lang === 'vi' ? 'Độ đậm / mờ (Opacity)' : 'Opacity'}</span>
                        <span className="font-mono tabular-nums text-[#dfe3ea]">
                          {activeLayer.opacity}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={100}
                        value={activeLayer.opacity}
                        onChange={(e) =>
                          updateLayer(activeLayer.id, { opacity: Number(e.target.value) })
                        }
                        className="studio-slider"
                      />
                    </div>

                    <div className="space-y-0.5">
                      <div className="flex justify-between text-[11px] text-[#9aa2af]">
                        <span>{lang === 'vi' ? 'Độ rõ nét (Sharpness)' : 'Crispness / Sharpness'}</span>
                        <span className="font-mono tabular-nums text-[#dfe3ea]">
                          {activeLayer.sharpness}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={activeLayer.sharpness}
                        onChange={(e) =>
                          updateLayer(activeLayer.id, { sharpness: Number(e.target.value) })
                        }
                        className="studio-slider"
                      />
                    </div>

                    <div className="space-y-0.5">
                      <div className="flex justify-between text-[11px] text-[#9aa2af]">
                        <span>{lang === 'vi' ? 'Lề an toàn (%)' : 'Margin (%)'}</span>
                        <span className="font-mono tabular-nums text-[#dfe3ea]">
                          {activeLayer.marginPercent.toFixed(1)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={12}
                        step={0.5}
                        value={activeLayer.marginPercent}
                        onChange={(e) =>
                          updateLayer(activeLayer.id, { marginPercent: Number(e.target.value) })
                        }
                        className="studio-slider"
                      />
                    </div>
                  </div>
                </div>

                {/* 4. 9-Point Position Picker + Free Drag */}
                <div className="rounded border border-[#282c33] bg-[#131518] p-2.5 space-y-2">
                  <div className="text-[11px] font-semibold text-[#dfe3ea]">
                    {lang === 'vi' ? '4 · Vị trí nhanh (9 ô)' : '4 · Position (9-point grid)'}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {NINE_GRID.map((anc) => {
                      const active = effectiveActive.anchor === anc;
                      return (
                        <button
                          key={anc}
                          type="button"
                          onClick={() => updateLayer(activeLayer.id, { anchor: anc }, true)}
                          className={`h-7 rounded border flex items-center justify-center transition-colors ${
                            active
                              ? 'bg-[#d9922a]/20 border-[#d9922a] text-[#f0b44c]'
                              : 'bg-[#1a1d22] border-[#292e36] text-[#6f7785] hover:border-[#414957]'
                          }`}
                          title={anc}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-[#f0b44c]' : 'bg-current'}`} />
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const box = layerBoxes.find((b) => b.id === activeLayer.id);
                      const nx = box ? (box.x + box.width / 2) / canvasDim.w : 0.5;
                      const ny = box ? (box.y + box.height / 2) / canvasDim.h : 0.85;
                      updateLayer(activeLayer.id, { anchor: 'free', x: nx, y: ny }, true);
                    }}
                    className={`w-full py-1.5 inline-flex items-center justify-center gap-1.5 text-[11px] font-medium rounded border transition-colors ${
                      effectiveActive.anchor === 'free'
                        ? 'bg-[#d9922a]/18 border-[#d9922a] text-[#f0b44c]'
                        : 'bg-[#1a1d22] border-[#2b2f36] text-[#cfd5df] hover:bg-[#23272e]'
                    }`}
                  >
                    <Move className="w-3.5 h-3.5" />
                    <span>{lang === 'vi' ? 'Tự do (kéo thả trên ảnh)' : 'Free Drag on Photo'}</span>
                  </button>
                </div>
              </>
            )}

            {/* 5. Per-Photo Position Memory */}
            <div className="rounded border border-[#282c33] bg-[#131518] p-2.5 space-y-2">
              <div className="text-[11px] font-semibold text-[#dfe3ea]">
                {lang === 'vi' ? '5 · Nhớ vị trí riêng từng ảnh' : '5 · Per-photo positions'}
              </div>
              <label className="flex items-center gap-2 text-[11px] text-[#b8bfca] cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.autoRememberPerPhoto}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, autoRememberPerPhoto: e.target.checked }))
                  }
                  className="accent-[#d9922a]"
                />
                <span>
                  {lang === 'vi'
                    ? 'Tự nhớ vị trí riêng khi kéo/chỉnh từng ảnh'
                    : 'Auto-remember per-photo adjustments'}
                </span>
              </label>
              <div className="text-[10px] text-[#7c8492]">
                {savedPhotoCount > 0
                  ? lang === 'vi'
                    ? `Đã lưu vị trí riêng cho ${savedPhotoCount} ảnh.`
                    : `${savedPhotoCount} photo(s) have custom positions.`
                  : lang === 'vi'
                    ? 'Chưa ảnh nào có vị trí riêng.'
                    : 'No custom positions yet.'}
              </div>
              <div className="grid grid-cols-1 gap-1">
                <button
                  type="button"
                  onClick={saveCurrentPhotoPosition}
                  className="py-1 text-[11px] rounded bg-[#22252b] hover:bg-[#2c313a] text-[#dfe3ea]"
                >
                  {lang === 'vi' ? 'Lưu vị trí riêng cho ảnh này' : 'Save for this photo'}
                </button>
                <button
                  type="button"
                  onClick={applyCurrentPositionToAllSelected}
                  className="py-1 text-[11px] rounded bg-[#22252b] hover:bg-[#2c313a] text-[#dfe3ea]"
                >
                  {lang === 'vi'
                    ? `Áp vị trí này cho ${previewList.length} ảnh đang chọn`
                    : `Apply to ${previewList.length} selected`}
                </button>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    disabled={!currentPhoto || !config.perPhotoPositions[currentPhoto.id]}
                    onClick={() => {
                      if (!currentPhoto) return;
                      const copy = { ...config.perPhotoPositions };
                      delete copy[currentPhoto.id];
                      setConfig((prev) => ({ ...prev, perPhotoPositions: copy }));
                    }}
                    className="py-1 text-[10px] rounded bg-[#1a1d22] hover:bg-[#252930] text-[#9aa2af] disabled:opacity-35"
                  >
                    {lang === 'vi' ? 'Xóa ảnh này' : 'Clear photo'}
                  </button>
                  <button
                    type="button"
                    disabled={savedPhotoCount === 0}
                    onClick={() => setConfig((prev) => ({ ...prev, perPhotoPositions: {} }))}
                    className="py-1 text-[10px] rounded bg-[#1a1d22] hover:bg-[#252930] text-[#9aa2af] disabled:opacity-35"
                  >
                    {lang === 'vi' ? 'Xóa tất cả' : 'Clear all'}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Right Interactive Live WYSIWYG Preview */}
          <div className="flex-1 min-w-0 flex flex-col bg-[#0f1012]">
            {/* Photo Switcher Bar */}
            <div className="shrink-0 flex items-center justify-between px-4 py-2 border-b border-[#252930] bg-[#141619] text-[11px]">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  disabled={previewIdx <= 0}
                  onClick={() => setPreviewIdx((i) => Math.max(0, i - 1))}
                  className="p-1 rounded bg-[#202328] hover:bg-[#2a2e35] disabled:opacity-35"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="font-medium text-[#eceef1] truncate max-w-[260px]">
                  {currentPhoto?.name || '—'}
                </span>
                <span className="font-mono tabular-nums text-[#8b93a1]">
                  {previewList.length > 0 ? `${previewIdx + 1}/${previewList.length}` : '0/0'}
                </span>
                <button
                  type="button"
                  disabled={previewIdx >= previewList.length - 1}
                  onClick={() => setPreviewIdx((i) => Math.min(previewList.length - 1, i + 1))}
                  className="p-1 rounded bg-[#202328] hover:bg-[#2a2e35] disabled:opacity-35"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
              {currentPhoto && (
                <span className="font-mono tabular-nums text-[#9aa2af] shrink-0">
                  {lang === 'vi' ? 'Ảnh gốc' : 'Original'} {currentPhoto.width}×{currentPhoto.height} px
                </span>
              )}
            </div>

            {/* Canvas Stage with Interactive Drag & Resize Boxes */}
            <div className="flex-1 overflow-hidden flex flex-col items-center justify-center p-4 studio-stage select-none">
              {currentPhoto ? (
                <div
                  ref={stageRef}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerLeave={endDrag}
                  className="relative inline-flex max-w-full max-h-full shadow-2xl border border-[#2b2f36]"
                  style={{ lineHeight: 0 }}
                >
                  <canvas
                    ref={canvasRef}
                    className="block max-w-full max-h-[calc(90vh-195px)] w-auto h-auto"
                  />

                  {/* Interactive layer overlays */}
                  {layerBoxes.map((b) => {
                    const selected = activeLayer?.id === b.id;
                    return (
                      <div
                        key={b.id}
                        onPointerDown={(e) => startDrag(e, 'move', b)}
                        style={{
                          left: `${(b.x / canvasDim.w) * 100}%`,
                          top: `${(b.y / canvasDim.h) * 100}%`,
                          width: `${(b.width / canvasDim.w) * 100}%`,
                          height: `${(b.height / canvasDim.h) * 100}%`,
                        }}
                        className={`absolute cursor-move transition-colors ${
                          selected
                            ? 'border border-dashed border-[#f0b44c] bg-[#f0b44c]/5'
                            : 'border border-transparent hover:border-white/45'
                        }`}
                      >
                        {selected && (
                          <div
                            onPointerDown={(e) => startDrag(e, 'resize', b)}
                            className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 rounded-[2px] bg-[#d9922a] border border-white cursor-nwse-resize shadow"
                            title={lang === 'vi' ? 'Kéo góc để phóng to / thu nhỏ' : 'Drag to resize'}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <span className="text-[#7c8492]">
                  {lang === 'vi' ? 'Chưa có ảnh để xem trước.' : 'No photo selected.'}
                </span>
              )}

              <p className="mt-2.5 text-[11px] text-[#7c8492] text-center">
                {lang === 'vi'
                  ? 'Bản xem trước là ảnh thu nhỏ nhưng tỷ lệ chữ, logo và vị trí giống hệt khi xuất ảnh gốc độ phân giải cao.'
                  : 'Preview scales proportionally to full-resolution exports.'}
              </p>
            </div>
          </div>
        </div>

        {/* Footer: Explicit 1-photo vs Multi-photo Batch Export Controls */}
        <div className="shrink-0 flex flex-col gap-2 px-4 py-2.5 border-t border-[#282c33] bg-[#141619] text-[11px]">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => void handlePickStampFolder()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#22252b] hover:bg-[#2c313a] text-[#eceef1]"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[#f0b44c]" />
                <span>
                  {dirHandle
                    ? `${dirHandle.name}`
                    : lang === 'vi'
                      ? 'Chọn thư mục xuất…'
                      : 'Choose folder…'}
                </span>
              </button>
              <label className="flex items-center gap-1.5 text-[10px] text-[#cfd5df] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoCreateSubfolder}
                  onChange={(e) => setAutoCreateSubfolder(e.target.checked)}
                  className="accent-[#d9922a]"
                />
                <span>
                  {lang === 'vi'
                    ? 'Tự tạo thư mục xuất riêng trong thư mục ảnh gốc'
                    : 'Auto-create export subfolder'}
                </span>
              </label>
            </div>
            <label className="flex items-center gap-1.5 text-[10px] font-medium text-[#f0b44c] cursor-pointer">
              <input
                type="checkbox"
                checked={ultraSharp}
                onChange={(e) => setUltraSharp(e.target.checked)}
                className="accent-[#d9922a]"
              />
              <Sparkles className="w-3 h-3" />
              <span>
                {lang === 'vi' ? 'Siêu nét độ phân giải cao' : 'Ultra-sharp high-res'}
              </span>
            </label>
          </div>

          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  const def = createDefaultStampConfig();
                  setConfig(def);
                  setActiveLayerId(def.layers[0]?.id || null);
                  setLoadedTemplateId(null);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#22252b] hover:bg-[#2c313a] text-[#cfd5df]"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{lang === 'vi' ? 'Mặc định' : 'Reset'}</span>
              </button>

              <select
                value={exportScope}
                onChange={(e) => {
                  const s = e.target.value as 'single' | 'selected' | 'all';
                  setExportScope(s);
                  if (s === 'single' && !dirHandle) setExportMode('individual');
                }}
                className="px-2 py-1.5 rounded bg-[#0f1012] border border-[#2b2f36] text-[#eceef1] focus:outline-none focus:border-[#d9922a]"
              >
                <option value="single">
                  {lang === 'vi' ? 'Chỉ ảnh này (1 ảnh)' : 'This photo only (1)'}
                </option>
                <option value="selected">
                  {lang === 'vi'
                    ? `Ảnh đang chọn (${previewList.length} ảnh)`
                    : `Selected (${previewList.length})`}
                </option>
                <option value="all">
                  {lang === 'vi'
                    ? `Toàn bộ thư viện (${photos.length} ảnh)`
                    : `All photos (${photos.length})`}
                </option>
              </select>

              <select
                value={exportFormat}
                onChange={(e) => setExportFormat(e.target.value as ExportFormat)}
                className="px-2 py-1.5 rounded bg-[#0f1012] border border-[#2b2f36] text-[#eceef1]"
              >
                <option value="JPEG">JPEG</option>
                <option value="PNG">PNG</option>
                <option value="WEBP">WEBP</option>
              </select>

              {(exportScope !== 'single' || dirHandle) && (
                <select
                  value={exportMode}
                  onChange={(e) =>
                    setExportMode(e.target.value as 'folder' | 'zip' | 'individual')
                  }
                  className="px-2 py-1.5 rounded bg-[#0f1012] border border-[#2b2f36] text-[#eceef1]"
                >
                  {dirHandle && (
                    <option value="folder">{lang === 'vi' ? 'Lưu vào thư mục' : 'Save to folder'}</option>
                  )}
                  <option value="zip">{lang === 'vi' ? 'Gói ZIP' : 'ZIP'}</option>
                  <option value="individual">{lang === 'vi' ? 'Tải từng ảnh' : 'Individual'}</option>
                </select>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onSaveConfig({ ...config, enabled: true });
                  onClose();
                }}
                className="px-3.5 py-1.5 rounded bg-[#282d36] hover:bg-[#343a46] text-[#eceef1] font-medium"
              >
                {lang === 'vi' ? 'Lưu thiết lập' : 'Save Setup'}
              </button>
              <button
                type="button"
                disabled={photos.length === 0 || (exportScope === 'single' && !currentPhoto)}
                onClick={() => {
                  const next = { ...config, enabled: true };
                  onSaveConfig(next);
                  const resolvedMode =
                    exportMode === 'folder' && dirHandle
                      ? 'folder'
                      : exportScope === 'single'
                        ? 'individual'
                        : exportMode === 'folder'
                          ? 'zip'
                          : exportMode;
                  onExportWithStamp(next, {
                    scope: exportScope,
                    singlePhotoId: currentPhoto?.id,
                    format: exportFormat,
                    mode: resolvedMode,
                    autoCreateSubfolder,
                    folderName: 'Anh_da_dong_dau',
                    ultraSharp,
                    dirHandle,
                  });
                }}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-[#d9922a] hover:bg-[#e5a13d] text-[#111214] font-semibold disabled:opacity-40"
              >
                <Stamp className="w-3.5 h-3.5" />
                <span>
                  {(() => {
                    const count =
                      exportScope === 'single'
                        ? 1
                        : exportScope === 'selected'
                          ? previewList.length
                          : photos.length;
                    return lang === 'vi'
                      ? `Đóng dấu & Xuất (${count} ảnh)`
                      : `Stamp & Export (${count})`;
                  })()}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
