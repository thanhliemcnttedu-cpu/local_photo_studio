import { AppSettings, CollectionItem, EditParams, PresetItem } from '../types/editor';
import { DEFAULT_PRESETS } from '../presets/defaultPresets';

const KEY_PRESETS = 'lpsp_presets_v1';
const KEY_COLLECTIONS = 'lpsp_collections_v1';
const KEY_SETTINGS = 'lpsp_settings_v1';
const KEY_SESSION_EDITS = 'lpsp_session_edits_v1';

export const DEFAULT_APP_SETTINGS: AppSettings = {
  previewMaxEdge: 1280,
  concurrency: 2,
  autoSaveSession: true,
  language: 'vi',
  confirmOverwrite: true,
};

export function loadPresets(): PresetItem[] {
  try {
    const raw = localStorage.getItem(KEY_PRESETS);
    if (!raw) return DEFAULT_PRESETS;
    const saved = JSON.parse(raw) as PresetItem[];
    if (!Array.isArray(saved) || saved.length === 0) return DEFAULT_PRESETS;
    // Loại bỏ các preset XMP tự suy đoán cũ (builtin_xmp_*) vì nay đã dùng trực tiếp 9 ảnh mẫu gốc chuẩn màu
    const cleaned = saved.filter((p) => !String(p.id || '').startsWith('builtin_xmp_'));
    return cleaned.length > 0 ? cleaned : DEFAULT_PRESETS;
  } catch {
    return DEFAULT_PRESETS;
  }
}

export function savePresets(presets: PresetItem[]): void {
  try {
    localStorage.setItem(KEY_PRESETS, JSON.stringify(presets));
  } catch {
    // ignore storage quota errors gracefully
  }
}

export function loadCollections(): CollectionItem[] {
  try {
    const raw = localStorage.getItem(KEY_COLLECTIONS);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CollectionItem[];
    if (!Array.isArray(parsed)) return [];
    // Loại bỏ các bộ sưu tập mẫu cũ không còn tồn tại ảnh mặc định
    return parsed.filter(
      (c) =>
        !(
          (c.id === 'col_featured' || c.id === 'col_events') &&
          c.photoIds.every((id) => id.startsWith('sample_'))
        )
    );
  } catch {
    return [];
  }
}

export function saveCollections(collections: CollectionItem[]): void {
  try {
    localStorage.setItem(KEY_COLLECTIONS, JSON.stringify(collections));
  } catch {
    // ignore
  }
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(KEY_SETTINGS);
    if (!raw) return DEFAULT_APP_SETTINGS;
    return { ...DEFAULT_APP_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
  } catch {
    return DEFAULT_APP_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(KEY_SETTINGS, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function loadSessionEdits(): Record<string, { params: EditParams; favorite: boolean }> {
  try {
    const raw = localStorage.getItem(KEY_SESSION_EDITS);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, { params: EditParams; favorite: boolean }>;
  } catch {
    return {};
  }
}

export function saveSessionEdits(
  edits: Record<string, { params: EditParams; favorite: boolean }>
): void {
  try {
    localStorage.setItem(KEY_SESSION_EDITS, JSON.stringify(edits));
  } catch {
    // ignore
  }
}

export function clearSessionEdits(): void {
  try {
    localStorage.removeItem(KEY_SESSION_EDITS);
  } catch {
    // ignore
  }
}

const KEY_STAMP_CONFIG = 'lpsp_stamp_config_v1';
const KEY_STAMP_TEMPLATES = 'lpsp_stamp_templates_v1';

export function loadStampConfig(): import('../types/editor').StampConfig | null {
  try {
    const raw = localStorage.getItem(KEY_STAMP_CONFIG);
    if (!raw) return null;
    return JSON.parse(raw) as import('../types/editor').StampConfig;
  } catch {
    return null;
  }
}

export function saveStampConfig(config: import('../types/editor').StampConfig): void {
  try {
    localStorage.setItem(KEY_STAMP_CONFIG, JSON.stringify(config));
  } catch {
    // ignore quota errors
  }
}

export function loadStampTemplates(): import('../types/editor').StampTemplate[] {
  try {
    const raw = localStorage.getItem(KEY_STAMP_TEMPLATES);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as import('../types/editor').StampTemplate[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveStampTemplates(templates: import('../types/editor').StampTemplate[]): void {
  try {
    localStorage.setItem(KEY_STAMP_TEMPLATES, JSON.stringify(templates));
  } catch {
    // ignore quota errors
  }
}
