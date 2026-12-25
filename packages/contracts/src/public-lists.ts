import { z } from 'zod';
import { bookLanguage } from './books.js';
import type { ForumReference, Locale, MediaCard, UserRef } from './index.js';
import {
  viewingRouteArchiveInput,
  viewingRouteVoteInput,
  type ViewingRouteApprovals,
  type ViewingRouteReview,
} from './viewing-routes.js';

/**
 * Published lists. Members publish their own lists (COMMUNITY) and maintain official ones
 * (OFFICIAL, such as a film universe) together. New lists and changes are proposals that two
 * moderators or one admin decide on, like viewing routes. Only new titles, a new order or other
 * tags on an own published list go live directly. Authors can also ask for their published list to become an
 * official one: that is an OFFICIAL proposal for a COMMUNITY list (a promotion).
 *
 * Name, description and source exist per app language. The language a list was written in is
 * part of it, and English always exists, so that everybody can read every list.
 */
export const publishedListKinds = ['COMMUNITY', 'OFFICIAL'] as const;
export type PublishedListKind = (typeof publishedListKinds)[number];
export const publishedListSorts = ['popular', 'new'] as const;
export type PublishedListSort = (typeof publishedListSorts)[number];
/** Official community that holds the discussions of all published lists. */
export const PUBLISHED_LIST_COMMUNITY = 'public_lists';
export const PUBLISHED_LIST_LIMITS = {
  title: 80,
  description: 500,
  sourceUrl: 300,
  reason: 500,
  minItems: 2,
  maxItems: 500,
  tags: 5,
  /** Proposals in review or sent back, per member. */
  open: 5,
  /** New proposals within 24 hours, per member. */
  perDay: 10,
  /** Direct updates of own published lists within 24 hours, per member. */
  updatesPerDay: 30,
  /** Saved lists, per member. */
  saved: 500,
} as const;
/**
 * Optional tags for filtering. The vocabulary is fixed, so that every tag is translated and
 * nothing in it needs a review. Ids are stored: add new ones, never rename one.
 */
export const publishedListTagGroups = {
  kind: [
    'universe',
    'best-of',
    'awards',
    'classics',
    'hidden-gems',
    'starters',
    'adaptations',
    'true-stories',
  ],
  genre: [
    'action',
    'adventure',
    'animation',
    'anime',
    'comedy',
    'crime',
    'documentary',
    'drama',
    'fantasy',
    'history',
    'horror',
    'romance',
    'sci-fi',
    'thriller',
  ],
  mood: ['family', 'feel-good', 'date-night', 'marathon', 'halloween', 'christmas'],
} as const;
export type PublishedListTag =
  (typeof publishedListTagGroups)[keyof typeof publishedListTagGroups][number];
export const publishedListTags: readonly PublishedListTag[] =
  Object.values(publishedListTagGroups).flat();
/** The known tags among `values`, each once and in the order of the vocabulary. */
export const publishedListTagsFrom = (values: readonly string[]) =>
  publishedListTags.filter((tag) => values.includes(tag));
export interface PublishedListTagCount {
  tag: PublishedListTag;
  /** Lists that carry it, besides the tags that are chosen already. */
  count: number;
}
export const publishedListProposalStatuses = [
  'PENDING',
  'CHANGES_REQUESTED',
  'APPROVED',
  'REJECTED',
  'WITHDRAWN',
] as const;
export type PublishedListProposalStatus = (typeof publishedListProposalStatuses)[number];

const text = (max: number) => z.string().trim().max(max);
export const publishedListEntryInput = z
  .object({ kind: z.enum(['media', 'book']), id: z.uuid() })
  .strict();
export type PublishedListEntryInput = z.infer<typeof publishedListEntryInput>;
export const publishedListEntryKey = (entry: PublishedListEntryInput) =>
  entry.kind + ':' + entry.id;
export const publishedListEntries = z
  .array(publishedListEntryInput)
  .min(PUBLISHED_LIST_LIMITS.minItems)
  .max(PUBLISHED_LIST_LIMITS.maxItems)
  .refine(
    (items) => new Set(items.map(publishedListEntryKey)).size === items.length,
    'Jeder Titel darf nur einmal vorkommen.',
  );
/** The five app languages. */
export const publishedListLanguage = bookLanguage;
/** Every list has a version in this language; it stands in for missing translations. */
export const PUBLISHED_LIST_BASE_LANGUAGE = 'en' as const;
export const publishedListText = z
  .object({
    title: text(PUBLISHED_LIST_LIMITS.title).min(3),
    description: text(PUBLISHED_LIST_LIMITS.description).default(''),
    /** Empty when the page of the original or English version applies. */
    sourceUrl: z
      .string()
      .trim()
      .max(PUBLISHED_LIST_LIMITS.sourceUrl)
      .refine((value) => {
        try {
          const url = new URL(value);
          return url.protocol === 'https:' && !url.username && !url.password;
        } catch {
          return false;
        }
      }, 'Bitte eine https-Adresse angeben.')
      .nullable()
      .default(null),
  })
  .strict();
export type PublishedListText = z.infer<typeof publishedListText>;
export const publishedListTexts = z.partialRecord(publishedListLanguage, publishedListText);
export type PublishedListTexts = z.infer<typeof publishedListTexts>;
/** The texts of a list and the language they were written in. */
export interface PublishedListWording {
  language: Locale;
  texts: PublishedListTexts;
}
/** What a translation lacks, or null: English and the original language are required. */
export function publishedListTextGap({
  language,
  texts,
}: PublishedListWording): { language: Locale; field: 'title' | 'description' } | null {
  for (const code of [language, PUBLISHED_LIST_BASE_LANGUAGE])
    if (!texts[code]) return { language: code, field: 'title' };
  // Everyone without a translation reads the English version, so it has to be complete.
  if (
    !texts[PUBLISHED_LIST_BASE_LANGUAGE]!.description &&
    Object.values(texts).some((item) => item?.description)
  )
    return { language: PUBLISHED_LIST_BASE_LANGUAGE, field: 'description' };
  return null;
}
/** The texts for a reader; empty fields come from the English version, then the original. */
export function publishedListTextFor({ language, texts }: PublishedListWording, reader: Locale) {
  const order = [reader, PUBLISHED_LIST_BASE_LANGUAGE, language];
  const first = <K extends keyof PublishedListText>(field: K) =>
    order.map((code) => texts[code]?.[field]).find(Boolean);
  return {
    /** Language of the name. */
    language: order.find((code) => texts[code]) ?? language,
    title: first('title') ?? '',
    description: first('description') ?? '',
    sourceUrl: first('sourceUrl') ?? null,
  };
}
export function samePublishedListWording(a: PublishedListWording, b: PublishedListWording) {
  return (
    a.language === b.language &&
    publishedListLanguage.options.every((code) => {
      const [one, two] = [a.texts[code], b.texts[code]];
      return (
        one?.title === two?.title &&
        one?.description === two?.description &&
        one?.sourceUrl === two?.sourceUrl
      );
    })
  );
}
const wordingGap = {
  title: 'Der Name fehlt auf Englisch oder in der Originalsprache.',
  description: 'Bitte ergänze auch die englische Beschreibung.',
};
const wordingRule = (value: PublishedListWording, ctx: z.RefinementCtx) => {
  const gap = publishedListTextGap(value);
  if (gap)
    ctx.addIssue({
      code: 'custom',
      path: ['texts', gap.language, gap.field],
      message: wordingGap[gap.field],
    });
};
const content = {
  /** Language the list was written in. */
  language: publishedListLanguage,
  texts: publishedListTexts,
  ranked: z.boolean().default(false),
  tags: z
    .array(z.enum(publishedListTags))
    .max(PUBLISHED_LIST_LIMITS.tags)
    .default([])
    .transform(publishedListTagsFrom),
  items: publishedListEntries,
  /** Note to moderation; not shown on the list. */
  reason: text(PUBLISHED_LIST_LIMITS.reason).default(''),
};
export const publishedListCreateInput = z
  .object({
    ...content,
    kind: z.enum(publishedListKinds),
    /**
     * Published list this is a new version of, and the version it was made from. With the kind
     * OFFICIAL and an own COMMUNITY list, its author asks for it to become official.
     */
    base: z
      .object({ listId: z.uuid(), version: z.number().int().positive() })
      .strict()
      .nullable()
      .default(null),
    /** Own list this publication belongs to. */
    source: z
      .object({ kind: z.enum(['media', 'book']), id: z.uuid() })
      .strict()
      .nullable()
      .default(null),
  })
  .strict()
  .refine((value) => value.kind === 'COMMUNITY' || !value.source, {
    path: ['source'],
    message: 'Offizielle Listen gehören zu keiner eigenen Liste.',
  })
  .superRefine(wordingRule);
export type PublishedListCreateInput = z.infer<typeof publishedListCreateInput>;
export const publishedListUpdateInput = z
  .object({ ...content, revision: z.number().int().positive() })
  .strict()
  .superRefine(wordingRule);
export type PublishedListUpdateInput = z.infer<typeof publishedListUpdateInput>;
export const publishedListVoteInput = viewingRouteVoteInput;
export const publishedListArchiveInput = viewingRouteArchiveInput;
export const publishedListQuery = z
  .object({
    kind: z.enum(publishedListKinds).default('COMMUNITY'),
    sort: z.enum(publishedListSorts).default('popular'),
    page: z.coerce.number().int().min(1).max(500).default(1),
    q: text(80).default(''),
    /** Comma-separated; a list has to carry all of them. Unknown ones in old links do not count. */
    tags: text(200)
      .default('')
      .transform((value) => publishedListTagsFrom(value.split(','))),
  })
  .strict();
/** Which tags the lists of a search carry, for narrowing it down. */
export const publishedListTagQuery = publishedListQuery
  .pick({ q: true, tags: true })
  .extend({ kind: z.enum(publishedListKinds).optional() })
  .strict();

/** A title on a list. Null in place of the title when it is gone from the catalog. */
export type PublishedListTitle =
  | { kind: 'media'; media: Extract<ForumReference, { kind: 'media' }>['media'] }
  | { kind: 'book'; book: Extract<ForumReference, { kind: 'book' }>['book'] };
/** Own progress on a title: finished, started or planned; null when it is not tracked. */
export type PublishedListTitleState = 'DONE' | 'STARTED' | 'PLANNED' | null;
/** On the page of a list, films and series come with everything a cover card shows. */
export type PublishedListCard =
  { kind: 'media'; media: MediaCard } | Extract<PublishedListTitle, { kind: 'book' }>;
export type PublishedListItem = PublishedListCard & { state: PublishedListTitleState };
export interface PublishedListProgress {
  done: number;
  started: number;
  planned: number;
}
export interface PublishedListSummary {
  id: string;
  kind: PublishedListKind;
  /** In the language of the reader, otherwise in English. */
  title: string;
  description: string;
  /** Language of the title. */
  textLanguage: Locale;
  ranked: boolean;
  tags: PublishedListTag[];
  count: number;
  /** How many of each; a list may mix films, series and books. */
  counts: { movies: number; shows: number; books: number };
  /** The first titles, for the cover row. */
  covers: PublishedListTitle[];
  /** Null for official lists and deleted accounts. */
  author: UserRef | null;
  score: number;
  commentCount: number;
  changedAt: string;
  /** Null when signed out. */
  progress: PublishedListProgress | null;
  /** Saved by the reader; only they see it. */
  saved: boolean;
}
/** Why a list is on the home page: saved, under way, matching the own taste, or just popular. */
export type PublishedListHomeReason = 'SAVED' | 'STARTED' | 'TASTE' | 'POPULAR';
export interface PublishedListHome {
  items: (PublishedListSummary & { reason: PublishedListHomeReason })[];
}
export interface PublishedListPage {
  items: PublishedListSummary[];
  nextPage: number | null;
}
export interface PublishedListDetail extends PublishedListSummary, PublishedListWording {
  status: 'PUBLISHED' | 'ARCHIVED';
  sourceUrl: string | null;
  version: number;
  publishedAt: string;
  items: PublishedListItem[];
  /** Thread that carries votes and comments. */
  postId: string | null;
  myVote: -1 | 0 | 1;
  mine: boolean;
  /** Own open proposal for this list. */
  openProposalId: string | null;
  /** Signed-in members propose changes to official lists, authors change their own. */
  canPropose: boolean;
  /** Its author may ask for it to become an official list. */
  canPromote: boolean;
  canArchive: boolean;
}
/** Content of a version, for comparing a proposal with what is published. */
export interface PublishedListVersion extends PublishedListWording {
  ranked: boolean;
  tags: PublishedListTag[];
  items: PublishedListTitle[];
}
/** Short form for the own proposals and the review queue. */
export interface PublishedListProposalSummary {
  id: string;
  kind: PublishedListKind;
  title: string;
  status: PublishedListProposalStatus;
  count: number;
  author: UserRef | null;
  /** The published list; null until a new one is approved. */
  listId: string | null;
  /** A new version of a published list. */
  change: boolean;
  /** The list of a member is to become an official one, or became one. */
  promotion: boolean;
  approvals: ViewingRouteApprovals;
  decisionReason: string;
  submittedAt: string;
}
export interface PublishedListProposalPage {
  items: PublishedListProposalSummary[];
  nextPage: number | null;
}
export interface PublishedListProposalDetail extends PublishedListProposalSummary {
  content: PublishedListVersion;
  reason: string;
  revision: number;
  /** What is published now, for changes to a list. */
  current: PublishedListVersion | null;
  /** The published list changed in the meantime: the author has to save the proposal again. */
  outdated: boolean;
  /** The published list was taken down; `decisionReason` says why. */
  archived: boolean;
  /** Published official lists with a similar title. */
  similar: { id: string; title: string }[];
  reviews: ViewingRouteReview[];
  mine: boolean;
  canEdit: boolean;
  canReview: boolean;
}
/** Where an own list stands: published, in review, or neither. */
export interface PublishedListPublication {
  listId: string | null;
  proposalId: string | null;
  /** It became an official list, which no longer belongs to its author. */
  official: boolean;
  /** Titles or their order differ from the published version. */
  changed: boolean;
}
/** Submitting ends in a proposal, or changes the own published list directly. */
export type PublishedListSubmitResult =
  { proposalId: string; listId: null } | { proposalId: null; listId: string };
