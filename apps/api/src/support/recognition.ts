import type { Request } from 'express';
import type { Idea, ProfileRecognition } from '@taleshelf/contracts';
import { canView } from '../users/access.js';
import { NotFoundException } from '@nestjs/common';
import type { SupportService } from './support.service.js';
export async function profileRecognition(
  support: SupportService,
  req: Request,
  username: string,
): Promise<ProfileRecognition> {
  const session = await support.auth.session(req);
  const user = await support.db.user.findUnique({
    where: { username },
    include: { staffOwnership: true },
  });
  if (!user || !(await canView(support.db, session?.userId ?? null, user)))
    throw new NotFoundException();
  const where = {
    authorId: user.id,
    anonymous: false,
    hiddenAt: null,
    acceptedAt: { not: null },
  };
  const [contributions, count] = await Promise.all([
    support.db.improvementIdea.findMany({
      where,
      orderBy: { acceptedAt: 'desc' },
      take: 100,
      select: { id: true, title: true, status: true },
    }),
    support.db.improvementIdea.count({ where }),
  ]);
  return {
    roles: [...new Set([...(user.staffOwnership ? ['ADMIN'] : []), ...user.staffRoles])],
    contributions: contributions.map((r) => ({ ...r, status: r.status as Idea['status'] })),
    count,
  };
}
