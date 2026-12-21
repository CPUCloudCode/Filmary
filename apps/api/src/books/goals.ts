import { HttpException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import type { BookGoalItem, bookGoalInput } from '@taleshelf/contracts';
import type { Prisma } from '@taleshelf/database';
import { DB, type PrismaClient } from '../platform.js';
import { assertCanPublish } from '../users/sanctions.js';
import { canView, entryAudience, privacyOf, restrictVisibility } from '../users/access.js';
import { bookId } from './catalog.js';

type GoalRow = Prisma.BookGoalGetPayload<object>;
const DAY = 86400000;
const day = (value: string) => new Date(value + 'T00:00:00Z');
const iso = (value: Date) => value.toISOString().slice(0, 10);

/**
 * Reading goals: books or pages finished within a period. Progress is always computed from the
 * reading data (finished books with an end date in the period), never typed in by hand.
 */
@Injectable()
export class BookGoalsService {
  constructor(@Inject(DB) private readonly db: PrismaClient) {}
  async progress(userId: string, goal: GoalRow, audience?: ('PUBLIC' | 'FOLLOWERS' | 'PRIVATE')[]) {
    const done = await this.db.bookEntry.findMany({
      where: {
        userId,
        status: 'COMPLETED',
        completedAt: { gte: goal.startDate, lte: goal.endDate },
        ...(audience ? { visibility: { in: audience } } : {}),
      },
      select: { totalPages: true, pagesRead: true },
    });
    return goal.metric === 'PAGES'
      ? done.reduce((sum, row) => sum + (row.totalPages ?? row.pagesRead), 0)
      : done.length;
  }
  async item(userId: string, goal: GoalRow, audience?: ('PUBLIC' | 'FOLLOWERS' | 'PRIVATE')[]) {
    const progress = await this.progress(userId, goal, audience);
    const now = Date.now();
    const start = goal.startDate.getTime();
    const end = goal.endDate.getTime() + DAY;
    const state: BookGoalItem['state'] =
      progress >= goal.target
        ? 'COMPLETED'
        : now < start
          ? 'UPCOMING'
          : now >= end
            ? 'FAILED'
            : 'ACTIVE';
    return {
      id: goal.id,
      title: goal.title,
      metric: goal.metric as BookGoalItem['metric'],
      target: goal.target,
      startDate: iso(goal.startDate),
      endDate: iso(goal.endDate),
      visibility: goal.visibility,
      progress,
      percent: Math.min(100, Math.round((progress / goal.target) * 100)),
      expected:
        state === 'ACTIVE'
          ? Math.round((goal.target * (now - start)) / Math.max(DAY, end - start))
          : null,
      state,
      hardcoverLinked: goal.hardcoverGoalId !== null,
    } satisfies BookGoalItem;
  }
  /** Current and recent goals; only entries the viewer may see count towards others' goals. */
  async list(ownerId: string, viewerId: string | null) {
    const owner = await this.db.user.findUnique({
      where: { id: ownerId },
      select: { id: true, visibility: true, privacy: true },
    });
    if (!owner) throw new NotFoundException();
    const self = ownerId === viewerId;
    if (
      !self &&
      !(await canView(this.db, viewerId, {
        id: owner.id,
        visibility: restrictVisibility(owner.visibility, privacyOf(owner.privacy).library),
      }))
    )
      return { items: [] as BookGoalItem[] };
    const audience = await entryAudience(this.db, viewerId, ownerId);
    const rows = await this.db.bookGoal.findMany({
      where: { userId: ownerId, visibility: { in: audience } },
      orderBy: [{ endDate: 'desc' }, { createdAt: 'desc' }],
      take: 20,
    });
    return {
      items: await Promise.all(
        rows.map((row) => this.item(ownerId, row, self ? undefined : audience)),
      ),
    };
  }
  async publicList(handle: string, viewerId: string | null) {
    const owner = await this.db.user.findUnique({
      where: { username: handle.toLowerCase() },
      select: { id: true },
    });
    if (!owner) throw new NotFoundException();
    return this.list(owner.id, viewerId);
  }
  async create(userId: string, input: z.infer<typeof bookGoalInput>) {
    if (input.visibility !== 'PRIVATE') await assertCanPublish(this.db, userId);
    if ((await this.db.bookGoal.count({ where: { userId } })) >= 50)
      throw new HttpException('Maximal 50 Leseziele.', 429);
    const row = await this.db.bookGoal.create({
      data: {
        userId,
        ...input,
        startDate: day(input.startDate),
        endDate: day(input.endDate),
      },
    });
    return this.item(userId, row);
  }
  async update(userId: string, id: string, input: z.infer<typeof bookGoalInput>) {
    const found = await this.db.bookGoal.findFirst({ where: { id: bookId(id), userId } });
    if (!found) throw new NotFoundException('Leseziel nicht gefunden.');
    if (input.visibility !== 'PRIVATE') await assertCanPublish(this.db, userId);
    const row = await this.db.bookGoal.update({
      where: { id },
      data: { ...input, startDate: day(input.startDate), endDate: day(input.endDate) },
    });
    return this.item(userId, row);
  }
  async remove(userId: string, id: string) {
    const removed = await this.db.bookGoal.deleteMany({ where: { id: bookId(id), userId } });
    if (!removed.count) throw new NotFoundException('Leseziel nicht gefunden.');
  }
}
