'use client';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { Check, ChevronRight, ExternalLink, Flag } from 'lucide-react';
import {
  locales,
  type ViewingRouteGoal,
  type ViewingRouteItem,
  type ViewingRouteNotes,
  type ViewingRouteProposal,
  type ViewingRouteStatus,
  type ViewingRouteStepItem,
} from '@taleshelf/contracts';
import { useI18n, type MessageKey } from '../../i18n';
import { episodeCode, tmdbImage } from '../../lib/format';
import { mediaHref } from '../../lib/links';
import { useSession } from '../shell/providers';

export const routeHref = (id: string) => '/routes/' + id;

/**
 * Main-route progress and the first unseen step, shared by cards and the full view. With all steps
 * seen, someone is ready for the goal; a route through the episodes of its own series ends there.
 */
export function summarize(route: ViewingRouteItem) {
  const { goal, steps } = route;
  const finished = (step: ViewingRouteStepItem) => step.seen !== null && step.seen >= step.total;
  const required = steps.filter((step) => !step.optional);
  const next = required.find((step) => !finished(step));
  const within = steps.some(
    ({ media }) => !!media && media.id === goal.media?.id && goal.season === null,
  );
  return {
    finished,
    required,
    done: required.filter(finished).length,
    next,
    /** It says in which order to watch the goal itself. */
    within,
    ready: !next && !within && goal.seen === false,
  };
}
export function useGoalName() {
  const { t } = useI18n();
  return ({ media, season }: Pick<ViewingRouteGoal, 'media' | 'season'>) =>
    [
      media?.title ?? t('route.unavailable'),
      season === null
        ? null
        : season
          ? t('season.label', { number: season })
          : t('routes.specials'),
    ]
      .filter(Boolean)
      .join(' · ');
}

function useStepNames() {
  const { t } = useI18n();
  const label = (step: Pick<ViewingRouteStepItem, 'kind' | 'season' | 'episode'>) =>
    step.kind === 'episode'
      ? episodeCode(step.season!, step.episode!)
      : step.kind === 'season'
        ? t('season.label', { number: step.season! })
        : step.kind === 'series'
          ? t('routes.goalSeries')
          : '';
  const name = (step: ViewingRouteStepItem) =>
    [step.media?.title, label(step)].filter(Boolean).join(' · ');
  return { label, name };
}

export function RouteProgressBar({ value, total }: { value: number; total: number }) {
  return (
    <span className="route-bar" aria-hidden="true">
      <span style={{ width: (total ? (value / total) * 100 : 0) + '%' }} />
    </span>
  );
}

export function RoutePoster({ path, title }: { path?: string | null; title: string }) {
  const src = tmdbImage(path, 'w92');
  return src ? (
    <img className="route-poster" src={src} alt="" loading="lazy" />
  ) : (
    <span className="route-poster is-empty" aria-hidden="true">
      {title.slice(0, 1)}
    </span>
  );
}

/** One route in a list: opens in place when `onOpen` is given, otherwise its own page. */
export function RouteCard({
  route,
  onOpen,
  atGoal = false,
}: {
  route: ViewingRouteItem;
  onOpen?: () => void;
  /** On the page of the goal, which only needs naming for a single season. */
  atGoal?: boolean;
}) {
  const { t, tp, f } = useI18n();
  const { session } = useSession();
  const { name } = useStepNames();
  const goalName = useGoalName();
  const { required, done, next, ready } = summarize(route);
  // The goal in front, then what comes before it.
  const posters = [
    ...new Map(
      [route.goal, ...route.steps].flatMap(({ media }) =>
        media ? [[media.id, media] as const] : [],
      ),
    ).values(),
  ].slice(0, 3);
  const optional = route.steps.length - required.length;
  const className = 'route-card' + (session.user && !next ? ' is-done' : '');
  const content = (
    <>
      <span className="route-posters" aria-hidden="true">
        {posters.map((media) => (
          <RoutePoster key={media.id} path={media.posterPath} title={media.title} />
        ))}
        {!posters.length && <span className="route-poster is-empty" />}
      </span>
      <span className="route-card-body">
        <strong>{route.title}</strong>
        {(!atGoal || route.goal.season !== null) && (
          <span className="route-card-goal">
            <Flag size={12} aria-hidden="true" />
            <span>
              <span className="sr-only">{t('routes.goal')}: </span>
              {goalName(route.goal)}
            </span>
          </span>
        )}
        <span className="route-card-meta">
          {[
            tp('route.steps', route.steps.length),
            optional ? tp('route.optionalCount', optional) : null,
            route.official
              ? t('routes.editorial')
              : t('routes.by', { name: route.author?.displayName ?? t('forum.anonymous') }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
        {session.user ? (
          <>
            <span className="route-card-progress">
              <RouteProgressBar value={done} total={required.length} />
              <span>
                {f.number(done)}/{f.number(required.length)}
              </span>
            </span>
            <span className="route-card-next">
              {next ? (
                t(done ? 'route.continueWith' : 'route.startWith', { title: name(next) })
              ) : (
                <>
                  <Check size={13} aria-hidden="true" />{' '}
                  {ready ? t('routes.ready', { title: goalName(route.goal) }) : t('route.done')}
                </>
              )}
            </span>
          </>
        ) : (
          required[0] && (
            <span className="route-card-next">
              {t('route.startWith', { title: name(required[0]) })}
            </span>
          )
        )}
      </span>
      <ChevronRight className="route-card-arrow" size={17} aria-hidden="true" />
    </>
  );
  return onOpen ? (
    <button type="button" className={className} onClick={onOpen}>
      {content}
    </button>
  ) : (
    <Link href={routeHref(route.id)} className={className}>
      {content}
    </Link>
  );
}

export function RouteCardSkeleton() {
  return (
    <div className="route-card" aria-hidden="true">
      <span className="route-posters">
        <span className="route-poster is-empty" />
        <span className="route-poster is-empty" />
      </span>
      <span className="route-card-body">
        <span className="route-bar is-loading" />
      </span>
    </div>
  );
}

function NoteTranslations({ notes }: { notes: ViewingRouteNotes }) {
  const { f } = useI18n();
  return (
    <ul className="route-note-languages">
      {locales.map(
        (code) =>
          notes[code] && (
            <li key={code}>
              <span>{f.language(code)}</span> <bdi lang={code}>{notes[code]}</bdi>
            </li>
          ),
      )}
    </ul>
  );
}

/** The end of the timeline: what the whole route is about. */
function GoalStop({
  goal,
  next,
  tags,
  notes,
}: {
  goal: ViewingRouteGoal;
  next: boolean;
  tags: ReactNode;
  notes?: ViewingRouteNotes;
}) {
  const { t } = useI18n();
  const name = useGoalName()(goal);
  const { media, season } = goal;
  const href = media && mediaHref(media, season === null ? '' : '?tab=episodes&season=' + season);
  return (
    <li
      className={['is-goal', goal.seen ? 'is-done' : '', next ? 'is-next' : '']
        .filter(Boolean)
        .join(' ')}
    >
      <span className="route-marker" aria-hidden="true">
        {goal.seen ? <Check size={14} strokeWidth={2.6} /> : <Flag size={13} strokeWidth={2.4} />}
      </span>
      <div className="route-step">
        {href ? (
          <Link className="route-step-poster" href={href} tabIndex={-1} aria-hidden="true">
            <RoutePoster path={media.posterPath} title={media.title} />
          </Link>
        ) : (
          <span className="route-poster is-empty" aria-hidden="true" />
        )}
        <div className="route-step-body">
          <div className="route-step-title">
            {href ? <Link href={href}>{name}</Link> : <span>{name}</span>}
            <span className="route-tag is-goal">{t('routes.goal')}</span>
            {next && <span className="route-tag is-next">{t('route.next')}</span>}
            {tags}
          </div>
          {notes ? <NoteTranslations notes={notes} /> : goal.note && <p>{goal.note}</p>}
          {goal.seen && <p className="route-step-state">{t('route.stepDone')}</p>}
        </div>
      </div>
    </li>
  );
}

/** Progress, the numbered steps, the goal and the source of a route. */
export function RouteSteps({
  route,
  added,
  changed,
  notes,
}: {
  route: ViewingRouteItem;
  /** Steps, or a goal, that are new compared with the version a proposal replaces. */
  added?: Set<string>;
  /** Steps with another note than in that version. */
  changed?: Set<string>;
  /** Notes in every language, for the review. */
  notes?: Record<string, ViewingRouteNotes>;
}) {
  const { t, f } = useI18n();
  const { session } = useSession();
  const { label, name } = useStepNames();
  const goalName = useGoalName();
  const { finished, required, done, next, ready } = summarize(route);
  const signedIn = !!session.user;
  return (
    <div className="route-detail">
      {signedIn && (
        <div className="route-summary">
          <span className="route-summary-count">
            {f.number(done)}
            <small>/{f.number(required.length)}</small>
          </span>
          <span className="route-summary-text">
            <span>
              {ready
                ? t('routes.ready', { title: goalName(route.goal) })
                : t('route.progress', {
                    seen: f.number(done),
                    total: f.number(required.length),
                  })}
            </span>
            <RouteProgressBar value={done} total={required.length} />
          </span>
        </div>
      )}
      <ol className="route-timeline">
        {route.steps.map((step, position) => {
          const complete = finished(step);
          const isNext = signedIn && next?.id === step.id;
          const partial =
            step.seen !== null && step.total > 1 && !complete && step.seen > 0 ? step.seen : null;
          const note = route.official ? t(('route.step.' + step.id) as MessageKey) : step.note;
          const href =
            step.media &&
            mediaHref(
              step.media,
              step.kind === 'movie'
                ? ''
                : '?tab=episodes' + (step.season === null ? '' : '&season=' + step.season),
            );
          return (
            <li
              key={step.id}
              className={[
                complete ? 'is-done' : '',
                isNext ? 'is-next' : '',
                step.optional ? 'is-optional' : '',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              <span className="route-marker" aria-hidden="true">
                {complete ? <Check size={14} strokeWidth={2.6} /> : position + 1}
              </span>
              <div className="route-step">
                {href ? (
                  <Link className="route-step-poster" href={href} tabIndex={-1} aria-hidden="true">
                    <RoutePoster path={step.media!.posterPath} title={step.media!.title} />
                  </Link>
                ) : (
                  <span className="route-poster is-empty" aria-hidden="true" />
                )}
                <div className="route-step-body">
                  <div className="route-step-title">
                    {href ? (
                      <Link href={href}>{name(step)}</Link>
                    ) : (
                      <span>{label(step) || t('route.unavailable')}</span>
                    )}
                    {isNext && <span className="route-tag is-next">{t('route.next')}</span>}
                    {step.optional && <span className="route-tag">{t('route.optional')}</span>}
                    {added?.has(step.id) && (
                      <span className="route-tag is-new">{t('routes.newStep')}</span>
                    )}
                    {changed?.has(step.id) && (
                      <span className="route-tag is-new">{t('plist.tagChanged')}</span>
                    )}
                  </div>
                  {notes?.[step.id] ? (
                    <NoteTranslations notes={notes[step.id]!} />
                  ) : (
                    note && <p>{note}</p>
                  )}
                  {signedIn && (
                    <p className="route-step-state">
                      {step.seen === null ? (
                        t('route.unavailable')
                      ) : complete ? (
                        t('route.stepDone')
                      ) : (
                        <>
                          {partial !== null && (
                            <RouteProgressBar value={partial} total={step.total} />
                          )}
                          {t('route.stepProgress', {
                            seen: f.number(step.seen),
                            total: f.number(step.total),
                          })}
                        </>
                      )}
                    </p>
                  )}
                </div>
              </div>
            </li>
          );
        })}
        <GoalStop
          goal={route.goal}
          next={signedIn && ready}
          tags={
            <>
              {added?.has(route.goal.id) && (
                <span className="route-tag is-new">{t('routes.newStep')}</span>
              )}
              {changed?.has(route.goal.id) && (
                <span className="route-tag is-new">{t('plist.tagChanged')}</span>
              )}
            </>
          }
          notes={notes?.[route.goal.id]}
        />
      </ol>
      <p className="route-source">
        {t('route.version', { number: route.version })}
        {route.sourceUrl && (
          <>
            {' · '}
            <a href={route.sourceUrl} target="_blank" rel="noreferrer nofollow ugc">
              {route.official
                ? t('route.source')
                : t('routes.sourceLink', { host: hostOf(route.sourceUrl) })}{' '}
              <ExternalLink size={12} aria-hidden="true" />
            </a>
          </>
        )}
      </p>
    </div>
  );
}
function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function RouteStatus({ status }: { status: ViewingRouteStatus }) {
  const { t } = useI18n();
  return (
    <span className={'route-status is-' + status.toLowerCase().replace('_', '-')}>
      {t(('routes.status.' + status) as MessageKey)}
    </span>
  );
}

/** Own proposals and the review queue share one row. */
export function ProposalList({
  items,
  queue = false,
}: {
  items: ViewingRouteProposal[];
  queue?: boolean;
}) {
  const { t, tp, f } = useI18n();
  return (
    <ul className="route-proposals">
      {items.map((item) => (
        <li key={item.id}>
          <Link href={routeHref(item.id)} className="route-proposal">
            <span className="route-proposal-main">
              <strong>{item.title}</strong>
              <span className="route-card-meta">
                {[
                  tp('route.steps', item.steps),
                  item.change ? t('routes.isChange') : null,
                  queue
                    ? t('routes.by', { name: item.author?.displayName ?? t('forum.anonymous') })
                    : null,
                  f.relative(item.submittedAt),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              {!queue && item.decisionReason && (
                <span className="route-proposal-reason">{item.decisionReason}</span>
              )}
            </span>
            {queue ? (
              <span className="route-card-meta">
                {tp('routes.approvals', item.approvals.admins + item.approvals.moderators)}
              </span>
            ) : (
              <RouteStatus status={item.status} />
            )}
            <ChevronRight className="route-card-arrow" size={17} aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
