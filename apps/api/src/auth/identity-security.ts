import {
  loginProviders,
  type AccountSecurity,
  type LoginProvider,
  type SecurityAction,
  type SecurityCredential,
} from '@taleshelf/contracts';

/** Keycloak application-initiated action (`kc_action`) behind each self-service step. */
const KEYCLOAK_ACTIONS: Record<Exclude<SecurityAction, 'remove' | 'link'>, string> = {
  password: 'UPDATE_PASSWORD',
  email: 'UPDATE_EMAIL',
  totp: 'CONFIGURE_TOTP',
  passkey: 'webauthn-register-passwordless',
  'security-key': 'webauthn-register',
  'recovery-codes': 'CONFIGURE_RECOVERY_AUTHN_CODES',
};
const CREDENTIAL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isCredentialId = (value: unknown): value is string =>
  typeof value === 'string' && CREDENTIAL_ID.test(value);
export const isLoginProvider = (value: unknown): value is LoginProvider =>
  typeof value === 'string' && loginProviders.includes(value as LoginProvider);

/**
 * The `kc_action` value for a step, or null for unknown input. Removing asks Keycloak to delete
 * one of the person's own credentials; Keycloak confirms it and only accepts their own ids.
 */
export function keycloakAction(action: string, credential?: unknown): string | null {
  if (action === 'remove')
    return isCredentialId(credential) ? 'delete_credential:' + credential : null;
  if (action === 'link') return isLoginProvider(credential) ? 'idp_link:' + credential : null;
  return Object.hasOwn(KEYCLOAK_ACTIONS, action)
    ? KEYCLOAK_ACTIONS[action as keyof typeof KEYCLOAK_ACTIONS]
    : null;
}

type KeycloakCredential = {
  id?: unknown;
  userLabel?: unknown;
  createdDate?: unknown;
  credentialData?: unknown;
};
type KeycloakCredentialType = {
  type?: unknown;
  userCredentialMetadatas?: { credential?: KeycloakCredential }[];
};
type KeycloakAccount = { email?: unknown; emailVerified?: unknown };

function credential(raw: KeycloakCredential | undefined): SecurityCredential | null {
  if (!raw || typeof raw.id !== 'string') return null;
  return {
    id: raw.id,
    label: typeof raw.userLabel === 'string' && raw.userLabel.trim() ? raw.userLabel.trim() : null,
    createdAt:
      typeof raw.createdDate === 'number' && Number.isFinite(raw.createdDate)
        ? new Date(raw.createdDate).toISOString()
        : null,
  };
}
/** Counts only: recovery-code credential data also names the hash algorithm, which stays here. */
function codeCounts(raw: KeycloakCredential | undefined) {
  try {
    const data = JSON.parse(String(raw?.credentialData ?? '{}')) as Record<string, unknown>;
    const count = (value: unknown) =>
      typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
    return { remaining: count(data.remainingCodes), total: count(data.totalCodes) };
  } catch {
    return { remaining: null, total: null };
  }
}

/** Maps Keycloak's account API (`/account` and `/account/credentials`) to the app contract. */
export function accountSecurity(
  account: KeycloakAccount,
  types: unknown,
  linkedAccounts: unknown = [],
  availableAccounts: unknown = [],
): AccountSecurity {
  const list = Array.isArray(types) ? (types as KeycloakCredentialType[]) : [];
  const byType = (type: string) => list.find((item) => item.type === type);
  const stored = (type: string) =>
    (byType(type)?.userCredentialMetadatas ?? [])
      .map((meta) => credential(meta.credential))
      .filter((item): item is SecurityCredential => !!item);
  const password = stored('password')[0];
  const recoveryRaw = byType('recovery-authn-codes')?.userCredentialMetadatas?.[0]?.credential;
  const recovery = credential(recoveryRaw);
  const totp = stored('otp');
  const securityKeys = stored('webauthn');
  const providerRows = (value: unknown) =>
    Array.isArray(value)
      ? (
          value as { providerAlias?: unknown; linkedUsername?: unknown; connected?: unknown }[]
        ).filter((row) => row && isLoginProvider(row.providerAlias))
      : [];
  const linked = providerRows(linkedAccounts).filter((row) => row.connected === true);
  const available = providerRows(availableAccounts).filter((row) => row.connected === false);
  // Keycloak's account API protects the final federation link. It accepts a password or another
  // federated identity as a fallback (even when passwordless WebAuthn is configured).
  const canUnlink = !!password || linked.length > 1;
  return {
    email: typeof account.email === 'string' ? account.email : null,
    emailVerified: account.emailVerified === true,
    password: password ? { createdAt: password.createdAt } : null,
    totp,
    passkeys: stored('webauthn-passwordless'),
    loginProviders: loginProviders.map((provider) => {
      const connection = linked.find((row) => row.providerAlias === provider);
      return {
        provider,
        available: !!connection || available.some((row) => row.providerAlias === provider),
        connected: !!connection,
        username: typeof connection?.linkedUsername === 'string' ? connection.linkedUsername : null,
        removable: !!connection && canUnlink,
      };
    }),
    securityKeys,
    recoveryCodes: recovery ? { ...recovery, ...codeCounts(recoveryRaw) } : null,
    available: {
      totp: !!byType('otp'),
      passkeys: !!byType('webauthn-passwordless'),
      securityKeys: !!byType('webauthn'),
      recoveryCodes: !!byType('recovery-authn-codes'),
    },
    twoFactor: totp.length > 0 || securityKeys.length > 0,
  };
}

/** Result of an action as Keycloak reports it on the callback (`kc_action_status`). */
export function actionResult(status: unknown, error: unknown) {
  if (status === 'success') return 'success' as const;
  if (status === 'cancelled') return 'cancelled' as const;
  // Leaving the login page without completing it comes back as an OAuth error.
  return error === 'access_denied' ? ('cancelled' as const) : ('error' as const);
}
