import React, { useState } from 'react';
import { FolderOpen, Sparkles, X } from 'lucide-react';
import {
  DEFAULT_SYNC_GROUPS,
  PRESET_GROUP_LABELS,
} from '../core/defaults';
import {
  ExportDirectoryHandle,
  pickExportDirectory,
  supportsDirectoryPicker,
} from '../core/imageEncoders';
import {
  AppSettings,
  ExportFormat,
  ExportResizeMode,
  ExportSettings,
  PresetGroup,
  PresetItem,
  SyncGroups,
  WatermarkPosition,
} from '../types/editor';

const SYNC_GROUP_LABELS: Record<keyof SyncGroups, { vi: string; en: string }> = {
  whiteBalance: { vi: 'Cân bằng trắng (Temp, Tint)', en: 'White Balance (Temp, Tint)' },
  light: { vi: 'Ánh sáng (Exposure, Contrast, H/S/W/B)', en: 'Light (EV, Contrast, H/S/W/B)' },
  color: { vi: 'Màu sắc (Vibrance, Saturation)', en: 'Color (Vibrance, Saturation)' },
  hsl: { vi: 'Trộn màu (HSL 8 dải màu)', en: 'Color Mixer (8-band HSL)' },
  grading: { vi: 'Phân màu (Color Grading)', en: 'Color Grading (3-way + Global)' },
  curves: { vi: 'Đường cong sắc độ (Tone Curve)', en: 'Tone Curve (RGB/R/G/B)' },
  detail: { vi: 'Chi tiết & Hiệu ứng (Sharpen, Clarity, Vignette…)', en: 'Detail & Effects' },
  crop: { vi: 'Cắt, xoay & biến đổi', en: 'Crop & Transform' },
  masks: { vi: 'Mặt nạ vùng chọn (Masks)', en: 'Local Masks' },
};

const ModalShell: React.FC<{
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}> = ({ title, onClose, children, maxWidth = 'max-w-lg' }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-4">
    <div
      className={`w-full ${maxWidth} rounded-md bg-[#191c20] border border-[#30353e] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]`}
    >
      <div className="shrink-0 flex items-center justify-between px-4 py-3 border-b border-[#282c33]">
        <h3 className="text-[13px] font-semibold text-[#eceef1]">{title}</h3>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded text-[#8b93a1] hover:text-[#eceef1] hover:bg-[#24282e]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-4">{children}</div>
    </div>
  </div>
);

/* ---------------- PRESET CREATE/EDIT MODAL ---------------- */
export const PresetModal: React.FC<{
  initialPreset?: PresetItem | null;
  lang: 'vi' | 'en';
  onClose: () => void;
  onSave: (data: {
    id?: string;
    name: string;
    description: string;
    group: PresetGroup;
    author: string;
    includedGroups: SyncGroups;
  }) => void;
}> = ({ initialPreset, lang, onClose, onSave }) => {
  const [name, setName] = useState(initialPreset?.name || '');
  const [description, setDescription] = useState(initialPreset?.description || '');
  const [group, setGroup] = useState<PresetGroup>(initialPreset?.group || 'Custom');
  const [author, setAuthor] = useState(initialPreset?.author || 'Local Photo Studio Pro');
  const [groups, setGroups] = useState<SyncGroups>(
    initialPreset?.includedGroups ? { ...initialPreset.includedGroups } : { ...DEFAULT_SYNC_GROUPS }
  );

  return (
    <ModalShell
      title={
        initialPreset
          ? lang === 'vi'
            ? 'Chỉnh sửa Preset'
            : 'Edit Preset'
          : lang === 'vi'
            ? 'Tạo Preset mới'
            : 'Create Preset'
      }
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onSave({
            id: initialPreset?.id,
            name: name.trim(),
            description: description.trim(),
            group,
            author: author.trim() || 'Local User',
            includedGroups: groups,
          });
        }}
        className="space-y-3 text-[12px]"
      >
        <div className="space-y-1">
          <label className="text-[#a8b0bc]">{lang === 'vi' ? 'Tên Preset' : 'Preset Name'}</label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={lang === 'vi' ? 'VD: Chân dung nắng chiều' : 'e.g. Golden Portrait'}
            className="w-full px-2.5 py-1.5 rounded bg-[#121417] border border-[#2b2f36] text-[#eceef1] focus:outline-none focus:border-[#d9922a]"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[#a8b0bc]">{lang === 'vi' ? 'Nhóm Preset' : 'Group'}</label>
            <select
              value={group}
              onChange={(e) => setGroup(e.target.value as PresetGroup)}
              className="w-full px-2.5 py-1.5 rounded bg-[#121417] border border-[#2b2f36] text-[#eceef1] focus:outline-none focus:border-[#d9922a]"
            >
              {(Object.keys(PRESET_GROUP_LABELS) as PresetGroup[]).map((g) => (
                <option key={g} value={g}>
                  {PRESET_GROUP_LABELS[g][lang]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[#a8b0bc]">{lang === 'vi' ? 'Tác giả' : 'Author'}</label>
            <input
              type="text"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded bg-[#121417] border border-[#2b2f36] text-[#eceef1] focus:outline-none focus:border-[#d9922a]"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-[#a8b0bc]">{lang === 'vi' ? 'Mô tả' : 'Description'}</label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={lang === 'vi' ? 'Ghi chú ngắn về tông màu…' : 'Short color note…'}
            className="w-full px-2.5 py-1.5 rounded bg-[#121417] border border-[#2b2f36] text-[#eceef1] focus:outline-none focus:border-[#d9922a] resize-none"
          />
        </div>

        <div className="space-y-1.5 pt-1">
          <div className="text-[#a8b0bc] font-medium">
            {lang === 'vi' ? 'Nhóm thông số được lưu' : 'Included parameter groups'}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {(Object.keys(SYNC_GROUP_LABELS) as (keyof SyncGroups)[]).map((k) => (
              <label
                key={k}
                className="flex items-center gap-2 px-2 py-1.5 rounded bg-[#141619] border border-[#262a31] cursor-pointer hover:border-[#373d47]"
              >
                <input
                  type="checkbox"
                  checked={groups[k]}
                  onChange={(e) => setGroups((prev) => ({ ...prev, [k]: e.target.checked }))}
                  className="accent-[#d9922a]"
                />
                <span className="text-[11px] text-[#cfd5df] truncate">
                  {SYNC_GROUP_LABELS[k][lang]}
                </span>
              </label>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#252930]">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded bg-[#24282e] hover:bg-[#2f343d] text-[#cfd5df]"
          >
            {lang === 'vi' ? 'Hủy' : 'Cancel'}
          </button>
          <button
            type="submit"
            className="px-4 py-1.5 rounded bg-[#d9922a] hover:bg-[#e5a13d] text-[#111214] font-semibold"
          >
            {lang === 'vi' ? 'Lưu Preset' : 'Save Preset'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
};

/* ---------------- SYNC SETTINGS MODAL ---------------- */
export const SyncModal: React.FC<{
  sourceName: string;
  targetCount: number;
  lang: 'vi' | 'en';
  onClose: () => void;
  onConfirm: (groups: SyncGroups) => void;
}> = ({ sourceName, targetCount, lang, onClose, onConfirm }) => {
  const [groups, setGroups] = useState<SyncGroups>({ ...DEFAULT_SYNC_GROUPS });

  return (
    <ModalShell
      title={lang === 'vi' ? 'Đồng bộ thông số (Sync Settings)' : 'Sync Settings'}
      onClose={onClose}
      maxWidth="max-w-md"
    >
      <div className="space-y-3 text-[12px]">
        <p className="text-[#a8b0bc] leading-relaxed">
          {lang === 'vi'
            ? `Áp dụng công thức màu từ ảnh mẫu "${sourceName}" lên ${targetCount} ảnh đang chọn:`
            : `Apply selected settings from "${sourceName}" to ${targetCount} selected photos:`}
        </p>

        <div className="flex items-center justify-between text-[11px]">
          <button
            type="button"
            onClick={() =>
              setGroups({
                whiteBalance: true,
                light: true,
                color: true,
                hsl: true,
                grading: true,
                curves: true,
                detail: true,
                crop: true,
                masks: true,
              })
            }
            className="text-[#e5a13d] hover:underline"
          >
            {lang === 'vi' ? 'Chọn tất cả' : 'Check all'}
          </button>
          <button
            type="button"
            onClick={() =>
              setGroups({
                whiteBalance: false,
                light: false,
                color: false,
                hsl: false,
                grading: false,
                curves: false,
                detail: false,
                crop: false,
                masks: false,
              })
            }
            className="text-[#8b93a1] hover:text-[#eceef1]"
          >
            {lang === 'vi' ? 'Bỏ chọn' : 'Clear all'}
          </button>
        </div>

        <div className="space-y-1.5">
          {(Object.keys(SYNC_GROUP_LABELS) as (keyof SyncGroups)[]).map((k) => (
            <label
              key={k}
              className="flex items-center gap-2.5 px-2.5 py-2 rounded bg-[#141619] border border-[#262a31] cursor-pointer hover:border-[#3a404a]"
            >
              <input
                type="checkbox"
                checked={groups[k]}
                onChange={(e) => setGroups((prev) => ({ ...prev, [k]: e.target.checked }))}
                className="accent-[#d9922a]"
              />
              <span className="text-[#dfe3ea]">{SYNC_GROUP_LABELS[k][lang]}</span>
            </label>
          ))}
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#252930]">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded bg-[#24282e] hover:bg-[#2f343d] text-[#cfd5df]"
          >
            {lang === 'vi' ? 'Hủy' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => onConfirm(groups)}
            className="px-4 py-1.5 rounded bg-[#d9922a] hover:bg-[#e5a13d] text-[#111214] font-semibold"
          >
            {lang === 'vi' ? `Đồng bộ ${targetCount} ảnh` : `Sync ${targetCount} photos`}
          </button>
        </div>
      </div>
    </ModalShell>
  );
};

/* ---------------- EXPORT BATCH MODAL ---------------- */
export const ExportModal: React.FC<{
  selectedCount: number;
  allCount: number;
  favoriteCount: number;
  lang: 'vi' | 'en';
  onClose: () => void;
  onStartExport: (settings: ExportSettings, dirHandle?: ExportDirectoryHandle | null) => void;
}> = ({ selectedCount, allCount, favoriteCount, lang, onClose, onStartExport }) => {
  const [settings, setSettings] = useState<ExportSettings>({
    format: 'JPEG',
    jpegQuality: 96,
    resizeMode: 'original',
    resizeValue: 2048,
    dpi: 300,
    folderName: 'Anh_da_xuat',
    prefix: '',
    suffix: '_edited',
    namingPattern: '{name}_edited',
    avoidOverwrite: true,
    mode: selectedCount > 1 ? 'zip' : 'individual',
    scope: selectedCount > 0 ? 'selected' : 'all',
    autoCreateSubfolder: true,
    ultraSharp: true,
    ensureMin2K: false,
    destinationFolderLabel: '',
    watermark: {
      enabled: false,
      type: 'text',
      text: '© Local Photo Studio',
      color: '#ffffff',
      opacity: 65,
      sizePercent: 18,
      marginPercent: 4,
      position: 'bottomRight',
    },
  });
  const [dirHandle, setDirHandle] = useState<ExportDirectoryHandle | null>(null);
  const [pickerNotice, setPickerNotice] = useState<string | null>(null);
  const canPickFolder = supportsDirectoryPicker();

  const handlePickFolder = async () => {
    setPickerNotice(null);
    const res = await pickExportDirectory();
    if (res.status === 'ok' && res.handle) {
      setDirHandle(res.handle);
      setSettings((s) => ({
        ...s,
        mode: 'folder',
        destinationFolderLabel: res.handle!.name,
      }));
    } else if (res.status === 'unsupported') {
      setPickerNotice(
        lang === 'vi'
          ? 'Trình duyệt hiện tại không cho phép ghi trực tiếp ra ổ đĩa — ảnh sẽ tự động đóng gói ZIP theo đúng thư mục con.'
          : 'Direct folder writing is unavailable in this browser — export will pack a ZIP with the same subfolder layout.'
      );
    }
  };

  const targetCount =
    settings.scope === 'selected'
      ? selectedCount
      : settings.scope === 'favorites'
        ? favoriteCount
        : allCount;

  return (
    <ModalShell
      title={lang === 'vi' ? 'Xuất ảnh hàng loạt (Export)' : 'Batch Export'}
      onClose={onClose}
      maxWidth="max-w-lg"
    >
      <div className="space-y-3.5 text-[12px]">
        {/* Scope */}
        <div className="space-y-1">
          <label className="text-[#a8b0bc] font-medium">
            {lang === 'vi' ? 'Phạm vi xuất' : 'Export scope'}
          </label>
          <div className="grid grid-cols-3 gap-1.5">
            {([
              { id: 'selected', label: lang === 'vi' ? `Đang chọn (${selectedCount})` : `Selected (${selectedCount})` },
              { id: 'all', label: lang === 'vi' ? `Tất cả (${allCount})` : `All (${allCount})` },
              { id: 'favorites', label: lang === 'vi' ? `Yêu thích (${favoriteCount})` : `Favorites (${favoriteCount})` },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSettings((s) => ({ ...s, scope: opt.id }))}
                className={`py-1.5 px-2 text-[11px] rounded border transition-colors ${
                  settings.scope === opt.id
                    ? 'bg-[#d9922a]/18 border-[#d9922a] text-[#f0b44c]'
                    : 'bg-[#141619] border-[#262a31] text-[#b8bfca] hover:border-[#39404b]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Format & Quality */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[#a8b0bc]">{lang === 'vi' ? 'Định dạng' : 'Format'}</label>
            <select
              value={settings.format}
              onChange={(e) => setSettings((s) => ({ ...s, format: e.target.value as ExportFormat }))}
              className="w-full px-2.5 py-1.5 rounded bg-[#121417] border border-[#2b2f36] text-[#eceef1]"
            >
              <option value="JPEG">JPEG (.jpg)</option>
              <option value="PNG">PNG (.png)</option>
              <option value="WEBP">WebP (.webp)</option>
              <option value="TIFF">TIFF (.tif · 24-bit)</option>
              <option value="BMP">BMP (.bmp · 24-bit)</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-[#a8b0bc]">
              {lang === 'vi' ? 'Độ phân giải (DPI)' : 'Resolution (DPI)'}
            </label>
            <select
              value={settings.dpi}
              onChange={(e) => setSettings((s) => ({ ...s, dpi: Number(e.target.value) }))}
              className="w-full px-2.5 py-1.5 rounded bg-[#121417] border border-[#2b2f36] text-[#eceef1]"
            >
              <option value={72}>72 DPI (Web)</option>
              <option value={150}>150 DPI</option>
              <option value={300}>300 DPI (In ấn)</option>
            </select>
          </div>
        </div>

        {(settings.format === 'JPEG' || settings.format === 'WEBP') && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#a8b0bc]">
                {lang === 'vi' ? `Chất lượng ${settings.format}` : `${settings.format} Quality`}
              </span>
              <span className="font-mono tabular-nums text-[#eceef1]">
                {settings.jpegQuality}%
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={100}
              value={settings.jpegQuality}
              onChange={(e) => setSettings((s) => ({ ...s, jpegQuality: Number(e.target.value) }))}
              className="studio-slider"
            />
          </div>
        )}

        {/* Resize */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[#a8b0bc]">
              {lang === 'vi' ? 'Kích thước ảnh' : 'Resize'}
            </label>
            <select
              value={settings.resizeMode}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  resizeMode: e.target.value as ExportResizeMode,
                  resizeValue: e.target.value === 'percent' ? 75 : 2048,
                }))
              }
              className="w-full px-2.5 py-1.5 rounded bg-[#121417] border border-[#2b2f36] text-[#eceef1]"
            >
              <option value="original">{lang === 'vi' ? 'Giữ nguyên gốc' : 'Original size'}</option>
              <option value="maxWidth">{lang === 'vi' ? 'Giới hạn chiều rộng (px)' : 'Max width (px)'}</option>
              <option value="maxHeight">{lang === 'vi' ? 'Giới hạn chiều cao (px)' : 'Max height (px)'}</option>
              <option value="percent">{lang === 'vi' ? 'Theo tỷ lệ (%)' : 'Percentage (%)'}</option>
            </select>
          </div>

          {settings.resizeMode !== 'original' && (
            <div className="space-y-1">
              <label className="text-[#a8b0bc]">
                {settings.resizeMode === 'percent' ? '%' : 'px'}
              </label>
              <input
                type="number"
                min={settings.resizeMode === 'percent' ? 10 : 100}
                max={settings.resizeMode === 'percent' ? 200 : 12000}
                value={settings.resizeValue}
                onChange={(e) => setSettings((s) => ({ ...s, resizeValue: Number(e.target.value) }))}
                className="w-full px-2.5 py-1.5 rounded bg-[#121417] border border-[#2b2f36] text-[#eceef1] font-mono tabular-nums"
              />
            </div>
          )}
        </div>

        {/* Ultra-Sharp High Resolution Realistic Mode */}
        <div className="rounded border border-[#d9922a]/40 bg-[#d9922a]/8 p-2.5 space-y-1.5">
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(settings.ultraSharp)}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  ultraSharp: e.target.checked,
                  jpegQuality: e.target.checked ? Math.max(s.jpegQuality, 96) : s.jpegQuality,
                }))
              }
              className="mt-0.5 accent-[#d9922a]"
            />
            <div className="flex-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#f0b44c]">
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {lang === 'vi'
                    ? 'Độ phân giải cao siêu nét, siêu chân thực'
                    : 'Ultra-Sharp High-Resolution Export'}
                </span>
              </div>
              <p className="text-[10px] text-[#b8bfca] leading-snug mt-0.5">
                {lang === 'vi'
                  ? 'Giữ nguyên độ phân giải gốc, làm nét chi tiết vi tương phản tự nhiên (không viền giả, không nhiễu màu) và xuất chất lượng tối đa.'
                  : 'Keeps native resolution with luminance-only micro-detail sharpening (no halos or color noise) at maximum quality.'}
              </p>
            </div>
          </label>
          <label className="flex items-center gap-2 pl-5 text-[10px] text-[#cfd5df] cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(settings.ensureMin2K)}
              onChange={(e) => setSettings((s) => ({ ...s, ensureMin2K: e.target.checked }))}
              className="accent-[#d9922a]"
            />
            <span>
              {lang === 'vi'
                ? 'Tự động nâng tối thiểu 2K (2048 px) cho ảnh gốc nhỏ'
                : 'Upscale small photos to at least 2K (2048 px)'}
            </span>
          </label>
        </div>

        {/* Destination Folder Selection */}
        <div className="rounded border border-[#262a31] bg-[#141619] p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[#eceef1]">
              {lang === 'vi' ? 'Vị trí lưu ảnh xuất' : 'Destination folder'}
            </span>
            <button
              type="button"
              onClick={() => void handlePickFolder()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#24282e] hover:bg-[#313640] text-[#eceef1] text-[11px] transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[#f0b44c]" />
              <span>
                {dirHandle
                  ? lang === 'vi'
                    ? 'Đổi thư mục…'
                    : 'Change folder…'
                  : lang === 'vi'
                    ? 'Chọn thư mục xuất…'
                    : 'Choose folder…'}
              </span>
            </button>
          </div>

          {dirHandle && (
            <div className="flex items-center justify-between px-2 py-1 rounded bg-[#0f1012] border border-[#2b2f36] text-[10px]">
              <span className="font-mono text-[#e5a13d] truncate">
                {dirHandle.name}
                {settings.autoCreateSubfolder && settings.folderName.trim()
                  ? ` / ${settings.folderName.trim()}`
                  : ''}
              </span>
              <button
                type="button"
                onClick={() => {
                  setDirHandle(null);
                  setSettings((s) => ({
                    ...s,
                    mode: selectedCount > 1 ? 'zip' : 'individual',
                    destinationFolderLabel: '',
                  }));
                }}
                className="ml-2 text-[#8b93a1] hover:text-[#eceef1] shrink-0"
              >
                {lang === 'vi' ? 'Bỏ chọn' : 'Clear'}
              </button>
            </div>
          )}

          {!canPickFolder && !dirHandle && (
            <p className="text-[10px] text-[#7c8492] leading-snug">
              {lang === 'vi'
                ? 'Nếu trình duyệt không hỗ trợ chọn thư mục trực tiếp, ảnh sẽ tải về dưới dạng tệp ZIP có sẵn cấu trúc thư mục con.'
                : 'If direct folder selection is unavailable, files download in a ZIP preserving the subfolder structure.'}
            </p>
          )}
          {pickerNotice && (
            <p className="text-[10px] text-[#f0b44c] leading-snug">{pickerNotice}</p>
          )}

          <label className="flex items-center gap-2 text-[11px] text-[#cfd5df] cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(settings.autoCreateSubfolder)}
              onChange={(e) =>
                setSettings((s) => ({ ...s, autoCreateSubfolder: e.target.checked }))
              }
              className="accent-[#d9922a]"
            />
            <span>
              {lang === 'vi'
                ? 'Tự động tạo thư mục xuất riêng trong thư mục ảnh gốc'
                : 'Auto-create export subfolder inside original folder'}
            </span>
          </label>

          {/* Naming Pattern */}
          <div className="grid grid-cols-2 gap-2.5 pt-0.5">
            <div className="space-y-1">
              <label className="text-[#a8b0bc] text-[10px]">
                {lang === 'vi' ? 'Tên thư mục xuất riêng' : 'Export subfolder name'}
              </label>
              <input
                type="text"
                value={settings.folderName}
                onChange={(e) => setSettings((s) => ({ ...s, folderName: e.target.value }))}
                className="w-full px-2 py-1.5 rounded bg-[#121417] border border-[#2b2f36] text-[#eceef1] text-[11px]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[#a8b0bc] text-[10px]">
                {lang === 'vi' ? 'Mẫu đặt tên tệp' : 'Filename pattern'}
              </label>
              <input
                type="text"
                value={settings.namingPattern}
                onChange={(e) => setSettings((s) => ({ ...s, namingPattern: e.target.value }))}
                placeholder="{date}_{seq}_{name}"
                className="w-full px-2 py-1.5 rounded bg-[#121417] border border-[#2b2f36] text-[#eceef1] font-mono text-[11px]"
              />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[#8b93a1]">
          {(['{name}', '{seq}', '{date}', '{folder}'] as const).map((tok) => (
            <button
              key={tok}
              type="button"
              onClick={() =>
                setSettings((s) => ({ ...s, namingPattern: `${s.namingPattern}${tok}` }))
              }
              className="px-1.5 py-0.5 rounded bg-[#22252b] hover:bg-[#2c3038] font-mono text-[#cfd5df]"
            >
              +{tok}
            </button>
          ))}
          <span className="ml-auto font-mono text-[#e5a13d] truncate max-w-[180px]">
            {(settings.namingPattern || '{name}')
              .replaceAll('{name}', 'Anh_01')
              .replaceAll('{seq}', '001')
              .replaceAll('{date}', '20261226')
              .replaceAll('{folder}', 'Su_kien')}
            .{settings.format === 'JPEG' ? 'jpg' : settings.format.toLowerCase()}
          </span>
        </div>

        {/* Watermark */}
        <div className="rounded border border-[#262a31] bg-[#141619] p-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-[11px] font-medium text-[#eceef1] cursor-pointer">
              <input
                type="checkbox"
                checked={settings.watermark.enabled}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    watermark: { ...s.watermark, enabled: e.target.checked },
                  }))
                }
                className="accent-[#d9922a]"
              />
              <span>{lang === 'vi' ? 'Đóng dấu bản quyền (Watermark)' : 'Add Watermark'}</span>
            </label>
            {settings.watermark.enabled && (
              <div className="flex items-center gap-1 text-[10px]">
                <button
                  type="button"
                  onClick={() =>
                    setSettings((s) => ({ ...s, watermark: { ...s.watermark, type: 'text' } }))
                  }
                  className={`px-2 py-0.5 rounded-sm ${settings.watermark.type === 'text' ? 'bg-[#2a2e35] text-white' : 'text-[#8b93a1]'}`}
                >
                  {lang === 'vi' ? 'Chữ' : 'Text'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSettings((s) => ({ ...s, watermark: { ...s.watermark, type: 'logo' } }))
                  }
                  className={`px-2 py-0.5 rounded-sm ${settings.watermark.type === 'logo' ? 'bg-[#2a2e35] text-white' : 'text-[#8b93a1]'}`}
                >
                  Logo
                </button>
              </div>
            )}
          </div>

          {settings.watermark.enabled && (
            <div className="space-y-2 pt-1">
              {settings.watermark.type === 'text' ? (
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={settings.watermark.text}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        watermark: { ...s.watermark, text: e.target.value },
                      }))
                    }
                    className="col-span-2 px-2 py-1 rounded bg-[#121417] border border-[#2b2f36] text-[11px] text-[#eceef1]"
                    placeholder="© Tên trường / Studio"
                  />
                  <input
                    type="color"
                    value={settings.watermark.color}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        watermark: { ...s.watermark, color: e.target.value },
                      }))
                    }
                    className="w-full h-7 rounded bg-[#121417] border border-[#2b2f36] cursor-pointer"
                  />
                </div>
              ) : (
                <div className="flex items-center gap-2 text-[11px]">
                  <input
                    type="file"
                    accept="image/png,image/webp,image/jpeg"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        setSettings((s) => ({
                          ...s,
                          watermark: { ...s.watermark, logoDataUrl: String(reader.result || '') },
                        }));
                      };
                      reader.readAsDataURL(f);
                    }}
                    className="text-[10px] text-[#a8b0bc] file:mr-2 file:px-2 file:py-1 file:rounded file:border-0 file:bg-[#24282e] file:text-[#eceef1]"
                  />
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 text-[10px]">
                <select
                  value={settings.watermark.position}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      watermark: { ...s.watermark, position: e.target.value as WatermarkPosition },
                    }))
                  }
                  className="px-1.5 py-1 rounded bg-[#121417] border border-[#2b2f36] text-[#cfd5df]"
                >
                  <option value="bottomRight">{lang === 'vi' ? 'Góc dưới phải' : 'Bottom Right'}</option>
                  <option value="bottomLeft">{lang === 'vi' ? 'Góc dưới trái' : 'Bottom Left'}</option>
                  <option value="topRight">{lang === 'vi' ? 'Góc trên phải' : 'Top Right'}</option>
                  <option value="topLeft">{lang === 'vi' ? 'Góc trên trái' : 'Top Left'}</option>
                  <option value="center">{lang === 'vi' ? 'Giữa ảnh' : 'Center'}</option>
                </select>
                <div className="space-y-0.5">
                  <div className="flex justify-between text-[#8b93a1]">
                    <span>{lang === 'vi' ? 'Cỡ' : 'Size'}</span>
                    <span className="font-mono">{settings.watermark.sizePercent}%</span>
                  </div>
                  <input
                    type="range"
                    min={6}
                    max={35}
                    value={settings.watermark.sizePercent}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        watermark: { ...s.watermark, sizePercent: Number(e.target.value) },
                      }))
                    }
                    className="studio-slider"
                  />
                </div>
                <div className="space-y-0.5">
                  <div className="flex justify-between text-[#8b93a1]">
                    <span>{lang === 'vi' ? 'Mờ' : 'Alpha'}</span>
                    <span className="font-mono">{settings.watermark.opacity}%</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={settings.watermark.opacity}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        watermark: { ...s.watermark, opacity: Number(e.target.value) },
                      }))
                    }
                    className="studio-slider"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Mode */}
        <div className="flex items-center justify-between gap-3 pt-1">
          <label className="flex items-center gap-2 text-[11px] text-[#cfd5df] cursor-pointer">
            <input
              type="checkbox"
              checked={settings.avoidOverwrite}
              onChange={(e) => setSettings((s) => ({ ...s, avoidOverwrite: e.target.checked }))}
              className="accent-[#d9922a]"
            />
            <span>{lang === 'vi' ? 'Tránh ghi đè ảnh đã tồn tại' : 'Avoid overwriting duplicates'}</span>
          </label>
          <div className="flex items-center gap-1 p-0.5 rounded bg-[#121417] border border-[#262a31] text-[11px]">
            {dirHandle && (
              <button
                type="button"
                onClick={() => setSettings((s) => ({ ...s, mode: 'folder' }))}
                className={`px-2 py-1 rounded-sm ${settings.mode === 'folder' ? 'bg-[#2a2e35] text-[#f0b44c]' : 'text-[#8b93a1]'}`}
              >
                {lang === 'vi' ? 'Thư mục' : 'Folder'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setSettings((s) => ({ ...s, mode: 'zip' }))}
              className={`px-2 py-1 rounded-sm ${settings.mode === 'zip' ? 'bg-[#2a2e35] text-[#eceef1]' : 'text-[#8b93a1]'}`}
            >
              ZIP
            </button>
            <button
              type="button"
              onClick={() => setSettings((s) => ({ ...s, mode: 'individual' }))}
              className={`px-2 py-1 rounded-sm ${settings.mode === 'individual' ? 'bg-[#2a2e35] text-[#eceef1]' : 'text-[#8b93a1]'}`}
            >
              {lang === 'vi' ? 'Từng tệp' : 'Files'}
            </button>
          </div>
        </div>

        <p className="text-[11px] text-[#7c8492] leading-snug">
          {lang === 'vi'
            ? 'Xử lý hoàn toàn trên máy tính. Ảnh gốc luôn được giữ nguyên, không bị ghi đè.'
            : 'Processed locally on your device. Original files are never modified.'}
        </p>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#252930]">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded bg-[#24282e] hover:bg-[#2f343d] text-[#cfd5df]"
          >
            {lang === 'vi' ? 'Hủy' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={targetCount === 0}
            onClick={() => onStartExport(settings, dirHandle)}
            className="px-4 py-1.5 rounded bg-[#d9922a] hover:bg-[#e5a13d] text-[#111214] font-semibold disabled:opacity-40"
          >
            {lang === 'vi' ? `Bắt đầu xuất (${targetCount} ảnh)` : `Start Export (${targetCount})`}
          </button>
        </div>
      </div>
    </ModalShell>
  );
};

/* ---------------- SETTINGS & DESKTOP SPEC MODAL ---------------- */
export const SettingsModal: React.FC<{
  settings: AppSettings;
  onClose: () => void;
  onSave: (next: AppSettings) => void;
}> = ({ settings, onClose, onSave }) => {
  const [draft, setDraft] = useState<AppSettings>({ ...settings });
  const [tab, setTab] = useState<'general' | 'architecture'>('general');
  const lang = draft.language;

  return (
    <ModalShell
      title={lang === 'vi' ? 'Cài đặt hệ thống' : 'Preferences'}
      onClose={onClose}
      maxWidth="max-w-lg"
    >
      <div className="space-y-4 text-[12px]">
        <div className="flex items-center gap-1 p-0.5 rounded bg-[#121417] border border-[#262a31] w-fit">
          <button
            type="button"
            onClick={() => setTab('general')}
            className={`px-3 py-1 text-[11px] rounded-sm ${tab === 'general' ? 'bg-[#2a2e35] text-[#eceef1]' : 'text-[#8b93a1]'}`}
          >
            {lang === 'vi' ? 'Hiệu năng & Giao diện' : 'Performance & UI'}
          </button>
          <button
            type="button"
            onClick={() => setTab('architecture')}
            className={`px-3 py-1 text-[11px] rounded-sm ${tab === 'architecture' ? 'bg-[#2a2e35] text-[#eceef1]' : 'text-[#8b93a1]'}`}
          >
            {lang === 'vi' ? 'Kiến trúc Windows x64' : 'Windows x64 Spec'}
          </button>
        </div>

        {tab === 'general' ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[#a8b0bc]">
                  {lang === 'vi' ? 'Độ phân giải xem trước' : 'Preview resolution'}
                </label>
                <select
                  value={draft.previewMaxEdge}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      previewMaxEdge: Number(e.target.value) as 960 | 1280 | 1600 | 2048,
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded bg-[#121417] border border-[#2b2f36] text-[#eceef1]"
                >
                  <option value={960}>960 px (Rất nhanh)</option>
                  <option value={1280}>1280 px (Cân bằng)</option>
                  <option value={1600}>1600 px (Chi tiết)</option>
                  <option value={2048}>2048 px (Cao)</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[#a8b0bc]">
                  {lang === 'vi' ? 'Ngôn ngữ giao diện' : 'Language'}
                </label>
                <select
                  value={draft.language}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, language: e.target.value as 'vi' | 'en' }))
                  }
                  className="w-full px-2.5 py-1.5 rounded bg-[#121417] border border-[#2b2f36] text-[#eceef1]"
                >
                  <option value="vi">Tiếng Việt</option>
                  <option value="en">English</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#a8b0bc]">
                  {lang === 'vi' ? 'Số tác vụ xuất song song' : 'Export batch concurrency'}
                </span>
                <span className="font-mono tabular-nums text-[#eceef1]">{draft.concurrency}</span>
              </div>
              <input
                type="range"
                min={1}
                max={4}
                value={draft.concurrency}
                onChange={(e) => setDraft((d) => ({ ...d, concurrency: Number(e.target.value) }))}
                className="studio-slider"
              />
            </div>

            <label className="flex items-center gap-2 text-[#cfd5df] cursor-pointer">
              <input
                type="checkbox"
                checked={draft.autoSaveSession}
                onChange={(e) => setDraft((d) => ({ ...d, autoSaveSession: e.target.checked }))}
                className="accent-[#d9922a]"
              />
              <span>
                {lang === 'vi'
                  ? 'Tự động lưu thông số chỉnh sửa vào bộ nhớ máy'
                  : 'Auto-save session edits locally'}
              </span>
            </label>
          </div>
        ) : (
          <div className="space-y-2.5 text-[11px] text-[#b8bfca] leading-relaxed">
            <p>
              {lang === 'vi'
                ? 'Bản chạy trực tiếp này xử lý 100% ảnh bằng thuật toán pixel phía máy khách (HTML5 Canvas / TypedArray), không tải ảnh lên máy chủ.'
                : 'This studio executes 100% client-side pixel processing locally with zero server uploads.'}
            </p>
            <div className="rounded bg-[#121417] border border-[#262a31] p-3 font-mono text-[10.5px] text-[#cfd5df] whitespace-pre leading-5 overflow-x-auto">
{`LOCAL_PHOTO_STUDIO_PRO/
├── App/          MainWindow · ImageLibrary · Preview
├── Core/         ColorEngine · ToneCurve · HSL · Batch
├── Presets/      PresetManager · JSON Serializer
├── Export/       ExportEngine (JPG/PNG/TIFF/BMP) · Queue
├── Storage/      SQLite · Settings · Session History
└── Installer/    Inno Setup -> Setup_x64.exe (.NET 8/10 WPF)`}
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#252930]">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded bg-[#24282e] hover:bg-[#2f343d] text-[#cfd5df]"
          >
            {lang === 'vi' ? 'Đóng' : 'Close'}
          </button>
          <button
            type="button"
            onClick={() => onSave(draft)}
            className="px-4 py-1.5 rounded bg-[#d9922a] hover:bg-[#e5a13d] text-[#111214] font-semibold"
          >
            {lang === 'vi' ? 'Lưu cài đặt' : 'Save'}
          </button>
        </div>
      </div>
    </ModalShell>
  );
};

/* ---------------- APPLY PRESET TO SELECTED MODAL ---------------- */
export const BatchPresetModal: React.FC<{
  presets: PresetItem[];
  selectedCount: number;
  lang: 'vi' | 'en';
  onClose: () => void;
  onApply: (preset: PresetItem, amount: number) => void;
}> = ({ presets, selectedCount, lang, onClose, onApply }) => {
  const [selectedId, setSelectedId] = useState(presets[0]?.id || '');
  const [amount, setAmount] = useState(100);
  const chosen = presets.find((p) => p.id === selectedId) || presets[0];

  return (
    <ModalShell
      title={lang === 'vi' ? 'Áp dụng Preset hàng loạt' : 'Batch Apply Preset'}
      onClose={onClose}
      maxWidth="max-w-md"
    >
      <div className="space-y-3 text-[12px]">
        <div className="space-y-1">
          <label className="text-[#a8b0bc]">
            {lang === 'vi'
              ? `Chọn công thức màu áp dụng cho ${selectedCount} ảnh:`
              : `Choose a preset for ${selectedCount} selected photos:`}
          </label>
          <select
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="w-full px-2.5 py-2 rounded bg-[#121417] border border-[#2b2f36] text-[#eceef1]"
          >
            {presets.map((pr) => (
              <option key={pr.id} value={pr.id}>
                [{PRESET_GROUP_LABELS[pr.group][lang]}] {pr.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#a8b0bc]">
              {lang === 'vi' ? 'Cường độ áp dụng (Preset Amount)' : 'Preset Amount'}
            </span>
            <span className="font-mono tabular-nums text-[#e5a13d]">{amount}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={amount}
            onChange={(e) => setAmount(Number(e.target.value))}
            className="studio-slider"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#252930]">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded bg-[#24282e] hover:bg-[#2f343d] text-[#cfd5df]"
          >
            {lang === 'vi' ? 'Hủy' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={!chosen}
            onClick={() => chosen && onApply(chosen, amount)}
            className="px-4 py-1.5 rounded bg-[#d9922a] hover:bg-[#e5a13d] text-[#111214] font-semibold"
          >
            {lang === 'vi' ? `Áp dụng cho ${selectedCount} ảnh` : `Apply to ${selectedCount}`}
          </button>
        </div>
      </div>
    </ModalShell>
  );
};
