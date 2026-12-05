import { test, expect } from './fixtures';

test('body limits and invalid JSON return client errors with a request id', async ({ request }) => {
  const oversized = await request.patch('/api/me/preferences', {
    data: { value: 'x'.repeat(100_000) },
  });
  expect(oversized.status()).toBe(413);
  expect(oversized.headers()['x-request-id']).toBeTruthy();
  const malformed = await request.patch('/api/me/preferences', {
    headers: { 'content-type': 'application/json' },
    data: '{',
  });
  expect(malformed.status()).toBe(400);
  expect(await malformed.json()).toMatchObject({ message: 'Ungültiger Anfrageinhalt.' });
});
