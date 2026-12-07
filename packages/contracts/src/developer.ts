import { z } from 'zod';

export const developerScopes = ['library:read', 'history:read'] as const;
export const developerScope = z.enum(developerScopes);
export type DeveloperScope = z.infer<typeof developerScope>;
export const developerEnvironment = z.enum(['DEV', 'PROD']);
export const developerClientType = z.enum(['PUBLIC', 'CONFIDENTIAL']);
export const developerTesterLimit = 10;
export const developerClientLimit = 12;
export const developerRedirectLimit = 5;

export type DeveloperRedirectProblem = 'format' | 'https' | 'reserved';
/** Explains why a callback URL is rejected, so forms can point at the line to fix. */
export function developerRedirectProblem(
  value: string,
  environment: 'DEV' | 'PROD',
): DeveloperRedirectProblem | null {
  if (validDeveloperRedirect(value, environment)) return null;
  if (!/^https?:\/\/[^/?#@\\\s]+/.test(value)) return 'format';
  try {
    const url = new URL(value);
    if (
      ['code', 'state', 'iss', 'error', 'error_description', 'error_uri'].some((key) =>
        url.searchParams.has(key),
      )
    )
      return 'reserved';
    return url.protocol === 'http:' ? 'https' : 'format';
  } catch {
    return 'format';
  }
}

export function validDeveloperRedirect(value: string, environment: 'DEV' | 'PROD') {
  // Keep the registered ASCII spelling for exact comparisons. The browser URL parser
  // must never interpret embedded whitespace, a backslash or userinfo as part of the authority.
  const authority = /^(https?):\/\/([^/?#]+)/.exec(value)?.[2];
  if (!authority || authority.includes('@') || /[^\x21-\x7e]|[\\#*]/.test(value)) return false;
  try {
    const url = new URL(value);
    if (
      ['code', 'state', 'iss', 'error', 'error_description', 'error_uri'].some((key) =>
        url.searchParams.has(key),
      )
    )
      return false;
    if (url.protocol === 'https:') return true;
    // Restrict HTTP to textual loopback hosts. Do not silently normalize alternate IP spellings.
    return (
      environment === 'DEV' && /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(authority)
    );
  } catch {
    return false;
  }
}

export const developerClientSettings = z.object({
  name: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .refine((value) => !/[\p{Cc}\p{Cf}]/u.test(value)),
  redirectUris: z
    .array(z.string().min(1).max(1000))
    .min(1)
    .max(5)
    .refine((values) => new Set(values).size === values.length),
  scopes: z
    .array(developerScope)
    .min(1)
    .max(developerScopes.length)
    .refine((values) => new Set(values).size === values.length),
});
export const developerClientInput = developerClientSettings
  .extend({
    environment: developerEnvironment,
    type: developerClientType,
  })
  .refine((value) =>
    value.redirectUris.every((uri) => validDeveloperRedirect(uri, value.environment)),
  );
export type DeveloperClientSettings = z.infer<typeof developerClientSettings>;
export type DeveloperClientInput = z.infer<typeof developerClientInput>;

export interface DeveloperTester {
  slot: number;
  username: string | null;
  inviteExpiresAt: string | null;
}
export interface DeveloperClientView extends DeveloperClientInput {
  id: string;
  createdAt: string;
  /** Members with an active grant, the owner included. */
  connections: number;
  testers: DeveloperTester[];
}
export interface DeveloperGrantView {
  clientId: string;
  name: string;
  owner: string;
  environment: DeveloperClientInput['environment'];
  scopes: DeveloperScope[];
  grantedAt: string;
  /** Last time the app received an access token for this account. */
  lastActiveAt: string | null;
  expiresAt: string;
}
export interface DeveloperConsent {
  name: string;
  owner: string;
  username: string;
  environment: DeveloperClientInput['environment'];
  redirectUri: string;
  scopes: DeveloperScope[];
}

/** Personal access tokens: the own data via the developer API, read-only and always expiring. */
export const developerTokenLimit = 10;
export const developerTokenPrefix = 'fpat_';
export const developerTokenLifetimes = [7, 30, 90, 365] as const;
export const developerTokenInput = z
  .object({
    name: developerClientSettings.shape.name,
    scopes: developerClientSettings.shape.scopes,
    days: z.literal(developerTokenLifetimes),
  })
  .strict();
export type DeveloperTokenInput = z.infer<typeof developerTokenInput>;
export interface DeveloperTokenView {
  id: string;
  name: string;
  scopes: DeveloperScope[];
  /** First characters after the prefix, to tell tokens apart. */
  hint: string;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
}
