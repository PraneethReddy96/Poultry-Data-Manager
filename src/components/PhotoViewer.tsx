import { useState } from 'react';
import { Camera, Trash2, X } from 'lucide-react';
import type { PhotoKind, PhotoMeta } from '../types';
import { useI18n } from '../i18n/I18nContext';
import { formatBytes } from '../utils/image';

interface PhotoBadgeButtonProps {
  photos?: PhotoMeta[];
  title?: string;
  onDelete?: (photoId: number) => void;
}

export function PhotoBadgeButton({ photos = [], title, onDelete }: PhotoBadgeButtonProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  if (photos.length === 0) {
    return <span className="text-xs text-slate-300">—</span>;
  }

  const MAX_THUMBS = 3;
  const visible = photos.slice(0, MAX_THUMBS);
  const extra = photos.length - visible.length;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group inline-flex items-center gap-1 rounded-lg p-0.5 hover:bg-slate-100"
        title={t('photoCountLabel', { count: photos.length })}
      >
        {visible.map((p) => (
          <img
            key={p.id}
            src={p.url}
            alt={p.caption || t('photosLabel')}
            className="h-8 w-8 rounded-md border border-slate-200 bg-slate-100 object-cover transition-transform group-hover:scale-105"
          />
        ))}
        {extra > 0 ? (
          <span className="inline-flex h-8 min-w-[32px] items-center justify-center rounded-md border border-sky-200 bg-sky-50 px-1.5 text-[11px] font-semibold text-sky-800 tabular-nums">
            +{extra}
          </span>
        ) : (
          <span className="inline-flex items-center gap-0.5 pl-0.5 text-[11px] font-medium text-sky-700 tabular-nums">
            <Camera className="h-3 w-3" />
            {photos.length}
          </span>
        )}
      </button>

      {open && (
        <PhotoLightboxModal
          title={title || t('photosLabel')}
          photos={photos}
          onClose={() => setOpen(false)}
          onDelete={onDelete}
        />
      )}
    </>
  );
}

interface PhotoLightboxModalProps {
  title: string;
  photos: PhotoMeta[];
  onClose: () => void;
  onDelete?: (photoId: number) => void;
}

export function PhotoLightboxModal({ title, photos, onClose, onDelete }: PhotoLightboxModalProps) {
  const { t } = useI18n();

  const kindLabel = (k: PhotoKind) => {
    if (k === 'egg_trays') return t('photoKindEggTrays');
    if (k === 'mortality') return t('photoKindMortality');
    if (k === 'feed_vehicle') return t('photoKindFeedVehicle');
    if (k === 'feed_slip') return t('photoKindFeedSlip');
    if (k === 'feed_usage') return t('photoKindFeedUsage');
    return t('photoKindGeneral');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl bg-white p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
            aria-label={t('close')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {photos.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-500">{t('noPhotosYet')}</div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {photos.map((p) => (
              <div key={p.id} className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                <a href={p.url} target="_blank" rel="noreferrer" className="block bg-slate-100">
                  <img
                    src={p.url}
                    alt={p.caption || kindLabel(p.photo_kind)}
                    className="max-h-72 w-full object-contain"
                  />
                </a>
                <div className="flex items-start justify-between gap-2 p-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800">{kindLabel(p.photo_kind)}</div>
                    {p.caption && <div className="mt-0.5 text-slate-600">{p.caption}</div>}
                    <div className="mt-1 text-[11px] text-slate-400">
                      {p.uploaded_by_name ? `${p.uploaded_by_name} · ` : ''}
                      {formatBytes(p.size_bytes)}
                    </div>
                  </div>
                  {onDelete && (
                    <button
                      type="button"
                      onClick={() => onDelete(p.id)}
                      title={t('deletePhoto')}
                      className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
