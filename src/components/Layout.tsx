import { type ReactNode, useEffect, useState } from 'react';
import { LogOut, Menu, X, Feather, Download, KeyRound, Share, PlusSquare, MoreVertical, Copy, Check } from 'lucide-react';
import type { User } from '../types';
import { useI18n } from '../i18n/I18nContext';
import { LanguageSwitcher } from './LanguageSwitcher';
import { ChangePasswordModal } from './ChangePasswordModal';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

declare global {
  interface Window {
    __deferredInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

export interface NavItem {
  id: string;
  label: string;
  icon: ReactNode;
  badge?: number;
}

interface LayoutProps {
  user: User;
  title: string;
  subtitle?: string;
  navItems: NavItem[];
  activeTab: string;
  onTabChange: (id: string) => void;
  onLogout: () => void;
  children: ReactNode;
}

const ROLE_BADGE_CLS: Record<string, string> = {
  owner: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  supervisor: 'bg-sky-50 text-sky-700 border-sky-200',
  worker: 'bg-amber-50 text-amber-700 border-amber-200',
};

export function Layout({
  user,
  title,
  subtitle,
  navItems,
  activeTab,
  onTabChange,
  onLogout,
  children,
}: LayoutProps) {
  const { t } = useI18n();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [showChangePw, setShowChangePw] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(() =>
    typeof window !== 'undefined' ? window.__deferredInstallPrompt ?? null : null
  );
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isIOS = /iPad|iPhone|iPod/.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isInAppBrowser = /WhatsApp|Instagram|FBAN|FBAV|Line|Telegram/i.test(ua);
  const isSafariIOS = isIOS && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua) && !isInAppBrowser;

  useEffect(() => {
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    setIsStandalone(Boolean(standalone));
    const onPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvt = e as BeforeInstallPromptEvent;
      window.__deferredInstallPrompt = promptEvt;
      setInstallPrompt(promptEvt);
    };
    const onInstalled = () => {
      window.__deferredInstallPrompt = null;
      setInstallPrompt(null);
      setIsStandalone(true);
    };
    if (window.__deferredInstallPrompt) {
      setInstallPrompt(window.__deferredInstallPrompt);
    }
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Fallback: ignore
    }
  };

  const handleInstall = async () => {
    const promptEvt = installPrompt || window.__deferredInstallPrompt;
    if (promptEvt) {
      await promptEvt.prompt();
      const choice = await promptEvt.userChoice;
      if (choice.outcome === 'accepted') {
        window.__deferredInstallPrompt = null;
        setInstallPrompt(null);
      }
      return;
    }
    setCopiedUrl(false);
    setShowInstallHelp(true);
  };

  const roleLabel =
    user.role === 'owner' ? t('owner') : user.role === 'supervisor' ? t('supervisor') : t('worker');

  const handleNav = (id: string) => {
    onTabChange(id);
    setMobileOpen(false);
  };

  const navContent = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2.5 border-b border-slate-200 px-5 py-4 pr-12 lg:pr-5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-700 text-white">
          <Feather className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-slate-900">{t('appName')}</div>
          <div className="truncate text-xs text-slate-500">{t('appTagline')}</div>
        </div>
      </div>

      <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-3 py-3">
        {navItems.map((item) => {
          const active = item.id === activeTab;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                active
                  ? 'bg-emerald-50 text-emerald-800'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2.5 text-left">
                <span className={`shrink-0 ${active ? 'text-emerald-700' : 'text-slate-400'}`}>
                  {item.icon}
                </span>
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge != null && item.badge > 0 && (
                <span className="ml-2 shrink-0 rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-700 tabular-nums">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="shrink-0 border-t border-slate-200 bg-white px-4 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
        <div className="mb-3 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-sm font-medium text-slate-900">{user.name}</div>
            <div className="truncate text-xs text-slate-500">{user.email}</div>
          </div>
          <span
            className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${ROLE_BADGE_CLS[user.role]}`}
          >
            {roleLabel}
          </span>
        </div>
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              setShowChangePw(true);
            }}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
          >
            <KeyRound className="h-3.5 w-3.5" />
            {t('changePassword')}
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
          >
            <LogOut className="h-4 w-4" />
            {t('signOut')}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-slate-200 bg-white lg:block">
        {navContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="fixed inset-0 bg-slate-900/30" onClick={() => setMobileOpen(false)} />
          <div className="fixed inset-y-0 left-0 w-64 bg-white shadow-xl">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3.5 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              aria-label={t('close')}
            >
              <X className="h-5 w-5" />
            </button>
            {navContent}
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="min-w-0 overflow-x-hidden lg:pl-60">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-3.5 py-2.5 sm:px-6 sm:py-3 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="shrink-0 rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold text-slate-900 sm:text-xl">{title}</h1>
              {subtitle && <p className="hidden truncate text-xs text-slate-500 sm:block sm:text-sm">{subtitle}</p>}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {!isStandalone && (
              <button
                type="button"
                onClick={handleInstall}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 sm:px-3"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span className="sm:hidden">Install</span>
                <span className="hidden sm:inline">Install App</span>
              </button>
            )}
            <LanguageSwitcher compact />
            <span
              className={`hidden rounded-full border px-2.5 py-0.5 text-xs font-medium sm:inline-flex ${ROLE_BADGE_CLS[user.role]}`}
            >
              {t('roleView', { role: roleLabel })}
            </span>
          </div>
        </header>

        <main className="mx-auto min-w-0 max-w-7xl px-3.5 py-4 pb-28 sm:px-6 sm:py-6 lg:px-8 lg:pb-8">{children}</main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 flex items-stretch gap-1 overflow-x-auto border-t border-slate-200 bg-white/95 px-2.5 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-2px_10px_rgba(15,23,42,0.05)] backdrop-blur lg:hidden"
        aria-label="Mobile navigation"
      >
        {navItems.map((item) => {
          const active = item.id === activeTab;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              className={`relative flex min-w-[78px] shrink-0 flex-col items-center justify-center gap-1 rounded-lg px-2.5 py-2 text-[10px] font-medium leading-tight transition-colors ${
                navItems.length <= 4 ? 'flex-1' : ''
              } ${
                active
                  ? 'bg-emerald-50 text-emerald-800'
                  : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'
              }`}
            >
              <span className={active ? 'text-emerald-700' : 'text-slate-400'}>{item.icon}</span>
              <span className="max-w-[82px] truncate">{item.label}</span>
              {item.badge != null && item.badge > 0 && (
                <span className="absolute right-2.5 top-1 rounded-full bg-rose-600 px-1.5 py-0 text-[9px] font-bold leading-4 text-white tabular-nums">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {showChangePw && (
        <ChangePasswordModal
          onSuccess={() => setShowChangePw(false)}
          onClose={() => setShowChangePw(false)}
        />
      )}

      {showInstallHelp && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setShowInstallHelp(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-sm">
                  <Feather className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold leading-tight text-slate-900">
                    Install {t('appName')}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {isIOS ? 'iPhone / iPad' : isAndroid ? 'Android phone' : 'Add to your home screen'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowInstallHelp(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                aria-label={t('close')}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="space-y-2.5">
                <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-emerald-700 shadow-xs ring-1 ring-slate-200">
                    <Share className="h-4 w-4" />
                  </div>
                  <div className="text-sm text-slate-800">
                    Tap <strong>Share</strong>
                  </div>
                </div>
                <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-emerald-700 shadow-xs ring-1 ring-slate-200">
                    <PlusSquare className="h-4 w-4" />
                  </div>
                  <div className="text-sm text-slate-800">
                    Tap <strong>Add to Home Screen</strong> → <strong>Add</strong>
                  </div>
                </div>
                {!isSafariIOS && (
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    {copiedUrl ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    {copiedUrl ? 'Copied! Open in Safari' : 'Open in Safari (Copy Link)'}
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-emerald-700 shadow-xs ring-1 ring-slate-200">
                    <MoreVertical className="h-4 w-4" />
                  </div>
                  <div className="text-sm text-slate-800">
                    {isInAppBrowser ? (
                      <>
                        Open in <strong>Chrome</strong>, then tap <strong>Install</strong>.
                      </>
                    ) : (
                      <>
                        Tap <strong>⋮</strong> / <strong>≡</strong> → <strong>Install app</strong>
                      </>
                    )}
                  </div>
                </div>
                {isAndroid && (
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    {copiedUrl ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    {copiedUrl ? 'Copied! Paste in Chrome' : 'Copy Link for Chrome'}
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowInstallHelp(false)}
              className="mt-4 w-full rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
