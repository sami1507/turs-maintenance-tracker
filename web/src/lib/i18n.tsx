import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, type Named } from './api';
import { ar, en, type Dictionary } from './dictionary';

export type Locale = 'ar' | 'en';
const dictionaries: Record<Locale, Dictionary> = { ar, en };
const STORAGE_KEY = 'turs.locale';

/** Dot paths to every string in the dictionary, e.g. `"floor.title"`. */
type Paths<T> = {
  [K in keyof T & string]: T[K] extends string ? K : `${K}.${Paths<T[K]>}`;
}[keyof T & string];
export type MessageKey = Paths<Dictionary>;
export type Vars = Record<string, string | number>;
export type Translate = (key: MessageKey, vars?: Vars) => string;

function lookup(dictionary: Dictionary, key: string): string {
  let node: unknown = dictionary;
  for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
  return typeof node === 'string' ? node : key;
}

export function translate(locale: Locale, key: MessageKey, vars: Vars = {}): string {
  return lookup(dictionaries[locale], key).replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

interface I18n {
  locale: Locale;
  dir: 'rtl' | 'ltr';
  setLocale: (locale: Locale) => void;
  t: Translate;
  /** Pick the Arabic or English name of a machine, line or part. */
  name: (item: Named) => string;
  /** A translated message for any thrown error. */
  errorText: (error: unknown) => string;
}

const I18nContext = createContext<I18n | null>(null);

function initialLocale(): Locale {
  // boot.js has already resolved storage and browser language into <html lang>.
  return document.documentElement.lang === 'en' ? 'en' : 'ar';
}

export function I18nProvider({ children, initial }: { children: ReactNode; initial?: Locale }) {
  const [locale, setLocaleState] = useState<Locale>(initial ?? initialLocale);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* preference simply won't persist */
    }
  }, []);

  const value = useMemo<I18n>(() => {
    const t: Translate = (key, vars) => translate(locale, key, vars);
    return {
      locale,
      dir: locale === 'ar' ? 'rtl' : 'ltr',
      setLocale,
      t,
      name: (item) => (locale === 'ar' ? item.nameAr : item.nameEn),
      errorText: (error) => {
        if (error instanceof ApiError) {
          const key = `errors.${error.code}`;
          const known = lookup(dictionaries[locale], key) !== key;
          return known ? t(key as MessageKey, error.details as Vars) : error.message;
        }
        return t('errors.internal');
      },
    };
  }, [locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n must be used inside <I18nProvider>');
  return value;
}
