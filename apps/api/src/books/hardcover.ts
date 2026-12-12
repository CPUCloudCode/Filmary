import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { z } from 'zod';
import {
  hardcoverBadge,
  type HardcoverConnectionInfo,
  type HardcoverSettings,
  type HardcoverSyncSummary,
} from '@filmary/contracts';
import { HARDCOVER_BOOK_FIELDS, hardcoverBookRecord, hardcoverBookSchema } from '@filmary/metadata';
import type { Prisma } from '@filmary/database';
import { decrypt, encrypt } from '../auth/auth.service.js';
import {
  CACHE,
  DB,
  ENV,
  LOG,
  type Environment,
  type Logger,
  type PrismaClient,
} from '../platform.js';
import {
  HARDCOVER_OAUTH,
  HARDCOVER_SCOPES,
  HardcoverAuthError,
  HardcoverRateLimit,
  HardcoverUserClient,
  hardcoverRevoke,
  hardcoverToken,
  pkce,
} from './hardcover-client.js';
import { BookIngestService } from './ingest.js';
import { acquireLease } from '../sync/redis-lease.js';
import { bookReviewVisibility } from './visibility.js';

type Connection = Prisma.HardcoverConnectionGetPayload<object>;
class SyncInterrupted extends Error {}

function connectionVersion(row: Connection) {
  return { userId: row.userId, generation: row.generation };
}
type Status = 'PLANNING' | 'READING' | 'COMPLETED' | 'ON_HOLD' | 'DROPPED' | 'REREADING';
const HOUR = 3600000;
/** Manual syncs: one start per two minutes per account. */
const MANUAL_PAUSE = 120;
const statusFrom: Record<number, Status | null> = {
  1: 'PLANNING',
  2: 'READING',
  3: 'COMPLETED',
  4: 'ON_HOLD',
  5: 'DROPPED',
  6: null,
};
const statusTo: Record<Status, number> = {
  PLANNING: 1,
  READING: 2,
  REREADING: 2,
  COMPLETED: 3,
  ON_HOLD: 4,
  DROPPED: 5,
};
const privacyTo = { PUBLIC: 1, FOLLOWERS: 2, PRIVATE: 3 } as const;
/** Hardcover rates 0.5–5 stars; Filmary 1–100 (one star = 20 points, rounded to half stars). */
export const ratingFrom = (value: number | null | undefined) =>
  value && value > 0 ? Math.max(1, Math.min(100, Math.round(value * 20))) : null;
export const ratingTo = (value: number | null) =>
  value === null ? null : Math.max(0.5, Math.min(5, Math.round(value / 10) / 2));
const date = (value: string | null | undefined) =>
  value && /^\d{4}-\d{2}-\d{2}/.test(value) ? new Date(value.slice(0, 10) + 'T00:00:00Z') : null;
const isoDay = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : null);

const read = z.object({
  id: z.number().int(),
  started_at: z.string().nullable().optional(),
  finished_at: z.string().nullable().optional(),
  progress_pages: z.number().int().nullable().optional(),
});
const userBook = z.object({
  id: z.number().int().positive(),
  book_id: z.number().int().positive(),
  status_id: z.number().int(),
  rating: z.number().nullable().optional(),
  read_count: z.number().int().nullable().optional(),
  updated_at: z.string().nullable().optional(),
  has_review: z.boolean().nullable().optional(),
  review_markdown: z.string().nullable().optional(),
  review_raw: z.string().nullable().optional(),
  review_has_spoilers: z.boolean().nullable().optional(),
  edition: z
    .object({ isbn_13: z.string().nullable().optional(), pages: z.number().nullable().optional() })
    .nullable()
    .optional(),
  user_book_reads: z.array(read).default([]),
  book: hardcoverBookSchema,
});
type UserBook = z.infer<typeof userBook>;
const emptySummary = (): HardcoverSyncSummary => ({
  imported: 0,
  updated: 0,
  pushed: 0,
  reviews: 0,
  lists: 0,
  goals: 0,
  follows: 0,
  skipped: 0,
  partial: false,
});
const settingsOf = (row: Connection): HardcoverSettings => ({
  mode: row.mode as HardcoverSettings['mode'],
  schedule: row.schedule as HardcoverSettings['schedule'],
  intervalHours: row.intervalHours as HardcoverSettings['intervalHours'],
  syncReviews: row.syncReviews,
  syncLists: row.syncLists,
  syncGoals: row.syncGoals,
  syncFollows: row.syncFollows,
  showBadge: row.showBadge,
});

/**
 * Connected Hardcover accounts: OAuth (confidential client with PKCE, issuer check), encrypted
 * tokens, and a sync that is one-way (Hardcover → Filmary) or two-way. Per item the newer change
 * wins; deletions are never propagated except for list entries and follows, which are compared
 * with the state of the previous sync. Private notes never leave Filmary.
 */
@Injectable()
export class HardcoverService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private stopping = false;
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Environment,
    @Inject(LOG) private readonly log: Logger,
    @Inject(BookIngestService) private readonly ingest: BookIngestService,
  ) {}
  get configured() {
    return !!(this.env.HARDCOVER_OAUTH_CLIENT_ID && this.env.HARDCOVER_OAUTH_CLIENT_SECRET);
  }
  private get client() {
    return {
      id: this.env.HARDCOVER_OAUTH_CLIENT_ID,
      secret: this.env.HARDCOVER_OAUTH_CLIENT_SECRET,
    };
  }
  get redirectUri() {
    return (
      this.env.HARDCOVER_OAUTH_REDIRECT_URI ?? this.env.APP_ORIGIN + '/api/books/hardcover/callback'
    );
  }
  onModuleInit() {
    if (!this.configured) return;
    this.timer = setInterval(() => {
      void this.scheduled().catch((error) =>
        this.log.warn({ error: String(error) }, 'Hardcover sync round deferred'),
      );
    }, 10 * 60000);
    this.timer.unref();
  }
  onModuleDestroy() {
    this.stopping = true;
    clearInterval(this.timer);
  }

  private async changeConnection<T>(userId: string, action: () => Promise<T>) {
    const lease = await acquireLease(this.redis, 'hardcover:sync:' + userId);
    if (!lease) throw new ConflictException('Bitte warte, bis der Hardcover-Abgleich beendet ist.');
    try {
      return await action();
    } finally {
      await lease.release();
    }
  }

  /* ───────────── Connection ───────────── */

  async info(userId: string): Promise<HardcoverConnectionInfo> {
    const row = await this.db.hardcoverConnection.findUnique({ where: { userId } });
    const syncing = !!(await this.redis.get('hardcover:sync:' + userId).catch(() => null));
    if (!row)
      return {
        available: this.configured,
        connected: false,
        username: null,
        avatarUrl: null,
        roles: [],
        badge: null,
        settings: null,
        lastSyncAt: null,
        lastSyncStatus: null,
        lastSyncSummary: null,
        lastError: null,
        nextSyncAt: null,
        syncing: false,
      };
    const summary = z
      .object({
        imported: z.number(),
        updated: z.number(),
        pushed: z.number(),
        reviews: z.number(),
        lists: z.number(),
        goals: z.number(),
        follows: z.number(),
        skipped: z.number(),
        partial: z.boolean(),
      })
      .safeParse(row.lastSyncSummary);
    return {
      available: this.configured,
      connected: true,
      username: row.username,
      avatarUrl: row.avatarUrl,
      roles: row.roles,
      badge: hardcoverBadge(row.roles, row.supporter),
      settings: settingsOf(row),
      lastSyncAt: row.lastSyncAt?.toISOString() ?? null,
      lastSyncStatus: row.lastSyncStatus as HardcoverConnectionInfo['lastSyncStatus'],
      lastSyncSummary: summary.success ? summary.data : null,
      lastError: row.lastError,
      nextSyncAt:
        row.schedule === 'AUTO' && row.mode !== 'OFF'
          ? new Date(
              (row.lastSyncAt?.getTime() ?? Date.now()) + row.intervalHours * HOUR,
            ).toISOString()
          : null,
      syncing,
    };
  }
  /** Step 1: PKCE + state, bound to the signed-in account for ten minutes. */
  async start(userId: string) {
    if (!this.configured)
      throw new ServiceUnavailableException('Die Hardcover-Verbindung ist nicht eingerichtet.');
    const { verifier, challenge, state } = pkce();
    await this.redis.set(
      'hardcover:oauth:' + state,
      JSON.stringify({ userId, verifier }),
      'EX',
      600,
    );
    return (
      HARDCOVER_OAUTH.authorize +
      '?' +
      new URLSearchParams({
        response_type: 'code',
        client_id: this.client.id,
        redirect_uri: this.redirectUri,
        scope: HARDCOVER_SCOPES.join(' '),
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      })
    );
  }
  /** Step 2: state, account and issuer checks, token exchange, profile; returns a page path. */
  async callback(userId: string | null, query: Record<string, unknown>) {
    const back = (result: string) => '/settings?section=connections&hardcover=' + result;
    const state = typeof query.state === 'string' ? query.state : '';
    const stored = state
      ? await this.redis.getdel('hardcover:oauth:' + state).catch(() => null)
      : null;
    if (typeof query.error === 'string') return back('denied');
    if (!stored || !userId) return back('expired');
    const parsed = z
      .object({ userId: z.uuid(), verifier: z.string() })
      .safeParse(JSON.parse(stored));
    if (!parsed.success || parsed.data.userId !== userId) return back('expired');
    if (query.iss !== HARDCOVER_OAUTH.issuer || typeof query.code !== 'string')
      return back('failed');
    try {
      const tokens = await hardcoverToken(this.client, {
        grant_type: 'authorization_code',
        code: query.code,
        redirect_uri: this.redirectUri,
        code_verifier: parsed.data.verifier,
      });
      const client = new HardcoverUserClient(async () => tokens.accessToken, 0, 5);
      const me = await this.me(client);
      const taken = await this.db.hardcoverConnection.findUnique({
        where: { hardcoverUserId: me.id },
      });
      if (taken && taken.userId !== userId) {
        await hardcoverRevoke(this.client, tokens.refreshToken ?? tokens.accessToken);
        return back('taken');
      }
      const key = this.env.SESSION_ENCRYPTION_KEY;
      const data = {
        hardcoverUserId: me.id,
        username: me.username,
        avatarUrl: me.avatar,
        roles: me.roles,
        supporter: me.supporter,
        accessToken: encrypt(tokens.accessToken, key),
        refreshToken: tokens.refreshToken ? encrypt(tokens.refreshToken, key) : null,
        expiresAt: tokens.expiresAt,
        scopes: tokens.scopes,
        lastError: null,
      };
      await this.changeConnection(userId, () =>
        this.db.$transaction(async (tx) => {
          const previous = await tx.hardcoverConnection.findUnique({ where: { userId } });
          const switched = previous && previous.hardcoverUserId !== me.id;
          if (switched) await this.clearLinks(tx, userId);
          const connection = { ...data, generation: randomUUID() };
          if (previous) {
            await tx.hardcoverConnection.update({
              where: connectionVersion(previous),
              data: {
                ...connection,
                ...(switched
                  ? {
                      followSnapshot: [],
                      lastSyncAt: null,
                      lastSyncStatus: null,
                      lastSyncSummary: {},
                    }
                  : {}),
              },
            });
          } else {
            await tx.hardcoverConnection.create({ data: { userId, ...connection } });
          }
        }),
      );
      // The first import starts right away in the background.
      void this.run(userId).catch(() => undefined);
      return back('connected');
    } catch (error) {
      this.log.warn({ error: String(error) }, 'Hardcover connection failed');
      return back('failed');
    }
  }
  async settings(userId: string, input: HardcoverSettings) {
    await this.changeConnection(userId, async () => {
      const changed = await this.db.hardcoverConnection.updateMany({
        where: { userId },
        data: { ...input, generation: randomUUID() },
      });
      if (!changed.count) throw new NotFoundException('Kein Hardcover-Konto verbunden.');
    });
    return this.info(userId);
  }
  /** Revokes the tokens at Hardcover; synced Filmary data stays, only the links are removed. */
  async disconnect(userId: string) {
    await this.changeConnection(userId, async () => {
      const row = await this.db.hardcoverConnection.findUnique({ where: { userId } });
      if (!row) return;
      await this.db.$transaction(async (tx) => {
        await tx.hardcoverConnection.delete({ where: connectionVersion(row) });
        await this.clearLinks(tx, userId);
      });
      await hardcoverRevoke(
        this.client,
        decrypt(row.refreshToken ?? row.accessToken, this.env.SESSION_ENCRYPTION_KEY),
      ).catch(() => undefined);
    });
  }

  private async clearLinks(tx: Prisma.TransactionClient, userId: string) {
    await tx.$executeRaw`UPDATE "BookEntry" SET "hardcoverUserBookId" = NULL, "hardcoverSyncedAt" = NULL WHERE "userId" = ${userId}::uuid`;
    await tx.$executeRaw`UPDATE "BookList" SET "hardcoverListId" = NULL, "hardcoverSnapshot" = ARRAY[]::INTEGER[], "hardcoverSyncedAt" = NULL WHERE "ownerId" = ${userId}::uuid`;
    await tx.$executeRaw`UPDATE "BookGoal" SET "hardcoverGoalId" = NULL, "hardcoverSyncedAt" = NULL WHERE "userId" = ${userId}::uuid`;
    await tx.$executeRaw`UPDATE "BookReview" SET "hardcoverSyncedAt" = NULL WHERE "authorId" = ${userId}::uuid`;
  }
  /** Manual sync: starts in the background; the settings page polls the state. */
  async requestSync(userId: string) {
    const row = await this.db.hardcoverConnection.findUnique({ where: { userId } });
    if (!row) throw new NotFoundException('Kein Hardcover-Konto verbunden.');
    if (row.mode === 'OFF') throw new BadRequestException('Der Abgleich ist ausgeschaltet.');
    if (
      (await this.redis.set('hardcover:manual:' + userId, '1', 'EX', MANUAL_PAUSE, 'NX')) !== 'OK'
    )
      throw new HttpException('Bitte warte zwei Minuten bis zum nächsten Abgleich.', 429);
    void this.run(userId).catch(() => undefined);
    return { ...(await this.info(userId)), syncing: true };
  }
  /** Profile badge, unless the person switched it off. */
  async badge(userId: string) {
    const row = await this.db.hardcoverConnection.findUnique({
      where: { userId },
      select: { roles: true, supporter: true, showBadge: true },
    });
    return row?.showBadge ? hardcoverBadge(row.roles, row.supporter) : null;
  }
  private async scheduled() {
    if ((await this.redis.set('hardcover:scheduler', '1', 'EX', 540, 'NX')) !== 'OK') return;
    const due = await this.db.hardcoverConnection.findMany({
      where: {
        schedule: 'AUTO',
        mode: { not: 'OFF' },
        OR: [{ lastSyncAt: null }, { lastSyncAt: { lt: new Date(Date.now() - HOUR) } }],
      },
      orderBy: { lastSyncAt: { sort: 'asc', nulls: 'first' } },
      select: { userId: true, intervalHours: true, lastSyncAt: true },
      take: 50,
    });
    // Each account keeps its own interval (1–24 hours); a few start per round.
    const ready = due
      .filter(
        (row) =>
          !row.lastSyncAt || row.lastSyncAt.getTime() < Date.now() - row.intervalHours * HOUR,
      )
      .slice(0, 5);
    for (const row of ready) await this.run(row.userId).catch(() => undefined);
  }

  /* ───────────── Sync ───────────── */

  private async me(client: HardcoverUserClient) {
    const data = await client.query(
      '{ me { id username librarian_roles image { url } } }',
      {},
      z.object({
        me: z.array(
          z.object({
            id: z.number().int().positive(),
            username: z.string(),
            librarian_roles: z.array(z.string()).nullable().optional(),
            image: z.object({ url: z.string().nullable().optional() }).nullable().optional(),
          }),
        ),
      }),
    );
    const me = data.me[0];
    if (!me) throw new HardcoverAuthError('no profile');
    // Supporter ("pro") is optional profile data: a missing scope must not break the connection.
    const supporter = await client
      .query(
        '{ me { pro } }',
        {},
        z.object({ me: z.array(z.object({ pro: z.boolean().nullable().optional() })) }),
      )
      .then((value) => value.me[0]?.pro === true)
      .catch(() => false);
    return {
      supporter,
      id: me.id,
      username: me.username.slice(0, 100),
      roles: (me.librarian_roles ?? []).map((role) => role.slice(0, 60)).slice(0, 20),
      avatar: me.image?.url?.startsWith('https://') ? me.image.url.slice(0, 1000) : null,
    };
  }
  /** A fresh access token; refreshes shortly before expiry and stores the new pair. */
  private tokenFor(row: Connection, assertActive: () => Promise<void>) {
    const key = this.env.SESSION_ENCRYPTION_KEY;
    let current = row;
    return async () => {
      if (current.expiresAt.getTime() - 60000 > Date.now())
        return decrypt(current.accessToken, key);
      if (!current.refreshToken) throw new HardcoverAuthError('expired');
      const tokens = await hardcoverToken(this.client, {
        grant_type: 'refresh_token',
        refresh_token: decrypt(current.refreshToken, key),
      });
      await assertActive();
      current = await this.db.hardcoverConnection.update({
        where: connectionVersion(row),
        data: {
          accessToken: encrypt(tokens.accessToken, key),
          refreshToken: tokens.refreshToken
            ? encrypt(tokens.refreshToken, key)
            : current.refreshToken,
          expiresAt: tokens.expiresAt,
        },
      });
      return tokens.accessToken;
    };
  }
  /** One sync run per account at a time, across instances. */
  async run(userId: string) {
    const lease = await acquireLease(this.redis, 'hardcover:sync:' + userId);
    if (!lease) return;
    const summary = emptySummary();
    let active: Connection | null = null;
    const assertActive = async () => {
      if (this.stopping || !(await lease.owned())) throw new SyncInterrupted();
    };
    try {
      const row = await this.db.hardcoverConnection.findUnique({ where: { userId } });
      if (!row || row.mode === 'OFF') return;
      active = row;
      const assertConnection = async () => {
        await assertActive();
        if (!(await this.db.hardcoverConnection.count({ where: connectionVersion(row) })))
          throw new SyncInterrupted();
      };
      const client = new HardcoverUserClient(
        this.tokenFor(row, assertConnection),
        1100,
        400,
        assertConnection,
      );
      const me = await this.me(client);
      await this.db.hardcoverConnection.update({
        where: connectionVersion(row),
        data: {
          username: me.username,
          roles: me.roles,
          supporter: me.supporter,
          avatarUrl: me.avatar,
        },
      });
      const twoWay = row.mode === 'TWO_WAY';
      const denied: string[] = [];
      const failed: string[] = [];
      try {
        await this.pullLibrary(row, client, summary, twoWay);
        if (twoWay) {
          await this.pushLibrary(row, client, summary);
          if (row.syncReviews) await this.pushReviews(row, client, summary);
        }
        // Optional parts run on their own: a missing permission or a failure in one of them
        // skips only that part, the library sync above stays valid.
        const steps = [
          {
            label: 'Listen',
            enabled: row.syncLists,
            scopes: ['read:lists', ...(twoWay ? ['write:lists'] : [])],
            run: () => this.syncLists(row, client, summary, twoWay),
          },
          {
            label: 'Leseziele',
            enabled: row.syncGoals,
            scopes: ['read:goals', ...(twoWay ? ['write:goals'] : [])],
            run: () => this.syncGoals(row, client, summary, twoWay),
          },
          {
            label: 'Follows',
            enabled: row.syncFollows,
            scopes: ['read:social', ...(twoWay ? ['write:social'] : [])],
            run: () => this.syncFollows(row, client, summary, twoWay),
          },
        ];
        for (const step of steps) {
          if (!step.enabled) continue;
          // Older connections may have no stored scopes; then Hardcover's answer decides.
          if (row.scopes.length && step.scopes.some((scope) => !row.scopes.includes(scope))) {
            denied.push(step.label);
            continue;
          }
          try {
            await step.run();
          } catch (error) {
            if (
              error instanceof HardcoverRateLimit ||
              error instanceof HardcoverAuthError ||
              error instanceof SyncInterrupted
            )
              throw error;
            this.log.warn(
              { step: step.label, error: String(error) },
              'Hardcover sync step skipped',
            );
            (String(error).includes('insufficient_scope') ? denied : failed).push(step.label);
          }
        }
      } catch (error) {
        // Budget or rate limit: keep what is done, continue next time.
        if (!(error instanceof HardcoverRateLimit)) throw error;
        summary.partial = true;
      }
      if (denied.length || failed.length) summary.partial = true;
      await assertConnection();
      await this.db.hardcoverConnection.update({
        where: connectionVersion(row),
        data: {
          lastSyncAt: new Date(),
          lastSyncStatus: summary.partial ? 'PARTIAL' : 'OK',
          lastSyncSummary: { ...summary },
          lastError:
            [
              denied.length
                ? `${denied.join(', ')}: Hardcover hat dafür keine Berechtigung erteilt. Verbinde Hardcover erneut und stimme allen Berechtigungen zu.`
                : null,
              failed.length
                ? `${failed.join(', ')}: diesmal nicht abgeglichen, der nächste Abgleich versucht es erneut.`
                : null,
            ]
              .filter(Boolean)
              .join(' ') || null,
        },
      });
    } catch (error) {
      if (!active || error instanceof SyncInterrupted || !(await lease.owned())) return;
      this.log.warn({ error: String(error) }, 'Hardcover sync failed');
      await this.db.hardcoverConnection
        .updateMany({
          where: connectionVersion(active),
          data: {
            lastSyncAt: new Date(),
            lastSyncStatus: 'FAILED',
            lastSyncSummary: { ...summary },
            lastError:
              error instanceof HardcoverAuthError
                ? 'Die Verbindung ist abgelaufen. Bitte Hardcover erneut verbinden.'
                : 'Hardcover war nicht erreichbar oder hat die Anfrage abgelehnt.',
          },
        })
        .catch(() => undefined);
    } finally {
      await lease.release();
    }
  }
  /** The catalog work for a Hardcover book: known link, else stored from the nested book data. */
  private async workFor(book: UserBook['book']) {
    const known = await this.db.bookSource.findFirst({
      where: { provider: 'hardcover', workExternalId: 'b' + book.id },
      select: { workId: true },
    });
    if (known) return known.workId;
    return this.ingest.store([hardcoverBookRecord(book)], null);
  }
  /**
   * Hardcover book ids linked to a work, the most referenced first. A work can carry several
   * (merged editions, special editions Hardcover later deleted), so callers may need fallbacks.
   */
  private async hardcoverBookIds(workId: string) {
    const sources = await this.db.bookSource.findMany({
      where: { workId, provider: 'hardcover', workExternalId: { not: null } },
      select: { workExternalId: true },
    });
    const counts = new Map<number, number>();
    for (const source of sources) {
      const id = Number(source.workExternalId?.replace(/^b/, ''));
      if (Number.isSafeInteger(id) && id > 0) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([id]) => id);
  }
  /** The preferred Hardcover book id of a work, if a Hardcover source is linked. */
  private async hardcoverBookId(workId: string) {
    return (await this.hardcoverBookIds(workId))[0] ?? null;
  }
  /** Marks an entry as in sync without touching updatedAt (raw SQL: no @updatedAt). */
  private async markEntry(
    entry: { userId: string; workId: string; revision: number; updatedAt: Date },
    userBookId: number,
  ) {
    await this.db.$executeRaw`
      UPDATE "BookEntry"
      SET "hardcoverUserBookId" = ${userBookId},
        "hardcoverSyncedAt" = CASE WHEN revision = ${entry.revision} AND "updatedAt" = ${entry.updatedAt}
          THEN "updatedAt" ELSE "hardcoverSyncedAt" END
      WHERE "userId" = ${entry.userId}::uuid AND "workId" = ${entry.workId}::uuid
        AND ("hardcoverUserBookId" IS NULL OR "hardcoverUserBookId" = ${userBookId})`;
  }
  private async pullLibrary(
    row: Connection,
    client: HardcoverUserClient,
    summary: HardcoverSyncSummary,
    twoWay: boolean,
  ) {
    for (let page = 0; page < 20; page++) {
      const data = await client.query(
        `query Library($user: Int!, $offset: Int!) { user_books(where: {user_id: {_eq: $user}}, order_by: {id: asc}, limit: 100, offset: $offset) {
          id book_id status_id rating read_count updated_at has_review review_markdown review_raw review_has_spoilers
          edition { isbn_13 pages }
          user_book_reads(order_by: {id: desc}, limit: 1) { id started_at finished_at progress_pages }
          book { ${HARDCOVER_BOOK_FIELDS} } } }`,
        { user: row.hardcoverUserId, offset: page * 100 },
        z.object({ user_books: z.array(z.unknown()) }),
      );
      for (const raw of data.user_books) {
        const parsed = userBook.safeParse(raw);
        if (!parsed.success) {
          summary.skipped++;
          continue;
        }
        await client.assertActive();
        try {
          await this.pullEntry(row, parsed.data, summary, twoWay);
        } catch (error) {
          if (error instanceof SyncInterrupted) throw error;
          this.log.warn({ error: String(error) }, 'Hardcover entry skipped');
          summary.skipped++;
        }
      }
      if (data.user_books.length < 100) return;
    }
    summary.partial = true;
  }
  private async pullEntry(
    row: Connection,
    item: UserBook,
    summary: HardcoverSyncSummary,
    twoWay: boolean,
  ) {
    const status = statusFrom[item.status_id];
    if (status === undefined || status === null) {
      summary.skipped++;
      return;
    }
    const workId = await this.workFor(item.book);
    const existing = await this.db.bookEntry.findFirst({
      where: {
        OR: [{ hardcoverUserBookId: item.id }, { userId: row.userId, workId }],
        userId: row.userId,
      },
    });
    const remoteChanged = item.updated_at ? new Date(item.updated_at) : new Date(0);
    if (existing) {
      const localChanged =
        !existing.hardcoverSyncedAt || existing.updatedAt > existing.hardcoverSyncedAt;
      const remoteNewer = !existing.hardcoverSyncedAt || remoteChanged > existing.hardcoverSyncedAt;
      // Newer change wins; an unchanged remote never overwrites local edits.
      if (!remoteNewer || (twoWay && localChanged && existing.updatedAt > remoteChanged)) {
        if (!existing.hardcoverUserBookId)
          await this.markLink(row.userId, existing.workId, item.id);
        return;
      }
    }
    const last = item.user_book_reads[0];
    const isbn = item.edition?.isbn_13?.replace(/\D/g, '');
    const edition = isbn
      ? await this.db.bookIsbn.findUnique({
          where: { isbn },
          select: { edition: { select: { id: true, workId: true, pageCount: true } } },
        })
      : null;
    const editionId = edition?.edition.workId === workId ? edition.edition.id : null;
    const totalPages =
      existing?.totalPages ??
      (Number.isInteger(item.edition?.pages) && item.edition!.pages! > 0
        ? Math.min(100000, item.edition!.pages!)
        : (edition?.edition.pageCount ?? null));
    const finished = status === 'COMPLETED' ? date(last?.finished_at) : null;
    let started = date(last?.started_at);
    if (started && finished && started > finished) started = finished;
    const pagesRead = Math.min(
      totalPages ?? 100000,
      Math.max(
        0,
        status === 'COMPLETED' && totalPages
          ? totalPages
          : (last?.progress_pages ?? existing?.pagesRead ?? 0),
      ),
    );
    const data = {
      status,
      rating: ratingFrom(item.rating),
      editionId: editionId ?? existing?.editionId ?? null,
      totalPages,
      pagesRead,
      startedAt: started,
      completedAt: finished,
      rereadCount: Math.max(existing?.rereadCount ?? 0, (item.read_count ?? 1) - 1),
    };
    const written = existing
      ? await this.db.bookEntry.update({
          where: {
            userId_workId: { userId: row.userId, workId: existing.workId },
            revision: existing.revision,
            updatedAt: existing.updatedAt,
          },
          data: { ...data, revision: { increment: 1 } },
        })
      : await this.db.bookEntry.create({
          data: { userId: row.userId, workId, ...data, visibility: 'PRIVATE' },
        });
    await this.markEntry(written, item.id);
    if (existing) summary.updated++;
    else summary.imported++;
    if (row.syncReviews)
      await this.pullReview(row.userId, existing?.workId ?? workId, item, summary);
  }
  private async markLink(userId: string, workId: string, userBookId: number) {
    await this.db
      .$executeRaw`UPDATE "BookEntry" SET "hardcoverUserBookId" = ${userBookId} WHERE "userId" = ${userId}::uuid AND "workId" = ${workId}::uuid AND "hardcoverUserBookId" IS NULL`;
  }
  /** Imported reviews start as private drafts: publishing on Filmary stays a deliberate step. */
  private async pullReview(
    userId: string,
    workId: string,
    item: UserBook,
    summary: HardcoverSyncSummary,
  ) {
    const text = (item.review_markdown ?? item.review_raw ?? '').trim().slice(0, 12000);
    if (!item.has_review || !text) return;
    const existing = await this.db.bookReview.findUnique({
      where: { authorId_workId: { authorId: userId, workId } },
    });
    if (
      existing &&
      (!existing.hardcoverSyncedAt || existing.updatedAt > existing.hardcoverSyncedAt)
    )
      return;
    if (existing?.body === text) return;
    const work = await this.db.bookWork.findUnique({
      where: { id: workId },
      select: { title: true },
    });
    const written = existing
      ? await this.db.bookReview.update({
          where: { id: existing.id, revision: existing.revision, updatedAt: existing.updatedAt },
          data: { body: text, spoiler: !!item.review_has_spoilers, revision: { increment: 1 } },
        })
      : await this.db.bookReview.create({
          data: {
            authorId: userId,
            workId,
            title: (work?.title ?? 'Hardcover').slice(0, 120),
            body: text,
            spoiler: !!item.review_has_spoilers,
          },
        });
    await this.markReview(written);
    summary.reviews++;
  }
  private async pushLibrary(
    row: Connection,
    client: HardcoverUserClient,
    summary: HardcoverSyncSummary,
  ) {
    const changed = await this.db.$queryRaw<{ workId: string }[]>`
      SELECT "workId" FROM "BookEntry" WHERE "userId" = ${row.userId}::uuid
        AND "status" IS NOT NULL
        AND ("hardcoverSyncedAt" IS NULL OR "updatedAt" > "hardcoverSyncedAt")
      ORDER BY "updatedAt" DESC LIMIT 100`;
    for (const { workId } of changed) {
      await client.assertActive();
      const entry = await this.db.bookEntry.findUnique({
        where: { userId_workId: { userId: row.userId, workId } },
        include: { edition: { include: { isbns: true } } },
      });
      if (!entry) continue;
      try {
        let editionId: number | null = null;
        let editionBookId: number | null = null;
        const isbn = entry.edition?.isbns[0]?.isbn;
        if (isbn) {
          const found = await client.query(
            'query Edition($isbn: String!) { editions(where: {isbn_13: {_eq: $isbn}}, limit: 1) { id book_id } }',
            { isbn },
            z.object({ editions: z.array(z.object({ id: z.number(), book_id: z.number() })) }),
          );
          editionId = found.editions[0]?.id ?? null;
          editionBookId = found.editions[0]?.book_id ?? null;
        }
        // The book behind the ISBN is current at Hardcover; linked ids follow as fallbacks.
        const bookIds = [
          ...new Set([
            ...(editionBookId ? [editionBookId] : []),
            ...(await this.hardcoverBookIds(workId)),
          ]),
        ];
        const result = z.object({
          error: z.string().nullable().optional(),
          id: z.number().nullable().optional(),
        });
        let userBookId = entry.hardcoverUserBookId;
        if (!userBookId) {
          let failure: string | null = null;
          for (const bookId of bookIds) {
            const created = await client.query(
              'mutation Insert($object: UserBookCreateInput!) { insert_user_book(object: $object) { error id } }',
              {
                object: {
                  book_id: bookId,
                  status_id: statusTo[entry.status as Status],
                  rating: ratingTo(entry.rating),
                  ...(editionId && bookId === editionBookId ? { edition_id: editionId } : {}),
                  privacy_setting_id: privacyTo[entry.visibility],
                  ...(entry.startedAt ? { user_start_date: isoDay(entry.startedAt) } : {}),
                },
              },
              z.object({ insert_user_book: result }),
            );
            if (created.insert_user_book.id && !created.insert_user_book.error) {
              userBookId = created.insert_user_book.id;
              break;
            }
            failure = created.insert_user_book.error ?? 'no id';
            // A deleted or merged Hardcover book: try the next linked id.
            if (!/find that book|deleted/i.test(failure)) throw new Error(failure);
          }
          if (!userBookId) {
            // Nothing at Hardcover matches this book: skip it until the entry changes again.
            summary.skipped++;
            await this.db
              .$executeRaw`UPDATE "BookEntry" SET "hardcoverSyncedAt" = "updatedAt" WHERE "userId" = ${row.userId}::uuid AND "workId" = ${workId}::uuid
                AND revision = ${entry.revision} AND "updatedAt" = ${entry.updatedAt}`;
            if (failure) this.log.info({ workId, error: failure }, 'Hardcover book not found');
            continue;
          }
        } else {
          const updated = await client.query(
            'mutation Update($id: Int!, $object: UserBookUpdateInput!) { update_user_book(id: $id, object: $object) { error id } }',
            {
              id: userBookId,
              object: {
                status_id: statusTo[entry.status as Status],
                rating: ratingTo(entry.rating),
                ...(editionId ? { edition_id: editionId } : {}),
              },
            },
            z.object({ update_user_book: result }),
          );
          if (updated.update_user_book.error) throw new Error(updated.update_user_book.error);
        }
        // Progress and dates live on the latest read, which Hardcover opens/closes with the status.
        if (entry.pagesRead > 0 || entry.startedAt || entry.completedAt) {
          const reads = await client.query(
            'query Reads($id: Int!) { user_book_reads(where: {user_book_id: {_eq: $id}}, order_by: {id: desc}, limit: 1) { id } }',
            { id: userBookId },
            z.object({ user_book_reads: z.array(z.object({ id: z.number() })) }),
          );
          const readId = reads.user_book_reads[0]?.id;
          if (readId)
            await client.query(
              'mutation Read($id: Int!, $object: DatesReadInput!) { update_user_book_read(id: $id, object: $object) { error } }',
              {
                id: readId,
                object: {
                  ...(entry.pagesRead > 0 && entry.status !== 'COMPLETED'
                    ? { progress_pages: entry.pagesRead }
                    : {}),
                  ...(entry.startedAt ? { started_at: isoDay(entry.startedAt) } : {}),
                  ...(entry.completedAt ? { finished_at: isoDay(entry.completedAt) } : {}),
                },
              },
              z.object({
                update_user_book_read: z.object({ error: z.string().nullable().optional() }),
              }),
            );
        }
        await this.markEntry(entry, userBookId);
        summary.pushed++;
      } catch (error) {
        if (
          error instanceof HardcoverRateLimit ||
          error instanceof HardcoverAuthError ||
          error instanceof SyncInterrupted
        )
          throw error;
        this.log.warn({ error: String(error) }, 'Hardcover push skipped');
        summary.skipped++;
      }
    }
    if (changed.length === 100) summary.partial = true;
  }
  private async markReview(review: { id: string; revision: number; updatedAt: Date }) {
    await this.db.$executeRaw`UPDATE "BookReview" SET "hardcoverSyncedAt" = "updatedAt"
      WHERE id = ${review.id}::uuid AND revision = ${review.revision} AND "updatedAt" = ${review.updatedAt}`;
  }

  /** Review-only edits have their own sync cursor. Always enforce the full Filmary audience. */
  private async pushReviews(
    row: Connection,
    client: HardcoverUserClient,
    summary: HardcoverSyncSummary,
  ) {
    const author = await this.db.user.findUnique({
      where: { id: row.userId },
      select: { visibility: true, privacy: true },
    });
    if (!author || bookReviewVisibility(author, 'PUBLIC', 'PUBLIC') !== 'PUBLIC') return;
    const pending = await this.db.$queryRaw<{ id: string; workId: string; userBookId: number }[]>`
      SELECT r.id, r."workId", e."hardcoverUserBookId" AS "userBookId"
      FROM "BookReview" r
      JOIN "BookEntry" e ON e."userId" = r."authorId" AND e."workId" = r."workId"
      WHERE r."authorId" = ${row.userId}::uuid AND r.published AND r."hiddenAt" IS NULL
        AND r.visibility = 'PUBLIC' AND e.visibility = 'PUBLIC' AND e."hardcoverUserBookId" IS NOT NULL
        AND (r."hardcoverSyncedAt" IS NULL OR r."updatedAt" > r."hardcoverSyncedAt")
      ORDER BY r."updatedAt" ASC, r.id ASC LIMIT 100`;
    for (const { id, workId, userBookId } of pending) {
      await client.assertActive();
      const review = await this.db.bookReview.findUnique({ where: { id } });
      if (!review) continue;
      const maySend = async () => {
        const current = await this.db.bookReview.findFirst({
          where: {
            id,
            authorId: row.userId,
            revision: review.revision,
            updatedAt: review.updatedAt,
            published: true,
            hiddenAt: null,
          },
          select: {
            visibility: true,
            author: {
              select: {
                visibility: true,
                privacy: true,
                bookEntries: {
                  where: { workId, hardcoverUserBookId: userBookId },
                  select: { visibility: true },
                },
              },
            },
          },
        });
        return (
          !!current &&
          bookReviewVisibility(
            current.author,
            current.visibility,
            current.author.bookEntries[0]?.visibility,
          ) === 'PUBLIC'
        );
      };
      const sent = await client.query(
        'mutation Review($id: Int!, $object: UserBookUpdateInput!) { update_user_book(id: $id, object: $object) { error } }',
        {
          id: userBookId,
          object: {
            review_markdown: review.body,
            review_has_spoilers: review.spoiler,
            reviewed_at: isoDay(review.publishedAt ?? review.updatedAt),
          },
        },
        z.object({ update_user_book: z.object({ error: z.string().nullable().optional() }) }),
        maySend,
      );
      if (!sent) continue;
      if (sent.update_user_book.error) {
        summary.partial = true;
        summary.skipped++;
        continue;
      }
      await this.markReview(review);
      summary.reviews++;
    }
    if (pending.length === 100) summary.partial = true;
  }
  /**
   * Lists: compared with the state of the last sync, so additions and removals on either side are
   * applied to the other. Lists themselves are never deleted automatically, only unlinked.
   */
  private async syncLists(
    row: Connection,
    client: HardcoverUserClient,
    summary: HardcoverSyncSummary,
    twoWay: boolean,
  ) {
    const data = await client.query(
      `query Lists($user: Int!) { lists(where: {user_id: {_eq: $user}}, limit: 50, order_by: {id: asc}) {
        id name description privacy_setting_id ranked
        list_books(order_by: {position: asc}, limit: 500) { id book_id position book { ${HARDCOVER_BOOK_FIELDS} } } } }`,
      { user: row.hardcoverUserId },
      z.object({
        lists: z.array(
          z.object({
            id: z.number(),
            name: z.string(),
            description: z.string().nullable().optional(),
            privacy_setting_id: z.number().nullable().optional(),
            ranked: z.boolean().nullable().optional(),
            list_books: z.array(
              z.object({
                id: z.number(),
                book_id: z.number(),
                position: z.number().nullable().optional(),
                book: hardcoverBookSchema,
              }),
            ),
          }),
        ),
      }),
    );
    // Hardcover's automatic "Owned" list reflects ownership, not a curated list.
    const remote = data.lists.filter((list) => list.name !== 'Owned');
    for (const list of remote) {
      await client.assertActive();
      let local = await this.db.bookList.findUnique({ where: { hardcoverListId: list.id } });
      if (local && local.ownerId !== row.userId) continue;
      local ??= await this.db.bookList.create({
        data: {
          ownerId: row.userId,
          name: list.name.trim().slice(0, 120) || 'Hardcover',
          description: (list.description ?? '').slice(0, 2000),
          // Imported lists start private, like everything new in Filmary.
          visibility: 'PRIVATE',
          ranked: !!list.ranked,
          hardcoverListId: list.id,
        },
      });
      const snapshot = new Set(local.hardcoverSnapshot);
      const remoteIds = new Map(list.list_books.map((item) => [item.book_id, item]));
      const items = await this.db.bookListItem.findMany({ where: { listId: local.id } });
      const localIds = new Map<number, string>();
      for (const item of items) {
        const id = await this.hardcoverBookId(item.workId);
        if (id) localIds.set(id, item.workId);
      }
      const next = new Set<number>();
      for (const [bookId, item] of remoteIds) {
        if (localIds.has(bookId)) next.add(bookId);
        else if (!snapshot.has(bookId) || !twoWay) {
          const workId = await this.workFor(item.book);
          await this.db.bookListItem.upsert({
            where: { listId_workId: { listId: local.id, workId } },
            create: { listId: local.id, workId, position: item.position ?? 0 },
            update: {},
          });
          next.add(bookId);
        } else if (twoWay) {
          // Removed here since the last sync: remove on Hardcover too.
          await client.query(
            'mutation Remove($id: Int!) { delete_list_book(id: $id) { id } }',
            { id: item.id },
            z.object({ delete_list_book: z.unknown() }),
          );
        }
      }
      for (const [bookId, workId] of localIds) {
        if (remoteIds.has(bookId)) continue;
        if (snapshot.has(bookId)) {
          // Removed on Hardcover since the last sync.
          await this.db.bookListItem.deleteMany({ where: { listId: local.id, workId } });
        } else if (twoWay) {
          await client.query(
            'mutation Add($object: ListBookInput!) { insert_list_book(object: $object) { id } }',
            { object: { list_id: list.id, book_id: bookId } },
            z.object({ insert_list_book: z.unknown() }),
          );
          next.add(bookId);
        }
      }
      await this.db
        .$executeRaw`UPDATE "BookList" SET "hardcoverSnapshot" = ${[...next]}::integer[], "hardcoverSyncedAt" = now() WHERE "id" = ${local.id}::uuid`;
      summary.lists++;
    }
    const remoteIds = new Set(remote.map((list) => list.id));
    await this.db.bookList.updateMany({
      where: { ownerId: row.userId, hardcoverListId: { not: null, notIn: [...remoteIds] } },
      data: { hardcoverListId: null, hardcoverSnapshot: [] },
    });
    if (!twoWay) return;
    const unlinked = await this.db.bookList.findMany({
      where: { ownerId: row.userId, hardcoverListId: null },
      take: 20,
    });
    for (const list of unlinked) {
      const created = await client.query(
        'mutation List($object: ListInput!) { insert_list(object: $object) { errors id } }',
        {
          object: {
            name: list.name,
            description: list.description,
            privacy_setting_id: privacyTo[list.visibility],
            ranked: list.ranked,
          },
        },
        z.object({
          insert_list: z.object({ errors: z.unknown().optional(), id: z.number().nullable() }),
        }),
      );
      const id = created.insert_list.id;
      if (!id) continue;
      const items = await this.db.bookListItem.findMany({ where: { listId: list.id }, take: 200 });
      const pushed: number[] = [];
      for (const item of items) {
        const bookId = await this.hardcoverBookId(item.workId);
        if (!bookId) continue;
        await client.query(
          'mutation Add($object: ListBookInput!) { insert_list_book(object: $object) { id } }',
          { object: { list_id: id, book_id: bookId, position: item.position } },
          z.object({ insert_list_book: z.unknown() }),
        );
        pushed.push(bookId);
      }
      await this.db
        .$executeRaw`UPDATE "BookList" SET "hardcoverListId" = ${id}, "hardcoverSnapshot" = ${pushed}::integer[], "hardcoverSyncedAt" = now() WHERE "id" = ${list.id}::uuid`;
      summary.lists++;
    }
  }
  /** Goals: books and pages (Hardcover's hour goals have no Filmary counterpart). */
  private async syncGoals(
    row: Connection,
    client: HardcoverUserClient,
    summary: HardcoverSyncSummary,
    twoWay: boolean,
  ) {
    const data = await client.query(
      'query Goals($user: Int!) { goals(where: {user_id: {_eq: $user}, archived: {_eq: false}}, limit: 50) { id metric goal start_date end_date privacy_setting_id description } }',
      { user: row.hardcoverUserId },
      z.object({
        goals: z.array(
          z.object({
            id: z.number(),
            metric: z.string(),
            goal: z.number(),
            start_date: z.string(),
            end_date: z.string(),
            privacy_setting_id: z.number().nullable().optional(),
            description: z.string().nullable().optional(),
          }),
        ),
      }),
    );
    for (const goal of data.goals) {
      await client.assertActive();
      const metric = goal.metric === 'book' ? 'BOOKS' : goal.metric === 'page' ? 'PAGES' : null;
      const start = date(goal.start_date);
      const end = date(goal.end_date);
      if (!metric || !start || !end || end < start || goal.goal < 1) continue;
      const values = {
        metric,
        target: Math.min(1000000, Math.round(goal.goal)),
        title: (goal.description?.trim() || 'Leseziel').slice(0, 120),
        startDate: start,
        endDate: end,
      };
      const local = await this.db.bookGoal.findUnique({ where: { hardcoverGoalId: goal.id } });
      if (local && local.userId !== row.userId) continue;
      if (!local)
        await this.db.bookGoal.create({
          data: { userId: row.userId, ...values, hardcoverGoalId: goal.id },
        });
      else if (local.hardcoverSyncedAt && local.updatedAt > local.hardcoverSyncedAt && twoWay)
        await client.query(
          'mutation Goal($id: Int!, $object: GoalInput!) { update_goal(id: $id, object: $object) { errors id } }',
          {
            id: goal.id,
            object: {
              goal: local.target,
              metric: local.metric === 'PAGES' ? 'page' : 'book',
              start_date: isoDay(local.startDate),
              end_date: isoDay(local.endDate),
              description: local.title,
            },
          },
          z.object({ update_goal: z.unknown() }),
        );
      else await this.db.bookGoal.update({ where: { id: local.id }, data: values });
      await this.db
        .$executeRaw`UPDATE "BookGoal" SET "hardcoverSyncedAt" = "updatedAt" WHERE "hardcoverGoalId" = ${goal.id}`;
      summary.goals++;
    }
    if (!twoWay) return;
    const unlinked = await this.db.bookGoal.findMany({
      where: { userId: row.userId, hardcoverGoalId: null },
      take: 20,
    });
    for (const goal of unlinked) {
      const created = await client.query(
        'mutation Goal($object: GoalInput!) { insert_goal(object: $object) { errors id } }',
        {
          object: {
            goal: goal.target,
            metric: goal.metric === 'PAGES' ? 'page' : 'book',
            start_date: isoDay(goal.startDate),
            end_date: isoDay(goal.endDate),
            description: goal.title,
            privacy_setting_id: privacyTo[goal.visibility],
          },
        },
        z.object({
          insert_goal: z.object({ id: z.number().nullable(), errors: z.unknown().optional() }),
        }),
      );
      if (!created.insert_goal.id) continue;
      await this.db
        .$executeRaw`UPDATE "BookGoal" SET "hardcoverGoalId" = ${created.insert_goal.id}, "hardcoverSyncedAt" = "updatedAt" WHERE "id" = ${goal.id}::uuid`;
      summary.goals++;
    }
  }
  /**
   * Follows between people who connected Hardcover on both sides only. Other Hardcover data
   * (statuses, reviews of others) is never imported, as Hardcover's API terms require.
   */
  private async syncFollows(
    row: Connection,
    client: HardcoverUserClient,
    summary: HardcoverSyncSummary,
    twoWay: boolean,
  ) {
    const data = await client.query(
      'query Follows($user: Int!) { followed_users(where: {user_id: {_eq: $user}}, limit: 1000) { followed_user_id } }',
      { user: row.hardcoverUserId },
      z.object({ followed_users: z.array(z.object({ followed_user_id: z.number() })) }),
    );
    const linked = await this.db.hardcoverConnection.findMany({
      where: { userId: { not: row.userId }, syncFollows: true },
      select: { userId: true, hardcoverUserId: true },
    });
    const byHardcover = new Map(linked.map((item) => [item.hardcoverUserId, item.userId]));
    const remote = new Set(
      data.followed_users.map((item) => item.followed_user_id).filter((id) => byHardcover.has(id)),
    );
    const follows = await this.db.follow.findMany({
      where: { followerId: row.userId, followingId: { in: linked.map((item) => item.userId) } },
      select: { followingId: true },
    });
    const byUser = new Map(linked.map((item) => [item.userId, item.hardcoverUserId]));
    const local = new Set(follows.map((item) => byUser.get(item.followingId)!));
    const snapshot = new Set(row.followSnapshot);
    const next = new Set<number>();
    for (const id of remote) {
      await client.assertActive();
      const target = byHardcover.get(id)!;
      if (local.has(id)) next.add(id);
      else if (snapshot.has(id) && twoWay) {
        await client.query(
          'mutation Unfollow($id: Int!) { delete_followed_user(user_id: $id) { success } }',
          { id },
          z.object({ delete_followed_user: z.unknown() }),
        );
        summary.follows++;
      } else {
        const blocked = await this.db.block.count({
          where: {
            OR: [
              { blockerId: row.userId, blockedId: target },
              { blockerId: target, blockedId: row.userId },
            ],
          },
        });
        if (blocked) continue;
        await this.db.follow.createMany({
          data: [{ followerId: row.userId, followingId: target }],
          skipDuplicates: true,
        });
        next.add(id);
        summary.follows++;
      }
    }
    for (const id of local) {
      if (remote.has(id)) continue;
      if (snapshot.has(id)) {
        await this.db.follow.deleteMany({
          where: { followerId: row.userId, followingId: byHardcover.get(id)! },
        });
        summary.follows++;
      } else if (twoWay) {
        await client.query(
          'mutation Follow($id: Int!) { insert_followed_user(user_id: $id) { id error } }',
          { id },
          z.object({ insert_followed_user: z.unknown() }),
        );
        next.add(id);
        summary.follows++;
      }
    }
    await this.db.hardcoverConnection.update({
      where: connectionVersion(row),
      data: { followSnapshot: [...next] },
    });
  }
}
