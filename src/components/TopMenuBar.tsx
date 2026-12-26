import React, { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';

export interface MenuAction {
  label: string;
  shortcut?: string;
  disabled?: boolean;
  divider?: boolean;
  onClick?: () => void;
}

export interface MenuSection {
  id: string;
  label: string;
  items: MenuAction[];
}

interface TopMenuBarProps {
  menus: MenuSection[];
  lang: 'vi' | 'en';
  selectedCount: number;
  onExportClick: () => void;
}

export const TopMenuBar: React.FC<TopMenuBarProps> = ({
  menus,
  lang,
  selectedCount,
  onExportClick,
}) => {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  // Phát hiện bản desktop Windows để chừa khoảng trống cho nút thu nhỏ/phóng to/đóng gốc
  const isWinDesktop =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { desktopAPI?: { isDesktop?: boolean; platform?: string } }).desktopAPI
        ?.isDesktop &&
        (window as unknown as { desktopAPI?: { platform?: string } }).desktopAPI?.platform ===
          'win32'
    );

  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  return (
    <header
      ref={barRef}
      style={isWinDesktop ? ({ WebkitAppRegion: 'drag' } as React.CSSProperties) : undefined}
      className={`h-11 shrink-0 flex items-center justify-between gap-6 pl-4 bg-[#17191c] border-b border-[#2b2f36] select-none z-40 ${
        isWinDesktop ? 'pr-[148px]' : 'pr-4'
      }`}
    >
      {/* Zone 1: Single-line brand wordmark */}
      <div className="text-[13px] font-bold tracking-[0.04em] text-[#eceef1] whitespace-nowrap shrink-0">
        Local Photo Studio Pro
      </div>

      {/* Zone 2: Desktop top menus (File, Edit, Image, Preset, Batch, Settings) */}
      <nav
        style={isWinDesktop ? ({ WebkitAppRegion: 'no-drag' } as React.CSSProperties) : undefined}
        className="hidden sm:flex items-center gap-1 min-w-0"
      >
        {menus.map((menu) => {
          const isOpen = openMenu === menu.id;
          return (
            <div key={menu.id} className="relative">
              <button
                type="button"
                onClick={() => setOpenMenu(isOpen ? null : menu.id)}
                onMouseEnter={() => {
                  if (openMenu && openMenu !== menu.id) setOpenMenu(menu.id);
                }}
                className={`px-2.5 py-1.5 text-[12px] font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                  isOpen
                    ? 'bg-[#2a2e35] text-[#eceef1]'
                    : 'text-[#b4bcc8] hover:text-[#eceef1] hover:bg-[#22252b]'
                }`}
              >
                {menu.label}
              </button>

              {isOpen && (
                <div className="absolute left-0 top-full mt-1 min-w-[230px] py-1 rounded bg-[#1d2025] border border-[#323740] shadow-xl z-50">
                  {menu.items.map((item, idx) =>
                    item.divider ? (
                      <div key={idx} className="my-1 border-t border-[#2b2f36]" />
                    ) : (
                      <button
                        key={idx}
                        type="button"
                        disabled={item.disabled}
                        onClick={() => {
                          setOpenMenu(null);
                          item.onClick?.();
                        }}
                        className={`w-full flex items-center justify-between gap-4 px-3 py-1.5 text-[12px] text-left transition-colors ${
                          item.disabled
                            ? 'text-[#5b626f] cursor-not-allowed'
                            : 'text-[#dce0e6] hover:bg-[#d9922a] hover:text-[#111214]'
                        }`}
                      >
                        <span className="truncate">{item.label}</span>
                        {item.shortcut && (
                          <span className="text-[11px] font-mono opacity-65 shrink-0">
                            {item.shortcut}
                          </span>
                        )}
                      </button>
                    )
                  )}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* Zone 3: Single Primary Action */}
      <div
        style={isWinDesktop ? ({ WebkitAppRegion: 'no-drag' } as React.CSSProperties) : undefined}
        className="flex items-center shrink-0"
      >
        <button
          type="button"
          onClick={onExportClick}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold rounded bg-[#d9922a] hover:bg-[#e5a13d] text-[#111214] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>
            {lang === 'vi'
              ? selectedCount > 1
                ? `Xuất ảnh (${selectedCount})`
                : 'Xuất ảnh'
              : selectedCount > 1
                ? `Export (${selectedCount})`
                : 'Export'}
          </span>
        </button>
      </div>
    </header>
  );
};
