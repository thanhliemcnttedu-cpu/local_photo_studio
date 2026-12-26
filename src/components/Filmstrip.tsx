import React from 'react';
import { Check, Copy, Layers, Star } from 'lucide-react';
import { hasEdits } from '../core/defaults';
import { PhotoItem } from '../types/editor';

interface FilmstripProps {
  photos: PhotoItem[];
  activeId: string | null;
  selectedIds: string[];
  lang: 'vi' | 'en';
  onSelectPhoto: (photoId: string, e: React.MouseEvent) => void;
  onToggleFavorite: (photoId: string) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onOpenSync: () => void;
  onApplyPresetToSelected: () => void;
}

export const Filmstrip: React.FC<FilmstripProps> = ({
  photos,
  activeId,
  selectedIds,
  lang,
  onSelectPhoto,
  onToggleFavorite,
  onSelectAll,
  onClearSelection,
  onOpenSync,
  onApplyPresetToSelected,
}) => {
  const selectedSet = new Set(selectedIds);

  return (
    <div className="h-[112px] shrink-0 flex flex-col bg-[#17191c] border-t border-[#2b2f36] select-none">
      {/* Compact toolbar */}
      <div className="h-7 shrink-0 flex items-center justify-between px-3 border-b border-[#24282e] text-[11px] text-[#9aa2af]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="tabular-nums whitespace-nowrap">
            {photos.length} {lang === 'vi' ? 'ảnh' : 'photos'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums whitespace-nowrap text-[#eceef1]">
            {lang === 'vi' ? `Đang chọn ${selectedIds.length}` : `${selectedIds.length} selected`}
          </span>
          <span aria-hidden="true" className="hidden md:inline">·</span>
          <span className="hidden md:inline text-[#6f7785] truncate">
            {lang === 'vi'
              ? 'Ctrl / Shift chọn nhiều · Ctrl+A chọn tất cả'
              : 'Ctrl / Shift multi-select · Ctrl+A select all'}
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onSelectAll}
            className="inline-flex items-center gap-1 hover:text-[#eceef1] transition-colors whitespace-nowrap shrink-0"
          >
            <Check className="w-3 h-3" />
            <span>{lang === 'vi' ? 'Chọn tất cả' : 'Select All'}</span>
          </button>
          {selectedIds.length > 1 && (
            <button
              type="button"
              onClick={onClearSelection}
              className="hover:text-[#eceef1] transition-colors whitespace-nowrap shrink-0"
            >
              {lang === 'vi' ? 'Chỉ ảnh chính' : 'Active only'}
            </button>
          )}
          <button
            type="button"
            onClick={onApplyPresetToSelected}
            className="inline-flex items-center gap-1 hover:text-[#eceef1] transition-colors whitespace-nowrap shrink-0"
          >
            <Layers className="w-3 h-3" />
            <span>{lang === 'vi' ? 'Preset hàng loạt' : 'Batch Preset'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenSync}
            disabled={selectedIds.length < 2}
            className={`inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
              selectedIds.length < 2
                ? 'text-[#525864] cursor-not-allowed'
                : 'text-[#e5a13d] hover:text-[#f5b951]'
            }`}
          >
            <Copy className="w-3 h-3" />
            <span>{lang === 'vi' ? 'Đồng bộ' : 'Sync'}</span>
          </button>
        </div>
      </div>

      {/* Horizontal thumbnail strip */}
      <div className="flex-1 flex items-center gap-2 px-3 py-2 overflow-x-auto overflow-y-hidden">
        {photos.length === 0 ? (
          <div className="text-[12px] text-[#6f7785] mx-auto">
            {lang === 'vi'
              ? 'Không có ảnh nào trong bộ lọc hiện tại.'
              : 'No photos match the current filter.'}
          </div>
        ) : (
          photos.map((photo, idx) => {
            const isActive = photo.id === activeId;
            const isSelected = selectedSet.has(photo.id);
            const edited = hasEdits(photo.params);

            return (
              <div
                key={photo.id}
                onClick={(e) => onSelectPhoto(photo.id, e)}
                className={`group relative h-[68px] w-[96px] shrink-0 rounded-sm overflow-hidden cursor-pointer border transition-colors ${
                  isActive
                    ? 'border-[#d9922a] ring-1 ring-[#d9922a]/50'
                    : isSelected
                      ? 'border-[#8f98a6] bg-[#2a2e35]'
                      : 'border-[#2b2f36] hover:border-[#4b525e]'
                }`}
                title={`${photo.name} (${photo.width}×${photo.height})`}
              >
                <img
                  src={photo.thumbnailUrl || photo.src}
                  alt={photo.name}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                  style={{ opacity: isSelected || isActive ? 1 : 0.72 }}
                />

                {/* Top gradient scrim for index/star */}
                <div className="absolute inset-x-0 top-0 h-5 bg-gradient-to-b from-black/75 to-transparent flex items-center justify-between px-1.5">
                  <span className="text-[10px] font-mono tabular-nums text-white/85">
                    {idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavorite(photo.id);
                    }}
                    className={`transition-colors ${
                      photo.favorite
                        ? 'text-[#f0b44c]'
                        : 'text-white/40 opacity-0 group-hover:opacity-100 hover:text-white'
                    }`}
                    aria-label="Favorite"
                  >
                    <Star className="w-3 h-3" fill={photo.favorite ? 'currentColor' : 'none'} />
                  </button>
                </div>

                {/* Bottom filename & edited mark */}
                <div className="absolute inset-x-0 bottom-0 h-5 bg-gradient-to-t from-black/85 to-transparent flex items-center justify-between gap-1 px-1.5">
                  <span className="text-[10px] text-white/90 truncate">{photo.name}</span>
                  {edited && (
                    <span
                      className="text-[9px] font-mono text-[#f0b44c] shrink-0"
                      title={lang === 'vi' ? 'Đã chỉnh sửa' : 'Edited'}
                    >
                      ±
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
