'use client';
import { useId } from 'react';
import { Check } from 'lucide-react';
import { Button, Select } from '@taleshelf/ui';
import {
  locales,
  BASE_LANGUAGE as BASE,
  WORDING_LIMITS as LIMITS,
  wordingText,
  wordingGap,
  type Locale,
  type WordingText,
  type WordingTexts,
  type Wording,
} from '@taleshelf/contracts';
import { useI18n } from '../../../i18n';

/** Texts while someone is typing; an untouched language has no entry or only empty fields. */
type TextDraft = Record<keyof WordingText, string>;
export type TextDrafts = Partial<Record<Locale, TextDraft>>;
const EMPTY: TextDraft = { title: '', description: '', sourceUrl: '' };

export const draftsOf = (texts: WordingTexts): TextDrafts =>
  Object.fromEntries(
    Object.entries(texts).map(([code, item]) => [
      code,
      { ...item, sourceUrl: item.sourceUrl ?? '' },
    ]),
  );
/** What is sent: trimmed, without languages nobody filled in. */
export function textsOf(drafts: TextDrafts): WordingTexts {
  const texts: WordingTexts = {};
  for (const code of locales) {
    const draft = drafts[code];
    if (!draft) continue;
    const [title, description, sourceUrl] = [
      draft.title.trim(),
      draft.description.trim(),
      draft.sourceUrl.trim(),
    ];
    if (title || description || sourceUrl)
      texts[code] = { title, description, sourceUrl: sourceUrl || null };
  }
  return texts;
}
/** The first field that keeps the texts from being sent, and the language it is in. */
export function textProblem(
  wording: Wording,
): { language: Locale; field: keyof WordingText } | null {
  const gap = wordingGap(wording);
  if (gap?.field === 'title') return gap;
  for (const code of locales) {
    const item = wording.texts[code];
    if (!item) continue;
    const issue = wordingText.safeParse(item).error?.issues[0];
    if (issue) return { language: code, field: issue.path[0] as keyof WordingText };
  }
  return gap;
}
/** What was typed as the original moves along when another language is picked for it. */
export function moveOriginal(drafts: TextDrafts, from: Locale, to: Locale): TextDrafts {
  const { [from]: text, [to]: taken, ...rest } = drafts;
  return text && !Object.values(taken ?? EMPTY).some((value) => value.trim())
    ? { ...rest, [to]: text }
    : drafts;
}

/** The same with the sentence for the form. */
export function useTextProblem() {
  const { t, f } = useI18n();
  return (wording: Wording) => {
    const wrong = textProblem(wording);
    if (!wrong) return null;
    const language = f.language(wrong.language) ?? wrong.language;
    return {
      language: wrong.language,
      message:
        wrong.field === 'title'
          ? t('plist.errTitle', { language })
          : wrong.field === 'description'
            ? t('plist.errDescription')
            : language + ': ' + t('routes.errSource'),
    };
  };
}

/** Original first, then English, then the voluntary languages. */
export const languageOrder = (original: Locale) =>
  [...new Set([original, BASE, ...locales])] as Locale[];

/** What the fields say about the thing they describe. */
export interface WordingLabels {
  language: string;
  title: string;
  titlePlaceholder: string;
  descriptionPlaceholder: string;
  /** Null when it has no source. */
  source: string | null;
}

/**
 * Name, description and source per language, with the language they were written in.
 * The original language and English are required, the others optional.
 */
export function WordingFields({
  language,
  onLanguageChange,
  drafts,
  onChange,
  tab,
  onTabChange,
  labels,
}: {
  language: Locale;
  onLanguageChange: (language: Locale) => void;
  drafts: TextDrafts;
  onChange: (drafts: TextDrafts) => void;
  tab: Locale;
  onTabChange: (language: Locale) => void;
  labels: WordingLabels;
}) {
  const { t, f } = useI18n();
  const id = useId();
  const draft = drafts[tab] ?? EMPTY;
  const original = tab === language ? null : drafts[language];
  const required = (code: Locale) => code === language || code === BASE;
  const filled = (code: Locale) => !!drafts[code]?.title.trim();
  const set = (patch: Partial<TextDraft>) => onChange({ ...drafts, [tab]: { ...draft, ...patch } });
  const needsDescription =
    tab === BASE && locales.some((code) => code !== BASE && drafts[code]?.description.trim());
  const optional = <span className="muted">({t('forum.optional')})</span>;
  return (
    <section className="plist-texts" aria-labelledby={id + 'title'}>
      <h2 id={id + 'title'}>{t('plist.texts')}</h2>
      <div className="field">
        <label className="field-label" htmlFor={id + 'language'}>
          {t('plist.language')}
        </label>
        <Select
          id={id + 'language'}
          label={t('plist.language') + ': ' + f.language(language)}
          value={language}
          onValueChange={(value) => onLanguageChange(value as Locale)}
          options={locales.map((code) => ({ value: code, label: f.language(code) }))}
        />
        <span className="field-hint">{labels.language}</span>
      </div>
      <div
        className="translation-languages plist-languages"
        role="group"
        aria-label={t('books.tr.languages')}
      >
        {languageOrder(language).map((code) => (
          <button
            key={code}
            type="button"
            aria-pressed={tab === code}
            onClick={() => onTabChange(code)}
          >
            <span>{f.language(code)}</span>
            {code === language && <small className="is-original">{t('plist.tagOriginal')}</small>}
            {filled(code) ? (
              <Check size={14} aria-hidden="true" />
            ) : (
              required(code) && code !== language && <small>{t('plist.tagRequired')}</small>
            )}
          </button>
        ))}
      </div>
      <div className="translation-section">
        <label className="field">
          <span className="field-label">{labels.title}</span>
          <input
            type="text"
            lang={tab}
            value={draft.title}
            maxLength={LIMITS.title}
            placeholder={original ? '' : labels.titlePlaceholder}
            onChange={(event) => set({ title: event.target.value })}
          />
          {original?.title.trim() && (
            <span className="translation-original">
              <span>{t('books.tr.original')}</span> <bdi lang={language}>{original.title}</bdi>
            </span>
          )}
        </label>
        <label className="field">
          <span className="field-label">
            {t('routes.fieldDescription')} {!needsDescription && optional}
          </span>
          <textarea
            rows={3}
            lang={tab}
            value={draft.description}
            maxLength={LIMITS.description}
            placeholder={original ? '' : labels.descriptionPlaceholder}
            onChange={(event) => set({ description: event.target.value })}
          />
        </label>
        {original?.description.trim() && (
          <details className="translation-original-text">
            <summary>{t('books.tr.showOriginal')}</summary>
            <p lang={language}>{original.description}</p>
          </details>
        )}
        {labels.source !== null && (
          <label className="field">
            <span className="field-label">
              {t('routes.fieldSource')} {optional}
            </span>
            <input
              type="url"
              value={draft.sourceUrl}
              maxLength={LIMITS.sourceUrl}
              placeholder="https://"
              onChange={(event) => set({ sourceUrl: event.target.value })}
            />
            <span className="field-hint">{original ? t('plist.sourceSame') : labels.source}</span>
          </label>
        )}
        {!required(tab) && Object.values(draft).some((value) => value.trim()) && (
          <Button
            type="button"
            variant="danger"
            size="sm"
            onClick={() => onChange({ ...drafts, [tab]: EMPTY })}
          >
            {t('books.tr.remove')}
          </Button>
        )}
      </div>
    </section>
  );
}
