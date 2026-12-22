import {
  BadRequestException,
  Body,
  Controller,
  Inject,
  Injectable,
  Module,
  Put,
  Req,
} from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  featuredMilestonesInput,
  MILESTONE_FEATURED_MAX,
  milestoneCategories,
  milestoneThresholds,
  plannedMilestones,
  type MilestoneBadge,
  type MilestoneCategory,
  type MilestoneSummary,
  type MilestoneTrack,
  type Visibility,
} from '@taleshelf/contracts';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import {
  communityReadScope,
  isStaff,
  liveCommunityContent,
  type CommunityViewer,
} from '../community/channel-access.js';
import { DB, type PrismaClient } from '../platform.js';
import { localDay, userTimezone } from '../tracking/progress.js';
import { privacyOf, restrictVisibility } from '../users/access.js';
import {
  countCrossings,
  firstTimes,
  streakCrossings,
  sumCrossings,
  type Crossings,
} from './compute.js';

type Entry = {
  mediaId: string;
  status: string | null;
  rating: number | null;
  visibility: Visibility;
  updatedAt: Date;
  completedAt: Date | null;
  media: { type: 'MOVIE' | 'TV' };
};
type Event = {
  mediaId: string;
  episodeId: string | null;
  watchedAt: Date;
  place: string | null;
  runtimeMinutes: number;
  backfill: boolean;
  datePrecision: string;
  media: { type: 'MOVIE' | 'TV' };
};
type Book = {
  status: string | null;
  pagesRead: number;
  totalPages: number | null;
  rereadCount: number;
  visibility: Visibility;
  completedAt: Date | null;
  updatedAt: Date;
};
type Measured = { value: number; crossings: Crossings };
type Source = {
  entries: Entry[];
  events: Event[];
  books: Book[];
  lists: { createdAt: Date }[];
  followers: { createdAt: Date }[];
  reviews: { publishedAt: Date | null }[];
  /** Public forum activity: own threads, own comments, upvotes received from others. */
  community: { posts: Date[]; comments: Date[]; upvotes: Date[] };
  timezone: string;
};
const byTime = (a: Date, b: Date) => a.getTime() - b.getTime();

/** Measures every built category from one consistent data set (full or audience-filtered). */
function measure(source: Source): Partial<Record<MilestoneCategory, Measured>> {
  const t = milestoneThresholds;
  const movies = firstTimes(
    source.events.filter((event) => event.media.type === 'MOVIE'),
    (event) => event.mediaId,
    (event) => event.watchedAt,
  );
  // Every film viewing in the cinema is a visit (a second time in the cinema counts again).
  // Only the number leaves the API: which film, when and where stay private.
  const cinema = source.events
    .filter((event) => event.media.type === 'MOVIE' && event.place === 'CINEMA')
    .map((event) => event.watchedAt);
  const episodes = firstTimes(
    source.events.filter((event) => event.media.type === 'TV'),
    (event) => event.episodeId,
    (event) => event.watchedAt,
  );
  const shows = source.entries
    .filter(
      (entry) =>
        entry.media.type === 'TV' &&
        (entry.status === 'COMPLETED' || entry.status === 'REWATCHING'),
    )
    .map((entry) => entry.completedAt ?? entry.updatedAt)
    .sort(byTime);
  // No rating timestamp exists; the first measured date is frozen in UserMilestone afterwards.
  const ratings = source.entries
    .filter((entry) => entry.rating !== null)
    .map((entry) => entry.updatedAt)
    .sort(byTime);
  const minutes = source.events.reduce((sum, event) => sum + Math.max(0, event.runtimeMinutes), 0);
  // Catch-up logging has no real date and does not extend streaks.
  const streak = streakCrossings(
    source.events
      .filter((event) => !event.backfill && event.datePrecision === 'DAY')
      .map((event) => ({ day: localDay(source.timezone, event.watchedAt), at: event.watchedAt })),
    t.streak,
  );
  // Books: finished like series (completed or rereading), dated by the finish day if known.
  const finished = source.books
    .filter((book) => book.status === 'COMPLETED' || book.status === 'REREADING')
    .map((book) => book.completedAt ?? book.updatedAt)
    .sort(byTime);
  // Pages like the reading statistics: finished books with their page count, each reread again.
  const pages = source.books
    .filter((book) => book.status)
    .map((book) => {
      const total = book.totalPages ?? 0;
      const read = book.status === 'COMPLETED' ? total || book.pagesRead : book.pagesRead;
      return { at: book.completedAt ?? book.updatedAt, amount: read + book.rereadCount * total };
    })
    .sort((a, b) => byTime(a.at, b.at));
  const pageCount = pages.reduce((sum, book) => sum + Math.max(0, book.amount), 0);
  const lists = source.lists.map((list) => list.createdAt).sort(byTime);
  const followers = source.followers.map((follow) => follow.createdAt).sort(byTime);
  return {
    movies: { value: movies.length, crossings: countCrossings(movies, t.movies) },
    cinema: { value: cinema.length, crossings: countCrossings(cinema, t.cinema) },
    shows: { value: shows.length, crossings: countCrossings(shows, t.shows) },
    episodes: { value: episodes.length, crossings: countCrossings(episodes, t.episodes) },
    days: {
      value: Math.floor(minutes / 1440),
      crossings: sumCrossings(
        source.events.map((event) => ({ at: event.watchedAt, amount: event.runtimeMinutes })),
        t.days.map((days) => days * 1440),
      ),
    },
    streak: { value: streak.longest, crossings: streak.crossings },
    books: { value: finished.length, crossings: countCrossings(finished, t.books) },
    pages: { value: pageCount, crossings: sumCrossings(pages, t.pages) },
    ratings: { value: ratings.length, crossings: countCrossings(ratings, t.ratings) },
    lists: { value: lists.length, crossings: countCrossings(lists, t.lists) },
    followers: { value: followers.length, crossings: countCrossings(followers, t.followers) },
    reviews: {
      value: source.reviews.length,
      crossings: countCrossings(
        source.reviews
          .flatMap((review) => (review.publishedAt ? [review.publishedAt] : []))
          .sort(byTime),
        t.reviews,
      ),
    },
    posts: {
      value: source.community.posts.length,
      crossings: countCrossings(source.community.posts, t.posts),
    },
    comments: {
      value: source.community.comments.length,
      crossings: countCrossings(source.community.comments, t.comments),
    },
    karma: {
      value: source.community.upvotes.length,
      crossings: countCrossings(source.community.upvotes, t.karma),
    },
  };
}

@Injectable()
export class MilestonesService {
  constructor(@Inject(DB) private readonly db: PrismaClient) {}

  /** Omit withdrawn content and scope outside views to threads the viewer can open. */
  private async community(ownerId: string, viewer?: CommunityViewer): Promise<Source['community']> {
    const live = liveCommunityContent;
    const scopedPost = {
      ...live,
      ...(viewer === undefined
        ? {}
        : { community: communityReadScope(viewer?.userId ?? null, isStaff(viewer)) }),
    };
    const [posts, comments, postVotes, commentVotes] = await Promise.all([
      this.db.communityPost.findMany({
        where: { authorId: ownerId, ...scopedPost },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      }),
      this.db.communityComment.findMany({
        where: { authorId: ownerId, ...live, post: scopedPost },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      }),
      this.db.communityPostVote.findMany({
        where: { value: 1, userId: { not: ownerId }, post: { authorId: ownerId, ...scopedPost } },
        select: { createdAt: true },
      }),
      this.db.communityCommentVote.findMany({
        where: {
          value: 1,
          userId: { not: ownerId },
          comment: { authorId: ownerId, ...live, post: scopedPost },
        },
        select: { createdAt: true },
      }),
    ]);
    return {
      posts: posts.map((row) => row.createdAt),
      comments: comments.map((row) => row.createdAt),
      upvotes: [...postVotes, ...commentVotes].map((row) => row.createdAt).sort(byTime),
    };
  }

  /**
   * Badges a viewer may see. Values follow the same audience rules as the statistics: titles the
   * viewer may not see neither count nor leak through a tier. Unlock dates come from the owner's
   * full history and are stored once, so they stay stable when entries are edited later.
   */
  async summary(
    ownerId: string,
    {
      publicOnly,
      audience,
      viewer = null,
      lists: showLists,
      social: showFollowers,
    }: {
      publicOnly: boolean;
      audience: Visibility[];
      viewer?: CommunityViewer;
      lists: boolean;
      social: boolean;
    },
  ): Promise<MilestoneSummary> {
    const [timezone, owner, entries, events, lists, followers, stored, reviews, books] =
      await Promise.all([
        userTimezone(this.db, ownerId),
        this.db.user.findUnique({
          where: { id: ownerId },
          select: { featuredMilestones: true, visibility: true, privacy: true },
        }),
        this.db.userMediaEntry.findMany({
          where: { userId: ownerId },
          select: {
            mediaId: true,
            status: true,
            rating: true,
            visibility: true,
            updatedAt: true,
            completedAt: true,
            media: { select: { type: true } },
          },
        }),
        this.db.watchEvent.findMany({
          where: { userId: ownerId },
          orderBy: { watchedAt: 'asc' },
          select: {
            mediaId: true,
            episodeId: true,
            watchedAt: true,
            runtimeMinutes: true,
            backfill: true,
            datePrecision: true,
            place: true,
            media: { select: { type: true } },
          },
        }),
        this.db.customList.findMany({
          where: { userId: ownerId },
          select: { createdAt: true, visibility: true },
        }),
        this.db.follow.findMany({ where: { followingId: ownerId }, select: { createdAt: true } }),
        this.db.userMilestone.findMany({ where: { userId: ownerId } }),
        this.db.review.findMany({
          where: { authorId: ownerId, published: true, hiddenAt: null },
          select: { mediaId: true, visibility: true, publishedAt: true },
        }),
        this.db.bookEntry.findMany({
          where: { userId: ownerId, status: { not: null } },
          select: {
            status: true,
            pagesRead: true,
            totalPages: true,
            rereadCount: true,
            visibility: true,
            completedAt: true,
            updatedAt: true,
          },
        }),
      ]);
    const community = await this.community(ownerId);
    const full = measure({
      entries,
      events,
      books,
      lists,
      followers,
      timezone,
      reviews,
      community,
    });
    let visible = full;
    if (publicOnly) {
      const shown = entries.filter((entry) => audience.includes(entry.visibility));
      const ids = new Set(shown.map((entry) => entry.mediaId));
      visible = measure({
        entries: shown,
        events: events.filter((event) => ids.has(event.mediaId)),
        // Like the reading statistics: a shelf entry counts when this viewer may see it.
        books: books.filter((book) => audience.includes(book.visibility)),
        lists: lists.filter((list) => audience.includes(list.visibility)),
        followers,
        timezone,
        community: await this.community(ownerId, viewer),
        reviews: reviews.filter(
          (review) =>
            audience.includes(
              restrictVisibility(
                review.visibility,
                owner?.visibility ?? 'PRIVATE',
                privacyOf(owner?.privacy).library,
              ),
            ) &&
            (!entries.some((entry) => entry.mediaId === review.mediaId) || ids.has(review.mediaId)),
        ),
      });
    }
    // Freeze first unlock dates from the full history (idempotent under concurrent requests).
    const known = new Map(
      stored.map((row) => [row.category + ':' + row.tier, row.unlockedAt] as const),
    );
    const fresh: { userId: string; category: string; tier: number; unlockedAt: Date }[] = [];
    for (const [category, measured] of Object.entries(full) as [MilestoneCategory, Measured][])
      measured.crossings.forEach((at, index) => {
        const key = category + ':' + (index + 1);
        if (at && !known.has(key)) {
          fresh.push({ userId: ownerId, category, tier: index + 1, unlockedAt: at });
          known.set(key, at);
        }
      });
    if (fresh.length) await this.db.userMilestone.createMany({ data: fresh, skipDuplicates: true });

    const tracks: MilestoneTrack[] = [];
    for (const category of milestoneCategories) {
      if (category === 'lists' && !showLists) continue;
      if (category === 'followers' && !showFollowers) continue;
      const thresholds = milestoneThresholds[category];
      const planned = plannedMilestones.includes(category);
      const measured = visible[category];
      const value = planned || !measured ? 0 : measured.value;
      const unlocked: MilestoneBadge[] = [];
      thresholds.forEach((threshold, index) => {
        if (planned || value < threshold) return;
        const recorded = publicOnly ? null : known.get(category + ':' + (index + 1));
        const at = recorded ?? measured?.crossings[index];
        if (!at) return;
        unlocked.push({ category, tier: index + 1, threshold, unlockedAt: at.toISOString() });
      });
      tracks.push({
        category,
        planned,
        value,
        unlocked,
        next: planned ? null : (thresholds.find((threshold) => threshold > value) ?? null),
      });
    }
    const all = tracks.flatMap((track) => track.unlocked);
    const order = (badge: MilestoneBadge) => milestoneCategories.indexOf(badge.category);
    const current =
      [...all].sort(
        (a, b) =>
          b.unlockedAt.localeCompare(a.unlockedAt) || b.tier - a.tier || order(a) - order(b),
      )[0] ?? null;
    // Each pinned category shows its best tier this viewer may see; empty ones are skipped.
    const pins = owner?.featuredMilestones ?? [];
    const featured = pins.flatMap((category) => {
      const best = tracks.find((track) => track.category === category)?.unlocked.at(-1);
      return best ? [best] : [];
    });
    return {
      current,
      featured: featured.length ? featured : current ? [current] : [],
      pinned: pins.length > 0,
      tracks,
      earned: all.length,
      total: tracks
        .filter((track) => !track.planned)
        .reduce((sum, track) => sum + milestoneThresholds[track.category].length, 0),
    };
  }
}

/** Full own view: every badge counts, nothing is audience-filtered. */
const ownView = { publicOnly: false, audience: [], lists: true, social: true };

@ApiTags('Profiles')
@ApiCookieAuth()
@Controller('me/milestones')
class MilestonesController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(MilestonesService) private readonly milestones: MilestonesService,
  ) {}

  /**
   * Pins up to three categories in the given order; each shows its best earned tier. An empty
   * list returns to the automatic latest badge.
   */
  @Put('featured')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['categories'],
      properties: {
        categories: {
          type: 'array',
          maxItems: MILESTONE_FEATURED_MAX,
          items: { type: 'string', enum: [...milestoneCategories] },
        },
      },
    },
  })
  async feature(@Req() req: Request, @Body() body: unknown): Promise<MilestoneSummary> {
    const session = await this.auth.require(req);
    const parsed = featuredMilestonesInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Auswahl an Meilensteinen.');
    const userId = session.userId;
    const { categories } = parsed.data;
    const summary = await this.milestones.summary(userId, ownView);
    const earned = new Set(
      summary.tracks.filter((track) => track.unlocked.length).map((track) => track.category),
    );
    if (categories.some((category) => !earned.has(category)))
      throw new BadRequestException(
        'Nur Kategorien mit freigeschaltetem Meilenstein lassen sich anheften.',
      );
    await this.db.user.update({
      where: { id: userId },
      data: {
        featuredMilestones: categories,
        audit: { create: { action: 'milestones.featured' } },
      },
    });
    return this.milestones.summary(userId, ownView);
  }
}

@Module({
  imports: [AuthModule],
  controllers: [MilestonesController],
  providers: [MilestonesService],
  exports: [MilestonesService],
})
export class MilestonesModule {}
