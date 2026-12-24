import {
  Controller,
  Get,
  Put,
  Post,
  Patch,
  Delete,
  Req,
  Res,
  Param,
  Query,
  Body,
  Inject,
  BadRequestException,
  NotFoundException,
  ConflictException,
  HttpCode,
} from '@nestjs/common';
import { ApiTags, ApiCookieAuth, ApiBody, ApiQuery } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  favoriteMediaOrder,
  libraryInput,
  libraryBulkAddInput,
  libraryBulkInput,
  libraryPatch,
  planInput,
  titleCriteriaInput,
  criteriaInsights,
  criteriaOf,
  criteriaSettingsOf,
  type CriteriaInsights,
  tagRemoveInput,
  tagRenameInput,
  TAGS_PER_ENTRY,
  LIBRARY_BULK_ADD_MAX,
  snoozableStatuses,
  SNOOZE_MAX_DAYS,
  trackingStatus,
  type LibraryBulkResult,
  type LibraryPage,
  type LibraryStats,
  type TrackingStatus,
} from '@taleshelf/contracts';
import { DB, type PrismaClient } from '../platform.js';
import { StatsCache } from './stats-cache.js';
import { AuthService } from '../auth/auth.service.js';
import { requestLanguage } from '../i18n.js';
import { TrackingService } from '../tracking/tracking.module.js';
import { CatalogService } from '../catalog/catalog.module.js';
import { ListsService } from '../lists/lists.module.js';
import { recordStatus } from '../activity/record.js';
import { dayDate, entryOut, localDay, userTimezone } from '../tracking/progress.js';
import { companionIds } from '../users/access.js';
import { LibraryService } from './library.service.js';
import { sorts } from './library-sort.js';
import { assertCriteriaFit } from './criteria-settings.js';

const snoozable = new Set<string>(snoozableStatuses);

/** Finished or dropped titles are no longer snoozed. */
const keepSnooze = (status: TrackingStatus | null) =>
  status !== null && snoozable.has(status) ? {} : { snoozedUntil: null };

function validId(id: string) {
  if (!z.uuid().safeParse(id).success) throw new BadRequestException('Ungültige Titel-ID.');
}

@ApiTags('Library')
@ApiCookieAuth()
@Controller('library')
export class LibraryController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(TrackingService) private readonly tracking: TrackingService,
    @Inject(LibraryService) private readonly library: LibraryService,
    @Inject(StatsCache) private readonly statsCache: StatsCache,
    @Inject(ListsService) private readonly lists: ListsService,
  ) {}
  /**
   * "Completed" means seen: fill in missing episodes or a first film viewing. Completing a
   * rewatch also counts it.
   */
  private async afterSave(
    userId: string,
    mediaId: string,
    status: TrackingStatus | null,
    previous: TrackingStatus | null,
  ) {
    if (status !== 'COMPLETED') return;
    if (previous === 'REWATCHING')
      await this.db.userMediaEntry.update({
        where: { userId_mediaId: { userId, mediaId } },
        data: { rewatchCount: { increment: 1 } },
      });
    await this.tracking.completeTitle(userId, mediaId).catch(() => undefined);
  }
  private async removeEntry(userId: string, mediaId: string) {
    await this.db.$transaction(async (tx) => {
      const entry = await tx.userMediaEntry.findUnique({
        where: { userId_mediaId: { userId, mediaId } },
        select: { visibility: true },
      });
      // Removing a restricted entry must not reveal it on an existing public custom list.
      if (entry && entry.visibility !== 'PUBLIC') {
        await tx.customListItem.deleteMany({ where: { mediaId, list: { userId } } });
        // Deleting the privacy cap must not accidentally publish an existing review.
        await tx.review.updateMany({
          where: {
            authorId: userId,
            mediaId,
            visibility: {
              in: entry.visibility === 'PRIVATE' ? ['PUBLIC', 'FOLLOWERS'] : ['PUBLIC'],
            },
          },
          data: { visibility: entry.visibility },
        });
      }
      await tx.userMediaEntry.deleteMany({ where: { userId, mediaId } });
    });
  }
  /** Series added from list views lack season data; load it in the background. */
  private async ensureMedia(mediaId: string, language: string) {
    const media = await this.db.media.findUnique({
      where: { id: mediaId },
      select: { id: true, type: true, seasonCount: true, productionStatus: true },
    });
    // Titles added from list views lack details (seasons, budget, credits); fetch in background.
    if (
      media &&
      (media.productionStatus === null || (media.type === 'TV' && media.seasonCount === null))
    )
      void this.catalog.detail(mediaId, language).catch(() => undefined);
    return media;
  }
  @Get()
  @ApiQuery({ name: 'status', required: false, enum: trackingStatus.options })
  @ApiQuery({ name: 'type', required: false, enum: ['MOVIE', 'TV'] })
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'genre', required: false })
  @ApiQuery({ name: 'favorite', required: false, enum: ['true'] })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  @ApiQuery({ name: 'sort', required: false, enum: sorts })
  async list(@Req() req: Request, @Query() query: unknown): Promise<LibraryPage> {
    const session = await this.auth.require(req);
    return this.library.list(session.userId, query, requestLanguage(req));
  }
  /** Compact status index so cards anywhere can show the personal list state. */
  @Get('index') async index(@Req() req: Request) {
    const session = await this.auth.require(req);
    const entries = await this.db.userMediaEntry.findMany({
      where: { userId: session.userId },
      select: { mediaId: true, status: true, rating: true, favorite: true },
      orderBy: { updatedAt: 'desc' },
      take: 10000,
    });
    return { items: entries };
  }
  @Get('facets')
  @ApiQuery({ name: 'type', required: false, enum: ['MOVIE', 'TV'] })
  async facets(@Req() req: Request, @Query('type') typeParam: unknown) {
    const session = await this.auth.require(req);
    const type = z.enum(['MOVIE', 'TV']).optional().safeParse(typeParam);
    if (!type.success) throw new BadRequestException('Ungültiger Medientyp.');
    return this.library.facets(session.userId, type.data, requestLanguage(req));
  }
  @Get('stats')
  @ApiQuery({ name: 'type', required: false, enum: ['MOVIE', 'TV'] })
  async stats(@Req() req: Request, @Query('type') typeParam: unknown): Promise<LibraryStats> {
    const session = await this.auth.require(req);
    const type = z.enum(['MOVIE', 'TV']).optional().safeParse(typeParam);
    if (!type.success) throw new BadRequestException('Ungültiger Medientyp.');
    return this.statsCache.get(session.userId, requestLanguage(req), { type: type.data });
  }
  /**
   * What the own criteria ratings say (private): mean per criterion and how closely each one
   * follows the overall rating. Never computed for anyone else.
   */
  @Get('criteria')
  @ApiQuery({ name: 'type', required: false, enum: ['MOVIE', 'TV', 'BOOK'] })
  async criteria(
    @Req() req: Request,
    @Query('type') typeParam: unknown,
  ): Promise<CriteriaInsights> {
    const session = await this.auth.require(req);
    const type = z.enum(['MOVIE', 'TV', 'BOOK']).optional().safeParse(typeParam);
    if (!type.success) throw new BadRequestException('Ungültiger Medientyp.');
    const settings = criteriaSettingsOf(
      (
        await this.db.user.findUniqueOrThrow({
          where: { id: session.userId },
          select: { criteriaSettings: true },
        })
      ).criteriaSettings,
    );
    if (type.data === 'BOOK') {
      // Books keep their own criteria set in the separate reading library.
      const books = await this.db.bookEntry.findMany({
        where: { userId: session.userId, NOT: { criteria: { equals: {} } } },
        select: { criteria: true, rating: true },
        take: 10000,
      });
      return criteriaInsights(
        'BOOK',
        books.map((row) => ({ criteria: criteriaOf(row.criteria), rating: row.rating })),
        settings.BOOK.custom,
      );
    }
    const rows = await this.db.userMediaEntry.findMany({
      where: {
        userId: session.userId,
        NOT: { criteria: { equals: {} } },
        ...(type.data ? { media: { type: type.data } } : {}),
      },
      select: { criteria: true, rating: true },
      take: 10000,
    });
    return criteriaInsights(
      type.data ?? null,
      rows.map((row) => ({ criteria: criteriaOf(row.criteria), rating: row.rating })),
      // Own criteria belong to one set; across films and series only built-in ones are compared.
      type.data ? settings[type.data].custom : [],
    );
  }
  @Get(':mediaId') async entry(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
    @Res() res: Response,
  ) {
    const session = await this.auth.require(req);
    validId(mediaId);
    const entry = await this.db.userMediaEntry.findUnique({
      where: { userId_mediaId: { userId: session.userId, mediaId } },
    });
    return res.json(entry ? await entryOut(this.db, entry) : null);
  }
  /**
   * One action for many own entries, with the same rules as the single updates: status changes
   * record activity and complete titles, finished titles lose their snooze, snoozes only apply
   * to open titles, removing keeps reviews and lists private. Unknown titles are skipped.
   */
  @Post('bulk')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['mediaIds', 'action'],
      properties: {
        mediaIds: { type: 'array', items: { type: 'string', format: 'uuid' }, maxItems: 200 },
        action: { type: 'object' },
      },
    },
  })
  async bulk(@Req() req: Request, @Body() body: unknown): Promise<LibraryBulkResult> {
    const session = await this.auth.require(req);
    const parsed = libraryBulkInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Sammelaktion.');
    const { mediaIds, action } = parsed.data;
    const userId = session.userId;
    const entries = await this.db.userMediaEntry.findMany({
      where: { userId, mediaId: { in: mediaIds } },
      select: { id: true, mediaId: true, status: true },
    });
    let updated = 0;
    if (action.kind === 'snooze' && action.snoozedUntil) {
      const today = localDay(await userTimezone(this.db, userId));
      const latest = new Date(Date.parse(today + 'T00:00:00Z') + SNOOZE_MAX_DAYS * 86_400_000)
        .toISOString()
        .slice(0, 10);
      if (action.snoozedUntil <= today || action.snoozedUntil > latest)
        throw new BadRequestException('Wähle einen Tag in der Zukunft (höchstens zwei Jahre).');
    }
    switch (action.kind) {
      case 'status':
        for (const entry of entries) {
          if (entry.status === action.status) continue;
          await this.db.userMediaEntry.update({
            where: { id: entry.id },
            data: { status: action.status, ...keepSnooze(action.status) },
          });
          await recordStatus(this.db, userId, entry.mediaId, action.status, entry.status);
          await this.afterSave(userId, entry.mediaId, action.status, entry.status);
          updated++;
        }
        break;
      case 'priority':
        updated = (
          await this.db.userMediaEntry.updateMany({
            where: { userId, mediaId: { in: mediaIds }, status: { not: null } },
            data: { priority: action.priority },
          })
        ).count;
        break;
      case 'snooze':
        updated = (
          await this.db.userMediaEntry.updateMany({
            where: {
              userId,
              mediaId: { in: mediaIds },
              status: { in: [...snoozableStatuses] },
            },
            data: { snoozedUntil: dayDate(action.snoozedUntil) },
          })
        ).count;
        break;
      case 'visibility':
        updated = (
          await this.db.userMediaEntry.updateMany({
            where: { userId, mediaId: { in: mediaIds } },
            data: { visibility: action.visibility },
          })
        ).count;
        break;
      case 'list':
        for (const entry of entries) {
          try {
            await this.lists.addItem(userId, action.listId, entry.mediaId);
            updated++;
          } catch (error) {
            // A full list stops the run; other failures (unknown list) end the request.
            if (error instanceof ConflictException) break;
            throw error;
          }
        }
        break;
      case 'tag': {
        const tag = action.tag;
        if (action.mode === 'add') {
          // Titles already carrying the tag count as done; full titles (10 tags) are skipped.
          const [had] = await this.db.$queryRaw<{ count: number }[]>`
            SELECT count(*)::int AS "count" FROM "UserMediaEntry"
            WHERE "userId" = ${userId}::uuid AND "mediaId" = ANY (${mediaIds}::uuid[])
              AND "status" IS NOT NULL AND ${tag}::varchar = ANY ("tags")`;
          const added = await this.db.$executeRaw`
            UPDATE "UserMediaEntry" SET "tags" = array_append("tags", ${tag}::varchar)
            WHERE "userId" = ${userId}::uuid AND "mediaId" = ANY (${mediaIds}::uuid[])
              AND "status" IS NOT NULL AND NOT (${tag}::varchar = ANY ("tags"))
              AND cardinality("tags") < ${TAGS_PER_ENTRY}`;
          updated = added + (had?.count ?? 0);
        } else
          updated = await this.db.$executeRaw`
            UPDATE "UserMediaEntry" SET "tags" = array_remove("tags", ${tag}::varchar)
            WHERE "userId" = ${userId}::uuid AND "mediaId" = ANY (${mediaIds}::uuid[])
              AND ${tag}::varchar = ANY ("tags")`;
        break;
      }
      case 'remove':
        for (const entry of entries) {
          await this.removeEntry(userId, entry.mediaId);
          updated++;
        }
        break;
    }
    return { updated, skipped: mediaIds.length - updated };
  }
  /**
   * Puts titles into the library that may not be in it yet (a whole published list at once).
   * PLANNING leaves every title with a status alone; COMPLETED fills in viewings like marking a
   * title as seen. Old viewings are not news, so nothing goes into the activity feed.
   */
  @Post('bulk-add')
  @HttpCode(200)
  @ApiBody({
    schema: {
      type: 'object',
      required: ['mediaIds', 'status'],
      properties: {
        mediaIds: {
          type: 'array',
          items: { type: 'string', format: 'uuid' },
          maxItems: LIBRARY_BULK_ADD_MAX,
        },
        status: { type: 'string', enum: ['PLANNING', 'COMPLETED'] },
      },
    },
  })
  async bulkAdd(@Req() req: Request, @Body() body: unknown): Promise<LibraryBulkResult> {
    const { userId } = await this.auth.require(req);
    const parsed = libraryBulkAddInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Sammelaktion.');
    const { mediaIds, status } = parsed.data;
    const media = await this.db.media.findMany({
      where: { id: { in: mediaIds } },
      select: {
        id: true,
        type: true,
        seasonCount: true,
        productionStatus: true,
        entries: { where: { userId }, select: { status: true } },
      },
    });
    const open = media.filter(({ entries: [entry] }) =>
      status === 'PLANNING'
        ? !entry?.status
        : entry?.status !== 'COMPLETED' && entry?.status !== 'REWATCHING',
    );
    for (const { id: mediaId } of open) {
      const data = { status, ...keepSnooze(status) };
      await this.db.userMediaEntry.upsert({
        where: { userId_mediaId: { userId, mediaId } },
        create: { userId, mediaId, ...data },
        update: data,
      });
      await this.afterSave(userId, mediaId, status, null);
    }
    // Details of titles only known from list views, one after the other in the background.
    const language = requestLanguage(req);
    const bare = open.filter(
      (item) => item.productionStatus === null || (item.type === 'TV' && item.seasonCount === null),
    );
    void (async () => {
      for (const item of bare) await this.catalog.detail(item.id, language).catch(() => undefined);
    })();
    return { updated: open.length, skipped: mediaIds.length - open.length };
  }
  /**
   * Renames one own tag across the library; an existing target tag merges both. Returns the
   * number of changed titles.
   */
  @Post('tags/rename')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['from', 'to'],
      properties: { from: { type: 'string' }, to: { type: 'string' } },
    },
  })
  async renameTag(@Req() req: Request, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = tagRenameInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültiger Tag.');
    const { from, to } = parsed.data;
    if (from === to) return { updated: 0 };
    const updated = await this.db.$executeRaw`
      UPDATE "UserMediaEntry"
      SET "tags" = CASE WHEN ${to}::varchar = ANY ("tags")
                        THEN array_remove("tags", ${from}::varchar)
                        ELSE array_replace("tags", ${from}::varchar, ${to}::varchar) END
      WHERE "userId" = ${session.userId}::uuid AND ${from}::varchar = ANY ("tags")`;
    return { updated };
  }
  /** Removes one own tag from all own titles. */
  @Post('tags/remove')
  @ApiBody({
    schema: { type: 'object', required: ['tag'], properties: { tag: { type: 'string' } } },
  })
  async removeTag(@Req() req: Request, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = tagRemoveInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültiger Tag.');
    const updated = await this.db.$executeRaw`
      UPDATE "UserMediaEntry" SET "tags" = array_remove("tags", ${parsed.data.tag}::varchar)
      WHERE "userId" = ${session.userId}::uuid AND ${parsed.data.tag}::varchar = ANY ("tags")`;
    return { updated };
  }
  /** Stores the own order of favourite titles; only the owner's favourites are touched. */
  @Put('favorites/order')
  @HttpCode(204)
  @ApiBody({
    schema: {
      type: 'object',
      properties: { mediaIds: { type: 'array', items: { type: 'string', format: 'uuid' } } },
    },
  })
  async orderFavorites(@Req() req: Request, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = favoriteMediaOrder.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Reihenfolge.');
    // Raw update so sorting does not touch updatedAt ("recently changed" stays meaningful).
    await this.db.$executeRaw`
      UPDATE "UserMediaEntry" AS entry
      SET "favoritePosition" = ordered.position
      FROM unnest(${parsed.data.mediaIds}::uuid[]) WITH ORDINALITY AS ordered("mediaId", position)
      WHERE entry."userId" = ${session.userId}::uuid
        AND entry."mediaId" = ordered."mediaId"
        AND entry."favorite" = true`;
  }
  /**
   * Private planning for one own entry: priority and snooze. Separate from the full entry
   * update, so editing a title never resets its plan by accident.
   */
  @Put(':mediaId/plan')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        priority: { type: 'integer', enum: [0, 1, 2, 3] },
        snoozedUntil: { type: 'string', format: 'date', nullable: true },
        bingeWait: { type: 'boolean' },
        plannedAt: { type: 'string', format: 'date-time', nullable: true },
        tags: { type: 'array', items: { type: 'string' }, maxItems: 10 },
        companions: {
          type: 'object',
          properties: {
            friends: { type: 'array', items: { type: 'string' }, maxItems: 20 },
            names: { type: 'array', items: { type: 'string' }, maxItems: 20 },
          },
        },
      },
    },
  })
  async plan(@Req() req: Request, @Param('mediaId') mediaId: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    validId(mediaId);
    const parsed = planInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Planung.');
    const entry = await this.db.userMediaEntry.findUnique({
      where: { userId_mediaId: { userId: session.userId, mediaId } },
    });
    if (!entry?.status) throw new NotFoundException('Der Titel steht auf keiner deiner Listen.');
    const { snoozedUntil, priority, bingeWait, tags, companions, plannedAt } = parsed.data;
    const planned =
      plannedAt === undefined ? undefined : plannedAt === null ? null : new Date(plannedAt);
    if (
      planned &&
      (planned.getTime() < Date.now() - 366 * 86_400_000 ||
        planned.getTime() > Date.now() + SNOOZE_MAX_DAYS * 86_400_000)
    )
      throw new BadRequestException('Wähle einen Termin innerhalb der nächsten zwei Jahre.');
    // Only accepted friends can be added; everyone else is a free name.
    let friendIds: string[] | undefined;
    if (companions) {
      friendIds = (await companionIds(this.db, session.userId, companions.friends)) ?? undefined;
      if (!friendIds)
        throw new BadRequestException('Nur Freundinnen und Freunde lassen sich auswählen.');
    }
    if (bingeWait) {
      const media = await this.db.media.findUnique({
        where: { id: mediaId },
        select: { type: true },
      });
      if (media?.type !== 'TV')
        throw new BadRequestException('Auf ganze Staffeln warten geht nur bei Serien.');
    }
    if (snoozedUntil) {
      if (!snoozable.has(entry.status))
        throw new BadRequestException('Nur offene Titel lassen sich zurückstellen.');
      const today = localDay(await userTimezone(this.db, session.userId));
      const latest = new Date(Date.parse(today + 'T00:00:00Z') + SNOOZE_MAX_DAYS * 86_400_000)
        .toISOString()
        .slice(0, 10);
      if (snoozedUntil <= today || snoozedUntil > latest)
        throw new BadRequestException('Wähle einen Tag in der Zukunft (höchstens zwei Jahre).');
    }
    const saved = await this.db.userMediaEntry.update({
      where: { id: entry.id },
      data: {
        ...(priority !== undefined ? { priority } : {}),
        ...(bingeWait !== undefined ? { bingeWait } : {}),
        ...(tags !== undefined ? { tags } : {}),
        ...(companions && friendIds ? { withFriends: friendIds, withNames: companions.names } : {}),
        ...(snoozedUntil !== undefined ? { snoozedUntil: dayDate(snoozedUntil) } : {}),
        ...(planned !== undefined ? { plannedAt: planned } : {}),
      },
    });
    return entryOut(this.db, saved);
  }
  /**
   * Own ratings by criteria for one entry, replaced as a whole ({} removes them). Separate from
   * the full entry update, so other ways of saving a title never drop them.
   */
  @Put(':mediaId/criteria')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['criteria'],
      properties: {
        criteria: {
          type: 'object',
          additionalProperties: { type: 'integer', minimum: 1, maximum: 100 },
        },
      },
    },
  })
  async saveCriteria(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    validId(mediaId);
    const parsed = titleCriteriaInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Kriterien.');
    const entry = await this.db.userMediaEntry.findUnique({
      where: { userId_mediaId: { userId: session.userId, mediaId } },
      include: { media: { select: { type: true } } },
    });
    if (!entry) throw new NotFoundException('Der Titel ist nicht in deiner Bibliothek.');
    await assertCriteriaFit(this.db, session.userId, entry.media.type, parsed.data.criteria);
    const saved = await this.db.userMediaEntry.update({
      where: { id: entry.id },
      data: { criteria: parsed.data.criteria },
    });
    return entryOut(this.db, saved);
  }
  @Put(':mediaId')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['status'],
      properties: {
        status: { type: 'string', enum: trackingStatus.options },
        rating: { type: 'integer', minimum: 1, maximum: 100, nullable: true },
        favorite: { type: 'boolean' },
        notes: { type: 'string', maxLength: 5000 },
        visibility: { type: 'string', enum: ['PRIVATE', 'FOLLOWERS', 'PUBLIC'] },
        criteriaVisibility: {
          type: 'string',
          enum: ['PRIVATE', 'FOLLOWERS', 'PUBLIC'],
          nullable: true,
          description: 'Who sees the own criteria; null follows the account default.',
        },
        notesVisibility: {
          type: 'string',
          enum: ['PRIVATE', 'FOLLOWERS', 'PUBLIC'],
          nullable: true,
          description: 'Who sees the notes; null follows the account default.',
        },
        startedAt: { type: 'string', format: 'date', nullable: true },
        completedAt: { type: 'string', format: 'date', nullable: true },
      },
    },
  })
  async save(@Req() req: Request, @Param('mediaId') mediaId: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    validId(mediaId);
    const parsed = libraryInput.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException(
        parsed.error.issues[0]?.message === 'Das Enddatum liegt vor dem Startdatum.'
          ? 'Das Enddatum liegt vor dem Startdatum.'
          : 'Ungültiger Bibliothekseintrag.',
      );
    if (!(await this.ensureMedia(mediaId, requestLanguage(req))))
      throw new NotFoundException('Titel nicht gefunden.');
    const today = localDay(await userTimezone(this.db, session.userId));
    if ((parsed.data.startedAt ?? '') > today || (parsed.data.completedAt ?? '') > today)
      throw new BadRequestException('Datumsangaben dürfen nicht in der Zukunft liegen.');
    const data = {
      ...parsed.data,
      startedAt: dayDate(parsed.data.startedAt),
      completedAt: dayDate(parsed.data.completedAt),
      ...(parsed.data.favorite ? {} : { favoritePosition: null }),
      ...keepSnooze(parsed.data.status),
    };
    const before = await this.db.userMediaEntry.findUnique({
      where: { userId_mediaId: { userId: session.userId, mediaId } },
      select: { status: true },
    });
    const saved = await this.db.userMediaEntry.upsert({
      where: { userId_mediaId: { userId: session.userId, mediaId } },
      create: { userId: session.userId, mediaId, ...data },
      update: data,
    });
    await recordStatus(this.db, session.userId, mediaId, saved.status, before?.status ?? null);
    await this.afterSave(session.userId, mediaId, saved.status, before?.status ?? null);
    return entryOut(
      this.db,
      (await this.db.userMediaEntry.findUnique({ where: { id: saved.id } })) ?? saved,
    );
  }
  @Patch(':mediaId')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: trackingStatus.options },
        rating: { type: 'integer', minimum: 1, maximum: 100, nullable: true },
        favorite: { type: 'boolean' },
      },
    },
  })
  async patch(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
    @Body() body: unknown,
    @Res() res: Response,
  ) {
    const session = await this.auth.require(req);
    validId(mediaId);
    const parsed = libraryPatch.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Änderung.');
    if (!(await this.ensureMedia(mediaId, requestLanguage(req))))
      throw new NotFoundException('Titel nicht gefunden.');
    // A heart alone does not put a title on a list.
    const status =
      parsed.data.status !== undefined
        ? parsed.data.status
        : parsed.data.favorite || parsed.data.rating !== undefined
          ? null
          : ('PLANNING' as TrackingStatus);
    const existing = await this.db.userMediaEntry.findUnique({
      where: { userId_mediaId: { userId: session.userId, mediaId } },
    });
    const next = {
      status:
        parsed.data.status !== undefined ? parsed.data.status : existing ? existing.status : status,
      favorite: parsed.data.favorite ?? existing?.favorite ?? false,
      rating: parsed.data.rating !== undefined ? parsed.data.rating : (existing?.rating ?? null),
    };
    if (next.status === null && !next.favorite && next.rating === null) {
      // Neither on a list nor a favourite: nothing left to keep.
      await this.removeEntry(session.userId, mediaId);
      return res.json(null);
    }
    const saved = await this.db.userMediaEntry.upsert({
      where: { userId_mediaId: { userId: session.userId, mediaId } },
      create: { userId: session.userId, mediaId, ...parsed.data, status },
      update: {
        ...parsed.data,
        ...(parsed.data.favorite === false ? { favoritePosition: null } : {}),
        ...(parsed.data.status !== undefined ? keepSnooze(parsed.data.status) : {}),
      },
    });
    await recordStatus(this.db, session.userId, mediaId, saved.status, existing?.status ?? null);
    if (parsed.data.status === 'COMPLETED')
      await this.afterSave(session.userId, mediaId, saved.status, existing?.status ?? null);
    return res.json(
      await entryOut(
        this.db,
        (await this.db.userMediaEntry.findUnique({ where: { id: saved.id } })) ?? saved,
      ),
    );
  }
  @Delete(':mediaId') @HttpCode(204) async remove(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
  ) {
    const session = await this.auth.require(req);
    validId(mediaId);
    await this.removeEntry(session.userId, mediaId);
  }
}
