import { type FormEvent, useState } from 'react';
import { Feather, AlertCircle } from 'lucide-react';
import { api } from '../api';
import type { User } from '../types';
import { useI18n } from '../i18n/I18nContext';
import { LanguageSwitcher } from '../components/LanguageSwitcher';

interface LoginPageProps {
  onLogin: (user: User) => void;
}

export function LoginPage({ onLogin }: LoginPageProps) {
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const showDemos =
    import.meta.env.DEV || String(import.meta.env.VITE_SHOW_DEMO_LOGINS || '') === 'true';

  const demoAccounts = [
    { role: t('owner'), desc: t('roleOwnerDesc'), email: 'owner@farm.local', pass: 'owner123' },
    { role: t('supervisor'), desc: t('roleSupervisorDesc'), email: 'supervisor@farm.local', pass: 'supervisor123' },
    { role: `${t('worker')} (SH-01, SH-02)`, desc: t('roleWorkerDesc'), email: 'worker1@farm.local', pass: 'worker123' },
    { role: `${t('worker')} (SH-03, SH-04)`, desc: t('roleWorkerDesc'), email: 'worker2@farm.local', pass: 'worker123' },
  ];

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { user } = await api.login(email, password);
      onLogin(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('unableToSignIn'));
    } finally {
      setLoading(false);
    }
  };

  const quickFill = (demoEmail: string, demoPass: string) => {
    setEmail(demoEmail);
    setPassword(demoPass);
    setError('');
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-4 flex justify-center">
          <LanguageSwitcher />
        </div>

        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-sm">
            <Feather className="h-5 w-5" />
          </div>
          <h1 className="text-2xl font-semibold text-slate-900">{t('appName')}</h1>
          <p className="mt-1 text-sm text-slate-500">{t('appSubline')}</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="mb-4 text-base font-semibold text-slate-900">{t('signInTitle')}</h2>

          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-slate-700">
                {t('emailOrPhone')}
              </label>
              <input
                id="email"
                type="text"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t('emailOrPhonePlaceholder')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none transition-colors focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
              />
            </div>

            <div>
              <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-slate-700">
                {t('password')}
              </label>
              <input
                id="password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('passwordPlaceholder')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none transition-colors focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-emerald-800 disabled:opacity-60"
            >
              {loading ? t('signingIn') : t('signIn')}
            </button>
          </form>
        </div>

        {showDemos && (
          <div className="mt-5 rounded-xl border border-slate-200 bg-white p-4">
            <p className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
              {t('demoLoginsTitle')}
            </p>
            <div className="space-y-1.5">
              {demoAccounts.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => quickFill(acc.email, acc.pass)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-left transition-colors hover:border-emerald-200 hover:bg-emerald-50/60"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-800">{acc.role}</div>
                    <div className="text-[11px] text-slate-500">{acc.desc}</div>
                  </div>
                  <div className="shrink-0 text-right font-mono text-[11px] text-slate-500">
                    <div>{acc.email}</div>
                    <div>{acc.pass}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
