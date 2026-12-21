import { Inject, Injectable, Module } from '@nestjs/common';
import { Prisma } from '@taleshelf/database';
import { endedSeriesStatuses as endedStatuses, runningSeriesWhere } from '@taleshelf/contracts';
import type { EpisodeMark, SpoilerGate } from '@taleshelf/contracts';
import { DB, type PrismaClient } from '../platform.js';
import { clearsMark, furthestSeen, type SeenEpisode } from './rules.js';

/** Completed and ended: nothing unseen can follow. A completed running series gets new episodes. */
const fullySeen = (entry: { status: string | null; media: { productionStatus: string | null } }) =>
  entry.status === 'COMPLETED' && endedStatuses.includes(entry.media.productionStatus ?? '');

/** Content that presupposes an episode of a series. */
export type SpoilerRequirement = {
  media: { id: string; title: string; posterPath: string | null };
  until: EpisodeMark;
};

/**
 * One server-side rule for progress-based spoiler protection: reviews, community threads,
 * their comments and notifications all ask here, so withheld text never leaves the API.
 */
@Injectable()
export class SpoilerService {
  constructor(@Inject(DB) private readonly db: PrismaClient) {}

  /** Per requirement: null when the viewer may see it, otherwise the gate to show instead. */
  async evaluate(
    viewerId: string | null,
    requirements: SpoilerRequirement[],
  ): Promise<(SpoilerGate | null)[]> {
    if (!requirements.length) return [];
    const gate = (item: SpoilerRequirement, progress: EpisodeMark | null): SpoilerGate => ({
      media: item.media,
      until: item.until,
      progress,
    });
    // Guests are treated conservatively: everything with a requirement stays withheld.
    if (!viewerId) return requirements.map((item) => gate(item, null));
    const ids = [...new Set(requirements.map((item) => item.media.id))];
    const [episodes, unimported, completed] = await Promise.all([
      this.db.$queryRaw<(SeenEpisode & { mediaId: string })[]>(Prisma.sql`
        SELECT e."mediaId", s.number AS season, e.number AS episode,
               (p."userId" IS NOT NULL) AS watched
        FROM "Episode" e
        JOIN "Season" s ON s.id = e."seasonId"
        LEFT JOIN "EpisodeProgress" p ON p."episodeId" = e.id AND p."userId" = ${viewerId}::uuid
        WHERE e."mediaId" IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
          AND s.number > 0
        ORDER BY e."mediaId", s.number, e.number`),
      this.db.season.findMany({
        where: { mediaId: { in: ids }, number: { gt: 0 }, episodesImportedAt: null },
        select: { mediaId: true, number: true },
      }),
      this.db.userMediaEntry.findMany({
        // A completed running series may have new episodes since: only an ended one counts as
        // fully seen, otherwise the episode progress decides.
        where: {
          userId: viewerId,
          mediaId: { in: ids },
          status: 'COMPLETED',
          media: { productionStatus: { in: endedStatuses } },
        },
        select: { mediaId: true },
      }),
    ]);
    const byMedia = new Map<string, SeenEpisode[]>();
    for (const row of episodes) {
      const list = byMedia.get(row.mediaId) ?? [];
      list.push({ season: row.season, episode: row.episode, watched: row.watched });
      byMedia.set(row.mediaId, list);
    }
    const missing = new Map<string, number[]>();
    for (const row of unimported)
      missing.set(row.mediaId, [...(missing.get(row.mediaId) ?? []), row.number]);
    const done = new Set(completed.map((row) => row.mediaId));
    return requirements.map((item) => {
      const list = byMedia.get(item.media.id) ?? [];
      return clearsMark(list, missing.get(item.media.id) ?? [], item.until, done.has(item.media.id))
        ? null
        : gate(item, furthestSeen(list));
    });
  }

  /** Requirements must name an existing regular episode of a series. */
  async assertMarks(marks: { mediaId: string; until: EpisodeMark }[]) {
    for (const mark of marks) {
      const found = await this.db.episode.count({
        where: {
          mediaId: mark.mediaId,
          number: mark.until.episode,
          season: { number: mark.until.season },
          media: { type: 'TV' },
        },
      });
      if (!found) return false;
    }
    return true;
  }

  /**
   * Series whose unseen episodes are shielded for the viewer: personal switch on and the series
   * in the own library with a status other than completed (completed running series included,
   * they get new episodes). Upcoming and next episodes of these series are unseen by
   * definition, so their titles are left out.
   */
  async shieldedSeries(viewerId: string | null, mediaIds: string[]): Promise<Set<string>> {
    if (!viewerId || !mediaIds.length) return new Set();
    const user = await this.db.user.findUnique({
      where: { id: viewerId },
      select: { episodeShield: true },
    });
    if (!user?.episodeShield) return new Set();
    const rows = await this.db.userMediaEntry.findMany({
      where: {
        userId: viewerId,
        mediaId: { in: mediaIds },
        OR: [
          { status: { in: ['PLANNING', 'WATCHING', 'ON_HOLD', 'DROPPED', 'REWATCHING'] } },
          { status: 'COMPLETED', media: runningSeriesWhere },
        ],
      },
      select: { mediaId: true },
    });
    return new Set(rows.map((row) => row.mediaId));
  }

  /**
   * Strict spoiler mode: for a series in the own library that is not completed, the seasons
   * the viewer has started and the regular episodes seen (`season:number`). Null when the
   * switch is off or nothing is hidden.
   */
  async strict(
    viewerId: string | null,
    mediaId: string,
  ): Promise<{ started: Set<number>; seen: Set<string> } | null> {
    if (!viewerId) return null;
    const [user, entry] = await Promise.all([
      this.db.user.findUnique({ where: { id: viewerId }, select: { strictSpoilers: true } }),
      this.db.userMediaEntry.findUnique({
        where: { userId_mediaId: { userId: viewerId, mediaId } },
        select: { status: true, media: { select: { productionStatus: true } } },
      }),
    ]);
    if (!user?.strictSpoilers || !entry?.status || fullySeen(entry)) return null;
    const rows = await this.db.episodeProgress.findMany({
      where: { userId: viewerId, episode: { mediaId } },
      select: { episode: { select: { number: true, season: { select: { number: true } } } } },
    });
    return {
      started: new Set(rows.map((row) => row.episode.season.number)),
      seen: new Set(rows.map((row) => row.episode.season.number + ':' + row.episode.number)),
    };
  }

  /**
   * Episode shield: unseen episodes of a series the viewer tracks (any status), when the
   * personal switch is on. Returns the episode ids to redact, or null when nothing is hidden.
   */
  async shielded(viewerId: string | null, mediaId: string): Promise<Set<string> | null> {
    if (!viewerId) return null;
    const [user, entry] = await Promise.all([
      this.db.user.findUnique({ where: { id: viewerId }, select: { episodeShield: true } }),
      this.db.userMediaEntry.findUnique({
        where: { userId_mediaId: { userId: viewerId, mediaId } },
        select: { status: true, media: { select: { productionStatus: true } } },
      }),
    ]);
    if (!user?.episodeShield || !entry?.status || fullySeen(entry)) return null;
    const rows = await this.db.episode.findMany({
      where: { mediaId, progress: { none: { userId: viewerId } } },
      select: { id: true },
    });
    return new Set(rows.map((row) => row.id));
  }
}

@Module({ providers: [SpoilerService], exports: [SpoilerService] })
export class SpoilersModule {}
