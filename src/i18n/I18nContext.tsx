import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { TRANSLATIONS, type Lang, type TranslationDict } from './translations';

const STORAGE_KEY = 'fl_lang';

type StringKeys<T> = {
  [K in keyof T]: T[K] extends string ? K : never;
}[keyof T];

export type TranslationKey = StringKeys<TranslationDict>;

interface I18nContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  tFeedType: (val: string) => string;
  tVaccineMethod: (val: string) => string;
  tBirdType: (val: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function detectInitialLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'te' || saved === 'hi') return saved;
  } catch {
    // ignore storage errors
  }
  return 'en';
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(detectInitialLang);

  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // ignore storage errors
    }
  }, [lang]);

  const setLang = (next: Lang) => {
    setLangState(next);
  };

  const dict = TRANSLATIONS[lang];

  const t = (key: TranslationKey, vars?: Record<string, string | number>): string => {
    let text = String(dict[key] ?? TRANSLATIONS.en[key] ?? key);
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        text = text.replaceAll(`{{${k}}}`, String(v));
      }
    }
    return text;
  };

  const tFeedType = (val: string) =>
    (dict.feedTypes as Record<string, string>)[val] || val;

  const tVaccineMethod = (val: string) =>
    (dict.vaccineMethods as Record<string, string>)[val] || val;

  const tBirdType = (val: string) =>
    (dict.birdTypes as Record<string, string>)[val] || val;

  return (
    <I18nContext.Provider value={{ lang, setLang, t, tFeedType, tVaccineMethod, tBirdType }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}
