'use client';
import type { Locale, Wording } from '@taleshelf/contracts';
import { useI18n } from '../../../i18n';
import { languageOrder } from './wording-fields';

/** What changed in the texts of one language against the published version, if there is one. */
export function useTextChanges(before: Wording | null | undefined, after: Wording) {
  const { t } = useI18n();
  return (code: Locale) => {
    const [old, next] = [before?.texts[code], after.texts[code]];
    if (!before || (!old && !next)) return [];
    if (!old) return [t('plist.diff.translated')];
    if (!next) return [t('plist.diff.untranslated')];
    return [
      old.title !== next.title && t('plist.diff.title', { title: old.title }),
      old.description !== next.description &&
        (old.description
          ? t('plist.diff.description', { text: old.description })
          : t('plist.diff.descriptionNew')),
      old.sourceUrl !== next.sourceUrl &&
        (old.sourceUrl
          ? t('plist.diff.source', { url: old.sourceUrl })
          : t('plist.diff.sourceNew')),
    ].filter((row) => typeof row === 'string');
  };
}

/** Name, description and source in every language, for the review of a proposal. */
export function WordingReview({
  before,
  wording,
}: {
  /** The published version a proposal changes. */
  before: Wording | null | undefined;
  wording: Wording;
}) {
  const { t, f } = useI18n();
  const textChanges = useTextChanges(before, wording);
  const { language, texts } = wording;
  return (
    <section className="plist-wording" aria-labelledby="plist-wording-title">
      <h2 id="plist-wording-title">{t('plist.texts')}</h2>
      <ul>
        {languageOrder(language).map((code) => {
          const text = texts[code];
          if (!text) return null;
          return (
            <li key={code}>
              <p className="plist-wording-language">
                <span>{f.language(code)}</span>
                {code === language && (
                  <span className="route-tag is-original">{t('plist.tagOriginal')}</span>
                )}
                {textChanges(code).length > 0 && (
                  <span className="route-tag is-next">
                    {t(before?.texts[code] ? 'plist.tagChanged' : 'routes.newStep')}
                  </span>
                )}
              </p>
              <div lang={code}>
                <strong>{text.title}</strong>
                {text.description && <p>{text.description}</p>}
                {text.sourceUrl && (
                  <a
                    href={text.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="text-link plist-source"
                  >
                    {text.sourceUrl}
                  </a>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
