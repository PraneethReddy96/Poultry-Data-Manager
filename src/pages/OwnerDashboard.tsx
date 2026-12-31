import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Syringe,
  Warehouse,
  FileSpreadsheet,
  Users,
  Download,
  FileDown,
  AlertCircle,
  Trash2,
  Egg,
  Package,
  IndianRupee,
  Pill,
  Building2,
} from 'lucide-react';
import { api } from '../api';
import type {
  AnalyticsResponse,
  DailyLog,
  DailyRatesResponse,
  EggStockResponse,
  Farm,
  FeedBatchesResponse,
  FeedCategory,
  FeedStockResponse,
  MedicineLog,
  SalesResponse,
  Shed,
  User,
  VaccineSchedule,
} from '../types';
import { Layout, type NavItem } from '../components/Layout';
import { AnalyticsTab } from '../components/owner/AnalyticsTab';
import { DailyRatesProfitTab } from '../components/owner/DailyRatesProfitTab';
import { FarmsTab } from '../components/owner/FarmsTab';
import { VaccinesTab } from '../components/owner/VaccinesTab';
import { ShedsTab } from '../components/owner/ShedsTab';
import { UsersTab } from '../components/owner/UsersTab';
import { EggStockTab } from '../components/owner/EggStockTab';
import { FeedStockTab } from '../components/owner/FeedStockTab';
import { SalesRegisterTab } from '../components/owner/SalesRegisterTab';
import { MedicineRegisterTab } from '../components/owner/MedicineRegisterTab';
import { PhotoBadgeButton } from '../components/PhotoViewer';
import { fmtNum, fmtTons, formatShortDate, isNonLayingFlock, splitEggsToTrays, todayLocal } from '../utils/format';
import { exportPdfReport } from '../utils/exportPdfReport';
import { useI18n } from '../i18n/I18nContext';

interface OwnerDashboardProps {
  user: User;
  onLogout: () => void;
}

export function OwnerDashboard({ user, onLogout }: OwnerDashboardProps) {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState('analytics');
  const [from, setFrom] = useState(todayLocal());
  const [to, setTo] = useState(todayLocal());
  const [farmFilter, setFarmFilter] = useState('all');
  const [shedFilter, setShedFilter] = useState('all');

  const [farms, setFarms] = useState<Farm[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [dailyRates, setDailyRates] = useState<DailyRatesResponse | null>(null);
  const [sheds, setSheds] = useState<Shed[]>([]);
  const [vaccines, setVaccines] = useState<VaccineSchedule[]>([]);
  const [logs, setLogs] = useState<DailyLog[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [eggStock, setEggStock] = useState<EggStockResponse | null>(null);
  const [feedStock, setFeedStock] = useState<FeedStockResponse | null>(null);
  const [feedBatches, setFeedBatches] = useState<FeedBatchesResponse | null>(null);
  const [feedCatalog, setFeedCatalog] = useState<FeedCategory[]>([]);
  const [salesData, setSalesData] = useState<SalesResponse | null>(null);
  const [medicines, setMedicines] = useState<MedicineLog[]>([]);
  const [medTotalCost, setMedTotalCost] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const [farmRes, shedRes, analyticsRes, ratesRes, vacRes, logRes, userRes, eggRes, feedRes, batchRes, catRes, saleRes, medRes] =
        await Promise.all([
          api.getFarms(true),
          api.getSheds(true, farmFilter),
          api.getAnalytics({ from, to, shedId: shedFilter, farmId: farmFilter }),
          api.getDailyRates({ from, to, shedId: shedFilter, farmId: farmFilter }),
          api.getVaccines({ farmId: farmFilter }),
          api.getLogs({
            from,
            to,
            farmId: farmFilter,
            shedId: shedFilter,
            limit: 200,
          }),
          api.getUsers(),
          api.getEggStock(farmFilter),
          api.getFeedStock(farmFilter),
          api.getFeedBatches(farmFilter),
          api.getFeedCatalog(),
          api.getSales(farmFilter),
          api.getMedicines(shedFilter, farmFilter),
        ]);
      setFarms(farmRes.farms);
      setSheds(shedRes.sheds);
      setAnalytics(analyticsRes);
      setDailyRates(ratesRes);
      setVaccines(vacRes.vaccines);
      setLogs(logRes.logs);
      setUsers(userRes.users);
      setEggStock(eggRes);
      setFeedStock(feedRes);
      setFeedBatches(batchRes);
      setFeedCatalog(catRes.categories);
      setSalesData(saleRes);
      setMedicines(medRes.medicines);
      setMedTotalCost(medRes.total_cost);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('loading'));
    } finally {
      setLoading(false);
    }
  }, [from, to, farmFilter, shedFilter, t]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    const onFocus = () => loadAll();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [loadAll]);

  const activeSheds = sheds.filter((s) => s.status !== 'archived');
  const activeFarms = farms.filter((f) => f.active);
  const overdueVaccines = vaccines.filter((v) => v.computed_status === 'overdue').length;

  const handleExportPdf = () => {
    const selectedFarm = activeFarms.find((f) => String(f.id) === farmFilter);
    const selectedShed = activeSheds.find((s) => String(s.id) === shedFilter);
    exportPdfReport({
      farmLabel: selectedFarm ? `${selectedFarm.name} (${selectedFarm.code})` : t('allFarmsLabel'),
      shedLabel: selectedShed ? `${selectedShed.name} (${selectedShed.code})` : t('allSheds'),
      from,
      to,
      analytics,
      dailyRates,
      logs,
      feedTxns: feedStock?.transactions || [],
    });
  };

  const navItems: NavItem[] = [
    { id: 'analytics', label: t('ownerNavAnalytics'), icon: <BarChart3 className="h-4 w-4" /> },
    { id: 'farms', label: t('farmsNav', { count: activeFarms.length }), icon: <Building2 className="h-4 w-4" /> },
    { id: 'rates', label: t('dailyRatesNav'), icon: <IndianRupee className="h-4 w-4" /> },
    { id: 'feed-stock', label: t('ownerNavFeedStock'), icon: <Package className="h-4 w-4" /> },
    {
      id: 'logs',
      label: t('ownerNavLogs'),
      icon: <FileSpreadsheet className="h-4 w-4" />,
    },
    { id: 'sheds', label: t('ownerNavSheds', { count: activeSheds.length }), icon: <Warehouse className="h-4 w-4" /> },
    { id: 'egg-stock', label: t('ownerNavEggStock'), icon: <Egg className="h-4 w-4" /> },
    { id: 'sales', label: t('ownerNavSales'), icon: <IndianRupee className="h-4 w-4" /> },
    {
      id: 'vaccines',
      label: t('ownerNavVaccines'),
      icon: <Syringe className="h-4 w-4" />,
      badge: overdueVaccines,
    },
    { id: 'medicines', label: t('ownerNavMedicine'), icon: <Pill className="h-4 w-4" /> },
    { id: 'users', label: t('ownerNavUsersTwoRole'), icon: <Users className="h-4 w-4" /> },
  ];

  const titles: Record<string, { t: string; s: string }> = {
    analytics: { t: t('ownerTitleAnalytics'), s: t('ownerSubAnalytics') },
    farms: { t: t('farmsTitle'), s: t('farmsIntro') },
    rates: { t: t('dailyRatesTitle'), s: t('dailyRatesSub') },
    'egg-stock': { t: t('ownerTitleEggStock'), s: t('ownerSubEggStock') },
    'feed-stock': { t: t('ownerTitleFeedStock'), s: t('ownerSubFeedStock') },
    sales: { t: t('ownerTitleSales'), s: t('ownerSubSales') },
    vaccines: { t: t('ownerTitleVaccines'), s: t('ownerSubVaccines') },
    medicines: { t: t('ownerTitleMedicine'), s: t('ownerSubMedicine') },
    sheds: { t: t('ownerTitleSheds'), s: t('ownerSubSheds') },
    logs: { t: t('ownerTitleLogs'), s: t('ownerSubLogs') },
    users: { t: t('ownerNavUsersTwoRole'), s: t('usersTwoRoleIntro') },
  };

  return (
    <Layout
      user={user}
      title={titles[activeTab]?.t || t('owner')}
      subtitle={titles[activeTab]?.s}
      navItems={navItems}
      activeTab={activeTab}
      onTabChange={(id) => {
        setActiveTab(id);
        loadAll();
      }}
      onLogout={onLogout}
    >
      {error && (
        <div className="mb-4 flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </span>
          <button
            type="button"
            onClick={() => setError('')}
            className="text-xs font-medium underline"
          >
            {t('dismiss')}
          </button>
        </div>
      )}

      {activeTab !== 'farms' && activeTab !== 'users' && activeFarms.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
            <Building2 className="h-4 w-4 text-emerald-700" />
            <span>{t('viewingFarmLabel')}:</span>
          </div>
          <select
            value={farmFilter}
            onChange={(e) => {
              setFarmFilter(e.target.value);
              setShedFilter('all');
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 outline-none focus:border-emerald-600"
          >
            <option value="all">
              {t('allFarmsLabel')} ({activeFarms.length})
            </option>
            {activeFarms.map((f) => (
              <option key={f.id} value={String(f.id)}>
                {f.name} ({f.code})
              </option>
            ))}
          </select>
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          {t('loadingFarmData')}
        </div>
      ) : activeTab === 'analytics' ? (
        <AnalyticsTab
          analytics={analytics}
          sheds={activeSheds}
          from={from}
          to={to}
          shedFilter={shedFilter}
          onFromChange={setFrom}
          onToChange={setTo}
          onShedFilterChange={setShedFilter}
          onGoToVaccines={() => setActiveTab('vaccines')}
          onGoToLogs={() => setActiveTab('logs')}
          onGoToRates={() => setActiveTab('rates')}
          onExportPdf={handleExportPdf}
        />
      ) : activeTab === 'farms' ? (
        <FarmsTab
          farms={farms}
          onOpenFarm={(fid) => {
            setFarmFilter(String(fid));
            setShedFilter('all');
            setActiveTab('analytics');
          }}
          onManageSheds={(fid) => {
            setFarmFilter(String(fid));
            setShedFilter('all');
            setActiveTab('sheds');
          }}
          onRefresh={loadAll}
          onError={setError}
        />
      ) : activeTab === 'rates' ? (
        <DailyRatesProfitTab
          data={dailyRates}
          sheds={activeSheds}
          from={from}
          to={to}
          shedFilter={shedFilter}
          onFromChange={setFrom}
          onToChange={setTo}
          onShedFilterChange={setShedFilter}
          onRefresh={loadAll}
          onError={setError}
          onExportPdf={handleExportPdf}
        />
      ) : activeTab === 'egg-stock' ? (
        <EggStockTab data={eggStock} />
      ) : activeTab === 'feed-stock' ? (
        <FeedStockTab
          data={feedStock}
          batches={feedBatches}
          feedCatalog={feedCatalog}
          farmId={farmFilter !== 'all' ? Number(farmFilter) : undefined}
          canDelete
          onRefresh={loadAll}
          onError={setError}
        />
      ) : activeTab === 'sales' ? (
        <SalesRegisterTab
          data={salesData}
          sheds={activeSheds}
          farmId={farmFilter !== 'all' ? Number(farmFilter) : undefined}
          canDelete
          onRefresh={loadAll}
          onError={setError}
        />
      ) : activeTab === 'medicines' ? (
        <MedicineRegisterTab
          medicines={medicines}
          totalCost={medTotalCost}
          sheds={activeSheds}
          canDelete
          onRefresh={loadAll}
          onError={setError}
        />
      ) : activeTab === 'vaccines' ? (
        <VaccinesTab
          vaccines={vaccines}
          sheds={activeSheds}
          onRefresh={loadAll}
          onError={setError}
        />
      ) : activeTab === 'sheds' ? (
        <ShedsTab
          sheds={sheds}
          farms={farms}
          selectedFarmId={farmFilter}
          onRefresh={loadAll}
          onError={setError}
        />
      ) : activeTab === 'users' ? (
        <UsersTab
          users={users}
          farms={farms}
          sheds={activeSheds}
          currentUserId={user.id}
          currentUserRole="owner"
          onRefresh={loadAll}
          onError={setError}
        />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
              <select
                value={shedFilter}
                onChange={(e) => setShedFilter(e.target.value)}
                className="h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-emerald-600 sm:w-auto"
              >
                <option value="all">{t('allSheds')}</option>
                {activeSheds.map((s) => (
                  <option key={s.id} value={String(s.id)}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                <input
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  className="h-[38px] w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 text-sm outline-none focus:border-emerald-600 sm:w-auto"
                />
                <span className="hidden text-xs text-slate-400 sm:inline">{t('to')}</span>
                <input
                  type="date"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  className="h-[38px] w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 text-sm outline-none focus:border-emerald-600 sm:w-auto"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={api.getExportCsvUrl({
                  farmId: farmFilter,
                  shedId: shedFilter,
                  from,
                  to,
                })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-4 w-4" /> {t('exportCsv')}
              </a>
              <button
                type="button"
                onClick={handleExportPdf}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-800"
              >
                <FileDown className="h-4 w-4" /> {t('exportPdfReport')}
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">{t('date')}</th>
                    <th className="px-4 py-3">{t('shed')}</th>
                    <th className="px-4 py-3">{t('worker')}</th>
                    <th className="px-4 py-3 text-right">{t('feedKgCol')}</th>
                    <th className="px-4 py-3 text-right">{t('traysColShort')}</th>
                    <th className="px-4 py-3 text-right">{t('looseEggsCol')}</th>
                    <th className="px-4 py-3 text-right">{t('damagedEggsCol')}</th>
                    <th className="px-4 py-3 text-right">{t('totalGoodEggsCol')}</th>
                    <th className="px-4 py-3 text-right">{t('mortalityShort')}</th>
                    <th className="px-4 py-3">{t('vaccine')}</th>
                    <th className="px-4 py-3">{t('photosLabel')}</th>
                    <th className="px-4 py-3 text-right">{t('action')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {logs.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="px-4 py-8 text-center text-slate-500">
                        {t('noLogsFound')}
                      </td>
                    </tr>
                  ) : (
                    logs.map((log) => {
                      const shed = sheds.find((s) => s.id === log.shed_id);
                      const nonLaying = isNonLayingFlock(shed?.bird_type);
                      const sp = splitEggsToTrays(log.eggs_good);
                      return (
                        <tr key={log.id} className="hover:bg-slate-50/70">
                          <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                            {formatShortDate(log.log_date)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                            {log.shed_code}
                            {nonLaying && shed?.bird_type && (
                              <span className="ml-1.5 rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700">
                                {shed.bird_type}
                              </span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                            {log.submitted_by_name || t('none')}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                            {fmtTons(log.feed_kg)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-slate-900">
                            {nonLaying ? '—' : fmtNum(sp.trays)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-600">
                            {nonLaying ? '—' : sp.loose}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-rose-700">
                            {nonLaying ? '—' : fmtNum(log.eggs_broken)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                            {nonLaying ? '—' : fmtNum(log.eggs_good)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-slate-800">
                            {fmtNum(log.mortality)}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            {log.vaccine_done ? log.vaccine_name : t('none')}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <PhotoBadgeButton
                              photos={log.photos}
                              title={`${log.shed_code} (${formatShortDate(log.log_date)})`}
                              onDelete={async (photoId) => {
                                try {
                                  await api.deletePhoto(photoId);
                                  loadAll();
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : t('photoUploadFailed'));
                                }
                              }}
                            />
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={async () => {
                                if (
                                  !window.confirm(
                                    `Delete log for ${log.shed_code} on ${formatShortDate(log.log_date)}?`
                                  )
                                ) {
                                  return;
                                }
                                try {
                                  await api.deleteLog(log.id);
                                  loadAll();
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : t('logSaveFailed'));
                                }
                              }}
                              title={t('delete')}
                              className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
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
      )}
    </Layout>
  );
}
