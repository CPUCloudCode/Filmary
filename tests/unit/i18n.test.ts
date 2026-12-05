import { expect, it } from 'vitest';
import { createTranslator, dictionaries, resolveLocale } from '../../apps/web/src/i18n/core.js';
import { locales } from '../../packages/contracts/src/index.js';

const placeholders = (value: string) => [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

it('provides every key in every language with the same placeholders', () => {
  const source = dictionaries.de;
  for (const locale of locales) {
    const dictionary = dictionaries[locale];
    expect(Object.keys(dictionary).sort()).toEqual(Object.keys(source).sort());
    for (const [key, value] of Object.entries(source)) {
      const translated = dictionary[key as keyof typeof source];
      expect(translated.trim(), locale + ' ' + key).not.toBe('');
      expect(placeholders(translated), locale + ' ' + key).toEqual(placeholders(value));
      expect(translated.split('|').length, locale + ' ' + key).toBe(value.split('|').length);
    }
  }
});
it('formats plurals and variables per language', () => {
  expect(createTranslator('de').tp('common.episodes', 1)).toBe('1 Episode');
  expect(createTranslator('en').tp('common.episodes', 3)).toBe('3 episodes');
  expect(createTranslator('fr').tp('common.seasons', 0)).toBe('0 saison');
  expect(createTranslator('en').t('home.greeting', { name: 'Mira' })).toBe('Hi, Mira');
});
it('resolves the locale from cookie first, then the browser preference', () => {
  expect(resolveLocale('fr', 'en-US,en;q=0.9')).toBe('fr');
  expect(resolveLocale('xx', 'es-ES,es;q=0.9')).toBe('es');
  expect(resolveLocale(undefined, 'ja-JP, it;q=0.5')).toBe('it');
  expect(resolveLocale(undefined, null)).toBe('de');
});
