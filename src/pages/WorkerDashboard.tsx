import { useCallback, useEffect, useState } from 'react';
import { ClipboardPlus, History, Syringe, Pencil, CheckCircle2, Truck } from 'lucide-react';
import { api } from '../api';
import type { DailyLog, FeedCategory, Shed, User, VaccineSchedule } from '../types';
import { Layout, type NavItem } from '../components/Layout';
import { DailyLogForm } from '../components/DailyLogForm';
import { FeedLoadForm } from '../components/FeedLoadForm';
import { LogStatusBadge, VaccineStatusBadge } from '../components/StatusBadge';
import { fmtNum, formatShortDate } from '../utils/format';
import { useI18n } from '../i18n/I18nContext';

interface WorkerFeedLoadRow {
  id: number;
  txn_date: string;
  feed_type: string;
  item_name: string;
  category_name: string;
  quantity_kg: number;
  supplier: string;
  notes: string;
  photo_count: number;
}

interface WorkerDashboardProps {
  user: User;
  onLogout: () => void;
}

export function WorkerDashboard({ user, onLogout }: WorkerDashboardProps) {
  const { t, tFeedType, tVaccineMethod } = useI18n();
  const [activeTab, setActiveTab] = useState('entry');
  const [sheds, setSheds] = useState<Shed[]>([]);
  const [logs, setLogs] = useState<DailyLog[]>([]);
  const [vaccines, setVaccines] = useState<VaccineSchedule[]>([]);
  const [feedCatalog, setFeedCatalog] = useState<FeedCategory[]>([]);
  const [myFeedLoads, setMyFeedLoads] = useState<WorkerFeedLoadRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editingLog, setEditingLog] = useState<DailyLog | null>(null);
  const [selectedShedForEntry, setSelectedShedForEntry] = useState<number | undefined>(undefined);

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const [shedRes, logRes, vacRes, catRes, loadsRes] = await Promise.all([
        api.getSheds(),
        api.getLogs({ limit: 40 }),
        api.getVaccines(),
        api.getFeedCatalog(),
        api.getMyFeedLoads(),
      ]);
      setSheds(shedRes.sheds);
      setLogs(logRes.logs);
      setVaccines(vacRes.vaccines);
      setFeedCatalog(catRes.categories);
      setMyFeedLoads(loadsRes.loads);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('loading'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const upcomingVaccines = vaccines.filter((v) => v.status === 'scheduled');
  const dueVacCount = upcomingVaccines.filter(
    (v) => v.computed_status === 'overdue' || v.computed_status === 'due_today'
  ).length;

  const navItems: NavItem[] = [
    { id: 'entry', label: t('workerNavEntry'), icon: <ClipboardPlus className="h-4 w-4" /> },
    { id: 'feed-load', label: t('feedLoadNav'), icon: <Truck className="h-4 w-4" /> },
    {
      id: 'history',
      label: t('workerNavHistory'),
      icon: <History className="h-4 w-4" />,
    },
    {
      id: 'vaccines',
      label: t('workerNavVaccines'),
      icon: <Syringe className="h-4 w-4" />,
      badge: dueVacCount,
    },
  ];

  const handleSaved = () => {
    setEditingLog(null);
    loadAll();
  };

  return (
    <Layout
      user={user}
      title={
        activeTab === 'entry'
          ? t('workerTitleEntry')
          : activeTab === 'feed-load'
          ? t('feedLoadTitle')
          : activeTab === 'history'
          ? t('workerTitleHistory')
          : t('workerTitleVaccines')
      }
      subtitle={activeTab === 'feed-load' ? t('feedLoadSubtitle') : t('allActiveSheds')}
      navItems={navItems}
      activeTab={activeTab}
      onTabChange={(id) => {
        setActiveTab(id);
        setEditingLog(null);
      }}
      onLogout={onLogout}
    >
      {error && (
        <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          {t('loadingSheds')}
        </div>
      ) : activeTab === 'entry' ? (
        <div className="space-y-6">
          {/* Quick Shed Status Strip */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {sheds.map((shed) => {
              const submitted = Boolean(shed.today_log);
              return (
                <div
                  key={shed.id}
                  onClick={() => {
                    if (!editingLog) setSelectedShedForEntry(shed.id);
                  }}
                  className={`cursor-pointer rounded-xl border bg-white p-4 transition-colors ${
                    selectedShedForEntry === shed.id
                      ? 'border-emerald-500 ring-1 ring-emerald-500/20'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        {shed.code}
                      </div>
                      <div className="text-sm font-semibold text-slate-900">{shed.name}</div>
                    </div>
                    <LogStatusBadge status={shed.today_log ? 'approved' : 'missing'} />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                    <span>
                      {t('birds')}: <strong className="text-slate-900 tabular-nums">{fmtNum(shed.live_birds)}</strong>
                    </span>
                    <span>
                      {shed.age_weeks} {t('weeksShort')}
                    </span>
                    {submitted ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" /> {t('todayLogged')}
                      </span>
                    ) : (
                      <span className="text-amber-700">{t('needsTodayEntry')}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                {editingLog
                  ? t('editLogTitle', { code: editingLog.shed_code, date: formatShortDate(editingLog.log_date) })
                  : t('enterTodayData')}
              </h2>
              {editingLog && (
                <button
                  type="button"
                  onClick={() => setEditingLog(null)}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800"
                >
                  {t('newEntryInstead')}
                </button>
              )}
            </div>
            <DailyLogForm
              sheds={sheds}
              feedCatalog={feedCatalog}
              initialShedId={selectedShedForEntry}
              editingLog={editingLog}
              vaccines={vaccines}
              onSaved={handleSaved}
              onCancel={editingLog ? () => setEditingLog(null) : undefined}
            />
          </div>
        </div>
      ) : activeTab === 'feed-load' ? (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <h2 className="mb-1 text-base font-semibold text-slate-900">{t('feedLoadTitle')}</h2>
            <p className="mb-4 text-xs text-slate-500">{t('feedLoadSubtitle')}</p>
            <FeedLoadForm feedCatalog={feedCatalog} onSaved={loadAll} />
          </div>

          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-sm font-semibold text-slate-900">{t('recentFeedLoads')}</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">{t('date')}</th>
                    <th className="px-4 py-3">{t('feedItemLabel')}</th>
                    <th className="px-4 py-3 text-right">{t('quantityKg')}</th>
                    <th className="px-4 py-3">{t('supplierOrVehicle')}</th>
                    <th className="px-4 py-3">{t('photosLabel')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {myFeedLoads.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                        {t('noFeedLoadsYet')}
                      </td>
                    </tr>
                  ) : (
                    myFeedLoads.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                          {formatShortDate(row.txn_date)}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {tFeedType(row.item_name || row.feed_type)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-emerald-700">
                          {fmtNum(row.quantity_kg, 1)} {t('kg')}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {row.supplier || t('none')}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                          {row.photo_count > 0
                            ? t('photosCountBadge', { count: row.photo_count })
                            : t('none')}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : activeTab === 'history' ? (
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">{t('date')}</th>
                  <th className="px-4 py-3">{t('shed')}</th>
                  <th className="px-4 py-3 text-right">{t('feedKgCol')}</th>
                  <th className="px-4 py-3 text-right">{t('goodEggsShort')}</th>
                  <th className="px-4 py-3 text-right">{t('brokenEggsShort')}</th>
                  <th className="px-4 py-3 text-right">{t('mortalityShort')}</th>
                  <th className="px-4 py-3">{t('vaccine')}</th>
                  <th className="px-4 py-3 text-right">{t('action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                      {t('noLogsYet')}
                    </td>
                  </tr>
                ) : (
                  logs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                        {formatShortDate(log.log_date)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-700">{log.shed_code}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">
                        {fmtNum(log.feed_kg, 1)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">
                        {fmtNum(log.eggs_good)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-500">
                        {fmtNum(log.eggs_broken)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">
                        {fmtNum(log.mortality)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {log.vaccine_done ? log.vaccine_name || t('yes') : t('none')}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingLog(log);
                            setActiveTab('entry');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3.5 w-3.5" /> {t('edit')}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">{t('dueDate')}</th>
                  <th className="px-4 py-3">{t('shed')}</th>
                  <th className="px-4 py-3">{t('vaccine')}</th>
                  <th className="px-4 py-3">{t('methodAndDose')}</th>
                  <th className="px-4 py-3">{t('notes')}</th>
                  <th className="px-4 py-3">{t('status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {upcomingVaccines.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      {t('noUpcomingVaccines')}
                    </td>
                  </tr>
                ) : (
                  upcomingVaccines.map((v) => (
                    <tr key={v.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                        {formatShortDate(v.due_date)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-700">{v.shed_code}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">{v.vaccine_name}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {tVaccineMethod(v.method)}
                        {v.dose ? ` · ${v.dose}` : ''}
                      </td>
                      <td className="max-w-xs px-4 py-3 text-xs text-slate-500">{v.notes || t('none')}</td>
                      <td className="px-4 py-3">
                        <VaccineStatusBadge status={v.computed_status} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Layout>
  );
}
