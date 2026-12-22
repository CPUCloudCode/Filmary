import { z } from 'zod';
export { checkRedisWritable, MAIL_RETENTION_SECONDS, mailRetention } from './health.js';
export const SUPPORT_REDIS_PREFIX = 'taleshelf-support:';

const secret = z.string().min(32);
/** Optional public profile link: empty means not shown, otherwise an HTTPS address. */
const socialUrl = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.url({ protocol: /^https$/ }).optional(),
);
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  APP_ORIGIN: z.url().default('http://localhost:4180'),
  SUPPORT_ORIGIN: z.url().default('http://localhost:4185'),
  AUTH_COOKIE_NAMESPACE: z.enum(['web', 'support']).default('web'),
  DATABASE_URL: z.string().startsWith('postgresql://'),
  REDIS_URL: z.url(),
  CACHE_REDIS_URL: z.url().optional(),
  OIDC_ISSUER: z.url(),
  OIDC_INTERNAL_ORIGIN: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.url().optional(),
  ),
  OIDC_CLIENT_ID: z.string().min(1).default('taleshelf-web'),
  OIDC_CLIENT_SECRET: secret,
  SESSION_ENCRYPTION_KEY: z.string().regex(/^[a-f0-9]{64}$/i),
  STAFF_STEP_UP_ACR: z.string().trim().max(80).default(''),
  TMDB_ACCESS_TOKEN: z.string().default(''),
  OPEN_LIBRARY_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  OPEN_LIBRARY_CONTACT: z.union([z.literal(''), z.email()]).default(''),
  /** German National Library SRU (free, no key, CC0 metadata) for book lookups. */
  DNB_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  /** Optional book sources; an empty value switches the source off (shown openly in the app). */
  GOOGLE_BOOKS_API_KEY: z.string().trim().max(200).default(''),
  HARDCOVER_API_TOKEN: z.string().trim().max(4000).default(''),
  NYT_BOOKS_API_KEY: z.string().trim().max(200).default(''),
  /**
   * Hardcover account connection (OAuth, confidential "Web app (server-side)" client). Empty
   * values switch the connection off. The redirect URI defaults to
   * APP_ORIGIN + /api/books/hardcover/callback and must be registered at Hardcover exactly.
   */
  HARDCOVER_OAUTH_CLIENT_ID: z.string().trim().max(200).default(''),
  HARDCOVER_OAUTH_CLIENT_SECRET: z.string().trim().max(500).default(''),
  HARDCOVER_OAUTH_REDIRECT_URI: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.url().optional(),
  ),
  /**
   * Trakt account connection (OAuth app at trakt.tv/oauth/applications). Empty values switch it
   * off. The redirect URI defaults to APP_ORIGIN + /api/me/trakt/callback.
   */
  TRAKT_CLIENT_ID: z.string().trim().max(200).default(''),
  TRAKT_CLIENT_SECRET: z.string().trim().max(500).default(''),
  // The Keycloak broker uses its own OAuth registration and private adapter.
  TRAKT_LOGIN_CLIENT_ID: z.string().trim().max(200).default(''),
  TRAKT_LOGIN_CLIENT_SECRET: z.string().trim().max(500).default(''),
  TRAKT_REDIRECT_URI: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.url().optional(),
  ),
  TMDB_LANGUAGE: z
    .string()
    .regex(/^[a-z]{2}-[A-Z]{2}$/)
    .default('de-DE'),
  TMDB_REGION: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .default('DE'),
  /**
   * Server-wide TMDB budget shared by API and worker. TMDB documents its upper limit as "somewhere
   * in the 40 requests per second range"; the defaults stay just below it.
   */
  TMDB_REQUESTS_PER_SECOND: z.coerce.number().int().min(1).max(40).default(35),
  TMDB_MAX_CONCURRENT: z.coerce.number().int().min(1).max(40).default(20),
  /** Outgoing mail for notification e-mails; an empty host switches the e-mail channel off. */
  SMTP_HOST: z.string().trim().default(''),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_TLS: z.enum(['none', 'starttls', 'ssl']).default('starttls'),
  SMTP_USER: z.string().default(''),
  SMTP_PASSWORD: z.string().default(''),
  SMTP_FROM: z.string().trim().default('Taleshelf <hello@taleshelf.local>'),
  /** Where replies to automatic mails go (e.g. the support inbox); empty = no Reply-To. */
  SMTP_REPLY_TO: z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() : value),
    z.union([z.literal(''), z.email()]).default(''),
  ),
  /**
   * Optional second source for exact episode air times (TVmaze, no key, CC BY-SA). Only show
   * ids are sent, never personal data. "false" keeps the calendar on TMDB dates only.
   */
  TVMAZE_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  /**
   * Operator details for the privacy policy (controller under GDPR). Empty values are shown
   * openly as missing. Address lines are separated by "|".
   */
  LEGAL_NAME: z.string().trim().max(200).default(''),
  /**
   * Launch phase for new accounts. BETA_GATE mirrors the gateway's password gate: while it is
   * on, new accounts join as alpha testers. With the gate off, OPEN_BETA marks beta testers.
   */
  BETA_GATE: z.enum(['on', 'off']).default('off'),
  /** Shared password of the gate as `scrypt.<salt>.<key>` (scripts/beta-password.mjs). */
  BETA_PASSWORD_HASH: z.string().trim().default(''),
  OPEN_BETA: z.enum(['on', 'off']).default('off'),
  /**
   * The year in review only opens in December (account time zone). "true" keeps it open all
   * year; meant for the browser tests, never for production.
   */
  YEAR_REVIEW_ALWAYS_OPEN: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  /**
   * Native apps (docs/APPS.md). Download page and desktop updater read the published GitHub releases
   * (`v<version>`, `apps-v<version>`) of this repository; an empty value hides direct downloads. Store
   * listings appear only once their URL is set.
   */
  APP_RELEASES_REPO: z
    .string()
    .trim()
    .regex(/^$|^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/)
    .default('CPUCloudCode/Taleshelf'),
  APP_STORE_URL: z.preprocess((value) => (value === '' ? undefined : value), z.url().optional()),
  PLAY_STORE_URL: z.preprocess((value) => (value === '' ? undefined : value), z.url().optional()),
  MS_STORE_URL: z.preprocess((value) => (value === '' ? undefined : value), z.url().optional()),
  FLATHUB_URL: z.preprocess((value) => (value === '' ? undefined : value), z.url().optional()),
  /** Public profiles shown as icons in the footer; empty values hide the network. */
  SOCIAL_DISCORD_URL: socialUrl,
  SOCIAL_GITHUB_URL: socialUrl,
  SOCIAL_REDDIT_URL: socialUrl,
  SOCIAL_BLUESKY_URL: socialUrl,
  SOCIAL_MASTODON_URL: socialUrl,
  SOCIAL_INSTAGRAM_URL: socialUrl,
  SOCIAL_YOUTUBE_URL: socialUrl,
  /** Older desktop shells are asked to update (bridge contract changes); empty = no minimum. */
  APP_MIN_SHELL_VERSION: z
    .string()
    .trim()
    .regex(/^$|^\d+\.\d+\.\d+$/)
    .default(''),
  LEGAL_ADDRESS: z.string().trim().max(500).default(''),
  LEGAL_EMAIL: z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() : value),
    z.union([z.literal(''), z.email()]).default(''),
  ),
});
export type Environment = z.infer<typeof schema>;
/** No `$` inside, so the hash needs no quoting in .env files. */
export const alphaHashPattern = /^scrypt\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/;
export function parseEnvironment(input: Record<string, unknown>): Environment {
  const config = schema.parse(input);
  if (config.AUTH_COOKIE_NAMESPACE === 'web') checkMail(config);
  const origin = new URL(config.APP_ORIGIN);
  if (origin.origin !== config.APP_ORIGIN)
    throw new Error('APP_ORIGIN must be an origin without path');
  if (new URL(config.SUPPORT_ORIGIN).origin !== config.SUPPORT_ORIGIN)
    throw new Error('SUPPORT_ORIGIN must be an origin without path');
  if (config.NODE_ENV === 'production') {
    for (const value of [config.APP_ORIGIN, config.SUPPORT_ORIGIN, config.OIDC_ISSUER]) {
      if (!value.startsWith('https://')) throw new Error('Public production URLs require HTTPS');
    }
    if (!config.LEGAL_NAME || !config.LEGAL_ADDRESS || !config.LEGAL_EMAIL)
      throw new Error('Production requires LEGAL_NAME, LEGAL_ADDRESS and LEGAL_EMAIL');
    const core = new URL(config.REDIS_URL);
    if (config.AUTH_COOKIE_NAMESPACE === 'support') {
      if (core.username !== 'support' || config.CACHE_REDIS_URL)
        throw new Error('Production support requires the restricted support Redis user');
      if (!config.STAFF_STEP_UP_ACR || ['0', '1'].includes(config.STAFF_STEP_UP_ACR))
        throw new Error('Production support requires an MFA authentication level');
      return config;
    }
    if (config.BETA_GATE === 'on' && !alphaHashPattern.test(config.BETA_PASSWORD_HASH))
      throw new Error('BETA_GATE=on requires BETA_PASSWORD_HASH (scripts/beta-password.mjs)');
    if (!config.TMDB_ACCESS_TOKEN) throw new Error('Production requires TMDB_ACCESS_TOKEN');
    if (!config.CACHE_REDIS_URL) throw new Error('Production requires a separate CACHE_REDIS_URL');
    const cache = new URL(config.CACHE_REDIS_URL);
    if (core.host === cache.host)
      throw new Error('Production cache and durable Redis must use separate instances');
  }
  return config;
}
function checkMail(config: {
  NODE_ENV: string;
  SMTP_HOST: string;
  SMTP_TLS: string;
  SMTP_FROM: string;
}) {
  if (config.NODE_ENV !== 'production') return;
  if (!config.SMTP_HOST || config.SMTP_HOST === 'mailpit' || config.SMTP_TLS === 'none')
    throw new Error('Production mail requires an SMTP relay with STARTTLS or SSL');
  const domain = /@([^>\s@]+)/.exec(config.SMTP_FROM)?.[1] ?? '';
  if (!config.SMTP_FROM || !domain || /(?:\.local|\.test|example\.(?:com|org|net))\b/i.test(domain))
    throw new Error('Production mail requires an explicit real sender address');
}

const workerSchema = schema.pick({
  NODE_ENV: true,
  APP_ORIGIN: true,
  DATABASE_URL: true,
  REDIS_URL: true,
  TMDB_ACCESS_TOKEN: true,
  TMDB_LANGUAGE: true,
  TMDB_REGION: true,
  TMDB_REQUESTS_PER_SECOND: true,
  TMDB_MAX_CONCURRENT: true,
  SMTP_HOST: true,
  SMTP_PORT: true,
  SMTP_TLS: true,
  SMTP_USER: true,
  SMTP_PASSWORD: true,
  SMTP_FROM: true,
  SMTP_REPLY_TO: true,
  TVMAZE_ENABLED: true,
});
export function parseWorkerEnvironment(input: Record<string, unknown>) {
  const config = workerSchema.parse(input);
  checkMail(config);
  if (config.NODE_ENV === 'production') {
    if (!config.APP_ORIGIN.startsWith('https://'))
      throw new Error('Production origin requires HTTPS');
    if (!config.SMTP_USER || !config.SMTP_PASSWORD)
      throw new Error('Production mail requires SMTP credentials');
  }
  return config;
}
