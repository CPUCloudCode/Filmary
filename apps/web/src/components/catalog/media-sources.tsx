'use client';
import Link from 'next/link';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Check,
  GitPullRequestArrow,
  Globe2,
  History,
  Loader2,
  Pencil,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { Button, Dialog, Select } from '@taleshelf/ui';
import {
  MEDIA_SOURCE_LIMIT,
  otherMediaSources,
  otherSourceKinds,
  type BookContributionItem,
  type BookDetail,
  type BookSearchItem,
  type BookSearchResult,
  type BookSeriesRef,
  type MediaCard,
  type MediaSourceBook,
  type MediaSources,
  type OtherMediaSource,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useBookActions } from '../../lib/books';
import { bookHref, mediaHref } from '../../lib/links';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { BookCover } from '../books/books';
import { SeriesSection } from '../books/book-series';
import { ChangeHistory } from '../books/contributions/book-history';
import { MediaGrid } from '../shared/media/media';
import { EmptyState, ErrorState } from '../shared/feedback/states';
import { useToast } from '../shared/feedback/toast';
import { MediaWarnings } from './media-warnings';

type Title = { id: string; title: string; type: 'MOVIE' | 'TV' };

export function useMediaSources(mediaId: string) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['media-sources', mediaId, session.user?.id ?? null],
    queryFn: () => api<MediaSources>('/media-sources/' + mediaId),
    staleTime: 60000,
  });
}
function bookMeta(book: MediaSourceBook) {
  return [book.authors.slice(0, 2).join(', '), book.firstPublishedYear].filter(Boolean).join(' · ');
}
function SourceBookCard({ book }: { book: MediaSourceBook }) {
  const { t } = useI18n();
  return (
    <li className="source-book">
      <Link href={bookHref(book)} className="source-book-link">
        <span className="source-cover">
          <BookCover src={book.coverUrl} title={book.title} size="S" />
        </span>
        <span className="source-book-text">
          <strong>{book.title}</strong>
          {bookMeta(book) && <span className="muted small">{bookMeta(book)}</span>}
          {book.seriesName && (
            <span className="source-book-series small">
              {book.seriesPosition
                ? t('books.series.part', { position: book.seriesPosition }) + ' '
                : ''}
              {book.seriesName}
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}
function OtherSources({ items }: { items: OtherMediaSource[] }) {
  const { t } = useI18n();
  if (!items.length) return null;
  return (
    <ul className="source-diff-list">
      {items.map(({ kind, title, citation }) => (
        <li key={kind + ':' + title}>
          <strong>{title}</strong>{' '}
          <span className="muted small">
            · {t(`source.kind.${kind}`)} · {citation}
          </span>
        </li>
      ))}
    </ul>
  );
}
/** Series of the linked books (each series once), with the linked volume highlighted. */
function SourceSeries({ books }: { books: MediaSourceBook[] }) {
  const details = useQueries({
    queries: books.map((book) => ({
      queryKey: ['book', book.id, 1],
      queryFn: () => api<BookDetail>('/books/' + book.id),
      staleTime: 300000,
    })),
  });
  const seen = new Set<string>();
  const series: { ref: BookSeriesRef; current: string }[] = [];
  for (const query of details) {
    const ref = query.data?.seriesRef;
    if (!ref || seen.has(ref.id)) continue;
    seen.add(ref.id);
    series.push({ ref, current: query.data!.id });
  }
  return (
    <>
      {series.map((item) => (
        <SeriesSection key={item.ref.id} series={item.ref} current={item.current} />
      ))}
    </>
  );
}
/** Short "Based on" line in the overview, linking to the source tab. */
export function SourceTeaser({ mediaId, onOpen }: { mediaId: string; onOpen: () => void }) {
  const { t } = useI18n();
  const query = useMediaSources(mediaId);
  const books = query.data?.books ?? [];
  const other = query.data?.other ?? [];
  if (!books.length && !other.length) return null;
  return (
    <section className="detail-section source-teaser" aria-labelledby="source-teaser">
      <header className="source-teaser-head">
        <h2 id="source-teaser">{t('source.teaser')}</h2>
        <button type="button" className="text-link small" onClick={onOpen}>
          {t('source.more')}
        </button>
      </header>
      <ul className="source-books">
        {books.slice(0, 4).map((book) => (
          <SourceBookCard key={book.id} book={book} />
        ))}
      </ul>
      <OtherSources items={other.slice(0, 4)} />
    </section>
  );
}
/** The "Source" tab: linked books with their series, own proposals and the change history. */
export function MediaSourcesTab({ media }: { media: Title }) {
  const { t, tp, f } = useI18n();
  const { session } = useSession();
  const query = useMediaSources(media.id);
  const [editing, setEditing] = useState(false);
  const moderator = session.roles.some((role) => role === 'admin' || role === 'moderator');
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data) return <div className="skeleton skeleton-block" />;
  const data = query.data;
  const other = data.other ?? [];
  const hasSources = data.books.length > 0 || other.length > 0;
  const own = data.own[0];
  const action = session.user ? (
    own ? (
      <Button asChild variant="secondary" size="sm">
        <Link href={'/books/proposals/' + own.id}>
          <GitPullRequestArrow size={15} /> {t('source.openProposal')}
        </Link>
      </Button>
    ) : (
      <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
        {hasSources ? <Pencil size={15} /> : <Plus size={15} />}{' '}
        {t(hasSources ? 'source.change' : 'source.propose')}
      </Button>
    )
  ) : null;
  return (
    <section className="detail-section media-sources" aria-labelledby="media-sources-title">
      <header className="media-sources-head">
        <div>
          <h2 id="media-sources-title">{t('source.title')}</h2>
          <p className="muted small">{t('source.intro')}</p>
        </div>
        {action}
      </header>
      {own && (
        <p className="notice small source-notice">
          <GitPullRequestArrow size={15} aria-hidden="true" />{' '}
          {t(own.status === 'CHANGES_REQUESTED' ? 'source.ownChanges' : 'source.ownPending')}
        </p>
      )}
      {!session.user && <p className="muted small">{t('source.login')}</p>}
      {data.books.length > 0 && (
        <>
          <ul className="source-books">
            {data.books.map((book) => (
              <SourceBookCard key={book.id} book={book} />
            ))}
          </ul>
          <SourceSeries books={data.books} />
        </>
      )}
      <OtherSources items={other} />
      <MediaWarnings
        id={media.id}
        warnings={data.warnings ?? []}
        onSaved={() => void query.refetch()}
      />
      {!hasSources && (
        <EmptyState icon={BookOpen} title={t('source.empty')} compact>
          <p>{t('source.emptyText')}</p>
        </EmptyState>
      )}
      <p className="muted small source-meta">
        {data.lastChangedAt && t('source.lastChanged', { date: f.date(data.lastChangedAt) ?? '' })}
        {data.pending > 0 &&
          (moderator ? (
            <Link href="/moderation/books" className="text-link">
              {tp('source.pending', data.pending)}
            </Link>
          ) : (
            <span>{tp('source.pending', data.pending)}</span>
          ))}
      </p>
      {data.lastChangedAt && (
        <details className="source-history">
          <summary>
            <History size={14} aria-hidden="true" /> {t('source.history')}
          </summary>
          <ChangeHistory path={'/media-sources/' + media.id + '/history'} />
        </details>
      )}
      {editing && (
        <MediaSourceDialog
          media={media}
          current={data.books}
          other={other}
          onClose={() => setEditing(false)}
        />
      )}
    </section>
  );
}
type Hit = { key: string; item: BookSearchItem };
function useBookHits(q: string) {
  const { locale } = useI18n();
  const search = (source: 'local' | 'external') => ({
    queryKey: ['book-search', source, locale, q],
    enabled: q.length >= 2,
    staleTime: source === 'external' ? 600000 : 30000,
    queryFn: () =>
      api<BookSearchResult>(
        '/books/search?' + new URLSearchParams({ q, source, language: locale, page: '1' }),
      ),
  });
  const local = useQuery(search('local'));
  // Like the book search: an empty catalog answer moves on to all sources.
  const remote = useQuery({
    ...search('external'),
    enabled: q.length >= 2 && local.isSuccess && !local.data.items.length,
  });
  const result = local.data?.items.length ? local.data : remote.data;
  const hits: Hit[] = (result?.items ?? []).slice(0, 8).map((item, index) => ({
    key: (item.bookId ?? '') + ':' + (item.seed?.refs[0]?.externalId ?? index),
    item,
  }));
  return {
    hits,
    remote: !local.data?.items.length && !!remote.data,
    loading: local.isFetching || remote.isFetching,
    error: local.error ?? remote.error,
  };
}
function MediaSourceDialog({
  media,
  current,
  other,
  onClose,
}: {
  media: Title;
  current: MediaSourceBook[];
  other: OtherMediaSource[];
  onClose: () => void;
}) {
  const { t, error } = useI18n();
  const actions = useBookActions();
  const toast = useToast();
  const [selected, setSelected] = useState<MediaSourceBook[]>(current);
  const [external, setExternal] = useState(other);
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const { hits, remote, loading, error: searchError } = useBookHits(q);
  // Searching while typing, a moment after the last key.
  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), 350);
    return () => clearTimeout(timer);
  }, [text]);
  const externalInput = otherMediaSources.safeParse(external);
  const changedExternal =
    externalInput.success && JSON.stringify(externalInput.data) !== JSON.stringify(other);
  const unchanged =
    !changedExternal &&
    selected.map((book) => book.id).join() === current.map((book) => book.id).join();
  function updateExternal(index: number, patch: Partial<OtherMediaSource>) {
    setExternal((items) =>
      items.map((item, position) => (position === index ? { ...item, ...patch } : item)),
    );
  }
  const has = (id: string | null) => !!id && selected.some((book) => book.id === id);
  async function add(hit: Hit) {
    setAdding(hit.key);
    try {
      let id = hit.item.bookId;
      if (!id && hit.item.seed) id = (await actions.import(hit.item.seed)).id;
      if (!id || has(id)) return;
      setSelected((list) => [
        ...list,
        {
          id: id!,
          title: hit.item.title,
          authors: hit.item.authors,
          firstPublishedYear: hit.item.firstPublishedYear,
          coverUrl: hit.item.preferredEdition?.coverUrl ?? hit.item.coverUrl,
          seriesName: hit.item.series?.name ?? null,
          seriesPosition: hit.item.series?.position ?? null,
        },
      ]);
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setAdding(null);
    }
  }
  const move = (index: number, by: number) =>
    setSelected((list) => {
      const next = [...list];
      const [item] = next.splice(index, 1);
      next.splice(index + by, 0, item!);
      return next;
    });
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!externalInput.success) return;
    setBusy(true);
    void actions
      .propose({
        kind: 'MEDIA_SOURCE',
        mediaId: media.id,
        books: selected.map((book) => book.id),
        ...(changedExternal ? { other: externalInput.data } : {}),
        reason: reason.trim(),
      })
      .then(() => {
        toast(t('source.submitted'));
        onClose();
      })
      .catch((failure: unknown) => toast(error(failure), 'error'))
      .finally(() => setBusy(false));
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={t('source.dialogTitle')}
      description={media.title}
      size="md"
      closeLabel={t('common.close')}
    >
      <form className="source-form" onSubmit={submit}>
        <section aria-labelledby="source-selected">
          <h3 id="source-selected" className="source-form-label">
            {t('source.selected')}
          </h3>
          <p className="field-hint">{t('source.selectedHint')}</p>
          {selected.length ? (
            <ol className="source-picked">
              {selected.map((book, index) => (
                <li key={book.id}>
                  <span className="source-picked-index">{index + 1}</span>
                  <span className="source-cover">
                    <BookCover src={book.coverUrl} title={book.title} size="S" />
                  </span>
                  <span className="source-book-text">
                    <strong>{book.title}</strong>
                    {bookMeta(book) && <span className="muted small">{bookMeta(book)}</span>}
                  </span>
                  <span className="source-picked-actions">
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={index === 0}
                      aria-label={t('source.up', { title: book.title })}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowUp size={15} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={index === selected.length - 1}
                      aria-label={t('source.down', { title: book.title })}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDown size={15} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t('source.remove', { title: book.title })}
                      onClick={() =>
                        setSelected((list) => list.filter((item) => item.id !== book.id))
                      }
                    >
                      <X size={15} />
                    </Button>
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted small source-none">{t('source.noneSelected')}</p>
          )}
        </section>
        {selected.length < MEDIA_SOURCE_LIMIT && (
          <section className="field">
            <label htmlFor="source-search" className="source-form-label">
              {t('source.search')}
            </label>
            <div className="source-search">
              <Search size={16} aria-hidden="true" />
              <input
                id="source-search"
                type="search"
                value={text}
                maxLength={120}
                autoComplete="off"
                placeholder={t('source.searchPlaceholder')}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    setQ(text.trim());
                  }
                }}
              />
              {loading && <Loader2 size={15} className="spin" aria-hidden="true" />}
            </div>
            <p className="field-hint">{t('source.searchHint')}</p>
            {searchError ? (
              <p className="form-error">{error(searchError)}</p>
            ) : q.length >= 2 && !loading && !hits.length ? (
              <p className="muted small">{t('source.noHits')}</p>
            ) : null}
            {remote && hits.length > 0 && (
              <p className="muted small source-remote">
                <Globe2 size={14} aria-hidden="true" /> {t('source.remoteHits')}
              </p>
            )}
            {hits.length > 0 && (
              <ul className="source-hits">
                {hits.map((hit) => {
                  const picked = has(hit.item.bookId);
                  return (
                    <li key={hit.key}>
                      <span className="source-cover">
                        <BookCover
                          src={hit.item.preferredEdition?.coverUrl ?? hit.item.coverUrl}
                          title={hit.item.title}
                          size="S"
                        />
                      </span>
                      <span className="source-book-text">
                        <strong>{hit.item.title}</strong>
                        <span className="muted small">
                          {[
                            hit.item.authors.slice(0, 2).join(', '),
                            hit.item.firstPublishedYear,
                            hit.item.series
                              ? hit.item.series.name +
                                (hit.item.series.position ? ' #' + hit.item.series.position : '')
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={picked || adding !== null || (!hit.item.bookId && !hit.item.seed)}
                        onClick={() => void add(hit)}
                      >
                        {adding === hit.key ? (
                          <Loader2 size={14} className="spin" />
                        ) : picked ? (
                          <Check size={14} />
                        ) : (
                          <Plus size={14} />
                        )}{' '}
                        {t(picked ? 'source.added' : 'source.add')}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
        <fieldset className="field">
          <legend className="source-form-label">{t('source.other')}</legend>
          {external.map((item, index) => (
            <div className="field" key={index}>
              <Select
                label={t('source.kind')}
                value={item.kind}
                onValueChange={(kind) =>
                  updateExternal(index, { kind: kind as OtherMediaSource['kind'] })
                }
              >
                {otherSourceKinds.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`source.kind.${kind}`)}
                  </option>
                ))}
              </Select>
              <label htmlFor={'other-source-title-' + index}>{t('source.workTitle')}</label>
              <input
                id={'other-source-title-' + index}
                value={item.title}
                required
                maxLength={200}
                onChange={(event) => updateExternal(index, { title: event.target.value })}
              />
              <label htmlFor={'other-source-citation-' + index}>{t('source.citation')}</label>
              <input
                id={'other-source-citation-' + index}
                value={item.citation}
                required
                minLength={5}
                maxLength={500}
                onChange={(event) => updateExternal(index, { citation: event.target.value })}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  setExternal((items) => items.filter((_, position) => position !== index))
                }
              >
                {t('source.removeOther')}
              </Button>
            </div>
          ))}
          {external.length < MEDIA_SOURCE_LIMIT && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                setExternal((items) => [...items, { kind: 'COMIC', title: '', citation: '' }])
              }
            >
              <Plus size={15} /> {t('source.addOther')}
            </Button>
          )}
          {external.length > 0 && !externalInput.success && (
            <p className="field-hint">{t('source.otherHint')}</p>
          )}
        </fieldset>
        <div className="field">
          <label htmlFor="source-reason" className="source-form-label">
            {t('source.reason')}
          </label>
          <textarea
            id="source-reason"
            rows={3}
            maxLength={2000}
            value={reason}
            placeholder={t('source.reasonHint')}
            onChange={(event) => setReason(event.target.value)}
          />
        </div>
        {unchanged && <p className="muted small">{t('source.unchanged')}</p>}
        <p className="field-hint">{t('books.edit.reviewRule')}</p>
        <div className="button-row end">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            disabled={busy || unchanged || !externalInput.success || reason.trim().length < 5}
          >
            {busy ? <Loader2 size={15} className="spin" /> : <GitPullRequestArrow size={15} />}{' '}
            {t('source.submit')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
/** Films and series based on a book, on the book page. */
export function BookAdaptations({ bookId }: { bookId: string }) {
  const { t } = useI18n();
  const query = useQuery({
    queryKey: ['book-adaptations', bookId],
    queryFn: () => api<{ items: MediaCard[] }>('/books/' + bookId + '/adaptations'),
    staleTime: 300000,
  });
  if (!query.data?.items.length) return null;
  return (
    <section className="book-adaptations" aria-labelledby="book-adaptations-title">
      <header className="book-section-head">
        <div>
          <h3 id="book-adaptations-title">{t('source.adaptations')}</h3>
          <p className="muted small">{t('source.adaptationsHint')}</p>
        </div>
      </header>
      <MediaGrid items={query.data.items} />
    </section>
  );
}
/** "Based on" proposal in queues and reviews: linked books before and as proposed. */
export function SourceProposalFields({
  media,
  sources,
  archived,
}: {
  media: Title | null;
  sources: BookContributionItem['sources'];
  archived: boolean;
}) {
  const { t } = useI18n();
  if (!sources) return null;
  const list = (books: MediaSourceBook[], others: OtherMediaSource[] = []) =>
    books.length || others.length ? (
      <>
        <ol className="source-diff-list">
          {books.map((book) => (
            <li key={book.id}>
              <Link href={bookHref(book)} className="text-link">
                {book.title}
              </Link>
              {bookMeta(book) && <span className="muted small"> · {bookMeta(book)}</span>}
            </li>
          ))}
        </ol>
        <OtherSources items={others} />
      </>
    ) : (
      <span className="muted">{t('source.nothing')}</span>
    );
  return (
    <div className="proposal-fields source-diff">
      {media && (
        <p className="small">
          {t('source.proposalFor')}{' '}
          <Link href={mediaHref(media)} className="text-link">
            {media.title}
          </Link>
        </p>
      )}
      <dl>
        {!archived && (
          <div>
            <dt>{t('source.before')}</dt>
            <dd>{list(sources.current, sources.currentOther)}</dd>
          </div>
        )}
        <div>
          <dt>
            {archived ? t('books.field.basedOn') : t('source.after')}{' '}
            {!archived && <ArrowRight size={13} aria-hidden="true" />}
          </dt>
          <dd>
            {list(
              sources.proposed,
              sources.proposedOther ?? (archived ? undefined : sources.currentOther),
            )}
          </dd>
        </div>
      </dl>
    </div>
  );
}
