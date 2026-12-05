'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  BadgeCheck,
  BarChart3,
  Bookmark,
  CalendarDays,
  Flag,
  MessagesSquare,
  PenSquare,
  Pipette,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { Button, Dialog, Select } from '@filmary/ui';
import {
  accentColor,
  FORUM_POLL_OPTIONS_MAX,
  FORUM_REFERENCES_MAX,
  forumWindows,
  postFlairs,
  type CommunityAccent,
  type ChannelIcon as ChannelIconKey,
  type ForumChannel,
  type ForumChannelDetail,
  type ForumChannelFacets,
  type ForumPostDetail,
  type ForumPostPage,
  type ForumReference,
  type ForumReport,
  type ForumSort,
  type ForumWindow,
  type MediaDetail,
  type PostFlair,
} from '@filmary/contracts';
import { api, ApiError } from '../lib/api';
import { useI18n, type MessageKey } from '../i18n';
import { useSession } from './providers';
import { Avatar } from './media';
import { Markdown } from './markdown';
import { useToast } from './toast';
import { FormBack, FormCancel, useLeaveGuard } from './form-exit';
import { ShareButton } from './share';
import { isOfficialSlug, officialSlugs } from '../lib/community';
import {
  ChannelFeedGate,
  CommunityBadges,
  CommunityMetaFields,
  DirectoryFilterControls,
  emptyMeta,
  JoinControl,
  MembersButton,
  metaOf,
  type CommunityMeta,
  type DirectoryFilters,
} from './community-extras';
import { EmptyState, ErrorState, LoginPrompt } from './states';
import { ProfileShell } from './profile';
import { ChannelAvatar, ChannelIconPicker } from './channel-avatar';
import { ImageUpload } from './image-upload';
import {
  FlairChip,
  ForumComposer,
  PostCard,
  ReferenceChips,
  ReferencePicker,
  referenceInput,
  threadHref,
  useForum,
} from './forum-shared';
import { accentProps } from '../lib/community-accent';

/* ---------- queries ---------- */

type FeedParams = {
  community?: string;
  feed?: 'all' | 'joined' | 'saved';
  sort: ForumSort;
  t?: ForumWindow;
  media?: string;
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
type ChannelSort = 'popular' | 'new' | 'active' | 'joined';
function useChannels(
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
function useOfficialMatches(q: string) {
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

/* ---------- feed ---------- */

const sorts: { id: ForumSort; key: MessageKey }[] = [
  { id: 'hot', key: 'forum.sortHot' },
  { id: 'new', key: 'forum.sortNew' },
  { id: 'top', key: 'forum.sortTop' },
  { id: 'active', key: 'forum.sortActive' },
];
function SortBar({
  sort,
  window,
  onSort,
  onWindow,
  children,
}: {
  sort: ForumSort;
  window: ForumWindow;
  onSort: (value: ForumSort) => void;
  onWindow: (value: ForumWindow) => void;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="forum-toolbar">
      <div className="forum-sorts" role="group" aria-label={t('forum.sortHot')}>
        {sorts.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={sort === item.id}
            onClick={() => onSort(item.id)}
          >
            {t(item.key)}
          </button>
        ))}
      </div>
      {sort === 'top' && (
        <div className="forum-window">
          <Select
            label={t('forum.sortTop')}
            value={window}
            onValueChange={(value) => onWindow(value as ForumWindow)}
            options={forumWindows.map((item) => ({
              value: item,
              label: t(('forum.window' + item[0]!.toUpperCase() + item.slice(1)) as MessageKey),
            }))}
          />
        </div>
      )}
      {children}
    </div>
  );
}
function Feed({
  params,
  empty,
  showCommunity = true,
}: {
  params: FeedParams;
  empty: ReactNode;
  showCommunity?: boolean;
}) {
  const { t } = useI18n();
  const query = usePosts(params);
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data)
    return (
      <div className="post-list" aria-busy="true">
        {[0, 1, 2].map((index) => (
          <div key={index} className="skeleton post-skeleton" />
        ))}
      </div>
    );
  if (!items.length) return <>{empty}</>;
  return (
    <>
      <div className="post-list">
        {items.map((post) => (
          <PostCard key={post.id} post={post} showCommunity={showCommunity} />
        ))}
      </div>
      {query.hasNextPage && (
        <div className="forum-more">
          <Button
            variant="secondary"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {t('forum.loadMore')}
          </Button>
        </div>
      )}
    </>
  );
}

/** Name, description and rules in the viewer's language for official communities. */
export function useChannelText() {
  const { t } = useI18n();
  return (
    channel: Pick<ForumChannel, 'slug' | 'name' | 'description' | 'official'> & {
      rules?: string | null;
    },
  ) => {
    if (!channel.official || !isOfficialSlug(channel.slug))
      return { name: channel.name, description: channel.description, rules: channel.rules ?? null };
    const key = channel.slug;
    return {
      name: t(('forum.sys.' + key + '.name') as MessageKey),
      description: t(('forum.sys.' + key + '.description') as MessageKey),
      rules: channel.rules || t('forum.sys.rules'),
    };
  };
}

function OfficialBadge() {
  const { t } = useI18n();
  return (
    <span className="channel-official" title={t('forum.officialHint')}>
      <BadgeCheck size={14} aria-hidden="true" />
      {t('forum.official')}
    </span>
  );
}

function ChannelList({ items, compact = false }: { items: ForumChannel[]; compact?: boolean }) {
  const { tp } = useI18n();
  const text = useChannelText();
  return (
    <ul className={'channel-list' + (compact ? ' is-compact' : '')}>
      {items.map((channel) => {
        const { name, description } = text(channel);
        return (
          <li key={channel.slug} {...accentProps(channel.accent)}>
            <Link href={'/community/c/' + channel.slug} className="channel-row">
              <ChannelIcon channel={channel} />
              <span className="channel-row-text">
                <strong>
                  c/{channel.slug}
                  {channel.official && <BadgeCheck size={13} aria-hidden="true" />}
                </strong>
                <span>{compact ? tp('forum.members', channel.memberCount) : name}</span>
              </span>
              {!compact && (
                <span className="channel-row-count">
                  {tp('forum.members', channel.memberCount)}
                </span>
              )}
            </Link>
            {!compact && description && <p className="channel-row-desc">{description}</p>}
            {!compact && <CommunityBadges channel={channel} />}
          </li>
        );
      })}
    </ul>
  );
}
function ChannelIcon({ channel, large = false }: { channel: ForumChannel; large?: boolean }) {
  return <ChannelAvatar channel={channel} size={large ? 'lg' : 'md'} />;
}

/* ---------- /community ---------- */

export function ForumHome() {
  const { t } = useI18n();
  const { session } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const media = params.get('media') ?? undefined;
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
  const filterLabel = useFilterLabel(media, person);
  const feeds: { id: typeof feed; label: string }[] = [
    { id: 'all', label: t('forum.feedAll') },
    { id: 'joined', label: t('forum.feedJoined') },
    { id: 'saved', label: t('forum.feedSaved') },
  ];
  const tabs = !!session.user && !media && !person;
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
                (media ? '?media=' + media : person ? '?person=' + person : '')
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
          {(media || person) && (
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
            params={{ feed, sort, t: window, media, person, q: q || undefined }}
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
/** "Discussions about <title/person>" for the media and person filters. */
function useFilterLabel(media?: string, person?: string) {
  const { t } = useI18n();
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
  const name = title.data?.title ?? people.data?.name;
  return t('forum.discussions') + (name ? ': ' + name : '');
}

/* ---------- /community/channels ---------- */

const directoryKeys = ['kind', 'tag', 'access', 'language', 'size', 'media'] as const;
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
              {filters.media && <p>{t('cm.noMatchMedia')}</p>}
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

/* ---------- /community/c/[slug] ---------- */

export function ChannelAbout({ channel }: { channel: ForumChannelDetail }) {
  const { t, tp, f } = useI18n();
  const { description, rules } = useChannelText()(channel);
  return (
    <>
      <section className="panel forum-side-card" aria-labelledby="about-title">
        <h2 id="about-title">{t('forum.about')}</h2>
        {channel.official && <OfficialBadge />}
        {description && <p className="channel-desc">{description}</p>}
        {channel.references.length > 0 && <ReferenceChips items={channel.references} large />}
        <dl className="channel-stats">
          <div>
            <dt>{tp('forum.members', channel.memberCount)}</dt>
            <dd>{f.number(channel.memberCount)}</dd>
          </div>
          <div>
            <dt>{tp('forum.posts', channel.postCount)}</dt>
            <dd>{f.number(channel.postCount)}</dd>
          </div>
        </dl>
        <p className="muted small channel-created">
          <CalendarDays size={14} aria-hidden="true" />{' '}
          {t('forum.created', { date: f.date(channel.createdAt) ?? '' })}
        </p>
      </section>
      <section className="panel forum-side-card" aria-labelledby="rules-title">
        <h2 id="rules-title">{t('forum.rules')}</h2>
        {rules && <Markdown text={rules} className="channel-rules" />}
        <p className="muted small channel-guidelines">
          {t('guidelines.forumHint')}{' '}
          <Link href="/guidelines" className="text-link">
            {t('guidelines.title')}
          </Link>
        </p>
      </section>
      <section className="panel forum-side-card" aria-labelledby="mods-title">
        <h2 id="mods-title">{t('forum.moderators')}</h2>
        {channel.official && !channel.moderators.length && (
          <p className="muted small">{t('forum.officialModeration')}</p>
        )}
        <ul className="mod-list">
          {channel.moderators.map((mod) => (
            <li key={mod.username}>
              <Link href={'/u/' + mod.username}>
                <Avatar name={mod.displayName} src={mod.avatarUrl} size="sm" />
                <span>{mod.displayName}</span>
              </Link>
              <span className="chip chip-soft">
                {mod.role === 'OWNER' ? t('forum.ownerTag') : t('forum.modTag')}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function ChannelSettings({ channel }: { channel: ForumChannelDetail }) {
  const { t, error } = useI18n();
  const send = useForum();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    name: channel.name,
    description: channel.description,
    rules: channel.rules,
    accent: channel.accent,
    icon: channel.icon,
  });
  const [meta, setMeta] = useState<CommunityMeta>(() => metaOf(channel));
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <Settings2 size={15} /> {t('forum.settings')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title={t('forum.settings')} size="lg">
        <form
          className="forum-form"
          onSubmit={(event) => {
            event.preventDefault();
            setBusy(true);
            void send('/channels/' + channel.slug, 'PATCH', {
              ...form,
              kind: meta.kind,
              tags: meta.tags,
              language: meta.language,
              references: meta.references.map(referenceInput),
              ...(channel.canManage
                ? {
                    access: meta.access,
                    ...(meta.access === 'PASSWORD' && meta.password
                      ? { password: meta.password }
                      : {}),
                  }
                : {}),
            })
              .then(() => {
                toast(t('forum.saved'));
                setOpen(false);
              })
              .catch((failure: unknown) => toast(error(failure), 'error'))
              .finally(() => setBusy(false));
          }}
        >
          <ChannelFields
            form={form}
            onChange={setForm}
            picture={
              <ImageUpload
                kind="avatar"
                current={channel.image}
                label={t('forum.fieldImage')}
                hint={t('forum.pictureHint')}
                savedMessage={t('forum.imageSaved')}
                onUpload={(blob) => send('/channels/' + channel.slug + '/image', 'PUT', blob)}
                onRemove={() => send('/channels/' + channel.slug + '/image', 'DELETE')}
              />
            }
          />
          <CommunityMetaFields
            value={meta}
            onChange={setMeta}
            canManage={channel.canManage}
            hasPassword={channel.access === 'PASSWORD'}
          />
          <div className="button-row end">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={busy}>
              {t('common.save')}
            </Button>
          </div>
        </form>
        {channel.role === 'OWNER' && !channel.official && <DeleteChannel channel={channel} />}
      </Dialog>
    </>
  );
}
function DeleteChannel({ channel }: { channel: ForumChannelDetail }) {
  const { t, error } = useI18n();
  const send = useForum();
  const toast = useToast();
  const router = useRouter();
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <section className="danger-zone" aria-labelledby="danger-title">
      <h3 id="danger-title">{t('forum.dangerZone')}</h3>
      <p>{t('forum.deleteChannelText')}</p>
      <div className="danger-row">
        <input
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          placeholder={channel.slug}
          aria-label={t('forum.fieldSlug')}
          autoComplete="off"
        />
        <Button
          variant="danger"
          disabled={busy || confirm.trim().toLowerCase() !== channel.slug}
          onClick={() => {
            setBusy(true);
            void send('/channels/' + channel.slug, 'DELETE', {
              confirm: confirm.trim().toLowerCase(),
            })
              .then(() => {
                toast(t('forum.channelDeleted'));
                router.push('/community');
              })
              .catch((failure: unknown) => {
                toast(error(failure), 'error');
                setBusy(false);
              });
          }}
        >
          <Trash2 size={15} /> {t('forum.deleteChannel')}
        </Button>
      </div>
    </section>
  );
}

export function ChannelPage({ slug }: { slug: string }) {
  const { t, tp } = useI18n();
  const text = useChannelText();
  const manage = useSearchParams().get('manage');
  const query = useChannel(slug);
  const [sort, setSort] = useState<ForumSort>('hot');
  const [window, setWindow] = useState<ForumWindow>('week');
  if (query.error)
    return (
      <div className="container page">
        {query.error instanceof ApiError && query.error.status === 404 ? (
          <EmptyState icon={Users} title={t('forum.notFound')}>
            <Button asChild variant="secondary">
              <Link href="/community/channels">{t('forum.allChannels')}</Link>
            </Button>
          </EmptyState>
        ) : (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        )}
      </div>
    );
  if (!query.data)
    return (
      <div className="container page">
        <div className="skeleton skeleton-block" />
      </div>
    );
  const channel = query.data;
  return (
    <div className="forum-channel" {...accentProps(channel.accent)}>
      <div className="channel-banner" aria-hidden="true" />
      <div className="container channel-head">
        <ChannelIcon channel={channel} large />
        <div className="channel-title">
          <h1>
            {text(channel).name}
            {channel.official && <OfficialBadge />}
          </h1>
          <p>
            c/{channel.slug} · {tp('forum.members', channel.memberCount)}
          </p>
          <CommunityBadges channel={channel} max={6} />
        </div>
        <div className="channel-actions">
          {!channel.locked && !channel.ban && (channel.access === 'OPEN' || channel.role) && (
            <Button asChild variant="secondary">
              <Link href={'/community/submit?c=' + channel.slug}>
                <PenSquare size={16} /> {t('forum.newPost')}
              </Link>
            </Button>
          )}
          <JoinControl channel={channel} />
          <ShareButton
            kind="community"
            target={channel.slug}
            title={text(channel).name}
            path={'/community/c/' + channel.slug}
            compact
          />
          {!channel.locked && (
            <MembersButton
              channel={channel}
              initialTab={
                channel.canModerate && manage === 'requests'
                  ? 'requests'
                  : channel.canModerate && manage === 'log'
                    ? 'log'
                    : channel.canModerate && manage === 'bans'
                      ? 'bans'
                      : manage === 'members'
                        ? 'members'
                        : undefined
              }
            />
          )}
          {channel.canModerate && <ChannelSettings channel={channel} />}
          {channel.canModerate && !!channel.openReports && (
            <Button asChild variant="ghost" size="sm">
              <Link href="/community/reports">
                <Flag size={15} /> {tp('forum.openReports', channel.openReports)}
              </Link>
            </Button>
          )}
        </div>
      </div>
      <div className="container page forum-layout">
        <main className="forum-main">
          <ChannelFeedGate channel={channel}>
            <SortBar sort={sort} window={window} onSort={setSort} onWindow={setWindow} />
            <Feed
              params={{ community: channel.slug, sort, t: window }}
              showCommunity={false}
              empty={
                <EmptyState icon={MessagesSquare} title={t('forum.empty')}>
                  <p>{t('forum.emptyText')}</p>
                  {!channel.ban && (
                    <Button asChild>
                      <Link href={'/community/submit?c=' + channel.slug}>{t('forum.newPost')}</Link>
                    </Button>
                  )}
                </EmptyState>
              }
            />
          </ChannelFeedGate>
        </main>
        <aside className="forum-side">
          <ChannelAbout channel={channel} />
        </aside>
      </div>
    </div>
  );
}

/* ---------- create channel ---------- */

type ChannelForm = {
  name: string;
  description: string;
  rules: string;
  accent: CommunityAccent;
  icon: ChannelIconKey;
};
function ChannelFields({
  form,
  onChange,
  picture,
}: {
  form: ChannelForm;
  onChange: (form: ChannelForm) => void;
  /** Upload field for an own picture, shown above the icon choice. */
  picture: ReactNode;
}) {
  const { t } = useI18n();
  const custom = form.accent.startsWith('#');
  // Remembers the own colour while trying the palette, so it is not lost on the way back.
  const [lastCustom, setLastCustom] = useState<CommunityAccent>(custom ? form.accent : '#2f9e8f');
  return (
    <>
      <div className="field">
        <label htmlFor="channel-name">{t('forum.fieldName')}</label>
        <input
          id="channel-name"
          value={form.name}
          maxLength={60}
          required
          minLength={3}
          onChange={(event) => onChange({ ...form, name: event.target.value })}
        />
      </div>
      <div className="field">
        <label htmlFor="channel-description">{t('forum.fieldDescription')}</label>
        <textarea
          id="channel-description"
          value={form.description}
          maxLength={500}
          rows={3}
          onChange={(event) => onChange({ ...form, description: event.target.value })}
        />
      </div>
      <div className="field">
        <label htmlFor="channel-rules">
          {t('forum.fieldRules')} <span className="muted">({t('forum.optional')})</span>
        </label>
        <textarea
          id="channel-rules"
          value={form.rules}
          maxLength={3000}
          rows={4}
          placeholder="1. …"
          onChange={(event) => onChange({ ...form, rules: event.target.value })}
        />
      </div>
      <fieldset className="field">
        <legend className="field-label">{t('forum.fieldAccent')}</legend>
        <div className="accent-swatches">
          {accentColor.options.map((color) => (
            <label key={color} className="accent-swatch" data-accent={color}>
              <input
                type="radio"
                name="channel-accent"
                value={color}
                checked={form.accent === color}
                onChange={() => onChange({ ...form, accent: color })}
              />
              <span aria-hidden="true" />
              <span className="sr-only">{color}</span>
            </label>
          ))}
          <label
            className={'accent-swatch is-custom' + (custom ? ' is-on' : '')}
            title={t('forum.customAccent')}
            {...(custom ? accentProps(form.accent) : {})}
          >
            <input
              type="color"
              value={custom ? form.accent : lastCustom}
              aria-label={t('forum.customAccent')}
              // Opening the picker already selects the own colour, even if it stays unchanged.
              onClick={() => {
                if (!custom) onChange({ ...form, accent: lastCustom });
              }}
              onChange={(event) => {
                const value = event.target.value.toLowerCase() as CommunityAccent;
                setLastCustom(value);
                onChange({ ...form, accent: value });
              }}
            />
            <Pipette size={16} aria-hidden="true" />
          </label>
        </div>
        {custom && (
          <p className="caption accent-custom-note">
            <span className="accent-custom-chip" {...accentProps(form.accent)} />
            {t('forum.customAccentHint', { value: form.accent.toUpperCase() })}
          </p>
        )}
      </fieldset>
      {picture}
      <ChannelIconPicker
        value={form.icon}
        accent={form.accent}
        onChange={(icon) => onChange({ ...form, icon })}
      />
    </>
  );
}

export function CreateChannelPage() {
  const { t, error } = useI18n();
  const { session, loading } = useSession();
  const send = useForum();
  const toast = useToast();
  const router = useRouter();
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [form, setForm] = useState<ChannelForm>({
    name: '',
    description: '',
    rules: '',
    accent: 'violet',
    icon: 'clapperboard',
  });
  const [meta, setMeta] = useState<CommunityMeta>(emptyMeta);
  const [busy, setBusy] = useState(false);
  // A picture chosen before the community exists is uploaded right after it was created.
  const [picture, setPicture] = useState<Blob | null>(null);
  const preview = useMemo(() => (picture ? URL.createObjectURL(picture) : null), [picture]);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  const suggested = form.name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  const value = slugTouched ? slug : suggested;
  const dirty =
    !busy &&
    !!(
      form.name.trim() ||
      form.description.trim() ||
      form.rules.trim() ||
      meta.references.length ||
      meta.tags.length ||
      picture ||
      (slugTouched && slug)
    );
  useLeaveGuard(dirty);
  if (loading)
    return (
      <div className="container page">
        <div className="skeleton skeleton-block" />
      </div>
    );
  if (!session.user)
    return (
      <div className="container page narrow">
        <LoginPrompt
          title={t('forum.newChannel')}
          text={t('forum.loginToPost')}
          returnTo="/community/create"
        />
      </div>
    );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    void send<ForumChannelDetail>('/channels', 'POST', {
      slug: value,
      ...form,
      kind: meta.kind,
      tags: meta.tags,
      language: meta.language,
      access: meta.access,
      references: meta.references.map(referenceInput),
      ...(meta.access === 'PASSWORD' ? { password: meta.password } : {}),
    })
      .then(async (channel) => {
        if (picture)
          await send('/channels/' + channel.slug + '/image', 'PUT', picture).catch(
            (failure: unknown) => toast(error(failure), 'error'),
          );
        toast(t('forum.channelCreated'));
        router.push('/community/c/' + channel.slug);
      })
      .catch((failure: unknown) => {
        toast(error(failure), 'error');
        setBusy(false);
      });
  };
  return (
    <div className="container page narrow">
      <FormBack href="/community/channels" label={t('form.backChannels')} dirty={dirty} />
      <header className="forum-hero is-compact">
        <div>
          <h1>{t('forum.newChannel')}</h1>
          <p>{t('forum.createIntro')}</p>
        </div>
      </header>
      <form className="panel forum-form" onSubmit={submit}>
        <ChannelFields
          form={form}
          onChange={setForm}
          picture={
            <ImageUpload
              kind="avatar"
              current={preview}
              label={t('forum.fieldImage')}
              hint={t('forum.pictureHint')}
              savedMessage={t('forum.imagePicked')}
              onUpload={async (blob) => setPicture(blob)}
              onRemove={async () => setPicture(null)}
            />
          }
        />
        <div className="field">
          <label htmlFor="channel-slug">{t('forum.fieldSlug')}</label>
          <div className="slug-input">
            <span aria-hidden="true">c/</span>
            <input
              id="channel-slug"
              value={value}
              maxLength={24}
              required
              pattern="[a-z0-9][a-z0-9_]{2,23}"
              aria-describedby="slug-hint"
              onChange={(event) => {
                setSlugTouched(true);
                setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''));
              }}
            />
          </div>
          <p className="field-hint" id="slug-hint">
            {t('forum.slugHint')}
          </p>
        </div>
        <CommunityMetaFields value={meta} onChange={setMeta} canManage />
        <div className="button-row end">
          <FormCancel href="/community/channels" dirty={dirty} />
          <Button type="submit" disabled={busy || value.length < 3 || form.name.trim().length < 3}>
            {t('forum.create')}
          </Button>
        </div>
      </form>
    </div>
  );
}

/* ---------- submit post ---------- */

export function SubmitPage() {
  const { t, error } = useI18n();
  const { session, loading } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const send = useForum();
  const toast = useToast();
  const mine = useChannels('joined', '', !!session.user);
  const popular = useChannels('popular');
  const [community, setCommunity] = useState(params.get('c') ?? '');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [flair, setFlair] = useState<PostFlair>('DISCUSSION');
  const [spoiler, setSpoiler] = useState(false);
  const [references, setReferences] = useState<ForumReference[]>([]);
  const [poll, setPoll] = useState<{ options: string[]; days: 1 | 3 | 7 | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const mediaParam = params.get('media');
  const personParam = params.get('person');
  // A discussion started from a title or person page is linked to it from the start.
  const prefill = useQuery({
    queryKey: ['forum-prefill', mediaParam, personParam],
    enabled: !!(mediaParam || personParam),
    queryFn: async (): Promise<ForumReference | null> => {
      if (mediaParam) {
        const media = await api<MediaDetail>('/catalog/' + mediaParam);
        return {
          kind: 'media',
          media: {
            id: media.id,
            type: media.type,
            title: media.title,
            posterPath: media.posterPath,
            releaseDate: media.releaseDate,
          },
          until: null,
        };
      }
      const person = await api<{ id: number; name: string; profilePath: string | null }>(
        '/people/' + personParam + '/preview',
      );
      return {
        kind: 'person',
        person: { id: String(person.id), name: person.name, profilePath: person.profilePath },
      };
    },
  });
  useEffect(() => {
    if (prefill.data) setReferences((list) => (list.length ? list : [prefill.data!]));
  }, [prefill.data]);
  // Where "back" and "cancel" lead: the community, title or person the post was started from.
  const origin = params.get('c');
  const exitHref = origin
    ? '/community/c/' + origin
    : mediaParam
      ? '/media/' + mediaParam
      : personParam
        ? '/person/' + personParam
        : '/community';
  const exitLabel = origin
    ? 'c/' + origin
    : mediaParam
      ? t('form.backTitle')
      : personParam
        ? t('form.backPerson')
        : t('form.backCommunity');
  const dirty =
    !busy &&
    !!(
      title.trim() ||
      body.trim() ||
      poll ||
      spoiler ||
      references.length > (prefill.data ? 1 : 0)
    );
  useLeaveGuard(dirty);
  const options = useMemo(() => {
    const seen = new Set<string>();
    return [...(mine.data?.items ?? []), ...(popular.data?.items ?? [])]
      .filter((item) => !seen.has(item.slug) && seen.add(item.slug))
      .map((item) => ({ value: item.slug, label: 'c/' + item.slug }));
  }, [mine.data, popular.data]);
  // Default: the first own community, otherwise the official "General" community.
  useEffect(() => {
    if (community || !popular.data || (session.user && !mine.data)) return;
    const fallback = options.some((item) => item.value === 'general')
      ? 'general'
      : options[0]?.value;
    const first = mine.data?.items[0]?.slug ?? fallback;
    if (first) setCommunity(first);
  }, [community, options, mine.data, popular.data, session.user]);
  if (loading)
    return (
      <div className="container page">
        <div className="skeleton skeleton-block" />
      </div>
    );
  if (!session.user)
    return (
      <div className="container page narrow">
        <LoginPrompt
          title={t('forum.newPost')}
          text={t('forum.loginToPost')}
          returnTo={'/community/submit' + (params.toString() ? '?' + params : '')}
        />
      </div>
    );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    void send<ForumPostDetail>('/posts', 'POST', {
      community,
      title,
      body,
      flair,
      spoiler,
      references: references.map(referenceInput),
      ...(poll
        ? { poll: { options: poll.options.map((item) => item.trim()), days: poll.days } }
        : {}),
    })
      .then((post) => {
        toast(t('forum.posted'));
        router.push(threadHref(post));
      })
      .catch((failure: unknown) => {
        toast(error(failure), 'error');
        setBusy(false);
      });
  };
  return (
    <div className="container page narrow">
      <FormBack href={exitHref} label={exitLabel} dirty={dirty} />
      <header className="forum-hero is-compact">
        <div>
          <h1>{t('forum.newPost')}</h1>
          <p>{t('forum.submitIntro')}</p>
        </div>
      </header>
      {popular.data && !options.length ? (
        <EmptyState icon={Users} title={t('forum.emptyChannels')}>
          <Button asChild>
            <Link href="/community/create">{t('forum.newChannel')}</Link>
          </Button>
        </EmptyState>
      ) : (
        <form className="panel forum-form" onSubmit={submit}>
          <div className="field">
            <span className="field-label">{t('forum.fieldCommunity')}</span>
            <Select
              label={t('forum.fieldCommunity')}
              value={community}
              onValueChange={setCommunity}
              placeholder={t('forum.chooseCommunity')}
              options={
                community && !options.some((option) => option.value === community)
                  ? [{ value: community, label: 'c/' + community }, ...options]
                  : options
              }
            />
          </div>
          <div className="field">
            <label htmlFor="post-title">{t('forum.fieldTitle')}</label>
            <input
              id="post-title"
              value={title}
              required
              minLength={3}
              maxLength={200}
              onChange={(event) => setTitle(event.target.value)}
            />
            <p className="field-hint counter">{title.length}/200</p>
          </div>
          <fieldset className="field">
            <legend className="field-label">{t('forum.fieldFlair')}</legend>
            <div className="flair-picker">
              {postFlairs.map((item) => (
                <label key={item} className={'flair-option' + (flair === item ? ' is-on' : '')}>
                  <input
                    type="radio"
                    name="flair"
                    value={item}
                    checked={flair === item}
                    onChange={() => setFlair(item)}
                  />
                  <FlairChip flair={item} />
                </label>
              ))}
            </div>
          </fieldset>
          <div className="field">
            <span className="field-label">
              {t('forum.fieldBody')} <span className="muted">({t('forum.optional')})</span>
            </span>
            <ForumComposer
              value={body}
              onChange={setBody}
              placeholder={t('forum.commentPlaceholder')}
              max={20000}
              rows={10}
              label={t('forum.fieldBody')}
            />
          </div>
          <div className="field">
            <span className="field-label">{t('forum.fieldReferences')}</span>
            <ReferencePicker
              value={references}
              onChange={setReferences}
              max={FORUM_REFERENCES_MAX}
              spoilerMarks
            />
            <p className="field-hint">{t('forum.referencesHint')}</p>
          </div>
          <PollEditor value={poll} onChange={setPoll} />
          <label className="switch-row">
            <span>{t('forum.fieldSpoiler')}</span>
            <input
              role="switch"
              type="checkbox"
              checked={spoiler}
              onChange={(event) => setSpoiler(event.target.checked)}
            />
            <span className="switch-track" aria-hidden="true" />
          </label>
          <div className="button-row end">
            <FormCancel href={exitHref} dirty={dirty} />
            <Button
              type="submit"
              disabled={
                busy ||
                !community ||
                title.trim().length < 3 ||
                (!!poll && poll.options.filter((item) => item.trim()).length < poll.options.length)
              }
            >
              {busy ? t('forum.publishing') : t('forum.publish')}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

/* ---------- moderation queue ---------- */

export function ForumReports() {
  const { t, f, error } = useI18n();
  const { session } = useSession();
  const send = useForum();
  const toast = useToast();
  const query = useQuery({
    queryKey: ['forum', 'reports', session.user?.id ?? null],
    enabled: !!session.user,
    queryFn: () => api<{ items: ForumReport[] }>('/community/reports'),
  });
  if (!session.user)
    return (
      <div className="container page narrow">
        <LoginPrompt
          title={t('forum.queueTitle')}
          text={t('forum.queueText')}
          returnTo="/community/reports"
        />
      </div>
    );
  const act = (report: ForumReport, action: 'remove' | 'dismiss') =>
    void send('/reports/' + report.id, 'POST', { action }).catch((failure: unknown) =>
      toast(error(failure), 'error'),
    );
  return (
    <div className="container page narrow">
      <header className="forum-hero is-compact">
        <div>
          <h1>{t('forum.queueTitle')}</h1>
          <p>{t('forum.queueText')}</p>
        </div>
      </header>
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <div className="skeleton skeleton-block" />
      ) : query.data.items.length ? (
        <ul className="report-list">
          {query.data.items.map((report) => (
            <li key={report.id} className="panel">
              <div className="report-head">
                <Link href={'/community/c/' + report.community.slug}>
                  c/{report.community.slug}
                </Link>
                <span className="muted small">
                  {t('forum.reportedBy', { name: report.reporter.displayName })} ·{' '}
                  {f.relative(report.createdAt)}
                </span>
              </div>
              <p className="report-reason">„{report.reason}“</p>
              <Link
                href={
                  '/community/c/' +
                  report.community.slug +
                  '/' +
                  report.target.postId +
                  (report.target.kind === 'comment' ? '?comment=' + report.target.commentId : '')
                }
                className="report-target"
              >
                <strong>{report.target.title}</strong>
                {report.target.excerpt && <span>{report.target.excerpt}</span>}
              </Link>
              <div className="button-row">
                <Button size="sm" variant="danger" onClick={() => act(report, 'remove')}>
                  {t('forum.queueRemove')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => act(report, 'dismiss')}>
                  {t('forum.queueDismiss')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={ShieldCheck} title={t('forum.queueEmpty')} />
      )}
    </div>
  );
}

type PollDraft = { options: string[]; days: 1 | 3 | 7 | null };
function PollEditor({
  value,
  onChange,
}: {
  value: PollDraft | null;
  onChange: (value: PollDraft | null) => void;
}) {
  const { t, tp } = useI18n();
  if (!value)
    return (
      <div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => onChange({ options: ['', ''], days: null })}
        >
          <BarChart3 size={15} /> {t('forum.addPoll')}
        </Button>
      </div>
    );
  const set = (index: number, text: string) =>
    onChange({
      ...value,
      options: value.options.map((item, position) => (position === index ? text : item)),
    });
  return (
    <fieldset className="field poll-editor">
      <legend className="field-label">{t('forum.poll')}</legend>
      <ol>
        {value.options.map((option, index) => (
          <li key={index}>
            <input
              value={option}
              maxLength={80}
              required
              placeholder={t('forum.pollOption', { n: index + 1 })}
              aria-label={t('forum.pollOption', { n: index + 1 })}
              onChange={(event) => set(index, event.target.value)}
            />
            {value.options.length > 2 && (
              <button
                type="button"
                className="icon-button small"
                aria-label={t('forum.removeOption')}
                onClick={() =>
                  onChange({
                    ...value,
                    options: value.options.filter((_, position) => position !== index),
                  })
                }
              >
                <X size={15} />
              </button>
            )}
          </li>
        ))}
      </ol>
      <div className="poll-editor-row">
        {value.options.length < FORUM_POLL_OPTIONS_MAX && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onChange({ ...value, options: [...value.options, ''] })}
          >
            <Plus size={15} /> {t('forum.addOption')}
          </Button>
        )}
        <label className="poll-duration">
          <span>{t('forum.pollDuration')}</span>
          <Select
            label={t('forum.pollDuration')}
            value={String(value.days ?? 0)}
            onValueChange={(next) =>
              onChange({ ...value, days: next === '0' ? null : (Number(next) as 1 | 3 | 7) })
            }
            options={[
              { value: '0', label: t('forum.pollForever') },
              ...[1, 3, 7].map((days) => ({
                value: String(days),
                label: tp('forum.pollDays', days),
              })),
            ]}
          />
        </label>
        <Button variant="ghost" size="sm" onClick={() => onChange(null)}>
          {t('forum.removePoll')}
        </Button>
      </div>
      <p className="field-hint">{t('forum.pollHint')}</p>
    </fieldset>
  );
}

/* ---------- profile tab ---------- */

export function ProfileForum({ username }: { username: string }) {
  return (
    <ProfileShell username={username} tab="community">
      {(profile) => <ProfilePosts username={profile.username} isSelf={profile.isSelf} />}
    </ProfileShell>
  );
}
function ProfilePosts({ username, isSelf }: { username: string; isSelf: boolean }) {
  const { t } = useI18n();
  const [sort, setSort] = useState<ForumSort>('new');
  const [window, setWindow] = useState<ForumWindow>('all');
  return (
    <div className="forum-main profile-forum">
      <SortBar sort={sort} window={window} onSort={setSort} onWindow={setWindow} />
      <Feed
        params={{ author: username, sort, t: window }}
        empty={
          <EmptyState icon={MessagesSquare} title={t('forum.profileEmpty')}>
            {isSelf && (
              <>
                <p>{t('forum.profileEmptySelf')}</p>
                <Button asChild>
                  <Link href="/community/submit">{t('forum.newPost')}</Link>
                </Button>
              </>
            )}
          </EmptyState>
        }
      />
    </div>
  );
}

/* ---------- on title and person pages ---------- */

export function ForumDiscussions({ media, person }: { media?: string; person?: string }) {
  const { t, tp, f } = useI18n();
  const query = usePosts({ sort: 'top', t: 'all', media, person });
  const items = query.data?.pages[0]?.items.slice(0, 5) ?? [];
  const filter = media ? 'media=' + media : 'person=' + person;
  return (
    <section className="detail-section forum-discussions" aria-labelledby="discussions-title">
      <div className="section-head">
        <h2 id="discussions-title">
          <MessagesSquare size={18} aria-hidden="true" /> {t('forum.discussions')}
        </h2>
        <div className="button-row">
          {items.length > 0 && (
            <Link href={'/community?' + filter} className="section-link">
              {t('forum.viewAllDiscussions')}
            </Link>
          )}
          <Button asChild size="sm" variant="secondary">
            <Link href={'/community/submit?' + filter}>
              <PenSquare size={15} /> {t('forum.startDiscussion')}
            </Link>
          </Button>
        </div>
      </div>
      {!query.data ? (
        <div className="skeleton discussion-skeleton" />
      ) : items.length ? (
        <ul className="discussion-list">
          {items.map((post) => (
            <li key={post.id}>
              <Link href={threadHref(post)} className="discussion-row">
                <span className="discussion-score">{f.number(post.score)}</span>
                <span className="discussion-text">
                  <strong>{post.title}</strong>
                  <span>
                    c/{post.community.slug} · {tp('forum.comments', post.commentCount)} ·{' '}
                    {f.relative(post.createdAt)}
                  </span>
                </span>
                <FlairChip flair={post.flair} />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">{t('forum.discussionsEmpty')}</p>
      )}
    </section>
  );
}
