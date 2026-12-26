import { z } from 'zod';
import type { Locale, MediaCard, UserRef } from './index.js';
import {
  BASE_LANGUAGE,
  WORDING_LIMITS,
  wordingLanguage,
  wordingRule,
  wordingTexts,
  type Wording,
} from './wording.js';

type RouteStep = {
  id: string;
  tmdbId: string;
  optional?: boolean;
} & (
  | { kind: 'movie' }
  | { kind: 'episode'; season: number; episode: number }
  | { kind: 'season'; season: number; episodes: number }
);

interface Route {
  id: string;
  version: number;
  title: string;
  source: string;
  /** The title the route leads to: a film, a series (`season: null`) or one of its seasons. */
  goal: { tmdbId: string; type: 'MOVIE' | 'TV'; season: number | null };
  steps: RouteStep[];
}

/** Editorial routes, maintained in code. Everything else is proposed by members (see below). */
export const viewingRoutes: Route[] = [
  {
    id: 'clone-wars',
    version: 2,
    title: 'The Clone Wars',
    source: 'https://www.starwars.com/news/star-wars-the-clone-wars-chronological-episodeorder',
    goal: { tmdbId: '4194', type: 'TV', season: null },
    steps: [
      { id: 'attack', tmdbId: '1894', kind: 'movie', optional: true },
      { id: 'cat', tmdbId: '4194', kind: 'episode', season: 2, episode: 16 },
      { id: 'enemy', tmdbId: '4194', kind: 'episode', season: 1, episode: 16 },
      { id: 'clone-film', tmdbId: '12180', kind: 'movie' },
    ],
  },
  {
    id: 'andor',
    version: 2,
    title: 'Andor → Rogue One',
    source: 'https://www.starwars.com/news/star-wars-movies-and-series-guide',
    goal: { tmdbId: '330459', type: 'MOVIE', season: null },
    steps: [
      { id: 'andor-one', tmdbId: '83867', kind: 'season', season: 1, episodes: 12 },
      { id: 'andor-two', tmdbId: '83867', kind: 'season', season: 2, episodes: 12 },
    ],
  },
];

export type ViewingRouteMedia = Pick<MediaCard, 'id' | 'title' | 'type' | 'posterPath'>;

export interface ViewingRouteProgress {
  steps: {
    id: string;
    media: ViewingRouteMedia | null;
    /** Null when the catalog does not have enough data to calculate progress. */
    seen: number | null;
    total: number;
  }[];
}

/* ───────────── Routes proposed by members ───────────── */

/**
 * Members propose routes; moderation approves them like book catalogue proposals. Two moderators
 * or one admin decide, in both directions; reaching the rule publishes the route at once.
 * Every route leads to one title and names what to watch before it. A mere order or collection of
 * titles is a list.
 * Name, description, source and the notes on the steps exist per app language, like on lists.
 */
export const VIEWING_ROUTE_RULE = { moderators: 2, admins: 1 } as const;
export const VIEWING_ROUTE_LIMITS = {
  ...WORDING_LIMITS,
  note: 200,
  /** Main steps on the way to the goal, which is not a step itself. */
  minSteps: 1,
  maxSteps: 40,
  /** Proposals in review or sent back, per member. */
  open: 5,
  /** New proposals within 24 hours, per member. */
  perDay: 10,
} as const;
export const viewingRouteStatuses = [
  'PENDING',
  'CHANGES_REQUESTED',
  'APPROVED',
  'REJECTED',
  'WITHDRAWN',
  /** Replaced by a newer approved version. */
  'SUPERSEDED',
  /** Taken down by moderation after it was published. */
  'ARCHIVED',
] as const;
export type ViewingRouteStatus = (typeof viewingRouteStatuses)[number];

export type ViewingRouteNotes = Partial<Record<Locale, string>>;
const text = (max: number) => z.string().trim().max(max);
/** Per language; shown to everyone, so without spoilers. */
export const viewingRouteNotes = z
  .partialRecord(wordingLanguage, text(VIEWING_ROUTE_LIMITS.note))
  .default({})
  .transform((notes): ViewingRouteNotes =>
    Object.fromEntries(Object.entries(notes).filter(([, note]) => note)),
  );
const stepBase = {
  mediaId: z.uuid(),
  optional: z.boolean().default(false),
  /** Why this step comes here. */
  notes: viewingRouteNotes,
};
const season = z.number().int().min(0).max(999);
/** What the route leads to: a film, a whole series (without a season) or one of its seasons. */
export const viewingRouteGoalInput = z
  .object({
    mediaId: z.uuid(),
    season: season.nullable().default(null),
    notes: viewingRouteNotes,
  })
  .strict();
export type ViewingRouteGoalInput = z.infer<typeof viewingRouteGoalInput>;
export const viewingRouteStepInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('movie'), ...stepBase }).strict(),
  /** All regular seasons; specials are steps of their own. */
  z.object({ kind: z.literal('series'), ...stepBase }).strict(),
  z.object({ kind: z.literal('season'), ...stepBase, season }).strict(),
  z
    .object({
      kind: z.literal('episode'),
      ...stepBase,
      season,
      episode: z.number().int().min(0).max(9999),
    })
    .strict(),
]);
export type ViewingRouteStepInput = z.infer<typeof viewingRouteStepInput>;

/** Stable id of a step within a route: what is watched, not where it stands. */
export function viewingRouteStepId(step: ViewingRouteStepInput) {
  return [
    step.mediaId,
    ...(step.kind === 'movie' || step.kind === 'series' ? [] : [step.season]),
    ...(step.kind === 'episode' ? [step.episode] : []),
  ].join(':');
}
/** Never the id of a step, because the goal is not one. */
export const viewingRouteGoalId = ({
  mediaId,
  season,
}: Pick<ViewingRouteGoalInput, 'mediaId' | 'season'>) =>
  season === null ? mediaId : mediaId + ':' + season;
/**
 * Whether a step is part of the goal. A route to a whole series may name its seasons and episodes:
 * it then says in which order to watch that series.
 */
export const viewingRouteStepInGoal = (
  goal: Pick<ViewingRouteGoalInput, 'mediaId' | 'season'>,
  step: { mediaId: string; kind: ViewingRouteStepInput['kind']; season?: number | null },
) =>
  step.mediaId === goal.mediaId &&
  (step.kind === 'movie' || step.kind === 'series' || step.season === goal.season);
/** Whether a season or episode is part of a series that is a step as a whole. */
export const viewingRouteStepCovered = (
  step: ViewingRouteStepInput,
  steps: readonly ViewingRouteStepInput[],
) =>
  (step.kind === 'season' || step.kind === 'episode') &&
  step.season > 0 &&
  steps.some((other) => other.kind === 'series' && other.mediaId === step.mediaId);
/** A note for a reader: their language, then English, then whatever it was written in. */
export function viewingRouteNoteFor(notes: ViewingRouteNotes, reader: Locale, original: Locale) {
  return notes[reader] ?? notes[BASE_LANGUAGE] ?? notes[original] ?? '';
}
/** The first step or goal whose note is missing in English, or -1. */
export const viewingRouteNoteGap = (steps: { notes: ViewingRouteNotes }[]) =>
  steps.findIndex(({ notes }) => Object.keys(notes).length > 0 && !notes[BASE_LANGUAGE]);
const content = {
  /** Language the route was written in. */
  language: wordingLanguage,
  texts: wordingTexts,
  goal: viewingRouteGoalInput,
  steps: z
    .array(viewingRouteStepInput)
    .min(VIEWING_ROUTE_LIMITS.minSteps)
    .max(VIEWING_ROUTE_LIMITS.maxSteps)
    .refine(
      (steps) => new Set(steps.map(viewingRouteStepId)).size === steps.length,
      'Jeder Schritt darf nur einmal vorkommen.',
    )
    .refine(
      (steps) => steps.filter((step) => !step.optional).length >= VIEWING_ROUTE_LIMITS.minSteps,
      'Die Route braucht mindestens einen Schritt, der nicht optional ist.',
    ),
};
const routeRule = (
  value: Wording & { goal: ViewingRouteGoalInput; steps: ViewingRouteStepInput[] },
  ctx: z.RefinementCtx,
) => {
  wordingRule(value, ctx);
  const { goal, steps } = value;
  if (steps.some((step) => viewingRouteStepInGoal(goal, step)))
    ctx.addIssue({
      code: 'custom',
      path: ['steps'],
      message: 'Das Ziel der Route kann nicht zugleich ein Schritt sein.',
    });
  if (steps.some((step) => viewingRouteStepCovered(step, steps)))
    ctx.addIssue({
      code: 'custom',
      path: ['steps'],
      message: 'Eine Serie ist ganz dabei, also entfallen ihre einzelnen Staffeln und Folgen.',
    });
  if (viewingRouteNoteGap([goal, ...steps]) >= 0)
    ctx.addIssue({
      code: 'custom',
      path: ['steps'],
      message: 'Bitte ergänze die Hinweise auch auf Englisch.',
    });
};
export const viewingRouteCreateInput = z
  .object({
    ...content,
    /** Published member route this proposal is a new version of. */
    replacesId: z.uuid().nullable().default(null),
  })
  .strict()
  .superRefine(routeRule);
export type ViewingRouteCreateInput = z.infer<typeof viewingRouteCreateInput>;
export const viewingRouteUpdateInput = z
  .object({ ...content, revision: z.number().int().positive() })
  .strict()
  .superRefine(routeRule);
export type ViewingRouteUpdateInput = z.infer<typeof viewingRouteUpdateInput>;
export const viewingRouteVerdicts = ['APPROVE', 'REQUEST_CHANGES', 'REJECT'] as const;
export type ViewingRouteVerdict = (typeof viewingRouteVerdicts)[number];
export const viewingRouteVoteInput = z
  .object({
    verdict: z.enum(viewingRouteVerdicts),
    comment: text(1000).default(''),
    revision: z.number().int().positive(),
  })
  .strict()
  .refine((value) => value.verdict === 'APPROVE' || value.comment.length >= 5, {
    path: ['comment'],
    message: 'Bitte kurz begründen (mindestens 5 Zeichen).',
  });
export const viewingRouteArchiveInput = z.object({ reason: text(1000).min(5) }).strict();
export const viewingRouteListInput = z
  .object({ page: z.coerce.number().int().min(1).max(1000).default(1), q: text(80).default('') })
  .strict();

export interface ViewingRouteStepItem {
  id: string;
  kind: ViewingRouteStepInput['kind'];
  season: number | null;
  episode: number | null;
  optional: boolean;
  /**
   * In the language of the reader, otherwise in English. Empty for editorial routes: their notes
   * are translated in the interface.
   */
  note: string;
  /** Null when the title is missing from the catalog. */
  media: ViewingRouteMedia | null;
  /** Null when signed out or when the catalog lacks the data for it. */
  seen: number | null;
  total: number;
}
/** The title a route leads to. */
export interface ViewingRouteGoal {
  id: string;
  /** Null for films and whole series. */
  season: number | null;
  note: string;
  media: ViewingRouteMedia | null;
  /** Null when signed out or when the catalog lacks the data for it. */
  seen: boolean | null;
}
export interface ViewingRouteItem {
  id: string;
  /** Editorial route from `viewingRoutes`. */
  official: boolean;
  /** Texts in the language of the reader, otherwise in English. */
  title: string;
  description: string;
  sourceUrl: string | null;
  /** Language of the title. */
  textLanguage: Locale;
  version: number;
  publishedAt: string | null;
  /** Null for editorial routes and deleted accounts. */
  author: UserRef | null;
  goal: ViewingRouteGoal;
  steps: ViewingRouteStepItem[];
}
export interface ViewingRouteList {
  items: ViewingRouteItem[];
  nextPage: number | null;
}
/** Routes on the page of a title. */
export interface ViewingRoutesForTitle {
  /** They lead to this title. */
  leading: ViewingRouteItem[];
  /** The title is one of their steps. */
  passing: Pick<ViewingRouteItem, 'id' | 'title' | 'textLanguage'>[];
}
export interface ViewingRouteReview {
  reviewer: UserRef;
  role: 'ADMIN' | 'MODERATOR';
  verdict: ViewingRouteVerdict;
  comment: string;
  createdAt: string;
  /** Given on the current revision; earlier ones no longer count. */
  current: boolean;
}
export interface ViewingRouteApprovals {
  admins: number;
  moderators: number;
}
/** Short form for the own proposals and the review queue. */
export interface ViewingRouteProposal {
  id: string;
  title: string;
  status: ViewingRouteStatus;
  steps: number;
  author: UserRef | null;
  /** A new version of a published route. */
  change: boolean;
  approvals: ViewingRouteApprovals;
  decisionReason: string;
  submittedAt: string;
  updatedAt: string;
}
export interface ViewingRouteProposalList {
  items: ViewingRouteProposal[];
  nextPage: number | null;
}
/** The texts of a route in every language, for the editor and the review. */
export interface ViewingRouteWording extends Wording {
  /** Notes by the id of their step or goal; those without one are missing. */
  notes: Record<string, ViewingRouteNotes>;
}
export interface ViewingRouteDetail {
  route: ViewingRouteItem;
  /** Null for editorial routes. */
  wording: ViewingRouteWording | null;
  status: ViewingRouteStatus;
  revision: number;
  decisionReason: string;
  /** The version this one replaces or wants to replace. */
  replaces: (ViewingRouteItem & { wording: ViewingRouteWording }) | null;
  /** The replaced version changed in the meantime: the author has to save the proposal again. */
  outdated: boolean;
  /** The newer approved version of a superseded route. */
  replacedBy: { id: string; title: string } | null;
  /** Reviews and approvals are visible to the author and moderation only. */
  reviews: ViewingRouteReview[];
  approvals: ViewingRouteApprovals;
  mine: boolean;
  canEdit: boolean;
  canReview: boolean;
  canArchive: boolean;
  /** Signed-in members may propose a new version of a published member route. */
  canPropose: boolean;
}
