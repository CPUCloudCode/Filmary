import {
  Inject,
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { dayKey, popularityVisible } from '@taleshelf/utils';
import type { Request } from 'express';
import { Redis } from 'ioredis';
import { z } from 'zod';
import { communityCriteria, type CommunityStats } from '@taleshelf/contracts';
import { ENV, CACHE, DB, type Environment, type PrismaClient } from '../platform.js';

import {
  publicStatisticsUser,
  ratingDistribution,
  MIN_STATISTICS_MEMBERS,
} from '../users/public-statistics.js';

@Injectable()
export class CatalogCommunityService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Environment,
  ) {}
  /**
   * Counts one visit of a title page for Taleshelf's popularity. Visitors are only ever added to a
   * per-day HyperLogLog under a salted hash that changes daily, so nobody can be recognised or
   * followed across days, and IP addresses are never stored.
   */
  async recordView(id: string, req: Request) {
    if (!z.uuid().safeParse(id).success) throw new BadRequestException('Ungültige Titel-ID.');
    const origin = req.get('origin');
    if (origin && origin !== this.env.APP_ORIGIN) throw new ForbiddenException();
    if (!(await this.db.media.count({ where: { id } })))
      throw new NotFoundException('Titel nicht gefunden.');
    const day = dayKey(Date.now());
    const saltKey = 'pop:salt:' + day;
    await this.redis.set(saltKey, randomBytes(16).toString('hex'), 'EX', 2 * 86400, 'NX');
    const salt = (await this.redis.get(saltKey)) ?? '';
    const cookie: unknown = req.cookies?.['__Host-taleshelf'] ?? req.cookies?.['taleshelf_session'];
    const who =
      typeof cookie === 'string' && cookie
        ? 's:' + cookie
        : 'a:' + req.ip + '|' + (req.get('user-agent') ?? '').slice(0, 200);
    const visitor = createHash('sha256')
      .update(salt + '|' + who)
      .digest('base64url')
      .slice(0, 22);
    const ttl = 40 * 86400;
    await this.redis
      .multi()
      .pfadd('pop:views:' + day + ':' + id, visitor)
      .expire('pop:views:' + day + ':' + id, ttl)
      .sadd('pop:viewed:' + day, id)
      .expire('pop:viewed:' + day, ttl)
      .exec();
  }

  async community(id: string): Promise<CommunityStats> {
    if (!z.uuid().safeParse(id).success) throw new BadRequestException('Ungültige Titel-ID.');
    const audience = { visibility: 'PUBLIC', user: publicStatisticsUser } as const;
    const where = { mediaId: id, ...audience };
    const [statuses, favorites, ratings, members] = await this.db.$transaction(
      [
        this.db.userMediaEntry.groupBy({
          by: ['status'],
          where: { ...where, status: { not: null } },
          _count: { _all: true },
          orderBy: { status: 'asc' },
        }),
        this.db.userMediaEntry.count({ where: { ...where, favorite: true } }),
        this.db.userMediaEntry.groupBy({
          by: ['rating'],
          where: { ...where, rating: { not: null } },
          _count: { _all: true },
        }),
        this.db.userMediaEntry.count({ where }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    const available = members >= MIN_STATISTICS_MEMBERS;
    const { scored, mean, scores } = ratingDistribution(ratings);
    const popularity = await this.db.mediaPopularity.findUnique({ where: { mediaId: id } });
    // The global prior uses the same public audience as an individual title.
    const prior =
      mean === null
        ? null
        : ((
            await this.db.userMediaEntry.aggregate({
              where: { ...audience, rating: { not: null } },
              _avg: { rating: true },
            })
          )._avg.rating ?? 70);
    return {
      threshold: MIN_STATISTICS_MEMBERS,
      available,
      members: available ? members : 0,
      scored,
      meanScore: mean === null ? null : Math.round(mean),
      weightedScore:
        mean === null || prior === null
          ? null
          : Math.round((scored * mean + 10 * prior) / (scored + 10)),
      popularity:
        popularity && popularityVisible(popularity.members, popularity.views)
          ? { score: popularity.score, rank: popularity.rank }
          : null,
      favorites: available ? favorites : 0,
      statuses: available
        ? statuses.flatMap((row) =>
            row.status ? [{ status: row.status, count: row._count._all }] : [],
          )
        : [],
      scores,
      criteria: available ? await this.criteria(id) : [],
    };
  }
  /** Built-in criteria of public entries whose members opted in to share them anonymously. */
  private async criteria(id: string) {
    const media = await this.db.media.findUnique({ where: { id }, select: { type: true } });
    if (!media) return [];
    const rows = await this.db.userMediaEntry.findMany({
      where: {
        mediaId: id,
        visibility: 'PUBLIC',
        user: { ...publicStatisticsUser, criteriaShare: true },
        NOT: { criteria: { equals: {} } },
      },
      select: { criteria: true },
      take: 5000,
    });
    return communityCriteria(
      media.type,
      rows.map((row) => row.criteria),
      MIN_STATISTICS_MEMBERS,
    );
  }
}
