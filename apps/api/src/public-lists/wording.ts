import {
  BASE_LANGUAGE,
  locales,
  wordingLanguage,
  wordingTexts,
  wordingFor,
  type Locale,
  type Wording,
} from '@taleshelf/contracts';
import type { Prisma } from '@taleshelf/database';

/** Columns that hold the texts of a list, a proposal or a viewing route. */
export const wordingSelect = { language: true, texts: true } as const;
export type WordingRow = { language: string; texts: unknown };

export const wordingOf = (row: WordingRow): Wording => ({
  language: wordingLanguage.parse(row.language),
  texts: wordingTexts.parse(row.texts),
});
/** The app language in a locale or the metadata tag of a request (de-DE). */
export const readerOf = (language: string): Locale =>
  wordingLanguage.catch(BASE_LANGUAGE).parse(language.slice(0, 2));
export const textFor = (row: WordingRow, language: string) =>
  wordingFor(wordingOf(row), readerOf(language));

/** Lists or routes with `q` in the name or description, whatever language that is in. */
export const wordingContains = (q: string) =>
  ({
    OR: locales.flatMap((code) =>
      ['title', 'description'].map((field) => ({
        texts: { path: [code, field], string_contains: q, mode: 'insensitive' as const },
      })),
    ),
  }) satisfies Prisma.PublicListWhereInput & Prisma.ViewingRouteWhereInput;

type Thread = { title: string; publicList: WordingRow | null };
/** A thread of a published list carries the texts of the list; every other post its own. */
export const threadTitle = (post: Thread, language: string) =>
  post.publicList ? textFor(post.publicList, language).title : post.title;
export const threadBody = (post: Thread & { body: string }, language: string) =>
  post.publicList ? textFor(post.publicList, language).description : post.body;

const labels: Record<Locale, string> = {
  de: 'Deutsch',
  en: 'Englisch',
  fr: 'Französisch',
  es: 'Spanisch',
  it: 'Italienisch',
};
/** Every language of a proposal, for the staff panel. */
export function describeWording(row: WordingRow) {
  const { language, texts } = wordingOf(row);
  return [language, ...locales.filter((code) => code !== language)]
    .flatMap((code) => {
      const item = texts[code];
      return item
        ? [
            [
              labels[code] + (code === language ? ' (Original): ' : ': ') + item.title,
              item.description && 'Beschreibung: ' + item.description,
              item.sourceUrl && 'Quelle: ' + item.sourceUrl,
            ]
              .filter(Boolean)
              .join('\n'),
          ]
        : [];
    })
    .join('\n\n');
}
