import { test, expect, type BrowserContext } from './fixtures';
import { randomBytes } from 'node:crypto';

const origin = process.env.APP_ORIGIN ?? 'http://localhost:4180';
const identity = process.env.IDENTITY_ORIGIN ?? 'http://localhost:4181';

test('account deletion cancels clearly and removes the app, identity and other sessions on confirmation', async ({
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  if (
    ![origin, identity].every((url) => ['localhost', '127.0.0.1'].includes(new URL(url).hostname))
  )
    throw new Error('Account deletion fixtures are local only.');
  async function admin() {
    const response = await request.post(identity + '/realms/master/protocol/openid-connect/token', {
      form: {
        client_id: 'admin-cli',
        grant_type: 'password',
        username: process.env.KEYCLOAK_ADMIN ?? '',
        password: process.env.KEYCLOAK_ADMIN_PASSWORD ?? '',
      },
    });
    expect(response.ok()).toBeTruthy();
    return { Authorization: 'Bearer ' + (await response.json()).access_token };
  }
  const username = 'del_' + randomBytes(6).toString('hex');
  const password = randomBytes(24).toString('hex');
  const created = await request.post(identity + '/admin/realms/taleshelf/users', {
    headers: await admin(),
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
  const contexts: BrowserContext[] = [];
  try {
    async function login() {
      const context = await browser.newContext({ baseURL: origin, locale: 'de-DE' });
      contexts.push(context);
      const page = await context.newPage();
      await page.goto('/api/auth/login?returnTo=/settings');
      await page.locator('#username').fill(username);
      await page.locator('#password').fill(password);
      await page.locator('#kc-login').click();
      await expect(page).toHaveURL(origin + '/settings');
      return page;
    }
    const page = await login();
    const other = await login();
    const session = await page.request.get('/api/auth/session').then((r) => r.json());
    // Cancelling Keycloak's confirmation must not provision or delete a Taleshelf profile.
    await page.goto('/api/auth/delete-login');
    if (await page.locator('#password').isVisible()) {
      await page.locator('#password').fill(password);
      await page.locator('#kc-login').click();
    }
    await page.locator('button[name="cancel-aia"]').click();
    await expect(page).toHaveURL(/\/account-deleted\?login=kept$/);
    expect((await other.request.get('/api/me')).status()).toBe(200);
    const headers = { Origin: origin, 'x-csrf-token': session.csrfToken };
    expect(
      (
        await page.request.post('/api/me/account/delete', {
          headers,
          data: { confirm: 'wrong-name' },
        })
      ).status(),
    ).toBe(400);
    const deleted = await page.request.post('/api/me/account/delete', {
      headers,
      data: { confirm: username },
    });
    expect(deleted.ok(), await deleted.text()).toBeTruthy();
    expect((await other.request.get('/api/me')).status()).toBe(401);
    expect((await request.get('/api/users/' + username)).status()).toBe(404);
    await page.goto((await deleted.json()).next);
    if (await page.locator('#password').isVisible()) {
      await page.locator('#password').fill(password);
      await page.locator('#kc-login').click();
    }
    await page.locator('#kc-form-buttons input[type="submit"]').click();
    await expect
      .poll(async () =>
        (
          await request.get(identity + '/admin/realms/taleshelf/users/' + subject, {
            headers: await admin(),
          })
        ).status(),
      )
      .toBe(404);
    expect((await other.request.get('/api/me')).status()).toBe(401);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
    await request.delete(identity + '/admin/realms/taleshelf/users/' + subject, {
      headers: await admin(),
    });
  }
});
