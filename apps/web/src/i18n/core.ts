import { defaultLocale, isLocale, type Locale } from '@taleshelf/contracts';
import { de, type MessageKey, type Messages } from './messages/de';
import { en } from './messages/en';
import { fr } from './messages/fr';
import { es } from './messages/es';
import { it } from './messages/it';

export const dictionaries: Record<Locale, Messages> = { de, en, fr, es, it };
export const localeNames: Record<Locale, string> = {
  de: 'Deutsch',
  en: 'English',
  fr: 'Français',
  es: 'Español',
  it: 'Italiano',
};
/** BCP 47 tags for Intl formatting. */
export const intlLocales: Record<Locale, string> = {
  de: 'de-DE',
  en: 'en-GB',
  fr: 'fr-FR',
  es: 'es-ES',
  it: 'it-IT',
};
export type Vars = Record<string, string | number>;
export type Translate = (key: MessageKey, vars?: Vars) => string;
export type TranslatePlural = (key: MessageKey, count: number, vars?: Vars) => string;
function fill(template: string, vars?: Vars) {
  return vars
    ? template.replace(/\{(\w+)\}/g, (match, name: string) =>
        vars[name] === undefined ? match : String(vars[name]),
      )
    : template;
}
export function createTranslator(locale: Locale) {
  const messages = dictionaries[locale] ?? dictionaries[defaultLocale];
  const rules = new Intl.PluralRules(intlLocales[locale]);
  const number = new Intl.NumberFormat(intlLocales[locale]);
  const t: Translate = (key, vars) => fill((messages[key] ?? de[key] ?? key).split('|')[0]!, vars);
  const tp: TranslatePlural = (key, count, vars) => {
    const [one, other = one] = (messages[key] ?? de[key] ?? key).split('|');
    return fill(rules.select(count) === 'one' ? one! : (other ?? one!), {
      count: number.format(count),
      ...vars,
    });
  };
  return { t, tp };
}
export function resolveLocale(cookie: string | undefined, acceptLanguage: string | null): Locale {
  if (isLocale(cookie)) return cookie;
  for (const part of (acceptLanguage ?? '').split(',')) {
    const code = part.trim().slice(0, 2).toLowerCase();
    if (isLocale(code)) return code;
  }
  return defaultLocale;
}
export type { MessageKey };
