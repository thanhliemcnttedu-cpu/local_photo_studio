import React, { useEffect, useRef, useState } from 'react';
import {
  CheckSquare,
  FolderOpen,
  Layers,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { analyzeReferenceImageData, extractAnalysisImageData } from '../core/colorAnalyzer';
import { extractJpegFromCr3 } from '../core/cr3Extractor';
import { uid } from '../core/defaults';
import { parseXmpToPreset } from '../core/xmpParser';
import { PresetItem } from '../types/editor';

export interface TonePackGroup {
  key: string;
  presetName: string;
  folderName: string;
  cr3File?: File;
  xmpFile?: File;
  jpgFiles: File[];
  previewUrl?: string;
  sourceKind: 'xmp' | 'jpg-analysis' | 'none';
  preset?: PresetItem;
  summary: string[];
  checked: boolean;
}

interface FolderPackModalProps {
  files: File[];
  lang: 'vi' | 'en';
  selectedCount: number;
  hasActivePhoto: boolean;
  onClose: () => void;
  onSavePresets: (presets: PresetItem[], importImages: File[], applyFirstNow: boolean) => void;
}

function getBaseStem(filename: string): string {
  return filename.replace(/\.[^.]+$/, '').trim();
}

function normalizeVariantToParent(stem: string, knownParents: Set<string>): string {
  // Exact match always wins (keeps "TLPT5601 - Copy" distinct from "TLPT5601"!)
  if (knownParents.has(stem.toLowerCase())) return stem;

  // Strip common photographer export suffixes: HD, HDT, FB, _1, _1FB, _2, _edit, _final
  const candidate = stem.replace(/(?:_?\d+FB|_?\d+|HDT|HD|FB|_edit|_final)$/i, '').trim();
  if (candidate && knownParents.has(candidate.toLowerCase())) {
    return candidate;
  }
  return stem;
}

function loadImg(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('load failed'));
    img.src = url;
  });
}

export const FolderPackModal: React.FC<FolderPackModalProps> = ({
  files,
  lang,
  selectedCount,
  hasActivePhoto,
  onClose,
  onSavePresets,
}) => {
  const [groups, setGroups] = useState<TonePackGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState('');
  const [alsoImportPhotos, setAlsoImportPhotos] = useState(false);
  const createdUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      setLoading(true);
      const folderName =
        (files[0] as File & { webkitRelativePath?: string })?.webkitRelativePath?.split('/')[0] ||
        (lang === 'vi' ? 'Bộ Tone nhập vào' : 'Imported Tone Pack');

      // Identify canonical stems from .xmp and .cr3 files first
      const canonicalMap = new Map<string, string>(); // lower -> original case
      for (const f of files) {
        const lower = f.name.toLowerCase();
        if (lower.endsWith('.xmp') || lower.endsWith('.cr3')) {
          const stem = getBaseStem(f.name);
          if (!canonicalMap.has(stem.toLowerCase())) {
            canonicalMap.set(stem.toLowerCase(), stem);
          }
        }
      }
      const knownParents = new Set(canonicalMap.keys());

      // Bucket files by normalized group key
      const buckets = new Map<
        string,
        { displayKey: string; cr3?: File; xmp?: File; jpgs: File[] }
      >();

      for (const f of files) {
        const lower = f.name.toLowerCase();
        const isXmp = lower.endsWith('.xmp');
        const isCr3 = lower.endsWith('.cr3');
        const isImg = /\.(jpe?g|png|bmp|tiff?)$/i.test(lower);
        if (!isXmp && !isCr3 && !isImg) continue;

        const rawStem = getBaseStem(f.name);
        const mapped = normalizeVariantToParent(rawStem, knownParents);
        const lowerKey = mapped.toLowerCase();
        const displayKey = canonicalMap.get(lowerKey) || mapped;

        let bucket = buckets.get(lowerKey);
        if (!bucket) {
          bucket = { displayKey, jpgs: [] };
          buckets.set(lowerKey, bucket);
        }
        if (isXmp) bucket.xmp = f;
        else if (isCr3) bucket.cr3 = f;
        else if (isImg) bucket.jpgs.push(f);
      }

      // Build TonePackGroup list — prioritize groups with XMP or CR3 first
      const sortedBuckets = Array.from(buckets.values()).sort((a, b) => {
        const scoreA = (a.xmp ? 4 : 0) + (a.cr3 ? 2 : 0) + (a.jpgs.length > 0 ? 1 : 0);
        const scoreB = (b.xmp ? 4 : 0) + (b.cr3 ? 2 : 0) + (b.jpgs.length > 0 ? 1 : 0);
        if (scoreB !== scoreA) return scoreB - scoreA;
        return a.displayKey.localeCompare(b.displayKey, 'vi');
      });

      const built: TonePackGroup[] = [];
      for (let idx = 0; idx < sortedBuckets.length; idx++) {
        if (cancelled) break;
        const b = sortedBuckets[idx];
        setProgress(`${idx + 1}/${sortedBuckets.length} · ${b.displayKey}`);

        // Prefer matching edited JPG for preview thumbnail (exact stem match first)
        const bestJpg =
          b.jpgs.find((j) => getBaseStem(j.name).toLowerCase() === b.displayKey.toLowerCase()) ||
          b.jpgs[0];

        let previewUrl: string | undefined;
        if (bestJpg) {
          previewUrl = URL.createObjectURL(bestJpg);
          createdUrlsRef.current.push(previewUrl);
        } else if (b.cr3) {
          try {
            const embedded = await extractJpegFromCr3(b.cr3);
            if (embedded) {
              previewUrl = URL.createObjectURL(embedded);
              createdUrlsRef.current.push(previewUrl);
            }
          } catch {
            // ignore preview extraction failure
          }
        }

        let sourceKind: TonePackGroup['sourceKind'] = 'none';
        let preset: PresetItem | undefined;
        let summary: string[] = [];

        if (b.xmp) {
          try {
            const xml = await b.xmp.text();
            const parsed = parseXmpToPreset(xml, b.xmp.name, `${b.displayKey}`);
            preset = {
              ...parsed.preset,
              description: `${folderName} · ${b.xmp.name}${parsed.rawTemperatureKelvin ? ` (${parsed.rawTemperatureKelvin}K)` : ''}`,
              group: 'Custom',
            };
            sourceKind = 'xmp';
            summary = parsed.summary;
          } catch {
            sourceKind = 'none';
          }
        } else if (bestJpg && previewUrl) {
          // Fallback: extract color formula from the sample JPG offline
          try {
            const img = await loadImg(previewUrl);
            const sample = extractAnalysisImageData(img, 180);
            if (sample) {
              const analysis = analyzeReferenceImageData(sample, bestJpg.name);
              preset = {
                id: uid('ref'),
                version: '1.0',
                name: b.displayKey,
                description: `${folderName} · Phân tích từ ${bestJpg.name}`,
                group: 'Custom',
                author: 'Reference Color Match',
                favorite: false,
                createdAt: Date.now(),
                includedGroups: {
                  whiteBalance: true,
                  light: true,
                  color: true,
                  hsl: true,
                  grading: true,
                  curves: true,
                  detail: false,
                  crop: false,
                  masks: false,
                },
                params: analysis.suggestedParams,
              };
              sourceKind = 'jpg-analysis';
              summary = [
                analysis.moodTag[lang],
                `EV ${analysis.suggestedParams.exposure >= 0 ? '+' : ''}${analysis.suggestedParams.exposure}`,
                `Temp ${analysis.suggestedParams.temperature >= 0 ? '+' : ''}${analysis.suggestedParams.temperature}`,
              ];
            }
          } catch {
            sourceKind = 'none';
          }
        }

        // Skip cover-only images without XMP/CR3 if they are named bia/cover
        const isCover = /^(bia|cover|thumb|preview)$/i.test(b.displayKey) && !b.xmp && !b.cr3;

        built.push({
          key: b.displayKey,
          presetName: preset?.name || b.displayKey,
          folderName,
          cr3File: b.cr3,
          xmpFile: b.xmp,
          jpgFiles: b.jpgs,
          previewUrl,
          sourceKind,
          preset,
          summary,
          checked: !isCover && Boolean(b.xmp),
        });
      }

      if (!cancelled) {
        // If no XMP files existed in the folder, auto-check JPG analysis items
        const anyXmp = built.some((g) => g.sourceKind === 'xmp');
        if (!anyXmp) {
          for (const g of built) {
            if (g.preset && !/^(bia|cover|thumb|preview)$/i.test(g.key)) {
              g.checked = true;
            }
          }
        }
        setGroups(built);
        setLoading(false);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [files, lang]);

  // Revoke preview URLs when modal unmounts
  useEffect(() => {
    return () => {
      for (const u of createdUrlsRef.current) URL.revokeObjectURL(u);
      createdUrlsRef.current = [];
    };
  }, []);

  const checkedGroups = groups.filter((g) => g.checked && g.preset);
  const xmpCount = groups.filter((g) => g.sourceKind === 'xmp').length;
  const cr3Count = groups.filter((g) => Boolean(g.cr3File)).length;

  const handleConfirm = (applyFirstNow: boolean) => {
    const outPresets: PresetItem[] = checkedGroups.map((g) => ({
      ...g.preset!,
      id: uid('xmp'),
      name: g.presetName.trim() || g.key,
    }));
    const importFiles: File[] = [];
    if (alsoImportPhotos) {
      for (const g of groups) {
        if (!g.checked) continue;
        if (g.cr3File) importFiles.push(g.cr3File);
        else if (g.jpgFiles[0]) importFiles.push(g.jpgFiles[0]);
      }
    }
    onSavePresets(outPresets, importFiles, applyFirstNow);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-3xl rounded-md bg-[#191c20] border border-[#30353e] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-4 py-3 border-b border-[#282c33] bg-[#16181c]">
          <div className="flex items-center gap-2 min-w-0">
            <FolderOpen className="w-4 h-4 text-[#e5a13d] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-[13px] font-semibold text-[#eceef1] truncate">
                {lang === 'vi'
                  ? 'Nhập bộ Tone màu từ thư mục (.XMP / .CR3 / .JPG)'
                  : 'Import Folder Tone Pack (.XMP / .CR3 / .JPG)'}
              </h3>
              <p className="text-[11px] text-[#8b93a1] truncate">
                {loading
                  ? `${lang === 'vi' ? 'Đang quét & ghép cặp tệp' : 'Scanning & pairing'}: ${progress}`
                  : lang === 'vi'
                    ? `Phát hiện ${groups.length} bộ ảnh · ${xmpCount} tệp .XMP · ${cr3Count} tệp .CR3`
                    : `Detected ${groups.length} sets · ${xmpCount} .XMP · ${cr3Count} .CR3`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-[#8b93a1] hover:text-[#eceef1] hover:bg-[#24282e]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 text-[12px]">
          {loading ? (
            <div className="py-12 text-center text-[#9aa2af] space-y-2">
              <Layers className="w-6 h-6 mx-auto text-[#e5a13d]" />
              <div>
                {lang === 'vi'
                  ? 'Đang tự động ghép cặp .CR3, .XMP và ảnh mẫu…'
                  : 'Pairing .CR3, .XMP, and sample JPG files…'}
              </div>
            </div>
          ) : groups.length === 0 ? (
            <div className="py-12 text-center text-[#8b93a1]">
              {lang === 'vi'
                ? 'Không tìm thấy tệp ảnh hoặc .XMP hợp lệ trong thư mục.'
                : 'No valid image or .XMP files found.'}
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between text-[11px] text-[#9aa2af]">
                <span>
                  {lang === 'vi'
                    ? 'Tự động ưu tiên thông số gốc từ .XMP; nếu thiếu .XMP sẽ phân tích màu từ ảnh mẫu.'
                    : 'Prioritizes exact .XMP settings; falls back to sample JPG color analysis.'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const allChecked = groups.filter((g) => g.preset).every((g) => g.checked);
                    setGroups((prev) =>
                      prev.map((g) => (g.preset ? { ...g, checked: !allChecked } : g))
                    );
                  }}
                  className="text-[#e5a13d] hover:underline shrink-0 ml-2"
                >
                  {groups.filter((g) => g.preset).every((g) => g.checked)
                    ? lang === 'vi'
                      ? 'Bỏ chọn tất cả'
                      : 'Clear all'
                    : lang === 'vi'
                      ? 'Chọn tất cả'
                      : 'Select all'}
                </button>
              </div>

              <div className="space-y-2">
                {groups.map((g) => (
                  <div
                    key={g.key}
                    className={`flex items-center gap-3 p-2.5 rounded border transition-colors ${
                      g.checked
                        ? 'bg-[#1e2228] border-[#383f4b]'
                        : 'bg-[#15171b] border-[#242830] opacity-75'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={!g.preset}
                      onClick={() =>
                        setGroups((prev) =>
                          prev.map((item) =>
                            item.key === g.key ? { ...item, checked: !item.checked } : item
                          )
                        )
                      }
                      className="text-[#e5a13d] shrink-0 disabled:opacity-30"
                    >
                      {g.checked ? (
                        <CheckSquare className="w-4 h-4" />
                      ) : (
                        <Square className="w-4 h-4 text-[#6d7584]" />
                      )}
                    </button>

                    {/* Preview Thumbnail */}
                    <div className="w-16 h-12 rounded-sm bg-[#0f1012] border border-[#2b2f36] overflow-hidden shrink-0 flex items-center justify-center">
                      {g.previewUrl ? (
                        <img src={g.previewUrl} alt={g.key} className="w-full h-full object-cover" />
                      ) : (
                        <span className="text-[10px] font-mono text-[#6d7584]">
                          {g.cr3File ? 'CR3' : 'XMP'}
                        </span>
                      )}
                    </div>

                    {/* Details + Editable Preset Name */}
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={g.presetName}
                          onChange={(e) =>
                            setGroups((prev) =>
                              prev.map((item) =>
                                item.key === g.key ? { ...item, presetName: e.target.value } : item
                              )
                            )
                          }
                          className="flex-1 min-w-0 px-2 py-0.5 text-[12px] font-medium rounded bg-[#121417] border border-[#2b2f36] text-[#eceef1] focus:outline-none focus:border-[#d9922a]"
                        />
                        {g.sourceKind === 'xmp' ? (
                          <span className="px-1.5 py-0.5 rounded-sm text-[10px] font-semibold bg-[#2e4633] text-[#8be09e] shrink-0">
                            .XMP Gốc
                          </span>
                        ) : g.sourceKind === 'jpg-analysis' ? (
                          <span className="px-1.5 py-0.5 rounded-sm text-[10px] font-semibold bg-[#3d3120] text-[#f0b44c] shrink-0 inline-flex items-center gap-1">
                            <Sparkles className="w-2.5 h-2.5" />
                            <span>Phân tích ảnh</span>
                          </span>
                        ) : null}
                      </div>

                      <div className="flex items-center flex-wrap gap-2 text-[10px] text-[#8b93a1] font-mono">
                        {g.cr3File && <span>CR3 ({(g.cr3File.size / 1024 / 1024).toFixed(1)} MB)</span>}
                        {g.xmpFile && <span className="text-[#9fd9ac]">XMP</span>}
                        {g.jpgFiles.length > 0 && <span>{g.jpgFiles.length} JPG</span>}
                        {g.summary.length > 0 && (
                          <span className="text-[#cfd5df]">· {g.summary.join(' · ')}</span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 flex items-center justify-between flex-wrap gap-2 px-4 py-3 border-t border-[#282c33] bg-[#16181c] text-[12px]">
          <label className="flex items-center gap-2 text-[11px] text-[#b8bfca] cursor-pointer">
            <input
              type="checkbox"
              checked={alsoImportPhotos}
              onChange={(e) => setAlsoImportPhotos(e.target.checked)}
              className="accent-[#d9922a]"
            />
            <span>
              {lang === 'vi'
                ? 'Thêm kèm ảnh (.CR3 / .JPG) vào thư viện để xem trước'
                : 'Also add photos (.CR3 / .JPG) to library'}
            </span>
          </label>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded bg-[#22252b] hover:bg-[#2c3038] text-[#cfd5df]"
            >
              {lang === 'vi' ? 'Hủy' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={loading || checkedGroups.length === 0}
              onClick={() => handleConfirm(false)}
              className="px-3 py-1.5 rounded bg-[#2c313a] hover:bg-[#383e4a] text-[#eceef1] font-medium disabled:opacity-40"
            >
              {lang === 'vi'
                ? `Lưu Preset (${checkedGroups.length})`
                : `Save Presets (${checkedGroups.length})`}
            </button>
            <button
              type="button"
              disabled={loading || checkedGroups.length === 0 || !hasActivePhoto}
              onClick={() => handleConfirm(true)}
              className="px-4 py-1.5 rounded bg-[#d9922a] hover:bg-[#e5a13d] text-[#111214] font-semibold disabled:opacity-40"
            >
              {lang === 'vi'
                ? selectedCount > 1
                  ? `Lưu & Áp dụng (${selectedCount} ảnh)`
                  : 'Lưu & Áp dụng ngay'
                : selectedCount > 1
                  ? `Save & Apply (${selectedCount})`
                  : 'Save & Apply'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
