import JSZip from 'jszip';
import { ExportFormat, ExportSettings } from '../types/editor';

/**
 * Encodes an HTMLCanvasElement ImageData into a true 24-bit uncompressed BMP Blob.
 */
export function encodeBMP(imageData: ImageData): Blob {
  const { width, height, data } = imageData;
  const rowSize = Math.floor((24 * width + 31) / 32) * 4;
  const pixelArraySize = rowSize * height;
  const fileSize = 54 + pixelArraySize;
  const buffer = new ArrayBuffer(fileSize);
  const view = new DataView(buffer);

  // BITMAPFILEHEADER
  view.setUint8(0, 0x42); // B
  view.setUint8(1, 0x4d); // M
  view.setUint32(2, fileSize, true);
  view.setUint32(6, 0, true);
  view.setUint32(10, 54, true);

  // BITMAPINFOHEADER
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // positive = bottom-up
  view.setUint16(26, 1, true); // planes
  view.setUint16(28, 24, true); // bpp
  view.setUint32(30, 0, true); // compression BI_RGB
  view.setUint32(34, pixelArraySize, true);
  view.setInt32(38, 2835, true); // 72 DPI
  view.setInt32(42, 2835, true);
  view.setUint32(46, 0, true);
  view.setUint32(50, 0, true);

  const bytes = new Uint8Array(buffer);
  for (let y = 0; y < height; y++) {
    const srcY = height - 1 - y;
    const dstRow = 54 + y * rowSize;
    for (let x = 0; x < width; x++) {
      const s = (srcY * width + x) * 4;
      const d = dstRow + x * 3;
      bytes[d] = data[s + 2]; // B
      bytes[d + 1] = data[s + 1]; // G
      bytes[d + 2] = data[s]; // R
    }
  }

  return new Blob([buffer], { type: 'image/bmp' });
}

/**
 * Encodes an HTMLCanvasElement ImageData into a valid uncompressed 24-bit RGB Baseline TIFF Blob.
 */
export function encodeTIFF(imageData: ImageData, dpi = 300): Blob {
  const { width, height, data } = imageData;
  const pixelBytes = width * height * 3;
  const ifdEntries = 11;
  const headerSize = 8;
  const ifdOffset = headerSize;
  const ifdSize = 2 + ifdEntries * 12 + 4;
  const extraOffset = ifdOffset + ifdSize; // 3 shorts (bps) + 2 rationals (xRes, yRes) = 6 + 16 = 22 bytes
  const pixelOffset = extraOffset + 24;
  const totalSize = pixelOffset + pixelBytes;

  const buffer = new ArrayBuffer(totalSize);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  // Little-endian TIFF header
  view.setUint8(0, 0x49); // I
  view.setUint8(1, 0x49); // I
  view.setUint16(2, 42, true); // magic
  view.setUint32(4, ifdOffset, true);

  let pos = ifdOffset;
  view.setUint16(pos, ifdEntries, true);
  pos += 2;

  const writeTag = (tag: number, type: number, count: number, value: number) => {
    view.setUint16(pos, tag, true);
    view.setUint16(pos + 2, type, true);
    view.setUint32(pos + 4, count, true);
    if (type === 3 && count === 1) {
      view.setUint16(pos + 8, value, true);
      view.setUint16(pos + 10, 0, true);
    } else {
      view.setUint32(pos + 8, value, true);
    }
    pos += 12;
  };

  const bpsOffset = extraOffset;
  const xResOffset = extraOffset + 6;
  const yResOffset = extraOffset + 14;

  writeTag(256, 4, 1, width); // ImageWidth
  writeTag(257, 4, 1, height); // ImageLength
  writeTag(258, 3, 3, bpsOffset); // BitsPerSample
  writeTag(259, 3, 1, 1); // Compression = None
  writeTag(262, 3, 1, 2); // PhotometricInterpretation = RGB
  writeTag(273, 4, 1, pixelOffset); // StripOffsets
  writeTag(277, 3, 1, 3); // SamplesPerPixel
  writeTag(278, 4, 1, height); // RowsPerStrip
  writeTag(279, 4, 1, pixelBytes); // StripByteCounts
  writeTag(282, 5, 1, xResOffset); // XResolution
  writeTag(283, 5, 1, yResOffset); // YResolution

  // Next IFD = 0
  view.setUint32(pos, 0, true);

  // BitsPerSample = [8, 8, 8]
  view.setUint16(bpsOffset, 8, true);
  view.setUint16(bpsOffset + 2, 8, true);
  view.setUint16(bpsOffset + 4, 8, true);

  // XResolution & YResolution rationals
  view.setUint32(xResOffset, dpi, true);
  view.setUint32(xResOffset + 4, 1, true);
  view.setUint32(yResOffset, dpi, true);
  view.setUint32(yResOffset + 4, 1, true);

  // Pixel data (RGB)
  let outIdx = pixelOffset;
  for (let i = 0; i < data.length; i += 4) {
    bytes[outIdx++] = data[i];
    bytes[outIdx++] = data[i + 1];
    bytes[outIdx++] = data[i + 2];
  }

  return new Blob([buffer], { type: 'image/tiff' });
}

export function resizeCanvas(
  source: HTMLCanvasElement,
  settings: ExportSettings
): HTMLCanvasElement {
  const sw = source.width;
  const sh = source.height;
  let tw = sw;
  let th = sh;

  if (settings.resizeMode === 'maxWidth' && settings.resizeValue > 0 && sw > settings.resizeValue) {
    tw = Math.round(settings.resizeValue);
    th = Math.max(1, Math.round((sh * tw) / sw));
  } else if (settings.resizeMode === 'maxHeight' && settings.resizeValue > 0 && sh > settings.resizeValue) {
    th = Math.round(settings.resizeValue);
    tw = Math.max(1, Math.round((sw * th) / sh));
  } else if (settings.resizeMode === 'percent' && settings.resizeValue > 0) {
    const p = Math.max(10, Math.min(200, settings.resizeValue)) / 100;
    tw = Math.max(1, Math.round(sw * p));
    th = Math.max(1, Math.round(sh * p));
  }

  if (tw === sw && th === sh) return source;
  const resized = document.createElement('canvas');
  resized.width = tw;
  resized.height = th;
  const ctx = resized.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, tw, th);
  }
  return resized;
}

export async function canvasToBlob(
  canvas: HTMLCanvasElement,
  format: ExportFormat,
  jpegQuality = 90,
  dpi = 300
): Promise<Blob> {
  if (format === 'BMP') {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const imgData = ctx!.getImageData(0, 0, canvas.width, canvas.height);
    return encodeBMP(imgData);
  }
  if (format === 'TIFF') {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const imgData = ctx!.getImageData(0, 0, canvas.width, canvas.height);
    return encodeTIFF(imgData, dpi);
  }
  if (format === 'PNG') {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG encode failed'))), 'image/png');
    });
  }
  if (format === 'WEBP') {
    const q = Math.max(0.05, Math.min(1, jpegQuality / 100));
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('WebP encode failed'))), 'image/webp', q);
    });
  }
  const q = Math.max(0.05, Math.min(1, jpegQuality / 100));
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('JPEG encode failed'))), 'image/jpeg', q);
  });
}

export function getExtensionForFormat(format: ExportFormat): string {
  switch (format) {
    case 'JPEG':
      return 'jpg';
    case 'PNG':
      return 'png';
    case 'WEBP':
      return 'webp';
    case 'TIFF':
      return 'tif';
    case 'BMP':
      return 'bmp';
  }
}

export function buildOutputFilename(
  originalName: string,
  settings: ExportSettings,
  index: number,
  usedNames: Set<string>,
  folderName = ''
): string {
  const dot = originalName.lastIndexOf('.');
  const base = dot > 0 ? originalName.slice(0, dot) : originalName;
  const ext = getExtensionForFormat(settings.format);
  const now = new Date();
  const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const seqStr = String(index + 1).padStart(3, '0');
  const safeFolder = (folderName || 'photo').replace(/[^a-zA-Z0-9_\-\u00C0-\u1EF9]+/g, '_');

  let rawBase: string;
  if (settings.namingPattern && settings.namingPattern.trim()) {
    rawBase = settings.namingPattern
      .replaceAll('{name}', base)
      .replaceAll('{seq}', seqStr)
      .replaceAll('{date}', dateStr)
      .replaceAll('{folder}', safeFolder);
  } else {
    rawBase = `${settings.prefix}${base}${settings.suffix}`;
  }

  let candidate = `${rawBase}.${ext}`;
  if (settings.avoidOverwrite) {
    let counter = 1;
    while (usedNames.has(candidate.toLowerCase())) {
      candidate = `${rawBase}_${String(counter).padStart(2, '0')}.${ext}`;
      counter++;
    }
  } else if (usedNames.has(candidate.toLowerCase())) {
    candidate = `${rawBase}_${index + 1}.${ext}`;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export interface DesktopBridgeAPI {
  isDesktop: boolean;
  platform: string;
  pickDirectory: () => Promise<{
    status: 'ok' | 'cancelled';
    path: string | null;
    name: string | null;
  }>;
  writeFile: (payload: {
    rootPath: string;
    subfolderSegments: string[];
    filename: string;
    bytes: Uint8Array;
  }) => Promise<{ ok: boolean; filePath: string }>;
  openPath: (targetPath: string) => Promise<{ ok: boolean }>;
}

function getDesktopAPI(): DesktopBridgeAPI | null {
  if (typeof window === 'undefined') return null;
  const api = (window as unknown as { desktopAPI?: DesktopBridgeAPI }).desktopAPI;
  return api && api.isDesktop ? api : null;
}

export interface ExportDirectoryHandle {
  name: string;
  /** Đường dẫn thư mục gốc khi chạy bản desktop Electron */
  __desktopRootPath?: string;
  getDirectoryHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<ExportDirectoryHandle>;
  getFileHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<{
    createWritable: () => Promise<{
      write: (data: Blob) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
}

// Tạo handle ảo tương thích ExportDirectoryHandle nhưng ghi trực tiếp xuống ổ đĩa qua Electron IPC
function createDesktopDirectoryHandle(
  rootPath: string,
  displayName: string,
  prefixSegments: string[] = []
): ExportDirectoryHandle {
  const api = getDesktopAPI()!;
  return {
    name: displayName,
    __desktopRootPath: rootPath,
    async getDirectoryHandle(name: string) {
      return createDesktopDirectoryHandle(rootPath, name, [...prefixSegments, name]);
    },
    async getFileHandle(name: string) {
      let pendingBlob: Blob | null = null;
      return {
        async createWritable() {
          return {
            async write(data: Blob) {
              pendingBlob = data;
            },
            async close() {
              if (!pendingBlob) return;
              const ab = await pendingBlob.arrayBuffer();
              await api.writeFile({
                rootPath,
                subfolderSegments: prefixSegments,
                filename: name,
                bytes: new Uint8Array(ab),
              });
              pendingBlob = null;
            },
          };
        },
      };
    },
  };
}

export function supportsDirectoryPicker(): boolean {
  if (getDesktopAPI()) return true;
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
}

/**
 * Mở hộp thoại chọn thư mục xuất ảnh.
 * Trên bản desktop Electron sẽ dùng hộp thoại Windows Explorer gốc; trên trình duyệt dùng File System Access API.
 */
export async function pickExportDirectory(): Promise<{
  handle: ExportDirectoryHandle | null;
  status: 'ok' | 'cancelled' | 'unsupported';
}> {
  const desktop = getDesktopAPI();
  if (desktop) {
    try {
      const res = await desktop.pickDirectory();
      if (res.status === 'cancelled' || !res.path) {
        return { handle: null, status: 'cancelled' };
      }
      return {
        handle: createDesktopDirectoryHandle(res.path, res.name || res.path),
        status: 'ok',
      };
    } catch {
      return { handle: null, status: 'unsupported' };
    }
  }

  if (!supportsDirectoryPicker()) {
    return { handle: null, status: 'unsupported' };
  }
  try {
    const picker = (
      window as unknown as {
        showDirectoryPicker: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<ExportDirectoryHandle>;
      }
    ).showDirectoryPicker;
    const handle = await picker({ mode: 'readwrite' });
    return { handle, status: 'ok' };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { handle: null, status: 'cancelled' };
    }
    return { handle: null, status: 'unsupported' };
  }
}

export function sanitizeFolderSegment(name: string): string {
  return (
    name
      .replace(/[\\/:*?"<>|]+/g, '_')
      .replace(/^\.+|\.+$/g, '')
      .trim() || 'Export'
  );
}

/**
 * Writes a Blob into the picked directory, optionally creating nested subfolder(s) automatically.
 */
export async function writeBlobToDirectory(
  rootHandle: ExportDirectoryHandle,
  subfolderSegments: string[],
  filename: string,
  blob: Blob
): Promise<void> {
  let targetDir = rootHandle;
  for (const seg of subfolderSegments) {
    const clean = seg.trim();
    if (!clean) continue;
    targetDir = await targetDir.getDirectoryHandle(sanitizeFolderSegment(clean), { create: true });
  }
  const fileHandle = await targetDir.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(blob);
  await writable.close();
}

/**
 * Stepped high-quality upscale so smaller photos reach at least minLongEdge (e.g. 2048px)
 * without soft single-jump bilinear artifacts. Larger native photos are untouched.
 */
export function ensureMinLongEdge(
  source: HTMLCanvasElement,
  minLongEdge = 2048
): HTMLCanvasElement {
  const sw = source.width;
  const sh = source.height;
  const longEdge = Math.max(sw, sh);
  if (longEdge >= minLongEdge || longEdge <= 0) return source;

  const targetScale = Math.min(3.5, minLongEdge / longEdge);
  const targetW = Math.round(sw * targetScale);
  const targetH = Math.round(sh * targetScale);

  let current = source;
  while (Math.max(current.width, current.height) < Math.max(targetW, targetH)) {
    const nextW = Math.min(targetW, Math.round(current.width * 1.45));
    const nextH = Math.min(targetH, Math.round(current.height * 1.45));
    const step = document.createElement('canvas');
    step.width = Math.max(1, nextW);
    step.height = Math.max(1, nextH);
    const ctx = step.getContext('2d');
    if (!ctx) break;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(current, 0, 0, step.width, step.height);
    if (current !== source) {
      current.width = 0;
      current.height = 0;
    }
    current = step;
    if (nextW === targetW && nextH === targetH) break;
  }
  return current;
}

/**
 * Applies a photorealistic, luminance-only soft-thresholded unsharp mask to enhance
 * real edge definition & micro-clarity without chroma halos or noise amplification.
 */
export function applyUltraSharpEnhancement(
  canvas: HTMLCanvasElement,
  strength = 0.52
): void {
  const w = canvas.width;
  const h = canvas.height;
  if (w < 3 || h < 3 || strength <= 0) return;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const count = w * h;

  // Build luminance plane so sharpening never introduces color fringing
  const luma = new Float32Array(count);
  for (let i = 0, p = 0; i < count; i++, p += 4) {
    luma[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  }

  // Adaptive radius/strength slightly calmer on huge images to preserve natural skin/textures
  const clampedStrength = Math.max(0.15, Math.min(1.0, strength));
  const noiseThreshold = 2.2;
  const maxDelta = 26;

  for (let y = 1; y < h - 1; y++) {
    const rowOff = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = rowOff + x;
      const center = luma[idx];

      // 3x3 Gaussian blur kernel [1,2,1; 2,4,2; 1,2,1] / 16
      const blur =
        (luma[idx - w - 1] +
          luma[idx - w] * 2 +
          luma[idx - w + 1] +
          luma[idx - 1] * 2 +
          center * 4 +
          luma[idx + 1] * 2 +
          luma[idx + w - 1] +
          luma[idx + w] * 2 +
          luma[idx + w + 1]) *
        0.0625;

      const diff = center - blur;
      const absDiff = diff < 0 ? -diff : diff;
      if (absDiff <= noiseThreshold) continue;

      // Soft-knee threshold & highlight/shadow rolloff to stay realistic and halo-free
      const roll =
        center > 238 ? (255 - center) / 17 : center < 18 ? center / 18 : 1;
      let delta = (diff > 0 ? diff - noiseThreshold : diff + noiseThreshold) * clampedStrength * roll;
      if (delta > maxDelta) delta = maxDelta;
      else if (delta < -maxDelta) delta = -maxDelta;

      const p = idx * 4;
      const r = data[p] + delta;
      const g = data[p + 1] + delta;
      const b = data[p + 2] + delta;
      data[p] = r < 0 ? 0 : r > 255 ? 255 : r;
      data[p + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
      data[p + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

export async function createZipFromEntries(
  entries: { name: string; blob: Blob; relativeFolder?: string }[],
  folderName: string
): Promise<Blob> {
  const zip = new JSZip();
  const baseFolder = folderName.trim() ? sanitizeFolderSegment(folderName.trim()) : '';
  for (const entry of entries) {
    const cleanSub = entry.relativeFolder
      ? entry.relativeFolder
          .split(/[\\/]+/)
          .filter(Boolean)
          .map(sanitizeFolderSegment)
          .join('/')
      : baseFolder;
    const target = cleanSub ? zip.folder(cleanSub) || zip : zip;
    target.file(entry.name, entry.blob);
  }
  return zip.generateAsync({ type: 'blob' });
}
