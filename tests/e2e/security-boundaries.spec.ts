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

test('web, support and staff render their startup scripts with a per-response CSP nonce', async ({
  request,
}) => {
  const supportOrigin = process.env.SUPPORT_ORIGIN ?? 'http://localhost:4185';
  for (const url of [
    '/',
    new URL('/', supportOrigin).href,
    new URL('/staff', supportOrigin).href,
    new URL('/staff/tickets', supportOrigin).href,
  ]) {
    const response = await request.get(url);
    expect(response.ok()).toBe(true);
    const policy = response.headers()['content-security-policy'];
    const scripts = policy?.split('; ').find((value) => value.startsWith('script-src'));
    const nonce = scripts?.match(/'nonce-([a-f0-9]{32})'/)?.[1];
    expect(nonce).toBeTruthy();
    expect(scripts).not.toContain("'unsafe-inline'");
    expect(await response.text()).toContain(`nonce="${nonce}"`);
    const repeat = await request.get(url);
    const repeatedPolicy = repeat.headers()['content-security-policy'];
    expect(repeatedPolicy).not.toContain(`'nonce-${nonce}'`);
  }
});
