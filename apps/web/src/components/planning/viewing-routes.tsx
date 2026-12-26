'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Plus, Route } from 'lucide-react';
import { Dialog } from '@taleshelf/ui';
import type { ViewingRouteItem, ViewingRouteList } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { ErrorState } from '../shared/feedback/states';
import { InfoTip } from '../shared/feedback/info-tip';
import {
  RouteCard,
  RouteCardSkeleton,
  routeHref,
  RouteSteps,
  summarize,
} from '../routes/route-view';

const SHOWN = 4;
/** Started routes and goals in reach first, finished ones last; otherwise the order of the list. */
function rank(route: ViewingRouteItem) {
  const { done, next, ready } = summarize(route);
  return ready || (next && done) ? 0 : next ? 1 : 2;
}

export function RoutesInfo() {
  const { t } = useI18n();
  return (
    <InfoTip label={t('route.info')}>
      <p>{t('route.infoWhat')}</p>
      <p>{t('route.infoProgress')}</p>
      <p>{t('route.infoOptional')}</p>
      <p>{t('routes.infoPropose')}</p>
    </InfoTip>
  );
}

/** Home page panel; all routes and proposals live on /routes. */
export function ViewingRoutes() {
  const { t, locale } = useI18n();
  const { session } = useSession();
  const [selected, setSelected] = useState('');
  const query = useQuery({
    queryKey: ['viewing-route', 'home', session.user?.id, locale],
    enabled: !!session.user,
    queryFn: () => api<ViewingRouteList>('/viewing-routes'),
  });
  const items = [...(query.data?.items ?? [])].sort((a, b) => rank(a) - rank(b)).slice(0, SHOWN);
  const route = items.find(({ id }) => id === selected);
  return (
    <section className="panel viewing-routes" aria-labelledby="viewing-routes-title">
      <div className="viewing-routes-head">
        <h2 id="viewing-routes-title">
          <Route size={17} aria-hidden="true" /> {t('route.title')}
        </h2>
        <RoutesInfo />
        <span className="viewing-routes-links">
          <Link href="/routes/new" className="text-button">
            <Plus size={14} aria-hidden="true" /> {t('routes.propose')}
          </Link>
          <Link href="/routes" className="text-button">
            {t('routes.all')} <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </span>
      </div>
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <ul className="route-cards" aria-busy={query.isPending}>
          {query.data
            ? items.map((item) => (
                <li key={item.id}>
                  <RouteCard route={item} onOpen={() => setSelected(item.id)} />
                </li>
              ))
            : [0, 1].map((n) => (
                <li key={n}>
                  <RouteCardSkeleton />
                </li>
              ))}
        </ul>
      )}
      {route && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setSelected('');
          }}
          title={route.title}
          description={route.description || t('route.description')}
          closeLabel={t('common.close')}
        >
          <RouteSteps route={route} />
          <p className="route-dialog-more">
            <Link href={routeHref(route.id)} className="text-button">
              {t('routes.openPage')} <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </p>
        </Dialog>
      )}
    </section>
  );
}
