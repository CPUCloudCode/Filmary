import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  accountSecurity,
  actionResult,
  isCredentialId,
  keycloakAction,
} from '../../apps/api/src/auth/identity-security.js';
import { securityLabelInput } from '../../packages/contracts/src/index.js';

const id = '3f0b6c1e-6f0c-4c39-9a51-2f8c0e8d1a77';

describe('security self-service actions', () => {
  it('maps each step to a Keycloak application-initiated action', () => {
    expect(keycloakAction('password')).toBe('UPDATE_PASSWORD');
    expect(keycloakAction('email')).toBe('UPDATE_EMAIL');
    expect(keycloakAction('totp')).toBe('CONFIGURE_TOTP');
    expect(keycloakAction('passkey')).toBe('webauthn-register-passwordless');
    expect(keycloakAction('security-key')).toBe('webauthn-register');
    expect(keycloakAction('recovery-codes')).toBe('CONFIGURE_RECOVERY_AUTHN_CODES');
    expect(keycloakAction('remove', id)).toBe('delete_credential:' + id);
    expect(keycloakAction('link', 'hardcover')).toBe('idp_link:hardcover');
  });
  it('refuses unknown steps and malformed credential ids', () => {
    expect(keycloakAction('delete_account')).toBeNull();
    expect(keycloakAction('toString')).toBeNull();
    expect(keycloakAction('remove')).toBeNull();
    expect(keycloakAction('remove', id + '&kc_action=delete_account')).toBeNull();
    expect(keycloakAction('remove', ['a'])).toBeNull();
    expect(keycloakAction('link', 'trakt&kc_action=delete_account')).toBeNull();
    expect(keycloakAction('link', ['google'])).toBeNull();
  });
  it('enables every action in fresh realms', () => {
    const realm = JSON.parse(readFileSync('apps/identity/realm.json', 'utf8')) as {
      requiredActions: { alias: string; enabled: boolean; defaultAction: boolean }[];
    };
    for (const action of [
      'UPDATE_PASSWORD',
      'UPDATE_EMAIL',
      'CONFIGURE_TOTP',
      'webauthn-register',
      'webauthn-register-passwordless',
      'CONFIGURE_RECOVERY_AUTHN_CODES',
      'delete_credential',
      'idp_link',
    ])
      expect(realm.requiredActions).toContainEqual(
        expect.objectContaining({ alias: action, enabled: true, defaultAction: false }),
      );
  });
  it('reads the result Keycloak reports on the callback', () => {
    expect(actionResult('success', undefined)).toBe('success');
    expect(actionResult('cancelled', undefined)).toBe('cancelled');
    expect(actionResult(undefined, 'access_denied')).toBe('cancelled');
    expect(actionResult('error', 'server_error')).toBe('error');
    expect(actionResult(undefined, undefined)).toBe('error');
  });
});

describe('account security overview', () => {
  const credentials = [
    {
      type: 'password',
      userCredentialMetadatas: [
        {
          credential: {
            id,
            type: 'password',
            createdDate: Date.UTC(2026, 11, 1),
            credentialData: '{"algorithm":"argon2"}',
          },
        },
      ],
    },
    {
      type: 'otp',
      userCredentialMetadatas: [{ credential: { id: 'otp-1', userLabel: ' Handy ' } }],
    },
    { type: 'webauthn', userCredentialMetadatas: [] },
    {
      type: 'webauthn-passwordless',
      userCredentialMetadatas: [{ credential: { id: 'pk-1', userLabel: 'MacBook' } }],
    },
    {
      type: 'recovery-authn-codes',
      userCredentialMetadatas: [
        {
          credential: {
            id: 'rc-1',
            credentialData:
              '{"hashIterations":1,"algorithm":"RS512","totalCodes":12,"remainingCodes":9}',
          },
        },
      ],
    },
  ];
  it('lists methods with labels and dates but no secrets', () => {
    const result = accountSecurity({ email: 'a@example.test', emailVerified: true }, credentials);
    expect(result).toMatchObject({
      email: 'a@example.test',
      emailVerified: true,
      password: { createdAt: '2026-12-01T00:00:00.000Z' },
      totp: [{ id: 'otp-1', label: 'Handy', createdAt: null }],
      passkeys: [{ id: 'pk-1', label: 'MacBook' }],
      securityKeys: [],
      recoveryCodes: { id: 'rc-1', remaining: 9, total: 12 },
      available: { totp: true, passkeys: true, securityKeys: true, recoveryCodes: true },
      twoFactor: true,
    });
    expect(JSON.stringify(result)).not.toMatch(/argon2|RS512|hashIterations/);
  });
  it('copes with accounts without password and with missing methods', () => {
    const result = accountSecurity({ email: 7 }, [{ type: 'otp' }]);
    expect(result).toMatchObject({
      email: null,
      emailVerified: false,
      password: null,
      totp: [],
      recoveryCodes: null,
      available: { totp: true, passkeys: false, securityKeys: false, recoveryCodes: false },
      twoFactor: false,
    });
    expect(accountSecurity({}, null).totp).toEqual([]);
  });
  it('only allows unlinking when another active provider or password remains', () => {
    const trakt = { providerAlias: 'trakt', connected: true, linkedUsername: 'reader' };
    const hardcover = { providerAlias: 'hardcover', connected: false };
    const result = accountSecurity(
      {},
      [],
      [trakt, { providerAlias: 'unknown', connected: true }],
      [hardcover],
    );
    expect(result.loginProviders).toEqual([
      { provider: 'google', available: false, connected: false, username: null, removable: false },
      {
        provider: 'hardcover',
        available: true,
        connected: false,
        username: null,
        removable: false,
      },
      { provider: 'trakt', available: true, connected: true, username: 'reader', removable: false },
    ]);
    expect(accountSecurity({}, credentials, [trakt]).loginProviders[2]?.removable).toBe(true);
    expect(
      accountSecurity({}, [], [trakt, { ...hardcover, connected: true }]).loginProviders[2]
        ?.removable,
    ).toBe(true);
  });
});

describe('renaming a sign-in method', () => {
  it('accepts trimmed names up to 60 characters only', () => {
    expect(securityLabelInput.parse({ label: '  Arbeitslaptop  ' })).toEqual({
      label: 'Arbeitslaptop',
    });
    for (const label of ['', '   ', 'x'.repeat(61), 'Laptop\nzwei', 'Tab\there'])
      expect(securityLabelInput.safeParse({ label }).success).toBe(false);
    expect(securityLabelInput.safeParse({ label: 'Laptop', extra: 1 }).success).toBe(false);
  });
  it('only passes UUID credential ids on to the identity provider', () => {
    expect(isCredentialId(id)).toBe(true);
    for (const value of ['', '../users', id + '/label', 'not-a-uuid'])
      expect(isCredentialId(value)).toBe(false);
  });
});
