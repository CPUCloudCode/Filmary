'use client';
import { useQuery } from '@tanstack/react-query';
import type { PublishedListHome, PublishedListPage } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { Section } from '../shared/media/media';
import { PublishedListCard, PublishedListSkeletons } from './list-parts';

/**
 * Lists on the home page. Members get saved lists and official ones by progress and taste,
 * guests the official lists with the most votes. An extra: without lists it stays away.
 */
export function HomeLists() {
  const { t, locale } = useI18n();
  const { session, loading } = useSession();
  const userId = session.user?.id ?? null;
  const query = useQuery({
    queryKey: ['published-list', 'home', userId, locale],
    enabled: !loading,
    queryFn: async (): Promise<Partial<PublishedListHome['items'][number]>[]> =>
      userId
        ? (await api<PublishedListHome>('/public-lists/home')).items
        : (await api<PublishedListPage>('/public-lists?kind=OFFICIAL&sort=popular')).items,
  });
  const items = (query.data ?? []).slice(0, 6) as PublishedListHome['items'];
  if (query.error || (query.data && !items.length)) return null;
  return (
    <Section
      id="home-lists"
      title={t(userId ? 'plist.forYou' : 'plist.group.official')}
      href={'/search?type=lists' + (userId ? '' : '&group=official')}
    >
      {query.data ? (
        <ul className="plist-cards plist-home">
          {items.map((list) => (
            <li key={list.id}>
              <PublishedListCard list={list} reason={list.reason} />
            </li>
          ))}
        </ul>
      ) : (
        <PublishedListSkeletons count={3} />
      )}
    </Section>
  );
}
