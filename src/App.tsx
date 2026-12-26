import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CanvasViewport } from './components/CanvasViewport';
import { ColorAnalyzerModal } from './components/ColorAnalyzerModal';
import { Filmstrip } from './components/Filmstrip';
import { FolderPackModal } from './components/FolderPackModal';
import { LeftSidebar } from './components/LeftSidebar';
import {
  BatchPresetModal,
  ExportModal,
  PresetModal,
  SettingsModal,
  SyncModal,
} from './components/Modals';
import { RightPanel } from './components/RightPanel';
import { MenuSection, TopMenuBar } from './components/TopMenuBar';
import {
  ColorAnalysisResult,
  analyzeReferenceImageData,
  computeMatchedColorParams,
  extractAnalysisImageData,
} from './core/colorAnalyzer';
import {
  computeAutoColor,
  computeAutoLight,
  computeAutoWhiteBalance,
  computeExposureRescue,
  renderEditedCanvas,
} from './core/colorEngine';
import {
  BUILTIN_REFERENCE_LOOKS,
  BuiltinReferenceLook,
} from './presets/builtinReferenceLooks';
import { WatermarkStudioModal, StampExportOptions } from './components/WatermarkStudioModal';
import { adaptCropForPhoto } from './core/cropUtils';
import {
  DEFAULT_CROP,
  DEFAULT_SYNC_GROUPS,
  blendWithAmount,
  cloneParams,
  createDefaultParams,
  mergePartialParams,
  uid,
} from './core/defaults';
import {
  ExportDirectoryHandle,
  applyUltraSharpEnhancement,
  buildOutputFilename,
  canvasToBlob,
  createZipFromEntries,
  ensureMinLongEdge,
  resizeCanvas,
  triggerBlobDownload,
  writeBlobToDirectory,
} from './core/imageEncoders';
import { extractJpegFromCr3 } from './core/cr3Extractor';
import {
  applyWatermarkToCanvas,
  createDefaultStampConfig,
  renderStampLayersToCanvas,
} from './core/watermark';
import { imageWorkerClient } from './core/workerClient';
import { exportPresetToXmp, parseXmpToPreset } from './core/xmpParser';
import {
  idbClearAllLocalPhotos,
  idbDeleteLocalPhoto,
  idbGetValue,
  idbLoadAllLocalPhotos,
  idbSaveLocalPhoto,
  idbSetValue,
  idbUpdateLocalPhotoMeta,
} from './storage/indexedDb';
import {
  clearSessionEdits,
  loadCollections,
  loadPresets,
  loadSettings,
  loadStampConfig,
  loadStampTemplates,
  saveCollections,
  savePresets,
  saveSessionEdits,
  saveSettings,
  saveStampConfig,
  saveStampTemplates,
} from './storage/localStorage';
import {
  AppSettings,
  CollectionItem,
  CropSettings,
  EditParams,
  ExportJob,
  ExportSettings,
  HistogramData,
  ImageFormat,
  LibraryLayout,
  MaskItem,
  PhotoItem,
  PresetGroup,
  PresetItem,
  SavedReferenceLook,
  SidebarTab,
  SortKey,
  StampConfig,
  StampTemplate,
  SyncGroups,
  ViewMode,
} from './types/editor';

function detectFormat(filename: string): ImageFormat {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.cr3')) return 'CR3';
  if (lower.endsWith('.png')) return 'PNG';
  if (lower.endsWith('.bmp')) return 'BMP';
  if (lower.endsWith('.tif') || lower.endsWith('.tiff')) return 'TIFF';
  return 'JPG';
}

// Mặc định khi mở phần mềm sẽ không có ảnh mẫu nào (người dùng tự nhập ảnh từ máy)
function createInitialPhotos(): PhotoItem[] {
  return [];
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Không thể đọc tệp ảnh'));
    img.src = src;
  });
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const lang = settings.language;

  const [photos, setPhotos] = useState<PhotoItem[]>(() => createInitialPhotos());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const lastClickedRef = useRef<string | null>(null);

  const [presets, setPresets] = useState<PresetItem[]>(() => loadPresets());
  const [collections, setCollections] = useState<CollectionItem[]>(() => loadCollections());

  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('library');
  const [viewMode, setViewMode] = useState<ViewMode>('single');
  const [cropMode, setCropMode] = useState(false);
  const [layout, setLayout] = useState<LibraryLayout>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [formatFilter, setFormatFilter] = useState<ImageFormat | 'ALL'>('ALL');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [minRating, setMinRating] = useState(0);
  const [activeFolder, setActiveFolder] = useState<string | null>(null);
  const [activeCollectionId, setActiveCollectionId] = useState<string | null>(null);
  const [activeMaskId, setActiveMaskId] = useState<string | null>(null);

  const [autoSync, setAutoSync] = useState(false);
  const [clipboardParams, setClipboardParams] = useState<EditParams | null>(null);
  const [histogram, setHistogram] = useState<HistogramData | null>(null);
  const originalPreviewRef = useRef<ImageData | null>(null);

  // Modals
  const [presetModalOpen, setPresetModalOpen] = useState(false);
  const [editingPreset, setEditingPreset] = useState<PresetItem | null>(null);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [batchPresetModalOpen, setBatchPresetModalOpen] = useState(false);
  const [analyzerModalOpen, setAnalyzerModalOpen] = useState(false);
  const [stampModalOpen, setStampModalOpen] = useState(false);
  const [folderPackFiles, setFolderPackFiles] = useState<File[] | null>(null);
  const [stampConfig, setStampConfig] = useState<StampConfig>(
    () => loadStampConfig() || createDefaultStampConfig()
  );
  const [stampTemplates, setStampTemplates] = useState<StampTemplate[]>(() => loadStampTemplates());
  const [savedLooks, setSavedLooks] = useState<SavedReferenceLook[]>([]);
  const [idbHydrated, setIdbHydrated] = useState(false);
  const [activeRefLookId, setActiveRefLookId] = useState<string | null>(null);
  const refAnalysisCache = useRef<Map<string, ColorAnalysisResult>>(new Map());

  // Queue state
  const [jobs, setJobs] = useState<ExportJob[]>([]);
  const [queueRunning, setQueueRunning] = useState(false);
  const [queuePaused, setQueuePaused] = useState(false);
  const pauseFlagRef = useRef(false);
  const cancelFlagRef = useRef(false);

  // Toast
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  // File inputs
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const tonePackInputRef = useRef<HTMLInputElement | null>(null);
  const presetImportRef = useRef<HTMLInputElement | null>(null);

  // Hydrate offline templates, stamp config, saved color looks, and preset backup from IndexedDB
  useEffect(() => {
    let active = true;
    Promise.all([
      idbGetValue<StampConfig>('stamp_config'),
      idbGetValue<StampTemplate[]>('stamp_templates'),
      idbGetValue<SavedReferenceLook[]>('reference_looks'),
      idbGetValue<PresetItem[]>('presets_backup'),
    ])
      .then(([idbStamp, idbTemplates, idbLooks, idbPresets]) => {
        if (!active) return;
        if (idbStamp && Array.isArray(idbStamp.layers)) {
          setStampConfig(idbStamp);
        }
        if (Array.isArray(idbTemplates) && idbTemplates.length > 0) {
          setStampTemplates(idbTemplates);
        }
        if (Array.isArray(idbLooks)) {
          setSavedLooks(idbLooks);
        }
        if (Array.isArray(idbPresets) && idbPresets.length > 0) {
          const validBackup = idbPresets.filter(
            (p) => !String(p.id || '').startsWith('builtin_xmp_')
          );
          if (validBackup.length > 0) {
            setPresets((prev) => {
              const seen = new Set(prev.map((p) => p.id));
              const missing = validBackup.filter((p) => !seen.has(p.id));
              return missing.length > 0 ? [...missing, ...prev] : prev;
            });
          }
        }
      })
      .finally(() => {
        if (active) setIdbHydrated(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Persist presets, collections, settings, stamps & saved looks (IndexedDB primary for large logo/thumb payloads)
  useEffect(() => {
    savePresets(presets);
    if (idbHydrated) void idbSetValue('presets_backup', presets);
  }, [presets, idbHydrated]);
  useEffect(() => saveCollections(collections), [collections]);
  useEffect(() => saveSettings(settings), [settings]);
  useEffect(() => {
    try {
      saveStampConfig(stampConfig);
    } catch {
      // Ignore localStorage 5MB limit when multiple PNG logos are embedded
    }
    if (idbHydrated) void idbSetValue('stamp_config', stampConfig);
  }, [stampConfig, idbHydrated]);
  useEffect(() => {
    try {
      saveStampTemplates(stampTemplates);
    } catch {
      // Ignore localStorage 5MB limit when multiple PNG logos are embedded
    }
    if (idbHydrated) void idbSetValue('stamp_templates', stampTemplates);
  }, [stampTemplates, idbHydrated]);
  useEffect(() => {
    if (idbHydrated) void idbSetValue('reference_looks', savedLooks);
  }, [savedLooks, idbHydrated]);

  // Persist non-destructive edit session for starter photos (recovery)
  useEffect(() => {
    if (!settings.autoSaveSession) return;
    const t = window.setTimeout(() => {
      const edits: Record<string, { params: EditParams; favorite: boolean }> = {};
      for (const p of photos) {
        if (!p.isLocalFile) {
          edits[p.id] = { params: p.params, favorite: p.favorite };
        }
      }
      saveSessionEdits(edits);
      // Persist non-destructive edits & ratings for imported local photos in IndexedDB
      for (const p of photos) {
        if (p.isLocalFile) {
          void idbUpdateLocalPhotoMeta(p.id, {
            params: p.params,
            favorite: p.favorite,
            rating: p.rating,
            history: p.history,
            historyIndex: p.historyIndex,
          });
        }
      }
    }, 450);
    return () => window.clearTimeout(t);
  }, [photos, settings.autoSaveSession]);

  // Restore locally imported photos from IndexedDB on startup (100% offline)
  useEffect(() => {
    let active = true;
    idbLoadAllLocalPhotos()
      .then((records) => {
        if (!active || records.length === 0) return;
        const restored: PhotoItem[] = records.map((r) => ({
          id: r.id,
          name: r.name,
          folder: r.folder,
          format: r.format,
          sizeBytes: r.sizeBytes,
          width: r.width,
          height: r.height,
          createdAt: r.createdAt,
          favorite: r.favorite,
          rating: r.rating || 0,
          src: URL.createObjectURL(r.blob),
          isLocalFile: true,
          params: { ...createDefaultParams(), ...r.params, masks: r.params?.masks || [] },
          basePresetId: null,
          presetAmount: 100,
          presetSourceParams: null,
          history: r.history || [],
          historyIndex: r.historyIndex || 0,
        }));
        setPhotos((prev) => {
          const existingIds = new Set(prev.map((x) => x.id));
          return [...prev, ...restored.filter((x) => !existingIds.has(x.id))];
        });
        if (restored.length > 0) {
          setActiveId((prev) => prev || restored[0].id);
          setSelectedIds((prev) => (prev.length > 0 ? prev : [restored[0].id]));
          if (!lastClickedRef.current) lastClickedRef.current = restored[0].id;
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // Filtered & sorted library view
  const filteredPhotos = useMemo(() => {
    const colSet = activeCollectionId
      ? new Set(collections.find((c) => c.id === activeCollectionId)?.photoIds || [])
      : null;

    return photos
      .filter((p) => {
        if (activeFolder && p.folder !== activeFolder) return false;
        if (colSet && !colSet.has(p.id)) return false;
        if (formatFilter !== 'ALL' && p.format !== formatFilter) return false;
        if (favoritesOnly && !p.favorite) return false;
        if (minRating > 0 && p.rating < minRating) return false;
        if (searchQuery.trim() && !p.name.toLowerCase().includes(searchQuery.toLowerCase())) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortKey === 'size') return b.sizeBytes - a.sizeBytes;
        if (sortKey === 'date') return b.createdAt - a.createdAt;
        return a.name.localeCompare(b.name);
      });
  }, [photos, activeFolder, activeCollectionId, collections, formatFilter, favoritesOnly, minRating, searchQuery, sortKey]);

  const activePhoto = useMemo(
    () => photos.find((p) => p.id === activeId) || filteredPhotos[0] || null,
    [photos, activeId, filteredPhotos]
  );

  const activePreset = useMemo(
    () => (activePhoto?.basePresetId ? presets.find((pr) => pr.id === activePhoto.basePresetId) || null : null),
    [activePhoto, presets]
  );

  const favoriteCount = useMemo(() => photos.filter((p) => p.favorite).length, [photos]);

  // Multi-select handler (Click, Ctrl/Cmd, Shift)
  const handleSelectPhoto = useCallback(
    (photoId: string, e: React.MouseEvent) => {
      const isCtrl = e.ctrlKey || e.metaKey;
      const isShift = e.shiftKey;

      if (isShift && lastClickedRef.current) {
        const list = filteredPhotos.map((p) => p.id);
        const start = list.indexOf(lastClickedRef.current);
        const end = list.indexOf(photoId);
        if (start >= 0 && end >= 0) {
          const [lo, hi] = start < end ? [start, end] : [end, start];
          setSelectedIds(list.slice(lo, hi + 1));
          setActiveId(photoId);
          return;
        }
      }

      if (isCtrl) {
        setSelectedIds((prev) => {
          const exists = prev.includes(photoId);
          const next = exists ? prev.filter((id) => id !== photoId) : [...prev, photoId];
          return next.length > 0 ? next : [photoId];
        });
        setActiveId(photoId);
        lastClickedRef.current = photoId;
        return;
      }

      setActiveId(photoId);
      setSelectedIds([photoId]);
      lastClickedRef.current = photoId;
    },
    [filteredPhotos]
  );

  // Import files / folder handler (supports JPG/PNG/BMP/TIFF + Canon .CR3 preview + auto-detect .XMP tone pack)
  const ingestFiles = useCallback(
    async (fileList: FileList | File[] | null, skipTonePackDetect = false) => {
      if (!fileList) return;
      const allFiles = Array.from(fileList);
      if (allFiles.length === 0) return;

      // If importing a photographer folder containing .XMP sidecars, open smart Folder Pack Importer
      if (!skipTonePackDetect && allFiles.some((f) => /\.xmp$/i.test(f.name))) {
        setFolderPackFiles(allFiles);
        return;
      }

      const allowed = /\.(jpe?g|png|bmp|tiff?|cr3)$/i;
      const files = allFiles.filter((f) => allowed.test(f.name) || f.type.startsWith('image/'));
      if (files.length === 0) {
        notify(
          lang === 'vi'
            ? 'Không tìm thấy tệp ảnh hợp lệ (JPG/PNG/BMP/TIFF/CR3).'
            : 'No valid image files found.'
        );
        return;
      }

      const added: PhotoItem[] = [];
      let cr3FailCount = 0;
      for (const file of files) {
        const isCr3 = /\.cr3$/i.test(file.name);
        let blobToStore: Blob = file;
        let url = '';
        if (isCr3) {
          try {
            const embedded = await extractJpegFromCr3(file);
            if (!embedded) {
              cr3FailCount++;
              continue;
            }
            blobToStore = embedded;
            url = URL.createObjectURL(embedded);
          } catch {
            cr3FailCount++;
            continue;
          }
        } else {
          url = URL.createObjectURL(file);
        }

        let w = 0;
        let h = 0;
        try {
          const img = await loadImageElement(url);
          w = img.naturalWidth;
          h = img.naturalHeight;
        } catch {
          URL.revokeObjectURL(url);
          continue;
        }

        const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
        const folderName = relPath.includes('/')
          ? relPath.split('/').slice(0, -1).join('/')
          : lang === 'vi'
            ? 'Ảnh nhập từ máy'
            : 'Imported';

        const defaultP = createDefaultParams();
        const item: PhotoItem = {
          id: uid('img'),
          name: file.name,
          folder: folderName,
          format: detectFormat(file.name),
          sizeBytes: file.size,
          width: w,
          height: h,
          createdAt: file.lastModified || Date.now(),
          favorite: false,
          rating: 0,
          src: url,
          isLocalFile: true,
          params: defaultP,
          basePresetId: null,
          presetAmount: 100,
          presetSourceParams: null,
          history: [
            {
              id: uid('h'),
              label: 'Ảnh gốc (Import)',
              timestamp: Date.now(),
              params: cloneParams(defaultP),
            },
          ],
          historyIndex: 0,
        };
        added.push(item);
        // Save photo blob into offline IndexedDB so reload preserves imported library
        void idbSaveLocalPhoto({
          id: item.id,
          name: item.name,
          folder: item.folder,
          format: item.format,
          sizeBytes: item.sizeBytes,
          width: item.width,
          height: item.height,
          createdAt: item.createdAt,
          favorite: item.favorite,
          rating: item.rating,
          blob: blobToStore,
          params: item.params,
          history: item.history,
          historyIndex: item.historyIndex,
        });
      }

      if (added.length > 0) {
        setPhotos((prev) => [...prev, ...added]);
        setActiveId(added[0].id);
        setSelectedIds([added[0].id]);
        lastClickedRef.current = added[0].id;
        setActiveFolder(null);
        setActiveCollectionId(null);
        setSidebarTab('library');
        const cr3Note = cr3FailCount > 0 ? ` (${cr3FailCount} CR3 lỗi)` : '';
        notify(
          lang === 'vi'
            ? `Đã nhập ${added.length} ảnh vào thư viện (offline)${cr3Note}.`
            : `Imported ${added.length} local photos.`
        );
      } else if (cr3FailCount > 0) {
        notify(
          lang === 'vi'
            ? 'Không trích xuất được ảnh xem trước JPEG từ tệp .CR3 này.'
            : 'Could not extract JPEG preview from .CR3 file.'
        );
      }
    },
    [lang, notify]
  );

  // Core param updater (supports non-destructive history + Auto Sync!)
  const updateActiveParams = useCallback(
    (nextParams: EditParams, label: string, commit = false, clearPresetRef = true) => {
      if (!activePhoto) return;
      const targetIds = autoSync && selectedIds.length > 1 ? new Set(selectedIds) : new Set([activePhoto.id]);

      setPhotos((prev) =>
        prev.map((p) => {
          if (!targetIds.has(p.id)) return p;
          const cloned = cloneParams(nextParams);
          // Preserve individual crop when auto-syncing color sliders across batch photos
          if (p.id !== activePhoto.id && autoSync) {
            cloned.crop = { ...p.params.crop };
          }
          if (!commit) {
            return {
              ...p,
              params: cloned,
              basePresetId: clearPresetRef ? null : p.basePresetId,
            };
          }
          const trimmed = p.history.slice(0, p.historyIndex + 1);
          const updatedHistory = [
            ...trimmed,
            { id: uid('h'), label, timestamp: Date.now(), params: cloneParams(cloned) },
          ].slice(-40);
          return {
            ...p,
            params: cloned,
            basePresetId: clearPresetRef ? null : p.basePresetId,
            presetSourceParams: clearPresetRef ? null : p.presetSourceParams,
            history: updatedHistory,
            historyIndex: updatedHistory.length - 1,
          };
        })
      );
    },
    [activePhoto, autoSync, selectedIds]
  );

  const handleUpdateCrop = useCallback(
    (crop: CropSettings, commit = false) => {
      if (!activePhoto) return;
      updateActiveParams({ ...activePhoto.params, crop }, 'Cắt / Biến đổi', commit);
    },
    [activePhoto, updateActiveParams]
  );

  // Áp dụng tỷ lệ / khung cắt và xoay/lật cho nhiều ảnh đang chọn cùng lúc
  const handleApplyCropToSelected = useCallback(() => {
    if (!activePhoto || selectedIds.length < 2) return;
    const targetSet = new Set(selectedIds);
    const sourceCrop = activePhoto.params.crop;
    setPhotos((prev) =>
      prev.map((p) => {
        if (!targetSet.has(p.id) || p.id === activePhoto.id) return p;
        const adapted = adaptCropForPhoto(sourceCrop, p.width, p.height);
        const nextParams: EditParams = { ...p.params, crop: adapted };
        const trimmed = p.history.slice(0, p.historyIndex + 1);
        const updatedHistory = [
          ...trimmed,
          {
            id: uid('h'),
            label: lang === 'vi' ? 'Cắt hàng loạt' : 'Batch Crop',
            timestamp: Date.now(),
            params: cloneParams(nextParams),
          },
        ].slice(-40);
        return {
          ...p,
          params: nextParams,
          history: updatedHistory,
          historyIndex: updatedHistory.length - 1,
        };
      })
    );
    notify(
      lang === 'vi'
        ? `Đã áp dụng khung cắt cho ${selectedIds.length} ảnh đã chọn.`
        : `Applied crop to ${selectedIds.length} selected photos.`
    );
  }, [activePhoto, lang, notify, selectedIds]);

  const handleUndo = useCallback(() => {
    if (!activePhoto || activePhoto.historyIndex <= 0) return;
    setPhotos((prev) =>
      prev.map((p) => {
        if (p.id !== activePhoto.id) return p;
        const idx = p.historyIndex - 1;
        return { ...p, historyIndex: idx, params: cloneParams(p.history[idx].params) };
      })
    );
  }, [activePhoto]);

  const handleRedo = useCallback(() => {
    if (!activePhoto || activePhoto.historyIndex >= activePhoto.history.length - 1) return;
    setPhotos((prev) =>
      prev.map((p) => {
        if (p.id !== activePhoto.id) return p;
        const idx = p.historyIndex + 1;
        return { ...p, historyIndex: idx, params: cloneParams(p.history[idx].params) };
      })
    );
  }, [activePhoto]);

  const handleJumpHistory = useCallback(
    (idx: number) => {
      if (!activePhoto) return;
      setPhotos((prev) =>
        prev.map((p) =>
          p.id === activePhoto.id
            ? { ...p, historyIndex: idx, params: cloneParams(p.history[idx].params) }
            : p
        )
      );
    },
    [activePhoto]
  );

  const handleResetAll = useCallback(() => {
    if (!activePhoto) return;
    updateActiveParams(createDefaultParams(), lang === 'vi' ? 'Khôi phục ảnh gốc' : 'Reset All', true);
    notify(lang === 'vi' ? 'Đã khôi phục thông số mặc định.' : 'Reset to original.');
  }, [activePhoto, lang, notify, updateActiveParams]);

  // Auto Light / Auto Color / Auto WB
  const handleAutoLight = useCallback(() => {
    if (!activePhoto || !originalPreviewRef.current) return;
    const auto = computeAutoLight(originalPreviewRef.current);
    updateActiveParams({ ...activePhoto.params, ...auto }, lang === 'vi' ? 'Tự động cân bằng sáng' : 'Auto Light', true);
    notify(lang === 'vi' ? 'Đã tự động cân bằng ánh sáng.' : 'Applied Auto Light.');
  }, [activePhoto, lang, notify, updateActiveParams]);

  const handleAutoColor = useCallback(() => {
    if (!activePhoto || !originalPreviewRef.current) return;
    const auto = computeAutoColor(originalPreviewRef.current);
    updateActiveParams({ ...activePhoto.params, ...auto }, lang === 'vi' ? 'Tự động chỉnh màu' : 'Auto Color', true);
    notify(lang === 'vi' ? 'Đã tự động cân chỉnh màu sắc.' : 'Applied Auto Color.');
  }, [activePhoto, lang, notify, updateActiveParams]);

  const handleAutoWB = useCallback(() => {
    if (!activePhoto || !originalPreviewRef.current) return;
    const wb = computeAutoWhiteBalance(originalPreviewRef.current);
    updateActiveParams({ ...activePhoto.params, ...wb }, 'Auto White Balance', true);
    notify(lang === 'vi' ? 'Đã tự động cân bằng trắng.' : 'Applied Auto WB.');
  }, [activePhoto, lang, notify, updateActiveParams]);

  // Auto Exposure Rescue (single photo)
  const handleRescueExposure = useCallback(() => {
    if (!activePhoto || !originalPreviewRef.current) return;
    const result = computeExposureRescue(originalPreviewRef.current);
    updateActiveParams(
      { ...activePhoto.params, ...result.patch },
      lang === 'vi'
        ? result.diagnosis === 'overexposed'
          ? 'Cứu cháy sáng tự động'
          : result.diagnosis === 'underexposed'
            ? 'Cứu ảnh tối tự động'
            : 'Cân bằng sáng tự động'
        : 'Auto Exposure Rescue',
      true
    );
    notify(lang === 'vi' ? result.summaryVi : result.summaryEn);
  }, [activePhoto, lang, notify, updateActiveParams]);

  // Batch Exposure Rescue (tailored histogram recovery per photo)
  const handleBatchRescueExposure = useCallback(async () => {
    const targets =
      selectedIds.length > 0 ? photos.filter((p) => selectedIds.includes(p.id)) : photos;
    if (targets.length === 0) return;

    notify(
      lang === 'vi'
        ? `Đang phân tích & cứu sáng ${targets.length} ảnh…`
        : `Analyzing & rescuing ${targets.length} photo(s)…`
    );

    let overCount = 0;
    let underCount = 0;
    const updates = new Map<string, EditParams>();

    for (const p of targets) {
      try {
        const img = await loadImageElement(p.src);
        const c = document.createElement('canvas');
        const scale = Math.min(1, 220 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        c.width = Math.max(16, Math.round((img.naturalWidth || 100) * scale));
        c.height = Math.max(16, Math.round((img.naturalHeight || 100) * scale));
        const ctx = c.getContext('2d', { willReadFrequently: true });
        if (!ctx) continue;
        ctx.drawImage(img, 0, 0, c.width, c.height);
        const data = ctx.getImageData(0, 0, c.width, c.height);
        const res = computeExposureRescue(data);
        if (res.diagnosis === 'overexposed') overCount++;
        if (res.diagnosis === 'underexposed') underCount++;
        updates.set(p.id, { ...p.params, ...res.patch });
      } catch {
        // skip
      }
    }

    if (updates.size > 0) {
      setPhotos((prev) =>
        prev.map((p) => {
          const nextP = updates.get(p.id);
          if (!nextP) return p;
          const trimmed = p.history.slice(0, p.historyIndex + 1);
          const h = [
            ...trimmed,
            {
              id: uid('h'),
              label: lang === 'vi' ? 'Cứu sáng hàng loạt' : 'Batch Exposure Rescue',
              timestamp: Date.now(),
              params: cloneParams(nextP),
            },
          ].slice(-40);
          return { ...p, params: nextP, history: h, historyIndex: h.length - 1 };
        })
      );
      notify(
        lang === 'vi'
          ? `Đã cứu sáng ${updates.size} ảnh (${overCount} cháy sáng, ${underCount} ảnh tối).`
          : `Rescued ${updates.size} photo(s) (${overCount} over, ${underCount} under).`
      );
    }
  }, [lang, notify, photos, selectedIds]);

  // Copy / Paste / Sync Settings
  const handleCopySettings = useCallback(() => {
    if (!activePhoto) return;
    setClipboardParams(cloneParams(activePhoto.params));
    notify(lang === 'vi' ? 'Đã sao chép thông số chỉnh sửa.' : 'Copied edit settings.');
  }, [activePhoto, lang, notify]);

  const handlePasteSettings = useCallback(() => {
    if (!activePhoto || !clipboardParams) return;
    const targetIds = new Set(selectedIds.length > 0 ? selectedIds : [activePhoto.id]);
    setPhotos((prev) =>
      prev.map((p) => {
        if (!targetIds.has(p.id)) return p;
        const merged = mergePartialParams(p.params, clipboardParams, {
          ...DEFAULT_SYNC_GROUPS,
          crop: false,
        });
        const trimmed = p.history.slice(0, p.historyIndex + 1);
        const h = [
          ...trimmed,
          { id: uid('h'), label: 'Dán thông số', timestamp: Date.now(), params: cloneParams(merged) },
        ].slice(-40);
        return { ...p, params: merged, history: h, historyIndex: h.length - 1, basePresetId: null };
      })
    );
    notify(
      lang === 'vi'
        ? `Đã dán thông số cho ${targetIds.size} ảnh.`
        : `Pasted settings to ${targetIds.size} photos.`
    );
  }, [activePhoto, clipboardParams, lang, notify, selectedIds]);

  const handleConfirmSync = useCallback(
    (groups: SyncGroups) => {
      if (!activePhoto) return;
      const targetIds = new Set(selectedIds);
      setPhotos((prev) =>
        prev.map((p) => {
          if (!targetIds.has(p.id) || p.id === activePhoto.id) return p;
          const merged = mergePartialParams(p.params, activePhoto.params, groups);
          const trimmed = p.history.slice(0, p.historyIndex + 1);
          const h = [
            ...trimmed,
            {
              id: uid('h'),
              label: `Đồng bộ từ ${activePhoto.name}`,
              timestamp: Date.now(),
              params: cloneParams(merged),
            },
          ].slice(-40);
          return { ...p, params: merged, history: h, historyIndex: h.length - 1, basePresetId: null };
        })
      );
      setSyncModalOpen(false);
      notify(
        lang === 'vi'
          ? `Đã đồng bộ màu cho ${selectedIds.length - 1} ảnh.`
          : `Synced settings to ${selectedIds.length - 1} photos.`
      );
    },
    [activePhoto, lang, notify, selectedIds]
  );

  // Reference Color Analyzer handlers (apply, copy to studio clipboard, save preset)
  const handleApplyAnalyzedColor = useCallback(
    (matched: EditParams, groups: SyncGroups, sourceName: string, applyToSelected: boolean) => {
      if (!activePhoto) return;
      const targetIds =
        applyToSelected && selectedIds.length > 0 ? new Set(selectedIds) : new Set([activePhoto.id]);
      setPhotos((prev) =>
        prev.map((p) => {
          if (!targetIds.has(p.id)) return p;
          const merged = mergePartialParams(p.params, matched, groups);
          const trimmed = p.history.slice(0, p.historyIndex + 1);
          const h = [
            ...trimmed,
            {
              id: uid('h'),
              label: lang === 'vi' ? `Khớp màu: ${sourceName}` : `Color match: ${sourceName}`,
              timestamp: Date.now(),
              params: cloneParams(merged),
            },
          ].slice(-40);
          return { ...p, params: merged, history: h, historyIndex: h.length - 1, basePresetId: null };
        })
      );
      setAnalyzerModalOpen(false);
      notify(
        lang === 'vi'
          ? `Đã áp dụng màu phân tích từ "${sourceName}" cho ${targetIds.size} ảnh.`
          : `Applied analyzed color from "${sourceName}" to ${targetIds.size} photo(s).`
      );
    },
    [activePhoto, lang, notify, selectedIds]
  );

  const handleCopyAnalyzedColor = useCallback(
    (matched: EditParams, groups: SyncGroups, sourceName: string) => {
      const scoped = mergePartialParams(createDefaultParams(), matched, groups);
      setClipboardParams(scoped);
      notify(
        lang === 'vi'
          ? `Đã chép thông số màu từ "${sourceName}". Nhấn Ctrl+V để dán.`
          : `Copied color params from "${sourceName}". Press Ctrl+V to paste.`
      );
    },
    [lang, notify]
  );

  const handleSaveAnalyzedPreset = useCallback(
    (name: string, matched: EditParams, groups: SyncGroups, moodLabel: string) => {
      const savedParams = mergePartialParams(createDefaultParams(), matched, groups);
      const newPreset: PresetItem = {
        id: uid('preset'),
        version: '1.0',
        name,
        description: moodLabel,
        group: 'Custom',
        author: 'Local Color Analyzer',
        favorite: false,
        createdAt: Date.now(),
        includedGroups: { ...groups },
        params: savedParams,
      };
      setPresets((prev) => [newPreset, ...prev]);
      setSidebarTab('presets');
      notify(
        lang === 'vi'
          ? `Đã lưu Preset màu "${name}" vào thư viện.`
          : `Saved color preset "${name}".`
      );
    },
    [lang, notify]
  );

  // Chép màu trực tiếp từ ảnh mẫu gốc tích hợp sẵn (Preset mau tich hop) sang 1 hoặc nhiều ảnh đang chọn
  const handleApplyReferenceLook = useCallback(
    async (look: BuiltinReferenceLook, applyToSelected: boolean, strength = 85) => {
      if (!activePhoto) {
        notify(
          lang === 'vi'
            ? 'Hãy nhập hoặc chọn ít nhất 1 ảnh trước khi áp màu mẫu.'
            : 'Import or select a photo first.'
        );
        return;
      }
      const targetIds =
        applyToSelected && selectedIds.length > 0
          ? selectedIds
          : [activePhoto.id];
      const targets = photos.filter((p) => targetIds.includes(p.id));
      if (targets.length === 0) return;

      notify(
        lang === 'vi'
          ? `Đang áp màu gốc "${look.name}" cho ${targets.length} ảnh…`
          : `Applying reference look "${look.name}"…`
      );

      try {
        let refAnalysis = refAnalysisCache.current.get(look.id);
        if (!refAnalysis) {
          const refImg = await loadImageElement(look.imageUrl);
          const refData = extractAnalysisImageData(refImg, 240);
          if (!refData) throw new Error('Cannot read reference image pixels');
          refAnalysis = analyzeReferenceImageData(refData, look.name);
          refAnalysisCache.current.set(look.id, refAnalysis);
        }

        const updates = new Map<string, EditParams>();
        for (const p of targets) {
          try {
            const tgtImg = await loadImageElement(p.src);
            const tgtData = extractAnalysisImageData(tgtImg, 240);
            if (!tgtData) continue;
            const tgtAnalysis = analyzeReferenceImageData(tgtData, p.name);
            const matched = computeMatchedColorParams(
              refAnalysis,
              tgtAnalysis,
              strength,
              'relative'
            );
            // Giữ nguyên khung cắt/xoay/mặt nạ riêng của từng ảnh đích
            matched.crop = { ...p.params.crop };
            matched.masks = (p.params.masks || []).map((m) => ({
              ...m,
              adjustments: { ...m.adjustments },
            }));
            // Giữ độ nét sạch vừa phải giống ảnh mẫu gốc
            matched.sharpening = Math.max(p.params.sharpening, 14);
            updates.set(p.id, matched);
          } catch {
            // Bỏ qua ảnh lỗi không đọc được
          }
        }

        if (updates.size > 0) {
          setPhotos((prev) =>
            prev.map((p) => {
              const nextP = updates.get(p.id);
              if (!nextP) return p;
              const trimmed = p.history.slice(0, p.historyIndex + 1);
              const h = [
                ...trimmed,
                {
                  id: uid('h'),
                  label: `Mẫu gốc: ${look.fileName} (${strength}%)`,
                  timestamp: Date.now(),
                  params: cloneParams(nextP),
                },
              ].slice(-40);
              return {
                ...p,
                params: nextP,
                basePresetId: null,
                presetSourceParams: null,
                history: h,
                historyIndex: h.length - 1,
              };
            })
          );
          setActiveRefLookId(look.id);
          notify(
            lang === 'vi'
              ? `Đã áp màu gốc "${look.name}" (${strength}%) cho ${updates.size} ảnh.`
              : `Applied "${look.name}" (${strength}%) to ${updates.size} photo(s).`
          );
        }
      } catch {
        notify(
          lang === 'vi'
            ? 'Không thể đọc ảnh mẫu màu gốc. Vui lòng thử lại.'
            : 'Could not read reference look.'
        );
      }
    },
    [activePhoto, lang, notify, photos, selectedIds]
  );

  // Xóa riêng một thư mục ảnh đã nhập
  const handleRemoveFolder = useCallback(
    (folderName: string) => {
      const toRemove = photos.filter((p) => p.folder === folderName);
      if (toRemove.length === 0) return;
      if (
        !window.confirm(
          lang === 'vi'
            ? `Gỡ thư mục "${folderName}" (${toRemove.length} ảnh) khỏi phần mềm?\n(Tệp gốc trên ổ cứng vẫn được giữ nguyên.)`
            : `Remove folder "${folderName}" (${toRemove.length} photos)?`
        )
      ) {
        return;
      }
      const removeSet = new Set(toRemove.map((p) => p.id));
      for (const p of toRemove) {
        if (p.src.startsWith('blob:')) URL.revokeObjectURL(p.src);
        void idbDeleteLocalPhoto(p.id);
      }
      const remaining = photos.filter((p) => !removeSet.has(p.id));
      setPhotos(remaining);
      setSelectedIds((prev) => {
        const next = prev.filter((id) => !removeSet.has(id));
        return next.length > 0 ? next : remaining[0] ? [remaining[0].id] : [];
      });
      if (activeId && removeSet.has(activeId)) {
        setActiveId(remaining[0]?.id || null);
      }
      if (activeFolder === folderName) setActiveFolder(null);
      setCollections((prev) =>
        prev.map((c) => ({ ...c, photoIds: c.photoIds.filter((id) => !removeSet.has(id)) }))
      );
      notify(
        lang === 'vi'
          ? `Đã gỡ thư mục "${folderName}" (${toRemove.length} ảnh).`
          : `Removed folder "${folderName}".`
      );
    },
    [activeFolder, activeId, lang, notify, photos]
  );

  // Làm sạch toàn bộ ảnh đang xử lý & phiên làm việc để bắt đầu lượt mới (giữ nguyên Preset & Ảnh mẫu gốc)
  const handleClearWorkspace = useCallback(() => {
    if (photos.length === 0 && jobs.length === 0) {
      notify(lang === 'vi' ? 'Không gian làm việc đang trống sẵn.' : 'Workspace is already empty.');
      return;
    }
    if (
      !window.confirm(
        lang === 'vi'
          ? `Làm sạch toàn bộ dữ liệu lượt hiện tại (${photos.length} ảnh)?\n\n• Gỡ hết ảnh & lịch sử chỉnh sửa trong phần mềm\n• Giữ nguyên tệp ảnh gốc trên máy tính\n• Giữ nguyên Bộ ảnh mẫu màu gốc, Preset & Mẫu đóng dấu`
          : `Clear all ${photos.length} photos from workspace?`
      )
    ) {
      return;
    }
    for (const p of photos) {
      if (p.src.startsWith('blob:')) URL.revokeObjectURL(p.src);
    }
    void idbClearAllLocalPhotos();
    clearSessionEdits();
    setPhotos([]);
    setActiveId(null);
    setSelectedIds([]);
    lastClickedRef.current = null;
    setActiveFolder(null);
    setActiveCollectionId(null);
    setActiveMaskId(null);
    setActiveRefLookId(null);
    setCropMode(false);
    setHistogram(null);
    setJobs((prev) => prev.filter((j) => j.status === 'processing'));
    setCollections((prev) => prev.map((c) => ({ ...c, photoIds: [] })));
    notify(
      lang === 'vi'
        ? 'Đã làm sạch dữ liệu! Sẵn sàng nhập thư mục ảnh cho lượt mới.'
        : 'Workspace cleared. Ready for a new batch.'
    );
  }, [jobs.length, lang, notify, photos]);

  // Preset application + Preset Amount slider
  const handleApplyPreset = useCallback(
    (preset: PresetItem, applyToSelected: boolean, amount = 100) => {
      if (!activePhoto) return;
      const targetIds = applyToSelected && selectedIds.length > 0 ? new Set(selectedIds) : new Set([activePhoto.id]);
      const fullPresetParams = mergePartialParams(createDefaultParams(), preset.params, preset.includedGroups);

      setPhotos((prev) =>
        prev.map((p) => {
          if (!targetIds.has(p.id)) return p;
          const blended = blendWithAmount(
            fullPresetParams,
            amount,
            preset.includedGroups.crop ? undefined : p.params.crop
          );
          const merged = mergePartialParams(p.params, blended, preset.includedGroups);
          const trimmed = p.history.slice(0, p.historyIndex + 1);
          const h = [
            ...trimmed,
            {
              id: uid('h'),
              label: `Preset: ${preset.name}`,
              timestamp: Date.now(),
              params: cloneParams(merged),
            },
          ].slice(-40);
          return {
            ...p,
            params: merged,
            basePresetId: preset.id,
            presetAmount: amount,
            presetSourceParams: cloneParams(fullPresetParams),
            history: h,
            historyIndex: h.length - 1,
          };
        })
      );
      notify(
        lang === 'vi'
          ? `Đã áp dụng "${preset.name}" cho ${targetIds.size} ảnh.`
          : `Applied "${preset.name}" to ${targetIds.size} photos.`
      );
    },
    [activePhoto, lang, notify, selectedIds]
  );

  const handlePresetAmountChange = useCallback(
    (amount: number, commit = false) => {
      if (!activePhoto || !activePreset || !activePhoto.presetSourceParams) return;
      const blended = blendWithAmount(
        activePhoto.presetSourceParams,
        amount,
        activePreset.includedGroups.crop ? undefined : activePhoto.params.crop
      );
      const merged = mergePartialParams(createDefaultParams(), blended, activePreset.includedGroups);
      if (!activePreset.includedGroups.crop) merged.crop = { ...activePhoto.params.crop };

      setPhotos((prev) =>
        prev.map((p) => {
          if (p.id !== activePhoto.id) return p;
          if (!commit) return { ...p, presetAmount: amount, params: merged };
          const trimmed = p.history.slice(0, p.historyIndex + 1);
          const h = [
            ...trimmed,
            {
              id: uid('h'),
              label: `Preset ${amount}%`,
              timestamp: Date.now(),
              params: cloneParams(merged),
            },
          ].slice(-40);
          return { ...p, presetAmount: amount, params: merged, history: h, historyIndex: h.length - 1 };
        })
      );
    },
    [activePhoto, activePreset]
  );

  const handleSavePreset = useCallback(
    (data: {
      id?: string;
      name: string;
      description: string;
      group: PresetGroup;
      author: string;
      includedGroups: SyncGroups;
    }) => {
      if (!activePhoto) return;
      if (data.id) {
        setPresets((prev) =>
          prev.map((pr) =>
            pr.id === data.id
              ? {
                  ...pr,
                  name: data.name,
                  description: data.description,
                  group: data.group,
                  author: data.author,
                  includedGroups: data.includedGroups,
                }
              : pr
          )
        );
        notify(lang === 'vi' ? 'Đã cập nhật Preset.' : 'Preset updated.');
      } else {
        const savedParams = mergePartialParams(
          createDefaultParams(),
          activePhoto.params,
          data.includedGroups
        );
        const newPreset: PresetItem = {
          id: uid('preset'),
          version: '1.0',
          name: data.name,
          description: data.description,
          group: data.group,
          author: data.author,
          favorite: false,
          createdAt: Date.now(),
          includedGroups: data.includedGroups,
          params: savedParams,
        };
        setPresets((prev) => [newPreset, ...prev]);
        setSidebarTab('presets');
        notify(lang === 'vi' ? `Đã tạo Preset "${data.name}".` : `Created preset "${data.name}".`);
      }
      setPresetModalOpen(false);
      setEditingPreset(null);
    },
    [activePhoto, lang, notify]
  );

  const handleExportPresetsJson = useCallback(() => {
    const blob = new Blob([JSON.stringify({ app: 'Local Photo Studio Pro', version: '1.0', presets }, null, 2)], {
      type: 'application/json',
    });
    triggerBlobDownload(blob, 'LocalPhotoStudioPro_Presets.json');
    notify(lang === 'vi' ? 'Đã xuất tệp Preset JSON.' : 'Exported presets JSON.');
  }, [lang, notify, presets]);

  const handleExportPresetXmp = useCallback(
    (preset: PresetItem) => {
      const xml = exportPresetToXmp(preset);
      const safeName = preset.name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'Preset';
      const blob = new Blob([xml], { type: 'application/rdf+xml;charset=utf-8' });
      triggerBlobDownload(blob, `${safeName}.xmp`);
      notify(lang === 'vi' ? `Đã xuất tệp "${safeName}.xmp".` : `Exported "${safeName}.xmp".`);
    },
    [lang, notify]
  );

  const handleImportPresetFiles = useCallback(
    async (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;
      const files = Array.from(fileList);
      const imported: PresetItem[] = [];
      let failCount = 0;

      for (const file of files) {
        try {
          const text = await file.text();
          if (/\.xmp$/i.test(file.name)) {
            const parsed = parseXmpToPreset(text, file.name);
            imported.push(parsed.preset);
          } else {
            const parsed = JSON.parse(text);
            const list: PresetItem[] = Array.isArray(parsed) ? parsed : parsed.presets;
            if (!Array.isArray(list)) throw new Error('Invalid JSON');
            for (const p of list) {
              imported.push({
                ...p,
                id: uid('preset'),
                createdAt: Date.now(),
                isDefault: false,
                includedGroups: p.includedGroups || { ...DEFAULT_SYNC_GROUPS },
              });
            }
          }
        } catch {
          failCount++;
        }
      }

      if (imported.length > 0) {
        setPresets((prev) => [...imported, ...prev]);
        setSidebarTab('presets');
        notify(
          lang === 'vi'
            ? `Đã nhập ${imported.length} Preset (${files.some((f) => /\.xmp$/i.test(f.name)) ? '.XMP' : '.JSON'}).`
            : `Imported ${imported.length} preset(s).`
        );
      } else if (failCount > 0) {
        notify(
          lang === 'vi'
            ? 'Tệp Preset .JSON / .XMP không hợp lệ.'
            : 'Invalid Preset JSON / XMP file.'
        );
      }
    },
    [lang, notify]
  );

  // Real Batch Export Engine with Pause / Resume / Cancel + Folder Auto-Subfolder + Ultra-Sharp + Multi-Layer Stamp
  const handleStartExport = useCallback(
    async (
      expSettings: ExportSettings,
      overrideStamp?: StampConfig,
      singlePhotoId?: string,
      dirHandle?: ExportDirectoryHandle | null
    ) => {
      setExportModalOpen(false);
      setStampModalOpen(false);
      const targets = singlePhotoId
        ? photos.filter((p) => p.id === singlePhotoId)
        : expSettings.scope === 'selected'
          ? photos.filter((p) => selectedIds.includes(p.id))
          : expSettings.scope === 'favorites'
            ? photos.filter((p) => p.favorite)
            : photos;

      if (targets.length === 0) {
        notify(lang === 'vi' ? 'Không có ảnh để xuất.' : 'No photos to export.');
        return;
      }

      const distinctFolders = new Set(targets.map((p) => (p.folder || '').trim()).filter(Boolean));
      const useNestedOriginalFolders =
        Boolean(expSettings.autoCreateSubfolder) && distinctFolders.size > 1;
      const exportSubName = (expSettings.folderName || 'Anh_da_xuat').trim();

      const batchId = uid('batch');
      const usedNames = new Set<string>();
      const newJobs: ExportJob[] = targets.map((p, idx) => ({
        id: uid('job'),
        batchId,
        photoId: p.id,
        photoName: p.name,
        outputName: buildOutputFilename(p.name, expSettings, idx, usedNames, p.folder),
        format: expSettings.format,
        status: 'pending',
        createdAt: Date.now(),
      }));

      // Preload single watermark logo (ExportModal quick option)
      let wmLogoImg: HTMLImageElement | null = null;
      if (expSettings.watermark?.enabled && expSettings.watermark.type === 'logo' && expSettings.watermark.logoDataUrl) {
        try {
          wmLogoImg = await loadImageElement(expSettings.watermark.logoDataUrl);
        } catch {
          wmLogoImg = null;
        }
      }

      // Preload multi-layer Stamp Studio logos (supports 1 or many PNG logos)
      const activeStamp = overrideStamp ?? (stampConfig.enabled ? stampConfig : null);
      const stampLogoImages: Record<string, HTMLImageElement | null> = {};
      if (activeStamp && activeStamp.layers.some((l) => l.visible)) {
        for (const layer of activeStamp.layers) {
          if (layer.kind === 'logo' && layer.visible && layer.logoDataUrl) {
            try {
              stampLogoImages[layer.id] = await loadImageElement(layer.logoDataUrl);
            } catch {
              stampLogoImages[layer.id] = null;
            }
          }
        }
      }

      setJobs((prev) => [...newJobs, ...prev]);
      setSidebarTab('queue');
      setQueueRunning(true);
      setQueuePaused(false);
      pauseFlagRef.current = false;
      cancelFlagRef.current = false;

      const zipEntries: { name: string; blob: Blob; relativeFolder?: string }[] = [];
      let writtenToFolderCount = 0;
      let folderWriteFailed = false;
      const useDirectFolder = expSettings.mode === 'folder' && Boolean(dirHandle);

      for (let i = 0; i < newJobs.length; i++) {
        // Handle Pause smoothly
        while (pauseFlagRef.current && !cancelFlagRef.current) {
          await new Promise((r) => setTimeout(r, 150));
        }

        if (cancelFlagRef.current) {
          const remainingIds = new Set(newJobs.slice(i).map((j) => j.id));
          setJobs((prev) =>
            prev.map((j) => (remainingIds.has(j.id) ? { ...j, status: 'cancelled' } : j))
          );
          break;
        }

        const job = newJobs[i];
        const photo = targets[i];
        setJobs((prev) =>
          prev.map((j) => (j.id === job.id ? { ...j, status: 'processing' } : j))
        );

        try {
          const img = await loadImageElement(photo.src);
          // Yield to UI thread before full-resolution export
          await new Promise((r) => setTimeout(r, 12));
          // Process oriented & cropped canvas through Web Worker off-thread
          const fullCanvas = renderEditedCanvas(
            img,
            { ...createDefaultParams(), crop: photo.params.crop },
            undefined,
            { applyCrop: true }
          );
          const fctx = fullCanvas.getContext('2d', { willReadFrequently: true });
          if (fctx) {
            const rawData = fctx.getImageData(0, 0, fullCanvas.width, fullCanvas.height);
            const processed = await imageWorkerClient.processAsync(rawData, photo.params);
            fctx.putImageData(processed, 0, 0);
          }

          let finalCanvas = resizeCanvas(fullCanvas, expSettings);
          if (expSettings.ensureMin2K) {
            const upscaled = ensureMinLongEdge(finalCanvas, 2048);
            if (upscaled !== finalCanvas && finalCanvas !== fullCanvas) {
              finalCanvas.width = 0;
              finalCanvas.height = 0;
            }
            finalCanvas = upscaled;
          }

          // Photorealistic luminance-only sharpening BEFORE stamping crisp typography/logos
          if (expSettings.ultraSharp) {
            applyUltraSharpEnhancement(finalCanvas, 0.52);
          }

          if (activeStamp && activeStamp.layers.some((l) => l.visible)) {
            renderStampLayersToCanvas(
              finalCanvas,
              activeStamp.layers,
              stampLogoImages,
              activeStamp.perPhotoPositions[photo.id]
            );
          } else if (expSettings.watermark?.enabled) {
            applyWatermarkToCanvas(finalCanvas, expSettings.watermark, wmLogoImg);
          }

          const effectiveQuality = expSettings.ultraSharp
            ? Math.max(expSettings.jpegQuality, 96)
            : expSettings.jpegQuality;
          const blob = await canvasToBlob(
            finalCanvas,
            expSettings.format,
            effectiveQuality,
            expSettings.dpi
          );

          // Free canvas memory promptly
          fullCanvas.width = 0;
          fullCanvas.height = 0;
          if (finalCanvas !== fullCanvas) {
            finalCanvas.width = 0;
            finalCanvas.height = 0;
          }

          // Build subfolder structure cleanly
          const relativeSegments: string[] = [];
          if (expSettings.autoCreateSubfolder) {
            if (useNestedOriginalFolders && photo.folder.trim()) {
              relativeSegments.push(photo.folder.trim());
            }
            if (exportSubName) relativeSegments.push(exportSubName);
          }
          const relativeFolderStr =
            relativeSegments.length > 0 ? relativeSegments.join('/') : undefined;

          if (useDirectFolder && dirHandle && !folderWriteFailed) {
            try {
              await writeBlobToDirectory(dirHandle, relativeSegments, job.outputName, blob);
              writtenToFolderCount++;
            } catch {
              folderWriteFailed = true;
              zipEntries.push({ name: job.outputName, blob, relativeFolder: relativeFolderStr });
            }
          } else if (expSettings.mode === 'zip' || folderWriteFailed) {
            zipEntries.push({ name: job.outputName, blob, relativeFolder: relativeFolderStr });
          } else {
            triggerBlobDownload(blob, job.outputName);
            await new Promise((r) => setTimeout(r, 120));
          }

          setJobs((prev) =>
            prev.map((j) => (j.id === job.id ? { ...j, status: 'done' } : j))
          );
        } catch (err) {
          setJobs((prev) =>
            prev.map((j) =>
              j.id === job.id
                ? { ...j, status: 'error', error: err instanceof Error ? err.message : 'Export error' }
                : j
            )
          );
        }
      }

      if ((expSettings.mode === 'zip' || folderWriteFailed) && zipEntries.length > 0 && !cancelFlagRef.current) {
        const zipBlob = await createZipFromEntries(zipEntries, exportSubName);
        triggerBlobDownload(zipBlob, `${exportSubName || 'Export'}.zip`);
      }

      setQueueRunning(false);
      setQueuePaused(false);
      pauseFlagRef.current = false;

      if (cancelFlagRef.current) {
        notify(lang === 'vi' ? 'Đã hủy hàng đợi xuất ảnh.' : 'Export queue cancelled.');
      } else if (useDirectFolder && writtenToFolderCount > 0 && !folderWriteFailed) {
        notify(
          lang === 'vi'
            ? `Đã lưu trực tiếp ${writtenToFolderCount} ảnh vào thư mục "${dirHandle!.name}${expSettings.autoCreateSubfolder ? `/${exportSubName}` : ''}".`
            : `Saved ${writtenToFolderCount} photos into "${dirHandle!.name}".`
        );
      } else {
        notify(
          lang === 'vi'
            ? `Đã xuất xong ${zipEntries.length || newJobs.length} ảnh (${expSettings.format}${expSettings.ultraSharp ? ' · Siêu nét' : ''}).`
            : `Exported ${newJobs.length} photos (${expSettings.format}).`
        );
      }
    },
    [lang, notify, photos, selectedIds, stampConfig]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (inInput) return;

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((mod && e.key.toLowerCase() === 'y') || (mod && e.shiftKey && e.key.toLowerCase() === 'z')) {
        e.preventDefault();
        handleRedo();
      } else if (mod && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        handleCopySettings();
      } else if (mod && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        handlePasteSettings();
      } else if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelectedIds(filteredPhotos.map((p) => p.id));
        notify(
          lang === 'vi'
            ? `Đã chọn tất cả ${filteredPhotos.length} ảnh.`
            : `Selected all ${filteredPhotos.length} photos.`
        );
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setAnalyzerModalOpen(true);
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'w') {
        e.preventDefault();
        setStampModalOpen(true);
      } else if (mod && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        setExportModalOpen(true);
      } else if (e.key === '\\') {
        e.preventDefault();
        setViewMode((m) => (m === 'split' ? 'single' : 'split'));
      } else if (!mod && /^[0-5]$/.test(e.key) && activePhoto) {
        const star = Number(e.key);
        const ids = new Set(selectedIds.length > 0 ? selectedIds : [activePhoto.id]);
        setPhotos((prev) => prev.map((p) => (ids.has(p.id) ? { ...p, rating: star } : p)));
        notify(
          lang === 'vi'
            ? `Đã gắn ${star}★ cho ${ids.size} ảnh.`
            : `Rated ${ids.size} photo(s) ${star}★.`
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePhoto, filteredPhotos, handleCopySettings, handlePasteSettings, handleRedo, handleUndo, lang, notify, selectedIds]);

  // Top menu bar definitions
  const menus: MenuSection[] = useMemo(
    () => [
      {
        id: 'file',
        label: lang === 'vi' ? 'Tệp' : 'File',
        items: [
          {
            label: lang === 'vi' ? 'Mở / Thêm nhiều ảnh (.JPG/.PNG/.CR3)…' : 'Import Photos (.JPG/.CR3)…',
            onClick: () => fileInputRef.current?.click(),
          },
          {
            label: lang === 'vi' ? 'Nhập thư mục ảnh / Bộ Tone (.XMP/.CR3)…' : 'Import Folder / Tone Pack…',
            onClick: () => folderInputRef.current?.click(),
          },
          {
            label: lang === 'vi' ? 'Làm sạch dữ liệu (Phiên mới)…' : 'Clear Workspace Data…',
            disabled: photos.length === 0 && jobs.length === 0,
            onClick: handleClearWorkspace,
          },
          { divider: true, label: '' },
          {
            label: lang === 'vi' ? 'Xuất ảnh hàng loạt…' : 'Batch Export…',
            shortcut: 'Ctrl+E',
            onClick: () => setExportModalOpen(true),
          },
        ],
      },
      {
        id: 'edit',
        label: lang === 'vi' ? 'Chỉnh sửa' : 'Edit',
        items: [
          {
            label: lang === 'vi' ? 'Hoàn tác' : 'Undo',
            shortcut: 'Ctrl+Z',
            disabled: !activePhoto || activePhoto.historyIndex <= 0,
            onClick: handleUndo,
          },
          {
            label: lang === 'vi' ? 'Làm lại' : 'Redo',
            shortcut: 'Ctrl+Y',
            disabled: !activePhoto || activePhoto.historyIndex >= activePhoto.history.length - 1,
            onClick: handleRedo,
          },
          { divider: true, label: '' },
          {
            label: lang === 'vi' ? 'Sao chép thông số' : 'Copy Settings',
            shortcut: 'Ctrl+C',
            disabled: !activePhoto,
            onClick: handleCopySettings,
          },
          {
            label: lang === 'vi' ? 'Dán thông số' : 'Paste Settings',
            shortcut: 'Ctrl+V',
            disabled: !clipboardParams || !activePhoto,
            onClick: handlePasteSettings,
          },
          {
            label: lang === 'vi' ? 'Phân tích màu ảnh mẫu…' : 'Analyze Reference Color…',
            shortcut: 'Ctrl+Shift+M',
            onClick: () => setAnalyzerModalOpen(true),
          },
          { divider: true, label: '' },
          {
            label: lang === 'vi' ? 'Khôi phục ảnh gốc' : 'Reset All',
            disabled: !activePhoto,
            onClick: handleResetAll,
          },
        ],
      },
      {
        id: 'image',
        label: lang === 'vi' ? 'Ảnh' : 'Image',
        items: [
          {
            label: lang === 'vi' ? 'Cứu cháy sáng / tối quá (Tự động)' : 'Auto Exposure Rescue',
            disabled: !activePhoto,
            onClick: handleRescueExposure,
          },
          {
            label: lang === 'vi' ? 'Cứu sáng hàng loạt cho ảnh đã chọn' : 'Batch Rescue Selected Photos',
            disabled: selectedIds.length === 0,
            onClick: () => void handleBatchRescueExposure(),
          },
          { divider: true, label: '' },
          {
            label: lang === 'vi' ? 'Tự động cân bằng sáng' : 'Auto Light',
            disabled: !activePhoto,
            onClick: handleAutoLight,
          },
          {
            label: lang === 'vi' ? 'Tự động chỉnh màu' : 'Auto Color',
            disabled: !activePhoto,
            onClick: handleAutoColor,
          },
          {
            label: lang === 'vi' ? 'Tự động cân bằng trắng' : 'Auto White Balance',
            disabled: !activePhoto,
            onClick: handleAutoWB,
          },
          { divider: true, label: '' },
          {
            label: lang === 'vi' ? 'Xoay trái 90°' : 'Rotate Left 90°',
            disabled: !activePhoto,
            onClick: () =>
              activePhoto &&
              handleUpdateCrop(
                { ...activePhoto.params.crop, rotate: (((activePhoto.params.crop.rotate + 270) % 360) as 0 | 90 | 180 | 270) },
                true
              ),
          },
          {
            label: lang === 'vi' ? 'Xoay phải 90°' : 'Rotate Right 90°',
            disabled: !activePhoto,
            onClick: () =>
              activePhoto &&
              handleUpdateCrop(
                { ...activePhoto.params.crop, rotate: (((activePhoto.params.crop.rotate + 90) % 360) as 0 | 90 | 180 | 270) },
                true
              ),
          },
          {
            label: lang === 'vi' ? 'Lật ngang' : 'Flip Horizontal',
            disabled: !activePhoto,
            onClick: () =>
              activePhoto &&
              handleUpdateCrop({ ...activePhoto.params.crop, flipH: !activePhoto.params.crop.flipH }, true),
          },
          {
            label: lang === 'vi' ? 'Lật dọc' : 'Flip Vertical',
            disabled: !activePhoto,
            onClick: () =>
              activePhoto &&
              handleUpdateCrop({ ...activePhoto.params.crop, flipV: !activePhoto.params.crop.flipV }, true),
          },
          {
            label: lang === 'vi' ? 'Mở công cụ cắt ảnh' : 'Toggle Crop Tool',
            disabled: !activePhoto,
            onClick: () => setCropMode((v) => !v),
          },
          {
            label: lang === 'vi' ? 'Đặt lại cắt & xoay' : 'Reset Crop',
            disabled: !activePhoto,
            onClick: () => activePhoto && handleUpdateCrop({ ...DEFAULT_CROP }, true),
          },
        ],
      },
      {
        id: 'preset',
        label: 'Preset',
        items: [
          {
            label: lang === 'vi' ? 'Tạo Preset từ ảnh đang mở…' : 'Create Preset…',
            disabled: !activePhoto,
            onClick: () => {
              setEditingPreset(null);
              setPresetModalOpen(true);
            },
          },
          {
            label: lang === 'vi' ? 'Tạo Preset từ ảnh mẫu…' : 'Extract Preset from Reference…',
            onClick: () => setAnalyzerModalOpen(true),
          },
          {
            label: lang === 'vi' ? 'Áp dụng Preset hàng loạt…' : 'Batch Apply Preset…',
            onClick: () => setBatchPresetModalOpen(true),
          },
          { divider: true, label: '' },
          {
            label: lang === 'vi' ? 'Nhập Preset (.XMP / .JSON)…' : 'Import Presets (.XMP / .JSON)…',
            onClick: () => presetImportRef.current?.click(),
          },
          {
            label: lang === 'vi' ? 'Nhập bộ Tone thư mục (.XMP/.CR3/.JPG)…' : 'Import Folder Tone Pack…',
            onClick: () => tonePackInputRef.current?.click(),
          },
          {
            label: lang === 'vi' ? 'Xuất tất cả Preset JSON' : 'Export Presets JSON',
            onClick: handleExportPresetsJson,
          },
        ],
      },
      {
        id: 'batch',
        label: lang === 'vi' ? 'Hàng loạt' : 'Batch',
        items: [
          {
            label: lang === 'vi' ? 'Chọn tất cả ảnh' : 'Select All Photos',
            shortcut: 'Ctrl+A',
            onClick: () => setSelectedIds(filteredPhotos.map((p) => p.id)),
          },
          {
            label: lang === 'vi' ? 'Đồng bộ thông số…' : 'Sync Settings…',
            disabled: selectedIds.length < 2,
            onClick: () => setSyncModalOpen(true),
          },
          {
            label: autoSync
              ? lang === 'vi'
                ? 'Tắt Auto Sync'
                : 'Disable Auto Sync'
              : lang === 'vi'
                ? 'Bật Auto Sync'
                : 'Enable Auto Sync',
            onClick: () => setAutoSync((v) => !v),
          },
          { divider: true, label: '' },
          {
            label: lang === 'vi' ? 'Đóng dấu chữ & Logo hàng loạt…' : 'Batch Stamp Studio…',
            shortcut: 'Ctrl+Shift+W',
            onClick: () => setStampModalOpen(true),
          },
          { divider: true, label: '' },
          {
            label: lang === 'vi' ? 'Mở hàng đợi xuất ảnh' : 'Open Export Queue',
            onClick: () => setSidebarTab('queue'),
          },
        ],
      },
      {
        id: 'settings',
        label: lang === 'vi' ? 'Cài đặt' : 'Settings',
        items: [
          {
            label: lang === 'vi' ? 'Hiệu năng, giao diện & ngôn ngữ…' : 'Preferences…',
            onClick: () => setSettingsModalOpen(true),
          },
        ],
      },
    ],
    [
      activePhoto,
      autoSync,
      clipboardParams,
      filteredPhotos,
      handleAutoColor,
      handleAutoLight,
      handleAutoWB,
      handleBatchRescueExposure,
      handleCopySettings,
      handleExportPresetsJson,
      handlePasteSettings,
      handleRedo,
      handleRescueExposure,
      handleResetAll,
      handleClearWorkspace,
      handleUndo,
      handleUpdateCrop,
      jobs.length,
      lang,
      photos.length,
      selectedIds.length,
    ]
  );

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#0f1012] text-[#eceef1]">
      {/* Hidden native offline file pickers */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".jpg,.jpeg,.png,.bmp,.tif,.tiff,.cr3,image/*"
        className="hidden"
        onChange={(e) => {
          void ingestFiles(e.target.files, true);
          e.target.value = '';
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        className="hidden"
        onChange={(e) => {
          void ingestFiles(e.target.files, false);
          e.target.value = '';
        }}
      />
      <input
        ref={tonePackInputRef}
        type="file"
        multiple
        webkitdirectory=""
        className="hidden"
        onChange={(e) => {
          const fl = e.target.files ? Array.from(e.target.files) : [];
          if (fl.length > 0) setFolderPackFiles(fl);
          e.target.value = '';
        }}
      />
      <input
        ref={presetImportRef}
        type="file"
        multiple
        accept=".json,.xmp,application/json,application/xml,text/xml"
        className="hidden"
        onChange={(e) => {
          void handleImportPresetFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Top Desktop Menu Bar */}
      <TopMenuBar
        menus={menus}
        lang={lang}
        selectedCount={selectedIds.length}
        onExportClick={() => setExportModalOpen(true)}
      />

      {/* Main 3-column Studio Workbench */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <LeftSidebar
          tab={sidebarTab}
          onTabChange={setSidebarTab}
          lang={lang}
          photos={photos}
          filteredPhotos={filteredPhotos}
          activePhoto={activePhoto}
          selectedIds={selectedIds}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          sortKey={sortKey}
          onSortChange={setSortKey}
          formatFilter={formatFilter}
          onFormatFilterChange={setFormatFilter}
          favoritesOnly={favoritesOnly}
          onToggleFavoritesOnly={() => setFavoritesOnly((v) => !v)}
          minRating={minRating}
          onMinRatingChange={setMinRating}
          layout={layout}
          onLayoutChange={setLayout}
          activeFolder={activeFolder}
          onSelectFolder={setActiveFolder}
          activeCollectionId={activeCollectionId}
          onSelectCollection={setActiveCollectionId}
          onSelectPhoto={handleSelectPhoto}
          onToggleFavorite={(id) =>
            setPhotos((prev) => prev.map((p) => (p.id === id ? { ...p, favorite: !p.favorite } : p)))
          }
          onRemovePhoto={(id) => {
            void idbDeleteLocalPhoto(id);
            setPhotos((prev) => {
              const next = prev.filter((p) => p.id !== id);
              if (activeId === id) setActiveId(next[0]?.id || null);
              return next;
            });
            setSelectedIds((prev) => prev.filter((x) => x !== id));
            notify(lang === 'vi' ? 'Đã gỡ khỏi thư viện (giữ nguyên tệp gốc).' : 'Removed from library.');
          }}
          onRemoveFolder={handleRemoveFolder}
          onClearWorkspace={handleClearWorkspace}
          onImportFiles={() => fileInputRef.current?.click()}
          onImportFolder={() => folderInputRef.current?.click()}
          referenceLooks={BUILTIN_REFERENCE_LOOKS}
          activeRefLookId={activeRefLookId}
          onApplyReferenceLook={handleApplyReferenceLook}
          collections={collections}
          onCreateCollection={(name) => {
            setCollections((prev) => [
              { id: uid('col'), name, photoIds: [], createdAt: Date.now() },
              ...prev,
            ]);
          }}
          onDeleteCollection={(id) => {
            setCollections((prev) => prev.filter((c) => c.id !== id));
            if (activeCollectionId === id) setActiveCollectionId(null);
          }}
          onAddSelectedToCollection={(colId) => {
            setCollections((prev) =>
              prev.map((c) =>
                c.id === colId
                  ? { ...c, photoIds: Array.from(new Set([...c.photoIds, ...selectedIds])) }
                  : c
              )
            );
            notify(
              lang === 'vi'
                ? `Đã thêm ${selectedIds.length} ảnh vào bộ sưu tập.`
                : `Added ${selectedIds.length} photos to collection.`
            );
          }}
          presets={presets}
          activePresetId={activePhoto?.basePresetId || null}
          onApplyPreset={(pr, toSel) => handleApplyPreset(pr, toSel, 100)}
          onCreatePreset={() => {
            setEditingPreset(null);
            setPresetModalOpen(true);
          }}
          onEditPreset={(pr) => {
            setEditingPreset(pr);
            setPresetModalOpen(true);
          }}
          onDuplicatePreset={(pr) => {
            setPresets((prev) => [
              { ...pr, id: uid('preset'), name: `${pr.name} (Copy)`, isDefault: false, createdAt: Date.now() },
              ...prev,
            ]);
          }}
          onDeletePreset={(id) => setPresets((prev) => prev.filter((p) => p.id !== id))}
          onTogglePresetFav={(id) =>
            setPresets((prev) => prev.map((p) => (p.id === id ? { ...p, favorite: !p.favorite } : p)))
          }
          onExportPresetsJson={handleExportPresetsJson}
          onImportPresetsJson={() => presetImportRef.current?.click()}
          onImportFolderPack={() => tonePackInputRef.current?.click()}
          onExportPresetXmp={handleExportPresetXmp}
          onJumpHistory={handleJumpHistory}
          onUndo={handleUndo}
          onRedo={handleRedo}
          jobs={jobs}
          queuePaused={queuePaused}
          queueRunning={queueRunning}
          onPauseQueue={() => {
            pauseFlagRef.current = true;
            setQueuePaused(true);
          }}
          onResumeQueue={() => {
            pauseFlagRef.current = false;
            setQueuePaused(false);
          }}
          onCancelQueue={() => {
            cancelFlagRef.current = true;
            pauseFlagRef.current = false;
          }}
          onClearDoneJobs={() =>
            setJobs((prev) => prev.filter((j) => j.status === 'pending' || j.status === 'processing'))
          }
        />

        <CanvasViewport
          photo={activePhoto}
          previewMaxEdge={settings.previewMaxEdge}
          viewMode={viewMode}
          cropMode={cropMode}
          selectedCount={selectedIds.length}
          lang={lang}
          onViewModeChange={setViewMode}
          onToggleCropMode={() => setCropMode((v) => !v)}
          onUpdateCrop={handleUpdateCrop}
          onApplyCropToSelected={handleApplyCropToSelected}
          onHistogramUpdate={setHistogram}
          onOriginalImageReady={(imgData) => {
            originalPreviewRef.current = imgData;
          }}
          activeMaskId={activeMaskId}
          onUpdateMask={(updatedMask: MaskItem, commit = false) => {
            if (!activePhoto) return;
            const nextMasks = (activePhoto.params.masks || []).map((m) =>
              m.id === updatedMask.id ? updatedMask : m
            );
            updateActiveParams({ ...activePhoto.params, masks: nextMasks }, 'Chỉnh mặt nạ', commit, false);
          }}
        />

        <RightPanel
          params={activePhoto?.params || createDefaultParams()}
          activePreset={activePreset}
          presetAmount={activePhoto?.presetAmount ?? 100}
          histogram={histogram}
          hasClipboard={Boolean(clipboardParams)}
          autoSync={autoSync}
          selectedCount={selectedIds.length}
          cropMode={cropMode}
          photoWidth={activePhoto?.width ?? 0}
          photoHeight={activePhoto?.height ?? 0}
          lang={lang}
          onChangeParams={(next, label, commit) => updateActiveParams(next, label, commit, true)}
          onPresetAmountChange={handlePresetAmountChange}
          onAutoLight={handleAutoLight}
          onAutoColor={handleAutoColor}
          onAutoWB={handleAutoWB}
          onCopy={handleCopySettings}
          onPaste={handlePasteSettings}
          onOpenSync={() => setSyncModalOpen(true)}
          onToggleAutoSync={() => {
            setAutoSync((v) => {
              const next = !v;
              notify(
                next
                  ? lang === 'vi'
                    ? 'Đã bật Auto Sync cho các ảnh đang chọn.'
                    : 'Auto Sync enabled.'
                  : lang === 'vi'
                    ? 'Đã tắt Auto Sync.'
                    : 'Auto Sync disabled.'
              );
              return next;
            });
          }}
          onResetAll={handleResetAll}
          onToggleCropMode={() => setCropMode((v) => !v)}
          onApplyCropToSelected={handleApplyCropToSelected}
          onOpenColorAnalyzer={() => setAnalyzerModalOpen(true)}
          onRescueExposure={handleRescueExposure}
          onOpenStampStudio={() => setStampModalOpen(true)}
          activeMaskId={activeMaskId}
          onSelectMaskId={setActiveMaskId}
        />
      </div>

      {/* Bottom Filmstrip */}
      <Filmstrip
        photos={filteredPhotos}
        activeId={activePhoto?.id || null}
        selectedIds={selectedIds}
        lang={lang}
        onSelectPhoto={handleSelectPhoto}
        onToggleFavorite={(id) =>
          setPhotos((prev) => prev.map((p) => (p.id === id ? { ...p, favorite: !p.favorite } : p)))
        }
        onSelectAll={() => setSelectedIds(filteredPhotos.map((p) => p.id))}
        onClearSelection={() => activePhoto && setSelectedIds([activePhoto.id])}
        onOpenSync={() => setSyncModalOpen(true)}
        onApplyPresetToSelected={() => setBatchPresetModalOpen(true)}
      />

      {/* Quiet Toast Notification */}
      {toast && (
        <div className="fixed bottom-[124px] left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 rounded bg-[#20242a] border border-[#3a404b] text-[12px] text-[#eceef1] shadow-lg pointer-events-none">
          {toast}
        </div>
      )}

      {/* Modals */}
      {presetModalOpen && (
        <PresetModal
          initialPreset={editingPreset}
          lang={lang}
          onClose={() => {
            setPresetModalOpen(false);
            setEditingPreset(null);
          }}
          onSave={handleSavePreset}
        />
      )}

      {syncModalOpen && activePhoto && (
        <SyncModal
          sourceName={activePhoto.name}
          targetCount={Math.max(0, selectedIds.length - 1)}
          lang={lang}
          onClose={() => setSyncModalOpen(false)}
          onConfirm={handleConfirmSync}
        />
      )}

      {exportModalOpen && (
        <ExportModal
          selectedCount={selectedIds.length}
          allCount={photos.length}
          favoriteCount={favoriteCount}
          lang={lang}
          onClose={() => setExportModalOpen(false)}
          onStartExport={(s, dirHandle) => void handleStartExport(s, undefined, undefined, dirHandle)}
        />
      )}

      {settingsModalOpen && (
        <SettingsModal
          settings={settings}
          onClose={() => setSettingsModalOpen(false)}
          onSave={(next) => {
            setSettings(next);
            setSettingsModalOpen(false);
            notify(next.language === 'vi' ? 'Đã lưu cài đặt.' : 'Preferences saved.');
          }}
        />
      )}

      {batchPresetModalOpen && (
        <BatchPresetModal
          presets={presets}
          selectedCount={selectedIds.length || 1}
          lang={lang}
          onClose={() => setBatchPresetModalOpen(false)}
          onApply={(pr, amount) => {
            handleApplyPreset(pr, true, amount);
            setBatchPresetModalOpen(false);
          }}
        />
      )}

      {analyzerModalOpen && (
        <ColorAnalyzerModal
          photos={photos}
          activePhoto={activePhoto}
          selectedCount={selectedIds.length}
          savedLooks={savedLooks}
          lang={lang}
          onClose={() => setAnalyzerModalOpen(false)}
          onApplyParams={handleApplyAnalyzedColor}
          onCopyToClipboard={handleCopyAnalyzedColor}
          onSaveAsPreset={handleSaveAnalyzedPreset}
          onSaveReferenceLook={(look) => {
            setSavedLooks((prev) => [look, ...prev.filter((x) => x.id !== look.id)]);
            notify(
              lang === 'vi'
                ? `Đã lưu mẫu màu "${look.name}".`
                : `Saved color look "${look.name}".`
            );
          }}
          onDeleteReferenceLook={(id) => {
            setSavedLooks((prev) => prev.filter((x) => x.id !== id));
            notify(lang === 'vi' ? 'Đã xóa mẫu màu đã lưu.' : 'Deleted saved color look.');
          }}
          onNotify={notify}
        />
      )}

      {folderPackFiles && (
        <FolderPackModal
          files={folderPackFiles}
          lang={lang}
          selectedCount={selectedIds.length}
          hasActivePhoto={Boolean(activePhoto)}
          onClose={() => setFolderPackFiles(null)}
          onSavePresets={(newPresets, importImgs, applyFirstNow) => {
            if (newPresets.length > 0) {
              setPresets((prev) => [...newPresets, ...prev]);
              setSidebarTab('presets');
              if (applyFirstNow && activePhoto) {
                handleApplyPreset(newPresets[0], selectedIds.length > 1, 100);
              }
            }
            if (importImgs.length > 0) {
              void ingestFiles(importImgs, true);
            }
            setFolderPackFiles(null);
            notify(
              lang === 'vi'
                ? `Đã lưu ${newPresets.length} Preset từ bộ thư mục.`
                : `Saved ${newPresets.length} presets from folder pack.`
            );
          }}
        />
      )}
      {stampModalOpen && (
        <WatermarkStudioModal
          photos={photos}
          targetPhotos={
            selectedIds.length > 0
              ? photos.filter((p) => selectedIds.includes(p.id))
              : activePhoto
                ? [activePhoto]
                : photos
          }
          initialConfig={stampConfig}
          templates={stampTemplates}
          lang={lang}
          onClose={() => setStampModalOpen(false)}
          onSaveConfig={(next) => {
            setStampConfig(next);
            notify(lang === 'vi' ? 'Đã lưu cấu hình đóng dấu ảnh.' : 'Saved stamp settings.');
          }}
          onSaveTemplates={setStampTemplates}
          onExportWithStamp={(next, options: StampExportOptions) => {
            setStampConfig(next);
            void handleStartExport(
              {
                format: options.format,
                jpegQuality: options.ultraSharp ? 96 : 92,
                resizeMode: 'original',
                resizeValue: 100,
                dpi: 300,
                folderName: options.folderName || 'Anh_da_dong_dau',
                prefix: '',
                suffix: '_stamp',
                namingPattern: '{name}_stamp',
                avoidOverwrite: true,
                mode: options.mode,
                scope: options.scope === 'single' ? 'selected' : options.scope,
                autoCreateSubfolder: options.autoCreateSubfolder,
                ultraSharp: options.ultraSharp,
                ensureMin2K: false,
                watermark: {
                  enabled: false,
                  type: 'text',
                  text: '',
                  color: '#ffffff',
                  opacity: 90,
                  sizePercent: 10,
                  marginPercent: 3,
                  position: 'bottomRight',
                },
              },
              next,
              options.scope === 'single' ? options.singlePhotoId : undefined,
              options.dirHandle
            );
          }}
          onNotify={notify}
        />
      )}
    </div>
  );
}
