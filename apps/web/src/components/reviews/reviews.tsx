'use client';
import { ReviewCriteriaList } from '../library/editor/rating-criteria';
import Link from 'next/link';
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useId, useState, type ReactNode, type CSSProperties } from 'react';
import { ArrowUp, BookOpen, Flag, Heart, MessageSquare, Pencil, Shield, Users } from 'lucide-react';
import { Button, Dialog, Select } from '@taleshelf/ui';
import {
  reviewInput,
  scoreFilterBounds,
  type ReviewItem,
  type ReviewInput,
  type TraktConnectionInfo,
  type TraktReviewRequest,
  type TraktReviewVersions,
  type ReviewPage,
  type ReviewCommentItem,
  type ReviewCommentPage,
  type MediaNetworkPage,
  type ReviewReportItem,
  type LibraryEntry,
  type ReviewSort,
  type ReviewCommentSort,
  type EpisodeMark,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { loginHref } from '../../lib/hooks';
import { scoreTone, statusTone } from '../../lib/format';
import { useScore } from '../../lib/score';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { Avatar } from '../shared/media/media';
import { VisibilityBadge } from '../shared/media/visibility-badge';
import { ProfileShell } from '../profile/profile';
import { EmptyState, ErrorState } from '../shared/feedback/states';
import { useToast } from '../shared/feedback/toast';
import { useConfirm } from '../shared/feedback/confirm';
import { VisibilityPicker } from '../shared/forms/fields';
import { ScoreInput } from '../library/editor/list-editor';
import { ReportDialog } from '../support/report-dialog';
import {
  CommentSpoilerField,
  EpisodeMarkPicker,
  SpoilerGateNotice,
  SpoilerMarkChip,
  useRevealed,
  useRevealedIds,
} from './spoiler-gate';
import { mediaHref } from '../../lib/links';

function useReviewActions() {
  const { session } = useSession();
  const client = useQueryClient();
  return async <T,>(path: string, method: string, body?: unknown): Promise<T> => {
    const result = await api<T>(
      path,
      { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
      session.csrfToken,
    );
    const commentChange = /^\/reviews\/([^/]+)\/comments(?:\/|$)/.exec(path);
    if (commentChange) {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['reviews', 'comments', commentChange[1]] }),
        client.invalidateQueries({ queryKey: ['review-reports'] }),
      ]);
      return result;
    }
    const keys = ['reviews', 'user-milestones', 'review-reports'];
    if (path.startsWith('/reviews/mine/'))
      keys.push(
        'entry',
        'library',
        'library-index',
        'library-stats',
        'user-library',
        'user-stats',
        'community',
      );
    await Promise.all(keys.map((key) => client.invalidateQueries({ queryKey: [key] })));
    return result;
  };
}
function Spoiler({ spoiler, children }: { spoiler: boolean; children: ReactNode }) {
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
function ConfirmDelete({
  label,
  question,
  onConfirm,
}: {
  label: string;
  question: string;
  onConfirm: () => Promise<void>;
}) {
  const { t, error } = useI18n();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button type="button" className="text-button is-danger" onClick={() => setOpen(true)}>
        {label}
      </button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={label}
        dismissible={!busy}
        closeLabel={t('common.close')}
      >
        <p>{question}</p>
        <div className="button-row end">
          <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void onConfirm()
                .then(() => setOpen(false))
                .catch((failure: unknown) => toast(error(failure), 'error'))
                .finally(() => setBusy(false));
            }}
          >
            {label}
          </Button>
        </div>
      </Dialog>
    </>
  );
}
export function ReviewEditor({
  mediaId,
  value,
  onClose,
}: {
  mediaId: string;
  value: ReviewItem | null;
  onClose: () => void;
}) {
  const { t, error, f } = useI18n();
  const send = useReviewActions();
  const toast = useToast();
  const confirm = useConfirm();
  const [title, setTitle] = useState(value?.title ?? '');
  const [body, setBody] = useState(value?.body ?? '');
  const [spoiler, setSpoiler] = useState(value?.spoiler ?? false);
  const [spoilerUntil, setSpoilerUntil] = useState<EpisodeMark | null>(value?.spoilerUntil ?? null);
  const [visibility, setVisibility] = useState<ReviewInput['visibility']>(
    value?.visibility ?? 'PUBLIC',
  );
  const [showCriteria, setShowCriteria] = useState(value?.showCriteria ?? false);
  const { session } = useSession();
  const [base, setBase] = useState(value ? { id: value.id, updatedAt: value.updatedAt } : null);
  const [traktOpen, setTraktOpen] = useState(false);
  const [traktSelected, setTraktSelected] = useState<string | null>(null);
  const [sendToTrakt, setSendToTrakt] = useState(false);
  const traktConnection = useQuery({
    queryKey: ['trakt-connection', session.user?.id],
    queryFn: () => api<TraktConnectionInfo>('/me/trakt'),
    enabled: !!session.user,
  });
  const traktPath = '/me/trakt/reviews/' + mediaId;
  const trakt = useQuery({
    queryKey: ['trakt-review-versions', session.user?.id, mediaId],
    queryFn: () => api<TraktReviewVersions>(traktPath),
    enabled: traktOpen && traktConnection.data?.connected === true,
    refetchOnWindowFocus: false,
  });
  const otherReview = trakt.data?.items.find((item) => item.id === traktSelected);
  const canSend =
    !!trakt.data &&
    !trakt.isFetching &&
    !trakt.error &&
    (!!otherReview || !trakt.data.items.length) &&
    visibility === 'PUBLIC';
  const scoreId = useId();
  const entry = useQuery({
    queryKey: ['entry', mediaId, session.user?.id],
    queryFn: () => api<LibraryEntry | null>('/library/' + mediaId),
  });
  const [ratingDraft, setRatingDraft] = useState<{ value: number | null } | null>(null);
  const rating = ratingDraft
    ? ratingDraft.value
    : entry.isSuccess
      ? (entry.data?.rating ?? null)
      : (value?.rating ?? null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const save = async (published: boolean) => {
    const exportReview = published && sendToTrakt;
    if (exportReview && (!canSend || body.trim().split(/\s+/u).length < 200)) {
      setFailure(t('review.trakt.rule'));
      return;
    }
    const parsed = reviewInput.safeParse({
      title,
      body,
      spoiler: spoiler || !!spoilerUntil,
      spoilerUntil,
      visibility,
      published,
      showCriteria,
      previous: base,
      ...(ratingDraft ? { rating: ratingDraft.value } : {}),
    });
    if (!parsed.success) {
      setFailure(t('review.hint'));
      return;
    }
    setBusy(true);
    setFailure(null);
    let saved: ReviewItem | undefined;
    try {
      saved = await send<ReviewItem>('/reviews/mine/' + mediaId, 'PUT', parsed.data);
      setBase({ id: saved.id, updatedAt: saved.updatedAt });
      setRatingDraft(null);
      if (exportReview && trakt.data) {
        const request: TraktReviewRequest = {
          action: 'EXPORT',
          snapshot: trakt.data.snapshot,
          remoteId: otherReview?.id ?? null,
          localId: saved.id,
          localAt: saved.updatedAt,
          english: true,
        };
        await send(traktPath, 'POST', request);
        await trakt.refetch();
        toast(t('review.trakt.sent'));
      }
      toast(t('review.saved'));
      onClose();
    } catch (e) {
      setFailure(saved ? t('review.trakt.partial', { problem: error(e) }) : error(e));
      if (saved) {
        setSendToTrakt(false);
        await trakt.refetch();
      }
    } finally {
      setBusy(false);
    }
  };
  const removeTrakt = async () => {
    if (
      !otherReview ||
      !trakt.data ||
      !(await confirm({
        message: t('review.trakt.removeQuestion'),
        action: t('review.trakt.remove'),
      }))
    )
      return;
    const request: TraktReviewRequest = {
      action: 'DELETE',
      snapshot: trakt.data.snapshot,
      remoteId: otherReview.id,
    };
    setBusy(true);
    setFailure(null);
    setSendToTrakt(false);
    try {
      await send(traktPath, 'POST', request);
      toast(t('review.trakt.removed'));
    } catch (e) {
      setFailure(error(e));
    } finally {
      setTraktSelected(null);
      await trakt.refetch();
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t(value ? 'review.edit' : 'review.write')}
      description={t('review.hint')}
      size="lg"
      dismissible={!busy}
      closeLabel={t('common.close')}
    >
      <form
        className="review-form"
        onSubmit={(event) => {
          event.preventDefault();
          void save(true);
        }}
      >
        <label>
          {t('review.heading')}
          <input
            required
            maxLength={120}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <label>
          {t('review.body')}
          <textarea
            aria-label={t('review.body')}
            required
            maxLength={12000}
            rows={12}
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
        </label>
        <span className="caption review-length">
          {f.number(body.trim().length)} / {f.number(12000)}
        </span>
        <label className="review-check">
          <input
            type="checkbox"
            checked={spoiler}
            onChange={(event) => setSpoiler(event.target.checked)}
          />
          {t('review.spoiler')}
        </label>
        {(value?.media.type ?? 'TV') === 'TV' && (
          <EpisodeMarkPicker
            mediaId={mediaId}
            value={spoilerUntil}
            onChange={setSpoilerUntil}
            disabled={busy}
          />
        )}
        <div className="review-score-editor">
          <label htmlFor={scoreId}>{t('review.rating')}</label>
          {entry.error ? (
            <ErrorState error={entry.error} onRetry={() => void entry.refetch()} />
          ) : entry.isPending ? (
            <div className="skeleton skeleton-line" />
          ) : (
            <ScoreInput
              id={scoreId}
              value={rating}
              onChange={(value) => setRatingDraft({ value })}
            />
          )}
          {rating !== null && (
            <button
              type="button"
              className="text-button"
              onClick={() => setRatingDraft({ value: null })}
            >
              {t('review.clearRating')}
            </button>
          )}
          <p className="caption">{t('review.ratingNote')}</p>
        </div>
        <label className="review-check has-hint">
          <input
            type="checkbox"
            checked={showCriteria}
            disabled={!showCriteria && !Object.keys(entry.data?.criteria ?? {}).length}
            onChange={(event) => setShowCriteria(event.target.checked)}
          />
          <span className="check-text">
            {t('review.showCriteria')}
            <small className="caption">
              {Object.keys(entry.data?.criteria ?? {}).length
                ? t('review.showCriteriaHint')
                : t('review.showCriteriaEmpty')}
            </small>
          </span>
        </label>
        <div>
          <span className="review-field-label">{t('review.visibility')}</span>
          <VisibilityPicker
            value={visibility}
            onChange={(audience) => {
              setVisibility(audience);
              if (audience !== 'PUBLIC') setSendToTrakt(false);
            }}
            label={t('review.visibility')}
            disabled={busy}
          />
        </div>
        <p className="caption">{t('review.privacy')}</p>
        {traktConnection.data?.connected && (
          <div className="field">
            {!traktOpen ? (
              <Button
                variant="secondary"
                type="button"
                size="sm"
                onClick={() => setTraktOpen(true)}
              >
                {t('review.trakt.compare')}
              </Button>
            ) : (
              <>
                <span className="field-label">Trakt</span>
                {trakt.isPending ? (
                  <p role="status">{t('common.loading')}</p>
                ) : trakt.error ? (
                  <ErrorState error={trakt.error} onRetry={() => void trakt.refetch()} />
                ) : (
                  <>
                    {trakt.data?.items.length ? (
                      <Select
                        label={t('review.trakt.compare')}
                        value={otherReview?.id ?? 'LEAVE'}
                        disabled={busy || trakt.isFetching}
                        onValueChange={(id) => {
                          setTraktSelected(id === 'LEAVE' ? null : id);
                          setSendToTrakt(false);
                        }}
                      >
                        <option value="LEAVE">{t('review.trakt.leave')}</option>
                        {trakt.data.items.map((item) => (
                          <option key={item.id} value={item.id}>
                            {f.dateTime(item.createdAt)} ·{' '}
                            {item.spoiler ? t('review.spoiler') : item.body.slice(0, 60)}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <p className="field-hint">{t('review.trakt.empty')}</p>
                    )}
                    {otherReview && (
                      <>
                        <Spoiler key={otherReview.id} spoiler={otherReview.spoiler}>
                          <p className="review-body">{otherReview.body}</p>
                        </Spoiler>
                        <div className="button-row">
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={busy || otherReview.body.length > 12000}
                            onClick={() => {
                              setBody(otherReview.body);
                              setSpoiler(otherReview.spoiler);
                              setSpoilerUntil(null);
                              setSendToTrakt(false);
                            }}
                          >
                            {t('tmdb.conflict.use', { source: 'Trakt' })}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="danger"
                            disabled={busy || trakt.isFetching}
                            onClick={() => void removeTrakt()}
                          >
                            {t('review.trakt.remove')}
                          </Button>
                        </div>
                      </>
                    )}
                    <label className="review-check">
                      <input
                        type="checkbox"
                        checked={sendToTrakt && canSend}
                        disabled={busy || !canSend}
                        onChange={(event) => setSendToTrakt(event.target.checked)}
                      />
                      {t(otherReview ? 'review.trakt.replace' : 'review.trakt.export')}
                    </label>
                    <p className="field-hint">{t('review.trakt.rule')}</p>
                  </>
                )}
              </>
            )}
          </div>
        )}
        {value?.hidden && <p className="notice">{t('review.hidden')}</p>}
        {failure && (
          <p role="alert" className="form-error">
            {failure}
          </p>
        )}
        <div className="button-row end">
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={busy || !title.trim() || !body.trim()}
            onClick={() => void save(false)}
          >
            {t('review.saveDraft')}
          </Button>
          <Button type="submit" disabled={busy || !title.trim() || body.trim().length < 80}>
            {busy ? t('common.saving') : t('review.publish')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
function ReportButton({ reviewId, commentId }: { reviewId: string; commentId?: string }) {
  const { t } = useI18n();
  const send = useReviewActions();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="text-button" onClick={() => setOpen(true)}>
        <Flag size={14} aria-hidden="true" /> {t('review.report')}
      </button>
      <ReportDialog
        open={open}
        onOpenChange={setOpen}
        target="content"
        maxLength={1000}
        send={(reason) =>
          send('/reviews/' + reviewId + '/reports', 'POST', {
            reason,
            ...(commentId ? { commentId } : {}),
          })
        }
      />
    </>
  );
}
export function ReviewCard({
  review,
  full = false,
  onDelete,
  commentSort = 'likes',
}: {
  review: ReviewItem;
  full?: boolean;
  onDelete?: () => void;
  commentSort?: ReviewCommentSort;
}) {
  const { t, f, error } = useI18n();
  const { session } = useSession();
  const score = useScore();
  const send = useReviewActions();
  const toast = useToast();
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const detail = useQuery({
    queryKey: ['reviews', 'detail', review.id, session.user?.id],
    enabled: !full && (edit || (expanded && review.bodyTruncated)),
    staleTime: 60000,
    queryFn: () => api<ReviewItem>('/reviews/' + review.id),
  });
  // Withheld for spoilers: the text only arrives after an explicit reveal.
  const [revealed, reveal] = useRevealed('review:' + review.id);
  const unlocked = useQuery({
    queryKey: ['reviews', 'detail', review.id, 'reveal', session.user?.id],
    enabled: !!review.withheld && revealed,
    staleTime: 60000,
    queryFn: () => api<ReviewItem>('/reviews/' + review.id + '?reveal=1'),
  });
  const gated = !!review.withheld && !unlocked.data;
  const shown = review.withheld && unlocked.data ? unlocked.data : review;
  return (
    <article className="panel review-card" id={'review-' + review.id}>
      <header className="review-card-head">
        <Link href={'/u/' + review.author.username} className="review-author">
          <Avatar name={review.author.displayName} src={review.author.avatarUrl} />
          <span>
            <strong>{review.author.displayName}</strong>
            <span>@{review.author.username}</span>
          </span>
        </Link>
        <time dateTime={review.publishedAt ?? review.createdAt}>
          {f.dateTime(review.publishedAt ?? review.createdAt)}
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
        <Link href={mediaHref(review.media)}>{review.media.title}</Link>
        {review.spoilerUntil && <SpoilerMarkChip mark={review.spoilerUntil} />}
        {!review.published && <span className="chip">{t('review.draft')}</span>}
        {review.hidden && <span className="chip">{t('review.hidden')}</span>}
        {review.isAuthor && <VisibilityBadge value={review.visibility} />}
      </div>
      {gated ? (
        <>
          <SpoilerGateNotice
            gates={[review.withheld!]}
            busy={revealed && unlocked.isFetching}
            onReveal={reveal}
          />
          {unlocked.error && (
            <ErrorState error={unlocked.error} onRetry={() => void unlocked.refetch()} />
          )}
        </>
      ) : (
        <Spoiler spoiler={shown.spoiler && !shown.spoilerUntil}>
          <h3>{full ? shown.title : <Link href={'/reviews/' + review.id}>{shown.title}</Link>}</h3>
          {!full && expanded && shown.bodyTruncated && detail.error ? (
            <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />
          ) : !full && expanded && shown.bodyTruncated && !detail.data ? (
            <div
              className="skeleton skeleton-block"
              role="status"
              aria-label={t('review.loadingText')}
            />
          ) : (
            <p
              id={'review-body-' + review.id}
              className={'review-text' + (!full && !expanded ? ' is-preview' : '')}
            >
              {!full && expanded ? (detail.data?.body ?? shown.body) : shown.body}
            </p>
          )}
          <ReviewCriteriaList items={shown.criteria} />
          {!full && (
            <button
              type="button"
              className="text-button review-read-more"
              aria-expanded={expanded}
              aria-controls={'review-body-' + review.id}
              onClick={() => {
                if (!expanded) setCommentsOpen(true);
                setExpanded(!expanded);
              }}
            >
              {t(expanded ? 'review.readLess' : 'review.readMore')}
            </button>
          )}
        </Spoiler>
      )}
      <footer className="review-card-foot">
        <button
          type="button"
          className={
            'review-like' +
            (review.liked ? ' is-liked' : '') +
            (review.likes > 0 ? ' has-likes' : '')
          }
          aria-pressed={review.liked}
          disabled={busy || !session.user || review.isAuthor || !review.published || review.hidden}
          onClick={() => {
            setBusy(true);
            void send('/reviews/' + review.id + '/like', review.liked ? 'DELETE' : 'PUT')
              .catch((failure: unknown) => toast(error(failure), 'error'))
              .finally(() => setBusy(false));
          }}
        >
          <Heart size={16} fill={review.liked ? 'currentColor' : 'none'} />
          {t('review.like')} <span>{review.likes}</span>
        </button>
        {!full && (
          <>
            <button
              type="button"
              className="text-button"
              aria-expanded={commentsOpen}
              aria-controls={'review-inline-comments-' + review.id}
              disabled={gated}
              onClick={() => setCommentsOpen(!commentsOpen)}
            >
              <MessageSquare size={15} />
              {t(commentsOpen ? 'review.hideComments' : 'review.showComments')}
            </button>
            <Link href={'/reviews/' + review.id} className="section-link" prefetch={false}>
              <MessageSquare size={15} />
              {t('review.open')}
            </Link>
          </>
        )}
        {review.isAuthor ? (
          <>
            <button type="button" className="text-button" onClick={() => setEdit(true)}>
              {t('common.edit')}
            </button>
            <ConfirmDelete
              label={t('review.delete')}
              question={t('review.deleteConfirm')}
              onConfirm={async () => {
                await send('/reviews/' + review.id, 'DELETE');
                toast(t('review.deleted'));
                onDelete?.();
              }}
            />
          </>
        ) : (
          session.user && <ReportButton reviewId={review.id} />
        )}
      </footer>
      {review.updatedAt !== review.createdAt && (
        <p className="caption">
          {t('review.changed')} ·{' '}
          <time dateTime={review.updatedAt}>{f.dateTime(review.updatedAt)}</time>
        </p>
      )}
      {!full && commentsOpen && !gated && (
        <div id={'review-inline-comments-' + review.id}>
          <Comments key={commentSort} review={review} inline initialSort={commentSort} />
        </div>
      )}
      {edit && (full || detail.data) && (
        <ReviewEditor
          mediaId={review.media.id}
          value={full ? review : detail.data!}
          onClose={() => setEdit(false)}
        />
      )}
      {edit && !full && detail.error && (
        <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />
      )}
    </article>
  );
}
export function ReviewsList({ mediaId, username }: { mediaId?: string; username?: string }) {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const [scope, setScope] = useState<'all' | 'friends' | 'following'>('all');
  const [sort, setSort] = useState<ReviewSort>('likes');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const score = useScore();
  const from = min ? score.value(Number(min)) : null;
  const to = max ? score.value(Number(max)) : null;
  const bounds = scoreFilterBounds(from, to, score.format);
  const invalid = from !== null && to !== null && from > to;
  const options = [
    { value: '', label: t('review.anyScore') },
    ...score.steps.map((step) => ({
      value: String(score.toStored(step)),
      label: score.show(score.toStored(step)) + ' ' + score.suffix,
    })),
  ];
  const query = useInfiniteQuery({
    queryKey: ['reviews', 'list', mediaId, username, scope, sort, bounds, session.user?.id ?? null],
    enabled: !loading && !invalid,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ scope, sort });
      if ((min || max) && bounds) {
        params.set('minScore', String(bounds.minScore));
        params.set('maxScore', String(bounds.maxScore));
      }
      if (mediaId) params.set('mediaId', mediaId);
      if (username) params.set('username', username);
      if (pageParam) params.set('cursor', pageParam);
      return api<ReviewPage>('/reviews?' + params);
    },
    getNextPageParam: (page) => page.nextCursor,
  });
  const items = query.data
    ? [
        ...new Map(
          query.data.pages.flatMap((page) => page.items).map((item) => [item.id, item]),
        ).values(),
      ]
    : undefined;
  return (
    <div className="review-list">
      <div className="review-filters">
        <div>
          <span className="review-field-label">{t('review.sortLabel')}</span>
          <Select
            label={t('review.sortLabel')}
            value={sort}
            onValueChange={(value) => setSort(value as ReviewSort)}
            options={(['likes', 'newest', 'oldest', 'score_high', 'score_low'] as const).map(
              (value) => ({ value, label: t(('review.sort.' + value) as MessageKey) }),
            )}
          />
        </div>
        <div>
          <span className="review-field-label">{t('review.minScore')}</span>
          <Select
            label={t('review.minScore')}
            value={from === null ? '' : String(score.toStored(from))}
            onValueChange={setMin}
            options={options}
          />
        </div>
        <div>
          <span className="review-field-label">{t('review.maxScore')}</span>
          <Select
            label={t('review.maxScore')}
            value={to === null ? '' : String(score.toStored(to))}
            onValueChange={setMax}
            options={options}
          />
        </div>
      </div>
      {mediaId && session.user && (
        <div className="segmented review-scopes" role="group" aria-label={t('review.title')}>
          {(['all', 'friends', 'following'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={scope === value}
              onClick={() => setScope(value)}
            >
              {t(('review.' + value) as 'review.all' | 'review.friends' | 'review.following')}
            </button>
          ))}
        </div>
      )}
      {invalid ? (
        <p className="form-error" role="alert">
          {t('review.invalidRange')}
        </p>
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !items ? (
        <div className="skeleton skeleton-block" />
      ) : items.length ? (
        items.map((item) => (
          <ReviewCard
            key={item.id}
            review={item}
            commentSort={sort === 'newest' || sort === 'oldest' ? sort : 'likes'}
          />
        ))
      ) : (
        <EmptyState icon={BookOpen} title={t('review.empty')} compact>
          <p>{t('review.emptyText')}</p>
        </EmptyState>
      )}
      {query.hasNextPage && (
        <Button
          variant="secondary"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {t('common.loadMore')}
        </Button>
      )}
    </div>
  );
}
export function MediaReviews({ mediaId }: { mediaId: string }) {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const [editing, setEditing] = useState(false);
  const mine = useQuery({
    queryKey: ['reviews', 'mine', mediaId, session.user?.id],
    enabled: !!session.user && !loading,
    queryFn: () => api<ReviewItem | null>('/reviews/mine/' + mediaId),
  });
  return (
    <section className="detail-section" aria-labelledby="reviews-title">
      <div className="section-head">
        <h2 id="reviews-title">{t('review.title')}</h2>
        {session.user ? (
          <Button
            variant="secondary"
            size="sm"
            disabled={mine.isPending || !!mine.error}
            onClick={() => setEditing(true)}
          >
            <Pencil size={14} />
            {t(mine.data ? 'review.edit' : 'review.write')}
          </Button>
        ) : (
          <Button asChild variant="secondary" size="sm">
            <a href={loginHref('/media/' + mediaId + '?tab=reviews')}>{t('review.write')}</a>
          </Button>
        )}
      </div>
      {mine.error && <ErrorState error={mine.error} onRetry={() => void mine.refetch()} />}
      <ReviewsList mediaId={mediaId} />
      {editing && (
        <ReviewEditor
          mediaId={mediaId}
          value={mine.data ?? null}
          onClose={() => setEditing(false)}
        />
      )}
    </section>
  );
}
function NetworkGroup({
  mediaId,
  type,
  scope,
}: {
  mediaId: string;
  type: 'MOVIE' | 'TV';
  scope: 'friends' | 'following';
}) {
  const { t, status } = useI18n();
  const { session } = useSession();
  const score = useScore();
  const query = useInfiniteQuery({
    queryKey: ['reviews', 'network', mediaId, scope, session.user?.id],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api<MediaNetworkPage>(
        '/reviews/network/' +
          mediaId +
          '?scope=' +
          scope +
          (pageParam ? '&cursor=' + pageParam : ''),
      ),
    getNextPageParam: (page) => page.nextCursor,
  });
  const items = query.data?.pages.flatMap((page) => page.items);
  return (
    <section
      className="network-group"
      aria-label={t(scope === 'friends' ? 'review.friends' : 'review.following')}
    >
      <h3>{t(scope === 'friends' ? 'review.friends' : 'review.following')}</h3>
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !items ? (
        <div className="skeleton skeleton-line" />
      ) : items.length ? (
        <ul className="network-entries">
          {items.map((item) => (
            <li key={item.user.username}>
              <Link className="network-person" href={'/u/' + item.user.username}>
                <Avatar name={item.user.displayName} src={item.user.avatarUrl} />
                <strong>{item.user.displayName}</strong>
              </Link>
              <span className={'network-status tone-' + statusTone[item.status]}>
                {status(item.status, type)}
              </span>
              <span className="network-review">
                {item.reviewId && (
                  <Link
                    href={'/reviews/' + item.reviewId}
                    aria-label={t('review.open')}
                    title={t('review.open')}
                  >
                    <MessageSquare size={16} />
                  </Link>
                )}
              </span>
              <span className={'network-score score-' + scoreTone(item.rating)}>
                {item.rating === null ? '–' : score.show(item.rating) + ' ' + score.suffix}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="caption">{t('review.networkEmpty')}</p>
      )}
      {query.hasNextPage && (
        <Button
          variant="ghost"
          size="sm"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {t('common.loadMore')}
        </Button>
      )}
    </section>
  );
}
export function MediaNetwork({ mediaId, type }: { mediaId: string; type: 'MOVIE' | 'TV' }) {
  const { t } = useI18n();
  const { session } = useSession();
  if (!session.user) return null;
  return (
    <section className="panel network-panel" aria-labelledby="network-title">
      <div className="panel-head">
        <h2 id="network-title">
          <Users size={17} />
          {t('review.network')}
        </h2>
      </div>
      <div className="network-groups">
        <NetworkGroup mediaId={mediaId} type={type} scope="friends" />
        <NetworkGroup mediaId={mediaId} type={type} scope="following" />
      </div>
      <p className="caption">{t('review.networkHint')}</p>
    </section>
  );
}
function CommentForm({
  review,
  value,
  onDone,
  parentId,
  replyTo,
}: {
  review: ReviewItem;
  value?: ReviewCommentItem;
  onDone?: () => void;
  parentId?: string;
  replyTo?: string;
}) {
  const { t, error } = useI18n();
  const toast = useToast();
  const send = useReviewActions();
  const reviewId = review.id;
  const [body, setBody] = useState(value?.body ?? '');
  const [spoiler, setSpoiler] = useState(value?.spoiler ?? false);
  const [spoilerUntil, setSpoilerUntil] = useState<EpisodeMark | null>(value?.spoilerUntil ?? null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="review-form"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        void send(
          '/reviews/' + reviewId + '/comments' + (value ? '/' + value.id : ''),
          value ? 'PUT' : 'POST',
          { body, spoiler, spoilerUntil, ...(!value && parentId ? { parentId } : {}) },
        )
          .then(() => {
            setBody('');
            setSpoiler(false);
            setSpoilerUntil(null);
            toast(t('review.commentPosted'));
            onDone?.();
          })
          .catch((failure: unknown) => toast(error(failure), 'error'))
          .finally(() => setBusy(false));
      }}
    >
      <label>
        {replyTo ? t('review.replyingTo', { name: replyTo }) : t('review.comment')}
        <textarea
          required
          maxLength={2000}
          rows={3}
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
      </label>
      <label className="review-check">
        <input
          type="checkbox"
          checked={spoiler}
          onChange={(event) => setSpoiler(event.target.checked)}
        />
        {t('review.spoiler')}
      </label>
      {review.media.type === 'TV' && (
        <CommentSpoilerField
          series={[{ id: review.media.id, title: review.media.title, after: review.spoilerUntil }]}
          value={spoilerUntil ? { mediaId: review.media.id, until: spoilerUntil } : null}
          onChange={(next) => setSpoilerUntil(next?.until ?? null)}
          disabled={busy}
        />
      )}
      <div className="button-row end">
        {(value || parentId) && (
          <Button type="button" variant="ghost" onClick={onDone}>
            {t('common.cancel')}
          </Button>
        )}
        <Button type="submit" disabled={busy || !body.trim()}>
          {t(value ? 'common.save' : 'review.send')}
        </Button>
      </div>
    </form>
  );
}
function CommentCard({
  review,
  value,
  depth,
  sort,
  autoExpand,
}: {
  review: ReviewItem;
  value: ReviewCommentItem;
  depth: number;
  sort: ReviewCommentSort;
  autoExpand: boolean;
}) {
  const { t, tp, f, error } = useI18n();
  const { session } = useSession();
  const send = useReviewActions();
  const toast = useToast();
  const [voting, setVoting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [replying, setReplying] = useState(false);
  const [expanded, setExpanded] = useState(autoExpand && depth < 1);
  const [, revealComment] = useRevealed('review-comment:' + review.id + ':' + value.id);
  return (
    <article className="review-comment" id={'comment-' + value.id} data-depth={depth}>
      {value.unavailable || !value.author ? (
        <p className="review-tombstone">{t('review.unavailable')}</p>
      ) : (
        <>
          <header className="review-card-head">
            <Link href={'/u/' + value.author.username} className="review-author">
              <Avatar name={value.author.displayName} src={value.author.avatarUrl} />
              <strong>{value.author.displayName}</strong>
            </Link>
            <time dateTime={value.createdAt}>{f.dateTime(value.createdAt)}</time>
            {value.spoilerUntil && <SpoilerMarkChip mark={value.spoilerUntil} />}
          </header>
          {editing ? (
            <CommentForm review={review} value={value} onDone={() => setEditing(false)} />
          ) : value.withheld ? (
            <div className="comment-withheld">
              <SpoilerGateNotice gates={[value.withheld]} compact onReveal={revealComment} />
            </div>
          ) : (
            <Spoiler spoiler={value.spoiler}>
              <p className="review-text">{value.body}</p>
            </Spoiler>
          )}
          <div className="review-card-foot">
            <button
              type="button"
              className={'comment-vote' + (value.voted ? ' is-voted' : '')}
              aria-label={t(value.voted ? 'review.removeUpvote' : 'review.upvote')}
              aria-pressed={value.voted}
              disabled={
                voting || !session.user || value.isAuthor || !review.published || review.hidden
              }
              onClick={() => {
                setVoting(true);
                void send(
                  '/reviews/' + review.id + '/comments/' + value.id + '/vote',
                  value.voted ? 'DELETE' : 'PUT',
                )
                  .catch((failure: unknown) => toast(error(failure), 'error'))
                  .finally(() => setVoting(false));
              }}
            >
              <ArrowUp size={16} />
              <span>{value.votes}</span>
            </button>
            {session.user && review.published && !review.hidden && (
              <button
                type="button"
                className="text-button"
                aria-expanded={replying}
                onClick={() => setReplying(!replying)}
              >
                {t('review.reply')}
              </button>
            )}
            {value.isAuthor ? (
              <>
                <button type="button" className="text-button" onClick={() => setEditing(true)}>
                  {t('common.edit')}
                </button>
                <ConfirmDelete
                  label={t('review.deleteComment')}
                  question={t('review.deleteCommentConfirm')}
                  onConfirm={async () => {
                    await send('/reviews/' + review.id + '/comments/' + value.id, 'DELETE');
                  }}
                />
              </>
            ) : (
              session.user && <ReportButton reviewId={review.id} commentId={value.id} />
            )}
          </div>
          {replying && (
            <div className="review-reply-editor">
              <CommentForm
                review={review}
                parentId={value.id}
                replyTo={value.author.displayName}
                onDone={() => {
                  setReplying(false);
                  setExpanded(true);
                }}
              />
            </div>
          )}
        </>
      )}
      {value.replies > 0 && (
        <>
          <button
            type="button"
            className="text-button review-thread-toggle"
            aria-expanded={expanded}
            aria-controls={'replies-' + value.id}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? t('review.hideReplies') : tp('review.replies', value.replies)}
          </button>
          {expanded && (
            <div
              className={'review-replies' + (depth >= 4 ? ' is-deep' : '')}
              id={'replies-' + value.id}
              style={{ '--thread-indent': depth < 4 ? '16px' : '0px' } as CSSProperties}
            >
              <CommentThread
                review={review}
                parentId={value.id}
                depth={depth + 1}
                sort={sort}
                autoExpand={autoExpand}
              />
            </div>
          )}
        </>
      )}
    </article>
  );
}
function CommentThread({
  review,
  parentId,
  depth = 0,
  sort,
  initialLimit = 30,
  autoExpand = true,
}: {
  review: ReviewItem;
  parentId?: string;
  depth?: number;
  sort: ReviewCommentSort;
  initialLimit?: number;
  autoExpand?: boolean;
}) {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const [revealed] = useRevealed('review:' + review.id);
  const reveal = !!review.withheld && revealed;
  const shown = useRevealedIds('review-comment:' + review.id + ':');
  const query = useInfiniteQuery({
    queryKey: [
      'reviews',
      'comments',
      review.id,
      parentId ?? null,
      sort,
      initialLimit,
      session.user?.id,
      reveal,
      shown.join(','),
    ],
    placeholderData: keepPreviousData,
    enabled: !loading,
    initialPageParam: { cursor: null as string | null, limit: initialLimit },
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ sort, limit: String(pageParam.limit) });
      if (reveal) params.set('reveal', '1');
      if (shown.length) params.set('revealComments', shown.join(','));
      if (parentId) params.set('parentId', parentId);
      if (pageParam.cursor) params.set('cursor', pageParam.cursor);
      return api<ReviewCommentPage>('/reviews/' + review.id + '/comments?' + params);
    },
    getNextPageParam: (page) =>
      page.nextCursor ? { cursor: page.nextCursor, limit: 10 } : undefined,
  });
  const items = query.data
    ? [
        ...new Map(
          query.data.pages.flatMap((page) => page.items).map((item) => [item.id, item]),
        ).values(),
      ]
    : undefined;
  return (
    <>
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !items ? (
        <div className="skeleton skeleton-line" />
      ) : query.data?.pages[0]?.withheld ? (
        !parentId && <p className="muted">{t('spoiler.commentsHidden')}</p>
      ) : items.length ? (
        items.map((item) => (
          <CommentCard
            key={item.id}
            review={review}
            value={item}
            depth={depth}
            sort={sort}
            autoExpand={autoExpand}
          />
        ))
      ) : (
        !parentId && <p className="muted">{t('review.noComments')}</p>
      )}
      {query.hasNextPage && (
        <Button
          variant="secondary"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {t(parentId ? 'review.loadReplies' : 'review.loadComments')}
        </Button>
      )}
    </>
  );
}
function Comments({
  review,
  inline = false,
  initialSort = 'likes',
}: {
  review: ReviewItem;
  inline?: boolean;
  initialSort?: ReviewCommentSort;
}) {
  const { t } = useI18n();
  const { session } = useSession();
  const [sort, setSort] = useState<ReviewCommentSort>(initialSort);
  const titleId = useId();
  const [revealed] = useRevealed('review:' + review.id);
  const gated = !!review.withheld && !revealed;
  return (
    <section
      className={'review-comments' + (inline ? ' is-inline' : ' panel')}
      aria-labelledby={titleId}
    >
      <div className="review-comments-head">
        <h2 id={titleId}>{t('review.comments')}</h2>
        <Select
          label={t('review.commentSort')}
          value={sort}
          onValueChange={(value) => setSort(value as ReviewCommentSort)}
          options={(['likes', 'newest', 'oldest'] as const).map((value) => ({
            value,
            label: t(('review.sort.' + value) as MessageKey),
          }))}
        />
      </div>
      <CommentThread
        key={sort}
        review={review}
        sort={sort}
        initialLimit={inline ? 1 : 30}
        autoExpand={!inline}
      />
      {session.user ? (
        review.published && !review.hidden && !gated && <CommentForm review={review} />
      ) : (
        <p>
          <a className="section-link" href={loginHref('/reviews/' + review.id)}>
            {t('review.login')}
          </a>
        </p>
      )}
    </section>
  );
}
export function ReviewDetail({ id }: { id: string }) {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const [deleted, setDeleted] = useState(false);
  const query = useQuery({
    queryKey: ['reviews', 'detail', id, session.user?.id],
    enabled: !loading && !deleted,
    queryFn: () => api<ReviewItem>('/reviews/' + id),
  });
  return (
    <div className="container page review-page">
      {deleted ? (
        <EmptyState title={t('review.deleted')} />
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <div className="skeleton skeleton-block" />
      ) : (
        <>
          <Link className="section-link" href={mediaHref(query.data.media) + '?tab=reviews'}>
            {query.data.media.title} · {t('review.title')}
          </Link>
          <h1 className="sr-only">{t('review.title')}</h1>
          <ReviewCard review={query.data} full onDelete={() => setDeleted(true)} />
          <Comments review={query.data} />
        </>
      )}
    </div>
  );
}
export function ProfileReviews({ username }: { username: string }) {
  const { t } = useI18n();
  return (
    <ProfileShell username={username} tab="reviews">
      {() => (
        <section>
          <h2 className="review-profile-title">{t('review.title')}</h2>
          <ReviewsList username={username} />
        </section>
      )}
    </ProfileShell>
  );
}
export function ReviewModeration() {
  const { t, error } = useI18n();
  const { session, loading } = useSession();
  const toast = useToast();
  const send = useReviewActions();
  const allowed = session.roles.some((role) => role === 'admin' || role === 'moderator');
  const [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: ['review-reports', session.user?.id],
    enabled: !loading && allowed,
    queryFn: () => api<{ items: ReviewReportItem[] }>('/moderation/reports'),
  });
  return (
    <div className="container page review-page">
      <h1 className="mod-title">
        <span className="mod-title-icon" aria-hidden="true">
          <Shield size={20} />
        </span>
        {t('review.moderation')}
      </h1>
      {allowed && (
        <p className="mod-links">
          <Link href="/moderation/books" className="text-link">
            {t('books.mod.title')}
          </Link>
          <Link href="/moderation/verification" className="text-link">
            {t('verify.mod.title')}
          </Link>
          <Link href="/moderation/routes" className="text-link">
            {t('routes.mod.title')}
          </Link>
          <Link href="/moderation/lists" className="text-link">
            {t('plist.mod.title')}
          </Link>
        </p>
      )}
      {!loading && !allowed ? (
        <p>{t('error.403')}</p>
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <div className="skeleton skeleton-block" />
      ) : query.data.items.length ? (
        query.data.items.map((report) => (
          <article className="panel review-card" key={report.id}>
            <p className="notice">{report.reason}</p>
            <p>{report.author.displayName}</p>
            <h2>{report.title}</h2>
            <Spoiler spoiler={report.spoiler}>
              <p className="review-text">{report.body}</p>
            </Spoiler>
            <div className="button-row end">
              {(['dismiss', 'hide'] as const).map((action) => (
                <Button
                  key={action}
                  disabled={busy}
                  variant={action === 'hide' ? 'primary' : 'secondary'}
                  onClick={() => {
                    setBusy(true);
                    void send('/moderation/reports/' + report.id, 'PUT', { action })
                      .then(() => toast(t('review.resolved')))
                      .catch((failure: unknown) => toast(error(failure), 'error'))
                      .finally(() => setBusy(false));
                  }}
                >
                  {t(action === 'hide' ? 'review.hide' : 'review.dismiss')}
                </Button>
              ))}
            </div>
          </article>
        ))
      ) : (
        <EmptyState title={t('review.noReports')} />
      )}
    </div>
  );
}
