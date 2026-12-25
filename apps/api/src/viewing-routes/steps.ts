import { NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import {
  viewingRoutes,
  viewingRouteNoteFor,
  viewingRouteStepId,
  viewingRouteStepInput,
  type ViewingRouteItem,
  type ViewingRouteMedia,
  type ViewingRouteNotes,
  type ViewingRouteProgress,
  type ViewingRouteStepItem,
  type ViewingRouteWording,
} from '@taleshelf/contracts';
import type { CatalogService } from '../catalog/catalog.module.js';
import type { PrismaClient } from '../platform.js';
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
const storedSteps = z.array(viewingRouteStepInput);
type StepsRow = WordingRow & { steps: unknown };

/** The steps with the notes a reader sees. */
export function stepsOf(row: StepsRow, language: string): PlainStep[] {
  const original = wordingOf(row).language;
  return storedSteps.parse(row.steps).map((step) => ({
    id: viewingRouteStepId(step),
    kind: step.kind,
    mediaId: step.mediaId,
    season: step.kind === 'movie' ? null : step.season,
    episode: step.kind === 'episode' ? step.episode : null,
    optional: step.optional,
    note: viewingRouteNoteFor(step.notes, readerOf(language), original),
  }));
}
/** Texts and notes in every language. */
export const routeWording = (row: StepsRow): ViewingRouteWording => ({
  ...wordingOf(row),
  notes: Object.fromEntries(
    storedSteps
      .parse(row.steps)
      .flatMap((step): [string, ViewingRouteNotes][] =>
        Object.keys(step.notes).length ? [[viewingRouteStepId(step), step.notes]] : [],
      ),
  ),
});

/** Titles and progress for the steps of several routes with one set of queries. */
export async function fillSteps(
  db: PrismaClient,
  routes: PlainStep[][],
  userId: string | null,
  language: string,
): Promise<ViewingRouteStepItem[][]> {
  const steps = routes.flat();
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
  const seen = userId ? await seenIds(db, userId, steps, watched) : null;
  return routes.map((route) =>
    route.map((step) => {
      const title = (step.mediaId && media.get(step.mediaId)) || null;
      const parts = step.kind === 'movie' ? [{ id: step.mediaId! }] : watched(step);
      const total = step.kind === 'season' ? (step.episodes ?? Math.max(parts.length, 1)) : 1;
      const known = title && parts.length === total && (step.kind !== 'season' || parts.length > 0);
      return {
        id: step.id,
        kind: step.kind,
        season: step.season,
        episode: step.episode,
        optional: step.optional,
        note: step.note,
        media: title,
        seen: seen && known ? parts.filter(({ id }) => seen.has(id)).length : null,
        total,
      };
    }),
  );
}

async function seenIds(
  db: PrismaClient,
  userId: string,
  steps: PlainStep[],
  episodesOf: (step: PlainStep) => { id: string }[],
) {
  const films = steps.flatMap((step) =>
    step.kind === 'movie' && step.mediaId ? [step.mediaId] : [],
  );
  const episodes = [
    ...new Set(
      steps.flatMap((step) => (step.kind === 'movie' ? [] : episodesOf(step).map(({ id }) => id))),
    ),
  ];
  const [viewings, entries, seenEpisodes] = await Promise.all([
    db.watchEvent.findMany({
      where: { userId, mediaId: { in: films }, episodeId: null },
      select: { mediaId: true },
      distinct: ['mediaId'],
    }),
    db.userMediaEntry.findMany({
      where: { userId, mediaId: { in: films }, status: 'COMPLETED' },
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
    routes.flatMap((route) =>
      route.steps.map((step) => {
        const type = step.kind === 'movie' ? 'MOVIE' : 'TV';
        return [type + step.tmdbId, { type, tmdbId: step.tmdbId }] as const;
      }),
    ),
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
  const plain = routes.map((route) =>
    route.steps.map((step): PlainStep => ({
      id: step.id,
      kind: step.kind,
      mediaId: ids.get((step.kind === 'movie' ? 'MOVIE' : 'TV') + step.tmdbId) ?? null,
      season: step.kind === 'movie' ? null : step.season,
      episode: step.kind === 'episode' ? step.episode : null,
      optional: !!step.optional,
      note: '',
      ...(step.kind === 'season' ? { episodes: step.episodes } : {}),
    })),
  );
  const missing = new Map<string, { mediaId: string; season: number }>();
  await Promise.all(
    plain.flat().map(async ({ mediaId, season, episode, episodes }) => {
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
  const steps = await fillSteps(db, plain, userId, language);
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
    steps: steps[index]!,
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
