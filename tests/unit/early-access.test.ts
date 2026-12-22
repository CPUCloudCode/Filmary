import { describe, expect, it } from 'vitest';
import { parseEnvironment } from '../../packages/config/src/index.js';
import { earlyAccessFor } from '../../apps/api/src/auth/early-access.js';

describe('early access badge', () => {
  it('follows the password gate first, then the open beta switch', () => {
    expect(earlyAccessFor({ BETA_GATE: 'on', OPEN_BETA: 'off' })).toBe('ALPHA');
    // The closed test wins: an early OPEN_BETA switch must not hand out beta badges yet.
    expect(earlyAccessFor({ BETA_GATE: 'on', OPEN_BETA: 'on' })).toBe('ALPHA');
    expect(earlyAccessFor({ BETA_GATE: 'off', OPEN_BETA: 'on' })).toBe('BETA');
    expect(earlyAccessFor({ BETA_GATE: 'off', OPEN_BETA: 'off' })).toBeNull();
  });
  it('defaults to no badge and rejects unknown switch values', () => {
    const base = {
      DATABASE_URL: 'postgresql://example',
      REDIS_URL: 'redis://localhost:6379',
      OIDC_ISSUER: 'http://localhost:4181/realms/taleshelf',
      OIDC_CLIENT_SECRET: 'a'.repeat(64),
      SESSION_ENCRYPTION_KEY: 'b'.repeat(64),
    };
    expect(earlyAccessFor(parseEnvironment(base))).toBeNull();
    expect(() => parseEnvironment({ ...base, BETA_GATE: 'yes' })).toThrow();
  });
});
