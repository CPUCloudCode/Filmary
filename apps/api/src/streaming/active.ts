import type { PrismaClient } from '../platform.js';
import { localDay, userTimezone } from '../tracking/progress.js';

/**
 * Provider ids of the subscriptions usable today in the user's time zone (end day inclusive).
 * Plain function so catalog and streaming share it without a module cycle.
 */
export async function activeSubscriptionIds(db: PrismaClient, userId: string): Promise<number[]> {
  const today = localDay(await userTimezone(db, userId));
  const rows = await db.streamingSubscription.findMany({
    where: {
      userId,
      OR: [{ endsOn: null }, { endsOn: { gte: new Date(today + 'T00:00:00Z') } }],
    },
    select: { providerId: true },
    orderBy: { providerId: 'asc' },
  });
  return rows.map((row) => row.providerId);
}
