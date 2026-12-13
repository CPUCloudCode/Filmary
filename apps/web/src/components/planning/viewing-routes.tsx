'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Route } from 'lucide-react';
import { Button, Dialog } from '@filmary/ui';
import { viewingRoutes, type ViewingRouteProgress } from '@filmary/contracts';
import { api } from '@filmary/ui/api';
import { useI18n, type MessageKey } from '../../i18n';
import { episodeCode } from '../../lib/format';
import { mediaHref } from '../../lib/links';
import { useSession } from '../shell/providers';
import { ErrorState } from '../shared/feedback/states';

export function ViewingRoutes() {
  const { t, f, locale } = useI18n();
  const { session } = useSession();
  const [selected, setSelected] = useState('');
  const route = viewingRoutes.find(({ id }) => id === selected);
  const query = useQuery({
    queryKey: ['viewing-route', session.user?.id, locale, selected],
    enabled: !!session.user && !!route,
    queryFn: () => api<ViewingRouteProgress>('/me/watch-tools/routes/' + selected),
  });
  const byId = new Map(query.data?.steps.map((step) => [step.id, step]));
  const required = route?.steps.filter((step) => !step.optional) ?? [];
  const done = required.filter(({ id }) => {
    const step = byId.get(id);
    return step && step.seen === step.total;
  }).length;
  return (
    <section className="panel viewing-routes" aria-labelledby="viewing-routes-title">
      <div className="panel-head">
        <h2 id="viewing-routes-title">
          <Route size={17} aria-hidden="true" /> {t('route.title')}
        </h2>
      </div>
      <div className="button-row">
        {viewingRoutes.map(({ id, title }) => (
          <Button key={id} variant="secondary" onClick={() => setSelected(id)}>
            {title}
          </Button>
        ))}
      </div>
      {route && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setSelected('');
          }}
          title={route.title}
          description={t('route.description')}
          closeLabel={t('common.close')}
        >
          <p className="muted small">
            {t('route.version', { number: route.version })} ·{' '}
            <a href={route.source} target="_blank" rel="noreferrer">
              {t('route.source')}
            </a>
          </p>
          {query.isPending ? (
            <div className="skeleton skeleton-block" />
          ) : query.error ? (
            <ErrorState error={query.error} onRetry={() => void query.refetch()} />
          ) : (
            <>
              <p>
                {t('route.progress', { seen: f.number(done), total: f.number(required.length) })}
              </p>
              <ol className="viewing-route-steps">
                {route.steps.map((step) => {
                  const progress = byId.get(step.id);
                  const label =
                    step.kind === 'episode'
                      ? episodeCode(step.season, step.episode)
                      : step.kind === 'season'
                        ? t('season.label', { number: step.season })
                        : '';
                  const reason = t(('route.step.' + step.id) as MessageKey);
                  return (
                    <li key={step.id}>
                      {progress?.media && (
                        <Link
                          href={mediaHref(
                            progress.media,
                            step.kind === 'movie' ? '' : '?tab=episodes&season=' + step.season,
                          )}
                        >
                          <strong>
                            {progress.media.title}
                            {label ? ' · ' + label : ''}
                          </strong>
                        </Link>
                      )}
                      <p className="muted small">{reason}</p>
                      <p className="small">
                        {t(step.optional ? 'route.optional' : 'route.required')} ·{' '}
                        {progress?.seen == null
                          ? t('route.unavailable')
                          : t('route.stepProgress', {
                              seen: f.number(progress.seen),
                              total: f.number(progress.total),
                            })}
                      </p>
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </Dialog>
      )}
    </section>
  );
}
