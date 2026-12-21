import type { Visibility } from '@taleshelf/contracts';
import type { Prisma } from '@taleshelf/database';
import { privacyOf, restrictVisibility } from '../users/access.js';
import { publicStatisticsUser } from '../users/public-statistics.js';

function libraryAudience(audience: Visibility[]): Prisma.UserWhereInput {
  return {
    visibility: { in: audience },
    OR: audience.map((value) => ({ privacy: { path: ['library'], equals: value } })),
  };
}

export const publicBookEntries = {
  visibility: 'PUBLIC',
  user: publicStatisticsUser,
} satisfies Prisma.BookEntryWhereInput;

/** Reuse the library restriction for review bodies, review counts and page boundaries. */
export function publishedBookReviews(workId: string, viewerId: string | null = null) {
  const audience = (levels: Visibility[]): Prisma.BookReviewWhereInput => ({
    visibility: { in: levels },
    author: {
      ...libraryAudience(levels),
      bookEntries: { some: { workId, visibility: { in: levels } } },
    },
  });
  const publiclyVisible = audience(['PUBLIC']);
  const where: Prisma.BookReviewWhereInput = { workId, published: true, hiddenAt: null };
  if (!viewerId) return { ...where, ...publiclyVisible };
  return {
    ...where,
    OR: [
      { authorId: viewerId },
      {
        author: {
          blocking: { none: { blockedId: viewerId } },
          blockedBy: { none: { blockerId: viewerId } },
        },
        OR: [
          publiclyVisible,
          {
            AND: [
              audience(['PUBLIC', 'FOLLOWERS']),
              {
                author: {
                  OR: [
                    {
                      friendRequestsSent: {
                        some: { recipientId: viewerId, acceptedAt: { not: null } },
                      },
                    },
                    {
                      friendRequestsReceived: {
                        some: { requesterId: viewerId, acceptedAt: { not: null } },
                      },
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
    ],
  } satisfies Prisma.BookReviewWhereInput;
}

export function bookReviewVisibility(
  author: { visibility: Visibility; privacy: unknown },
  review: Visibility,
  entry?: Visibility,
) {
  return restrictVisibility(
    author.visibility,
    privacyOf(author.privacy).library,
    review,
    entry ?? 'PRIVATE',
  );
}
