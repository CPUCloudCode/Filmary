'use client';
import type { ReactNode } from 'react';
import { Users } from 'lucide-react';
import type { BookDetail, BookEditionFields } from '@taleshelf/contracts';
import { sortCharacters, type DiffRow } from '../../../lib/book-changes';
import { bookLanguage, editionLanguages, localizeBook } from '../../../lib/books';
import { useI18n, type MessageKey } from '../../../i18n';
import { intlLocales } from '../../../i18n/core';
import { BookCover } from '../books';
import { useShow } from '../contributions/book-proposals';

/** Small marker next to a changed value in previews. */
function Changed({ on }: { on: boolean }) {
  const { t } = useI18n();
  return on ? <span className="preview-changed">{t('books.edit.changed')}</span> : null;
}
/**
 * The book page as it would look with a change set applied: same layout as the official page,
 * changed values marked. No personal or social parts – this is about the catalog data.
 */
export function BookPreview({ book: raw, changed }: { book: BookDetail; changed: Set<string> }) {
  const { t, locale } = useI18n();
  const book = localizeBook(raw, locale);
  const local = book.editions.find(
    (item) => item.language && editionLanguages[locale].includes(item.language),
  );
  const translation = book.translations[locale];
  const title = local?.title ?? (translation?.title || book.title);
  const description =
    local?.description.trim() || translation?.description.trim() || book.description.trim();
  const has = (key: string) => changed.has(key);
  const characters = sortCharacters(book.characters).filter((item) => !item.spoiler);
  return (
    <article className="book-detail book-preview" aria-label={t('books.edit.preview')}>
      <div className="book-hero">
        <div className={'book-hero-cover' + (has('coverUrl') ? ' is-changed' : '')}>
          <BookCover src={local?.coverUrl ?? book.coverUrl} title={title} size="L" />
        </div>
        <div className="book-hero-info">
          <p className="detail-kicker">
            {[t('books.kind'), book.firstPublishedYear].filter(Boolean).join(' · ')}
            <Changed on={has('firstPublishedYear')} />
          </p>
          <h1 className={has('title') || has('translations') ? 'is-changed' : undefined}>
            {title}
          </h1>
          {book.subtitle && (
            <p className={'book-subtitle' + (has('subtitle') ? ' is-changed' : '')}>
              {book.subtitle}
            </p>
          )}
          {book.series && (
            <p className={'book-series' + (has('series') ? ' is-changed' : '')}>
              {book.series.position
                ? t('books.seriesPart', {
                    series: book.series.name,
                    position: book.series.position,
                  })
                : book.series.name}
            </p>
          )}
          <p className={'book-authors' + (has('authors') ? ' is-changed' : '')}>
            {book.authors.length
              ? t('books.byAuthors', { authors: book.authors.join(', ') })
              : t('books.unknownAuthor')}
          </p>
        </div>
      </div>
      <div className="book-overview">
        <section className="book-description">
          <h2>
            {t('books.about')} <Changed on={has('description') || has('translations')} />
          </h2>
          {description ? (
            <div className="book-description-text is-open">{description}</div>
          ) : (
            <p className="muted">{t('books.noDescription')}</p>
          )}
          {book.subjects.length > 0 && (
            <>
              <h3 className="book-subjects-title">
                {t('books.subjects')} <Changed on={has('subjects')} />
              </h3>
              <ul className="book-subjects">
                {book.subjects.slice(0, 24).map((subject) => (
                  <li key={subject} className="chip">
                    {subject}
                  </li>
                ))}
              </ul>
            </>
          )}
          {characters.length > 0 && (
            <p className="book-characters-teaser">
              <Users size={15} aria-hidden="true" />{' '}
              {characters
                .slice(0, 8)
                .map((item) => item.name)
                .join(', ')}
              {book.characters.length > 8 && ' …'} <Changed on={has('characters')} />
            </p>
          )}
        </section>
        <aside className="detail-facts book-facts">
          <dl>
            {[
              ['books.field.authors', book.authors.join(', '), 'authors'],
              ['books.field.originalTitle', book.originalTitle, 'originalTitle'],
              [
                'books.field.originalLanguage',
                bookLanguage(book.originalLanguage, intlLocales[locale]),
                'originalLanguage',
              ],
              [
                'books.field.audience',
                book.audience ? t(('books.audience.' + book.audience) as MessageKey) : null,
                'audience',
              ],
              ['books.field.contentWarnings', book.contentWarnings.join(', '), 'contentWarnings'],
              ['books.field.awards', book.awards.join(', '), 'awards'],
            ]
              .filter(([, value]) => value)
              .map(([label, value, key]) => (
                <div key={key} className={'fact' + (has(key!) ? ' is-changed' : '')}>
                  <dt>{t(label as MessageKey)}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
          </dl>
        </aside>
      </div>
      {book.editions.length > 0 && (
        <section className="preview-editions" aria-label={t('books.editions')}>
          <h3>{t('books.editions')}</h3>
          <ul className="edition-list">
            {book.editions.map((edition) => (
              <li
                key={edition.id}
                className={
                  'edition-row' +
                  ([...changed].some((key) => key.startsWith('edition:' + edition.id))
                    ? ' is-changed'
                    : '')
                }
              >
                <span className="edition-cover">
                  <BookCover src={edition.coverUrl} title={edition.title} size="S" />
                </span>
                <div className="edition-main">
                  <h3>{edition.title}</h3>
                  <p className="edition-meta">
                    {[
                      bookLanguage(edition.language, intlLocales[locale]),
                      edition.publishers.join(', '),
                      edition.publishDate,
                      edition.pageCount ? t('books.pageCount', { count: edition.pageCount }) : null,
                      edition.format,
                    ]
                      .filter(Boolean)
                      .join(' · ') || t('books.noEditionData')}
                  </p>
                  {edition.isbns.length > 0 && (
                    <p className="edition-isbn">ISBN {edition.isbns.join(', ')}</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}

/** Readable value of a diff cell, including the edit page's extra fields. */
export function useChangeValue() {
  const { t, locale } = useI18n();
  const show = useShow();
  return (field: string, value: unknown): ReactNode => {
    if (value === null || value === undefined || value === '') return '–';
    if (Array.isArray(value) && !value.length) return '–';
    if (field === 'audience') return t(('books.audience.' + String(value)) as MessageKey);
    if (field === 'originalLanguage' || field === 'language')
      return bookLanguage(String(value), intlLocales[locale]);
    if (field === 'edition') {
      const created = value as { fields: BookEditionFields; isbns: string[] };
      const { title, subtitle, language, format, pageCount, publishers, publishDate } =
        created.fields;
      // Everything a reviewer has to judge, in the order of the form.
      return (
        <>
          {[
            title,
            subtitle,
            bookLanguage(language, intlLocales[locale]),
            publishers.join(', '),
            publishDate,
            pageCount ? t('books.pageCount', { count: pageCount }) : null,
            format,
            created.isbns.length ? 'ISBN ' + created.isbns.join(', ') : null,
          ]
            .filter(Boolean)
            .join(' · ')}
          {created.fields.description && <p>{created.fields.description}</p>}
          {created.fields.coverUrl && show('coverUrl', created.fields.coverUrl)}
        </>
      );
    }
    return show(field, value);
  };
}
/** Field-by-field before/after table (like a pull request diff). */
export function DiffTable({ rows }: { rows: DiffRow[] }) {
  const { t } = useI18n();
  const value = useChangeValue();
  const label = (row: DiffRow) =>
    row.scope === 'work'
      ? t(('books.field.' + row.field) as MessageKey)
      : row.scope === 'new'
        ? t('books.edit.newEdition')
        : t(
            ('books.field.' +
              (row.field === 'title'
                ? 'editionTitle'
                : row.field === 'description'
                  ? 'editionDescription'
                  : row.field)) as MessageKey,
          );
  return (
    <div className="diff-list">
      {rows.map((row) => (
        <section
          key={row.scope + (row.editionId ?? '') + row.field}
          className={'diff-row' + (row.blocked ? ' is-blocked' : '')}
        >
          <header>
            <strong>{label(row)}</strong>
            {row.scope === 'edition' && <span className="muted small">{row.editionTitle}</span>}
            {row.override && (
              <span className="chip diff-chip is-override">{t('books.edit.overrideChip')}</span>
            )}
            {row.blocked && <span className="chip diff-chip">{t('books.edit.blockedChip')}</span>}
          </header>
          <div className="diff-cells">
            {row.scope !== 'new' && (
              <div className="diff-before">
                <span className="diff-sign" aria-label={t('books.edit.before')}>
                  −
                </span>
                <div>{value(row.field, row.before)}</div>
              </div>
            )}
            <div className="diff-after">
              <span className="diff-sign" aria-label={t('books.edit.after')}>
                +
              </span>
              <div>{value(row.field, row.after)}</div>
            </div>
          </div>
        </section>
      ))}
    </div>
  );
}
