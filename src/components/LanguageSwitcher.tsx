import { Globe } from 'lucide-react';
import { LANG_OPTIONS, type Lang } from '../i18n/translations';
import { useI18n } from '../i18n/I18nContext';

const SHORT_LABELS: Record<Lang, string> = {
  en: 'EN',
  te: 'తె',
  hi: 'हि',
};

export function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { lang, setLang } = useI18n();

  return (
    <>
      {/* Compact dropdown on narrow mobile screens so page titles never clip */}
      {compact && (
        <label className="relative inline-flex items-center sm:hidden">
          <Globe className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-slate-400" />
          <select
            value={lang}
            onChange={(e) => setLang(e.target.value as Lang)}
            aria-label="Language"
            className="h-[30px] rounded-lg border border-slate-200 bg-slate-50 pl-6 pr-2 text-xs font-medium text-slate-700 outline-none focus:border-emerald-600"
          >
            {LANG_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {SHORT_LABELS[opt.code]} · {opt.nativeLabel}
              </option>
            ))}
          </select>
        </label>
      )}

      {/* Full pill toggle on tablet/desktop (or when compact is false) */}
      <div
        className={`${compact ? 'hidden sm:inline-flex' : 'inline-flex'} items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 p-0.5 ${
          compact ? 'text-[11px]' : 'text-xs'
        }`}
        role="group"
        aria-label="Language"
      >
        {!compact && <Globe className="ml-1.5 mr-0.5 h-3.5 w-3.5 text-slate-400" />}
        {LANG_OPTIONS.map((opt) => {
          const active = lang === opt.code;
          return (
            <button
              key={opt.code}
              type="button"
              onClick={() => setLang(opt.code)}
              className={`rounded-md px-2 py-1 font-medium whitespace-nowrap transition-colors ${
                active
                  ? 'bg-white text-emerald-800 shadow-xs ring-1 ring-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.nativeLabel}
            </button>
          );
        })}
      </div>
    </>
  );
}
