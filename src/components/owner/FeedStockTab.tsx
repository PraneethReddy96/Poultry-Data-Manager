import { type FormEvent, useState } from 'react';
import { Pencil, Plus, Trash2, X, FolderCog, Camera, Layers } from 'lucide-react';
import { api } from '../../api';
import type { FeedBatch, FeedBatchesResponse, FeedCategory, FeedStockResponse, FeedStockTxn, PendingPhoto } from '../../types';
import { KG_PER_TON, fmtCompactNum, fmtCompactRupees, fmtRupees, fmtTons, formatShortDate, kgToTons } from '../../utils/format';
import { useI18n } from '../../i18n/I18nContext';
import { PhotoUploadField } from '../PhotoUploadField';
import { PhotoBadgeButton } from '../PhotoViewer';
import { FeedLoadForm } from '../FeedLoadForm';
import { FeedBatchForm } from '../FeedBatchForm';
import { KpiValue } from '../KpiValue';

interface FeedStockTabProps {
  data: FeedStockResponse | null;
  batches?: FeedBatchesResponse | null;
  feedCatalog: FeedCategory[];
  farmId?: number;
  canDelete: boolean;
  onRefresh: () => void;
  onError: (msg: string) => void;
}

export function FeedStockTab({ data, batches, feedCatalog, farmId, canDelete, onRefresh, onError }: FeedStockTabProps) {
  const { t, tFeedType } = useI18n();
  const [showForm, setShowForm] = useState(false);
  const [editingTxn, setEditingTxn] = useState<FeedStockTxn | null>(null);
  const [showBatchForm, setShowBatchForm] = useState(false);
  const [editingBatch, setEditingBatch] = useState<FeedBatch | null>(null);
  const [showCatalog, setShowCatalog] = useState(false);

  // Attach photos modal for existing feed delivery
  const [photoTxn, setPhotoTxn] = useState<FeedStockTxn | null>(null);
  const [modalPendingPhotos, setModalPendingPhotos] = useState<PendingPhoto[]>([]);
  const [uploadingModalPhotos, setUploadingModalPhotos] = useState(false);

  // Catalog management state
  const [newCatName, setNewCatName] = useState('');
  const [catSaving, setCatSaving] = useState(false);
  const [newItemByCat, setNewItemByCat] = useState<Record<number, string>>({});
  const [itemSavingCatId, setItemSavingCatId] = useState<number | null>(null);

  const s = data?.summary;
  const ms = batches?.summary ?? data?.mixedSummary;

  const handleDelete = async (id: number) => {
    try {
      await api.deleteFeedStock(id);
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    }
  };

  const handleDeleteBatch = async (id: number, name: string) => {
    if (!window.confirm(`Delete mixed batch "${name}"? Raw ingredient stock will be restored.`)) {
      return;
    }
    try {
      await api.deleteFeedBatch(id);
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    }
  };

  const handleUploadModalPhotos = async () => {
    if (!photoTxn || modalPendingPhotos.length === 0) return;
    setUploadingModalPhotos(true);
    try {
      for (const p of modalPendingPhotos) {
        await api.uploadPhoto({
          entity_type: 'feed_stock',
          entity_id: photoTxn.id,
          photo_kind: p.photo_kind,
          data_url: p.data_url,
          original_name: p.original_name,
          caption: p.caption,
        });
      }
      setModalPendingPhotos([]);
      setPhotoTxn(null);
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('photoUploadFailed'));
    } finally {
      setUploadingModalPhotos(false);
    }
  };

  const handleAddCategory = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newCatName.trim();
    if (!trimmed) return;
    setCatSaving(true);
    try {
      await api.createFeedCategory(trimmed);
      setNewCatName('');
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    } finally {
      setCatSaving(false);
    }
  };

  const handleDeleteCategory = async (catId: number) => {
    try {
      await api.deleteFeedCategory(catId);
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    }
  };

  const handleAddItem = async (e: FormEvent, catId: number) => {
    e.preventDefault();
    const trimmed = (newItemByCat[catId] || '').trim();
    if (!trimmed) return;
    setItemSavingCatId(catId);
    try {
      await api.createFeedItem(catId, trimmed);
      setNewItemByCat((prev) => ({ ...prev, [catId]: '' }));
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    } finally {
      setItemSavingCatId(null);
    }
  };

  const handleDeleteItem = async (itemId: number) => {
    try {
      await api.deleteFeedItem(itemId);
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    }
  };

  return (
    <div className="space-y-6">
      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => setShowCatalog((v) => !v)}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors ${
            showCatalog
              ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <FolderCog className="h-4 w-4 shrink-0" />
          <span className="truncate">{t('manageFeedCatalog')}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setEditingBatch(null);
            setShowBatchForm((v) => !v);
            setShowForm(false);
            setEditingTxn(null);
          }}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors ${
            showBatchForm
              ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
              : 'border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100'
          }`}
        >
          <Layers className="h-4 w-4 shrink-0" /> Mix Feed Batch
        </button>

        <button
          type="button"
          onClick={() => {
            setEditingTxn(null);
            setShowForm(true);
            setShowBatchForm(false);
            setEditingBatch(null);
          }}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-800"
        >
          <Plus className="h-4 w-4 shrink-0" /> {t('addFeedStock')}
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
        <div className="min-w-0 overflow-hidden rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-emerald-800">Ready Mixed Feed</div>
          <KpiValue
            exact={fmtTons(ms?.ready_balance_kg ?? 0)}
            compact={fmtCompactNum(kgToTons(ms?.ready_balance_kg ?? 0))}
            unit={t('tons')}
            className="text-emerald-900"
            unitClassName="text-emerald-700"
          />
          <div className="mt-0.5 truncate text-[11px] font-medium text-emerald-700/90 tabular-nums">
            {ms && ms.latest_cost_per_kg > 0
              ? `Auto cost: ${fmtRupees(ms.latest_cost_per_kg * KG_PER_TON, 0)}/ton`
              : 'Mix a batch to track'}
          </div>
        </div>

        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('feedStockBalance')}</div>
          <KpiValue
            exact={fmtTons(s?.balance_kg ?? 0)}
            compact={fmtCompactNum(kgToTons(s?.balance_kg ?? 0))}
            unit={t('tons')}
          />
        </div>

        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('totalPurchased')}</div>
          <KpiValue
            exact={fmtTons(s?.total_purchased_kg ?? 0)}
            compact={fmtCompactNum(kgToTons(s?.total_purchased_kg ?? 0))}
            unit={t('tons')}
          />
        </div>

        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('totalUsed')}</div>
          <KpiValue
            exact={fmtTons(s?.total_used_kg ?? 0)}
            compact={fmtCompactNum(kgToTons(s?.total_used_kg ?? 0))}
            unit={t('tons')}
          />
        </div>

        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('totalFeedCost')}</div>
          <KpiValue
            exact={fmtRupees(s?.total_cost ?? 0)}
            compact={fmtCompactRupees(s?.total_cost ?? 0)}
          />
        </div>
      </div>

      {/* Feed Categories & Subcategories Manager */}
      {showCatalog && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-slate-900">{t('manageFeedCatalog')}</h3>
              <p className="mt-0.5 text-xs text-slate-500">{t('feedCatalogHint')}</p>
            </div>
            <button
              type="button"
              onClick={() => setShowCatalog(false)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <form onSubmit={handleAddCategory} className="mb-5 flex flex-wrap gap-2">
            <input
              type="text"
              required
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder={t('categoryNamePlaceholder')}
              className="min-w-[220px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
            <button
              type="submit"
              disabled={catSaving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
            >
              <Plus className="h-4 w-4" /> {t('addCategory')}
            </button>
          </form>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {feedCatalog.map((cat) => (
              <div key={cat.id} className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-slate-900">{cat.name}</h4>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => handleDeleteCategory(cat.id)}
                      title={t('delete')}
                      className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="mb-3 flex flex-wrap gap-1.5">
                  {cat.items.length === 0 ? (
                    <span className="text-xs text-slate-400">{t('noFeedItemsInCat')}</span>
                  ) : (
                    cat.items.map((it) => (
                      <span
                        key={it.id}
                        className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
                      >
                        {tFeedType(it.name)}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => handleDeleteItem(it.id)}
                            aria-label={t('removeRow')}
                            className="ml-0.5 rounded-full p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </span>
                    ))
                  )}
                </div>

                <form onSubmit={(e) => handleAddItem(e, cat.id)} className="flex gap-2">
                  <input
                    type="text"
                    value={newItemByCat[cat.id] || ''}
                    onChange={(e) => setNewItemByCat((prev) => ({ ...prev, [cat.id]: e.target.value }))}
                    placeholder={t('feedItemPlaceholder')}
                    className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                  />
                  <button
                    type="submit"
                    disabled={itemSavingCatId === cat.id}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
                  >
                    <Plus className="h-3.5 w-3.5" /> {t('addFeedItem')}
                  </button>
                </form>
              </div>
            ))}
          </div>
        </div>
      )}

      {showForm && (
        <div className="rounded-xl border border-emerald-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                {editingTxn ? 'Edit Feed Stock / Rate' : t('feedLoadTitle')}
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">{t('feedLoadSubtitle')}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingTxn(null);
              }}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <FeedLoadForm
            feedCatalog={feedCatalog}
            isManager
            farmId={farmId}
            editingTxn={editingTxn}
            onSaved={() => {
              setShowForm(false);
              setEditingTxn(null);
              onRefresh();
            }}
            onCancel={() => {
              setShowForm(false);
              setEditingTxn(null);
            }}
          />
        </div>
      )}

      {showBatchForm && (
        <div className="rounded-xl border border-emerald-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                {editingBatch ? 'Edit Mixed Feed Batch' : 'Mix Feed Batch'}
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Combine raw ingredients once into Ready Mixed Feed. Cost per ton is calculated automatically from ingredient rates.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowBatchForm(false);
                setEditingBatch(null);
              }}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <FeedBatchForm
            feedCatalog={feedCatalog}
            farmId={farmId}
            editingBatch={editingBatch}
            onSaved={() => {
              setShowBatchForm(false);
              setEditingBatch(null);
              onRefresh();
            }}
            onCancel={() => {
              setShowBatchForm(false);
              setEditingBatch(null);
            }}
          />
        </div>
      )}

      {/* Recent Mixed Batches */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
          <h3 className="text-sm font-semibold text-slate-900">Recent Mixed Batches</h3>
          {ms && (
            <span className="text-xs text-slate-500 tabular-nums">
              Mixed: <strong className="text-slate-800">{fmtTons(ms.total_mixed_kg)} {t('tons')}</strong> · Fed:{' '}
              <strong className="text-slate-800">{fmtTons(ms.total_fed_kg)} {t('tons')}</strong>
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">{t('date')}</th>
                <th className="px-4 py-3">Batch Name</th>
                <th className="px-4 py-3 text-right">Total ({t('tons')})</th>
                <th className="px-4 py-3 text-right">Cost (₹/ton)</th>
                <th className="px-4 py-3">Ingredients</th>
                <th className="px-4 py-3">{t('notes')}</th>
                {canDelete && <th className="px-4 py-3 text-right">{t('action')}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(batches?.batches || []).length === 0 ? (
                <tr>
                  <td colSpan={canDelete ? 7 : 6} className="px-4 py-6 text-center text-slate-500">
                    No mixed feed batches yet. Click &ldquo;Mix Feed Batch&rdquo; above to record a bulk mix.
                  </td>
                </tr>
              ) : (
                (batches?.batches || []).map((b) => (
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
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">
                      {b.cost_per_kg > 0 ? fmtRupees(b.cost_per_kg * KG_PER_TON, 0) : t('none')}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {(b.items || [])
                        .map((it) => `${tFeedType(it.item_name)}: ${fmtTons(it.quantity_kg)} ${t('tonsShort')}`)
                        .join(', ')}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">{b.notes || t('none')}</td>
                    {canDelete && (
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingBatch(b);
                              setShowBatchForm(true);
                              setShowForm(false);
                              setEditingTxn(null);
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            title={t('edit')}
                          >
                            <Pencil className="h-3.5 w-3.5" /> {t('edit')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteBatch(b.id, b.batch_name)}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                            title={t('delete')}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Stock by Feed Item */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h3 className="text-sm font-semibold text-slate-900">{t('stockByFeedType')}</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">{t('feedItemLabel')}</th>
                <th className="px-4 py-3 text-right">{t('purchasedKg')}</th>
                <th className="px-4 py-3 text-right">{t('usedKg')}</th>
                <th className="px-4 py-3 text-right">{t('balanceKg')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.byType || []).map((row) => (
                <tr key={row.feed_item_id ?? row.feed_type}>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-slate-900">{tFeedType(row.feed_type)}</span>
                      {row.category_name && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          {row.category_name}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{fmtTons(row.purchased_kg)}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-slate-600">{fmtTons(row.used_kg)}</td>
                  <td
                    className={`px-4 py-3 text-right font-semibold tabular-nums ${
                      row.balance_kg >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {fmtTons(row.balance_kg)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Stock Transactions */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h3 className="text-sm font-semibold text-slate-900">{t('recentStockEntries')}</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">{t('date')}</th>
                <th className="px-4 py-3">{t('feedItemLabel')}</th>
                <th className="px-4 py-3 text-right">{t('quantityKg')}</th>
                <th className="px-4 py-3 text-right">{t('costPerKg')}</th>
                <th className="px-4 py-3">{t('supplier')}</th>
                <th className="px-4 py-3">{t('photosLabel')}</th>
                <th className="px-4 py-3">{t('notes')}</th>
                {canDelete && <th className="px-4 py-3 text-right">{t('action')}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.transactions || []).map((tx) => (
                <tr key={tx.id} className="hover:bg-slate-50/70">
                  <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                    {formatShortDate(tx.txn_date)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-slate-700">{tFeedType(tx.item_name || tx.feed_type)}</span>
                      {tx.category_name && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          {tx.category_name}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-emerald-700">
                    {tx.quantity_kg > 0 ? `+${fmtTons(tx.quantity_kg)}` : fmtTons(tx.quantity_kg)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-600">
                    {tx.cost_per_kg > 0 ? fmtRupees(tx.cost_per_kg * 1000, 0) : t('none')}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{tx.supplier || t('none')}</td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <div className="inline-flex items-center gap-1.5">
                      <PhotoBadgeButton
                        photos={tx.photos}
                        title={`${tFeedType(tx.item_name || tx.feed_type)} (${formatShortDate(tx.txn_date)})`}
                        onDelete={
                          canDelete
                            ? async (photoId) => {
                                try {
                                  await api.deletePhoto(photoId);
                                  onRefresh();
                                } catch (err) {
                                  onError(err instanceof Error ? err.message : t('photoUploadFailed'));
                                }
                              }
                            : undefined
                        }
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setPhotoTxn(tx);
                          setModalPendingPhotos([]);
                        }}
                        title={t('addPhotos')}
                        className="rounded-lg border border-slate-200 p-1 text-slate-500 hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700"
                      >
                        <Camera className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">{tx.notes || t('none')}</td>
                  {canDelete && (
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTxn(tx);
                            setShowForm(true);
                            setShowBatchForm(false);
                            setEditingBatch(null);
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          title={t('edit')}
                        >
                          <Pencil className="h-3.5 w-3.5" /> {t('edit')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(tx.id)}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                          title={t('delete')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Photos to Existing Feed Delivery Modal */}
      {photoTxn && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setPhotoTxn(null)}
        >
          <div
            className="w-full max-w-lg rounded-xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {t('feedVehiclePhotos')} — {formatShortDate(photoTxn.txn_date)}
              </h3>
              <button
                type="button"
                onClick={() => setPhotoTxn(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <PhotoUploadField
              title={tFeedType(photoTxn.item_name || photoTxn.feed_type)}
              hint={t('feedVehiclePhotoHint')}
              photoKind="feed_vehicle"
              kindOptions={['feed_vehicle', 'feed_slip', 'general']}
              existing={photoTxn.photos}
              pending={modalPendingPhotos}
              onAddPending={(p) => setModalPendingPhotos((prev) => [...prev, p])}
              onRemovePending={(id) => setModalPendingPhotos((prev) => prev.filter((p) => p.id !== id))}
              onCaptionChange={(id, caption) =>
                setModalPendingPhotos((prev) => prev.map((p) => (p.id === id ? { ...p, caption } : p)))
              }
              onDeleteExisting={
                canDelete
                  ? async (photoId) => {
                      try {
                        await api.deletePhoto(photoId);
                        setPhotoTxn((prev) =>
                          prev
                            ? { ...prev, photos: (prev.photos || []).filter((p) => p.id !== photoId) }
                            : null
                        );
                        onRefresh();
                      } catch (err) {
                        onError(err instanceof Error ? err.message : t('photoUploadFailed'));
                      }
                    }
                  : undefined
              }
              onError={onError}
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPhotoTxn(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                {t('close')}
              </button>
              <button
                type="button"
                disabled={uploadingModalPhotos || modalPendingPhotos.length === 0}
                onClick={handleUploadModalPhotos}
                className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {uploadingModalPhotos ? t('saving') : t('photoUploadNow')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
