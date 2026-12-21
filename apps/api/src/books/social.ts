import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  communityCriteria,
  type BookCommunityStats,
  type BookFriendEntry,
  type BookRelated,
  type BookRelatedItem,
  type readingStatus,
} from '@taleshelf/contracts';
import type { z } from 'zod';
import { DB, type PrismaClient } from '../platform.js';
import { privacyOf, refSelect, restrictVisibility, toRef, visibleTo } from '../users/access.js';
import {
  MIN_STATISTICS_MEMBERS,
  publicStatisticsUser,
  ratingDistribution,
} from '../users/public-statistics.js';
import { bookId } from './catalog.js';
import { workCard } from './serialization.js';
import { extrasOwnerSelect, sharedExtras } from '../library/shared-extras.js';
import { publicBookEntries, publishedBookReviews } from './visibility.js';

type Status = z.infer<typeof readingStatus>;

/**
 * The social side of a book page: TaleShelf's own figures, friends who read it and more books
 * from the same series or author. Everything is read from the database, never from a source.
 */
@Injectable()
export class BookSocialService {
  constructor(@Inject(DB) private readonly db: PrismaClient) {}
  private async exists(id: string) {
    const work = await this.db.bookWork.findUnique({ where: { id: bookId(id) } });
    if (!work) throw new NotFoundException('Buch nicht gefunden.');
    return work;
  }
  /** Anonymous aggregates; individual entries are never revealed. */
  async community(id: string): Promise<BookCommunityStats> {
    await this.exists(id);
    const where = { workId: id, ...publicBookEntries };
    const [statuses, favorites, ratings, reviews] = await this.db.$transaction(
      [
        // Readers are people with the book on their shelf; pure favourites only count as such.
        this.db.bookEntry.groupBy({
          by: ['status'],
          where: { ...where, status: { not: null } },
          _count: { _all: true },
          orderBy: { status: 'asc' },
        }),
        this.db.bookEntry.count({ where: { ...where, favorite: true } }),
        this.db.bookEntry.groupBy({
          by: ['rating'],
          where: { ...where, rating: { not: null } },
          _count: { _all: true },
        }),
        this.db.bookReview.count({
          where: { AND: [publishedBookReviews(id), { author: publicStatisticsUser }] },
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    const readers = statuses.reduce((sum, row) => sum + row._count._all, 0);
    const available = readers >= MIN_STATISTICS_MEMBERS;
    const { scored, mean, scores } = ratingDistribution(ratings);
    // The global prior uses the same public audience as an individual book.
    const prior =
      mean === null
        ? null
        : ((
            await this.db.bookEntry.aggregate({
              where: { ...publicBookEntries, rating: { not: null } },
              _avg: { rating: true },
            })
          )._avg.rating ?? 70);
    return {
      threshold: MIN_STATISTICS_MEMBERS,
      available,
      readers: available ? readers : 0,
      favorites: available ? favorites : 0,
      reviews: reviews >= MIN_STATISTICS_MEMBERS ? reviews : 0,
      scored,
      meanScore: mean === null ? null : Math.round(mean),
      weightedScore:
        mean === null || prior === null
          ? null
          : Math.round((scored * mean + 10 * prior) / (scored + 10)),
      statuses: available
        ? statuses.map((row) => ({
            status: row.status as Status,
            count: row._count._all,
          }))
        : [],
      scores,
      criteria: available ? await this.criteria(id) : [],
    };
  }
  /** Built-in criteria of public entries whose readers opted in to share them anonymously. */
  private async criteria(id: string) {
    const rows = await this.db.bookEntry.findMany({
      where: {
        workId: id,
        visibility: 'PUBLIC',
        user: { ...publicStatisticsUser, criteriaShare: true },
        NOT: { criteria: { equals: {} } },
      },
      select: { criteria: true },
      take: 5000,
    });
    return communityCriteria(
      'BOOK',
      rows.map((row) => row.criteria),
      MIN_STATISTICS_MEMBERS,
    );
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
      include: { user: { select: { ...refSelect, ...extrasOwnerSelect } } },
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
        // Everybody here is a confirmed friend: friends-only criteria and notes count too.
        const shared = sharedExtras('BOOK', row.user, row, ['PUBLIC', 'FOLLOWERS']);
        return {
          user: toRef(row.user),
          status: row.status as Status | null,
          rating: row.rating,
          progressPercent: row.totalPages
            ? Math.min(100, Math.round((row.pagesRead / row.totalPages) * 100))
            : null,
          favorite: row.favorite,
          // A review stays private if it is more restricted than the entry the friend shares.
          reviewId: review && review.visibility !== 'PRIVATE' ? review.id : null,
          ...(shared ? { shared } : {}),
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
