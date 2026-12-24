import { z } from 'zod';
import type {
  ChannelIcon,
  CommunityAccent,
  Locale,
  MediaCard,
  PersonResult,
  UserRef,
} from './index.js';
import type { PublishedListTitle } from './public-lists.js';

/**
 * Quick search (Ctrl+K): one request for films, series, people, books, lists, members
 * and communities. Films, series and people come from a single cached TMDB multi search; books
 * (only the Taleshelf catalog, no external sources), lists, members and communities from the database.
 * A scope narrows the search to one group, shows more of it and skips TMDB when it is not needed.
 */
export const quickSearchScopes = [
  'all',
  'titles',
  'people',
  'books',
  'lists',
  'members',
  'communities',
] as const;
export type QuickSearchScope = (typeof quickSearchScopes)[number];
export const quickSearchQuery = z
  .object({
    q: z.string().trim().min(2).max(120),
    scope: z.enum(quickSearchScopes).default('all'),
  })
  .strict();
/** Results per group: a short preview in "all", a longer list within one scope. */
export const QUICK_SEARCH_LIMITS = {
  all: { titles: 6, people: 4, books: 3, lists: 3, members: 3, communities: 3 },
  scoped: 12,
} as const;
/** Scopes answered from TMDB; the others never reach it. */
export const quickSearchUsesTmdb = (scope: QuickSearchScope) =>
  scope === 'all' || scope === 'titles' || scope === 'people';

export interface QuickBook {
  id: string;
  title: string;
  author: string | null;
  year: number | null;
  coverUrl: string | null;
}
/** A published list, official or by a member. */
export interface QuickList {
  id: string;
  title: string;
  textLanguage: Locale;
  official: boolean;
  /** Name of the member who published it; null for official lists and deleted accounts. */
  author: string | null;
  count: number;
  /** The first title, for the picture. */
  cover: PublishedListTitle | null;
}
export interface QuickMember extends UserRef {
  verified: boolean;
}
export interface QuickCommunity {
  slug: string;
  name: string;
  memberCount: number;
  official: boolean;
  icon: ChannelIcon;
  accent: CommunityAccent;
  image: string | null;
}
export interface QuickSearch {
  q: string;
  scope: QuickSearchScope;
  /** TMDB: answered, not configured on this server, or currently unavailable (other groups stay). */
  tmdb: 'ok' | 'unconfigured' | 'unavailable' | 'skipped';
  /** The strongest group: people when TMDB ranks a person first (a name was searched). */
  lead: 'titles' | 'people';
  titles: MediaCard[];
  people: PersonResult[];
  books: QuickBook[];
  lists: QuickList[];
  members: QuickMember[];
  communities: QuickCommunity[];
}
