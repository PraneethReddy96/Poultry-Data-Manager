import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { AlertTriangle, Clock, Download, FileDown } from 'lucide-react';
import type { AnalyticsResponse, Shed } from '../../types';
import { daysAgoLocal, fmtCompactNum, fmtCompactRupees, fmtNum, fmtRupees, fmtTons, formatShortDate, formatTraysAndEggs, kgToTons, splitEggsToTrays, todayLocal } from '../../utils/format';
import { api } from '../../api';
import { useI18n } from '../../i18n/I18nContext';
import { KpiValue } from '../KpiValue';

interface AnalyticsTabProps {
  analytics: AnalyticsResponse | null;
  sheds: Shed[];
  from: string;
  to: string;
  shedFilter: string;
  onFromChange: (v: string) => void;
  onToChange: (v: string) => void;
  onShedFilterChange: (v: string) => void;
  onGoToVaccines: () => void;
  onGoToLogs: () => void;
  onGoToRates?: () => void;
  onExportPdf?: () => void;
}

const PRESETS = [
  { label: 'Today', days: 0 },
  { label: '7D', days: 6 },
  { label: '14D', days: 13 },
  { label: '30D', days: 29 },
  { label: '90D', days: 89 },
];

export function AnalyticsTab({
  analytics,
  sheds,
  from,
  to,
  shedFilter,
  onFromChange,
  onToChange,
  onShedFilterChange,
  onGoToVaccines,
  onGoToLogs,
  onGoToRates,
  onExportPdf,
}: AnalyticsTabProps) {
  const { t } = useI18n();
  const kpis = analytics?.kpis;
  const goodSplit = splitEggsToTrays(kpis?.goodEggs ?? 0);
  const totalCollected = (kpis?.goodEggs ?? 0) + (kpis?.brokenEggs ?? 0);
  const trendData = (analytics?.dailyTrend || []).map((d) => ({
    ...d,
    feed_tons: Number((d.feed_kg / 1000).toFixed(3)),
    label: formatShortDate(d.date),
  }));
  const compData = analytics?.shedComparison || [];

  const totalVaccines =
    (kpis?.vaccinesCompleted ?? 0) +
    (kpis?.vaccinesUpcoming ?? 0) +
    (kpis?.vaccinesOverdue ?? 0) +
    (kpis?.vaccinesDueToday ?? 0);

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
          {PRESETS.map((p) => {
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
          <a
            href={api.getBackupJsonUrl()}
            className="ml-1 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" /> {t('exportBackup')}
          </a>
          {onExportPdf && (
            <button
              type="button"
              onClick={onExportPdf}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
            >
              <FileDown className="h-3.5 w-3.5" /> {t('exportPdfReport')}
            </button>
          )}
        </div>
      </div>

      {/* Action Alerts */}
      {kpis && (kpis.vaccinesOverdue > 0 || kpis.missingToday > 0) && (
        <div className="flex flex-wrap gap-3">
          {kpis.vaccinesOverdue > 0 && (
            <button
              type="button"
              onClick={onGoToVaccines}
              className="inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-800 hover:bg-rose-100"
            >
              <AlertTriangle className="h-4 w-4 text-rose-600" />
              {t('overdueVaccinesAlert', {
                count: kpis.vaccinesOverdue,
                word: kpis.vaccinesOverdue === 1 ? t('vaccineSingular') : t('vaccinePlural'),
              })}
            </button>
          )}
          {kpis.missingToday > 0 && (
            <button
              type="button"
              onClick={onGoToLogs}
              className="inline-flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100"
            >
              <Clock className="h-4 w-4 text-amber-600" />
              {t('missingTodayAlert', {
                count: kpis.missingToday,
                word: kpis.missingToday === 1 ? t('shedSingular') : t('shedPlural'),
              })}
            </button>
          )}
        </div>
      )}

      {/* Egg Production KPI Cards (Separate for clarity) */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('traysColShort')}</div>
          <KpiValue exact={fmtNum(goodSplit.trays)} compact={fmtCompactNum(goodSplit.trays)} />
          <div className="mt-1 truncate text-[11px] text-slate-500 sm:text-xs">30 {t('eggsWord')} / {t('trayWord')}</div>
        </div>

        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('looseEggsCol')}</div>
          <KpiValue exact={fmtNum(goodSplit.loose)} />
          <div className="mt-1 truncate text-[11px] text-slate-500 sm:text-xs">0–29 {t('eggsWord')}</div>
        </div>

        <div className="min-w-0 overflow-hidden rounded-xl border border-rose-200 bg-rose-50/40 p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-rose-700">{t('damagedEggsCol')}</div>
          <KpiValue
            exact={fmtNum(kpis?.brokenEggs ?? 0)}
            compact={fmtCompactNum(kpis?.brokenEggs ?? 0)}
            className="text-rose-800"
          />
          <div className="mt-1 truncate text-[11px] text-rose-600 sm:text-xs">
            {t('brokenPctSub', { pct: kpis?.brokenPct ?? 0 })}
          </div>
        </div>

        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-300 bg-slate-50 p-3.5 sm:p-4">
          <div className="truncate text-xs font-semibold text-slate-700">Total Eggs Collected</div>
          <KpiValue
            exact={fmtNum(totalCollected)}
            compact={fmtCompactNum(totalCollected)}
            className="text-slate-900"
          />
          <div className="mt-1 truncate text-[11px] text-slate-500 sm:text-xs">
            Good + Damaged
          </div>
        </div>

        <div className="col-span-2 min-w-0 overflow-hidden rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 sm:p-4 lg:col-span-1">
          <div className="truncate text-xs font-medium text-emerald-800">{t('totalGoodEggsCol')}</div>
          <KpiValue
            exact={fmtNum(kpis?.goodEggs ?? 0)}
            compact={fmtCompactNum(kpis?.goodEggs ?? 0)}
            className="text-emerald-900"
          />
          <div className="mt-1 truncate text-[11px] text-emerald-700 sm:text-xs">
            {fmtNum(goodSplit.trays)} {t('traysShort')} + {goodSplit.loose} {t('eggsWord')}
          </div>
        </div>
      </div>

      {/* Flock & Feed KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('liveBirds')}</div>
          <KpiValue exact={fmtNum(kpis?.liveBirds ?? 0)} compact={fmtCompactNum(kpis?.liveBirds ?? 0)} />
          <div className="mt-1 truncate text-[11px] text-slate-500 sm:text-xs">
            {t('activeShedsSub', { count: kpis?.activeSheds ?? 0 })}
          </div>
        </div>

        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('avgLayRate')}</div>
          <KpiValue exact={`${fmtNum(kpis?.avgLayRatePct ?? 0, 1)}%`} className="text-emerald-700" />
          <div className="mt-1 truncate text-[11px] text-slate-500 sm:text-xs">{t('henDayAvg')}</div>
        </div>

        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('feedUsed')}</div>
          <KpiValue
            exact={fmtTons(kpis?.totalFeedKg ?? 0)}
            compact={fmtCompactNum(kgToTons(kpis?.totalFeedKg ?? 0))}
            unit={t('tons')}
          />
          <div className="mt-1 truncate text-[11px] text-slate-500 sm:text-xs">
            {t('gPerBirdDay', { val: fmtNum(kpis?.feedPerBirdGrams ?? 0, 1) })}
          </div>
        </div>

        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('feedEfficiency')}</div>
          <KpiValue exact={fmtNum(kpis?.feedPer100EggsKg ?? 0, 2)} unit={t('kg')} />
          <div className="mt-1 truncate text-[11px] text-slate-500 sm:text-xs">{t('per100Eggs')}</div>
        </div>

        <div className="col-span-2 min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 lg:col-span-1">
          <div className="truncate text-xs font-medium text-slate-500">{t('mortalityShort')}</div>
          <KpiValue
            exact={
              (kpis?.totalCulling ?? 0) > 0
                ? `${fmtNum(kpis?.totalMortality ?? 0)} (+${fmtNum(kpis?.totalCulling ?? 0)})`
                : fmtNum(kpis?.totalMortality ?? 0)
            }
          />
          <div className="mt-1 truncate text-[11px] text-slate-500 sm:text-xs">
            {t('pctOfFlock', { pct: fmtNum(kpis?.mortalityPct ?? 0, 2) })}
          </div>
        </div>
      </div>

      {/* Stock & Profit Summary Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="truncate text-xs font-medium text-slate-500">{t('eggRevenueKpi')}</div>
            {onGoToRates && (
              <button
                type="button"
                onClick={onGoToRates}
                className="shrink-0 text-xs font-medium text-emerald-700 hover:underline"
              >
                {t('dailyRatesNav')} →
              </button>
            )}
          </div>
          <KpiValue
            exact={fmtRupees(kpis?.totalEggRevenue ?? 0)}
            compact={fmtCompactRupees(kpis?.totalEggRevenue ?? 0)}
          />
          <div className="mt-0.5 truncate text-xs text-slate-500 tabular-nums">
            {formatTraysAndEggs(kpis?.goodEggs ?? 0, t('traysShort'), t('eggsWord'))} ·{' '}
            {fmtRupees(kpis?.latestEggRatePerTray ?? 0, 0)}/{t('trayWord')} (
            {fmtRupees((kpis?.latestEggRatePerTray ?? 0) / 30, 2)}/{t('eggSingular')})
          </div>
        </div>

        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('feedCostKpi')}</div>
          <KpiValue
            exact={fmtRupees(kpis?.totalFeedCost ?? 0)}
            compact={fmtCompactRupees(kpis?.totalFeedCost ?? 0)}
            className="text-amber-800"
          />
          <div className="mt-0.5 truncate text-xs text-slate-500">
            {fmtTons(kpis?.totalFeedKg ?? 0)} {t('tons')} · {t('feedStockBalance')}: {fmtTons(kpis?.currentFeedStockKg ?? 0)} {t('tons')}
          </div>
        </div>

        <div
          className={`min-w-0 overflow-hidden rounded-xl border p-4 ${
            (kpis?.totalProfit ?? 0) >= 0
              ? 'border-emerald-200 bg-emerald-50/70'
              : 'border-rose-200 bg-rose-50/70'
          }`}
        >
          <div
            className={`truncate text-xs font-medium ${
              (kpis?.totalProfit ?? 0) >= 0 ? 'text-emerald-800' : 'text-rose-800'
            }`}
          >
            {t('netProfitKpi')}
          </div>
          <KpiValue
            exact={fmtRupees(kpis?.totalProfit ?? 0)}
            compact={fmtCompactRupees(kpis?.totalProfit ?? 0)}
            className={(kpis?.totalProfit ?? 0) >= 0 ? 'text-emerald-900' : 'text-rose-900'}
          />
          <div className="mt-0.5 truncate text-xs text-slate-600">
            {t('avgPerDayProfit', { val: fmtRupees(kpis?.avgProfitPerDay ?? 0) })}
          </div>
        </div>
      </div>

      {/* Daily Profit Chart */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="mb-1 text-sm font-semibold text-slate-900">{t('chartProfitTitle')}</h3>
        <p className="mb-4 text-xs text-slate-500">{t('chartProfitSub')}</p>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={trendData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
              <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
              <Tooltip contentStyle={{ borderRadius: 8, borderColor: '#e2e8f0', fontSize: 12 }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="egg_revenue" name={t('eggRevenueKpi')} fill="#0284c7" radius={[4, 4, 0, 0]} />
              <Bar dataKey="feed_cost" name={t('feedCostKpi')} fill="#d97706" radius={[4, 4, 0, 0]} />
              <Bar dataKey="daily_profit" name={t('dailyProfitCol')} fill="#15803d" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-1 text-sm font-semibold text-slate-900">{t('chartEggTitle')}</h3>
          <p className="mb-4 text-xs text-slate-500">{t('chartEggSub')}</p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip contentStyle={{ borderRadius: 8, borderColor: '#e2e8f0', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Area
                  type="monotone"
                  dataKey="eggs_good"
                  name={t('goodEggsShort')}
                  stackId="1"
                  stroke="#15803d"
                  fill="#dcfce7"
                  strokeWidth={2}
                />
                <Area
                  type="monotone"
                  dataKey="eggs_broken"
                  name={t('brokenEggsShort')}
                  stackId="1"
                  stroke="#d97706"
                  fill="#fef3c7"
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-1 text-sm font-semibold text-slate-900">{t('chartFeedTitle')}</h3>
          <p className="mb-4 text-xs text-slate-500">{t('chartFeedSub')}</p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trendData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip contentStyle={{ borderRadius: 8, borderColor: '#e2e8f0', fontSize: 12 }} />
                <Bar dataKey="feed_tons" name={t('feedKgCol')} fill="#0369a1" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-1 text-sm font-semibold text-slate-900">{t('chartLayTitle')}</h3>
          <p className="mb-4 text-xs text-slate-500">{t('chartLaySub')}</p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trendData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11, fill: '#64748b' }} unit="%" />
                <Tooltip contentStyle={{ borderRadius: 8, borderColor: '#e2e8f0', fontSize: 12 }} />
                <Line
                  type="monotone"
                  dataKey="lay_rate_pct"
                  name={t('layRate')}
                  stroke="#15803d"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-1 text-sm font-semibold text-slate-900">{t('chartCompTitle')}</h3>
          <p className="mb-4 text-xs text-slate-500">{t('chartCompSub')}</p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={compData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="code" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748b' }} unit="%" />
                <Tooltip contentStyle={{ borderRadius: 8, borderColor: '#e2e8f0', fontSize: 12 }} />
                <Bar dataKey="lay_rate_pct" name={t('layRate')} fill="#15803d" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Vaccine Summary Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">{t('vaccineScheduleStatus')}</h3>
            <p className="text-xs text-slate-500">{t('vaccineScheduleSub')}</p>
          </div>
          <button
            type="button"
            onClick={onGoToVaccines}
            className="text-xs font-medium text-emerald-700 hover:underline"
          >
            {t('manageSchedule')}
          </button>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="min-w-0 overflow-hidden rounded-lg bg-emerald-50 p-3">
            <div className="truncate text-xs text-emerald-700">{t('statusCompleted')}</div>
            <div className="truncate text-lg font-semibold tabular-nums text-emerald-900 sm:text-xl">
              {fmtNum(kpis?.vaccinesCompleted ?? 0)}
            </div>
          </div>
          <div className="min-w-0 overflow-hidden rounded-lg bg-amber-50 p-3">
            <div className="truncate text-xs text-amber-700">{t('statusDueToday')}</div>
            <div className="truncate text-lg font-semibold tabular-nums text-amber-900 sm:text-xl">
              {fmtNum(kpis?.vaccinesDueToday ?? 0)}
            </div>
          </div>
          <div className="min-w-0 overflow-hidden rounded-lg bg-rose-50 p-3">
            <div className="truncate text-xs text-rose-700">{t('statusOverdue')}</div>
            <div className="truncate text-lg font-semibold tabular-nums text-rose-900 sm:text-xl">
              {fmtNum(kpis?.vaccinesOverdue ?? 0)}
            </div>
          </div>
          <div className="min-w-0 overflow-hidden rounded-lg bg-sky-50 p-3">
            <div className="truncate text-xs text-sky-700">{t('statusUpcoming')}</div>
            <div className="truncate text-lg font-semibold tabular-nums text-sky-900 sm:text-xl">
              {fmtNum(kpis?.vaccinesUpcoming ?? 0)}
            </div>
          </div>
        </div>
        {totalVaccines > 0 && (
          <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="bg-emerald-600"
              style={{ width: `${((kpis?.vaccinesCompleted ?? 0) / totalVaccines) * 100}%` }}
            />
            <div
              className="bg-amber-500"
              style={{ width: `${((kpis?.vaccinesDueToday ?? 0) / totalVaccines) * 100}%` }}
            />
            <div
              className="bg-rose-500"
              style={{ width: `${((kpis?.vaccinesOverdue ?? 0) / totalVaccines) * 100}%` }}
            />
            <div
              className="bg-sky-400"
              style={{ width: `${((kpis?.vaccinesUpcoming ?? 0) / totalVaccines) * 100}%` }}
            />
          </div>
        )}
      </div>

      {/* Farm-by-Farm Comparison (Owner Multi-Farm Overview) */}
      {(analytics?.farmComparison || []).length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4">
            <h3 className="text-sm font-semibold text-slate-900">{t('farmComparisonTitle')}</h3>
            <p className="mt-0.5 text-xs text-slate-500">{t('farmComparisonSub')}</p>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">{t('farmLabel')}</th>
                  <th className="px-4 py-3 text-right">{t('shedsCountLabel')}</th>
                  <th className="px-4 py-3 text-right">{t('liveBirds')}</th>
                  <th className="px-4 py-3 text-right">{t('traysColShort')}</th>
                  <th className="px-4 py-3 text-right">{t('looseEggsCol')}</th>
                  <th className="px-4 py-3 text-right">{t('damagedEggsCol')}</th>
                  <th className="px-4 py-3 text-right">{t('totalGoodEggsCol')}</th>
                  <th className="px-4 py-3 text-right">{t('feedKgCol')}</th>
                  <th className="px-4 py-3 text-right">{t('eggRevenueKpi')}</th>
                  <th className="px-4 py-3 text-right">{t('feedCostKpi')}</th>
                  <th className="px-4 py-3 text-right">{t('netProfitKpi')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(analytics?.farmComparison || []).map((f) => {
                  const goodEggs = Math.round(f.eggs_trays * 30);
                  const sp = splitEggsToTrays(goodEggs);
                  return (
                    <tr key={f.farm_id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="font-semibold text-slate-900">{f.name}</div>
                        <div className="text-xs text-slate-500">
                          {f.code}
                          {f.location ? ` · ${f.location}` : ''}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">
                        {f.shed_count}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">
                        {fmtNum(f.live_birds)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-slate-900">
                        {fmtNum(sp.trays)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-600">
                        {sp.loose}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-rose-700">
                        {fmtNum(f.damage_eggs)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                        {fmtNum(goodEggs)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">
                        {fmtTons(f.feed_kg)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-800">
                        {fmtRupees(f.egg_revenue)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-amber-800">
                        {fmtRupees(f.feed_cost)}
                      </td>
                      <td
                        className={`whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums ${
                          f.net_profit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {fmtRupees(f.net_profit)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Shed Performance Table */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h3 className="text-sm font-semibold text-slate-900">{t('shedPerfTitle')}</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">{t('shed')}</th>
                <th className="px-4 py-3 text-right">{t('liveBirds')}</th>
                <th className="px-4 py-3 text-right">{t('daysLogged')}</th>
                <th className="px-4 py-3 text-right">{t('traysColShort')}</th>
                <th className="px-4 py-3 text-right">{t('looseEggsCol')}</th>
                <th className="px-4 py-3 text-right">{t('damagedEggsCol')}</th>
                <th className="px-4 py-3 text-right">{t('totalGoodEggsCol')}</th>
                <th className="px-4 py-3 text-right">{t('layRate')}</th>
                <th className="px-4 py-3 text-right">{t('feedKgCol')}</th>
                <th className="px-4 py-3 text-right">{t('gPerBirdCol')}</th>
                <th className="px-4 py-3 text-right">{t('feedPer100Col')}</th>
                <th className="px-4 py-3 text-right">{t('mortalityShort')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {compData.map((row) => {
                const sp = splitEggsToTrays(row.eggs_good);
                return (
                  <tr key={row.shed_id} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-4 py-3">
                      <div className="font-semibold text-slate-900">{row.code}</div>
                      <div className="text-xs text-slate-500">{row.name}</div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      {fmtNum(row.live_birds)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-600">
                      {row.days_logged}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-slate-900">
                      {fmtNum(sp.trays)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-600">
                      {sp.loose}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-rose-700">
                      {fmtNum(row.eggs_broken)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                      {fmtNum(row.eggs_good)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums font-semibold text-emerald-700">
                      {fmtNum(row.lay_rate_pct, 1)}%
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      {fmtTons(row.feed_kg)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-600">
                      {fmtNum(row.feed_per_bird_g, 1)} g
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-600">
                      {fmtNum(row.feed_per_100_eggs_kg, 2)} {t('kg')}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      {fmtNum(row.mortality)}{' '}
                      <span className="text-xs text-slate-400">({fmtNum(row.mortality_pct, 2)}%)</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
