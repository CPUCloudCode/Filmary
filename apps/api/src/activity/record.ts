import type { TrackingStatus } from '@taleshelf/contracts';
import type { PrismaClient } from '../platform.js';

/** Progress itself is shown from viewings; "watching" as a status alone adds nothing to the feed. */
const announced = new Set<TrackingStatus>([
  'PLANNING',
  'COMPLETED',
  'ON_HOLD',
  'DROPPED',
  'REWATCHING',
]);
const MERGE_MS = 15 * 60 * 1000;
/**
 * Records a list status change for the activity feed. Quick successive changes of the same title
 * (e.g. planning → completed while editing) collapse into the latest one.
 */
export async function recordStatus(
  db: PrismaClient,
  userId: string,
  mediaId: string,
  status: TrackingStatus | null,
  previous: TrackingStatus | null,
) {
  if (!status || status === previous) return;
  const recent = await db.listActivity.findFirst({
    where: { userId, mediaId, createdAt: { gte: new Date(Date.now() - MERGE_MS) } },
    orderBy: { createdAt: 'desc' },
  });
  if (!announced.has(status)) {
    if (recent) await db.listActivity.delete({ where: { id: recent.id } });
    return;
  }
  if (recent)
    await db.listActivity.update({
      where: { id: recent.id },
      data: { status, createdAt: new Date() },
    });
  else await db.listActivity.create({ data: { userId, mediaId, status } });
}

/**
 * A viewing that moves a title to "completed" is its own feed item. A status change of the same
 * title just before it (e.g. the editor briefly saving "planning" to log the viewing) is
 * superseded and leaves the feed, so it does not keep saying "plans" for a watched film.
 */
export async function supersedeStatus(db: PrismaClient, userId: string, mediaId: string) {
  await db.listActivity.deleteMany({
    where: { userId, mediaId, createdAt: { gte: new Date(Date.now() - MERGE_MS) } },
  });
}
