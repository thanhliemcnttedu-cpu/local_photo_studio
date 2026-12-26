import { CropAspectKey, CropSettings } from '../types/editor';

export const CROP_ASPECT_RATIOS: Record<CropAspectKey, number | null> = {
  free: null,
  original: null, // Sẽ tính động theo tỷ lệ gốc của từng ảnh
  '1:1': 1,
  '3:2': 3 / 2,
  '4:3': 4 / 3,
  '5:4': 5 / 4,
  '16:9': 16 / 9,
  '2:3': 2 / 3,
  '3:4': 3 / 4,
  '4:5': 4 / 5,
  '9:16': 9 / 16,
};

export const LANDSCAPE_ASPECTS: CropAspectKey[] = ['3:2', '4:3', '5:4', '16:9'];
export const PORTRAIT_ASPECTS: CropAspectKey[] = ['2:3', '3:4', '4:5', '9:16'];

// Ánh xạ đảo chiều nhanh Ngang <-> Dọc
export const FLIP_ASPECT_MAP: Partial<Record<CropAspectKey, CropAspectKey>> = {
  '3:2': '2:3',
  '2:3': '3:2',
  '4:3': '3:4',
  '3:4': '4:3',
  '5:4': '4:5',
  '4:5': '5:4',
  '16:9': '9:16',
  '9:16': '16:9',
};

/**
 * Lấy giá trị tỷ lệ (rộng / cao) mong muốn cho một ảnh cụ thể sau khi đã xoay 90°/270°.
 */
export function resolveCropRatio(
  aspect: CropAspectKey,
  orientedW: number,
  orientedH: number
): number | null {
  if (aspect === 'free') return null;
  if (aspect === 'original') {
    if (orientedW > 0 && orientedH > 0) return orientedW / orientedH;
    return null;
  }
  return CROP_ASPECT_RATIOS[aspect] ?? null;
}

/**
 * Tính khung cắt căn giữa theo đúng tỷ lệ vật lý (rộng / cao) của ảnh thực tế.
 */
export function computeCenteredCrop(
  current: CropSettings,
  aspect: CropAspectKey,
  orientedW: number,
  orientedH: number,
  fillRatio = 0.96
): CropSettings {
  if (aspect === 'free') {
    return { ...current, aspect: 'free' };
  }
  if (aspect === 'original') {
    return {
      ...current,
      aspect: 'original',
      x: 0,
      y: 0,
      width: 1,
      height: 1,
    };
  }

  const targetRatio = CROP_ASPECT_RATIOS[aspect];
  if (!targetRatio || orientedW <= 0 || orientedH <= 0) {
    return { ...current, aspect };
  }

  const imgRatio = orientedW / orientedH;
  // Tính kích thước chuẩn hóa (0..1) sao cho (normW * orientedW) / (normH * orientedH) === targetRatio
  let normW: number;
  let normH: number;
  if (imgRatio > targetRatio) {
    // Ảnh rộng hơn tỷ lệ đích -> giữ chiều cao, thu hẹp chiều rộng
    normH = fillRatio;
    normW = Math.min(fillRatio, (normH * targetRatio) / imgRatio);
  } else {
    // Ảnh cao hơn tỷ lệ đích -> giữ chiều rộng, thu hẹp chiều cao
    normW = fillRatio;
    normH = Math.min(fillRatio, (normW * imgRatio) / targetRatio);
  }

  const clampedW = Math.max(0.08, Math.min(1, normW));
  const clampedH = Math.max(0.08, Math.min(1, normH));

  return {
    ...current,
    aspect,
    x: Number(((1 - clampedW) / 2).toFixed(4)),
    y: Number(((1 - clampedH) / 2).toFixed(4)),
    width: Number(clampedW.toFixed(4)),
    height: Number(clampedH.toFixed(4)),
  };
}

/**
 * Chuyển đổi một khung cắt hiện có khi đồng bộ sang một ảnh khác kích thước.
 * Nếu có tỷ lệ cố định (vuông/ngang/dọc), tự động căn giữa đúng tỷ lệ thật của ảnh đích.
 */
export function adaptCropForPhoto(
  sourceCrop: CropSettings,
  targetRawW: number,
  targetRawH: number
): CropSettings {
  const rot = sourceCrop.rotate;
  const swap = rot === 90 || rot === 270;
  const orientedW = swap ? targetRawH : targetRawW;
  const orientedH = swap ? targetRawW : targetRawH;

  if (sourceCrop.aspect !== 'free' && sourceCrop.aspect !== 'original') {
    const centered = computeCenteredCrop(sourceCrop, sourceCrop.aspect, orientedW, orientedH, 1);
    return {
      ...centered,
      straighten: sourceCrop.straighten,
      rotate: sourceCrop.rotate,
      flipH: sourceCrop.flipH,
      flipV: sourceCrop.flipV,
    };
  }
  return { ...sourceCrop };
}

/**
 * Lấy mô tả hướng ảnh hiện tại của khung cắt (Ngang / Dọc / Vuông).
 */
export function getCropOrientation(
  crop: CropSettings,
  orientedW: number,
  orientedH: number
): 'landscape' | 'portrait' | 'square' {
  const pxW = orientedW * crop.width;
  const pxH = orientedH * crop.height;
  if (Math.abs(pxW - pxH) <= Math.max(pxW, pxH) * 0.03) return 'square';
  return pxW > pxH ? 'landscape' : 'portrait';
}
