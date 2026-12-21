'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Bookmark,
  MessagesSquare,
  PenSquare,
  Plus,
  Search,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import {
  type BookDetail,
  type ForumChannelFacets,
  type ForumSort,
  type ForumWindow,
  type MediaDetail,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { DirectoryFilterControls, type DirectoryFilters } from './community-extras';
import { EmptyState, ErrorState } from '../shared/feedback/states';
import { ChannelAvatar } from './channel-avatar';
import { type ChannelSort, useChannels } from './forum-queries';
import { Feed, SortBar } from './forum-feed';
import { useChannelText, ChannelList } from './forum-channel-cards';

export function ForumHome() {
  const { t } = useI18n();
  const { session } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const media = params.get('media') ?? undefined;
  const book = params.get('book') ?? undefined;
  const person = params.get('person') ?? undefined;
  const [sort, setSort] = useState<ForumSort>('hot');
  const [window, setWindow] = useState<ForumWindow>('week');
  const [feed, setFeed] = useState<'all' | 'joined' | 'saved'>('all');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  // Results follow the typing with a short pause, so not every key press is a request.
  useEffect(() => {
    const timer = globalThis.setTimeout(() => setQ(search.trim()), 300);
    return () => globalThis.clearTimeout(timer);
  }, [search]);
  const mine = useChannels('joined', '', !!session.user);
  const popular = useChannels('popular');
  const found = useChannels('popular', q, q.length >= 2);
  const filterLabel = useFilterLabel(media, person, book);
  const feeds: { id: typeof feed; label: string }[] = [
    { id: 'all', label: t('forum.feedAll') },
    { id: 'joined', label: t('forum.feedJoined') },
    { id: 'saved', label: t('forum.feedSaved') },
  ];
  const tabs = !!session.user && !media && !person && !book;
  return (
    <div className="container page forum-page">
      <header className="forum-hero is-compact forum-head">
        <div>
          <h1>{t('forum.title')}</h1>
          <p>{t('forum.tagline')}</p>
        </div>
        <div className="button-row">
          <Button asChild variant="secondary">
            <Link href="/community/create">
              <Plus size={16} /> {t('forum.newChannel')}
            </Link>
          </Button>
          <Button asChild>
            <Link
              href={
                '/community/submit' +
                (media
                  ? '?media=' + media
                  : book
                    ? '?book=' + book
                    : person
                      ? '?person=' + person
                      : '')
              }
            >
              <PenSquare size={16} /> {t('forum.newPost')}
            </Link>
          </Button>
        </div>
      </header>
      <div className="forum-layout">
        <main className="forum-main">
          <form
            className="forum-search is-main"
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              setQ(search.trim());
            }}
          >
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t('fx.search')}
              aria-label={t('fx.search')}
            />
            {search && (
              <button
                type="button"
                className="forum-search-clear"
                aria-label={t('fx.clear')}
                onClick={() => {
                  setSearch('');
                  setQ('');
                }}
              >
                <X size={15} />
              </button>
            )}
          </form>
          {q.length >= 2 && <CommunityMatches q={q} query={found} />}
          {(media || person || book) && (
            <div className="forum-filter">
              <span>{filterLabel}</span>
              <button
                type="button"
                className="text-button"
                onClick={() => router.push('/community')}
              >
                {t('forum.viewAllDiscussions')}
              </button>
            </div>
          )}
          <div className="forum-bar">
            {tabs ? (
              <nav className="forum-tabs" aria-label={t('fx.feeds')}>
                {feeds.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={feed === item.id ? 'page' : undefined}
                    onClick={() => setFeed(item.id)}
                  >
                    {item.id === 'saved' && <Bookmark size={14} aria-hidden="true" />}
                    {item.label}
                  </button>
                ))}
              </nav>
            ) : (
              <h2 className="forum-bar-title">{q ? t('fx.posts', { q }) : t('forum.feedAll')}</h2>
            )}
            <SortBar sort={sort} window={window} onSort={setSort} onWindow={setWindow} />
          </div>
          {q && tabs && <p className="forum-result-note">{t('fx.posts', { q })}</p>}
          <Feed
            params={{ feed, sort, t: window, media, book, person, q: q || undefined }}
            empty={
              <EmptyState
                icon={MessagesSquare}
                title={q ? t('fx.noPosts', { q }) : t('forum.empty')}
              >
                <p>
                  {q
                    ? t('fx.noPostsText')
                    : feed === 'joined'
                      ? t('forum.emptyJoined')
                      : feed === 'saved'
                        ? t('forum.emptySaved')
                        : t('forum.emptyText')}
                </p>
              </EmptyState>
            }
          />
        </main>
        <aside className="forum-side">
          {!session.user && (
            <section className="forum-side-card">
              <p>{t('forum.loginToPost')}</p>
            </section>
          )}
          {!!mine.data?.items.length && (
            <section className="forum-side-card" aria-labelledby="mine-title">
              <h2 id="mine-title">{t('forum.mine')}</h2>
              <ChannelList items={mine.data.items.slice(0, 8)} compact />
            </section>
          )}
          <section className="forum-side-card" aria-labelledby="popular-title">
            <h2 id="popular-title">{t('forum.popular')}</h2>
            {popular.data?.items.length ? (
              <ChannelList items={popular.data.items.slice(0, 8)} compact />
            ) : popular.data ? (
              <p className="muted small">{t('forum.emptyChannels')}</p>
            ) : (
              <div className="skeleton skeleton-block" />
            )}
            <Link href="/community/channels" className="section-link">
              {t('forum.allChannels')}
            </Link>
          </section>
        </aside>
      </div>
    </div>
  );
}

/** Communities matching the search, above the matching posts. */
function CommunityMatches({ q, query }: { q: string; query: ReturnType<typeof useChannels> }) {
  const { t, tp } = useI18n();
  const text = useChannelText();
  const items = query.data?.items ?? [];
  return (
    <section
      className={'community-matches' + (query.isFetching ? ' is-refreshing' : '')}
      aria-labelledby="community-matches-title"
    >
      <div className="community-matches-head">
        <h2 id="community-matches-title">{t('fx.communities')}</h2>
        {items.length > 0 && (
          <Link href={'/community/channels?q=' + encodeURIComponent(q)} className="section-link">
            {t('fx.allResults')}
          </Link>
        )}
      </div>
      {!query.data ? (
        <div className="skeleton community-match-skeleton" />
      ) : items.length ? (
        <ul>
          {items.slice(0, 5).map((channel) => {
            const { description } = text(channel);
            return (
              <li key={channel.slug}>
                <Link href={'/community/c/' + channel.slug} className="community-match">
                  <ChannelAvatar channel={channel} size="md" />
                  <span className="community-match-text">
                    <strong>
                      c/{channel.slug}
                      {channel.official && (
                        <BadgeCheck size={13} aria-label={t('forum.official')} />
                      )}
                    </strong>
                    {description && <span>{description}</span>}
                  </span>
                  <span className="community-match-count">
                    {tp('forum.members', channel.memberCount)}
                    {channel.role ? ' · ' + t('fx.joined') : ''}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted small">{t('fx.noCommunities', { q })}</p>
      )}
    </section>
  );
}
/** "Discussions about <title/book/person>" for the media, book and person filters. */
function useFilterLabel(media?: string, person?: string, book?: string) {
  const { t } = useI18n();
  const books = useBookTitle(book);
  const title = useQuery({
    queryKey: ['forum-filter', 'media', media],
    enabled: !!media,
    queryFn: () => api<MediaDetail>('/catalog/' + media),
  });
  const people = useQuery({
    queryKey: ['forum-filter', 'person', person],
    enabled: !!person,
    queryFn: () => api<{ name: string }>('/people/' + person + '/preview'),
  });
  const name = title.data?.title ?? books ?? people.data?.name;
  return t('forum.discussions') + (name ? ': ' + name : '');
}

/** Title of a catalog book, for filter labels. */
function useBookTitle(book?: string) {
  const { locale } = useI18n();
  const query = useQuery({
    queryKey: ['forum-filter', 'book', book],
    enabled: !!book,
    queryFn: () => api<BookDetail>('/books/' + book),
  });
  const data = query.data;
  return data
    ? (data.translations[locale as keyof typeof data.translations]?.title ?? data.title)
    : undefined;
}

/* ---------- /community/channels ---------- */

const directoryKeys = [
  'focus',
  'kind',
  'tag',
  'access',
  'language',
  'size',
  'media',
  'book',
] as const;
export function ChannelsPage() {
  const { t } = useI18n();
  const { session } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const sortParam = params.get('sort');
  const sort: ChannelSort =
    sortParam === 'new' || sortParam === 'active' || (sortParam === 'joined' && session.user)
      ? sortParam
      : 'popular';
  const filters = Object.fromEntries(
    directoryKeys.map((key) => [key, params.get(key) ?? '']),
  ) as DirectoryFilters;
  const [search, setSearch] = useState(params.get('q') ?? '');
  const [q, setQ] = useState(params.get('q') ?? '');
  const [filtersOpen, setFiltersOpen] = useState(false);
  function update(next: Record<string, string>) {
    const value = new URLSearchParams(params.toString());
    for (const [key, item] of Object.entries(next)) {
      if (item) value.set(key, item);
      else value.delete(key);
    }
    const query = value.toString();
    router.replace(path + (query ? '?' + query : ''), { scroll: false });
  }
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQ(search.trim());
      if (search.trim() !== (params.get('q') ?? '')) update({ q: search.trim() });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);
  const query = useChannels(sort, q, true, filters);
  const facets = useQuery({
    queryKey: ['forum', 'channel-facets'],
    queryFn: () => api<ForumChannelFacets>('/community/channels/facets'),
  });
  const media = useQuery({
    queryKey: ['forum', 'media-title', filters.media],
    enabled: !!filters.media,
    queryFn: () => api<MediaDetail>('/catalog/' + filters.media),
  });
  const bookTitle = useBookTitle(filters.book || undefined);
  const active = directoryKeys.filter((key) => !!filters[key]).length;
  const controls = (prefix: string) => (
    <DirectoryFilterControls
      filters={filters}
      facets={facets.data}
      update={(next) => update(next as Record<string, string>)}
      idPrefix={prefix}
    />
  );
  return (
    <div className="container page forum-page directory-page">
      <header className="forum-hero is-compact">
        <div>
          <h1>{t('forum.allChannels')}</h1>
          <p>{t('forum.tagline')}</p>
        </div>
        <Button asChild>
          <Link href="/community/create">
            <Plus size={16} /> {t('forum.newChannel')}
          </Link>
        </Button>
      </header>
      <div className="directory-layout">
        <aside className="directory-side" aria-label={t('cm.filters')}>
          {controls('side')}
        </aside>
        <div className="directory-main">
          <div className="forum-toolbar">
            <div className="forum-sorts" role="group" aria-label={t('cm.sort')}>
              {(
                [
                  ['popular', 'cm.sortPopular'],
                  ['active', 'cm.sortActive'],
                  ['new', 'forum.sortNew'],
                  ...(session.user ? ([['joined', 'cm.sortJoined']] as const) : []),
                ] as const
              ).map(([value, key]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={sort === value}
                  onClick={() => update({ sort: value === 'popular' ? '' : value })}
                >
                  {t(key)}
                </button>
              ))}
            </div>
            <label className="forum-search">
              <Search size={15} aria-hidden="true" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t('forum.searchChannels')}
                aria-label={t('forum.searchChannels')}
              />
            </label>
            <Button
              variant="secondary"
              size="sm"
              className="directory-filter-button"
              onClick={() => setFiltersOpen(true)}
            >
              <SlidersHorizontal size={15} /> {t('cm.filters')}
              {active ? ' (' + active + ')' : ''}
            </Button>
          </div>
          {active > 0 && (
            <div className="active-filters">
              {filters.media && (
                <span className="chip">
                  {t('cm.filterMedia', { title: media.data?.title ?? '…' })}
                </span>
              )}
              {filters.book && (
                <span className="chip">{t('cm.filterMedia', { title: bookTitle ?? '…' })}</span>
              )}
              {filters.focus && (
                <span className="chip">
                  {t(filters.focus === 'books' ? 'cm.focus.BOOKS' : 'cm.focus.SCREEN')}
                </span>
              )}
              {filters.kind && (
                <span className="chip">{t(('cm.kind.' + filters.kind) as MessageKey)}</span>
              )}
              {filters.tag && <span className="chip">#{filters.tag}</span>}
              {filters.access && (
                <span className="chip">
                  {t(filters.access === 'open' ? 'cm.filterOpen' : 'cm.filterClosed')}
                </span>
              )}
              {filters.language && (
                <span className="chip">{t(('cm.lang.' + filters.language) as MessageKey)}</span>
              )}
              {filters.size && (
                <span className="chip">
                  {t(
                    filters.size === 'small'
                      ? 'cm.sizeSmall'
                      : filters.size === 'medium'
                        ? 'cm.sizeMedium'
                        : 'cm.sizeLarge',
                  )}
                </span>
              )}
              <button
                type="button"
                className="text-button"
                onClick={() => update(Object.fromEntries(directoryKeys.map((key) => [key, ''])))}
              >
                <X size={14} /> {t('lib.resetFilters')}
              </button>
            </div>
          )}
          {query.error ? (
            <ErrorState error={query.error} onRetry={() => void query.refetch()} />
          ) : !query.data ? (
            <div className="skeleton skeleton-block" />
          ) : query.data.items.length ? (
            <section className="panel">
              <ChannelList items={query.data.items} />
            </section>
          ) : (
            <EmptyState
              icon={Users}
              title={active || q ? t('cm.noMatch') : t('forum.emptyChannels')}
            >
              {(filters.media || filters.book) && <p>{t('cm.noMatchMedia')}</p>}
              <Button asChild>
                <Link href="/community/create">{t('forum.newChannel')}</Link>
              </Button>
            </EmptyState>
          )}
        </div>
      </div>
      <Dialog open={filtersOpen} onOpenChange={setFiltersOpen} title={t('cm.filters')} size="sm">
        <div className="dialog-filters">
          {controls('sheet')}
          <Button onClick={() => setFiltersOpen(false)}>{t('common.done')}</Button>
        </div>
      </Dialog>
    </div>
  );
}
