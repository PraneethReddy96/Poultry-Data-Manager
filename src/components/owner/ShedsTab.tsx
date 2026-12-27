import { type FormEvent, useState } from 'react';
import { Plus, Pencil, Archive, X } from 'lucide-react';
import { api } from '../../api';
import type { Shed } from '../../types';
import { LogStatusBadge } from '../StatusBadge';
import { BIRD_TYPES, fmtNum, formatShortDate, todayLocal } from '../../utils/format';
import { useI18n } from '../../i18n/I18nContext';

interface ShedsTabProps {
  sheds: Shed[];
  onRefresh: () => void;
  onError: (msg: string) => void;
}

export function ShedsTab({ sheds, onRefresh, onError }: ShedsTabProps) {
  const { t, tBirdType } = useI18n();
  const [editing, setEditing] = useState<Shed | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [capacity, setCapacity] = useState('5000');
  const [initialBirds, setInitialBirds] = useState('4500');
  const [birdType, setBirdType] = useState('Layer');
  const [breed, setBreed] = useState('BV-300');
  const [placementDate, setPlacementDate] = useState(todayLocal());
  const [status, setStatus] = useState<'active' | 'rest' | 'archived'>('active');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const openNew = () => {
    setEditing(null);
    setCode(`SH-${String(sheds.length + 1).padStart(2, '0')}`);
    setName('');
    setCapacity('5000');
    setInitialBirds('4500');
    setBirdType('Layer');
    setBreed('');
    setPlacementDate(todayLocal());
    setStatus('active');
    setNotes('');
    setShowForm(true);
  };

  const openEdit = (shed: Shed) => {
    setEditing(shed);
    setCode(shed.code);
    setName(shed.name);
    setCapacity(String(shed.capacity));
    setInitialBirds(String(shed.initial_birds));
    setBirdType(shed.bird_type);
    setBreed(shed.breed || '');
    setPlacementDate(shed.placement_date);
    setStatus(shed.status);
    setNotes(shed.notes || '');
    setShowForm(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        code,
        name,
        capacity: Number(capacity || 0),
        initial_birds: Number(initialBirds || 0),
        bird_type: birdType,
        breed,
        placement_date: placementDate,
        status,
        notes,
      };
      if (editing) {
        await api.updateShed(editing.id, payload);
      } else {
        await api.createShed(payload);
      }
      setShowForm(false);
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleCull = async (shed: Shed) => {
    try {
      await api.setShedCulled(shed.id, shed.is_culled ? { clear: true } : { culled_date: todayLocal() });
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    }
  };

  const handleArchive = async (shed: Shed) => {
    try {
      await api.deleteShed(shed.id);
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">{t('shedsIntro')}</p>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-800"
        >
          <Plus className="h-4 w-4" /> {t('addShed')}
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSave} className="rounded-xl border border-emerald-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">
              {editing ? t('editShed', { code: editing.code }) : t('addNewShed')}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('shedCode')} *</label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="SH-05"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase outline-none focus:border-emerald-600"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('shedName')} *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('shedNamePlaceholder')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('status')}</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as 'active' | 'rest' | 'archived')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
              >
                <option value="active">{t('active')}</option>
                <option value="rest">{t('rest')}</option>
                <option value="archived">{t('archived')}</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('birdType')}</label>
              <select
                value={birdType}
                onChange={(e) => setBirdType(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
              >
                {BIRD_TYPES.map((bt) => (
                  <option key={bt} value={bt}>
                    {tBirdType(bt)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('breed')}</label>
              <input
                type="text"
                value={breed}
                onChange={(e) => setBreed(e.target.value)}
                placeholder="e.g. BV-300"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('shedCapacity')}</label>
              <input
                type="number"
                min="0"
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('initialBirdCount')}</label>
              <input
                type="number"
                min="0"
                value={initialBirds}
                onChange={(e) => setInitialBirds(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('placementDate')}</label>
              <input
                type="date"
                required
                value={placementDate}
                onChange={(e) => setPlacementDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('notes')}</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('shedNotesPlaceholder')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div className="mt-5 flex justify-end gap-2">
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
              {saving ? t('saving') : editing ? t('saveChanges') : t('createShed')}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {sheds.map((shed) => (
          <div key={shed.id} className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {shed.code} · {tBirdType(shed.bird_type)} {shed.breed ? `(${shed.breed})` : ''}
                </div>
                <h3 className="text-base font-semibold text-slate-900">{shed.name}</h3>
              </div>
              <div className="flex items-center gap-2">
                {shed.status === 'active' ? (
                  <LogStatusBadge status={shed.today_log ? 'approved' : 'missing'} />
                ) : (
                  <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                    {shed.status === 'rest' ? t('rest') : t('archived')}
                  </span>
                )}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3 rounded-lg bg-slate-50 p-3 text-xs">
              <div>
                <div className="text-slate-500">{t('liveCapacity')}</div>
                <div className="mt-0.5 font-semibold tabular-nums text-slate-900">
                  {fmtNum(shed.live_birds)} / {fmtNum(shed.capacity)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">{t('flockAge')}</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-semibold tabular-nums text-slate-900">
                  <span>
                    {shed.age_weeks} {t('weeksShort')}
                  </span>
                  {shed.is_culled && (
                    <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-medium text-rose-700">
                      {t('culledBadge')}
                    </span>
                  )}
                </div>
              </div>
              <div>
                <div className="text-slate-500">{t('placed')}</div>
                <div className="mt-0.5 font-semibold text-slate-900">
                  {formatShortDate(shed.placement_date)}
                </div>
              </div>
            </div>

            {(shed.overdue_vaccines > 0 || shed.due_today_vaccines > 0) && (
              <div className="mt-3 text-xs font-medium text-rose-700">
                {t('overdueDueSummary', {
                  overdue: shed.overdue_vaccines,
                  due: shed.due_today_vaccines,
                })}
              </div>
            )}

            {shed.notes && <p className="mt-2 text-xs text-slate-500">{shed.notes}</p>}

            <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
              {shed.status === 'active' && (
                <button
                  type="button"
                  onClick={() => handleToggleCull(shed)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                    shed.is_culled
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      : 'border-rose-200 bg-white text-rose-700 hover:bg-rose-50'
                  }`}
                >
                  {shed.is_culled ? t('resumeCounting') : t('markCulled')}
                </button>
              )}
              <button
                type="button"
                onClick={() => openEdit(shed)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Pencil className="h-3.5 w-3.5" /> {t('edit')}
              </button>
              {shed.status !== 'archived' && (
                <button
                  type="button"
                  onClick={() => handleArchive(shed)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                >
                  <Archive className="h-3.5 w-3.5" /> {t('archive')}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
