import { type FormEvent, useState } from 'react';
import { Plus, Trash2, Check, RotateCcw, X } from 'lucide-react';
import { api } from '../../api';
import type { Shed, VaccineSchedule } from '../../types';
import { VaccineStatusBadge } from '../StatusBadge';
import { VACCINE_METHODS, formatShortDate, todayLocal } from '../../utils/format';
import { useI18n } from '../../i18n/I18nContext';

interface VaccinesTabProps {
  vaccines: VaccineSchedule[];
  sheds: Shed[];
  onRefresh: () => void;
  onError: (msg: string) => void;
}

export function VaccinesTab({ vaccines, sheds, onRefresh, onError }: VaccinesTabProps) {
  const { t, tVaccineMethod } = useI18n();
  const [filter, setFilter] = useState('all');
  const [shedFilter, setShedFilter] = useState('all');
  const [showForm, setShowForm] = useState(false);

  const [selectedShedIds, setSelectedShedIds] = useState<number[]>(sheds.slice(0, 1).map((s) => s.id));
  const [vaccineName, setVaccineName] = useState('');
  const [dateMode, setDateMode] = useState<'date' | 'age'>('date');
  const [dueDate, setDueDate] = useState(todayLocal());
  const [targetAgeDays, setTargetAgeDays] = useState('');
  const [method, setMethod] = useState('Drinking Water');
  const [dose, setDose] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const filtered = vaccines.filter((v) => {
    if (shedFilter !== 'all' && String(v.shed_id) !== shedFilter) return false;
    if (filter !== 'all' && v.computed_status !== filter) return false;
    return true;
  });

  const toggleShed = (id: number) => {
    setSelectedShedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (selectedShedIds.length === 0) {
      onError(t('applyToSheds'));
      return;
    }
    setSaving(true);
    try {
      await api.createVaccine({
        shed_ids: selectedShedIds,
        vaccine_name: vaccineName,
        due_date: dateMode === 'date' ? dueDate : undefined,
        target_age_days: dateMode === 'age' ? Number(targetAgeDays) : undefined,
        method,
        dose,
        notes,
      });
      setVaccineName('');
      setDose('');
      setNotes('');
      setTargetAgeDays('');
      setShowForm(false);
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (id: number, status: 'completed' | 'scheduled' | 'skipped') => {
    try {
      await api.updateVaccine(id, { status });
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await api.deleteVaccine(id);
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'all', label: t('all') },
            { id: 'overdue', label: t('statusOverdue') },
            { id: 'due_today', label: t('statusDueToday') },
            { id: 'upcoming', label: t('statusUpcoming') },
            { id: 'completed', label: t('statusCompleted') },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                filter === f.id
                  ? 'border-emerald-700 bg-emerald-700 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {f.label}
            </button>
          ))}
          <select
            value={shedFilter}
            onChange={(e) => setShedFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-emerald-600"
          >
            <option value="all">{t('allSheds')}</option>
            {sheds.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.code}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowForm(true);
            if (selectedShedIds.length === 0 && sheds[0]) {
              setSelectedShedIds([sheds[0].id]);
            }
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-800"
        >
          <Plus className="h-4 w-4" /> {t('addVaccine')}
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleCreate} className="rounded-xl border border-emerald-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">{t('scheduleNewVaccine')}</h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-4">
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-sm font-medium text-slate-700">{t('applyToSheds')}</label>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedShedIds(
                      selectedShedIds.length === sheds.length ? [] : sheds.map((s) => s.id)
                    )
                  }
                  className="text-xs font-medium text-emerald-700 hover:underline"
                >
                  {selectedShedIds.length === sheds.length ? t('clearAll') : t('selectAllSheds')}
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {sheds.map((s) => {
                  const selected = selectedShedIds.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => toggleShed(s.id)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                        selected
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {s.code} — {s.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">{t('vaccineName')} *</label>
                <input
                  type="text"
                  required
                  value={vaccineName}
                  onChange={(e) => setVaccineName(e.target.value)}
                  placeholder={t('vaccineNamePlaceholder')}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">{t('scheduleBy')}</label>
                <div className="flex gap-1 rounded-lg border border-slate-300 p-0.5">
                  <button
                    type="button"
                    onClick={() => setDateMode('date')}
                    className={`flex-1 rounded-md py-1.5 text-xs font-medium ${
                      dateMode === 'date' ? 'bg-slate-900 text-white' : 'text-slate-600'
                    }`}
                  >
                    {t('specificDate')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDateMode('age')}
                    className={`flex-1 rounded-md py-1.5 text-xs font-medium ${
                      dateMode === 'age' ? 'bg-slate-900 text-white' : 'text-slate-600'
                    }`}
                  >
                    {t('flockAgeDays')}
                  </button>
                </div>
              </div>

              <div>
                {dateMode === 'date' ? (
                  <>
                    <label className="mb-1 block text-xs font-medium text-slate-600">{t('dueDate')} *</label>
                    <input
                      type="date"
                      required
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                    />
                  </>
                ) : (
                  <>
                    <label className="mb-1 block text-xs font-medium text-slate-600">
                      {t('targetAgeLabel')} *
                    </label>
                    <input
                      type="number"
                      required
                      min="0"
                      value={targetAgeDays}
                      onChange={(e) => setTargetAgeDays(e.target.value)}
                      placeholder="e.g. 210"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                    />
                  </>
                )}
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
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">{t('doseOptional')}</label>
                <input
                  type="text"
                  value={dose}
                  onChange={(e) => setDose(e.target.value)}
                  placeholder={t('dosePlaceholder')}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">{t('instructionsNotes')}</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t('instructionsPlaceholder')}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                {saving ? t('scheduling') : t('saveSchedule')}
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
                <th className="px-4 py-3">{t('dueDate')}</th>
                <th className="px-4 py-3">{t('shed')}</th>
                <th className="px-4 py-3">{t('vaccine')}</th>
                <th className="px-4 py-3">{t('methodAndDose')}</th>
                <th className="px-4 py-3">{t('notes')}</th>
                <th className="px-4 py-3">{t('status')}</th>
                <th className="px-4 py-3 text-right">{t('actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    {t('noVaccinesFilter')}
                  </td>
                </tr>
              ) : (
                filtered.map((v) => (
                  <tr key={v.id} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-4 py-3">
                      <div className="font-medium text-slate-900">{formatShortDate(v.due_date)}</div>
                      {v.age_at_due_days != null && v.age_at_due_days >= 0 && (
                        <div className="text-[11px] text-slate-500">
                          {t('weekNum', { num: (v.age_at_due_days / 7).toFixed(0) })}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                      <div className="font-medium">{v.shed_code}</div>
                      <div className="text-[11px] text-slate-500">{v.shed_name}</div>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">{v.vaccine_name}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {tVaccineMethod(v.method)}
                      {v.dose ? <div className="text-xs text-slate-400">{v.dose}</div> : null}
                    </td>
                    <td className="max-w-xs px-4 py-3 text-xs text-slate-500">{v.notes || t('none')}</td>
                    <td className="px-4 py-3">
                      <VaccineStatusBadge status={v.computed_status} />
                      {v.completed_date && (
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {t('doneDate', { date: formatShortDate(v.completed_date) })}
                          {v.completed_by_name ? ` · ${v.completed_by_name}` : ''}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {v.status === 'scheduled' ? (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(v.id, 'completed')}
                            className="rounded-lg border border-emerald-200 bg-emerald-50 p-1.5 text-emerald-700 hover:bg-emerald-100"
                            title={t('markCompleted')}
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(v.id, 'scheduled')}
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
                            title={t('reopenScheduled')}
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDelete(v.id)}
                          className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                          title={t('delete')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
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
