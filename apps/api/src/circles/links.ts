import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBody, ApiTags } from '@nestjs/swagger';
import { createHash, randomBytes } from 'node:crypto';
import type { Request } from 'express';
import type { Redis } from 'ioredis';
import {
  CIRCLE_GUESTS_MAX,
  circleGuestVoteInput,
  type CircleLinkView,
  type CircleVote,
} from '@taleshelf/contracts';
import { mediaCard, mediaInclude } from '@taleshelf/metadata';
import { CACHE, DB, ENV, type Environment, type PrismaClient } from '../platform.js';
import { SessionlessWrite } from '../auth/session-write.guard.js';
import { CatalogService } from '../catalog/catalog.module.js';
import { requestLanguage } from '../i18n.js';
import { imageSelect, imageUrl } from '../users/access.js';

const TOKEN = /^[A-Za-z0-9_-]{32,64}$/;
/** Votes through links per address and hour. */
const LINK_VOTES_PER_HOUR = 30;
export const newLinkToken = () => randomBytes(32).toString('base64url');
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const isVote = (value: string): value is CircleVote =>
  value === 'YES' || value === 'MAYBE' || value === 'NO';
const gone = () => new NotFoundException('Dieser Link gilt nicht mehr.');

/**
 * Voting by link (F04): people without an account, or friends outside the circle, vote on the
 * open candidates under a name. The link reveals the circle's name and titles, never members;
 * counts appear per title only after one's own vote, as for members.
 */
@Injectable()
export class CircleLinksService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {}

  /** The circle behind a shared link, or behind a guest's personal link (with that guest). */
  private async resolve(token: string) {
    if (!TOKEN.test(token)) throw gone();
    const now = new Date();
    const shared = await this.db.watchCircle.findFirst({
      where: { linkToken: token, linkExpiresAt: { gt: now } },
      select: { id: true },
    });
    if (shared) return { circleId: shared.id, guest: null };
    const guest = await this.db.watchCircleGuest.findUnique({
      where: { tokenHash: hashToken(token) },
      select: { id: true, name: true, circle: { select: { id: true, linkExpiresAt: true } } },
    });
    // A personal link works only while the circle's link does.
    if (!guest || !guest.circle.linkExpiresAt || guest.circle.linkExpiresAt <= now) throw gone();
    return { circleId: guest.circle.id, guest: { id: guest.id, name: guest.name } };
  }

  async view(token: string, language: string): Promise<CircleLinkView> {
    const { circleId, guest } = await this.resolve(token);
    return this.render(circleId, guest, language);
  }

  private async render(
    circleId: string,
    guest: { id: string; name: string } | null,
    language: string,
  ): Promise<CircleLinkView> {
    const circle = await this.db.watchCircle.findUnique({
      where: { id: circleId },
      select: {
        name: true,
        description: true,
        linkExpiresAt: true,
        linkBy: { select: { id: true, displayName: true, ...imageSelect } },
        members: { where: { joinedAt: { not: null } }, select: { userId: true } },
        candidates: {
          where: { doneAt: null },
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            note: true,
            media: { include: mediaInclude(language) },
            votes: { select: { userId: true, vote: true } },
            guestVotes: { select: { guestId: true, vote: true } },
          },
        },
      },
    });
    if (!circle?.linkExpiresAt) throw gone();
    const names = await this.catalog.genreLookup(language);
    const members = new Set(circle.members.map((row) => row.userId));
    return {
      circle: { name: circle.name, description: circle.description },
      sharedBy: {
        displayName: circle.linkBy?.displayName ?? '',
        avatarUrl: circle.linkBy
          ? imageUrl(circle.linkBy.id, circle.linkBy.images, 'AVATAR')
          : null,
      },
      expiresAt: circle.linkExpiresAt.toISOString(),
      guest: guest ? { name: guest.name } : null,
      candidates: circle.candidates.map((row) => {
        const mine = guest
          ? (row.guestVotes.find((vote) => vote.guestId === guest.id)?.vote ?? null)
          : null;
        const all = [
          ...row.votes.filter((vote) => members.has(vote.userId)).map((vote) => vote.vote),
          ...row.guestVotes.map((vote) => vote.vote),
        ].filter(isVote);
        return {
          id: row.id,
          media: mediaCard(row.media, names),
          note: row.note,
          myVote: mine && isVote(mine) ? mine : null,
          votes: mine
            ? {
                yes: all.filter((vote) => vote === 'YES').length,
                maybe: all.filter((vote) => vote === 'MAYBE').length,
                no: all.filter((vote) => vote === 'NO').length,
              }
            : null,
        };
      }),
    };
  }

  /**
   * Votes through a link. On the shared link the first vote adds the person by name and hands
   * out a personal link (returned once) to change the votes later.
   */
  async vote(token: string, body: unknown, address: string, language: string) {
    const parsed = circleGuestVoteInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Stimmen.');
    const { circleId, guest: known } = await this.resolve(token);
    const key = 'circle-link:' + address;
    const count = await this.redis.incr(key);
    if (count === 1) await this.redis.expire(key, 3600);
    if (count > LINK_VOTES_PER_HOUR)
      throw new HttpException('Zu viele Stimmen. Bitte versuch es später noch einmal.', 429);
    const open = new Set(
      (
        await this.db.watchCircleCandidate.findMany({
          where: { circleId, doneAt: null },
          select: { id: true },
        })
      ).map((row) => row.id),
    );
    const entries = Object.entries(parsed.data.votes).filter(([id]) => open.has(id));
    if (!entries.length && !known)
      throw new BadRequestException('Bitte stimme über mindestens einen Titel ab.');
    let guest = known;
    let personalToken: string | undefined;
    if (!guest) {
      const name = parsed.data.name;
      if (!name) throw new BadRequestException('Bitte gib deinen Namen an.');
      if ((await this.db.watchCircleGuest.count({ where: { circleId } })) >= CIRCLE_GUESTS_MAX)
        throw new BadRequestException('Über diesen Link haben schon sehr viele abgestimmt.');
      personalToken = newLinkToken();
      const created = await this.db.watchCircleGuest.create({
        data: { circleId, name, tokenHash: hashToken(personalToken) },
        select: { id: true, name: true },
      });
      guest = created;
    }
    const guestId = guest.id;
    await this.db.$transaction(
      entries.map(([candidateId, vote]) =>
        vote === null
          ? this.db.watchCircleGuestVote.deleteMany({ where: { candidateId, guestId } })
          : this.db.watchCircleGuestVote.upsert({
              where: { candidateId_guestId: { candidateId, guestId } },
              create: { candidateId, guestId, vote },
              update: { vote },
            }),
      ),
    );
    const view = await this.render(circleId, guest, language);
    return personalToken ? { ...view, personalToken } : view;
  }
}

@ApiTags('Watch circles')
@Controller('circle-links')
export class CircleLinksController {
  constructor(
    @Inject(CircleLinksService) private readonly links: CircleLinksService,
    @Inject(ENV) private readonly env: Environment,
  ) {}
  @Get(':token')
  @Header('cache-control', 'no-store')
  @Header('x-robots-tag', 'noindex')
  view(@Req() req: Request, @Param('token') token: string): Promise<CircleLinkView> {
    return this.links.view(token, requestLanguage(req));
  }
  /** Votes by name; the shared link needs a name and returns a personal link once. */
  @SessionlessWrite()
  @Post(':token/votes')
  @HttpCode(200)
  @Header('cache-control', 'no-store')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['votes'],
      properties: {
        name: { type: 'string', maxLength: 40 },
        votes: { type: 'object', additionalProperties: { type: 'string', nullable: true } },
      },
    },
  })
  vote(@Req() req: Request, @Param('token') token: string, @Body() body: unknown) {
    // No session to protect, but votes only come from Taleshelf's own page.
    if (req.get('origin') !== this.env.APP_ORIGIN)
      throw new ForbiddenException('Ungültige Herkunft.');
    return this.links.vote(token, body, req.ip ?? 'unknown', requestLanguage(req));
  }
}
