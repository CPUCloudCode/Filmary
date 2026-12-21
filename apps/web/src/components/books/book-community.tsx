'use client';
import { useOwnEntry } from './books';
import { ReviewCriteriaList } from '../library/editor/rating-criteria';
import Link from 'next/link';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Check, Flag, GitPullRequestArrow, Loader2, Lock, Shield, Trash2 } from 'lucide-react';
import { Button, Dialog, Select } from '@taleshelf/ui';
import {
  changeSetSize,
  type BookContributionItem,
  type BookDetail,
  type BookReviewItem,
  type HardcoverConnectionInfo,
  type UserRef,
  type Visibility,
} from '@taleshelf/contracts';
import { ApiError, api } from '@taleshelf/ui/api';
import { useBookActions, useBookModeration } from '../../lib/books';
import { BookDuplicateMergeForm } from './book-duplicate-merge';
import { scoreTone } from '../../lib/format';
import { useScore } from '../../lib/score';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { Avatar } from '../shared/media/media';
import { VisibilityBadge } from '../shared/media/visibility-badge';
import { VisibilityPicker } from '../shared/forms/fields';
import { EmptyState, ErrorState } from '../shared/feedback/states';
import { useToast } from '../shared/feedback/toast';
import { ReportDialog } from '../support/report-dialog';
import { bookHref } from '../../lib/links';

type Page<T> = { items: T[]; nextPage: number | null };
const publishMin = 80;

/* ───────────────────────── Reviews ───────────────────────── */

function Spoiler({ spoiler, children }: { spoiler: boolean; children: React.ReactNode }) {
  const { t } = useI18n();
  const [revealed, setRevealed] = useState(false);
  return (
    <div className="review-spoiler">
      {spoiler && (
        <button
          type="button"
          className="button button-secondary"
          aria-expanded={revealed}
          onClick={() => setRevealed(!revealed)}
        >
          {t(revealed ? 'review.conceal' : 'review.reveal')}
        </button>
      )}
      {(!spoiler || revealed) && children}
    </div>
  );
}
export function BookReviewCard({
  review,
  book,
  full = false,
}: {
  review: BookReviewItem;
  /** Shown when the card appears outside the book page. */
  book?: { id: string; title: string };
  full?: boolean;
}) {
  const { t, f } = useI18n();
  const { session } = useSession();
  const score = useScore();
  const actions = useBookActions();
  const [reporting, setReporting] = useState(false);
  const own = session.user?.username === review.author.username;
  const long = !full && review.body.length > 700;
  const [expanded, setExpanded] = useState(false);
  return (
    <article className="panel review-card book-review" id={'book-review-' + review.id}>
      <header className="review-card-head">
        <Link href={'/u/' + review.author.username} className="review-author">
          <Avatar name={review.author.displayName} src={review.author.avatarUrl} />
          <span>
            <strong>{review.author.displayName}</strong>
            <span>@{review.author.username}</span>
          </span>
        </Link>
        <time dateTime={review.publishedAt ?? review.updatedAt}>
          {f.dateTime(review.publishedAt ?? review.updatedAt)}
        </time>
        {review.rating !== null ? (
          <span
            className={'review-score score-' + scoreTone(review.rating)}
            title={t('review.rating')}
          >
            {score.show(review.rating)} {score.suffix}
          </span>
        ) : (
          <span className="review-unrated">{t('review.unrated')}</span>
        )}
      </header>
      <div className="review-meta">
        {book && <Link href={bookHref(book)}>{book.title}</Link>}
        {!review.published && <span className="chip">{t('review.draft')}</span>}
        {review.hidden && <span className="chip">{t('review.hidden')}</span>}
        {own && <VisibilityBadge value={review.visibility} />}
      </div>
      <Spoiler spoiler={review.spoiler}>
        <h3>
          {full ? review.title : <Link href={'/books/reviews/' + review.id}>{review.title}</Link>}
        </h3>
        <p
          id={'book-review-body-' + review.id}
          className={'review-text' + (long && !expanded ? ' is-preview' : '')}
        >
          {review.body}
        </p>
        {long && (
          <button
            type="button"
            className="text-button review-read-more"
            aria-expanded={expanded}
            aria-controls={'book-review-body-' + review.id}
            onClick={() => setExpanded(!expanded)}
          >
            {t(expanded ? 'review.readLess' : 'review.readMore')}
          </button>
        )}
        <ReviewCriteriaList items={review.criteria} />
      </Spoiler>
      {session.user && !own && review.published && (
        <footer className="review-card-foot">
          <button type="button" className="text-button" onClick={() => setReporting(true)}>
            <Flag size={14} /> {t('review.report')}
          </button>
          <ReportDialog
            open={reporting}
            onOpenChange={setReporting}
            target="content"
            maxLength={1000}
            send={(reason) => actions.report(review.id, reason)}
          />
        </footer>
      )}
    </article>
  );
}
function useOwnReview(bookId: string) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['book-own-review', bookId, session.user?.id],
    enabled: !!session.user,
    queryFn: () =>
      api<BookReviewItem>('/books/' + bookId + '/review').catch((failure: unknown) => {
        if (failure instanceof ApiError && failure.status === 404) return null;
        throw failure;
      }),
  });
}
function BookReviewEditor({
  bookId,
  value,
  onDone,
}: {
  bookId: string;
  value: BookReviewItem | null;
  onDone: () => void;
}) {
  const { t, error: describe } = useI18n();
  const { session } = useSession();
  const actions = useBookActions();
  const toast = useToast();
  const [title, setTitle] = useState(value?.title ?? '');
  const [body, setBody] = useState(value?.body ?? '');
  const [spoiler, setSpoiler] = useState(value?.spoiler ?? false);
  const [published, setPublished] = useState(value?.published ?? false);
  const [visibility, setVisibility] = useState<Visibility>(value?.visibility ?? 'PRIVATE');
  const [showCriteria, setShowCriteria] = useState(value?.showCriteria ?? false);
  const ownEntry = useOwnEntry(bookId);
  const hasCriteria = Object.keys(ownEntry.data?.criteria ?? {}).length > 0;
  const [hardcoverSync, setHardcoverSync] = useState(value?.hardcoverSync ?? 'INHERIT');
  const [replaceHardcover, setReplaceHardcover] = useState(false);
  const hardcover = useQuery({
    queryKey: ['hardcover-connection', session.user?.id],
    queryFn: () => api<HardcoverConnectionInfo>('/books/hardcover'),
    enabled: !!session.user,
  });
  const conflict = value?.hardcoverConflict;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [confirm, setConfirm] = useState(false);
  const length = body.trim().length;
  const short = published && length < publishMin;
  async function save() {
    if (!title.trim() || !length) {
      setProblem(t('books.review.required'));
      return;
    }
    if (short) {
      setProblem(t('books.review.tooShort', { count: publishMin }));
      return;
    }
    setBusy(true);
    setProblem('');
    try {
      await actions.saveReview(bookId, {
        revision: value?.revision ?? null,
        title: title.trim(),
        body: body.trim(),
        spoiler,
        published,
        visibility,
        showCriteria,
        ...(hardcover.data?.connected
          ? {
              hardcoverSync,
              hardcoverReplaceVersion:
                replaceHardcover && hardcoverSync !== 'OFF' && published && visibility === 'PUBLIC'
                  ? conflict?.version
                  : null,
            }
          : {}),
      });
      toast(t(published ? 'books.review.published' : 'books.review.savedDraft'));
      onDone();
    } catch (failure) {
      setProblem(describe(failure));
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!value) return;
    setBusy(true);
    try {
      await actions.removeReview(bookId, value.revision);
      toast(t('books.review.deleted'));
      setConfirm(false);
      onDone();
    } catch (failure) {
      setProblem(describe(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="panel book-review-editor"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="field">
        <label htmlFor="book-review-title">{t('books.review.titleLabel')}</label>
        <input
          id="book-review-title"
          type="text"
          maxLength={120}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          required
        />
      </div>
      <div className="field">
        <label htmlFor="book-review-body">{t('books.review.bodyLabel')}</label>
        <textarea
          id="book-review-body"
          rows={8}
          maxLength={12000}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          placeholder={t('books.review.bodyPlaceholder')}
          required
        />
        <p className={'field-hint' + (short ? ' is-warning' : '')}>
          {t('books.review.count', { count: length, min: publishMin })}
        </p>
      </div>
      <div className="book-review-options">
        <label className="check-row">
          <input
            type="checkbox"
            checked={spoiler}
            onChange={(event) => setSpoiler(event.target.checked)}
          />
          {t('review.spoiler')}
        </label>
        <label className="check-row">
          <input
            type="checkbox"
            checked={published}
            onChange={(event) => {
              setPublished(event.target.checked);
              // Publishing to nobody would look like a bug; the picker still allows it.
              if (event.target.checked && visibility === 'PRIVATE') setVisibility('PUBLIC');
            }}
          />
          {t('books.review.publish')}
        </label>
        <label className="check-row has-hint">
          <input
            type="checkbox"
            checked={showCriteria}
            disabled={!showCriteria && !hasCriteria}
            onChange={(event) => setShowCriteria(event.target.checked)}
          />
          <span className="check-text">
            {t('review.showCriteria')}
            <small className="field-hint">
              {hasCriteria ? t('review.showCriteriaHint') : t('review.showCriteriaEmpty')}
            </small>
          </span>
        </label>
      </div>
      <div className="field">
        <span className="field-label">{t('books.review.audience')}</span>
        <VisibilityPicker
          label={t('books.review.audience')}
          value={visibility}
          onChange={setVisibility}
          disabled={busy}
        />
        <p className="field-hint">{t('books.review.audienceHint')}</p>
      </div>
      {value?.hidden && <p className="notice small">{t('books.review.hiddenNotice')}</p>}
      {hardcover.data?.connected && (
        <div className="field">
          <span className="field-label">{t('hardcover.sync.reviews')} · Hardcover</span>
          <Select
            label={t('hardcover.reviewChoice')}
            value={hardcoverSync}
            onValueChange={(mode) => setHardcoverSync(mode as typeof hardcoverSync)}
            disabled={busy}
          >
            <option value="INHERIT">{t('tmdb.direction.INHERIT')}</option>
            <option value="OFF">{t('hardcover.reviewLocal')}</option>
            <option value="EXPORT">{t('hardcover.reviewExport')}</option>
          </Select>
          <p className="field-hint">{t('hardcover.reviewDirectionHint')}</p>
        </div>
      )}
      {conflict && hardcover.data?.connected && (
        <details className="tmdb-samples">
          <summary>{t('hardcover.reviewConflict')}</summary>
          <Spoiler spoiler={conflict.spoiler}>
            <p className="review-body">{conflict.body}</p>
          </Spoiler>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => {
              setBody(conflict.body);
              setSpoiler(conflict.spoiler);
              setReplaceHardcover(false);
            }}
          >
            {t('tmdb.conflict.use', { source: 'Hardcover' })}
          </Button>
          {published && visibility === 'PUBLIC' && hardcoverSync !== 'OFF' && (
            <label className="check-row">
              <input
                type="checkbox"
                checked={replaceHardcover}
                disabled={busy}
                onChange={(event) => {
                  setReplaceHardcover(event.target.checked);
                  if (event.target.checked) setHardcoverSync('EXPORT');
                }}
              />
              {t('hardcover.reviewReplace')}
            </label>
          )}
        </details>
      )}
      {problem && (
        <p className="form-error" role="alert">
          {problem}
        </p>
      )}
      <div className="editor-footer">
        {value ? (
          <Button variant="danger" size="sm" onClick={() => setConfirm(true)} disabled={busy}>
            <Trash2 size={15} /> {t('books.review.delete')}
          </Button>
        ) : (
          <span />
        )}
        <div className="button-row">
          <Button variant="ghost" onClick={onDone} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={busy}>
            {busy && <Loader2 size={15} className="spin" />}
            {busy ? t('common.saving') : t('common.save')}
          </Button>
        </div>
      </div>
      <Dialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t('books.review.delete')}
        dismissible={!busy}
        closeLabel={t('common.close')}
      >
        <p>{t('books.review.deleteQuestion')}</p>
        <div className="button-row end">
          <Button variant="secondary" disabled={busy} onClick={() => setConfirm(false)}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" disabled={busy} onClick={() => void remove()}>
            {t('books.review.delete')}
          </Button>
        </div>
      </Dialog>
    </form>
  );
}
/** Own review (draft or published) above the readable reviews of everyone else. */
export function BookReviewsSection({
  bookId,
  hasEntry,
  onAddToLibrary,
}: {
  bookId: string;
  hasEntry: boolean;
  onAddToLibrary: () => void;
}) {
  const { t } = useI18n();
  const { session } = useSession();
  const own = useOwnReview(bookId);
  const [editing, setEditing] = useState(false);
  const list = useInfiniteQuery({
    queryKey: ['book-reviews', bookId, session.user?.id ?? null],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api<Page<BookReviewItem>>('/books/' + bookId + '/reviews?page=' + pageParam),
    getNextPageParam: (last) => last.nextPage ?? undefined,
  });
  const others = (list.data?.pages.flatMap((page) => page.items) ?? []).filter(
    (item) => item.id !== own.data?.id,
  );
  return (
    <div className="book-reviews">
      {session.user && (
        <section className="book-own-review" aria-labelledby="book-own-review-title">
          <h2 id="book-own-review-title">{t('books.review.yours')}</h2>
          {own.error ? (
            <ErrorState error={own.error} onRetry={() => void own.refetch()} />
          ) : own.isPending ? (
            <div className="skeleton skeleton-block" />
          ) : editing ? (
            <BookReviewEditor bookId={bookId} value={own.data} onDone={() => setEditing(false)} />
          ) : own.data ? (
            <>
              <BookReviewCard review={own.data} />
              <Button variant="secondary" onClick={() => setEditing(true)}>
                {t('common.edit')}
              </Button>
            </>
          ) : hasEntry ? (
            <EmptyState title={t('books.review.none')} compact>
              <p>{t('books.review.noneText')}</p>
              <Button onClick={() => setEditing(true)}>{t('books.review.write')}</Button>
            </EmptyState>
          ) : (
            <EmptyState title={t('books.review.needsEntry')} compact>
              <p>{t('books.review.needsEntryText')}</p>
              <Button onClick={onAddToLibrary}>{t('books.addToShelf')}</Button>
            </EmptyState>
          )}
        </section>
      )}
      <section aria-labelledby="book-reviews-title">
        <h2 id="book-reviews-title">{t('books.review.community')}</h2>
        {list.error ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : list.isPending ? (
          <div className="skeleton skeleton-block" />
        ) : others.length ? (
          <div className="book-review-list">
            {others.map((review) => (
              <BookReviewCard key={review.id} review={review} />
            ))}
          </div>
        ) : (
          <EmptyState title={t('books.review.empty')} compact>
            <p>{t('books.review.emptyText')}</p>
          </EmptyState>
        )}
        {list.hasNextPage && (
          <div className="load-more">
            <Button
              variant="secondary"
              disabled={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              {t('common.loadMore')}
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
export function BookReviewDetail({ id }: { id: string }) {
  const { t } = useI18n();
  const { session } = useSession();
  const review = useQuery({
    queryKey: ['book-review', id, session.user?.id ?? null],
    queryFn: () => api<BookReviewItem>('/books/reviews/' + id),
  });
  const book = useQuery({
    queryKey: ['book', review.data?.bookId, 1],
    enabled: !!review.data,
    queryFn: () => api<BookDetail>('/books/' + review.data!.bookId),
  });
  return (
    <div className="container page narrow book-review-page">
      {review.error ? (
        review.error instanceof ApiError && review.error.status === 404 ? (
          <EmptyState icon={Lock} title={t('books.review.notFound')}>
            <p>{t('books.review.notFoundText')}</p>
          </EmptyState>
        ) : (
          <ErrorState error={review.error} onRetry={() => void review.refetch()} />
        )
      ) : !review.data ? (
        <div className="skeleton skeleton-block" />
      ) : (
        <>
          <p className="book-review-back">
            <Link href={'/books/' + review.data.bookId + '?tab=reviews'} className="text-link">
              ← {book.data?.title ?? t('books.backToBook')}
            </Link>
          </p>
          <BookReviewCard
            review={review.data}
            book={book.data ? { id: book.data.id, title: book.data.title } : undefined}
            full
          />
        </>
      )}
    </div>
  );
}

/* Metadata proposals and drafts live in book-proposals.tsx. */
export {
  BookContributions,
  ContributionDialog,
  type ContributionTarget,
} from './contributions/book-proposals';

/* ───────────────────────── Moderation ───────────────────────── */

type ReportItem = {
  id: string;
  reviewId: string;
  reason: string;
  createdAt: string;
  review: { title: string; body: string; spoiler: boolean; author: UserRef };
};
function Decision({
  actions,
  onDecide,
  overrideLabel,
}: {
  actions: { value: string; label: string; primary?: boolean }[];
  onDecide: (action: string, reason: string, override: boolean) => Promise<void>;
  /** Offers "approved values win over the sources" for metadata proposals. */
  overrideLabel?: string;
}) {
  const { t, error } = useI18n();
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [override, setOverride] = useState(false);
  const [busy, setBusy] = useState(false);
  const id = useId();
  return (
    <div className="decision">
      <label className="sr-only" htmlFor={id}>
        {t('books.mod.reason')}
      </label>
      <input
        id={id}
        type="text"
        maxLength={2000}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        placeholder={t('books.mod.reasonPlaceholder')}
      />
      {actions.map((action) => (
        <Button
          key={action.value}
          size="sm"
          variant={action.primary ? 'primary' : 'secondary'}
          disabled={busy || reason.trim().length < 5}
          onClick={() => {
            setBusy(true);
            void onDecide(action.value, reason.trim(), override)
              .then(() => toast(t('books.mod.done')))
              .catch((failure: unknown) => toast(error(failure), 'error'))
              .finally(() => setBusy(false));
          }}
        >
          {action.label}
        </Button>
      ))}
      {overrideLabel && (
        <label className="check-row decision-override">
          <input
            type="checkbox"
            checked={override}
            onChange={(event) => setOverride(event.target.checked)}
          />
          {overrideLabel}
        </label>
      )}
    </div>
  );
}
export function BookModeration() {
  const { t, tp, f } = useI18n();
  const { session, loading } = useSession();
  const decide = useBookModeration();
  const allowed = session.roles.some((role) => role === 'admin' || role === 'moderator');
  const [tab, setTab] = useState<'proposals' | 'reports'>('proposals');
  const proposals = useQuery({
    queryKey: ['book-moderation', 'contributions', session.user?.id],
    enabled: !loading && allowed,
    queryFn: () => api<Page<BookContributionItem>>('/moderation/books/contributions'),
  });
  const reports = useQuery({
    queryKey: ['book-moderation', 'reports', session.user?.id],
    enabled: !loading && allowed,
    queryFn: () => api<Page<ReportItem>>('/moderation/books/reports'),
  });
  return (
    <div className="container page narrow review-page book-moderation">
      <h1 className="mod-title">
        <span className="mod-title-icon" aria-hidden="true">
          <Shield size={20} />
        </span>
        {t('books.mod.title')}
      </h1>
      <p>
        <Link href="/moderation" className="text-link">
          ← {t('review.moderation')}
        </Link>
      </p>
      {!loading && !allowed ? (
        <p>{t('error.403')}</p>
      ) : (
        <>
          {session.roles.includes('admin') && <BookDuplicateMergeForm />}
          <div className="segmented small book-mod-tabs" role="group">
            <button
              type="button"
              aria-pressed={tab === 'proposals'}
              onClick={() => setTab('proposals')}
            >
              {t('books.mod.proposals')}
              {proposals.data ? ' (' + proposals.data.items.length + ')' : ''}
            </button>
            <button
              type="button"
              aria-pressed={tab === 'reports'}
              onClick={() => setTab('reports')}
            >
              {t('books.mod.reports')}
              {reports.data ? ' (' + reports.data.items.length + ')' : ''}
            </button>
          </div>
          {tab === 'proposals' ? (
            proposals.error ? (
              <ErrorState error={proposals.error} onRetry={() => void proposals.refetch()} />
            ) : !proposals.data ? (
              <div className="skeleton skeleton-block" />
            ) : proposals.data.items.length ? (
              <ul className="proposal-queue">
                {proposals.data.items.map((item) => (
                  <li key={item.id}>
                    <Link
                      href={'/books/proposals/' + item.id}
                      className="panel proposal-queue-card"
                    >
                      <span className="proposal-queue-icon" aria-hidden="true">
                        <GitPullRequestArrow size={18} />
                      </span>
                      <span className="proposal-queue-main">
                        <strong>
                          {item.bookTitle ?? t(('books.contrib.kind.' + item.kind) as MessageKey)}
                        </strong>
                        <small className="muted">
                          {t(('books.contrib.kind.' + item.kind) as MessageKey)} ·{' '}
                          {tp('books.edit.count', changeSetSize(item.payload))} ·{' '}
                          {item.author.displayName} ·{' '}
                          <time dateTime={item.submittedAt ?? item.createdAt}>
                            {f.relative(item.submittedAt ?? item.createdAt)}
                          </time>
                        </small>
                      </span>
                      <span
                        className={'chip proposal-queue-votes' + (item.ready ? ' is-ready' : '')}
                      >
                        {item.ready
                          ? t('books.pr.readyShort')
                          : tp(
                              'books.pr.approvals',
                              item.approvals.moderators + item.approvals.admins,
                            )}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={Check} title={t('books.mod.noProposals')} compact />
            )
          ) : reports.error ? (
            <ErrorState error={reports.error} onRetry={() => void reports.refetch()} />
          ) : !reports.data ? (
            <div className="skeleton skeleton-block" />
          ) : reports.data.items.length ? (
            <ul className="proposal-list">
              {reports.data.items.map((report) => (
                <li key={report.id} className="panel proposal">
                  <p className="notice">{report.reason}</p>
                  <p>
                    {report.review.author.displayName} · @{report.review.author.username}
                  </p>
                  <h2>{report.review.title}</h2>
                  <Spoiler spoiler={report.review.spoiler}>
                    <p className="review-text">{report.review.body}</p>
                  </Spoiler>
                  <Decision
                    actions={[
                      { value: 'DISMISS', label: t('review.dismiss') },
                      { value: 'HIDE', label: t('review.hide'), primary: true },
                    ]}
                    onDecide={(action, reason) =>
                      decide('/reports/' + report.id + '/decision', { action, reason })
                    }
                  />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={Check} title={t('review.noReports')} compact />
          )}
        </>
      )}
    </div>
  );
}
