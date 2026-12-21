import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Prisma } from '@taleshelf/database';
import {
  reviewInput,
  criteriaOf,
  criteriaSettingsOf,
  reviewCriteria,
  type ReviewCriterion,
  reviewCommentInput,
  reviewReportInput,
  type ReviewItem,
  type ReviewPage,
  type ReviewCommentPage,
  type ReviewCommentItem,
  type EpisodeMark,
  type MediaNetworkPage,
  type ReviewReportItem,
  type SpoilerGate,
} from '@taleshelf/contracts';
import { DB, type PrismaClient } from '../platform.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { privacyOf, refSelect, restrictVisibility, toRef, visibleTo } from '../users/access.js';
import { visibleReviews } from './access.js';
import { requestLanguage } from '../i18n.js';
import {
  reviewListInput as listInput,
  rankedPosition,
  reviewQueryKey,
  commentListInput,
  commentQueryKey,
} from './query.js';
import { threadContext } from './thread.js';
import { compareMarks, inheritedMarks } from '../spoilers/rules.js';
import { reviewPreview } from './preview.js';
import { assertCanPublish } from '../users/sanctions.js';
import { lockReportTarget, publishReportOutcome } from '../support/report-outcome.js';
import { SpoilersModule, SpoilerService } from '../spoilers/spoilers.module.js';

const uuid = (value: string) => {
  if (!z.uuid().safeParse(value).success) throw new NotFoundException();
  return value;
};
const include = {
  author: { select: refSelect },
  media: {
    select: {
      id: true,
      title: true,
      type: true,
      posterPath: true,
      translations: { select: { language: true, title: true, posterPath: true } },
    },
  },
  _count: { select: { likes: true } },
} as const;
type Row = Prisma.ReviewGetPayload<{ include: typeof include }>;

@Injectable()
export class ReviewsService {
  constructor(
    @Inject(DB) readonly db: PrismaClient,
    @Inject(SpoilerService) readonly spoilers: SpoilerService,
  ) {}

  async item(
    row: Row,
    viewerId: string | null,
    language: string,
    reveal = false,
  ): Promise<ReviewItem> {
    return (await this.items([row], viewerId, language, false, reveal))[0]!;
  }
  /**
   * Spoiler gates per review: authors always see their own text; everybody else needs the
   * marked episode (and all before it) seen, unless they reveal it on purpose.
   */
  async gates(rows: Row[], viewerId: string | null, language: string, reveal = false) {
    const marked = reveal
      ? []
      : rows.filter(
          (row) =>
            row.media.type === 'TV' &&
            row.spoilerSeason !== null &&
            row.spoilerEpisode !== null &&
            row.authorId !== viewerId,
        );
    const result = await this.spoilers.evaluate(
      viewerId,
      marked.map((row) => {
        const translation = row.media.translations.find((value) => value.language === language);
        return {
          media: {
            id: row.media.id,
            title: translation?.title ?? row.media.title,
            posterPath: translation?.posterPath ?? row.media.posterPath,
          },
          until: { season: row.spoilerSeason!, episode: row.spoilerEpisode! },
        };
      }),
    );
    return new Map(marked.map((row, index) => [row.id, result[index] ?? null]));
  }
  /** Fetch scores and the viewer's likes for the whole page, without per-review queries. */
  async items(
    rows: Row[],
    viewerId: string | null,
    language: string,
    preview = false,
    reveal = false,
  ): Promise<ReviewItem[]> {
    if (!rows.length) return [];
    const [entries, likes, gates] = await Promise.all([
      this.db.userMediaEntry.findMany({
        where: { OR: rows.map((row) => ({ userId: row.authorId, mediaId: row.mediaId })) },
        select: { userId: true, mediaId: true, rating: true, criteria: true },
      }),
      viewerId
        ? this.db.reviewLike.findMany({
            where: { userId: viewerId, reviewId: { in: rows.map((row) => row.id) } },
            select: { reviewId: true },
          })
        : [],
      this.gates(rows, viewerId, language, reveal),
    ]);
    const byKey = new Map(entries.map((entry) => [entry.userId + ':' + entry.mediaId, entry]));
    const liked = new Set(likes.map((like) => like.reviewId));
    // Own criteria names live on the author's account; only fetched for reviews that show them.
    const showing = [...new Set(rows.filter((row) => row.showCriteria).map((row) => row.authorId))];
    const settings = new Map(
      (showing.length
        ? await this.db.user.findMany({
            where: { id: { in: showing } },
            select: { id: true, criteriaSettings: true },
          })
        : []
      ).map((user) => [user.id, criteriaSettingsOf(user.criteriaSettings)]),
    );
    return rows.map((row) => {
      const entry = byKey.get(row.authorId + ':' + row.mediaId);
      const item = this.serialize(
        row,
        viewerId,
        language,
        entry?.rating ?? null,
        liked.has(row.id),
        gates.get(row.id) ?? null,
        row.showCriteria && entry
          ? reviewCriteria(
              row.media.type,
              criteriaOf(entry.criteria),
              settings.get(row.authorId) ?? criteriaSettingsOf({}),
            )
          : [],
      );
      return preview && !item.withheld ? { ...item, ...reviewPreview(item.body) } : item;
    });
  }
  private serialize(
    row: Row,
    viewerId: string | null,
    language: string,
    rating: number | null,
    liked: boolean,
    withheld: SpoilerGate | null,
    criteria: ReviewCriterion[] = [],
  ): ReviewItem {
    const translation = row.media.translations.find((value) => value.language === language);
    return {
      id: row.id,
      author: toRef(row.author),
      media: {
        id: row.media.id,
        title: translation?.title ?? row.media.title,
        type: row.media.type,
        posterPath: translation?.posterPath ?? row.media.posterPath,
      },
      title: withheld ? '' : row.title,
      body: withheld ? '' : row.body,
      bodyTruncated: false,
      spoiler: row.spoiler,
      spoilerUntil:
        row.spoilerSeason !== null && row.spoilerEpisode !== null
          ? { season: row.spoilerSeason, episode: row.spoilerEpisode }
          : null,
      withheld,
      visibility: row.visibility,
      published: row.published,
      publishedAt: row.publishedAt?.toISOString() ?? null,
      hidden: !!row.hiddenAt,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      rating,
      showCriteria: row.showCriteria,
      // Withheld reviews keep their judgement to themselves, criteria included.
      criteria: withheld ? [] : criteria,
      isAuthor: row.authorId === viewerId,
      likes: row._count.likes,
      liked,
    };
  }
  async accessible(id: string, viewerId: string | null) {
    const row = await this.db.review.findUnique({ where: { id: uuid(id) }, include });
    if (!row || !(await visibleReviews(this.db, viewerId, [row])).length)
      throw new NotFoundException('Rezension nicht gefunden.');
    return row;
  }
  async commentContext(reviewId: string, viewerId: string | null) {
    const rows = await this.db.reviewComment.findMany({
      where: { reviewId },
      select: {
        id: true,
        parentId: true,
        authorId: true,
        hiddenAt: true,
        deletedAt: true,
        spoilerSeason: true,
        spoilerEpisode: true,
        author: { select: refSelect },
      },
    });
    const authors = [
      ...new Map(
        rows.flatMap((row) => (row.author ? [[row.author.id, row.author] as const] : [])),
      ).values(),
    ];
    const visibleAuthors = new Set(
      (await visibleTo(this.db, viewerId, authors)).map((author) => author.id),
    );
    const readable = new Set(
      rows
        .filter(
          (row) =>
            !row.hiddenAt &&
            !row.deletedAt &&
            row.authorId !== null &&
            visibleAuthors.has(row.authorId),
        )
        .map((row) => row.id),
    );
    return { readable, rows, ...threadContext(rows, readable) };
  }
  /**
   * Per comment of a series review: the episode gate the viewer has not met. Replies inherit the
   * marks of the comments they answer; own comments and revealed ones are never withheld.
   */
  async commentGates(
    review: Row,
    rows: {
      id: string;
      parentId: string | null;
      authorId: string | null;
      spoilerSeason: number | null;
      spoilerEpisode: number | null;
    }[],
    ids: string[],
    viewerId: string | null,
    language: string,
    reveal: Set<string>,
  ) {
    const gates = new Map<string, SpoilerGate>();
    if (review.media.type !== 'TV') return gates;
    const marks = inheritedMarks(
      rows.map((row) => ({
        id: row.id,
        parentId: row.parentId,
        mediaId: row.spoilerSeason !== null ? review.mediaId : null,
        season: row.spoilerSeason,
        episode: row.spoilerEpisode,
      })),
    );
    const authors = new Map(rows.map((row) => [row.id, row.authorId]));
    const marked = ids.flatMap((id) => {
      const until = marks.get(id)?.[0]?.until;
      return until && !reveal.has(id) && !(viewerId && authors.get(id) === viewerId)
        ? [{ id, until }]
        : [];
    });
    if (!marked.length) return gates;
    const translation = review.media.translations.find((value) => value.language === language);
    const media = {
      id: review.media.id,
      title: translation?.title ?? review.media.title,
      posterPath: translation?.posterPath ?? review.media.posterPath,
    };
    const result = await this.spoilers.evaluate(
      viewerId,
      marked.map((item) => ({ media, until: item.until })),
    );
    marked.forEach((item, index) => {
      const gate = result[index];
      if (gate) gates.set(item.id, gate);
    });
    return gates;
  }
  /**
   * A comment's own episode requirement on a series review: an existing episode after the one
   * the review presupposes.
   */
  async commentMark(review: Row, until: EpisodeMark | null) {
    if (!until) return { spoilerSeason: null, spoilerEpisode: null };
    if (review.media.type !== 'TV')
      throw new BadRequestException('Folgen lassen sich nur bei Serien angeben.');
    if (
      review.spoilerSeason !== null &&
      review.spoilerEpisode !== null &&
      compareMarks(until, { season: review.spoilerSeason, episode: review.spoilerEpisode }) <= 0
    )
      throw new BadRequestException(
        'Die Folge muss nach der liegen, die die Rezension schon voraussetzt.',
      );
    if (!(await this.spoilers.assertMarks([{ mediaId: review.mediaId, until }])))
      throw new BadRequestException('Diese Folge gibt es bei der Serie nicht.');
    return { spoilerSeason: until.season, spoilerEpisode: until.episode };
  }
  async comments(
    id: string,
    viewerId: string | null,
    query: z.infer<typeof commentListInput>,
    language = 'de',
  ): Promise<ReviewCommentPage> {
    const review = await this.accessible(id, viewerId);
    // Comments inherit the review's requirement: nothing from the thread before the reveal.
    if (!query.reveal && (await this.gates([review], viewerId, language)).get(review.id))
      return { items: [], nextCursor: null, withheld: true };
    const context = await this.commentContext(id, viewerId);
    if (query.parentId && !context.included.has(query.parentId)) throw new NotFoundException();
    const key = commentQueryKey(id, query, viewerId);
    let cursor: z.infer<typeof rankedPosition> | null = null;
    if (query.cursor) {
      try {
        cursor = rankedPosition.parse(
          JSON.parse(Buffer.from(query.cursor, 'base64url').toString()),
        );
      } catch {
        throw new BadRequestException('Invalid comment cursor.');
      }
      if (cursor.key !== key) throw new BadRequestException('Cursor does not match this thread.');
    }
    if (!context.included.size) return { items: [], nextCursor: null };
    const oldest = query.sort === 'oldest';
    const compare = oldest ? Prisma.sql`>` : Prisma.sql`<`;
    const direction = oldest ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    const rank =
      query.sort === 'likes'
        ? Prisma.sql`CASE WHEN c.id IN (${Prisma.join([...context.readable].map((value) => Prisma.sql`${value}::uuid`))}) THEN (SELECT COUNT(*)::int FROM "ReviewCommentVote" v WHERE v."commentId" = c.id) ELSE -1 END`
        : Prisma.sql`0::int`;
    const positions = await this.db.$queryRaw<
      { id: string; createdAt: Date; rank: number }[]
    >(Prisma.sql`
      WITH ranked AS (
        SELECT c.id, c."createdAt", ${rank} AS rank FROM "ReviewComment" c
        WHERE c."reviewId" = ${id}::uuid
          AND ${query.parentId ? Prisma.sql`c."parentId" = ${query.parentId}::uuid` : Prisma.sql`c."parentId" IS NULL`}
          AND c.id IN (${Prisma.join([...context.included].map((value) => Prisma.sql`${value}::uuid`))})
      ) SELECT * FROM ranked
      ${cursor ? Prisma.sql`WHERE rank < ${cursor.rank} OR (rank = ${cursor.rank} AND ("createdAt" ${compare} ${new Date(cursor.at)} OR ("createdAt" = ${new Date(cursor.at)} AND id ${compare} ${cursor.id}::uuid)))` : Prisma.empty}
      ORDER BY rank DESC, "createdAt" ${direction}, id ${direction} LIMIT ${query.limit + 1}
    `);
    const page = positions.slice(0, query.limit);
    const rows = await this.db.reviewComment.findMany({
      where: { id: { in: page.map((row) => row.id) } },
      include: {
        author: { select: refSelect },
        _count: { select: { votes: true } },
        votes: { where: { userId: viewerId ?? { in: [] } }, select: { userId: true } },
      },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    const gates = await this.commentGates(
      review,
      context.rows,
      page.map((row) => row.id).filter((value) => context.readable.has(value)),
      viewerId,
      language,
      new Set(query.revealComments ?? []),
    );
    const items = page.flatMap((position): ReviewCommentItem[] => {
      const row = byId.get(position.id);
      if (!row) return [];
      const readable = context.readable.has(row.id);
      const withheld = readable ? (gates.get(row.id) ?? null) : null;
      return [
        {
          id: row.id,
          parentId: row.parentId,
          author: readable && row.author ? toRef(row.author) : null,
          body: readable && !withheld ? row.body : '',
          spoiler: readable && row.spoiler,
          spoilerUntil:
            readable && row.spoilerSeason !== null && row.spoilerEpisode !== null
              ? { season: row.spoilerSeason, episode: row.spoilerEpisode }
              : null,
          withheld,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
          isAuthor: readable && row.authorId === viewerId,
          unavailable: !readable,
          replies: context.replies.get(row.id) ?? 0,
          votes: readable ? row._count.votes : 0,
          voted: readable && row.votes.length > 0,
        },
      ];
    });
    const last = page.at(-1);
    return {
      items,
      nextCursor:
        positions.length > query.limit && last
          ? Buffer.from(
              JSON.stringify({
                at: last.createdAt.toISOString(),
                id: last.id,
                rank: last.rank,
                key,
              }),
            ).toString('base64url')
          : null,
    };
  }
  async connections(viewerId: string, scope: 'friends' | 'following') {
    const friendships = await this.db.friendship.findMany({
      where: {
        acceptedAt: { not: null },
        OR: [{ requesterId: viewerId }, { recipientId: viewerId }],
      },
      select: { requesterId: true, recipientId: true },
    });
    const friends = friendships.map((row) =>
      row.requesterId === viewerId ? row.recipientId : row.requesterId,
    );
    if (scope === 'friends') return friends;
    const follows = await this.db.follow.findMany({
      where: { followerId: viewerId },
      select: { followingId: true },
    });
    // A friend appears in the friends group once, even if also followed.
    return follows.map((row) => row.followingId).filter((id) => !friends.includes(id));
  }
  async list(
    viewerId: string | null,
    query: z.infer<typeof listInput>,
    language: string,
  ): Promise<ReviewPage> {
    const connectionIds =
      query.scope === 'all' ? null : viewerId ? await this.connections(viewerId, query.scope) : [];
    const key = reviewQueryKey(query, viewerId);
    let cursor: z.infer<typeof rankedPosition> | null = null;
    if (query.cursor) {
      try {
        cursor = rankedPosition.parse(
          JSON.parse(Buffer.from(query.cursor, 'base64url').toString()),
        );
      } catch {
        throw new BadRequestException('Invalid review cursor.');
      }
      if (cursor.key !== key)
        throw new BadRequestException('Cursor does not match review filters.');
    }
    const rank =
      query.sort === 'likes'
        ? Prisma.sql`(SELECT COUNT(*)::int FROM "ReviewLike" l WHERE l."reviewId" = r.id)`
        : query.sort === 'score_high'
          ? Prisma.sql`COALESCE(e.rating, -1)`
          : query.sort === 'score_low'
            ? Prisma.sql`COALESCE(-e.rating, -101)`
            : Prisma.sql`0::int`;
    const oldest = query.sort === 'oldest';
    const direction = oldest ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    const compare = oldest ? Prisma.sql`>` : Prisma.sql`<`;
    const found: { row: Row; rank: number }[] = [];
    while (found.length < 21) {
      const positions = await this.db.$queryRaw<
        { id: string; createdAt: Date; rank: number }[]
      >(Prisma.sql`
        WITH ranked AS (
          SELECT r.id, r."createdAt", ${rank} AS rank FROM "Review" r
          JOIN "User" u ON u.id = r."authorId"
          LEFT JOIN "UserMediaEntry" e ON e."userId" = r."authorId" AND e."mediaId" = r."mediaId"
          WHERE ((r.published AND r."hiddenAt" IS NULL) OR r."authorId" = ${viewerId}::uuid)
            ${query.mediaId ? Prisma.sql`AND r."mediaId" = ${query.mediaId}::uuid` : Prisma.empty}
            ${query.username ? Prisma.sql`AND u.username = ${query.username}` : Prisma.empty}
            ${connectionIds ? (connectionIds.length ? Prisma.sql`AND r."authorId" IN (${Prisma.join(connectionIds.map((id) => Prisma.sql`${id}::uuid`))})` : Prisma.sql`AND FALSE`) : Prisma.empty}
            ${query.minScore !== undefined ? Prisma.sql`AND e.rating >= ${query.minScore}` : Prisma.empty}
            ${query.maxScore !== undefined ? Prisma.sql`AND e.rating <= ${query.maxScore}` : Prisma.empty}
        ) SELECT * FROM ranked
        ${cursor ? Prisma.sql`WHERE rank < ${cursor.rank} OR (rank = ${cursor.rank} AND ("createdAt" ${compare} ${new Date(cursor.at)} OR ("createdAt" = ${new Date(cursor.at)} AND id ${compare} ${cursor.id}::uuid)))` : Prisma.empty}
        ORDER BY rank DESC, "createdAt" ${direction}, id ${direction} LIMIT 100
      `);
      if (!positions.length) break;
      const rows = await this.db.review.findMany({
        where: { id: { in: positions.map((row) => row.id) } },
        include,
      });
      const readable = new Map(
        (await visibleReviews(this.db, viewerId, rows)).map((row) => [row.id, row]),
      );
      for (const position of positions) {
        const row = readable.get(position.id);
        if (row) found.push({ row, rank: position.rank });
      }
      if (positions.length < 100) break;
      const last = positions.at(-1)!;
      cursor = { id: last.id, at: last.createdAt.toISOString(), rank: last.rank, key };
    }
    const page = found.slice(0, 20);
    const last = page.at(-1);
    return {
      items: await this.items(
        page.map((item) => item.row),
        viewerId,
        language,
        true,
      ),
      nextCursor:
        found.length > 20 && last
          ? Buffer.from(
              JSON.stringify({
                id: last.row.id,
                at: last.row.createdAt.toISOString(),
                rank: last.rank,
                key,
              }),
            ).toString('base64url')
          : null,
    };
  }

  async network(
    viewerId: string,
    mediaId: string,
    scope: 'friends' | 'following',
    cursor?: string,
  ): Promise<MediaNetworkPage> {
    uuid(mediaId);
    if (cursor) uuid(cursor);
    const ids = await this.connections(viewerId, scope);
    const found: {
      row: Awaited<ReturnType<PrismaClient['userMediaEntry']['findMany']>>[number];
      user: ReturnType<typeof toRef>;
      reviewId: string | null;
    }[] = [];
    let last = cursor;
    while (found.length < 21) {
      const rows = await this.db.userMediaEntry.findMany({
        where: {
          mediaId,
          userId: { in: ids, ...(last ? { gt: last } : {}) },
          status: { not: null },
        },
        include: { user: { select: refSelect } },
        orderBy: { userId: 'asc' },
        take: 100,
      });
      const visible = new Set(
        (
          await visibleTo(
            this.db,
            viewerId,
            rows.map((row) => ({
              ...row.user,
              visibility: restrictVisibility(
                row.user.visibility,
                privacyOf(row.user.privacy).library,
                row.visibility,
              ),
            })),
          )
        ).map((user) => user.id),
      );
      const shown = rows.filter((row) => visible.has(row.userId));
      const reviews = await this.db.review.findMany({
        where: {
          mediaId,
          authorId: { in: shown.map((row) => row.userId) },
          published: true,
          hiddenAt: null,
        },
        include,
      });
      const visibleReviewIds = new Map(
        (await visibleReviews(this.db, viewerId, reviews)).map((row) => [row.authorId, row.id]),
      );
      found.push(
        ...shown.map((row) => ({
          row,
          user: toRef(row.user),
          reviewId: visibleReviewIds.get(row.userId) ?? null,
        })),
      );
      if (rows.length < 100) break;
      last = rows.at(-1)!.userId;
    }
    const page = found.slice(0, 20);
    return {
      items: page.map(({ row, user, reviewId }) => ({
        user,
        status: row.status!,
        rating: row.rating,
        reviewId,
      })),
      nextCursor: found.length > 20 ? page.at(-1)!.row.userId : null,
    };
  }
}

@ApiTags('Reviews')
@Controller('reviews')
class ReviewsController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(ReviewsService) private readonly reviews: ReviewsService,
  ) {}
  private get db() {
    return this.reviews.db;
  }
  @Get() async list(@Req() req: Request, @Query() query: unknown) {
    const parsed = listInput.safeParse(query);
    if (!parsed.success) throw new BadRequestException('Ungültige Filter.');
    return this.reviews.list(
      (await this.auth.session(req))?.userId ?? null,
      parsed.data,
      requestLanguage(req),
    );
  }
  @Get('network/:mediaId') async network(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
    @Query() query: unknown,
  ) {
    const session = await this.auth.require(req);
    const parsed = z
      .object({ scope: z.enum(['friends', 'following']), cursor: z.uuid().optional() })
      .safeParse(query);
    if (!parsed.success) throw new BadRequestException('Ungültige Filter.');
    return this.reviews.network(session.userId, mediaId, parsed.data.scope, parsed.data.cursor);
  }
  @Get('mine/:mediaId') async mine(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
    @Res() res: Response,
  ) {
    const session = await this.auth.require(req);
    const row = await this.db.review.findUnique({
      where: { authorId_mediaId: { authorId: session.userId, mediaId: uuid(mediaId) } },
      include,
    });
    return res.json(
      row ? await this.reviews.item(row, session.userId, requestLanguage(req)) : null,
    );
  }
  @Put('mine/:mediaId') async save(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    await assertCanPublish(this.db, session.userId);
    const parsed = reviewInput.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Ungültige Rezension.');
    const media = await this.db.media.findUnique({
      where: { id: uuid(mediaId) },
      select: { id: true, type: true },
    });
    if (!media) throw new NotFoundException();
    const { rating, spoilerUntil, previous, ...fields } = parsed.data;
    if (
      spoilerUntil &&
      (media.type !== 'TV' ||
        !(await this.reviews.spoilers.assertMarks([{ mediaId, until: spoilerUntil }])))
    )
      throw new BadRequestException('Diese Folge gibt es bei dem Titel nicht.');
    const data = {
      ...fields,
      // A marked review is always a spoiler review, also for clients without the gate.
      spoiler: fields.spoiler || !!spoilerUntil,
      spoilerSeason: spoilerUntil?.season ?? null,
      spoilerEpisode: spoilerUntil?.episode ?? null,
    };
    // Keep first publication stable, including simultaneous first saves.
    const row = await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${session.userId + ':' + mediaId}, 0))`;
      const existing = await tx.review.findUnique({
        where: { authorId_mediaId: { authorId: session.userId, mediaId } },
      });
      if (
        previous !== undefined &&
        ((existing?.id ?? null) !== (previous?.id ?? null) ||
          (existing?.updatedAt.toISOString() ?? null) !== (previous?.updatedAt ?? null))
      )
        throw new ConflictException('Die Rezension wurde inzwischen geändert. Bitte neu laden.');
      const publishedAt = existing?.publishedAt ?? (data.published ? new Date() : null);
      if (rating !== undefined) {
        const entry = await tx.userMediaEntry.findUnique({
          where: { userId_mediaId: { userId: session.userId, mediaId } },
        });
        if (entry && rating === null && entry.status === null && !entry.favorite) {
          data.visibility = restrictVisibility(data.visibility, entry.visibility);
          if (entry.visibility !== 'PUBLIC')
            await tx.customListItem.deleteMany({
              where: { mediaId, list: { userId: session.userId } },
            });
          await tx.userMediaEntry.delete({ where: { id: entry.id } });
        } else if (rating !== null) {
          await tx.userMediaEntry.upsert({
            where: { userId_mediaId: { userId: session.userId, mediaId } },
            create: { userId: session.userId, mediaId, status: null, rating },
            update: { rating },
          });
        } else if (entry)
          await tx.userMediaEntry.update({ where: { id: entry.id }, data: { rating: null } });
      }
      return tx.review.upsert({
        where: { authorId_mediaId: { authorId: session.userId, mediaId } },
        create: { ...data, authorId: session.userId, mediaId, publishedAt },
        update: { ...data, publishedAt },
        include,
      });
    });
    return this.reviews.item(row, session.userId, requestLanguage(req));
  }
  /** `?reveal=1` shows a review withheld for spoilers, on the viewer's explicit request. */
  @Get(':id') async detail(
    @Req() req: Request,
    @Param('id') id: string,
    @Query('reveal') reveal?: string,
  ) {
    const viewerId = (await this.auth.session(req))?.userId ?? null;
    return this.reviews.item(
      await this.reviews.accessible(id, viewerId),
      viewerId,
      requestLanguage(req),
      reveal === '1',
    );
  }
  @Delete(':id') @HttpCode(204) async remove(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.require(req);
    const result = await this.db.review.deleteMany({
      where: { id: uuid(id), authorId: session.userId },
    });
    if (!result.count) throw new NotFoundException();
  }
  @Put(':id/like') @HttpCode(204) async like(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.require(req);
    const row = await this.reviews.accessible(id, session.userId);
    if (row.authorId === session.userId || !row.published || row.hiddenAt)
      throw new BadRequestException('Diese Rezension kann nicht geliked werden.');
    await this.db.reviewLike.createMany({
      data: [{ reviewId: id, userId: session.userId }],
      skipDuplicates: true,
    });
  }
  @Delete(':id/like') @HttpCode(204) async unlike(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.require(req);
    await this.db.reviewLike.deleteMany({ where: { reviewId: uuid(id), userId: session.userId } });
  }
  @Get(':id/comments') async comments(
    @Req() req: Request,
    @Param('id') id: string,
    @Query() query: unknown,
  ): Promise<ReviewCommentPage> {
    const parsed = commentListInput.safeParse(query);
    if (!parsed.success) throw new BadRequestException('Invalid comment filters.');
    return this.reviews.comments(
      id,
      (await this.auth.session(req))?.userId ?? null,
      parsed.data,
      requestLanguage(req),
    );
  }
  @Put(':id/comments/:commentId/vote') @HttpCode(204) async voteComment(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('commentId') commentId: string,
  ) {
    const session = await this.auth.require(req);
    const review = await this.reviews.accessible(id, session.userId);
    if (!review.published || review.hiddenAt) throw new NotFoundException();
    const comment = await this.db.reviewComment.findFirst({
      where: { id: uuid(commentId), reviewId: id, deletedAt: null, hiddenAt: null },
      include: { author: { select: refSelect } },
    });
    if (!comment?.author || !(await visibleTo(this.db, session.userId, [comment.author])).length)
      throw new NotFoundException();
    if (comment.authorId === session.userId)
      throw new BadRequestException('Eigene Kommentare kannst du nicht bewerten.');
    await this.db.reviewCommentVote.createMany({
      data: [{ commentId, userId: session.userId }],
      skipDuplicates: true,
    });
  }
  @Delete(':id/comments/:commentId/vote') @HttpCode(204) async unvoteComment(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('commentId') commentId: string,
  ) {
    const session = await this.auth.require(req);
    await this.db.reviewCommentVote.deleteMany({
      where: {
        commentId: uuid(commentId),
        userId: session.userId,
        comment: { reviewId: uuid(id) },
      },
    });
  }
  @Post(':id/comments') async comment(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    await assertCanPublish(this.db, session.userId);
    const review = await this.reviews.accessible(id, session.userId);
    if (!review.published || review.hiddenAt)
      throw new BadRequestException(
        'Kommentare sind nur bei veröffentlichten Rezensionen möglich.',
      );
    const parsed = reviewCommentInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Kommentar: 1 bis 2000 Zeichen.');
    if (parsed.data.parentId) {
      const parent = await this.db.reviewComment.findFirst({
        where: { id: parsed.data.parentId, reviewId: id, hiddenAt: null, deletedAt: null },
        include: { author: { select: refSelect } },
      });
      if (!parent?.author || !(await visibleTo(this.db, session.userId, [parent.author])).length)
        throw new NotFoundException('Antwort nicht verfügbar.');
    }
    const { spoilerUntil, ...data } = parsed.data;
    const comment = await this.db.reviewComment.create({
      data: {
        ...data,
        ...(await this.reviews.commentMark(review, spoilerUntil)),
        reviewId: id,
        authorId: session.userId,
      },
    });
    return { id: comment.id };
  }
  @Put(':id/comments/:commentId') @HttpCode(204) async editComment(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('commentId') commentId: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    await assertCanPublish(this.db, session.userId);
    const review = await this.reviews.accessible(id, session.userId);
    const parsed = reviewCommentInput.omit({ parentId: true }).safeParse(body);
    if (!parsed.success) throw new BadRequestException('Kommentar: 1 bis 2000 Zeichen.');
    const { spoilerUntil, ...data } = parsed.data;
    const mark = await this.reviews.commentMark(review, spoilerUntil);
    const result = await this.db.reviewComment.updateMany({
      where: {
        id: uuid(commentId),
        reviewId: id,
        authorId: session.userId,
        hiddenAt: null,
        deletedAt: null,
      },
      data: { ...data, ...mark },
    });
    if (!result.count) throw new NotFoundException();
  }
  @Delete(':id/comments/:commentId') @HttpCode(204) async deleteComment(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('commentId') commentId: string,
  ) {
    const session = await this.auth.require(req);
    const result = await this.db.$transaction(async (tx) => {
      const result = await tx.reviewComment.updateMany({
        where: {
          id: uuid(commentId),
          reviewId: uuid(id),
          authorId: session.userId,
          deletedAt: null,
        },
        data: {
          deletedAt: new Date(),
          body: '',
          spoiler: false,
          spoilerSeason: null,
          spoilerEpisode: null,
        },
      });
      if (result.count)
        await tx.reviewReport.updateMany({
          where: { commentId, status: 'OPEN' },
          data: { status: 'DISMISSED', resolvedAt: new Date() },
        });
      return result;
    });
    if (!result.count) throw new NotFoundException();
  }
  @Post(':id/reports') @HttpCode(204) async report(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    const row = await this.reviews.accessible(id, session.userId);
    const parsed = reviewReportInput.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException('Bitte begründe deine Meldung (5–1000 Zeichen).');
    const comment = parsed.data.commentId
      ? await this.db.reviewComment.findFirst({
          where: { id: parsed.data.commentId, reviewId: id, hiddenAt: null, deletedAt: null },
          include: { author: { select: refSelect } },
        })
      : null;
    if (
      parsed.data.commentId &&
      (!comment?.author || !(await visibleTo(this.db, session.userId, [comment.author])).length)
    )
      throw new NotFoundException();
    if ((comment?.authorId ?? row.authorId) === session.userId)
      throw new BadRequestException('Eigene Inhalte können nicht gemeldet werden.');
    if (!row.published || row.hiddenAt) throw new NotFoundException();
    await this.db.reviewReport.createMany({
      data: [
        {
          reviewId: id,
          commentId: comment?.id,
          reporterId: session.userId,
          reason: parsed.data.reason,
          targetKey: comment ? 'comment:' + comment.id : 'review:' + id,
        },
      ],
      skipDuplicates: true,
    });
  }
}

@ApiTags('Review moderation')
@Controller('moderation/reports')
class ReviewModerationController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(DB) private readonly db: PrismaClient,
  ) {}
  private async moderator(req: Request) {
    const session = await this.auth.require(req);
    if (!session.roles.some((role) => role === 'admin' || role === 'moderator'))
      throw new ForbiddenException('Moderationsrolle erforderlich.');
    return session;
  }
  @Get() async list(@Req() req: Request): Promise<{ items: ReviewReportItem[] }> {
    await this.moderator(req);
    const rows = await this.db.reviewReport.findMany({
      where: { status: 'OPEN' },
      orderBy: { createdAt: 'asc' },
      take: 50,
      include: {
        review: { include: { author: { select: refSelect } } },
        comment: { include: { author: { select: refSelect } } },
      },
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        reviewId: row.reviewId,
        commentId: row.commentId,
        reason: row.reason,
        createdAt: row.createdAt.toISOString(),
        author: toRef(row.comment?.author ?? row.review.author),
        title: row.review.title,
        body: row.comment?.body ?? row.review.body,
        spoiler: row.comment?.spoiler ?? row.review.spoiler,
      })),
    };
  }
  @Put(':id') @HttpCode(204) async resolve(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const session = await this.moderator(req);
    const parsed = z
      .object({ action: z.enum(['dismiss', 'hide']) })
      .strict()
      .safeParse(body);
    if (!parsed.success) throw new BadRequestException();
    const report = await this.db.reviewReport.findUnique({ where: { id: uuid(id) } });
    if (!report || report.status !== 'OPEN') throw new NotFoundException();
    await this.db.$transaction(async (tx) => {
      const target = {
        targetKind: report.commentId ? ('REVIEW_COMMENT' as const) : ('REVIEW' as const),
        targetId: report.commentId ?? report.reviewId,
      };
      await lockReportTarget(tx, target);
      const current = await tx.reviewReport.findUnique({
        where: { id: report.id },
        select: { status: true },
      });
      if (current?.status !== 'OPEN') throw new NotFoundException();
      await publishReportOutcome(
        tx,
        target,
        session.userId,
        parsed.data.action === 'hide' ? 'remove' : 'dismiss',
      );
      if (parsed.data.action === 'hide') {
        if (report.commentId)
          await tx.reviewComment.update({
            where: { id: report.commentId },
            data: { hiddenAt: new Date() },
          });
        else
          await tx.review.update({
            where: { id: report.reviewId },
            data: { hiddenAt: new Date() },
          });
      }
      await tx.reviewReport.updateMany({
        where: { targetKey: report.targetKey, status: 'OPEN' },
        data: {
          status: parsed.data.action === 'hide' ? 'ACTIONED' : 'DISMISSED',
          resolvedAt: new Date(),
        },
      });
      await tx.auditEvent.create({
        data: {
          userId: session.userId,
          action: 'review.moderation.' + parsed.data.action + ':' + report.targetKey,
        },
      });
    });
  }
}
@Module({
  imports: [AuthModule, SpoilersModule],
  controllers: [ReviewsController, ReviewModerationController],
  providers: [ReviewsService],
})
export class ReviewsModule {}
