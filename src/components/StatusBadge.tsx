import type { LogStatus, VaccineComputedStatus } from '../types';
import { useI18n } from '../i18n/I18nContext';
import type { TranslationKey } from '../i18n/I18nContext';

const LOG_STYLES: Record<LogStatus | 'missing', { key: TranslationKey; cls: string }> = {
  approved: { key: 'statusLogged', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  pending: { key: 'statusLogged', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  flagged: { key: 'statusLogged', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  missing: { key: 'statusMissing', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
};

const VACCINE_STYLES: Record<VaccineComputedStatus, { key: TranslationKey; cls: string }> = {
  overdue: { key: 'statusOverdue', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  due_today: { key: 'statusDueToday', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  upcoming: { key: 'statusUpcoming', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  completed: { key: 'statusCompleted', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  skipped: { key: 'statusSkipped', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
};

export function LogStatusBadge({ status }: { status: LogStatus | 'missing' }) {
  const { t } = useI18n();
  const s = LOG_STYLES[status] || LOG_STYLES.pending;
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${s.cls}`}>
      {t(s.key)}
    </span>
  );
}

export function VaccineStatusBadge({ status }: { status: VaccineComputedStatus }) {
  const { t } = useI18n();
  const s = VACCINE_STYLES[status] || VACCINE_STYLES.upcoming;
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${s.cls}`}>
      {t(s.key)}
    </span>
  );
}
