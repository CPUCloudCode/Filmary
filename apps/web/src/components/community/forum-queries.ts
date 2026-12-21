'use client';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  type ForumChannel,
  type ForumChannelDetail,
  type ForumPostPage,
  type ForumSort,
  type ForumWindow,
} from '@taleshelf/contracts';
import { api, ApiError } from '@taleshelf/ui/api';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { officialSlugs } from '../../lib/community';
import { type DirectoryFilters } from './community-extras';

export type FeedParams = {
  community?: string;
  feed?: 'all' | 'joined' | 'saved';
  sort: ForumSort;
  t?: ForumWindow;
  media?: string;
  book?: string;
  person?: string;
  author?: string;
  q?: string;
};
export function usePosts(params: FeedParams, enabled = true) {
  const { session } = useSession();
  return useInfiniteQuery({
    queryKey: ['forum', 'posts', params, session.user?.id ?? null],
    enabled,
    initialPageParam: 1,
    queryFn: ({ pageParam }) => {
      const search = new URLSearchParams({ page: String(pageParam) });
      for (const [key, value] of Object.entries(params)) if (value) search.set(key, value);
      return api<ForumPostPage>('/community/posts?' + search);
    },
    getNextPageParam: (page) => (page.hasMore ? page.page + 1 : undefined),
  });
}
export type ChannelSort = 'popular' | 'new' | 'active' | 'joined';
export function useChannels(
  sort: ChannelSort,
  q = '',
  enabled = true,
  filters: Partial<DirectoryFilters> = {},
) {
  const { session } = useSession();
  const also = useOfficialMatches(q);
  const active = Object.fromEntries(Object.entries(filters).filter(([, value]) => !!value));
  return useQuery({
    queryKey: ['forum', 'channels', sort, q, also, active, session.user?.id ?? null],
    enabled,
    placeholderData: keepPreviousData,
    queryFn: () =>
      api<{ items: ForumChannel[]; hasMore: boolean }>(
        '/community/channels?' +
          new URLSearchParams({
            sort,
            ...(q ? { q } : {}),
            ...(also ? { also } : {}),
            ...active,
          }),
      ),
  });
}
/** Official communities whose translated name or description matches the search. */
export function useOfficialMatches(q: string) {
  const { t } = useI18n();
  const term = q.trim().toLowerCase();
  if (term.length < 2) return '';
  return officialSlugs
    .filter((slug) =>
      [
        t(('forum.sys.' + slug + '.name') as MessageKey),
        t(('forum.sys.' + slug + '.description') as MessageKey),
      ].some((text) => text.toLowerCase().includes(term)),
    )
    .join(',');
}
export function useChannel(slug: string) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['forum', 'channel', slug, session.user?.id ?? null],
    queryFn: () => api<ForumChannelDetail>('/community/channels/' + slug),
    retry: (count, failure) =>
      !(failure instanceof ApiError && failure.status === 404) && count < 2,
  });
}
