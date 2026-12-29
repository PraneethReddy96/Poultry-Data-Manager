import { type FormEvent, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Plus,
  Trash2,
  CalendarClock,
} from 'lucide-react';
import { api } from '../api';
import type { DailyLog, FeedCategory, PendingPhoto, PhotoMeta, Shed } from '../types';
import { PhotoUploadField } from './PhotoUploadField';
import {
  EGGS_PER_TRAY,
  KG_PER_TON,
  fmtNum,
  fmtTons,
  formatShortDate,
  formatTraysAndEggs,
  splitEggsToTrays,
  todayLocal,
} from '../utils/format';
import { useI18n } from '../i18n/I18nContext';

const BAG_50_KG = 50;
const BAG_25_KG = 25;

type FeedUnit = 'tons' | 'kg' | 'g' | 'bags25' | 'bags50';

interface FeedRow {
  feed_item_id: string;
  quantity: string;
  unit: FeedUnit;
}

function rowToKg(row: FeedRow): number {
  const q = Math.max(0, Number(row.quantity || 0));
  if (row.unit === 'tons') return q * KG_PER_TON;
  if (row.unit === 'bags50') return q * BAG_50_KG;
  if (row.unit === 'bags25') return q * BAG_25_KG;
  if (row.unit === 'g') return q / 1000;
  return q;
}

function getCategoryItems(catalog: FeedCategory[], targetName: string) {
  const found = catalog.find((c) => c.name.toLowerCase() === targetName.toLowerCase());
  return found?.items || [];
}

function getItemIdSet(items: { id: number }[]): Set<number> {
  return new Set(items.map((i) => i.id));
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

  const ingredientItems = getCategoryItems(feedCatalog, 'Feed Ingredients');
  const additiveItems = getCategoryItems(feedCatalog, 'Minerals & Additives');
  const allIngredientFallback =
    ingredientItems.length > 0 ? ingredientItems : feedCatalog.flatMap((c) => c.items);

  const [shedId, setShedId] = useState<number>(defaultShedId);
  const [logDate, setLogDate] = useState<string>(editingLog?.log_date ?? todayLocal());

  // Egg count matrix (Total Eggs <-> Trays + Loose Eggs synced)
  const initTotalEggs = editingLog ? editingLog.eggs_good + editingLog.eggs_broken : 0;
  const initSplit = splitEggsToTrays(initTotalEggs);
  const [totalEggsStr, setTotalEggsStr] = useState<string>(editingLog ? String(initTotalEggs) : '');
  const [traysStr, setTraysStr] = useState<string>(editingLog ? String(initSplit.trays) : '');
  const [looseEggsStr, setLooseEggsStr] = useState<string>(editingLog ? String(initSplit.loose) : '0');
  const [damageEggs, setDamageEggs] = useState<string>(editingLog ? String(editingLog.eggs_broken) : '0');

  // Feed stage + split rows (Feed Ingredients + Minerals & Additives)
  const [feedStage, setFeedStage] = useState<'layer' | 'grower'>(
    editingLog?.feed_stage === 'grower' ? 'grower' : 'layer'
  );
  const [ingredientRows, setIngredientRows] = useState<FeedRow[]>([
    { feed_item_id: '', quantity: '', unit: 'tons' },
  ]);
  const [additiveRows, setAdditiveRows] = useState<FeedRow[]>([]);

  // Mortality / Culling / Notes
  const [mortality, setMortality] = useState<string>(editingLog ? String(editingLog.mortality) : '0');
  const [culling, setCulling] = useState<string>(editingLog ? String(editingLog.culling ?? 0) : '0');
  const [notes, setNotes] = useState<string>(editingLog?.notes || '');

  // Photos: egg trays + mortality
  const [pendingEggPhotos, setPendingEggPhotos] = useState<PendingPhoto[]>([]);
  const [existingEggPhotos, setExistingEggPhotos] = useState<PhotoMeta[]>([]);
  const [pendingMortalityPhotos, setPendingMortalityPhotos] = useState<PendingPhoto[]>([]);
  const [existingMortalityPhotos, setExistingMortalityPhotos] = useState<PhotoMeta[]>([]);

  // One-time bird age editor (only when shed.age_set is false)
  const [showAgeEditor, setShowAgeEditor] = useState(false);
  const [ageInput, setAgeInput] = useState('');
  const [ageUnit, setAgeUnit] = useState<'days' | 'weeks'>('weeks');
  const [ageSaving, setAgeSaving] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Populate rows on edit or once catalog arrives
  useEffect(() => {
    const ingIds = getItemIdSet(ingredientItems);
    const addIds = getItemIdSet(additiveItems);

    if (editingLog) {
      setShedId(editingLog.shed_id);
      setLogDate(editingLog.log_date);
      const tot = editingLog.eggs_good + editingLog.eggs_broken;
      const sp = splitEggsToTrays(tot);
      setTotalEggsStr(String(tot));
      setTraysStr(String(sp.trays));
      setLooseEggsStr(String(sp.loose));
      setDamageEggs(String(editingLog.eggs_broken));
      setFeedStage(editingLog.feed_stage === 'grower' ? 'grower' : 'layer');

      const feeds = editingLog.feeds || [];
      const nextIng: FeedRow[] = [];
      const nextAdd: FeedRow[] = [];
      for (const f of feeds) {
        if (addIds.has(f.feed_item_id)) {
          nextAdd.push({
            feed_item_id: String(f.feed_item_id),
            quantity: f.quantity_kg < 1 ? String(Math.round(f.quantity_kg * 1000)) : String(f.quantity_kg),
            unit: f.quantity_kg < 1 ? 'g' : 'kg',
          });
        } else {
          nextIng.push({
            feed_item_id: String(f.feed_item_id),
            quantity: String(Number((f.quantity_kg / KG_PER_TON).toFixed(4))),
            unit: 'tons',
          });
        }
      }
      if (nextIng.length === 0 && allIngredientFallback.length > 0 && ingIds.size >= 0) {
        nextIng.push({ feed_item_id: String(allIngredientFallback[0].id), quantity: '', unit: 'tons' });
      }
      setIngredientRows(nextIng.length > 0 ? nextIng : [{ feed_item_id: '', quantity: '', unit: 'tons' }]);
      setAdditiveRows(nextAdd);

      setMortality(String(editingLog.mortality));
      setCulling(String(editingLog.culling ?? 0));
      setNotes(editingLog.notes || '');
      setExistingEggPhotos((editingLog.photos || []).filter((p) => p.photo_kind === 'egg_trays'));
      setExistingMortalityPhotos((editingLog.photos || []).filter((p) => p.photo_kind === 'mortality'));
      setPendingEggPhotos([]);
      setPendingMortalityPhotos([]);
      setError('');
      setSuccessMsg('');
    } else if (initialShedId) {
      setShedId(initialShedId);
    }
  }, [editingLog, initialShedId, feedCatalog]);

  // Default first ingredient row once catalog loads
  useEffect(() => {
    if (allIngredientFallback.length === 0) return;
    setIngredientRows((prev) => {
      if (prev.length === 1 && !prev[0].feed_item_id) {
        return [{ ...prev[0], feed_item_id: String(allIngredientFallback[0].id) }];
      }
      return prev;
    });
  }, [feedCatalog]);

  // Two-way egg count math handlers
  const handleTotalEggsChange = (val: string) => {
    setTotalEggsStr(val);
    if (val === '') {
      setTraysStr('');
      setLooseEggsStr('0');
      return;
    }
    const n = Math.max(0, Math.round(Number(val) || 0));
    const sp = splitEggsToTrays(n);
    setTraysStr(String(sp.trays));
    setLooseEggsStr(String(sp.loose));
  };

  const handleTraysOrLooseChange = (nextTrays: string, nextLoose: string) => {
    setTraysStr(nextTrays);
    setLooseEggsStr(nextLoose);
    if (nextTrays === '' && nextLoose === '') {
      setTotalEggsStr('');
      return;
    }
    const tr = Math.max(0, Math.round(Number(nextTrays) || 0));
    const lo = Math.max(0, Math.round(Number(nextLoose) || 0));
    const total = tr * EGGS_PER_TRAY + lo;
    setTotalEggsStr(String(total));
  };

  const selectedShed = sheds.find((s) => s.id === shedId);
  const totalEggsNum = Math.max(0, Math.round(Number(totalEggsStr || 0)));
  const damageNum = Math.max(0, Math.round(Number(damageEggs || 0)));
  const goodEggsNum = Math.max(0, totalEggsNum - damageNum);
  const mortNum = Math.max(0, Math.round(Number(mortality || 0)));
  const cullNum = Math.max(0, Math.round(Number(culling || 0)));

  const totalFeedKg = Number(
    [...ingredientRows, ...additiveRows].reduce((sum, r) => sum + rowToKg(r), 0).toFixed(3)
  );

  const pickNextUnused = (items: { id: number }[], current: FeedRow[]) => {
    const used = new Set(current.map((r) => r.feed_item_id));
    for (const it of items) {
      if (!used.has(String(it.id))) return String(it.id);
    }
    return items[0] ? String(items[0].id) : '';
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

    const validFeeds = [...ingredientRows, ...additiveRows]
      .filter((r) => r.feed_item_id && rowToKg(r) > 0)
      .map((r) => ({
        feed_item_id: Number(r.feed_item_id),
        quantity_kg: Number(rowToKg(r).toFixed(3)),
      }));

    const payload = {
      shed_id: shedId,
      log_date: logDate,
      opening_birds: selectedShed?.live_birds ?? undefined,
      feed_stage: feedStage,
      feed_kg: totalFeedKg,
      feeds: validFeeds,
      eggs_good: goodEggsNum,
      eggs_broken: damageNum,
      mortality: mortNum,
      culling: cullNum,
      notes,
    };

    try {
      const res = editingLog
        ? await api.updateLog(editingLog.id, payload)
        : await api.createLog(payload);
      if (res.log?.id) {
        for (const p of pendingEggPhotos) {
          await api.uploadPhoto({
            entity_type: 'daily_log',
            entity_id: res.log.id,
            photo_kind: 'egg_trays',
            data_url: p.data_url,
            original_name: p.original_name,
            caption: p.caption,
          });
        }
        for (const p of pendingMortalityPhotos) {
          await api.uploadPhoto({
            entity_type: 'daily_log',
            entity_id: res.log.id,
            photo_kind: 'mortality',
            data_url: p.data_url,
            original_name: p.original_name,
            caption: p.caption,
          });
        }
      }
      setSuccessMsg(editingLog ? t('logUpdatedMsg') : t('logSubmittedMsg'));
      setPendingEggPhotos([]);
      setPendingMortalityPhotos([]);
      if (!editingLog) {
        setTotalEggsStr('');
        setTraysStr('');
        setLooseEggsStr('0');
        setDamageEggs('0');
        setIngredientRows([
          { feed_item_id: allIngredientFallback[0] ? String(allIngredientFallback[0].id) : '', quantity: '', unit: 'tons' },
        ]);
        setAdditiveRows([]);
        setMortality('0');
        setCulling('0');
        setNotes('');
        setExistingEggPhotos([]);
        setExistingMortalityPhotos([]);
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
            className="h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 disabled:bg-slate-100"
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
            className="h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 disabled:bg-slate-100"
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
      {showAgeEditor && selectedShed && !selectedShed.age_set && (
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
          </div>
        </div>
      )}

      {/* Eggs Section: Two-way Total Eggs <-> Trays + Loose Eggs + Damage + Tray Photos */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold text-slate-900">{t('eggsSectionTitle')}</div>
          <span className="text-xs text-slate-500">1 {t('trayWord')} = 30 {t('eggsWord')}</span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">
              {t('totalEggsInputLabel')} *
            </label>
            <input
              type="number"
              required
              min="0"
              step="1"
              inputMode="numeric"
              value={totalEggsStr}
              onChange={(e) => handleTotalEggsChange(e.target.value)}
              placeholder="e.g. 3003"
              className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">
              {t('traysCountLabel')}
            </label>
            <input
              type="number"
              min="0"
              step="1"
              inputMode="numeric"
              value={traysStr}
              onChange={(e) => handleTraysOrLooseChange(e.target.value, looseEggsStr)}
              placeholder="e.g. 100"
              className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">
              {t('looseEggsLabel')}
            </label>
            <input
              type="number"
              min="0"
              step="1"
              inputMode="numeric"
              value={looseEggsStr}
              onChange={(e) => handleTraysOrLooseChange(traysStr, e.target.value)}
              placeholder="0–29"
              className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
            />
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
              className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>
        </div>

        {/* Live Tray Matrix Breakdown */}
        {totalEggsNum > 0 && (
          <div className="mt-3 grid grid-cols-1 gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs sm:grid-cols-3">
            <div>
              <span className="text-slate-500">{t('collectedMatrixLabel')}: </span>
              <strong className="tabular-nums text-slate-900">
                {formatTraysAndEggs(totalEggsNum, t('traysShort'), t('eggsWord'))}
              </strong>
              <span className="ml-1 text-slate-400 tabular-nums">({fmtNum(totalEggsNum)})</span>
            </div>
            <div>
              <span className="text-slate-500">{t('damageEggs')}: </span>
              <strong className="tabular-nums text-rose-700">
                {fmtNum(damageNum)} {t('eggsWord')}
              </strong>
            </div>
            <div>
              <span className="text-slate-500">{t('goodEggsShort')}: </span>
              <strong className="tabular-nums text-emerald-700">
                {formatTraysAndEggs(goodEggsNum, t('traysShort'), t('eggsWord'))}
              </strong>
              <span className="ml-1 text-slate-400 tabular-nums">({fmtNum(goodEggsNum)})</span>
            </div>
          </div>
        )}

        <div className="mt-4">
          <PhotoUploadField
            title={t('eggTrayPhotosTitle')}
            hint={t('eggTrayPhotosHint')}
            photoKind="egg_trays"
            highlight={totalEggsNum > 0 && pendingEggPhotos.length === 0 && existingEggPhotos.length === 0}
            pending={pendingEggPhotos}
            existing={existingEggPhotos}
            onAddPending={(p) => setPendingEggPhotos((prev) => [...prev, p])}
            onRemovePending={(id) => setPendingEggPhotos((prev) => prev.filter((p) => p.id !== id))}
            onCaptionChange={(id, caption) =>
              setPendingEggPhotos((prev) => prev.map((p) => (p.id === id ? { ...p, caption } : p)))
            }
            onDeleteExisting={async (photoId) => {
              try {
                await api.deletePhoto(photoId);
                setExistingEggPhotos((prev) => prev.filter((p) => p.id !== photoId));
              } catch (err) {
                setError(err instanceof Error ? err.message : t('photoUploadFailed'));
              }
            }}
            onError={setError}
          />
        </div>
      </div>

      {/* Feed Section: Grower / Layer + Feed Ingredients + Minerals & Additives */}
      <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-slate-900">{t('feedStageLabel')}:</span>
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
              {(['layer', 'grower'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setFeedStage(st)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    feedStage === st
                      ? 'bg-emerald-700 text-white'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {st === 'layer' ? t('layerFeedLabel') : t('growerFeedLabel')}
                </button>
              ))}
            </div>
          </div>
          <div className="text-xs font-medium text-slate-600">
            {t('totalFeedLabel')}{' '}
            <strong className="tabular-nums text-emerald-700">
              {fmtTons(totalFeedKg)} {t('tons')}
            </strong>
          </div>
        </div>

        {/* Feed Ingredients Dropdown Rows */}
        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <div className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
            {t('feedIngredientsGroup')}
          </div>
          <div className="space-y-2">
            {ingredientRows.map((row, idx) => (
              <div
                key={idx}
                className={`grid grid-cols-1 gap-2 ${
                  ingredientRows.length > 1
                    ? 'sm:grid-cols-[1fr_130px_130px_auto]'
                    : 'sm:grid-cols-[1fr_130px_130px]'
                }`}
              >
                <select
                  value={row.feed_item_id}
                  onChange={(e) =>
                    setIngredientRows((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, feed_item_id: e.target.value } : r))
                    )
                  }
                  className="h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-emerald-600"
                >
                  {allIngredientFallback.map((it) => (
                    <option key={it.id} value={String(it.id)}>
                      {tFeedType(it.name)}
                    </option>
                  ))}
                </select>

                <input
                  type="number"
                  min="0"
                  step="0.001"
                  inputMode="decimal"
                  value={row.quantity}
                  onChange={(e) =>
                    setIngredientRows((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r))
                    )
                  }
                  placeholder={
                    row.unit === 'tons'
                      ? 'e.g. 0.5'
                      : row.unit === 'bags25' || row.unit === 'bags50'
                      ? t('bagsPlaceholder')
                      : t('feedPlaceholder')
                  }
                  className="h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm tabular-nums outline-none focus:border-emerald-600"
                />

                <select
                  value={row.unit}
                  onChange={(e) =>
                    setIngredientRows((prev) =>
                      prev.map((r, i) =>
                        i === idx ? { ...r, unit: e.target.value as FeedUnit } : r
                      )
                    )
                  }
                  className="h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm outline-none focus:border-emerald-600"
                >
                  <option value="tons">{t('unitTons')}</option>
                  <option value="kg">{t('unitKg')}</option>
                  <option value="bags25">{t('unitBags25')}</option>
                  <option value="bags50">{t('unitBags')}</option>
                  <option value="g">{t('unitGrams')}</option>
                </select>

                {ingredientRows.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setIngredientRows((prev) => prev.filter((_, i) => i !== idx))
                    }
                    title={t('removeRow')}
                    className="inline-flex h-[38px] items-center justify-center rounded-lg border border-slate-200 px-2.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() =>
              setIngredientRows((prev) => [
                ...prev,
                { feed_item_id: pickNextUnused(allIngredientFallback, prev), quantity: '', unit: 'tons' },
              ])
            }
            className="mt-2.5 inline-flex items-center gap-1 rounded-lg border border-dashed border-emerald-300 bg-emerald-50/40 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
          >
            <Plus className="h-3.5 w-3.5" /> {t('addIngredientBtn')}
          </button>
        </div>

        {/* Minerals & Additives Dropdown Rows */}
        {additiveItems.length > 0 && (
          <div className="rounded-lg border border-slate-200 bg-white p-3.5">
            <div className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
              {t('mineralsAdditivesGroup')}
            </div>
            {additiveRows.length > 0 && (
              <div className="mb-2.5 space-y-2">
                {additiveRows.map((row, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_130px_130px_auto]"
                  >
                    <select
                      value={row.feed_item_id}
                      onChange={(e) =>
                        setAdditiveRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, feed_item_id: e.target.value } : r))
                        )
                      }
                      className="h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-emerald-600"
                    >
                      {additiveItems.map((it) => (
                        <option key={it.id} value={String(it.id)}>
                          {tFeedType(it.name)}
                        </option>
                      ))}
                    </select>

                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      value={row.quantity}
                      onChange={(e) =>
                        setAdditiveRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r))
                        )
                      }
                      placeholder="0"
                      className="h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm tabular-nums outline-none focus:border-emerald-600"
                    />

                    <select
                      value={row.unit}
                      onChange={(e) =>
                        setAdditiveRows((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, unit: e.target.value as FeedUnit } : r
                          )
                        )
                      }
                      className="h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm outline-none focus:border-emerald-600"
                    >
                      <option value="g">{t('unitGrams')}</option>
                      <option value="kg">{t('unitKg')}</option>
                      <option value="tons">{t('unitTons')}</option>
                      <option value="bags25">{t('unitBags25')}</option>
                      <option value="bags50">{t('unitBags')}</option>
                    </select>

                    <button
                      type="button"
                      onClick={() =>
                        setAdditiveRows((prev) => prev.filter((_, i) => i !== idx))
                      }
                      title={t('removeRow')}
                      className="inline-flex h-[38px] items-center justify-center rounded-lg border border-slate-200 px-2.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() =>
                setAdditiveRows((prev) => [
                  ...prev,
                  { feed_item_id: pickNextUnused(additiveItems, prev), quantity: '', unit: 'g' },
                ])
              }
              className="inline-flex items-center gap-1 rounded-lg border border-dashed border-sky-300 bg-sky-50/40 px-3 py-1.5 text-xs font-medium text-sky-800 hover:bg-sky-50"
            >
              <Plus className="h-3.5 w-3.5" /> {t('addAdditiveBtn')}
            </button>
          </div>
        )}
      </div>

      {/* Mortality, Culling & Mortality Photos */}
      <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
        <div className="text-sm font-semibold text-slate-900">{t('mortalitySectionTitle')}</div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">
              {t('mortalityLabel')}
            </label>
            <input
              type="number"
              min="0"
              step="1"
              inputMode="numeric"
              value={mortality}
              onChange={(e) => setMortality(e.target.value)}
              className="h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">
              {t('cullingLabel')}
            </label>
            <input
              type="number"
              min="0"
              step="1"
              inputMode="numeric"
              value={culling}
              onChange={(e) => setCulling(e.target.value)}
              className="h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">{t('notes')}</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('notesPlaceholder')}
              className="h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>
        </div>

        <PhotoUploadField
          title={t('mortalityPhotos')}
          hint={t('mortalityPhotoHint')}
          photoKind="mortality"
          highlight={mortNum > 0 || cullNum > 0}
          pending={pendingMortalityPhotos}
          existing={existingMortalityPhotos}
          onAddPending={(p) => setPendingMortalityPhotos((prev) => [...prev, p])}
          onRemovePending={(id) =>
            setPendingMortalityPhotos((prev) => prev.filter((p) => p.id !== id))
          }
          onCaptionChange={(id, caption) =>
            setPendingMortalityPhotos((prev) =>
              prev.map((p) => (p.id === id ? { ...p, caption } : p))
            )
          }
          onDeleteExisting={async (photoId) => {
            try {
              await api.deletePhoto(photoId);
              setExistingMortalityPhotos((prev) => prev.filter((p) => p.id !== photoId));
            } catch (err) {
              setError(err instanceof Error ? err.message : t('photoUploadFailed'));
            }
          }}
          onError={setError}
        />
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
