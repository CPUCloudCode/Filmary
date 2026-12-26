import {
  BarChart3,
  BookMarked,
  BookOpen,
  Bookmark,
  Bug,
  CalendarDays,
  ChartNoAxesColumn,
  Clapperboard,
  Film,
  Gift,
  Library,
  LifeBuoy,
  Lightbulb,
  List,
  Map,
  MessageSquareText,
  MessagesSquare,
  PartyPopper,
  Route,
  ScrollText,
  Search,
  ThumbsUp,
  Trophy,
  Tv,
  UserRound,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import type { MessageKey } from '../../i18n';

export interface SiteLink {
  href: string;
  key: MessageKey;
  icon: LucideIcon;
  /** Only useful with an account. */
  account?: boolean;
}
export const SAVED_LISTS_HREF = '/search?type=lists&group=saved';

/**
 * Every area of the site by topic. The menu on phones shows all of it, the quick search its
 * places to browse; phones and the apps have no other way to the pages of the footer.
 */
const movies: SiteLink = { href: '/movies', key: 'nav.movies', icon: Film };
const shows: SiteLink = { href: '/shows', key: 'nav.shows', icon: Tv };
const books: SiteLink = { href: '/books', key: 'books.title', icon: BookOpen };
const lists: SiteLink = { href: '/search?type=lists', key: 'search.kindLists', icon: List };
const routes: SiteLink = { href: '/routes', key: 'route.title', icon: Route };
const people: SiteLink = {
  href: '/search?type=person',
  key: 'search.kindPeople',
  icon: Clapperboard,
};
const members: SiteLink = { href: '/search?type=user', key: 'search.kindUsers', icon: UserRound };
const community: SiteLink = { href: '/community', key: 'nav.community', icon: MessagesSquare };
const library: SiteLink = { href: '/library', key: 'nav.library', icon: Library, account: true };
const calendar: SiteLink = { href: '/calendar', key: 'nav.calendar', icon: CalendarDays };
const rankings: SiteLink = { href: '/rankings', key: 'nav.rankings', icon: Trophy };
const siteStats: SiteLink = { href: '/site-stats', key: 'nav.siteStats', icon: BarChart3 };

export const siteLinks = {
  discover: [
    movies,
    shows,
    books,
    lists,
    routes,
    { href: '/for-you', key: 'fy.title', icon: ThumbsUp },
    people,
    { href: '/search', key: 'site.search', icon: Search },
    calendar,
  ],
  yours: [
    library,
    { href: '/books/library', key: 'books.myShelf', icon: BookMarked, account: true },
    { href: SAVED_LISTS_HREF, key: 'site.savedLists', icon: Bookmark, account: true },
    { href: '/profile/diary', key: 'nav.diary', icon: ScrollText, account: true },
    { href: '/profile/stats', key: 'nav.stats', icon: ChartNoAxesColumn, account: true },
    { href: '/recommendations', key: 'reco.title', icon: Gift, account: true },
  ],
  together: [
    community,
    members,
    { href: '/parties', key: 'party.nav', icon: PartyPopper, account: true },
    { href: '/circles', key: 'circle.nav', icon: UsersRound, account: true },
    rankings,
    siteStats,
  ],
  help: [
    { href: '/support', key: 'menu.support', icon: LifeBuoy },
    { href: '/support/report', key: 'site.report', icon: Bug },
    { href: '/support/tickets', key: 'site.tickets', icon: MessageSquareText, account: true },
    { href: '/support/ideas', key: 'site.ideas', icon: Lightbulb },
    { href: '/roadmap', key: 'footer.roadmap', icon: Map },
    { href: '/changelog', key: 'menu.changes', icon: ScrollText },
  ],
} satisfies Record<string, SiteLink[]>;

/** "Jump to" in the quick search. */
export const jumpLinks: SiteLink[] = [
  movies,
  shows,
  books,
  lists,
  people,
  members,
  community,
  routes,
  calendar,
  library,
  rankings,
  siteStats,
];
/** Plain links; `/download` makes no sense inside the apps. */
export const legalLinks: { href: string; key: MessageKey }[] = [
  { href: '/about', key: 'footer.about' },
  { href: '/guidelines', key: 'footer.guidelines' },
  { href: '/privacy', key: 'footer.privacy' },
  { href: '/copyright', key: 'footer.copyright' },
  { href: '/imprint', key: 'footer.imprint' },
  { href: '/download', key: 'footer.apps' },
  { href: '/developers', key: 'developer.title' },
  { href: '/brand', key: 'footer.brandKit' },
];
