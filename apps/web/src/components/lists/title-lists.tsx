'use client';
import { useState, type ReactNode } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@taleshelf/ui/api';
import type { PublishedListTitlePage } from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { ErrorState, LoadMore } from '../shared/feedback/states';
import { PublishedListCard } from './list-parts';

const SHOWN = 4;
type Title = { media: string } | { book: string };

/**
 * Published lists that contain a film, series or book: the four with the most votes, then all of
 * them on request. An extra: without lists it stays away.
 */
export function TitleLists({ title }: { title: Title }) {
  const { t, f, locale } = useI18n();
  const { session, loading } = useSession();
  const [open, setOpen] = useState(false);
  const key = ['published-list', 'title', title, session.user?.id ?? null, locale];
  const load = (more: Record<string, string>) =>
    api<PublishedListTitlePage>(
      '/public-lists/title?' + new URLSearchParams({ ...title, ...more }),
    );
  const top = useQuery({
    queryKey: [...key, 'top'],
    enabled: !loading,
    queryFn: () => load({ limit: String(SHOWN) }),
  });
  const all = useInfiniteQuery({
    queryKey: [...key, 'all'],
    enabled: open,
    initialPageParam: 1,
    queryFn: ({ pageParam }) => load({ page: String(pageParam) }),
    getNextPageParam: (last) => last.nextPage ?? undefined,
  });
  if (!top.data?.total) return null;
  const items = all.data?.pages.flatMap((page) => page.items) ?? top.data.items;
  let more: ReactNode = null;
  if (all.error) more = <ErrorState error={all.error} onRetry={() => void all.refetch()} />;
  else if (all.data)
    more = (
      <LoadMore
        hasMore={all.hasNextPage}
        loading={all.isFetchingNextPage}
        onLoad={() => void all.fetchNextPage()}
        label={t('plist.more')}
        loadingLabel={t('common.loading')}
      />
    );
  return (
    <section className="detail-section title-lists" aria-labelledby="title-lists">
      <div className="section-head">
        <h2 id="title-lists">{t('plist.onTitle')}</h2>
        {top.data.total > SHOWN && !open && (
          <button type="button" className="section-link" onClick={() => setOpen(true)}>
            {t('plist.onTitleAll', { count: f.number(top.data.total) })}
          </button>
        )}
      </div>
      <ul className="plist-cards" aria-busy={open && all.isPending}>
        {items.map((list) => (
          <li key={list.id}>
            <PublishedListCard list={list} />
          </li>
        ))}
      </ul>
      {more}
    </section>
  );
}
