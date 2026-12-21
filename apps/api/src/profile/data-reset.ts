import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { DataResetResult, DataSummary } from '@taleshelf/contracts';
import type { Prisma } from '@taleshelf/database';
import { AuthService } from '../auth/auth.service.js';
import { withdrawPosts } from '../community/withdraw.js';
import { DB, type PrismaClient } from '../platform.js';

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
type Kind = 'MOVIE' | 'TV';
/** Bulk deletes of long histories may take longer than Prisma's default 5 s. */
const LONG = { timeout: 120000, maxWait: 10000 };

function kind(value: string): Kind {
  if (value !== 'MOVIE' && value !== 'TV') throw new BadRequestException('Ungültiger Medientyp.');
  return value;
}

/**
 * Removes own library entries matching `where`, with the same privacy care as removing a single
 * entry: a restricted title leaves the owner's custom lists, and reviews keep its restriction.
 */
async function dropEntries(tx: Tx, userId: string, where: Prisma.UserMediaEntryWhereInput) {
  const doomed = await tx.userMediaEntry.findMany({
    where: { ...where, userId },
    select: { mediaId: true, visibility: true },
  });
  if (!doomed.length) return 0;
  const restricted = doomed.filter((entry) => entry.visibility !== 'PUBLIC');
  if (restricted.length)
    await tx.customListItem.deleteMany({
      where: { mediaId: { in: restricted.map((entry) => entry.mediaId) }, list: { userId } },
    });
  for (const level of ['PRIVATE', 'FOLLOWERS'] as const) {
    const ids = restricted.filter((entry) => entry.visibility === level).map((e) => e.mediaId);
    if (ids.length)
      await tx.review.updateMany({
        where: {
          authorId: userId,
          mediaId: { in: ids },
          visibility: { in: level === 'PRIVATE' ? ['PUBLIC', 'FOLLOWERS'] : ['PUBLIC'] },
        },
        data: { visibility: level },
      });
  }
  await tx.userMediaEntry.deleteMany({
    where: { userId, mediaId: { in: doomed.map((entry) => entry.mediaId) } },
  });
  return doomed.length;
}

/** Destructive actions from settings → data. Each one only ever touches the caller's own data. */
@ApiTags('Profile')
@ApiCookieAuth()
@Controller('me/data')
export class DataResetController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(DB) private readonly db: PrismaClient,
  ) {}

  private async audit(userId: string, action: string, count: number) {
    await this.db.auditEvent.create({ data: { userId, action: action + ':' + count } });
  }

  @Get('summary') async summary(@Req() req: Request): Promise<DataSummary> {
    const { userId } = await this.auth.require(req);
    const count = (type: Kind, rated = false) =>
      this.db.userMediaEntry.count({
        where: {
          userId,
          media: { type },
          ...(rated ? { rating: { not: null } } : { status: { not: null } }),
        },
      });
    const [
      movies,
      shows,
      ratedMovies,
      ratedShows,
      favorites,
      books,
      people,
      reviews,
      posts,
      comments,
    ] = await Promise.all([
      count('MOVIE'),
      count('TV'),
      count('MOVIE', true),
      count('TV', true),
      this.db.userMediaEntry.count({ where: { userId, favorite: true } }),
      this.db.bookEntry.count({ where: { userId, favorite: true } }),
      this.db.favoriteEntity.count({ where: { userId } }),
      this.db.review.count({ where: { authorId: userId } }),
      this.db.communityPost.count({ where: { authorId: userId, deletedAt: null } }),
      Promise.all([
        this.db.communityComment.count({ where: { authorId: userId, deletedAt: null } }),
        this.db.reviewComment.count({ where: { authorId: userId, deletedAt: null } }),
      ]),
    ]);
    return {
      entries: { MOVIE: movies, TV: shows },
      rated: { MOVIE: ratedMovies, TV: ratedShows },
      favorites: favorites + books + people,
      reviews,
      messages: posts + comments[0] + comments[1],
    };
  }

  /** Clears all title scores of one type; entries that only existed for the score go away. */
  @Post('scores/:type') @HttpCode(200) async resetScores(
    @Req() req: Request,
    @Param('type') type: string,
  ): Promise<DataResetResult> {
    const { userId } = await this.auth.require(req);
    const mediaType = kind(type);
    const count = await this.db.$transaction(async (tx) => {
      const { count } = await tx.userMediaEntry.updateMany({
        where: { userId, media: { type: mediaType }, rating: { not: null } },
        data: { rating: null },
      });
      // A reset starts over: the rating history and the criteria of these titles go too.
      await tx.ratingChange.deleteMany({ where: { userId, media: { type: mediaType } } });
      // Raw update: clearing criteria must not count as a change ("recently changed" stays).
      await tx.$executeRaw`
        UPDATE "UserMediaEntry" AS entry SET "criteria" = '{}'::jsonb
        FROM "Media" AS media
        WHERE entry."mediaId" = media."id" AND entry."userId" = ${userId}::uuid
          AND media."type" = ${mediaType}::"MediaType" AND entry."criteria" <> '{}'::jsonb`;
      if (mediaType === 'TV') await tx.seasonRating.deleteMany({ where: { userId } });
      await dropEntries(tx, userId, {
        media: { type: mediaType },
        status: null,
        favorite: false,
        rating: null,
      });
      return count;
    }, LONG);
    await this.audit(userId, 'data.reset-scores:' + mediaType, count);
    return { count };
  }

  /**
   * Deletes the whole film or series list: entries, viewings (diary and watch time), episode
   * progress ("Where was I?" notes included), status activity and the reviews of those titles.
   * Custom lists keep public titles.
   */
  @Post('list/:type') @HttpCode(200) async deleteList(
    @Req() req: Request,
    @Param('type') type: string,
  ): Promise<DataResetResult> {
    const { userId } = await this.auth.require(req);
    const mediaType = kind(type);
    const media = { type: mediaType };
    const count = await this.db.$transaction(async (tx) => {
      await tx.review.deleteMany({ where: { authorId: userId, media } });
      await tx.watchEvent.deleteMany({ where: { userId, media } });
      if (mediaType === 'TV') {
        await tx.episodeProgress.deleteMany({ where: { userId, episode: { media } } });
        await tx.seasonRating.deleteMany({ where: { userId } });
        await tx.seriesBookmark.deleteMany({ where: { userId } });
      }
      await tx.listActivity.deleteMany({ where: { userId, media } });
      return dropEntries(tx, userId, { media });
    }, LONG);
    await this.audit(userId, 'data.delete-list:' + mediaType, count);
    return { count };
  }

  /** Removes every favourite: titles (entries kept when they have a status or score) and people. */
  @Post('favorites') @HttpCode(200) async clearFavorites(
    @Req() req: Request,
  ): Promise<DataResetResult> {
    const { userId } = await this.auth.require(req);
    const count = await this.db.$transaction(async (tx) => {
      const titles = await tx.userMediaEntry.updateMany({
        where: { userId, favorite: true },
        data: { favorite: false, favoritePosition: null },
      });
      await dropEntries(tx, userId, { status: null, rating: null, favorite: false });
      // Pure favourite books (no status) are only a heart: removing it removes the entry.
      const bookHearts = await tx.bookEntry.deleteMany({
        where: { userId, favorite: true, status: null },
      });
      const shelved = await tx.bookEntry.updateMany({
        where: { userId, favorite: true },
        data: { favorite: false, favoritePosition: null },
      });
      const books = { count: bookHearts.count + shelved.count };
      const people = await tx.favoriteEntity.deleteMany({ where: { userId } });
      return titles.count + books.count + people.count;
    }, LONG);
    await this.audit(userId, 'data.clear-favorites', count);
    return { count };
  }

  /** Deletes all own reviews with their likes and comments. Scores stay in the library. */
  @Post('reviews') @HttpCode(200) async deleteReviews(
    @Req() req: Request,
  ): Promise<DataResetResult> {
    const { userId } = await this.auth.require(req);
    const { count } = await this.db.review.deleteMany({ where: { authorId: userId } });
    await this.audit(userId, 'data.delete-reviews', count);
    return { count };
  }

  /**
   * Deletes all own messages: community posts (see `withdrawPosts`), community comments and
   * comments on reviews. Comments become tombstones so replies to them stay readable.
   */
  @Post('community') @HttpCode(200) async deleteMessages(
    @Req() req: Request,
  ): Promise<DataResetResult> {
    const { userId } = await this.auth.require(req);
    const count = await this.db.$transaction(async (tx) => {
      const now = new Date();
      const posts = await withdrawPosts(tx, userId);
      const comments = await tx.communityComment.updateMany({
        where: { authorId: userId, deletedAt: null },
        data: { deletedAt: now, body: '' },
      });
      const reviewComments = await tx.reviewComment.findMany({
        where: { authorId: userId, deletedAt: null },
        select: { id: true },
      });
      const ids = reviewComments.map((row) => row.id);
      if (ids.length) {
        await tx.reviewComment.updateMany({
          where: { id: { in: ids } },
          data: { deletedAt: now, body: '', spoiler: false },
        });
        await tx.reviewReport.updateMany({
          where: { commentId: { in: ids }, status: 'OPEN' },
          data: { status: 'DISMISSED', resolvedAt: now },
        });
      }
      return posts.deleted + posts.tombstoned + comments.count + ids.length;
    }, LONG);
    await this.audit(userId, 'data.delete-messages', count);
    return { count };
  }
}
