import type { CircleSeriesItem } from '@taleshelf/contracts';
import { mediaCard, mediaInclude } from '@taleshelf/metadata';
import type { PrismaClient } from '../platform.js';
import { refSelect, toRef } from '../users/access.js';

type Position = { season: number; episode: number };
const after = (a: Position, b: Position) =>
  a.season > b.season || (a.season === b.season && a.episode > b.episode);

/**
 * The series a circle follows together. Everything comes from the catalogue except `mine`, the
 * viewer's own count of watched regular episodes, which only the viewer ever receives.
 */
export async function circleSeries(
  db: PrismaClient,
  circleId: string,
  viewerId: string,
  canManage: boolean,
  blocked: Set<string>,
  names: Map<string, string>,
  language: string,
): Promise<CircleSeriesItem[]> {
  const rows = await db.watchCircleSeries.findMany({
    where: { circleId },
    orderBy: { updatedAt: 'desc' },
    include: {
      media: { include: mediaInclude(language) },
      updatedBy: { select: refSelect },
    },
  });
  if (!rows.length) return [];
  const mediaIds = rows.map((row) => row.mediaId);
  const [episodes, own] = await Promise.all([
    db.episode.findMany({
      where: { mediaId: { in: mediaIds }, season: { number: { gt: 0 } } },
      orderBy: [{ season: { number: 'asc' } }, { number: 'asc' }],
      select: {
        mediaId: true,
        number: true,
        title: true,
        airDate: true,
        season: { select: { number: true } },
      },
    }),
    db.episodeProgress.findMany({
      where: {
        userId: viewerId,
        episode: { mediaId: { in: mediaIds }, season: { number: { gt: 0 } } },
      },
      select: { episode: { select: { mediaId: true } } },
    }),
  ]);
  const now = Date.now();
  const mine = new Map<string, number>();
  for (const row of own) mine.set(row.episode.mediaId, (mine.get(row.episode.mediaId) ?? 0) + 1);
  return rows.map((row) => {
    const list = episodes.filter((episode) => episode.mediaId === row.mediaId);
    const aired = list.filter((episode) => episode.airDate && episode.airDate.getTime() <= now);
    const position = row.season ? { season: row.season, episode: row.episode } : null;
    const at = position
      ? list.find(
          (episode) =>
            episode.season.number === position.season && episode.number === position.episode,
        )
      : undefined;
    const next = list.find(
      (episode) =>
        !position || after({ season: episode.season.number, episode: episode.number }, position),
    );
    return {
      id: row.id,
      media: mediaCard(row.media, names),
      position: position ? { ...position, title: at?.title ?? '' } : null,
      next: next
        ? {
            season: next.season.number,
            episode: next.number,
            title: next.title,
            airDate: next.airDate?.toISOString().slice(0, 10) ?? null,
          }
        : null,
      watched: position
        ? aired.filter(
            (episode) =>
              !after({ season: episode.season.number, episode: episode.number }, position),
          ).length
        : 0,
      aired: aired.length,
      mine: mine.get(row.mediaId) ?? 0,
      updatedBy:
        row.updatedBy && !blocked.has(row.updatedBy.id) && row.season ? toRef(row.updatedBy) : null,
      updatedAt: row.updatedAt.toISOString(),
      canEdit: canManage || row.addedById === viewerId,
    };
  });
}
