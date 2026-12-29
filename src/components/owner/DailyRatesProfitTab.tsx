import { useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronUp, IndianRupee } from 'lucide-react';
import { api } from '../../api';
import type { DailyRatesResponse, Shed } from '../../types';
import { daysAgoLocal, fmtNum, fmtRupees, formatShortDate, formatTraysAndEggs, todayLocal } from '../../utils/format';
import { useI18n } from '../../i18n/I18nContext';
import { PhotoBadgeButton } from '../PhotoViewer';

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
}

interface RowDraft {
  eggRate: string;
  feedRate: string;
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
}: DailyRatesProfitTabProps) {
  const { t, tFeedType } = useI18n();
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({});
  const [savingDate, setSavingDate] = useState<string | null>(null);
  const [savedDate, setSavedDate] = useState<string | null>(null);

  const [showIngredients, setShowIngredients] = useState(false);
  const [itemDrafts, setItemDrafts] = useState<Record<number, string>>({});
  const [savingItemId, setSavingItemId] = useState<number | null>(null);

  const rows = data?.dailyRows || [];
  const ingredientRates = data?.ingredientRates || [];

  useEffect(() => {
    const next: Record<string, RowDraft> = {};
    for (const r of rows) {
      next[r.date] = {
        eggRate: r.saved_egg_rate != null ? String(r.saved_egg_rate) : String(r.effective_egg_rate || ''),
        feedRate: r.saved_feed_rate != null && r.saved_feed_rate > 0 ? String(r.saved_feed_rate) : '',
      };
    }
    setDrafts(next);
  }, [data]);

  useEffect(() => {
    const next: Record<number, string> = {};
    for (const ir of ingredientRates) {
      next[ir.feed_item_id] = ir.rate_per_kg > 0 ? String(ir.rate_per_kg) : '';
    }
    setItemDrafts(next);
  }, [data]);

  const computeLiveRow = (r: DailyRatesResponse['dailyRows'][number]) => {
    const d = drafts[r.date];
    const eggRate = d && d.eggRate !== '' ? Math.max(0, Number(d.eggRate)) : r.effective_egg_rate;
    const feedOverride = d && d.feedRate !== '' ? Math.max(0, Number(d.feedRate)) : 0;
    const revenue = Number((r.eggs_trays * eggRate).toFixed(2));
    const feedCost =
      feedOverride > 0 ? Number((r.feed_kg * feedOverride).toFixed(2)) : r.feed_cost;
    const profit = Number((revenue - feedCost).toFixed(2));
    return { eggRate, feedOverride, revenue, feedCost, profit };
  };

  const totals = rows.reduce(
    (acc, r) => {
      const live = computeLiveRow(r);
      acc.goodEggs += r.eggs_good;
      acc.feedKg += r.feed_kg;
      acc.revenue += live.revenue;
      acc.feedCost += live.feedCost;
      acc.profit += live.profit;
      return acc;
    },
    { goodEggs: 0, feedKg: 0, revenue: 0, feedCost: 0, profit: 0 }
  );

  const handleSaveRow = async (date: string) => {
    const d = drafts[date];
    if (!d) return;
    setSavingDate(date);
    try {
      await api.saveDailyRate(date, {
        egg_rate_per_tray: Math.max(0, Number(d.eggRate || 0)),
        feed_rate_per_kg: d.feedRate !== '' ? Math.max(0, Number(d.feedRate || 0)) : 0,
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

  const handleSaveIngredientRate = async (feedItemId: number) => {
    setSavingItemId(feedItemId);
    try {
      await api.saveFeedItemRate({
        feed_item_id: feedItemId,
        rate_per_kg: Math.max(0, Number(itemDrafts[feedItemId] || 0)),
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
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">{t('shed')}</label>
            <select
              value={shedFilter}
              onChange={(e) => onShedFilterChange(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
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
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">{t('from')}</label>
            <input
              type="date"
              value={from}
              onChange={(e) => onFromChange(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">{t('to')}</label>
            <input
              type="date"
              value={to}
              onChange={(e) => onToChange(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { label: '7D', days: 6 },
            { label: '14D', days: 13 },
            { label: '30D', days: 29 },
            { label: '90D', days: 89 },
          ].map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                onFromChange(daysAgoLocal(p.days));
                onToChange(todayLocal());
              }}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Profit Summary Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">{t('goodTraysKpi')}</div>
          <div className="mt-1 text-base font-semibold tabular-nums text-slate-900">
            {formatTraysAndEggs(totals.goodEggs, t('traysShort'), t('eggsWord'))}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
            ({fmtNum(totals.goodEggs)} {t('eggsWord')})
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">{t('feedUsed')}</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
            {fmtNum(totals.feedKg, 1)} <span className="text-xs font-normal text-slate-500">{t('kg')}</span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">{t('eggRevenueKpi')}</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
            {fmtRupees(totals.revenue)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">{t('feedCostKpi')}</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-amber-800">
            {fmtRupees(totals.feedCost)}
          </div>
        </div>
        <div
          className={`col-span-2 rounded-xl border p-4 lg:col-span-1 ${
            totals.profit >= 0
              ? 'border-emerald-200 bg-emerald-50/70'
              : 'border-rose-200 bg-rose-50/70'
          }`}
        >
          <div
            className={`text-xs font-medium ${
              totals.profit >= 0 ? 'text-emerald-800' : 'text-rose-800'
            }`}
          >
            {t('netProfitKpi')}
          </div>
          <div
            className={`mt-1 text-xl font-semibold tabular-nums ${
              totals.profit >= 0 ? 'text-emerald-900' : 'text-rose-900'
            }`}
          >
            {fmtRupees(totals.profit)}
          </div>
        </div>
      </div>

      {/* Collapsible Per-Ingredient Feed Rates */}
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
          <div className="grid grid-cols-1 gap-3 border-t border-slate-100 p-4 sm:grid-cols-2 lg:grid-cols-3">
            {ingredientRates.map((ir) => (
              <div
                key={ir.feed_item_id}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-slate-800">
                    {tFeedType(ir.item_name)}
                  </div>
                  <div className="truncate text-[10px] text-slate-500">{ir.category_name}</div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={itemDrafts[ir.feed_item_id] ?? ''}
                    onChange={(e) =>
                      setItemDrafts((prev) => ({ ...prev, [ir.feed_item_id]: e.target.value }))
                    }
                    placeholder="₹/kg"
                    className="w-20 rounded border border-slate-300 bg-white px-2 py-1 text-right text-xs tabular-nums outline-none focus:border-emerald-600"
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
                <th className="px-4 py-3">{t('date')}</th>
                <th className="px-4 py-3 text-right">{t('goodTraysCol')}</th>
                <th className="px-4 py-3">{t('trayPhotosCol')}</th>
                <th className="px-4 py-3 text-right">{t('damageEggs')}</th>
                <th className="px-4 py-3 text-right">{t('feedKgCol')}</th>
                <th className="px-4 py-3 text-right">{t('eggRateTrayCol')}</th>
                <th className="px-4 py-3 text-right">{t('feedRateKgCol')}</th>
                <th className="px-4 py-3 text-right">{t('eggRevenueKpi')}</th>
                <th className="px-4 py-3 text-right">{t('feedCostKpi')}</th>
                <th className="px-4 py-3 text-right">{t('dailyProfitCol')}</th>
                <th className="px-4 py-3 text-right">{t('action')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-slate-500">
                    {t('noLogsFound')}
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const d = drafts[r.date] || { eggRate: '', feedRate: '' };
                  const live = computeLiveRow(r);
                  const isSaved = savedDate === r.date;
                  return (
                    <tr key={r.date} className="hover:bg-slate-50/60">
                      <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                        {formatShortDate(r.date)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right text-xs font-medium tabular-nums text-slate-900">
                        <div>{formatTraysAndEggs(r.eggs_good, t('traysShort'), t('eggsWord'))}</div>
                        <div className="text-[10px] font-normal text-slate-400">
                          ({fmtNum(r.eggs_good)})
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <PhotoBadgeButton
                          photos={r.egg_photos}
                          title={`${t('eggTrayPhotosTitle')} (${formatShortDate(r.date)})`}
                        />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-500">
                        {fmtNum(r.eggs_broken)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="whitespace-nowrap font-medium tabular-nums text-slate-900">
                          {fmtNum(r.feed_kg, 1)}
                        </div>
                        {r.feeds.length > 0 && (
                          <div className="max-w-[180px] truncate text-[10px] text-slate-400">
                            {r.feeds.map((f) => `${tFeedType(f.item_name)} ${f.quantity_kg}`).join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 text-right">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={d.eggRate}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [r.date]: { ...d, eggRate: e.target.value },
                            }))
                          }
                          placeholder={String(r.effective_egg_rate || 0)}
                          className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-sm tabular-nums outline-none focus:border-emerald-600"
                        />
                        {live.eggRate > 0 && (
                          <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
                            {fmtRupees(live.eggRate / 30, 2)} / {t('eggSingular')}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 text-right">
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={d.feedRate}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [r.date]: { ...d, feedRate: e.target.value },
                            }))
                          }
                          placeholder={String(r.effective_feed_rate || 0)}
                          className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-sm tabular-nums outline-none focus:border-emerald-600"
                        />
                        {r.cost_source === 'ingredients' && d.feedRate === '' && (
                          <div className="text-[10px] text-slate-400">
                            {t('autoFromIngredients')}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-800">
                        {fmtRupees(live.revenue)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-amber-800">
                        {fmtRupees(live.feedCost)}
                      </td>
                      <td
                        className={`whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums ${
                          live.profit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {fmtRupees(live.profit)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 text-right">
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
