'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarDays,
  BookOpen,
  BookMarked,
  Film,
  Globe,
  Home,
  Library,
  LogOut,
  Moon,
  Search,
  Route,
  ScrollText,
  Shield,
  ShieldCheck,
  Settings,
  Lightbulb,
  Gift,
  PartyPopper,
  Sun,
  Tv,
  UserRound,
  UsersRound,
  MessagesSquare,
} from 'lucide-react';
import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Button,
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
  Select,
} from '@taleshelf/ui';
import {
  APP_VERSION,
  ONBOARDING_PATH,
  isLocale,
  locales,
  type Discovery,
} from '@taleshelf/contracts';
import { useSession } from './providers';
import { Logo } from './brand';
import { SocialLinks } from './social-links';
import { SiteMenuTab } from './site-menu';
import { SAVED_LISTS_HREF } from './site-links';
import { SearchPalette } from '../catalog/search/search-palette';
import { FloatingTips } from '../shared/feedback/floating-tip';
import { NavigationProgress } from './navigation-progress';
import {
  LibraryNavigation,
  MediaNavigation,
  SearchNavigation,
} from '../catalog/search/search-navigation';
import { NotificationBell } from './notifications';
import { Avatar } from '../shared/media/media';
import { api, ApiError } from '@taleshelf/ui/api';
import { tmdbImage } from '../../lib/format';
import { loginHref, useYearReviewWindow } from '../../lib/hooks';
import { useTheme } from '@taleshelf/ui/theme';
import { useI18n, type MessageKey } from '../../i18n';
import { localeNames } from '../../i18n/core';
import { useToast } from '../shared/feedback/toast';
import { RestrictionNotice } from '../account/restriction-notice';
import { useAppShell } from '../../lib/native/shell-context';
import { NativeShell } from './native-shell';
import { PullToRefresh } from './pull-to-refresh';

/**
 * `desktop`: shown in the top bar only; on phones the last tab opens a menu with everything.
 * `media`: grouped under one "Medien" dropdown in the top bar; the tab bar lists them directly.
 */
const navigation: {
  href: string;
  key: MessageKey;
  icon: typeof Home;
  desktop?: boolean;
  media?: boolean;
}[] = [
  { href: '/', key: 'nav.home', icon: Home },
  { href: '/movies', key: 'nav.movies', icon: Film, media: true },
  { href: '/shows', key: 'nav.shows', icon: Tv, media: true },
  { href: '/calendar', key: 'nav.calendar', icon: CalendarDays, desktop: true },
  { href: '/books', key: 'books.nav', icon: BookMarked, desktop: true, media: true },
  { href: '/community', key: 'nav.community', icon: MessagesSquare },
  { href: '/search', key: 'nav.browse', icon: Search },
  { href: '/library', key: 'nav.library', icon: Library },
  { href: '/profile', key: 'nav.profile', icon: UserRound, desktop: true },
];
function isActive(path: string, href: string) {
  if (href === '/') return path === '/';
  // The reading library belongs to "Bibliothek", like the film and series library.
  if (href === '/library' && path.startsWith('/books/library')) return true;
  return path === href || path.startsWith(href + '/');
}
function ThemeButton() {
  const { t } = useI18n();
  const { resolved, set } = useTheme();
  const next = resolved === 'dark' ? 'light' : 'dark';
  const label = next === 'light' ? t('nav.themeLight') : t('nav.themeDark');
  return (
    <button
      type="button"
      className="icon-button theme-button"
      onClick={() => set(next)}
      aria-label={label}
      title={label}
    >
      {resolved === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}
function LanguageMenu() {
  const { t, locale, setLocale } = useI18n();
  return (
    <Menu>
      <MenuTrigger
        className="icon-button language-button"
        aria-label={t('nav.language')}
        title={t('nav.language')}
      >
        <Globe size={18} />
        <span className="language-code">{locale.toUpperCase()}</span>
      </MenuTrigger>
      <MenuContent className="language-menu">
        <MenuLabel>{t('nav.language')}</MenuLabel>
        <MenuRadioGroup
          value={locale}
          onValueChange={(value) => isLocale(value) && setLocale(value)}
        >
          {locales.map((code) => (
            <MenuRadioItem key={code} value={code} lang={code}>
              {localeNames[code]}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}
function UserMenu() {
  const { session } = useSession();
  const { t, error } = useI18n();
  const toast = useToast();
  const user = session.user!;
  const moderator = session.roles.some((role) => role === 'admin' || role === 'moderator');
  const staff = session.roles.some((role) =>
    ['admin', 'moderator', 'developer', 'support', 'community_expert', 'editor'].includes(role),
  );
  async function logout() {
    try {
      const data = await api<{ url: string }>(
        '/auth/logout',
        { method: 'POST' },
        session.csrfToken,
      );
      window.location.assign(data.url);
    } catch (failure) {
      // Already signed out (elsewhere, expired, or ended on the server): show the signed-out app.
      if (failure instanceof ApiError && failure.status === 401) window.location.assign('/');
      else toast(error(failure), 'error');
    }
  }
  return (
    <Menu>
      <MenuTrigger className="avatar-button" aria-label={t('nav.account')}>
        <Avatar name={user.displayName} src={user.avatarUrl} size="sm" />
      </MenuTrigger>
      <MenuContent className="user-menu">
        <MenuLabel className="user-menu-head">
          <Avatar name={user.displayName} src={user.avatarUrl} size="sm" />
          <span>
            <strong>{user.displayName}</strong>
            <span>@{user.username}</span>
          </span>
        </MenuLabel>
        <MenuSeparator />
        <MenuLabel className="menu-group-label">{t('menu.yours')}</MenuLabel>
        <MenuItem asChild>
          <Link href={'/u/' + user.username}>
            <UserRound size={16} /> {t('nav.profile')}
          </Link>
        </MenuItem>
        <MenuItem asChild>
          <Link href="/library">
            <Library size={16} /> {t('nav.library')}
          </Link>
        </MenuItem>
        <MenuItem asChild>
          <Link href="/profile/diary">
            <BookOpen size={16} /> {t('nav.diary')}
          </Link>
        </MenuItem>
        <MenuSeparator />
        <MenuLabel className="menu-group-label">{t('menu.discover')}</MenuLabel>
        <MenuItem asChild>
          <Link href="/for-you">
            <Lightbulb size={16} /> {t('fy.title')}
          </Link>
        </MenuItem>
        <MenuItem asChild>
          <Link href="/recommendations">
            <Gift size={16} /> {t('reco.title')}
          </Link>
        </MenuItem>
        <MenuItem asChild>
          <Link href="/parties">
            <PartyPopper size={16} /> {t('party.nav')}
          </Link>
        </MenuItem>
        <MenuItem asChild>
          <Link href="/circles">
            <UsersRound size={16} /> {t('circle.nav')}
          </Link>
        </MenuItem>
        <MenuItem asChild>
          <Link href="/routes">
            <Route size={16} /> {t('route.title')}
          </Link>
        </MenuItem>
        <MenuSeparator />
        <MenuItem asChild>
          <Link href="/settings">
            <Settings size={16} /> {t('nav.settings')}
          </Link>
        </MenuItem>
        <MenuItem asChild>
          <Link href="/changelog">
            <ScrollText size={16} /> {t('menu.changes')}
            <span className="menu-meta">{APP_VERSION}</span>
          </Link>
        </MenuItem>
        {(moderator || staff) && (
          <>
            <MenuSeparator />
            <MenuLabel className="menu-group-label">{t('menu.team')}</MenuLabel>
            <div className="menu-row">
              {moderator && (
                <MenuItem asChild>
                  <Link href="/moderation">
                    <Shield size={16} /> {t('menu.moderation')}
                  </Link>
                </MenuItem>
              )}
              {staff && (
                <MenuItem asChild>
                  <a href="/staff">
                    <ShieldCheck size={16} /> {t('menu.staff')}
                  </a>
                </MenuItem>
              )}
            </div>
          </>
        )}
        <MenuSeparator />
        <MenuItem className="menu-item-danger" onSelect={() => void logout()}>
          <LogOut size={16} /> {t('nav.logout')}
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
function PosterWall() {
  const { t } = useI18n();
  const query = useQuery({
    queryKey: ['catalog', 'MOVIE', 'trending', 1],
    staleTime: 600000,
    queryFn: () => api<Discovery>('/catalog?type=MOVIE&list=trending&page=1'),
  });
  const posters = (query.data?.items ?? []).filter((item) => item.posterPath).slice(0, 14);
  if (!posters.length) return <div className="poster-wall is-empty" aria-hidden="true" />;
  return (
    <div className="poster-wall" aria-hidden="true" title={t('footer.backdrop')}>
      {posters.map((item) => (
        <img key={item.id} src={tmdbImage(item.posterPath, 'w185')!} alt="" loading="lazy" />
      ))}
    </div>
  );
}
function Footer() {
  const { t, locale, setLocale } = useI18n();
  const { session } = useSession();
  const user = session.user;
  // The year in review is only reachable in December.
  const yearOpen = useYearReviewWindow().data?.open === true;
  const links: { title: MessageKey; items: { href: string; key: MessageKey }[] }[] = [
    {
      title: 'footer.discover',
      items: [
        { href: '/movies?list=trending', key: 'home.trendingMovies' },
        { href: '/shows?list=trending', key: 'home.trendingShows' },
        { href: '/movies?list=now_playing', key: 'list.now_playing' },
        { href: '/movies?list=upcoming', key: 'list.upcoming' },
        { href: '/shows?list=top_rated', key: 'home.topShows' },
        { href: '/books', key: 'books.title' },
        { href: '/search?type=lists', key: 'search.kindLists' },
      ],
    },
    {
      title: 'footer.yours',
      items: [
        { href: '/library', key: 'nav.library' },
        { href: '/library?status=WATCHING', key: 'home.continue' },
        { href: '/calendar', key: 'nav.calendar' },
        { href: '/profile/diary', key: 'nav.diary' },
        { href: '/profile/stats', key: 'nav.stats' },
        ...(yearOpen ? [{ href: '/year', key: 'year.nav' as const }] : []),
        { href: '/parties', key: 'party.nav' },
        { href: '/circles', key: 'circle.nav' },
        { href: '/routes', key: 'route.title' },
        { href: SAVED_LISTS_HREF, key: 'site.savedLists' },
        { href: '/for-you', key: 'fy.title' },
        { href: '/recommendations', key: 'reco.title' },
        { href: '/settings', key: 'nav.settings' },
      ],
    },
    {
      title: 'footer.taleshelf',
      items: [
        { href: '/about', key: 'footer.about' },
        { href: '/guidelines', key: 'footer.guidelines' },
        { href: '/privacy', key: 'footer.privacy' },
        { href: '/copyright', key: 'footer.copyright' },
        { href: '/imprint', key: 'footer.imprint' },
        { href: '/roadmap', key: 'footer.roadmap' },
        { href: '/download', key: 'footer.apps' },
        { href: '/brand', key: 'footer.brandKit' },
        { href: '/developers', key: 'developer.title' },
        { href: '/support', key: 'menu.support' },
        { href: '/rankings', key: 'nav.rankings' },
        { href: '/site-stats', key: 'nav.siteStats' },
      ],
    },
  ];
  return (
    <footer className="footer">
      <div className="container">
        <section className="footer-cta" aria-labelledby="footer-cta-title">
          <PosterWall />
          <div className="footer-cta-copy">
            <h2 id="footer-cta-title">{user ? t('footer.userTitle') : t('footer.ctaTitle')}</h2>
            <p>{user ? t('footer.userText') : t('footer.ctaText')}</p>
            <div className="button-row">
              {user ? (
                <>
                  <Button asChild size="lg">
                    <Link href="/library">
                      {t('footer.userButton')} <ArrowRight size={16} />
                    </Link>
                  </Button>
                  <Button asChild size="lg" variant="secondary">
                    <Link href="/profile/stats">{t('footer.userSecondary')}</Link>
                  </Button>
                </>
              ) : (
                <>
                  <Button asChild size="lg">
                    <a href={loginHref('/', true)}>
                      {t('footer.ctaButton')} <ArrowRight size={16} />
                    </a>
                  </Button>
                  <Button asChild size="lg" variant="secondary">
                    <Link href="/movies">{t('footer.ctaSecondary')}</Link>
                  </Button>
                </>
              )}
            </div>
          </div>
        </section>
        <div className="footer-grid">
          <div className="footer-brand">
            <Logo />
            <p className="footer-tagline">{t('footer.tagline')}</p>
            <p>{t('footer.description')}</p>
            <SocialLinks />
            <label className="footer-language">
              <Globe size={15} aria-hidden="true" />
              <span className="sr-only">{t('nav.language')}</span>
              <Select
                label={t('nav.language')}
                value={locale}
                onValueChange={(value) => isLocale(value) && setLocale(value)}
              >
                {locales.map((code) => (
                  <option key={code} value={code} lang={code}>
                    {localeNames[code]}
                  </option>
                ))}
              </Select>
            </label>
          </div>
          {links.map((group) => (
            <nav key={group.title} aria-label={t(group.title)} className="footer-column">
              <h2>{t(group.title)}</h2>
              <ul>
                {group.items.map((item) => (
                  <li key={item.href}>
                    <Link href={item.href}>{t(item.key)}</Link>
                  </li>
                ))}
                {group.title === 'footer.taleshelf' && (
                  <>
                    <li>
                      <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer">
                        {t('footer.tmdb')}
                      </a>
                    </li>
                    <li>
                      <a href="https://www.justwatch.com" target="_blank" rel="noreferrer">
                        JustWatch
                      </a>
                    </li>
                    <li>
                      <a href="https://hardcover.app" target="_blank" rel="noreferrer">
                        {t('footer.hardcover')}
                      </a>
                    </li>
                  </>
                )}
              </ul>
            </nav>
          ))}
        </div>
        <div className="footer-bottom">
          {/* TMDB terms, section 3: official logo plus notice; smaller than Taleshelf's own logo. */}
          <p className="footer-attribution">
            <a
              href="https://www.themoviedb.org"
              target="_blank"
              rel="noreferrer"
              className="tmdb-logo"
            >
              <img src="/brand/tmdb.svg" alt={t('footer.tmdbLogo')} width={92} height={12} />
            </a>
            <span>{t('footer.note')}</span>
          </p>
          {/* Version, copyright and design credit side by side on one line. */}
          <p className="footer-credits">
            <Link href="/changelog">v{APP_VERSION}</Link>
            <span aria-hidden="true">·</span>
            <span>© {new Date().getFullYear()} Taleshelf</span>
            <span aria-hidden="true">·</span>
            <span className="footer-design">
              {t('footer.designed')}{' '}
              <a href="https://yoolink.de" target="_blank" rel="noreferrer">
                Yoolink
              </a>
            </span>
          </p>
        </div>
      </div>
    </footer>
  );
}
/** Keyboard focus or an open menu keep the top bar shown and solid (see .topnav in CSS). */
const barActive = ":has(:focus-visible, [aria-expanded='true'])";
export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { t, locale } = useI18n();
  const { session, loading, error } = useSession();
  // Inside the Taleshelf app: no website footer (legal notices live in Settings → About Taleshelf).
  const shell = useAppShell();
  // The first steps keep the page calm: logo, language, theme and account, nothing to wander off.
  const focused = path === ONBOARDING_PATH;
  const [searchOpen, setSearchOpen] = useState(false);
  // The bar folds away while scrolling down and slides back (solid) on the way up; over a banner
  // it is see-through only at the very top (see .topnav in CSS).
  const bar = useRef<HTMLElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [barPath, setBarPath] = useState(path);
  if (barPath !== path) {
    setBarPath(path);
    setHidden(false);
  }
  useEffect(() => {
    let last = Math.max(0, window.scrollY);
    let travel = 0;
    let frame = 0;
    const update = () => {
      frame = 0;
      const y = Math.max(0, window.scrollY);
      const delta = y - last;
      last = y;
      setScrolled(y > 2);
      // Distance in one direction, so small jitters and momentum ends do not toggle the bar.
      travel =
        delta === 0 ? travel : Math.sign(delta) === Math.sign(travel) ? travel + delta : delta;
      if (y < 80 || travel < -6) setHidden(false);
      else if (travel > 12 && !bar.current?.matches(barActive)) setHidden(true);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);
  // Window width, language and sign-in state decide how much fits: the bar steps down (CSS
  // `data-fit` 1 to 5) until nothing is cut off, instead of guessing with fixed breakpoints.
  const signedIn = Boolean(session.user);
  useEffect(() => {
    const header = bar.current;
    const inner = header?.querySelector<HTMLElement>('.topnav-inner');
    const actions = inner?.querySelector<HTMLElement>('.topnav-actions');
    if (!header || !inner || !actions) return;
    // The actions may narrow, so their own overflow counts too (it ends inside the bar's padding).
    const overflows = (box: HTMLElement) => box.scrollWidth > box.clientWidth;
    const fit = () => {
      delete header.dataset.fit;
      for (let level = 1; level <= 5 && (overflows(inner) || overflows(actions)); level++)
        header.dataset.fit = String(level);
    };
    fit();
    void document.fonts?.ready.then(fit);
    const observer = new ResizeObserver(fit);
    observer.observe(inner);
    return () => observer.disconnect();
  }, [locale, signedIn, loading]);
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen((current) => !current);
      } else if (event.key === '/' && !typing && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
  // The own profile lives at its public address.
  const items = navigation.map((item) =>
    item.href === '/profile' && session.user
      ? { ...item, href: '/u/' + session.user.username }
      : item,
  );
  return (
    <div className="app">
      <Suspense fallback={null}>
        <NavigationProgress />
      </Suspense>
      <a className="skip-link" href="#main">
        {t('nav.skip')}
      </a>
      <header
        ref={bar}
        className="topnav"
        data-scrolled={scrolled || undefined}
        data-hidden={hidden || undefined}
      >
        <div className="container topnav-inner">
          <Link className="brand" href="/" aria-label={t('nav.homeAria')}>
            <Logo />
          </Link>
          <nav aria-label={t('nav.main')} className="topnav-links" hidden={focused}>
            {items.map((item) =>
              item.href === '/search' ? (
                <SearchNavigation key={item.href} />
              ) : item.href === '/library' ? (
                <LibraryNavigation key={item.href} />
              ) : item.media ? (
                // The first grouped item stands in for the whole "Medien" group.
                item === items.find((other) => other.media) && <MediaNavigation key="media" />
              ) : (
                <Link
                  key={item.href}
                  href={item.href}
                  className="topnav-link"
                  data-nav={item.key.slice(4)}
                  aria-current={isActive(path, item.href) ? 'page' : undefined}
                >
                  {t(item.key)}
                </Link>
              ),
            )}
          </nav>
          <div className="topnav-actions">
            <button
              type="button"
              className="search-trigger"
              hidden={focused}
              onClick={() => setSearchOpen(true)}
              aria-label={t('nav.search')}
              aria-keyshortcuts="Control+K"
            >
              <Search size={17} />
              <span className="search-trigger-text">{t('nav.searchShort')}</span>
              <kbd>{t('nav.searchKey')}</kbd>
            </button>
            <LanguageMenu />
            <ThemeButton />
            {session.user ? (
              <>
                <NotificationBell />
                <UserMenu />
              </>
            ) : loading ? (
              <span className="avatar-placeholder" aria-hidden="true" />
            ) : (
              <>
                <Button asChild variant="ghost" className="login-link">
                  <a href={loginHref(path || '/')}>{t('nav.login')}</a>
                </Button>
                <Button asChild className="register-link">
                  <a href={loginHref(path || '/', true)}>{t('nav.register')}</a>
                </Button>
              </>
            )}
          </div>
        </div>
      </header>
      {error && (
        <div className="global-error" role="alert">
          {t('nav.sessionError')}
        </div>
      )}
      <RestrictionNotice />
      <main id="main" className="main">
        {children}
      </main>
      {!shell && !focused && <Footer />}
      <nav className="tabbar" aria-label={t('nav.mobile')} hidden={focused}>
        {/* Search stays in the top bar on phones; six tabs keep their labels readable. */}
        {items
          .filter((item) => item.href !== '/search' && !item.desktop)
          .map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="tabbar-link"
              aria-current={isActive(path, item.href) ? 'page' : undefined}
            >
              <item.icon size={21} strokeWidth={isActive(path, item.href) ? 2.3 : 1.8} />
              <span>{t(item.key)}</span>
            </Link>
          ))}
        <SiteMenuTab path={path || '/'} />
      </nav>
      <SearchPalette open={searchOpen} onOpenChange={setSearchOpen} />
      <FloatingTips />
      <NativeShell />
      <PullToRefresh />
    </div>
  );
}
