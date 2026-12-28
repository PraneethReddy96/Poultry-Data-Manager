import { useRef, useState } from 'react';
import { Camera, ImagePlus, Trash2, X } from 'lucide-react';
import type { PendingPhoto, PhotoKind, PhotoMeta } from '../types';
import { compressImageFile, formatBytes } from '../utils/image';
import { useI18n } from '../i18n/I18nContext';

interface PhotoUploadFieldProps {
  title: string;
  hint?: string;
  photoKind: PhotoKind;
  kindOptions?: PhotoKind[];
  pending: PendingPhoto[];
  existing?: PhotoMeta[];
  highlight?: boolean;
  onAddPending: (photo: PendingPhoto) => void;
  onRemovePending: (id: string) => void;
  onDeleteExisting?: (id: number) => void;
  onCaptionChange?: (id: string, caption: string) => void;
  onError?: (msg: string) => void;
}

export function PhotoUploadField({
  title,
  hint,
  photoKind,
  kindOptions,
  pending,
  existing = [],
  highlight = false,
  onAddPending,
  onRemovePending,
  onDeleteExisting,
  onCaptionChange,
  onError,
}: PhotoUploadFieldProps) {
  const { t } = useI18n();
  const [selectedKind, setSelectedKind] = useState<PhotoKind>(photoKind);
  const [compressing, setCompressing] = useState(false);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const kindLabel = (k: PhotoKind) => {
    if (k === 'egg_trays') return t('photoKindEggTrays');
    if (k === 'mortality') return t('photoKindMortality');
    if (k === 'feed_vehicle') return t('photoKindFeedVehicle');
    if (k === 'feed_slip') return t('photoKindFeedSlip');
    if (k === 'feed_usage') return t('photoKindFeedUsage');
    return t('photoKindGeneral');
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setCompressing(true);
    try {
      for (const file of Array.from(files)) {
        const compressed = await compressImageFile(file);
        onAddPending({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          photo_kind: kindOptions ? selectedKind : photoKind,
          data_url: compressed.dataUrl,
          original_name: compressed.originalName,
          size_bytes: compressed.sizeBytes,
          caption: '',
        });
      }
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      const msg =
        code === 'INVALID_TYPE'
          ? t('photoBadType')
          : code === 'TOO_LARGE'
          ? t('photoTooLarge')
          : t('photoUploadFailed');
      onError?.(msg);
    } finally {
      setCompressing(false);
      if (cameraInputRef.current) cameraInputRef.current.value = '';
      if (galleryInputRef.current) galleryInputRef.current.value = '';
    }
  };

  return (
    <div
      className={`rounded-xl border p-3.5 transition-colors ${
        highlight ? 'border-amber-300 bg-amber-50/60' : 'border-slate-200 bg-white'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 sm:items-center">
        <div>
          <div className="text-xs font-semibold text-slate-800">{title}</div>
          {hint && <p className="mt-0.5 text-[11px] text-slate-500">{hint}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {kindOptions && kindOptions.length > 1 && (
            <select
              value={selectedKind}
              onChange={(e) => setSelectedKind(e.target.value as PhotoKind)}
              className="h-[34px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 outline-none focus:border-emerald-600"
            >
              {kindOptions.map((k) => (
                <option key={k} value={k}>
                  {kindLabel(k)}
                </option>
              ))}
            </select>
          )}

          <input
            ref={cameraInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />

          <button
            type="button"
            disabled={compressing}
            onClick={() => cameraInputRef.current?.click()}
            className="inline-flex h-[34px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
          >
            <Camera className="h-3.5 w-3.5" /> {t('takePhoto')}
          </button>
          <button
            type="button"
            disabled={compressing}
            onClick={() => galleryInputRef.current?.click()}
            className="inline-flex h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <ImagePlus className="h-3.5 w-3.5" /> {t('choosePhoto')}
          </button>
        </div>
      </div>

      {compressing && <div className="mt-2 text-xs text-slate-500">{t('photoCompressing')}</div>}

      {(existing.length > 0 || pending.length > 0) && (
        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {existing.map((p) => (
            <div key={`ex-${p.id}`} className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
              <div className="relative aspect-video bg-slate-100">
                <img src={p.url} alt={p.caption || kindLabel(p.photo_kind)} className="h-full w-full object-cover" />
                {onDeleteExisting && (
                  <button
                    type="button"
                    onClick={() => onDeleteExisting(p.id)}
                    title={t('deletePhoto')}
                    className="absolute right-1 top-1 rounded-full bg-slate-900/70 p-1 text-white hover:bg-rose-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
              <div className="px-2 py-1 text-[10px] text-slate-600">
                <div className="font-medium text-slate-800">{kindLabel(p.photo_kind)}</div>
                {p.caption && <div className="truncate">{p.caption}</div>}
              </div>
            </div>
          ))}

          {pending.map((p) => (
            <div key={p.id} className="overflow-hidden rounded-lg border border-emerald-200 bg-emerald-50/40">
              <div className="relative aspect-video bg-slate-100">
                <img src={p.data_url} alt={kindLabel(p.photo_kind)} className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={() => onRemovePending(p.id)}
                  title={t('removeRow')}
                  className="absolute right-1 top-1 rounded-full bg-slate-900/70 p-1 text-white hover:bg-rose-600"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
              <div className="space-y-1 p-1.5">
                <div className="flex items-center justify-between text-[10px] font-medium text-emerald-800">
                  <span>{kindLabel(p.photo_kind)}</span>
                  <span className="text-slate-400">{formatBytes(p.size_bytes)}</span>
                </div>
                {onCaptionChange && (
                  <input
                    type="text"
                    value={p.caption}
                    onChange={(e) => onCaptionChange(p.id, e.target.value)}
                    placeholder={t('photoCaptionPlaceholder')}
                    className="w-full rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] outline-none focus:border-emerald-500"
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
