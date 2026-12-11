import { createHash, randomBytes } from 'node:crypto';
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
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import {
  PARTY_INVITEES_MAX,
  inviteAnswerInput,
  partyInput,
  partyListInput,
  partyMailInput,
  partyResponseInput,
  partyUpdateInput,
  type Locale,
  type PartyInviteView,
  type PartyResponse,
  type PartyVote,
  type WatchPartyItem,
  type WatchPartyPage,
} from '@filmary/contracts';
import { mediaCard, mediaInclude } from '@filmary/metadata';
import { CACHE, DB, ENV, type Environment, type PrismaClient } from '../platform.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { SessionlessWrite } from '../auth/session-write.guard.js';
import { CatalogModule, CatalogService } from '../catalog/catalog.module.js';
import { buildCalendar, icalLabels } from '../calendar/ical.js';
import { requestLanguage, requestLocale } from '../i18n.js';
import { renderPartyInviteMail } from '../notifications/mail.js';
import {
  NotificationsModule,
  NotificationsService,
  settingsOf,
} from '../notifications/notifications.module.js';
import { friendshipKey, refSelect, toRef } from '../users/access.js';
import { assertCanPublish } from '../users/sanctions.js';

/** A party stays "upcoming" for a few hours after it started. */
const RUNNING_MS = 4 * 3600_000;
const AHEAD_MS = 365 * 86_400_000;
type PartyEvent = 'INVITE' | 'RESPONSE' | 'CHANGED' | 'CANCELLED' | 'PROPOSAL' | 'VOTE';
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const newToken = () => randomBytes(32).toString('base64url');
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
/** New answers on a shared link per address and hour; personal e-mail links per host and day. */
const LINK_ANSWERS_PER_HOUR = 10;
const MAILS_PER_DAY = 30;

const partyInclude = (language: string) =>
  ({
    host: { select: refSelect },
    media: { include: mediaInclude(language) },
    guests: {
      orderBy: { userId: 'asc' as const },
      include: { user: { select: refSelect } },
    },
    options: { orderBy: { startsAt: 'asc' as const } },
    invitees: { orderBy: { createdAt: 'asc' as const } },
  }) as const;

/** Stored poll votes, limited to the options that still exist. */
function votesOf(value: unknown, optionIds: Set<string>): Record<string, PartyVote> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(
      (entry): entry is [string, PartyVote] =>
        optionIds.has(entry[0]) &&
        (entry[1] === 'YES' || entry[1] === 'MAYBE' || entry[1] === 'NO'),
    ),
  );
}
const sameVotes = (a: Record<string, PartyVote>, b: Record<string, PartyVote>) =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(a).every(([key, value]) => b[key] === value);

type Answerable = {
  response: string;
  proposedAt: Date | null;
  votes: unknown;
};
type AnswerInput = {
  response?: PartyResponse;
  proposedAt?: string | null;
  votes?: Record<string, PartyVote>;
};

/**
 * Watch nights between friends. Only the host and the invited guests ever see a party in the app;
 * guests must be accepted friends of the host, and blocks remove people from each other's view.
 * People without an account answer through a shared link or a personal e-mail link.
 */
@Injectable()
export class PartiesService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Environment,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  private startsAt(value: string) {
    const date = new Date(value);
    const now = Date.now();
    if (Number.isNaN(date.getTime()) || date.getTime() < now - 5 * 60_000)
      throw new BadRequestException('Wähle einen Zeitpunkt in der Zukunft.');
    if (date.getTime() > now + AHEAD_MS)
      throw new BadRequestException(
        'Watch-Abende lassen sich höchstens ein Jahr im Voraus planen.',
      );
    return date;
  }
  /** Counter in Redis that expires after `seconds`; returns the new value. */
  private async bump(key: string, seconds: number, by = 1) {
    return Number(
      await this.redis.eval(
        "local n=redis.call('INCRBY',KEYS[1],ARGV[1]); if n==tonumber(ARGV[1]) then redis.call('EXPIRE',KEYS[1],ARGV[2]) end; return n",
        1,
        key,
        String(by),
        String(seconds),
      ),
    );
  }
  /** Accepted, unblocked friends among the usernames. */
  private async friends(hostId: string, usernames: string[]) {
    if (!usernames.length) return [];
    const users = await this.db.user.findMany({
      where: { username: { in: usernames }, id: { not: hostId } },
      select: { id: true },
    });
    const ids = users.map((user) => user.id);
    const [friendships, blocks] = await Promise.all([
      this.db.friendship.findMany({
        where: {
          pairKey: { in: ids.map((id) => friendshipKey(hostId, id)) },
          acceptedAt: { not: null },
        },
        select: { pairKey: true },
      }),
      this.db.block.findMany({
        where: {
          OR: [
            { blockerId: hostId, blockedId: { in: ids } },
            { blockedId: hostId, blockerId: { in: ids } },
          ],
        },
        select: { blockerId: true, blockedId: true },
      }),
    ]);
    const accepted = new Set(friendships.map((row) => row.pairKey));
    const blocked = new Set(blocks.flatMap((row) => [row.blockerId, row.blockedId]));
    return ids.filter((id) => accepted.has(friendshipKey(hostId, id)) && !blocked.has(id));
  }
  /** In-app notices for the given people, respecting their WATCH_PARTY setting. */
  private async notify(
    userIds: string[],
    actorId: string,
    party: { id: string; mediaId: string },
    event: PartyEvent,
    response?: string,
  ) {
    const targets = userIds.filter((id) => id !== actorId);
    if (!targets.length) return;
    const users = await this.db.user.findMany({
      where: { id: { in: targets } },
      select: { id: true, notificationSettings: true },
    });
    const receivers = users.filter((user) => settingsOf(user.notificationSettings).WATCH_PARTY.app);
    if (receivers.length)
      await this.db.notification.createMany({
        data: receivers.map((user) => ({
          userId: user.id,
          actorId,
          type: 'WATCH_PARTY' as const,
          mediaId: party.mediaId,
          partyId: party.id,
          partyEvent: event,
          partyResponse: response ?? null,
        })),
      });
  }
  /** Tells the host what someone without an account did; the notice carries their name. */
  private async notifyHostOfGuest(
    party: { id: string; mediaId: string; hostId: string },
    event: PartyEvent,
    name: string,
    response?: string,
  ) {
    const host = await this.db.user.findUnique({
      where: { id: party.hostId },
      select: { notificationSettings: true },
    });
    if (!host || !settingsOf(host.notificationSettings).WATCH_PARTY.app) return;
    await this.db.notification.create({
      data: {
        userId: party.hostId,
        actorId: null,
        type: 'WATCH_PARTY',
        mediaId: party.mediaId,
        partyId: party.id,
        partyEvent: event,
        partyResponse: response ?? null,
        message: name,
      },
    });
  }
  private async load(id: string, language: string) {
    if (!z.uuid().safeParse(id).success) throw new NotFoundException('Watch-Abend nicht gefunden.');
    const party = await this.db.watchParty.findUnique({
      where: { id },
      include: partyInclude(language),
    });
    if (!party) throw new NotFoundException('Watch-Abend nicht gefunden.');
    return party;
  }
  private async out(
    parties: Awaited<ReturnType<PartiesService['load']>>[],
    viewerId: string,
    language: string,
  ): Promise<WatchPartyItem[]> {
    const [names, blocks] = await Promise.all([
      this.catalog.genreLookup(language),
      this.db.block.findMany({
        where: { OR: [{ blockerId: viewerId }, { blockedId: viewerId }] },
        select: { blockerId: true, blockedId: true },
      }),
    ]);
    const blocked = new Set(blocks.flatMap((row) => [row.blockerId, row.blockedId]));
    return parties
      .filter((party) => party.hostId === viewerId || !blocked.has(party.hostId))
      .map((party) => {
        const isHost = party.hostId === viewerId;
        const optionIds = new Set(party.options.map((option) => option.id));
        const own = party.guests.find((guest) => guest.userId === viewerId);
        const guests = party.guests.filter(
          (guest) => guest.userId === viewerId || !blocked.has(guest.userId),
        );
        const ownVotes = own ? votesOf(own.votes, optionIds) : {};
        return {
          id: party.id,
          media: mediaCard(party.media, names),
          host: toRef(party.host),
          kind: party.kind === 'CINEMA' ? ('CINEMA' as const) : ('HOME' as const),
          startsAt: party.startsAt?.toISOString() ?? null,
          location: party.location,
          note: party.note,
          cancelled: !!party.cancelledAt,
          isHost,
          myResponse: isHost ? null : ((own?.response ?? 'PENDING') as PartyResponse),
          myProposal: own?.proposedAt?.toISOString() ?? null,
          guests: guests.map((guest) => ({
            user: toRef(guest.user),
            response: guest.response as PartyResponse,
            proposedAt: guest.proposedAt?.toISOString() ?? null,
          })),
          guestNames: party.guestNames,
          options: party.options.map((option) => ({
            id: option.id,
            startsAt: option.startsAt.toISOString(),
            mine: ownVotes[option.id] ?? null,
            votes: [
              ...guests.flatMap((guest) => {
                const response = votesOf(guest.votes, optionIds)[option.id];
                if (!response) return [];
                const ref = toRef(guest.user);
                return [{ name: ref.displayName, avatarUrl: ref.avatarUrl, response }];
              }),
              ...party.invitees.flatMap((invitee) => {
                const response = votesOf(invitee.votes, optionIds)[option.id];
                return response ? [{ name: invitee.name, avatarUrl: null, response }] : [];
              }),
            ],
          })),
          invitees: party.invitees.map((invitee) => ({
            id: invitee.id,
            name: invitee.name,
            response: invitee.response as PartyResponse,
            proposedAt: invitee.proposedAt?.toISOString() ?? null,
            viaMail: invitee.viaMail,
          })),
          inviteUrl:
            isHost && party.inviteToken
              ? this.env.APP_ORIGIN + '/invite/' + party.inviteToken
              : null,
          canMail: isHost && this.notifications.mailAvailable,
        };
      });
  }
  private visibleTo(party: { hostId: string; guests: { userId: string }[] }, viewerId: string) {
    return party.hostId === viewerId || party.guests.some((guest) => guest.userId === viewerId);
  }
  /**
   * Applies an answer, a date suggestion and/or poll votes to a guest (with or without an
   * account). Returns the changed columns and what is worth telling the host.
   */
  private answer(
    party: { startsAt: Date | null; options: { id: string; startsAt: Date }[] },
    current: Answerable,
    input: AnswerInput,
  ) {
    const { response, proposedAt, votes } = input;
    const optionIds = new Set(party.options.map((option) => option.id));
    if (votes) {
      if (party.startsAt || !party.options.length)
        throw new BadRequestException('Für diese Einladung läuft keine Terminumfrage.');
      if (Object.keys(votes).some((id) => !optionIds.has(id)))
        throw new BadRequestException('Diesen Termin gibt es in der Umfrage nicht.');
    }
    const proposal =
      proposedAt === undefined ? undefined : proposedAt === null ? null : this.startsAt(proposedAt);
    if (proposal && party.startsAt && proposal.getTime() === party.startsAt.getTime())
      throw new BadRequestException('Das ist schon der geplante Termin.');
    const before = votesOf(current.votes, optionIds);
    const after = votes ? { ...before, ...votes } : before;
    const answered = response !== undefined && response !== current.response;
    const proposed =
      proposal !== undefined &&
      (proposal?.getTime() ?? null) !== (current.proposedAt?.getTime() ?? null);
    const voted = !sameVotes(before, after);
    return {
      data: {
        ...(answered ? { response, respondedAt: new Date() } : {}),
        ...(proposed ? { proposedAt: proposal } : {}),
        ...(voted ? { votes: after } : {}),
      },
      changed: answered || proposed || voted,
      // A new date suggestion is the most useful notice, then an answer, then a first vote.
      event: (proposed && proposal
        ? 'PROPOSAL'
        : answered
          ? 'RESPONSE'
          : voted && !Object.keys(before).length
            ? 'VOTE'
            : null) as PartyEvent | null,
      response,
    };
  }

  async list(viewerId: string, query: unknown, language: string): Promise<WatchPartyPage> {
    const parsed = partyListInput.safeParse(query);
    if (!parsed.success) throw new BadRequestException('Ungültige Abfrage.');
    const { scope, media } = parsed.data;
    const edge = new Date(Date.now() - RUNNING_MS);
    const parties = await this.db.watchParty.findMany({
      where: {
        AND: [
          { OR: [{ hostId: viewerId }, { guests: { some: { userId: viewerId } } }] },
          // Open suggestions and polls without a date count as upcoming.
          scope === 'upcoming'
            ? { OR: [{ startsAt: null }, { startsAt: { gte: edge } }], cancelledAt: null }
            : { startsAt: { lt: edge } },
        ],
        ...(media ? { mediaId: media } : {}),
      },
      orderBy: {
        startsAt:
          scope === 'upcoming' ? { sort: 'asc', nulls: 'first' } : { sort: 'desc', nulls: 'last' },
      },
      take: 50,
      include: partyInclude(language),
    });
    return { items: await this.out(parties, viewerId, language) };
  }
  /**
   * Own calendar: dated invitations in the range and all invitations without a date (open
   * suggestions and polls), as host or as a guest who has not declined. Cancelled ones drop out.
   */
  async calendar(viewerId: string, from: Date, to: Date, language: string) {
    const parties = await this.db.watchParty.findMany({
      where: {
        cancelledAt: null,
        AND: [
          {
            OR: [
              { hostId: viewerId },
              { guests: { some: { userId: viewerId, response: { not: 'NO' } } } },
            ],
          },
          { OR: [{ startsAt: null }, { startsAt: { gte: from, lte: to } }] },
        ],
      },
      orderBy: { startsAt: { sort: 'asc', nulls: 'first' } },
      take: 200,
      include: partyInclude(language),
    });
    return this.out(parties, viewerId, language);
  }
  async get(viewerId: string, id: string, language: string) {
    const party = await this.load(id, language);
    if (!this.visibleTo(party, viewerId))
      throw new NotFoundException('Watch-Abend nicht gefunden.');
    const [item] = await this.out([party], viewerId, language);
    if (!item) throw new NotFoundException('Watch-Abend nicht gefunden.');
    return item;
  }
  async create(hostId: string, body: unknown, language: string) {
    const parsed = partyInput.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException(
        parsed.error.issues.some((issue) => issue.path[0] === 'options')
          ? 'Eine Terminumfrage braucht zwei bis sechs verschiedene Termine.'
          : 'Bitte wähle einen Titel und mindestens eine Person.',
      );
    await assertCanPublish(this.db, hostId);
    const { mediaId, location, note, guests, guestNames, kind, link } = parsed.data;
    const startsAt = parsed.data.startsAt ? this.startsAt(parsed.data.startsAt) : null;
    const options = (parsed.data.options ?? []).map((value) => this.startsAt(value));
    if (!(await this.db.media.findUnique({ where: { id: mediaId }, select: { id: true } })))
      throw new NotFoundException('Titel nicht gefunden.');
    if ((await this.bump('party:' + hostId, 86_400)) > 20)
      throw new HttpException('Du hast heute schon viele Watch-Abende geplant.', 429);
    const ids = await this.friends(hostId, guests);
    // Accounts can only be invited as friends; names and the shared link are always fine.
    if (!ids.length && !guestNames.length && !link)
      throw new BadRequestException('Einladen kannst du nur Freundinnen und Freunde.');
    const party = await this.db.watchParty.create({
      data: {
        hostId,
        mediaId,
        startsAt,
        kind,
        guestNames,
        location,
        note,
        inviteToken: link ? newToken() : null,
        guests: { create: ids.map((userId) => ({ userId })) },
        options: { create: options.map((date) => ({ startsAt: date })) },
      },
      select: { id: true, mediaId: true },
    });
    await this.notify(ids, hostId, party, 'INVITE');
    return this.get(hostId, party.id, language);
  }
  async update(hostId: string, id: string, body: unknown, language: string) {
    const parsed = partyUpdateInput.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException(
        parsed.error.issues.some((issue) => issue.path[0] === 'options')
          ? 'Eine Terminumfrage braucht zwei bis sechs verschiedene Termine.'
          : 'Ungültige Änderung.',
      );
    const party = await this.load(id, language);
    if (party.hostId !== hostId)
      throw new ForbiddenException('Nur wer eingeladen hat, kann den Abend ändern.');
    if (party.cancelledAt) throw new BadRequestException('Dieser Watch-Abend ist abgesagt.');
    const {
      startsAt,
      location,
      note,
      addGuests,
      removeGuests,
      guestNames,
      kind,
      options,
      link,
      removeInvitees,
    } = parsed.data;
    const nextStart =
      startsAt === undefined ? undefined : startsAt === null ? null : this.startsAt(startsAt);
    const finalStart = nextStart === undefined ? party.startsAt : nextStart;
    if (options?.length && finalStart)
      throw new BadRequestException('Eine Terminumfrage gibt es nur ohne festen Termin.');
    const present = new Set(party.guests.map((guest) => guest.userId));
    const added = (await this.friends(hostId, addGuests ?? [])).filter((id) => !present.has(id));
    const removed = removeGuests?.length
      ? party.guests
          .filter((guest) => removeGuests.includes(guest.user.username))
          .map((guest) => guest.userId)
      : [];
    const droppedInvitees = removeInvitees?.length
      ? party.invitees
          .filter((invitee) => removeInvitees.includes(invitee.id))
          .map((invitee) => invitee.id)
      : [];
    const names = guestNames ?? party.guestNames;
    const linkOn = link === undefined ? !!party.inviteToken : link !== 'off';
    if (
      party.guests.length +
        added.length -
        removed.length +
        names.length +
        party.invitees.length -
        droppedInvitees.length +
        (linkOn ? 1 : 0) <
      1
    )
      throw new BadRequestException('Ein Watch-Abend braucht mindestens einen Gast.');
    const timeChanged =
      nextStart !== undefined &&
      (nextStart?.getTime() ?? null) !== (party.startsAt?.getTime() ?? null);
    // Fixing a date closes a poll; the votes for that date become the answers.
    const closesPoll = timeChanged && !!nextStart && party.options.length > 0;
    const chosen = closesPoll
      ? party.options.find((option) => option.startsAt.getTime() === nextStart.getTime())
      : undefined;
    const optionIds = new Set(party.options.map((option) => option.id));
    const nextOptions = options?.map((value) => this.startsAt(value));
    const keptTimes = new Set(nextOptions?.map((date) => date.getTime()));
    const dropOptions = nextOptions
      ? party.options.filter((option) => !keptTimes.has(option.startsAt.getTime()))
      : [];
    const newOptions = nextOptions
      ? nextOptions.filter(
          (date) => !party.options.some((option) => option.startsAt.getTime() === date.getTime()),
        )
      : [];
    const optionsChanged = dropOptions.length > 0 || newOptions.length > 0;
    const inviteToken =
      link === 'renew' || (link === 'on' && !party.inviteToken)
        ? newToken()
        : link === 'off'
          ? null
          : undefined;
    const now = new Date();
    await this.db.$transaction([
      this.db.watchParty.update({
        where: { id },
        data: {
          // A new start time earns a new reminder.
          ...(timeChanged ? { startsAt: nextStart, remindedAt: null } : {}),
          ...(kind !== undefined ? { kind } : {}),
          ...(guestNames !== undefined ? { guestNames } : {}),
          ...(location !== undefined ? { location } : {}),
          ...(note !== undefined ? { note } : {}),
          ...(inviteToken !== undefined ? { inviteToken } : {}),
        },
      }),
      ...(chosen
        ? [
            ...party.guests.flatMap((guest) => {
              const vote = votesOf(guest.votes, optionIds)[chosen.id];
              return vote
                ? [
                    this.db.watchPartyGuest.update({
                      where: { partyId_userId: { partyId: id, userId: guest.userId } },
                      data: { response: vote, respondedAt: now },
                    }),
                  ]
                : [];
            }),
            ...party.invitees.flatMap((invitee) => {
              const vote = votesOf(invitee.votes, optionIds)[chosen.id];
              return vote
                ? [
                    this.db.watchPartyInvitee.update({
                      where: { id: invitee.id },
                      data: { response: vote, respondedAt: now },
                    }),
                  ]
                : [];
            }),
          ]
        : []),
      // Whoever suggested the date the host now took is in; all other suggestions are settled.
      ...(timeChanged && nextStart
        ? [
            this.db.watchPartyGuest.updateMany({
              where: { partyId: id, proposedAt: nextStart },
              data: { response: 'YES', respondedAt: now },
            }),
            this.db.watchPartyInvitee.updateMany({
              where: { partyId: id, proposedAt: nextStart },
              data: { response: 'YES', respondedAt: now },
            }),
          ]
        : []),
      ...(timeChanged
        ? [
            this.db.watchPartyGuest.updateMany({
              where: { partyId: id, proposedAt: { not: null } },
              data: { proposedAt: null },
            }),
            this.db.watchPartyInvitee.updateMany({
              where: { partyId: id, proposedAt: { not: null } },
              data: { proposedAt: null },
            }),
          ]
        : []),
      ...(closesPoll
        ? [
            this.db.watchPartyOption.deleteMany({ where: { partyId: id } }),
            this.db.watchPartyGuest.updateMany({ where: { partyId: id }, data: { votes: {} } }),
            this.db.watchPartyInvitee.updateMany({ where: { partyId: id }, data: { votes: {} } }),
          ]
        : []),
      ...(dropOptions.length
        ? [
            this.db.watchPartyOption.deleteMany({
              where: { id: { in: dropOptions.map((option) => option.id) } },
            }),
          ]
        : []),
      ...(newOptions.length
        ? [
            this.db.watchPartyOption.createMany({
              data: newOptions.map((date) => ({ partyId: id, startsAt: date })),
              skipDuplicates: true,
            }),
          ]
        : []),
      ...(added.length
        ? [
            this.db.watchPartyGuest.createMany({
              data: added.map((userId) => ({ partyId: id, userId })),
            }),
          ]
        : []),
      ...(removed.length
        ? [this.db.watchPartyGuest.deleteMany({ where: { partyId: id, userId: { in: removed } } })]
        : []),
      ...(droppedInvitees.length
        ? [
            this.db.watchPartyInvitee.deleteMany({
              where: { partyId: id, id: { in: droppedInvitees } },
            }),
          ]
        : []),
    ]);
    const placeChanged =
      (location !== undefined && location !== party.location) ||
      (kind !== undefined && kind !== party.kind);
    if (timeChanged || placeChanged || optionsChanged) {
      // Everyone still coming (or undecided) hears about a new time, place or new poll dates.
      const informed = party.guests
        .filter((guest) => guest.response !== 'NO' && !removed.includes(guest.userId))
        .map((guest) => guest.userId);
      await this.notify(informed, hostId, party, 'CHANGED');
    }
    await this.notify(added, hostId, party, 'INVITE');
    return this.get(hostId, id, language);
  }
  async respond(userId: string, id: string, body: unknown, language: string) {
    const parsed = partyResponseInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Antwort.');
    const party = await this.load(id, language);
    const guest = party.guests.find((row) => row.userId === userId);
    if (!guest) throw new NotFoundException('Watch-Abend nicht gefunden.');
    if (party.cancelledAt) throw new BadRequestException('Dieser Watch-Abend ist abgesagt.');
    const result = this.answer(party, guest, parsed.data);
    if (result.changed) {
      await this.db.watchPartyGuest.update({
        where: { partyId_userId: { partyId: id, userId } },
        data: result.data,
      });
      if (result.event)
        await this.notify(
          [party.hostId],
          userId,
          party,
          result.event,
          result.event === 'RESPONSE' ? result.response : undefined,
        );
    }
    return this.get(userId, id, language);
  }
  async cancel(hostId: string, id: string, language: string) {
    const party = await this.load(id, language);
    if (party.hostId !== hostId)
      throw new ForbiddenException('Nur wer eingeladen hat, kann den Abend absagen.');
    if (!party.cancelledAt) {
      await this.db.watchParty.update({ where: { id }, data: { cancelledAt: new Date() } });
      await this.notify(
        party.guests.filter((guest) => guest.response !== 'NO').map((guest) => guest.userId),
        hostId,
        party,
        'CANCELLED',
      );
    }
    return this.get(hostId, id, language);
  }
  /**
   * Host: personal links by e-mail for people without an account. The addresses are only used
   * to queue the mails; Filmary keeps the name and a hash of each link.
   */
  async mail(hostId: string, id: string, body: unknown, locale: Locale, language: string) {
    const parsed = partyMailInput.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException('Bitte gib zu jeder Person einen Namen und eine E-Mail an.');
    const party = await this.load(id, language);
    if (party.hostId !== hostId)
      throw new ForbiddenException('Nur wer eingeladen hat, kann weitere Personen einladen.');
    if (party.cancelledAt) throw new BadRequestException('Dieser Watch-Abend ist abgesagt.');
    if (party.startsAt && party.startsAt.getTime() < Date.now() - RUNNING_MS)
      throw new BadRequestException('Dieser Watch-Abend ist vorbei.');
    if (!this.notifications.mailAvailable)
      throw new ServiceUnavailableException(
        'Der E-Mail-Versand ist auf diesem Server nicht eingerichtet.',
      );
    await assertCanPublish(this.db, hostId);
    const seen = new Set<string>();
    const invites = parsed.data.invites.filter((invite) => {
      const key = invite.email.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (party.invitees.length + invites.length > PARTY_INVITEES_MAX)
      throw new BadRequestException('So viele Gäste ohne Konto passen nicht in eine Einladung.');
    if ((await this.bump('party-mail:' + hostId, 86_400, invites.length)) > MAILS_PER_DAY)
      throw new HttpException('Du hast heute schon viele Einladungen per E-Mail verschickt.', 429);
    const host = await this.db.user.findUnique({
      where: { id: hostId },
      select: { displayName: true, timezone: true },
    });
    const when = party.startsAt
      ? new Intl.DateTimeFormat(locale, {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          hour: '2-digit',
          minute: '2-digit',
          timeZone: host?.timezone || 'Europe/Berlin',
          timeZoneName: 'short',
        }).format(party.startsAt)
      : null;
    const title = party.media.translations?.[0]?.title || party.media.title;
    for (const invite of invites) {
      const token = newToken();
      const invitee = await this.db.watchPartyInvitee.create({
        data: { partyId: id, name: invite.name, tokenHash: hashToken(token), viaMail: true },
        select: { id: true },
      });
      await this.notifications.queueInviteMail({
        ...renderPartyInviteMail({
          to: invite.email,
          locale,
          host: host?.displayName ?? '',
          title,
          cinema: party.kind === 'CINEMA',
          when,
          poll: party.options.length > 0,
          link: this.env.APP_ORIGIN + '/invite/' + token,
        }),
        inviteeId: invitee.id,
      });
    }
    return this.get(hostId, id, language);
  }

  /** The party behind a shared link or a personal link (then with that link guest). */
  private async resolve(token: string, language: string) {
    if (!TOKEN.test(token)) throw new NotFoundException('Einladung nicht gefunden.');
    const shared = await this.db.watchParty.findUnique({
      where: { inviteToken: token },
      include: partyInclude(language),
    });
    if (shared) return { party: shared, invitee: null };
    const personal = await this.db.watchPartyInvitee.findUnique({
      where: { tokenHash: hashToken(token) },
      select: { id: true, partyId: true },
    });
    if (!personal) throw new NotFoundException('Einladung nicht gefunden.');
    const party = await this.load(personal.partyId, language);
    const invitee = party.invitees.find((row) => row.id === personal.id);
    if (!invitee) throw new NotFoundException('Einladung nicht gefunden.');
    return { party, invitee };
  }
  /** What a link shows: no names of other guests, only how many answered what. */
  async inviteView(
    token: string,
    viewerId: string | null,
    language: string,
  ): Promise<PartyInviteView> {
    const { party, invitee } = await this.resolve(token, language);
    const names = await this.catalog.genreLookup(language);
    const optionIds = new Set(party.options.map((option) => option.id));
    const everyone: Answerable[] = [...party.guests, ...party.invitees];
    const counts: Record<PartyResponse, number> = { PENDING: 0, YES: 0, MAYBE: 0, NO: 0 };
    for (const person of everyone) {
      const response = person.response as PartyResponse;
      if (response in counts) counts[response] += 1;
    }
    const host = toRef(party.host);
    return {
      media: mediaCard(party.media, names),
      host: { displayName: host.displayName, avatarUrl: host.avatarUrl },
      kind: party.kind === 'CINEMA' ? 'CINEMA' : 'HOME',
      startsAt: party.startsAt?.toISOString() ?? null,
      location: party.location,
      note: party.note,
      cancelled: !!party.cancelledAt,
      past: !!party.startsAt && party.startsAt.getTime() < Date.now() - RUNNING_MS,
      counts,
      options: party.options.map((option) => {
        const tally = { yes: 0, maybe: 0, no: 0 };
        for (const person of everyone) {
          const vote = votesOf(person.votes, optionIds)[option.id];
          if (vote) tally[vote.toLowerCase() as 'yes' | 'maybe' | 'no'] += 1;
        }
        return { id: option.id, startsAt: option.startsAt.toISOString(), ...tally };
      }),
      me: invitee
        ? {
            name: invitee.name,
            response: invitee.response as PartyResponse,
            proposedAt: invitee.proposedAt?.toISOString() ?? null,
            votes: votesOf(invitee.votes, optionIds),
          }
        : null,
      viewer: !viewerId
        ? null
        : viewerId === party.hostId
          ? 'HOST'
          : party.guests.some((guest) => guest.userId === viewerId)
            ? 'GUEST'
            : null,
    };
  }
  /**
   * An answer via a link. On the shared link it adds the person by name and hands out a personal
   * link (returned once) to change the answer later; on a personal link it updates that guest.
   */
  async inviteAnswer(
    token: string,
    body: unknown,
    address: string,
    viewerId: string | null,
    language: string,
  ): Promise<PartyInviteView> {
    const parsed = inviteAnswerInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Antwort.');
    const { party, invitee } = await this.resolve(token, language);
    if (party.cancelledAt) throw new BadRequestException('Diese Einladung wurde abgesagt.');
    if (party.startsAt && party.startsAt.getTime() < Date.now() - RUNNING_MS)
      throw new BadRequestException('Diese Einladung ist vorbei.');
    const { name, ...input } = parsed.data;
    if (!invitee) {
      if (!name) throw new BadRequestException('Bitte gib deinen Namen an.');
      if (party.invitees.length >= PARTY_INVITEES_MAX)
        throw new BadRequestException('Über diesen Link haben schon sehr viele geantwortet.');
      if ((await this.bump('party-link:' + address, 3600)) > LINK_ANSWERS_PER_HOUR)
        throw new HttpException('Zu viele Antworten. Bitte versuch es später noch einmal.', 429);
      const result = this.answer(
        party,
        { response: 'PENDING', proposedAt: null, votes: {} },
        input,
      );
      const personal = newToken();
      await this.db.watchPartyInvitee.create({
        data: { partyId: party.id, name, tokenHash: hashToken(personal), ...result.data },
      });
      await this.notifyHostOfGuest(
        party,
        result.event ?? 'RESPONSE',
        name,
        result.event === 'RESPONSE' ? result.response : undefined,
      );
      return { ...(await this.inviteView(personal, viewerId, language)), personalToken: personal };
    }
    const result = this.answer(party, invitee, input);
    const renamed = name !== undefined && name !== invitee.name;
    if (result.changed || renamed)
      await this.db.watchPartyInvitee.update({
        where: { id: invitee.id },
        data: { ...result.data, ...(renamed ? { name } : {}) },
      });
    if (result.event)
      await this.notifyHostOfGuest(
        party,
        result.event,
        name ?? invitee.name,
        result.event === 'RESPONSE' ? result.response : undefined,
      );
    return this.inviteView(token, viewerId, language);
  }
  /** A single calendar entry for a dated invitation, for people without an account. */
  async inviteIcs(token: string, locale: Locale, language: string) {
    const { party } = await this.resolve(token, language);
    if (!party.startsAt || party.cancelledAt) return null;
    const text = icalLabels(locale);
    const title = party.media.translations?.[0]?.title || party.media.title;
    return buildCalendar(
      [
        {
          uid: 'party-' + party.id + '@filmary',
          summary:
            (party.kind === 'CINEMA' ? text.cinemaVisit : text.party) +
            ': ' +
            title +
            (party.location ? ' · ' + party.location : ''),
          description: [text.partyHost.replace('{name}', party.host.displayName), party.note]
            .filter(Boolean)
            .join('\n'),
          url: this.env.APP_ORIGIN + '/invite/' + token,
          start: party.startsAt,
          minutes: party.media.runtimeMinutes ?? 120,
        },
      ],
      locale,
    );
  }
}

@ApiTags('Watch nights')
@ApiCookieAuth()
@Controller('parties')
class PartiesController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(PartiesService) private readonly parties: PartiesService,
  ) {}
  /** Own watch nights as host or guest: upcoming (default) or past; `media` narrows. */
  @Get() async list(@Req() req: Request, @Query() query: unknown): Promise<WatchPartyPage> {
    const { userId } = await this.auth.require(req);
    return this.parties.list(userId, query, requestLanguage(req));
  }
  @Get(':id') async get(@Req() req: Request, @Param('id') id: string): Promise<WatchPartyItem> {
    const { userId } = await this.auth.require(req);
    return this.parties.get(userId, id, requestLanguage(req));
  }
  /** Invites friends (and people by name) to watch a title: one date, a poll or no date yet. */
  @Post()
  @ApiBody({
    schema: {
      type: 'object',
      required: ['mediaId'],
      properties: {
        mediaId: { type: 'string', format: 'uuid' },
        startsAt: { type: 'string', format: 'date-time', nullable: true },
        options: {
          type: 'array',
          items: { type: 'string', format: 'date-time' },
          minItems: 2,
          maxItems: 6,
        },
        kind: { type: 'string', enum: ['HOME', 'CINEMA'] },
        location: { type: 'string', maxLength: 120 },
        note: { type: 'string', maxLength: 500 },
        guests: { type: 'array', items: { type: 'string' }, maxItems: 20 },
        guestNames: { type: 'array', items: { type: 'string', maxLength: 40 }, maxItems: 20 },
        link: { type: 'boolean' },
      },
    },
  })
  async create(@Req() req: Request, @Body() body: unknown): Promise<WatchPartyItem> {
    const { userId } = await this.auth.require(req);
    return this.parties.create(userId, body, requestLanguage(req));
  }
  /** Host: new time, poll dates, place or note, more or fewer guests, the shared link. */
  @Patch(':id')
  @ApiBody({ schema: { type: 'object' } })
  async update(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.parties.update(userId, id, body, requestLanguage(req));
  }
  /** Guest: yes, maybe or no, a suggestion for another date (null withdraws it), poll votes. */
  @Post(':id/response')
  @HttpCode(200)
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        response: { type: 'string', enum: ['YES', 'MAYBE', 'NO'] },
        proposedAt: { type: 'string', format: 'date-time', nullable: true },
        votes: {
          type: 'object',
          additionalProperties: { type: 'string', enum: ['YES', 'MAYBE', 'NO'] },
        },
      },
    },
  })
  async respond(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.parties.respond(userId, id, body, requestLanguage(req));
  }
  /** Host: personal links by e-mail for people without an account (needs SMTP). */
  @Post(':id/mail')
  @HttpCode(200)
  @ApiBody({
    schema: {
      type: 'object',
      required: ['invites'],
      properties: {
        invites: {
          type: 'array',
          maxItems: 10,
          items: {
            type: 'object',
            properties: { name: { type: 'string' }, email: { type: 'string', format: 'email' } },
          },
        },
      },
    },
  })
  async mail(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.parties.mail(userId, id, body, requestLocale(req), requestLanguage(req));
  }
  /** Host: calls the night off; guests are told. */
  @Post(':id/cancel')
  @HttpCode(200)
  async cancel(@Req() req: Request, @Param('id') id: string) {
    const { userId } = await this.auth.require(req);
    return this.parties.cancel(userId, id, requestLanguage(req));
  }
}

/**
 * Invitation links for people without an account. The token in the path is the only key; it
 * opens exactly one invitation and never anything else of the host.
 */
@ApiTags('Watch nights')
@Controller('invites')
class InvitesController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(PartiesService) private readonly parties: PartiesService,
    @Inject(ENV) private readonly env: Environment,
  ) {}
  @Get(':token')
  @Header('cache-control', 'no-store')
  @Header('x-robots-tag', 'noindex')
  async view(@Req() req: Request, @Param('token') token: string): Promise<PartyInviteView> {
    const session = await this.auth.session(req);
    return this.parties.inviteView(token, session?.userId ?? null, requestLanguage(req));
  }
  /** Answer, date suggestion and/or poll votes; the shared link needs a name. */
  @SessionlessWrite()
  @Post(':token/response')
  @HttpCode(200)
  @Header('cache-control', 'no-store')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string', maxLength: 40 },
        response: { type: 'string', enum: ['YES', 'MAYBE', 'NO'] },
        proposedAt: { type: 'string', format: 'date-time', nullable: true },
        votes: { type: 'object' },
      },
    },
  })
  async answer(
    @Req() req: Request,
    @Param('token') token: string,
    @Body() body: unknown,
  ): Promise<PartyInviteView> {
    // No session to protect, but answers only come from Filmary's own page.
    if (req.get('origin') !== this.env.APP_ORIGIN)
      throw new ForbiddenException('Ungültige Herkunft.');
    const session = await this.auth.session(req);
    return this.parties.inviteAnswer(
      token,
      body,
      req.ip ?? 'unknown',
      session?.userId ?? null,
      requestLanguage(req),
    );
  }
  /** One calendar entry for a dated invitation. */
  @Get(':token/ics')
  async ics(@Req() req: Request, @Param('token') token: string, @Res() res: Response) {
    const body = await this.parties.inviteIcs(token, requestLocale(req), requestLanguage(req));
    if (!body) throw new NotFoundException('Für diese Einladung gibt es noch keinen Termin.');
    res
      .status(200)
      .set({
        'content-type': 'text/calendar; charset=utf-8',
        'content-disposition': 'attachment; filename="filmary-invitation.ics"',
        'cache-control': 'no-store',
        'x-robots-tag': 'noindex',
      })
      .send(body);
  }
}

@Module({
  imports: [AuthModule, CatalogModule, NotificationsModule],
  controllers: [PartiesController, InvitesController],
  providers: [PartiesService],
  exports: [PartiesService],
})
export class PartiesModule {}
