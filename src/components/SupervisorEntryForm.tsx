import { type FormEvent, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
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
  formatBirdAge,
  formatShortDate,
  formatTraysAndEggs,
  isNonLayingFlock,
  splitDaysToWeeksDays,
  splitEggsToTrays,
  todayLocal,
} from '../utils/format';
import { useI18n } from '../i18n/I18nContext';

type FeedUnit = 'kg' | 'tons';

interface FeedRow {
  feed_item_id: string;
  quantity: string;
  unit: FeedUnit;
}

function rowToKg(row: FeedRow): number {
  const q = Math.max(0, Number(row.quantity || 0));
  if (row.unit === 'tons') return q * KG_PER_TON;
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
  existingLogs?: DailyLog[];
  initialShedId?: number;
  editingLog?: DailyLog | null;
  readyFeedKg?: number;
  onSaved: () => void;
  onShedUpdated: () => void;
  onEditExisting?: (log: DailyLog) => void;
  onCancel?: () => void;
}

export function SupervisorEntryForm({
  sheds,
  feedCatalog,
  existingLogs = [],
  initialShedId,
  editingLog,
  readyFeedKg,
  onSaved,
  onShedUpdated,
  onEditExisting,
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

  // Egg count matrix:
  // Good Eggs = Trays × 30 + Loose Eggs
  // Total Eggs Collected = Good Eggs + Damaged Eggs
  // Total Good Eggs = Total Eggs Collected − Damaged Eggs
  const initGoodEggs = editingLog ? editingLog.eggs_good : 0;
  const initDamagedEggs = editingLog ? editingLog.eggs_broken : 0;
  const initSplit = splitEggsToTrays(initGoodEggs);
  const [traysStr, setTraysStr] = useState<string>(editingLog ? String(initSplit.trays) : '');
  const [looseEggsStr, setLooseEggsStr] = useState<string>(editingLog ? String(initSplit.loose) : '0');
  const [damageEggs, setDamageEggs] = useState<string>(editingLog ? String(initDamagedEggs) : '0');
  const [totalEggsStr, setTotalEggsStr] = useState<string>(
    editingLog ? String(initGoodEggs + initDamagedEggs) : ''
  );

  // Feed: 1-box daily mixed feed default + optional manual raw ingredients
  const [simpleFeedQty, setSimpleFeedQty] = useState<string>(
    editingLog && (editingLog.feeds || []).length === 0 && editingLog.feed_kg > 0
      ? String(editingLog.feed_kg)
      : ''
  );
  const [simpleFeedUnit, setSimpleFeedUnit] = useState<FeedUnit>('kg');
  const [useManualIngredients, setUseManualIngredients] = useState<boolean>(
    Boolean(editingLog && (editingLog.feeds || []).length > 0)
  );
  const [ingredientRows, setIngredientRows] = useState<FeedRow[]>([
    { feed_item_id: '', quantity: '', unit: 'kg' },
  ]);
  const [additiveRows, setAdditiveRows] = useState<FeedRow[]>([]);

  // Mortality (MANDATORY — starts blank on new entry) / Culling / Notes
  const [mortality, setMortality] = useState<string>(editingLog ? String(editingLog.mortality) : '');
  const [culling, setCulling] = useState<string>(editingLog ? String(editingLog.culling ?? 0) : '0');
  const [notes, setNotes] = useState<string>(editingLog?.notes || '');

  // Photos: egg trays + mortality
  const [pendingEggPhotos, setPendingEggPhotos] = useState<PendingPhoto[]>([]);
  const [existingEggPhotos, setExistingEggPhotos] = useState<PhotoMeta[]>([]);
  const [pendingMortalityPhotos, setPendingMortalityPhotos] = useState<PendingPhoto[]>([]);
  const [existingMortalityPhotos, setExistingMortalityPhotos] = useState<PhotoMeta[]>([]);

  // Bird age editor (Weeks + Days 0–6; both supervisor and owner can set/edit)
  const [showAgeEditor, setShowAgeEditor] = useState(false);
  const [ageWeeksInput, setAgeWeeksInput] = useState('');
  const [ageDaysInput, setAgeDaysInput] = useState('0');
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
      const sp = splitEggsToTrays(editingLog.eggs_good);
      setTraysStr(String(sp.trays));
      setLooseEggsStr(String(sp.loose));
      setDamageEggs(String(editingLog.eggs_broken));
      setTotalEggsStr(String(editingLog.eggs_good + editingLog.eggs_broken));

      const feeds = editingLog.feeds || [];
      const hasRawFeeds = feeds.length > 0;
      setUseManualIngredients(hasRawFeeds);
      setSimpleFeedQty(!hasRawFeeds && editingLog.feed_kg > 0 ? String(editingLog.feed_kg) : '');
      setSimpleFeedUnit('kg');
      const nextIng: FeedRow[] = [];
      const nextAdd: FeedRow[] = [];
      for (const f of feeds) {
        if (addIds.has(f.feed_item_id)) {
          nextAdd.push({
            feed_item_id: String(f.feed_item_id),
            quantity: String(f.quantity_kg),
            unit: 'kg',
          });
        } else {
          nextIng.push({
            feed_item_id: String(f.feed_item_id),
            quantity: String(f.quantity_kg),
            unit: 'kg',
          });
        }
      }
      if (nextIng.length === 0 && allIngredientFallback.length > 0 && ingIds.size >= 0) {
        nextIng.push({ feed_item_id: String(allIngredientFallback[0].id), quantity: '', unit: 'kg' });
      }
      setIngredientRows(nextIng.length > 0 ? nextIng : [{ feed_item_id: '', quantity: '', unit: 'kg' }]);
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

  // Two-way egg count math:
  // Good = Trays × 30 + Loose Eggs
  // Total Collected = Good + Damaged
  // Good = Total Collected − Damaged
  const handleTraysLooseOrDamagedChange = (
    nextTrays: string,
    nextLoose: string,
    nextDamaged: string
  ) => {
    setTraysStr(nextTrays);
    setLooseEggsStr(nextLoose);
    setDamageEggs(nextDamaged);
    if (nextTrays === '' && nextLoose === '' && nextDamaged === '') {
      setTotalEggsStr('');
      return;
    }
    const tr = Math.max(0, Math.round(Number(nextTrays) || 0));
    const lo = Math.max(0, Math.round(Number(nextLoose) || 0));
    const dmg = Math.max(0, Math.round(Number(nextDamaged) || 0));
    const totalCollected = tr * EGGS_PER_TRAY + lo + dmg;
    setTotalEggsStr(String(totalCollected));
  };

  const handleTotalEggsChange = (val: string) => {
    setTotalEggsStr(val);
    if (val === '') {
      setTraysStr('');
      setLooseEggsStr('0');
      return;
    }
    const totalCollected = Math.max(0, Math.round(Number(val) || 0));
    const dmg = Math.max(0, Math.round(Number(damageEggs) || 0));
    const good = Math.max(0, totalCollected - dmg);
    const sp = splitEggsToTrays(good);
    setTraysStr(String(sp.trays));
    setLooseEggsStr(String(sp.loose));
  };

  const selectedShed = sheds.find((s) => s.id === shedId);
  const hideEggs = isNonLayingFlock(selectedShed?.bird_type);
  const damageNum = hideEggs ? 0 : Math.max(0, Math.round(Number(damageEggs || 0)));
  const totalEggsNum = hideEggs ? 0 : Math.max(0, Math.round(Number(totalEggsStr || 0)));
  const goodEggsNum = hideEggs ? 0 : Math.max(0, totalEggsNum - damageNum);
  const mortNum = Math.max(0, Math.round(Number(mortality || 0)));
  const cullNum = Math.max(0, Math.round(Number(culling || 0)));

  const rawSimpleFeed = Math.max(0, Number(simpleFeedQty || 0));
  const simpleFeedKg = Number(
    (simpleFeedUnit === 'tons' ? rawSimpleFeed * KG_PER_TON : rawSimpleFeed).toFixed(3)
  );
  const manualFeedKg = Number(
    [...ingredientRows, ...additiveRows].reduce((sum, r) => sum + rowToKg(r), 0).toFixed(3)
  );
  const totalFeedKg = useManualIngredients ? manualFeedKg : simpleFeedKg;

  const pickNextUnused = (items: { id: number }[], current: FeedRow[]) => {
    const used = new Set(current.map((r) => r.feed_item_id));
    for (const it of items) {
      if (!used.has(String(it.id))) return String(it.id);
    }
    return items[0] ? String(items[0].id) : '';
  };

  const handleSaveAge = async () => {
    if (!selectedShed) return;
    if (ageWeeksInput === '' && ageDaysInput === '') return;
    const wk = Math.max(0, Math.round(Number(ageWeeksInput || 0)));
    const dy = Math.max(0, Math.round(Number(ageDaysInput || 0)));
    if (Number.isNaN(wk) || Number.isNaN(dy)) return;
    const ageDays = wk * 7 + dy;
    setAgeSaving(true);
    setError('');
    try {
      await api.setShedAge(selectedShed.id, ageDays, true);
      setShowAgeEditor(false);
      setAgeWeeksInput('');
      setAgeDaysInput('0');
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
    if (mortality.trim() === '' || Number(mortality) < 0 || Number.isNaN(Number(mortality))) {
      setError('Mortality is mandatory — please enter dead birds count (enter 0 if none).');
      return;
    }
    setSubmitting(true);

    const validFeeds = useManualIngredients
      ? [...ingredientRows, ...additiveRows]
          .filter((r) => r.feed_item_id && rowToKg(r) > 0)
          .map((r) => ({
            feed_item_id: Number(r.feed_item_id),
            quantity_kg: Number(rowToKg(r).toFixed(3)),
          }))
      : [];

    const payload = {
      shed_id: shedId,
      log_date: logDate,
      opening_birds: selectedShed?.live_birds ?? undefined,
      feed_kg: totalFeedKg,
      feed_mode: useManualIngredients ? 'auto' : 'mixed',
      feed_type: useManualIngredients ? undefined : 'Mixed Feed',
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
        setSimpleFeedQty('');
        setSimpleFeedUnit('kg');
        setUseManualIngredients(false);
        setIngredientRows([
          { feed_item_id: allIngredientFallback[0] ? String(allIngredientFallback[0].id) : '', quantity: '', unit: 'kg' },
        ]);
        setAdditiveRows([]);
        setMortality('');
        setCulling('0');
        setNotes('');
        setExistingEggPhotos([]);
        setExistingMortalityPhotos([]);
      }
      onSaved();
    } catch (err) {
      const apiErr = err as Error & { status?: number; payload?: { existingLogId?: number } };
      if (apiErr.status === 409) {
        // Sync live sheds/logs immediately so badges reflect server truth
        onShedUpdated();
      }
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

  const existingForSelection = !editingLog
    ? existingLogs.find((l) => l.shed_id === shedId && l.log_date === logDate) || null
    : null;

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {existingForSelection && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
          <span>
            Log already saved for <strong>{existingForSelection.shed_code}</strong> on{' '}
            <strong>{formatShortDate(existingForSelection.log_date)}</strong>.
          </span>
          {onEditExisting && (
            <button
              type="button"
              onClick={() => onEditExisting(existingForSelection)}
              className="rounded-md bg-amber-700 px-3 py-1 text-xs font-medium text-white hover:bg-amber-800"
            >
              {t('edit')}
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
          <span className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </span>
          {existingForSelection && onEditExisting && (
            <button
              type="button"
              onClick={() => {
                setError('');
                onEditExisting(existingForSelection);
              }}
              className="rounded-md bg-rose-700 px-3 py-1 text-xs font-medium text-white hover:bg-rose-800"
            >
              {t('edit')}
            </button>
          )}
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

        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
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
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 text-base font-semibold tabular-nums text-slate-900">
              {selectedShed ? formatBirdAge(selectedShed.age_days, t('weeksShort'), t('daysShort')) : '—'}{' '}
              {selectedShed && (
                <span className="text-xs font-normal text-slate-500">
                  ({selectedShed.age_days} {t('daysShort')})
                </span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {selectedShed && (
                <button
                  type="button"
                  onClick={() => {
                    if (!showAgeEditor) {
                      const sp = splitDaysToWeeksDays(selectedShed.age_days);
                      setAgeWeeksInput(String(sp.weeks));
                      setAgeDaysInput(String(sp.days));
                    }
                    setShowAgeEditor((v) => !v);
                  }}
                  className="inline-flex items-center rounded-md border border-emerald-200 bg-white px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                >
                  {selectedShed.age_set ? t('edit') : t('setAge')}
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
          {selectedShed?.is_culled && selectedShed.culled_date && (
            <div className="mt-0.5 text-[11px] text-rose-700">
              {t('culledOnDate', { date: formatShortDate(selectedShed.culled_date) })}
            </div>
          )}
        </div>
      </div>

      {/* Inline Bird Age Editor */}
      {showAgeEditor && selectedShed && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
          <div className="mb-2 text-xs font-semibold text-emerald-900">
            {t('setAgeTitle', { code: selectedShed.code })}
          </div>
          <p className="mb-3 text-xs text-slate-600">{t('setAgeHint')}</p>
          <div className="flex flex-wrap items-end gap-2.5">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                {t('weeksUnit')}
              </label>
              <input
                type="number"
                min="0"
                step="1"
                inputMode="numeric"
                value={ageWeeksInput}
                onChange={(e) => setAgeWeeksInput(e.target.value)}
                placeholder="e.g. 28"
                className="w-24 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm tabular-nums outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                {t('daysUnit')} (0–6)
              </label>
              <input
                type="number"
                min="0"
                max="6"
                step="1"
                inputMode="numeric"
                value={ageDaysInput}
                onChange={(e) => setAgeDaysInput(e.target.value)}
                placeholder="0–6"
                className="w-24 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm tabular-nums outline-none focus:border-emerald-600"
              />
            </div>
            <button
              type="button"
              disabled={ageSaving || (ageWeeksInput === '' && ageDaysInput === '')}
              onClick={handleSaveAge}
              className="h-[36px] rounded-lg bg-emerald-700 px-3.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              {t('saveAge')}
            </button>
            {(ageWeeksInput !== '' || ageDaysInput !== '') && (
              <span className="pb-2 text-xs font-medium text-emerald-800 tabular-nums">
                = {Math.max(0, Math.round(Number(ageWeeksInput || 0))) * 7 + Math.max(0, Math.round(Number(ageDaysInput || 0)))}{' '}
                {t('daysShort')}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Eggs Section (Hidden for Chick / Grower / Pullet sheds) */}
      {hideEggs ? (
        <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-sm text-sky-900">
          <strong>{selectedShed?.bird_type}</strong> flock — egg collection is not required for this shed. Please record <strong>Feed Used</strong> and <strong>Mortality</strong> below.
        </div>
      ) : (
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold text-slate-900">{t('eggsSectionTitle')}</div>
          <span className="text-xs text-slate-500">1 {t('trayWord')} = 30 {t('eggsWord')}</span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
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
              onChange={(e) => handleTraysLooseOrDamagedChange(e.target.value, looseEggsStr, damageEggs)}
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
              onChange={(e) => handleTraysLooseOrDamagedChange(traysStr, e.target.value, damageEggs)}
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
              onChange={(e) => handleTraysLooseOrDamagedChange(traysStr, looseEggsStr, e.target.value)}
              placeholder="0"
              className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>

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
              placeholder="e.g. 3010"
              className="h-[40px] w-full rounded-lg border border-slate-300 bg-slate-50 px-3 text-sm font-semibold tabular-nums outline-none focus:border-emerald-600 focus:bg-white focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>
        </div>

        {/* Total Good Eggs Collected Row */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
            Total Good Eggs Collected
          </span>
          <div className="flex items-baseline gap-2 tabular-nums">
            <span className="text-lg font-bold text-emerald-900">{fmtNum(goodEggsNum)}</span>
            {goodEggsNum > 0 && (
              <span className="text-xs font-medium text-emerald-700">
                ({formatTraysAndEggs(goodEggsNum, t('traysShort'), t('eggsWord'))})
              </span>
            )}
          </div>
        </div>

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
      )}

      {/* Feed Section: 1-box Mixed Feed default + optional raw ingredients */}
      <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold text-slate-900">
            {useManualIngredients ? t('feedIngredientsUsage') : 'Feed Used (Mixed Feed)'}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!useManualIngredients && readyFeedKg !== undefined && (
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
                  readyFeedKg >= 0
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-rose-200 bg-rose-50 text-rose-700'
                }`}
              >
                Ready Mixed Feed: {fmtTons(readyFeedKg)} {t('tons')}
              </span>
            )}
            <div className="text-xs font-medium text-slate-600 tabular-nums">
              {t('totalFeedLabel')}{' '}
              <strong className="text-emerald-700">
                {fmtTons(totalFeedKg)} {t('tons')}
              </strong>
              {totalFeedKg > 0 && (
                <span className="ml-1 text-slate-400">
                  ({fmtNum(totalFeedKg, totalFeedKg % 1 === 0 ? 0 : 1)} {t('kg')})
                </span>
              )}
            </div>
          </div>
        </div>

        {!useManualIngredients ? (
          <div className="rounded-lg border border-slate-200 bg-white p-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_140px]">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-600">
                  Feed Used Today
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.001"
                  inputMode="decimal"
                  value={simpleFeedQty}
                  onChange={(e) => setSimpleFeedQty(e.target.value)}
                  placeholder={simpleFeedUnit === 'tons' ? 'e.g. 0.5' : 'e.g. 500'}
                  className="h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-600">
                  Unit
                </label>
                <select
                  value={simpleFeedUnit}
                  onChange={(e) => setSimpleFeedUnit(e.target.value as FeedUnit)}
                  className="h-[42px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                >
                  <option value="kg">{t('unitKg')}</option>
                  <option value="tons">{t('unitTons')}</option>
                </select>
              </div>
            </div>
            {rawSimpleFeed > 0 && (
              <div className="mt-2 text-xs font-medium text-emerald-700 tabular-nums">
                {simpleFeedUnit === 'tons'
                  ? `= ${fmtNum(simpleFeedKg, 1)} ${t('kg')}`
                  : `= ${fmtTons(simpleFeedKg)} ${t('tons')}`}
              </div>
            )}
            <div className="mt-3 border-t border-slate-100 pt-2.5">
              <button
                type="button"
                onClick={() => setUseManualIngredients(true)}
                className="text-xs font-medium text-slate-500 underline-offset-2 hover:text-emerald-700 hover:underline"
              >
                Or enter raw ingredients manually (optional)
              </button>
            </div>
          </div>
        ) : (
          <>
            <div>
              <button
                type="button"
                onClick={() => setUseManualIngredients(false)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border-2 border-emerald-700 bg-emerald-700 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-800 sm:w-auto"
              >
                <ArrowLeft className="h-4 w-4 shrink-0" />
                Back to Mixed Feed (Simple Entry)
              </button>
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
                  placeholder={row.unit === 'tons' ? 'e.g. 0.5' : t('feedPlaceholder')}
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
                  <option value="kg">{t('unitKg')}</option>
                  <option value="tons">{t('unitTons')}</option>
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
                { feed_item_id: pickNextUnused(allIngredientFallback, prev), quantity: '', unit: 'kg' },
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
                      placeholder={row.unit === 'tons' ? 'e.g. 0.05' : 'e.g. 0.5'}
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
                      <option value="kg">{t('unitKg')}</option>
                      <option value="tons">{t('unitTons')}</option>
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
                  { feed_item_id: pickNextUnused(additiveItems, prev), quantity: '', unit: 'kg' },
                ])
              }
              className="inline-flex items-center gap-1 rounded-lg border border-dashed border-sky-300 bg-sky-50/40 px-3 py-1.5 text-xs font-medium text-sky-800 hover:bg-sky-50"
            >
              <Plus className="h-3.5 w-3.5" /> {t('addAdditiveBtn')}
            </button>
          </div>
        )}
          </>
        )}
      </div>

      {/* Mortality, Culling & Mortality Photos */}
      <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
        <div className="text-sm font-semibold text-slate-900">{t('mortalitySectionTitle')}</div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              {t('mortalityLabel')} <span className="text-rose-600">*</span>
            </label>
            <input
              type="number"
              required
              min="0"
              step="1"
              inputMode="numeric"
              value={mortality}
              onChange={(e) => setMortality(e.target.value)}
              placeholder="Enter 0 if none"
              className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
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
