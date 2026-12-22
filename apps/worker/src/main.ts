import { Queue, Worker, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import pino from 'pino';
import {
  parseWorkerEnvironment,
  checkRedisWritable,
  MAIL_RETENTION_SECONDS,
  mailRetention,
} from '@taleshelf/config';
import { createDatabase, refreshMediaStats } from '@taleshelf/database';
import { TmdbProvider, persistTitle, tmdbGate } from '@taleshelf/metadata';
import { writeFile, unlink } from 'node:fs/promises';
import { createTransport } from 'nodemailer';
import { ANALYTICS_CRON } from '@taleshelf/utils';
import { refreshPopularity } from './popularity.js';
import { refreshAnalytics } from './analytics.js';
import { startTransfers } from './transfers/worker.js';
import {
  CALENDAR_QUEUE,
  CALENDAR_REQUEST_QUEUE,
  isLocale,
  seasonKeyFor,
  shiftSeason,
  tmdbLanguages,
} from '@taleshelf/contracts';
import { renderDigestMail } from './digest-mail.js';
import {
  backfillAvailability,
  refreshReleases,
  refreshSeasonCharts,
  refreshTrackedMovies,
  refreshTrackedShows,
} from './calendar.js';
const env = parseWorkerEnvironment(process.env);
const log = pino();
const db = createDatabase(env.DATABASE_URL);
const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
connection.on('error', () => log.warn('Worker Redis unavailable'));
const healthConnection = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: 1,
  connectTimeout: 5000,
  commandTimeout: 4000,
  enableOfflineQueue: false,
});
healthConnection.on('error', () => log.warn('Worker health Redis unavailable'));
const queue = new Queue('metadata-refresh', { connection });
const provider = new TmdbProvider(
  env.TMDB_ACCESS_TOKEN,
  env.TMDB_LANGUAGE,
  env.TMDB_REGION,
  tmdbGate(connection, {
    perSecond: env.TMDB_REQUESTS_PER_SECOND,
    concurrent: env.TMDB_MAX_CONCURRENT,
  }),
);
const transfers = await startTransfers(db, connection, log, env);
const worker = new Worker(
  'metadata-refresh',
  async () => {
    if (!env.TMDB_ACCESS_TOKEN) {
      log.info('Metadata sync inactive: TMDB_ACCESS_TOKEN is not configured');
      return;
    }
    const references = await db.externalReference.findMany({
      where: {
        provider: 'tmdb',
        media: { metadataUpdatedAt: { lt: new Date(Date.now() - 6 * 3600000) } },
      },
      take: 50,
      orderBy: { media: { metadataUpdatedAt: 'asc' } },
    });
    for (const reference of references) {
      // Full details also refresh credits and box-office data used by personal statistics.
      const title = await provider.fullDetail(reference.type, reference.externalId);
      await persistTitle(db, reference.type, title, env.TMDB_LANGUAGE, env.TMDB_REGION, {
        full: true,
      });
    }
    log.info({ updated: references.length }, 'Metadata refresh completed');
  },
  { connection, concurrency: 1 },
);
worker.on('failed', (job, error) =>
  log.error({ jobId: job?.id, errorType: error.name }, 'Metadata job failed'),
);
worker.on('error', (error) => log.error({ errorType: error.name }, 'Worker error'));

/**
 * Notification e-mails arrive fully rendered from the API; this worker only delivers them and
 * never reads personal tables. Without SMTP_HOST the e-mail channel stays off entirely.
 */
type MailJob = {
  recipientId?: string;
  postId?: string;
  commentId?: string;
  /** Personal invitation for someone without an account (PARTY_INVITE, PARTY_GUEST). */
  inviteeId?: string;
  /** Code mail of a verification request (VERIFICATION_CODE). */
  verificationId?: string;
  /** PARTY_GUEST: what the mail is about and, for reminders, the start it was queued for. */
  guestMail?: { kind: 'CONFIRM' | 'CHANGED' | 'CANCELLED' | 'REMINDER'; startsAt: string | null };
  supportTicketId?: string;
  to: string;
  subject: string;
  text: string;
  html: string;
};
const transport = env.SMTP_HOST
  ? createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_TLS === 'ssl',
      requireTLS: env.SMTP_TLS === 'starttls',
      ignoreTLS: env.SMTP_TLS === 'none',
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    })
  : null;
/** Replies to notification mails reach a person instead of the sending-only address. */
const replyTo = env.SMTP_REPLY_TO || undefined;
const mailer = transport
  ? new Worker<MailJob>(
      'notification-mail',
      async (job) => {
        const { to, subject, text, html } = job.data;
        // Reminders are queued with a delay; their age counts from when they were due.
        if (Date.now() - job.timestamp - (job.opts.delay ?? 0) > MAIL_RETENTION_SECONDS * 1000)
          return;
        if (job.name === 'PARTY_GUEST') {
          // Link guest: only while the address is still theirs and the mail still applies.
          if (!job.data.inviteeId || !job.data.guestMail) return;
          const [open] = await db.$queryRaw<{ open: boolean }[]>`
            SELECT taleshelf_party_guest_mail(
              ${job.data.inviteeId}::uuid, ${to}, ${job.data.guestMail.kind},
              ${job.data.guestMail.startsAt}::timestamptz
            ) AS open`;
          if (open?.open)
            await transport.sendMail({ from: env.SMTP_FROM, replyTo, to, subject, text, html });
          return;
        }
        if (job.name === 'VERIFICATION_CODE') {
          // Address on an organisation's domain: only while the request still waits for it.
          if (!job.data.verificationId) return;
          const [open] = await db.$queryRaw<{ open: boolean }[]>`
            SELECT taleshelf_verification_mail_open(${job.data.verificationId}::uuid, ${to}) AS open`;
          if (open?.open)
            await transport.sendMail({ from: env.SMTP_FROM, replyTo, to, subject, text, html });
          return;
        }
        if (job.name === 'PARTY_INVITE') {
          // No account behind the address: deliver only while the invitation still stands.
          if (!job.data.inviteeId) return;
          const [open] = await db.$queryRaw<{ open: boolean }[]>`
            SELECT taleshelf_party_invite_open(${job.data.inviteeId}::uuid) AS open`;
          if (open?.open)
            await transport.sendMail({ from: env.SMTP_FROM, replyTo, to, subject, text, html });
          return;
        }
        if (!job.data.recipientId) return; // Legacy unbound jobs must not disclose private content.
        if (job.name === 'SUPPORT_REPLY') {
          if (!job.data.supportTicketId) return;
          const [recipient] = await db.$queryRaw<{ address: string | null }[]>`
            SELECT taleshelf_support_reply_address(
              ${job.data.supportTicketId}::uuid, ${job.data.recipientId}::uuid
            ) AS address
          `;
          if (recipient?.address !== to) return;
        } else {
          const [recipient] = await db.$queryRaw<{ id: string | null }[]>`
            SELECT taleshelf_mail_recipient(${to}, ${job.name}) AS id`;
          if (recipient?.id !== job.data.recipientId) return;
        }
        if (job.name === 'POST_REPLY' || job.name === 'COMMENT_REPLY' || job.name === 'MENTION') {
          if (!job.data.postId) return; // Old jobs have no thread to authorize at delivery.
          const [thread] = await db.$queryRaw<{ allowed: boolean }[]>`
            SELECT taleshelf_community_notice_allowed(
              ${job.data.recipientId}::uuid, ${job.data.postId}::uuid, ${job.data.commentId ?? null}::uuid
            ) AS allowed`;
          if (!thread?.allowed) return;
        }
        await transport.sendMail({ from: env.SMTP_FROM, replyTo, to, subject, text, html });
      },
      { connection, concurrency: 2, limiter: { max: 20, duration: 1000 } },
    )
  : null;
mailer?.on('failed', (job, error) =>
  log.warn(
    { jobId: job?.id, type: job?.name, errorType: error.name },
    'Notification e-mail failed',
  ),
);
mailer?.on('error', (error) => log.error({ errorType: error.name }, 'Mail worker error'));
log.info(
  transport ? 'Notification e-mails active' : 'Notification e-mails inactive: SMTP_HOST is not set',
);
await queue.upsertJobScheduler(
  'hourly-refresh',
  { every: 3600000 },
  {
    name: 'refresh',
    data: {},
    opts: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 5000 },
      removeOnComplete: 20,
      removeOnFail: 50,
    },
  },
);
/**
 * Taleshelf popularity and per-title figures (title rankings, Taleshelf/combined discovery sort):
 * hourly, plus once right after start so a deploy shows fresh values.
 */
const popularityQueue = new Queue('taleshelf-popularity', { connection });
const popularity = new Worker(
  'taleshelf-popularity',
  async () => {
    const result = await refreshPopularity(db, connection);
    const titles = await refreshMediaStats(db);
    log.info({ ...result, titleStats: titles }, 'Taleshelf popularity refreshed');
  },
  { connection, concurrency: 1 },
);
popularity.on('failed', (job, error) =>
  log.error({ jobId: job?.id, errorType: error.name }, 'Popularity job failed'),
);
await popularityQueue.upsertJobScheduler(
  'hourly-popularity',
  { every: 3600000 },
  { name: 'refresh', data: {}, opts: { attempts: 2, removeOnComplete: 20, removeOnFail: 50 } },
);
await popularityQueue.add('startup', {}, { removeOnComplete: true, removeOnFail: 20 });

/**
 * Analytical Site-Stats and public User Rankings: populated initially on startup and refreshed
 * every night at 02:00 UTC so requests always read precomputed analytical tables.
 */
const analyticsQueue = new Queue('taleshelf-analytics', { connection });
const analytics = new Worker(
  'taleshelf-analytics',
  async () => {
    const result = await refreshAnalytics(db);
    log.info(result, 'Taleshelf site-stats and user rankings refreshed');
  },
  { connection, concurrency: 1 },
);
analytics.on('failed', (job, error) =>
  log.error({ jobId: job?.id, errorType: error.name }, 'Analytics job failed'),
);
await analyticsQueue.upsertJobScheduler(
  'nightly-analytics',
  { pattern: ANALYTICS_CRON },
  {
    name: 'refresh',
    data: {},
    opts: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 5000 },
      removeOnComplete: 20,
      removeOnFail: 50,
    },
  },
);
await analyticsQueue.add('startup', {}, { removeOnComplete: true, removeOnFail: 20 });

/**
 * Watch calendar: tracked series (every 6 h, plus single series requested by the API), season
 * charts and movie releases (daily, at start when empty) and availability snapshots (every
 * 10 min). Concurrency 1 per queue; all TMDB calls share the provider's rate gate.
 */
const calendarQueue = new Queue(CALENDAR_QUEUE, { connection });
const calendarContext = {
  db,
  provider,
  log,
  language: env.TMDB_LANGUAGE,
  region: env.TMDB_REGION,
  tvmaze: env.TVMAZE_ENABLED,
};
/** "Season complete" notices for people waiting on a series (SECURITY DEFINER, worker-only). */
async function seasonNotices() {
  const rows = await db.$queryRaw<{ created: number }[]>`
    SELECT taleshelf_season_notices() AS "created"`;
  return rows[0]?.created ?? 0;
}
/**
 * Bundled daily episode reminders at each person's chosen hour (SECURITY DEFINER, opt-in). The
 * function stores the in-app notices itself and returns the e-mails to send; the series titles
 * are looked up in the recipient's language.
 */
const mailQueue = transport
  ? new Queue<MailJob>('notification-mail', { connection: healthConnection })
  : null;
const supportReplyCopy = {
  de: ['Neue Antwort im Taleshelf-Support', 'Im Support gibt es eine neue Antwort.'],
  en: ['New reply from Taleshelf Support', 'A new reply is available in Taleshelf Support.'],
  fr: ['Nouvelle réponse de l’assistance Taleshelf', 'Une nouvelle réponse est disponible.'],
  es: ['Nueva respuesta del soporte de Taleshelf', 'Hay una nueva respuesta en el soporte.'],
  it: ['Nuova risposta dall’assistenza Taleshelf', 'È disponibile una nuova risposta.'],
} as const;
async function queueSupportReplies() {
  if (!mailQueue) return;
  const replies = await db.$queryRaw<
    { id: string; ticketId: string; recipientId: string; email: string; locale: string }[]
  >`SELECT * FROM taleshelf_due_support_reply_mail()`;
  const url = new URL('/support/tickets', env.APP_ORIGIN).href;
  for (const reply of replies) {
    const [subject, message] = supportReplyCopy[isLocale(reply.locale) ? reply.locale : 'de'];
    await mailQueue.add(
      'SUPPORT_REPLY',
      {
        recipientId: reply.recipientId,
        supportTicketId: reply.ticketId,
        to: reply.email,
        subject,
        text: message + '\n\n' + url,
        html: '<p>' + message + '</p><p><a href="' + url + '">Taleshelf Support</a></p>',
      },
      {
        jobId: 'support-reply-' + reply.id,
        attempts: 3,
        backoff: { type: 'exponential', delay: 30000 },
        removeOnComplete: { age: MAIL_RETENTION_SECONDS, count: 1000 },
        removeOnFail: mailRetention,
      },
    );
    await db.$executeRaw`SELECT taleshelf_ack_support_reply_mail(${reply.id}::uuid)`;
  }
}
let replyDelivery: Promise<void> | undefined;
const replyTimer = setInterval(() => {
  replyDelivery ??= queueSupportReplies()
    .catch(() => log.warn('Support reply mail outbox unavailable'))
    .finally(() => {
      replyDelivery = undefined;
    });
}, 60_000);
replyTimer.unref();
/** BullMQ auto-removal is lazy; periodically enforce retention even on a quiet queue. */
async function pruneMail() {
  if (!mailQueue) return;
  for (const state of [
    'failed',
    'completed',
    'wait',
    'delayed',
    'paused',
    'prioritized',
  ] as const) {
    for (let batch = 0; batch < 10; batch++) {
      const removed = await mailQueue.clean(MAIL_RETENTION_SECONDS * 1000, 1000, state);
      if (removed.length < 1000) break;
    }
  }
}
let pruning = false;
async function mailMaintenance() {
  if (pruning) return;
  pruning = true;
  try {
    await pruneMail();
  } catch {
    log.warn('Mail retention cleanup unavailable');
  } finally {
    pruning = false;
  }
}
await mailMaintenance();
const mailMaintenanceTimer = setInterval(() => void mailMaintenance(), 15 * 60_000);
mailMaintenanceTimer.unref();
async function pruneSupport() {
  const removed = { tickets: 0, notes: 0, audit: 0 };
  for (let batch = 0; batch < 8; batch++) {
    const [result] = await db.$queryRaw<(typeof removed)[]>`
      SELECT * FROM taleshelf_prune_support()`;
    if (!result) throw new Error('Support retention returned no result');
    removed.tickets += result.tickets;
    removed.notes += result.notes;
    removed.audit += result.audit;
    if (Math.max(result.tickets, result.notes, result.audit) < 250) break;
  }
  if (removed.tickets + removed.notes + removed.audit > 0)
    log.info(removed, 'Support retention completed');
  // Guests of watch circle links that ended over 30 days ago go with their votes.
  const [guests] = await db.$queryRaw<{ count: number }[]>`
    SELECT taleshelf_prune_circle_guests() AS count`;
  if (guests?.count) log.info({ guests: guests.count }, 'Circle link guests removed');
}
let supportMaintenance: Promise<void> | undefined;
function runSupportMaintenance() {
  supportMaintenance ??= pruneSupport()
    .catch(() => log.warn('Support retention cleanup unavailable'))
    .finally(() => {
      supportMaintenance = undefined;
    });
}
runSupportMaintenance();
const supportMaintenanceTimer = setInterval(runSupportMaintenance, 60 * 60_000);
supportMaintenanceTimer.unref();
/** Caught-up running series that got a new episode go back to "watching" (hourly, cheap). */
async function reopenCaughtUpSeries() {
  try {
    const [row] = await db.$queryRaw<{ count: number }[]>`
      SELECT taleshelf_reopen_caught_up_series() AS count`;
    if (row?.count) log.info({ series: row.count }, 'Reopened caught-up series with new episodes');
  } catch {
    log.warn('Reopening caught-up series unavailable');
  }
}
void reopenCaughtUpSeries();
const reopenTimer = setInterval(() => void reopenCaughtUpSeries(), 60 * 60_000);
reopenTimer.unref();
async function dailyDigests() {
  const rows = await db.$queryRaw<
    { email: string; locale: string; episodes: number; series: number; mediaIds: string[] }[]
  >`SELECT * FROM taleshelf_daily_digests()`;
  if (!mailQueue) return { mails: 0 };
  for (const row of rows) {
    const [recipient] = await db.$queryRaw<{ id: string | null }[]>`
      SELECT taleshelf_mail_recipient(${row.email}, 'DAILY_EPISODES') AS id`;
    if (!recipient?.id) continue;
    const locale = isLocale(row.locale) ? row.locale : 'de';
    const ids = [...new Set(row.mediaIds ?? [])];
    const media = await db.media.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        title: true,
        translations: { where: { language: tmdbLanguages[locale] }, select: { title: true } },
      },
    });
    const names = new Map(
      media.map((item) => [item.id, item.translations[0]?.title || item.title]),
    );
    const mail = renderDigestMail({
      to: row.email,
      locale,
      episodes: row.episodes,
      series: row.series,
      titles: ids.flatMap((id) => names.get(id) ?? []),
      origin: env.APP_ORIGIN,
    });
    await mailQueue.add(
      'DAILY_EPISODES',
      { ...mail, recipientId: recipient.id },
      {
        attempts: 3,
        backoff: { type: 'exponential', delay: 30000 },
        removeOnComplete: true,
        removeOnFail: mailRetention,
      },
    );
  }
  return { mails: rows.length };
}
/** "Starts in about an hour" notices for watch nights (SECURITY DEFINER, worker-only). */
async function partyReminders() {
  const rows = await db.$queryRaw<{ created: number }[]>`
    SELECT taleshelf_party_reminders() AS "created"`;
  // Link guests' addresses only serve the one night.
  await db.$queryRaw`SELECT taleshelf_party_guest_mail_cleanup()`;
  return rows[0]?.created ?? 0;
}
async function streamingNotices() {
  const rows = await db.$queryRaw<{ created: number }[]>`
    SELECT taleshelf_streaming_notices(${env.TMDB_REGION}) AS "created"`;
  return rows[0]?.created ?? 0;
}
async function calendarJob(job: Job) {
  if (!env.TMDB_ACCESS_TOKEN) return;
  const today = new Date().toISOString().slice(0, 10);
  const result =
    job.name === 'shows'
      ? await refreshTrackedShows(
          calendarContext,
          Array.isArray(job.data?.mediaIds)
            ? (job.data.mediaIds as string[]).slice(0, 50)
            : undefined,
        )
      : job.name === 'movies'
        ? await refreshTrackedMovies(
            calendarContext,
            Array.isArray(job.data?.mediaIds)
              ? (job.data.mediaIds as string[]).slice(0, 50)
              : undefined,
          )
        : job.name === 'season'
          ? await refreshSeasonCharts(
              calendarContext,
              [-1, 0, 1].map((delta) => shiftSeason(seasonKeyFor(today), delta)),
            )
          : job.name === 'releases'
            ? await refreshReleases(calendarContext)
            : job.name === 'availability'
              ? {
                  ...(await backfillAvailability(calendarContext)),
                  // Snapshot changes from API and worker are queued by a DB trigger; turn them
                  // into "now in your subscription" notices (SECURITY DEFINER, worker-only).
                  notices: await streamingNotices(),
                  seasons: await seasonNotices(),
                  digests: await dailyDigests(),
                  parties: await partyReminders(),
                }
              : null;
  log.info({ job: job.name, result }, 'Calendar job completed');
}
const calendar = new Worker(CALENDAR_QUEUE, calendarJob, { connection, concurrency: 1 });
/**
 * Single titles the API asks for run beside the scheduled jobs, so a new series gets its dates
 * in seconds instead of waiting for a long run. TMDB calls still share the provider's rate gate.
 */
const calendarRequests = new Worker(CALENDAR_REQUEST_QUEUE, calendarJob, {
  connection,
  concurrency: 1,
});
for (const consumer of [calendar, calendarRequests])
  consumer.on('failed', (job, error) =>
    log.error({ jobId: job?.id, type: job?.name, errorType: error.name }, 'Calendar job failed'),
  );
const calendarOpts = {
  attempts: 2,
  backoff: { type: 'exponential' as const, delay: 30000 },
  removeOnComplete: 20,
  removeOnFail: 50,
};
for (const [id, name, every] of [
  ['calendar-shows', 'shows', 6 * 3600000],
  ['calendar-movies', 'movies', 12 * 3600000],
  // v2: premieres are fetched separately; a new id runs the improved chart right away.
  ['calendar-season-v2', 'season', 24 * 3600000],
  ['calendar-releases', 'releases', 24 * 3600000],
  ['calendar-availability', 'availability', 10 * 60000],
] as const)
  await calendarQueue.upsertJobScheduler(id, { every }, { name, data: {}, opts: calendarOpts });
// New schedulers run once right away, so empty tables fill directly after the first deploy.
await calendarQueue.removeJobScheduler('calendar-season');
const heartbeatPath = '/tmp/taleshelf-worker-heartbeat';
function reportQueueErrors(
  emitter: { on(event: 'error', listener: (error: Error) => void): unknown } | null,
) {
  emitter?.on('error', () => log.warn('Background queue unavailable'));
}
for (const emitter of [
  queue,
  popularity,
  popularityQueue,
  analytics,
  analyticsQueue,
  calendar,
  calendarRequests,
  calendarQueue,
  mailQueue,
])
  reportQueueErrors(emitter);
let checking = false;
async function heartbeat() {
  if (checking) return;
  checking = true;
  try {
    await Promise.all([checkRedisWritable(healthConnection), db.$queryRaw`SELECT 1`]);
    if (
      ![
        worker,
        popularity,
        analytics,
        calendar,
        calendarRequests,
        ...(mailer ? [mailer] : []),
      ].every((consumer) => consumer.isRunning() && !consumer.isPaused()) ||
      !transfers.healthy()
    )
      throw new Error('A queue consumer is not running');
    await writeFile(heartbeatPath, String(Date.now()));
  } catch {
    log.warn('Worker dependency health check failed');
  } finally {
    checking = false;
  }
}
await heartbeat();
const timer = setInterval(() => {
  void heartbeat();
}, 15000);
log.info('Taleshelf worker ready');
async function shutdown() {
  clearInterval(timer);
  clearInterval(mailMaintenanceTimer);
  clearInterval(supportMaintenanceTimer);
  clearInterval(reopenTimer);
  clearInterval(replyTimer);
  await replyDelivery;
  await supportMaintenance;
  await transfers.close();
  await worker.close();
  await mailer?.close();
  await popularity.close();
  await popularityQueue.close();
  await analytics.close();
  await analyticsQueue.close();
  await calendar.close();
  await calendarRequests.close();
  await calendarQueue.close();
  await mailQueue?.close();
  transport?.close();
  await queue.close();
  await connection.quit();
  await healthConnection.quit();
  await db.$disconnect();
  await unlink(heartbeatPath).catch(() => {});
}
process.once('SIGTERM', () => {
  void shutdown();
});
process.once('SIGINT', () => {
  void shutdown();
});
