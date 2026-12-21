'use client';
import Link from 'next/link';
import { useInfiniteQuery } from '@tanstack/react-query';
import { MonitorPlay, Search } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import type { Discovery, MediaCard } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n } from '../../i18n';
import { MediaGrid, SkeletonGrid } from '../shared/media/media';
import { EmptyState, ErrorState, NotConfigured } from '../shared/feedback/states';

export function ResultGrid({
  params,
  ranked = false,
  exclude,
  limit,
}: {
  params: Record<string, string>;
  ranked?: boolean;
  /** Client-side hiding, e.g. titles already on the own lists. */
  exclude?: (media: MediaCard) => boolean;
  /** Preview mode: first results only, no paging. */
  limit?: number;
}) {
  const { t, tp, f } = useI18n();
  const query = useInfiniteQuery({
    queryKey: ['catalog-pages', params],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api<Discovery>('/catalog?' + new URLSearchParams({ ...params, page: String(pageParam) })),
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  });
  if (query.isPending) return <SkeletonGrid count={limit ?? 18} />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const first = query.data.pages[0]!;
  if (!first.configured) return <NotConfigured />;
  if (first.noSubscriptions)
    return (
      <EmptyState icon={MonitorPlay} title={t('searchUi.mineNone')}>
        <p>{t('searchUi.mineNoneText')}</p>
        <Button asChild variant="secondary">
          <Link href="/settings?section=streaming">{t('streaming.setup')}</Link>
        </Button>
      </EmptyState>
    );
  const mineNote =
    params.mine === 'true' && first.region && !limit ? (
      <p className="result-count mine-note">
        <MonitorPlay size={14} aria-hidden="true" />
        {t('searchUi.mineHint', { country: f.region(first.region) ?? first.region })}
      </p>
    ) : null;
  const all = [
    ...new Map(
      query.data.pages.flatMap((page) => page.items).map((item) => [item.id, item]),
    ).values(),
  ];
  const items = (exclude ? all.filter((media) => !exclude(media)) : all).slice(0, limit);
  if (items.length === 0 && !query.hasNextPage)
    return (
      <>
        {mineNote}
        <EmptyState icon={Search} title={t('browse.noResults')}>
          <p>{t(params.mine === 'true' ? 'searchUi.mineEmpty' : 'browse.noResultsText')}</p>
        </EmptyState>
      </>
    );
  return (
    <>
      {mineNote}
      {first.totalResults && !limit && !exclude ? (
        <p className="result-count">{tp('common.titles', first.totalResults)}</p>
      ) : null}
      {!items.length ? (
        <p className="notice">{t('searchUi.moreMatches')}</p>
      ) : (
        <MediaGrid items={items} ranked={ranked} variant={limit ? 'row' : undefined} />
      )}
      {exclude && !limit && (
        <p className="result-count">{tp('searchUi.loadedMatches', items.length)}</p>
      )}
      {query.hasNextPage && !limit && (
        <div className="load-more">
          <Button
            variant="secondary"
            onClick={() => void query.fetchNextPage()}
            disabled={query.isFetchingNextPage}
          >
            {query.isFetchingNextPage ? t('common.loading') : t('common.loadMore')}
          </Button>
        </div>
      )}
    </>
  );
}
