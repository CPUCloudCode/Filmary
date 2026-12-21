import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import {
  isLocale,
  VERIFICATION_COOLDOWN_DAYS,
  VERIFICATION_EMAIL_ATTEMPTS,
  VERIFICATION_EMAIL_CATEGORIES,
  VERIFICATION_EMAIL_CODE_MINUTES,
  emailDomain,
  emailLinkIndex,
  verificationEmailCodeInput,
  verificationEmailWait,
  verificationMethodInput,
  verificationQueueQuery,
  verificationRequestInput,
  verificationRevokeInput,
  verificationVoteInput,
  type MyVerification,
  type VerificationBlock,
  type VerificationCategory,
  type VerificationEmailState,
  type VerificationMethod,
  type VerificationQueue,
  type VerificationQueueItem,
  type VerificationRequestItem,
  type VerificationStatus,
} from '@taleshelf/contracts';
import { Prisma } from '@taleshelf/database';
import { DB, ENV, LOG, type Environment, type Logger, type PrismaClient } from '../platform.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import {
  NotificationsModule,
  NotificationsService,
} from '../notifications/notifications.module.js';
import { refSelect, toRef } from '../users/access.js';
import { activeRestriction } from '../users/sanctions.js';
import { renderVerificationCodeMail } from '../notifications/mail.js';
import { linksOf } from './badges.js';
import { proofCode, tally } from './rules.js';

type Roles = { admin: boolean; moderator: boolean };
const DAY = 24 * 3600 * 1000;
const rolesOf = (roles: string[]): Roles => ({
  admin: roles.includes('admin'),
  moderator: roles.includes('moderator'),
});
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new BadRequestException(result.error.issues[0]?.message ?? 'Ungültige Angaben.');
  return result.data;
}

type RequestRow = Prisma.VerificationRequestGetPayload<object>;
const MINUTE = 60 * 1000;
/**
 * Code mails per account and day across all requests, so withdrawing and asking again (or
 * repeated unlocks) cannot turn the form into a way to mail arbitrary addresses.
 */
const EMAIL_DAILY_MAX = 10;
/** Where the mail proof stands; null for the channel proof. */
function emailState(row: RequestRow, now = Date.now()): VerificationEmailState | null {
  if (row.method !== 'EMAIL' || !row.email) return null;
  const verified = row.emailVerifiedAt;
  const wait = verificationEmailWait(row.emailSends);
  const nextSend =
    verified || wait === null
      ? null
      : row.emailSentAt && row.emailSends > 0
        ? Math.max(now, row.emailSentAt.getTime() + wait * MINUTE)
        : now;
  const valid =
    !verified &&
    row.emailCodeHash &&
    row.emailCodeExpiresAt &&
    row.emailCodeExpiresAt.getTime() > now;
  return {
    address: row.email,
    domain: emailDomain(row.email),
    sends: row.emailSends,
    lastSentAt: row.emailSentAt?.toISOString() ?? null,
    nextSendAt: nextSend === null ? null : new Date(nextSend).toISOString(),
    codeExpiresAt: valid ? row.emailCodeExpiresAt!.toISOString() : null,
    attemptsLeft: valid ? Math.max(0, VERIFICATION_EMAIL_ATTEMPTS - row.emailAttempts) : 0,
    verifiedAt: verified?.toISOString() ?? null,
    locked: !verified && wait === null,
    unlocks: row.emailUnlocks,
  };
}
function requestItem(row: RequestRow): VerificationRequestItem {
  return {
    id: row.id,
    status: row.status as VerificationStatus,
    method: row.method as VerificationMethod,
    email: row.status === 'PENDING' || row.status === 'APPROVED' ? emailState(row) : null,
    category: row.category as VerificationCategory,
    publicName: row.publicName,
    reason: row.reason,
    links: linksOf(row.links),
    proofUrl: row.proofUrl,
    code: row.code,
    showLinks: row.showLinks,
    decisionReason: row.decisionReason,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
  };
}
/** Clears the mail proof when a request moves to another proof or address. */
const emailReset = {
  emailCodeHash: null,
  emailCodeExpiresAt: null,
  emailAttempts: 0,
  emailVerifiedAt: null,
} as const;

const queueInclude = {
  user: { select: { ...refSelect, createdAt: true } },
  decidedBy: { select: refSelect },
  votes: { include: { reviewer: { select: refSelect } }, orderBy: { createdAt: 'asc' } },
} as const satisfies Prisma.VerificationRequestInclude;
type QueueRow = Prisma.VerificationRequestGetPayload<{ include: typeof queueInclude }>;

@Injectable()
export class VerificationService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(ENV) private readonly env: Environment,
    @Inject(LOG) private readonly log: Logger,
  ) {}

  /** Keyed hash of a mail code, bound to its request. */
  private codeHash(requestId: string, code: string) {
    return createHmac('sha256', Buffer.from(this.env.SESSION_ENCRYPTION_KEY, 'hex'))
      .update(['verification-mail', requestId, code].join('\0'))
      .digest('hex');
  }

  private requireMail() {
    if (!this.notifications.mailAvailable)
      throw new ServiceUnavailableException(
        'Auf diesem Server ist kein E-Mail-Versand eingerichtet. Nutze den Code im Kanal.',
      );
  }

  /** Throws unless a new code may go out now (limit and waiting time). */
  private assertCanSend(row: RequestRow) {
    const wait = verificationEmailWait(row.emailSends);
    if (wait === null)
      throw new ConflictException(
        'Alle Codes sind verbraucht. Das Team kann den Versand wieder freischalten, oder du nutzt den Code im Kanal.',
      );
    if (row.emailSends > 0 && row.emailSentAt) {
      const next = row.emailSentAt.getTime() + wait * MINUTE;
      if (next > Date.now())
        throw new HttpException(
          'Ein neuer Code ist in ' + Math.ceil((next - Date.now()) / MINUTE) + ' Min. möglich.',
          429,
        );
    }
  }

  /**
   * Sends a fresh code to the request's address. The counter only moves when the stored
   * counter is unchanged, so two clicks at once send one code.
   */
  private async sendCode(row: RequestRow) {
    this.requireMail();
    if (row.method !== 'EMAIL' || !row.email) throw new ConflictException('Kein E-Mail-Nachweis.');
    if (row.emailVerifiedAt) throw new ConflictException('Die Adresse ist bereits bestätigt.');
    this.assertCanSend(row);
    const user = await this.db.user.findUnique({
      where: { id: row.userId },
      select: { username: true, locale: true },
    });
    if (!user) throw new NotFoundException('Konto nicht gefunden.');
    const today = await this.db.auditEvent.count({
      where: {
        userId: row.userId,
        action: { startsWith: 'verification.email-sent:' },
        createdAt: { gt: new Date(Date.now() - DAY) },
      },
    });
    if (today >= EMAIL_DAILY_MAX)
      throw new HttpException(
        'Heute wurden schon genug Codes gesendet. Versuch es morgen wieder oder nutze den Code im Kanal.',
        429,
      );
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const now = new Date();
    const updated = await this.db.verificationRequest.updateMany({
      where: { id: row.id, status: 'PENDING', emailSends: row.emailSends, email: row.email },
      data: {
        emailCodeHash: this.codeHash(row.id, code),
        emailCodeExpiresAt: new Date(now.getTime() + VERIFICATION_EMAIL_CODE_MINUTES * MINUTE),
        emailAttempts: 0,
        emailSends: { increment: 1 },
        emailSentAt: now,
      },
    });
    if (!updated.count) throw new ConflictException('Gerade wurde schon ein Code gesendet.');
    try {
      await this.notifications.queueVerificationMail({
        ...renderVerificationCodeMail({
          to: row.email,
          locale: isLocale(user.locale) ? user.locale : 'de',
          handle: user.username,
          domain: emailDomain(row.email),
          code,
          minutes: VERIFICATION_EMAIL_CODE_MINUTES,
          origin: this.env.APP_ORIGIN,
        }),
        verificationId: row.id,
      });
    } catch (error) {
      // Not queued: give the code back so a failed delivery does not use up the limit.
      await this.db.verificationRequest.updateMany({
        where: { id: row.id, emailSends: row.emailSends + 1 },
        data: { ...emailReset, emailSends: row.emailSends, emailSentAt: row.emailSentAt },
      });
      this.log.warn({ errorType: (error as Error).name }, 'Verification mail not queued');
      throw new ServiceUnavailableException('Der Code konnte gerade nicht gesendet werden.');
    }
    await this.db.auditEvent.create({
      data: { userId: row.userId, action: 'verification.email-sent:' + row.id },
    });
  }

  private async openRequest(userId: string) {
    const row = await this.db.verificationRequest.findFirst({
      where: { userId, status: 'PENDING' },
    });
    if (!row) throw new NotFoundException('Kein offener Antrag.');
    return row;
  }

  private async blocked(
    userId: string,
    rows: RequestRow[],
  ): Promise<{ blocked: VerificationBlock; until: string | null }> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { visibility: true },
    });
    if (await activeRestriction(this.db, userId, 'MUTE'))
      return { blocked: 'SANCTIONED', until: null };
    if (user?.visibility !== 'PUBLIC') return { blocked: 'PRIVATE_PROFILE', until: null };
    const lastRejection = rows.find((row) => row.status === 'REJECTED' || row.status === 'REVOKED');
    if (lastRejection?.decidedAt) {
      const until = lastRejection.decidedAt.getTime() + VERIFICATION_COOLDOWN_DAYS * DAY;
      if (until > Date.now()) return { blocked: 'COOLDOWN', until: new Date(until).toISOString() };
    }
    return { blocked: null, until: null };
  }

  async mine(userId: string): Promise<MyVerification> {
    const [rows, count] = await Promise.all([
      this.db.verificationRequest.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 6,
      }),
      this.db.verificationRequest.count({ where: { userId } }),
    ]);
    const current = rows.find((row) => row.status === 'PENDING' || row.status === 'APPROVED');
    const approvals =
      current?.status === 'PENDING'
        ? await this.db.verificationVote.count({
            where: { requestId: current.id, verdict: 'APPROVE' },
          })
        : 0;
    return {
      current: current ? requestItem(current) : null,
      history: rows
        .filter((row) => row !== current)
        .slice(0, 5)
        .map(requestItem),
      code: proofCode(userId, count),
      ...(await this.blocked(userId, rows)),
      approvals,
      emailAvailable: this.notifications.mailAvailable,
    };
  }

  async submit(userId: string, body: unknown): Promise<MyVerification> {
    const input = parse(verificationRequestInput, body);
    const rows = await this.db.verificationRequest.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 6,
    });
    if (rows.some((row) => row.status === 'PENDING'))
      throw new ConflictException('Du hast bereits einen offenen Antrag.');
    if (rows.some((row) => row.status === 'APPROVED'))
      throw new ConflictException('Dein Profil ist bereits verifiziert.');
    const { blocked, until } = await this.blocked(userId, rows);
    if (blocked === 'SANCTIONED')
      throw new ForbiddenException('Dein Konto ist gerade eingeschränkt.');
    if (blocked === 'PRIVATE_PROFILE')
      throw new ForbiddenException('Verifiziert werden nur öffentliche Profile.');
    if (blocked === 'COOLDOWN')
      throw new ConflictException(
        'Ein neuer Antrag ist ab ' + new Date(until!).toLocaleDateString('de-DE') + ' möglich.',
      );
    const email = input.method === 'EMAIL' ? input.email! : null;
    if (email) this.requireMail();
    const proofUrl = email
      ? input.links[emailLinkIndex(email, input.links)]!.url
      : input.links[input.proofIndex]!.url;
    const count = await this.db.verificationRequest.count({ where: { userId } });
    let created: RequestRow;
    try {
      [created] = await this.db.$transaction([
        this.db.verificationRequest.create({
          data: {
            userId,
            category: input.category,
            publicName: input.publicName,
            reason: input.reason,
            links: input.links.map((link) => ({ url: link.url })),
            proofUrl,
            code: proofCode(userId, count),
            showLinks: input.showLinks,
            method: input.method,
            email,
          },
        }),
        this.db.auditEvent.create({ data: { userId, action: 'verification.request' } }),
      ]);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException('Du hast bereits einen offenen Antrag.');
      throw error;
    }
    // The request stands even if the first mail fails; the page offers to send it again.
    if (email) await this.sendCode(created).catch(() => undefined);
    return this.mine(userId);
  }

  /** Sends the next code to the request's address (waiting times and limit apply). */
  async resendCode(userId: string): Promise<MyVerification> {
    await this.sendCode(await this.openRequest(userId));
    return this.mine(userId);
  }

  /** Checks a mail code. Five wrong entries void the code; the request still needs reviewers. */
  async confirmCode(userId: string, body: unknown): Promise<MyVerification> {
    const { code } = parse(verificationEmailCodeInput, body);
    const row = await this.openRequest(userId);
    if (row.method !== 'EMAIL') throw new ConflictException('Kein E-Mail-Nachweis.');
    if (row.emailVerifiedAt) throw new ConflictException('Die Adresse ist bereits bestätigt.');
    if (
      !row.emailCodeHash ||
      !row.emailCodeExpiresAt ||
      row.emailCodeExpiresAt.getTime() <= Date.now() ||
      row.emailAttempts >= VERIFICATION_EMAIL_ATTEMPTS
    )
      throw new ConflictException('Der Code ist nicht mehr gültig. Fordere einen neuen an.');
    const expected = Buffer.from(row.emailCodeHash, 'hex');
    const given = Buffer.from(this.codeHash(row.id, code), 'hex');
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
      const attempts = row.emailAttempts + 1;
      await this.db.verificationRequest.updateMany({
        where: { id: row.id, emailCodeHash: row.emailCodeHash },
        data:
          attempts >= VERIFICATION_EMAIL_ATTEMPTS
            ? { emailAttempts: attempts, emailCodeHash: null, emailCodeExpiresAt: null }
            : { emailAttempts: { increment: 1 } },
      });
      const left = VERIFICATION_EMAIL_ATTEMPTS - attempts;
      throw new BadRequestException(
        left > 0
          ? 'Der Code stimmt nicht. Noch ' + left + (left === 1 ? ' Versuch.' : ' Versuche.')
          : 'Der Code stimmt nicht. Fordere einen neuen an.',
      );
    }
    const updated = await this.db.verificationRequest.updateMany({
      where: { id: row.id, emailCodeHash: row.emailCodeHash, status: 'PENDING' },
      data: { emailVerifiedAt: new Date(), emailCodeHash: null, emailCodeExpiresAt: null },
    });
    if (!updated.count) throw new ConflictException('Der Code ist nicht mehr gültig.');
    await this.db.auditEvent.create({
      data: { userId, action: 'verification.email-confirmed:' + row.id },
    });
    return this.mine(userId);
  }

  /**
   * Moves an open request to the other proof, or to a corrected address. Approvals given for
   * the previous proof no longer apply and are dropped; rejections stay. The mail counter is
   * kept, so switching back and forth does not reset the limit.
   */
  async changeMethod(userId: string, body: unknown): Promise<MyVerification> {
    const input = parse(verificationMethodInput, body);
    const row = await this.openRequest(userId);
    const links = linksOf(row.links);
    if (input.method === 'CHANNEL') {
      const link = links[input.proofIndex];
      if (!link) throw new BadRequestException('Der Nachweis-Link muss einer deiner Links sein.');
      await this.db.$transaction([
        this.db.verificationRequest.update({
          where: { id: row.id },
          data: { method: 'CHANNEL', proofUrl: link.url, email: null, ...emailReset },
        }),
        this.db.verificationVote.deleteMany({ where: { requestId: row.id, verdict: 'APPROVE' } }),
        this.db.auditEvent.create({
          data: { userId, action: 'verification.method-channel:' + row.id },
        }),
      ]);
      return this.mine(userId);
    }
    if (!VERIFICATION_EMAIL_CATEGORIES.includes(row.category as VerificationCategory))
      throw new BadRequestException(
        'Den E-Mail-Weg gibt es für Organisationen sowie Film & Fernsehen.',
      );
    this.requireMail();
    const index = emailLinkIndex(input.email, links);
    if (index < 0)
      throw new BadRequestException(
        'Die Adresse muss zur Domain einer deiner angegebenen Websites gehören.',
      );
    if (row.method === 'EMAIL' && row.email === input.email && row.emailVerifiedAt)
      throw new ConflictException('Diese Adresse ist bereits bestätigt.');
    this.assertCanSend(row);
    const [moved] = await this.db.$transaction([
      this.db.verificationRequest.update({
        where: { id: row.id },
        data: { method: 'EMAIL', proofUrl: links[index]!.url, email: input.email, ...emailReset },
      }),
      this.db.verificationVote.deleteMany({ where: { requestId: row.id, verdict: 'APPROVE' } }),
      this.db.auditEvent.create({
        data: { userId, action: 'verification.method-email:' + row.id },
      }),
    ]);
    await this.sendCode(moved);
    return this.mine(userId);
  }

  /** Withdraws an open request or gives an active verification back. */
  async withdraw(userId: string): Promise<MyVerification> {
    const row = await this.db.verificationRequest.findFirst({
      where: { userId, status: { in: ['PENDING', 'APPROVED'] } },
    });
    if (!row) throw new NotFoundException('Kein offener Antrag.');
    await this.db.$transaction([
      this.db.verificationRequest.update({
        where: { id: row.id },
        data: {
          status: 'WITHDRAWN',
          emailCodeHash: null,
          emailCodeExpiresAt: null,
          ...(row.status === 'PENDING' ? { decidedAt: new Date() } : {}),
        },
      }),
      this.db.auditEvent.create({
        data: { userId, action: 'verification.withdraw:' + row.id },
      }),
    ]);
    return this.mine(userId);
  }

  private async queueItems(rows: QueueRow[], viewerId: string): Promise<VerificationQueueItem[]> {
    const ids = [...new Set(rows.map((row) => row.userId))];
    const [followers, entries, requests] = ids.length
      ? await Promise.all([
          this.db.follow.groupBy({
            by: ['followingId'],
            where: { followingId: { in: ids } },
            _count: { _all: true },
          }),
          this.db.userMediaEntry.groupBy({
            by: ['userId'],
            where: { userId: { in: ids }, status: { not: null } },
            _count: { _all: true },
          }),
          this.db.verificationRequest.groupBy({
            by: ['userId'],
            where: { userId: { in: ids } },
            _count: { _all: true },
          }),
        ])
      : [[], [], []];
    const followersOf = new Map(followers.map((row) => [row.followingId, row._count._all]));
    const entriesOf = new Map(entries.map((row) => [row.userId, row._count._all]));
    const requestsOf = new Map(requests.map((row) => [row.userId, row._count._all]));
    return rows.map((row) => {
      const counted = tally(row.votes);
      const mine = row.votes.find((vote) => vote.reviewerId === viewerId);
      return {
        ...requestItem(row),
        user: toRef(row.user),
        account: {
          memberSince: row.user.createdAt.toISOString(),
          visibility: row.user.visibility,
          followers: followersOf.get(row.userId) ?? 0,
          entries: entriesOf.get(row.userId) ?? 0,
          previousRequests: Math.max(0, (requestsOf.get(row.userId) ?? 1) - 1),
        },
        votes: row.votes.map((vote) => ({
          reviewer: toRef(vote.reviewer),
          role: vote.admin ? ('ADMIN' as const) : ('MODERATOR' as const),
          verdict: vote.verdict as 'APPROVE' | 'REJECT',
          codeConfirmed: vote.codeConfirmed,
          comment: vote.comment,
          createdAt: vote.updatedAt.toISOString(),
        })),
        tally: {
          approvals: counted.approvals,
          rejections: counted.rejections,
          adminApproved: counted.adminApproved,
        },
        myVote: (mine?.verdict as 'APPROVE' | 'REJECT' | undefined) ?? null,
        canVote: row.status === 'PENDING' && row.userId !== viewerId,
        decidedBy: row.decidedBy ? toRef(row.decidedBy) : null,
      };
    });
  }

  async queue(viewerId: string, query: unknown): Promise<VerificationQueue> {
    const { status } = parse(verificationQueueQuery, query ?? {});
    const [rows, pending] = await Promise.all([
      this.db.verificationRequest.findMany({
        where:
          status === 'PENDING'
            ? { status: 'PENDING' }
            : { status: { in: ['APPROVED', 'REJECTED', 'REVOKED'] } },
        orderBy: status === 'PENDING' ? { createdAt: 'asc' } : { decidedAt: 'desc' },
        take: 50,
        include: queueInclude,
      }),
      this.db.verificationRequest.count({ where: { status: 'PENDING' } }),
    ]);
    return { items: await this.queueItems(rows, viewerId), pending };
  }

  /**
   * A reviewer's verdict. One admin or two votes decide either way; an approval must confirm
   * that the proof code was found on the given channel. Nobody reviews their own request.
   */
  async vote(reviewerId: string, roles: Roles, id: string, body: unknown) {
    if (!roles.admin && !roles.moderator)
      throw new ForbiddenException('Moderationsrolle erforderlich.');
    const input = parse(verificationVoteInput, body);
    const outcome = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "VerificationRequest" WHERE id = ${id}::uuid FOR UPDATE`;
      const row = await tx.verificationRequest.findUnique({ where: { id } });
      if (!row) throw new NotFoundException('Antrag nicht gefunden.');
      if (row.status !== 'PENDING')
        throw new ConflictException('Über diesen Antrag wurde bereits entschieden.');
      if (row.userId === reviewerId)
        throw new ForbiddenException('Über den eigenen Antrag entscheiden andere.');
      if (input.verdict === 'APPROVE' && row.method === 'EMAIL' && !row.emailVerifiedAt)
        throw new ConflictException(
          'Die E-Mail-Adresse ist noch nicht bestätigt. Zustimmen geht erst danach.',
        );
      const data = {
        verdict: input.verdict,
        comment: input.comment,
        codeConfirmed: input.verdict === 'APPROVE' && input.codeConfirmed,
        admin: roles.admin,
      };
      await tx.verificationVote.upsert({
        where: { requestId_reviewerId: { requestId: id, reviewerId } },
        create: { requestId: id, reviewerId, ...data },
        update: data,
      });
      const counted = tally(await tx.verificationVote.findMany({ where: { requestId: id } }));
      const decided: 'APPROVED' | 'REJECTED' | null =
        input.verdict === 'APPROVE' && counted.approved
          ? 'APPROVED'
          : input.verdict === 'REJECT' && counted.rejected
            ? 'REJECTED'
            : null;
      if (decided)
        await tx.verificationRequest.update({
          where: { id },
          data: {
            status: decided,
            decidedById: reviewerId,
            decidedAt: new Date(),
            decisionReason: input.comment || null,
          },
        });
      await tx.auditEvent.create({
        data: {
          userId: reviewerId,
          action: 'verification.vote-' + input.verdict.toLowerCase() + ':' + id,
        },
      });
      return { decided, userId: row.userId };
    });
    if (outcome.decided)
      await this.notifications.verificationNotice(outcome.userId, outcome.decided);
    return this.queue(reviewerId, { status: 'PENDING' });
  }

  /** Lets a requester receive codes again after the limit; any moderator or admin can do it. */
  async unlockEmail(reviewerId: string, roles: Roles, id: string) {
    if (!roles.admin && !roles.moderator)
      throw new ForbiddenException('Moderationsrolle erforderlich.');
    const row = await this.db.verificationRequest.findUnique({ where: { id } });
    if (!row || row.status !== 'PENDING' || row.method !== 'EMAIL' || row.emailVerifiedAt)
      throw new ConflictException('Für diesen Antrag ist nichts freizuschalten.');
    if (row.userId === reviewerId)
      throw new ForbiddenException('Über den eigenen Antrag entscheiden andere.');
    const updated = await this.db.verificationRequest.updateMany({
      where: { id, status: 'PENDING', emailSends: row.emailSends },
      data: { emailSends: 0, emailUnlocks: { increment: 1 }, ...emailReset },
    });
    if (!updated.count) throw new ConflictException('Der Antrag wurde gerade geändert.');
    await this.db.auditEvent.create({
      data: { userId: reviewerId, action: 'verification.unlock-email:' + id },
    });
    await this.notifications.verificationNotice(row.userId, 'UNLOCKED');
    return this.queue(reviewerId, { status: 'PENDING' });
  }

  /** Admins take a verification back, e.g. after an account changed hands. */
  async revoke(adminId: string, roles: Roles, id: string, body: unknown) {
    if (!roles.admin) throw new ForbiddenException('Nur Admins können Verifizierungen entziehen.');
    const { reason } = parse(verificationRevokeInput, body);
    const row = await this.db.verificationRequest.findUnique({ where: { id } });
    if (!row || row.status !== 'APPROVED')
      throw new ConflictException('Dieses Profil ist nicht (mehr) verifiziert.');
    const updated = await this.db.verificationRequest.updateMany({
      where: { id, status: 'APPROVED' },
      data: {
        status: 'REVOKED',
        decidedById: adminId,
        decidedAt: new Date(),
        decisionReason: reason,
      },
    });
    if (!updated.count) throw new ConflictException('Dieses Profil ist nicht (mehr) verifiziert.');
    await this.db.auditEvent.create({
      data: { userId: adminId, action: 'verification.revoke:' + id },
    });
    await this.notifications.verificationNotice(row.userId, 'REVOKED');
    return this.queue(adminId, { status: 'DECIDED' });
  }
}

@ApiTags('Verification')
@ApiCookieAuth()
@Controller('me/verification')
class MyVerificationController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(VerificationService) private readonly verification: VerificationService,
  ) {}
  @Get() async mine(@Req() req: Request): Promise<MyVerification> {
    return this.verification.mine((await this.auth.require(req)).userId);
  }
  @Post()
  @ApiOperation({ summary: 'Ask for a verified badge (reason, official links, proof code)' })
  async submit(@Req() req: Request, @Body() body: unknown): Promise<MyVerification> {
    return this.verification.submit((await this.auth.require(req)).userId, body);
  }
  @Post('email/send')
  @HttpCode(200)
  @ApiOperation({ summary: 'Send the next mail code (waiting times, five per unlock)' })
  async resend(@Req() req: Request): Promise<MyVerification> {
    return this.verification.resendCode((await this.auth.require(req)).userId);
  }
  @Post('email/confirm')
  @HttpCode(200)
  @ApiOperation({ summary: 'Confirm the official address with the mailed code' })
  async confirm(@Req() req: Request, @Body() body: unknown): Promise<MyVerification> {
    return this.verification.confirmCode((await this.auth.require(req)).userId, body);
  }
  @Put('method')
  @ApiOperation({ summary: 'Switch between the channel code and the mail proof' })
  async method(@Req() req: Request, @Body() body: unknown): Promise<MyVerification> {
    return this.verification.changeMethod((await this.auth.require(req)).userId, body);
  }
  @Delete()
  @HttpCode(200)
  @ApiOperation({ summary: 'Withdraw an open request or give the badge back' })
  async withdraw(@Req() req: Request): Promise<MyVerification> {
    return this.verification.withdraw((await this.auth.require(req)).userId);
  }
}

@ApiTags('Verification')
@ApiCookieAuth()
@Controller('moderation/verification')
class VerificationModerationController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(VerificationService) private readonly verification: VerificationService,
  ) {}
  private async reviewer(req: Request) {
    const session = await this.auth.require(req);
    const roles = rolesOf(session.roles);
    if (!roles.admin && !roles.moderator)
      throw new ForbiddenException('Moderationsrolle erforderlich.');
    return { userId: session.userId, roles };
  }
  @Get() async queue(@Req() req: Request, @Query() query: unknown): Promise<VerificationQueue> {
    return this.verification.queue((await this.reviewer(req)).userId, query);
  }
  @Put(':id/vote')
  @ApiOperation({ summary: 'Approve or reject; one admin or two moderators decide' })
  async vote(
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
  ): Promise<VerificationQueue> {
    const { userId, roles } = await this.reviewer(req);
    return this.verification.vote(userId, roles, id, body);
  }
  @Post(':id/unlock-email')
  @HttpCode(200)
  @ApiOperation({ summary: 'Allow new mail codes after the limit (moderators, admins)' })
  async unlock(
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<VerificationQueue> {
    const { userId, roles } = await this.reviewer(req);
    return this.verification.unlockEmail(userId, roles, id);
  }
  @Post(':id/revoke')
  @HttpCode(200)
  @ApiOperation({ summary: 'Revoke a verification (admins)' })
  async revoke(
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
  ): Promise<VerificationQueue> {
    const { userId, roles } = await this.reviewer(req);
    return this.verification.revoke(userId, roles, id, body);
  }
}

@Module({
  imports: [AuthModule, NotificationsModule],
  controllers: [MyVerificationController, VerificationModerationController],
  providers: [VerificationService],
  exports: [VerificationService],
})
export class VerificationModule {}
