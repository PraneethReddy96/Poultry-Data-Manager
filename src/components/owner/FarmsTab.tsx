import { type FormEvent, useState } from 'react';
import { Plus, Pencil, Trash2, X, Building2, ArrowRight, MapPin } from 'lucide-react';
import { api } from '../../api';
import type { Farm } from '../../types';
import { fmtNum, formatTraysAndEggs } from '../../utils/format';
import { useI18n } from '../../i18n/I18nContext';

interface FarmsTabProps {
  farms: Farm[];
  onOpenFarm: (farmId: number) => void;
  onManageSheds: (farmId: number) => void;
  onRefresh: () => void;
  onError: (msg: string) => void;
}

export function FarmsTab({ farms, onOpenFarm, onManageSheds, onRefresh, onError }: FarmsTabProps) {
  const { t } = useI18n();
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Farm | null>(null);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const openNew = () => {
    setEditing(null);
    setName('');
    setCode(`FARM-${String(farms.length + 1).padStart(2, '0')}`);
    setLocation('');
    setNotes('');
    setActive(true);
    setShowForm(true);
  };

  const openEdit = (f: Farm) => {
    setEditing(f);
    setName(f.name);
    setCode(f.code);
    setLocation(f.location || '');
    setNotes(f.notes || '');
    setActive(f.active);
    setShowForm(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.updateFarm(editing.id, { name, code, location, notes, active });
      } else {
        await api.createFarm({ name, code, location, notes });
      }
      setShowForm(false);
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (f: Farm) => {
    if (!window.confirm(`Delete farm "${f.name} (${f.code})"?`)) return;
    try {
      await api.deleteFarm(f.id);
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">{t('farmsIntro')}</p>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-800"
        >
          <Plus className="h-4 w-4" /> {t('addFarm')}
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSave} className="rounded-xl border border-emerald-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">
              {editing ? t('editFarmTitle', { name: editing.name }) : t('createNewFarm')}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('farmName')} *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('farmNamePlaceholder')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('farmCode')} *</label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="FARM-02"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('locationLabel')}</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder={t('locationPlaceholder')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('notes')}</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>

            {editing && (
              <div className="flex items-end pb-2">
                <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) => setActive(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                  />
                  {t('active')}
                </label>
              </div>
            )}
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
              {saving ? t('saving') : editing ? t('saveChanges') : t('createFarm')}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {farms.map((f) => (
          <div
            key={f.id}
            className={`flex h-full flex-col rounded-xl border p-5 ${
              f.active ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50/70'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                  <Building2 className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {f.code}
                  </div>
                  <h3 className="text-base font-semibold text-slate-900">{f.name}</h3>
                  {f.location && (
                    <div className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                      <MapPin className="h-3 w-3" /> {f.location}
                    </div>
                  )}
                </div>
              </div>
              <span
                className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                  f.active
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 bg-slate-100 text-slate-500'
                }`}
              >
                {f.active ? t('active') : t('inactive')}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5 rounded-lg bg-slate-50 p-3 text-xs">
              <div className="min-w-0">
                <div className="truncate text-slate-500">{t('shedsCountLabel')}</div>
                <div className="mt-0.5 truncate font-semibold tabular-nums text-slate-900">
                  {f.shed_count ?? 0}
                </div>
              </div>
              <div className="min-w-0">
                <div className="truncate text-slate-500">{t('liveBirds')}</div>
                <div className="mt-0.5 truncate font-semibold tabular-nums text-slate-900">
                  {fmtNum(f.live_birds ?? 0)}
                </div>
              </div>
              <div className="min-w-0">
                <div className="truncate text-slate-500">{t('todayTraysLabel')}</div>
                <div className="mt-0.5 break-words font-semibold tabular-nums text-emerald-700">
                  {formatTraysAndEggs(
                    f.today_good_eggs ?? Math.round((f.today_eggs_trays ?? 0) * 30),
                    t('traysShort'),
                    t('eggsWord')
                  )}
                </div>
              </div>
              <div className="min-w-0">
                <div className="truncate text-slate-500">{t('supervisorsCountLabel')}</div>
                <div className="mt-0.5 truncate font-semibold tabular-nums text-slate-900">
                  {f.supervisor_count ?? 0}
                </div>
              </div>
            </div>

            <div className="mt-auto pt-3">
              {(f.missing_today ?? 0) > 0 && (
                <div className="mb-2.5 text-xs font-medium text-amber-700">
                  {t('missingTodayAlert', {
                    count: f.missing_today ?? 0,
                    word: f.missing_today === 1 ? t('shedSingular') : t('shedPlural'),
                  })}
                </div>
              )}
              <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
                {!f.active && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await api.updateFarm(f.id, { active: true });
                        onRefresh();
                      } catch (err) {
                        onError(err instanceof Error ? err.message : t('logSaveFailed'));
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                  >
                    Restore
                  </button>
                )}
              <button
                type="button"
                onClick={() => openEdit(f)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Pencil className="h-3.5 w-3.5" /> {t('edit')}
              </button>
              <button
                type="button"
                onClick={() => handleDelete(f)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:border-rose-200 hover:bg-rose-50"
                title={t('delete')}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onManageSheds(f.id)}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
              >
                {t('manageShedsBtn')}
              </button>
              <button
                type="button"
                onClick={() => onOpenFarm(f.id)}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
              >
                {t('openFarm')} <ArrowRight className="h-3.5 w-3.5" />
              </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
