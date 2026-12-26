import { NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import {
  viewingRoutes,
  viewingRouteGoalId,
  viewingRouteNoteFor,
  viewingRouteNotes,
  viewingRouteStepId,
  viewingRouteStepInput,
  type ViewingRouteGoal,
  type ViewingRouteItem,
  type ViewingRouteMedia,
  type ViewingRouteProgress,
  type ViewingRouteStepItem,
  type ViewingRouteWording,
} from '@taleshelf/contracts';
import type { CatalogService } from '../catalog/catalog.module.js';
import type { PrismaClient } from '../platform.js';
import { regularTotals, watchedCounts } from '../tracking/progress.js';
import { readerOf, wordingOf, type WordingRow } from '../public-lists/wording.js';

/** One step before titles and progress are filled in. */
interface PlainStep {
  id: string;
  kind: ViewingRouteStepItem['kind'];
  mediaId: string | null;
  season: number | null;
  episode: number | null;
  optional: boolean;
  note: string;
  /** Editorial seasons state their length; progress stays unknown while the catalog differs. */
  episodes?: number;
}
interface PlainRoute {
  goal: PlainStep;
  steps: PlainStep[];
}
const goalStep = (
  type: 'MOVIE' | 'TV',
  mediaId: string | null,
  season: number | null,
): Omit<PlainStep, 'id' | 'note'> => ({
  kind: type === 'MOVIE' ? 'movie' : season === null ? 'series' : 'season',
  mediaId,
  season,
  episode: null,
  optional: false,
});
const storedSteps = z.array(viewingRouteStepInput);
type RouteRow = WordingRow & {
  goalId: string;
  goalSeason: number | null;
  goalNotes: unknown;
  steps: unknown;
};
const goalOf = (row: Pick<RouteRow, 'goalId' | 'goalSeason'>) => ({
  mediaId: row.goalId,
  season: row.goalSeason,
});

/** Goal and steps with the notes a reader sees. */
export function routeOf(row: RouteRow, language: string): PlainRoute {
  const goal = goalOf(row);
  return {
    goal: {
      // Films and whole series only differ in their progress, which goes by the title itself.
      ...goalStep('TV', goal.mediaId, goal.season),
      id: viewingRouteGoalId(goal),
      note: viewingRouteNoteFor(
        viewingRouteNotes.parse(row.goalNotes),
        readerOf(language),
        wordingOf(row).language,
      ),
    },
    steps: stepsOf(row, language),
  };
}
function stepsOf(row: RouteRow, language: string): PlainStep[] {
  const original = wordingOf(row).language;
  return storedSteps.parse(row.steps).map((step) => ({
    id: viewingRouteStepId(step),
    kind: step.kind,
    mediaId: step.mediaId,
    season: step.kind === 'movie' || step.kind === 'series' ? null : step.season,
    episode: step.kind === 'episode' ? step.episode : null,
    optional: step.optional,
    note: viewingRouteNoteFor(step.notes, readerOf(language), original),
  }));
}
/** Texts and notes in every language. */
export const routeWording = (row: RouteRow): ViewingRouteWording => ({
  ...wordingOf(row),
  notes: Object.fromEntries(
    [
      [viewingRouteGoalId(goalOf(row)), viewingRouteNotes.parse(row.goalNotes)] as const,
      ...storedSteps
        .parse(row.steps)
        .map((step) => [viewingRouteStepId(step), step.notes] as const),
    ].filter(([, notes]) => Object.keys(notes).length > 0),
  ),
});

/** Titles and progress for the goals and steps of several routes with one set of queries. */
export async function fillRoutes(
  db: PrismaClient,
  routes: PlainRoute[],
  userId: string | null,
  language: string,
): Promise<{ goal: ViewingRouteGoal; steps: ViewingRouteStepItem[] }[]> {
  const steps = routes.flatMap((route) => [route.goal, ...route.steps]);
  const mediaIds = [...new Set(steps.flatMap((step) => step.mediaId ?? []))];
  const seasons = new Map(
    steps.flatMap((step) =>
      step.mediaId && step.season !== null
        ? [[step.mediaId + ':' + step.season, { mediaId: step.mediaId, number: step.season }]]
        : [],
    ),
  );
  const [rows, episodes] = await Promise.all([
    db.media.findMany({
      where: { id: { in: mediaIds } },
      select: {
        id: true,
        title: true,
        type: true,
        posterPath: true,
        translations: { where: { language }, select: { title: true, posterPath: true }, take: 1 },
      },
    }),
    seasons.size
      ? db.episode.findMany({
          where: { season: { OR: [...seasons.values()] } },
          select: {
            id: true,
            number: true,
            season: { select: { mediaId: true, number: true } },
          },
        })
      : [],
  ]);
  const media = new Map(
    rows.map((row): [string, ViewingRouteMedia] => [
      row.id,
      {
        id: row.id,
        type: row.type,
        title: row.translations[0]?.title || row.title,
        posterPath: row.translations[0]?.posterPath || row.posterPath,
      },
    ]),
  );
  const bySeason = new Map<string, typeof episodes>();
  for (const episode of episodes) {
    const key = episode.season.mediaId + ':' + episode.season.number;
    bySeason.set(key, [...(bySeason.get(key) ?? []), episode]);
  }
  const watched = (step: PlainStep) => {
    const list = bySeason.get(step.mediaId + ':' + step.season) ?? [];
    return step.kind === 'episode' ? list.filter(({ number }) => number === step.episode) : list;
  };
  const series = rows.flatMap(({ id, type }) =>
    type === 'TV' && steps.some((step) => isTitle(step) && step.mediaId === id) ? [id] : [],
  );
  const [seen, totals, counts] = await Promise.all([
    userId ? seenIds(db, userId, steps, watched) : null,
    regularTotals(db, series),
    userId ? watchedCounts(db, userId, series) : new Map<string, number>(),
  ]);
  const progress = (step: PlainStep) => {
    const title = (step.mediaId && media.get(step.mediaId)) || null;
    if (title?.type === 'TV' && isTitle(step)) {
      // As in the library: regular episodes that have aired. A finished series is finished.
      const aired = totals.get(title.id) ?? null;
      const total = Math.max(aired ?? 0, 1);
      const done = seen?.has(title.id) ? total : Math.min(counts.get(title.id) ?? 0, total);
      return { media: title, seen: seen && (aired !== null || done) ? done : null, total };
    }
    const parts = isTitle(step) ? [{ id: step.mediaId! }] : watched(step);
    const total = step.kind === 'season' ? (step.episodes ?? Math.max(parts.length, 1)) : 1;
    const known = title && parts.length === total;
    return {
      media: title,
      seen: seen && known ? parts.filter(({ id }) => seen.has(id)).length : null,
      total,
    };
  };
  return routes.map(({ goal, steps }) => {
    const { media, seen, total } = progress(goal);
    return {
      goal: {
        id: goal.id,
        season: goal.season,
        note: goal.note,
        media,
        seen: seen === null ? null : seen >= total,
      },
      steps: steps.map((step) => ({
        id: step.id,
        kind: step.kind,
        season: step.season,
        episode: step.episode,
        optional: step.optional,
        note: step.note,
        ...progress(step),
      })),
    };
  });
}
/** Films and whole series, which are named without a season. */
const isTitle = ({ kind }: PlainStep) => kind === 'movie' || kind === 'series';

async function seenIds(
  db: PrismaClient,
  userId: string,
  steps: PlainStep[],
  episodesOf: (step: PlainStep) => { id: string }[],
) {
  const titles = steps.flatMap((step) => (isTitle(step) && step.mediaId ? [step.mediaId] : []));
  const episodes = [
    ...new Set(
      steps.flatMap((step) => (isTitle(step) ? [] : episodesOf(step).map(({ id }) => id))),
    ),
  ];
  const [viewings, entries, seenEpisodes] = await Promise.all([
    db.watchEvent.findMany({
      where: { userId, mediaId: { in: titles }, episodeId: null, media: { type: 'MOVIE' } },
      select: { mediaId: true },
      distinct: ['mediaId'],
    }),
    db.userMediaEntry.findMany({
      where: { userId, mediaId: { in: titles }, status: 'COMPLETED' },
      select: { mediaId: true },
    }),
    db.episode.findMany({
      where: {
        id: { in: episodes },
        OR: [{ watches: { some: { userId } } }, { progress: { some: { userId } } }],
      },
      select: { id: true },
    }),
  ]);
  return new Set([
    ...viewings.map(({ mediaId }) => mediaId),
    ...entries.map(({ mediaId }) => mediaId),
    ...seenEpisodes.map(({ id }) => id),
  ]);
}

type EditorialRoute = (typeof viewingRoutes)[number];

/** Editorial routes name TMDB ids: resolves them and imports missing titles and seasons once. */
export async function editorialItems(
  db: PrismaClient,
  catalog: CatalogService,
  routes: EditorialRoute[],
  userId: string | null,
  language: string,
): Promise<ViewingRouteItem[]> {
  const titles = new Map(
    routes
      .flatMap((route) => [
        route.goal,
        ...route.steps.map(({ kind, tmdbId }) => ({
          type: kind === 'movie' ? ('MOVIE' as const) : ('TV' as const),
          tmdbId,
        })),
      ])
      .map(({ type, tmdbId }) => [type + tmdbId, { type, tmdbId }] as const),
  );
  const ids = new Map(
    await Promise.all(
      [...titles].map(async ([key, { type, tmdbId }]) => {
        try {
          return [key, (await catalog.resolve(type, tmdbId, language)).id] as const;
        } catch (failure) {
          if (!(failure instanceof NotFoundException)) throw failure;
          return [key, null] as const;
        }
      }),
    ),
  );
  const plain = routes.map(({ goal, steps }): PlainRoute => ({
    goal: {
      ...goalStep(goal.type, ids.get(goal.type + goal.tmdbId) ?? null, goal.season),
      id: 'goal',
      note: '',
    },
    steps: steps.map((step) => ({
      id: step.id,
      kind: step.kind,
      mediaId: ids.get((step.kind === 'movie' ? 'MOVIE' : 'TV') + step.tmdbId) ?? null,
      season: step.kind === 'movie' ? null : step.season,
      episode: step.kind === 'episode' ? step.episode : null,
      optional: !!step.optional,
      note: '',
      ...(step.kind === 'season' ? { episodes: step.episodes } : {}),
    })),
  }));
  const missing = new Map<string, { mediaId: string; season: number }>();
  await Promise.all(
    plain
      .flatMap(({ steps }) => steps)
      .map(async ({ mediaId, season, episode, episodes }) => {
        if (!mediaId || season === null) return;
        const count = await db.episode.count({
          where: {
            season: { mediaId, number: season },
            ...(episode === null ? {} : { number: episode }),
          },
        });
        if (count < (episodes ?? 1)) missing.set(mediaId + ':' + season, { mediaId, season });
      }),
  );
  await Promise.all(
    [...missing.values()].map(({ mediaId, season }) => catalog.ensureSeason(mediaId, season)),
  );
  const filled = await fillRoutes(db, plain, userId, language);
  return routes.map((route, index) => ({
    id: route.id,
    official: true,
    title: route.title,
    description: '',
    sourceUrl: route.source,
    textLanguage: 'en',
    version: route.version,
    publishedAt: null,
    author: null,
    ...filled[index]!,
  }));
}

/** `GET /me/watch-tools/routes/:id`: progress of one editorial route. */
export async function viewingRouteProgress(
  db: PrismaClient,
  catalog: CatalogService,
  userId: string,
  id: string,
  language: string,
): Promise<ViewingRouteProgress> {
  const route = viewingRoutes.find((item) => item.id === id);
  if (!route) throw new NotFoundException('Sichtungsroute nicht gefunden.');
  const [item] = await editorialItems(db, catalog, [route], userId, language);
  return {
    steps: item!.steps.map(({ id, media, seen, total }) => ({ id, media, seen, total })),
  };
}
