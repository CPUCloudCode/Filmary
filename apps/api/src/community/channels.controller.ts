import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Patch,
  PayloadTooLargeException,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBody, ApiConsumes, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  channelDeleteInput,
  channelIcon,
  channelInput,
  channelSizes,
  channelUpdateInput,
  communityAccessModes,
  communityFocuses,
  communityKinds,
  communityLanguages,
  libraryTag,
  communitySlug,
  type CommunityAccess,
  type CommunityFocus,
  type CommunityKind,
  type ForumChannel,
  type ForumChannelDetail,
  type ForumChannelFacets,
  type ForumReference,
  communityAccentOf,
} from '@taleshelf/contracts';
import { AuthService } from '../auth/auth.service.js';
import { requestLanguage } from '../i18n.js';
import { imageInfo } from '../profile/image.js';
import { refSelect, toRef } from '../users/access.js';
import { assertCanPublish } from '../users/sanctions.js';
import { CommunityService } from './community.service.js';
import { REQUEST_COOLDOWN_MS, hashPassword } from './channel-access.js';
import { referenceInclude, toReference } from './references.js';

/** Community pictures: square, at most 1 MB, 64–2048 px (cropped to 512 px in the browser). */
const CHANNEL_IMAGE = { bytes: 1024 * 1024, min: 64, max: 2048 } as const;
/** Community banners: 4:1, at most 3 MB, 320–4096 px (cropped to 1800×450 in the browser). */
const CHANNEL_BANNER = { bytes: 3 * 1024 * 1024, min: 320, max: 4096 } as const;
type Picture = 'image' | 'banner';
const OWNED_MAX = 10;
const RESERVED = new Set([
  'all',
  'popular',
  'new',
  'home',
  'mod',
  'mods',
  'moderation',
  'admin',
  'taleshelf',
  'filmary',
  'submit',
  'create',
  'search',
  'settings',
  'community',
  'help',
  'support',
]);
const sizeRange = {
  small: { lt: 50 },
  medium: { gte: 50, lt: 500 },
  large: { gte: 500 },
} as const;
const channelQuery = z
  .object({
    sort: z.enum(['popular', 'new', 'active', 'joined']).default('popular'),
    q: z.string().trim().max(60).optional(),
    /** Official communities whose translated name matches `q` (names are translated in the app). */
    also: z
      .string()
      .regex(/^[a-z0-9_]{2,24}(,[a-z0-9_]{2,24}){0,5}$/)
      .optional(),
    page: z.coerce.number().int().min(1).max(50).default(1),
    kind: z.enum(communityKinds).optional(),
    tag: libraryTag.optional(),
    media: z.uuid().optional(),
    book: z.uuid().optional(),
    /** Films and series or books; communities about both match either. */
    focus: z.enum(['screen', 'books']).optional(),
    access: z.enum(['open', 'closed']).optional(),
    language: z.enum(communityLanguages).optional(),
    size: z.enum(channelSizes).optional(),
  })
  .strict();

@ApiTags('Community')
@Controller('community')
export class ChannelsController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(CommunityService) private readonly forum: CommunityService,
  ) {}
  private get db() {
    return this.forum.db;
  }

  private async channelOut(
    rows: Awaited<ReturnType<ChannelsController['channelRows']>>,
    viewerId: string | null,
    language: string,
  ): Promise<ForumChannel[]> {
    const memberships = viewerId
      ? await this.db.communityMember.findMany({
          where: { userId: viewerId, communityId: { in: rows.map((row) => row.id) } },
          select: { communityId: true, role: true },
        })
      : [];
    const roles = new Map(memberships.map((row) => [row.communityId, row.role]));
    const requests = viewerId
      ? await this.db.communityJoinRequest.findMany({
          where: { userId: viewerId, communityId: { in: rows.map((row) => row.id) } },
          select: { communityId: true, declinedAt: true },
        })
      : [];
    const requested = new Map(requests.map((row) => [row.communityId, row.declinedAt]));
    const now = Date.now();
    return rows.map((row) => {
      const references = row.references
        .map((item) => toReference(item, language))
        .filter((item): item is ForumReference => !!item);
      const declinedAt = requested.get(row.id);
      return {
        slug: row.slug,
        name: row.name,
        description: row.description,
        kind: (communityKinds as readonly string[]).includes(row.kind)
          ? (row.kind as CommunityKind)
          : 'GENERAL',
        focus: (communityFocuses as readonly string[]).includes(row.focus)
          ? (row.focus as CommunityFocus)
          : 'SCREEN',
        tags: row.tags,
        language: (communityLanguages as readonly string[]).includes(row.language ?? '')
          ? (row.language as ForumChannel['language'])
          : null,
        access: (communityAccessModes as readonly string[]).includes(row.access)
          ? (row.access as CommunityAccess)
          : 'OPEN',
        request:
          declinedAt === undefined || roles.has(row.id)
            ? null
            : declinedAt === null
              ? ('PENDING' as const)
              : now - declinedAt.getTime() < REQUEST_COOLDOWN_MS
                ? ('DECLINED' as const)
                : null,
        references,
        accent: communityAccentOf(row.accent),
        icon: channelIcon.catch('clapperboard').parse(row.icon),
        image: row.image
          ? '/api/community/channels/' + row.slug + '/image?v=' + row.image.version
          : null,
        banner: row.banner
          ? '/api/community/channels/' + row.slug + '/banner?v=' + row.banner.version
          : null,
        memberCount: row.memberCount,
        postCount: row.postCount,
        createdAt: row.createdAt.toISOString(),
        official: row.official,
        role: roles.get(row.id) ?? null,
        reference: references[0] ?? null,
      };
    });
  }
  private channelRows(where: object, language: string, extra: object = {}) {
    return this.db.community.findMany({
      where,
      ...extra,
      include: {
        references: referenceInclude(language),
        image: { select: { version: true } },
        banner: { select: { version: true } },
      },
    });
  }

  @Get('channels')
  @ApiQuery({ name: 'sort', required: false, enum: ['popular', 'new', 'joined'] })
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'page', required: false, type: Number })
  async channels(@Req() req: Request, @Query() query: unknown) {
    const parsed = channelQuery.safeParse(query);
    if (!parsed.success) throw new BadRequestException('Ungültige Suche.');
    const session = await this.auth.session(req);
    const { sort, q, also, page, kind, tag, media, book, focus, access, language, size } =
      parsed.data;
    if (sort === 'joined' && !session) return { items: [], page, hasMore: false };
    const where = {
      ...(kind ? { kind } : {}),
      ...(tag ? { tags: { has: tag } } : {}),
      ...(media ? { references: { some: { mediaId: media } } } : {}),
      ...(book ? { references: { some: { bookId: book } } } : {}),
      ...(focus ? { focus: { in: [focus === 'books' ? 'BOOKS' : 'SCREEN', 'BOTH'] } } : {}),
      ...(access ? { access: access === 'open' ? 'OPEN' : { not: 'OPEN' } } : {}),
      ...(language ? { language } : {}),
      ...(size ? { memberCount: sizeRange[size] } : {}),
      ...(q
        ? {
            OR: [
              { slug: { contains: q.toLowerCase() } },
              { name: { contains: q, mode: 'insensitive' as const } },
              { description: { contains: q, mode: 'insensitive' as const } },
              { tags: { has: q.toLowerCase().replace(/^#/, '') } },
              ...(also ? [{ official: true, slug: { in: also.split(',') } }] : []),
            ],
          }
        : {}),
      ...(sort === 'joined' ? { members: { some: { userId: session!.userId } } } : {}),
    };
    const rows = await this.channelRows(where, requestLanguage(req), {
      orderBy:
        sort === 'new'
          ? [{ createdAt: 'desc' as const }]
          : sort === 'active'
            ? [{ postCount: 'desc' as const }, { memberCount: 'desc' as const }]
            : [
                // Official communities first, so newcomers always find a place to post.
                { official: 'desc' as const },
                { memberCount: 'desc' as const },
                { postCount: 'desc' as const },
              ],
      skip: (page - 1) * 30,
      take: 31,
    });
    const page1 = rows.slice(0, 30);
    // Searches rank by how well the name matches; the chosen order breaks ties.
    if (q) {
      const term = q.toLowerCase().replace(/^c\//, '');
      const officialHit = new Set(also?.split(',') ?? []);
      const rank = (row: (typeof rows)[number]) => {
        const slug = row.slug;
        const name = row.name.toLowerCase();
        if (slug === term || name === term) return 0;
        if (slug.startsWith(term) || name.startsWith(term) || officialHit.has(slug)) return 1;
        if (slug.includes(term) || name.includes(term)) return 2;
        if (row.tags.includes(term)) return 3;
        return 4;
      };
      page1.sort((a, b) => rank(a) - rank(b));
    }
    return {
      items: await this.channelOut(page1, session?.userId ?? null, requestLanguage(req)),
      page,
      hasMore: rows.length > 30,
    };
  }

  /** Counts behind the filters of the community directory. */
  @Get('channels/facets')
  async channelFacets(): Promise<ForumChannelFacets> {
    const [kinds, focuses, tags, languages, open, closed] = await Promise.all([
      this.db.community.groupBy({ by: ['kind'], _count: { _all: true } }),
      this.db.community.groupBy({ by: ['focus'], _count: { _all: true } }),
      this.db.$queryRaw<{ name: string; count: number }[]>`
        SELECT t AS "name", count(*)::int AS "count"
        FROM "Community" c, unnest(c."tags") AS t
        GROUP BY t ORDER BY count(*) DESC, t LIMIT 40`,
      this.db.community.groupBy({
        by: ['language'],
        where: { language: { not: null } },
        _count: { _all: true },
      }),
      this.db.community.count({ where: { access: 'OPEN' } }),
      this.db.community.count({ where: { access: { not: 'OPEN' } } }),
    ]);
    return {
      kinds: kinds
        .filter((row) => (communityKinds as readonly string[]).includes(row.kind))
        .map((row) => ({ kind: row.kind as CommunityKind, count: row._count._all }))
        .sort((a, b) => b.count - a.count),
      focus: {
        screen: focuses
          .filter((row) => row.focus !== 'BOOKS')
          .reduce((sum, row) => sum + row._count._all, 0),
        books: focuses
          .filter((row) => row.focus === 'BOOKS' || row.focus === 'BOTH')
          .reduce((sum, row) => sum + row._count._all, 0),
      },
      tags,
      languages: languages
        .map((row) => ({ language: row.language!, count: row._count._all }))
        .sort((a, b) => b.count - a.count),
      access: { open, closed },
    };
  }

  @Post('channels')
  @ApiBody({ schema: { type: 'object', required: ['slug', 'name'] } })
  async createChannel(@Req() req: Request, @Body() body: unknown): Promise<ForumChannelDetail> {
    const session = await this.auth.require(req);
    await assertCanPublish(this.db, session.userId);
    const parsed = channelInput.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException(
        'Bitte prüfe Kurzname (3–24 Zeichen: a–z, 0–9, _), Namen und Beschreibung.',
      );
    if (RESERVED.has(parsed.data.slug))
      throw new BadRequestException('Dieser Kurzname ist reserviert.');
    const owned = await this.db.communityMember.count({
      where: { userId: session.userId, role: 'OWNER' },
    });
    if (owned >= OWNED_MAX)
      throw new BadRequestException('Du leitest bereits die maximale Anzahl an Communities.');
    await this.forum.limit(session.userId, 'channel', 3, 86_400);
    const subjects =
      parsed.data.references ?? (parsed.data.reference ? [parsed.data.reference] : []);
    const references = subjects.length
      ? await this.forum.resolveReferences(subjects, requestLanguage(req))
      : [];
    const passwordHash =
      parsed.data.access === 'PASSWORD' && parsed.data.password
        ? await hashPassword(parsed.data.password)
        : null;
    try {
      await this.db.community.create({
        data: {
          slug: parsed.data.slug,
          name: parsed.data.name,
          description: parsed.data.description,
          rules: parsed.data.rules,
          accent: parsed.data.accent,
          icon: parsed.data.icon,
          kind: parsed.data.kind,
          focus: parsed.data.focus,
          tags: parsed.data.tags,
          language: parsed.data.language,
          access: parsed.data.access,
          passwordHash,
          creatorId: session.userId,
          memberCount: 1,
          members: { create: { userId: session.userId, role: 'OWNER' } },
          references: { create: references },
        },
      });
    } catch (error) {
      if (typeof error === 'object' && error && 'code' in error && error.code === 'P2002')
        throw new BadRequestException('Diesen Kurznamen gibt es schon.');
      throw error;
    }
    await this.db.auditEvent.create({
      data: { userId: session.userId, action: 'community.created:' + parsed.data.slug },
    });
    const created = await this.forum.channel(parsed.data.slug);
    await this.forum.log(created.id, session.userId, 'created');
    return this.channelDetail(req, parsed.data.slug);
  }

  @Get('channels/:slug')
  async channelDetail(
    @Req() req: Request,
    @Param('slug') slug: string,
  ): Promise<ForumChannelDetail> {
    const session = await this.auth.session(req);
    const channel = await this.forum.channel(slug);
    const [rows, moderators, canModerate, canManage, team, ban] = await Promise.all([
      this.channelRows({ id: channel.id }, requestLanguage(req)),
      this.db.communityMember.findMany({
        where: { communityId: channel.id, role: { in: ['OWNER', 'MODERATOR'] } },
        orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
        take: 20,
        select: { role: true, user: { select: refSelect } },
      }),
      this.forum.canModerate(channel.id, session),
      this.forum.manages(channel.id, session),
      this.forum.team(channel.id, session),
      this.forum.activeBan(channel.id, session?.userId ?? null),
    ]);
    const [summary] = await this.channelOut(rows, session?.userId ?? null, requestLanguage(req));
    return {
      ...summary!,
      rules: channel.rules,
      moderators: moderators.map((row) => ({ ...toRef(row.user), role: row.role })),
      canModerate,
      canManage,
      locked: channel.access !== 'OPEN' && !summary!.role && !team,
      ban: ban ? { until: ban.until?.toISOString() ?? null, reason: ban.reason } : null,
      openReports: canModerate
        ? await this.db.communityReport.count({
            where: { communityId: channel.id, status: 'OPEN' },
          })
        : null,
      openRequests:
        canModerate && channel.access === 'REQUEST'
          ? await this.db.communityJoinRequest.count({
              where: { communityId: channel.id, declinedAt: null },
            })
          : null,
    };
  }

  @Patch('channels/:slug')
  async updateChannel(@Req() req: Request, @Param('slug') slug: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    await assertCanPublish(this.db, session.userId);
    const channel = await this.forum.channel(slug);
    if (!(await this.forum.canModerate(channel.id, session)))
      throw new ForbiddenException('Nur Moderation kann die Community bearbeiten.');
    const parsed = channelUpdateInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Angaben.');
    const { references, access, password, ...rest } = parsed.data;
    const manager = await this.forum.manages(channel.id, session);
    if ((access !== undefined || password !== undefined) && !manager)
      throw new ForbiddenException('Nur die Gründerin oder der Gründer ändert den Zugang.');
    const nextAccess = access ?? channel.access;
    if (nextAccess === 'PASSWORD' && !password && !channel.passwordHash)
      throw new BadRequestException('Bitte vergib ein Passwort.');
    const resolved = references
      ? await this.forum.resolveReferences(references, requestLanguage(req))
      : null;
    // The log names only what really changed (the settings form always sends every field).
    const refKey = (
      list: { mediaId?: string | null; personTmdbId?: string | null; bookId?: string | null }[],
    ) =>
      list
        .map((item) => item.mediaId ?? (item.bookId ? 'b' + item.bookId : 'p' + item.personTmdbId))
        .join(',');
    const before = resolved
      ? await this.db.communityReference.findMany({
          where: { communityId: channel.id },
          orderBy: { position: 'asc' },
          select: { mediaId: true, personTmdbId: true, bookId: true },
        })
      : [];
    const current = channel as unknown as Record<string, unknown>;
    const changed = Object.entries(rest)
      .filter(([key, value]) =>
        Array.isArray(value)
          ? JSON.stringify(value) !== JSON.stringify(current[key])
          : value !== current[key],
      )
      .map(([key]) => key);
    if (resolved && refKey(resolved) !== refKey(before)) changed.push('references');
    const accessChanged =
      (access !== undefined && access !== channel.access) || password !== undefined;
    await this.db.$transaction([
      ...(resolved
        ? [
            this.db.communityReference.deleteMany({ where: { communityId: channel.id } }),
            this.db.communityReference.createMany({
              data: resolved.map((item) => ({ ...item, communityId: channel.id })),
            }),
          ]
        : []),
      this.db.community.update({
        where: { id: channel.id },
        data: {
          ...rest,
          ...(access !== undefined || password !== undefined
            ? {
                access: nextAccess,
                passwordHash:
                  nextAccess !== 'PASSWORD'
                    ? null
                    : password
                      ? await hashPassword(password)
                      : channel.passwordHash,
              }
            : {}),
        },
      }),
      // Requests only make sense while the community admits on request.
      ...(nextAccess !== 'REQUEST'
        ? [this.db.communityJoinRequest.deleteMany({ where: { communityId: channel.id } })]
        : []),
      ...(changed.length
        ? [
            this.db.communityModLog.create({
              data: {
                communityId: channel.id,
                actorId: session.userId,
                action: 'settings',
                detail: changed.join(','),
              },
            }),
          ]
        : []),
      ...(accessChanged
        ? [
            this.db.communityModLog.create({
              data: {
                communityId: channel.id,
                actorId: session.userId,
                action: 'access',
                detail: nextAccess + (password ? ' password' : ''),
              },
            }),
          ]
        : []),
      ...(accessChanged
        ? [
            this.db.auditEvent.create({
              data: {
                userId: session.userId,
                action: 'community.access:' + channel.slug + ':' + nextAccess,
              },
            }),
          ]
        : []),
    ]);
    return this.channelDetail(req, slug);
  }

  private pictureTable(kind: Picture) {
    // Both tables share their shape; the cast keeps one code path for picture and banner.
    return (kind === 'image'
      ? this.db.communityImage
      : this.db.communityBanner) as unknown as ChannelsController['db']['communityImage'];
  }
  /** Public picture bytes; immutable when requested with the current version. */
  private async servePicture(kind: Picture, req: Request, res: Response, slug: string) {
    if (!communitySlug.safeParse(slug).success) throw new NotFoundException();
    const image = await this.pictureTable(kind).findFirst({ where: { community: { slug } } });
    if (!image) throw new NotFoundException();
    res.setHeader('content-type', image.mime);
    res.setHeader(
      'cache-control',
      req.query.v === image.version ? 'public, max-age=31536000, immutable' : 'no-cache',
    );
    res.setHeader('content-security-policy', "default-src 'none'; sandbox");
    res.setHeader('content-disposition', 'inline');
    res.setHeader('x-content-type-options', 'nosniff');
    res.end(Buffer.from(image.data));
  }
  private async uploadPicture(kind: Picture, req: Request, slug: string) {
    const session = await this.auth.require(req);
    await assertCanPublish(this.db, session.userId);
    const channel = await this.forum.channel(slug);
    if (!(await this.forum.canModerate(channel.id, session)))
      throw new ForbiddenException('Nur Moderation kann die Community bearbeiten.');
    const data = req.body as unknown;
    if (!Buffer.isBuffer(data) || data.length === 0)
      throw new BadRequestException('Bitte lade ein WebP-, JPEG- oder PNG-Bild hoch.');
    const limits = kind === 'image' ? CHANNEL_IMAGE : CHANNEL_BANNER;
    if (data.length > limits.bytes) throw new PayloadTooLargeException('Das Bild ist zu groß.');
    const info = imageInfo(data);
    if (!info || info.mime !== req.get('content-type'))
      throw new BadRequestException('Bitte lade ein WebP-, JPEG- oder PNG-Bild hoch.');
    const { min, max } = limits;
    const shape =
      kind === 'image'
        ? info.width >= min && info.height >= min
        : // Banners are wide: at least twice as wide as high.
          info.width >= min && info.height >= min / 4 && info.width >= info.height * 2;
    if (!shape || info.width > max || info.height > max)
      throw new BadRequestException('Das Bild hat ungeeignete Abmessungen.');
    await this.forum.limit(session.userId, 'channel-image', 20, 3600);
    const version = createHash('sha256').update(data).digest('hex').slice(0, 16);
    const bytes = new Uint8Array(data);
    await this.db.$transaction([
      this.pictureTable(kind).upsert({
        where: { communityId: channel.id },
        create: { communityId: channel.id, mime: info.mime, data: bytes, version },
        update: { mime: info.mime, data: bytes, version },
      }),
      this.db.auditEvent.create({
        data: { userId: session.userId, action: 'community.' + kind + ':' + channel.slug },
      }),
      this.db.communityModLog.create({
        data: {
          communityId: channel.id,
          actorId: session.userId,
          action: kind,
          detail: 'upload',
        },
      }),
    ]);
    return this.channelDetail(req, slug);
  }
  private async removePicture(kind: Picture, req: Request, slug: string) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (!(await this.forum.canModerate(channel.id, session)))
      throw new ForbiddenException('Nur Moderation kann die Community bearbeiten.');
    const removed = await this.pictureTable(kind).deleteMany({
      where: { communityId: channel.id },
    });
    if (removed.count) await this.forum.log(channel.id, session.userId, kind, { detail: 'remove' });
    return this.channelDetail(req, slug);
  }

  @Get('channels/:slug/image')
  channelImage(@Req() req: Request, @Res() res: Response, @Param('slug') slug: string) {
    return this.servePicture('image', req, res, slug);
  }
  /** Raw image body (WebP, JPEG or PNG), cropped to a square in the browser beforehand. */
  @Put('channels/:slug/image')
  @ApiConsumes('image/webp', 'image/jpeg', 'image/png')
  uploadChannelImage(@Req() req: Request, @Param('slug') slug: string) {
    return this.uploadPicture('image', req, slug);
  }
  @Delete('channels/:slug/image')
  removeChannelImage(@Req() req: Request, @Param('slug') slug: string) {
    return this.removePicture('image', req, slug);
  }
  @Get('channels/:slug/banner')
  channelBanner(@Req() req: Request, @Res() res: Response, @Param('slug') slug: string) {
    return this.servePicture('banner', req, res, slug);
  }
  /** Raw image body (WebP, JPEG or PNG), cropped to 4:1 in the browser beforehand. */
  @Put('channels/:slug/banner')
  @ApiConsumes('image/webp', 'image/jpeg', 'image/png')
  uploadChannelBanner(@Req() req: Request, @Param('slug') slug: string) {
    return this.uploadPicture('banner', req, slug);
  }
  @Delete('channels/:slug/banner')
  removeChannelBanner(@Req() req: Request, @Param('slug') slug: string) {
    return this.removePicture('banner', req, slug);
  }

  /**
   * The founder (or app moderation) dissolves a community with all its threads. The short name
   * must be typed again as confirmation.
   */
  @Delete('channels/:slug')
  @HttpCode(204)
  async deleteChannel(@Req() req: Request, @Param('slug') slug: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (channel.official)
      throw new ForbiddenException('Offizielle Communities lassen sich nicht löschen.');
    const global = session.roles.some(
      (role) => role === 'admin' || role === 'moderator' || role === 'community_expert',
    );
    if (!global && (await this.forum.role(channel.id, session.userId)) !== 'OWNER')
      throw new ForbiddenException(
        'Nur die Gründerin oder der Gründer kann die Community löschen.',
      );
    const parsed = channelDeleteInput.safeParse(body);
    if (!parsed.success || parsed.data.confirm !== channel.slug)
      throw new BadRequestException('Bitte bestätige mit dem Kurznamen der Community.');
    await this.db.$transaction([
      this.db.community.delete({ where: { id: channel.id } }),
      this.db.auditEvent.create({
        data: { userId: session.userId, action: 'community.deleted:' + channel.slug },
      }),
    ]);
  }
}
