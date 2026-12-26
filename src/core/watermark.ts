import {
  StampAnchor,
  StampConfig,
  StampLayer,
  StampPositionOverride,
  WatermarkSettings,
} from '../types/editor';
import { uid } from '../core/defaults';

export const STAMP_FONT_OPTIONS = [
  { label: 'Be Vietnam Pro', value: '"Be Vietnam Pro", "Manrope", sans-serif' },
  { label: 'Manrope', value: '"Manrope", sans-serif' },
  { label: 'Arial / Helvetica', value: 'Arial, Helvetica, sans-serif' },
  { label: 'Times New Roman', value: '"Times New Roman", Times, serif' },
  { label: 'Georgia', value: 'Georgia, serif' },
  { label: 'JetBrains Mono', value: '"JetBrains Mono", monospace' },
];

export function createDefaultTextLayer(index = 1): StampLayer {
  return {
    id: uid('st_txt'),
    kind: 'text',
    name: index === 1 ? 'Dòng chữ chính' : `Chữ ${index}`,
    visible: true,
    anchor: 'bottomCenter',
    x: 0.5,
    y: 0.9,
    sizePercent: 5.5,
    opacity: 92,
    sharpness: 85,
    marginPercent: 3.5,
    text: 'Đơn vị / Tác giả ảnh',
    fontFamily: '"Be Vietnam Pro", "Manrope", sans-serif',
    bold: true,
    italic: false,
    textStyle: 'outlineOnly',
    color: '#FFFFFF',
    strokeColor: '#111214',
    strokeWidth: 2.5,
  };
}

export function createDefaultLogoLayer(
  logoDataUrl: string,
  logoName: string,
  index = 1
): StampLayer {
  return {
    id: uid('st_logo'),
    kind: 'logo',
    name: logoName || `Logo ${index}`,
    visible: true,
    anchor: index === 1 ? 'topLeft' : index === 2 ? 'topRight' : 'bottomRight',
    x: index === 1 ? 0.1 : index === 2 ? 0.9 : 0.85,
    y: index <= 2 ? 0.12 : 0.86,
    sizePercent: 10,
    opacity: 92,
    sharpness: 75,
    marginPercent: 3,
    logoDataUrl,
    logoName,
  };
}

export function createDefaultStampConfig(): StampConfig {
  return {
    enabled: false,
    layers: [createDefaultTextLayer(1)],
    autoRememberPerPhoto: false,
    perPhotoPositions: {},
  };
}

export interface RenderedLayerBox {
  id: string;
  x: number; // px top-left
  y: number;
  width: number;
  height: number;
}

function resolveNinePointAnchor(
  canvasW: number,
  canvasH: number,
  boxW: number,
  boxH: number,
  marginPx: number,
  anchor: StampAnchor,
  freeX: number,
  freeY: number
): { x: number; y: number } {
  if (anchor === 'free') {
    return {
      x: freeX * canvasW - boxW / 2,
      y: freeY * canvasH - boxH / 2,
    };
  }
  let x = marginPx;
  let y = marginPx;

  if (anchor === 'topCenter' || anchor === 'center' || anchor === 'bottomCenter') {
    x = (canvasW - boxW) / 2;
  } else if (anchor === 'topRight' || anchor === 'middleRight' || anchor === 'bottomRight') {
    x = canvasW - boxW - marginPx;
  }

  if (anchor === 'middleLeft' || anchor === 'center' || anchor === 'middleRight') {
    y = (canvasH - boxH) / 2;
  } else if (anchor === 'bottomLeft' || anchor === 'bottomCenter' || anchor === 'bottomRight') {
    y = canvasH - boxH - marginPx;
  }

  return { x, y };
}

/**
 * Renders all visible multi-text & multi-logo stamp layers onto a canvas.
 * Identical proportion math is used in both the interactive preview modal and full-res exports.
 * Returns pixel bounding boxes for each rendered layer (used for drag & resize handles).
 */
export function renderStampLayersToCanvas(
  canvas: HTMLCanvasElement,
  layers: StampLayer[],
  logoImages: Record<string, HTMLImageElement | null | undefined>,
  overrides?: Record<string, StampPositionOverride>
): RenderedLayerBox[] {
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];

  const w = canvas.width;
  const h = canvas.height;
  const shortEdge = Math.min(w, h);
  const boxes: RenderedLayerBox[] = [];

  for (const raw of layers) {
    if (!raw.visible) continue;
    const ov = overrides?.[raw.id];
    const anchor = ov?.anchor ?? raw.anchor;
    const freeX = ov?.x ?? raw.x;
    const freeY = ov?.y ?? raw.y;
    const sizePct = ov?.sizePercent ?? raw.sizePercent;
    const marginPx = Math.round(shortEdge * ((raw.marginPercent ?? 3) / 100));
    const opacity = Math.max(0.05, Math.min(1, (raw.opacity ?? 90) / 100));
    const sharpRatio = Math.max(0, Math.min(1, (raw.sharpness ?? 75) / 100));

    ctx.save();
    ctx.globalAlpha = opacity;

    if (raw.kind === 'logo') {
      const img = logoImages[raw.id];
      if (!img || !img.complete || img.naturalWidth <= 0) {
        ctx.restore();
        continue;
      }
      const targetW = Math.max(12, w * (sizePct / 100));
      const targetH = targetW * (img.naturalHeight / img.naturalWidth);
      const pos = resolveNinePointAnchor(w, h, targetW, targetH, marginPx, anchor, freeX, freeY);

      // Sharpness / contrast boost via canvas filter when supported
      const contrastBoost = 100 + Math.round((sharpRatio - 0.5) * 32);
      try {
        ctx.filter = `contrast(${contrastBoost}%)`;
      } catch {
        // ignore if browser skips filter
      }

      if (sharpRatio < 0.95) {
        ctx.shadowColor = 'rgba(0,0,0,0.34)';
        ctx.shadowBlur = Math.max(1, shortEdge * 0.008 * (1 - sharpRatio * 0.7));
        ctx.shadowOffsetY = Math.max(0, shortEdge * 0.002);
      }

      ctx.drawImage(img, pos.x, pos.y, targetW, targetH);
      ctx.restore();

      boxes.push({
        id: raw.id,
        x: pos.x,
        y: pos.y,
        width: targetW,
        height: targetH,
      });
      continue;
    }

    // Text layer (supports multi-line + 4 press/school styles)
    const rawText = (raw.text || '').trim();
    if (!rawText) {
      ctx.restore();
      continue;
    }

    const lines = rawText.split(/\r?\n/);
    const fontSize = Math.max(10, shortEdge * (sizePct / 100));
    const lineHeight = fontSize * 1.2;
    const weight = raw.bold !== false ? '700' : '400';
    const italic = raw.italic ? 'italic ' : '';
    const family = raw.fontFamily || '"Be Vietnam Pro", "Manrope", sans-serif';
    ctx.font = `${italic}${weight} ${fontSize}px ${family}`;
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;

    let maxLineW = 0;
    for (const line of lines) {
      const m = ctx.measureText(line);
      if (m.width > maxLineW) maxLineW = m.width;
    }

    const style = raw.textStyle || 'outlineOnly';
    const padX = style === 'pressBadge' ? fontSize * 0.45 : 0;
    const padY = style === 'pressBadge' ? fontSize * 0.25 : 0;
    const boxW = Math.max(16, maxLineW + padX * 2);
    const boxH = Math.max(12, lines.length * lineHeight + padY * 2 - (lineHeight - fontSize) * 0.35);

    const pos = resolveNinePointAnchor(w, h, boxW, boxH, marginPx, anchor, freeX, freeY);
    const strokeW = Math.max(1, (fontSize * (raw.strokeWidth ?? 2.5)) / 36);
    const fillColor = raw.color || '#FFFFFF';
    const strokeColor = raw.strokeColor || '#111214';

    if (style === 'pressBadge') {
      ctx.fillStyle = 'rgba(15, 16, 18, 0.72)';
      const radius = Math.max(3, fontSize * 0.16);
      ctx.beginPath();
      ctx.roundRect(pos.x, pos.y, boxW, boxH, radius);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = Math.max(1, fontSize * 0.03);
      ctx.stroke();
    }

    // Configure crisp shadow based on sharpness slider
    const shadowBlur = (1 - sharpRatio) * fontSize * 0.32 + fontSize * 0.04;

    for (let i = 0; i < lines.length; i++) {
      const ly = pos.y + padY + i * lineHeight;
      const lineW = ctx.measureText(lines[i]).width;
      const lx =
        anchor === 'topCenter' || anchor === 'center' || anchor === 'bottomCenter' || anchor === 'free'
          ? pos.x + (boxW - lineW) / 2
          : anchor === 'topRight' || anchor === 'middleRight' || anchor === 'bottomRight'
            ? pos.x + boxW - padX - lineW
            : pos.x + padX;

      if (style === 'outlineOnly') {
        // Transparent inside with crisp outer outline — matches the user's school demo screenshot!
        ctx.shadowColor = 'rgba(0,0,0,0.55)';
        ctx.shadowBlur = shadowBlur;
        ctx.shadowOffsetY = Math.max(1, fontSize * 0.035);
        ctx.strokeStyle = fillColor;
        ctx.lineWidth = Math.max(1.2, strokeW * 1.15);
        ctx.strokeText(lines[i], lx, ly);

        // Subtle inner translucent veil so Vietnamese diacritics read clearly over busy scenes
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = 'rgba(255,255,255,0.10)';
        ctx.fillText(lines[i], lx, ly);
      } else if (style === 'solidOutline') {
        ctx.shadowColor = 'rgba(0,0,0,0.45)';
        ctx.shadowBlur = shadowBlur;
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = strokeW * 2.1;
        ctx.strokeText(lines[i], lx, ly);
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = fillColor;
        ctx.fillText(lines[i], lx, ly);
      } else if (style === 'pressBadge') {
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = fillColor;
        ctx.fillText(lines[i], lx, ly);
      } else {
        // solidShadow
        ctx.shadowColor = fillColor === '#111214' ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.68)';
        ctx.shadowBlur = shadowBlur + fontSize * 0.08;
        ctx.shadowOffsetY = Math.max(1, fontSize * 0.05);
        ctx.fillStyle = fillColor;
        ctx.fillText(lines[i], lx, ly);
      }
    }

    ctx.restore();
    boxes.push({
      id: raw.id,
      x: pos.x,
      y: pos.y,
      width: boxW,
      height: boxH,
    });
  }

  return boxes;
}

/**
 * Legacy single-watermark helper used by ExportModal quick option.
 */
export function applyWatermarkToCanvas(
  canvas: HTMLCanvasElement,
  wm: WatermarkSettings,
  logoImg?: HTMLImageElement | null
): void {
  if (!wm.enabled) return;
  const anchor: StampAnchor =
    wm.position === 'topLeft'
      ? 'topLeft'
      : wm.position === 'topRight'
        ? 'topRight'
        : wm.position === 'bottomLeft'
          ? 'bottomLeft'
          : wm.position === 'center'
            ? 'center'
            : 'bottomRight';

  const layer: StampLayer =
    wm.type === 'logo'
      ? {
          id: 'quick_logo',
          kind: 'logo',
          name: 'Logo',
          visible: true,
          anchor,
          x: 0.5,
          y: 0.5,
          sizePercent: wm.sizePercent,
          opacity: wm.opacity,
          sharpness: 75,
          marginPercent: wm.marginPercent,
          logoDataUrl: wm.logoDataUrl,
        }
      : {
          id: 'quick_text',
          kind: 'text',
          name: 'Watermark',
          visible: true,
          anchor,
          x: 0.5,
          y: 0.5,
          sizePercent: wm.sizePercent * 0.35,
          opacity: wm.opacity,
          sharpness: 80,
          marginPercent: wm.marginPercent,
          text: wm.text,
          fontFamily: '"Be Vietnam Pro", "Manrope", sans-serif',
          bold: true,
          textStyle: 'solidShadow',
          color: wm.color || '#ffffff',
        };

  renderStampLayersToCanvas(canvas, [layer], { quick_logo: logoImg });
}
