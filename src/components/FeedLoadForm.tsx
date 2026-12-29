import { type FormEvent, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { api } from '../api';
import type { FeedCategory, PendingPhoto } from '../types';
import { KG_PER_TON, fmtNum, fmtTons, todayLocal } from '../utils/format';
import { useI18n } from '../i18n/I18nContext';
import { PhotoUploadField } from './PhotoUploadField';

const BAG_50_KG = 50;
const BAG_25_KG = 25;

type FeedLoadUnit = 'tons' | 'kg' | 'bags25' | 'bags50';

interface FeedLoadFormProps {
  feedCatalog: FeedCategory[];
  isManager?: boolean;
  onSaved: () => void;
  onCancel?: () => void;
}

function getInventoryCatalog(catalog: FeedCategory[]): FeedCategory[] {
  const filtered = catalog.filter((c) => c.name.toLowerCase() !== 'feed type');
  return filtered.length > 0 ? filtered : catalog;
}

function getFirstFeedItemId(catalog: FeedCategory[]): string {
  const inv = getInventoryCatalog(catalog);
  for (const cat of inv) {
    if (cat.items.length > 0) return String(cat.items[0].id);
  }
  return '';
}

export function FeedLoadForm({
  feedCatalog,
  isManager = false,
  onSaved,
  onCancel,
}: FeedLoadFormProps) {
  const { t, tFeedType } = useI18n();
  const inventoryCatalog = getInventoryCatalog(feedCatalog);
  const [activeGroupIdx, setActiveGroupIdx] = useState(0);
  const currentGroup = inventoryCatalog[activeGroupIdx] || inventoryCatalog[0];
  const groupItems = currentGroup?.items || [];

  const [txnDate, setTxnDate] = useState(todayLocal());
  const [txnType, setTxnType] = useState<'in' | 'adjustment'>('in');
  const [selectedFeedItemId, setSelectedFeedItemId] = useState<string>(() =>
    getFirstFeedItemId(feedCatalog)
  );
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState<FeedLoadUnit>('kg');
  const [costPerTon, setCostPerTon] = useState('');
  const [supplier, setSupplier] = useState('');
  const [notes, setNotes] = useState('');
  const [pendingPhotos, setPendingPhotos] = useState<PendingPhoto[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (!selectedFeedItemId && feedCatalog.length > 0) {
      const firstId = getFirstFeedItemId(feedCatalog);
      if (firstId) setSelectedFeedItemId(firstId);
    }
  }, [feedCatalog, selectedFeedItemId]);

  const rawQty = Number(quantity || 0);
  const quantityKg =
    unit === 'tons'
      ? Number((rawQty * KG_PER_TON).toFixed(2))
      : unit === 'bags50'
      ? Number((rawQty * BAG_50_KG).toFixed(2))
      : unit === 'bags25'
      ? Number((rawQty * BAG_25_KG).toFixed(2))
      : rawQty;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    if (!quantityKg || (txnType === 'in' && quantityKg < 0)) {
      setError(t('quantityKg'));
      return;
    }
    setSaving(true);
    try {
      const res = await api.addFeedStock({
        txn_date: txnDate,
        txn_type: isManager ? txnType : 'in',
        feed_item_id: Number(selectedFeedItemId),
        quantity_kg: quantityKg,
        cost_per_kg: isManager ? Number((Number(costPerTon || 0) / KG_PER_TON).toFixed(6)) : 0,
        supplier,
        notes,
      });
      const createdTxn = res.transaction as { id?: number } | undefined;
      if (createdTxn?.id && pendingPhotos.length > 0) {
        for (const p of pendingPhotos) {
          await api.uploadPhoto({
            entity_type: 'feed_stock',
            entity_id: createdTxn.id,
            photo_kind: p.photo_kind,
            data_url: p.data_url,
            original_name: p.original_name,
            caption: p.caption,
          });
        }
      }
      setQuantity('');
      setCostPerTon('');
      setSupplier('');
      setNotes('');
      setPendingPhotos([]);
      setSuccessMsg(t('feedLoadSaved'));
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('logSaveFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-700">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Step 1: Vehicle & Weight Slip Photos FIRST */}
      <PhotoUploadField
        title={t('feedVehiclePhotos')}
        hint={t('feedVehiclePhotoHint')}
        photoKind="feed_vehicle"
        kindOptions={['feed_vehicle', 'feed_slip', 'general']}
        highlight={pendingPhotos.length === 0}
        pending={pendingPhotos}
        onAddPending={(p) => setPendingPhotos((prev) => [...prev, p])}
        onRemovePending={(id) => setPendingPhotos((prev) => prev.filter((p) => p.id !== id))}
        onCaptionChange={(id, caption) =>
          setPendingPhotos((prev) => prev.map((p) => (p.id === id ? { ...p, caption } : p)))
        }
        onError={setError}
      />

      {/* Separate Group Toggle: Feed Ingredients vs Minerals & Additives */}
      {inventoryCatalog.length > 1 && (
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {inventoryCatalog.map((cat, idx) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                setActiveGroupIdx(idx);
                if (cat.items[0]) setSelectedFeedItemId(String(cat.items[0].id));
              }}
              className={`min-w-0 truncate rounded-lg border px-3 py-2 text-xs font-semibold transition-colors sm:px-3.5 ${
                activeGroupIdx === idx
                  ? 'border-emerald-600 bg-emerald-700 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>
      )}

      {/* Step 2: Weight & Delivery Details */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {isManager && (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">{t('txnType')}</label>
            <select
              value={txnType}
              onChange={(e) => setTxnType(e.target.value as 'in' | 'adjustment')}
              className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
            >
              <option value="in">{t('stockIn')}</option>
              <option value="adjustment">{t('stockAdjustment')}</option>
            </select>
          </div>
        )}

        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-600">{t('date')}</label>
          <input
            type="date"
            required
            value={txnDate}
            onChange={(e) => setTxnDate(e.target.value)}
            className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-600">
            {currentGroup?.name || t('feedItemLabel')}
          </label>
          <select
            value={selectedFeedItemId}
            onChange={(e) => setSelectedFeedItemId(e.target.value)}
            className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
          >
            {groupItems.map((it) => (
              <option key={it.id} value={String(it.id)}>
                {tFeedType(it.name)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-600">
            {t('weightLabel')} *
          </label>
          <div className="flex min-w-0 gap-2">
            <input
              type="number"
              required
              step="0.001"
              inputMode="decimal"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              placeholder={
                unit === 'tons' ? 'e.g. 5.0' : unit === 'kg' ? 'e.g. 5000' : t('bagsPlaceholder')
              }
              className="h-[40px] min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
            />
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value as FeedLoadUnit)}
              className="h-[40px] w-[46%] min-w-[105px] max-w-[155px] shrink-0 rounded-lg border border-slate-300 bg-white px-2 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
            >
              <option value="kg">{t('unitKg')}</option>
              <option value="tons">{t('unitTons')}</option>
              <option value="bags25">{t('unitBags25')}</option>
              <option value="bags50">{t('unitBags')}</option>
            </select>
          </div>
          {rawQty > 0 && (
            <div className="mt-1 text-xs font-medium text-emerald-700 tabular-nums">
              {unit === 'tons'
                ? `= ${fmtNum(quantityKg, 1)} ${t('kg')}`
                : unit === 'kg'
                ? `= ${fmtTons(quantityKg)} ${t('tons')}`
                : `= ${fmtTons(quantityKg)} ${t('tons')} (${fmtNum(quantityKg, 1)} ${t('kg')})`}
            </div>
          )}
        </div>

        {isManager && (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">{t('costPerKg')}</label>
            <input
              type="number"
              min="0"
              step="1"
              inputMode="decimal"
              value={costPerTon}
              onChange={(e) => setCostPerTon(e.target.value)}
              placeholder="e.g. 32000"
              className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>
        )}

        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-600">
            {t('supplierOrVehicle')}
          </label>
          <input
            type="text"
            value={supplier}
            onChange={(e) => setSupplier(e.target.value)}
            placeholder={t('supplierVehiclePlaceholder')}
            className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
          />
        </div>

        <div className={isManager ? 'sm:col-span-2 lg:col-span-3' : 'sm:col-span-2 lg:col-span-2'}>
          <label className="mb-1.5 block text-xs font-medium text-slate-600">{t('notes')}</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t('notesPlaceholder')}
            className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            {t('cancel')}
          </button>
        )}
        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-emerald-700 px-5 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
        >
          {saving ? t('saving') : t('saveFeedLoad')}
        </button>
      </div>
    </form>
  );
}
