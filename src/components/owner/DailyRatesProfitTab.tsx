import { useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronUp, FileDown, IndianRupee } from 'lucide-react';
import { api } from '../../api';
import type { DailyRatesResponse, Shed } from '../../types';
import { KG_PER_TON, daysAgoLocal, fmtCompactNum, fmtCompactRupees, fmtNum, fmtRupees, fmtTons, formatShortDate, kgToTons, splitEggsToTrays, todayLocal } from '../../utils/format';
import { useI18n } from '../../i18n/I18nContext';
import { PhotoBadgeButton } from '../PhotoViewer';
import { KpiValue } from '../KpiValue';

interface DailyRatesProfitTabProps {
  data: DailyRatesResponse | null;
  sheds: Shed[];
  from: string;
  to: string;
  shedFilter: string;
  onFromChange: (v: string) => void;
  onToChange: (v: string) => void;
  onShedFilterChange: (v: string) => void;
  onRefresh: () => void;
  onError: (msg: string) => void;
  onExportPdf?: () => void;
}

interface RowDraft {
  eggRatePerEgg: string;
  eggRatePerTray: string;
  feedRate: string;
}

function fmtRateInput(val: number, decimals: number): string {
  if (!Number.isFinite(val) || val <= 0) return '';
  return String(Number(val.toFixed(decimals)));
}

export function DailyRatesProfitTab({
  data,
  sheds,
  from,
  to,
  shedFilter,
  onFromChange,
  onToChange,
  onShedFilterChange,
  onRefresh,
  onError,
  onExportPdf,
}: DailyRatesProfitTabProps) {
  const { t, tFeedType } = useI18n();
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({});
  const [savingDate, setSavingDate] = useState<string | null>(null);
  const [savedDate, setSavedDate] = useState<string | null>(null);

  const [quickDate, setQuickDate] = useState(todayLocal());
  const [quickEggRate, setQuickEggRate] = useState('');
  const [quickTrayRate, setQuickTrayRate] = useState('');
  const [quickFeedRate, setQuickFeedRate] = useState('');
  const [savingQuick, setSavingQuick] = useState(false);

  const [showIngredients, setShowIngredients] = useState(false);
  const [itemDrafts, setItemDrafts] = useState<Record<number, string>>({});
  const [savingItemId, setSavingItemId] = useState<number | null>(null);

  const rows = data?.dailyRows || [];
  const ingredientRates = data?.ingredientRates || [];

  useEffect(() => {
    const next: Record<string, RowDraft> = {};
    for (const r of rows) {
      const trayVal = r.saved_egg_rate != null ? r.saved_egg_rate : r.effective_egg_rate || 0;
      next[r.date] = {
        eggRatePerTray: trayVal > 0 ? fmtRateInput(trayVal, 2) : '',
        eggRatePerEgg: trayVal > 0 ? fmtRateInput(trayVal / 30, 2) : '',
        feedRate:
          r.saved_feed_rate != null && r.saved_feed_rate > 0
            ? fmtRateInput(r.saved_feed_rate * KG_PER_TON, 0)
            : '',
      };
    }
    setDrafts(next);
  }, [data]);

  useEffect(() => {
    const next: Record<number, string> = {};
    for (const ir of ingredientRates) {
      next[ir.feed_item_id] = ir.rate_per_kg > 0 ? fmtRateInput(ir.rate_per_kg * KG_PER_TON, 0) : '';
    }
    setItemDrafts(next);
  }, [data]);

  const computeLiveRow = (r: DailyRatesResponse['dailyRows'][number]) => {
    const d = drafts[r.date];
    const trayRate =
      d && d.eggRatePerTray !== '' ? Math.max(0, Number(d.eggRatePerTray)) : r.effective_egg_rate;
    const feedOverridePerTon = d && d.feedRate !== '' ? Math.max(0, Number(d.feedRate)) : 0;
    const revenue = Number((r.eggs_trays * trayRate).toFixed(2));
    const feedCost =
      feedOverridePerTon > 0 ? Number((kgToTons(r.feed_kg) * feedOverridePerTon).toFixed(2)) : r.feed_cost;
    const profit = Number((revenue - feedCost).toFixed(2));
    return { trayRate, feedOverride: feedOverridePerTon, revenue, feedCost, profit };
  };

  const totals = rows.reduce(
    (acc, r) => {
      const live = computeLiveRow(r);
      acc.goodEggs += r.eggs_good;
      acc.brokenEggs += r.eggs_broken;
      acc.feedKg += r.feed_kg;
      acc.revenue += live.revenue;
      acc.feedCost += live.feedCost;
      acc.profit += live.profit;
      return acc;
    },
    { goodEggs: 0, brokenEggs: 0, feedKg: 0, revenue: 0, feedCost: 0, profit: 0 }
  );

  const totalSplit = splitEggsToTrays(totals.goodEggs);
  const totalCollected = totals.goodEggs + totals.brokenEggs;

  const handleSaveRow = async (date: string) => {
    const d = drafts[date];
    if (!d) return;
    setSavingDate(date);
    try {
      await api.saveDailyRate(date, {
        egg_rate_per_tray: Math.max(0, Number(d.eggRatePerTray || 0)),
        feed_rate_per_kg:
          d.feedRate !== '' ? Math.max(0, Number((Number(d.feedRate || 0) / KG_PER_TON).toFixed(6))) : 0,
      });
      setSavedDate(date);
      setTimeout(() => setSavedDate((curr) => (curr === date ? null : curr)), 1800);
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    } finally {
      setSavingDate(null);
    }
  };

  const handleQuickSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickDate) return;
    setSavingQuick(true);
    try {
      await api.saveDailyRate(quickDate, {
        egg_rate_per_tray: Math.max(0, Number(quickTrayRate || 0)),
        feed_rate_per_kg:
          quickFeedRate !== '' ? Math.max(0, Number((Number(quickFeedRate || 0) / KG_PER_TON).toFixed(6))) : 0,
      });
      setSavedDate(quickDate);
      setTimeout(() => setSavedDate((curr) => (curr === quickDate ? null : curr)), 1800);
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    } finally {
      setSavingQuick(false);
    }
  };

  const handleSaveIngredientRate = async (feedItemId: number) => {
    setSavingItemId(feedItemId);
    try {
      await api.saveFeedItemRate({
        feed_item_id: feedItemId,
        rate_per_kg: Math.max(0, Number((Number(itemDrafts[feedItemId] || 0) / KG_PER_TON).toFixed(6))),
        rate_date: todayLocal(),
      });
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    } finally {
      setSavingItemId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Filter Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="grid grid-cols-1 gap-2.5 sm:flex sm:flex-wrap sm:items-end sm:gap-3">
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-medium text-slate-500">{t('shed')}</label>
            <select
              value={shedFilter}
              onChange={(e) => onShedFilterChange(e.target.value)}
              className="h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-emerald-600 sm:w-auto"
            >
              <option value="all">
                {t('allSheds')} ({sheds.length})
              </option>
              {sheds.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:flex sm:gap-3">
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-slate-500">{t('from')}</label>
              <input
                type="date"
                value={from}
                onChange={(e) => onFromChange(e.target.value)}
                className="h-[38px] w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 text-sm outline-none focus:border-emerald-600 sm:w-auto sm:px-3"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-slate-500">{t('to')}</label>
              <input
                type="date"
                value={to}
                onChange={(e) => onToChange(e.target.value)}
                className="h-[38px] w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 text-sm outline-none focus:border-emerald-600 sm:w-auto sm:px-3"
              />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { label: 'Today', days: 0 },
            { label: '7D', days: 6 },
            { label: '14D', days: 13 },
            { label: '30D', days: 29 },
            { label: '90D', days: 89 },
          ].map((p) => {
            const pFrom = daysAgoLocal(p.days);
            const isActive = from === pFrom && to === todayLocal();
            return (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  onFromChange(pFrom);
                  onToChange(todayLocal());
                }}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  isActive
                    ? 'border-emerald-600 bg-emerald-700 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {p.label}
              </button>
            );
          })}
          {onExportPdf && (
            <button
              type="button"
              onClick={onExportPdf}
              className="ml-1 inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
            >
              <FileDown className="h-3.5 w-3.5" /> {t('exportPdfReport')}
            </button>
          )}
        </div>
      </div>

      {/* Egg Summary Row (Separate cards) */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('traysColShort')}</div>
          <KpiValue exact={fmtNum(totalSplit.trays)} compact={fmtCompactNum(totalSplit.trays)} />
        </div>
        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('looseEggsCol')}</div>
          <KpiValue exact={fmtNum(totalSplit.loose)} />
        </div>
        <div className="min-w-0 overflow-hidden rounded-xl border border-rose-200 bg-rose-50/40 p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-rose-700">{t('damagedEggsCol')}</div>
          <KpiValue
            exact={fmtNum(totals.brokenEggs)}
            compact={fmtCompactNum(totals.brokenEggs)}
            className="text-rose-800"
          />
        </div>
        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-300 bg-slate-50 p-3.5 sm:p-4">
          <div className="truncate text-xs font-semibold text-slate-700">Total Eggs Collected</div>
          <KpiValue
            exact={fmtNum(totalCollected)}
            compact={fmtCompactNum(totalCollected)}
            className="text-slate-900"
          />
        </div>
        <div className="col-span-2 min-w-0 overflow-hidden rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 sm:p-4 lg:col-span-1">
          <div className="truncate text-xs font-medium text-emerald-800">{t('totalGoodEggsCol')}</div>
          <KpiValue
            exact={fmtNum(totals.goodEggs)}
            compact={fmtCompactNum(totals.goodEggs)}
            className="text-emerald-900"
          />
        </div>
      </div>

      {/* Profit Summary Row */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('feedUsed')}</div>
          <KpiValue
            exact={fmtTons(totals.feedKg)}
            compact={fmtCompactNum(kgToTons(totals.feedKg))}
            unit={t('tons')}
          />
        </div>
        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('eggRevenueKpi')}</div>
          <KpiValue exact={fmtRupees(totals.revenue)} compact={fmtCompactRupees(totals.revenue)} />
        </div>
        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('feedCostKpi')}</div>
          <KpiValue
            exact={fmtRupees(totals.feedCost)}
            compact={fmtCompactRupees(totals.feedCost)}
            className="text-amber-800"
          />
        </div>
        <div
          className={`min-w-0 overflow-hidden rounded-xl border p-3.5 sm:p-4 ${
            totals.profit >= 0
              ? 'border-emerald-200 bg-emerald-50/70'
              : 'border-rose-200 bg-rose-50/70'
          }`}
        >
          <div
            className={`truncate text-xs font-medium ${
              totals.profit >= 0 ? 'text-emerald-800' : 'text-rose-800'
            }`}
          >
            {t('netProfitKpi')}
          </div>
          <KpiValue
            exact={fmtRupees(totals.profit)}
            compact={fmtCompactRupees(totals.profit)}
            className={totals.profit >= 0 ? 'text-emerald-900' : 'text-rose-900'}
          />
        </div>
      </div>

      {/* Prominent Quick Set Rate Card (Two-way ₹/Egg <-> ₹/Tray) */}
      <form
        onSubmit={handleQuickSave}
        className="rounded-xl border-2 border-emerald-200 bg-white p-4 shadow-sm sm:p-5"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-emerald-900">{t('quickSetRatesTitle')}</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              {t('eggRatePerEggCol')} ↔ {t('eggRatePerTrayCol')} (1 {t('trayWord')} = 30 {t('eggsWord')})
            </p>
          </div>
          {data?.latestEggRate ? (
            <span className="max-w-full truncate rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 tabular-nums">
              {fmtRupees(data.latestEggRate / 30, 2)} / {t('eggSingular')} · {fmtRupees(data.latestEggRate, 0)} / {t('trayWord')}
            </span>
          ) : null}
        </div>
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-medium text-slate-600">{t('date')}</label>
            <input
              type="date"
              value={quickDate}
              onChange={(e) => setQuickDate(e.target.value)}
              required
              className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-emerald-600"
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-semibold text-slate-700">{t('eggRatePerEggCol')}</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={quickEggRate}
              onChange={(e) => {
                const raw = e.target.value;
                setQuickEggRate(raw);
                setQuickTrayRate(raw === '' ? '' : fmtRateInput(Number(raw) * 30, 2));
              }}
              placeholder={
                data?.latestEggRate ? fmtRateInput(data.latestEggRate / 30, 2) : 'e.g. 5.50'
              }
              className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-right text-sm font-medium tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-semibold text-slate-700">{t('eggRatePerTrayCol')}</label>
            <input
              type="number"
              min="0"
              step="0.5"
              value={quickTrayRate}
              onChange={(e) => {
                const raw = e.target.value;
                setQuickTrayRate(raw);
                setQuickEggRate(raw === '' ? '' : fmtRateInput(Number(raw) / 30, 2));
              }}
              placeholder={data?.latestEggRate ? fmtRateInput(data.latestEggRate, 2) : 'e.g. 165'}
              className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-right text-sm font-medium tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-medium text-slate-600">
              {t('feedRateKgCol')} <span className="font-normal text-slate-400">({t('optional')})</span>
            </label>
            <input
              type="number"
              min="0"
              step="1"
              value={quickFeedRate}
              onChange={(e) => setQuickFeedRate(e.target.value)}
              placeholder={data?.latestFeedRate ? fmtRateInput(data.latestFeedRate * KG_PER_TON, 0) : 'Auto'}
              className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-right text-sm tabular-nums outline-none focus:border-emerald-600"
            />
          </div>
          <button
            type="submit"
            disabled={savingQuick || (!quickTrayRate && !quickFeedRate)}
            className="h-[40px] w-full rounded-lg bg-emerald-700 px-5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {savingQuick ? t('saving') : t('applyToDate')}
          </button>
        </div>
      </form>

      {/* Collapsible Per-Ingredient Feed & Mineral Rates (Separate sections in exact order) */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <button
          type="button"
          onClick={() => setShowIngredients((v) => !v)}
          className="flex w-full items-center justify-between px-5 py-3.5 text-left hover:bg-slate-50"
        >
          <div className="flex items-center gap-2">
            <IndianRupee className="h-4 w-4 text-emerald-700" />
            <div>
              <div className="text-sm font-semibold text-slate-900">{t('ingredientRatesTitle')}</div>
              <div className="text-xs text-slate-500">{t('ingredientRatesSub')}</div>
            </div>
          </div>
          {showIngredients ? (
            <ChevronUp className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          )}
        </button>
        {showIngredients && (
          <div className="space-y-4 border-t border-slate-100 p-4">
            {Array.from(
              ingredientRates.reduce((map, ir) => {
                const list = map.get(ir.category_name) || [];
                list.push(ir);
                map.set(ir.category_name, list);
                return map;
              }, new Map<string, typeof ingredientRates>())
            ).map(([catName, items]) => (
              <div key={catName}>
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  {catName}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {items.map((ir) => (
                    <div
                      key={ir.feed_item_id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2"
                    >
                      <div className="min-w-0 truncate text-xs font-semibold text-slate-800">
                        {tFeedType(ir.item_name)}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={itemDrafts[ir.feed_item_id] ?? ''}
                          onChange={(e) =>
                            setItemDrafts((prev) => ({ ...prev, [ir.feed_item_id]: e.target.value }))
                          }
                          placeholder="₹/ton"
                          className="w-24 rounded border border-slate-300 bg-white px-2 py-1 text-right text-xs tabular-nums outline-none focus:border-emerald-600"
                        />
                        <button
                          type="button"
                          disabled={savingItemId === ir.feed_item_id}
                          onClick={() => handleSaveIngredientRate(ir.feed_item_id)}
                          className="rounded bg-emerald-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
                        >
                          {t('save')}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Main Inline Daily Data + Rates + Profit Table */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-slate-900">{t('dailyProfitTableTitle')}</h3>
          <p className="mt-0.5 text-xs text-slate-500">{t('dailyProfitTableSub')}</p>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-3">{t('date')}</th>
                <th className="px-3 py-3 text-right">{t('traysColShort')}</th>
                <th className="px-3 py-3 text-right">{t('looseEggsCol')}</th>
                <th className="px-3 py-3 text-right">{t('damagedEggsCol')}</th>
                <th className="px-3 py-3 text-right">{t('totalGoodEggsCol')}</th>
                <th className="px-3 py-3">{t('trayPhotosCol')}</th>
                <th className="px-3 py-3 text-right">{t('feedKgCol')}</th>
                <th className="px-3 py-3 text-right">{t('eggRatePerEggCol')}</th>
                <th className="px-3 py-3 text-right">{t('eggRatePerTrayCol')}</th>
                <th className="px-3 py-3 text-right">{t('feedRateKgCol')}</th>
                <th className="px-3 py-3 text-right">{t('eggRevenueKpi')}</th>
                <th className="px-3 py-3 text-right">{t('feedCostKpi')}</th>
                <th className="px-3 py-3 text-right">{t('dailyProfitCol')}</th>
                <th className="px-3 py-3 text-right">{t('action')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={14} className="px-4 py-8 text-center text-slate-500">
                    {t('noLogsFound')}
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const d = drafts[r.date] || { eggRatePerEgg: '', eggRatePerTray: '', feedRate: '' };
                  const live = computeLiveRow(r);
                  const isSaved = savedDate === r.date;
                  const sp = splitEggsToTrays(r.eggs_good);
                  return (
                    <tr key={r.date} className="hover:bg-slate-50/60">
                      <td className="whitespace-nowrap px-3 py-3 font-medium text-slate-900">
                        {formatShortDate(r.date)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-medium tabular-nums text-slate-900">
                        {fmtNum(sp.trays)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-slate-600">
                        {sp.loose}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-rose-700">
                        {fmtNum(r.eggs_broken)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-slate-900">
                        {fmtNum(r.eggs_good)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <PhotoBadgeButton
                          photos={r.egg_photos}
                          title={`${t('eggTrayPhotosTitle')} (${formatShortDate(r.date)})`}
                        />
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="whitespace-nowrap font-medium tabular-nums text-slate-900">
                          {fmtTons(r.feed_kg)}
                        </div>
                        {r.feeds.length > 0 && (
                          <div className="max-w-[160px] truncate text-[10px] text-slate-400">
                            {r.feeds
                              .map((f) => `${tFeedType(f.item_name)} ${fmtTons(f.quantity_kg)} ${t('tonsShort')}`)
                              .join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={d.eggRatePerEgg}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setDrafts((prev) => ({
                              ...prev,
                              [r.date]: {
                                ...d,
                                eggRatePerEgg: raw,
                                eggRatePerTray: raw === '' ? '' : fmtRateInput(Number(raw) * 30, 2),
                              },
                            }));
                          }}
                          placeholder={
                            r.effective_egg_rate ? fmtRateInput(r.effective_egg_rate / 30, 2) : '0'
                          }
                          className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-right text-sm tabular-nums outline-none focus:border-emerald-600"
                        />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={d.eggRatePerTray}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setDrafts((prev) => ({
                              ...prev,
                              [r.date]: {
                                ...d,
                                eggRatePerTray: raw,
                                eggRatePerEgg: raw === '' ? '' : fmtRateInput(Number(raw) / 30, 2),
                              },
                            }));
                          }}
                          placeholder={String(r.effective_egg_rate || 0)}
                          className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-right text-sm tabular-nums outline-none focus:border-emerald-600"
                        />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={d.feedRate}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [r.date]: { ...d, feedRate: e.target.value },
                            }))
                          }
                          placeholder={
                            r.effective_feed_rate ? fmtRateInput(r.effective_feed_rate * KG_PER_TON, 0) : '0'
                          }
                          className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-right text-sm tabular-nums outline-none focus:border-emerald-600"
                        />
                        {r.cost_source === 'ingredients' && d.feedRate === '' && (
                          <div className="text-[10px] text-slate-400">
                            {t('autoFromIngredients')}
                          </div>
                        )}
                        {r.cost_source === 'batch' && d.feedRate === '' && (
                          <div className="text-[10px] text-emerald-700">
                            Auto from mixed batch
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-slate-800">
                        {fmtRupees(live.revenue)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-amber-800">
                        {fmtRupees(live.feedCost)}
                      </td>
                      <td
                        className={`whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums ${
                          live.profit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {fmtRupees(live.profit)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        <button
                          type="button"
                          disabled={savingDate === r.date}
                          onClick={() => handleSaveRow(r.date)}
                          className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                            isSaved
                              ? 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-60'
                          }`}
                        >
                          {isSaved ? <Check className="h-3.5 w-3.5" /> : null}
                          {savingDate === r.date
                            ? t('saving')
                            : isSaved
                            ? t('savedShort')
                            : t('save')}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
