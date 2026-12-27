import { useCallback, useEffect, useState } from 'react';
import {
  CheckSquare,
  History,
  ClipboardPlus,
  Syringe,
  Pencil,
  AlertCircle,
  Users,
  Truck,
} from 'lucide-react';
import { api } from '../api';
import type {
  DailyLog,
  FeedCategory,
  FeedStockResponse,
  Shed,
  TodayBoardItem,
  User,
  VaccineSchedule,
} from '../types';
import { Layout, type NavItem } from '../components/Layout';
import { DailyLogForm } from '../components/DailyLogForm';
import { LogStatusBadge, VaccineStatusBadge } from '../components/StatusBadge';
import { PhotoBadgeButton } from '../components/PhotoViewer';
import { UsersTab } from '../components/owner/UsersTab';
import { FeedStockTab } from '../components/owner/FeedStockTab';
import { fmtNum, formatShortDate, todayLocal } from '../utils/format';
import { useI18n } from '../i18n/I18nContext';

interface SupervisorDashboardProps {
  user: User;
  onLogout: () => void;
}

export function SupervisorDashboard({ user, onLogout }: SupervisorDashboardProps) {
  const { t, tBirdType, tVaccineMethod } = useI18n();
  const [activeTab, setActiveTab] = useState('today');
  const [boardDate, setBoardDate] = useState(todayLocal());
  const [board, setBoard] = useState<TodayBoardItem[]>([]);
  const [sheds, setSheds] = useState<Shed[]>([]);
  const [logs, setLogs] = useState<DailyLog[]>([]);
  const [vaccines, setVaccines] = useState<VaccineSchedule[]>([]);
  const [feedCatalog, setFeedCatalog] = useState<FeedCategory[]>([]);
  const [feedStock, setFeedStock] = useState<FeedStockResponse | null>(null);
  const [workers, setWorkers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Edit/Add state
  const [editingLog, setEditingLog] = useState<DailyLog | null>(null);
  const [quickShedId, setQuickShedId] = useState<number | undefined>(undefined);

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const [boardRes, shedRes, logRes, vacRes, catRes, feedRes, userRes] = await Promise.all([
        api.getTodayStatus(boardDate),
        api.getSheds(),
        api.getLogs({ limit: 150 }),
        api.getVaccines(),
        api.getFeedCatalog(),
        api.getFeedStock(),
        api.getUsers(),
      ]);
      setBoard(boardRes.items);
      setSheds(shedRes.sheds);
      setLogs(logRes.logs);
      setVaccines(vacRes.vaccines);
      setFeedCatalog(catRes.categories);
      setFeedStock(feedRes);
      setWorkers(userRes.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('loading'));
    } finally {
      setLoading(false);
    }
  }, [boardDate, t]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const missingCount = board.filter((b) => b.state === 'missing').length;
  const overdueVaccines = vaccines.filter((v) => v.computed_status === 'overdue').length;

  const navItems: NavItem[] = [
    {
      id: 'today',
      label: t('supNavToday'),
      icon: <CheckSquare className="h-4 w-4" />,
      badge: missingCount,
    },
    {
      id: 'logs',
      label: t('allLogs'),
      icon: <History className="h-4 w-4" />,
    },
    { id: 'entry', label: t('supNavEntry'), icon: <ClipboardPlus className="h-4 w-4" /> },
    { id: 'feed-load', label: t('feedLoadNav'), icon: <Truck className="h-4 w-4" /> },
    {
      id: 'vaccines',
      label: t('supNavVaccines'),
      icon: <Syringe className="h-4 w-4" />,
      badge: overdueVaccines,
    },
    {
      id: 'workers',
      label: t('myWorkersNav'),
      icon: <Users className="h-4 w-4" />,
    },
  ];

  const handleMarkVaccineDone = async (id: number) => {
    try {
      await api.completeVaccine(id);
      loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('logSaveFailed'));
    }
  };

  const totalsToday = board.reduce(
    (acc, item) => {
      if (item.log) {
        acc.eggs += item.log.eggs_good + item.log.eggs_broken;
        acc.feed += item.log.feed_kg;
        acc.mortality += item.log.mortality;
      }
      return acc;
    },
    { eggs: 0, feed: 0, mortality: 0 }
  );

  return (
    <Layout
      user={user}
      title={
        activeTab === 'today'
          ? t('supTitleToday')
          : activeTab === 'logs'
          ? t('allLogs')
          : activeTab === 'entry'
          ? editingLog
            ? t('supTitleEditEntry')
            : t('supTitleNewEntry')
          : activeTab === 'feed-load'
          ? t('feedLoadTitle')
          : activeTab === 'workers'
          ? t('myWorkersTitle')
          : t('supTitleVaccines')
      }
      subtitle={
        activeTab === 'workers'
          ? t('myWorkersSub')
          : activeTab === 'feed-load'
          ? t('feedLoadSubtitle')
          : t('supSubtitle')
      }
      navItems={navItems}
      activeTab={activeTab}
      onTabChange={(id) => {
        setActiveTab(id);
        if (id !== 'entry') {
          setEditingLog(null);
          setQuickShedId(undefined);
        }
      }}
      onLogout={onLogout}
    >
      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          {t('loadingFarmBoard')}
        </div>
      ) : activeTab === 'today' ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                <div className="text-xs text-slate-500">{t('missingLogs')}</div>
                <div
                  className={`mt-1 text-xl font-semibold tabular-nums ${
                    missingCount > 0 ? 'text-rose-700' : 'text-emerald-700'
                  }`}
                >
                  {missingCount} / {board.length}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                <div className="text-xs text-slate-500">{t('eggsLogged')}</div>
                <div className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
                  {fmtNum(totalsToday.eggs)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                <div className="text-xs text-slate-500">{t('feedLogged')}</div>
                <div className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
                  {fmtNum(totalsToday.feed, 1)} {t('kg')}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                <div className="text-xs text-slate-500">{t('mortalityShort')}</div>
                <div className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
                  {fmtNum(totalsToday.mortality)}
                </div>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">{t('boardDate')}</label>
              <input
                type="date"
                value={boardDate}
                onChange={(e) => setBoardDate(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {board.map((item) => (
              <div key={item.shed_id} className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      {item.code} · {tBirdType(item.bird_type)}
                    </div>
                    <h3 className="text-base font-semibold text-slate-900">{item.name}</h3>
                    {item.log?.submitted_by_name && (
                      <div className="mt-0.5 text-xs text-slate-500">
                        {t('worker')}: {item.log.submitted_by_name}
                      </div>
                    )}
                  </div>
                  <LogStatusBadge status={item.log ? 'approved' : 'missing'} />
                </div>

                {item.due_vaccines.length > 0 && (
                  <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <Syringe className="mr-1 inline h-3.5 w-3.5 text-amber-700" />
                    {t('duePrefix')}{' '}
                    {item.due_vaccines
                      .map((v) => `${v.vaccine_name} (${formatShortDate(v.due_date)})`)
                      .join(', ')}
                  </div>
                )}

                {item.log ? (
                  <div className="mt-4 space-y-3">
                    <div className="grid grid-cols-4 gap-2 rounded-lg bg-slate-50 p-3 text-center">
                      <div>
                        <div className="text-[11px] text-slate-500">{t('feedShort')}</div>
                        <div className="text-sm font-semibold tabular-nums text-slate-900">
                          {fmtNum(item.log.feed_kg, 1)} {t('kg')}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">{t('goodEggsShort')}</div>
                        <div className="text-sm font-semibold tabular-nums text-slate-900">
                          {fmtNum(item.log.eggs_good)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">{t('brokenEggsShort')}</div>
                        <div className="text-sm font-semibold tabular-nums text-slate-700">
                          {fmtNum(item.log.eggs_broken)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">{t('mortalityShort')}</div>
                        <div className="text-sm font-semibold tabular-nums text-slate-900">
                          {fmtNum(item.log.mortality)}
                        </div>
                      </div>
                    </div>

                    {item.log.vaccine_done === 1 && (
                      <div className="text-xs text-emerald-700">
                        {t('vaccineLogged')} <strong>{item.log.vaccine_name}</strong> (
                        {tVaccineMethod(item.log.vaccine_method)})
                      </div>
                    )}
                    {item.log.notes && (
                      <div className="text-xs text-slate-600">
                        {t('notePrefix')} {item.log.notes}
                      </div>
                    )}
                    {item.log.photos && item.log.photos.length > 0 && (
                      <div className="flex items-center gap-2 text-xs text-slate-600">
                        <span>{t('photosLabel')}:</span>
                        <PhotoBadgeButton
                          photos={item.log.photos}
                          title={`${item.code} (${formatShortDate(boardDate)})`}
                          onDelete={async (photoId) => {
                            try {
                              await api.deletePhoto(photoId);
                              loadAll();
                            } catch (err) {
                              setError(err instanceof Error ? err.message : t('photoUploadFailed'));
                            }
                          }}
                        />
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingLog(item.log);
                          setActiveTab('entry');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil className="h-3.5 w-3.5" /> {t('edit')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 flex items-center justify-between rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-3">
                    <span className="text-xs text-slate-500">
                      {t('noUploadForDate', { date: formatShortDate(boardDate) })}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingLog(null);
                        setQuickShedId(item.shed_id);
                        setActiveTab('entry');
                      }}
                      className="rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-emerald-700 shadow-xs ring-1 ring-slate-200 hover:bg-emerald-50"
                    >
                      {t('logNow')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : activeTab === 'logs' ? (
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">{t('date')}</th>
                  <th className="px-4 py-3">{t('shed')}</th>
                  <th className="px-4 py-3">{t('submittedBy')}</th>
                  <th className="px-4 py-3 text-right">{t('feedShort')}</th>
                  <th className="px-4 py-3 text-right">{t('eggsGB')}</th>
                  <th className="px-4 py-3 text-right">{t('mortalityShort')}</th>
                  <th className="px-4 py-3">{t('vaccine')}</th>
                  <th className="px-4 py-3">{t('photosLabel')}</th>
                  <th className="px-4 py-3 text-right">{t('action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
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
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                        {log.submitted_by_name || t('none')}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                        {fmtNum(log.feed_kg, 1)} {t('kg')}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                        {fmtNum(log.eggs_good)} <span className="text-slate-400">/ {log.eggs_broken}</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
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
      ) : activeTab === 'entry' ? (
        <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <DailyLogForm
            sheds={sheds}
            feedCatalog={feedCatalog}
            initialShedId={quickShedId}
            initialDate={boardDate}
            editingLog={editingLog}
            vaccines={vaccines}
            isReviewer
            onSaved={() => {
              setEditingLog(null);
              setQuickShedId(undefined);
              loadAll();
              setActiveTab('today');
            }}
            onCancel={() => {
              setEditingLog(null);
              setActiveTab('today');
            }}
          />
        </div>
      ) : activeTab === 'feed-load' ? (
        <FeedStockTab
          data={feedStock}
          feedCatalog={feedCatalog}
          canDelete={false}
          onRefresh={loadAll}
          onError={setError}
        />
      ) : activeTab === 'workers' ? (
        <UsersTab
          users={workers}
          sheds={sheds}
          currentUserId={user.id}
          currentUserRole="supervisor"
          onRefresh={loadAll}
          onError={setError}
        />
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
                  <th className="px-4 py-3">{t('status')}</th>
                  <th className="px-4 py-3 text-right">{t('action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {vaccines.map((v) => (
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
                    <td className="px-4 py-3">
                      <VaccineStatusBadge status={v.computed_status} />
                      {v.completed_date && (
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {t('doneDate', { date: formatShortDate(v.completed_date) })}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      {v.status === 'scheduled' ? (
                        <button
                          type="button"
                          onClick={() => handleMarkVaccineDone(v.id)}
                          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                        >
                          {t('markDone')}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">{v.completed_by_name || t('none')}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Layout>
  );
}
