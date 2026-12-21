'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { Check, ChevronRight, ExternalLink, Route } from 'lucide-react';
import { Dialog } from '@taleshelf/ui';
import { viewingRoutes, type ViewingRouteProgress } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n, type MessageKey } from '../../i18n';
import { episodeCode, tmdbImage } from '../../lib/format';
import { mediaHref } from '../../lib/links';
import { useSession } from '../shell/providers';
import { ErrorState } from '../shared/feedback/states';
import { InfoTip } from '../shared/feedback/info-tip';

type RouteDef = (typeof viewingRoutes)[number];
type RouteStep = RouteDef['steps'][number];
type StepProgress = ViewingRouteProgress['steps'][number];

/** Main-route progress and the first unseen step, shared by the card and the dialog. */
function summarize(route: RouteDef, data: ViewingRouteProgress | undefined) {
  const byId = new Map(data?.steps.map((step) => [step.id, step]));
  const finished = (id: string) => {
    const step = byId.get(id);
    return !!step && step.seen != null && step.seen >= step.total;
  };
  const required = route.steps.filter((step) => !step.optional);
  const done = required.filter(({ id }) => finished(id)).length;
  const next = route.steps.find((step) => !step.optional && !finished(step.id));
  return { byId, finished, required, done, next };
}

function RouteProgressBar({ value, total }: { value: number; total: number }) {
  return (
    <span className="route-bar" aria-hidden="true">
      <span style={{ width: (total ? (value / total) * 100 : 0) + '%' }} />
    </span>
  );
}

function RoutePoster({ path, title }: { path?: string | null; title: string }) {
  const src = tmdbImage(path, 'w92');
  return src ? (
    <img className="route-poster" src={src} alt="" loading="lazy" />
  ) : (
    <span className="route-poster is-empty" aria-hidden="true">
      {title.slice(0, 1)}
    </span>
  );
}

export function ViewingRoutes() {
  const { t, tp, f, locale } = useI18n();
  const { session } = useSession();
  const [selected, setSelected] = useState('');
  const queries = useQueries({
    queries: viewingRoutes.map((route) => ({
      queryKey: ['viewing-route', session.user?.id, locale, route.id],
      enabled: !!session.user,
      queryFn: () => api<ViewingRouteProgress>('/me/watch-tools/routes/' + route.id),
    })),
  });
  const index = viewingRoutes.findIndex(({ id }) => id === selected);
  const route = viewingRoutes[index];
  const query = queries[index];

  const stepLabel = (step: RouteStep) =>
    step.kind === 'episode'
      ? episodeCode(step.season, step.episode)
      : step.kind === 'season'
        ? t('season.label', { number: step.season })
        : '';
  const stepName = (step: RouteStep, progress: StepProgress | undefined) =>
    [progress?.media?.title, stepLabel(step)].filter(Boolean).join(' · ');

  return (
    <section className="panel viewing-routes" aria-labelledby="viewing-routes-title">
      <div className="viewing-routes-head">
        <h2 id="viewing-routes-title">
          <Route size={17} aria-hidden="true" /> {t('route.title')}
        </h2>
        <InfoTip label={t('route.info')}>
          <p>{t('route.infoWhat')}</p>
          <p>{t('route.infoProgress')}</p>
          <p>{t('route.infoOptional')}</p>
        </InfoTip>
      </div>
      <ul className="route-cards">
        {viewingRoutes.map((item, position) => {
          const state = queries[position];
          const { byId, required, done, next } = summarize(item, state?.data);
          const posters = [
            ...new Map(
              item.steps.flatMap((step) => {
                const media = byId.get(step.id)?.media;
                return media ? [[media.id, media] as const] : [];
              }),
            ).values(),
          ].slice(0, 3);
          const optional = item.steps.length - required.length;
          const nextProgress = next && byId.get(next.id);
          return (
            <li key={item.id}>
              <button
                type="button"
                className={'route-card' + (state?.data && !next ? ' is-done' : '')}
                onClick={() => setSelected(item.id)}
              >
                <span className="route-posters" aria-hidden="true">
                  {state?.data
                    ? posters.map((media) => (
                        <RoutePoster key={media.id} path={media.posterPath} title={media.title} />
                      ))
                    : [0, 1].map((n) => <span key={n} className="route-poster is-empty" />)}
                </span>
                <span className="route-card-body">
                  <strong>{item.title}</strong>
                  <span className="route-card-meta">
                    {[
                      tp('route.steps', item.steps.length),
                      optional ? tp('route.optionalCount', optional) : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  {state?.data ? (
                    <>
                      <span className="route-card-progress">
                        <RouteProgressBar value={done} total={required.length} />
                        <span>
                          {f.number(done)}/{f.number(required.length)}
                        </span>
                      </span>
                      <span className="route-card-next">
                        {next ? (
                          t(done ? 'route.continueWith' : 'route.startWith', {
                            title: stepName(next, nextProgress),
                          })
                        ) : (
                          <>
                            <Check size={13} aria-hidden="true" /> {t('route.done')}
                          </>
                        )}
                      </span>
                    </>
                  ) : (
                    <span className="route-bar is-loading" aria-hidden="true" />
                  )}
                </span>
                <ChevronRight className="route-card-arrow" size={17} aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      {route && query && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setSelected('');
          }}
          title={route.title}
          description={t('route.description')}
          closeLabel={t('common.close')}
        >
          {query.isPending ? (
            <div className="skeleton skeleton-block" />
          ) : query.error ? (
            <ErrorState error={query.error} onRetry={() => void query.refetch()} />
          ) : (
            (() => {
              const { byId, finished, required, done, next } = summarize(route, query.data);
              return (
                <div className="route-detail">
                  <div className="route-summary">
                    <span className="route-summary-count">
                      {f.number(done)}
                      <small>/{f.number(required.length)}</small>
                    </span>
                    <span className="route-summary-text">
                      <span>
                        {t('route.progress', {
                          seen: f.number(done),
                          total: f.number(required.length),
                        })}
                      </span>
                      <RouteProgressBar value={done} total={required.length} />
                    </span>
                  </div>
                  <ol className="route-timeline">
                    {route.steps.map((step, position) => {
                      const progress = byId.get(step.id);
                      const complete = finished(step.id);
                      const isNext = next?.id === step.id;
                      const name = stepName(step, progress);
                      const partial =
                        progress?.seen != null && progress.total > 1 && !complete
                          ? progress.seen
                          : null;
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
                            {progress?.media ? (
                              <Link
                                className="route-step-poster"
                                href={mediaHref(
                                  progress.media,
                                  step.kind === 'movie'
                                    ? ''
                                    : '?tab=episodes&season=' + step.season,
                                )}
                                tabIndex={-1}
                                aria-hidden="true"
                              >
                                <RoutePoster
                                  path={progress.media.posterPath}
                                  title={progress.media.title}
                                />
                              </Link>
                            ) : (
                              <span className="route-poster is-empty" aria-hidden="true" />
                            )}
                            <div className="route-step-body">
                              <div className="route-step-title">
                                {progress?.media ? (
                                  <Link
                                    href={mediaHref(
                                      progress.media,
                                      step.kind === 'movie'
                                        ? ''
                                        : '?tab=episodes&season=' + step.season,
                                    )}
                                  >
                                    {name}
                                  </Link>
                                ) : (
                                  <span>{stepLabel(step) || t('route.unavailable')}</span>
                                )}
                                {isNext && (
                                  <span className="route-tag is-next">{t('route.next')}</span>
                                )}
                                {step.optional && (
                                  <span className="route-tag">{t('route.optional')}</span>
                                )}
                              </div>
                              <p>{t(('route.step.' + step.id) as MessageKey)}</p>
                              <p className="route-step-state">
                                {progress?.seen == null ? (
                                  t('route.unavailable')
                                ) : complete ? (
                                  t('route.stepDone')
                                ) : (
                                  <>
                                    {partial != null && (
                                      <RouteProgressBar value={partial} total={progress.total} />
                                    )}
                                    {t('route.stepProgress', {
                                      seen: f.number(progress.seen),
                                      total: f.number(progress.total),
                                    })}
                                  </>
                                )}
                              </p>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                  <p className="route-source">
                    {t('route.version', { number: route.version })} ·{' '}
                    <a href={route.source} target="_blank" rel="noreferrer">
                      {t('route.source')} <ExternalLink size={12} aria-hidden="true" />
                    </a>
                  </p>
                </div>
              );
            })()
          )}
        </Dialog>
      )}
    </section>
  );
}
