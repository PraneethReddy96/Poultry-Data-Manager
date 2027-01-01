import { type FormEvent, useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { api } from '../../api';
import type { MedicineLog, Shed } from '../../types';
import { VACCINE_METHODS, fmtCompactRupees, fmtRupees, formatShortDate, todayLocal } from '../../utils/format';
import { useI18n } from '../../i18n/I18nContext';
import { KpiValue } from '../KpiValue';

interface MedicineRegisterTabProps {
  medicines: MedicineLog[];
  totalCost: number;
  sheds: Shed[];
  canDelete: boolean;
  onRefresh: () => void;
  onError: (msg: string) => void;
}

export function MedicineRegisterTab({
  medicines,
  totalCost,
  sheds,
  canDelete,
  onRefresh,
  onError,
}: MedicineRegisterTabProps) {
  const { t, tVaccineMethod } = useI18n();
  const [showForm, setShowForm] = useState(false);
  const [editingMed, setEditingMed] = useState<MedicineLog | null>(null);
  const [shedId, setShedId] = useState<number>(sheds[0]?.id ?? 0);
  const [logDate, setLogDate] = useState(todayLocal());
  const [medicineName, setMedicineName] = useState('');
  const [category, setCategory] = useState<'medicine' | 'vitamin' | 'supplement' | 'dewormer' | 'disinfectant'>('vitamin');
  const [dose, setDose] = useState('');
  const [method, setMethod] = useState('Drinking Water');
  const [durationDays, setDurationDays] = useState('1');
  const [cost, setCost] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const categoryLabel = (c: MedicineLog['category']) => {
    if (c === 'medicine') return t('catMedicine');
    if (c === 'vitamin') return t('catVitamin');
    if (c === 'supplement') return t('catSupplement');
    if (c === 'dewormer') return t('catDewormer');
    return t('catDisinfectant');
  };

  const resetForm = () => {
    setEditingMed(null);
    setShedId(sheds[0]?.id ?? 0);
    setLogDate(todayLocal());
    setMedicineName('');
    setCategory('vitamin');
    setDose('');
    setMethod('Drinking Water');
    setDurationDays('1');
    setCost('');
    setReason('');
    setNotes('');
  };

  const openEditForm = (m: MedicineLog) => {
    setEditingMed(m);
    setShedId(m.shed_id);
    setLogDate(m.log_date);
    setMedicineName(m.medicine_name);
    setCategory(m.category);
    setDose(m.dose || '');
    setMethod(m.method || 'Drinking Water');
    setDurationDays(String(m.duration_days || 1));
    setCost(m.cost > 0 ? String(m.cost) : '');
    setReason(m.reason || '');
    setNotes(m.notes || '');
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        shed_id: shedId || sheds[0]?.id,
        log_date: logDate,
        medicine_name: medicineName,
        category,
        dose,
        method,
        duration_days: Number(durationDays || 1),
        cost: Number(cost || 0),
        reason,
        notes,
      };
      if (editingMed) {
        await api.updateMedicine(editingMed.id, payload);
      } else {
        await api.createMedicine(payload);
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

  const handleDelete = async (id: number) => {
    try {
      await api.deleteMedicine(id);
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 max-w-full overflow-hidden rounded-xl border border-slate-200 bg-white px-4 py-3.5 sm:px-5">
          <div className="truncate text-xs font-medium text-slate-500">{t('totalMedicineCost')}</div>
          <KpiValue
            exact={fmtRupees(totalCost)}
            compact={fmtCompactRupees(totalCost)}
          />
        </div>

        <button
          type="button"
          onClick={() => {
            resetForm();
            setShowForm(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2.5 text-sm font-medium text-white hover:bg-emerald-800"
        >
          <Plus className="h-4 w-4" /> {t('addMedicine')}
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSubmit} className="rounded-xl border border-emerald-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">
              {editingMed ? 'Edit Medicine Entry' : t('addMedicine')}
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
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('shed')}</label>
              <select
                value={shedId || sheds[0]?.id || ''}
                onChange={(e) => setShedId(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
              >
                {sheds.map((sh) => (
                  <option key={sh.id} value={sh.id}>
                    {sh.code} — {sh.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('date')}</label>
              <input
                type="date"
                required
                value={logDate}
                onChange={(e) => setLogDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('category')}</label>
              <select
                value={category}
                onChange={(e) =>
                  setCategory(
                    e.target.value as 'medicine' | 'vitamin' | 'supplement' | 'dewormer' | 'disinfectant'
                  )
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
              >
                <option value="vitamin">{t('catVitamin')}</option>
                <option value="supplement">{t('catSupplement')}</option>
                <option value="medicine">{t('catMedicine')}</option>
                <option value="dewormer">{t('catDewormer')}</option>
                <option value="disinfectant">{t('catDisinfectant')}</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('medicineName')} *</label>
              <input
                type="text"
                required
                value={medicineName}
                onChange={(e) => setMedicineName(e.target.value)}
                placeholder={t('medicinePlaceholder')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('doseOptional')}</label>
              <input
                type="text"
                value={dose}
                onChange={(e) => setDose(e.target.value)}
                placeholder="e.g. 1 ml / 2L water"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('method')}</label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
              >
                {VACCINE_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {tVaccineMethod(m)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('durationDays')}</label>
              <input
                type="number"
                min="1"
                value={durationDays}
                onChange={(e) => setDurationDays(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('costRupees')}</label>
              <input
                type="number"
                min="0"
                step="1"
                value={cost}
                onChange={(e) => setCost(e.target.value)}
                placeholder="0"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('reason')}</label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t('reasonPlaceholder')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div className="mt-4 flex justify-end gap-2">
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
              {saving ? t('saving') : editingMed ? t('saveChanges') : t('save')}
            </button>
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
                <th className="px-4 py-3">{t('medicineName')}</th>
                <th className="px-4 py-3">{t('category')}</th>
                <th className="px-4 py-3">{t('methodAndDose')}</th>
                <th className="px-4 py-3">{t('reason')}</th>
                <th className="px-4 py-3 text-right">{t('costRupees')}</th>
                {canDelete && <th className="px-4 py-3 text-right">{t('action')}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {medicines.length === 0 ? (
                <tr>
                  <td colSpan={canDelete ? 8 : 7} className="px-4 py-8 text-center text-slate-500">
                    {t('noMedicinesYet')}
                  </td>
                </tr>
              ) : (
                medicines.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                      {formatShortDate(m.log_date)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">{m.shed_code}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {m.medicine_name}
                      <span className="ml-1.5 text-xs font-normal text-slate-400">
                        ({m.duration_days}d)
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-700">
                        {categoryLabel(m.category)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {tVaccineMethod(m.method)}
                      {m.dose ? ` · ${m.dose}` : ''}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{m.reason || t('none')}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums font-medium text-slate-900">
                      {m.cost > 0 ? fmtRupees(m.cost) : t('none')}
                    </td>
                    {canDelete && (
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditForm(m)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            title={t('edit')}
                          >
                            <Pencil className="h-3.5 w-3.5" /> {t('edit')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(m.id)}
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
    </div>
  );
}
