import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Columns2,
  CopyCheck,
  Crop,
  Eye,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RectangleHorizontal,
  RectangleVertical,
  SplitSquareHorizontal,
  Square,
} from 'lucide-react';
import { computeHistogram } from '../core/colorEngine';
import {
  FLIP_ASPECT_MAP,
  computeCenteredCrop,
  getCropOrientation,
  resolveCropRatio,
} from '../core/cropUtils';
import { formatBytes } from '../core/defaults';
import { imageWorkerClient } from '../core/workerClient';
import {
  CropAspectKey,
  CropSettings,
  EditParams,
  HistogramData,
  MaskItem,
  PhotoItem,
  ViewMode,
} from '../types/editor';

interface CanvasViewportProps {
  photo: PhotoItem | null;
  previewMaxEdge: number;
  viewMode: ViewMode;
  cropMode: boolean;
  selectedCount?: number;
  lang: 'vi' | 'en';
  onViewModeChange: (mode: ViewMode) => void;
  onToggleCropMode: () => void;
  onUpdateCrop: (crop: CropSettings, commit?: boolean) => void;
  onApplyCropToSelected?: () => void;
  onHistogramUpdate: (hist: HistogramData | null) => void;
  onOriginalImageReady?: (imgData: ImageData | null) => void;
  activeMaskId?: string | null;
  onUpdateMask?: (mask: MaskItem, commit?: boolean) => void;
}

type CropHandleType = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e';

const FAST_PREVIEW_MAX_EDGE = 720;

export const CanvasViewport: React.FC<CanvasViewportProps> = ({
  photo,
  previewMaxEdge,
  viewMode,
  cropMode,
  selectedCount = 1,
  lang,
  onViewModeChange,
  onToggleCropMode,
  onUpdateCrop,
  onApplyCropToSelected,
  onHistogramUpdate,
  onOriginalImageReady,
  activeMaskId,
  onUpdateMask,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const editedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const originalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const histCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const basePreviewRef = useRef<{
    key: string;
    width: number;
    height: number;
    imageData: ImageData;
  } | null>(null);
  // Bản preview nhẹ dùng khi đang kéo thanh trượt để phản hồi tức thời 60fps
  const fastPreviewRef = useRef<{
    key: string;
    width: number;
    height: number;
    imageData: ImageData;
  } | null>(null);

  const [loadedKey, setLoadedKey] = useState<string>('');
  const [zoom, setZoom] = useState<number>(1);
  const [fitMode, setFitMode] = useState<boolean>(true);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStart = useRef<{ x: number; y: number; px: number; py: number }>({
    x: 0,
    y: 0,
    px: 0,
    py: 0,
  });

  const [splitPos, setSplitPos] = useState<number>(50);
  const draggingSplit = useRef(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [holdOriginal, setHoldOriginal] = useState(false);
  const [canvasDims, setCanvasDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [showHistogram, setShowHistogram] = useState(true);

  const cropDrag = useRef<{
    type: CropHandleType;
    startX: number;
    startY: number;
    initial: CropSettings;
  } | null>(null);
  const renderSeqRef = useRef(0);
  const hiResTimerRef = useRef<number | null>(null);
  const maskDragRef = useRef<{
    mode: 'center' | 'end' | 'edgeX' | 'edgeY';
    mask: MaskItem;
  } | null>(null);

  // Đặt lại zoom/pan khi đổi ảnh
  useEffect(() => {
    setFitMode(true);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [photo?.id]);

  // Tải ảnh nguồn
  useEffect(() => {
    if (!photo) {
      imgRef.current = null;
      basePreviewRef.current = null;
      fastPreviewRef.current = null;
      setLoadedKey('');
      setCanvasDims({ w: 0, h: 0 });
      onHistogramUpdate(null);
      onOriginalImageReady?.(null);
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      if (cancelled) return;
      imgRef.current = img;
      basePreviewRef.current = null;
      fastPreviewRef.current = null;
      setLoadedKey(`${photo.id}_${photo.src}_${previewMaxEdge}`);
    };
    img.src = photo.src;

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo?.id, photo?.src, previewMaxEdge]);

  // Vẽ tức thời frame preview lên canvas hiển thị (luôn giữ đúng kích thước outW × outH tránh giật khung) & cập nhật Histogram
  const paintToEditedCanvas = (imageData: ImageData, targetW: number, targetH: number) => {
    const ec = editedCanvasRef.current;
    if (ec) {
      if (ec.width !== targetW || ec.height !== targetH) {
        ec.width = targetW;
        ec.height = targetH;
      }
      const ectx = ec.getContext('2d');
      if (ectx) {
        if (imageData.width === targetW && imageData.height === targetH) {
          ectx.putImageData(imageData, 0, 0);
        } else {
          if (!scratchCanvasRef.current) {
            scratchCanvasRef.current = document.createElement('canvas');
          }
          const sc = scratchCanvasRef.current;
          if (sc.width !== imageData.width || sc.height !== imageData.height) {
            sc.width = imageData.width;
            sc.height = imageData.height;
          }
          const sctx = sc.getContext('2d');
          if (sctx) {
            sctx.putImageData(imageData, 0, 0);
            ectx.imageSmoothingEnabled = true;
            ectx.imageSmoothingQuality = 'low';
            ectx.drawImage(sc, 0, 0, targetW, targetH);
          }
        }
      }
    }
    const hist = computeHistogram(imageData);
    onHistogramUpdate(hist);
    drawHistogram(histCanvasRef.current, hist);
  };

  // Render ảnh tức thời mỗi khi kéo thanh trượt (fast sync preview) và nâng nét đầy đủ sau khi dừng kéo
  useEffect(() => {
    if (!photo || !imgRef.current || !loadedKey) return;
    const img = imgRef.current;
    const params: EditParams = photo.params;

    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    const applyCrop = !cropMode;

    const rot = params.crop.rotate;
    const swap = rot === 90 || rot === 270;
    const orientedW = swap ? natH : natW;
    const orientedH = swap ? natW : natH;
    const maxDim = Math.max(orientedW, orientedH);
    const scale = maxDim > previewMaxEdge ? previewMaxEdge / maxDim : 1;
    const fullW = Math.max(1, Math.round(orientedW * scale));
    const fullH = Math.max(1, Math.round(orientedH * scale));

    const baseKey = `${loadedKey}_${rot}_${params.crop.flipH}_${params.crop.flipV}_${params.crop.straighten.toFixed(2)}_${
      applyCrop
        ? `${params.crop.x.toFixed(3)}_${params.crop.y.toFixed(3)}_${params.crop.width.toFixed(3)}_${params.crop.height.toFixed(3)}`
        : 'full'
    }`;

    // 1. Lấy hoặc tạo ảnh preview gốc độ phân giải đầy đủ
    let origData: ImageData;
    let outW: number;
    let outH: number;
    if (basePreviewRef.current && basePreviewRef.current.key === baseKey) {
      origData = basePreviewRef.current.imageData;
      outW = basePreviewRef.current.width;
      outH = basePreviewRef.current.height;
    } else {
      const neutralCanvas = renderOrientedOnly(img, params, fullW, fullH, applyCrop);
      const nctx = neutralCanvas.getContext('2d', { willReadFrequently: true });
      if (!nctx) return;
      origData = nctx.getImageData(0, 0, neutralCanvas.width, neutralCanvas.height);
      outW = neutralCanvas.width;
      outH = neutralCanvas.height;
      basePreviewRef.current = { key: baseKey, width: outW, height: outH, imageData: origData };
      onOriginalImageReady?.(origData);
    }

    // 2. Lấy hoặc tạo bản preview nhanh (<= 720px) để phản hồi kéo thả tức thời không giật
    let fastData: ImageData;
    if (fastPreviewRef.current && fastPreviewRef.current.key === baseKey) {
      fastData = fastPreviewRef.current.imageData;
    } else if (Math.max(outW, outH) <= FAST_PREVIEW_MAX_EDGE) {
      fastData = origData;
      fastPreviewRef.current = { key: baseKey, width: outW, height: outH, imageData: origData };
    } else {
      const fScale = FAST_PREVIEW_MAX_EDGE / Math.max(outW, outH);
      const fFullW = Math.max(1, Math.round(fullW * fScale));
      const fFullH = Math.max(1, Math.round(fullH * fScale));
      const fastCanvas = renderOrientedOnly(img, params, fFullW, fFullH, applyCrop);
      const fctx = fastCanvas.getContext('2d', { willReadFrequently: true });
      if (!fctx) return;
      fastData = fctx.getImageData(0, 0, fastCanvas.width, fastCanvas.height);
      fastPreviewRef.current = {
        key: baseKey,
        width: fastCanvas.width,
        height: fastCanvas.height,
        imageData: fastData,
      };
    }

    setCanvasDims({ w: outW, h: outH });

    // Vẽ canvas ảnh gốc (chỉ dùng cho Split / Hold Original / Side by Side)
    if (originalCanvasRef.current) {
      const oc = originalCanvasRef.current;
      if (oc.width !== outW || oc.height !== outH) {
        oc.width = outW;
        oc.height = outH;
      }
      const octx = oc.getContext('2d');
      octx?.putImageData(origData, 0, 0);
    }

    // 3. Render đồng bộ tức thời (fast sync) ngay trong cùng frame để kéo thanh trượt thấy ảnh biến đổi ngay!
    const seq = ++renderSeqRef.current;
    try {
      const fastProcessed = imageWorkerClient.processSync(fastData, params, {
        skipGrain: Math.max(outW, outH) > FAST_PREVIEW_MAX_EDGE,
      });
      paintToEditedCanvas(fastProcessed, outW, outH);
    } catch {
      // Nếu có lỗi bất thường, vẫn tiếp tục thử render độ nét cao bên dưới
    }

    // 4. Nâng lên độ nét đầy đủ (previewMaxEdge) qua Web Worker (có fallback main thread) sau khi dừng kéo 90ms
    if (hiResTimerRef.current) {
      window.clearTimeout(hiResTimerRef.current);
      hiResTimerRef.current = null;
    }

    if (Math.max(outW, outH) > FAST_PREVIEW_MAX_EDGE) {
      hiResTimerRef.current = window.setTimeout(() => {
        if (seq !== renderSeqRef.current) return;
        imageWorkerClient
          .processAsync(origData, params)
          .then((processed) => {
            if (seq !== renderSeqRef.current) return;
            paintToEditedCanvas(processed, outW, outH);
          })
          .catch(() => {
            if (seq !== renderSeqRef.current) return;
            const fallback = imageWorkerClient.processSync(origData, params);
            paintToEditedCanvas(fallback, outW, outH);
          });
      }, 90);
    }

    return () => {
      if (hiResTimerRef.current) {
        window.clearTimeout(hiResTimerRef.current);
        hiResTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo?.params, loadedKey, cropMode, viewMode]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    } else {
      containerRef.current.requestFullscreen().catch(() => undefined);
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (!photo) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setFitMode(false);
    setZoom((prev) => Math.max(0.25, Math.min(4, Number((prev * factor).toFixed(2)))));
  };

  const handleStagePointerDown = (e: React.PointerEvent) => {
    if (cropMode || draggingSplit.current) return;
    if (fitMode || zoom <= 1) return;
    setIsPanning(true);
    panStart.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };

  const handleStagePointerMove = (e: React.PointerEvent) => {
    if (draggingSplit.current && stageRef.current) {
      const rect = stageRef.current.getBoundingClientRect();
      const pct = Math.max(4, Math.min(96, ((e.clientX - rect.left) / rect.width) * 100));
      setSplitPos(pct);
      return;
    }
    if (isPanning) {
      setPan({
        x: panStart.current.px + (e.clientX - panStart.current.x),
        y: panStart.current.py + (e.clientY - panStart.current.y),
      });
    }
  };

  const handleStagePointerUp = () => {
    draggingSplit.current = false;
    setIsPanning(false);
  };

  // Kích thước hướng hiện tại của ảnh gốc (để tính đúng tỷ lệ ngang/dọc/vuông khi crop)
  const orientedW = photo
    ? photo.params.crop.rotate === 90 || photo.params.crop.rotate === 270
      ? photo.height
      : photo.width
    : 1;
  const orientedH = photo
    ? photo.params.crop.rotate === 90 || photo.params.crop.rotate === 270
      ? photo.width
      : photo.height
    : 1;

  const startCropDrag = (type: CropHandleType, e: React.PointerEvent) => {
    if (!photo) return;
    e.stopPropagation();
    cropDrag.current = {
      type,
      startX: e.clientX,
      startY: e.clientY,
      initial: { ...photo.params.crop },
    };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };

  const moveCropDrag = (e: React.PointerEvent) => {
    if (!cropDrag.current || !photo || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dx = (e.clientX - cropDrag.current.startX) / rect.width;
    const dy = (e.clientY - cropDrag.current.startY) / rect.height;
    const init = cropDrag.current.initial;
    const minSize = 0.08;
    const next = { ...init };

    if (cropDrag.current.type === 'move') {
      next.x = Math.max(0, Math.min(1 - init.width, init.x + dx));
      next.y = Math.max(0, Math.min(1 - init.height, init.y + dy));
    } else {
      let x1 = init.x;
      let y1 = init.y;
      let x2 = init.x + init.width;
      let y2 = init.y + init.height;

      const t = cropDrag.current.type;
      if (t.includes('w')) x1 = Math.max(0, Math.min(x2 - minSize, init.x + dx));
      if (t.includes('e')) x2 = Math.min(1, Math.max(x1 + minSize, init.x + init.width + dx));
      if (t.includes('n')) y1 = Math.max(0, Math.min(y2 - minSize, init.y + dy));
      if (t.includes('s')) y2 = Math.min(1, Math.max(y1 + minSize, init.y + init.height + dy));

      const targetRatio = resolveCropRatio(init.aspect, orientedW, orientedH);
      if (targetRatio && orientedW > 0 && orientedH > 0) {
        const imgAspect = orientedW / orientedH;
        const normRatio = targetRatio / imgAspect;
        // Giữ đúng tỷ lệ khi kéo góc hoặc cạnh
        if (t === 'n' || t === 's') {
          const desiredW = (y2 - y1) * normRatio;
          const cx = (x1 + x2) / 2;
          let nw = Math.min(1, Math.max(minSize, desiredW));
          let nh = y2 - y1;
          if (desiredW > 1) {
            nw = 1;
            nh = nw / normRatio;
            if (t === 'n') y1 = y2 - nh;
            else y2 = y1 + nh;
          }
          x1 = Math.max(0, Math.min(1 - nw, cx - nw / 2));
          x2 = x1 + nw;
        } else {
          const desiredH = (x2 - x1) / normRatio;
          if (desiredH <= 1 - y1) {
            y2 = y1 + Math.max(minSize, desiredH);
          } else {
            y2 = 1;
            const nh = y2 - y1;
            const nw = Math.max(minSize, nh * normRatio);
            if (t.includes('w')) x1 = Math.max(0, x2 - nw);
            else x2 = Math.min(1, x1 + nw);
          }
        }
      }

      next.x = x1;
      next.y = y1;
      next.width = Math.max(minSize, Math.min(1 - x1, x2 - x1));
      next.height = Math.max(minSize, Math.min(1 - y1, y2 - y1));
    }

    onUpdateCrop(next, false);
  };

  const endCropDrag = () => {
    if (cropDrag.current && photo) {
      cropDrag.current = null;
      onUpdateCrop({ ...photo.params.crop }, true);
    }
  };

  const quickApplyAspect = (aspect: CropAspectKey) => {
    if (!photo) return;
    onUpdateCrop(computeCenteredCrop(photo.params.crop, aspect, orientedW, orientedH), true);
  };

  const flipCropOrientation = () => {
    if (!photo) return;
    const cur = photo.params.crop.aspect;
    const mapped = FLIP_ASPECT_MAP[cur];
    if (mapped) {
      quickApplyAspect(mapped);
      return;
    }
    const orient = getCropOrientation(photo.params.crop, orientedW, orientedH);
    quickApplyAspect(orient === 'landscape' ? '2:3' : '3:2');
  };

  const effectiveMode: ViewMode = holdOriginal ? 'original' : viewMode;
  const displayScale = fitMode ? 1 : zoom;
  const currentOrient = photo
    ? getCropOrientation(photo.params.crop, orientedW, orientedH)
    : 'landscape';

  return (
    <section
      ref={containerRef}
      className="flex-1 min-w-0 flex flex-col bg-[#0f1012] overflow-hidden relative"
    >
      {/* Top Viewport Toolbar */}
      <div className="h-9 shrink-0 flex items-center justify-between gap-3 px-3 bg-[#141619] border-b border-[#262a31] text-[11px] select-none">
        {/* Photo metadata */}
        <div className="flex items-center gap-2 min-w-0 text-[#9aa2af]">
          {photo ? (
            <>
              <span className="text-[#eceef1] font-medium truncate max-w-[180px]">
                {photo.name}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
                {photo.width}×{photo.height}
              </span>
              <span aria-hidden="true" className="hidden md:inline">
                ·
              </span>
              <span className="hidden md:inline whitespace-nowrap shrink-0">{photo.format}</span>
              <span aria-hidden="true" className="hidden lg:inline">
                ·
              </span>
              <span className="hidden lg:inline font-mono tabular-nums whitespace-nowrap shrink-0">
                {formatBytes(photo.sizeBytes)}
              </span>
            </>
          ) : (
            <span>{lang === 'vi' ? 'Chưa chọn ảnh' : 'No photo selected'}</span>
          )}
        </div>

        {/* View Mode segmented buttons */}
        <div className="flex items-center gap-1 shrink-0">
          <div className="flex items-center gap-0.5 p-0.5 rounded bg-[#0f1012] border border-[#262a31]">
            <button
              type="button"
              onClick={() => onViewModeChange('single')}
              className={`px-2 py-1 rounded-sm inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'single'
                  ? 'bg-[#2a2e35] text-[#eceef1]'
                  : 'text-[#8b93a1] hover:text-[#eceef1]'
              }`}
              title={lang === 'vi' ? 'Xem một ảnh' : 'Single view'}
            >
              <Square className="w-3 h-3" />
              <span className="hidden xl:inline">{lang === 'vi' ? 'Đơn' : 'Single'}</span>
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('split')}
              className={`px-2 py-1 rounded-sm inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'split'
                  ? 'bg-[#2a2e35] text-[#eceef1]'
                  : 'text-[#8b93a1] hover:text-[#eceef1]'
              }`}
              title={lang === 'vi' ? 'So sánh chia đôi' : 'Split Before/After'}
            >
              <SplitSquareHorizontal className="w-3 h-3" />
              <span className="hidden xl:inline">{lang === 'vi' ? 'Chia đôi' : 'Split'}</span>
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('sideBySide')}
              className={`px-2 py-1 rounded-sm inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'sideBySide'
                  ? 'bg-[#2a2e35] text-[#eceef1]'
                  : 'text-[#8b93a1] hover:text-[#eceef1]'
              }`}
              title={lang === 'vi' ? 'Song song Trước / Sau' : 'Side by Side'}
            >
              <Columns2 className="w-3 h-3" />
              <span className="hidden xl:inline">{lang === 'vi' ? 'Trước/Sau' : 'Compare'}</span>
            </button>
          </div>

          <button
            type="button"
            onPointerDown={() => setHoldOriginal(true)}
            onPointerUp={() => setHoldOriginal(false)}
            onPointerLeave={() => setHoldOriginal(false)}
            className={`px-2 py-1 rounded-sm inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
              holdOriginal
                ? 'bg-[#d9922a] text-[#111214]'
                : 'text-[#9aa2af] hover:text-[#eceef1] hover:bg-[#22252b]'
            }`}
            title={lang === 'vi' ? 'Nhấn giữ xem ảnh gốc' : 'Hold to view original'}
          >
            <Eye className="w-3 h-3" />
            <span className="hidden lg:inline">{lang === 'vi' ? 'Gốc' : 'Orig'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleCropMode}
            className={`px-2 py-1 rounded-sm inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
              cropMode
                ? 'bg-[#d9922a] text-[#111214] font-semibold'
                : 'text-[#9aa2af] hover:text-[#eceef1] hover:bg-[#22252b]'
            }`}
            title={lang === 'vi' ? 'Chế độ cắt ảnh' : 'Crop tool'}
          >
            <Crop className="w-3 h-3" />
            <span className="hidden lg:inline">{lang === 'vi' ? 'Cắt' : 'Crop'}</span>
          </button>
        </div>

        {/* Zoom & Fullscreen */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              setFitMode(false);
              setZoom((z) => Math.max(0.25, Number((z - 0.25).toFixed(2))));
            }}
            className="p-1 text-[#9aa2af] hover:text-[#eceef1] hover:bg-[#22252b] rounded-sm"
            aria-label="Zoom out"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setFitMode(true);
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className="px-1.5 py-0.5 text-[11px] font-mono tabular-nums text-[#cfd5df] hover:bg-[#22252b] rounded-sm whitespace-nowrap shrink-0"
          >
            {fitMode ? (lang === 'vi' ? 'Vừa' : 'Fit') : `${Math.round(zoom * 100)}%`}
          </button>
          <button
            type="button"
            onClick={() => {
              setFitMode(false);
              setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))));
            }}
            className="p-1 text-[#9aa2af] hover:text-[#eceef1] hover:bg-[#22252b] rounded-sm"
            aria-label="Zoom in"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowHistogram((v) => !v)}
            className={`px-1.5 py-0.5 text-[11px] rounded-sm transition-colors whitespace-nowrap shrink-0 ${
              showHistogram ? 'text-[#e5a13d] bg-[#22252b]' : 'text-[#8b93a1] hover:text-[#eceef1]'
            }`}
            title="Histogram"
          >
            RGB
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-1 text-[#9aa2af] hover:text-[#eceef1] hover:bg-[#22252b] rounded-sm"
            aria-label="Fullscreen"
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Main Stage */}
      <div
        className={`flex-1 relative overflow-hidden flex items-center justify-center studio-stage p-4 select-none ${
          !fitMode && zoom > 1 && !cropMode ? (isPanning ? 'cursor-grabbing' : 'cursor-grab') : ''
        }`}
        onWheel={handleWheel}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerLeave={handleStagePointerUp}
      >
        {!photo ? (
          <div className="text-center space-y-2 max-w-sm">
            <p className="text-[14px] font-medium text-[#cfd5df]">
              {lang === 'vi' ? 'Chưa có ảnh trong khung làm việc' : 'No photo in workspace'}
            </p>
            <p className="text-[12px] text-[#7c8492]">
              {lang === 'vi'
                ? 'Nhấn "Thêm ảnh" hoặc "Thư mục" ở thanh bên trái để bắt đầu chỉnh màu offline.'
                : 'Click Add Photos or Folder on the left sidebar to start offline grading.'}
            </p>
          </div>
        ) : (
          <div
            className="relative flex items-center justify-center w-full h-full"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${displayScale})`,
              transformOrigin: 'center center',
            }}
          >
            {effectiveMode === 'sideBySide' && !cropMode ? (
              <div className="flex items-center justify-center gap-3 w-full h-full">
                <div className="relative flex-1 h-full flex items-center justify-center">
                  <canvas
                    ref={originalCanvasRef}
                    className="max-w-full max-h-full object-contain shadow-2xl border border-[#262a31]"
                  />
                  <span className="absolute bottom-2 left-2 px-2 py-0.5 text-[10px] font-medium bg-black/70 text-white/90 rounded-sm">
                    {lang === 'vi' ? 'Gốc (Before)' : 'Before'}
                  </span>
                </div>
                <div className="relative flex-1 h-full flex items-center justify-center">
                  <canvas
                    ref={editedCanvasRef}
                    className="max-w-full max-h-full object-contain shadow-2xl border border-[#262a31]"
                  />
                  <span className="absolute bottom-2 right-2 px-2 py-0.5 text-[10px] font-medium bg-black/70 text-[#f0b44c] rounded-sm">
                    {lang === 'vi' ? 'Đã chỉnh (After)' : 'After'}
                  </span>
                </div>
              </div>
            ) : (
              <div
                ref={stageRef}
                className="relative inline-flex items-center justify-center max-w-full max-h-full shadow-2xl"
                style={{ lineHeight: 0 }}
              >
                {/* Canvas ảnh đã chỉnh (ẩn hoàn toàn khi giữ nút Gốc) */}
                <canvas
                  ref={editedCanvasRef}
                  className="max-w-full max-h-[calc(100vh-220px)] w-auto h-auto block"
                  style={{
                    visibility: effectiveMode === 'original' ? 'hidden' : 'visible',
                  }}
                />

                {/* Canvas ảnh gốc (chỉ hiển thị khi nhấn giữ Gốc hoặc chế độ Chia đôi) */}
                <canvas
                  ref={originalCanvasRef}
                  className="absolute inset-0 w-full h-full block pointer-events-none"
                  style={{
                    display:
                      effectiveMode === 'original' || (effectiveMode === 'split' && !cropMode)
                        ? 'block'
                        : 'none',
                    clipPath:
                      effectiveMode === 'split' && !cropMode
                        ? `inset(0 ${100 - splitPos}% 0 0)`
                        : undefined,
                  }}
                />

                {/* Split divider handle */}
                {effectiveMode === 'split' && !cropMode && (
                  <>
                    <div
                      className="absolute inset-y-0 w-[1.5px] bg-white/90 shadow cursor-ew-resize z-20"
                      style={{ left: `${splitPos}%` }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        draggingSplit.current = true;
                        (e.currentTarget.parentElement as Element).setPointerCapture(e.pointerId);
                      }}
                    >
                      <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-6 h-6 rounded-full bg-[#17191c]/90 border border-white/85 flex items-center justify-center text-[10px] text-white shadow">
                        ↔
                      </div>
                    </div>
                    <span className="absolute top-2 left-2 px-1.5 py-0.5 text-[10px] font-medium bg-black/65 text-white/90 rounded-sm pointer-events-none z-10">
                      {lang === 'vi' ? 'Gốc' : 'Before'}
                    </span>
                    <span className="absolute top-2 right-2 px-1.5 py-0.5 text-[10px] font-medium bg-black/65 text-[#f0b44c] rounded-sm pointer-events-none z-10">
                      {lang === 'vi' ? 'Sau' : 'After'}
                    </span>
                  </>
                )}

                {effectiveMode === 'original' && !cropMode && (
                  <span className="absolute top-2 left-2 px-2 py-0.5 text-[10px] font-medium bg-black/75 text-white rounded-sm pointer-events-none">
                    {lang === 'vi' ? 'Ảnh gốc (Before)' : 'Original'}
                  </span>
                )}

                {/* Khung cắt tương tác (kéo cả 4 góc, 4 cạnh và di chuyển) */}
                {cropMode && (
                  <div
                    className="absolute inset-0 z-30"
                    onPointerMove={moveCropDrag}
                    onPointerUp={endCropDrag}
                    onPointerLeave={endCropDrag}
                  >
                    <div
                      className="absolute border-2 border-white/95 shadow-[0_0_0_9999px_rgba(0,0,0,0.62)] cursor-move"
                      style={{
                        left: `${photo.params.crop.x * 100}%`,
                        top: `${photo.params.crop.y * 100}%`,
                        width: `${photo.params.crop.width * 100}%`,
                        height: `${photo.params.crop.height * 100}%`,
                      }}
                      onPointerDown={(e) => startCropDrag('move', e)}
                    >
                      {/* Lưới bố cục 1/3 */}
                      <div className="absolute inset-y-0 left-1/3 w-px bg-white/35 pointer-events-none" />
                      <div className="absolute inset-y-0 left-2/3 w-px bg-white/35 pointer-events-none" />
                      <div className="absolute inset-x-0 top-1/3 h-px bg-white/35 pointer-events-none" />
                      <div className="absolute inset-x-0 top-2/3 h-px bg-white/35 pointer-events-none" />

                      {/* Nhãn kích thước vùng cắt */}
                      <div className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-[10px] font-mono tabular-nums text-[#f0b44c] pointer-events-none leading-none">
                        {Math.round(orientedW * photo.params.crop.width)}×
                        {Math.round(orientedH * photo.params.crop.height)}
                        {' · '}
                        {currentOrient === 'square'
                          ? lang === 'vi'
                            ? 'Vuông'
                            : 'Square'
                          : currentOrient === 'landscape'
                            ? lang === 'vi'
                              ? 'Ngang'
                              : 'Landscape'
                            : lang === 'vi'
                              ? 'Dọc'
                              : 'Portrait'}
                      </div>

                      {/* 4 góc kéo */}
                      {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                        <div
                          key={corner}
                          onPointerDown={(e) => startCropDrag(corner, e)}
                          className={`absolute w-3.5 h-3.5 bg-[#d9922a] border border-white rounded-[2px] ${
                            corner === 'nw'
                              ? '-top-1.5 -left-1.5 cursor-nwse-resize'
                              : corner === 'ne'
                                ? '-top-1.5 -right-1.5 cursor-nesw-resize'
                                : corner === 'sw'
                                  ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                                  : '-bottom-1.5 -right-1.5 cursor-nwse-resize'
                          }`}
                        />
                      ))}

                      {/* 4 cạnh kéo */}
                      <div
                        onPointerDown={(e) => startCropDrag('n', e)}
                        className="absolute -top-1 left-1/2 -translate-x-1/2 w-7 h-1.5 bg-white/90 rounded-full cursor-ns-resize"
                      />
                      <div
                        onPointerDown={(e) => startCropDrag('s', e)}
                        className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-7 h-1.5 bg-white/90 rounded-full cursor-ns-resize"
                      />
                      <div
                        onPointerDown={(e) => startCropDrag('w', e)}
                        className="absolute -left-1 top-1/2 -translate-y-1/2 h-7 w-1.5 bg-white/90 rounded-full cursor-ew-resize"
                      />
                      <div
                        onPointerDown={(e) => startCropDrag('e', e)}
                        className="absolute -right-1 top-1/2 -translate-y-1/2 h-7 w-1.5 bg-white/90 rounded-full cursor-ew-resize"
                      />
                    </div>
                  </div>
                )}

                {/* Interactive Radial / Linear Mask Overlay */}
                {!cropMode &&
                  activeMaskId &&
                  onUpdateMask &&
                  (() => {
                    const activeMask = (photo.params.masks || []).find(
                      (m) => m.id === activeMaskId && m.enabled
                    );
                    if (!activeMask) return null;
                    return (
                      <svg
                        viewBox="0 0 100 100"
                        preserveAspectRatio="none"
                        className="absolute inset-0 w-full h-full z-20 pointer-events-none"
                      >
                        {activeMask.type === 'radial' ? (
                          <ellipse
                            cx={activeMask.x * 100}
                            cy={activeMask.y * 100}
                            rx={activeMask.rx * 100}
                            ry={activeMask.ry * 100}
                            fill="rgba(217,146,42,0.06)"
                            stroke="#f0b44c"
                            strokeWidth="0.45"
                            strokeDasharray="1.8 1.2"
                          />
                        ) : (
                          <line
                            x1={activeMask.x * 100}
                            y1={activeMask.y * 100}
                            x2={activeMask.x2 * 100}
                            y2={activeMask.y2 * 100}
                            stroke="#f0b44c"
                            strokeWidth="0.45"
                            strokeDasharray="1.8 1.2"
                          />
                        )}
                      </svg>
                    );
                  })()}
                {!cropMode &&
                  activeMaskId &&
                  onUpdateMask &&
                  (() => {
                    const activeMask = (photo.params.masks || []).find(
                      (m) => m.id === activeMaskId && m.enabled
                    );
                    if (!activeMask) return null;
                    const moveHandler = (e: React.PointerEvent) => {
                      if (!maskDragRef.current || !stageRef.current) return;
                      const rect = stageRef.current.getBoundingClientRect();
                      const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                      const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
                      const { mode, mask } = maskDragRef.current;
                      if (mode === 'center') {
                        onUpdateMask({ ...mask, x: nx, y: ny }, false);
                      } else if (mode === 'end') {
                        onUpdateMask({ ...mask, x2: nx, y2: ny }, false);
                      } else if (mode === 'edgeX') {
                        const rx = Math.max(0.06, Math.min(0.9, Math.abs(nx - mask.x)));
                        onUpdateMask({ ...mask, rx }, false);
                      } else if (mode === 'edgeY') {
                        const ry = Math.max(0.06, Math.min(0.9, Math.abs(ny - mask.y)));
                        onUpdateMask({ ...mask, ry }, false);
                      }
                    };
                    const upHandler = () => {
                      if (!maskDragRef.current) return;
                      maskDragRef.current = null;
                      onUpdateMask(activeMask, true);
                    };
                    return (
                      <div
                        className="absolute inset-0 z-[25] pointer-events-none"
                        onPointerMove={moveHandler}
                        onPointerUp={upHandler}
                      >
                        <button
                          type="button"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            maskDragRef.current = { mode: 'center', mask: activeMask };
                            (e.currentTarget.parentElement as Element).setPointerCapture(
                              e.pointerId
                            );
                          }}
                          style={{ left: `${activeMask.x * 100}%`, top: `${activeMask.y * 100}%` }}
                          className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-[#d9922a] border-2 border-white shadow cursor-move"
                          title={activeMask.type === 'radial' ? 'Kéo tâm vùng tròn' : 'Kéo điểm đầu'}
                        />
                        {activeMask.type === 'radial' ? (
                          <>
                            <button
                              type="button"
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                maskDragRef.current = { mode: 'edgeX', mask: activeMask };
                                (e.currentTarget.parentElement as Element).setPointerCapture(
                                  e.pointerId
                                );
                              }}
                              style={{
                                left: `${Math.min(0.98, activeMask.x + activeMask.rx) * 100}%`,
                                top: `${activeMask.y * 100}%`,
                              }}
                              className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-white border border-[#17191c] shadow cursor-ew-resize"
                              title="Kéo thay đổi chiều rộng"
                            />
                            <button
                              type="button"
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                maskDragRef.current = { mode: 'edgeY', mask: activeMask };
                                (e.currentTarget.parentElement as Element).setPointerCapture(
                                  e.pointerId
                                );
                              }}
                              style={{
                                left: `${activeMask.x * 100}%`,
                                top: `${Math.min(0.98, activeMask.y + activeMask.ry) * 100}%`,
                              }}
                              className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-white border border-[#17191c] shadow cursor-ns-resize"
                              title="Kéo thay đổi chiều cao"
                            />
                          </>
                        ) : (
                          <button
                            type="button"
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              maskDragRef.current = { mode: 'end', mask: activeMask };
                              (e.currentTarget.parentElement as Element).setPointerCapture(
                                e.pointerId
                              );
                            }}
                            style={{
                              left: `${activeMask.x2 * 100}%`,
                              top: `${activeMask.y2 * 100}%`,
                            }}
                            className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white border-2 border-[#d9922a] shadow cursor-move"
                            title="Kéo điểm kết thúc"
                          />
                        )}
                      </div>
                    );
                  })()}
              </div>
            )}
          </div>
        )}

        {/* Thanh công cụ cắt nhanh nổi ngay trên màn hình khi bật chế độ Cắt */}
        {photo && cropMode && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-40 flex items-center gap-1 px-2 py-1.5 rounded-md bg-[#17191c]/95 border border-[#323740] shadow-2xl backdrop-blur-sm text-[11px] flex-wrap justify-center max-w-[96%]">
            <button
              type="button"
              onClick={() => quickApplyAspect('free')}
              className={`px-2 py-1 rounded transition-colors ${
                photo.params.crop.aspect === 'free'
                  ? 'bg-[#2e333c] text-[#eceef1]'
                  : 'text-[#a1a8b3] hover:text-[#eceef1] hover:bg-[#242830]'
              }`}
            >
              {lang === 'vi' ? 'Tự do' : 'Free'}
            </button>
            <button
              type="button"
              onClick={() => quickApplyAspect('1:1')}
              className={`px-2 py-1 rounded inline-flex items-center gap-1 transition-colors ${
                photo.params.crop.aspect === '1:1'
                  ? 'bg-[#2e333c] text-[#f0b44c]'
                  : 'text-[#a1a8b3] hover:text-[#eceef1] hover:bg-[#242830]'
              }`}
            >
              <Square className="w-3 h-3" />
              <span>1:1</span>
            </button>
            <button
              type="button"
              onClick={() => quickApplyAspect('3:2')}
              className={`px-2 py-1 rounded inline-flex items-center gap-1 transition-colors ${
                photo.params.crop.aspect === '3:2'
                  ? 'bg-[#2e333c] text-[#f0b44c]'
                  : 'text-[#a1a8b3] hover:text-[#eceef1] hover:bg-[#242830]'
              }`}
            >
              <RectangleHorizontal className="w-3.5 h-3.5" />
              <span>{lang === 'vi' ? 'Ngang' : 'Land'}</span>
            </button>
            <button
              type="button"
              onClick={() => quickApplyAspect('2:3')}
              className={`px-2 py-1 rounded inline-flex items-center gap-1 transition-colors ${
                photo.params.crop.aspect === '2:3'
                  ? 'bg-[#2e333c] text-[#f0b44c]'
                  : 'text-[#a1a8b3] hover:text-[#eceef1] hover:bg-[#242830]'
              }`}
            >
              <RectangleVertical className="w-3.5 h-3.5" />
              <span>{lang === 'vi' ? 'Dọc' : 'Port'}</span>
            </button>
            <button
              type="button"
              onClick={flipCropOrientation}
              className="px-2 py-1 rounded inline-flex items-center gap-1 text-[#cfd5df] hover:bg-[#242830] transition-colors"
              title={lang === 'vi' ? 'Đảo chiều Dọc ↔ Ngang' : 'Swap orientation'}
            >
              <ArrowLeftRight className="w-3 h-3" />
              <span className="hidden md:inline">{lang === 'vi' ? 'Đảo hướng' : 'Swap'}</span>
            </button>
            {selectedCount > 1 && onApplyCropToSelected && (
              <button
                type="button"
                onClick={onApplyCropToSelected}
                className="px-2 py-1 rounded inline-flex items-center gap-1 bg-[#2a241b] hover:bg-[#362d20] border border-[#4d3c23] text-[#f0b44c] font-medium transition-colors"
              >
                <CopyCheck className="w-3.5 h-3.5" />
                <span>
                  {lang === 'vi' ? `Áp dụng (${selectedCount} ảnh)` : `Apply (${selectedCount})`}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={onToggleCropMode}
              className="px-2.5 py-1 rounded inline-flex items-center gap-1 bg-[#d9922a] hover:bg-[#e5a13d] text-[#111214] font-semibold transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{lang === 'vi' ? 'Xong' : 'Done'}</span>
            </button>
          </div>
        )}

        {/* Live RGB Histogram Floating Widget */}
        {photo && showHistogram && (
          <div className="absolute top-3 right-3 w-[164px] rounded border border-[#2b2f36] bg-[#141619]/88 backdrop-blur-sm p-1.5 pointer-events-none">
            <canvas ref={histCanvasRef} width={152} height={48} className="w-full h-[48px] block" />
          </div>
        )}
      </div>
    </section>
  );
};

function renderOrientedOnly(
  img: HTMLImageElement,
  params: EditParams,
  fullW: number,
  fullH: number,
  applyCrop: boolean
): HTMLCanvasElement {
  const rot = params.crop.rotate;
  const flipH = params.crop.flipH;
  const flipV = params.crop.flipV;
  const straightenRad = (params.crop.straighten * Math.PI) / 180;
  const swapDims = rot === 90 || rot === 270;

  const cx = applyCrop ? params.crop.x : 0;
  const cy = applyCrop ? params.crop.y : 0;
  const cw = applyCrop ? Math.max(0.05, Math.min(1 - cx, params.crop.width)) : 1;
  const ch = applyCrop ? Math.max(0.05, Math.min(1 - cy, params.crop.height)) : 1;

  const outW = Math.max(1, Math.round(fullW * cw));
  const outH = Math.max(1, Math.round(fullH * ch));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  ctx.save();
  ctx.translate(-cx * fullW, -cy * fullH);
  ctx.translate(fullW / 2, fullH / 2);

  if (Math.abs(straightenRad) > 0.0005) {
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

  return canvas;
}

function drawHistogram(canvas: HTMLCanvasElement | null, hist: HistogramData): void {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);

  const drawChannel = (arr: Uint32Array, fill: string) => {
    ctx.beginPath();
    ctx.moveTo(0, height);
    for (let x = 0; x < width; x++) {
      const bin = Math.min(255, Math.floor((x / width) * 256));
      const v = Math.min(1, arr[bin] / hist.max);
      ctx.lineTo(x, height - v * (height - 2));
    }
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };

  ctx.globalCompositeOperation = 'screen';
  drawChannel(hist.r, 'rgba(225, 76, 76, 0.45)');
  drawChannel(hist.g, 'rgba(84, 194, 112, 0.45)');
  drawChannel(hist.b, 'rgba(76, 146, 232, 0.45)');
  ctx.globalCompositeOperation = 'source-over';
  drawChannel(hist.luma, 'rgba(235, 238, 242, 0.16)');
}
