/**
 * The active language, remembered on the device (default 繁體中文, spec §10.1), and `useT()` for strings.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { readPref, writePref } from '../lib/storage.js';
import { en } from './en.js';
import {
  errorKey,
  format,
  parseLang,
  type Lang,
  type MessageKey,
  type Messages,
  type Vars,
} from './messages.js';
import { vi } from './vi.js';
import { zhHans } from './zh-Hans.js';
import { zhHant } from './zh-Hant.js';

export type { Lang, MessageKey } from './messages.js';

/** The language this device opened with `?lang=`, kept in the switch even when it isn't offered. */
export function previewLang(): Lang | null {
  return parseLang(readPref('langPreview'));
}

const TABLES: Record<Lang, Messages> = { 'zh-Hant': zhHant, 'zh-Hans': zhHans, en, vi };

/**
 * `?lang=` in the address (remembered from then on, so a reviewer can preview a language that isn't offered
 * yet), else the device's saved choice, else English (the default since D45: users are worldwide).
 */
export function initialLang(): Lang {
  const fromAddress = parseLang(new URLSearchParams(window.location.search).get('lang'));
  if (fromAddress) {
    writePref('lang', fromAddress);
    writePref('langPreview', fromAddress);
    return fromAddress;
  }
  return parseLang(readPref('lang')) ?? 'en';
}

export interface I18n {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: MessageKey, vars?: Vars) => string;
  /** The words for an API error code. */
  tError: (code: string) => string;
}

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = TABLES[lang]['app.title'];
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    writePref('lang', next);
    setLangState(next);
  }, []);

  const value = useMemo<I18n>(() => {
    const messages = TABLES[lang];
    return {
      lang,
      setLang,
      t: (key, vars) => format(messages, key, vars),
      tError: (code) => format(messages, errorKey(code)),
    };
  }, [lang, setLang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n outside I18nProvider');
  return value;
}

export function useT(): I18n['t'] {
  return useI18n().t;
}
