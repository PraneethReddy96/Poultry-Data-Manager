import { type FormEvent, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Syringe, Calculator, Plus, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { DailyLog, FeedCategory, PendingPhoto, PhotoMeta, Shed, VaccineSchedule } from '../types';
import { PhotoUploadField } from './PhotoUploadField';
import {
  VACCINE_METHODS,
  fmtNum,
  fmtRupees,
  formatShortDate,
  todayLocal,
} from '../utils/format';
import { useI18n } from '../i18n/I18nContext';

const BAG_WEIGHT_KG = 50;

interface FeedRow {
  feed_item_id: string;
  quantity: string;
  unit: 'bags' | 'kg';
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

interface DailyLogFormProps {
  sheds: Shed[];
  feedCatalog: FeedCategory[];
  initialShedId?: number;
  initialDate?: string;
  editingLog?: DailyLog | null;
  vaccines: VaccineSchedule[];
  isReviewer?: boolean;
  onSaved: (log: DailyLog) => void;
  onCancel?: () => void;
}

export function DailyLogForm({
  sheds,
  feedCatalog,
  initialShedId,
  initialDate,
  editingLog,
  vaccines,
  isReviewer = false,
  onSaved,
  onCancel,
}: DailyLogFormProps) {
  const { t, tFeedType, tVaccineMethod } = useI18n();
  const defaultShedId = editingLog?.shed_id ?? initialShedId ?? sheds[0]?.id ?? 0;
  const defaultShed = sheds.find((s) => s.id === defaultShedId);

  const [shedId, setShedId] = useState<number>(defaultShedId);
  const [logDate, setLogDate] = useState<string>(editingLog?.log_date ?? initialDate ?? todayLocal());
  const [openingBirds, setOpeningBirds] = useState<string>(
    editingLog?.opening_birds != null
      ? String(editingLog.opening_birds)
      : defaultShed
      ? String(defaultShed.live_birds)
      : ''
  );
  const [feedRows, setFeedRows] = useState<FeedRow[]>(() => {
    if (editingLog?.feeds && editingLog.feeds.length > 0) {
      return editingLog.feeds.map((f) => ({
        feed_item_id: String(f.feed_item_id),
        quantity: String(f.quantity_kg),
        unit: 'kg',
      }));
    }
    if (editingLog) {
      return [
        {
          feed_item_id: findFeedItemIdByName(feedCatalog, editingLog.feed_type),
          quantity: String(editingLog.feed_kg),
          unit: 'kg',
        },
      ];
    }
    return [{ feed_item_id: getDefaultFeedItemId(feedCatalog), quantity: '', unit: 'bags' }];
  });
  const [eggsCollected, setEggsCollected] = useState<string>(
    editingLog ? String(editingLog.eggs_good + editingLog.eggs_broken) : ''
  );
  const [eggsBroken, setEggsBroken] = useState<string>(editingLog ? String(editingLog.eggs_broken) : '0');
  const [mortality, setMortality] = useState<string>(editingLog ? String(editingLog.mortality) : '0');
  const [culling, setCulling] = useState<string>(editingLog ? String(editingLog.culling ?? 0) : '0');

  const [eggsSold, setEggsSold] = useState<string>(
    editingLog && editingLog.eggs_sold > 0 ? String(editingLog.eggs_sold) : ''
  );
  const [saleRate, setSaleRate] = useState<string>(
    editingLog && editingLog.sale_rate > 0 ? String(editingLog.sale_rate) : ''
  );
  const [buyerName, setBuyerName] = useState<string>(editingLog?.buyer_name || '');

  const [vaccineDone, setVaccineDone] = useState<boolean>(editingLog ? Boolean(editingLog.vaccine_done) : false);
  const [vaccineScheduleId, setVaccineScheduleId] = useState<string>(
    editingLog?.vaccine_schedule_id ? String(editingLog.vaccine_schedule_id) : ''
  );
  const [vaccineName, setVaccineName] = useState<string>(editingLog?.vaccine_name || '');
  const [vaccineMethod, setVaccineMethod] = useState<string>(editingLog?.vaccine_method || 'Drinking Water');
  const [vaccineBatch, setVaccineBatch] = useState<string>(editingLog?.vaccine_batch || '');
  const [notes, setNotes] = useState<string>(editingLog?.notes || '');
  const [supervisorRemarks, setSupervisorRemarks] = useState<string>(editingLog?.supervisor_remarks || '');
  const [pendingPhotos, setPendingPhotos] = useState<PendingPhoto[]>([]);
  const [existingPhotos, setExistingPhotos] = useState<PhotoMeta[]>(editingLog?.photos || []);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (editingLog) {
      const s = sheds.find((sh) => sh.id === editingLog.shed_id);
      setShedId(editingLog.shed_id);
      setLogDate(editingLog.log_date);
      setOpeningBirds(
        editingLog.opening_birds != null
          ? String(editingLog.opening_birds)
          : s
          ? String(s.live_birds)
          : ''
      );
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
      setEggsCollected(String(editingLog.eggs_good + editingLog.eggs_broken));
      setEggsBroken(String(editingLog.eggs_broken));
      setMortality(String(editingLog.mortality));
      setCulling(String(editingLog.culling ?? 0));
      setEggsSold(editingLog.eggs_sold > 0 ? String(editingLog.eggs_sold) : '');
      setSaleRate(editingLog.sale_rate > 0 ? String(editingLog.sale_rate) : '');
      setBuyerName(editingLog.buyer_name || '');
      setVaccineDone(Boolean(editingLog.vaccine_done));
      setVaccineScheduleId(editingLog.vaccine_schedule_id ? String(editingLog.vaccine_schedule_id) : '');
      setVaccineName(editingLog.vaccine_name || '');
      setVaccineMethod(editingLog.vaccine_method || 'Drinking Water');
      setVaccineBatch(editingLog.vaccine_batch || '');
      setNotes(editingLog.notes || '');
      setSupervisorRemarks(editingLog.supervisor_remarks || '');
      setExistingPhotos(editingLog.photos || []);
      setPendingPhotos([]);
      setError('');
      setSuccessMsg('');
    } else if (initialShedId) {
      setShedId(initialShedId);
      const s = sheds.find((sh) => sh.id === initialShedId);
      if (s) setOpeningBirds(String(s.live_birds));
    }
  }, [editingLog, initialShedId, sheds, feedCatalog]);

  // Populate default feed item once catalog arrives (without overwriting user edits)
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
    setFeedRows((prev) => [...prev, { feed_item_id: nextId, quantity: '', unit: 'bags' }]);
  };

  const handleFeedRowChange = (index: number, field: keyof FeedRow, value: string) => {
    setFeedRows((prev) => prev.map((r, i) => (i === index ? { ...r, [field]: value } : r)));
  };

  const handleRemoveFeedRow = (index: number) => {
    setFeedRows((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)));
  };

  const handleShedChange = (newShedId: number) => {
    setShedId(newShedId);
    setVaccineScheduleId('');
    setVaccineName('');
    const s = sheds.find((sh) => sh.id === newShedId);
    if (s) setOpeningBirds(String(s.live_birds));
  };

  const shedPendingVaccines = vaccines.filter(
    (v) =>
      v.shed_id === shedId &&
      (v.status === 'scheduled' || (editingLog?.vaccine_schedule_id && v.id === editingLog.vaccine_schedule_id))
  );

  const dueSoonForShed = shedPendingVaccines.filter(
    (v) => v.computed_status === 'overdue' || v.computed_status === 'due_today'
  );

  const handleScheduleSelect = (val: string) => {
    setVaccineScheduleId(val);
    if (val) {
      const found = shedPendingVaccines.find((v) => String(v.id) === val);
      if (found) {
        setVaccineName(found.vaccine_name);
        setVaccineMethod(found.method);
      }
    }
  };

  // Automatic calculations matching farm prototype
  const selectedShed = sheds.find((s) => s.id === shedId);
  const openingNum = Math.max(0, Number(openingBirds || selectedShed?.live_birds || 0));
  const feedNum = Number(
    feedRows.reduce((sum, r) => sum + rowToKg(r), 0).toFixed(2)
  );
  const totalEggsNum = Math.max(0, Math.round(Number(eggsCollected || 0)));
  const brokenNum = Math.max(0, Math.round(Number(eggsBroken || 0)));
  const goodEggsNum = Math.max(0, totalEggsNum - brokenNum);
  const mortNum = Math.max(0, Math.round(Number(mortality || 0)));
  const cullNum = Math.max(0, Math.round(Number(culling || 0)));
  const closingBirdsNum = Math.max(0, openingNum - mortNum - cullNum);
  const soldNum = Math.max(0, Math.round(Number(eggsSold || 0)));
  const rateNum = Math.max(0, Number(saleRate || 0));
  const salesValueNum = soldNum * rateNum;
  const feedPerBirdG = openingNum > 0 ? (feedNum * 1000) / openingNum : 0;
  const eggProdPct = openingNum > 0 ? (totalEggsNum / openingNum) * 100 : 0;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setSubmitting(true);

    const validFeeds = feedRows
      .filter((r) => r.feed_item_id && rowToKg(r) > 0)
      .map((r) => ({ feed_item_id: Number(r.feed_item_id), quantity_kg: Number(rowToKg(r).toFixed(2)) }));

    const payload: Record<string, unknown> = {
      shed_id: shedId,
      log_date: logDate,
      opening_birds: openingNum,
      feed_kg: feedNum,
      feeds: validFeeds,
      eggs_good: goodEggsNum,
      eggs_broken: brokenNum,
      mortality: mortNum,
      culling: cullNum,
      vaccine_done: vaccineDone,
      vaccine_schedule_id: vaccineDone && vaccineScheduleId ? Number(vaccineScheduleId) : null,
      vaccine_name: vaccineDone ? vaccineName : '',
      vaccine_method: vaccineDone ? vaccineMethod : '',
      vaccine_batch: vaccineDone ? vaccineBatch : '',
    };

    if (isReviewer) {
      payload.eggs_sold = soldNum;
      payload.sale_rate = rateNum;
      payload.buyer_name = buyerName;
      payload.notes = notes;
      payload.supervisor_remarks = supervisorRemarks;
    }

    try {
      const res = editingLog
        ? await api.updateLog(editingLog.id, payload)
        : await api.createLog(payload);
      // Upload any attached mortality or feed photos
      for (const photo of pendingPhotos) {
        await api.uploadPhoto({
          entity_type: 'daily_log',
          entity_id: res.log.id,
          photo_kind: photo.photo_kind,
          data_url: photo.data_url,
          original_name: photo.original_name,
          caption: photo.caption,
        });
      }
      setSuccessMsg(editingLog ? t('logUpdatedMsg') : t('logSubmittedMsg'));
      if (!editingLog) {
        setFeedRows([{ feed_item_id: getDefaultFeedItemId(feedCatalog), quantity: '', unit: 'bags' }]);
        setEggsCollected('');
        setEggsBroken('0');
        setMortality('0');
        setCulling('0');
        setEggsSold('');
        setSaleRate('');
        setBuyerName('');
        setSupervisorRemarks('');
        setVaccineDone(false);
        setVaccineScheduleId('');
        setVaccineName('');
        setVaccineBatch('');
        setNotes('');
        setPendingPhotos([]);
        setExistingPhotos([]);
      } else {
        setPendingPhotos([]);
      }
      onSaved(res.log);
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
      {dueSoonForShed.length > 0 && !editingLog && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
          <div className="flex items-center gap-2 font-medium">
            <Syringe className="h-4 w-4 shrink-0 text-amber-700" />
            {t('vaccineScheduledFor', { code: selectedShed?.code || '' })}
          </div>
          <ul className="mt-1.5 space-y-1 pl-6 text-xs text-amber-800">
            {dueSoonForShed.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>{v.vaccine_name}</strong> ({tVaccineMethod(v.method)} ·{' '}
                  {v.computed_status === 'overdue'
                    ? t('overdueSince', { date: formatShortDate(v.due_date) })
                    : t('statusDueToday')}
                  )
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setVaccineDone(true);
                    handleScheduleSelect(String(v.id));
                  }}
                  className="rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                >
                  {t('markAsGiven')}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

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

      {/* Row 1: Shed, Date, Opening Live Birds */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">{t('shed')}</label>
          <select
            value={shedId}
            disabled={Boolean(editingLog)}
            onChange={(e) => handleShedChange(Number(e.target.value))}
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

        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">{t('openingLiveBirds')}</label>
          <input
            type="number"
            min="0"
            step="1"
            inputMode="numeric"
            value={openingBirds}
            onChange={(e) => setOpeningBirds(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
          />
        </div>
      </div>

      {/* Row 2: Feed Used — Multiple feed types (Bags or kg) + cumulative total */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-medium text-slate-900">{t('feedUsedSection')}</div>
          <div className="text-xs font-medium text-slate-600">
            {t('totalFeedLabel')}{' '}
            <strong className="tabular-nums text-emerald-700">
              {fmtNum(feedNum, 1)} {t('kg')}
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
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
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
                  required={idx === 0 && feedRows.length === 1}
                  min="0"
                  step="0.1"
                  inputMode="decimal"
                  value={row.quantity}
                  onChange={(e) => handleFeedRowChange(idx, 'quantity', e.target.value)}
                  placeholder={row.unit === 'bags' ? t('bagsPlaceholder') : t('feedPlaceholder')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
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
                    handleFeedRowChange(idx, 'unit', e.target.value as 'bags' | 'kg')
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                >
                  <option value="bags">{t('unitBags')}</option>
                  <option value="kg">{t('unitKg')}</option>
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

      {/* Row 3: Eggs Collected, Broken Eggs, Mortality, Culling */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">{t('eggsCollectedTotal')}</label>
          <input
            type="number"
            required
            min="0"
            step="1"
            inputMode="numeric"
            value={eggsCollected}
            onChange={(e) => setEggsCollected(e.target.value)}
            placeholder={t('goodEggsPlaceholder')}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">{t('brokenEggs')}</label>
          <input
            type="number"
            min="0"
            step="1"
            inputMode="numeric"
            value={eggsBroken}
            onChange={(e) => setEggsBroken(e.target.value)}
            placeholder="0"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">{t('mortalityLabel')}</label>
          <input
            type="number"
            min="0"
            step="1"
            inputMode="numeric"
            value={mortality}
            onChange={(e) => setMortality(e.target.value)}
            placeholder="0"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">{t('cullingLabel')}</label>
          <input
            type="number"
            min="0"
            step="1"
            inputMode="numeric"
            value={culling}
            onChange={(e) => setCulling(e.target.value)}
            placeholder="0"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
          />
        </div>
      </div>

      {/* Mortality Photo Proof (highlighted when mortality or culling > 0) */}
      <PhotoUploadField
        title={t('mortalityPhotos')}
        hint={t('mortalityPhotoHint')}
        photoKind="mortality"
        highlight={mortNum > 0 || cullNum > 0}
        pending={pendingPhotos.filter((p) => p.photo_kind === 'mortality')}
        existing={existingPhotos.filter((p) => p.photo_kind === 'mortality')}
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

      {/* Optional Egg Sales Today Section (Supervisor / Owner only) */}
      {isReviewer && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
          <div className="mb-3 text-sm font-medium text-slate-900">{t('eggSalesSection')}</div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('quantitySold')}</label>
              <input
                type="number"
                min="0"
                step="1"
                inputMode="numeric"
                value={eggsSold}
                onChange={(e) => setEggsSold(e.target.value)}
                placeholder="0"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('saleRatePerEgg')}</label>
              <input
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={saleRate}
                onChange={(e) => setSaleRate(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('buyerName')}</label>
              <input
                type="text"
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                placeholder={t('buyerPlaceholder')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
          </div>
        </div>
      )}

      {/* Vaccination Section */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
        <label className="flex cursor-pointer items-center gap-2.5">
          <input
            type="checkbox"
            checked={vaccineDone}
            onChange={(e) => setVaccineDone(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
          />
          <span className="text-sm font-medium text-slate-900">{t('vaccineDoneToday')}</span>
        </label>

        {vaccineDone && (
          <div className="mt-4 space-y-3 border-t border-slate-200 pt-3">
            {shedPendingVaccines.length > 0 && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  {t('linkScheduledVaccine')}
                </label>
                <select
                  value={vaccineScheduleId}
                  onChange={(e) => handleScheduleSelect(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  <option value="">{t('customVaccineOption')}</option>
                  {shedPendingVaccines.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.vaccine_name} ({t('dueShort', { date: formatShortDate(v.due_date) })} ·{' '}
                      {tVaccineMethod(v.method)})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  {t('vaccineName')} *
                </label>
                <input
                  type="text"
                  required={vaccineDone}
                  value={vaccineName}
                  onChange={(e) => setVaccineName(e.target.value)}
                  placeholder={t('vaccineNamePlaceholder')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">{t('method')}</label>
                <select
                  value={vaccineMethod}
                  onChange={(e) => setVaccineMethod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  {VACCINE_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {tVaccineMethod(m)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">{t('batchLotNo')}</label>
                <input
                  type="text"
                  value={vaccineBatch}
                  onChange={(e) => setVaccineBatch(e.target.value)}
                  placeholder={t('batchPlaceholder')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Notes & Supervisor Remarks (Supervisor / Owner only) */}
      {isReviewer && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">{t('notesLabel')}</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('notesPlaceholder')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">{t('supervisorRemarks')}</label>
            <textarea
              rows={2}
              value={supervisorRemarks}
              onChange={(e) => setSupervisorRemarks(e.target.value)}
              placeholder={t('notesPlaceholder')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>
        </div>
      )}

      {/* Automatic Calculation Summary Card (Supervisor / Owner only) */}
      {isReviewer && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
            <Calculator className="h-3.5 w-3.5 text-emerald-700" />
            {t('autoCalcTitle')}
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-5">
            <div>
              <div className="text-xs text-slate-500">{t('feedPerBirdCalc')}</div>
              <div className="font-semibold tabular-nums text-slate-900">
                {fmtNum(feedPerBirdG, 1)} g
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">{t('eggProdCalc')}</div>
              <div className="font-semibold tabular-nums text-emerald-700">
                {fmtNum(eggProdPct, 2)}%
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">{t('goodEggsAfterBreakage')}</div>
              <div className="font-semibold tabular-nums text-slate-900">
                {fmtNum(goodEggsNum)}{' '}
                <span className="text-xs font-normal text-slate-500">
                  ({(goodEggsNum / 30).toFixed(1)})
                </span>
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">{t('closingLiveBirds')}</div>
              <div className="font-semibold tabular-nums text-slate-900">
                {fmtNum(closingBirdsNum)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">{t('salesValueCalc')}</div>
              <div className="font-semibold tabular-nums text-slate-900">
                {fmtRupees(salesValueNum)}
              </div>
            </div>
          </div>
        </div>
      )}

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
          className="rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-emerald-800 disabled:opacity-60"
        >
          {submitting ? t('saving') : editingLog ? t('saveChanges') : t('submitDailyLog')}
        </button>
      </div>
    </form>
  );
}
