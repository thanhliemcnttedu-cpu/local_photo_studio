import React, { useEffect, useRef } from 'react';
import { processImageData } from '../core/colorEngine';
import { createDefaultParams, mergePartialParams } from '../core/defaults';
import { PresetItem } from '../types/editor';

interface PresetPreviewThumbProps {
  sourceImageUrl: string | null;
  preset: PresetItem;
}

// Cache tiny decoded neutral source imageData per URL so 10 preset thumbs render in ~8ms total
const tinySourceCache = new Map<string, Promise<ImageData>>();

function loadTinySource(url: string): Promise<ImageData> {
  const cached = tinySourceCache.get(url);
  if (cached) return cached;

  const p = new Promise<ImageData>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      const w = 64;
      const h = 44;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        reject(new Error('No ctx'));
        return;
      }
      // center-crop cover
      const ir = img.naturalWidth / Math.max(1, img.naturalHeight);
      const tr = w / h;
      let sx = 0;
      let sy = 0;
      let sw = img.naturalWidth;
      let sh = img.naturalHeight;
      if (ir > tr) {
        sw = sh * tr;
        sx = (img.naturalWidth - sw) / 2;
      } else {
        sh = sw / tr;
        sy = (img.naturalHeight - sh) / 2;
      }
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
      resolve(ctx.getImageData(0, 0, w, h));
    };
    img.onerror = () => reject(new Error('Load error'));
    img.src = url;
  });

  tinySourceCache.set(url, p);
  return p;
}

export const PresetPreviewThumb: React.FC<PresetPreviewThumbProps> = ({
  sourceImageUrl,
  preset,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!sourceImageUrl || !canvasRef.current) return;
    let cancelled = false;

    loadTinySource(sourceImageUrl)
      .then((srcData) => {
        if (cancelled || !canvasRef.current) return;
        const full = mergePartialParams(
          createDefaultParams(),
          preset.params,
          preset.includedGroups
        );
        const processed = processImageData(srcData, full, { skipGrain: true });
        const ctx = canvasRef.current.getContext('2d');
        ctx?.putImageData(processed, 0, 0);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [sourceImageUrl, preset]);

  return (
    <canvas
      ref={canvasRef}
      width={64}
      height={44}
      className="w-14 h-10 rounded-sm border border-[#2b2f36] bg-[#121417] shrink-0 block"
    />
  );
};
