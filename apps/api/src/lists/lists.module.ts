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
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ApiBody, ApiTags, ApiCookieAuth } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  customListInput,
  customListPatch,
  LIST_MEMBERS_MAX,
  listInviteInput,
  listMembershipInput,
  PUBLIC_LIST_RESULTS,
  SHARED_LISTS_PER_USER_MAX,
  type CustomListDetail,
  type CustomListPage,
  type CustomListShare,
  type CustomListSummary,
  type PublicListHit,
  type Visibility,
} from '@taleshelf/contracts';
import { mediaCard, mediaInclude } from '@taleshelf/metadata';
import { DB, type PrismaClient } from '../platform.js';
import { AuthService } from '../auth/auth.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { CatalogModule, CatalogService } from '../catalog/catalog.module.js';
import {
  NotificationsModule,
  NotificationsService,
} from '../notifications/notifications.module.js';
import { requestLanguage } from '../i18n.js';
import { entryAudience, friendIdsAmong, refSelect, sectionAccess, toRef } from '../users/access.js';
import { assertCanPublish } from '../users/sanctions.js';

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
const joined = { joinedAt: { not: null } };
/** Lists the user owns or has joined as a member. */
const editableBy = (userId: string) => ({
  OR: [{ userId }, { members: { some: { userId, ...joined } } }],
});
const summaryInclude = (itemWhere: object) => ({
  user: { select: refSelect },
  _count: {
    select: { items: { where: itemWhere }, members: { where: joined } },
  },
  members: { select: { userId: true }, take: 1 },
  items: {
    where: itemWhere,
    orderBy: { position: 'asc' as const },
    take: 4,
    select: { media: { select: { posterPath: true } } },
  },
});

/**
 * Custom lists: any title can be on any number of lists, independent of the list status. The
 * owner can share a list with friends; once they accept, they add and remove titles too. Only
 * the owner renames it, changes its visibility, deletes it or manages who is on it.
 */
@Injectable()
export class ListsService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}
  private summary(
    list: {
      id: string;
      name: string;
      description: string;
      visibility: Visibility;
      updatedAt: Date;
      user: Parameters<typeof toRef>[0];
      _count: { items: number; members: number };
      members: { userId: string }[];
      items: { media: { posterPath: string | null } }[];
    },
    viewerId: string | null,
    withShare: boolean,
  ): CustomListSummary {
    const mine = list.user.id === viewerId;
    const shared: CustomListShare | null =
      withShare && (!mine || list.members.length > 0)
        ? { owner: toRef(list.user), mine, members: list._count.members }
        : null;
    return {
      id: list.id,
      name: list.name,
      description: list.description,
      private: list.visibility === 'PRIVATE',
      count: list._count.items,
      covers: list.items.map((item) => item.media.posterPath),
      updatedAt: list.updatedAt.toISOString(),
      shared,
    };
  }
  /** Lists of one owner; public views leave out titles the owner keeps private. */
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
      include: summaryInclude(itemWhere),
    });
    return lists.map((list) => this.summary(list, ownerId, !publicOnly));
  }
  /** The own lists, then lists of others the user joined, and open invitations. */
  async page(userId: string): Promise<CustomListPage> {
    const [own, others, invites] = await Promise.all([
      this.summaries(userId),
      this.db.customList.findMany({
        where: { members: { some: { userId, ...joined } } },
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        include: summaryInclude({}),
      }),
      this.db.customListMember.findMany({
        where: { userId, joinedAt: null },
        orderBy: { createdAt: 'desc' },
        select: {
          createdAt: true,
          list: {
            select: {
              id: true,
              name: true,
              user: { select: refSelect },
              _count: { select: { items: true } },
            },
          },
        },
      }),
    ]);
    return {
      items: [...own, ...others.map((list) => this.summary(list, userId, true))],
      invites: invites.map((row) => ({
        list: { id: row.list.id, name: row.list.name, count: row.list._count.items },
        owner: toRef(row.list.user),
        invitedAt: row.createdAt.toISOString(),
      })),
    };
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
  /** A list on a profile (the owner's view of it there, or a public one). */
  async detail(
    ownerId: string,
    listId: string,
    language: string,
    publicOnly = false,
    audience: Visibility[] = ['PUBLIC'],
    revealEntries = true,
  ): Promise<CustomListDetail> {
    validId(listId, 'Listen-ID');
    const itemWhere = publicOnly
      ? { media: { entries: { none: { userId: ownerId, visibility: { notIn: audience } } } } }
      : {};
    const list = await this.db.customList.findFirst({
      where: {
        id: listId,
        userId: ownerId,
        ...(publicOnly ? { visibility: { in: audience } } : {}),
      },
      include: {
        ...summaryInclude(itemWhere),
        items: {
          where: itemWhere,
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
      ...this.summary({ ...list, items: list.items.slice(0, 4) }, ownerId, false),
      count: list.items.length,
      items: list.items.map((item) => ({
        media: mediaCard(item.media, names),
        addedAt: item.addedAt.toISOString(),
        entry: revealEntries ? (byMedia.get(item.mediaId) ?? null) : null,
        addedBy: null,
      })),
      members: [],
      canManage: false,
      canEdit: false,
    };
  }
  /** The viewer's own list or a shared one they joined, with members and own entries. */
  async view(viewerId: string, listId: string, language: string): Promise<CustomListDetail> {
    validId(listId, 'Listen-ID');
    const list = await this.db.customList.findFirst({
      where: { id: listId, ...editableBy(viewerId) },
      include: {
        ...summaryInclude({}),
        items: {
          orderBy: { position: 'asc' },
          include: {
            media: { include: mediaInclude(language) },
            addedBy: { select: refSelect },
          },
        },
      },
    });
    if (!list) throw new NotFoundException('Liste nicht gefunden.');
    const [entries, names, members] = await Promise.all([
      this.db.userMediaEntry.findMany({
        where: { userId: viewerId, mediaId: { in: list.items.map((item) => item.mediaId) } },
        select: { mediaId: true, status: true, rating: true, favorite: true },
      }),
      this.catalog.genreLookup(language),
      this.db.customListMember.findMany({
        where: { listId },
        orderBy: { createdAt: 'asc' },
        select: { joinedAt: true, user: { select: refSelect } },
      }),
    ]);
    const byMedia = new Map(entries.map((entry) => [entry.mediaId, entry]));
    const summary = this.summary({ ...list, items: list.items.slice(0, 4) }, viewerId, true);
    const mine = list.userId === viewerId;
    return {
      ...summary,
      count: list.items.length,
      items: list.items.map((item) => ({
        media: mediaCard(item.media, names),
        addedAt: item.addedAt.toISOString(),
        entry: byMedia.get(item.mediaId) ?? null,
        addedBy: summary.shared && item.addedBy ? toRef(item.addedBy) : null,
      })),
      // Members see who else joined; open invitations only the owner.
      members: members
        .filter((row) => mine || row.joinedAt)
        .map((row) => ({ user: toRef(row.user), joined: !!row.joinedAt })),
      canManage: mine,
      canEdit: true,
    };
  }
  private async own(userId: string, listId: string) {
    validId(listId, 'Listen-ID');
    const list = await this.db.customList.findFirst({
      where: { id: listId, userId },
      select: { id: true },
    });
    if (!list) {
      if (await this.editable(userId, listId, false))
        throw new ForbiddenException('Das kann nur die Person, der die Liste gehört.');
      throw new NotFoundException('Liste nicht gefunden.');
    }
    return list;
  }
  /** The owner and joined members change the titles on a list. */
  private async editable(userId: string, listId: string, required = true) {
    validId(listId, 'Listen-ID');
    const list = await this.db.customList.findFirst({
      where: { id: listId, ...editableBy(userId) },
      select: { id: true },
    });
    if (!list && required) throw new NotFoundException('Liste nicht gefunden.');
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
  private async append(listId: string, mediaId: string, addedById: string) {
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
            data: { listId, mediaId, position: (max._max.position ?? -1) + 1, addedById },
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
    await this.editable(userId, listId);
    await this.media(mediaId);
    await this.append(listId, mediaId, userId);
  }
  async removeItem(userId: string, listId: string, mediaId: string) {
    await this.editable(userId, listId);
    validId(mediaId, 'Titel-ID');
    await this.db.customListItem.deleteMany({ where: { listId, mediaId } });
    await this.db.customList.update({ where: { id: listId }, data: { updatedAt: new Date() } });
  }
  async membership(userId: string, mediaId: string) {
    validId(mediaId, 'Titel-ID');
    const rows = await this.db.customListItem.findMany({
      where: { mediaId, list: editableBy(userId) },
      select: { listId: true },
    });
    return { listIds: rows.map((row) => row.listId) };
  }
  /** Sets on which of the user's lists a title is, in one step (used by the list editor). */
  async setMembership(userId: string, mediaId: string, body: unknown) {
    const { listIds } = parse(listMembershipInput, body);
    await this.media(mediaId);
    const lists = await this.db.customList.findMany({
      where: editableBy(userId),
      select: { id: true },
    });
    const allowed = new Set(lists.map((list) => list.id));
    const wanted = new Set(listIds);
    if ([...wanted].some((id) => !allowed.has(id)))
      throw new NotFoundException('Liste nicht gefunden.');
    const current = await this.membership(userId, mediaId);
    const removed = current.listIds.filter((id) => !wanted.has(id));
    if (removed.length)
      await this.db.customListItem.deleteMany({ where: { mediaId, listId: { in: removed } } });
    for (const id of wanted)
      if (!current.listIds.includes(id)) await this.append(id, mediaId, userId);
    return this.membership(userId, mediaId);
  }

  /** Invites friends of the owner who neither block nor are blocked by someone on the list. */
  async invite(userId: string, listId: string, body: unknown, language: string) {
    await this.own(userId, listId);
    const parsed = listInviteInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Wähle mindestens eine Person.');
    await assertCanPublish(this.db, userId);
    const ids = await friendIdsAmong(this.db, userId, parsed.data.usernames);
    const [present, blocks, busy] = await Promise.all([
      this.db.customListMember.findMany({ where: { listId }, select: { userId: true } }),
      ids.length
        ? this.db.block.findMany({
            where: {
              OR: [
                { blockerId: { in: ids }, blocked: { sharedLists: { some: { listId } } } },
                { blockedId: { in: ids }, blocker: { sharedLists: { some: { listId } } } },
              ],
            },
            select: { blockerId: true, blockedId: true },
          })
        : [],
      ids.length
        ? this.db.customListMember.groupBy({
            by: ['userId'],
            where: { userId: { in: ids } },
            _count: { _all: true },
          })
        : [],
    ]);
    const taken = new Set(present.map((row) => row.userId));
    const blocked = new Set(blocks.flatMap((row) => [row.blockerId, row.blockedId]));
    const full = new Set(
      busy.filter((row) => row._count._all >= SHARED_LISTS_PER_USER_MAX).map((row) => row.userId),
    );
    const fresh = ids.filter((id) => !taken.has(id) && !blocked.has(id) && !full.has(id));
    if (!fresh.length)
      throw new BadRequestException(
        'Einladen kannst du nur Freundinnen und Freunde, die noch nicht auf der Liste sind.',
      );
    if (taken.size + fresh.length > LIST_MEMBERS_MAX)
      throw new BadRequestException('So viele Personen passen nicht auf eine Liste.');
    await this.db.customListMember.createMany({
      data: fresh.map((id) => ({ listId, userId: id, invitedById: userId })),
      skipDuplicates: true,
    });
    for (const id of fresh) await this.notifications.listNotice(id, userId, listId, 'INVITE');
    return this.view(userId, listId, language);
  }
  async join(userId: string, listId: string, language: string) {
    validId(listId, 'Listen-ID');
    const member = await this.db.customListMember.findUnique({
      where: { listId_userId: { listId, userId } },
      select: { joinedAt: true, list: { select: { userId: true } } },
    });
    if (!member) throw new NotFoundException('Liste nicht gefunden.');
    if (!member.joinedAt) {
      await this.db.customListMember.update({
        where: { listId_userId: { listId, userId } },
        data: { joinedAt: new Date() },
      });
      await this.notifications.listNotice(member.list.userId, userId, listId, 'JOINED');
    }
    return this.view(userId, listId, language);
  }
  /** Declines an invitation or leaves; titles one added stay on the list. */
  async leave(userId: string, listId: string) {
    validId(listId, 'Listen-ID');
    const { count } = await this.db.customListMember.deleteMany({ where: { listId, userId } });
    if (!count) throw new NotFoundException('Liste nicht gefunden.');
    await this.notifications.dropListNotices(userId, listId);
  }
  async removeMember(userId: string, listId: string, username: string, language: string) {
    await this.own(userId, listId);
    const member = await this.db.customListMember.findFirst({
      where: { listId, user: { username } },
      select: { userId: true },
    });
    if (!member) throw new NotFoundException('Diese Person ist nicht auf der Liste.');
    await this.db.customListMember.delete({
      where: { listId_userId: { listId, userId: member.userId } },
    });
    await this.notifications.dropListNotices(member.userId, listId);
    return this.view(userId, listId, language);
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
  @Get() async summaries(@Req() req: Request): Promise<CustomListPage> {
    const session = await this.auth.require(req);
    return this.lists.page(session.userId);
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
    return this.lists.view(session.userId, id, requestLanguage(req));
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
  /** The owner invites friends; they accept themselves. */
  @Post(':id/members')
  @HttpCode(200)
  @ApiBody({
    schema: {
      type: 'object',
      required: ['usernames'],
      properties: { usernames: { type: 'array', items: { type: 'string' } } },
    },
  })
  async invite(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    return this.lists.invite(session.userId, id, body, requestLanguage(req));
  }
  /** Accept an invitation. */
  @Put(':id/membership') async join(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.require(req);
    return this.lists.join(session.userId, id, requestLanguage(req));
  }
  /** Decline an invitation or leave the list. */
  @Delete(':id/membership') @HttpCode(204) async leave(
    @Req() req: Request,
    @Param('id') id: string,
  ) {
    const session = await this.auth.require(req);
    await this.lists.leave(session.userId, id);
  }
  @Delete(':id/members/:username') async removeMember(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('username') username: string,
  ) {
    const session = await this.auth.require(req);
    return this.lists.removeMember(session.userId, id, username, requestLanguage(req));
  }
}
@Module({
  imports: [AuthModule, CatalogModule, NotificationsModule],
  controllers: [ListsController],
  providers: [ListsService],
  exports: [ListsService],
})
export class ListsModule {}
