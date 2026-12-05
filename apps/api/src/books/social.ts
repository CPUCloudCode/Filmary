import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Redis } from 'ioredis';
import type {
  BookCommunityStats,
  BookFriendEntry,
  BookRelated,
  BookRelatedItem,
  readingStatus,
} from '@filmary/contracts';
import type { z } from 'zod';
import { CACHE, DB, type PrismaClient } from '../platform.js';
import { privacyOf, refSelect, restrictVisibility, toRef, visibleTo } from '../users/access.js';
import { bookId } from './catalog.js';
import { workCard } from './serialization.js';

/** Same rule as films: aggregates appear only once at least five people contributed. */
export const BOOK_COMMUNITY_THRESHOLD = 5;
type Status = z.infer<typeof readingStatus>;

/**
 * The social side of a book page: Filmary's own figures, friends who read it and more books
 * from the same series or author. Everything is read from the database, never from a source.
 */
@Injectable()
export class BookSocialService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
  ) {}
  private async exists(id: string) {
    const work = await this.db.bookWork.findUnique({ where: { id: bookId(id) } });
    if (!work) throw new NotFoundException('Buch nicht gefunden.');
    return work;
  }
  /** Anonymous aggregates; individual entries are never revealed. */
  async community(id: string): Promise<BookCommunityStats> {
    await this.exists(id);
    const [statuses, favorites, ratings, readers, reviews] = await this.db.$transaction([
      this.db.bookEntry.groupBy({
        by: ['status'],
        where: { workId: id },
        _count: { _all: true },
        orderBy: { status: 'asc' },
      }),
      this.db.bookEntry.count({ where: { workId: id, favorite: true } }),
      this.db.bookEntry.findMany({
        where: { workId: id, rating: { not: null } },
        select: { rating: true },
      }),
      this.db.bookEntry.count({ where: { workId: id } }),
      this.db.bookReview.count({ where: { workId: id, published: true, hiddenAt: null } }),
    ]);
    const available = readers >= BOOK_COMMUNITY_THRESHOLD;
    const scored = ratings.length;
    const showScores = scored >= BOOK_COMMUNITY_THRESHOLD;
    const mean = showScores ? ratings.reduce((sum, row) => sum + row.rating!, 0) / scored : null;
    // Bayesian average towards the mean of all book ratings (prior weight: 10 ratings).
    let prior: number | null = null;
    if (showScores) {
      const cached = await this.redis.get('books:rating-mean:v1').catch(() => null);
      prior = cached ? Number(cached) : null;
      if (prior === null || !Number.isFinite(prior)) {
        prior = Number(
          (
            await this.db.bookEntry.aggregate({
              where: { rating: { not: null } },
              _avg: { rating: true },
            })
          )._avg.rating ?? 70,
        );
        await this.redis.set('books:rating-mean:v1', String(prior), 'EX', 3600).catch(() => {});
      }
    }
    const buckets = new Map<number, number>();
    for (const { rating } of ratings) {
      const bucket = Math.min(100, Math.max(10, Math.ceil(rating! / 10) * 10));
      buckets.set(bucket, (buckets.get(bucket) ?? 0) + 1);
    }
    return {
      threshold: BOOK_COMMUNITY_THRESHOLD,
      available,
      readers: available ? readers : 0,
      favorites: available ? favorites : 0,
      reviews,
      scored: showScores ? scored : 0,
      meanScore: mean === null ? null : Math.round(mean),
      weightedScore:
        mean === null || prior === null
          ? null
          : Math.round((scored * mean + 10 * prior) / (scored + 10)),
      statuses: available
        ? statuses.map((row) => ({
            status: row.status as Status,
            count: (row._count as { _all: number })._all,
          }))
        : [],
      scores: showScores
        ? Array.from({ length: 10 }, (_, index) => (index + 1) * 10).map((bucket) => ({
            bucket,
            count: buckets.get(bucket) ?? 0,
          }))
        : [],
    };
  }
  /**
   * Confirmed friends with this book on their shelf. The most restrictive of profile, library
   * section and entry visibility applies; blocks are respected by visibleTo.
   */
  async friends(viewerId: string, id: string): Promise<{ items: BookFriendEntry[] }> {
    await this.exists(id);
    const friendships = await this.db.friendship.findMany({
      where: {
        acceptedAt: { not: null },
        OR: [{ requesterId: viewerId }, { recipientId: viewerId }],
      },
      select: { requesterId: true, recipientId: true },
    });
    const ids = friendships.map((row) =>
      row.requesterId === viewerId ? row.recipientId : row.requesterId,
    );
    if (!ids.length) return { items: [] };
    const rows = await this.db.bookEntry.findMany({
      where: { workId: id, userId: { in: ids } },
      include: { user: { select: refSelect } },
      orderBy: { updatedAt: 'desc' },
      take: 200,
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
    const reviews = await this.db.bookReview.findMany({
      where: {
        workId: id,
        authorId: { in: shown.map((row) => row.userId) },
        published: true,
        hiddenAt: null,
      },
      select: { id: true, authorId: true, visibility: true },
    });
    return {
      items: shown.slice(0, 50).map((row) => {
        const review = reviews.find((item) => item.authorId === row.userId);
        return {
          user: toRef(row.user),
          status: row.status as Status,
          rating: row.rating,
          progressPercent: row.totalPages
            ? Math.min(100, Math.round((row.pagesRead / row.totalPages) * 100))
            : null,
          favorite: row.favorite,
          // A review stays private if it is more restricted than the entry the friend shares.
          reviewId: review && review.visibility !== 'PRIVATE' ? review.id : null,
        };
      }),
    };
  }
  /** More from the same series (in reading order) and by the same first author. */
  async related(id: string): Promise<BookRelated> {
    const work = await this.exists(id);
    const item = (row: Parameters<typeof workCard>[0]): BookRelatedItem => {
      const card = workCard(row);
      return {
        id: card.id,
        title: card.title,
        authors: card.authors,
        firstPublishedYear: card.firstPublishedYear,
        coverUrl: card.coverUrl,
        seriesPosition: card.series?.position ?? null,
      };
    };
    const series = work.seriesName
      ? await this.db.bookWork.findMany({
          where: { seriesName: { equals: work.seriesName, mode: 'insensitive' } },
          take: 60,
        })
      : [];
    const position = (value: string | null) => {
      const number = Number.parseFloat(value ?? '');
      return Number.isFinite(number) ? number : Number.MAX_SAFE_INTEGER;
    };
    const author = work.authors[0]
      ? await this.db.bookWork.findMany({
          where: { id: { not: id }, authors: { has: work.authors[0] } },
          orderBy: [{ firstPublishedYear: 'desc' }, { title: 'asc' }],
          take: 24,
        })
      : [];
    const inSeries = new Set(series.map((row) => row.id));
    return {
      series:
        series.length > 1
          ? series
              .sort(
                (a, b) =>
                  position(a.seriesPosition) - position(b.seriesPosition) ||
                  (a.firstPublishedYear ?? 0) - (b.firstPublishedYear ?? 0),
              )
              .map(item)
          : [],
      author: author
        .filter((row) => !inSeries.has(row.id))
        .slice(0, 12)
        .map(item),
    };
  }
}
