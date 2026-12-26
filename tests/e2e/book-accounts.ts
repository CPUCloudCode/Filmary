import { expect, test, type APIRequestContext, type Browser, type Page } from './fixtures';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

/** Shared accounts for the book E2E specs: real Keycloak users, removed again afterwards. */
export const origin = process.env.APP_ORIGIN ?? 'http://localhost:4180';
export const identity = process.env.IDENTITY_ORIGIN ?? 'http://localhost:4181';
export const subjects: string[] = [];
export async function admin(request: APIRequestContext) {
  const result = await request.post(identity + '/realms/master/protocol/openid-connect/token', {
    form: {
      client_id: 'admin-cli',
      grant_type: 'password',
      username: process.env.KEYCLOAK_ADMIN ?? '',
      password: process.env.KEYCLOAK_ADMIN_PASSWORD ?? '',
    },
  });
  expect(result.ok()).toBeTruthy();
  return { Authorization: 'Bearer ' + (await result.json()).access_token };
}
/**
 * All tests share one address, which may start and finish 30 sign-ins a minute. A runner that
 * skips the TMDB tests gets there; wait for the next window then instead of for a form.
 */
async function openLogin(page: Page) {
  const open = () => page.goto('/api/auth/login?returnTo=/settings');
  if ((await open())?.status() !== 429) return;
  test.setTimeout(test.info().timeout + 65_000);
  await page.waitForTimeout(61_000);
  expect((await open())?.status(), 'sign-in page').toBe(200);
}
export async function member(
  browser: Browser,
  request: APIRequestContext,
  /** true: moderator; 'admin': admin (one admin approval publishes a book proposal). */
  moderator: boolean | 'admin' = false,
  /** Ticks "Angemeldet bleiben". */
  remember = false,
) {
  const username = 'bsrc_' + randomBytes(5).toString('hex');
  const password = randomBytes(24).toString('hex');
  const headers = await admin(request);
  const created = await request.post(identity + '/admin/realms/taleshelf/users', {
    headers,
    data: {
      username,
      email: username + '@example.test',
      emailVerified: true,
      enabled: true,
      credentials: [{ type: 'password', value: password, temporary: false }],
    },
  });
  expect(created.status()).toBe(201);
  const subject = created.headers().location!.split('/').at(-1)!;
  subjects.push(subject);
  if (moderator) {
    const role = await request.get(
      identity + '/admin/realms/taleshelf/roles/' + (moderator === 'admin' ? 'admin' : 'moderator'),
      {
        headers,
      },
    );
    await request.post(
      identity + '/admin/realms/taleshelf/users/' + subject + '/role-mappings/realm',
      {
        headers,
        data: [await role.json()],
      },
    );
  }
  const context = await browser.newContext({
    baseURL: origin,
    locale: 'de-DE',
    colorScheme: 'dark',
  });
  const page = await context.newPage();
  await openLogin(page);
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  if (remember) await page.locator('#rememberMe').check();
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(origin + '/settings');
  const session = await page.request.get('/api/auth/session').then((response) => response.json());
  return {
    context,
    page,
    username,
    headers: { Origin: origin, 'x-csrf-token': session.csrfToken as string },
  };
}
export function localOnly() {
  if (
    ![origin, identity].every((url) => ['localhost', '127.0.0.1'].includes(new URL(url).hostname))
  )
    throw new Error('Local book fixtures only.');
}
export async function removeSubjects(request: APIRequestContext) {
  await mkdir('test-results', { recursive: true });
  const previous = JSON.parse(
    await readFile('test-results/identity-subjects.json', 'utf8').catch(() => '[]'),
  ) as string[];
  await writeFile(
    'test-results/identity-subjects.json',
    JSON.stringify([...new Set([...previous, ...subjects])]),
  );
  for (const subject of subjects.splice(0))
    await request.delete(identity + '/admin/realms/taleshelf/users/' + subject, {
      headers: await admin(request),
    });
}
