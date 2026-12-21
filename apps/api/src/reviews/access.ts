import type { Visibility } from '@taleshelf/contracts';
import type { PrismaClient } from '../platform.js';
import { privacyOf, restrictVisibility, visibleTo } from '../users/access.js';

/** Reviews inherit profile, library, and title privacy, including changes made after publishing. */
export async function visibleReviews<
  T extends {
    id: string;
    authorId: string;
    mediaId: string;
    visibility: Visibility;
    published: boolean;
    hiddenAt: Date | null;
    author: { id: string; visibility: Visibility; privacy: unknown };
  },
>(db: PrismaClient, viewerId: string | null, rows: T[]): Promise<T[]> {
  if (!rows.length) return [];
  const entries = await db.userMediaEntry.findMany({
    where: { OR: rows.map((row) => ({ userId: row.authorId, mediaId: row.mediaId })) },
    select: { userId: true, mediaId: true, visibility: true },
  });
  const byEntry = new Map(
    entries.map((entry) => [entry.userId + ':' + entry.mediaId, entry.visibility]),
  );
  const candidates = rows.filter(
    (row) => row.authorId === viewerId || (row.published && !row.hiddenAt),
  );
  const allowed = new Set(
    (
      await visibleTo(
        db,
        viewerId,
        candidates.map((row) => ({
          id: row.authorId,
          reviewId: row.id,
          visibility: restrictVisibility(
            row.visibility,
            row.author.visibility,
            privacyOf(row.author.privacy).library,
            byEntry.get(row.authorId + ':' + row.mediaId) ?? 'PUBLIC',
          ),
        })),
      )
    ).map((row) => row.reviewId),
  );
  return candidates.filter((row) => allowed.has(row.id));
}
