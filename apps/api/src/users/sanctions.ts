import { ForbiddenException } from '@nestjs/common';
import type { OwnRestriction, SanctionKind } from '@taleshelf/contracts';
import type { PrismaClient } from '../platform.js';

type Db = Pick<PrismaClient, 'userSanction'>;

/** Where-clause for sanctions that currently apply. */
export const activeSanction = (kind: SanctionKind, now = new Date()) => ({
  kind,
  liftedAt: null,
  OR: [{ endsAt: null }, { endsAt: { gt: now } }],
});

/** The longest-running active sanction of a kind, if any. */
export async function activeRestriction(
  db: Db,
  userId: string,
  kind: SanctionKind,
): Promise<OwnRestriction | null> {
  const rows = await db.userSanction.findMany({
    where: { userId, ...activeSanction(kind) },
    select: { kind: true, reason: true, endsAt: true },
  });
  if (!rows.length) return null;
  // Open-ended wins, otherwise the latest end.
  const row =
    rows.find((r) => !r.endsAt) ??
    rows.sort((a, b) => b.endsAt!.getTime() - a.endsAt!.getTime())[0]!;
  return {
    kind: row.kind as SanctionKind,
    reason: row.reason,
    endsAt: row.endsAt?.toISOString() ?? null,
  };
}

export function restrictionUntil(endsAt: string | null) {
  return endsAt
    ? 'bis ' +
        new Intl.DateTimeFormat('de-DE', {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: 'Europe/Berlin',
        }).format(new Date(endsAt)) +
        ' Uhr'
    : 'bis auf Weiteres';
}

/** Timeouts block everything that publishes or changes public content. */
export async function assertCanPublish(db: Db, userId: string) {
  const mute = await activeRestriction(db, userId, 'MUTE');
  if (mute)
    throw new ForbiddenException(
      'Dein Konto ist ' +
        restrictionUntil(mute.endsAt) +
        ' eingeschränkt: Du kannst gerade nichts veröffentlichen oder ändern. Grund: ' +
        mute.reason,
    );
}
