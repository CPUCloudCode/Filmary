import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Redis } from 'ioredis';
import {
  accountDeletionInput,
  type AccountDeletionResult,
  type AccountSession,
} from '@filmary/contracts';
import { CACHE, DB, LOG, type Logger, type PrismaClient } from '../platform.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService, sessionHash } from '../auth/auth.service.js';
import { purgeMailJobs } from '../notifications/mail-jobs.js';
import { TmdbModule } from '../tmdb/tmdb.module.js';
import { TmdbService } from '../tmdb/tmdb.service.js';

/** Public session id: a prefix of the (already hashed) Redis key, never the cookie value. */
const publicId = (hash: string) => hash.slice(0, 20);
const iso = (value: number | undefined) => (value ? new Date(value).toISOString() : null);

@Injectable()
export class AccountService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(LOG) private readonly log: Logger,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(TmdbService) private readonly tmdb: TmdbService,
  ) {}

  async sessions(userId: string, current: string | null): Promise<AccountSession[]> {
    const rows = await this.auth.listSessions(userId);
    return rows
      .map(({ hash, session }) => ({
        id: publicId(hash),
        device: session.device ?? '',
        createdAt: iso(session.createdAt),
        lastActiveAt: iso(session.validatedAt),
        persistent: !!session.persistent,
        current: hash === current,
      }))
      .sort(
        (a, b) =>
          Number(b.current) - Number(a.current) ||
          (b.lastActiveAt ?? '').localeCompare(a.lastActiveAt ?? ''),
      );
  }

  /** Ends one other session, or all other sessions when `id` is null. */
  async end(userId: string, current: string | null, id: string | null) {
    const rows = await this.auth.listSessions(userId);
    const targets = rows
      .map((row) => row.hash)
      .filter((hash) => hash !== current && (id === null || publicId(hash) === id));
    if (id !== null && !targets.length) {
      if (current && publicId(current) === id)
        throw new BadRequestException('Dieses Gerät meldest du über „Abmelden“ ab.');
      throw new NotFoundException('Sitzung nicht gefunden.');
    }
    return { ended: await this.auth.endSessions(userId, targets) };
  }

  /**
   * Deletes every piece of Filmary data of the account in one transaction (database cascades and
   * triggers keep other people's replies intact), then ends all its sessions and removes the
   * account's cache entries. The sign-in identity is deleted afterwards by Keycloak itself.
   */
  async delete(userId: string, body: unknown): Promise<AccountDeletionResult> {
    const parsed = accountDeletionInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Bitte bestätige mit deinem Nutzernamen.');
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { username: true, email: true },
    });
    if (!user) throw new NotFoundException('Konto nicht gefunden.');
    if (parsed.data.confirm.replace(/^@/, '').toLowerCase() !== user.username)
      throw new BadRequestException('Der Nutzername stimmt nicht.');
    const sessions = await this.auth.listSessions(userId);
    try {
      await this.tmdb.withAccountDeletion(userId, () =>
        this.db.user.delete({ where: { id: userId } }),
      );
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'P2003')
        throw new ConflictException(
          'Dieses Konto kann gerade nicht gelöscht werden, weil es noch eine Verwaltungsrolle hat.',
        );
      throw error;
    }
    // App sessions only: the Keycloak session stays, so its deletion step needs no new login.
    await Promise.allSettled(
      sessions.map(async ({ hash, session }) => {
        await this.redis.del('session:' + hash);
        if (session.sid) await this.redis.srem('sid:' + sessionHash(session.sid), hash);
      }),
    );
    // The deleted DB identity immediately invalidates every app session. A Redis outage must
    // not prevent the browser from continuing to Keycloak's deletion confirmation.
    await Promise.all([
      this.purgeCache(userId).catch(() => this.log.warn('Deleted account cache cleanup deferred')),
      purgeMailJobs(this.redis, userId, user.email).catch(() =>
        this.log.warn('Deleted account mail cleanup deferred; delivery checks the DB identity'),
      ),
    ]);
    this.log.info('Account deleted');
    return { next: '/api/auth/delete-login?returnTo=/account-deleted' };
  }

  /**
   * Removes cache and index keys that carry the account id. Queue keys (`bull:*`) stay: deleting
   * a job hash leaves its id in the queue's sets, and the worker would then run it without data.
   * Queued jobs of a deleted account find no user and end on their own (mail: `purgeMailJobs`).
   */
  private async purgeCache(userId: string) {
    let cursor = '0';
    do {
      const [next, found] = await this.redis.scan(
        cursor,
        'MATCH',
        '*' + userId + '*',
        'COUNT',
        500,
      );
      cursor = next;
      const keys = found.filter((key) => !key.startsWith('bull:'));
      if (keys.length) await this.redis.del(...keys);
    } while (cursor !== '0');
  }
}

@ApiTags('Account')
@ApiCookieAuth()
@Controller('me')
class AccountController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(AccountService) private readonly account: AccountService,
  ) {}
  @Get('sessions') async sessions(@Req() req: Request) {
    const { userId } = await this.auth.require(req);
    return { items: await this.account.sessions(userId, this.auth.currentSessionHash(req)) };
  }
  @Delete('sessions') async endOthers(@Req() req: Request) {
    const { userId } = await this.auth.require(req);
    return this.account.end(userId, this.auth.currentSessionHash(req), null);
  }
  @Delete('sessions/:id') async endOne(@Req() req: Request, @Param('id') id: string) {
    const { userId } = await this.auth.require(req);
    if (!/^[0-9a-f]{20}$/.test(id)) throw new BadRequestException('Ungültige Sitzung.');
    return this.account.end(userId, this.auth.currentSessionHash(req), id);
  }
  @Post('account/delete') @HttpCode(200) async delete(
    @Req() req: Request,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { userId } = await this.auth.require(req);
    const result = await this.account.delete(userId, body);
    res.clearCookie(this.auth.cookieName, {
      httpOnly: true,
      secure: this.auth.secure,
      sameSite: 'lax',
      path: '/',
    });
    return result;
  }
}

@Module({
  imports: [AuthModule, TmdbModule],
  controllers: [AccountController],
  providers: [AccountService],
})
export class AccountModule {}
