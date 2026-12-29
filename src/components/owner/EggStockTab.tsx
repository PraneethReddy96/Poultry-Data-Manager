import type { EggStockResponse } from '../../types';
import { fmtCompactNum, fmtNum, formatShortDate, formatTraysAndEggs, splitEggsToTrays } from '../../utils/format';
import { useI18n } from '../../i18n/I18nContext';
import { KpiValue } from '../KpiValue';

interface EggStockTabProps {
  data: EggStockResponse | null;
}

export function EggStockTab({ data }: EggStockTabProps) {
  const { t } = useI18n();
  const s = data?.summary;
  const movements = data?.movements || [];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="min-w-0 overflow-hidden rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-emerald-800">{t('currentEggStock')}</div>
          <KpiValue
            exact={fmtNum(s?.current_stock_eggs ?? 0)}
            compact={fmtCompactNum(s?.current_stock_eggs ?? 0)}
            className="text-emerald-900"
          />
          <div className="mt-1 truncate text-[11px] font-medium text-emerald-700 tabular-nums sm:text-xs">
            {formatTraysAndEggs(s?.current_stock_eggs ?? 0, t('traysShort'), t('eggsWord'))}
          </div>
        </div>

        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('totalProducedGood')}</div>
          <KpiValue
            exact={fmtNum(s?.total_good_eggs ?? 0)}
            compact={fmtCompactNum(s?.total_good_eggs ?? 0)}
          />
          <div className="mt-1 truncate text-[11px] text-slate-500 tabular-nums sm:text-xs">
            {formatTraysAndEggs(s?.total_good_eggs ?? 0, t('traysShort'), t('eggsWord'))}
          </div>
        </div>

        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('totalSoldEggs')}</div>
          <KpiValue
            exact={fmtNum(s?.total_sold_eggs ?? 0)}
            compact={fmtCompactNum(s?.total_sold_eggs ?? 0)}
          />
          <div className="mt-1 truncate text-[11px] text-slate-500 tabular-nums sm:text-xs">
            {formatTraysAndEggs(s?.total_sold_eggs ?? 0, t('traysShort'), t('eggsWord'))}
          </div>
        </div>

        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('totalBrokenEggs')}</div>
          <KpiValue
            exact={fmtNum(s?.total_broken_eggs ?? 0)}
            compact={fmtCompactNum(s?.total_broken_eggs ?? 0)}
            className="text-amber-700"
          />
          <div className="mt-1 truncate text-[11px] text-slate-500 tabular-nums sm:text-xs">
            {formatTraysAndEggs(s?.total_broken_eggs ?? 0, t('traysShort'), t('eggsWord'))}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h3 className="text-sm font-semibold text-slate-900">{t('dailyEggMovement')}</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">{t('date')}</th>
                <th className="px-4 py-3 text-right">{t('traysColShort')}</th>
                <th className="px-4 py-3 text-right">{t('looseEggsCol')}</th>
                <th className="px-4 py-3 text-right">{t('damagedEggsCol')}</th>
                <th className="px-4 py-3 text-right">{t('totalGoodEggsCol')}</th>
                <th className="px-4 py-3 text-right">{t('totalSoldEggs')}</th>
                <th className="px-4 py-3 text-right">{t('netChange')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {movements.map((m) => {
                const sp = splitEggsToTrays(m.good_eggs);
                return (
                  <tr key={m.date} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                      {formatShortDate(m.date)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-slate-900">
                      {fmtNum(sp.trays)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-600">
                      {sp.loose}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-rose-700">
                      {fmtNum(m.broken_eggs)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-emerald-700">
                      +{fmtNum(m.good_eggs)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">
                      {m.sold_eggs > 0 ? `-${fmtNum(m.sold_eggs)}` : '0'}
                    </td>
                    <td
                      className={`whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums ${
                        m.net_change >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {m.net_change >= 0 ? `+${fmtNum(m.net_change)}` : fmtNum(m.net_change)}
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
