import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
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
  type Visibility,
} from '@taleshelf/contracts';
import {
  HARDCOVER_BOOK_FIELDS,
  hardcoverBookRecord,
  hardcoverBookSchema,
} from '@taleshelf/metadata';
import type { Prisma } from '@taleshelf/database';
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
import { assertCanPublish } from '../users/sanctions.js';
import { bookReviewVisibility } from './visibility.js';
import { digest, reviewFingerprint } from '../tmdb/plan.js';
import {
  hardcoverDecision,
  hardcoverDirection,
  hardcoverReviewSnapshot,
  hardcoverSnapshot,
  fieldSnapshot,
  receives,
  sends,
  type HardcoverSnapshot,
  type HardcoverDirection,
} from './hardcover-state.js';

type Connection = Prisma.HardcoverConnectionGetPayload<object>;
type Entry = Prisma.BookEntryGetPayload<object>;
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
/** Anything unknown stays private. */
export const privacyFrom = (value: number | null | undefined): Visibility =>
  value === 1 ? 'PUBLIC' : value === 2 ? 'FOLLOWERS' : 'PRIVATE';
/** Hardcover rates 0.5–5 stars; Taleshelf 1–100 (one star = 20 points, rounded to half stars). */
export const ratingFrom = (value: number | null | undefined) =>
  value && value > 0 ? Math.max(1, Math.min(100, Math.round(value * 20))) : null;
export const ratingTo = (value: number | null) =>
  value === null ? null : Math.max(0.5, Math.min(5, Math.round(value / 10) / 2));
const date = (value: string | null | undefined) => {
  if (!value || !/^\d{4}-\d{2}-\d{2}/.test(value)) return null;
  const parsed = new Date(value.slice(0, 10) + 'T00:00:00Z');
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};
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
  rating: z.number().nullable(),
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
const libraryFields = `
  id book_id status_id rating read_count updated_at has_review review_markdown review_raw review_has_spoilers
  edition { isbn_13 pages }
  user_book_reads(order_by: {id: desc}, limit: 1) { id started_at finished_at progress_pages }
  book { ${HARDCOVER_BOOK_FIELDS} }
`;
const remoteBooks = z.object({ user_books: z.array(userBook) });
const userBookResult = z.object({
  error: z.string().nullable().optional(),
  id: z.number().nullable().optional(),
});
const remoteReview = (item: UserBook) => {
  const body = (item.review_markdown ?? item.review_raw ?? '').trim();
  const spoiler = !!item.review_has_spoilers;
  return item.has_review && body
    ? { body, spoiler, version: digest(JSON.stringify([body, spoiler])) }
    : null;
};
const reviewVersion = (review: { body: string; spoiler: boolean }) =>
  digest(JSON.stringify([review.body.trim(), review.spoiler]));
const localReading = (entry: Entry) =>
  entry.status
    ? JSON.stringify([
        statusTo[entry.status as Status],
        entry.status === 'COMPLETED' ? null : entry.pagesRead,
        isoDay(entry.startedAt),
        isoDay(entry.completedAt),
      ])
    : null;
const remoteReading = (item: UserBook) => {
  const read = item.user_book_reads[0];
  return JSON.stringify([
    item.status_id,
    item.status_id === 3 ? null : (read?.progress_pages ?? 0),
    isoDay(date(read?.started_at)),
    isoDay(date(read?.finished_at)),
  ]);
};
const hardcoverIsbn = (item: UserBook) => {
  const isbn = item.edition?.isbn_13?.replace(/\D/g, '');
  return isbn?.length === 13 ? isbn : null;
};
const revisionOf = (entry: Entry) => ({
  userId: entry.userId,
  workId: entry.workId,
  revision: entry.revision,
  updatedAt: entry.updatedAt,
});
const emptySummary = (): HardcoverSyncSummary => ({
  imported: 0,
  updated: 0,
  pushed: 0,
  reviews: 0,
  lists: 0,
  goals: 0,
  follows: 0,
  skipped: 0,
  conflicts: 0,
  partial: false,
});
const settingsOf = (row: Connection): HardcoverSettings => ({
  mode: row.mode as HardcoverSettings['mode'],
  schedule: row.schedule as HardcoverSettings['schedule'],
  intervalHours: row.intervalHours as HardcoverSettings['intervalHours'],
  syncLibrary: row.syncLibrary,
  syncRatings: row.syncRatings,
  syncReviews: row.syncReviews,
  libraryDirection: row.libraryDirection as HardcoverSettings['libraryDirection'],
  ratingsDirection: row.ratingsDirection as HardcoverSettings['ratingsDirection'],
  reviewsDirection: row.reviewsDirection as HardcoverSettings['reviewsDirection'],
  conflictPolicy: row.conflictPolicy as HardcoverSettings['conflictPolicy'],
  syncRemovals: row.syncRemovals,
  syncLists: row.syncLists,
  syncGoals: row.syncGoals,
  syncFollows: row.syncFollows,
  listsDirection: row.listsDirection as HardcoverSettings['listsDirection'],
  goalsDirection: row.goalsDirection as HardcoverSettings['goalsDirection'],
  followsDirection: row.followsDirection as HardcoverSettings['followsDirection'],
  showBadge: row.showBadge,
});

/**
 * Connected Hardcover accounts: OAuth (confidential client with PKCE, issuer check), encrypted
 * tokens, and field snapshots for library and review changes. Private notes never leave Taleshelf.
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
        conflicts: z.number().default(0),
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
  /** Revokes the tokens at Hardcover; synced Taleshelf data stays, only the links are removed. */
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
    await tx.$executeRaw`UPDATE "BookEntry" SET "hardcoverUserBookId" = NULL, "hardcoverSyncedAt" = NULL, "hardcoverSnapshot" = NULL, "hardcoverReviewSnapshot" = NULL WHERE "userId" = ${userId}::uuid`;
    await tx.$executeRaw`UPDATE "BookList" SET "hardcoverListId" = NULL, "hardcoverSnapshot" = ARRAY[]::INTEGER[], "hardcoverSyncedAt" = NULL WHERE "ownerId" = ${userId}::uuid`;
    await tx.$executeRaw`UPDATE "BookGoal" SET "hardcoverGoalId" = NULL, "hardcoverSyncedAt" = NULL, "hardcoverSnapshot" = NULL WHERE "userId" = ${userId}::uuid`;
    await tx.$executeRaw`UPDATE "BookReview" SET "hardcoverSyncedAt" = NULL, "hardcoverReplaceVersion" = NULL,
      "hardcoverSync" = CASE WHEN "hardcoverSync" = 'EXPORT' THEN 'INHERIT' ELSE "hardcoverSync" END
      WHERE "authorId" = ${userId}::uuid`;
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
      if (me.id !== row.hardcoverUserId) throw new HardcoverAuthError('account changed');
      await this.db.hardcoverConnection.update({
        where: connectionVersion(row),
        data: {
          username: me.username,
          roles: me.roles,
          supporter: me.supporter,
          avatarUrl: me.avatar,
        },
      });
      const settings = settingsOf(row);
      const denied: string[] = [];
      const failed: string[] = [];
      try {
        await this.pullLibrary(row, client, summary);
        if (sends(hardcoverDirection(settings, 'library'))) {
          await this.pushLibrary(row, client, summary);
        }
        // Optional parts run on their own: a missing permission or a failure in one of them
        // skips only that part, the library sync above stays valid.
        const steps = [
          ['lists', 'Listen', 'lists', this.syncLists],
          ['goals', 'Leseziele', 'goals', this.syncGoals],
          ['follows', 'Follows', 'social', this.syncFollows],
        ] as const;
        for (const [kind, label, scope, sync] of steps) {
          const direction = hardcoverDirection(settings, kind);
          if (direction === 'OFF') continue;
          const scopes = ['read:' + scope, ...(sends(direction) ? ['write:' + scope] : [])];
          // Older connections may have no stored scopes; then Hardcover's answer decides.
          if (row.scopes.length && scopes.some((scope) => !row.scopes.includes(scope))) {
            denied.push(label);
            continue;
          }
          try {
            await sync.call(this, row, client, summary, direction);
          } catch (error) {
            if (
              error instanceof HardcoverRateLimit ||
              error instanceof HardcoverAuthError ||
              error instanceof SyncInterrupted
            )
              throw error;
            this.log.warn({ step: label, error: String(error) }, 'Hardcover sync step skipped');
            (String(error).includes('insufficient_scope') ? denied : failed).push(label);
          }
        }
      } catch (error) {
        // Budget or rate limit: keep what is done, continue next time.
        if (!(error instanceof HardcoverRateLimit)) throw error;
        summary.partial = true;
      }
      if (denied.length || failed.length || summary.conflicts) summary.partial = true;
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

  private async readUserBook(row: Connection, client: HardcoverUserClient, id: number) {
    const data = await client.query(
      `query LinkedBook($user: Int!, $id: Int!) {
        user_books(where: {id: {_eq: $id}, user_id: {_eq: $user}}, limit: 1) { ${libraryFields} }
      }`,
      { user: row.hardcoverUserId, id },
      remoteBooks,
    );
    return data.user_books[0] ?? null;
  }

  /**
   * The visibility a person gave these books on Hardcover, for their new entries here (profile
   * and library settings still cap it). Books missing from the answer stay private, so a failed
   * request never publishes anything and does not stop the sync.
   */
  private async importedVisibility(row: Connection, client: HardcoverUserClient, ids: number[]) {
    try {
      await assertCanPublish(this.db, row.userId);
      const data = await client.query(
        'query Privacy($user: Int!, $ids: [Int!]!) { user_books(where: {id: {_in: $ids}, user_id: {_eq: $user}}, limit: 100) { id privacy_setting_id } }',
        { user: row.hardcoverUserId, ids },
        z.object({
          user_books: z.array(
            z.object({ id: z.number(), privacy_setting_id: z.number().nullable().optional() }),
          ),
        }),
      );
      return new Map(
        data.user_books.map((item) => [item.id, privacyFrom(item.privacy_setting_id)]),
      );
    } catch (error) {
      if (
        error instanceof SyncInterrupted ||
        error instanceof HardcoverAuthError ||
        error instanceof HardcoverRateLimit
      )
        throw error;
      if (!(error instanceof ForbiddenException))
        this.log.warn({ error: String(error) }, 'Hardcover visibility unavailable');
      return new Map<number, Visibility>();
    }
  }

  private async pullLibrary(
    row: Connection,
    client: HardcoverUserClient,
    summary: HardcoverSyncSummary,
  ) {
    // IDs are monotonic. A removal on an earlier page must not shift later pages.
    let after = 0;
    for (let page = 0; page < 20; page++) {
      const data = await client.query(
        `query Library($user: Int!, $after: Int!) { user_books(where: {user_id: {_eq: $user}, id: {_gt: $after}}, order_by: {id: asc}, limit: 100) {
          ${libraryFields}
        } }`,
        { user: row.hardcoverUserId, after },
        remoteBooks,
      );
      // Asked once per page, and only when the page brings a new book.
      let visibilities: Promise<Map<number, Visibility>> | undefined;
      const visibilityOf = async (id: number) => {
        visibilities ??= this.importedVisibility(
          row,
          client,
          data.user_books.map((item) => item.id),
        );
        return (await visibilities).get(id) ?? 'PRIVATE';
      };
      for (const item of data.user_books) {
        if (item.id <= after) throw new Error('Hardcover library pagination changed');
        after = item.id;
        await client.assertActive();
        try {
          await this.syncBook(row, client, item, summary, visibilityOf);
        } catch (error) {
          if (
            error instanceof SyncInterrupted ||
            error instanceof HardcoverAuthError ||
            error instanceof HardcoverRateLimit
          )
            throw error;
          this.log.warn({ workId: item.book_id, error: String(error) }, 'Hardcover entry skipped');
          summary.skipped++;
          summary.partial = true;
        }
      }
      if (data.user_books.length < 100) return;
    }
    summary.partial = true;
  }

  private async readingData(workId: string, item: UserBook, existing: Entry | null) {
    const status = statusFrom[item.status_id];
    if (!status) throw new Error('Unrecognized Hardcover status');
    const last = item.user_book_reads[0];
    const isbn = item.edition?.isbn_13?.replace(/\D/g, '');
    const edition = isbn
      ? await this.db.bookIsbn.findUnique({
          where: { isbn },
          select: { edition: { select: { id: true, workId: true, pageCount: true } } },
        })
      : null;
    const matched = edition?.edition.workId === workId ? edition.edition : null;
    const pages = item.edition?.pages ?? 0;
    const totalPages =
      existing?.totalPages ??
      (Number.isInteger(pages) && pages > 0
        ? Math.min(100000, pages)
        : (matched?.pageCount ?? null));
    const completedAt = status === 'COMPLETED' ? date(last?.finished_at) : null;
    const started = date(last?.started_at);
    return {
      status,
      totalPages,
      pagesRead: Math.min(
        totalPages ?? 100000,
        Math.max(
          0,
          status === 'COMPLETED' && totalPages
            ? totalPages
            : (last?.progress_pages ?? existing?.pagesRead ?? 0),
        ),
      ),
      startedAt: started && completedAt && started > completedAt ? completedAt : started,
      completedAt,
      rereadCount: Math.max(existing?.rereadCount ?? 0, (item.read_count ?? 1) - 1),
    };
  }

  private async entryIsbn(entry: Entry | null) {
    if (!entry?.editionId) return null;
    const identifiers = await this.db.bookIsbn.findMany({
      where: { editionId: entry.editionId },
      select: { isbn: true },
      orderBy: { isbn: 'asc' },
    });
    return identifiers.find(({ isbn }) => isbn.length === 13)?.isbn ?? null;
  }

  private async syncBook(
    row: Connection,
    client: HardcoverUserClient,
    item: UserBook,
    summary: HardcoverSyncSummary,
    visibilityOf: (id: number) => Promise<Visibility> = async () => 'PRIVATE',
  ) {
    if (!statusFrom[item.status_id]) return;
    const settings = settingsOf(row);
    const library = hardcoverDirection(settings, 'library');
    const ratings = hardcoverDirection(settings, 'ratings');
    const linked = await this.db.bookEntry.findUnique({ where: { hardcoverUserBookId: item.id } });
    if (linked && linked.userId !== row.userId)
      throw new Error('Hardcover library entry belongs to another account');
    const workId = linked?.workId ?? (await this.workFor(item.book));
    let entry =
      linked ??
      (await this.db.bookEntry.findUnique({
        where: { userId_workId: { userId: row.userId, workId } },
      }));
    if (entry?.hardcoverUserBookId && entry.hardcoverUserBookId !== item.id) {
      summary.conflicts = (summary.conflicts ?? 0) + 1;
      return;
    }
    if (!entry && !receives(library)) return;
    if (!linked && (await this.hardcoverBookIds(workId)).length > 1) {
      const isbn = hardcoverIsbn(item);
      if (!isbn || isbn !== (await this.entryIsbn(entry))) {
        summary.conflicts = (summary.conflicts ?? 0) + 1;
        return;
      }
    }
    const previous = hardcoverSnapshot.safeParse(entry?.hardcoverSnapshot);
    const snapshot: HardcoverSnapshot = previous.success ? previous.data : {};
    const localRating = ratingTo(entry?.rating ?? null);
    const reading = entry ? localReading(entry) : null;
    const from = remoteReading(item);
    const localIsbn = library === 'OFF' ? null : await this.entryIsbn(entry);
    const remoteIsbn = hardcoverIsbn(item);
    const readAction = hardcoverDecision(
      reading,
      from,
      snapshot.reading,
      library,
      settings.conflictPolicy,
    );
    const rateAction = hardcoverDecision(
      localRating,
      item.rating,
      snapshot.rating,
      ratings,
      settings.conflictPolicy,
      settings.syncRemovals,
    );
    const editionAction = hardcoverDecision(
      localIsbn,
      remoteIsbn,
      snapshot.edition,
      library,
      settings.conflictPolicy,
    );
    const conflict =
      readAction === 'CONFLICT' || rateAction === 'CONFLICT' || editionAction === 'CONFLICT';
    if (conflict) summary.conflicts = (summary.conflicts ?? 0) + 1;

    let remoteEditionId: number | undefined;
    if (editionAction === 'PUSH') {
      const { editions } = await client.query(
        'query Edition($isbn: String!, $book: Int!) { editions(where: {isbn_13: {_eq: $isbn}, book_id: {_eq: $book}}, limit: 2) { id } }',
        { isbn: localIsbn, book: item.book_id },
        z.object({ editions: z.array(z.object({ id: z.number().int().positive() })) }),
      );
      if (editions.length === 1) remoteEditionId = editions[0]!.id;
      else summary.skipped++;
    }
    let actual = item;
    if (entry && (readAction === 'PUSH' || rateAction === 'PUSH' || remoteEditionId)) {
      const fresh = await this.readUserBook(row, client, item.id);
      if (
        !fresh ||
        fresh.book_id !== item.book_id ||
        remoteReading(fresh) !== from ||
        fresh.rating !== item.rating ||
        hardcoverIsbn(fresh) !== remoteIsbn
      )
        throw new Error('Hardcover changed during sync');
      const unchanged = async () =>
        !!(await this.db.bookEntry.count({ where: revisionOf(entry!) }));
      const updated = await this.updateUserBook(
        client,
        item.id,
        {
          ...(readAction === 'PUSH' ? { status_id: statusTo[entry.status as Status] } : {}),
          ...(rateAction === 'PUSH' ? { rating: localRating } : {}),
          ...(remoteEditionId ? { edition_id: remoteEditionId } : {}),
        },
        unchanged,
      );
      if (!updated) throw new Error('Taleshelf changed during Hardcover sync');
      if (readAction === 'PUSH') await this.pushReading(client, item.id, entry, unchanged);
      const confirmed = await this.readUserBook(row, client, item.id);
      if (
        !confirmed ||
        (rateAction === 'PUSH' && confirmed.rating !== localRating) ||
        (remoteEditionId && hardcoverIsbn(confirmed) !== localIsbn)
      )
        throw new Error('Hardcover update could not be verified');
      actual = confirmed;
      summary.pushed++;
    }

    const edition =
      editionAction === 'PULL' && remoteIsbn
        ? await this.db.bookIsbn.findUnique({
            where: { isbn: remoteIsbn },
            select: { edition: { select: { id: true, workId: true } } },
          })
        : null;
    const editionId = edition?.edition.workId === workId ? edition.edition.id : undefined;
    const rereadCount = (actual.read_count ?? 1) - 1;
    const data = {
      ...(!entry || readAction === 'PULL' ? await this.readingData(workId, actual, entry) : {}),
      ...(rateAction === 'PULL' ? { rating: ratingFrom(actual.rating) } : {}),
      ...(receives(library) && rereadCount > (entry?.rereadCount ?? 0) ? { rereadCount } : {}),
      ...(editionId ? { editionId } : {}),
    };
    if (!entry) {
      entry = await this.db.bookEntry.create({
        data: {
          userId: row.userId,
          workId,
          ...data,
          hardcoverUserBookId: item.id,
          visibility: await visibilityOf(item.id),
        },
      });
      summary.imported++;
    } else if (Object.keys(data).length) {
      entry = await this.db.bookEntry.update({
        where: {
          userId_workId: { userId: row.userId, workId },
          revision: entry.revision,
          updatedAt: entry.updatedAt,
        },
        data: { ...data, hardcoverUserBookId: item.id, revision: { increment: 1 } },
      });
      summary.updated++;
    }
    if (library !== 'OFF' && readAction !== 'CONFLICT')
      snapshot.reading = {
        local: localReading(entry),
        remote: remoteReading(actual),
        direction: library,
      };
    if (ratings !== 'OFF' && rateAction !== 'CONFLICT')
      snapshot.rating = {
        local: ratingTo(entry.rating),
        remote: actual.rating,
        direction: ratings,
      };
    if (
      library !== 'OFF' &&
      editionAction !== 'CONFLICT' &&
      (editionAction !== 'PUSH' || remoteEditionId) &&
      (editionAction !== 'PULL' || editionId)
    )
      snapshot.edition = {
        local: editionId ? remoteIsbn : localIsbn,
        remote: hardcoverIsbn(actual),
        direction: library,
      };
    const saved = await this.db.$executeRaw`
      UPDATE "BookEntry" SET "hardcoverUserBookId" = ${item.id}, "hardcoverSnapshot" = ${JSON.stringify(snapshot)}::jsonb
      WHERE "userId" = ${row.userId}::uuid AND "workId" = ${workId}::uuid
        AND revision = ${entry.revision} AND "updatedAt" = ${entry.updatedAt}
        AND ("hardcoverUserBookId" IS NULL OR "hardcoverUserBookId" = ${item.id})`;
    if (saved) await this.syncReview(row, client, entry, actual, summary);
  }

  private async updateUserBook(
    client: HardcoverUserClient,
    id: number,
    object: Record<string, unknown>,
    permitted: () => Promise<boolean>,
  ) {
    const result = await client.query(
      'mutation Update($id: Int!, $object: UserBookUpdateInput!) { update_user_book(id: $id, object: $object) { error id } }',
      { id, object },
      z.object({ update_user_book: userBookResult }),
      permitted,
    );
    if (!result) return false;
    if (result.update_user_book.error || result.update_user_book.id !== id)
      throw new Error('Hardcover refused library update');
    return true;
  }

  private async pushReading(
    client: HardcoverUserClient,
    id: number,
    entry: Entry,
    permitted: () => Promise<boolean>,
  ) {
    if (!entry.pagesRead && !entry.startedAt && !entry.completedAt) return;
    const reads = await client.query(
      'query Reads($id: Int!) { user_book_reads(where: {user_book_id: {_eq: $id}}, order_by: {id: desc}, limit: 1) { id } }',
      { id },
      z.object({ user_book_reads: z.array(z.object({ id: z.number() })) }),
    );
    const readId = reads.user_book_reads[0]?.id;
    if (!readId) throw new Error('Hardcover reading record missing');
    const result = await client.query(
      'mutation Read($id: Int!, $object: DatesReadInput!) { update_user_book_read(id: $id, object: $object) { error } }',
      {
        id: readId,
        object: {
          ...(entry.status !== 'COMPLETED' ? { progress_pages: entry.pagesRead } : {}),
          ...(entry.startedAt ? { started_at: isoDay(entry.startedAt) } : {}),
          ...(entry.completedAt ? { finished_at: isoDay(entry.completedAt) } : {}),
        },
      },
      z.object({ update_user_book_read: z.object({ error: z.string().nullable().optional() }) }),
      permitted,
    );
    if (!result || result.update_user_book_read.error)
      throw new Error('Hardcover refused reading progress update');
  }

  private async pushLibrary(
    row: Connection,
    client: HardcoverUserClient,
    summary: HardcoverSyncSummary,
  ) {
    const settings = settingsOf(row);
    const ratings = hardcoverDirection(settings, 'ratings');
    const pending = await this.db.bookEntry.findMany({
      where: { userId: row.userId, status: { not: null }, hardcoverUserBookId: null },
      include: { edition: { include: { isbns: true } } },
      orderBy: [{ updatedAt: 'asc' }, { workId: 'asc' }],
    });
    let requests = 0;
    for (const entry of pending) {
      const bookIds = await this.hardcoverBookIds(entry.workId);
      const isbn = entry.edition?.isbns[0]?.isbn;
      if (!bookIds.length && !isbn) continue;
      if (++requests > 100) {
        summary.partial = true;
        break;
      }
      try {
        const edition = isbn
          ? (
              await client.query(
                'query Edition($isbn: String!) { editions(where: {isbn_13: {_eq: $isbn}}, limit: 2) { id book_id } }',
                { isbn },
                z.object({ editions: z.array(z.object({ id: z.number(), book_id: z.number() })) }),
              )
            ).editions
          : [];
        const match = edition.length === 1 ? edition[0] : null;
        const ids = [...new Set([...(match ? [match.book_id] : []), ...bookIds])];
        if (!ids.length) continue;
        const existing = await client.query(
          `query Existing($user: Int!, $ids: [Int!]!) {
            user_books(where: {user_id: {_eq: $user}, book_id: {_in: $ids}}, limit: 2) { ${libraryFields} }
          }`,
          { user: row.hardcoverUserId, ids },
          remoteBooks,
        );
        if (existing.user_books.length > 1 || (!match && ids.length > 1)) {
          summary.conflicts = (summary.conflicts ?? 0) + 1;
          continue;
        }
        if (existing.user_books[0]) {
          if ((await this.workFor(existing.user_books[0].book)) !== entry.workId) {
            summary.conflicts = (summary.conflicts ?? 0) + 1;
            continue;
          }
          await this.syncBook(row, client, existing.user_books[0], summary);
          continue;
        }
        const unchanged = async () =>
          !!(await this.db.bookEntry.count({
            where: { ...revisionOf(entry), hardcoverUserBookId: null },
          }));
        const bookId = ids[0]!;
        const created = await client.query(
          'mutation Insert($object: UserBookCreateInput!) { insert_user_book(object: $object) { error id } }',
          {
            object: {
              book_id: bookId,
              status_id: statusTo[entry.status as Status],
              ...(sends(ratings) && entry.rating !== null
                ? { rating: ratingTo(entry.rating) }
                : {}),
              ...(match ? { edition_id: match.id } : {}),
              privacy_setting_id: privacyTo[entry.visibility],
              ...(entry.startedAt ? { user_start_date: isoDay(entry.startedAt) } : {}),
            },
          },
          z.object({ insert_user_book: userBookResult }),
          unchanged,
        );
        if (!created) continue;
        if (!created.insert_user_book.id || created.insert_user_book.error)
          throw new Error('Hardcover refused library insert');
        const id = created.insert_user_book.id;
        // Keep the new remote identifier even when progress is refused, so a retry never inserts again.
        const linked = await this.db.$executeRaw`
          UPDATE "BookEntry" SET "hardcoverUserBookId" = ${id}
          WHERE "userId" = ${row.userId}::uuid AND "workId" = ${entry.workId}::uuid
            AND "hardcoverUserBookId" IS NULL`;
        summary.pushed++;
        if (!linked) continue;
        const stillCurrent = async () =>
          !!(await this.db.bookEntry.count({
            where: { ...revisionOf(entry), hardcoverUserBookId: id },
          }));
        if (await stillCurrent()) await this.pushReading(client, id, entry, stillCurrent);
        const remote = await this.readUserBook(row, client, id);
        if (!remote) throw new Error('Hardcover insert could not be verified');
        await this.syncBook(row, client, remote, summary);
      } catch (error) {
        if (
          error instanceof HardcoverRateLimit ||
          error instanceof HardcoverAuthError ||
          error instanceof SyncInterrupted
        )
          throw error;
        this.log.warn({ workId: entry.workId, error: String(error) }, 'Hardcover push skipped');
        summary.skipped++;
        summary.partial = true;
      }
    }
  }

  private async saveReviewSnapshot(
    tx: Prisma.TransactionClient,
    row: Connection,
    entry: Entry,
    id: number,
    snapshot: z.infer<typeof hardcoverReviewSnapshot>,
  ) {
    await tx.$executeRaw`
      UPDATE "BookEntry" SET "hardcoverReviewSnapshot" = ${JSON.stringify(snapshot)}::jsonb
      WHERE "userId" = ${row.userId}::uuid AND "workId" = ${entry.workId}::uuid
        AND "hardcoverUserBookId" = ${id}
        AND EXISTS (SELECT 1 FROM "HardcoverConnection" WHERE "userId" = ${row.userId}::uuid AND generation = ${row.generation}::uuid)`;
  }

  private async syncReview(
    row: Connection,
    client: HardcoverUserClient,
    entry: Entry,
    item: UserBook,
    summary: HardcoverSyncSummary,
  ) {
    const key = { authorId: row.userId, workId: entry.workId };
    const review = await this.db.bookReview.findUnique({ where: { authorId_workId: key } });
    if (review?.hardcoverSync === 'OFF' || item.has_review == null) return;
    const settings = settingsOf(row);
    const direction = hardcoverDirection(settings, 'reviews');
    const parsed = hardcoverReviewSnapshot.safeParse(entry.hardcoverReviewSnapshot);
    const previous = parsed.success ? parsed.data : null;
    const manualExport = review ? review.hardcoverSync === 'EXPORT' : !!previous?.manualExport;
    const mayImport = receives(direction) && !manualExport;
    const mayExport = sends(direction) || manualExport;
    if (!mayImport && !mayExport) return;
    const external = remoteReview(item);
    if (item.has_review && (!external || external.body.length > 12000)) {
      summary.skipped++;
      summary.partial = true;
      return;
    }
    const remoteVersion = external?.version ?? null;
    const state = {
      localId: review?.id ?? previous?.localId ?? null,
      localVersion: review ? reviewFingerprint(review) : (previous?.localVersion ?? null),
      remoteVersion,
      exported: previous?.exported ?? false,
      manualExport,
    };
    const save = (snapshot: z.infer<typeof hardcoverReviewSnapshot>) =>
      this.saveReviewSnapshot(this.db, row, entry, item.id, snapshot);
    const conflict = async () => {
      summary.conflicts = (summary.conflicts ?? 0) + 1;
      if (external && review)
        await save({
          ...state,
          remoteVersion: previous?.remoteVersion ?? null,
          localVersion: previous?.localVersion ?? null,
          conflict: external,
        });
    };

    if (!review) {
      if (previous?.localId) {
        if (!external || !mayExport || !settings.syncRemovals || !previous.exported) return;
        if (remoteVersion !== previous.remoteVersion) return conflict();
        const fresh = await this.readUserBook(row, client, item.id);
        if (!fresh || remoteReview(fresh)?.version !== remoteVersion) return conflict();
        const removed = await this.updateUserBook(
          client,
          item.id,
          {
            review_markdown: '',
            review_has_spoilers: false,
            reviewed_at: null,
          },
          async () => !(await this.db.bookReview.count({ where: key })),
        );
        if (!removed) return;
        const confirmed = await this.readUserBook(row, client, item.id);
        if (!confirmed || confirmed.has_review !== false)
          throw new Error('Hardcover review removal not confirmed');
        await save({ ...state, remoteVersion: null, exported: false });
        summary.reviews++;
        return;
      }
      if (!external || !mayImport) return;
      const title = await this.db.bookWork.findUniqueOrThrow({
        where: { id: entry.workId },
        select: { title: true },
      });
      await this.db.$transaction(async (tx) => {
        const written = await tx.bookReview.create({
          data: {
            ...key,
            title: title.title.slice(0, 120),
            body: external.body,
            spoiler: external.spoiler,
          },
        });
        await this.saveReviewSnapshot(tx, row, entry, item.id, {
          ...state,
          localId: written.id,
          localVersion: reviewFingerprint(written),
        });
      });
      summary.reviews++;
      return;
    }

    if (remoteVersion === reviewVersion(review)) {
      await save(state);
      return;
    }
    const sameLocal =
      previous?.localId === review.id && previous.localVersion === state.localVersion;
    const sameRemote = previous?.remoteVersion === remoteVersion;
    const guardedOverride =
      remoteVersion !== null && review.hardcoverReplaceVersion === remoteVersion;
    const editedRemotely =
      previous?.localId === review.id && previous.remoteVersion !== null && !sameRemote;
    if (
      sameLocal &&
      editedRemotely &&
      mayImport &&
      !review.published &&
      !review.hiddenAt &&
      review.visibility === 'PRIVATE'
    ) {
      if (!external && (!settings.syncRemovals || previous.exported)) return;
      await this.db.$transaction(async (tx) => {
        const where = { id: review.id, revision: review.revision, updatedAt: review.updatedAt };
        if (!external) {
          await tx.bookReview.delete({ where });
          await this.saveReviewSnapshot(tx, row, entry, item.id, state);
        } else {
          const written = await tx.bookReview.update({
            where,
            data: { body: external.body, spoiler: external.spoiler, revision: { increment: 1 } },
          });
          await this.saveReviewSnapshot(tx, row, entry, item.id, {
            ...state,
            localVersion: reviewFingerprint(written),
          });
        }
      });
      summary.reviews++;
      return;
    }
    if (!mayExport || !review.published || review.hiddenAt || review.visibility !== 'PUBLIC') {
      if (external && (!sameLocal || !sameRemote)) await conflict();
      return;
    }
    // A previous import grants no right to replace an independently authored comment.
    if (
      !guardedOverride &&
      ((external && !(previous?.exported && sameRemote && previous.localId === review.id)) ||
        (!external && editedRemotely))
    ) {
      await conflict();
      return;
    }
    const fresh = await this.readUserBook(row, client, item.id);
    if (
      !fresh ||
      fresh.has_review == null ||
      (remoteReview(fresh)?.version ?? null) !== remoteVersion ||
      (fresh.has_review && !remoteReview(fresh))
    )
      return conflict();
    const sent = await this.updateUserBook(
      client,
      item.id,
      {
        review_markdown: review.body,
        review_has_spoilers: review.spoiler,
        reviewed_at: isoDay(review.publishedAt ?? review.updatedAt),
      },
      async () => {
        const current = await this.db.bookReview.findFirst({
          where: {
            id: review.id,
            revision: review.revision,
            updatedAt: review.updatedAt,
            published: true,
            hiddenAt: null,
            visibility: 'PUBLIC',
          },
          select: {
            author: {
              select: {
                visibility: true,
                privacy: true,
                bookEntries: {
                  where: { workId: entry.workId, hardcoverUserBookId: item.id },
                  select: { visibility: true },
                },
              },
            },
          },
        });
        const shelf = current?.author.bookEntries[0];
        return (
          !!current &&
          !!shelf &&
          bookReviewVisibility(current.author, 'PUBLIC', shelf.visibility) === 'PUBLIC'
        );
      },
    );
    if (!sent) return;
    const confirmed = await this.readUserBook(row, client, item.id);
    const version = confirmed ? remoteReview(confirmed)?.version : null;
    if (version !== reviewVersion(review)) throw new Error('Hardcover review update not confirmed');
    await save({ ...state, remoteVersion: version, exported: true });
    summary.reviews++;
  }

  /**
   * Lists: compared with the state of the last sync, so additions and removals on either side are
   * applied to the other. Lists themselves are never deleted automatically, only unlinked.
   */
  private async syncLists(
    row: Connection,
    client: HardcoverUserClient,
    summary: HardcoverSyncSummary,
    direction: HardcoverDirection,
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
    if (data.lists.length === 50 || data.lists.some((list) => list.list_books.length === 500))
      throw new Error('Hardcover list snapshot exceeds the supported size');
    // Hardcover's automatic "Owned" list reflects ownership, not a curated list.
    const remote = data.lists.filter((list) => list.name !== 'Owned');
    for (const list of remote) {
      await client.assertActive();
      let local = await this.db.bookList.findUnique({ where: { hardcoverListId: list.id } });
      if (local && local.ownerId !== row.userId) continue;
      if (!local && !receives(direction)) continue;
      if (
        !local &&
        (await this.db.bookList.count({
          where: {
            ownerId: row.userId,
            hardcoverListId: null,
            name: { equals: list.name.trim().slice(0, 120), mode: 'insensitive' },
          },
        }))
      ) {
        summary.conflicts = (summary.conflicts ?? 0) + 1;
        continue;
      }
      local ??= await this.db.bookList.create({
        data: {
          ownerId: row.userId,
          name: list.name.trim().slice(0, 120) || 'Hardcover',
          description: (list.description ?? '').slice(0, 2000),
          // Imported lists start private, like everything new in Taleshelf.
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
        else if (!snapshot.has(bookId) && receives(direction)) {
          const workId = await this.workFor(item.book);
          await this.db.bookListItem.upsert({
            where: { listId_workId: { listId: local.id, workId } },
            create: { listId: local.id, workId, position: item.position ?? 0 },
            update: {},
          });
          next.add(bookId);
        } else if (snapshot.has(bookId) && sends(direction) && row.syncRemovals) {
          // Removed here since the last sync: remove on Hardcover too.
          await client.query(
            'mutation Remove($id: Int!) { delete_list_book(id: $id) { id } }',
            { id: item.id },
            z.object({ delete_list_book: z.unknown() }),
          );
        } else if (snapshot.has(bookId)) next.add(bookId);
      }
      for (const [bookId, workId] of localIds) {
        if (remoteIds.has(bookId)) continue;
        if (snapshot.has(bookId) && receives(direction) && row.syncRemovals) {
          // Removed on Hardcover since the last sync.
          await this.db.bookListItem.deleteMany({ where: { listId: local.id, workId } });
        } else if (!snapshot.has(bookId) && sends(direction)) {
          await client.query(
            'mutation Add($object: ListBookInput!) { insert_list_book(object: $object) { id } }',
            { object: { list_id: list.id, book_id: bookId } },
            z.object({ insert_list_book: z.unknown() }),
          );
          next.add(bookId);
        } else if (snapshot.has(bookId)) next.add(bookId);
      }
      await this.db
        .$executeRaw`UPDATE "BookList" SET "hardcoverSnapshot" = ${[...next]}::integer[], "hardcoverSyncedAt" = now() WHERE "id" = ${local.id}::uuid`;
      summary.lists++;
    }
    if (!sends(direction)) return;
    const unlinked = await this.db.bookList.findMany({
      where: { ownerId: row.userId, hardcoverListId: null },
      take: 20,
    });
    for (const list of unlinked) {
      if (
        remote.some((other) => other.name.trim().toLowerCase() === list.name.trim().toLowerCase())
      ) {
        summary.conflicts = (summary.conflicts ?? 0) + 1;
        continue;
      }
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
      // Link immediately. A partial member upload must never create a second list on retry.
      const linked = await this.db.bookList.updateMany({
        where: { id: list.id, ownerId: row.userId, hardcoverListId: null },
        data: { hardcoverListId: id },
      });
      if (!linked.count) continue;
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
  /** Goals: books and pages (Hardcover's hour goals have no Taleshelf counterpart). */
  private async syncGoals(
    row: Connection,
    client: HardcoverUserClient,
    summary: HardcoverSyncSummary,
    direction: HardcoverDirection,
  ) {
    if (direction === 'OFF') return;
    const goalFields = z.object({
      id: z.number(),
      metric: z.string(),
      goal: z.number(),
      start_date: z.string(),
      end_date: z.string(),
      description: z.string().nullable().optional(),
    });
    const fingerprint = (values: {
      metric: string;
      target: number;
      title: string;
      startDate: Date;
      endDate: Date;
    }) =>
      JSON.stringify([
        values.metric,
        values.target,
        values.title,
        isoDay(values.startDate),
        isoDay(values.endDate),
      ]);
    const valuesOf = (goal: z.infer<typeof goalFields>) => {
      const metric = goal.metric === 'book' ? 'BOOKS' : goal.metric === 'page' ? 'PAGES' : null;
      const start = date(goal.start_date);
      const end = date(goal.end_date);
      if (!metric || !start || !end || end < start || goal.goal < 1) return null;
      return {
        metric,
        target: Math.min(1000000, Math.round(goal.goal)),
        title: (goal.description?.trim() || 'Leseziel').slice(0, 120),
        startDate: start,
        endDate: end,
      };
    };
    const data = await client.query(
      'query Goals($user: Int!) { goals(where: {user_id: {_eq: $user}, archived: {_eq: false}}, limit: 50) { id metric goal start_date end_date privacy_setting_id description } }',
      { user: row.hardcoverUserId },
      z.object({ goals: z.array(goalFields) }),
    );
    if (data.goals.length === 50)
      throw new Error('Hardcover goals snapshot exceeds the supported size');
    const remoteGoals = new Set<string>();
    for (const goal of data.goals) {
      await client.assertActive();
      const values = valuesOf(goal);
      if (!values) continue;
      let remote = fingerprint(values);
      remoteGoals.add(remote);
      const local = await this.db.bookGoal.findUnique({ where: { hardcoverGoalId: goal.id } });
      if (local && local.userId !== row.userId) continue;
      if (!local && !receives(direction)) continue;
      const saved = fieldSnapshot.safeParse(local?.hardcoverSnapshot);
      const localValue = local ? fingerprint(local) : null;
      const action = hardcoverDecision(
        localValue,
        remote,
        saved.success ? saved.data : undefined,
        direction,
        settingsOf(row).conflictPolicy,
      );
      if (action === 'CONFLICT') {
        summary.conflicts = (summary.conflicts ?? 0) + 1;
        continue;
      }
      let written = local;
      if (!local) {
        const same = await this.db.bookGoal.findMany({
          where: { userId: row.userId, hardcoverGoalId: null, ...values },
          take: 2,
        });
        if (same.length > 1) {
          summary.conflicts = (summary.conflicts ?? 0) + 1;
          continue;
        }
        written = same[0]
          ? await this.db.bookGoal.update({
              where: { id: same[0].id, updatedAt: same[0].updatedAt },
              data: { hardcoverGoalId: goal.id },
            })
          : await this.db.bookGoal.create({
              data: { userId: row.userId, ...values, hardcoverGoalId: goal.id },
            });
      } else if (action === 'PUSH') {
        const fresh = await client.query(
          'query Goal($user: Int!, $id: Int!) { goals(where: {id: {_eq: $id}, user_id: {_eq: $user}, archived: {_eq: false}}, limit: 1) { id metric goal start_date end_date description } }',
          { user: row.hardcoverUserId, id: goal.id },
          z.object({ goals: z.array(goalFields) }),
        );
        const current = fresh.goals[0] ? valuesOf(fresh.goals[0]) : null;
        if (!current || fingerprint(current) !== remote) {
          summary.conflicts = (summary.conflicts ?? 0) + 1;
          continue;
        }
        const result = await client.query(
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
          z.object({ update_goal: z.object({ id: z.number().nullable() }) }),
          async () =>
            !!(await this.db.bookGoal.count({
              where: { id: local.id, updatedAt: local.updatedAt },
            })),
        );
        if (!result || result.update_goal.id !== goal.id)
          throw new Error('Hardcover goal update refused');
        remote = fingerprint(local);
      } else if (action === 'PULL') {
        written = await this.db.bookGoal.update({
          where: { id: local.id, updatedAt: local.updatedAt },
          data: values,
        });
      }
      if (written) {
        const snapshot = { local: fingerprint(written), remote, direction };
        await this.db
          .$executeRaw`UPDATE "BookGoal" SET "hardcoverSnapshot" = ${JSON.stringify(snapshot)}::jsonb
          WHERE id = ${written.id}::uuid AND "updatedAt" = ${written.updatedAt}`;
      }
      if (!local || action === 'PUSH' || action === 'PULL') summary.goals++;
    }
    if (!sends(direction)) return;
    const unlinked = await this.db.bookGoal.findMany({
      where: { userId: row.userId, hardcoverGoalId: null },
      take: 20,
    });
    for (const goal of unlinked) {
      if (remoteGoals.has(fingerprint(goal))) {
        summary.conflicts = (summary.conflicts ?? 0) + 1;
        continue;
      }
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
      const snapshot = { local: fingerprint(goal), remote: fingerprint(goal), direction };
      await this.db.$executeRaw`UPDATE "BookGoal" SET "hardcoverGoalId" = ${created.insert_goal.id},
        "hardcoverSnapshot" = CASE WHEN "updatedAt" = ${goal.updatedAt} THEN ${JSON.stringify(snapshot)}::jsonb ELSE NULL END
        WHERE id = ${goal.id}::uuid AND "hardcoverGoalId" IS NULL`;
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
    direction: HardcoverDirection,
  ) {
    const data = await client.query(
      'query Follows($user: Int!) { followed_users(where: {user_id: {_eq: $user}}, limit: 1000) { followed_user_id } }',
      { user: row.hardcoverUserId },
      z.object({ followed_users: z.array(z.object({ followed_user_id: z.number() })) }),
    );
    if (data.followed_users.length === 1000)
      throw new Error('Hardcover follows snapshot exceeds the supported size');
    const linked = await this.db.hardcoverConnection.findMany({
      where: { userId: { not: row.userId }, syncFollows: true, mode: { not: 'OFF' } },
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
      else if (snapshot.has(id) && sends(direction) && row.syncRemovals) {
        await client.query(
          'mutation Unfollow($id: Int!) { delete_followed_user(user_id: $id) { success } }',
          { id },
          z.object({ delete_followed_user: z.unknown() }),
        );
        summary.follows++;
      } else if (!snapshot.has(id) && receives(direction)) {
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
      } else if (snapshot.has(id)) next.add(id);
    }
    for (const id of local) {
      if (remote.has(id)) continue;
      if (snapshot.has(id) && receives(direction) && row.syncRemovals) {
        await this.db.follow.deleteMany({
          where: { followerId: row.userId, followingId: byHardcover.get(id)! },
        });
        summary.follows++;
      } else if (!snapshot.has(id) && sends(direction)) {
        await client.query(
          'mutation Follow($id: Int!) { insert_followed_user(user_id: $id) { id error } }',
          { id },
          z.object({ insert_followed_user: z.unknown() }),
        );
        next.add(id);
        summary.follows++;
      } else if (snapshot.has(id)) next.add(id);
    }
    await this.db.hardcoverConnection.update({
      where: connectionVersion(row),
      data: { followSnapshot: [...next] },
    });
  }
}
