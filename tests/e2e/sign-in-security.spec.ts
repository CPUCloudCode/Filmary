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
  const result = await request.post(identity + '/admin/realms/filmary/users', {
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
  subjects.push(result.headers().location!.split('/').at(-1)!);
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
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(origin + '/');
  return { context, page, username };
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

test.beforeAll(() => {
  if (
    ![origin, identity].every((url) => ['localhost', '127.0.0.1'].includes(new URL(url).hostname))
  )
    throw Error('Local fixtures only.');
});
test.afterAll(async ({ request }) => {
  await mkdir('test-results', { recursive: true });
  const previous = JSON.parse(
    await readFile('test-results/identity-subjects.json', 'utf8').catch(() => '[]'),
  ) as string[];
  await writeFile(
    'test-results/identity-subjects.json',
    JSON.stringify([...new Set([...previous, ...subjects])]),
  );
  for (const subject of subjects)
    await request.delete(identity + '/admin/realms/filmary/users/' + subject, {
      headers: await admin(request),
    });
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

    // Authenticator app: Keycloak's own setup page in the Filmary theme.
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
    await page.goto(identity + '/realms/filmary/account/');
    await expect(page.getByText(/Personal info|Persönliche Daten/)).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await me.context.close();
  }
});
