import { expect, it } from 'vitest';
import { TraktAuthError, traktToken } from '../../apps/api/src/trakt/trakt-client.js';

const detail = async (body: unknown) => {
  const failure = await traktToken({ id: 'app' }, {}, async () =>
    Response.json(body, { status: 400 }),
  ).catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(TraktAuthError);
  return (failure as TraktAuthError).detail;
};

it('logs why Trakt refused a sign-in, but never anything that looks like a token', async () => {
  expect(await detail({ error: 'invalid_grant', error_description: 'session not found' })).toBe(
    'HTTP 400 invalid_grant (session not found)',
  );
  expect(
    await detail({
      error: 'invalid_grant',
      error_description: 'bad code aB3dE6gH9jK2mN5pQ8sT1vW4',
    }),
  ).toBe('HTTP 400 invalid_grant');
  // The callback recognizes this one and asks for an invitation instead.
  expect(
    await detail({
      error: 'invalid_grant',
      error_description: 'this user is not allowed to sign in to this client',
    }),
  ).toContain('not allowed to sign in');
  expect(await detail('nonsense')).toBe('HTTP 400 unknown');
});
