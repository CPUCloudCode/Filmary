'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { CheckCheck, ExternalLink, Library, Loader2, Sparkles } from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import type {
  BookSearchItem,
  BookSeriesDetail,
  BookSeriesRef,
  BookSeriesSummary,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import {
  providerNames,
  readingTone,
  resolveBook,
  useBookActions,
  useBookIndex,
  type ReadingStatus,
} from '../../lib/books';
import { todayIso } from '../../lib/format';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { ErrorState } from '../shared/feedback/states';
import { useToast } from '../shared/feedback/toast';
import { FavoriteEntityButton } from '../catalog/people/people';
import { BookCover, BookCardView, openBookHref } from './books';
import { BookQuickActions } from './book-actions';
import { SourceMark } from './shared/book-source-mark';
import { ScrollStrip } from '../shared/media/scroll-strip';

const cover = (item: BookSearchItem) => item.preferredEdition?.coverUrl ?? item.coverUrl;
const title = (item: BookSearchItem) => item.preferredEdition?.title ?? item.title;

/** Covers in reading order with their number, like Hardcover's series strip. */
function SeriesCovers({ books, current }: { books: BookSeriesDetail['books']; current?: string }) {
  const { map } = useBookIndex();
  return (
    <ScrollStrip className="series-strip">
      {books.map((book, index) => {
        const href = openBookHref(book.item.bookId, book.item.seed);
        const here = !!current && book.item.bookId === current;
        const own = book.item.bookId ? map.get(book.item.bookId) : undefined;
        const content = (
          <>
            <span className="series-strip-cover">
              <BookCover src={cover(book.item)} title={title(book.item)} size="M" />
              {book.position && <span className="series-strip-position">#{book.position}</span>}
              {own?.status && <span className={'card-status tone-' + readingTone[own.status]} />}
            </span>
            <span className="series-strip-title">{title(book.item)}</span>
          </>
        );
        return (
          <li key={index} className={'book-quick-host' + (here ? ' is-current' : '')}>
            {href ? (
              <Link href={href} aria-current={here ? 'page' : undefined}>
                {content}
              </Link>
            ) : (
              content
            )}
            <BookQuickActions
              compact
              book={{ bookId: book.item.bookId, seed: book.item.seed, title: title(book.item) }}
            />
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
          return (
            <li key={index} className="book-quick-host">
              {href ? <Link href={href}>{content}</Link> : content}
              <BookQuickActions
                compact
                book={{ bookId: item.bookId, seed: item.seed, title: title(item) }}
              />
            </li>
          );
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
const markStatuses: ReadingStatus[] = ['COMPLETED', 'PLANNING'];
/**
 * Marks several volumes of a series at once: main volumes are preselected (minus those already
 * in the chosen status), extras can be added. Volumes TaleShelf does not store yet are imported
 * first (two at a time, like opening them), then one request sets the status for all.
 */
function SeriesMarkDialog({ series, onClose }: { series: BookSeriesDetail; onClose: () => void }) {
  const { t, tp, locale, error } = useI18n();
  const actions = useBookActions();
  const toast = useToast();
  const { map } = useBookIndex();
  const [status, setStatus] = useState<ReadingStatus>('COMPLETED');
  const statusOf = (book: BookSeriesDetail['books'][number]) =>
    book.item.bookId ? (map.get(book.item.bookId)?.status ?? null) : null;
  const defaults = (value: ReadingStatus) =>
    new Set(
      series.books.flatMap((book, index) =>
        book.primary && statusOf(book) !== value ? [index] : [],
      ),
    );
  const [selected, setSelected] = useState(() => defaults('COMPLETED'));
  const [dated, setDated] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const busy = progress !== null;
  const label = (value: ReadingStatus) => t(('books.status.' + value) as MessageKey);
  const toggle = (index: number, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(index);
    else next.delete(index);
    setSelected(next);
  };
  async function submit() {
    const chosen = series.books.filter((_, index) => selected.has(index));
    const unknown = chosen.filter((book) => !book.item.bookId).length;
    const ids: string[] = [];
    let failed = 0;
    let done = 0;
    setProgress({ done: 0, total: unknown });
    try {
      for (let start = 0; start < chosen.length; start += 2) {
        const pair = chosen.slice(start, start + 2);
        const resolved = await Promise.all(
          pair.map(async (book) => {
            try {
              const id = await resolveBook(book.item.bookId, book.item.seed);
              return id;
            } catch {
              failed += 1;
              return null;
            } finally {
              if (!book.item.bookId) setProgress({ done: (done += 1), total: unknown });
            }
          }),
        );
        ids.push(...resolved.filter((id): id is string => !!id));
      }
      if (ids.length) {
        const result = await actions.bulk({
          bookIds: [...new Set(ids)],
          status,
          date: todayIso(),
          dated: status === 'COMPLETED' && dated,
          language: locale,
        });
        toast(tp('bq.series.done', result.created + result.updated));
      }
      if (failed) toast(tp('bq.series.failed', failed), 'error');
      onClose();
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setProgress(null);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={t('bq.series.markTitle', { series: series.name })}
      description={t('bq.series.markText')}
      size="lg"
      className="series-mark"
      dismissible={!busy}
      closeLabel={t('common.close')}
    >
      <div className="series-mark-controls">
        <div className="book-status-choices" role="radiogroup" aria-label={t('bq.series.as')}>
          {markStatuses.map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={status === value}
              className={
                'book-status-choice tone-' + readingTone[value] + (status === value ? ' is-on' : '')
              }
              disabled={busy}
              onClick={() => {
                setStatus(value);
                setSelected(defaults(value));
              }}
            >
              {label(value)}
            </button>
          ))}
        </div>
        <div className="series-mark-select">
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => setSelected(defaults(status))}
          >
            {t('bq.series.allPrimary')}
          </button>
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => setSelected(new Set(series.books.map((_, index) => index)))}
          >
            {t('bq.series.all')}
          </button>
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => setSelected(new Set())}
          >
            {t('bq.series.none')}
          </button>
        </div>
      </div>
      <ul className="series-mark-list">
        {series.books.map((book, index) => {
          const current = statusOf(book);
          return (
            <li key={index} className={book.primary ? undefined : 'is-extra'}>
              <label>
                <input
                  type="checkbox"
                  checked={selected.has(index)}
                  disabled={busy}
                  onChange={(event) => toggle(index, event.target.checked)}
                />
                <span className="series-mark-cover">
                  <BookCover src={cover(book.item)} title={title(book.item)} size="S" />
                </span>
                <span className="series-mark-text">
                  <strong>
                    {book.position ? '#' + book.position + ' · ' : ''}
                    {title(book.item)}
                  </strong>
                  <span className="muted small">
                    {[
                      !book.primary ? t('bq.series.extra') : null,
                      current ? t('bq.series.current', { status: label(current) }) : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                {current && (
                  <span className={'status-dot tone-' + readingTone[current]} aria-hidden="true" />
                )}
              </label>
            </li>
          );
        })}
      </ul>
      {status === 'COMPLETED' && (
        <label className="switch-row series-mark-dated" htmlFor="series-mark-dated">
          <span>
            <strong>{t('bq.series.dated')}</strong>
            <span className="muted small">{t('bq.series.datedHint')}</span>
          </span>
          <input
            id="series-mark-dated"
            role="switch"
            type="checkbox"
            checked={dated}
            disabled={busy}
            onChange={(event) => setDated(event.target.checked)}
          />
          <span className="switch-track" aria-hidden="true" />
        </label>
      )}
      <div className="editor-footer">
        <span className="field-hint" role="status">
          {progress && progress.total > 0
            ? t('bq.series.loading', { done: progress.done, total: progress.total })
            : ''}
        </span>
        <div className="button-row">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void submit()} disabled={busy || selected.size === 0}>
            {busy && <Loader2 size={15} className="spin" />}
            {tp('bq.series.submit', selected.size)}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
/** /books/series/<id>: all volumes in reading order, main volumes first like on Hardcover. */
export function SeriesPage({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const { session } = useSession();
  const { map } = useBookIndex();
  const [extras, setExtras] = useState(false);
  const [unread, setUnread] = useState(false);
  const [marking, setMarking] = useState(false);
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
  // Own progress through the main volumes (only books TaleShelf stores can be on the shelf).
  const counted = primary.length ? primary : series.books;
  const isRead = ({ item }: BookSeriesDetail['books'][number]) => {
    const status = item.bookId ? map.get(item.bookId)?.status : undefined;
    return status === 'COMPLETED' || status === 'REREADING';
  };
  const read = counted.filter(isRead).length;
  const next = counted.find((book) => !isRead(book));
  const nextHref = next ? openBookHref(next.item.bookId, next.item.seed) : null;
  const candidates = extras || !primary.length ? series.books : primary;
  const shown = unread && session.user ? candidates.filter((book) => !isRead(book)) : candidates;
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
        {session.user && (
          <div className="series-actions">
            <FavoriteEntityButton kind="BOOK_SERIES" id={series.id} name={series.name} />
            <Button variant="secondary" onClick={() => setMarking(true)}>
              <CheckCheck size={16} /> {t('bq.series.mark')}
            </Button>
            {counted.length > 0 && (
              <span className="series-progress">
                <span className="series-progress-bar" aria-hidden="true">
                  <span style={{ width: Math.round((read / counted.length) * 100) + '%' }} />
                </span>
                {t('bq.series.progress', { read, total: counted.length })}
              </span>
            )}
            {next && nextHref && (
              <Button asChild variant="secondary">
                <Link href={nextHref}>{t('yb.nextBook', { title: title(next.item) })}</Link>
              </Button>
            )}
          </div>
        )}
        {series.url && (
          <a href={series.url} target="_blank" rel="noreferrer" className="text-link small">
            <SourceMark provider="hardcover" /> {providerNames.hardcover}{' '}
            <ExternalLink size={12} aria-hidden="true" />
          </a>
        )}
      </header>
      {session.user && read > 0 && (
        <div className="button-row">
          <Button variant="secondary" aria-pressed={unread} onClick={() => setUnread(!unread)}>
            {t('yb.unread')}
          </Button>
        </div>
      )}
      {!shown.length && unread && <p className="muted small">{t('yb.allRead')}</p>}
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
      {marking && <SeriesMarkDialog series={series} onClose={() => setMarking(false)} />}
    </div>
  );
}
