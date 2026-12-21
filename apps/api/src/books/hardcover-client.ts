import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { BOOK_USER_AGENT } from '@taleshelf/metadata';

/** Endpoints from https://api.hardcover.app/.well-known/oauth-authorization-server */
export const HARDCOVER_OAUTH = {
  issuer: 'https://api.hardcover.app',
  authorize: 'https://hardcover.app/oauth2/authorize',
  token: 'https://api.hardcover.app/oauth2/token',
  revoke: 'https://api.hardcover.app/oauth2/revoke',
  graphql: 'https://api.hardcover.app/v1/graphql',
};
/**
 * Everything the connection may use. The app registration at Hardcover is the ceiling; the
 * person sees this list on Hardcover's consent screen. Settings decide what is actually synced.
 */
export const HARDCOVER_SCOPES = [
  'read:me:content',
  'read:me:roles',
  'read:library',
  'read:catalog:data',
  'write:library',
  'write:reviews',
  'read:lists',
  'write:lists',
  'read:goals',
  'write:goals',
  'read:social',
  'write:social',
  'offline_access',
];
export const pkce = () => {
  const verifier = randomBytes(32).toString('base64url');
  return {
    verifier,
    challenge: createHash('sha256').update(verifier).digest('base64url'),
    state: randomBytes(24).toString('base64url'),
  };
};
const tokenResponse = z.object({
  access_token: z.string().min(10),
  refresh_token: z.string().min(10).optional(),
  expires_in: z.number().positive().optional(),
  scope: z.string().optional(),
});
export type HardcoverTokens = {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date;
  scopes: string[];
};
export class HardcoverAuthError extends Error {}
/** Token endpoint calls authenticate the confidential client with HTTP Basic auth. */
export async function hardcoverToken(
  client: { id: string; secret: string },
  body: Record<string, string>,
): Promise<HardcoverTokens> {
  const response = await fetch(HARDCOVER_OAUTH.token, {
    method: 'POST',
    headers: {
      Authorization:
        'Basic ' +
        Buffer.from(
          encodeURIComponent(client.id) + ':' + encodeURIComponent(client.secret),
        ).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      'User-Agent': BOOK_USER_AGENT,
    },
    body: new URLSearchParams(body),
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  const raw = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok)
    throw new HardcoverAuthError(String(raw.error_description ?? raw.error ?? response.status));
  const data = tokenResponse.parse(raw);
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    expiresAt: new Date(Date.now() + (data.expires_in ?? 3600) * 1000),
    scopes: (data.scope ?? '').split(/\s+/).filter(Boolean),
  };
}
export async function hardcoverRevoke(client: { id: string; secret: string }, token: string) {
  await fetch(HARDCOVER_OAUTH.revoke, {
    method: 'POST',
    headers: {
      Authorization:
        'Basic ' +
        Buffer.from(
          encodeURIComponent(client.id) + ':' + encodeURIComponent(client.secret),
        ).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': BOOK_USER_AGENT,
    },
    body: new URLSearchParams({ token, token_type_hint: 'refresh_token' }),
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  }).catch(() => undefined);
}
export class HardcoverRateLimit extends Error {}
/**
 * GraphQL with a person's own token. Calls are spaced (Hardcover: 60/minute per token) and each
 * request carries one top-level field, so burst limits are never hit.
 */
export class HardcoverUserClient {
  private last = 0;
  calls = 0;
  constructor(
    private readonly token: () => Promise<string>,
    private readonly interval = 1100,
    readonly budget = 400,
    readonly assertActive: () => Promise<void> = async () => {},
  ) {}
  async query<T>(
    query: string,
    variables: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T>;
  async query<T>(
    query: string,
    variables: Record<string, unknown>,
    schema: z.ZodType<T>,
    permitted: () => Promise<boolean>,
  ): Promise<T | null>;
  async query<T>(
    query: string,
    variables: Record<string, unknown>,
    schema: z.ZodType<T>,
    permitted?: () => Promise<boolean>,
  ): Promise<T | null> {
    if (this.calls >= this.budget) throw new HardcoverRateLimit('budget');
    const wait = this.last + this.interval - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    await this.assertActive();
    const token = await this.token();
    if (permitted && !(await permitted())) return null;
    this.last = Date.now();
    this.calls++;
    const response = await fetch(HARDCOVER_OAUTH.graphql, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': BOOK_USER_AGENT + ' account-sync',
      },
      body: JSON.stringify({ query, variables }),
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    });
    if (response.status === 429) throw new HardcoverRateLimit('429');
    if (response.status === 401) throw new HardcoverAuthError('unauthorized');
    const raw = (await response.json().catch(() => ({}))) as {
      data?: unknown;
      errors?: { message?: string }[];
      error?: string;
    };
    await this.assertActive();
    if (!response.ok || raw.errors || !raw.data)
      throw new Error(
        'HARDCOVER_' +
          response.status +
          ':' +
          (raw.errors?.[0]?.message ?? raw.error ?? 'no data').slice(0, 200),
      );
    return schema.parse(raw.data);
  }
}
