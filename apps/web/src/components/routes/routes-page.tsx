'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { Plus, Route, Search, Shield } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import { api } from '@taleshelf/ui/api';
import {
  VIEWING_ROUTE_RULE,
  type ViewingRouteList,
  type ViewingRouteProposalList,
} from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { RoutesInfo } from '../planning/viewing-routes';
import {
  EmptyState,
  ErrorState,
  LoadMore,
  LoginPrompt,
  PageHeader,
} from '../shared/feedback/states';
import { ProposalList, RouteCard, RouteCardSkeleton } from './route-view';

function useProposals(scope: 'mine' | 'queue', enabled: boolean) {
  const { session } = useSession();
  return useInfiniteQuery({
    queryKey: ['viewing-route', scope, session.user?.id],
    enabled,
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api<ViewingRouteProposalList>('/viewing-routes/' + scope + '?page=' + pageParam),
    getNextPageParam: (last) => last.nextPage ?? undefined,
  });
}

function AllRoutes() {
  const { t, locale } = useI18n();
  const { session, loading } = useSession();
  const [input, setInput] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setQ(input.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [input]);
  const query = useInfiniteQuery({
    queryKey: ['viewing-route', 'list', session.user?.id, locale, q],
    enabled: !loading,
    initialPageParam: 1,
    placeholderData: keepPreviousData,
    queryFn: ({ pageParam }) =>
      api<ViewingRouteList>(
        '/viewing-routes?' + new URLSearchParams({ page: String(pageParam), ...(q ? { q } : {}) }),
      ),
    getNextPageParam: (last) => last.nextPage ?? undefined,
  });
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      <label className="entity-search-input routes-search">
        <Search size={16} aria-hidden="true" />
        <input
          type="search"
          value={input}
          maxLength={80}
          onChange={(event) => setInput(event.target.value)}
          placeholder={t('routes.search')}
          aria-label={t('routes.search')}
        />
      </label>
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <div className="route-cards" aria-busy="true">
          {[0, 1, 2].map((n) => (
            <RouteCardSkeleton key={n} />
          ))}
        </div>
      ) : items.length ? (
        <>
          <ul className="route-cards is-wide">
            {items.map((route) => (
              <li key={route.id}>
                <RouteCard route={route} />
              </li>
            ))}
          </ul>
          <LoadMore
            hasMore={query.hasNextPage}
            loading={query.isFetchingNextPage}
            onLoad={() => void query.fetchNextPage()}
            label={t('routes.more')}
            loadingLabel={t('common.loading')}
          />
        </>
      ) : (
        <EmptyState icon={Route} title={t('routes.noResults')} compact />
      )}
    </>
  );
}

function OwnProposals() {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const query = useProposals('mine', !!session.user);
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  if (!loading && !session.user)
    return (
      <LoginPrompt
        title={t('routes.mine')}
        text={t('routes.loginText')}
        returnTo="/routes?tab=mine"
      />
    );
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data) return <div className="skeleton skeleton-block" />;
  if (!items.length)
    return (
      <EmptyState
        icon={Route}
        title={t('routes.mineEmpty')}
        action={
          <Button asChild>
            <Link href="/routes/new">{t('routes.propose')}</Link>
          </Button>
        }
      >
        <p>{t('routes.mineEmptyText')}</p>
      </EmptyState>
    );
  return (
    <>
      <ProposalList items={items} />
      <LoadMore
        hasMore={query.hasNextPage}
        loading={query.isFetchingNextPage}
        onLoad={() => void query.fetchNextPage()}
        label={t('routes.more')}
        loadingLabel={t('common.loading')}
      />
    </>
  );
}

export function RoutesPage() {
  const { t } = useI18n();
  const { session } = useSession();
  const mine = useSearchParams().get('tab') === 'mine';
  return (
    <div className="container page routes-page">
      <PageHeader
        title={
          <span className="routes-title">
            {t('route.title')} <RoutesInfo />
          </span>
        }
        description={t('routes.lead')}
        actions={
          <Button asChild>
            <Link href="/routes/new">
              <Plus size={16} aria-hidden="true" /> {t('routes.propose')}
            </Link>
          </Button>
        }
      />
      {session.user && (
        <nav className="segmented small routes-tabs" aria-label={t('route.title')}>
          <Link href="/routes" aria-current={mine ? undefined : 'page'}>
            {t('routes.all')}
          </Link>
          <Link href="/routes?tab=mine" aria-current={mine ? 'page' : undefined}>
            {t('routes.mine')}
          </Link>
        </nav>
      )}
      {mine ? <OwnProposals /> : <AllRoutes />}
    </div>
  );
}

export function RouteModeration() {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const allowed = session.roles.some((role) => role === 'admin' || role === 'moderator');
  const query = useProposals('queue', !loading && allowed);
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <div className="container page narrow review-page">
      <h1 className="mod-title">
        <span className="mod-title-icon" aria-hidden="true">
          <Shield size={20} />
        </span>
        {t('routes.mod.title')}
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
          <p className="field-hint">{t('routes.rule', VIEWING_ROUTE_RULE)}</p>
          {query.error ? (
            <ErrorState error={query.error} onRetry={() => void query.refetch()} />
          ) : !query.data ? (
            <div className="skeleton skeleton-block" />
          ) : items.length ? (
            <>
              <ProposalList items={items} queue />
              <LoadMore
                hasMore={query.hasNextPage}
                loading={query.isFetchingNextPage}
                onLoad={() => void query.fetchNextPage()}
                label={t('routes.more')}
                loadingLabel={t('common.loading')}
              />
            </>
          ) : (
            <EmptyState icon={Route} title={t('routes.mod.empty')} />
          )}
        </>
      )}
    </div>
  );
}
