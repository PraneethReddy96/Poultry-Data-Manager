import { type FormEvent, useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { api } from '../../api';
import type { EggSaleRecord, SalesResponse, Shed } from '../../types';
import {
  EGGS_PER_TRAY,
  fmtCompactNum,
  fmtCompactRupees,
  fmtNum,
  fmtRupees,
  formatShortDate,
  splitEggsToTrays,
  todayLocal,
} from '../../utils/format';
import { useI18n } from '../../i18n/I18nContext';
import { KpiValue } from '../KpiValue';

function fmtRateInput(val: number, decimals = 2): string {
  if (!Number.isFinite(val) || val <= 0) return '';
  return String(Number(val.toFixed(decimals)));
}

function formatEditedStamp(iso: string | null | undefined): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

interface SalesRegisterTabProps {
  data: SalesResponse | null;
  sheds: Shed[];
  farmId?: number;
  canDelete: boolean;
  onRefresh: () => void;
  onError: (msg: string) => void;
}

export function SalesRegisterTab({
  data,
  sheds,
  farmId,
  canDelete,
  onRefresh,
  onError,
}: SalesRegisterTabProps) {
  const { t } = useI18n();
  const [showForm, setShowForm] = useState(false);
  const [editingSale, setEditingSale] = useState<EggSaleRecord | null>(null);
  const [saleDate, setSaleDate] = useState(todayLocal());
  const [shedId, setShedId] = useState<string>('');
  const [traysSold, setTraysSold] = useState('');
  const [looseSold, setLooseSold] = useState('0');
  const [ratePerEgg, setRatePerEgg] = useState('5.5');
  const [ratePerTray, setRatePerTray] = useState(fmtRateInput(5.5 * EGGS_PER_TRAY, 2));
  const [buyerName, setBuyerName] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'pending'>('paid');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const s = data?.summary;
  const totalSoldEggs =
    Math.max(0, Math.round(Number(traysSold || 0))) * EGGS_PER_TRAY +
    Math.max(0, Math.round(Number(looseSold || 0)));
  const previewTotal = totalSoldEggs * Math.max(0, Number(ratePerEgg || 0));

  const resetForm = () => {
    setEditingSale(null);
    setSaleDate(todayLocal());
    setShedId('');
    setTraysSold('');
    setLooseSold('0');
    setRatePerEgg('5.5');
    setRatePerTray(fmtRateInput(5.5 * EGGS_PER_TRAY, 2));
    setBuyerName('');
    setPaymentStatus('paid');
    setNotes('');
  };

  const openCreateForm = () => {
    resetForm();
    setShowForm(true);
  };

  const openEditForm = (row: EggSaleRecord) => {
    const sp = splitEggsToTrays(row.quantity_eggs);
    setEditingSale(row);
    setSaleDate(row.date);
    setShedId(row.shed_id ? String(row.shed_id) : '');
    setTraysSold(String(sp.trays));
    setLooseSold(String(sp.loose));
    setRatePerEgg(fmtRateInput(row.rate_per_egg, 2) || '0');
    setRatePerTray(fmtRateInput(row.rate_per_egg * EGGS_PER_TRAY, 2) || '0');
    setBuyerName(row.buyer_name || '');
    setPaymentStatus(row.payment_status);
    setNotes(row.notes || '');
    setShowForm(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (totalSoldEggs <= 0) {
      onError('Enter at least 1 tray or loose egg sold.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        sale_date: saleDate,
        shed_id: shedId ? Number(shedId) : null,
        quantity_eggs: totalSoldEggs,
        rate_per_egg: Number(ratePerEgg || 0),
        buyer_name: buyerName,
        payment_status: paymentStatus,
        notes,
      };
      if (editingSale) {
        await api.updateSale(editingSale.id, payload);
      } else {
        await api.createSale({
          ...payload,
          farm_id: farmId,
        });
      }
      resetForm();
      setShowForm(false);
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePayment = async (id: number, current: 'paid' | 'pending') => {
    try {
      await api.updateSaleStatus(id, current === 'paid' ? 'pending' : 'paid');
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await api.deleteSale(id);
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-800"
        >
          <Plus className="h-4 w-4 shrink-0" /> {t('recordSale')}
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="min-w-0 overflow-hidden rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-emerald-800">{t('totalRevenue')}</div>
          <KpiValue
            exact={fmtRupees(s?.total_revenue ?? 0)}
            compact={fmtCompactRupees(s?.total_revenue ?? 0)}
            className="text-emerald-900"
          />
        </div>

        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('totalSoldEggs')}</div>
          <KpiValue
            exact={fmtNum(s?.total_eggs_sold ?? 0)}
            compact={fmtCompactNum(s?.total_eggs_sold ?? 0)}
          />
        </div>

        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('avgSaleRate')}</div>
          <KpiValue exact={fmtRupees(s?.avg_rate ?? 0, 2)} />
        </div>

        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="truncate text-xs font-medium text-slate-500">{t('pendingPayments')}</div>
          <KpiValue
            exact={fmtRupees(s?.pending_amount ?? 0)}
            compact={fmtCompactRupees(s?.pending_amount ?? 0)}
            className={(s?.pending_amount ?? 0) > 0 ? 'text-amber-700' : 'text-slate-900'}
          />
        </div>
      </div>

      {showForm && (
        <form onSubmit={handleSubmit} className="rounded-xl border border-emerald-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">
              {editingSale ? 'Edit Sale' : t('recordSale')}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('date')}</label>
              <input
                type="date"
                required
                value={saleDate}
                onChange={(e) => setSaleDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('shed')}</label>
              <select
                value={shedId}
                onChange={(e) => setShedId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
              >
                <option value="">{t('allSheds')}</option>
                {sheds.map((sh) => (
                  <option key={sh.id} value={String(sh.id)}>
                    {sh.code} — {sh.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('buyerName')}</label>
              <input
                type="text"
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                placeholder={t('buyerPlaceholder')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block truncate text-xs font-medium text-slate-600">
                    {t('traysCountLabel')} *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    value={traysSold}
                    onChange={(e) => setTraysSold(e.target.value)}
                    placeholder="e.g. 400"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block truncate text-xs font-medium text-slate-600">
                    {t('looseEggsLabel')}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    value={looseSold}
                    onChange={(e) => setLooseSold(e.target.value)}
                    placeholder="0–29"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums outline-none focus:border-emerald-600"
                  />
                </div>
              </div>
              {totalSoldEggs > 0 && (
                <div className="mt-1 text-[11px] font-medium text-emerald-700 tabular-nums">
                  = {fmtNum(totalSoldEggs)} {t('eggsWord')}
                </div>
              )}
            </div>
            <div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block truncate text-xs font-medium text-slate-600">
                    {t('eggRatePerEggCol')} *
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    value={ratePerEgg}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setRatePerEgg(raw);
                      setRatePerTray(raw === '' ? '' : fmtRateInput(Number(raw) * EGGS_PER_TRAY, 2));
                    }}
                    placeholder="5.50"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block truncate text-xs font-medium text-slate-600">
                    {t('eggRatePerTrayCol')}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    inputMode="decimal"
                    value={ratePerTray}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setRatePerTray(raw);
                      setRatePerEgg(raw === '' ? '' : fmtRateInput(Number(raw) / EGGS_PER_TRAY, 2));
                    }}
                    placeholder="165"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums outline-none focus:border-emerald-600"
                  />
                </div>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('paymentStatus')}</label>
              <select
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value as 'paid' | 'pending')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
              >
                <option value="paid">{t('paid')}</option>
                <option value="pending">{t('paymentPending')}</option>
              </select>
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('notes')}</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <div className="text-sm text-slate-600">
              {t('salesValueCalc')}:{' '}
              <strong className="text-emerald-700 tabular-nums">{fmtRupees(previewTotal)}</strong>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  resetForm();
                }}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                {saving ? t('saving') : editingSale ? t('saveChanges') : t('save')}
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">{t('date')}</th>
                <th className="px-4 py-3">{t('shed')}</th>
                <th className="px-4 py-3">{t('buyerName')}</th>
                <th className="px-4 py-3 text-right">{t('traysColShort')}</th>
                <th className="px-4 py-3 text-right">{t('looseEggsCol')}</th>
                <th className="px-4 py-3 text-right">{t('totalEggsLabel').replace(':', '')}</th>
                <th className="px-4 py-3 text-right">{t('eggRatePerEggCol')} / {t('trayWord')}</th>
                <th className="px-4 py-3 text-right">{t('salesValueCalc')}</th>
                <th className="px-4 py-3">{t('source')}</th>
                <th className="px-4 py-3">{t('paymentStatus')}</th>
                <th className="px-4 py-3 text-right">{t('action')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.sales || []).map((row) => {
                const sp = splitEggsToTrays(row.quantity_eggs);
                const isEdited = (row.edit_count ?? 0) > 0 || Boolean(row.edited_at);
                const editedLabel = isEdited
                  ? [
                      row.edited_by_name ? `by ${row.edited_by_name}` : '',
                      formatEditedStamp(row.edited_at),
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : '';
                return (
                <tr key={`${row.source}-${row.id}`} className="hover:bg-slate-50/70">
                  <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>{formatShortDate(row.date)}</span>
                      {isEdited && (
                        <span
                          title={editedLabel ? `Edited ${editedLabel}` : 'Edited'}
                          className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800"
                        >
                          Edited
                        </span>
                      )}
                    </div>
                    {isEdited && editedLabel && (
                      <div className="mt-0.5 text-[10px] font-normal text-amber-700/90">
                        {editedLabel}
                      </div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                    {row.shed_code || t('allSheds')}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{row.buyer_name || t('none')}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-slate-900">
                    {fmtNum(sp.trays)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-600">
                    {sp.loose}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-600">
                    {fmtNum(row.quantity_eggs)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-600">
                    <div>{fmtRupees(row.rate_per_egg, 2)}</div>
                    <div className="text-[10px] text-slate-400">
                      {fmtRupees(row.rate_per_egg * EGGS_PER_TRAY, 0)}/{t('trayWord')}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                    {fmtRupees(row.total_amount)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                    {row.source === 'daily_log' ? t('fromDailyLog') : t('directSale')}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    {row.source === 'sale' ? (
                      <button
                        type="button"
                        onClick={() => handleTogglePayment(row.id, row.payment_status)}
                        title={row.payment_status === 'paid' ? t('markPending') : t('markPaid')}
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                          row.payment_status === 'paid'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-amber-200 bg-amber-50 text-amber-700'
                        }`}
                      >
                        {row.payment_status === 'paid' ? t('paid') : t('paymentPending')}
                      </button>
                    ) : (
                      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                        {t('paid')}
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {row.source === 'sale' ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditForm(row)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          title={t('edit')}
                        >
                          <Pencil className="h-3.5 w-3.5" /> {t('edit')}
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => handleDelete(row.id)}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                            title={t('delete')}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">{t('none')}</span>
                    )}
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
