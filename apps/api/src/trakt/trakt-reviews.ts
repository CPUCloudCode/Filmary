import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { TraktReviewRequest, TraktReviewVersions } from '@taleshelf/contracts';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { CACHE, DB, type PrismaClient } from '../platform.js';
import { visibleReviews } from '../reviews/access.js';
import { acquireLease } from '../sync/redis-lease.js';
import { digest } from '../tmdb/plan.js';
import { assertCanPublish } from '../users/sanctions.js';
import {
  TraktAuthError,
  TraktCommentConflict,
  TraktCommentPermission,
  type TraktUserClient,
} from './trakt-client.js';
import { TraktService } from './trakt.service.js';

const reviewSchema = z.object({
  id: z.number().int().positive(),
  comment: z.string().min(1),
  review: z.literal(true),
  spoiler: z.boolean(),
  created_at: z.iso.datetime({ offset: true }),
  updated_at: z.iso.datetime({ offset: true }).nullable().optional(),
});
const titleId = z.object({ ids: z.object({ tmdb: z.number().int().positive() }) });

@Injectable()
export class TraktReviewsService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(TraktService) private readonly trakt: TraktService,
  ) {}

  private async target(userId: string, mediaId: string) {
    const [account, media] = await Promise.all([
      this.db.traktConnection.findUnique({
        where: { userId },
        select: { traktUserId: true, needsReauth: true },
      }),
      this.db.media.findUnique({
        where: { id: mediaId },
        select: {
          type: true,
          references: { where: { provider: 'tmdb' }, select: { externalId: true } },
        },
      }),
    ]);
    if (!account || !this.trakt.configured)
      throw new NotFoundException('Kein Trakt-Konto verbunden.');
    if (account.needsReauth) throw new ConflictException('Bitte Trakt erneut verbinden.');
    const externalId = media?.references[0]?.externalId ?? '';
    const tmdbId = Number(externalId);
    if (!media || !Number.isSafeInteger(tmdbId) || tmdbId <= 0 || media.references.length !== 1)
      throw new NotFoundException('Für diesen Titel fehlt eine eindeutige TMDB-Zuordnung.');
    return {
      accountId: account.traktUserId,
      tmdbId,
      kind: media.type === 'MOVIE' ? ('movie' as const) : ('show' as const),
    };
  }

  private async versions(
    client: TraktUserClient,
    target: Awaited<ReturnType<TraktReviewsService['target']>>,
  ) {
    const remote = new Map<number, z.infer<typeof reviewSchema>>();
    for (const row of await client.ownReviews()) {
      const item = titleId.safeParse(row[target.kind]);
      if (!item.success || item.data.ids.tmdb !== target.tmdbId) continue;
      const review = reviewSchema.parse(row.comment);
      if (remote.has(review.id)) throw new Error('Doppelte Trakt-Rezension im Kontostand.');
      remote.set(review.id, review);
    }
    const rows = [...remote.values()].sort((a, b) => a.id - b.id);
    return {
      snapshot: digest(JSON.stringify([target.accountId, target.kind, target.tmdbId, rows])),
      items: rows.map((row) => ({
        id: String(row.id),
        body: row.comment,
        spoiler: row.spoiler || /\[spoiler\]/iu.test(row.comment),
        createdAt: row.created_at,
      })),
    };
  }

  private async useAccount<T>(
    userId: string,
    mediaId: string,
    work: (
      client: TraktUserClient,
      target: Awaited<ReturnType<TraktReviewsService['target']>>,
    ) => Promise<T>,
  ) {
    const target = await this.target(userId, mediaId);
    try {
      const client = await this.trakt.userClient(userId);
      if ((await client.me()).id !== target.accountId)
        throw new ConflictException('Das verbundene Trakt-Konto hat sich geändert.');
      return await work(client, target);
    } catch (error) {
      if (error instanceof TraktAuthError) {
        await this.db.traktConnection.updateMany({
          where: { userId, traktUserId: target.accountId },
          data: { needsReauth: true },
        });
        throw new ConflictException('Bitte Trakt erneut verbinden.');
      }
      if (error instanceof TraktCommentConflict)
        throw new ConflictException('Trakt erlaubt das Löschen dieser Rezension nicht mehr.');
      if (error instanceof TraktCommentPermission)
        throw new ConflictException(
          'Trakt erlaubt für dieses Konto gerade keine Änderung an der Rezension.',
        );
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(
        'Trakt hat den Vorgang nicht bestätigt. Bitte lies den aktuellen Stand erneut.',
      );
    }
  }

  async preview(userId: string, mediaId: string): Promise<TraktReviewVersions> {
    return this.useAccount(userId, mediaId, (client, target) => this.versions(client, target));
  }

  async apply(userId: string, mediaId: string, input: TraktReviewRequest) {
    const lease = await acquireLease(this.redis, 'trakt:sync:' + userId);
    if (!lease)
      throw new ConflictException('Trakt ist gerade beschäftigt. Bitte später erneut versuchen.');
    try {
      return await this.useAccount(userId, mediaId, async (client, target) => {
        const fresh = await this.versions(client, target);
        const remote = fresh.items.find((item) => item.id === input.remoteId);
        if (input.action === 'DELETE' && !remote) return;
        if (
          fresh.snapshot !== input.snapshot ||
          (input.remoteId ? !remote : fresh.items.length > 0) ||
          !(await lease.owned()) ||
          (await this.target(userId, mediaId)).accountId !== target.accountId
        )
          throw new ConflictException(
            'Der Trakt-Stand hat sich geändert. Bitte erneut vergleichen.',
          );
        if (input.action === 'DELETE') {
          await client.deleteReview(input.remoteId);
          return;
        }
        await assertCanPublish(this.db, userId);
        const review = await this.db.review.findFirst({
          where: {
            id: input.localId,
            authorId: userId,
            mediaId,
            updatedAt: new Date(input.localAt),
            published: true,
            hiddenAt: null,
          },
          include: { author: { select: { id: true, visibility: true, privacy: true } } },
        });
        if (!review || !(await visibleReviews(this.db, null, [review])).length)
          throw new ConflictException(
            'Nur die aktuelle, öffentlich sichtbare Taleshelf-Rezension kann an Trakt gesendet werden.',
          );
        if (review.body.trim().split(/\s+/u).length < 200)
          throw new BadRequestException('Trakt verlangt mindestens 200 Wörter für eine Rezension.');
        if (remote?.body === review.body && remote.spoiler === review.spoiler) return;
        if (
          !remote &&
          (await this.redis.set(
            'trakt:review:create:' + userId + ':' + mediaId,
            '1',
            'EX',
            120,
            'NX',
          )) !== 'OK'
        )
          throw new ConflictException(
            'Trakt hat möglicherweise bereits einen Schreibversuch verarbeitet. Bitte warte kurz und vergleiche erneut.',
          );
        if (
          !(await lease.owned()) ||
          !(await this.db.review.count({
            where: { id: review.id, updatedAt: review.updatedAt, published: true, hiddenAt: null },
          }))
        )
          throw new ConflictException(
            'Die Taleshelf-Rezension hat sich während des Abgleichs geändert.',
          );
        const result = reviewSchema.safeParse(
          await client.writeReview(
            target.kind,
            target.tmdbId,
            review.body,
            review.spoiler,
            input.remoteId,
          ),
        );
        if (
          !result.success ||
          result.data.spoiler !== review.spoiler ||
          result.data.comment.trim() !== review.body.trim() ||
          (remote && String(result.data.id) !== remote.id)
        )
          throw new Error('Trakt did not confirm the expected review');
      });
    } finally {
      await lease.release();
    }
  }
}
