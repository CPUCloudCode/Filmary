import { z } from 'zod';

/** One signed-in device; no IP address or raw user agent is kept. */
export interface AccountSession {
  /** Opaque id for ending this session. */
  id: string;
  /** Coarse label such as "Firefox · Windows"; empty when unknown. */
  device: string;
  createdAt: string | null;
  lastActiveAt: string | null;
  /** Signed in with "Remember me". */
  persistent: boolean;
  /** The session of this request. */
  current: boolean;
}

/** Account deletion is confirmed by typing the own handle. */
export const accountDeletionInput = z
  .object({ confirm: z.string().trim().min(1).max(40) })
  .strict();

export interface AccountDeletionResult {
  /** Next step: Keycloak's own confirmation for deleting the sign-in identity. */
  next: string;
}

/**
 * Sign-in security, managed in the app but carried out by the identity provider: each change runs
 * as one of Keycloak's own application-initiated actions in the Taleshelf login theme.
 */
export const securityActions = [
  'password',
  'email',
  'totp',
  'passkey',
  'security-key',
  'recovery-codes',
  'remove',
  'link',
] as const;
export type SecurityAction = (typeof securityActions)[number];
export type SecurityResult = 'success' | 'cancelled' | 'error';

export const loginProviders = ['google', 'hardcover', 'trakt'] as const;
export type LoginProvider = (typeof loginProviders)[number];

export interface LoginProviderStatus {
  provider: LoginProvider;
  available: boolean;
  connected: boolean;
  username: string | null;
  removable: boolean;
}

/** One stored sign-in method; never contains secrets or hash parameters. */
export interface SecurityCredential {
  id: string;
  /** Name given at setup, e.g. the device of a passkey; null when Keycloak has none. */
  label: string | null;
  createdAt: string | null;
}

export interface AccountSecurity {
  email: string | null;
  emailVerified: boolean;
  /** Null for accounts without a password (e.g. only social sign-in). */
  password: { createdAt: string | null } | null;
  totp: SecurityCredential[];
  passkeys: SecurityCredential[];
  /** Enabled identity providers and their links to this Keycloak account. */
  loginProviders: LoginProviderStatus[];
  securityKeys: SecurityCredential[];
  recoveryCodes: (SecurityCredential & { remaining: number | null; total: number | null }) | null;
  /** Methods the identity provider currently offers. */
  available: { totp: boolean; passkeys: boolean; securityKeys: boolean; recoveryCodes: boolean };
  /** At least one second factor (authenticator app or security key) is set up. */
  twoFactor: boolean;
}

/** New name for a passkey, security key or authenticator app (Keycloak's user label). */
export const securityLabelInput = z
  .object({
    label: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .refine((value) => ![...value].some((char) => char < ' ' || char === '\u007f')),
  })
  .strict();
