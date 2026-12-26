'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api } from '@taleshelf/ui/api';
import type { ViewingRoutesForTitle } from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { RouteCard, routeHref, summarize } from './route-view';

/** Published routes that lead to a film or series, or pass it. */
export function useTitleRoutes(mediaId: string) {
  const { locale } = useI18n();
  const { session, loading } = useSession();
  return useQuery({
    queryKey: ['viewing-route', 'title', mediaId, session.user?.id ?? null, locale],
    enabled: !loading && !!mediaId,
    queryFn: () => api<ViewingRoutesForTitle>('/viewing-routes/title/' + mediaId),
  });
}

/** What to watch before this title. An extra: without a route it stays away. */
export function TitleRoutes({ mediaId }: { mediaId: string }) {
  const { t } = useI18n();
  const routes = useTitleRoutes(mediaId).data?.leading;
  if (!routes?.length) return null;
  // Routes through the episodes of the series itself are about the order, not about what is before.
  const order = routes.every((route) => summarize(route).within);
  return (
    <section className="detail-section" aria-labelledby="title-routes">
      <div className="section-head">
        <h2 id="title-routes">{t(order ? 'routes.titleOrder' : 'routes.titleBefore')}</h2>
        <Link href={'/routes/new?to=' + mediaId} className="section-link">
          {t('routes.propose')}
        </Link>
      </div>
      <ul className="route-cards is-wide">
        {routes.map((route) => (
          <li key={route.id}>
            <RouteCard route={route} atGoal />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Routes to other titles that have this one among their steps, as a line of links. */
export function PassingRoutes({ mediaId }: { mediaId: string }) {
  const { t } = useI18n();
  const routes = useTitleRoutes(mediaId).data?.passing;
  if (!routes?.length) return null;
  return (
    <p className="title-passing">
      <span>{t('routes.titlePassing')}</span>{' '}
      {routes.map((route) => (
        <Link key={route.id} href={routeHref(route.id)} lang={route.textLanguage}>
          {route.title}
        </Link>
      ))}
    </p>
  );
}
