import React, { useMemo, useState } from 'react';
import {
  Clock,
  Copy,
  Download,
  Folder,
  FolderPlus,
  Grid,
  History,
  ImagePlus,
  Images,
  Layers,
  List,
  Pause,
  Play,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  XCircle,
  Edit3,
} from 'lucide-react';
import { PRESET_GROUP_LABELS, formatBytes, hasEdits } from '../core/defaults';
import { BuiltinReferenceLook } from '../presets/builtinReferenceLooks';
import { PresetPreviewThumb } from './PresetPreviewThumb';
import {
  CollectionItem,
  ExportJob,
  ImageFormat,
  LibraryLayout,
  PhotoItem,
  PresetGroup,
  PresetItem,
  SidebarTab,
  SortKey,
} from '../types/editor';

interface LeftSidebarProps {
  tab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  lang: 'vi' | 'en';

  // Library
  photos: PhotoItem[];
  filteredPhotos: PhotoItem[];
  activePhoto: PhotoItem | null;
  selectedIds: string[];
  searchQuery: string;
  onSearchChange: (q: string) => void;
  sortKey: SortKey;
  onSortChange: (k: SortKey) => void;
  formatFilter: ImageFormat | 'ALL';
  onFormatFilterChange: (f: ImageFormat | 'ALL') => void;
  favoritesOnly: boolean;
  onToggleFavoritesOnly: () => void;
  minRating: number;
  onMinRatingChange: (r: number) => void;
  layout: LibraryLayout;
  onLayoutChange: (l: LibraryLayout) => void;
  activeFolder: string | null;
  onSelectFolder: (folder: string | null) => void;
  activeCollectionId: string | null;
  onSelectCollection: (id: string | null) => void;
  onSelectPhoto: (photoId: string, e: React.MouseEvent) => void;
  onToggleFavorite: (photoId: string) => void;
  onRemovePhoto: (photoId: string) => void;
  onRemoveFolder: (folder: string) => void;
  onClearWorkspace: () => void;
  onImportFiles: () => void;
  onImportFolder: () => void;

  // Ảnh mẫu màu gốc tích hợp sẵn (từ thư mục Preset mau tich hop)
  referenceLooks: BuiltinReferenceLook[];
  activeRefLookId: string | null;
  onApplyReferenceLook: (look: BuiltinReferenceLook, applyToSelected: boolean, strength: number) => void;

  // Collections
  collections: CollectionItem[];
  onCreateCollection: (name: string) => void;
  onDeleteCollection: (id: string) => void;
  onAddSelectedToCollection: (id: string) => void;

  // Presets
  presets: PresetItem[];
  activePresetId: string | null;
  onApplyPreset: (preset: PresetItem, applyToSelected: boolean) => void;
  onCreatePreset: () => void;
  onEditPreset: (preset: PresetItem) => void;
  onDuplicatePreset: (preset: PresetItem) => void;
  onDeletePreset: (id: string) => void;
  onTogglePresetFav: (id: string) => void;
  onExportPresetsJson: () => void;
  onImportPresetsJson: () => void;
  onImportFolderPack: () => void;
  onExportPresetXmp: (preset: PresetItem) => void;

  // History
  onJumpHistory: (index: number) => void;
  onUndo: () => void;
  onRedo: () => void;

  // Queue
  jobs: ExportJob[];
  queuePaused: boolean;
  queueRunning: boolean;
  onPauseQueue: () => void;
  onResumeQueue: () => void;
  onCancelQueue: () => void;
  onClearDoneJobs: () => void;
}

const RAIL_ITEMS: { id: SidebarTab; vi: string; en: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'library', vi: 'Thư viện', en: 'Library', icon: Images },
  { id: 'folders', vi: 'Thư mục', en: 'Folders', icon: Folder },
  { id: 'collections', vi: 'Bộ sưu tập', en: 'Collections', icon: Layers },
  { id: 'presets', vi: 'Preset', en: 'Presets', icon: Sparkles },
  { id: 'history', vi: 'Lịch sử', en: 'History', icon: History },
  { id: 'queue', vi: 'Hàng đợi', en: 'Queue', icon: Clock },
];

export const LeftSidebar: React.FC<LeftSidebarProps> = (props) => {
  const { tab, onTabChange, lang } = props;
  const [newColName, setNewColName] = useState('');
  const [presetSearch, setPresetSearch] = useState('');
  const [presetGroupFilter, setPresetGroupFilter] = useState<PresetGroup | 'ALL' | 'FAV'>('ALL');
  const [refStrength, setRefStrength] = useState(85);
  const [showRefLooks, setShowRefLooks] = useState(true);

  const folderStats = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of props.photos) {
      map.set(p.folder, (map.get(p.folder) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [props.photos]);

  const filteredPresets = useMemo(() => {
    return props.presets.filter((pr) => {
      if (presetGroupFilter === 'FAV' && !pr.favorite) return false;
      if (presetGroupFilter !== 'ALL' && presetGroupFilter !== 'FAV' && pr.group !== presetGroupFilter) {
        return false;
      }
      if (presetSearch.trim()) {
        const q = presetSearch.toLowerCase();
        return (
          pr.name.toLowerCase().includes(q) ||
          pr.description.toLowerCase().includes(q) ||
          pr.group.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [props.presets, presetGroupFilter, presetSearch]);

  const queueCounts = useMemo(() => {
    let pending = 0;
    let processing = 0;
    let done = 0;
    let error = 0;
    let cancelled = 0;
    for (const j of props.jobs) {
      if (j.status === 'pending') pending++;
      else if (j.status === 'processing') processing++;
      else if (j.status === 'done') done++;
      else if (j.status === 'error') error++;
      else cancelled++;
    }
    const total = props.jobs.length;
    const finished = done + error + cancelled;
    const pct = total > 0 ? Math.round((finished / total) * 100) : 0;
    return { pending, processing, done, error, cancelled, total, finished, pct };
  }, [props.jobs]);

  const selectedSet = useMemo(() => new Set(props.selectedIds), [props.selectedIds]);

  return (
    <aside className="w-[268px] lg:w-[292px] shrink-0 flex bg-[#17191c] border-r border-[#2b2f36] overflow-hidden select-none">
      {/* Narrow icon rail */}
      <nav className="w-12 shrink-0 flex flex-col items-center py-2 gap-1 bg-[#131518] border-r border-[#24282e]">
        {RAIL_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          const hasPendingJobs = item.id === 'queue' && queueCounts.pending + queueCounts.processing > 0;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              title={lang === 'vi' ? item.vi : item.en}
              className={`relative w-9 h-9 rounded flex items-center justify-center transition-colors ${
                active
                  ? 'bg-[#282c33] text-[#f0b44c]'
                  : 'text-[#848c99] hover:text-[#eceef1] hover:bg-[#1d2025]'
              }`}
            >
              <Icon className="w-4 h-4" />
              {hasPendingJobs && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-[#d9922a] text-[#111214] text-[9px] font-bold flex items-center justify-center tabular-nums">
                  {queueCounts.pending + queueCounts.processing}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Active drawer content */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {/* LIBRARY */}
        {tab === 'library' && (
          <>
            <div className="shrink-0 p-2.5 border-b border-[#252930] space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-[12px] font-semibold text-[#eceef1]">
                  {lang === 'vi' ? 'Thư viện ảnh' : 'Photo Library'}
                </h2>
                <span className="text-[11px] font-mono tabular-nums text-[#7c8492]">
                  {props.filteredPhotos.length}/{props.photos.length}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={props.onImportFiles}
                  className="inline-flex items-center justify-center gap-1 py-1.5 text-[11px] font-medium rounded bg-[#22252b] hover:bg-[#2c3038] text-[#eceef1] transition-colors whitespace-nowrap"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-[#e5a13d]" />
                  <span>{lang === 'vi' ? 'Thêm ảnh' : 'Add Photos'}</span>
                </button>
                <button
                  type="button"
                  onClick={props.onImportFolder}
                  className="inline-flex items-center justify-center gap-1 py-1.5 text-[11px] font-medium rounded bg-[#2a241b] hover:bg-[#362d20] border border-[#4d3c23] text-[#f0b44c] transition-colors whitespace-nowrap"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span>{lang === 'vi' ? 'Nhập thư mục' : 'Import Folder'}</span>
                </button>
              </div>

              {(props.photos.length > 0 || props.activeFolder) && (
                <div className="flex items-center gap-1.5">
                  {props.activeFolder && (
                    <button
                      type="button"
                      onClick={() => props.onSelectFolder(null)}
                      className="flex-1 min-w-0 inline-flex items-center justify-between gap-1 px-2 py-1 text-[10px] rounded bg-[#22252b] text-[#f0b44c] border border-[#3a3f4a]"
                      title={props.activeFolder}
                    >
                      <span className="truncate">{props.activeFolder}</span>
                      <span className="text-[#9aa2af] shrink-0">×</span>
                    </button>
                  )}
                  {props.photos.length > 0 && (
                    <button
                      type="button"
                      onClick={props.onClearWorkspace}
                      className="ml-auto inline-flex items-center justify-center gap-1 px-2 py-1 text-[10px] font-medium rounded bg-[#2a1d1f] hover:bg-[#3a2528] border border-[#523035] text-[#f08b8b] transition-colors whitespace-nowrap shrink-0"
                      title={lang === 'vi' ? 'Xóa toàn bộ ảnh đang xử lý để chạy lượt mới (giữ nguyên Preset & Mẫu màu)' : 'Clear workspace for a new batch'}
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{lang === 'vi' ? 'Làm sạch dữ liệu' : 'Clear Data'}</span>
                    </button>
                  )}
                </div>
              )}

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#6f7785] absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={props.searchQuery}
                  onChange={(e) => props.onSearchChange(e.target.value)}
                  placeholder={lang === 'vi' ? 'Tìm tên ảnh…' : 'Search photos…'}
                  className="w-full pl-7 pr-2 py-1 text-[11px] rounded bg-[#121417] border border-[#2b2f36] text-[#eceef1] placeholder:text-[#666e7b] focus:outline-none focus:border-[#d9922a]"
                />
              </div>

              <div className="flex items-center justify-between gap-1 text-[11px]">
                <select
                  value={props.formatFilter}
                  onChange={(e) => props.onFormatFilterChange(e.target.value as ImageFormat | 'ALL')}
                  className="bg-[#121417] border border-[#2b2f36] rounded px-1.5 py-1 text-[11px] text-[#cfd5df] focus:outline-none"
                >
                  <option value="ALL">{lang === 'vi' ? 'Mọi định dạng' : 'All formats'}</option>
                  <option value="JPG">JPG</option>
                  <option value="PNG">PNG</option>
                  <option value="BMP">BMP</option>
                  <option value="TIFF">TIFF</option>
                  <option value="CR3">CR3 (Preview)</option>
                </select>
                <select
                  value={props.sortKey}
                  onChange={(e) => props.onSortChange(e.target.value as SortKey)}
                  className="bg-[#121417] border border-[#2b2f36] rounded px-1.5 py-1 text-[11px] text-[#cfd5df] focus:outline-none"
                >
                  <option value="name">{lang === 'vi' ? 'Tên' : 'Name'}</option>
                  <option value="size">{lang === 'vi' ? 'Dung lượng' : 'Size'}</option>
                  <option value="date">{lang === 'vi' ? 'Ngày' : 'Date'}</option>
                </select>
                <select
                  value={props.minRating}
                  onChange={(e) => props.onMinRatingChange(Number(e.target.value))}
                  className="bg-[#121417] border border-[#2b2f36] rounded px-1 py-1 text-[11px] text-[#f0b44c] focus:outline-none"
                  title={lang === 'vi' ? 'Lọc theo sao (phím 0–5)' : 'Min star rating (0–5)'}
                >
                  <option value={0}>★ {lang === 'vi' ? 'Tất cả' : 'All'}</option>
                  <option value={1}>1★+</option>
                  <option value={2}>2★+</option>
                  <option value={3}>3★+</option>
                  <option value={4}>4★+</option>
                  <option value={5}>5★</option>
                </select>
                <button
                  type="button"
                  onClick={props.onToggleFavoritesOnly}
                  title={lang === 'vi' ? 'Chỉ ảnh yêu thích' : 'Favorites only'}
                  className={`p-1 rounded transition-colors ${
                    props.favoritesOnly
                      ? 'bg-[#d9922a]/20 text-[#f0b44c]'
                      : 'text-[#848c99] hover:text-[#eceef1]'
                  }`}
                >
                  <Star className="w-3.5 h-3.5" fill={props.favoritesOnly ? 'currentColor' : 'none'} />
                </button>
                <button
                  type="button"
                  onClick={() => props.onLayoutChange(props.layout === 'grid' ? 'list' : 'grid')}
                  title={lang === 'vi' ? 'Đổi dạng lưới/danh sách' : 'Toggle Grid/List'}
                  className="p-1 rounded text-[#848c99] hover:text-[#eceef1]"
                >
                  {props.layout === 'grid' ? <List className="w-3.5 h-3.5" /> : <Grid className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2">
              {props.filteredPhotos.length === 0 ? (
                <div className="text-center py-8 px-3 text-[12px] text-[#78808e]">
                  {lang === 'vi'
                    ? 'Không tìm thấy ảnh phù hợp.'
                    : 'No matching photos found.'}
                </div>
              ) : props.layout === 'grid' ? (
                <div className="grid grid-cols-2 gap-1.5">
                  {props.filteredPhotos.map((p) => {
                    const active = props.activePhoto?.id === p.id;
                    const selected = selectedSet.has(p.id);
                    return (
                      <div
                        key={p.id}
                        onClick={(e) => props.onSelectPhoto(p.id, e)}
                        className={`group relative rounded-sm overflow-hidden border cursor-pointer transition-colors ${
                          active
                            ? 'border-[#d9922a]'
                            : selected
                              ? 'border-[#8f98a6]'
                              : 'border-[#252930] hover:border-[#4b525e]'
                        }`}
                      >
                        <img
                          src={p.thumbnailUrl || p.src}
                          alt={p.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-[78px] object-cover"
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            props.onRemovePhoto(p.id);
                          }}
                          title={lang === 'vi' ? 'Gỡ khỏi thư viện (giữ tệp gốc)' : 'Remove from library'}
                          className="absolute top-1 left-1 p-0.5 rounded bg-black/70 text-white/75 opacity-0 group-hover:opacity-100 hover:text-red-400 transition-opacity"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            props.onToggleFavorite(p.id);
                          }}
                          className={`absolute top-1 right-1 p-0.5 rounded bg-black/60 ${
                            p.favorite
                              ? 'text-[#f0b44c]'
                              : 'text-white/60 opacity-0 group-hover:opacity-100'
                          }`}
                        >
                          <Star className="w-3 h-3" fill={p.favorite ? 'currentColor' : 'none'} />
                        </button>
                        <div className="absolute inset-x-0 bottom-0 px-1.5 py-0.5 bg-gradient-to-t from-black/85 to-transparent flex items-center justify-between gap-1">
                          <span className="text-[10px] text-white/90 truncate">{p.name}</span>
                          {hasEdits(p.params) && (
                            <span className="text-[9px] font-mono text-[#f0b44c]">±</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="divide-y divide-[#23272e]">
                  {props.filteredPhotos.map((p) => {
                    const active = props.activePhoto?.id === p.id;
                    const selected = selectedSet.has(p.id);
                    return (
                      <div
                        key={p.id}
                        onClick={(e) => props.onSelectPhoto(p.id, e)}
                        className={`group flex items-center gap-2 p-1.5 rounded-sm cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#d9922a]/18 text-[#eceef1]'
                            : selected
                              ? 'bg-[#262a31]'
                              : 'hover:bg-[#1f2228]'
                        }`}
                      >
                        <img
                          src={p.thumbnailUrl || p.src}
                          alt={p.name}
                          referrerPolicy="no-referrer"
                          className="w-10 h-8 rounded-sm object-cover shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] font-medium text-[#e4e7ec] truncate">
                            {p.name}
                          </div>
                          <div className="text-[10px] font-mono tabular-nums text-[#7c8492]">
                            {p.format} · {formatBytes(p.sizeBytes)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            props.onToggleFavorite(p.id);
                          }}
                          className={p.favorite ? 'text-[#f0b44c]' : 'text-[#5c6370] hover:text-white'}
                        >
                          <Star className="w-3 h-3" fill={p.favorite ? 'currentColor' : 'none'} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        {/* FOLDERS */}
        {tab === 'folders' && (
          <div className="flex-1 flex flex-col overflow-hidden">
            <div className="p-2.5 border-b border-[#252930] space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-[12px] font-semibold text-[#eceef1]">
                  {lang === 'vi' ? 'Quản lý thư mục ảnh' : 'Folders'}
                </h2>
                <span className="font-mono tabular-nums text-[11px] text-[#7c8492]">
                  {folderStats.length}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={props.onImportFolder}
                  className="inline-flex items-center justify-center gap-1 py-1.5 text-[11px] font-medium rounded bg-[#2a241b] hover:bg-[#362d20] border border-[#4d3c23] text-[#f0b44c] transition-colors whitespace-nowrap"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span>{lang === 'vi' ? 'Nhập thư mục' : 'Import'}</span>
                </button>
                <button
                  type="button"
                  disabled={props.photos.length === 0}
                  onClick={props.onClearWorkspace}
                  className={`inline-flex items-center justify-center gap-1 py-1.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                    props.photos.length > 0
                      ? 'bg-[#2a1d1f] hover:bg-[#3a2528] border-[#523035] text-[#f08b8b]'
                      : 'bg-[#1c1e22] border-[#252930] text-[#555c69] cursor-not-allowed'
                  }`}
                >
                  <Trash2 className="w-3 h-3" />
                  <span>{lang === 'vi' ? 'Làm sạch' : 'Clear All'}</span>
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  props.onSelectFolder(null);
                  props.onSelectCollection(null);
                  onTabChange('library');
                }}
                className={`w-full flex items-center justify-between px-2.5 py-2 rounded text-[12px] transition-colors ${
                  props.activeFolder === null && props.activeCollectionId === null
                    ? 'bg-[#282c33] text-[#eceef1]'
                    : 'text-[#a8b0bc] hover:bg-[#1f2228]'
                }`}
              >
                <span className="truncate">{lang === 'vi' ? 'Tất cả ảnh' : 'All Photos'}</span>
                <span className="font-mono tabular-nums text-[11px] text-[#7c8492]">
                  {props.photos.length}
                </span>
              </button>
              {folderStats.map(([folder, count]) => (
                <div
                  key={folder}
                  className={`group flex items-center gap-1 px-1.5 py-1 rounded transition-colors ${
                    props.activeFolder === folder
                      ? 'bg-[#282c33] text-[#f0b44c]'
                      : 'text-[#b4bcc8] hover:bg-[#1f2228]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      props.onSelectFolder(folder);
                      props.onSelectCollection(null);
                      onTabChange('library');
                    }}
                    className="flex-1 min-w-0 flex items-center justify-between gap-2 px-1 py-1 text-[12px] text-left"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Folder className="w-3.5 h-3.5 shrink-0 text-[#848c99]" />
                      <span className="truncate">{folder}</span>
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-[#7c8492] shrink-0">
                      {count}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => props.onRemoveFolder(folder)}
                    title={lang === 'vi' ? 'Xóa thư mục này khỏi danh sách xử lý' : 'Remove folder'}
                    className="p-1 rounded text-[#6f7785] hover:text-red-400 hover:bg-[#2a1d1f] shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              {folderStats.length === 0 && (
                <div className="text-center py-6 px-3 text-[11px] text-[#78808e]">
                  {lang === 'vi'
                    ? 'Chưa có thư mục nào. Nhấn "Nhập thư mục" để thêm ảnh cần xử lý.'
                    : 'No folders imported yet.'}
                </div>
              )}
            </div>
          </div>
        )}

        {/* COLLECTIONS */}
        {tab === 'collections' && (
          <div className="flex-1 flex flex-col overflow-hidden">
            <div className="p-2.5 border-b border-[#252930] space-y-2">
              <h2 className="text-[12px] font-semibold text-[#eceef1]">
                {lang === 'vi' ? 'Bộ sưu tập' : 'Collections'}
              </h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newColName.trim()) return;
                  props.onCreateCollection(newColName.trim());
                  setNewColName('');
                }}
                className="flex gap-1.5"
              >
                <input
                  type="text"
                  value={newColName}
                  onChange={(e) => setNewColName(e.target.value)}
                  placeholder={lang === 'vi' ? 'Tên bộ sưu tập…' : 'Collection name…'}
                  className="flex-1 min-w-0 px-2 py-1 text-[11px] rounded bg-[#121417] border border-[#2b2f36] text-[#eceef1] focus:outline-none focus:border-[#d9922a]"
                />
                <button
                  type="submit"
                  className="px-2 py-1 rounded bg-[#d9922a] hover:bg-[#e5a13d] text-[#111214]"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {props.collections.map((col) => (
                <div
                  key={col.id}
                  className={`p-2 rounded border transition-colors ${
                    props.activeCollectionId === col.id
                      ? 'bg-[#252930] border-[#d9922a]/70'
                      : 'bg-[#1c1f24] border-[#252930] hover:border-[#343a44]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        props.onSelectCollection(col.id);
                        props.onSelectFolder(null);
                        onTabChange('library');
                      }}
                      className="text-left min-w-0 flex-1"
                    >
                      <div className="text-[12px] font-medium text-[#eceef1] truncate">
                        {col.name}
                      </div>
                      <div className="text-[10px] font-mono tabular-nums text-[#7c8492]">
                        {col.photoIds.length} {lang === 'vi' ? 'ảnh' : 'photos'}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => props.onDeleteCollection(col.id)}
                      className="p-1 text-[#6f7785] hover:text-red-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => props.onAddSelectedToCollection(col.id)}
                    className="mt-1.5 w-full py-1 text-[10px] rounded bg-[#262a31] hover:bg-[#313640] text-[#cfd5df]"
                  >
                    + {lang === 'vi' ? `Thêm ${props.selectedIds.length} ảnh đang chọn` : `Add ${props.selectedIds.length} selected`}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* PRESETS */}
        {tab === 'presets' && (
          <div className="flex-1 flex flex-col overflow-hidden">
            <div className="shrink-0 p-2.5 border-b border-[#252930] space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-[12px] font-semibold text-[#eceef1]">
                  {lang === 'vi' ? 'Công thức màu (Preset)' : 'Color Presets'}
                </h2>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={props.onImportPresetsJson}
                    title={lang === 'vi' ? 'Nhập Preset (.XMP / .JSON)' : 'Import .XMP / .JSON'}
                    className="p-1 rounded text-[#9aa2af] hover:text-[#eceef1] hover:bg-[#24282e]"
                  >
                    <Upload className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={props.onExportPresetsJson}
                    title={lang === 'vi' ? 'Xuất tất cả Preset JSON' : 'Export JSON'}
                    className="p-1 rounded text-[#9aa2af] hover:text-[#eceef1] hover:bg-[#24282e]"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={props.onCreatePreset}
                  className="w-full py-1.5 inline-flex items-center justify-center gap-1.5 text-[11px] font-semibold rounded bg-[#d9922a] hover:bg-[#e5a13d] text-[#111214] transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{lang === 'vi' ? 'Tạo Preset từ ảnh này' : 'Create Preset'}</span>
                </button>
                <button
                  type="button"
                  onClick={props.onImportFolderPack}
                  className="w-full py-1.5 inline-flex items-center justify-center gap-1.5 text-[11px] font-medium rounded bg-[#22252b] hover:bg-[#2d323a] border border-[#303640] text-[#eceef1] transition-colors"
                >
                  <FolderPlus className="w-3.5 h-3.5 text-[#e5a13d]" />
                  <span>{lang === 'vi' ? 'Nhập bộ Tone (.XMP / Thư mục)' : 'Import .XMP Folder Pack'}</span>
                </button>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#6f7785] absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={presetSearch}
                  onChange={(e) => setPresetSearch(e.target.value)}
                  placeholder={lang === 'vi' ? 'Tìm Preset…' : 'Search presets…'}
                  className="w-full pl-7 pr-2 py-1 text-[11px] rounded bg-[#121417] border border-[#2b2f36] text-[#eceef1] focus:outline-none focus:border-[#d9922a]"
                />
              </div>

              <select
                value={presetGroupFilter}
                onChange={(e) => setPresetGroupFilter(e.target.value as PresetGroup | 'ALL' | 'FAV')}
                className="w-full bg-[#121417] border border-[#2b2f36] rounded px-2 py-1 text-[11px] text-[#cfd5df] focus:outline-none"
              >
                <option value="ALL">{lang === 'vi' ? 'Tất cả nhóm' : 'All groups'}</option>
                <option value="FAV">{lang === 'vi' ? 'Yêu thích' : 'Favorites'}</option>
                {(Object.keys(PRESET_GROUP_LABELS) as PresetGroup[]).map((g) => (
                  <option key={g} value={g}>
                    {PRESET_GROUP_LABELS[g][lang]}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#23272e]">
              {/* Bộ ảnh mẫu màu gốc tích hợp sẵn (từ thư mục Preset mau tich hop) */}
              {props.referenceLooks.length > 0 && (
                <div className="p-2.5 space-y-2 bg-[#14171c]">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowRefLooks((v) => !v)}
                      className="text-[11px] font-semibold text-[#f0b44c] flex items-center gap-1.5 text-left"
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {lang === 'vi'
                          ? `Ảnh mẫu màu gốc (${props.referenceLooks.length})`
                          : `Built-in Reference Looks (${props.referenceLooks.length})`}
                      </span>
                    </button>
                    <span className="text-[10px] font-mono tabular-nums text-[#cfd5df]">
                      {refStrength}%
                    </span>
                  </div>

                  {showRefLooks && (
                    <>
                      <div className="space-y-1">
                        <input
                          type="range"
                          min={20}
                          max={100}
                          step={5}
                          value={refStrength}
                          onChange={(e) => setRefStrength(Number(e.target.value))}
                          className="studio-slider"
                          title={lang === 'vi' ? 'Cường độ chép màu từ ảnh mẫu' : 'Color transfer strength'}
                        />
                        <p className="text-[10px] text-[#7c8492] leading-snug">
                          {lang === 'vi'
                            ? 'Chép trực tiếp tông màu từ ảnh mẫu gốc đã chỉnh chuẩn sang ảnh của bạn.'
                            : 'Transfers exact color look from built-in reference photos.'}
                        </p>
                      </div>

                      <div className="space-y-1.5">
                        {props.referenceLooks.map((look) => {
                          const isRefActive = props.activeRefLookId === look.id;
                          return (
                            <div
                              key={look.id}
                              className={`p-1.5 rounded border transition-colors ${
                                isRefActive
                                  ? 'bg-[#2b2419] border-[#d9922a]'
                                  : 'bg-[#1a1d23] border-[#282c34] hover:border-[#414753]'
                              }`}
                            >
                              <div className="flex items-start gap-2">
                                <img
                                  src={look.imageUrl}
                                  alt={look.name}
                                  className="w-12 h-14 object-cover rounded-sm shrink-0 border border-[#2f343e]"
                                />
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="text-[11px] font-medium text-[#eceef1] leading-tight line-clamp-2">
                                    {look.name}
                                  </div>
                                  <div className="text-[10px] text-[#848c99] leading-snug line-clamp-1">
                                    {look.tag} · {look.fileName}
                                  </div>
                                  <div className="flex items-center gap-1 pt-0.5">
                                    <button
                                      type="button"
                                      disabled={!props.activePhoto}
                                      onClick={() => props.onApplyReferenceLook(look, false, refStrength)}
                                      className={`px-2 py-0.5 text-[10px] font-medium rounded transition-colors ${
                                        props.activePhoto
                                          ? 'bg-[#d9922a] hover:bg-[#e5a13d] text-[#111214]'
                                          : 'bg-[#252930] text-[#5c6370] cursor-not-allowed'
                                      }`}
                                    >
                                      {lang === 'vi' ? 'Áp màu' : 'Apply'}
                                    </button>
                                    {props.selectedIds.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() => props.onApplyReferenceLook(look, true, refStrength)}
                                        className="px-2 py-0.5 text-[10px] font-medium rounded bg-[#2a241b] hover:bg-[#362d20] border border-[#4d3c23] text-[#f0b44c]"
                                      >
                                        {lang === 'vi'
                                          ? `Cho ${props.selectedIds.length} ảnh`
                                          : `To ${props.selectedIds.length}`}
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              )}

              {filteredPresets.map((pr) => {
                const isActive = props.activePresetId === pr.id;
                return (
                  <div
                    key={pr.id}
                    className={`p-2.5 transition-colors ${
                      isActive ? 'bg-[#d9922a]/14' : 'hover:bg-[#1e2126]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => props.onApplyPreset(pr, false)}
                        className="flex items-start gap-2.5 text-left min-w-0 flex-1"
                      >
                        <PresetPreviewThumb
                          sourceImageUrl={props.activePhoto?.src || null}
                          preset={pr}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[12px] font-medium text-[#eceef1] truncate">
                            {pr.name}
                          </div>
                          <div className="text-[10px] text-[#848c99] mt-0.5 truncate">
                            {PRESET_GROUP_LABELS[pr.group][lang]} · {pr.author}
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => props.onTogglePresetFav(pr.id)}
                        className={pr.favorite ? 'text-[#f0b44c]' : 'text-[#5b626f] hover:text-white'}
                      >
                        <Star className="w-3.5 h-3.5" fill={pr.favorite ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                    {pr.description && (
                      <p className="text-[11px] text-[#7c8492] mt-1 line-clamp-2 leading-snug">
                        {pr.description}
                      </p>
                    )}
                    <div className="flex items-center justify-between gap-1 mt-2">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => props.onApplyPreset(pr, false)}
                          className="px-2 py-1 text-[10px] font-medium rounded bg-[#252930] hover:bg-[#313640] text-[#eceef1]"
                        >
                          {lang === 'vi' ? 'Áp dụng' : 'Apply'}
                        </button>
                        {props.selectedIds.length > 1 && (
                          <button
                            type="button"
                            onClick={() => props.onApplyPreset(pr, true)}
                            className="px-2 py-1 text-[10px] font-medium rounded bg-[#d9922a]/20 hover:bg-[#d9922a]/35 text-[#f0b44c]"
                          >
                            {lang === 'vi' ? `Cho ${props.selectedIds.length} ảnh` : `To ${props.selectedIds.length}`}
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-1 text-[#7c8492]">
                        <button
                          type="button"
                          onClick={() => props.onExportPresetXmp(pr)}
                          title={lang === 'vi' ? 'Xuất tệp .XMP (Lightroom)' : 'Export .XMP'}
                          className="px-1 py-0.5 text-[9px] font-mono rounded hover:bg-[#2a2e35] hover:text-[#e5a13d]"
                        >
                          XMP
                        </button>
                        <button
                          type="button"
                          onClick={() => props.onEditPreset(pr)}
                          title={lang === 'vi' ? 'Sửa Preset' : 'Edit'}
                          className="p-1 hover:text-[#eceef1]"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => props.onDuplicatePreset(pr)}
                          title={lang === 'vi' ? 'Nhân bản' : 'Duplicate'}
                          className="p-1 hover:text-[#eceef1]"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => props.onDeletePreset(pr.id)}
                          title={lang === 'vi' ? 'Xóa' : 'Delete'}
                          className="p-1 hover:text-red-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* HISTORY */}
        {tab === 'history' && (
          <div className="flex-1 flex flex-col overflow-hidden">
            <div className="p-2.5 border-b border-[#252930] space-y-2">
              <h2 className="text-[12px] font-semibold text-[#eceef1]">
                {lang === 'vi' ? 'Lịch sử chỉnh sửa' : 'Edit History'}
              </h2>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={props.onUndo}
                  disabled={!props.activePhoto || props.activePhoto.historyIndex <= 0}
                  className="py-1 text-[11px] rounded bg-[#22252b] hover:bg-[#2c3038] text-[#dfe3ea] disabled:opacity-40"
                >
                  Undo
                </button>
                <button
                  type="button"
                  onClick={props.onRedo}
                  disabled={
                    !props.activePhoto ||
                    props.activePhoto.historyIndex >= props.activePhoto.history.length - 1
                  }
                  className="py-1 text-[11px] rounded bg-[#22252b] hover:bg-[#2c3038] text-[#dfe3ea] disabled:opacity-40"
                >
                  Redo
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
              {props.activePhoto ? (
                props.activePhoto.history
                  .map((entry, idx) => ({ entry, idx }))
                  .reverse()
                  .map(({ entry, idx }) => {
                    const current = idx === props.activePhoto!.historyIndex;
                    const future = idx > props.activePhoto!.historyIndex;
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => props.onJumpHistory(idx)}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded text-left text-[11px] transition-colors ${
                          current
                            ? 'bg-[#d9922a]/20 text-[#f0b44c] font-medium'
                            : future
                              ? 'text-[#626a77] hover:bg-[#1f2228]'
                              : 'text-[#cfd5df] hover:bg-[#1f2228]'
                        }`}
                      >
                        <span className="truncate">{entry.label}</span>
                        <span className="font-mono text-[10px] opacity-65 shrink-0">
                          {new Date(entry.timestamp).toLocaleTimeString('vi-VN', {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </span>
                      </button>
                    );
                  })
              ) : (
                <div className="text-[12px] text-[#7c8492] text-center py-6">
                  {lang === 'vi' ? 'Chưa chọn ảnh' : 'No photo selected'}
                </div>
              )}
            </div>
          </div>
        )}

        {/* EXPORT & BATCH QUEUE */}
        {tab === 'queue' && (
          <div className="flex-1 flex flex-col overflow-hidden">
            <div className="p-2.5 border-b border-[#252930] space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-[12px] font-semibold text-[#eceef1]">
                  {lang === 'vi' ? 'Hàng đợi xuất ảnh' : 'Export Queue'}
                </h2>
                {queueCounts.finished > 0 && !props.queueRunning && (
                  <button
                    type="button"
                    onClick={props.onClearDoneJobs}
                    className="text-[11px] text-[#848c99] hover:text-[#eceef1]"
                  >
                    {lang === 'vi' ? 'Xóa đã xong' : 'Clear'}
                  </button>
                )}
              </div>

              {queueCounts.total > 0 && (
                <>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#cfd5df]">
                      <span>
                        {queueCounts.finished}/{queueCounts.total}
                      </span>
                      <span>{queueCounts.pct}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded bg-[#23272e] overflow-hidden">
                      <div
                        className="h-full bg-[#d9922a] transition-all duration-150"
                        style={{ width: `${queueCounts.pct}%` }}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-1 text-[10px] text-[#9aa2af] tabular-nums">
                    <div>
                      {lang === 'vi' ? 'Chờ' : 'Wait'}: <strong className="text-[#eceef1]">{queueCounts.pending}</strong>
                    </div>
                    <div>
                      {lang === 'vi' ? 'Xong' : 'Done'}: <strong className="text-emerald-400">{queueCounts.done}</strong>
                    </div>
                    <div>
                      {lang === 'vi' ? 'Lỗi' : 'Err'}: <strong className="text-red-400">{queueCounts.error}</strong>
                    </div>
                  </div>
                  {props.queueRunning && (
                    <div className="grid grid-cols-2 gap-1.5">
                      {props.queuePaused ? (
                        <button
                          type="button"
                          onClick={props.onResumeQueue}
                          className="py-1 inline-flex items-center justify-center gap-1 text-[11px] font-medium rounded bg-[#d9922a] text-[#111214]"
                        >
                          <Play className="w-3 h-3" />
                          <span>{lang === 'vi' ? 'Tiếp tục' : 'Resume'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={props.onPauseQueue}
                          className="py-1 inline-flex items-center justify-center gap-1 text-[11px] font-medium rounded bg-[#262a31] text-[#eceef1]"
                        >
                          <Pause className="w-3 h-3" />
                          <span>{lang === 'vi' ? 'Tạm dừng' : 'Pause'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={props.onCancelQueue}
                        className="py-1 inline-flex items-center justify-center gap-1 text-[11px] font-medium rounded bg-[#2a1f21] text-red-300 hover:bg-[#3a262a]"
                      >
                        <XCircle className="w-3 h-3" />
                        <span>{lang === 'vi' ? 'Hủy' : 'Cancel'}</span>
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#23272e]">
              {props.jobs.length === 0 ? (
                <div className="p-4 text-center text-[12px] text-[#7c8492]">
                  {lang === 'vi'
                    ? 'Chưa có công việc xuất ảnh nào.'
                    : 'No export jobs queued yet.'}
                </div>
              ) : (
                props.jobs.map((job) => (
                  <div key={job.id} className="px-2.5 py-2 text-[11px] space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#e4e7ec] truncate">{job.outputName}</span>
                      <span
                        className={`text-[10px] shrink-0 font-medium ${
                          job.status === 'done'
                            ? 'text-emerald-400'
                            : job.status === 'processing'
                              ? 'text-[#f0b44c]'
                              : job.status === 'error'
                                ? 'text-red-400'
                                : job.status === 'cancelled'
                                  ? 'text-[#7c8492]'
                                  : 'text-[#9aa2af]'
                        }`}
                      >
                        {job.status === 'done'
                          ? lang === 'vi'
                            ? 'Hoàn tất'
                            : 'Done'
                          : job.status === 'processing'
                            ? lang === 'vi'
                              ? 'Đang xử lý'
                              : 'Running'
                            : job.status === 'error'
                              ? lang === 'vi'
                                ? 'Lỗi'
                                : 'Error'
                              : job.status === 'cancelled'
                                ? lang === 'vi'
                                  ? 'Đã hủy'
                                  : 'Cancelled'
                                : lang === 'vi'
                                  ? 'Đang chờ'
                                  : 'Pending'}
                      </span>
                    </div>
                    <div className="text-[10px] text-[#7c8492] truncate">
                      {job.photoName} · {job.format}
                    </div>
                    {job.error && <div className="text-[10px] text-red-400">{job.error}</div>}
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
