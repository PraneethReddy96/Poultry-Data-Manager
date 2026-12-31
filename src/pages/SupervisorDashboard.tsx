import { useCallback, useEffect, useState } from 'react';
import { ClipboardPlus, Truck, History, Pencil, AlertCircle, CalendarClock, IndianRupee } from 'lucide-react';
import { api } from '../api';
import type { DailyLog, FeedBatchesResponse, FeedCategory, FeedStockResponse, SalesResponse, Shed, User } from '../types';
import { Layout, type NavItem } from '../components/Layout';
import { SupervisorEntryForm } from '../components/SupervisorEntryForm';
import { FeedLoadForm } from '../components/FeedLoadForm';
import { FeedBatchForm } from '../components/FeedBatchForm';
import { SalesRegisterTab } from '../components/owner/SalesRegisterTab';
import { LogStatusBadge } from '../components/StatusBadge';
import { PhotoBadgeButton } from '../components/PhotoViewer';
import { fmtNum, fmtTons, formatBirdAge, formatShortDate, isNonLayingFlock, splitEggsToTrays } from '../utils/format';
import { useI18n } from '../i18n/I18nContext';

interface SupervisorDashboardProps {
  user: User;
  onLogout: () => void;
}

export function SupervisorDashboard({ user, onLogout }: SupervisorDashboardProps) {
  const { t, tFeedType } = useI18n();
  const [activeTab, setActiveTab] = useState('entry');
  const [sheds, setSheds] = useState<Shed[]>([]);
  const [logs, setLogs] = useState<DailyLog[]>([]);
  const [feedCatalog, setFeedCatalog] = useState<FeedCategory[]>([]);
  const [feedStock, setFeedStock] = useState<FeedStockResponse | null>(null);
  const [feedBatches, setFeedBatches] = useState<FeedBatchesResponse | null>(null);
  const [feedTabMode, setFeedTabMode] = useState<'delivery' | 'batch'>('delivery');
  const [salesData, setSalesData] = useState<SalesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [editingLog, setEditingLog] = useState<DailyLog | null>(null);
  const [selectedShedId, setSelectedShedId] = useState<number | undefined>(undefined);

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const [shedRes, logRes, catRes, stockRes, batchRes, salesRes] = await Promise.all([
        api.getSheds(),
        api.getLogs({ limit: 150 }),
        api.getFeedCatalog(),
        api.getFeedStock(),
        api.getFeedBatches(),
        api.getSales(),
      ]);
      setSheds(shedRes.sheds);
      setLogs(logRes.logs);
      setFeedCatalog(catRes.categories);
      setFeedStock(stockRes);
      setFeedBatches(batchRes);
      setSalesData(salesRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('loading'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    const onFocus = () => loadAll();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [loadAll]);

  const missingCount = sheds.filter((s) => s.status === 'active' && !s.today_log).length;

  const navItems: NavItem[] = [
    {
      id: 'entry',
      label: t('supNavEntry'),
      icon: <ClipboardPlus className="h-4 w-4" />,
      badge: missingCount,
    },
    {
      id: 'feed',
      label: t('feedInventoryNav'),
      icon: <Truck className="h-4 w-4" />,
    },
    {
      id: 'sales',
      label: t('ownerNavSales'),
      icon: <IndianRupee className="h-4 w-4" />,
    },
    {
      id: 'history',
      label: t('shedHistoryNav'),
      icon: <History className="h-4 w-4" />,
    },
  ];

  const shedById = new Map(sheds.map((s) => [s.id, s]));

  return (
    <Layout
      user={user}
      title={
        activeTab === 'entry'
          ? editingLog
            ? t('supTitleEditEntry')
            : t('supSimpleEntryTitle')
          : activeTab === 'feed'
          ? t('feedInventoryTitle')
          : activeTab === 'sales'
          ? t('ownerTitleSales')
          : t('shedHistoryNav')
      }
      subtitle={`${
        user.farm_name ? `${user.farm_name}${user.farm_code ? ` (${user.farm_code})` : ''} · ` : ''
      }${
        activeTab === 'feed'
          ? t('feedLoadSubtitle')
          : activeTab === 'sales'
          ? t('ownerSubSales')
          : activeTab === 'history'
          ? t('shedHistorySub')
          : t('supSimpleEntrySub')
      }`}
      navItems={navItems}
      activeTab={activeTab}
      onTabChange={(id) => {
        setActiveTab(id);
        if (id !== 'entry') {
          setEditingLog(null);
        }
        loadAll();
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
      ) : activeTab === 'entry' ? (
        <div className="space-y-4 sm:space-y-6">
          {/* Quick Shed Strip (compact horizontal swipe on mobile, grid on tablet/desktop) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 sm:hidden">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <span>Sheds ({sheds.length})</span>
                {sheds.length > 2 && (
                  <span className="font-normal text-slate-400">· Swipe →</span>
                )}
              </div>
              {missingCount > 0 ? (
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 tabular-nums">
                  {missingCount} missing
                </span>
              ) : sheds.length > 0 ? (
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                  All logged
                </span>
              ) : null}
            </div>

            <div className="flex snap-x snap-mandatory gap-2 overflow-x-auto pb-1.5 sm:grid sm:grid-cols-2 sm:gap-3 sm:overflow-visible sm:pb-0 lg:grid-cols-4">
              {sheds.map((shed) => {
                const isSelected = (selectedShedId ?? sheds[0]?.id) === shed.id && !editingLog;
                const isLogged = Boolean(shed.today_log);
                return (
                  <button
                    key={shed.id}
                    type="button"
                    onClick={() => {
                      if (!editingLog) setSelectedShedId(shed.id);
                    }}
                    className={`w-[144px] shrink-0 snap-start overflow-hidden rounded-xl border p-2.5 text-left transition-colors sm:w-auto sm:min-w-0 sm:p-4 ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-500/20'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    {/* Mobile compact layout */}
                    <div className="sm:hidden">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-xs font-semibold text-slate-900">
                          {shed.name}
                        </span>
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            isLogged ? 'bg-emerald-500' : 'bg-amber-500'
                          }`}
                        />
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-1 text-[11px] text-slate-500">
                        <span className="truncate">{shed.bird_type}</span>
                        <span className="shrink-0 tabular-nums">
                          {formatBirdAge(shed.age_days, t('weeksShort'), t('daysShort'))}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-1">
                        <span
                          className={`text-[10px] font-semibold ${
                            isLogged ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {isLogged ? 'Logged' : 'Missing'}
                        </span>
                        {shed.is_culled && (
                          <span className="rounded bg-rose-100 px-1 py-0.5 text-[9px] font-medium text-rose-700">
                            {t('culledBadge')}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Tablet / Desktop card layout */}
                    <div className="hidden sm:block">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold uppercase tracking-wide text-slate-500">
                            {shed.code} · {shed.bird_type}
                          </div>
                          <div className="truncate text-sm font-semibold text-slate-900">
                            {shed.name}
                          </div>
                        </div>
                        <LogStatusBadge status={isLogged ? 'approved' : 'missing'} />
                      </div>
                      <div className="mt-2.5 flex items-center gap-1.5 text-xs text-slate-600">
                        <CalendarClock className="h-3.5 w-3.5 text-emerald-700" />
                        <span className="tabular-nums">
                          {formatBirdAge(shed.age_days, t('weeksShort'), t('daysShort'))} ({shed.age_days} {t('daysShort')})
                        </span>
                        {shed.is_culled && (
                          <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-medium text-rose-700">
                            {t('culledBadge')}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <SupervisorEntryForm
              sheds={sheds}
              feedCatalog={feedCatalog}
              existingLogs={logs}
              initialShedId={selectedShedId}
              editingLog={editingLog}
              readyFeedKg={feedBatches?.summary.ready_balance_kg ?? feedStock?.mixedSummary?.ready_balance_kg ?? 0}
              onSaved={() => {
                setEditingLog(null);
                loadAll();
              }}
              onShedUpdated={loadAll}
              onEditExisting={(log) => {
                setSelectedShedId(log.shed_id);
                setEditingLog(log);
              }}
              onCancel={editingLog ? () => setEditingLog(null) : undefined}
            />
          </div>
        </div>
      ) : activeTab === 'feed' ? (
        <div className="space-y-5">
          {/* 2-Pill Mode Toggle inside existing Feed Inventory tab */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
              <button
                type="button"
                onClick={() => setFeedTabMode('delivery')}
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors sm:text-sm ${
                  feedTabMode === 'delivery'
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                Receive Feed Delivery
              </button>
              <button
                type="button"
                onClick={() => setFeedTabMode('batch')}
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors sm:text-sm ${
                  feedTabMode === 'batch'
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                Mix Feed Batch
              </button>
            </div>

            <div className="rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-800 tabular-nums">
              Ready Mixed Feed:{' '}
              {fmtTons(feedBatches?.summary.ready_balance_kg ?? feedStock?.mixedSummary?.ready_balance_kg ?? 0)}{' '}
              {t('tons')}
            </div>
          </div>

          {feedTabMode === 'batch' ? (
            <>
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="mb-4">
                  <h3 className="text-base font-semibold text-slate-900">Mix Feed Batch</h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Combine raw ingredients once into Ready Mixed Feed. Raw ingredient stock updates automatically.
                  </p>
                </div>
                <FeedBatchForm feedCatalog={feedCatalog} onSaved={loadAll} />
              </div>

              <div className="rounded-xl border border-slate-200 bg-white">
                <div className="border-b border-slate-200 px-5 py-3.5">
                  <h3 className="text-sm font-semibold text-slate-900">Recent Mixed Batches</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-sm">
                    <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-4 py-3">{t('date')}</th>
                        <th className="px-4 py-3">Batch Name</th>
                        <th className="px-4 py-3 text-right">Total ({t('tons')})</th>
                        <th className="px-4 py-3">Ingredients</th>
                        <th className="px-4 py-3">{t('notes')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(feedBatches?.batches || []).length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                            No mixed feed batches recorded yet.
                          </td>
                        </tr>
                      ) : (
                        (feedBatches?.batches || []).map((b) => (
                          <tr key={b.id} className="hover:bg-slate-50/70">
                            <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                              {formatShortDate(b.batch_date)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-800">
                              {b.batch_name}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-emerald-700">
                              +{fmtTons(b.total_kg)}
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-600">
                              {(b.items || [])
                                .map((it) => `${tFeedType(it.item_name)}: ${fmtTons(it.quantity_kg)} ${t('tonsShort')}`)
                                .join(', ')}
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-500">{b.notes || t('none')}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <FeedLoadForm feedCatalog={feedCatalog} isManager={false} onSaved={loadAll} />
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
                        <th className="px-4 py-3">{t('notes')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(feedStock?.transactions || []).length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                            {t('noFeedLoadsYet')}
                          </td>
                        </tr>
                      ) : (
                        (feedStock?.transactions || []).map((tx) => (
                          <tr key={tx.id} className="hover:bg-slate-50/70">
                            <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                              {formatShortDate(tx.txn_date)}
                            </td>
                            <td className="px-4 py-3 text-slate-700">
                              {tFeedType(tx.item_name || tx.feed_type)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-emerald-700">
                              +{fmtTons(tx.quantity_kg)} {t('tons')}
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-600">{tx.supplier || t('none')}</td>
                            <td className="whitespace-nowrap px-4 py-3">
                              <PhotoBadgeButton
                                photos={tx.photos}
                                title={`${tFeedType(tx.item_name || tx.feed_type)} (${formatShortDate(tx.txn_date)})`}
                              />
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-500">{tx.notes || t('none')}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      ) : activeTab === 'sales' ? (
        <SalesRegisterTab
          data={salesData}
          sheds={sheds.filter((s) => s.status !== 'archived')}
          canDelete={false}
          onRefresh={loadAll}
          onError={setError}
        />
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">{t('date')}</th>
                  <th className="px-4 py-3">{t('shedNo')}</th>
                  <th className="px-4 py-3">{t('birdsAgeAuto')}</th>
                  <th className="px-4 py-3 text-right">{t('traysColShort')}</th>
                  <th className="px-4 py-3 text-right">{t('looseEggsCol')}</th>
                  <th className="px-4 py-3 text-right">{t('damagedEggsCol')}</th>
                  <th className="px-4 py-3 text-right">{t('totalGoodEggsCol')}</th>
                  <th className="px-4 py-3 text-right">{t('mortalityShort')}</th>
                  <th className="px-4 py-3">{t('trayPhotosCol')}</th>
                  <th className="px-4 py-3 text-right">{t('feedKgCol')}</th>
                  <th className="px-4 py-3">{t('feedIngredientsUsage')}</th>
                  <th className="px-4 py-3 text-right">{t('action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="px-4 py-8 text-center text-slate-500">
                      {t('noLogsYet')}
                    </td>
                  </tr>
                ) : (
                  logs.map((log) => {
                    const shed = shedById.get(log.shed_id);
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
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600 tabular-nums">
                          {shed ? formatBirdAge(shed.age_days, t('weeksShort'), t('daysShort')) : '—'}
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
                        <td className="whitespace-nowrap px-4 py-3">
                          <PhotoBadgeButton
                            photos={log.photos}
                            title={`${log.shed_code} · ${t('photosLabel')} (${formatShortDate(log.log_date)})`}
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
                        <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                          {fmtTons(log.feed_kg)}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {(log.feeds || []).length > 0
                            ? (log.feeds || [])
                                .map((f) => `${tFeedType(f.item_name)}: ${fmtTons(f.quantity_kg)} ${t('tonsShort')}`)
                                .join(', ')
                            : tFeedType(log.feed_type)}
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
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Layout>
  );
}
