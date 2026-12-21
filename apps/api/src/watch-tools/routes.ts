import { NotFoundException } from '@nestjs/common';
import { viewingRoutes, type ViewingRouteProgress } from '@taleshelf/contracts';
import type { CatalogService } from '../catalog/catalog.module.js';
import type { PrismaClient } from '../platform.js';

export async function viewingRouteProgress(
  db: PrismaClient,
  catalog: CatalogService,
  userId: string,
  id: string,
  language: string,
): Promise<ViewingRouteProgress> {
  const route = viewingRoutes.find((item) => item.id === id);
  if (!route) throw new NotFoundException('Sichtungsroute nicht gefunden.');
  const titles = new Map(
    route.steps.map((step) => [step.tmdbId, step.kind === 'movie' ? 'MOVIE' : 'TV']),
  );
  const resolved = await Promise.all(
    [...titles].map(async ([tmdbId, type]) => {
      try {
        const { id } = await catalog.resolve(type, tmdbId, language);
        const media = await db.media.findUnique({
          where: { id },
          select: {
            id: true,
            title: true,
            type: true,
            posterPath: true,
            translations: {
              where: { language },
              select: { title: true, posterPath: true },
              take: 1,
            },
          },
        });
        return [
          tmdbId,
          media
            ? {
                id,
                title: media.translations[0]?.title || media.title,
                type: media.type,
                posterPath: media.translations[0]?.posterPath || media.posterPath,
              }
            : null,
        ] as const;
      } catch (failure) {
        if (!(failure instanceof NotFoundException)) throw failure;
        return [tmdbId, null] as const;
      }
    }),
  );
  const mediaByProvider = new Map(resolved);
  const films = resolved.flatMap(([, media]) => (media?.type === 'MOVIE' ? [media.id] : []));
  const [viewedFilms, entries] = await Promise.all([
    db.watchEvent.findMany({
      where: { userId, mediaId: { in: films }, episodeId: null },
      select: { mediaId: true },
      distinct: ['mediaId'],
    }),
    db.userMediaEntry.findMany({
      where: { userId, mediaId: { in: films }, status: 'COMPLETED' },
      select: { mediaId: true },
    }),
  ]);
  const seenFilms = new Set([...viewedFilms, ...entries].map(({ mediaId }) => mediaId));
  const steps = await Promise.all(
    route.steps.map(async (step) => {
      const media = mediaByProvider.get(step.tmdbId) ?? null;
      const total = step.kind === 'season' ? step.episodes : 1;
      const item = { id: step.id, media, total };
      if (!media) return { ...item, seen: null };
      if (step.kind === 'movie') return { ...item, seen: Number(seenFilms.has(media.id)) };

      const where = {
        season: { mediaId: media.id, number: step.season },
        ...(step.kind === 'episode' ? { number: step.episode } : {}),
      };
      if ((await db.episode.count({ where })) < total)
        await catalog.ensureSeason(media.id, step.season);
      const episodes = await db.episode.findMany({ where, select: { id: true } });
      if (episodes.length !== total) return { ...item, seen: null };

      const seen = await db.episode.count({
        where: {
          id: { in: episodes.map(({ id }) => id) },
          OR: [{ watches: { some: { userId } } }, { progress: { some: { userId } } }],
        },
      });
      return { ...item, seen };
    }),
  );
  return { steps };
}
