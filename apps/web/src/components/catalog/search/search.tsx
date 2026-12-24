'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Database,
  List as ListIcon,
  Search,
  Trophy,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import { Button } from '@taleshelf/ui';
import {
  catalogLists,
  catalogSources,
  legacyCatalogSource,
  tmdbOnlyFilters,
  type PersonSearchPage,
  type UserPage,
  type PublicListHit,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { tmdbImage } from '../../../lib/format';
import { useLibraryIndex } from '../../../lib/hooks';
import {
  catalogSearchParams,
  normalizeSearchParams,
  searchFilterKeys,
  searchHref,
  searchKinds,
  type SearchKind,
} from '../../../lib/search';
import { useI18n, type MessageKey } from '../../../i18n';
import { ResultGrid } from '../catalog-results';
import { SearchFilters, sortLabel, sortOptions, useSearchOptions } from './search-filters';
import { Section } from '../../shared/media/media';
import { UserTiles } from '../../profile/social';
import { BookDiscoveryPreview } from '../../books/books';
import { EmptyState, ErrorState, NotConfigured } from '../../shared/feedback/states';
import { ListMatches, ListSearch } from '../../lists/lists-search';
import { useSession } from '../../shell/providers';

const kindKeys: Record<SearchKind, MessageKey> = {
  all: 'search.kindAll',
  movie: 'common.movies',
  tv: 'common.shows',
  person: 'search.kindPeople',
  user: 'search.kindUsers',
  lists: 'search.kindLists',
};
export function SearchPage({ scope }: { scope?: 'movie' | 'tv' }) {
  const { t, f } = useI18n();
  const raw = useSearchParams();
  const path = usePathname();
  const router = useRouter();
  const params = normalizeSearchParams(raw);
  const rawKind = params.get('type') as SearchKind | null;
  const kind: SearchKind = scope ?? (rawKind && searchKinds.includes(rawKind) ? rawKind : 'all');
  const options = useSearchOptions(kind);
  const mediaKind = kind === 'movie' || kind === 'tv' ? kind : null;
  const { map } = useLibraryIndex();
  const { session } = useSession();
  const q = params.get('q')?.trim() ?? '';
  const [term, setTerm] = useState(q);
  const paramString = params.toString();
  function update(next: Record<string, string>) {
    const value = new URLSearchParams(paramString);
    for (const [key, item] of Object.entries(next)) {
      if (item) value.set(key, item);
      else value.delete(key);
    }
    if (Object.values(next).some(Boolean)) value.delete('list');
    if (next.q) value.delete('sort');
    router.replace(path + (value.size ? '?' + value.toString() : ''), { scroll: false });
  }
  useEffect(() => setTerm(q), [q, path]);
  useEffect(() => {
    if (term.trim() === q) return;
    const timer = setTimeout(() => update({ q: term.trim() }), 350);
    return () => clearTimeout(timer);
    // The URL snapshot is included so a filter change never loses the current input.
  }, [term, q, path, paramString]);
  const filtered = searchFilterKeys.some((key) => params.get(key));
  const hide = !!session.user && params.get('hide') === 'listed';
  const exclude = hide ? (media: { id: string }) => !!map.get(media.id)?.status : undefined;
  const requestList = params.get('list') ?? '';
  const activeList =
    !q && !filtered && (catalogLists as readonly string[]).includes(requestList) ? requestList : '';
  const chips: { label: string; clear: () => void }[] = [];
  const add = (label: string, keys: string[]) =>
    chips.push({ label, clear: () => update(Object.fromEntries(keys.map((key) => [key, '']))) });
  for (const key of ['genres', 'excludedGenres', 'providers'] as const) {
    for (const id of (params.get(key) ?? '').split(',').filter(Boolean)) {
      const label =
        (key === 'providers' ? options.providers : options.genres).find(
          (option) => option.value === id,
        )?.label ?? id;
      chips.push({
        label: (key === 'excludedGenres' ? '− ' : '') + label,
        clear: () =>
          update({
            [key]: (params.get(key) ?? '')
              .split(',')
              .filter((value) => value !== id)
              .join(','),
          }),
      });
    }
  }
  if (params.get('year')) add(params.get('year')!, ['year']);
  if (params.get('yearFrom') || params.get('yearTo'))
    add((params.get('yearFrom') ?? '…') + ' – ' + (params.get('yearTo') ?? '…'), [
      'yearFrom',
      'yearTo',
    ]);
  if (params.get('runtimeMin') || params.get('runtimeMax'))
    add((params.get('runtimeMin') ?? '0') + ' – ' + (params.get('runtimeMax') ?? '…') + ' min', [
      'runtimeMin',
      'runtimeMax',
    ]);
  if (params.get('ratingMin'))
    add(t('search.ratingFrom', { value: params.get('ratingMin')! }), ['ratingMin']);
  if (params.get('votesMin'))
    add(t('search.votesFrom', { value: f.number(Number(params.get('votesMin'))) }), ['votesMin']);
  if (params.get('lang')) add(f.language(params.get('lang')!) ?? params.get('lang')!, ['lang']);
  if (params.get('country'))
    add(f.region(params.get('country')!) ?? params.get('country')!, ['country']);
  if (params.get('tvStatus'))
    add(t(('search.tvStatus.' + params.get('tvStatus')) as MessageKey), ['tvStatus']);
  const source = mediaKind ? (legacyCatalogSource(params.get('source')) ?? 'tmdb') : 'tmdb';
  if (source !== 'tmdb')
    chips.push({
      label: t('discover.sourceChip', { source: t(('discover.source.' + source) as MessageKey) }),
      clear: () =>
        update({
          source: '',
          ...(['watched', 'favorites'].includes(params.get('sort') ?? '') ? { sort: '' } : {}),
        }),
    });
  if (params.get('sort'))
    add(sortLabel(t, params.get('sort')!, source === 'tmdb' ? null : source), ['sort']);
  const ignored = source === 'tmdb' || q ? [] : tmdbOnlyFilters.filter((key) => params.get(key));
  if (hide) add(t('search.hideListed'), ['hide']);
  const title = q
    ? t('search.titleQuery', { q })
    : t(
        kind === 'movie'
          ? 'searchUi.moviesTitle'
          : kind === 'tv'
            ? 'searchUi.showsTitle'
            : kind === 'person'
              ? 'search.kindPeople'
              : kind === 'user'
                ? 'search.kindUsers'
                : kind === 'lists'
                  ? 'search.kindLists'
                  : 'searchUi.allTitle',
      );
  const queryField = (
    <form
      className="field catalog-query"
      onSubmit={(event) => {
        event.preventDefault();
        update({ q: term.trim() });
      }}
    >
      <label htmlFor="search-page">{t('filter.search')}</label>
      <div className="input-icon">
        <Search size={16} aria-hidden="true" />
        <input
          id="search-page"
          type="search"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          placeholder={
            kind === 'person'
              ? t('search.personPlaceholder')
              : kind === 'user'
                ? t('search.userPlaceholder')
                : kind === 'lists'
                  ? t('search.listPlaceholder')
                  : kind === 'movie'
                    ? t('filter.movieTitle')
                    : kind === 'tv'
                      ? t('filter.showTitle')
                      : t('search.placeholder')
          }
          maxLength={120}
          autoComplete="off"
        />
        {term && (
          <button
            type="button"
            className="icon-button small"
            aria-label={t('searchUi.clearSearch')}
            onClick={() => {
              setTerm('');
              update({ q: '' });
            }}
          >
            <X size={14} />
          </button>
        )}
      </div>
    </form>
  );
  // On phones the kinds scroll sideways; the active one must not start out cut off.
  const kindsRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const row = kindsRef.current;
    const active = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !active) return;
    const offset = active.getBoundingClientRect().left - row.getBoundingClientRect().left;
    row.scrollLeft += offset - (row.clientWidth - active.offsetWidth) / 2;
  }, [kind]);
  const group = (type: 'movie' | 'tv', list?: string, heading?: string) => {
    const source = new URLSearchParams(paramString);
    if (list) source.set('list', list);
    return (
      <Section
        key={type + (list ?? '')}
        title={heading ?? t(type === 'movie' ? 'common.movies' : 'common.shows')}
        href={searchHref(type, source)}
      >
        <ResultGrid params={catalogSearchParams(type, source)} limit={6} exclude={exclude} />
      </Section>
    );
  };
  return (
    <div className="container page catalog-search">
      <header className="catalog-search-header">
        <h1>{title}</h1>
        <nav className="catalog-search-kinds" aria-label={t('search.kind')} ref={kindsRef}>
          {searchKinds.map((item) => (
            <Link
              key={item}
              href={searchHref(item, params)}
              aria-current={kind === item ? 'page' : undefined}
            >
              {t(kindKeys[item])}
            </Link>
          ))}
          {/* Books have their own catalog and search (with external sources) under /books. */}
          <Link href={'/books' + (q ? '?' + new URLSearchParams({ q }).toString() : '')}>
            {t('books.title')}
          </Link>
        </nav>
      </header>
      {kind === 'person' || kind === 'user' || kind === 'lists' ? (
        <div className="catalog-people-query" role="search">
          {queryField}
          {kind === 'user' && (
            <div className="button-row">
              <Button asChild variant="secondary" size="sm">
                <Link href="/rankings">
                  <Trophy size={14} /> {t('nav.rankings')}
                </Link>
              </Button>
              <Button asChild variant="ghost" size="sm">
                <Link href="/site-stats">
                  <BarChart3 size={14} /> {t('nav.siteStats')}
                </Link>
              </Button>
            </div>
          )}
        </div>
      ) : (
        <SearchFilters kind={kind} params={params} update={update} options={options}>
          {queryField}
        </SearchFilters>
      )}
      {mediaKind && (
        <div className="catalog-source">
          <span className="catalog-source-label">
            <Database size={14} aria-hidden="true" />
            {t('discover.source')}
          </span>
          <div className="segmented" role="group" aria-label={t('discover.source')}>
            {catalogSources.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={source === item}
                disabled={!!q}
                onClick={() => {
                  const sort = params.get('sort') ?? 'popularity';
                  update({
                    source: item === 'tmdb' ? '' : item,
                    // Keep the sort if the new source offers it.
                    ...(sortOptions(item === 'tmdb' ? null : item).includes(sort)
                      ? {}
                      : { sort: '' }),
                  });
                }}
              >
                {t(('discover.source.' + item) as MessageKey)}
              </button>
            ))}
          </div>
          <p className="catalog-source-hint">
            {q ? t('discover.sourceSearch') : t(('discover.sourceHint.' + source) as MessageKey)}
          </p>
        </div>
      )}
      {ignored.length > 0 && (
        <p className="catalog-filter-note">
          {t('discover.ignored', {
            filters: ignored.map((key) => t(('discover.filter.' + key) as MessageKey)).join(', '),
          })}
        </p>
      )}
      {kind !== 'person' && kind !== 'user' && kind !== 'lists' && chips.length > 0 && (
        <div className="catalog-active-filters" aria-label={t('searchUi.activeFilters')}>
          {chips.map((chip, index) => (
            <button
              type="button"
              key={chip.label + index}
              className="chip"
              onClick={chip.clear}
              aria-label={t('searchUi.removeFilter', { filter: chip.label })}
            >
              {chip.label}
              <X size={12} />
            </button>
          ))}
          <button
            type="button"
            className="text-button"
            onClick={() => update(Object.fromEntries(searchFilterKeys.map((key) => [key, ''])))}
          >
            {t('searchUi.resetFilters')}
          </button>
        </div>
      )}
      {kind === 'all' && filtered && (
        <p className="catalog-filter-note">{t('searchUi.titleFilters')}</p>
      )}
      {mediaKind ? (
        q || filtered || activeList ? (
          <section className="catalog-search-results" aria-label={t('searchUi.results')}>
            <div className="catalog-results-heading">
              <h2>
                {activeList ? t(('list.' + activeList) as MessageKey) : t('searchUi.results')}
              </h2>
              {q && <span>{t('searchUi.relevance')}</span>}
            </div>
            <ResultGrid
              params={catalogSearchParams(mediaKind, params)}
              exclude={exclude}
              ranked={
                activeList === 'top_rated' ||
                (source !== 'tmdb' &&
                  !q &&
                  !['newest', 'oldest', 'title'].includes(params.get('sort') ?? ''))
              }
            />
          </section>
        ) : (
          <div className="catalog-discovery">
            {[
              'trending',
              'popular',
              'top_rated',
              mediaKind === 'movie' ? 'upcoming' : 'on_the_air',
            ].map((list) => group(mediaKind, list, t(('list.' + list) as MessageKey)))}
          </div>
        )
      ) : kind === 'person' ? (
        q ? (
          <PeopleResults q={q} />
        ) : (
          <EmptyState icon={UserRound} title={t('search.peopleEmptyTitle')}>
            <p>{t('search.peopleEmptyText')}</p>
          </EmptyState>
        )
      ) : kind === 'user' ? (
        <UserResults q={q} />
      ) : kind === 'lists' ? (
        <ListSearch q={q} profiles={<ListResults q={q} />} />
      ) : q || filtered || activeList ? (
        <div className="catalog-discovery">
          {group('movie')}
          {group('tv')}
          {q && (
            <>
              <Section
                title={t('books.title')}
                href={'/books?' + new URLSearchParams({ q }).toString()}
              >
                <BookDiscoveryPreview q={q} />
              </Section>
              <Section title={t('search.kindPeople')} href={searchHref('person', params)}>
                <PeopleResults q={q} limit={6} />
              </Section>
              <Section title={t('search.kindUsers')} href={searchHref('user', params)}>
                <UserResults q={q} limit={6} />
              </Section>
              <Section title={t('search.kindLists')} href={searchHref('lists', params)}>
                <ListMatches q={q} />
                <ListResults q={q} limit={6} />
              </Section>
            </>
          )}
        </div>
      ) : (
        <div className="catalog-discovery">
          {group('movie', 'trending', t('home.trendingMovies'))}
          {group('tv', 'trending', t('home.trendingShows'))}
          {group('movie', 'popular', t('common.movies') + ' · ' + t('list.popular'))}
          {group('tv', 'popular', t('common.shows') + ' · ' + t('list.popular'))}
          <Section title={t('books.discoverTrending')} href="/books">
            <BookDiscoveryPreview q="" />
          </Section>
        </div>
      )}
    </div>
  );
}
function PeopleResults({ q, limit }: { q: string; limit?: number }) {
  const { t, tp, department } = useI18n();
  const query = useInfiniteQuery({
    queryKey: ['people-search', q],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api<PersonSearchPage>('/people?' + new URLSearchParams({ q, page: String(pageParam) })),
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  });
  if (query.isPending) return <div className="skeleton skeleton-block" />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data.pages[0]!.configured) return <NotConfigured />;
  const items = query.data.pages.flatMap((page) => page.items);
  if (!items.length)
    return (
      <EmptyState icon={UserRound} title={t('browse.noResults')}>
        <p>{t('browse.noResultsText')}</p>
      </EmptyState>
    );
  return (
    <>
      {query.data.pages[0]!.totalResults ? (
        <p className="result-count">
          {tp('search.peopleCount', query.data.pages[0]!.totalResults)}
        </p>
      ) : null}
      <ul className="people-results">
        {items.slice(0, limit).map((person) => (
          <li key={person.id}>
            <Link href={'/person/' + person.id} className="person-result">
              <span className="person-result-photo">
                {person.profilePath ? (
                  <img src={tmdbImage(person.profilePath, 'w185')!} alt="" loading="lazy" />
                ) : (
                  <UserRound size={28} aria-hidden="true" />
                )}
              </span>
              <strong>{person.name}</strong>
              <span>{department(person.department ?? '')}</span>
              {person.knownFor.length > 0 && (
                <span className="person-result-known">{person.knownFor.join(' · ')}</span>
              )}
            </Link>
          </li>
        ))}
      </ul>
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
function UserResults({ q, limit }: { q: string; limit?: number }) {
  const { t } = useI18n();
  const { session } = useSession();
  const query = useInfiniteQuery({
    queryKey: ['user-search', q, session.user?.id],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api<UserPage>(
        '/users?' + new URLSearchParams({ ...(q ? { q } : {}), page: String(pageParam) }),
      ),
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  });
  if (query.isPending) return <div className="skeleton skeleton-block" />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const items = query.data.pages.flatMap((page) => page.items);
  if (!items.length)
    return (
      <EmptyState icon={Users} title={q ? t('search.noUsers') : t('search.noPublicUsers')}>
        <p>{t('search.usersText')}</p>
      </EmptyState>
    );
  return (
    <>
      {!q && <p className="result-count">{t('search.recentUsers')}</p>}
      <UserTiles items={items.slice(0, limit)} />
      {query.hasNextPage && !limit && (
        <div className="load-more">
          <Button
            variant="secondary"
            onClick={() => void query.fetchNextPage()}
            disabled={query.isFetchingNextPage}
          >
            {t('common.loadMore')}
          </Button>
        </div>
      )}
    </>
  );
}

/** Public lists of other people, matched by name or description. */
function ListResults({ q, limit }: { q: string; limit?: number }) {
  const { t, tp } = useI18n();
  const { session } = useSession();
  const query = useQuery({
    queryKey: ['list-search', q, session.user?.id],
    queryFn: () =>
      api<{ items: PublicListHit[] }>(
        '/lists/discover' + (q ? '?' + new URLSearchParams({ q }).toString() : ''),
      ),
  });
  if (query.isPending) return <div className="skeleton skeleton-block" />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const items = query.data.items.slice(0, limit);
  if (!items.length)
    return (
      <EmptyState
        icon={ListIcon}
        title={q ? t('search.noLists') : t('search.noPublicLists')}
        compact
      >
        <p>{t('search.listsText')}</p>
      </EmptyState>
    );
  return (
    <>
      {!q && !limit && <p className="result-count">{t('search.recentLists')}</p>}
      <ul className="list-results">
        {items.map(({ list, owner }) => (
          <li key={list.id}>
            <Link href={'/u/' + owner.username + '/lists?list=' + list.id} className="list-result">
              <span className="list-result-covers" aria-hidden="true">
                {Array.from({ length: 4 }, (_, index) => {
                  const src = tmdbImage(list.covers[index] ?? null, 'w92');
                  return src ? (
                    <img key={index} src={src} alt="" loading="lazy" />
                  ) : (
                    <span key={index} />
                  );
                })}
              </span>
              <span className="list-result-text">
                <strong>{list.name}</strong>
                <span className="muted small">
                  {t('search.listBy', { name: owner.displayName })} ·{' '}
                  {tp('search.listCount', list.count)}
                </span>
                {list.description && (
                  <span className="list-result-description">{list.description}</span>
                )}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
