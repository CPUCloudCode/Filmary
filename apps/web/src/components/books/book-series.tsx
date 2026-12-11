'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ExternalLink, Library, Sparkles } from 'lucide-react';
import type {
  BookSearchItem,
  BookSeriesDetail,
  BookSeriesRef,
  BookSeriesSummary,
} from '@filmary/contracts';
import { api } from '@filmary/ui/api';
import { providerNames } from '../../lib/books';
import { useI18n } from '../../i18n';
import { ErrorState } from '../shared/feedback/states';
import { BookCover, BookCardView, openBookHref } from './books';
import { SourceMark } from './shared/book-source-mark';
import { ScrollStrip } from '../shared/media/scroll-strip';

const cover = (item: BookSearchItem) => item.preferredEdition?.coverUrl ?? item.coverUrl;
const title = (item: BookSearchItem) => item.preferredEdition?.title ?? item.title;

/** Covers in reading order with their number, like Hardcover's series strip. */
function SeriesCovers({ books, current }: { books: BookSeriesDetail['books']; current?: string }) {
  return (
    <ScrollStrip className="series-strip">
      {books.map((book, index) => {
        const href = openBookHref(book.item.bookId, book.item.seed);
        const here = !!current && book.item.bookId === current;
        const content = (
          <>
            <span className="series-strip-cover">
              <BookCover src={cover(book.item)} title={title(book.item)} size="M" />
              {book.position && <span className="series-strip-position">#{book.position}</span>}
            </span>
            <span className="series-strip-title">{title(book.item)}</span>
          </>
        );
        return (
          <li key={index} className={here ? 'is-current' : undefined}>
            {href ? (
              <Link href={href} aria-current={here ? 'page' : undefined}>
                {content}
              </Link>
            ) : (
              content
            )}
          </li>
        );
      })}
    </ScrollStrip>
  );
}
/** "#4 of 7 in Bodyguard" on the book page, with the main volumes as a strip. */
export function SeriesSection({ series, current }: { series: BookSeriesRef; current: string }) {
  const { t, locale } = useI18n();
  const query = useQuery({
    queryKey: ['book-series', series.id, locale],
    queryFn: () => api<BookSeriesDetail>('/books/series/' + series.id + '?language=' + locale),
  });
  const books = query.data?.books.filter((book) => book.primary) ?? [];
  return (
    <section className="book-series-section" aria-labelledby="book-series-title">
      <header className="book-section-head">
        <div>
          <p className="muted small">
            {t('books.series.featured')}
            {query.data?.primaryCount ? (
              <span className="chip series-count">
                {t('books.series.primaryBooks', { count: query.data.primaryCount })}
              </span>
            ) : null}
          </p>
          <h3 id="book-series-title">
            {series.position ? t('books.series.part', { position: series.position }) + ' ' : ''}
            <Link href={'/books/series/' + series.id}>{series.name}</Link>
          </h3>
        </div>
        <Link href={'/books/series/' + series.id} className="text-link small">
          {t('books.series.all')}
        </Link>
      </header>
      {query.error ? null : !query.data ? (
        <div className="skeleton series-skeleton" />
      ) : (
        <SeriesCovers
          books={books.length ? books : query.data.books.slice(0, 12)}
          current={current}
        />
      )}
    </section>
  );
}
/** Books Hardcover readers find similar. */
export function SimilarBooks({ bookId }: { bookId: string }) {
  const { t, locale } = useI18n();
  const query = useQuery({
    queryKey: ['book', bookId, 'similar', locale],
    queryFn: () =>
      api<{ items: BookSearchItem[] }>('/books/' + bookId + '/similar?language=' + locale),
  });
  const items = query.data?.items ?? [];
  if (!items.length) return null;
  return (
    <section className="book-similar" aria-labelledby="book-similar-title">
      <header className="book-section-head">
        <h3 id="book-similar-title">
          <Sparkles size={16} aria-hidden="true" /> {t('books.similar.title')}
        </h3>
        <span className="muted small source-credit">
          <SourceMark provider="hardcover" /> {t('books.similar.credit')}
        </span>
      </header>
      <ScrollStrip className="series-strip similar-strip" label={t('books.similar.title')}>
        {items.map((item, index) => {
          const href = openBookHref(item.bookId, item.seed);
          const content = (
            <>
              <span className="series-strip-cover">
                <BookCover src={cover(item)} title={title(item)} size="M" />
              </span>
              <span className="series-strip-title">{title(item)}</span>
              <span className="muted small series-strip-author">{item.authors[0] ?? ''}</span>
            </>
          );
          return <li key={index}>{href ? <Link href={href}>{content}</Link> : content}</li>;
        })}
      </ScrollStrip>
    </section>
  );
}
/** Series cards (author pages): name, counts and the first covers. */
export function SeriesCards({ series }: { series: BookSeriesSummary[] }) {
  const { t } = useI18n();
  return (
    <ul className="series-cards">
      {series.map((entry) => (
        <li key={entry.id}>
          <Link href={'/books/series/' + entry.id} className="series-card">
            <span className="series-card-text">
              <span className="series-card-chips">
                {entry.primaryCount ? (
                  <span className="chip">
                    {t('books.series.primaryBooks', { count: entry.primaryCount })}
                  </span>
                ) : null}
                {entry.booksCount && entry.booksCount !== entry.primaryCount ? (
                  <span className="chip">
                    {t('books.series.allBooks', { count: entry.booksCount })}
                  </span>
                ) : null}
              </span>
              <strong>{entry.name}</strong>
            </span>
            <span className="series-card-covers" aria-hidden="true">
              {entry.covers.slice(0, 5).map((item, index) => (
                <span key={index}>
                  <BookCover src={item.coverUrl} title={item.title} size="S" />
                </span>
              ))}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
/** /books/series/<id>: all volumes in reading order, main volumes first like on Hardcover. */
export function SeriesPage({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const [extras, setExtras] = useState(false);
  const query = useQuery({
    queryKey: ['book-series', id, locale],
    queryFn: () => api<BookSeriesDetail>('/books/series/' + id + '?language=' + locale),
  });
  if (query.error)
    return (
      <div className="container page">
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  const series = query.data;
  if (!series)
    return (
      <div className="container page">
        <div className="skeleton skeleton-block" role="status" aria-label={t('common.loading')} />
      </div>
    );
  const primary = series.books.filter((book) => book.primary);
  const others = series.books.filter((book) => !book.primary);
  const shown = extras || !primary.length ? series.books : primary;
  return (
    <div className="container page series-page">
      <header className="series-head">
        <p className="detail-kicker">
          <Library size={14} aria-hidden="true" /> {t('books.series.kicker')}
          {series.primaryCount ? (
            <span className="chip series-count">
              {t('books.series.primaryBooks', { count: series.primaryCount })}
            </span>
          ) : null}
          {series.completed ? <span className="chip">{t('books.series.completed')}</span> : null}
        </p>
        <h1>{series.name}</h1>
        {(series.author || series.authorName) && (
          <p className="series-author">
            {t('books.byPrefix')}{' '}
            {series.author ? (
              <Link href={'/books/authors/' + series.author.id}>{series.author.name}</Link>
            ) : (
              series.authorName
            )}
          </p>
        )}
        <p className="muted">
          {t('books.series.summary', {
            total: series.booksCount ?? series.books.length,
            primary: series.primaryCount ?? primary.length,
          })}
        </p>
        {series.description && <p className="series-description">{series.description}</p>}
        {series.url && (
          <a href={series.url} target="_blank" rel="noreferrer" className="text-link small">
            <SourceMark provider="hardcover" /> {providerNames.hardcover}{' '}
            <ExternalLink size={12} aria-hidden="true" />
          </a>
        )}
      </header>
      <ol className="series-list">
        {shown.map((book, index) => (
          <li key={index} className={book.primary ? undefined : 'is-extra'}>
            <span className="series-list-position">
              {book.position ? '#' + book.position : '–'}
            </span>
            <BookCardView
              book={{ ...book.item, title: title(book.item), coverUrl: cover(book.item) }}
              href={openBookHref(book.item.bookId, book.item.seed)}
              sources={book.item.sources}
              series={book.position ? { name: series.name, position: book.position } : null}
            />
          </li>
        ))}
      </ol>
      {others.length > 0 && primary.length > 0 && (
        <button type="button" className="text-button" onClick={() => setExtras(!extras)}>
          {extras
            ? t('books.series.onlyPrimary')
            : t('books.series.showExtras', { count: others.length })}
        </button>
      )}
    </div>
  );
}
