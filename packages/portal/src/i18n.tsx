'use client';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { localeCookie } from '@taleshelf/contracts';
import { ApiError } from '@taleshelf/ui/api';
import { en } from './i18n-en';
import type { PortalLocale } from './locale';

export type { PortalLocale } from './locale';
export const portalLocaleLabels: Record<PortalLocale, string> = { de: 'Deutsch', en: 'English' };
const intlLocales: Record<PortalLocale, string> = { de: 'de-DE', en: 'en-GB' };

type Vars = Record<string, string | number>;
/**
 * Gettext-style lookup: the German source text is the key, so untranslated strings stay
 * readable. `{name}` placeholders are replaced after the lookup.
 */
export function translate(locale: PortalLocale, source: string, vars?: Vars) {
  const text = locale === 'de' ? source : (en[source] ?? source);
  return vars
    ? text.replace(/\{(\w+)\}/g, (match: string, key: string) => String(vars[key] ?? match))
    : text;
}

function build(locale: PortalLocale) {
  const t = (source: string, vars?: Vars) => translate(locale, source, vars);
  /** Toast text for a failed request. The API answers in German. */
  const error = (failure: unknown) => {
    if (failure instanceof ApiError) {
      if (locale === 'de') return failure.message;
      return (
        en[failure.message] ??
        (failure.status === 403
          ? en['Dafür fehlt dir die Berechtigung.']!
          : failure.status === 404
            ? en['Das gibt es nicht mehr.']!
            : failure.status === 409
              ? en['Jemand anderes hat das gerade geändert. Lade die Seite neu.']!
              : failure.status === 429
                ? en['Zu viele Anfragen. Versuch es gleich noch einmal.']!
                : failure.status === 400
                  ? en['Bitte prüfe deine Eingaben.']!
                  : en['Die Anfrage ist fehlgeschlagen.']!)
      );
    }
    return t(failure instanceof Error ? failure.message : 'Die Anfrage ist fehlgeschlagen.');
  };
  return { locale, intl: intlLocales[locale], t, error };
}
type PortalI18n = ReturnType<typeof build> & { setLocale: (value: PortalLocale) => void };
const Context = createContext<PortalI18n | null>(null);
// Portal components also render inside the Taleshelf app, which has its own i18n; there they
// keep the German source texts.
const fallback: PortalI18n = { ...build('de'), setLocale: () => undefined };

export function PortalI18nProvider({
  locale: initial,
  children,
}: {
  locale: PortalLocale;
  children: ReactNode;
}) {
  const [locale, setState] = useState(initial);
  const setLocale = useCallback((value: PortalLocale) => {
    // The cookie is shared with the Taleshelf app on the same host.
    document.cookie = localeCookie + '=' + value + '; path=/; max-age=31536000; samesite=lax';
    document.documentElement.lang = value;
    setState(value);
  }, []);
  const value = useMemo(() => ({ ...build(locale), setLocale }), [locale, setLocale]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function usePortalI18n() {
  return useContext(Context) ?? fallback;
}
export function useT() {
  return usePortalI18n().t;
}
