import type { Prisma, TrackingStatus } from '@taleshelf/database';

type SyncedFields = { rating: number | null; favorite: boolean; status: TrackingStatus | null };
type PreviousEntry = SyncedFields & { id: string; updatedAt: Date };

/** Call inside the provider transaction. A mismatch leaves the member's newer edit untouched. */
export async function writeSyncedMediaEntry(
  tx: Prisma.TransactionClient,
  key: { userId: string; mediaId: string },
  previous: PreviousEntry | null,
  next: SyncedFields,
  create: boolean,
) {
  if (previous) {
    const { id, updatedAt, rating, favorite, status } = previous;
    const changed = await tx.userMediaEntry.updateMany({
      where: { id, updatedAt, rating, favorite, status },
      data: next,
    });
    return changed.count === 1;
  }
  if (create) {
    await tx.userMediaEntry.create({ data: { ...key, ...next, visibility: 'PRIVATE' } });
  }
  return true;
}
