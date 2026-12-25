import { z } from 'zod';
import { bookLanguage } from './books.js';
import type { Locale } from './index.js';

/**
 * Name, description and source of something members write for everybody, per app language:
 * published lists and viewing routes. The language it was written in is part of it, and English
 * always exists, so that everybody can read it.
 */
export const WORDING_LIMITS = { title: 80, description: 500, sourceUrl: 300 } as const;
const text = (max: number) => z.string().trim().max(max);
/** The five app languages. */
export const wordingLanguage = bookLanguage;
/** Everything has a version in this language; it stands in for missing translations. */
export const BASE_LANGUAGE = 'en' as const;
export const wordingText = z
  .object({
    title: text(WORDING_LIMITS.title).min(3),
    description: text(WORDING_LIMITS.description).default(''),
    /** Empty when the page of the original or English version applies. */
    sourceUrl: z
      .string()
      .trim()
      .max(WORDING_LIMITS.sourceUrl)
      .refine((value) => {
        try {
          const url = new URL(value);
          return url.protocol === 'https:' && !url.username && !url.password;
        } catch {
          return false;
        }
      }, 'Bitte eine https-Adresse angeben.')
      .nullable()
      .default(null),
  })
  .strict();
export type WordingText = z.infer<typeof wordingText>;
export const wordingTexts = z.partialRecord(wordingLanguage, wordingText);
export type WordingTexts = z.infer<typeof wordingTexts>;
/** The texts and the language they were written in. */
export interface Wording {
  language: Locale;
  texts: WordingTexts;
}
/** What a translation lacks, or null: English and the original language are required. */
export function wordingGap({
  language,
  texts,
}: Wording): { language: Locale; field: 'title' | 'description' } | null {
  for (const code of [language, BASE_LANGUAGE])
    if (!texts[code]) return { language: code, field: 'title' };
  // Everyone without a translation reads the English version, so it has to be complete.
  if (!texts[BASE_LANGUAGE]!.description && Object.values(texts).some((item) => item?.description))
    return { language: BASE_LANGUAGE, field: 'description' };
  return null;
}
/** The texts for a reader; empty fields come from the English version, then the original. */
export function wordingFor({ language, texts }: Wording, reader: Locale) {
  const order = [reader, BASE_LANGUAGE, language];
  const first = <K extends keyof WordingText>(field: K) =>
    order.map((code) => texts[code]?.[field]).find(Boolean);
  return {
    /** Language of the name. */
    language: order.find((code) => texts[code]) ?? language,
    title: first('title') ?? '',
    description: first('description') ?? '',
    sourceUrl: first('sourceUrl') ?? null,
  };
}
export function sameWording(a: Wording, b: Wording) {
  return (
    a.language === b.language &&
    wordingLanguage.options.every((code) => {
      const [one, two] = [a.texts[code], b.texts[code]];
      return (
        one?.title === two?.title &&
        one?.description === two?.description &&
        one?.sourceUrl === two?.sourceUrl
      );
    })
  );
}
const gapMessage = {
  title: 'Der Name fehlt auf Englisch oder in der Originalsprache.',
  description: 'Bitte ergänze auch die englische Beschreibung.',
};
/** Refinement for inputs that carry a wording. */
export const wordingRule = (value: Wording, ctx: z.RefinementCtx) => {
  const gap = wordingGap(value);
  if (gap)
    ctx.addIssue({
      code: 'custom',
      path: ['texts', gap.language, gap.field],
      message: gapMessage[gap.field],
    });
};
