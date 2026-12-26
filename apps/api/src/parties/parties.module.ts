import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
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
  PARTY_GUESTS_MAX,
  PARTY_GUEST_OPTIONS_MAX,
  PARTY_INVITEES_MAX,
  PARTY_POLL_MAX,
  inviteAnswerInput,
  inviteMailActionInput,
  isLocale,
  partyInput,
  partyInviteeAccountInput,
  partyJoinInput,
  partyListInput,
  partyMailInput,
  partyResponseInput,
  partyUpdateInput,
  type InviteMailActionResult,
  type Locale,
  type PartyInviteView,
  type PartyResponse,
  type PartyVote,
  type WatchPartyItem,
  type WatchPartyPage,
} from '@taleshelf/contracts';
import { mediaCard, mediaInclude } from '@taleshelf/metadata';
import {
  CACHE,
  DB,
  ENV,
  LOG,
  type Environment,
  type Logger,
  type PrismaClient,
} from '../platform.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService, decrypt, encrypt } from '../auth/auth.service.js';
import { SessionlessWrite } from '../auth/session-write.guard.js';
import { CatalogModule, CatalogService } from '../catalog/catalog.module.js';
import { buildCalendar, icalLabels, partyTitle } from '../calendar/ical.js';
import { requestLanguage, requestLocale } from '../i18n.js';
import {
  maskEmail,
  renderPartyGuestMail,
  renderPartyInviteMail,
  type GuestMailKind,
} from '../notifications/mail.js';
import {
  NotificationsModule,
  NotificationsService,
  settingsOf,
} from '../notifications/notifications.module.js';
import { friendIdsAmong, refSelect, toRef } from '../users/access.js';
import { assertCanPublish } from '../users/sanctions.js';
import { costsView, inviteCostsView } from './cost-view.js';

/** A party stays "upcoming" for a few hours after it started. */
export const RUNNING_MS = 4 * 3600_000;
const AHEAD_MS = 365 * 86_400_000;
type PartyEvent =
  | 'INVITE'
  | 'RESPONSE'
  | 'CHANGED'
  | 'CANCELLED'
  | 'PROPOSAL'
  | 'VOTE'
  | 'OPTION'
  | 'PAYER'
  | 'COSTS'
  | 'PAID'
  | 'REMIND';
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const newToken = () => randomBytes(32).toString('base64url');
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
/** New answers on a shared link per address and hour; personal e-mail links per host and day. */
const LINK_ANSWERS_PER_HOUR = 10;
const MAILS_PER_DAY = 30;
/** Joining with an account through a link: per account and hour, and people per invitation. */
const LINK_JOINS_PER_HOUR = 30;
const PARTY_PEOPLE_MAX = PARTY_GUESTS_MAX + PARTY_INVITEES_MAX;
/** Link guests' own mails: confirmations per address and hour, per recipient and day. */
const GUEST_CONFIRMS_PER_HOUR = 5;
const GUEST_CONFIRMS_PER_ADDRESS = 3;
/** Link guests' reminder goes out an hour before; later than that it is not queued. */
const REMINDER_LEAD_MS = 3600_000;
const FALLBACK_ZONE = 'Europe/Berlin';
/** An IANA zone the runtime knows, or null. */
function knownZone(value: string | undefined | null) {
  if (!value) return null;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return value;
  } catch {
    return null;
  }
}
function formatStart(date: Date, locale: Locale, timeZone: string) {
  return new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
    timeZoneName: 'short',
  }).format(date);
}

const partyInclude = (language: string) =>
  ({
    host: { select: { ...refSelect, timezone: true } },
    media: { include: mediaInclude(language) },
    guests: {
      orderBy: { userId: 'asc' as const },
      include: { user: { select: refSelect } },
    },
    options: { orderBy: { startsAt: 'asc' as const } },
    invitees: { orderBy: { createdAt: 'asc' as const } },
    payers: { orderBy: { createdAt: 'asc' as const } },
    costs: { orderBy: { createdAt: 'asc' as const } },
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
export type PartyRow = Awaited<ReturnType<PartiesService['load']>>;
type InviteeRow = PartyRow['invitees'][number];
type AnswerInput = {
  response?: PartyResponse;
  proposedAt?: string | null;
  votes?: Record<string, PartyVote>;
};

/**
 * Watch nights between friends. Only the host and the invited guests ever see a party in the app;
 * the host invites accepted friends, and blocks remove people from each other's view.
 * People without an account answer through a shared link or a personal e-mail link; whoever is
 * signed in joins through the link with their account.
 */
@Injectable()
export class PartiesService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Environment,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(LOG) private readonly log: Logger,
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
  /** A season must exist for the title; films have none. */
  private async checkSeason(mediaId: string, season: number | null | undefined) {
    if (season === null || season === undefined) return;
    const found = await this.db.season.findUnique({
      where: { mediaId_number: { mediaId, number: season } },
      select: { id: true },
    });
    if (!found) throw new BadRequestException('Diese Staffel gibt es bei dem Titel nicht.');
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
  private friends(hostId: string, usernames: string[]) {
    return friendIdsAmong(this.db, hostId, usernames);
  }
  /**
   * Joined members of the host's watch circle among the usernames, without people the host
   * blocks or is blocked by. The host must be a joined member.
   */
  private async circleGuests(hostId: string, circleId: string, usernames: string[]) {
    const members = await this.db.watchCircleMember.findMany({
      where: { circleId, joinedAt: { not: null } },
      select: { userId: true, user: { select: { username: true } } },
    });
    if (!members.some((member) => member.userId === hostId))
      throw new NotFoundException('Watch Circle nicht gefunden.');
    const wanted = members
      .filter((member) => member.userId !== hostId && usernames.includes(member.user.username))
      .map((member) => member.userId);
    if (!wanted.length) return [];
    const blocks = await this.db.block.findMany({
      where: {
        OR: [
          { blockerId: hostId, blockedId: { in: wanted } },
          { blockedId: hostId, blockerId: { in: wanted } },
        ],
      },
      select: { blockerId: true, blockedId: true },
    });
    const blocked = new Set(blocks.flatMap((row) => [row.blockerId, row.blockedId]));
    return wanted.filter((id) => !blocked.has(id));
  }
  /** In-app notices for the given people, respecting their WATCH_PARTY setting. */
  async notify(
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
  /** Tells the host what someone without an account did. */
  private notifyHostOfGuest(
    party: { id: string; mediaId: string; hostId: string },
    event: PartyEvent,
    name: string,
    response?: string,
  ) {
    return this.notifyOfGuest(party.hostId, party, event, name, response);
  }
  /**
   * A notice about someone without an account, carrying their name; with `replace` it takes the
   * place of an unread one about the same.
   */
  async notifyOfGuest(
    userId: string,
    party: { id: string; mediaId: string },
    event: PartyEvent,
    name: string,
    response?: string,
    replace = false,
  ) {
    const receiver = await this.db.user.findUnique({
      where: { id: userId },
      select: { notificationSettings: true },
    });
    if (!receiver || !settingsOf(receiver.notificationSettings).WATCH_PARTY.app) return;
    if (replace)
      await this.db.notification.deleteMany({
        where: { userId, partyId: party.id, partyEvent: event, message: name, readAt: null },
      });
    await this.db.notification.create({
      data: {
        userId,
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
  async load(id: string, language: string) {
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
          season: party.season,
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
            addedBy: option.addedByUserId
              ? (guests.find((guest) => guest.userId === option.addedByUserId)?.user.displayName ??
                null)
              : option.addedByInviteeId
                ? (party.invitees.find((invitee) => invitee.id === option.addedByInviteeId)?.name ??
                  null)
                : null,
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
          guestOptions: party.guestOptions,
          canAddOption:
            !!own &&
            this.canAddOption(
              party,
              party.options.filter((option) => option.addedByUserId === viewerId).length,
            ),
          hostTimezone: knownZone(party.host.timezone) ?? FALLBACK_ZONE,
          costs: costsView(
            party,
            toRef(party.host),
            guests.map(({ userId, response, user }) => ({ userId, response, user: toRef(user) })),
            viewerId,
          ),
        };
      });
  }
  visibleTo(party: { hostId: string; guests: { userId: string }[] }, viewerId: string) {
    return party.hostId === viewerId || party.guests.some((guest) => guest.userId === viewerId);
  }
  /** Whether a guest who added `added` dates may add another one to the poll. */
  private canAddOption(party: PartyRow, added: number) {
    return (
      party.guestOptions &&
      !party.cancelledAt &&
      !party.startsAt &&
      party.options.length > 0 &&
      party.options.length < PARTY_POLL_MAX &&
      added < PARTY_GUEST_OPTIONS_MAX
    );
  }
  /** A guest's own poll date, checked and given an id; the guest votes yes for it. */
  private newOption(party: PartyRow, added: number, value: string | undefined) {
    if (value === undefined) return null;
    if (!party.guestOptions || party.startsAt || !party.options.length || party.cancelledAt)
      throw new BadRequestException(
        'In dieser Umfrage legt nur die einladende Person Termine fest.',
      );
    if (party.options.length >= PARTY_POLL_MAX)
      throw new BadRequestException('In der Umfrage ist kein Platz für weitere Termine.');
    if (added >= PARTY_GUEST_OPTIONS_MAX)
      throw new BadRequestException('Du hast schon zwei Termine vorgeschlagen.');
    const date = this.startsAt(value);
    if (party.options.some((option) => option.startsAt.getTime() === date.getTime()))
      throw new BadRequestException('Diesen Termin gibt es schon in der Umfrage.');
    return { id: randomUUID(), startsAt: date };
  }
  /** Answers with a guest's new date folded in: it joins the poll and gets their yes. */
  private withOption<T extends AnswerInput>(
    party: PartyRow,
    input: T,
    option: { id: string; startsAt: Date } | null,
  ) {
    if (!option) return { poll: party, input };
    return {
      poll: { ...party, options: [...party.options, option] },
      input: { ...input, votes: { ...input.votes, [option.id]: 'YES' as const } },
    };
  }
  /** Signs a link guest's confirm/stop link; tied to the address, so a new address voids it. */
  private mailSignature(action: 'confirm' | 'stop', inviteeId: string, email: string) {
    return createHmac('sha256', Buffer.from(this.env.SESSION_ENCRYPTION_KEY, 'hex'))
      .update(['party-guest-mail', action, inviteeId, email.toLowerCase()].join('\0'))
      .digest('base64url');
  }
  private mailLink(action: 'confirm' | 'stop', inviteeId: string, email: string) {
    return (
      this.env.APP_ORIGIN +
      '/invite/mail?i=' +
      inviteeId +
      '&t=' +
      this.mailSignature(action, inviteeId, email) +
      '&a=' +
      action
    );
  }
  /**
   * Queues a mail a link guest asked for. The worker checks again on delivery that the address
   * is unchanged and the mail still applies. Never throws: the host's change stands regardless.
   */
  private async guestMail(
    party: PartyRow,
    invitee: Pick<InviteeRow, 'id' | 'email' | 'emailLink' | 'emailLocale' | 'timezone'>,
    kind: GuestMailKind,
  ) {
    if (!this.notifications.mailAvailable || !invitee.email || !invitee.emailLink) return;
    try {
      const locale = isLocale(invitee.emailLocale) ? invitee.emailLocale : 'de';
      const zone = knownZone(invitee.timezone) ?? knownZone(party.host.timezone) ?? FALLBACK_ZONE;
      const start = party.startsAt;
      if (kind === 'REMINDER' && !start) return;
      const delay = start ? start.getTime() - REMINDER_LEAD_MS - Date.now() : 0;
      if (kind === 'REMINDER' && delay < 5 * 60_000) return;
      const place = party.location ? ' · ' + party.location : '';
      const job = {
        ...renderPartyGuestMail({
          to: invitee.email,
          locale,
          kind,
          host: party.host.displayName,
          title: partyTitle(
            party.media.translations?.[0]?.title || party.media.title,
            party.season,
            locale,
          ),
          // The confirmation goes to an address someone typed in: no free text of the host.
          when: start && kind !== 'CONFIRM' ? formatStart(start, locale, zone) + place : null,
          poll: party.options.length > 0,
          link:
            kind === 'CONFIRM'
              ? this.mailLink('confirm', invitee.id, invitee.email)
              : this.env.APP_ORIGIN +
                '/invite/' +
                decrypt(invitee.emailLink, this.env.SESSION_ENCRYPTION_KEY),
          stop: this.mailLink('stop', invitee.id, invitee.email),
        }),
        inviteeId: invitee.id,
        guestMail: { kind, startsAt: start?.toISOString() ?? null },
      };
      await this.notifications.queueGuestMail(
        job,
        kind === 'REMINDER' && start
          ? { delay, jobId: 'party-guest-' + invitee.id + '-' + start.getTime(), replace: true }
          : undefined,
      );
    } catch (error) {
      this.log.warn(
        { kind, errorType: error instanceof Error ? error.name : 'unknown' },
        'Guest mail not queued',
      );
    }
  }
  /**
   * Mails to every link guest with a confirmed address: changes and cancellations to those who
   * have not declined, a (new) reminder to all of them; the worker drops it if they declined.
   */
  private async mailGuests(party: PartyRow, kind: 'CHANGED' | 'CANCELLED') {
    for (const invitee of party.invitees) {
      if (!invitee.email || !invitee.emailConfirmedAt) continue;
      if (invitee.response !== 'NO') await this.guestMail(party, invitee, kind);
      if (kind === 'CHANGED' && party.startsAt) await this.guestMail(party, invitee, 'REMINDER');
    }
  }
  /** The address columns for a link guest asking for mails (null: no more mails). */
  private emailColumns(
    email: string | null,
    personalToken: string,
    locale: Locale,
    timezone: string | undefined,
  ) {
    if (!email)
      return {
        email: null,
        emailConfirmedAt: null,
        emailLink: null,
        emailLocale: null,
        timezone: null,
      };
    return {
      email,
      emailConfirmedAt: null,
      emailLocale: locale,
      timezone: knownZone(timezone),
      emailLink: encrypt(personalToken, this.env.SESSION_ENCRYPTION_KEY),
    };
  }
  /** Limits confirmation mails per visitor and per address before one is sent. */
  private async allowConfirmation(address: string, email: string) {
    if ((await this.bump('party-guest-mail:' + address, 3600)) > GUEST_CONFIRMS_PER_HOUR)
      throw new HttpException('Zu viele Anfragen. Bitte versuch es später noch einmal.', 429);
    const key = createHash('sha256').update(email.toLowerCase()).digest('hex');
    if ((await this.bump('party-guest-mail-to:' + key, 86_400)) > GUEST_CONFIRMS_PER_ADDRESS)
      throw new HttpException('An diese Adresse ging heute schon eine Bestätigung.', 429);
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
            ? {
                AND: [
                  { OR: [{ startsAt: null }, { startsAt: { gte: edge } }] },
                  // A cancelled cinema visit stays while its tickets are to be settled.
                  { OR: [{ cancelledAt: null }, { costs: { some: { kind: { not: 'OWN' } } } }] },
                ],
              }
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
  /** Several own nights at once, newest first; others are left out. */
  async many(viewerId: string, ids: string[], language: string) {
    if (!ids.length) return [];
    const parties = await this.db.watchParty.findMany({
      where: {
        id: { in: ids },
        OR: [{ hostId: viewerId }, { guests: { some: { userId: viewerId } } }],
      },
      orderBy: { startsAt: { sort: 'desc', nulls: 'first' } },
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
    const {
      mediaId,
      season,
      location,
      note,
      guests,
      guestNames,
      kind,
      link,
      guestOptions,
      circleId,
    } = parsed.data;
    const startsAt = parsed.data.startsAt ? this.startsAt(parsed.data.startsAt) : null;
    const options = (parsed.data.options ?? []).map((value) => this.startsAt(value));
    if (!(await this.db.media.findUnique({ where: { id: mediaId }, select: { id: true } })))
      throw new NotFoundException('Titel nicht gefunden.');
    await this.checkSeason(mediaId, season);
    if ((await this.bump('party:' + hostId, 86_400)) > 20)
      throw new HttpException('Du hast heute schon viele Watch-Abende geplant.', 429);
    const ids = [
      ...new Set([
        ...(await this.friends(hostId, guests)),
        ...(circleId ? await this.circleGuests(hostId, circleId, guests) : []),
      ]),
    ];
    // Accounts can only be invited as friends (or fellow circle members); names and the shared
    // link are always fine.
    if (!ids.length && !guestNames.length && !link)
      throw new BadRequestException('Einladen kannst du nur Freundinnen und Freunde.');
    const party = await this.db.watchParty.create({
      data: {
        hostId,
        mediaId,
        season,
        startsAt,
        kind,
        guestNames,
        location,
        note,
        inviteToken: link ? newToken() : null,
        guestOptions,
        circleId: circleId ?? null,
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
          ? 'Eine Terminumfrage braucht zwei bis zehn verschiedene Termine.'
          : 'Ungültige Änderung.',
      );
    const party = await this.load(id, language);
    if (party.hostId !== hostId)
      throw new ForbiddenException('Nur wer eingeladen hat, kann den Abend ändern.');
    if (party.cancelledAt) throw new BadRequestException('Dieser Watch-Abend ist abgesagt.');
    const {
      startsAt,
      season,
      location,
      note,
      removeGuests,
      kind,
      options,
      link,
      removeInvitees,
      guestOptions,
      nameAccount,
    } = parsed.data;
    await this.checkSeason(party.mediaId, season);
    const nextStart =
      startsAt === undefined ? undefined : startsAt === null ? null : this.startsAt(startsAt);
    const finalStart = nextStart === undefined ? party.startsAt : nextStart;
    if (options?.length && finalStart)
      throw new BadRequestException('Eine Terminumfrage gibt es nur ohne festen Termin.');
    const present = new Set(party.guests.map((guest) => guest.userId));
    if (nameAccount && !party.guestNames.includes(nameAccount.name))
      throw new NotFoundException('Diese Person steht nicht mehr auf der Gästeliste.');
    const listed = nameAccount
      ? party.guests.find((guest) => guest.user.username === nameAccount.username)?.userId
      : undefined;
    const guestNames = nameAccount
      ? party.guestNames.filter((name) => name !== nameAccount.name)
      : parsed.data.guestNames;
    const addGuests =
      nameAccount && !listed
        ? [...(parsed.data.addGuests ?? []), nameAccount.username]
        : parsed.data.addGuests;
    const addable = [
      ...(await this.friends(hostId, addGuests ?? [])),
      ...(party.circleId && addGuests?.length
        ? await this.circleGuests(hostId, party.circleId, addGuests).catch(() => [])
        : []),
    ];
    const added = [...new Set(addable)].filter((id) => !present.has(id));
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
    // The account that takes over a name, with whatever was entered for it.
    const named = nameAccount
      ? (listed ?? (await this.friends(hostId, [nameAccount.username]))[0])
      : undefined;
    if (nameAccount && !named)
      throw new BadRequestException('Verknüpfen kannst du nur Freund:innen und eigene Gäste.');
    // Nobody disappears from the list together with money that is still to be settled.
    const gone = (cost: PartyRow['costs'][number]) =>
      (!!cost.debtorUserId && removed.includes(cost.debtorUserId)) ||
      (!!cost.payerId && removed.includes(cost.payerId)) ||
      (!!cost.debtorInviteeId && droppedInvitees.includes(cost.debtorInviteeId)) ||
      (!!cost.debtorName && !names.includes(cost.debtorName) && !nameAccount);
    if (party.costs.some((cost) => cost.kind !== 'OWN' && gone(cost)))
      throw new BadRequestException(
        'Für diese Person sind Tickets oder Beträge eingetragen. Lösche sie zuerst unter „Tickets & Kosten“.',
      );
    const goneMarks = party.costs.filter(gone).map((cost) => cost.id);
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
          ...(season !== undefined ? { season } : {}),
          ...(kind !== undefined ? { kind } : {}),
          ...(guestNames !== undefined ? { guestNames } : {}),
          ...(location !== undefined ? { location } : {}),
          ...(note !== undefined ? { note } : {}),
          ...(inviteToken !== undefined ? { inviteToken } : {}),
          ...(guestOptions !== undefined ? { guestOptions } : {}),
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
        ? [
            this.db.watchPartyGuest.deleteMany({
              where: { partyId: id, userId: { in: removed } },
            }),
            this.db.watchPartyPayer.deleteMany({
              where: { partyId: id, userId: { in: removed } },
            }),
          ]
        : []),
      ...(goneMarks.length
        ? [this.db.watchPartyCost.deleteMany({ where: { id: { in: goneMarks } } })]
        : []),
      ...(nameAccount && named
        ? [
            this.db.watchPartyCost.updateMany({
              where: { partyId: id, debtorName: nameAccount.name },
              data: { debtorName: null, debtorUserId: named },
            }),
          ]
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
      (season !== undefined && season !== party.season) ||
      (location !== undefined && location !== party.location) ||
      (kind !== undefined && kind !== party.kind);
    if (timeChanged || placeChanged || optionsChanged) {
      // Everyone still coming (or undecided) hears about a new time, place, season or new poll dates.
      const informed = party.guests
        .filter((guest) => guest.response !== 'NO' && !removed.includes(guest.userId))
        .map((guest) => guest.userId);
      await this.notify(informed, hostId, party, 'CHANGED');
      // Link guests who asked for mails hear it too, with the new state.
      await this.mailGuests(await this.load(id, language), 'CHANGED');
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
    const { addOption, ...rest } = parsed.data;
    const added = party.options.filter((option) => option.addedByUserId === userId).length;
    const option = this.newOption(party, added, addOption);
    const { poll, input } = this.withOption(party, rest, option);
    const result = this.answer(poll, guest, input);
    if (result.changed || option) {
      await this.db.$transaction([
        ...(option
          ? [
              this.db.watchPartyOption.create({
                data: { ...option, partyId: id, addedByUserId: userId },
              }),
            ]
          : []),
        ...(result.changed
          ? [
              this.db.watchPartyGuest.update({
                where: { partyId_userId: { partyId: id, userId } },
                data: result.data,
              }),
            ]
          : []),
      ]);
      const event = option ? 'OPTION' : result.event;
      if (event)
        await this.notify(
          [party.hostId],
          userId,
          party,
          event,
          event === 'RESPONSE' ? result.response : undefined,
        );
    }
    return this.get(userId, id, language);
  }
  private async blockedBetween(a: string, b: string) {
    return !!(await this.db.block.findFirst({
      where: {
        OR: [
          { blockerId: a, blockedId: b },
          { blockerId: b, blockedId: a },
        ],
      },
      select: { blockerId: true },
    }));
  }
  /**
   * What an account guest starts from: their own answer first, then what they answered by name.
   */
  private combined(party: PartyRow, userId: string, invitee: InviteeRow | null) {
    const optionIds = new Set(party.options.map((option) => option.id));
    const guest = party.guests.find((row) => row.userId === userId);
    const answered = guest && guest.response !== 'PENDING' ? guest : (invitee ?? guest);
    return {
      response: answered?.response ?? 'PENDING',
      respondedAt: answered?.respondedAt ?? null,
      proposedAt: guest?.proposedAt ?? invitee?.proposedAt ?? null,
      votes: { ...votesOf(invitee?.votes, optionIds), ...votesOf(guest?.votes, optionIds) },
    };
  }
  /**
   * Writes an account guest; a link guest they were before leaves the list together with the
   * address and the personal link, and the dates they added move along.
   */
  private saveGuest(
    partyId: string,
    userId: string,
    invitee: InviteeRow | null,
    data: ReturnType<PartiesService['combined']>,
  ) {
    return [
      this.db.watchPartyGuest.upsert({
        where: { partyId_userId: { partyId, userId } },
        create: { partyId, userId, ...data },
        update: data,
      }),
      ...(invitee
        ? [
            this.db.watchPartyOption.updateMany({
              where: { partyId, addedByInviteeId: invitee.id },
              data: { addedByInviteeId: null, addedByUserId: userId },
            }),
            this.db.watchPartyCost.updateMany({
              where: { partyId, debtorInviteeId: invitee.id },
              data: { debtorInviteeId: null, debtorUserId: userId },
            }),
            this.db.watchPartyInvitee.deleteMany({ where: { partyId, id: invitee.id } }),
          ]
        : []),
    ];
  }
  /**
   * A signed-in person answers through a link and joins with their account, so the night shows
   * up in their app. On a personal link the answer given by name moves to the account.
   */
  async join(userId: string, body: unknown, language: string) {
    const parsed = partyJoinInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Antwort.');
    const { token, addOption, ...rest } = parsed.data;
    const { party, invitee } = await this.resolve(token, language);
    if (party.hostId === userId) throw new BadRequestException('Das ist deine eigene Einladung.');
    if (await this.blockedBetween(party.hostId, userId))
      throw new ForbiddenException('Mit diesem Konto kannst du hier nicht antworten.');
    if (party.cancelledAt) throw new BadRequestException('Diese Einladung wurde abgesagt.');
    if (party.startsAt && party.startsAt.getTime() < Date.now() - RUNNING_MS)
      throw new BadRequestException('Diese Einladung ist vorbei.');
    const present = party.guests.some((row) => row.userId === userId);
    if (!present && !invitee && party.guests.length + party.invitees.length >= PARTY_PEOPLE_MAX)
      throw new BadRequestException('Über diesen Link haben schon sehr viele geantwortet.');
    if ((await this.bump('party-join:' + userId, 3600)) > LINK_JOINS_PER_HOUR)
      throw new HttpException('Zu viele Antworten. Bitte versuch es später noch einmal.', 429);
    const added = party.options.filter(
      (row) => row.addedByUserId === userId || (invitee && row.addedByInviteeId === invitee.id),
    ).length;
    const option = this.newOption(party, added, addOption);
    const { poll, input } = this.withOption(party, rest, option);
    const before = this.combined(party, userId, invitee);
    const result = this.answer(poll, before, input);
    await this.db.$transaction([
      ...this.saveGuest(party.id, userId, invitee, { ...before, ...result.data }),
      ...(option
        ? [
            this.db.watchPartyOption.create({
              data: { ...option, partyId: party.id, addedByUserId: userId },
            }),
          ]
        : []),
    ]);
    const event = option ? 'OPTION' : result.event;
    if (event)
      await this.notify(
        [party.hostId],
        userId,
        party,
        event,
        event === 'RESPONSE' ? result.response : undefined,
      );
    return this.get(userId, party.id, language);
  }
  /**
   * Host: a link guest has an account by now. They become an account guest and keep the answer;
   * only friends of the host or people already on the list can be chosen.
   */
  async linkInvitee(
    hostId: string,
    id: string,
    inviteeId: string,
    body: unknown,
    language: string,
  ) {
    const parsed = partyInviteeAccountInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Bitte wähle ein Konto.');
    const party = await this.load(id, language);
    if (party.hostId !== hostId)
      throw new ForbiddenException('Nur wer eingeladen hat, kann den Abend ändern.');
    if (party.cancelledAt) throw new BadRequestException('Dieser Watch-Abend ist abgesagt.');
    const invitee = party.invitees.find((row) => row.id === inviteeId);
    if (!invitee) throw new NotFoundException('Diese Person steht nicht mehr auf der Gästeliste.');
    const { username } = parsed.data;
    const guest = party.guests.find((row) => row.user.username === username);
    const userId = guest?.userId ?? (await this.friends(hostId, [username]))[0];
    if (!userId)
      throw new BadRequestException('Verknüpfen kannst du nur Freund:innen und eigene Gäste.');
    await this.db.$transaction(
      this.saveGuest(id, userId, invitee, this.combined(party, userId, invitee)),
    );
    if (!guest) await this.notify([userId], hostId, party, 'INVITE');
    return this.get(hostId, id, language);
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
      await this.mailGuests(party, 'CANCELLED');
    }
    return this.get(hostId, id, language);
  }
  /**
   * Host: personal links by e-mail for people without an account. The addresses are only used
   * to queue the mails; Taleshelf keeps the name and a hash of each link.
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
      ? formatStart(party.startsAt, locale, knownZone(host?.timezone) ?? FALLBACK_ZONE)
      : null;
    const title = partyTitle(
      party.media.translations?.[0]?.title || party.media.title,
      party.season,
      locale,
    );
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
  async resolve(token: string, language: string) {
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
    const viewer = !viewerId
      ? null
      : viewerId === party.hostId
        ? 'HOST'
        : party.guests.some((guest) => guest.userId === viewerId)
          ? 'GUEST'
          : null;
    // With a block between them, the visitor only gets the page everybody gets.
    const user =
      viewerId && viewer !== 'HOST' && !(await this.blockedBetween(party.hostId, viewerId))
        ? await this.db.user.findUnique({ where: { id: viewerId }, select: refSelect })
        : null;
    const account = user ? toRef(user) : null;
    const past = !!party.startsAt && party.startsAt.getTime() < Date.now() - RUNNING_MS;
    return {
      media: mediaCard(party.media, names),
      season: party.season,
      host: { displayName: host.displayName, avatarUrl: host.avatarUrl },
      kind: party.kind === 'CINEMA' ? 'CINEMA' : 'HOME',
      startsAt: party.startsAt?.toISOString() ?? null,
      location: party.location,
      note: party.note,
      cancelled: !!party.cancelledAt,
      past,
      counts,
      options: party.options.map((option) => {
        const tally = { yes: 0, maybe: 0, no: 0 };
        for (const person of everyone) {
          const vote = votesOf(person.votes, optionIds)[option.id];
          if (vote) tally[vote.toLowerCase() as 'yes' | 'maybe' | 'no'] += 1;
        }
        return {
          id: option.id,
          startsAt: option.startsAt.toISOString(),
          ...tally,
          byGuest: !!(option.addedByUserId || option.addedByInviteeId),
        };
      }),
      guestOptions: party.guestOptions,
      canAddOption: this.canAddOption(
        party,
        invitee
          ? party.options.filter((option) => option.addedByInviteeId === invitee.id).length
          : 0,
      ),
      hostTimezone: knownZone(party.host.timezone) ?? FALLBACK_ZONE,
      canMail: this.notifications.mailAvailable && !party.cancelledAt && !past,
      me: invitee
        ? {
            name: invitee.name,
            response: invitee.response as PartyResponse,
            proposedAt: invitee.proposedAt?.toISOString() ?? null,
            votes: votesOf(invitee.votes, optionIds),
            email: invitee.email
              ? { address: maskEmail(invitee.email) ?? '', confirmed: !!invitee.emailConfirmedAt }
              : null,
          }
        : null,
      costs: invitee
        ? inviteCostsView(
            party,
            new Map([
              [party.hostId, host],
              ...party.guests.map((guest) => [guest.userId, toRef(guest.user)] as const),
            ]),
            invitee.id,
          )
        : null,
      viewer,
      partyId: viewer ? party.id : null,
      account: account && { displayName: account.displayName, avatarUrl: account.avatarUrl },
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
    locale: Locale,
  ): Promise<PartyInviteView> {
    const parsed = inviteAnswerInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Antwort.');
    const { party, invitee } = await this.resolve(token, language);
    if (party.cancelledAt) throw new BadRequestException('Diese Einladung wurde abgesagt.');
    if (party.startsAt && party.startsAt.getTime() < Date.now() - RUNNING_MS)
      throw new BadRequestException('Diese Einladung ist vorbei.');
    const { name, addOption, email, timezone, ...rest } = parsed.data;
    if (email && !this.notifications.mailAvailable)
      throw new ServiceUnavailableException(
        'Der E-Mail-Versand ist auf diesem Server nicht eingerichtet.',
      );
    if (!invitee) {
      if (!name) throw new BadRequestException('Bitte gib deinen Namen an.');
      if (party.invitees.length >= PARTY_INVITEES_MAX)
        throw new BadRequestException('Über diesen Link haben schon sehr viele geantwortet.');
      if ((await this.bump('party-link:' + address, 3600)) > LINK_ANSWERS_PER_HOUR)
        throw new HttpException('Zu viele Antworten. Bitte versuch es später noch einmal.', 429);
      const option = this.newOption(party, 0, addOption);
      const { poll, input } = this.withOption(party, rest, option);
      const result = this.answer(poll, { response: 'PENDING', proposedAt: null, votes: {} }, input);
      if (email) await this.allowConfirmation(address, email);
      const personal = newToken();
      const id = randomUUID();
      const mail = email ? this.emailColumns(email, personal, locale, timezone) : null;
      await this.db.$transaction([
        this.db.watchPartyInvitee.create({
          data: {
            id,
            partyId: party.id,
            name,
            tokenHash: hashToken(personal),
            ...result.data,
            ...(mail ?? {}),
          },
        }),
        ...(option
          ? [
              this.db.watchPartyOption.create({
                data: { ...option, partyId: party.id, addedByInviteeId: id },
              }),
            ]
          : []),
      ]);
      const event = option ? 'OPTION' : (result.event ?? 'RESPONSE');
      await this.notifyHostOfGuest(
        party,
        event,
        name,
        event === 'RESPONSE' ? result.response : undefined,
      );
      if (mail) await this.guestMail(party, { id, ...mail }, 'CONFIRM');
      return { ...(await this.inviteView(personal, viewerId, language)), personalToken: personal };
    }
    const added = party.options.filter((row) => row.addedByInviteeId === invitee.id).length;
    const option = this.newOption(party, added, addOption);
    const { poll, input } = this.withOption(party, rest, option);
    const result = this.answer(poll, invitee, input);
    const renamed = name !== undefined && name !== invitee.name;
    // A new address (or the same one, not confirmed yet) gets a confirmation mail; null stops.
    const mailChange =
      email === undefined
        ? null
        : email === null
          ? invitee.email
            ? this.emailColumns(null, token, locale, timezone)
            : null
          : email.toLowerCase() === invitee.email?.toLowerCase() && invitee.emailConfirmedAt
            ? null
            : this.emailColumns(email, token, locale, timezone);
    if (mailChange?.email) await this.allowConfirmation(address, mailChange.email);
    if (result.changed || renamed || option || mailChange)
      await this.db.$transaction([
        ...(option
          ? [
              this.db.watchPartyOption.create({
                data: { ...option, partyId: party.id, addedByInviteeId: invitee.id },
              }),
            ]
          : []),
        this.db.watchPartyInvitee.update({
          where: { id: invitee.id },
          data: { ...result.data, ...(renamed ? { name } : {}), ...(mailChange ?? {}) },
        }),
      ]);
    const event = option ? 'OPTION' : result.event;
    if (event)
      await this.notifyHostOfGuest(
        party,
        event,
        name ?? invitee.name,
        event === 'RESPONSE' ? result.response : undefined,
      );
    if (mailChange?.email) await this.guestMail(party, { ...invitee, ...mailChange }, 'CONFIRM');
    return this.inviteView(token, viewerId, language);
  }
  /**
   * The button behind a link in a guest mail: confirms the address (and queues the reminder) or
   * stops the mails. Signed links, so nobody can switch someone else's mails on or off.
   */
  async mailAction(body: unknown, language: string): Promise<InviteMailActionResult> {
    const parsed = inviteMailActionInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültiger Link.');
    const { invitee: inviteeId, token, action } = parsed.data;
    const row = await this.db.watchPartyInvitee.findUnique({
      where: { id: inviteeId },
      select: { partyId: true, email: true },
    });
    const expected = row?.email ? this.mailSignature(action, inviteeId, row.email) : null;
    if (
      !row ||
      !expected ||
      !timingSafeEqual(Buffer.from(token.padEnd(43, '=')), Buffer.from(expected.padEnd(43, '=')))
    )
      return { action, ok: false, title: null };
    const party = await this.load(row.partyId, language);
    const title = party.media.translations?.[0]?.title || party.media.title;
    const invitee = party.invitees.find((item) => item.id === inviteeId);
    if (!invitee) return { action, ok: false, title: null };
    if (action === 'stop') {
      await this.db.watchPartyInvitee.update({
        where: { id: inviteeId },
        data: {
          email: null,
          emailConfirmedAt: null,
          emailLink: null,
          emailLocale: null,
          timezone: null,
        },
      });
      return { action, ok: true, title };
    }
    const over =
      !!party.cancelledAt ||
      (!!party.startsAt && party.startsAt.getTime() < Date.now() - RUNNING_MS);
    if (over) return { action, ok: false, title };
    if (!invitee.emailConfirmedAt) {
      const confirmed = { ...invitee, emailConfirmedAt: new Date() };
      await this.db.watchPartyInvitee.update({
        where: { id: inviteeId },
        data: { emailConfirmedAt: confirmed.emailConfirmedAt },
      });
      await this.guestMail(party, confirmed, 'REMINDER');
    }
    return { action, ok: true, title };
  }
  /** A single calendar entry for a dated invitation, for people without an account. */
  async inviteIcs(token: string, locale: Locale, language: string) {
    const { party } = await this.resolve(token, language);
    if (!party.startsAt || party.cancelledAt) return null;
    const text = icalLabels(locale);
    const title = partyTitle(
      party.media.translations?.[0]?.title || party.media.title,
      party.season,
      locale,
    );
    return buildCalendar(
      [
        {
          uid: 'party-' + party.id + '@taleshelf',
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
        season: { type: 'integer', minimum: 0, nullable: true },
        startsAt: { type: 'string', format: 'date-time', nullable: true },
        options: {
          type: 'array',
          items: { type: 'string', format: 'date-time' },
          minItems: 2,
          maxItems: 6,
        },
        guestOptions: { type: 'boolean' },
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
  /** Host: new time, season, poll dates, place or note, more or fewer guests, the shared link. */
  @Patch(':id')
  @ApiBody({ schema: { type: 'object' } })
  async update(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.parties.update(userId, id, body, requestLanguage(req));
  }
  /** Signed in with an invitation link: join with the account (an answer by name moves along). */
  @Post('join')
  @HttpCode(200)
  @ApiBody({
    schema: {
      type: 'object',
      required: ['token'],
      properties: {
        token: { type: 'string' },
        response: { type: 'string', enum: ['YES', 'MAYBE', 'NO'] },
        votes: {
          type: 'object',
          additionalProperties: { type: 'string', enum: ['YES', 'MAYBE', 'NO'] },
        },
        addOption: { type: 'string', format: 'date-time' },
      },
    },
  })
  async join(@Req() req: Request, @Body() body: unknown): Promise<WatchPartyItem> {
    const { userId } = await this.auth.require(req);
    return this.parties.join(userId, body, requestLanguage(req));
  }
  /** Host: links a guest who answered by name with their account; the answer stays. */
  @Post(':id/invitees/:invitee/account')
  @HttpCode(200)
  @ApiBody({
    schema: {
      type: 'object',
      required: ['username'],
      properties: { username: { type: 'string' } },
    },
  })
  async linkInvitee(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('invitee') invitee: string,
    @Body() body: unknown,
  ): Promise<WatchPartyItem> {
    const { userId } = await this.auth.require(req);
    return this.parties.linkInvitee(userId, id, invitee, body, requestLanguage(req));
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
        addOption: { type: 'string', format: 'date-time' },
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
        addOption: { type: 'string', format: 'date-time' },
        email: { type: 'string', format: 'email', nullable: true },
        timezone: { type: 'string' },
      },
    },
  })
  async answer(
    @Req() req: Request,
    @Param('token') token: string,
    @Body() body: unknown,
  ): Promise<PartyInviteView> {
    // No session to protect, but answers only come from Taleshelf's own page.
    if (req.get('origin') !== this.env.APP_ORIGIN)
      throw new ForbiddenException('Ungültige Herkunft.');
    const session = await this.auth.session(req);
    return this.parties.inviteAnswer(
      token,
      body,
      req.ip ?? 'unknown',
      session?.userId ?? null,
      requestLanguage(req),
      requestLocale(req),
    );
  }
  /** Link guests: confirm the address for reminders and changes, or stop those mails. */
  @SessionlessWrite()
  @Post('mail')
  @HttpCode(200)
  @Header('cache-control', 'no-store')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['invitee', 'token', 'action'],
      properties: {
        invitee: { type: 'string', format: 'uuid' },
        token: { type: 'string' },
        action: { type: 'string', enum: ['confirm', 'stop'] },
      },
    },
  })
  async mailAction(@Req() req: Request, @Body() body: unknown): Promise<InviteMailActionResult> {
    if (req.get('origin') !== this.env.APP_ORIGIN)
      throw new ForbiddenException('Ungültige Herkunft.');
    return this.parties.mailAction(body, requestLanguage(req));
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
        'content-disposition': 'attachment; filename="taleshelf-invitation.ics"',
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
