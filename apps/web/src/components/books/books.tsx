'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  BookMarked,
  BookOpen,
  ExternalLink,
  Globe2,
  Heart,
  Loader2,
  Lock,
  Minus,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { Button, Dialog, Select } from '@taleshelf/ui';
import { preferredEdition } from '@taleshelf/contracts';
import type {
  BookBestsellers,
  BookEdition,
  BookLibraryEntry,
  BookProvider,
  BookProviderInfo,
  BookSearchItem,
  BookSearchResult,
  BookTrending,
  TitleCriteria,
  Visibility,
} from '@taleshelf/contracts';
import { ApiError, api } from '@taleshelf/ui/api';
import {
  bookLanguage,
  providerNames,
  readingOrder,
  readingTone,
  useBookActions,
  useBookIndex,
  type ImportSeed,
  type ReadingStatus,
} from '../../lib/books';
import { todayIso } from '../../lib/format';
import { loginHref } from '../../lib/hooks';
import { useI18n, type MessageKey } from '../../i18n';
import { intlLocales } from '../../i18n/core';
import { useSession } from '../shell/providers';
import { CalendarField, VisibilityPicker } from '../shared/forms/fields';
import { AudienceMenu } from '../shared/forms/audience-menu';
import {
  CriteriaEditor,
  ScoreInput,
  sameCriteria,
  useCriteriaScore,
} from '../library/editor/list-editor';
import { useKnownCriteria } from '../library/editor/criteria-fields';
import { EmptyState, ErrorState, LoginPrompt, PageHeader } from '../shared/feedback/states';
import { Section, SkeletonGrid } from '../shared/media/media';
import { useToast } from '../shared/feedback/toast';
import { SourceMark } from './shared/book-source-mark';
import { BookQuickActions } from './book-actions';
import { bookCoverAt, bookHref } from '../../lib/links';

type Page<T> = { items: T[]; nextPage: number | null };
/** What the cover, cards and the editor need to know about a work. */
export type BookSummary = {
  id: string;
  title: string;
  authors: string[];
  firstPublishedYear: number | null;
  coverUrl: string | null;
};

const coverAt = bookCoverAt;
export function BookCover({
  src,
  title,
  size = 'M',
  priority = false,
}: {
  src: string | null;
  title: string;
  size?: 'S' | 'M' | 'L';
  priority?: boolean;
}) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const url = coverAt(src, size);
  if (!url || failed)
    return (
      <span className="book-cover-fallback" role="img" aria-label={t('books.noCover', { title })}>
        <BookOpen size={size === 'S' ? 16 : 22} strokeWidth={1.6} aria-hidden="true" />
        {size !== 'S' && <span>{title}</span>}
      </span>
    );
  return (
    <img
      src={url}
      alt=""
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}
export function useReadingLabel() {
  const { t } = useI18n();
  return (status: ReadingStatus) => t(('books.status.' + status) as MessageKey);
}
export function ReadingStatusDot({ status }: { status: ReadingStatus }) {
  const label = useReadingLabel();
  return <span className={'status-dot tone-' + readingTone[status]}>{label(status)}</span>;
}
/** Pages read as a bar; an unknown total stays an honest page count without a percentage. */
export function ReadingProgress({
  entry,
  compact = false,
}: {
  entry: Pick<BookLibraryEntry, 'pagesRead' | 'totalPages' | 'progressPercent' | 'status'>;
  compact?: boolean;
}) {
  const { t, f } = useI18n();
  const label =
    entry.totalPages !== null
      ? t('books.pagesOf', { read: f.number(entry.pagesRead), total: f.number(entry.totalPages) })
      : t('books.pagesOnly', { read: f.number(entry.pagesRead) });
  return (
    <div className={'book-progress' + (compact ? ' is-compact' : '')}>
      {entry.progressPercent !== null && (
        <span
          className={'book-progress-bar tone-' + readingTone[entry.status ?? 'READING']}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={entry.progressPercent}
          aria-label={label}
        >
          <span style={{ width: entry.progressPercent + '%' }} />
        </span>
      )}
      <span className="book-progress-text">
        {label}
        {entry.progressPercent !== null && <strong> · {entry.progressPercent} %</strong>}
      </span>
    </div>
  );
}
const sourceOrder: BookProvider[] = ['hardcover', 'dnb', 'openlibrary'];
/** Sources the interface names; Google Books stays a dormant backend adapter. */
export const shownSource = (source: BookProvider) => source !== 'googlebooks';
const sourceRank = (source: BookProvider) => sourceOrder.indexOf(source);
function authorsLine(authors: string[], t: (key: MessageKey) => string) {
  return authors.length ? authors.slice(0, 3).join(', ') : t('books.unknownAuthor');
}
/** A cover tile for search results, shelves and profile libraries. */
export function BookCardView({
  book,
  entry,
  priority = false,
  action,
  sources,
  series,
  rank,
  href: external,
  note,
}: {
  book: { bookId: string | null; seed?: ImportSeed | null } & Omit<BookSummary, 'id'>;
  sources?: BookProvider[];
  /** Position in a ranking (bestsellers, trending). */
  rank?: number;
  /** Link for books Taleshelf does not store yet (opens and imports them like film pages). */
  href?: string | null;
  /** One extra line under the meta, e.g. weeks on a bestseller list. */
  note?: string;
  series?: { name: string; position: string | null } | null;
  entry?: Pick<
    BookLibraryEntry,
    'status' | 'pagesRead' | 'totalPages' | 'progressPercent' | 'favorite'
  >;
  priority?: boolean;
  action?: React.ReactNode;
}) {
  const { t } = useI18n();
  const label = useReadingLabel();
  const index = useBookIndex();
  // Without an entry from the caller, the own index marks status and heart (search, series …).
  const known = entry ?? (book.bookId ? index.map.get(book.bookId) : undefined);
  const status = known?.status ?? null;
  const marks = (sources ?? []).filter(shownSource);
  const href = book.bookId ? bookHref({ id: book.bookId, title: book.title }) : (external ?? null);
  const cover = <BookCover src={book.coverUrl} title={book.title} priority={priority} />;
  return (
    <article className="book-card">
      <div className="book-card-cover">
        {href ? (
          <Link href={href} tabIndex={-1} aria-hidden="true" className="card-cover-link">
            {cover}
          </Link>
        ) : (
          cover
        )}
        {status && (
          <span className={'card-status tone-' + readingTone[status]} title={label(status)} />
        )}
        {known?.favorite && (
          <span className="card-heart" aria-label={t('common.favorite')}>
            <Heart size={12} fill="currentColor" />
          </span>
        )}
        <BookQuickActions book={{ bookId: book.bookId, seed: book.seed, title: book.title }} />
        {entry?.progressPercent != null && entry.status !== 'COMPLETED' && (
          <span className="book-card-meter" aria-hidden="true">
            <span style={{ width: entry.progressPercent + '%' }} />
          </span>
        )}
        {rank !== undefined && (
          <span className="book-card-rank" aria-label={'#' + rank}>
            {rank}
          </span>
        )}
        {marks.length > 0 && (
          <span
            className="book-card-sources"
            title={t('books.foundIn', {
              sources: marks.map((source) => providerNames[source]).join(', '),
            })}
          >
            {/* Hardcover first: it is the main source, Open Library only supplements it. */}
            {[...marks]
              .sort((a, b) => sourceRank(a) - sourceRank(b))
              .map((source) => (
                <SourceMark key={source} provider={source} />
              ))}
          </span>
        )}
      </div>
      <h3 className="card-title">
        {href ? <Link href={href}>{book.title}</Link> : <span>{book.title}</span>}
      </h3>
      {series && (
        <p className="card-series">
          {series.position
            ? t('books.seriesPart', { series: series.name, position: series.position })
            : series.name}
        </p>
      )}
      <p className="card-meta">
        {[authorsLine(book.authors, t), book.firstPublishedYear].filter(Boolean).join(' · ')}
      </p>
      {note && <p className="book-card-note">{note}</p>}
      {action && <div className="book-card-action">{action}</div>}
    </article>
  );
}
function BookGridSkeleton({ count = 10 }: { count?: number }) {
  return (
    <div className="book-grid" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="book-card card-skeleton">
          <div className="book-card-cover skeleton" />
          <div className="skeleton skeleton-line" />
          <div className="skeleton skeleton-line short" />
        </div>
      ))}
    </div>
  );
}
export function useBookProviders() {
  return useQuery({
    queryKey: ['book-providers'],
    staleTime: 3600000,
    queryFn: () => api<BookProviderInfo[]>('/books/providers'),
  });
}
/** Credits the catalog sources whose data Taleshelf shows (Hardcover first). */
function SourceCredit() {
  const { t } = useI18n();
  const providers = useBookProviders();
  const order = ['hardcover', 'dnb', 'openlibrary'];
  const shown = (providers.data ?? [])
    .filter((item) => item.enabled && order.includes(item.id))
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  if (!shown.length) return null;
  return (
    <div className="book-credit">
      <p>
        {t('books.credit')}{' '}
        {shown.map((item, index) => (
          <span key={item.id}>
            {index > 0 && ' · '}
            <a href={item.url} target="_blank" rel="noreferrer">
              {item.name} <ExternalLink size={12} aria-hidden="true" />
            </a>
          </span>
        ))}
      </p>
    </div>
  );
}

/* ───────────────────────── Search and overview ───────────────────────── */

/**
 * Where a hit leads: the stored book, or the open route that imports an external book on first
 * visit (like /open for films). Nobody has to "take over" a book before seeing it.
 */
export function openBookHref(bookId: string | null, seed: ImportSeed | null): string | null {
  if (bookId) return '/books/' + bookId;
  if (!seed) return null;
  if ('isbn' in seed && !('refs' in seed)) return '/books/open/isbn/' + seed.isbn;
  if ('refs' in seed && seed.refs[0])
    return (
      '/books/open/' +
      seed.refs[0].provider +
      '/' +
      encodeURIComponent(seed.refs[0].externalId) +
      (seed.isbn ? '?isbn=' + seed.isbn : '')
    );
  if ('workId' in seed) return '/books/open/openlibrary/' + (seed.editionId ?? seed.workId);
  return null;
}
const stateKey: Record<string, MessageKey> = {
  stale: 'books.state.stale',
  unavailable: 'books.state.unavailable',
};
/**
 * Which sources answered. Sources that were not asked (not set up, or the DNB outside Germany)
 * are left out; a source that failed says so.
 */
function ProviderStates({ result }: { result: BookSearchResult }) {
  const { t } = useI18n();
  const asked = result.providers.filter(
    (item) => shownSource(item.id) && item.state !== 'disabled' && item.state !== 'skipped',
  );
  if (!asked.length) return null;
  return (
    <ul className="book-provider-states" aria-label={t('books.sourcesAsked')}>
      {asked.map((item) => (
        <li key={item.id} className={'is-' + item.state}>
          <SourceMark provider={item.id} />
          {providerNames[item.id]}
          {stateKey[item.state] && <em> · {t(stateKey[item.state]!)}</em>}
        </li>
      ))}
    </ul>
  );
}
function cardOf(item: BookSearchItem) {
  return {
    ...item,
    title: item.preferredEdition?.title ?? item.title,
    coverUrl: item.preferredEdition?.coverUrl ?? item.coverUrl,
  };
}
function SearchResults({
  q,
  source,
  autoRemote,
  switched,
}: {
  q: string;
  source: 'local' | 'external';
  /** An empty catalog search moves on to all sources by itself (not when the catalog was chosen). */
  autoRemote: boolean;
  /** These results come from that automatic move. */
  switched: boolean;
}) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const query = useInfiniteQuery({
    queryKey: ['book-search', source, locale, q],
    initialPageParam: 1,
    // External answers are cached on the server; avoid refetching the same page on focus.
    staleTime: source === 'external' ? 600000 : 30000,
    retry: (count, failure) => !(failure instanceof ApiError && failure.status < 500) && count < 1,
    queryFn: ({ pageParam }) =>
      api<BookSearchResult>(
        '/books/search?' +
          new URLSearchParams({ q, source, language: locale, page: String(pageParam) }),
      ),
    getNextPageParam: (last) => last.nextPage ?? undefined,
  });
  const nothingLocal =
    autoRemote && source === 'local' && query.isSuccess && !query.data.pages[0]?.items.length;
  const switchToRemote = useCallback(
    (auto = false) =>
      router.replace(
        '/books?' + new URLSearchParams({ q, source: 'external', ...(auto ? { auto: '1' } : {}) }),
        { scroll: false },
      ),
    [router, q],
  );
  useEffect(() => {
    if (nothingLocal) switchToRemote(true);
  }, [nothingLocal, switchToRemote]);
  if (query.isPending || nothingLocal) return <BookGridSkeleton />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const items = query.data.pages.flatMap((page) => page.items);
  const first = query.data.pages[0]!;
  const stale = query.data.pages.some((page) => page.cache === 'stale');
  return (
    <>
      {switched && source === 'external' && (
        <p className="notice small book-auto-remote">
          <Globe2 size={15} aria-hidden="true" /> {t('books.autoRemote')}
        </p>
      )}
      {source === 'external' && <ProviderStates result={first} />}
      {first.isbn && source === 'external' && (
        <p className="notice small">{t('books.isbnSearch', { isbn: first.isbn })}</p>
      )}
      {stale && <p className="notice small">{t('books.staleResults')}</p>}
      {items.length ? (
        <div className="book-grid">
          {items.map((item, index) => (
            <BookCardView
              key={
                (item.bookId ?? '') +
                ':' +
                (item.seed?.refs[0]?.externalId ?? item.openLibraryId ?? index)
              }
              book={cardOf(item)}
              series={item.series}
              sources={source === 'external' ? item.sources : undefined}
              priority={index < 6}
              href={openBookHref(item.bookId, item.seed)}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={Search}
          title={t('books.noResults')}
          compact
          action={
            source === 'local' && (
              <Button variant="secondary" onClick={() => switchToRemote()}>
                <Globe2 size={15} /> {t('books.searchRemote')}
              </Button>
            )
          }
        >
          <p>{t(source === 'local' ? 'books.noLocalResults' : 'books.noRemoteResults')}</p>
        </EmptyState>
      )}
      {items.length > 0 && source === 'local' && !query.hasNextPage && (
        <p className="book-search-more">
          {t('books.missingBook')}{' '}
          <button type="button" className="text-button" onClick={() => switchToRemote()}>
            {t('books.searchRemote')}
          </button>
        </p>
      )}
      {query.hasNextPage && (
        <div className="load-more">
          <Button
            variant="secondary"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {query.isFetchingNextPage && <Loader2 size={15} className="spin" />}
            {t('common.loadMore')}
          </Button>
        </div>
      )}
    </>
  );
}
function CurrentlyReading() {
  const { t } = useI18n();
  const { session } = useSession();
  const query = useQuery({
    queryKey: ['book-library', session.user?.id, 'READING', '', 'shelf'],
    enabled: !!session.user,
    queryFn: () => api<Page<BookLibraryEntry>>('/books/library?status=READING'),
  });
  if (!session.user) return null;
  return (
    <section className="section" aria-labelledby="books-reading">
      <header className="section-head">
        <h2 id="books-reading">{t('books.currentlyReading')}</h2>
        <Link href="/books/library" className="section-link">
          {t('books.myShelf')}
        </Link>
      </header>
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <BookGridSkeleton count={5} />
      ) : query.data.items.length ? (
        <div className="book-grid">
          {query.data.items.slice(0, 10).map((entry) => (
            <BookCardView
              key={entry.book.id}
              book={{ ...entry.book, bookId: entry.book.id }}
              entry={entry}
            />
          ))}
        </div>
      ) : (
        <EmptyState icon={BookOpen} title={t('books.nothingReading')} compact>
          <p>{t('books.nothingReadingText')}</p>
        </EmptyState>
      )}
    </section>
  );
}
/** Tabs above a discovery shelf. */
function ShelfTabs<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="book-tabs" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
/**
 * Books inside "discover everything": matches from the Taleshelf catalog for a query, otherwise what
 * Hardcover readers finish this month. The full search with external sources lives under /books.
 */
export function BookDiscoveryPreview({ q, limit = 6 }: { q: string; limit?: number }) {
  const { t, locale } = useI18n();
  const search = useQuery({
    queryKey: ['book-search-preview', locale, q],
    enabled: !!q,
    staleTime: 30000,
    queryFn: () =>
      api<BookSearchResult>(
        '/books/search?' + new URLSearchParams({ q, source: 'local', language: locale, page: '1' }),
      ),
  });
  const trending = useQuery({
    queryKey: ['book-trending', 'month', locale],
    enabled: !q,
    staleTime: 3600000,
    queryFn: () =>
      api<BookTrending>(
        '/books/trending?' + new URLSearchParams({ period: 'month', language: locale }),
      ),
  });
  const query = q ? search : trending;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data) return <BookGridSkeleton count={limit} />;
  const items = q ? (search.data?.items ?? []) : trending.data?.enabled ? trending.data.items : [];
  if (!items.length)
    return (
      <p className="muted small">{q ? t('books.noLocalResults') : t('books.trendingEmpty')}</p>
    );
  return (
    <div className="book-grid book-shelf">
      {items.slice(0, limit).map((item, index) => (
        <BookCardView
          key={(item.bookId ?? '') + ':' + (item.seed?.refs[0]?.externalId ?? index)}
          book={cardOf(item)}
          series={item.series}
          href={openBookHref(item.bookId, item.seed)}
        />
      ))}
    </div>
  );
}
/** Trending books as a row on the home page; without Hardcover or on a failure it stays away. */
export function HomeBooks() {
  const { t, locale } = useI18n();
  const { data, error } = useQuery({
    queryKey: ['book-trending', 'month', locale],
    staleTime: 3600000,
    queryFn: () =>
      api<BookTrending>(
        '/books/trending?' + new URLSearchParams({ period: 'month', language: locale }),
      ),
  });
  if (error || (data && (!data.enabled || !data.items.length))) return null;
  return (
    <Section title={t('home.trendingBooks')} href="/books">
      {data ? (
        <div className="media-grid media-grid-row">
          {data.items.slice(0, 6).map((item, index) => (
            <BookCardView
              key={item.seed?.refs[0]?.externalId ?? index}
              book={cardOf(item)}
              series={item.series}
              href={openBookHref(item.bookId, item.seed)}
            />
          ))}
        </div>
      ) : (
        <SkeletonGrid count={6} variant="row" />
      )}
    </Section>
  );
}
/** What Hardcover readers finished most; a click opens the book page. */
function Trending() {
  const { t, locale } = useI18n();
  const [period, setPeriod] = useState<'week' | 'month' | 'year'>('month');
  const query = useQuery({
    queryKey: ['book-trending', period, locale],
    staleTime: 3600000,
    queryFn: () =>
      api<BookTrending>('/books/trending?' + new URLSearchParams({ period, language: locale })),
  });
  if (query.data && !query.data.enabled) return null;
  return (
    <section className="section" aria-labelledby="books-trending">
      <header className="section-head">
        <h2 id="books-trending">{t('books.trending')}</h2>
        <span className="muted small">{t('books.trendingHint')}</span>
      </header>
      <ShelfTabs
        label={t('books.trendingPeriod')}
        value={period}
        onChange={setPeriod}
        options={(['week', 'month', 'year'] as const).map((value) => ({
          value,
          label: t(('books.period.' + value) as MessageKey),
        }))}
      />
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <BookGridSkeleton count={10} />
      ) : query.data.items.length ? (
        <div className="book-grid book-shelf">
          {query.data.items.slice(0, 12).map((item, index) => (
            <BookCardView
              key={item.seed?.refs[0]?.externalId ?? index}
              book={cardOf(item)}
              series={item.series}
              rank={index + 1}
              href={openBookHref(item.bookId, item.seed)}
            />
          ))}
        </div>
      ) : (
        <p className="muted">{t('books.trendingEmpty')}</p>
      )}
      <p className="book-credit">
        <a href="https://hardcover.app" target="_blank" rel="noreferrer">
          {t('books.hardcoverCredit')} <ExternalLink size={12} aria-hidden="true" />
        </a>
      </p>
    </section>
  );
}
/** NYT bestseller lists, cached on the server; opening a title looks its ISBN up everywhere. */
function Bestsellers() {
  const { t, f } = useI18n();
  const query = useQuery({
    queryKey: ['book-bestsellers'],
    staleTime: 3600000,
    queryFn: () => api<BookBestsellers>('/books/bestsellers'),
  });
  const [list, setList] = useState('');
  const data = query.data;
  if (!data || !data.enabled || !data.lists.length) return null;
  const current = data.lists.find((item) => item.id === list) ?? data.lists[0]!;
  return (
    <section className="section bestsellers" aria-labelledby="books-bestsellers">
      <header className="section-head">
        <h2 id="books-bestsellers">{t('books.bestsellers')}</h2>
        {data.publishedDate && (
          <span className="muted small">
            {t('books.bestsellersWeek', { date: f.date(data.publishedDate) ?? '' })}
          </span>
        )}
      </header>
      <ShelfTabs
        label={t('books.bestsellerLists')}
        value={current.id}
        onChange={setList}
        options={data.lists.map((item) => ({
          value: item.id,
          label: t(('books.nyt.' + item.id) as MessageKey),
        }))}
      />
      <div className="book-grid book-shelf">
        {current.items.map((item) => (
          <BookCardView
            key={item.rank + ':' + item.title}
            book={{
              bookId: item.bookId,
              seed: item.isbn ? { isbn: item.isbn } : null,
              title: item.title,
              authors: item.author ? [item.author] : [],
              firstPublishedYear: null,
              coverUrl: item.coverUrl,
            }}
            rank={item.rank}
            href={openBookHref(item.bookId, item.isbn ? { isbn: item.isbn } : null)}
            note={
              item.weeksOnList > 1
                ? t('books.weeksOnList', { count: item.weeksOnList })
                : t('books.newOnList')
            }
          />
        ))}
      </div>
      <p className="book-credit">
        <a href="https://www.nytimes.com/books/best-sellers/" target="_blank" rel="noreferrer">
          {t('books.nytCredit')} <ExternalLink size={12} aria-hidden="true" />
        </a>
        {data.cache === 'stale' && ' · ' + t('books.staleShort')}
      </p>
    </section>
  );
}
export function BooksHome() {
  const { t } = useI18n();
  const { session } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const q = (params.get('q') ?? '').trim();
  const requested = params.get('source');
  const source = requested === 'external' || requested === 'openlibrary' ? 'external' : 'local';
  const [text, setText] = useState(q);
  useEffect(() => setText(q), [q]);
  // Without an explicit choice the catalog comes first and an empty result moves on to all sources.
  const pinnedLocal = requested === 'local';
  const switched = params.get('auto') === '1';
  const go = (value: string, next: 'local' | 'external', pinned = pinnedLocal) => {
    const query = new URLSearchParams();
    if (value.trim()) query.set('q', value.trim());
    if (next === 'external') query.set('source', next);
    else if (pinned) query.set('source', 'local');
    router.replace('/books' + (query.size ? '?' + query : ''), { scroll: false });
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    // A new search after the automatic move starts in the catalog again.
    go(text, switched ? 'local' : source);
  };
  const tooShort = q.length > 0 && q.length < 2;
  return (
    <div className="container page books-page">
      <PageHeader
        title={t('books.title')}
        description={t('books.intro')}
        actions={
          session.user && (
            <>
              <Button asChild variant="secondary">
                <Link href="/books/contributions">{t('books.contrib.mine')}</Link>
              </Button>
              <Button asChild>
                <Link href="/books/library">
                  <BookMarked size={16} /> {t('books.myShelf')}
                </Link>
              </Button>
            </>
          )
        }
      />
      <form className="book-search" role="search" onSubmit={submit}>
        <div className="search-input book-search-input">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            value={text}
            maxLength={120}
            onChange={(event) => setText(event.target.value)}
            placeholder={t('books.searchPlaceholder')}
            aria-label={t('books.searchLabel')}
          />
        </div>
        <div className="segmented book-source" role="group" aria-label={t('books.source')}>
          {(['local', 'external'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={source === value}
              onClick={() => go(text, value, true)}
            >
              {t(value === 'local' ? 'books.sourceLocal' : 'books.sourceRemote')}
            </button>
          ))}
        </div>
        <Button type="submit">{t('common.search')}</Button>
      </form>
      <p className="field-hint book-source-hint">
        {t(source === 'local' ? 'books.sourceLocalHint' : 'books.sourceRemoteHint')}
      </p>
      {q.length >= 2 ? (
        <section className="section" aria-label={t('books.results')}>
          <SearchResults q={q} source={source} autoRemote={!pinnedLocal} switched={switched} />
          {source === 'external' && <SourceCredit />}
        </section>
      ) : (
        <>
          {tooShort && <p className="form-error">{t('books.tooShort')}</p>}
          <CurrentlyReading />
          <Trending />
          <Bestsellers />
          {!session.user && (
            <LoginPrompt
              title={t('books.gateTitle')}
              text={t('books.gateText')}
              returnTo="/books"
              features={[
                { icon: BookOpen, label: t('books.gateProgress') },
                { icon: Pencil, label: t('books.gateReviews') },
                { icon: Lock, label: t('books.gatePrivate') },
              ]}
            />
          )}
          <SourceCredit />
        </>
      )}
    </div>
  );
}

/* The personal library (shelf) lives in book-shelf.tsx. */

/* ───────────────────────── Reading entry editor ───────────────────────── */

export function useOwnEntry(bookId: string) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['book-entry', bookId, session.user?.id],
    enabled: !!session.user,
    queryFn: () =>
      api<BookLibraryEntry>('/books/' + bookId + '/library').catch((failure: unknown) => {
        if (failure instanceof ApiError && failure.status === 404) return null;
        throw failure;
      }),
  });
}
function Stepper({
  id,
  value,
  onChange,
  max,
  less,
  more,
  step = 1,
}: {
  id: string;
  value: number;
  onChange: (value: number) => void;
  max?: number | null;
  less: string;
  more: string;
  step?: number;
}) {
  const clamp = (next: number) => Math.max(0, Math.min(max ?? 100000, Math.round(next) || 0));
  return (
    <div className="stepper">
      <button
        type="button"
        aria-label={less}
        onClick={() => onChange(clamp(value - step))}
        disabled={value <= 0}
      >
        <Minus size={15} />
      </button>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={0}
        max={max ?? undefined}
        value={value}
        onChange={(event) => onChange(clamp(Number(event.target.value)))}
      />
      <button
        type="button"
        aria-label={more}
        onClick={() => onChange(clamp(value + step))}
        disabled={max !== null && max !== undefined && value >= max}
      >
        <Plus size={15} />
      </button>
    </div>
  );
}
export function editionLabel(edition: BookEdition, intlLocale: string) {
  return [
    edition.title,
    bookLanguage(edition.language, intlLocale),
    // Paperback, e-book and audiobook often share title and date; the format tells them apart.
    edition.format,
    edition.publishDate,
    edition.pageCount ? edition.pageCount + ' S.' : null,
  ]
    .filter(Boolean)
    .join(' · ');
}
export function BookEntryEditor({
  book,
  editions = [],
  editionId: preferred,
  reference,
  status: preset,
  onClose,
}: {
  book: BookSummary;
  editions?: BookEdition[];
  /** Pre-selects an edition, e.g. "read this edition" from the editions tab. */
  editionId?: string | null;
  /** What picks the default edition when none is chosen yet (see `preferredEdition`). */
  reference?: { referenceId: string | null; originalLanguage: string | null };
  /** Preselects a status once the entry is loaded (e.g. "planned" from a quick action). */
  status?: ReadingStatus;
  onClose: () => void;
}) {
  const { session } = useSession();
  const { t, locale, error: describe } = useI18n();
  const label = useReadingLabel();
  const actions = useBookActions();
  const toast = useToast();
  const entry = useOwnEntry(book.id);
  // null: only a favourite, not on the shelf (offered while the heart is on).
  const [status, setStatus] = useState<ReadingStatus | null>('PLANNING');
  const [editionId, setEditionId] = useState('');
  const [pagesRead, setPagesRead] = useState(0);
  const [totalPages, setTotalPages] = useState('');
  const [rating, setRating] = useState<number | null>(null);
  const [favorite, setFavorite] = useState(false);
  const [rereads, setRereads] = useState(0);
  const [notes, setNotes] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('PUBLIC');
  const [startedAt, setStartedAt] = useState('');
  const [completedAt, setCompletedAt] = useState('');
  const [criteria, setCriteria] = useState<TitleCriteria>({});
  // Who sees criteria and notes: undefined = unchanged, null = account default.
  const [criteriaAudience, setCriteriaAudience] = useState<Visibility | null>();
  const [notesAudience, setNotesAudience] = useState<Visibility | null>();
  const resolveScore = useCriteriaScore('BOOK');
  const known = useKnownCriteria('BOOK');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (loaded || entry.isPending || entry.error) return;
    const value = entry.data;
    if (value) {
      setStatus(value.status);
      setEditionId(value.edition?.id ?? '');
      setPagesRead(value.pagesRead);
      // An explicit total differs from the edition's page count; otherwise it follows the edition.
      setTotalPages(
        value.totalPages !== null && value.totalPages !== value.edition?.pageCount
          ? String(value.totalPages)
          : '',
      );
      setRating(value.rating);
      setFavorite(value.favorite);
      setRereads(value.rereadCount);
      setNotes(value.notes ?? '');
      setVisibility(value.visibility);
      setStartedAt(value.startedAt ?? '');
      setCompletedAt(value.completedAt ?? '');
      setCriteria(value.criteria ?? {});
    }
    // Without a chosen edition the default one is preselected: the reader's language, else the
    // original (English for light novels and manga), with a page count where possible.
    const fallback =
      preferred ??
      (value?.edition
        ? null
        : (preferredEdition(editions, {
            locale,
            referenceId: reference?.referenceId,
            originalLanguage: reference?.originalLanguage,
          })?.id ?? null));
    if (fallback) setEditionId(fallback);
    if (preset) {
      setStatus(preset);
      if (preset === 'PLANNING' && value && value.status !== 'PLANNING') {
        // Planned means not read yet: progress and dates of the earlier reading go.
        setPagesRead(0);
        setStartedAt('');
        setCompletedAt('');
      }
    }
    setLoaded(true);
  }, [
    loaded,
    entry.isPending,
    entry.error,
    entry.data,
    preferred,
    preset,
    editions,
    locale,
    reference,
  ]);
  const choices = [...editions];
  if (entry.data?.edition && !choices.some((item) => item.id === entry.data?.edition?.id))
    choices.unshift(entry.data.edition);
  const edition = choices.find((item) => item.id === editionId) ?? null;
  const typedTotal = totalPages ? Number(totalPages) : null;
  const total = typedTotal ?? edition?.pageCount ?? null;
  const today = todayIso();
  function changeStatus(next: ReadingStatus) {
    if (next === 'COMPLETED') {
      if (!completedAt) setCompletedAt(today);
      if (total !== null) setPagesRead(total);
    } else setCompletedAt('');
    if ((next === 'READING' || next === 'REREADING') && !startedAt) setStartedAt(today);
    // A new reread starts at page zero; the finished read stays in the reread counter.
    if (next === 'REREADING' && status === 'COMPLETED') setPagesRead(0);
    setStatus(next);
  }
  function changePages(value: number) {
    setPagesRead(value);
    if (value > 0 && (status === 'PLANNING' || status === null)) changeStatus('READING');
    if (total !== null && value >= total && (status === 'READING' || status === 'PLANNING'))
      changeStatus('COMPLETED');
  }
  async function save() {
    if (total !== null && pagesRead > total) {
      setProblem(t('books.tooManyPages'));
      return;
    }
    // Neither on the shelf nor a favourite: nothing left to keep.
    if (status === null && !favorite) {
      if (entry.data) await remove();
      else onClose();
      return;
    }
    setBusy(true);
    setProblem('');
    try {
      const before = known(entry.data?.criteria ?? {});
      const ownCriteria = known(criteria);
      const finalRating = await resolveScore(ownCriteria, before, rating);
      setRating(finalRating);
      await actions.saveEntry(book.id, {
        revision: entry.data?.revision ?? null,
        editionId: editionId || null,
        status,
        rating: finalRating,
        pagesRead,
        totalPages: typedTotal,
        rereadCount: rereads,
        favorite,
        notes,
        visibility,
        startedAt: startedAt || null,
        completedAt: status === 'COMPLETED' ? completedAt || null : null,
        ...(criteriaAudience !== undefined ? { criteriaVisibility: criteriaAudience } : {}),
        ...(notesAudience !== undefined ? { notesVisibility: notesAudience } : {}),
        // Only sent when changed, so a stale editor never overwrites criteria set elsewhere.
        ...(sameCriteria(ownCriteria, before) ? {} : { criteria: ownCriteria }),
      });
      toast(t('toast.saved', { title: book.title }));
      onClose();
    } catch (failure) {
      setProblem(describe(failure));
      if (failure instanceof ApiError && failure.status === 409) void entry.refetch();
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!entry.data) return;
    setBusy(true);
    try {
      await actions.removeEntry(book.id, entry.data.revision);
      toast(t('toast.removed', { title: book.title }));
      onClose();
    } catch (failure) {
      setProblem(describe(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('books.editorTitle', { title: book.title })}
      description={t('books.editorDescription')}
      size="lg"
      hideHeader
      className="editor book-editor"
      dismissible={!busy}
      closeLabel={t('common.close')}
    >
      <div className="editor-banner book-editor-banner" aria-hidden="true">
        {(edition?.coverUrl ?? book.coverUrl) && (
          <img src={coverAt(edition?.coverUrl ?? book.coverUrl, 'M')!} alt="" />
        )}
        <div className="editor-banner-shade" />
      </div>
      <div className="editor-head book-editor-head">
        <span className="editor-poster">
          <BookCover src={edition?.coverUrl ?? book.coverUrl} title={book.title} size="S" />
        </span>
        <div className="editor-title">
          <h2>{book.title}</h2>
          <p>
            {[authorsLine(book.authors, t), book.firstPublishedYear].filter(Boolean).join(' · ')}
          </p>
        </div>
        {session.user && (
          <div className="editor-head-actions">
            <button
              type="button"
              className={'favorite-toggle' + (favorite ? ' is-on' : '')}
              aria-pressed={favorite}
              aria-label={t('common.favorite')}
              onClick={() => setFavorite(!favorite)}
            >
              <Heart size={18} fill={favorite ? 'currentColor' : 'none'} />
            </button>
            <Button onClick={() => void save()} disabled={busy || !loaded}>
              {busy && <Loader2 size={15} className="spin" />}
              {busy ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        )}
      </div>
      {!session.user ? (
        <div className="editor-body">
          <p className="muted">{t('books.loginText')}</p>
          <Button asChild>
            <a href={loginHref(bookHref(book))}>{t('nav.login')}</a>
          </Button>
        </div>
      ) : entry.error ? (
        <div className="editor-body">
          <ErrorState error={entry.error} onRetry={() => void entry.refetch()} />
        </div>
      ) : !loaded ? (
        <div className="editor-body" role="status">
          <div className="skeleton skeleton-block" />
        </div>
      ) : (
        <form
          className="editor-body"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="editor-grid">
            <div className="field">
              <label htmlFor="book-status">{t('editor.status')}</label>
              <Select
                id="book-status"
                value={status ?? ''}
                onValueChange={(value) =>
                  value ? changeStatus(value as ReadingStatus) : setStatus(null)
                }
                options={[
                  ...(favorite || status === null ? [{ value: '', label: t('bq.noStatus') }] : []),
                  ...readingOrder.map((value) => ({ value, label: label(value) })),
                ]}
              />
              {status === null && <p className="field-hint">{t('bq.favoriteOnly')}</p>}
            </div>
            <div className="field">
              <label htmlFor="book-score">{t('editor.score')}</label>
              <ScoreInput id="book-score" value={rating} onChange={setRating} />
            </div>
            {choices.length > 0 && (
              <div className="field book-editor-wide">
                <label htmlFor="book-edition">{t('books.edition')}</label>
                <Select
                  id="book-edition"
                  value={editionId}
                  onValueChange={setEditionId}
                  options={[
                    { value: '', label: t('books.anyEdition') },
                    ...choices.map((item) => ({
                      value: item.id,
                      label: editionLabel(item, intlLocales[locale]),
                    })),
                  ]}
                />
                <p className="field-hint">{t('books.editionHint')}</p>
              </div>
            )}
            <fieldset className="field book-editor-wide">
              <legend className="field-label">{t('books.progress')}</legend>
              <div className="progress-inputs">
                <div className="progress-part">
                  <label htmlFor="book-pages">{t('books.pagesRead')}</label>
                  <Stepper
                    id="book-pages"
                    value={pagesRead}
                    max={total}
                    step={10}
                    less={t('books.pagesLess')}
                    more={t('books.pagesMore')}
                    onChange={changePages}
                  />
                </div>
                <div className="progress-part">
                  <label htmlFor="book-total">{t('books.totalPages')}</label>
                  <input
                    id="book-total"
                    className="book-total-input"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={100000}
                    value={totalPages}
                    placeholder={edition?.pageCount ? String(edition.pageCount) : '?'}
                    onChange={(event) =>
                      setTotalPages(event.target.value.replace(/\D/g, '').slice(0, 6))
                    }
                  />
                </div>
              </div>
              <p className="field-hint">
                {total === null ? t('books.totalUnknown') : t('books.progressHint')}
              </p>
            </fieldset>
            <div className="field">
              <label htmlFor="book-start">{t('entry.started')}</label>
              <CalendarField
                id="book-start"
                max={completedAt || today}
                value={startedAt}
                onValueChange={setStartedAt}
              />
            </div>
            <div className="field">
              <label htmlFor="book-end">{t('entry.finished')}</label>
              <CalendarField
                id="book-end"
                min={startedAt || undefined}
                max={today}
                value={completedAt}
                onValueChange={(value) => {
                  // The API only accepts an end date for finished books.
                  if (value && status !== 'COMPLETED') changeStatus('COMPLETED');
                  setCompletedAt(value);
                }}
              />
              {status !== 'COMPLETED' && (
                <p className="field-hint">{t('books.endNeedsCompleted')}</p>
              )}
            </div>
            <div className="field">
              <label htmlFor="book-rereads">{t('books.rereadCount')}</label>
              <Stepper
                id="book-rereads"
                value={rereads}
                max={10000}
                less={t('books.rereadLess')}
                more={t('books.rereadMore')}
                onChange={setRereads}
              />
            </div>
            <div className="field book-editor-wide">
              <span className="field-label">{t('editor.privacy')}</span>
              <VisibilityPicker
                label={t('editor.privacy')}
                value={visibility}
                onChange={setVisibility}
                disabled={busy}
              />
              <p className="field-hint">{t('books.privacyHint')}</p>
            </div>
          </div>
          <CriteriaEditor
            type="BOOK"
            value={criteria}
            onChange={setCriteria}
            rating={rating}
            onRating={setRating}
            audience={
              <AudienceMenu
                label={t('extras.criteriaAudience')}
                value={
                  criteriaAudience !== undefined
                    ? criteriaAudience
                    : (entry.data?.criteriaVisibility ?? null)
                }
                fallback={session.user?.criteriaVisibility ?? 'PRIVATE'}
                cap={visibility}
                onChange={setCriteriaAudience}
                disabled={busy}
              />
            }
          />
          <div className="field">
            <span className="notes-head">
              <label htmlFor="book-notes">{t('editor.notes')}</label>
              <AudienceMenu
                label={t('extras.notesAudience')}
                value={
                  notesAudience !== undefined
                    ? notesAudience
                    : (entry.data?.notesVisibility ?? null)
                }
                fallback={session.user?.notesVisibility ?? 'PRIVATE'}
                cap={visibility}
                onChange={setNotesAudience}
                disabled={busy}
              />
            </span>
            <textarea
              id="book-notes"
              rows={3}
              maxLength={10000}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder={t('books.notesPlaceholder')}
            />
          </div>
          {problem && (
            <p className="form-error" role="alert">
              {problem}
            </p>
          )}
          <div className="editor-footer">
            {entry.data ? (
              <Button variant="danger" size="sm" onClick={() => void remove()} disabled={busy}>
                <Trash2 size={15} /> {t('common.remove')}
              </Button>
            ) : (
              <span className="field-hint">{t('books.newEntry')}</span>
            )}
            <div className="button-row">
              <Button variant="ghost" onClick={onClose} disabled={busy}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={busy}>
                {busy && <Loader2 size={15} className="spin" />}
                {busy ? t('common.saving') : t('common.save')}
              </Button>
            </div>
          </div>
        </form>
      )}
    </Dialog>
  );
}
