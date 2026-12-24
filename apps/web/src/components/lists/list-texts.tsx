'use client';
import { useId } from 'react';
import { Check } from 'lucide-react';
import { Button, Select } from '@taleshelf/ui';
import {
  locales,
  PUBLISHED_LIST_BASE_LANGUAGE as BASE,
  PUBLISHED_LIST_LIMITS as LIMITS,
  publishedListText,
  publishedListTextGap,
  type Locale,
  type PublishedListText,
  type PublishedListTexts,
  type PublishedListWording,
} from '@taleshelf/contracts';
import { useI18n } from '../../i18n';

/** Texts while someone is typing; an untouched language has no entry or only empty fields. */
type TextDraft = Record<keyof PublishedListText, string>;
export type TextDrafts = Partial<Record<Locale, TextDraft>>;
const EMPTY: TextDraft = { title: '', description: '', sourceUrl: '' };

export const draftsOf = (texts: PublishedListTexts): TextDrafts =>
  Object.fromEntries(
    Object.entries(texts).map(([code, item]) => [
      code,
      { ...item, sourceUrl: item.sourceUrl ?? '' },
    ]),
  );
/** What is sent: trimmed, without languages nobody filled in. */
export function textsOf(drafts: TextDrafts): PublishedListTexts {
  const texts: PublishedListTexts = {};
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
  wording: PublishedListWording,
): { language: Locale; field: keyof PublishedListText } | null {
  const gap = publishedListTextGap(wording);
  if (gap?.field === 'title') return gap;
  for (const code of locales) {
    const item = wording.texts[code];
    if (!item) continue;
    const issue = publishedListText.safeParse(item).error?.issues[0];
    if (issue) return { language: code, field: issue.path[0] as keyof PublishedListText };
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

/** Original first, then English, then the voluntary languages. */
export const languageOrder = (original: Locale) =>
  [...new Set([original, BASE, ...locales])] as Locale[];

/**
 * Name, description and source of a list per language, with the language it was written in.
 * The original language and English are required, the others optional.
 */
export function ListTextFields({
  language,
  onLanguageChange,
  drafts,
  onChange,
  tab,
  onTabChange,
  official,
}: {
  language: Locale;
  onLanguageChange: (language: Locale) => void;
  drafts: TextDrafts;
  onChange: (drafts: TextDrafts) => void;
  tab: Locale;
  onTabChange: (language: Locale) => void;
  official: boolean;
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
        <span className="field-hint">{t('plist.languageHint')}</span>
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
            {code === language && <small>{t('plist.tagOriginal')}</small>}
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
          <span className="field-label">{t('plist.fieldTitle')}</span>
          <input
            type="text"
            lang={tab}
            value={draft.title}
            maxLength={LIMITS.title}
            placeholder={original ? '' : t(official ? 'plist.titleOfficial' : 'plist.titleOwn')}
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
            placeholder={
              original ? '' : t(official ? 'plist.descriptionOfficial' : 'plist.descriptionOwn')
            }
            onChange={(event) => set({ description: event.target.value })}
          />
        </label>
        {original?.description.trim() && (
          <details className="translation-original-text">
            <summary>{t('books.tr.showOriginal')}</summary>
            <p lang={language}>{original.description}</p>
          </details>
        )}
        {official && (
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
            <span className="field-hint">
              {t(original ? 'plist.sourceSame' : 'plist.sourceHint')}
            </span>
          </label>
        )}
        {!required(tab) && Object.values(draft).some((value) => value.trim()) && (
          <Button
            type="button"
            variant="ghost"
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
