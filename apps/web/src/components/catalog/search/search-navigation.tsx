'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  BarChart3,
  BookMarked,
  ChevronDown,
  Clapperboard,
  Film,
  Search,
  Trophy,
  Tv,
  UserRound,
  Users,
  List as ListIcon,
} from 'lucide-react';
import { useI18n, type MessageKey } from '../../../i18n';

/**
 * Top-bar entry with a hover/focus panel. With `href` the label is a link and a chevron toggles
 * the panel; without it the whole label is the toggle (for groups without their own page).
 */
function NavDropdown({
  label,
  href,
  active,
  menuLabel,
  className,
  panelClassName,
  children,
}: {
  label: string;
  href?: string;
  active: boolean;
  menuLabel: string;
  className: string;
  panelClassName: string;
  children: ReactNode;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLAnchorElement & HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const id = useId();
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
  };
  useEffect(() => () => clear(), []);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (root.current?.contains(document.activeElement)) trigger.current?.focus();
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  const openFirst = (event: React.KeyboardEvent) => {
    if (event.key !== 'ArrowDown') return;
    event.preventDefault();
    setOpen(true);
    requestAnimationFrame(() =>
      root.current?.querySelector<HTMLAnchorElement>('.' + panelClassName + ' a')?.focus(),
    );
  };
  const toggle = () => {
    clear();
    setOpen(!open);
  };
  return (
    <div
      className={'nav-dropdown ' + className}
      ref={root}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') {
          clear();
          timer.current = setTimeout(() => setOpen(true), 100);
        }
      }}
      onPointerLeave={() => {
        clear();
        timer.current = setTimeout(() => {
          if (!root.current?.contains(document.activeElement)) setOpen(false);
        }, 160);
      }}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      {href ? (
        <div className="search-nav-trigger">
          <Link
            href={href}
            ref={trigger}
            className="topnav-link"
            aria-current={active ? 'page' : undefined}
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen(false)}
            onFocus={() => {
              clear();
              setOpen(true);
            }}
            onKeyDown={openFirst}
          >
            {label}
          </Link>
          <button
            type="button"
            aria-label={menuLabel}
            aria-expanded={open}
            aria-controls={id}
            onClick={toggle}
          >
            <ChevronDown size={12} />
          </button>
        </div>
      ) : (
        <button
          type="button"
          ref={trigger}
          // A group has no page of its own; the underline marks the active section instead.
          className={'topnav-link nav-group-trigger' + (active ? ' is-active' : '')}
          aria-expanded={open}
          aria-controls={id}
          aria-label={menuLabel}
          onClick={toggle}
          onKeyDown={openFirst}
        >
          {label}
          <ChevronDown size={12} aria-hidden="true" />
        </button>
      )}
      {open && (
        <div
          id={id}
          className={'search-nav-panel ' + panelClassName}
          aria-label={menuLabel}
          onClick={() => setOpen(false)}
        >
          {children}
        </div>
      )}
    </div>
  );
}
type Category = {
  href: string;
  title: MessageKey;
  hint: MessageKey;
  Icon: typeof Film;
  links: { href: string; label: MessageKey }[];
};
function Categories({ items }: { items: Category[] }) {
  const { t } = useI18n();
  return (
    <div className="search-nav-categories">
      {items.map((section) => (
        <div className="search-nav-category" key={section.href}>
          <section.Icon size={21} aria-hidden="true" />
          <div>
            <Link href={section.href}>
              <strong>{t(section.title)}</strong>
              <small>{t(section.hint)}</small>
            </Link>
            <div className="search-nav-shortcuts">
              {section.links.map((link) => (
                <Link key={link.href} href={link.href}>
                  {t(link.label)}
                </Link>
              ))}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
const lists = (base: string, names: string[]) =>
  names.map((name) => ({ href: base + '?list=' + name, label: ('list.' + name) as MessageKey }));
export function SearchNavigation() {
  const { t } = useI18n();
  const path = usePathname();
  return (
    <NavDropdown
      label={t('nav.browse')}
      href="/search"
      active={path.startsWith('/search') || path === '/rankings' || path === '/site-stats'}
      menuLabel={t('searchUi.menu')}
      className="search-navigation"
      panelClassName="search-nav-panel-search"
    >
      <Link href="/search" className="search-nav-all">
        <Search size={17} />
        <span>
          <strong>{t('searchUi.allSearch')}</strong>
          <small>{t('searchUi.allHint')}</small>
        </span>
      </Link>
      <Categories
        items={[
          {
            href: '/search/movies',
            title: 'nav.movies',
            hint: 'searchUi.movieHint',
            Icon: Film,
            links: lists('/search/movies', ['top_rated', 'trending', 'upcoming']),
          },
          {
            href: '/search/shows',
            title: 'nav.shows',
            hint: 'searchUi.showHint',
            Icon: Tv,
            links: lists('/search/shows', ['top_rated', 'trending', 'on_the_air']),
          },
          {
            href: '/books',
            title: 'books.nav',
            hint: 'nav.bookSearchHint',
            Icon: BookMarked,
            links: [
              { href: '/books#books-trending', label: 'books.trending' },
              { href: '/books#books-bestsellers', label: 'books.bestsellers' },
              { href: '/books?source=external', label: 'books.sourceRemote' },
            ],
          },
        ]}
      />
      <div className="search-nav-people">
        <Link href="/search?type=person">
          <UserRound size={15} />
          {t('search.kindPeople')}
        </Link>
        <Link href="/search?type=user">
          <Users size={15} />
          {t('search.kindUsers')}
        </Link>
        <Link href="/search?type=lists">
          <ListIcon size={15} />
          {t('search.kindLists')}
        </Link>
        <Link href="/rankings">
          <Trophy size={15} />
          {t('nav.rankings')}
        </Link>
        <Link href="/site-stats">
          <BarChart3 size={15} />
          {t('nav.siteStats')}
        </Link>
      </div>
    </NavDropdown>
  );
}
/** Films, series and books share one top-bar entry; each keeps its own discovery page. */
export function MediaNavigation() {
  const { t } = useI18n();
  const path = usePathname();
  const active =
    !path.startsWith('/books/library') &&
    ['/movies', '/shows', '/books', '/media'].some(
      (base) => path === base || path.startsWith(base + '/'),
    );
  return (
    <NavDropdown
      label={t('nav.media')}
      active={active}
      menuLabel={t('nav.mediaMenu')}
      className="media-navigation"
      panelClassName="media-nav-panel"
    >
      <Categories
        items={[
          {
            href: '/movies',
            title: 'nav.movies',
            hint: 'nav.movieHint',
            Icon: Film,
            links: lists('/movies', ['trending', 'now_playing', 'upcoming']),
          },
          {
            href: '/shows',
            title: 'nav.shows',
            hint: 'nav.showHint',
            Icon: Tv,
            links: lists('/shows', ['trending', 'on_the_air', 'top_rated']),
          },
          {
            href: '/books',
            title: 'books.nav',
            hint: 'nav.bookHint',
            Icon: BookMarked,
            links: [
              { href: '/books', label: 'common.search' },
              { href: '/books/library', label: 'books.myShelf' },
              { href: '/books/contributions', label: 'books.contrib.mine' },
            ],
          },
        ]}
      />
    </NavDropdown>
  );
}
/** "Bibliothek": the own film/series library and the own reading library, each with shortcuts. */
export function LibraryNavigation() {
  const { t } = useI18n();
  const path = usePathname();
  const active =
    path === '/library' || path.startsWith('/library/') || path.startsWith('/books/library');
  return (
    <NavDropdown
      label={t('nav.library')}
      href="/library"
      active={active}
      menuLabel={t('nav.libraryMenu')}
      className="library-navigation"
      panelClassName="library-nav-panel"
    >
      <Categories
        items={[
          {
            href: '/library',
            title: 'nav.libraryScreen',
            hint: 'nav.libraryScreenHint',
            Icon: Clapperboard,
            links: [
              { href: '/library?status=WATCHING', label: 'status.WATCHING' },
              { href: '/library?status=PLANNING', label: 'status.PLANNING' },
              { href: '/library?status=COMPLETED', label: 'status.COMPLETED' },
            ],
          },
          {
            href: '/books/library',
            title: 'nav.libraryBooks',
            hint: 'nav.libraryBooksHint',
            Icon: BookMarked,
            links: [
              { href: '/books/library?status=READING', label: 'books.status.READING' },
              { href: '/books/library?status=PLANNING', label: 'books.status.PLANNING' },
              { href: '/books/library?status=COMPLETED', label: 'books.status.COMPLETED' },
            ],
          },
        ]}
      />
    </NavDropdown>
  );
}
