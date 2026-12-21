import {
  verificationLink,
  type ProfileVerification,
  type VerificationCategory,
} from '@taleshelf/contracts';
import type { Prisma } from '@taleshelf/database';
import type { PrismaClient } from '../platform.js';

type Db = PrismaClient | Prisma.TransactionClient;

/** Stored links were validated on write. */
export const linksOf = (value: unknown) =>
  (Array.isArray(value) ? value : [])
    .map((item) => (item && typeof item === 'object' ? (item as { url?: unknown }).url : null))
    .filter((url): url is string => typeof url === 'string')
    .map(verificationLink);

/** The badge shown on a profile, or null without an active verification. */
export async function profileVerification(
  db: Db,
  userId: string,
): Promise<ProfileVerification | null> {
  const row = await db.verificationRequest.findFirst({
    where: { userId, status: 'APPROVED' },
    select: { publicName: true, category: true, decidedAt: true, links: true, showLinks: true },
  });
  if (!row) return null;
  return {
    name: row.publicName,
    category: row.category as VerificationCategory,
    verifiedAt: (row.decidedAt ?? new Date()).toISOString(),
    links: row.showLinks ? linksOf(row.links) : [],
  };
}
/** Which of the given accounts are verified (for badges in lists). */
export async function verifiedUserIds(db: Db, userIds: string[]) {
  if (!userIds.length) return new Set<string>();
  const rows = await db.verificationRequest.findMany({
    where: { userId: { in: [...new Set(userIds)] }, status: 'APPROVED' },
    select: { userId: true },
  });
  return new Set(rows.map((row) => row.userId));
}
