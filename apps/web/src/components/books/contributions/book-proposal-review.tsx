'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  CircleDot,
  Clapperboard,
  Eye,
  FilePen,
  GitCompare,
  GitMerge,
  History,
  Loader2,
  MessageSquare,
  Shield,
  Undo2,
  UserRound,
  ShieldCheck,
  X,
} from 'lucide-react';
import { mediaHref } from '../../../lib/links';
import { Button } from '@taleshelf/ui';
import {
  BOOK_PROPOSAL_RULE,
  canRequestBookProposalChanges,
  changeSetSize,
  type BookDetail,
  type BookProposalDetail,
  type BookProposalReview,
} from '@taleshelf/contracts';
import { api, ApiError } from '@taleshelf/ui/api';
import { applyChangeSet, asChangeSet, diff } from '../../../lib/book-changes';
import { useBookActions, useBookModeration } from '../../../lib/books';
import { useI18n, type MessageKey } from '../../../i18n';
import { useSession } from '../../shell/providers';
import { Avatar } from '../../shared/media/media';
import { EmptyState, ErrorState, LoginPrompt } from '../../shared/feedback/states';
import { useToast } from '../../shared/feedback/toast';
import { useConfirm } from '../../shared/feedback/confirm';
import { BookCover } from '../books';
import { BookPreview, DiffTable } from '../shared/book-preview';
import { ProposalEditor, ProposalFields, ProposalStatus } from './book-proposals';

type Tab = 'changes' | 'preview' | 'history';
const verdictIcon = { APPROVE: Check, REQUEST_CHANGES: FilePen, REJECT: X } as const;

function Progress({ detail }: { detail: BookProposalDetail }) {
  const { t } = useI18n();
  const { approvals, ready, status } = detail.item;
  const steps = [
    {
      label: t('books.pr.ruleModerators', { count: BOOK_PROPOSAL_RULE.moderators }),
      value: approvals.moderators + approvals.admins,
      need: BOOK_PROPOSAL_RULE.moderators,
    },
    {
      label: t('books.pr.ruleAdmin'),
      value: approvals.admins,
      need: BOOK_PROPOSAL_RULE.admins,
    },
  ];
  return (
    <section className="panel review-side-card">
      <h2>
        <ShieldCheck size={16} aria-hidden="true" /> {t('books.pr.approvalsTitle')}
      </h2>
      {steps.map((step, index) => (
        <div key={index} className="review-progress">
          <div className="review-progress-head">
            <span>{step.label}</span>
            <span className="muted">
              {Math.min(step.value, step.need)}/{step.need}
            </span>
          </div>
          <div
            className="review-progress-bar"
            role="progressbar"
            aria-label={step.label}
            aria-valuemin={0}
            aria-valuemax={step.need}
            aria-valuenow={Math.min(step.value, step.need)}
          >
            <span style={{ width: (Math.min(step.value, step.need) / step.need) * 100 + '%' }} />
          </div>
          {index === 0 && <p className="review-or">{t('books.pr.or')}</p>}
        </div>
      ))}
      <p className={'review-ready' + (ready ? ' is-ready' : '')}>
        {status === 'APPROVED'
          ? t('books.pr.published')
          : ready
            ? t('books.pr.ready')
            : t('books.pr.notReady')}
      </p>
    </section>
  );
}
function AuthorCard({ detail }: { detail: BookProposalDetail }) {
  const { t, f } = useI18n();
  const { author } = detail;
  const stats: [MessageKey, number][] = [
    ['books.pr.statContributions', author.contributions.total],
    ['books.pr.statApproved', author.contributions.approved],
    ['books.pr.statRejected', author.contributions.rejected],
    ['books.pr.statBookReviews', author.bookReviews],
    ['books.pr.statFilmReviews', author.filmReviews],
    ['books.pr.statCommunity', author.communityPosts + author.communityComments],
    ['books.pr.statLibrary', author.libraryEntries],
  ];
  const rate = author.contributions.approved + author.contributions.rejected;
  return (
    <section className="panel review-side-card">
      <h2>{t('books.pr.author')}</h2>
      <Link href={'/u/' + author.user.username} className="review-author-head">
        <Avatar name={author.user.displayName} src={author.user.avatarUrl} size="md" />
        <span>
          <strong>{author.user.displayName}</strong>
          <small className="muted">@{author.user.username}</small>
        </span>
      </Link>
      <p className="muted small">
        {t('books.pr.memberSince', {
          date: f.date(author.memberSince) ?? '',
          relative: f.relative(author.memberSince),
        })}
      </p>
      <dl className="review-stats">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt>{t(label)}</dt>
            <dd>{f.number(value)}</dd>
          </div>
        ))}
      </dl>
      {rate > 0 && (
        <p className="muted small">
          {t('books.pr.approvalRate', {
            rate: f.percent(author.contributions.approved / rate),
          })}
        </p>
      )}
    </section>
  );
}
function ReviewEntry({ review }: { review: BookProposalReview }) {
  const { t, f } = useI18n();
  const Icon = verdictIcon[review.verdict];
  return (
    <li
      className={
        'review-event is-' + review.verdict.toLowerCase() + (review.current ? '' : ' is-outdated')
      }
    >
      <span className="review-event-icon" aria-hidden="true">
        <Icon size={14} />
      </span>
      <div className="review-event-body">
        <p>
          <strong>{review.reviewer.displayName}</strong>{' '}
          <span className="chip review-role">
            {t(review.role === 'ADMIN' ? 'books.pr.roleAdmin' : 'books.pr.roleModerator')}
          </span>{' '}
          {t(('books.pr.verdict.' + review.verdict) as MessageKey)}{' '}
          <time className="muted" dateTime={review.createdAt}>
            {f.relative(review.createdAt)}
          </time>
          {!review.current && (
            <span className="chip review-outdated">{t('books.pr.outdated')}</span>
          )}
        </p>
        {review.comment && <blockquote>{review.comment}</blockquote>}
      </div>
    </li>
  );
}
/** Comment box with the three verdicts; non-approvals need a reason for the author. */
function ReviewBox({
  detail,
  own,
  refresh,
}: {
  detail: BookProposalDetail;
  own: BookProposalReview | null;
  refresh: () => void;
}) {
  const { t, error } = useI18n();
  const decide = useBookModeration();
  const toast = useToast();
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const send = (verdict: BookProposalReview['verdict']) => {
    setBusy(true);
    void decide('/contributions/' + detail.item.id + '/reviews', {
      verdict,
      comment: comment.trim(),
      revision: detail.item.revision,
    })
      .then(() => {
        setComment('');
        toast(t(('books.pr.sent.' + verdict) as MessageKey));
      })
      .catch((failure: unknown) => {
        if (failure instanceof ApiError && failure.status === 409) refresh();
        toast(error(failure), 'error');
      })
      .finally(() => setBusy(false));
  };
  const short = comment.trim().length < 5;
  return (
    <section className="panel review-box" aria-labelledby="review-box-title">
      <h2 id="review-box-title">
        <MessageSquare size={16} aria-hidden="true" /> {t('books.pr.yourReview')}
      </h2>
      {own && <OwnVerdict verdict={own.verdict} />}
      <label className="sr-only" htmlFor="review-comment">
        {t('books.pr.comment')}
      </label>
      <textarea
        id="review-comment"
        rows={4}
        maxLength={2000}
        value={comment}
        placeholder={t('books.pr.commentPlaceholder')}
        onChange={(event) => setComment(event.target.value)}
      />
      <p className="field-hint">{t('books.pr.commentHint')}</p>
      <div className="review-verdicts">
        <Button size="sm" disabled={busy || short} onClick={() => send('APPROVE')}>
          {busy ? <Loader2 size={14} className="spin" /> : <Check size={14} />}{' '}
          {t('books.pr.approve')}
        </Button>
        {canRequestBookProposalChanges(detail.item.kind) && (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy || short}
            onClick={() => send('REQUEST_CHANGES')}
          >
            <FilePen size={14} /> {t('books.pr.requestChanges')}
          </Button>
        )}
        <Button size="sm" variant="danger" disabled={busy || short} onClick={() => send('REJECT')}>
          <X size={14} /> {t('books.pr.reject')}
        </Button>
      </div>
    </section>
  );
}

/** The reviewer's own current verdict: green check, amber pen or red cross. */
function OwnVerdict({ verdict }: { verdict: BookProposalReview['verdict'] }) {
  const { t } = useI18n();
  const Icon = verdict === 'APPROVE' ? Check : verdict === 'REJECT' ? X : FilePen;
  const tone =
    verdict === 'APPROVE' ? 'is-approve' : verdict === 'REJECT' ? 'is-reject' : 'is-changes';
  return (
    <div className={'own-verdict ' + tone} role="status">
      <span className="own-verdict-icon" aria-hidden="true">
        <Icon size={14} strokeWidth={3} />
      </span>
      <span>
        <strong>{t(('books.pr.own.' + verdict) as MessageKey)}</strong>
        <small>{t('books.pr.ownHint')}</small>
      </span>
    </div>
  );
}

/**
 * Review page of a proposal, styled like a pull request: what changes (diff), how the page would
 * look (preview), the conversation (history), who proposes it, and the approval rule. Authors see
 * the same page read-only; moderators and admins review here and publish once it is ready.
 */
export function BookProposalPage({ id }: { id: string }) {
  const { t, tp, f, error } = useI18n();
  const { session, loading } = useSession();
  const path = usePathname();
  const actions = useBookActions();
  const decide = useBookModeration();
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState<Tab>('changes');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [publishReason, setPublishReason] = useState('');
  const query = useQuery({
    queryKey: ['book-contribution', 'review', id, session.user?.id],
    enabled: !!session.user,
    queryFn: () => api<BookProposalDetail>('/books/contributions/' + id + '/review'),
  });
  const detail = query.data;
  const bookId = detail?.item.bookId ?? null;
  const bookQuery = useQuery({
    queryKey: ['book', bookId, 1],
    enabled: !!bookId,
    queryFn: () => api<BookDetail>('/books/' + bookId),
  });
  const book = bookQuery.data;
  const set = detail ? asChangeSet(detail.item.payload) : null;
  const open = detail && ['PENDING', 'CHANGES_REQUESTED', 'DRAFT'].includes(detail.item.status);
  const rows = useMemo(() => (book && set && open ? diff(book, set) : []), [book, set, open]);
  const preview = useMemo(
    () => (book && set && open ? applyChangeSet(book, set) : null),
    [book, set, open],
  );
  if (loading) return <div className="container page" />;
  if (!session.user)
    return (
      <div className="container page">
        <LoginPrompt title={t('books.pr.title')} text={t('books.pr.loginText')} returnTo={path} />
      </div>
    );
  if (query.error)
    return (
      <div className="container page">
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  if (!detail)
    return (
      <div className="container page">
        <div className="skeleton skeleton-block" role="status" aria-label={t('common.loading')} />
      </div>
    );
  const { item } = detail;
  const reviewer = session.roles.some((role) => role === 'admin' || role === 'moderator');
  const mine = item.reviews.find(
    (review) => review.current && review.reviewer.username === session.user?.username,
  );
  const isAuthor = detail.author.user.username === session.user.username;
  const publish = () => {
    setBusy(true);
    void decide('/contributions/' + item.id + '/publish', {
      reason: publishReason.trim(),
      revision: item.revision,
    })
      .then(() => {
        setPublishReason('');
        toast(t('books.pr.publishedToast'));
        void query.refetch();
      })
      .catch((failure: unknown) => {
        if (failure instanceof ApiError && failure.status === 409) void query.refetch();
        toast(error(failure), 'error');
      })
      .finally(() => setBusy(false));
  };
  const withdraw = async () => {
    if (
      !(await confirm({
        message: t('books.pr.withdrawConfirm'),
        action: t('books.contrib.withdraw'),
      }))
    )
      return;
    setBusy(true);
    void actions
      .withdraw(item.id)
      .then(() => {
        toast(t('books.contrib.withdrawn'));
        void query.refetch();
      })
      .catch((failure: unknown) => toast(error(failure), 'error'))
      .finally(() => setBusy(false));
  };
  const tabs: { id: Tab; icon: typeof Eye; label: MessageKey; count?: number }[] = [
    {
      id: 'changes',
      icon: GitCompare,
      label: 'books.pr.changes',
      count: set && open ? rows.length : undefined,
    },
    ...(set && open
      ? [{ id: 'preview' as Tab, icon: Eye, label: 'books.edit.preview' as MessageKey }]
      : []),
    { id: 'history', icon: History, label: 'books.pr.history', count: item.reviews.length },
  ];
  const sorted = [...item.reviews].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const activeTab = tab === 'preview' && (!set || !open) ? 'changes' : tab;
  return (
    <div className="container page proposal-review">
      <header className="proposal-review-head">
        <Link
          href={reviewer && !isAuthor ? '/moderation/books' : '/books/contributions'}
          className="book-edit-back"
        >
          <ArrowLeft size={15} aria-hidden="true" />{' '}
          {t(reviewer && !isAuthor ? 'books.mod.title' : 'books.contrib.title')}
        </Link>
        <div className="proposal-review-title">
          {book && (
            <span className="book-edit-cover">
              <BookCover src={book.coverUrl} title={book.title} size="S" />
            </span>
          )}
          <div>
            <h1>
              {item.bookTitle ?? t(('books.contrib.kind.' + item.kind) as MessageKey)}
              <span className="muted proposal-review-id"> #{item.id.slice(0, 8)}</span>
            </h1>
            <p className="proposal-review-meta">
              <ProposalStatus status={item.status} />
              <span>
                {tp('books.pr.opened', changeSetSize(item.payload), {
                  name: detail.author.user.displayName,
                  date: f.relative(item.submittedAt ?? item.createdAt),
                })}
              </span>
              {item.reviews.some((review) => !review.current) && (
                <span className="muted">{t('books.pr.revision')}</span>
              )}
            </p>
          </div>
        </div>
      </header>
      <div className="proposal-review-layout">
        <div className="proposal-review-main">
          <section className="panel review-description">
            <header>
              <Avatar
                name={detail.author.user.displayName}
                src={detail.author.user.avatarUrl}
                size="sm"
              />
              <strong>{detail.author.user.displayName}</strong>
              <span className="muted small">{t('books.pr.reasonLabel')}</span>
            </header>
            <p>{item.payload.reason || t('books.pr.noReason')}</p>
          </section>
          {item.status === 'CHANGES_REQUESTED' && item.decisionReason && (
            <div className="notice edit-notice is-warning">
              <FilePen size={16} aria-hidden="true" />
              <div>
                <strong>{t('books.edit.changesRequested')}</strong>
                <p>{item.decisionReason}</p>
              </div>
            </div>
          )}
          <div className="segmented review-tabs" role="group">
            {tabs.map((entry) => {
              const Icon = entry.icon;
              return (
                <button
                  key={entry.id}
                  type="button"
                  aria-pressed={activeTab === entry.id}
                  onClick={() => setTab(entry.id)}
                >
                  <Icon size={14} aria-hidden="true" /> {t(entry.label)}
                  {entry.count !== undefined && <span className="count">{entry.count}</span>}
                </button>
              );
            })}
          </div>
          {activeTab === 'changes' &&
            (set && open ? (
              bookQuery.error ? (
                <ErrorState error={bookQuery.error} onRetry={() => void bookQuery.refetch()} />
              ) : !book ? (
                <div className="skeleton skeleton-block" />
              ) : rows.length ? (
                <DiffTable rows={rows} />
              ) : (
                <EmptyState icon={GitCompare} title={t('books.pr.noDiff')} compact>
                  <p>{t('books.pr.noDiffText')}</p>
                </EmptyState>
              )
            ) : item.payload.kind === 'RESTORE' ? (
              <div className="panel restore-summary">
                <p>
                  <Undo2 size={15} aria-hidden="true" /> {t('books.pr.restoreText')}
                </p>
                {detail.target ? (
                  <>
                    <p className="muted small">
                      {t(('books.contrib.kind.' + detail.target.kind) as MessageKey)} ·{' '}
                      {detail.target.resolvedAt && f.dateTime(detail.target.resolvedAt)} ·{' '}
                      {detail.target.author.displayName}
                    </p>
                    <ProposalFields
                      item={detail.target}
                      payload={detail.target.appliedPayload ?? detail.target.payload}
                    />
                    <Link href={'/books/proposals/' + detail.target.id} className="text-link small">
                      {t('books.history.details')}
                    </Link>
                  </>
                ) : (
                  <p className="muted small">{t('books.pr.restoreMissing')}</p>
                )}
              </div>
            ) : (
              <div className="panel">
                {!open && <p className="muted small">{t('books.pr.archived')}</p>}
                <ProposalFields item={item} payload={item.appliedPayload ?? item.payload} />
              </div>
            ))}
          {activeTab === 'preview' && preview && (
            <section aria-label={t('books.edit.preview')}>
              <p className="notice small">
                <Eye size={14} aria-hidden="true" /> {t('books.pr.previewNote')}
              </p>
              <BookPreview book={preview.book} changed={preview.changed} />
            </section>
          )}
          {activeTab === 'history' && (
            <ol className="review-timeline">
              <li className="review-event is-opened">
                <span className="review-event-icon" aria-hidden="true">
                  <CircleDot size={14} />
                </span>
                <div className="review-event-body">
                  <p>
                    <strong>{detail.author.user.displayName}</strong> {t('books.pr.eventOpened')}{' '}
                    <time className="muted" dateTime={item.submittedAt ?? item.createdAt}>
                      {f.dateTime(item.submittedAt ?? item.createdAt)}
                    </time>
                  </p>
                </div>
              </li>
              {sorted.map((review, index) => (
                <ReviewEntry key={index} review={review} />
              ))}
              {item.resolvedAt && (
                <li className={'review-event is-' + item.status.toLowerCase()}>
                  <span className="review-event-icon" aria-hidden="true">
                    {item.status === 'APPROVED' ? <GitMerge size={14} /> : <X size={14} />}
                  </span>
                  <div className="review-event-body">
                    <p>
                      {t(('books.pr.event.' + item.status) as MessageKey)}{' '}
                      <time className="muted" dateTime={item.resolvedAt}>
                        {f.dateTime(item.resolvedAt)}
                      </time>
                    </p>
                    {item.decisionReason && <blockquote>{item.decisionReason}</blockquote>}
                  </div>
                </li>
              )}
            </ol>
          )}
        </div>
        <aside className="proposal-review-side">
          {item.status !== 'CHANGES_REQUESTED' && <Progress detail={detail} />}
          {detail.canPublish && item.status === 'PENDING' && (
            <section className="panel review-side-card review-publish">
              <h2>
                <GitMerge size={16} aria-hidden="true" /> {t('books.pr.publishTitle')}
              </h2>
              <p className="muted small">{t('books.pr.publishText')}</p>
              <label className="sr-only" htmlFor="publish-reason">
                {t('books.pr.publishReason')}
              </label>
              <textarea
                id="publish-reason"
                rows={2}
                maxLength={2000}
                value={publishReason}
                placeholder={t('books.pr.publishReason')}
                onChange={(event) => setPublishReason(event.target.value)}
              />
              <Button onClick={publish} disabled={busy || publishReason.trim().length < 5}>
                {busy ? <Loader2 size={15} className="spin" /> : <GitMerge size={15} />}{' '}
                {t('books.pr.publish')}
              </Button>
            </section>
          )}
          {detail.canReview && (
            <ReviewBox detail={detail} own={mine ?? null} refresh={() => void query.refetch()} />
          )}
          {reviewer && isAuthor && item.status === 'PENDING' && (
            <aside className="review-own-note">
              <span className="review-own-icon" aria-hidden="true">
                <Shield size={15} />
              </span>
              <div>
                <strong>{t('books.pr.ownTitle')}</strong>
                <p>{t(detail.canReview ? 'books.pr.ownProposalAdmin' : 'books.pr.ownProposal')}</p>
              </div>
            </aside>
          )}
          {isAuthor && ['PENDING', 'CHANGES_REQUESTED'].includes(item.status) && (
            <section className="panel review-side-card">
              <h2>{t('books.pr.authorActions')}</h2>
              <p className="muted small">
                {t(
                  item.status === 'CHANGES_REQUESTED'
                    ? 'books.pr.authorChanges'
                    : 'books.pr.authorPending',
                )}
              </p>
              <div className="button-row">
                {item.bookId && item.kind === 'EDIT_BOOK' && (
                  <Button asChild variant="secondary" size="sm">
                    <Link href={'/books/' + item.bookId + '/edit'}>
                      <FilePen size={14} /> {t('books.pr.editAgain')}
                    </Link>
                  </Button>
                )}
                {item.status === 'CHANGES_REQUESTED' &&
                  item.kind !== 'EDIT_BOOK' &&
                  canRequestBookProposalChanges(item.kind) && (
                    <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
                      <FilePen size={14} /> {t('books.pr.editAgain')}
                    </Button>
                  )}
                <Button variant="danger" size="sm" onClick={withdraw} disabled={busy}>
                  <X size={14} /> {t('books.contrib.withdraw')}
                </Button>
              </div>
            </section>
          )}
          {item.bookId && (
            <Link href={'/books/' + item.bookId} className="text-link small review-book-link">
              <BookOpen size={14} aria-hidden="true" /> {t('books.pr.openBook')}
            </Link>
          )}
          {item.media && (
            <Link href={mediaHref(item.media)} className="text-link small review-book-link">
              <Clapperboard size={14} aria-hidden="true" /> {t('source.openTitle')}
            </Link>
          )}
          {item.authorId && (
            <Link
              href={'/books/authors/' + item.authorId}
              className="text-link small review-book-link"
            >
              <UserRound size={14} aria-hidden="true" /> {t('books.pr.openAuthor')}
            </Link>
          )}
          <AuthorCard detail={detail} />
        </aside>
      </div>
      {editing && (
        <ProposalEditor
          item={item}
          mode={{ type: 'draft', item }}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}
