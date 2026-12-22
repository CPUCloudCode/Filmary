import { test, expect, type APIRequestContext, type Browser, type Page } from './fixtures';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const origin = process.env.APP_ORIGIN ?? 'http://localhost:4180';
const identity = process.env.IDENTITY_ORIGIN ?? 'http://localhost:4181';
const subjects: string[] = [];
const password = randomBytes(24).toString('hex');

async function admin(request: APIRequestContext) {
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
async function member(browser: Browser, request: APIRequestContext) {
  const username = 'sec_' + randomBytes(5).toString('hex');
  const result = await request.post(identity + '/admin/realms/taleshelf/users', {
    headers: await admin(request),
    data: {
      username,
      email: username + '@example.test',
      emailVerified: true,
      enabled: true,
      credentials: [{ type: 'password', value: password, temporary: false }],
    },
  });
  expect(result.status()).toBe(201);
  const subject = result.headers().location!.split('/').at(-1)!;
  subjects.push(subject);
  const context = await browser.newContext({
    baseURL: origin,
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  for (let attempt = 0; attempt < 3; attempt++) {
    const login = await page.goto('/api/auth/login?returnTo=/');
    if (login?.status() !== 429) break;
    const seconds = Math.min(120, Math.max(1, Number(login.headers()['retry-after']) || 60));
    await new Promise((resolve) => setTimeout(resolve, (seconds + 1) * 1000));
  }
  await expect(page.locator('#username'), 'sign-in form (rate limit?)').toBeVisible();
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(origin + '/');
  return { context, page, username, subject };
}
/** RFC 6238 code for the secret Keycloak shows in manual mode (SHA-1, 6 digits, 30 s). */
function totp(secret: string, now = Date.now()) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of secret.replace(/[\s=]/g, '').toUpperCase())
    bits += alphabet.indexOf(char).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 30_000)));
  const hash = createHmac('sha1', key).update(counter).digest();
  const offset = hash[hash.length - 1]! & 0xf;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
async function toast(page: Page, text: string) {
  await expect(
    page.locator('[role="status"], .toast').filter({ hasText: text }).first(),
  ).toBeVisible();
}

// Actions and navigations fail with their line instead of running into the test timeout.
test.use({ actionTimeout: 20_000, navigationTimeout: 30_000 });

test.beforeAll(() => {
  if (
    ![origin, identity].every((url) => ['localhost', '127.0.0.1'].includes(new URL(url).hostname))
  )
    throw Error('Local fixtures only.');
});
test.afterAll(async ({ request }) => {
  test.setTimeout(180_000);
  await mkdir('test-results', { recursive: true });
  const previous = JSON.parse(
    await readFile('test-results/identity-subjects.json', 'utf8').catch(() => '[]'),
  ) as string[];
  await writeFile(
    'test-results/identity-subjects.json',
    JSON.stringify([...new Set([...previous, ...subjects])]),
  );
  for (const subject of subjects)
    await request.delete(identity + '/admin/realms/taleshelf/users/' + subject, {
      headers: await admin(request),
    });
});

test('external sign-in links are session-bound and the last sign-in cannot be removed', async ({
  browser,
  request,
}) => {
  test.setTimeout(300_000);
  const authorization = await admin(request);
  const providers = await request.get(
    identity + '/admin/realms/taleshelf/identity-provider/instances',
    { headers: authorization },
  );
  expect(providers.ok()).toBeTruthy();
  test.skip(
    !(await providers.json()).some(
      (provider: { alias: string; enabled: boolean }) =>
        provider.alias === 'google' && provider.enabled,
    ),
    'Google is optional in local development.',
  );
  const me = await member(browser, request);
  try {
    const account = identity + '/admin/realms/taleshelf/users/' + me.subject;
    const session = await (await me.page.request.get('/api/auth/session')).json();
    const headers = { Origin: origin, 'x-csrf-token': session.csrfToken as string };
    const prepare = '/api/auth/security/providers/google';
    expect((await me.page.request.post(prepare)).status()).toBe(403);
    const started = await me.page.request.post(prepare, { headers });
    expect(started.ok()).toBeTruthy();
    const { next } = (await started.json()) as { next: string };
    const redirect = await me.page.request.get(next, { maxRedirects: 0 });
    const redirectUrl = new URL(redirect.headers().location!);
    expect(redirectUrl.origin).toBe(identity);
    expect(redirectUrl.searchParams.get('kc_action')).toBe('idp_link:google');
    expect(redirectUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect((await me.page.request.get(next, { maxRedirects: 0 })).headers().location).toContain(
      'result=error',
    );

    // The test fixture stands in for a provider's successful callback. No external account is used.
    const addLink = () =>
      request.post(account + '/federated-identity/google', {
        headers: authorization,
        data: {
          identityProvider: 'google',
          userId: 'fixture-' + me.subject,
          userName: me.username + '@example.test',
        },
      });
    expect((await addLink()).ok()).toBeTruthy();
    await me.page.goto('/settings?section=account');
    const section = me.page.locator('section[aria-labelledby="security-providers-title"]');
    const row = section.getByRole('listitem').filter({ hasText: 'Google' });
    await expect(row).toContainText('Verknüpft');
    await row.getByRole('button', { name: 'Entfernen' }).click();
    await me.page.getByRole('dialog').getByRole('button', { name: 'Entfernen' }).click();
    await expect(row).toContainText('Keine Anmeldeverknüpfung');
    expect((await (await me.page.request.get('/api/auth/session')).json()).user.id).toBe(
      session.user.id,
    );

    // A provider-only account must still have a route back into the same profile.
    expect((await addLink()).ok()).toBeTruthy();
    const credentials = (await (
      await request.get(account + '/credentials', { headers: authorization })
    ).json()) as { id: string; type: string }[];
    const passwordCredential = credentials.find((credential) => credential.type === 'password');
    expect(passwordCredential).toBeTruthy();
    expect(
      (
        await request.delete(account + '/credentials/' + passwordCredential!.id, {
          headers: authorization,
        })
      ).ok(),
    ).toBeTruthy();
    expect((await me.page.request.delete(prepare, { headers })).status()).toBe(409);
    await me.page.reload();
    await expect(row.getByRole('button', { name: 'Entfernen' })).toBeDisabled();
  } finally {
    await me.context.close();
  }
});

test('sign-in security: managed in the app, carried out by the identity provider', async ({
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  const me = await member(browser, request);
  const page = me.page;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    // The old console link now leads to the app's own page.
    await page.goto('/api/auth/account');
    await expect(page).toHaveURL(origin + '/settings?section=account');
    const login = page.locator('section[aria-labelledby="security-login-title"]');
    const twoFactor = page.locator('section[aria-labelledby="security-2fa-title"]');
    await expect(login).toContainText(me.username + '@example.test');
    await expect(login).toContainText('Bestätigt');
    await expect(login).toContainText('Zuletzt geändert am');
    await expect(twoFactor.locator('h2')).toContainText('Aus');
    await page.screenshot({ path: 'test-results/security-settings.png', fullPage: true });

    // The overview carries labels and dates only, never credential data.
    const overview = await page.request.get('/api/auth/security');
    expect(overview.ok()).toBeTruthy();
    expect(await overview.text()).not.toMatch(/algorithm|hashIterations|secretData/);

    // Authenticator app: Keycloak's own setup page in the Taleshelf theme.
    await twoFactor.getByRole('link', { name: 'Einrichten' }).first().click();
    await expect(page).toHaveURL(new RegExp('^' + identity));
    await expect(page.locator('#kc-totp-secret-qr-code')).toBeVisible();
    await page.screenshot({ path: 'test-results/security-totp.png', fullPage: true });
    await page.locator('#mode-manual').click();
    const secret = await page.locator('#kc-totp-secret-key').innerText();
    await page.locator('#totp').fill(totp(secret));
    await page.locator('#userLabel').fill('Testhandy');
    await page.locator('#saveTOTPBtn').click();
    await expect(page).toHaveURL(origin + '/settings?section=account');
    await toast(page, 'Die Authenticator-App ist eingerichtet.');
    await expect(twoFactor.locator('h2')).toContainText('Aktiv');
    await expect(twoFactor).toContainText('Testhandy');

    // Recovery codes.
    await twoFactor.getByRole('link', { name: 'Erstellen' }).click();
    await expect(page.locator('#kc-recovery-codes-list li')).toHaveCount(12);
    await page.screenshot({ path: 'test-results/security-recovery.png', fullPage: true });
    await page.locator('#kcRecoveryCodesConfirmationCheck').check();
    await page.locator('#saveRecoveryAuthnCodesBtn').click();
    await expect(page).toHaveURL(origin + '/settings?section=account');
    await toast(page, 'Neue Wiederherstellungscodes sind erstellt.');
    await expect(twoFactor).toContainText('12 von 12 übrig');

    // Removing asks Keycloak for confirmation first.
    await twoFactor
      .locator('.security-credentials li')
      .filter({ hasText: 'Testhandy' })
      .getByRole('link', { name: 'Entfernen' })
      .click();
    await expect(page.locator('#kc-accept')).toBeVisible();
    await page.screenshot({ path: 'test-results/security-remove.png', fullPage: true });
    await page.locator('#kc-accept').click();
    await expect(page).toHaveURL(origin + '/settings?section=account');
    await toast(page, 'Entfernt.');
    await expect(twoFactor).not.toContainText('Testhandy');
    await expect(twoFactor.locator('h2')).toContainText('Aus');

    // Cancelling changes nothing and says so.
    for (const [name, shot] of [
      ['Ändern', 'email'],
      ['Ändern', 'password'],
    ] as const) {
      const row = login.locator('li').nth(shot === 'email' ? 0 : 1);
      await row.getByRole('link', { name }).click();
      await expect(page).toHaveURL(new RegExp('^' + identity));
      await page.screenshot({ path: 'test-results/security-' + shot + '.png', fullPage: true });
      await page.locator('[name="cancel-aia"]').click();
      await expect(page).toHaveURL(origin + '/settings?section=account');
      await toast(page, 'Abgebrochen – es wurde nichts geändert.');
    }
    await login.getByRole('link', { name: 'Passkey hinzufügen' }).click();
    await expect(page.locator('#registerWebAuthn')).toBeVisible();
    await page.screenshot({ path: 'test-results/security-passkey.png', fullPage: true });
    await page.locator('[name="cancel-aia"]').click();
    await toast(page, 'Abgebrochen – es wurde nichts geändert.');

    // Keycloak's generic account console is switched off.
    await page.goto(identity + '/realms/taleshelf/account/');
    await expect(page.getByText(/Personal info|Persönliche Daten/)).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await me.context.close();
  }
});

test('passkeys: named on the page, edge cases stay on the page, renamed in the app', async ({
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  const me = await member(browser, request);
  const page = me.page;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const dialogs: string[] = [];
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.type());
    void dialog.dismiss();
  });
  // Chrome's virtual authenticator stands in for Windows Hello, Touch ID or a phone.
  const cdp = await me.context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  try {
    await page.goto('/settings?section=account');
    const login = page.locator('section[aria-labelledby="security-login-title"]');
    const status = page.locator('#rl-webauthn-status');
    await login.getByRole('link', { name: 'Passkey hinzufügen' }).click();
    await expect(page.locator('#rl-passkey-name')).toBeVisible();

    // Closing the browser's own dialog: a message on the page, the button works again.
    await page.evaluate(() => {
      const create = navigator.credentials.create.bind(navigator.credentials);
      navigator.credentials.create = () => {
        navigator.credentials.create = create;
        return Promise.reject(new DOMException('closed', 'NotAllowedError'));
      };
    });
    await page.locator('#registerWebAuthn').click();
    await expect(status).toContainText('Abgebrochen – es wurde nichts gespeichert.');
    await expect(page.locator('#registerWebAuthn')).toBeEnabled();
    await page.screenshot({ path: 'test-results/security-passkey-cancelled.png', fullPage: true });

    // Connection lost after the device created the passkey: kept and saved once back online.
    await me.context.setOffline(true);
    await page.locator('#registerWebAuthn').click();
    await expect(status).toContainText('Keine Internetverbindung.');
    await page.screenshot({ path: 'test-results/security-passkey-offline.png', fullPage: true });
    await me.context.setOffline(false);
    await expect(page).toHaveURL(origin + '/settings?section=account');
    await toast(page, 'Der Passkey wurde hinzugefügt.');
    const passkey = login.locator('.security-credentials li').first();
    await expect(passkey).toContainText(/Chrome · \w+/);

    // Renaming happens in the app, in a dialog.
    await passkey.getByRole('button', { name: /umbenennen/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('textbox').fill('  Arbeitslaptop  ');
    await page.waitForTimeout(400); // opening animation, for the screenshot only
    await page.screenshot({ path: 'test-results/security-passkey-rename.png' });
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await toast(page, 'Umbenannt.');
    await expect(dialog).toHaveCount(0);
    await expect(passkey).toContainText('Arbeitslaptop');

    // The same device again: the browser refuses, the page explains instead of failing silently.
    await login.getByRole('link', { name: 'Passkey hinzufügen' }).click();
    await page.locator('#rl-passkey-name').fill('Nochmal');
    await page.locator('#registerWebAuthn').click();
    await expect(status).toContainText('Auf diesem Gerät ist schon ein Passkey');
    await page.locator('[name="cancel-aia"]').click();
    await toast(page, 'Abgebrochen – es wurde nichts geändert.');
    await expect(login.locator('.security-credentials li')).toHaveCount(1);

    // A foreign or malformed credential id is refused.
    const csrf = (await (await page.request.get('/api/auth/session')).json()).csrfToken as string;
    const foreign = await page.request.put(
      '/api/auth/security/credentials/00000000-0000-4000-8000-000000000000/label',
      { headers: { Origin: origin, 'x-csrf-token': csrf }, data: { label: 'X' } },
    );
    expect(foreign.status()).toBe(404);
    expect(dialogs).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await me.context.close();
  }
});
