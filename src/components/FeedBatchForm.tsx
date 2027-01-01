import { type FormEvent, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { FeedBatch, FeedCategory } from '../types';
import { KG_PER_TON, fmtNum, fmtRupees, fmtTons, todayLocal } from '../utils/format';
import { useI18n } from '../i18n/I18nContext';

type FeedUnit = 'kg' | 'tons';

interface BatchRow {
  feed_item_id: string;
  quantity: string;
  unit: FeedUnit;
}

function rowToKg(row: BatchRow): number {
  const q = Math.max(0, Number(row.quantity || 0));
  return row.unit === 'tons' ? q * KG_PER_TON : q;
}

function getCategoryItems(catalog: FeedCategory[], targetName: string) {
  const found = catalog.find((c) => c.name.toLowerCase() === targetName.toLowerCase());
  return found?.items || [];
}

interface FeedBatchFormProps {
  feedCatalog: FeedCategory[];
  farmId?: number;
  editingBatch?: FeedBatch | null;
  onSaved: () => void;
  onCancel?: () => void;
}

export function FeedBatchForm({ feedCatalog, farmId, editingBatch, onSaved, onCancel }: FeedBatchFormProps) {
  const { t, tFeedType } = useI18n();

  const ingredientItems = getCategoryItems(feedCatalog, 'Feed Ingredients');
  const additiveItems = getCategoryItems(feedCatalog, 'Minerals & Additives');
  const allIngredientFallback =
    ingredientItems.length > 0 ? ingredientItems : feedCatalog.flatMap((c) => c.items);

  const [batchDate, setBatchDate] = useState(todayLocal());
  const [batchName, setBatchName] = useState('Mixed Feed');
  const [notes, setNotes] = useState('');
  const [ingredientRows, setIngredientRows] = useState<BatchRow[]>([
    { feed_item_id: '', quantity: '', unit: 'kg' },
  ]);
  const [additiveRows, setAdditiveRows] = useState<BatchRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (editingBatch) {
      const addIds = new Set(additiveItems.map((i) => i.id));
      setBatchDate(editingBatch.batch_date);
      setBatchName(editingBatch.batch_name || 'Mixed Feed');
      setNotes(editingBatch.notes || '');
      const nextIng: BatchRow[] = [];
      const nextAdd: BatchRow[] = [];
      for (const it of editingBatch.items || []) {
        const row: BatchRow = {
          feed_item_id: String(it.feed_item_id),
          quantity: String(it.quantity_kg),
          unit: 'kg',
        };
        if (addIds.has(it.feed_item_id)) nextAdd.push(row);
        else nextIng.push(row);
      }
      setIngredientRows(
        nextIng.length > 0
          ? nextIng
          : [{ feed_item_id: allIngredientFallback[0] ? String(allIngredientFallback[0].id) : '', quantity: '', unit: 'kg' }]
      );
      setAdditiveRows(nextAdd);
      setError('');
      setSuccessMsg('');
      return;
    }
    if (allIngredientFallback.length === 0) return;
    setIngredientRows((prev) => {
      if (prev.length === 1 && !prev[0].feed_item_id) {
        return [{ ...prev[0], feed_item_id: String(allIngredientFallback[0].id) }];
      }
      return prev;
    });
  }, [editingBatch, feedCatalog]);

  const pickNextUnused = (items: { id: number }[], current: BatchRow[]) => {
    const used = new Set(current.map((r) => r.feed_item_id));
    for (const it of items) {
      if (!used.has(String(it.id))) return String(it.id);
    }
    return items[0] ? String(items[0].id) : '';
  };

  const totalBatchKg = Number(
    [...ingredientRows, ...additiveRows].reduce((sum, r) => sum + rowToKg(r), 0).toFixed(3)
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    const validItems = [...ingredientRows, ...additiveRows]
      .filter((r) => r.feed_item_id && rowToKg(r) > 0)
      .map((r) => ({
        feed_item_id: Number(r.feed_item_id),
        quantity_kg: Number(rowToKg(r).toFixed(3)),
      }));

    if (validItems.length === 0) {
      setError('Please enter at least one ingredient quantity to mix.');
      return;
    }

    setSaving(true);
    try {
      const res = editingBatch
        ? await api.updateFeedBatch(editingBatch.id, {
            batch_date: batchDate,
            batch_name: batchName.trim() || 'Mixed Feed',
            items: validItems,
            notes: notes.trim(),
          })
        : await api.createFeedBatch({
            batch_date: batchDate,
            batch_name: batchName.trim() || 'Mixed Feed',
            farm_id: farmId,
            items: validItems,
            notes: notes.trim(),
          });
      const costPerTon = (res.batch.cost_per_kg || 0) * KG_PER_TON;
      setSuccessMsg(
        `${editingBatch ? 'Updated' : 'Saved'} "${res.batch.batch_name}" (${fmtTons(res.batch.total_kg)} ${t('tons')})${
          costPerTon > 0 ? ` · Auto cost ${fmtRupees(costPerTon, 0)}/ton` : ''
        }.`
      );
      if (!editingBatch) {
        setIngredientRows([
          {
            feed_item_id: allIngredientFallback[0] ? String(allIngredientFallback[0].id) : '',
            quantity: '',
            unit: 'kg',
          },
        ]);
        setAdditiveRows([]);
        setNotes('');
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('logSaveFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-700">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-600">{t('date')}</label>
          <input
            type="date"
            required
            value={batchDate}
            onChange={(e) => setBatchDate(e.target.value)}
            className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-600">Batch Name</label>
          <input
            type="text"
            required
            value={batchName}
            onChange={(e) => setBatchName(e.target.value)}
            placeholder="e.g. Mixed Feed"
            className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-600">{t('notes')}</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional batch note"
            className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
          />
        </div>
      </div>

      {/* Feed Ingredients */}
      <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3.5">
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
                placeholder={row.unit === 'tons' ? 'e.g. 2.5' : 'e.g. 500'}
                className="h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm tabular-nums outline-none focus:border-emerald-600"
              />

              <select
                value={row.unit}
                onChange={(e) =>
                  setIngredientRows((prev) =>
                    prev.map((r, i) => (i === idx ? { ...r, unit: e.target.value as FeedUnit } : r))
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
                  onClick={() => setIngredientRows((prev) => prev.filter((_, i) => i !== idx))}
                  title={t('removeRow')}
                  className="inline-flex h-[38px] items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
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

      {/* Minerals & Additives */}
      {additiveItems.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3.5">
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
                    placeholder={row.unit === 'tons' ? 'e.g. 0.05' : 'e.g. 25'}
                    className="h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm tabular-nums outline-none focus:border-emerald-600"
                  />

                  <select
                    value={row.unit}
                    onChange={(e) =>
                      setAdditiveRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, unit: e.target.value as FeedUnit } : r))
                      )
                    }
                    className="h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm outline-none focus:border-emerald-600"
                  >
                    <option value="kg">{t('unitKg')}</option>
                    <option value="tons">{t('unitTons')}</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => setAdditiveRows((prev) => prev.filter((_, i) => i !== idx))}
                    title={t('removeRow')}
                    className="inline-flex h-[38px] items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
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

      {/* Footer: Total Batch + Save */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50/60 px-4 py-3">
        <div className="text-sm text-emerald-900 tabular-nums">
          <span className="font-medium">Total Batch:</span>{' '}
          <strong className="text-base">{fmtTons(totalBatchKg)} {t('tons')}</strong>
          <span className="ml-1.5 text-xs text-emerald-700">
            ({fmtNum(totalBatchKg, totalBatchKg % 1 === 0 ? 0 : 1)} {t('kg')})
          </span>
        </div>

        <div className="flex items-center gap-2">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {t('cancel')}
            </button>
          )}
          <button
            type="submit"
            disabled={saving || totalBatchKg <= 0}
            className="rounded-lg bg-emerald-700 px-5 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
          >
            {saving ? t('saving') : editingBatch ? t('saveChanges') : 'Save Mixed Batch'}
          </button>
        </div>
      </div>
    </form>
  );
}
