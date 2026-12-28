import { type FormEvent, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Plus,
  Trash2,
  CalendarClock,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { api } from '../api';
import type { DailyLog, FeedCategory, PendingPhoto, PhotoMeta, Shed } from '../types';
import { PhotoUploadField } from './PhotoUploadField';
import { fmtNum, formatShortDate, todayLocal } from '../utils/format';
import { useI18n } from '../i18n/I18nContext';

const BAG_WEIGHT_KG = 50;
const EGGS_PER_TRAY = 30;

interface FeedRow {
  feed_item_id: string;
  quantity: string;
  unit: 'kg' | 'bags';
}

function rowToKg(row: FeedRow): number {
  const q = Math.max(0, Number(row.quantity || 0));
  return row.unit === 'bags' ? q * BAG_WEIGHT_KG : q;
}

function getDefaultFeedItemId(catalog: FeedCategory[]): string {
  for (const cat of catalog) {
    const mash = cat.items.find((it) => it.name === 'Layer Mash');
    if (mash) return String(mash.id);
  }
  for (const cat of catalog) {
    if (cat.items.length > 0) return String(cat.items[0].id);
  }
  return '';
}

function findFeedItemIdByName(catalog: FeedCategory[], name: string): string {
  const lower = (name || '').trim().toLowerCase();
  for (const cat of catalog) {
    const found = cat.items.find((it) => it.name.toLowerCase() === lower);
    if (found) return String(found.id);
  }
  return getDefaultFeedItemId(catalog);
}

interface SupervisorEntryFormProps {
  sheds: Shed[];
  feedCatalog: FeedCategory[];
  initialShedId?: number;
  editingLog?: DailyLog | null;
  onSaved: () => void;
  onShedUpdated: () => void;
  onCancel?: () => void;
}

export function SupervisorEntryForm({
  sheds,
  feedCatalog,
  initialShedId,
  editingLog,
  onSaved,
  onShedUpdated,
  onCancel,
}: SupervisorEntryFormProps) {
  const { t, tFeedType } = useI18n();
  const defaultShedId = editingLog?.shed_id ?? initialShedId ?? sheds[0]?.id ?? 0;

  const [shedId, setShedId] = useState<number>(defaultShedId);
  const [logDate, setLogDate] = useState<string>(editingLog?.log_date ?? todayLocal());
  const [traysCollected, setTraysCollected] = useState<string>(() => {
    if (!editingLog) return '';
    const totalEggs = editingLog.eggs_good + editingLog.eggs_broken;
    return Number((totalEggs / EGGS_PER_TRAY).toFixed(2)).toString();
  });
  const [damageEggs, setDamageEggs] = useState<string>(
    editingLog ? String(editingLog.eggs_broken) : '0'
  );
  const [feedRows, setFeedRows] = useState<FeedRow[]>(() => {
    if (editingLog?.feeds && editingLog.feeds.length > 0) {
      return editingLog.feeds.map((f) => ({
        feed_item_id: String(f.feed_item_id),
        quantity: String(f.quantity_kg),
        unit: 'kg',
      }));
    }
    if (editingLog && editingLog.feed_kg > 0) {
      return [
        {
          feed_item_id: findFeedItemIdByName(feedCatalog, editingLog.feed_type),
          quantity: String(editingLog.feed_kg),
          unit: 'kg',
        },
      ];
    }
    return [{ feed_item_id: getDefaultFeedItemId(feedCatalog), quantity: '', unit: 'kg' }];
  });

  // Optional mortality / culling / notes
  const [showOptional, setShowOptional] = useState<boolean>(
    Boolean(editingLog && (editingLog.mortality > 0 || editingLog.culling > 0 || editingLog.notes))
  );
  const [mortality, setMortality] = useState<string>(editingLog ? String(editingLog.mortality) : '0');
  const [culling, setCulling] = useState<string>(editingLog ? String(editingLog.culling ?? 0) : '0');
  const [notes, setNotes] = useState<string>(editingLog?.notes || '');
  const [pendingPhotos, setPendingPhotos] = useState<PendingPhoto[]>([]);
  const [existingPhotos, setExistingPhotos] = useState<PhotoMeta[]>(
    (editingLog?.photos || []).filter((p) => p.photo_kind === 'egg_trays')
  );

  // One-time bird age editor
  const [showAgeEditor, setShowAgeEditor] = useState(false);
  const [ageInput, setAgeInput] = useState('');
  const [ageUnit, setAgeUnit] = useState<'days' | 'weeks'>('weeks');
  const [ageSaving, setAgeSaving] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (editingLog) {
      setShedId(editingLog.shed_id);
      setLogDate(editingLog.log_date);
      const totalEggs = editingLog.eggs_good + editingLog.eggs_broken;
      setTraysCollected(Number((totalEggs / EGGS_PER_TRAY).toFixed(2)).toString());
      setDamageEggs(String(editingLog.eggs_broken));
      if (editingLog.feeds && editingLog.feeds.length > 0) {
        setFeedRows(
          editingLog.feeds.map((f) => ({
            feed_item_id: String(f.feed_item_id),
            quantity: String(f.quantity_kg),
            unit: 'kg',
          }))
        );
      } else {
        setFeedRows([
          {
            feed_item_id: findFeedItemIdByName(feedCatalog, editingLog.feed_type),
            quantity: String(editingLog.feed_kg),
            unit: 'kg',
          },
        ]);
      }
      setMortality(String(editingLog.mortality));
      setCulling(String(editingLog.culling ?? 0));
      setNotes(editingLog.notes || '');
      setShowOptional(
        editingLog.mortality > 0 || (editingLog.culling ?? 0) > 0 || Boolean(editingLog.notes)
      );
      setExistingPhotos((editingLog.photos || []).filter((p) => p.photo_kind === 'egg_trays'));
      setPendingPhotos([]);
      setError('');
      setSuccessMsg('');
    } else if (initialShedId) {
      setShedId(initialShedId);
    }
  }, [editingLog, initialShedId, feedCatalog]);

  useEffect(() => {
    if (feedCatalog.length === 0) return;
    setFeedRows((prev) => {
      if (prev.length === 1 && !prev[0].feed_item_id) {
        const defId = getDefaultFeedItemId(feedCatalog);
        if (defId) return [{ ...prev[0], feed_item_id: defId }];
      }
      return prev;
    });
  }, [feedCatalog]);

  const selectedShed = sheds.find((s) => s.id === shedId);
  const totalEggsNum = Math.max(0, Math.round(Number(traysCollected || 0) * EGGS_PER_TRAY));
  const damageNum = Math.max(0, Math.round(Number(damageEggs || 0)));
  const goodEggsNum = Math.max(0, totalEggsNum - damageNum);
  const totalFeedKg = Number(feedRows.reduce((sum, r) => sum + rowToKg(r), 0).toFixed(2));

  const handleAddFeedRow = () => {
    const usedIds = new Set(feedRows.map((r) => r.feed_item_id));
    let nextId = getDefaultFeedItemId(feedCatalog);
    outer: for (const cat of feedCatalog) {
      for (const it of cat.items) {
        if (!usedIds.has(String(it.id))) {
          nextId = String(it.id);
          break outer;
        }
      }
    }
    setFeedRows((prev) => [...prev, { feed_item_id: nextId, quantity: '', unit: 'kg' }]);
  };

  const handleFeedRowChange = (index: number, field: keyof FeedRow, value: string) => {
    setFeedRows((prev) => prev.map((r, i) => (i === index ? { ...r, [field]: value } : r)));
  };

  const handleRemoveFeedRow = (index: number) => {
    setFeedRows((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)));
  };

  const handleSaveAge = async () => {
    if (!selectedShed) return;
    const raw = Number(ageInput);
    if (Number.isNaN(raw) || raw < 0) return;
    const ageDays = Math.round(ageUnit === 'weeks' ? raw * 7 : raw);
    setAgeSaving(true);
    setError('');
    try {
      await api.setShedAge(selectedShed.id, ageDays, true);
      setShowAgeEditor(false);
      setAgeInput('');
      onShedUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('logSaveFailed'));
    } finally {
      setAgeSaving(false);
    }
  };

  const handleToggleCull = async () => {
    if (!selectedShed) return;
    setAgeSaving(true);
    setError('');
    try {
      if (selectedShed.is_culled) {
        await api.setShedCulled(selectedShed.id, { clear: true });
      } else {
        await api.setShedCulled(selectedShed.id, { culled_date: todayLocal() });
      }
      onShedUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('logSaveFailed'));
    } finally {
      setAgeSaving(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setSubmitting(true);

    const validFeeds = feedRows
      .filter((r) => r.feed_item_id && rowToKg(r) > 0)
      .map((r) => ({
        feed_item_id: Number(r.feed_item_id),
        quantity_kg: Number(rowToKg(r).toFixed(2)),
      }));

    const payload = {
      shed_id: shedId,
      log_date: logDate,
      opening_birds: selectedShed?.live_birds ?? undefined,
      feed_kg: totalFeedKg,
      feeds: validFeeds,
      eggs_good: goodEggsNum,
      eggs_broken: damageNum,
      mortality: Math.max(0, Math.round(Number(mortality || 0))),
      culling: Math.max(0, Math.round(Number(culling || 0))),
      notes,
    };

    try {
      const res = editingLog
        ? await api.updateLog(editingLog.id, payload)
        : await api.createLog(payload);
      if (pendingPhotos.length > 0 && res.log?.id) {
        for (const p of pendingPhotos) {
          await api.uploadPhoto({
            entity_type: 'daily_log',
            entity_id: res.log.id,
            photo_kind: 'egg_trays',
            data_url: p.data_url,
            original_name: p.original_name,
            caption: p.caption,
          });
        }
      }
      setSuccessMsg(editingLog ? t('logUpdatedMsg') : t('logSubmittedMsg'));
      setPendingPhotos([]);
      if (!editingLog) {
        setTraysCollected('');
        setDamageEggs('0');
        setFeedRows([{ feed_item_id: getDefaultFeedItemId(feedCatalog), quantity: '', unit: 'kg' }]);
        setMortality('0');
        setCulling('0');
        setNotes('');
        setExistingPhotos([]);
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('logSaveFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  if (sheds.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
        {t('noShedsYet')}
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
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

      {/* Shed No, Date, and Auto-Counting Birds Age */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">{t('shedNo')}</label>
          <select
            value={shedId}
            disabled={Boolean(editingLog)}
            onChange={(e) => {
              setShedId(Number(e.target.value));
              setShowAgeEditor(false);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 disabled:bg-slate-100"
          >
            {sheds.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} — {s.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">{t('date')}</label>
          <input
            type="date"
            required
            disabled={Boolean(editingLog)}
            value={logDate}
            onChange={(e) => setLogDate(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 disabled:bg-slate-100"
          />
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
              <CalendarClock className="h-3.5 w-3.5 text-emerald-700" />
              {t('birdsAgeAuto')}
            </span>
            {selectedShed?.is_culled ? (
              <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                {t('culledBadge')}
              </span>
            ) : (
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                {t('autoCounting')}
              </span>
            )}
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <div className="text-base font-semibold tabular-nums text-slate-900">
              {selectedShed ? `${selectedShed.age_weeks} ${t('weeksShort')}` : '—'}{' '}
              {selectedShed && (
                <span className="text-xs font-normal text-slate-500">
                  ({selectedShed.age_days} {t('daysShort')})
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {selectedShed && !selectedShed.age_set && (
                <button
                  type="button"
                  onClick={() => setShowAgeEditor((v) => !v)}
                  className="text-xs font-medium text-emerald-700 hover:underline"
                >
                  {t('setAge')}
                </button>
              )}
              {selectedShed && (
                <button
                  type="button"
                  disabled={ageSaving}
                  onClick={handleToggleCull}
                  className={`text-[11px] font-medium hover:underline ${
                    selectedShed.is_culled ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {selectedShed.is_culled ? t('resumeCounting') : t('markCulled')}
                </button>
              )}
            </div>
          </div>
          {selectedShed?.age_set && !selectedShed?.is_culled && (
            <div className="mt-0.5 text-[10px] text-slate-400">{t('ageLockedOwnerOnly')}</div>
          )}
          {selectedShed?.is_culled && selectedShed.culled_date && (
            <div className="mt-0.5 text-[11px] text-rose-700">
              {t('culledOnDate', { date: formatShortDate(selectedShed.culled_date) })}
            </div>
          )}
        </div>
      </div>

      {/* Inline One-Time Bird Age Setter */}
      {showAgeEditor && selectedShed && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
          <div className="mb-2 text-xs font-semibold text-emerald-900">
            {t('setAgeTitle', { code: selectedShed.code })}
          </div>
          <p className="mb-3 text-xs text-slate-600">{t('setAgeHint')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="number"
              min="0"
              step="1"
              value={ageInput}
              onChange={(e) => setAgeInput(e.target.value)}
              placeholder={ageUnit === 'weeks' ? 'e.g. 28' : 'e.g. 196'}
              className="w-32 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-emerald-600"
            />
            <select
              value={ageUnit}
              onChange={(e) => setAgeUnit(e.target.value as 'days' | 'weeks')}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-emerald-600"
            >
              <option value="weeks">{t('weeksUnit')}</option>
              <option value="days">{t('daysUnit')}</option>
            </select>
            <button
              type="button"
              disabled={ageSaving || !ageInput}
              onClick={handleSaveAge}
              className="rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              {t('saveAge')}
            </button>
            <button
              type="button"
              disabled={ageSaving}
              onClick={handleToggleCull}
              className={`ml-auto rounded-lg border px-3 py-1.5 text-xs font-medium ${
                selectedShed.is_culled
                  ? 'border-emerald-300 bg-white text-emerald-700 hover:bg-emerald-50'
                  : 'border-rose-200 bg-white text-rose-700 hover:bg-rose-50'
              }`}
            >
              {selectedShed.is_culled ? t('resumeCounting') : t('markCulled')}
            </button>
          </div>
        </div>
      )}

      {/* Eggs Section: Trays Collected + Damage Eggs */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="mb-3 text-sm font-semibold text-slate-900">{t('eggsSectionTitle')}</div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">
              {t('eggsCollectedTrays')} *
            </label>
            <input
              type="number"
              required
              min="0"
              step="0.01"
              inputMode="decimal"
              value={traysCollected}
              onChange={(e) => setTraysCollected(e.target.value)}
              placeholder="e.g. 160"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
            />
            {totalEggsNum > 0 && (
              <div className="mt-1 text-xs text-slate-500 tabular-nums">
                = <strong>{fmtNum(totalEggsNum)}</strong> {t('eggsWord')} ({t('goodEggsShort')}:{' '}
                <strong className="text-emerald-700">{fmtNum(goodEggsNum)}</strong>)
              </div>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">
              {t('damageEggs')}
            </label>
            <input
              type="number"
              min="0"
              step="1"
              inputMode="numeric"
              value={damageEggs}
              onChange={(e) => setDamageEggs(e.target.value)}
              placeholder="0"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>
        </div>

        <div className="mt-4">
          <PhotoUploadField
            title={t('eggTrayPhotosTitle')}
            hint={t('eggTrayPhotosHint')}
            photoKind="egg_trays"
            highlight={totalEggsNum > 0 && pendingPhotos.length === 0 && existingPhotos.length === 0}
            pending={pendingPhotos}
            existing={existingPhotos}
            onAddPending={(p) => setPendingPhotos((prev) => [...prev, p])}
            onRemovePending={(id) => setPendingPhotos((prev) => prev.filter((p) => p.id !== id))}
            onCaptionChange={(id, caption) =>
              setPendingPhotos((prev) => prev.map((p) => (p.id === id ? { ...p, caption } : p)))
            }
            onDeleteExisting={async (photoId) => {
              try {
                await api.deletePhoto(photoId);
                setExistingPhotos((prev) => prev.filter((p) => p.id !== photoId));
              } catch (err) {
                setError(err instanceof Error ? err.message : t('photoUploadFailed'));
              }
            }}
            onError={setError}
          />
        </div>
      </div>

      {/* Feed Ingredient List & Daily Quantity Usage */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold text-slate-900">{t('feedIngredientsUsage')}</div>
          <div className="text-xs font-medium text-slate-600">
            {t('totalFeedLabel')}{' '}
            <strong className="tabular-nums text-emerald-700">
              {fmtNum(totalFeedKg, 1)} {t('kg')}
            </strong>
          </div>
        </div>

        <div className="space-y-2.5">
          {feedRows.map((row, idx) => (
            <div
              key={idx}
              className={`grid grid-cols-1 gap-2.5 ${
                feedRows.length > 1
                  ? 'sm:grid-cols-[1fr_130px_140px_auto]'
                  : 'sm:grid-cols-[1fr_130px_140px]'
              } sm:items-end`}
            >
              <div>
                {idx === 0 && (
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    {t('feedItemLabel')}
                  </label>
                )}
                <select
                  value={row.feed_item_id}
                  onChange={(e) => handleFeedRowChange(idx, 'feed_item_id', e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  {feedCatalog.map((cat) => (
                    <optgroup key={cat.id} label={cat.name}>
                      {cat.items.map((it) => (
                        <option key={it.id} value={String(it.id)}>
                          {tFeedType(it.name)}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>

              <div>
                {idx === 0 && (
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    {row.unit === 'bags' ? t('unitBags') : t('quantityKg')}
                  </label>
                )}
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  inputMode="decimal"
                  required={idx === 0 && feedRows.length === 1}
                  value={row.quantity}
                  onChange={(e) => handleFeedRowChange(idx, 'quantity', e.target.value)}
                  placeholder={row.unit === 'bags' ? t('bagsPlaceholder') : t('feedPlaceholder')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                {idx === 0 && (
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    {t('unitLabel')}
                  </label>
                )}
                <select
                  value={row.unit}
                  onChange={(e) =>
                    handleFeedRowChange(idx, 'unit', e.target.value as 'kg' | 'bags')
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  <option value="kg">{t('unitKg')}</option>
                  <option value="bags">{t('unitBags')}</option>
                </select>
              </div>

              {feedRows.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleRemoveFeedRow(idx)}
                  title={t('removeRow')}
                  className="inline-flex h-[38px] items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={handleAddFeedRow}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-emerald-300 bg-white px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
        >
          <Plus className="h-3.5 w-3.5" /> {t('addAnotherFeed')}
        </button>
      </div>

      {/* Collapsible Optional Details */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <button
          type="button"
          onClick={() => setShowOptional((v) => !v)}
          className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-semibold text-slate-600 hover:bg-slate-50"
        >
          <span>{t('optionalDetails')}</span>
          {showOptional ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
        {showOptional && (
          <div className="grid grid-cols-1 gap-4 border-t border-slate-100 p-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                {t('mortalityLabel')}
              </label>
              <input
                type="number"
                min="0"
                step="1"
                inputMode="numeric"
                value={mortality}
                onChange={(e) => setMortality(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                {t('cullingLabel')}
              </label>
              <input
                type="number"
                min="0"
                step="1"
                inputMode="numeric"
                value={culling}
                onChange={(e) => setCulling(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('notes')}</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            {t('cancel')}
          </button>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
        >
          {submitting ? t('saving') : editingLog ? t('saveChanges') : t('submitDailyLog')}
        </button>
      </div>
    </form>
  );
}
