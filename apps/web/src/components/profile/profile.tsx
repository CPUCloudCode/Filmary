'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  ArrowUpDown,
  BarChart3,
  BookOpen,
  Ban,
  Flag,
  Globe2,
  Heart,
  Lock,
  MoreHorizontal,
  Pencil,
  Star,
  Swords,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { Button, Dialog, Menu, MenuContent, MenuItem, MenuTrigger } from '@taleshelf/ui';
import type {
  DiaryPage,
  FavoriteBlock,
  FavoriteEntityItem,
  FavoriteKind,
  LibraryEntry,
  LibraryPage,
  LibraryStats,
  PublicProfile,
  WatchEntry,
  WatchPlace,
} from '@taleshelf/contracts';
import type { BookLibraryEntry } from '@taleshelf/contracts';
import { api, ApiError } from '@taleshelf/ui/api';
import { useBookActions } from '../../lib/books';
import { year } from '../../lib/format';
import { loginHref, useActions } from '../../lib/hooks';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { ReportDialog } from '../support/report-dialog';
import { Avatar, MediaGrid, PosterImage } from '../shared/media/media';
import { EntityAvatar, favoriteHref } from '../catalog/people/people';
import { ActivityFeed } from './activity';
import { Markdown } from '../shared/media/markdown';
import { EmptyState, ErrorState, LoginPrompt } from '../shared/feedback/states';
import { accentProps } from '../../lib/community-accent';
import { useToast } from '../shared/feedback/toast';
import { viewingDateText, watchLabel } from '../library/editor/watch-label';
import { FriendButton, LockedSection } from './privacy';
import { ShareButton } from '../discovery/share';
import { SortableGrid } from '../shared/forms/sortable-grid';
import { useDiscard, useLeaveGuard } from '../shared/forms/form-exit';
import { SaveBar } from '../shared/forms/save-bar';
import { ShelfPreview } from '../shelf/shelf-preview';
import { draftSection, emptyFavoritesDraft } from './favorites-draft';
import { MilestonePreview, MilestonesTab, ProfileBadges } from './milestones';
import { ProfileAura } from './aura';
import { ActivityDialog, ExpandButton, GenreDialog } from './profile-insights';
import { Recognition } from '../support/support-public';
import { CompareTab } from './compare';
import { PlaceBadge, PlaceFilter, WatchDetailsButton } from '../library/editor/watch-details';
import { CompanionBadge, hasCompanions } from '../library/editor/companions';
import { HardcoverBadge } from '../account/connections/hardcover-settings';
import { EarlyAccessBadge } from '../account/early-access-badge';
import { VerifiedBadge } from './verified-badge';
import { TmdbBadge, TraktBadge } from '../shared/media/service-badge';
import { BookCardView, BookCover } from '../books/books';
import {
  Heatmap,
  StatsTab,
  StatusBar,
  SummaryStrip,
  typeColors,
  useBookStats,
  useUserStats,
} from './profile-stats';
import { bookHref, mediaHref } from '../../lib/links';

export type ProfileTab =
  | 'overview'
  | 'shelf'
  | 'lists'
  | 'favorites'
  | 'stats'
  | 'milestones'
  | 'social'
  | 'diary'
  | 'reviews'
  | 'books'
  | 'community'
  | 'compare';
export function useProfile(username: string) {
  const { session, loading } = useSession();
  return useQuery({
    queryKey: ['user', username, session.user?.id ?? null],
    enabled: !loading,
    queryFn: () => api<PublicProfile>('/users/' + username),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 1,
  });
}
/** /profile and its old sub-pages lead to the public address of the own profile. */
export function MyProfileRedirect({ suffix = '' }: { suffix?: string }) {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    if (session.user) router.replace('/u/' + session.user.username + suffix);
  }, [session.user, router, suffix]);
  return (
    <div className="container page page-gate">
      {!loading && !session.user && (
        <LoginPrompt
          title={t('profile.loginTitle')}
          text={t('profile.loginText')}
          returnTo={path}
          features={[
            { icon: BarChart3, label: t('gate.featureStats') },
            { icon: BookOpen, label: t('gate.featureDiary') },
            { icon: Heart, label: t('gate.featureFavorites') },
          ]}
        />
      )}
    </div>
  );
}
function FollowButton({ profile }: { profile: PublicProfile }) {
  const { t, error } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const on = profile.relation.following;
  return (
    <Button
      variant={on ? 'secondary' : 'primary'}
      className={'follow-button' + (on ? ' is-on' : '')}
      aria-pressed={on}
      disabled={busy}
      data-tip={t('social.followExplain')}
      onClick={() => {
        setBusy(true);
        actions
          .follow(profile.username, !on)
          .then(() =>
            toast(t(on ? 'social.unfollowed' : 'social.followed', { name: profile.displayName })),
          )
          .catch((failure: unknown) => toast(error(failure), 'error'))
          .finally(() => setBusy(false));
      }}
    >
      {on ? <UserCheck size={16} /> : <UserPlus size={16} />}
      <span className="follow-label">{on ? t('social.following') : t('social.follow')}</span>
      {on && <span className="follow-hover">{t('social.unfollow')}</span>}
    </Button>
  );
}
function BlockMenu({ profile }: { profile: PublicProfile }) {
  const { t, error } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const router = useRouter();
  const { session } = useSession();
  const [confirm, setConfirm] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Menu>
        <MenuTrigger className="icon-button" aria-label={t('social.more')}>
          <MoreHorizontal size={18} />
        </MenuTrigger>
        <MenuContent>
          <MenuItem onSelect={() => setReporting(true)}>
            <Flag size={16} /> {t('report.profileMenu')}
          </MenuItem>
          <MenuItem className="menu-item-danger" onSelect={() => setConfirm(true)}>
            <Ban size={16} /> {t('social.block')}
          </MenuItem>
        </MenuContent>
      </Menu>
      <ReportDialog
        open={reporting}
        onOpenChange={setReporting}
        target="profile"
        maxLength={1000}
        send={(reason) =>
          api(
            '/support/reports/users/' + encodeURIComponent(profile.username),
            { method: 'POST', body: JSON.stringify({ reason }) },
            session.csrfToken,
          )
        }
      />
      <Dialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t('social.blockTitle', { name: profile.displayName })}
        size="sm"
      >
        <p className="muted">{t('social.blockText')}</p>
        <div className="button-row end">
          <Button variant="ghost" onClick={() => setConfirm(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              actions
                .block(profile.username, true)
                .then(() => {
                  toast(t('social.blocked', { name: profile.displayName }));
                  router.replace('/');
                })
                .catch((failure: unknown) => toast(error(failure), 'error'))
                .finally(() => setBusy(false));
            }}
          >
            {t('social.block')}
          </Button>
        </div>
      </Dialog>
    </>
  );
}
function VisibilityTag({ value }: { value: PublicProfile['visibility'] }) {
  const { t } = useI18n();
  const Icon = value === 'PUBLIC' ? Globe2 : value === 'FOLLOWERS' ? Users : Lock;
  const tip = t(
    value === 'PUBLIC'
      ? 'settings.visPublicHint'
      : value === 'FOLLOWERS'
        ? 'settings.visFollowersHint'
        : 'settings.visPrivateHint',
  );
  return (
    <span
      className={
        'private-tag ' +
        (value === 'PUBLIC' ? 'is-public' : value === 'FOLLOWERS' ? 'is-friends' : 'is-private')
      }
      tabIndex={0}
      data-tip={tip}
      aria-description={tip}
    >
      <Icon size={12} aria-hidden="true" />{' '}
      {t(
        value === 'PUBLIC'
          ? 'settings.visPublic'
          : value === 'FOLLOWERS'
            ? 'settings.visFollowers'
            : 'profile.private',
      )}
    </span>
  );
}
/** The handle copies itself on click; the tip says so before and confirms after. */
function CopyHandle({ username }: { username: string }) {
  const { t } = useI18n();
  const toast = useToast();
  async function copy() {
    try {
      await navigator.clipboard.writeText(username);
      toast(t('profile.handleCopied'));
    } catch {
      toast(t('profile.copyFailed'), 'error');
    }
  }
  return (
    <button
      type="button"
      className="profile-handle"
      data-tip={t('profile.copyHandle')}
      aria-description={t('profile.copyHandle')}
      onClick={() => void copy()}
    >
      @{username}
    </button>
  );
}
/**
 * Set when a link inside a profile leads to another page of the same profile. The list pages then
 * open with the tab bar at the top, like switching tabs in place (scrolling up shows the banner
 * again); every other profile page opens at the top of the page. Direct visits and back/forward
 * keep the browser's own position.
 */
let openAt: { username: string; place: 'tabs' | 'top' } | null = null;
/** Set by `ProfileFrame`: pages inside it render only their tab content. */
const ProfileFrameContext = createContext<string | null>(null);
const pathTabs: readonly ProfileTab[] = [
  'shelf',
  'lists',
  'favorites',
  'stats',
  'milestones',
  'social',
  'diary',
  'reviews',
  'books',
  'community',
  'compare',
];
/** The tab of a profile address like /u/name/reviews (the overview without a segment). */
function tabOf(path: string): ProfileTab {
  const segment = path.split('/')[3] ?? '';
  return pathTabs.find((tab) => tab === segment) ?? 'overview';
}
/**
 * Banner, name, actions and tab bar of a profile. The profile layout keeps it mounted while the
 * tabs below change, so switching to a tab that still loads never blanks the header.
 */
export function ProfileFrame({
  username,
  tab: givenTab,
  children,
}: {
  username: string;
  tab?: ProfileTab;
  children: ReactNode;
}) {
  const { t, tp, f } = useI18n();
  const { session } = useSession();
  const path = usePathname();
  const tab = givenTab ?? tabOf(path);
  const query = useProfile(username);
  const tabsBar = useRef<HTMLDivElement>(null);
  const loadedAs = query.data?.username ?? null;
  useLayoutEffect(() => {
    if (!loadedAs || openAt?.username !== loadedAs) return;
    const target = openAt.place;
    openAt = null;
    const place = () => {
      const bar = tabsBar.current;
      if (target === 'top') window.scrollTo({ top: 0, behavior: 'instant' });
      else if (bar)
        window.scrollTo({
          top: bar.getBoundingClientRect().top + window.scrollY,
          behavior: 'instant',
        });
    };
    place();
    // Runs again after the router's own scroll handling, still before the first paint.
    const frame = requestAnimationFrame(place);
    return () => cancelAnimationFrame(frame);
  }, [loadedAs, tab]);
  if (query.isPending)
    return (
      <div className="profile">
        <div className="profile-banner skeleton" />
        <div className="container page">
          <div className="skeleton skeleton-block" />
        </div>
      </div>
    );
  if (query.error)
    return (
      <div className="container page">
        {query.error instanceof ApiError && query.error.status === 404 ? (
          <EmptyState icon={Lock} title={t('profile.notFound')}>
            <p>{t('profile.notFoundText')}</p>
          </EmptyState>
        ) : (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        )}
      </div>
    );
  const profile = query.data;
  const base = '/u/' + profile.username;
  const tabs: { id: ProfileTab; href: string; label: string }[] = [
    { id: 'overview', href: base, label: t('profile.tabOverview') },
    { id: 'shelf', href: base + '/shelf', label: t('shelf.tab') },
    { id: 'lists', href: base + '/lists', label: t('profile.tabLists') },
    { id: 'books', href: base + '/books', label: t('books.nav') },
    { id: 'favorites', href: base + '/favorites', label: t('profile.tabFavorites') },
    { id: 'reviews', href: base + '/reviews', label: t('review.title') },
    { id: 'stats', href: base + '/stats', label: t('nav.stats') },
    ...(profile.access.stats
      ? [
          {
            id: 'milestones' as const,
            href: base + '/milestones',
            label: t('profile.tabMilestones'),
          },
        ]
      : []),
    ...(session.user &&
    !profile.isSelf &&
    (profile.access.library || profile.access.stats || profile.access.favorites)
      ? [{ id: 'compare' as const, href: base + '/compare', label: t('compare.tab') }]
      : []),
    { id: 'social', href: base + '/social', label: t('profile.tabSocial') },
    { id: 'community', href: base + '/community', label: t('nav.community') },
    ...(profile.isSelf
      ? [{ id: 'diary' as const, href: base + '/diary', label: t('nav.diary') }]
      : []),
  ];
  const keepPlace = (event: MouseEvent) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    const link = (event.target as Element).closest('a');
    if (!link || (link.target && link.target !== '_self')) return;
    const url = new URL(link.href, window.location.href);
    if (
      url.origin === window.location.origin &&
      (url.pathname === base || url.pathname.startsWith(base + '/')) &&
      url.pathname !== window.location.pathname
    )
      openAt = {
        username: profile.username,
        place:
          url.pathname === base + '/lists' || url.pathname.startsWith(base + '/lists/')
            ? 'tabs'
            : 'top',
      };
  };
  return (
    // Capture also covers links in portals (badge cards), since React events follow the tree.
    <div className="profile" {...accentProps(profile.accent)} onClickCapture={keepPlace}>
      <div className={'profile-banner' + (profile.bannerUrl ? ' has-image' : '')}>
        {profile.bannerUrl && <img src={profile.bannerUrl} alt="" />}
        <div className="profile-banner-shade" />
      </div>
      <div className="container profile-head">
        <Avatar name={profile.displayName} src={profile.avatarUrl} size="xl" />
        <div className="profile-name">
          <div className="profile-title">
            <h1>{profile.displayName}</h1>
            <VerifiedBadge verification={profile.verification} />
            <EarlyAccessBadge value={profile.earlyAccess} />
            <ProfileBadges profile={profile} />
          </div>
          <div className="profile-identity-meta">
            <CopyHandle username={profile.username} />
            <VisibilityTag value={profile.visibility} />
            <Recognition username={profile.username} isSelf={profile.isSelf} />
            <HardcoverBadge badge={profile.hardcoverBadge} />
            <TmdbBadge visible={profile.tmdbBadge} />
            <TraktBadge tier={profile.traktBadge} />
            {profile.relation.followedBy && (
              <span className="chip chip-soft">{t('social.followsYou')}</span>
            )}
          </div>
          <p className="profile-counts">
            <ProfileAura profile={profile} />
            {profile.access.social && (
              <>
                <Link href={base + '/social?view=followers'}>
                  <strong>{f.number(profile.followers)}</strong>{' '}
                  {tp('social.followersCount', profile.followers)}
                </Link>
                <Link href={base + '/social'}>
                  <strong>{f.number(profile.following)}</strong> {t('social.followingCount')}
                </Link>
                <Link href={base + '/social?view=friends'}>
                  <strong>{f.number(profile.friends)}</strong>{' '}
                  {tp('social.friendsCount', profile.friends)}
                </Link>
              </>
            )}
            <span className="muted">
              {t('profile.since', { date: f.date(profile.createdAt) ?? '' })}
            </span>
          </p>
        </div>
        <div className="profile-actions action-row">
          {profile.isSelf ? (
            <Button asChild variant="secondary" size="sm">
              <Link href="/settings">
                <Pencil size={15} /> {t('profile.edit')}
              </Link>
            </Button>
          ) : session.user ? (
            <>
              <FollowButton profile={profile} />
              <FriendButton profile={profile} />
              <Button
                asChild
                variant="secondary"
                size="sm"
                className="versus-button"
                title={t('vs.buttonHint', { name: profile.displayName })}
              >
                <Link href={'/u/' + profile.username + '/compare'}>
                  <Swords size={15} /> {t('vs.button')}
                </Link>
              </Button>
              <BlockMenu profile={profile} />
            </>
          ) : (
            <Button asChild size="sm">
              <a href={loginHref(path)}>
                <UserPlus size={15} /> {t('social.follow')}
              </a>
            </Button>
          )}
          <ShareButton
            kind="user"
            target={profile.username}
            title={profile.displayName}
            path={'/u/' + profile.username}
            compact
          />
        </div>
      </div>
      <div className="profile-tabs-bar" ref={tabsBar}>
        <nav className="container profile-tabs" aria-label={t('profile.areas')}>
          {tabs.map((item) => (
            <Link
              key={item.id}
              href={item.href}
              scroll={false}
              aria-current={item.id === tab ? 'page' : undefined}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
      <div className="container page profile-page">
        <ProfileFrameContext.Provider value={username}>{children}</ProfileFrameContext.Provider>
      </div>
    </div>
  );
}
/**
 * One profile tab: its content when the viewer may see it, otherwise the locked notice. Inside
 * the profile layout the frame is already there; elsewhere it brings its own.
 */
export function ProfileShell({
  username,
  tab,
  children,
}: {
  username: string;
  tab: ProfileTab;
  children: (profile: PublicProfile) => ReactNode;
}) {
  const framed = useContext(ProfileFrameContext) !== null;
  const content = <ProfileTabContent username={username} tab={tab} render={children} />;
  return framed ? (
    content
  ) : (
    <ProfileFrame username={username} tab={tab}>
      {content}
    </ProfileFrame>
  );
}
function ProfileTabContent({
  username,
  tab,
  render,
}: {
  username: string;
  tab: ProfileTab;
  render: (profile: PublicProfile) => ReactNode;
}) {
  // Cached by the frame: errors and the first load are shown there.
  const { data: profile } = useProfile(username);
  if (!profile) return <div className="skeleton skeleton-block" aria-busy="true" />;
  const allowed =
    tab === 'lists'
      ? profile.access.library || profile.access.lists
      : tab === 'diary'
        ? profile.isSelf
        : // Forum posts are public in the community anyway.
          tab === 'overview' ||
          tab === 'community' ||
          profile.access[
            tab === 'social'
              ? 'social'
              : tab === 'milestones'
                ? 'stats'
                : tab === 'shelf'
                  ? 'favorites'
                  : tab === 'reviews' || tab === 'books' || tab === 'compare'
                    ? 'library'
                    : tab
          ];
  return allowed ? render(profile) : <LockedSection />;
}
/** Top genres: one calm share bar in tints of the profile accent plus a labelled legend. */
function GenreOverview({ stats }: { stats: LibraryStats }) {
  const { t, tp, f } = useI18n();
  const top = stats.genres.slice(0, 5);
  const total = top.reduce((sum, genre) => sum + genre.count, 0);
  if (!top.length) return <p className="muted small">{t('panel.noGenres')}</p>;
  return (
    <div className="genre-overview">
      <div className="genre-share" aria-hidden="true">
        {top.map((genre, index) => (
          <span
            key={genre.id}
            className={'genre-tone-' + (index + 1)}
            style={{ flexGrow: genre.count / total }}
          />
        ))}
      </div>
      <ul className="genre-legend">
        {top.map((genre, index) => (
          <li key={genre.id}>
            <span className={'genre-dot genre-tone-' + (index + 1)} aria-hidden="true" />
            <span className="genre-legend-name">{genre.name}</span>
            <span className="genre-legend-count">{tp('common.titles', genre.count)}</span>
            <span className="genre-legend-share">{f.percent(genre.count / total)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
/** All favourites of one media type in the own order (profile overview). */
function useFavoritePreview(username: string, type: 'MOVIE' | 'TV', enabled: boolean) {
  return useQuery({
    queryKey: ['user-library', username, 'favorites-preview', type],
    enabled,
    // The overview shows every favourite, so all pages are loaded (200 is the API maximum).
    queryFn: async () => {
      const load = (page: number) =>
        api<LibraryPage>(
          '/users/' +
            username +
            '/library?' +
            new URLSearchParams({
              favorite: 'true',
              type,
              page: String(page),
              pageSize: '200',
              sort: 'favorite',
            }),
        );
      const first = await load(1);
      const items = [...first.items];
      for (let page = 2; page <= Math.min(first.totalPages, 25); page++)
        items.push(...(await load(page)).items);
      return { ...first, items };
    },
  });
}
function FavoritePosters({ items }: { items: LibraryEntry[] }) {
  return (
    <ul className="fav-posters">
      {items.map((entry) => (
        <li key={entry.id}>
          <Link
            href={mediaHref({
              id: entry.mediaId,
              title: entry.media.title,
              type: entry.media.type,
            })}
            title={entry.media.title}
          >
            <PosterImage
              path={entry.media.posterPath}
              title={entry.media.title}
              type={entry.media.type}
              size="w154"
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}
/**
 * Favourite books in the own order. Book shelves have their own visibility, so a shelf the
 * viewer may not see simply yields no books instead of an error.
 */
function useFavoriteBooks(username: string, enabled: boolean) {
  return useQuery({
    queryKey: ['book-library', username, 'favorites'],
    enabled,
    queryFn: async () => {
      const items: BookLibraryEntry[] = [];
      try {
        for (let page = 1; page <= 10; page++) {
          const result = await api<{ items: BookLibraryEntry[]; nextPage: number | null }>(
            '/books/users/' +
              username +
              '/library?' +
              new URLSearchParams({
                favorite: '1',
                sort: 'favorite',
                page: String(page),
                pageSize: '100',
              }),
          );
          items.push(...result.items);
          if (!result.nextPage) break;
        }
      } catch (failure) {
        if (!(failure instanceof ApiError && (failure.status === 403 || failure.status === 404)))
          throw failure;
      }
      return items;
    },
  });
}
/** Edition title and cover win over the work, as on the shelf. */
const bookOf = (entry: BookLibraryEntry) => ({
  ...entry.book,
  bookId: entry.book.id,
  title: entry.edition?.title || entry.book.title,
  coverUrl: entry.edition?.coverUrl ?? entry.book.coverUrl,
});
function FavoriteCovers({ items }: { items: BookLibraryEntry[] }) {
  return (
    <ul className="fav-posters">
      {items.map((entry) => {
        const book = bookOf(entry);
        return (
          <li key={entry.book.id}>
            <Link href={bookHref(entry.book)} title={book.title}>
              <BookCover src={book.coverUrl} title={book.title} size="S" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
/** Favourite book series as covers (first volume), linking to the series page. */
function FavoriteSeriesCovers({ items }: { items: FavoriteEntityItem[] }) {
  return (
    <ul className="fav-posters">
      {items.map((item) => (
        <li key={item.externalId}>
          <Link href={favoriteHref(item)} title={item.name}>
            <BookCover src={item.imagePath} title={item.name} size="S" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
/**
 * The favourite blocks of the overview in the owner's order (Settings › Appearance); hidden and
 * empty blocks stay away. The favourites tab always shows everything.
 */
function FavoritePanels({ profile }: { profile: PublicProfile }) {
  const { t } = useI18n();
  const enabled = profile.access.favorites;
  const movies = useFavoritePreview(profile.username, 'MOVIE', enabled);
  const shows = useFavoritePreview(profile.username, 'TV', enabled);
  const books = useFavoriteBooks(profile.username, enabled);
  const people = useQuery({
    queryKey: ['user-people', profile.username],
    enabled,
    queryFn: () =>
      api<{ items: FavoriteEntityItem[] }>('/users/' + profile.username + '/favorites'),
  });
  if (!enabled) return null;
  const base = '/u/' + profile.username + '/favorites';
  if (!movies.data || !shows.data || !(books.data || books.error) || !people.data)
    return (
      <section className="panel profile-favorites" aria-busy="true">
        <div className="skeleton skeleton-block" />
      </section>
    );
  const entities = (kinds: FavoriteKind[]) =>
    people.data.items.filter((item) => kinds.includes(item.kind));
  const list = (items: FavoriteEntityItem[]) => ({
    total: items.length,
    node: <FavoriteEntities items={items.slice(0, 8)} />,
  });
  const bookItems = books.data ?? [];
  const series = entities(['BOOK_SERIES']);
  const blocks: Record<FavoriteBlock, { title: string; total: number; node: ReactNode }> = {
    movies: {
      title: t('fav.panelMovies'),
      total: movies.data.total,
      node: <FavoritePosters items={movies.data.items} />,
    },
    shows: {
      title: t('fav.panelShows'),
      total: shows.data.total,
      node: <FavoritePosters items={shows.data.items} />,
    },
    books: {
      title: t('fav.panelBooks'),
      total: bookItems.length,
      node: <FavoriteCovers items={bookItems} />,
    },
    bookSeries: {
      title: t('fav.panelBookSeries'),
      total: series.length,
      node: <FavoriteSeriesCovers items={series} />,
    },
    people: { title: t('panel.favPeople'), ...list(entities(['PERSON'])) },
    characters: { title: t('fav.panelCharacters'), ...list(entities(['CHARACTER'])) },
    authors: { title: t('panel.favAuthors'), ...list(entities(['AUTHOR'])) },
    companies: { title: t('panel.favCompanies'), ...list(entities(['COMPANY', 'NETWORK'])) },
  };
  const panels = profile.favoritesLayout.blocks
    .filter((block) => block.visible && blocks[block.id].total > 0)
    .map((block) => ({ key: block.id, ...blocks[block.id] }));
  if (!panels.length)
    return profile.isSelf ? (
      <section className="panel profile-favorites" aria-labelledby="fav-posters-title">
        <div className="panel-head">
          <h2 id="fav-posters-title">{t('panel.favorites')}</h2>
        </div>
        <p className="muted small">{t('panel.noFavorites')}</p>
      </section>
    ) : null;
  return (
    <>
      {panels.map((panel) => (
        <section
          key={panel.key}
          className="panel profile-favorites"
          aria-labelledby={'fav-posters-' + panel.key}
        >
          <div className="panel-head">
            <h2 id={'fav-posters-' + panel.key}>
              {panel.title} <span className="count">{panel.total}</span>
            </h2>
            <Link href={base + '#fav-' + panel.key} className="section-link">
              {t('common.showAll')}
            </Link>
          </div>
          {panel.node}
        </section>
      ))}
    </>
  );
}
function OverviewTab({ profile }: { profile: PublicProfile }) {
  const { t } = useI18n();
  const stats = useUserStats(profile.username, '', profile.access.stats);
  // Films and series lead by default; books join when the owner chose them for the overview.
  const overviewTypes = profile.statsLayout.overview;
  const showBooks = overviewTypes.includes('BOOK');
  const books = useBookStats(profile.username, profile.access.stats && showBooks);
  const base = '/u/' + profile.username;
  const [detail, setDetail] = useState<'activity' | 'genres' | null>(null);
  return (
    <div className="profile-overview">
      <div className="profile-side">
        {profile.bio ? (
          <section className="panel profile-bio-panel" aria-label={t('settings.bio')}>
            <Markdown text={profile.bio} className="profile-bio" />
          </section>
        ) : profile.isSelf ? (
          <section className="panel profile-bio-panel is-empty">
            <p className="muted small">{t('profile.bioEmpty')}</p>
            <Link href="/settings" className="section-link">
              {t('profile.bioAdd')}
            </Link>
          </section>
        ) : null}
        {profile.access.stats && stats.data && (
          <section className="panel profile-history" aria-labelledby="activity-history-title">
            <div className="panel-head">
              <h2 id="activity-history-title">{t('profile.activityHistory')}</h2>
              <ExpandButton onClick={() => setDetail('activity')} />
            </div>
            <Heatmap stats={stats.data} />
            <ActivityDialog
              stats={stats.data}
              accent={profile.accent}
              open={detail === 'activity'}
              onOpenChange={(open) => setDetail(open ? 'activity' : null)}
            />
          </section>
        )}
        {profile.access.stats && stats.data && (
          <section className="panel" aria-labelledby="genre-overview-title">
            <div className="panel-head">
              <h2 id="genre-overview-title">{t('profile.genreOverview')}</h2>
              {stats.data.genres.length > 0 && <ExpandButton onClick={() => setDetail('genres')} />}
            </div>
            <GenreOverview stats={stats.data} />
            <GenreDialog
              stats={stats.data}
              accent={profile.accent}
              base={base}
              open={detail === 'genres'}
              onOpenChange={(open) => setDetail(open ? 'genres' : null)}
            />
          </section>
        )}
        {profile.access.stats && <MilestonePreview profile={profile} />}
        <FavoritePanels profile={profile} />
      </div>
      <div className="profile-main">
        {!profile.access.stats ? (
          <LockedSection />
        ) : stats.error ? (
          <ErrorState error={stats.error} onRetry={() => void stats.refetch()} />
        ) : stats.data && (!showBooks || books.data || books.error) ? (
          <div style={typeColors(profile.statsLayout.colors)}>
            <SummaryStrip types={overviewTypes} stats={stats.data} books={books.data} base={base} />
          </div>
        ) : (
          <div className="skeleton skeleton-block" />
        )}
        {profile.access.stats && stats.data && stats.data.total > 0 && (
          <section className="panel" aria-labelledby="lists-title">
            <div className="panel-head">
              <h2 id="lists-title">{t('panel.byStatus')}</h2>
              <Link href={base + '/lists'} className="section-link">
                {t('common.open')}
              </Link>
            </div>
            <StatusBar stats={stats.data} />
          </section>
        )}
        <ShelfPreview profile={profile} />
        {profile.access.activity ? (
          <section className="profile-activity" aria-labelledby="profile-activity-title">
            <div className="section-head">
              <h2 id="profile-activity-title">{t('panel.activity')}</h2>
            </div>
            <ActivityFeed
              source={'/users/' + profile.username + '/activity'}
              queryKey={['user', profile.username]}
              showUser={false}
              empty={<p>{t('activity.emptyProfile')}</p>}
            />
          </section>
        ) : (
          <LockedSection />
        )}
      </div>
    </div>
  );
}
export function ProfileOverview({ username }: { username: string }) {
  return (
    <ProfileShell username={username} tab="overview">
      {(profile) => <OverviewTab profile={profile} />}
    </ProfileShell>
  );
}
function FavoritesTab({ profile }: { profile: PublicProfile }) {
  const { t, error } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const client = useQueryClient();
  const [arranging, setArranging] = useState(false);
  // Moving and removing only change this draft; "Save" writes it in one go.
  const [draft, setDraft] = useState(emptyFavoritesDraft);
  const [saving, setSaving] = useState(false);
  // Places on the favourites tab follow the own order; the owner decides whether they show.
  const [ranked, setRanked] = useState(profile.favoritesLayout.ranked);
  const [rankBusy, setRankBusy] = useState(false);
  useEffect(() => setRanked(profile.favoritesLayout.ranked), [profile.favoritesLayout.ranked]);
  const toggleRanked = async (next: boolean) => {
    setRanked(next);
    setRankBusy(true);
    try {
      await actions.preferences({ favoritesLayout: { ...profile.favoritesLayout, ranked: next } });
      await client.invalidateQueries({ queryKey: ['user'] });
    } catch (failure) {
      setRanked(!next);
      toast(error(failure), 'error');
    } finally {
      setRankBusy(false);
    }
  };
  const showRanks = ranked && !arranging;
  const media = useQuery({
    queryKey: ['user-library', profile.username, 'favorites-all'],
    queryFn: () =>
      api<LibraryPage>(
        '/users/' +
          profile.username +
          '/library?' +
          new URLSearchParams({ favorite: 'true', pageSize: '200', sort: 'favorite' }),
      ),
  });
  const people = useQuery({
    queryKey: ['user-people', profile.username],
    queryFn: () =>
      api<{ items: FavoriteEntityItem[] }>('/users/' + profile.username + '/favorites'),
  });
  const books = useFavoriteBooks(profile.username, true);
  const bookActions = useBookActions();
  /** One section with the draft applied, and what saving it takes. */
  const arrange = <T,>(
    key: string,
    title: string,
    items: T[],
    keyOf: (item: T) => string,
    remove: (item: T) => Promise<unknown>,
    reorder: (items: T[]) => Promise<unknown>,
  ) => {
    const { shown, removed, moved } = draftSection(draft, key, items, keyOf);
    return {
      key,
      title,
      items: shown,
      stored: items.length,
      jobs: [
        ...removed.map((item) => () => remove(item)),
        ...(moved ? [() => reorder(shown)] : []),
      ],
      grid: {
        items: shown,
        getKey: keyOf,
        onCommit: (next: T[]) =>
          setDraft((all) => ({ ...all, order: { ...all.order, [key]: next.map(keyOf) } })),
        onRemove: (item: T) =>
          setDraft((all) => ({
            ...all,
            removed: { ...all.removed, [key]: [...(all.removed[key] ?? []), keyOf(item)] },
          })),
      },
    };
  };
  const arrangeMedia = (key: string, title: string, type: 'MOVIE' | 'TV') =>
    arrange(
      key,
      title,
      media.data?.items.filter((entry) => entry.media.type === type) ?? [],
      (entry) => entry.mediaId,
      (entry) => actions.patch(entry.mediaId, { favorite: false }),
      (entries) => actions.orderFavoriteMedia(entries.map((entry) => entry.mediaId)),
    );
  const arrangeEntities = (key: string, title: string, ...kinds: FavoriteEntityItem['kind'][]) =>
    arrange(
      key,
      title,
      people.data?.items.filter((item) => kinds.includes(item.kind)) ?? [],
      (item) => item.kind + ':' + item.externalId,
      (item) => actions.favorite(item.kind, item.externalId, false),
      (items) =>
        actions.orderFavoriteEntities(
          items.map((item) => ({ kind: item.kind, externalId: item.externalId })),
        ),
    );
  const movies = arrangeMedia('movies', t('common.movies'), 'MOVIE');
  const shows = arrangeMedia('shows', t('common.shows'), 'TV');
  const bookShelf = arrange(
    'books',
    t('books.nav'),
    books.data ?? [],
    (entry) => entry.book.id,
    (entry) => bookActions.setFavorite(entry.book.id, false),
    (entries) => bookActions.orderFavorites(entries.map((entry) => entry.book.id)),
  );
  const bookSeries = arrangeEntities('bookSeries', t('fav.bookSeries'), 'BOOK_SERIES');
  const persons = arrangeEntities('people', t('panel.favPeople'), 'PERSON');
  const characters = arrangeEntities('characters', t('fav.panelCharacters'), 'CHARACTER');
  const authors = arrangeEntities('authors', t('panel.favAuthors'), 'AUTHOR');
  const companies = arrangeEntities('companies', t('panel.favCompanies'), 'COMPANY', 'NETWORK');
  const groups = [
    movies,
    shows,
    bookShelf,
    bookSeries,
    persons,
    characters,
    authors,
    companies,
  ].map(({ key, title, items, stored, jobs }) => ({
    key,
    title,
    stored,
    jobs,
    count: items.length,
  }));
  const changed = groups.filter((group) => group.jobs.length > 0);
  const dirty = changed.length > 0;
  useLeaveGuard(dirty, t('settings.leaveUnsaved'));
  const discard = useDiscard(t('settings.leaveUnsaved'));
  const stopArranging = () => {
    setArranging(false);
    setDraft(emptyFavoritesDraft);
  };
  const save = async () => {
    setSaving(true);
    const jobs = changed.flatMap((group) => group.jobs);
    const failures: unknown[] = [];
    // A few at a time: every change is a request of its own.
    for (let start = 0; start < jobs.length; start += 4)
      for (const result of await Promise.allSettled(
        jobs.slice(start, start + 4).map((job) => job()),
      ))
        if (result.status === 'rejected') failures.push(result.reason);
    // Wait for the saved order, so the page does not flash the old one.
    await Promise.all(
      ['user', 'user-library', 'user-people', 'book-library'].map((key) =>
        client.invalidateQueries({ queryKey: [key] }),
      ),
    );
    setSaving(false);
    // What failed stays in the draft and can be saved again.
    if (failures.length) return toast(error(failures[0]), 'error');
    stopArranging();
    toast(t('fav.saved'));
  };
  const sortable = {
    handleLabel: (title: string, position: number, total: number) =>
      t('fav.handle', { title, position, total }),
    movedLabel: (title: string, position: number, total: number) =>
      t('fav.moved', { title, position, total }),
    hint: t('fav.keyboardHint'),
    removeLabel: (title: string) => t('fav.remove', { title }),
  };
  const mediaSection = ({ items, grid }: typeof movies) =>
    arranging ? (
      <SortableGrid
        {...sortable}
        className="sort-grid-media"
        {...grid}
        getLabel={(entry) => entry.media.title}
        renderItem={(entry) => (
          <span className="sort-media">
            <span className="sort-media-poster">
              <PosterImage
                path={entry.media.posterPath}
                title={entry.media.title}
                type={entry.media.type}
                size="w185"
              />
            </span>
            <strong>{entry.media.title}</strong>
            <span>{year(entry.media.releaseDate) ?? ''}</span>
          </span>
        )}
      />
    ) : (
      <MediaGrid items={items.map((entry) => entry.media)} ranked={showRanks} />
    );
  const bookSection = arranging ? (
    <SortableGrid
      {...sortable}
      className="sort-grid-media"
      {...bookShelf.grid}
      getLabel={(entry) => bookOf(entry).title}
      renderItem={(entry) => {
        const book = bookOf(entry);
        return (
          <span className="sort-media">
            <span className="sort-media-poster">
              <BookCover src={book.coverUrl} title={book.title} size="S" />
            </span>
            <strong>{book.title}</strong>
            <span>{book.authors[0] ?? ''}</span>
          </span>
        );
      }}
    />
  ) : (
    <div className="book-grid">
      {bookShelf.items.map((entry, index) => (
        <BookCardView
          key={entry.book.id}
          book={bookOf(entry)}
          entry={entry}
          priority={index < 6}
          rank={showRanks ? index + 1 : undefined}
        />
      ))}
    </div>
  );
  const entitySection = ({ items, grid }: typeof persons) =>
    arranging ? (
      <SortableGrid
        {...sortable}
        className="sort-grid-entities"
        {...grid}
        getLabel={(item) => item.name}
        renderItem={(item) => (
          <span className="sort-entity">
            <EntityAvatar kind={item.kind} path={item.imagePath} name={item.name} />
            <strong>{item.name}</strong>
          </span>
        )}
      />
    ) : (
      <EntityTiles items={items} ranked={showRanks} />
    );
  const nodes: Record<string, ReactNode> = {
    movies: mediaSection(movies),
    shows: mediaSection(shows),
    books: bookSection,
    bookSeries: arranging ? (
      entitySection(bookSeries)
    ) : (
      <SeriesTiles items={bookSeries.items} ranked={showRanks} />
    ),
    people: entitySection(persons),
    characters: entitySection(characters),
    authors: entitySection(authors),
    companies: entitySection(companies),
  };
  // A section emptied in the draft stays until it is saved.
  const sections = groups.filter((group) => group.stored > 0);
  const loaded = media.isSuccess && people.isSuccess && !books.isPending;
  // "Show all" from the overview links to #fav-movies / #fav-shows; sections render after loading.
  useEffect(() => {
    if (loaded && window.location.hash.startsWith('#fav-'))
      document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [loaded]);
  if (media.isPending || people.isPending || books.isPending)
    return <div className="skeleton skeleton-block" />;
  if (media.error) return <ErrorState error={media.error} onRetry={() => void media.refetch()} />;
  if (!sections.length)
    return (
      <EmptyState icon={Star} title={t('profile.noFavoritesTitle')}>
        <p>{profile.isSelf ? t('profile.noFavoritesSelf') : t('profile.noFavoritesOther')}</p>
      </EmptyState>
    );
  return (
    <div className={showRanks ? 'fav-ranked' : undefined}>
      {profile.isSelf && (
        <div className={'fav-toolbar' + (arranging ? ' is-arranging' : '')}>
          <p>
            {arranging && <ArrowUpDown size={15} aria-hidden="true" />}
            {arranging ? t('fav.arrangeHint') : t('fav.orderHint')}
          </p>
          <div className="fav-toolbar-actions">
            {!arranging && (
              <label className="switch-row fav-rank-toggle" title={t('fav.ranksHint')}>
                <span>{t('fav.ranks')}</span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={ranked}
                  disabled={rankBusy}
                  onChange={(event) => void toggleRanked(event.target.checked)}
                />
                <span className="switch-track" aria-hidden="true" />
              </label>
            )}
            {arranging ? (
              <Button
                size="sm"
                className="fav-arrange"
                variant="secondary"
                disabled={saving}
                onClick={async () => {
                  if (!dirty || (await discard())) stopArranging();
                }}
              >
                {dirty ? t('common.cancel') : t('fav.arrangeDone')}
              </Button>
            ) : (
              <Button
                size="sm"
                className="fav-arrange is-idle"
                title={t('fav.arrange')}
                variant="secondary"
                onClick={() => setArranging(true)}
              >
                <ArrowUpDown size={15} />
                <span className="fav-arrange-label">{t('fav.arrange')}</span>
              </Button>
            )}
          </div>
        </div>
      )}
      <div inert={saving}>
        {sections.map((section) => (
          <section key={section.key} className="section" aria-labelledby={'fav-' + section.key}>
            <header className="section-head">
              <h2 id={'fav-' + section.key}>
                {section.title} <span className="count">{section.count}</span>
              </h2>
            </header>
            {nodes[section.key]}
          </section>
        ))}
      </div>
      {dirty && (
        <SaveBar
          detail={changed.map((group) => group.title).join(', ')}
          saving={saving}
          discardLabel={t('fav.reset')}
          onDiscard={() => setDraft(emptyFavoritesDraft)}
          onSave={() => void save()}
        />
      )}
    </div>
  );
}
/** Second line of a favourite: department, "Actor · Title", studio/network or "Author · years". */
function useEntitySubtitle() {
  const { t, department } = useI18n();
  return (item: FavoriteEntityItem) =>
    item.kind === 'PERSON'
      ? department(item.subtitle)
      : item.kind === 'CHARACTER'
        ? item.subtitle
        : item.kind === 'AUTHOR'
          ? [t('books.author.kicker'), item.subtitle].filter(Boolean).join(' · ')
          : item.kind === 'BOOK_SERIES'
            ? item.subtitle
            : t(item.kind === 'COMPANY' ? 'company.kindCOMPANY' : 'company.kindNETWORK');
}
/** Favourite series as book-like tiles: first cover, name and author. */
function SeriesTiles({ items, ranked = false }: { items: FavoriteEntityItem[]; ranked?: boolean }) {
  return (
    <div className="book-grid">
      {items.map((item, index) => (
        <article key={item.externalId} className="book-card">
          <div className="book-card-cover">
            {ranked && <span className="book-card-rank">{index + 1}</span>}
            <Link
              href={favoriteHref(item)}
              tabIndex={-1}
              aria-hidden="true"
              className="card-cover-link"
            >
              <BookCover src={item.imagePath} title={item.name} />
            </Link>
          </div>
          <h3 className="card-title">
            <Link href={favoriteHref(item)}>{item.name}</Link>
          </h3>
          {item.subtitle && <p className="card-meta">{item.subtitle}</p>}
        </article>
      ))}
    </div>
  );
}
function EntityTiles({ items, ranked = false }: { items: FavoriteEntityItem[]; ranked?: boolean }) {
  const entitySubtitle = useEntitySubtitle();
  return (
    <ul className="entity-tiles">
      {items.map((item, index) => (
        <li key={item.kind + item.externalId}>
          <Link href={favoriteHref(item)} className="entity-tile">
            {ranked && <span className="card-rank">#{index + 1}</span>}
            <EntityAvatar kind={item.kind} path={item.imagePath} name={item.name} />
            <strong>{item.name}</strong>
            <span>{entitySubtitle(item)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
export function ProfileFavorites({ username }: { username: string }) {
  return (
    <ProfileShell username={username} tab="favorites">
      {(profile) => <FavoritesTab profile={profile} />}
    </ProfileShell>
  );
}
function FavoriteEntities({ items }: { items: FavoriteEntityItem[] }) {
  const { t } = useI18n();
  const entitySubtitle = useEntitySubtitle();
  if (!items.length) return <p className="muted small">{t('panel.noFavPeople')}</p>;
  return (
    <ul className="entity-list">
      {items.map((item) => (
        <li key={item.kind + item.externalId}>
          <Link href={favoriteHref(item)} className="entity-row">
            <EntityAvatar kind={item.kind} path={item.imagePath} name={item.name} />
            <span>
              <strong>{item.name}</strong>
              <span>{entitySubtitle(item)}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
function DiaryList({
  items,
  removable = false,
  onContext,
}: {
  items: WatchEntry[];
  removable?: boolean;
  onContext?: (context: string) => void;
}) {
  const { t, tp, f, error } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const groups = useMemo(() => {
    const format = f.pattern({ month: 'long', year: 'numeric' });
    const map = new Map<string, WatchEntry[]>();
    for (const item of items) {
      // "Seen in 2021" gets its own year group instead of pretending to be in January.
      const key =
        item.datePrecision === 'YEAR'
          ? item.watchedAt.slice(0, 4)
          : format.format(new Date(item.watchedAt));
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return [...map.entries()];
  }, [items, f]);
  const day = f.pattern({ day: '2-digit' });
  const weekday = f.pattern({ weekday: 'short' });
  return (
    <div className="diary">
      {groups.map(([month, entries]) => (
        <section key={month} className="diary-month" aria-label={month}>
          <h3>{month}</h3>
          <ol>
            {entries.map((item) => {
              const date = new Date(item.watchedAt);
              return (
                <li key={item.id} className="diary-row">
                  {item.datePrecision && item.datePrecision !== 'DAY' ? (
                    <time
                      className="diary-day is-inexact"
                      dateTime={item.watchedAt.slice(0, item.datePrecision === 'YEAR' ? 4 : 7)}
                      title={viewingDateText(item, f)}
                    >
                      <strong>–</strong>
                      <span>{t('wdate.noDay')}</span>
                    </time>
                  ) : (
                    <time className="diary-day" dateTime={item.watchedAt}>
                      <strong>{day.format(date)}</strong>
                      <span>{weekday.format(date)}</span>
                    </time>
                  )}
                  <Link
                    href={mediaHref(item.media!)}
                    className="diary-cover"
                    tabIndex={-1}
                    aria-hidden="true"
                  >
                    <PosterImage
                      path={item.media!.posterPath}
                      title={item.media!.title}
                      type={item.media!.type}
                      size="w92"
                    />
                  </Link>
                  <div className="diary-text">
                    <Link href={mediaHref(item.media!)}>{item.media!.title}</Link>
                    <span>
                      {watchLabel(item, t, tp)}
                      {item.runtimeMinutes ? ' · ' + f.runtime(item.runtimeMinutes) : ''}
                    </span>
                    {(item.place ||
                      item.note ||
                      item.viewingContext ||
                      hasCompanions(item) ||
                      item.joinedFrom) && (
                      <span className="diary-details">
                        {item.place && <PlaceBadge place={item.place} />}
                        {item.companions && <CompanionBadge companions={item.companions} />}
                        {item.joinedFrom && !item.companions?.friends.length && (
                          <span className="chip">
                            {t('wd.joinedFrom', { name: item.joinedFrom.displayName })}
                          </span>
                        )}
                        {item.viewingContext && onContext && (
                          <button
                            type="button"
                            className="chip"
                            title={t('wd.contextFilter')}
                            onClick={() => onContext(item.viewingContext!)}
                          >
                            {item.viewingContext}
                          </button>
                        )}
                        {item.note && <span className="diary-note">{item.note}</span>}
                      </span>
                    )}
                  </div>
                  {removable && <WatchDetailsButton item={item} title={item.media!.title} />}
                  {removable && (
                    <button
                      type="button"
                      className="icon-button small is-danger"
                      aria-label={t('diary.delete', { title: item.media!.title })}
                      onClick={() =>
                        void actions
                          .removeWatches(item.ids)
                          .then(() => toast(t('toast.watchDeleted')))
                          .catch((failure: unknown) => toast(error(failure), 'error'))
                      }
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
function DiaryTab() {
  const { t, tp } = useI18n();
  const { session } = useSession();
  const [place, setPlace] = useState<WatchPlace | null>(null);
  const [context, setContext] = useState<string | null>(null);
  const query = useInfiniteQuery({
    queryKey: ['diary', session.user?.id, place, context],
    enabled: !!session.user,
    initialPageParam: 1,
    placeholderData: keepPreviousData,
    queryFn: ({ pageParam }) =>
      api<DiaryPage>(
        '/tracking/diary?' +
          new URLSearchParams({
            page: String(pageParam),
            ...(place ? { place } : {}),
            ...(context ? { context } : {}),
          }),
      ),
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  });
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      <div className="section-head">
        <h2>{t('diary.title')}</h2>
        {query.data && (
          <span className="muted small">{tp('common.views', query.data.pages[0]!.total)}</span>
        )}
      </div>
      <PlaceFilter value={place} onChange={setPlace} />
      {context && (
        <button type="button" className="chip" onClick={() => setContext(null)}>
          {t('wd.contextClear', { context })}
        </button>
      )}
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.isPending ? (
        <div className="skeleton skeleton-block" />
      ) : items.length === 0 && (place || context) ? (
        <p className="inline-empty">{t(context ? 'wd.contextEmpty' : 'wd.filterEmpty')}</p>
      ) : items.length === 0 ? (
        <EmptyState icon={BookOpen} title={t('diary.emptyTitle')}>
          <p>{t('diary.emptyText')}</p>
        </EmptyState>
      ) : (
        <>
          <DiaryList items={items} removable onContext={setContext} />
          {query.hasNextPage && (
            <div className="load-more">
              <Button
                variant="secondary"
                onClick={() => void query.fetchNextPage()}
                disabled={query.isFetchingNextPage}
              >
                {query.isFetchingNextPage ? t('common.loading') : t('common.loadOlder')}
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}
/** The diary stays personal: it exists only on the own profile. */
export function ProfileDiary({ username }: { username: string }) {
  const { t } = useI18n();
  return (
    <ProfileShell username={username} tab="diary">
      {(profile) =>
        profile.isSelf ? (
          <DiaryTab />
        ) : (
          <EmptyState icon={Lock} title={t('profile.notFound')}>
            <p>{t('profile.diaryPrivate')}</p>
          </EmptyState>
        )
      }
    </ProfileShell>
  );
}
export function ProfileStats({ username }: { username: string }) {
  return (
    <ProfileShell username={username} tab="stats">
      {(profile) => <StatsTab profile={profile} />}
    </ProfileShell>
  );
}
export function ProfileMilestones({ username }: { username: string }) {
  return (
    <ProfileShell username={username} tab="milestones">
      {(profile) => <MilestonesTab profile={profile} />}
    </ProfileShell>
  );
}
export function ProfileCompare({ username }: { username: string }) {
  return (
    <ProfileShell username={username} tab="compare">
      {(profile) => <CompareTab profile={profile} />}
    </ProfileShell>
  );
}
