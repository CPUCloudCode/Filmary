import { describe, it, expect } from 'vitest';
import { safeReturnPath, summarizeWatches } from '../../packages/utils/src/index.js';
import { profileInput, libraryInput } from '../../packages/contracts/src/index.js';
import { parseEnvironment, parseWorkerEnvironment } from '../../packages/config/src/index.js';
describe('redirect boundaries', () => {
  it.each([
    'https://evil.example',
    '//evil.example',
    '/\\evil.example',
    '/\nLocation: bad',
    'javascript:alert(1)',
  ])('rejects external or ambiguous return path %j', (value) =>
    expect(safeReturnPath(value)).toBe('/library'),
  );
  it('preserves internal path and search, discards fragment', () =>
    expect(safeReturnPath('/media/abc?from=search#x')).toBe('/media/abc?from=search'));
});
describe('tracking contracts', () => {
  it('preserves the distinction between omitted and explicit entry visibility', () => {
    expect(libraryInput.parse({ status: 'PLANNING' }).visibility).toBeUndefined();
    expect(libraryInput.parse({ status: 'PLANNING', visibility: 'PUBLIC' }).visibility).toBe(
      'PUBLIC',
    );
    expect(libraryInput.parse({ status: 'PLANNING', visibility: 'PRIVATE' }).visibility).toBe(
      'PRIVATE',
    );
    for (const rating of [0, 101, 5.5, '80'])
      expect(libraryInput.safeParse({ status: 'COMPLETED', rating }).success).toBe(false);
    expect(libraryInput.safeParse({ status: 'PLANNING', userId: 'another-user' }).success).toBe(
      false,
    );
  });
  it('prevents ambiguous handles and limits biography size', () => {
    const valid = { username: 'cine_friend', displayName: 'A', bio: '', visibility: 'PRIVATE' };
    expect(profileInput.safeParse(valid).success).toBe(true);
    for (const username of ['UPPER', '../admin', 'ab', 'some-name'])
      expect(profileInput.safeParse({ ...valid, username }).success).toBe(false);
    expect(profileInput.safeParse({ ...valid, bio: 'x'.repeat(5001) }).success).toBe(false);
  });
});
describe('viewing calculations', () => {
  it('counts rewatches as time and views while keeping distinct titles and episodes', () => {
    expect(
      summarizeWatches([
        { mediaId: 'film', episodeId: null, runtimeMinutes: 120 },
        { mediaId: 'film', episodeId: null, runtimeMinutes: 120 },
        { mediaId: 'show', episodeId: 'ep1', runtimeMinutes: 45 },
        { mediaId: 'show', episodeId: 'ep1', runtimeMinutes: 45 },
        { mediaId: 'show', episodeId: 'ep2', runtimeMinutes: 0 },
      ]),
    ).toEqual({
      watchMinutes: 330,
      movieViews: 2,
      episodeViews: 3,
      uniqueMovies: 1,
      uniqueEpisodes: 2,
    });
  });
});
describe('production configuration', () => {
  const config = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://example',
    REDIS_URL: 'redis://localhost:6379',
    CACHE_REDIS_URL: 'redis://metadata-cache:6379',
    OIDC_CLIENT_SECRET: 'a'.repeat(64),
    SESSION_ENCRYPTION_KEY: 'b'.repeat(64),
    APP_ORIGIN: 'https://taleshelf.example',
    SUPPORT_ORIGIN: 'https://support.taleshelf.example',
    OIDC_ISSUER: 'https://identity.example/realms/taleshelf',
    TMDB_ACCESS_TOKEN: 'synthetic-unit-test-token',
    LEGAL_NAME: 'Unit Test Operator',
    LEGAL_ADDRESS: 'Teststraße 1',
    LEGAL_EMAIL: 'privacy@taleshelf.example',
    SMTP_HOST: 'smtp.taleshelf.example',
    SMTP_FROM: 'Taleshelf <mail@taleshelf.example>',
    SMTP_USER: 'unit-test',
    SMTP_PASSWORD: 'synthetic-unit-test-password',
  };
  it('requires HTTPS and explicit strong secrets', () => {
    expect(parseEnvironment(config).NODE_ENV).toBe('production');
    expect(() => parseEnvironment({ ...config, APP_ORIGIN: 'http://taleshelf.example' })).toThrow();
    expect(() => parseEnvironment({ ...config, SESSION_ENCRYPTION_KEY: 'password' })).toThrow();
    expect(() =>
      parseEnvironment({ ...config, APP_ORIGIN: 'https://taleshelf.example/extra' }),
    ).toThrow();
  });
  it('refuses incomplete public operation and a shared cache/session Redis', () => {
    for (const key of [
      'LEGAL_NAME',
      'LEGAL_ADDRESS',
      'LEGAL_EMAIL',
      'SMTP_HOST',
      'TMDB_ACCESS_TOKEN',
    ])
      expect(() => parseEnvironment({ ...config, [key]: '' })).toThrow();
    expect(() =>
      parseEnvironment({ ...config, SUPPORT_ORIGIN: 'http://support.taleshelf.example' }),
    ).toThrow();
    expect(() => parseEnvironment({ ...config, CACHE_REDIS_URL: config.REDIS_URL })).toThrow();
    expect(() =>
      parseEnvironment({ ...config, SMTP_FROM: 'Taleshelf <hello@taleshelf.local>' }),
    ).toThrow();
    expect(() => parseEnvironment({ ...config, SMTP_FROM: 'hello@example.org' })).toThrow();
    expect(() => parseEnvironment({ ...config, SMTP_FROM: 'Taleshelf' })).toThrow();
    expect(() => parseEnvironment({ ...config, SMTP_FROM: '@'.repeat(50_000) })).toThrow();
    expect(() => parseWorkerEnvironment({ ...config, SMTP_PASSWORD: '' })).toThrow();
    expect(() => parseEnvironment({ ...config, SMTP_REPLY_TO: 'support' })).toThrow();
    expect(() =>
      parseEnvironment({ ...config, SOCIAL_DISCORD_URL: 'http://discord.gg/taleshelf' }),
    ).toThrow();
    expect(
      parseEnvironment({
        ...config,
        SOCIAL_DISCORD_URL: '',
        SOCIAL_GITHUB_URL: 'https://github.com/x/y',
      }),
    ).toMatchObject({ SOCIAL_DISCORD_URL: undefined, SOCIAL_GITHUB_URL: 'https://github.com/x/y' });
    expect(
      parseWorkerEnvironment({ ...config, SMTP_REPLY_TO: ' support@taleshelf.app ' }),
    ).toMatchObject({ SMTP_REPLY_TO: 'support@taleshelf.app' });
  });
});
