'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { ArrowLeft, Bookmark, Plus } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import { api } from '@taleshelf/ui/api';
import {
  publishedListSorts,
  publishedListTagsFrom,
  type PublishedListKind,
  type PublishedListPage,
  type PublishedListSort,
  type PublishedListTag,
} from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { loginHref } from '../../lib/hooks';
import { useSession } from '../shell/providers';
import { ErrorState, LoadMore } from '../shared/feedback/states';
import { PublishedListCard, PublishedListSkeletons } from './list-parts';
import { ListTagFilter } from './list-tags';

const groups = { official: 'OFFICIAL', community: 'COMMUNITY' } as const;
type Tags = PublishedListTag[];
const groupHref = (group: keyof typeof groups | 'saved' | null, q = '', tags: Tags = []) =>
  '/search?' +
  new URLSearchParams({
    type: 'lists',
    ...(q ? { q } : {}),
    ...(group ? { group } : {}),
    ...(tags.length ? { tags: tags.join() } : {}),
  });
/** The search field allows more than a list title can hold. */
const listTerm = (term: string) => term.slice(0, 80).trim();

function useLists(kind: PublishedListKind, term: string, sort: PublishedListSort, tags: Tags = []) {
  const q = listTerm(term);
  const { locale } = useI18n();
  const { session, loading } = useSession();
  return useInfiniteQuery({
    queryKey: [
      'published-list',
      'list',
      kind,
      sort,
      q,
      tags.join(),
      session.user?.id ?? null,
      locale,
    ],
    enabled: !loading,
    initialPageParam: 1,
    placeholderData: keepPreviousData,
    queryFn: ({ pageParam }) =>
      api<PublishedListPage>(
        '/public-lists?' +
          new URLSearchParams({
            kind,
            sort,
            page: String(pageParam),
            ...(q ? { q } : {}),
            ...(tags.length ? { tags: tags.join() } : {}),
          }),
      ),
    getNextPageParam: (last) => last.nextPage ?? undefined,
  });
}
function useSavedLists() {
  const { locale } = useI18n();
  const { session } = useSession();
  return useInfiniteQuery({
    queryKey: ['published-list', 'saved', session.user?.id ?? null, locale],
    enabled: !!session.user,
    initialPageParam: 1,
    queryFn: ({ pageParam }) => api<PublishedListPage>('/public-lists/saved?page=' + pageParam),
    getNextPageParam: (last) => last.nextPage ?? undefined,
  });
}
function Cards({ query }: { query: ReturnType<typeof useLists> }) {
  return (
    <ul className="plist-cards">
      {query.data?.pages
        .flatMap((page) => page.items)
        .map((list) => (
          <li key={list.id}>
            <PublishedListCard list={list} />
          </li>
        ))}
    </ul>
  );
}

/** The first lists of one kind, with a link to all of them. */
function Preview({
  group,
  q,
  tags,
  limit,
}: {
  group: keyof typeof groups;
  q: string;
  tags: Tags;
  limit: number;
}) {
  const { t } = useI18n();
  const query = useLists(groups[group], q, 'popular', tags);
  const all = query.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <section className="plist-group" aria-labelledby={'plist-' + group}>
      <header>
        <h2 id={'plist-' + group}>{t(`plist.group.${group}`)}</h2>
        {all.length > limit && (
          <Link href={groupHref(group, q, tags)} className="text-link">
            {t('plist.showAll')}
          </Link>
        )}
      </header>
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <PublishedListSkeletons count={3} />
      ) : all.length ? (
        <ul className="plist-cards">
          {all.slice(0, limit).map((list) => (
            <li key={list.id}>
              <PublishedListCard list={list} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted plist-empty">
          {t(q || tags.length ? 'search.noLists' : `plist.empty.${group}`)}
        </p>
      )}
    </section>
  );
}

function Group({ group, q, tags }: { group: keyof typeof groups; q: string; tags: Tags }) {
  const { t } = useI18n();
  const [sort, setSort] = useState<PublishedListSort>('popular');
  const query = useLists(groups[group], q, sort, tags);
  return (
    <section className="plist-group" aria-labelledby={'plist-' + group}>
      <Link href={groupHref(null, q, tags)} className="thread-back">
        <ArrowLeft size={15} aria-hidden="true" /> {t('plist.all')}
      </Link>
      <header>
        <h2 id={'plist-' + group}>{t(`plist.group.${group}`)}</h2>
        <div className="segmented small" role="group" aria-label={t('plist.sort')}>
          {publishedListSorts.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={sort === value}
              onClick={() => setSort(value)}
            >
              {t(`plist.sort.${value}`)}
            </button>
          ))}
        </div>
      </header>
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <PublishedListSkeletons count={6} />
      ) : query.data.pages[0]!.items.length ? (
        <>
          <Cards query={query} />
          <LoadMore
            hasMore={query.hasNextPage}
            loading={query.isFetchingNextPage}
            onLoad={() => void query.fetchNextPage()}
            label={t('plist.more')}
            loadingLabel={t('common.loading')}
          />
        </>
      ) : (
        <p className="muted plist-empty">
          {t(q || tags.length ? 'search.noLists' : `plist.empty.${group}`)}
        </p>
      )}
    </section>
  );
}

/** The own saved lists, official ones and those of members together. */
function Saved() {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const query = useSavedLists();
  return (
    <section className="plist-group" aria-labelledby="plist-saved">
      <Link href={groupHref(null)} className="thread-back">
        <ArrowLeft size={15} aria-hidden="true" /> {t('plist.all')}
      </Link>
      <header>
        <h2 id="plist-saved">{t('plist.group.saved')}</h2>
      </header>
      {!session.user && !loading ? (
        <p className="notice">
          <a href={loginHref(groupHref('saved'))}>{t('plist.savedLogin')}</a>
        </p>
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <PublishedListSkeletons count={3} />
      ) : query.data.pages[0]!.items.length ? (
        <>
          <Cards query={query} />
          <LoadMore
            hasMore={query.hasNextPage}
            loading={query.isFetchingNextPage}
            onLoad={() => void query.fetchNextPage()}
            label={t('plist.more')}
            loadingLabel={t('common.loading')}
          />
        </>
      ) : (
        <p className="muted plist-empty">{t('plist.empty.saved')}</p>
      )}
    </section>
  );
}

/** "Lists" in the search: official ones, those of members, then public lists on profiles. */
export function ListSearch({ q, profiles }: { q: string; profiles: ReactNode }) {
  const { t } = useI18n();
  const { session } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const group = params.get('group');
  const tags = publishedListTagsFrom((params.get('tags') ?? '').split(','));
  const kind = group === 'official' || group === 'community' ? group : null;
  return (
    <div className="plist-search">
      <div className="plist-intro">
        <p>{t('plist.lead')}</p>
        <div className="button-row">
          {session.user && (
            <>
              <Button asChild variant="ghost">
                <Link href={groupHref('saved')}>
                  <Bookmark size={16} aria-hidden="true" /> {t('plist.saved')}
                </Link>
              </Button>
              <Button asChild variant="ghost">
                <Link href="/lists/mine">{t('routes.mine')}</Link>
              </Button>
            </>
          )}
          <Button asChild>
            <Link href="/lists/new">
              <Plus size={16} aria-hidden="true" /> {t('plist.new')}
            </Link>
          </Button>
        </div>
      </div>
      {group !== 'saved' && (
        <ListTagFilter
          tags={tags}
          kind={kind && groups[kind]}
          q={listTerm(q)}
          onChange={(next) => router.replace(groupHref(kind, q, next), { scroll: false })}
        />
      )}
      {group === 'saved' ? (
        <Saved />
      ) : kind ? (
        <Group key={kind} group={kind} q={q} tags={tags} />
      ) : (
        <>
          <Preview group="official" q={q} tags={tags} limit={6} />
          <Preview group="community" q={q} tags={tags} limit={6} />
          {/* Lists on profiles carry no tags. */}
          {!tags.length && (
            <section className="plist-group" aria-labelledby="plist-profiles">
              <header>
                <h2 id="plist-profiles">{t('plist.group.profiles')}</h2>
              </header>
              {profiles}
            </section>
          )}
        </>
      )}
    </div>
  );
}

/** Published lists among the mixed results of a search; nothing when none match. */
export function ListMatches({ q }: { q: string }) {
  const official = useLists('OFFICIAL', q, 'popular');
  const community = useLists('COMMUNITY', q, 'popular');
  const items = [official, community].flatMap((query) => query.data?.pages[0]?.items ?? []);
  if (!items.length) return null;
  return (
    <ul className="plist-cards">
      {items.slice(0, 3).map((list) => (
        <li key={list.id}>
          <PublishedListCard list={list} />
        </li>
      ))}
    </ul>
  );
}
