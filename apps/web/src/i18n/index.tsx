'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  defaultTimeZone,
  localeCookie,
  type Locale,
  type TrackingStatus,
} from '@taleshelf/contracts';
import { createFormat } from '../lib/format';
import { ApiError } from '@taleshelf/ui/api';
import { createTranslator, intlLocales, type MessageKey } from './core';

function build(locale: Locale, timeZone: string) {
  const { t, tp } = createTranslator(locale);
  const f = createFormat(intlLocales[locale], t, timeZone);
  const status = (value: TrackingStatus, type?: 'MOVIE' | 'TV') =>
    type === 'MOVIE' && (value === 'COMPLETED' || value === 'REWATCHING')
      ? t(('status.movie' + value) as MessageKey)
      : t(('status.' + value) as MessageKey);
  const typeLabel = (type: 'MOVIE' | 'TV') => t(type === 'MOVIE' ? 'common.movie' : 'common.show');
  const production = (value: string | null | undefined) => {
    if (!value) return null;
    const key = ('prod.' + value) as MessageKey;
    const label = t(key);
    return label === key ? value : label;
  };
  const department = (value: string | null | undefined) => {
    if (!value) return null;
    const key = ('dept.' + value) as MessageKey;
    const label = t(key);
    return label === key ? value : label;
  };
  /** Localized, user-facing message for a failed request. */
  const error = (value: unknown) => {
    if (value instanceof ApiError) {
      // Business messages come from the API in German; other languages get a status summary.
      if (locale === 'de' && !value.message.startsWith('HTTP ')) return value.message;
      const key = ('error.' + value.status) as MessageKey;
      const label = t(key);
      return label === key ? t('error.generic') : label;
    }
    return t('error.network');
  };
  return { locale, t, tp, f, status, typeLabel, production, department, error };
}
type I18n = ReturnType<typeof build> & { setLocale: (value: Locale) => void };
const I18nContext = createContext<I18n | null>(null);
export function I18nProvider({
  locale: initial,
  timeZone = defaultTimeZone,
  children,
}: {
  locale: Locale;
  timeZone?: string;
  children: ReactNode;
}) {
  const [locale, setLocaleState] = useState(initial);
  const client = useQueryClient();
  const router = useRouter();
  const setLocale = useCallback(
    (value: Locale) => {
      document.cookie = localeCookie + '=' + value + '; path=/; max-age=31536000; samesite=lax';
      document.documentElement.lang = value;
      setLocaleState(value);
      // Catalogue data is localized by the API; reload everything in the new language.
      void client.invalidateQueries();
      router.refresh();
    },
    [client, router],
  );
  const value = useMemo(
    () => ({ ...build(locale, timeZone), setLocale }),
    [locale, timeZone, setLocale],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
export function useI18n() {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n requires I18nProvider');
  return value;
}
export type { MessageKey };
