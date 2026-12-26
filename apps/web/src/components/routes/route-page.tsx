'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, GitPullRequestArrow, Pencil, Undo2, X } from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import { api } from '@taleshelf/ui/api';
import {
  BASE_LANGUAGE,
  VIEWING_ROUTE_RULE,
  type ViewingRouteDetail,
  type ViewingRouteItem,
  type ViewingRouteReview,
  type ViewingRouteVerdict,
  type ViewingRouteWording,
} from '@taleshelf/contracts';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { UserLink } from '../community/forum-shared';
import { useRun } from '../circles/circle-search';
import { useConfirm } from '../shared/feedback/confirm';
import { ErrorState } from '../shared/feedback/states';
import { languageOrder } from '../shared/wording/wording-fields';
import { useTextChanges, WordingReview } from '../shared/wording/wording-review';
import { routeHref, RouteStatus, RouteSteps, useGoalName } from './route-view';

function useRouteActions(id: string) {
  const { session } = useSession();
  const client = useQueryClient();
  return async (path: string, method: string, body?: unknown) => {
    await api(
      '/viewing-routes/' + id + path,
      { method, ...(body ? { body: JSON.stringify(body) } : {}) },
      session.csrfToken,
    );
    await client.invalidateQueries({ queryKey: ['viewing-route'] });
  };
}

/** Decision of one moderator on the current revision of a route or list. */
export function ReviewForm({
  outdated,
  send,
}: {
  /** The published version changed in the meantime, so approving is not possible. */
  outdated: boolean;
  send: (input: { verdict: ViewingRouteVerdict; comment: string }) => Promise<unknown>;
}) {
  const { t } = useI18n();
  const { busy, run } = useRun();
  const [comment, setComment] = useState('');
  const missing = comment.trim().length < 5;
  const vote = (verdict: ViewingRouteVerdict) =>
    void run(() => send({ verdict, comment }), t(('routes.voted.' + verdict) as MessageKey)).then(
      (ok) => ok && setComment(''),
    );
  return (
    <section className="panel route-review" aria-labelledby="route-review-title">
      <h2 id="route-review-title">{t('routes.review')}</h2>
      <p className="field-hint">{t('routes.rule', VIEWING_ROUTE_RULE)}</p>
      <label className="field">
        <span className="field-label">{t('routes.comment')}</span>
        <textarea
          rows={3}
          maxLength={1000}
          value={comment}
          onChange={(event) => setComment(event.target.value)}
        />
        <span className="field-hint">{t('routes.commentHint')}</span>
      </label>
      <div className="button-row">
        <Button disabled={busy || outdated} onClick={() => vote('APPROVE')}>
          <Check size={16} aria-hidden="true" /> {t('routes.approve')}
        </Button>
        <Button
          variant="secondary"
          disabled={busy || missing}
          onClick={() => vote('REQUEST_CHANGES')}
        >
          {t('routes.requestChanges')}
        </Button>
        <Button variant="danger" disabled={busy || missing} onClick={() => vote('REJECT')}>
          {t('routes.reject')}
        </Button>
      </div>
    </section>
  );
}

/** Decisions so far; those on an earlier revision are dimmed. */
export function ReviewHistory({ reviews }: { reviews: ViewingRouteReview[] }) {
  const { t, f } = useI18n();
  if (!reviews.length) return null;
  return (
    <section className="route-reviews" aria-labelledby="route-reviews-title">
      <h2 id="route-reviews-title">{t('routes.reviews')}</h2>
      <ul>
        {reviews.map((review) => (
          <li
            key={review.reviewer.username + review.createdAt}
            className={review.current ? '' : 'is-old'}
          >
            <p>
              <UserLink user={review.reviewer} />
              <span className={'route-verdict is-' + review.verdict.toLowerCase()}>
                {t(('routes.verdict.' + review.verdict) as MessageKey)}
              </span>
              <time dateTime={review.createdAt}>{f.relative(review.createdAt)}</time>
              {!review.current && <span className="route-tag">{t('routes.oldReview')}</span>}
            </p>
            {review.comment && <p className="route-review-text">{review.comment}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ArchiveButton({ detail }: { detail: ViewingRouteDetail }) {
  const { t } = useI18n();
  const send = useRouteActions(detail.route.id);
  const { busy, run } = useRun();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <X size={15} aria-hidden="true" /> {t('routes.archive')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t('routes.archiveTitle')}
        description={t('routes.archiveText')}
        size="sm"
        closeLabel={t('common.close')}
      >
        <form
          className="party-form"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => send('/archive', 'POST', { reason }), t('routes.archived')).then(
              (ok) => ok && setOpen(false),
            );
          }}
        >
          <label className="field">
            <span className="field-label">{t('routes.reason')}</span>
            <textarea
              rows={3}
              maxLength={1000}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <div className="button-row end">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="danger" disabled={busy || reason.trim().length < 5}>
              {t('routes.archive')}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

/** Where a proposal stands, with the reason of the last decision. */
function StatusPanel({ detail }: { detail: ViewingRouteDetail }) {
  const { t, tp } = useI18n();
  const { status, approvals } = detail;
  if (status === 'APPROVED') return null;
  return (
    <div className="route-state-panel">
      <RouteStatus status={status} />
      <div>
        <p>{t(('routes.statusText.' + status) as MessageKey)}</p>
        {status === 'PENDING' && approvals.admins + approvals.moderators > 0 && (
          <p className="muted">{tp('routes.approvals', approvals.admins + approvals.moderators)}</p>
        )}
        {detail.decisionReason && <q>{detail.decisionReason}</q>}
        {detail.outdated && <p>{t('routes.outdated')}</p>}
        {detail.replacedBy && (
          <p>
            <Link href={routeHref(detail.replacedBy.id)} className="text-link">
              {t('routes.toCurrent', { title: detail.replacedBy.title })}
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}

/** Ids of the steps and the goal. */
const stopsOf = ({ steps, goal }: ViewingRouteItem) => [...steps, goal].map(({ id }) => id);
/** Steps and goals on both sides whose note differs in some language. */
function changedNotes({ route, wording, replaces }: ViewingRouteDetail) {
  const notes = (from: ViewingRouteWording | null | undefined, id: string) =>
    languageOrder(BASE_LANGUAGE)
      .map((code) => from?.notes[id]?.[code] ?? '')
      .join('\n');
  const before = new Set(replaces ? stopsOf(replaces) : []);
  return new Set(
    stopsOf(route).filter(
      (id) => before.has(id) && notes(wording, id) !== notes(replaces?.wording, id),
    ),
  );
}

function Changes({
  detail,
  replaces,
  wording,
}: {
  detail: ViewingRouteDetail;
  replaces: NonNullable<ViewingRouteDetail['replaces']>;
  wording: ViewingRouteWording;
}) {
  const { t, tp, f } = useI18n();
  const textChanges = useTextChanges(replaces.wording, wording);
  const notes = changedNotes(detail).size;
  const goalName = useGoalName();
  const goal = detail.route.goal;
  const rows = [
    ...(goal.id !== replaces.goal.id
      ? [t('routes.diffGoal', { from: goalName(replaces.goal), to: goalName(goal) })]
      : []),
    ...(wording.language !== replaces.wording.language
      ? [
          t('plist.diff.language', {
            language: f.language(replaces.wording.language) ?? replaces.wording.language,
          }),
        ]
      : []),
    ...languageOrder(wording.language).flatMap((code) =>
      textChanges(code).map((row) => f.language(code) + ' · ' + row),
    ),
    ...(notes ? [tp('routes.diffNotes', notes)] : []),
  ];
  const kept = new Set(detail.route.steps.map(({ id }) => id));
  const removed = replaces.steps.filter((step) => !kept.has(step.id));
  return (
    <div className="route-changes">
      <p>
        {t('routes.changes')}{' '}
        <Link href={routeHref(replaces.id)} className="text-link">
          {replaces.title} · {t('route.version', { number: replaces.version })}
        </Link>
      </p>
      {removed.length > 0 && (
        <p className="muted">
          {t('routes.removed')}{' '}
          {removed
            .map((step) =>
              [
                step.media?.title,
                step.season === null ? null : 'S' + step.season,
                step.kind === 'episode' ? 'E' + step.episode : null,
              ]
                .filter(Boolean)
                .join(' '),
            )
            .join(', ')}
        </p>
      )}
      {rows.length > 0 && (
        <ul>
          {rows.map((row) => (
            <li key={row}>{row}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function RoutePage({ id }: { id: string }) {
  const { t, f, locale } = useI18n();
  const { session, loading } = useSession();
  const confirm = useConfirm();
  const { busy, run } = useRun();
  const send = useRouteActions(id);
  const query = useQuery({
    queryKey: ['viewing-route', 'detail', id, session.user?.id, locale],
    enabled: !loading,
    queryFn: () => api<ViewingRouteDetail>('/viewing-routes/' + encodeURIComponent(id)),
  });
  const detail = query.data;
  const back = (
    <Link href="/routes" className="thread-back">
      <ArrowLeft size={15} aria-hidden="true" /> {t('routes.all')}
    </Link>
  );
  if (!detail)
    return (
      <div className="container page narrow">
        {back}
        {query.error ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <div className="skeleton skeleton-block" />
        )}
      </div>
    );
  const { route, wording } = detail;
  const before = detail.status !== 'APPROVED' && detail.replaces;
  // Everyone else reads one language; the author and moderation see what is up for review.
  const inReview = wording && detail.status !== 'APPROVED' && detail.status !== 'SUPERSEDED';
  // Routes from before translations may lack even the English version.
  const missing = wording && [locale, BASE_LANGUAGE].find((code) => !wording.texts[code]);
  const added = before
    ? new Set(stopsOf(route).filter((stop) => !stopsOf(before).includes(stop)))
    : undefined;
  return (
    <div className="container page narrow route-page">
      {back}
      <header className="route-page-head">
        <h1 lang={route.textLanguage}>{route.title}</h1>
        <p className="route-byline">
          {route.official ? (
            t('routes.editorialLong')
          ) : (
            <>
              <UserLink user={route.author} />
              {route.publishedAt && (
                <time dateTime={route.publishedAt}>
                  {t('routes.published', { date: f.date(route.publishedAt) ?? '' })}
                </time>
              )}
            </>
          )}
        </p>
        {route.description && <p className="route-description">{route.description}</p>}
        {missing && detail.canPropose && (
          <p className="plist-untranslated">
            {t('plist.untranslated', { language: f.language(missing) ?? missing })}{' '}
            <Link href={'/routes/new?replaces=' + id + '&lang=' + missing} className="text-link">
              {t('plist.addTranslation')}
            </Link>
          </p>
        )}
        {(detail.canEdit || detail.canPropose || detail.canArchive) && (
          <div className="button-row">
            {detail.canEdit && (
              <>
                <Button asChild size="sm">
                  <Link href={routeHref(id) + '/edit'}>
                    <Pencil size={15} aria-hidden="true" /> {t('common.edit')}
                  </Link>
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={async () => {
                    if (
                      await confirm({
                        message: t('routes.withdrawConfirm'),
                        action: t('routes.withdraw'),
                      })
                    )
                      void run(() => send('', 'DELETE'), t('routes.withdrawn'));
                  }}
                >
                  <Undo2 size={15} aria-hidden="true" /> {t('routes.withdraw')}
                </Button>
              </>
            )}
            {detail.canPropose && (
              <Button asChild size="sm" variant="secondary">
                <Link href={'/routes/new?replaces=' + id}>
                  <GitPullRequestArrow size={15} aria-hidden="true" /> {t('routes.suggestChange')}
                </Link>
              </Button>
            )}
            {detail.canArchive && <ArchiveButton detail={detail} />}
          </div>
        )}
      </header>
      <StatusPanel detail={detail} />
      {before && wording && <Changes detail={detail} replaces={before} wording={wording} />}
      {inReview && <WordingReview before={before ? before.wording : null} wording={wording} />}
      <RouteSteps
        route={route}
        added={added}
        changed={before ? changedNotes(detail) : undefined}
        notes={inReview ? wording.notes : undefined}
      />
      {detail.canReview && (
        <ReviewForm
          key={detail.revision}
          outdated={detail.outdated}
          send={(input) => send('/reviews', 'POST', { ...input, revision: detail.revision })}
        />
      )}
      <ReviewHistory reviews={detail.reviews} />
    </div>
  );
}
