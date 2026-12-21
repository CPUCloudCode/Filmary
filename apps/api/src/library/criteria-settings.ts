import { BadRequestException } from '@nestjs/common';
import {
  criteriaFit,
  criteriaSettingsOf,
  isCustomCriterion,
  type CriteriaKind,
  type TitleCriteria,
} from '@taleshelf/contracts';
import type { PrismaClient } from '../platform.js';

/**
 * Rejects criteria that do not belong to the set: built-in ones of another type, or own ones the
 * account does not have (any more). Settings are only read when own criteria are present.
 */
export async function assertCriteriaFit(
  db: PrismaClient,
  userId: string,
  kind: CriteriaKind,
  criteria: TitleCriteria,
  message = 'Diese Kriterien passen nicht zu diesem Titel.',
) {
  const custom = Object.keys(criteria).some(isCustomCriterion)
    ? criteriaSettingsOf(
        (
          await db.user.findUniqueOrThrow({
            where: { id: userId },
            select: { criteriaSettings: true },
          })
        ).criteriaSettings,
      )[kind].custom.map((item) => item.key)
    : [];
  if (!criteriaFit(kind, criteria, custom)) throw new BadRequestException(message);
}
