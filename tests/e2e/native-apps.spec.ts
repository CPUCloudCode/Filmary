import { test, expect } from './fixtures';
import { createHash, randomBytes } from 'node:crypto';

const origin = process.env.APP_ORIGIN ?? 'http://localhost:4180';
const identity = process.env.IDENTITY_ORIGIN ?? 'http://localhost:4181';
const desktopApp = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) TaleshelfApp/0.1.0 (windows; direct)';

test('the download page states honestly what exists and links from the footer', async ({
  page,
}) => {
  const downloads = await page.request.get('/api/apps/downloads').then((r) => r.json());
  await page.goto('/download');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  if (!downloads.release && Object.keys(downloads.stores).length === 0) {
    await expect(page.locator('.download-notice')).toBeVisible();
    await expect(page.locator('a[href*="/releases/download/"]')).toHaveCount(0);
  }
  await expect(page.locator('footer.footer a[href="/download"]')).toBeVisible();
});

test('inside an app the shell drops the footer and sends /download to Settings', async ({
  browser,
}) => {
  const context = await browser.newContext({ baseURL: origin, userAgent: desktopApp });
  try {
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-shell', 'desktop');
    await expect(page.locator('html')).toHaveAttribute('data-platform', 'windows');
    await expect(page.locator('footer.footer')).toHaveCount(0);
    await page.goto('/download');
    await expect(page).toHaveURL(/\/settings\?section=about/);
  } finally {
    await context.close();
  }
});

test('app sign-in runs in the system browser and is handed to the app once, bound to its verifier', async ({
  browser,
  request,
}) => {
  test.setTimeout(120_000);
  if (
    ![origin, identity].every((url) => ['localhost', '127.0.0.1'].includes(new URL(url).hostname))
  )
    throw new Error('App sign-in fixtures are local only.');
  const token = await request.post(identity + '/realms/master/protocol/openid-connect/token', {
    form: {
      client_id: 'admin-cli',
      grant_type: 'password',
      username: process.env.KEYCLOAK_ADMIN ?? '',
      password: process.env.KEYCLOAK_ADMIN_PASSWORD ?? '',
    },
  });
  expect(token.ok()).toBeTruthy();
  const admin = { Authorization: 'Bearer ' + (await token.json()).access_token };
  const username = 'app_' + randomBytes(6).toString('hex');
  const password = randomBytes(24).toString('hex');
  const created = await request.post(identity + '/admin/realms/taleshelf/users', {
    headers: admin,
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
  const systemBrowser = await browser.newContext({ baseURL: origin, locale: 'de-DE' });
  const webView = await browser.newContext({ baseURL: origin, userAgent: desktopApp });
  try {
    // What the shell's bridge does: keep the verifier, send only its S256 hash.
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const browserPage = await systemBrowser.newPage();
    await browserPage.goto(
      '/api/auth/login?returnTo=/settings&app=windows&app_challenge=' + challenge,
    );
    await browserPage.locator('#username').fill(username);
    await browserPage.locator('#password').fill(password);
    await browserPage.locator('#kc-login').click();
    await expect(browserPage).toHaveURL(/\/auth\/app-return\?code=/);
    const code = new URL(browserPage.url()).searchParams.get('code')!;
    await expect(
      browserPage.locator('a[href^="app.taleshelf:/auth/callback?code="]'),
    ).toBeVisible();
    // The system browser itself stays signed out: the session belongs to the app.
    const browserSession = await browserPage.request.get('/api/auth/session');
    expect((await browserSession.json()).user ?? null).toBeNull();

    const appPage = await webView.newPage();
    await appPage.goto('/');
    const exchange = (body: object) =>
      appPage.request.post('/api/auth/app/exchange', {
        headers: { Origin: origin },
        data: body,
      });
    // Someone who caught the redirect but lacks the verifier gets nothing, and burns the code.
    expect(
      (await exchange({ code, verifier: randomBytes(32).toString('base64url') })).status(),
    ).toBe(401);
    expect((await exchange({ code, verifier })).status()).toBe(401);
  } finally {
    await systemBrowser.close();
    await webView.close();
  }

  // A fresh round: the right verifier signs the WebView in with a persistent cookie, once.
  const secondBrowser = await browser.newContext({ baseURL: origin, locale: 'de-DE' });
  const secondWebView = await browser.newContext({ baseURL: origin, userAgent: desktopApp });
  try {
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const browserPage = await secondBrowser.newPage();
    await browserPage.goto(
      '/api/auth/login?returnTo=/settings&app=windows&app_challenge=' + challenge,
    );
    await browserPage.locator('#username').fill(username);
    await browserPage.locator('#password').fill(password);
    await browserPage.locator('#kc-login').click();
    await expect(browserPage).toHaveURL(/\/auth\/app-return\?code=/);
    const code = new URL(browserPage.url()).searchParams.get('code')!;

    const appPage = await secondWebView.newPage();
    await appPage.goto('/');
    const redeemed = await appPage.request.post('/api/auth/app/exchange', {
      headers: { Origin: origin },
      data: { code, verifier },
    });
    expect(redeemed.status()).toBe(200);
    expect((await redeemed.json()).returnTo).toBe('/settings');
    const cookies = await secondWebView.cookies(origin);
    expect(cookies.some((cookie) => cookie.httpOnly && cookie.expires > Date.now() / 1000)).toBe(
      true,
    );
    const session = await appPage.request.get('/api/auth/session').then((r) => r.json());
    expect(session.user?.username).toBe(username);
    const again = await appPage.request.post('/api/auth/app/exchange', {
      headers: { Origin: origin },
      data: { code, verifier },
    });
    expect(again.status()).toBe(401);
  } finally {
    await secondBrowser.close();
    await secondWebView.close();
    await request.delete(identity + '/admin/realms/taleshelf/users/' + subject, { headers: admin });
  }
});
