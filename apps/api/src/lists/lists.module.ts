import {
  Module,
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Req,
  Param,
  Query,
  Body,
  Inject,
  Injectable,
  HttpCode,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ApiTags, ApiCookieAuth } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  customListInput,
  customListPatch,
  listMembershipInput,
  PUBLIC_LIST_RESULTS,
  type CustomListDetail,
  type CustomListSummary,
  type PublicListHit,
  type Visibility,
} from '@filmary/contracts';
import { mediaCard, mediaInclude } from '@filmary/metadata';
import { DB, type PrismaClient } from '../platform.js';
import { AuthService } from '../auth/auth.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { CatalogModule, CatalogService } from '../catalog/catalog.module.js';
import { requestLanguage } from '../i18n.js';
import { entryAudience, refSelect, sectionAccess, toRef } from '../users/access.js';

const MAX_LISTS = 50;
const MAX_ITEMS = 2000;
function validId(id: string, label = 'ID') {
  if (!z.uuid().safeParse(id).success) throw new BadRequestException('Ungültige ' + label + '.');
}
function parse<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const parsed = schema.safeParse(body);
  if (!parsed.success)
    throw new BadRequestException('Bitte prüfe Name und Beschreibung der Liste.');
  return parsed.data;
}
function isUnique(error: unknown) {
  return typeof error === 'object' && !!error && 'code' in error && error.code === 'P2002';
}
/** Custom lists: any title can be on any number of lists, independent of the list status. */
@Injectable()
export class ListsService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {}
  async summaries(
    ownerId: string,
    publicOnly = false,
    audience: Visibility[] = ['PUBLIC'],
  ): Promise<CustomListSummary[]> {
    const itemWhere = publicOnly
      ? { media: { entries: { none: { userId: ownerId, visibility: { notIn: audience } } } } }
      : {};
    const lists = await this.db.customList.findMany({
      where: { userId: ownerId, ...(publicOnly ? { visibility: { in: audience } } : {}) },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      include: {
        _count: { select: { items: { where: itemWhere } } },
        items: {
          where: itemWhere,
          orderBy: { position: 'asc' },
          take: 4,
          select: { media: { select: { posterPath: true } } },
        },
      },
    });
    return lists.map((list) => ({
      id: list.id,
      name: list.name,
      description: list.description,
      private: list.visibility === 'PRIVATE',
      count: list._count.items,
      covers: list.items.map((item) => item.media.posterPath),
      updatedAt: list.updatedAt.toISOString(),
    }));
  }
  /**
   * Lists of other people the viewer may see: list, profile and the profile's list section must
   * be visible to them (blocks included), and titles the owner keeps private are not counted.
   * Matches name or description; without a term the most recently changed lists come first.
   */
  async discover(viewerId: string | null, query: unknown): Promise<{ items: PublicListHit[] }> {
    const parsed = z.object({ q: z.string().trim().max(60).optional() }).safeParse(query);
    if (!parsed.success) throw new BadRequestException('Ungültige Suche.');
    const q = parsed.data.q && parsed.data.q.length >= 2 ? parsed.data.q : undefined;
    const candidates = await this.db.customList.findMany({
      where: {
        visibility: { in: ['PUBLIC', 'FOLLOWERS'] },
        user: { visibility: { in: ['PUBLIC', 'FOLLOWERS'] } },
        ...(viewerId ? { userId: { not: viewerId } } : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' as const } },
                { description: { contains: q, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      take: PUBLIC_LIST_RESULTS * 3,
      select: { id: true, user: { select: refSelect } },
    });
    const owners = new Map(candidates.map((row) => [row.user.id, row.user]));
    const visible = new Map<string, CustomListSummary>();
    for (const owner of owners.values()) {
      if (!(await sectionAccess(this.db, viewerId, owner)).lists) continue;
      const audience = await entryAudience(this.db, viewerId, owner.id);
      for (const list of await this.summaries(owner.id, true, audience))
        if (list.count > 0) visible.set(list.id, list);
    }
    return {
      items: candidates
        .filter((row) => visible.has(row.id))
        .slice(0, PUBLIC_LIST_RESULTS)
        .map((row) => ({ list: visible.get(row.id)!, owner: toRef(row.user) })),
    };
  }
  async detail(
    ownerId: string,
    listId: string,
    language: string,
    publicOnly = false,
    audience: Visibility[] = ['PUBLIC'],
    revealEntries = true,
  ): Promise<CustomListDetail> {
    validId(listId, 'Listen-ID');
    const list = await this.db.customList.findFirst({
      where: {
        id: listId,
        userId: ownerId,
        ...(publicOnly ? { visibility: { in: audience } } : {}),
      },
      include: {
        items: {
          ...(publicOnly
            ? {
                where: {
                  media: {
                    entries: { none: { userId: ownerId, visibility: { notIn: audience } } },
                  },
                },
              }
            : {}),
          orderBy: { position: 'asc' },
          include: { media: { include: mediaInclude(language) } },
        },
      },
    });
    if (!list) throw new NotFoundException('Liste nicht gefunden.');
    const [entries, names] = await Promise.all([
      this.db.userMediaEntry.findMany({
        where: {
          userId: ownerId,
          mediaId: { in: list.items.map((item) => item.mediaId) },
          ...(publicOnly ? { visibility: { in: audience } } : {}),
        },
        select: { mediaId: true, status: true, rating: true, favorite: true },
      }),
      this.catalog.genreLookup(language),
    ]);
    const byMedia = new Map(entries.map((entry) => [entry.mediaId, entry]));
    return {
      id: list.id,
      name: list.name,
      description: list.description,
      private: list.visibility === 'PRIVATE',
      count: list.items.length,
      covers: list.items.slice(0, 4).map((item) => item.media.posterPath),
      updatedAt: list.updatedAt.toISOString(),
      items: list.items.map((item) => ({
        media: mediaCard(item.media, names),
        addedAt: item.addedAt.toISOString(),
        entry: revealEntries ? (byMedia.get(item.mediaId) ?? null) : null,
      })),
    };
  }
  private async own(userId: string, listId: string) {
    validId(listId, 'Listen-ID');
    const list = await this.db.customList.findFirst({
      where: { id: listId, userId },
      select: { id: true },
    });
    if (!list) throw new NotFoundException('Liste nicht gefunden.');
    return list;
  }
  async create(userId: string, body: unknown) {
    const input = parse(customListInput, body);
    const count = await this.db.customList.count({ where: { userId } });
    if (count >= MAX_LISTS)
      throw new ConflictException('Du hast die maximale Anzahl an Listen erreicht.');
    const list = await this.db.customList.create({
      data: {
        userId,
        name: input.name,
        description: input.description,
        visibility: input.private ? 'PRIVATE' : 'PUBLIC',
        position: count,
      },
    });
    return (await this.summaries(userId)).find((item) => item.id === list.id)!;
  }
  async patch(userId: string, listId: string, body: unknown) {
    const input = parse(customListPatch, body);
    await this.own(userId, listId);
    await this.db.customList.update({
      where: { id: listId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.private !== undefined
          ? { visibility: input.private ? ('PRIVATE' as const) : ('PUBLIC' as const) }
          : {}),
      },
    });
    return (await this.summaries(userId)).find((item) => item.id === listId)!;
  }
  async remove(userId: string, listId: string) {
    await this.own(userId, listId);
    await this.db.customList.delete({ where: { id: listId } });
  }
  private async append(listId: string, mediaId: string) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const [exists, count, max] = await Promise.all([
        this.db.customListItem.findUnique({ where: { listId_mediaId: { listId, mediaId } } }),
        this.db.customListItem.count({ where: { listId } }),
        this.db.customListItem.aggregate({ where: { listId }, _max: { position: true } }),
      ]);
      if (exists) return;
      if (count >= MAX_ITEMS) throw new ConflictException('Diese Liste ist voll.');
      try {
        await this.db.$transaction([
          this.db.customListItem.create({
            data: { listId, mediaId, position: (max._max.position ?? -1) + 1 },
          }),
          this.db.customList.update({ where: { id: listId }, data: { updatedAt: new Date() } }),
        ]);
        return;
      } catch (error) {
        // Two simultaneous additions can race for the same position; try the next one.
        if (!isUnique(error) || attempt === 2) throw error;
      }
    }
  }
  private async media(mediaId: string) {
    validId(mediaId, 'Titel-ID');
    if (!(await this.db.media.findUnique({ where: { id: mediaId }, select: { id: true } })))
      throw new NotFoundException('Titel nicht gefunden.');
  }
  async addItem(userId: string, listId: string, mediaId: string) {
    await this.own(userId, listId);
    await this.media(mediaId);
    await this.append(listId, mediaId);
  }
  async removeItem(userId: string, listId: string, mediaId: string) {
    await this.own(userId, listId);
    validId(mediaId, 'Titel-ID');
    await this.db.customListItem.deleteMany({ where: { listId, mediaId } });
    await this.db.customList.update({ where: { id: listId }, data: { updatedAt: new Date() } });
  }
  async membership(userId: string, mediaId: string) {
    validId(mediaId, 'Titel-ID');
    const rows = await this.db.customListItem.findMany({
      where: { mediaId, list: { userId } },
      select: { listId: true },
    });
    return { listIds: rows.map((row) => row.listId) };
  }
  /** Sets on which of the user's lists a title is, in one step (used by the list editor). */
  async setMembership(userId: string, mediaId: string, body: unknown) {
    const { listIds } = parse(listMembershipInput, body);
    await this.media(mediaId);
    const lists = await this.db.customList.findMany({ where: { userId }, select: { id: true } });
    const own = new Set(lists.map((list) => list.id));
    const wanted = new Set(listIds);
    if ([...wanted].some((id) => !own.has(id)))
      throw new NotFoundException('Liste nicht gefunden.');
    const current = await this.membership(userId, mediaId);
    const removed = current.listIds.filter((id) => !wanted.has(id));
    if (removed.length)
      await this.db.customListItem.deleteMany({ where: { mediaId, listId: { in: removed } } });
    for (const id of wanted) if (!current.listIds.includes(id)) await this.append(id, mediaId);
    return this.membership(userId, mediaId);
  }
}
@ApiTags('Lists')
@ApiCookieAuth()
@Controller('lists')
class ListsController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(ListsService) private readonly lists: ListsService,
  ) {}
  @Get() async summaries(@Req() req: Request) {
    const session = await this.auth.require(req);
    return { items: await this.lists.summaries(session.userId) };
  }
  @Post() async create(@Req() req: Request, @Body() body: unknown) {
    const session = await this.auth.require(req);
    return this.lists.create(session.userId, body);
  }
  /** Public list search; also for signed-out visitors (then only fully public lists). */
  @Get('discover') async discover(@Req() req: Request, @Query() query: unknown) {
    const session = await this.auth.session(req);
    return this.lists.discover(session?.userId ?? null, query);
  }
  @Get('membership/:mediaId') async membership(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
  ) {
    const session = await this.auth.require(req);
    return this.lists.membership(session.userId, mediaId);
  }
  @Put('membership/:mediaId') async setMembership(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    return this.lists.setMembership(session.userId, mediaId, body);
  }
  @Get(':id') async detail(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.require(req);
    return this.lists.detail(session.userId, id, requestLanguage(req));
  }
  @Patch(':id') async patch(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    return this.lists.patch(session.userId, id, body);
  }
  @Delete(':id') @HttpCode(204) async remove(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.require(req);
    await this.lists.remove(session.userId, id);
  }
  @Put(':id/items/:mediaId') @HttpCode(204) async addItem(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('mediaId') mediaId: string,
  ) {
    const session = await this.auth.require(req);
    await this.lists.addItem(session.userId, id, mediaId);
  }
  @Delete(':id/items/:mediaId') @HttpCode(204) async removeItem(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('mediaId') mediaId: string,
  ) {
    const session = await this.auth.require(req);
    await this.lists.removeItem(session.userId, id, mediaId);
  }
}
@Module({
  imports: [AuthModule, CatalogModule],
  controllers: [ListsController],
  providers: [ListsService],
  exports: [ListsService],
})
export class ListsModule {}
