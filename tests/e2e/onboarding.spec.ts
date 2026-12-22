import { test, expect, type APIRequestContext, type Browser, type Page } from './fixtures';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { ONBOARDING_COOKIE } from '../../packages/contracts/src/index.js';

const origin = process.env.APP_ORIGIN ?? 'http://localhost:4180';
const identity = process.env.IDENTITY_ORIGIN ?? 'http://localhost:4181';
const password = randomBytes(24).toString('hex');
const subjects: string[] = [];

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
/** An identity whose username is its e-mail address, so Taleshelf has to make up a handle. */
async function newcomer(
  browser: Browser,
  request: APIRequestContext,
  options: { firstName?: string; returnTo?: string; later?: boolean; phone?: boolean } = {},
) {
  if (![origin, identity].every((url) => /^(localhost|127\.0\.0\.1)$/.test(new URL(url).hostname)))
    throw new Error('Onboarding fixtures are local only.');
  const email = 'onb_' + randomBytes(6).toString('hex') + '@example.test';
  const result = await request.post(identity + '/admin/realms/taleshelf/users', {
    headers: await admin(request),
    data: {
      username: email,
      email,
      emailVerified: true,
      enabled: true,
      ...(options.firstName ? { firstName: options.firstName } : {}),
      credentials: [{ type: 'password', value: password, temporary: false }],
    },
  });
  expect(result.status()).toBe(201);
  subjects.push(result.headers().location!.split('/').at(-1)!);
  const context = await browser.newContext({
    baseURL: origin,
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    colorScheme: 'dark',
    viewport: options.phone ? { width: 390, height: 844 } : { width: 1280, height: 900 },
  });
  if (!options.later) await context.clearCookies({ name: ONBOARDING_COOKIE });
  const page = await context.newPage();
  await page.goto('/api/auth/login?returnTo=' + encodeURIComponent(options.returnTo ?? '/'));
  await page.locator('#username').fill(email);
  await page.locator('#password').fill(password);
  await page.locator('#kc-login').click();
  return { context, page };
}
const session = (page: Page) =>
  page.request.get('/api/auth/session').then((response) => response.json());
const heading = (page: Page, name: string) =>
  expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
const next = (page: Page) => page.getByRole('button', { name: 'Weiter', exact: true }).click();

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
    await request.delete(identity + '/admin/realms/taleshelf/users/' + subject, {
      headers: await admin(request),
    });
});

test('a new account is led through all steps and on to the wanted page @tmdb', async ({
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  const firstName = 'Lea' + randomBytes(4).toString('hex');
  const handle = firstName.toLowerCase();
  const { context, page } = await newcomer(browser, request, { firstName, returnTo: '/calendar' });
  try {
    await expect(page).toHaveURL(origin + '/onboarding?next=%2Fcalendar');
    await heading(page, 'Willkommen bei Taleshelf');
    // Calm page: no main navigation, but the way out stays.
    await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeHidden();
    await expect(page.locator('footer.footer')).toHaveCount(0);

    // The made-up handle is replaced by a free one from the first name.
    const username = page.getByLabel('Benutzername');
    await expect(username).toHaveValue(handle);
    await expect(page.getByText('Dieser Name ist frei')).toBeVisible();
    await username.fill('admin');
    await expect(page.getByText('Dieser Name ist reserviert.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Weiter', exact: true })).toBeDisabled();
    await username.fill('9x');
    await expect(page.locator('#onb-handle-hint')).toHaveClass('field-error');
    await page.getByRole('button', { name: handle + '_films', exact: true }).click();
    await expect(page.getByText('Dieser Name ist frei')).toBeVisible();
    await expect(page.getByLabel('Anzeigename')).toHaveValue(firstName);
    await expect(page.getByRole('radio', { name: /^Privat/ })).toBeChecked();
    await page.getByRole('radio', { name: /^Nur Freunde/ }).check({ force: true });
    await next(page);

    await heading(page, 'Wie soll Taleshelf aussehen?');
    expect((await session(page)).user).toMatchObject({
      username: handle + '_films',
      displayName: firstName,
      visibility: 'FOLLOWERS',
      privacy: { library: 'FOLLOWERS', stats: 'FOLLOWERS' },
      onboarded: false,
    });
    const html = page.locator('html');
    await page.getByRole('radio', { name: 'Hell', exact: true }).click();
    await expect(html).toHaveAttribute('data-theme', 'light');
    await page.locator('.accent-swatch[data-accent="green"]').click();
    await expect(html).toHaveAttribute('data-accent', 'green');
    // The rating scale applies at once; the sample shows it.
    const sample = page.locator('.onb-sample-score');
    await expect(sample).toHaveText('87');
    await page.getByRole('radio', { name: /^8,7 \/ 10/ }).click();
    await expect(sample).toHaveText('8,7');
    expect((await session(page)).user.scoreFormat).toBe('POINT_10_DECIMAL');
    await next(page);

    await heading(page, 'Was magst du?');
    await page.getByRole('button', { name: 'Serien', exact: true }).click();
    const genres = page.getByRole('group', { name: 'Lieblingsgenres' });
    await genres.getByRole('button', { name: 'Science Fiction', exact: true }).click();
    const title = page.locator('button.onb-title').first();
    await title.click();
    await expect(title).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('1 Favorit', { exact: true })).toBeVisible();
    await next(page);

    await heading(page, 'Nutzt du schon etwas anderes?');
    expect((await session(page)).user.interests).toEqual({
      kinds: ['TV'],
      genres: ['tmdb:MOVIE:878'],
    });
    // Off to the import and back to the same step.
    await page.getByRole('link', { name: 'Zum Import' }).click();
    await expect(page).toHaveURL(/\/settings\?section=data/);
    await page.getByRole('link', { name: 'Einrichtung fortsetzen' }).click();
    await heading(page, 'Nutzt du schon etwas anderes?');
    await page.goBack();
    await page.goBack();
    await expect(page).toHaveURL(/step=bring&next=%2Fcalendar/);
    await next(page);

    await heading(page, 'Alles bereit');
    await expect.poll(async () => (await session(page)).user.onboarded).toBe(true);
    await page.getByRole('link', { name: 'Weiter zu Taleshelf' }).click();
    await expect(page).toHaveURL(origin + '/calendar');

    // Suggestions rest on the choice right away, limited to series.
    const suggestions = await page.request
      .get('/api/me/for-you?type=TV')
      .then((response) => response.json());
    expect(suggestions.coldStart).toBe(false);
    expect(suggestions.basis).toMatchObject({ liked: 1, genres: 1 });
    await page.goto('/for-you');
    await expect(
      page.getByRole('group', { name: 'Art' }).getByRole('button', { name: 'Serien' }),
    ).toHaveAttribute('aria-pressed', 'true');

    // Finished: no reminder, but the settings open every step directly.
    await page.goto('/');
    await expect(page.locator('.greeting')).toContainText(firstName);
    await expect(page.locator('.onb-card')).toHaveCount(0);
    await page.goto('/settings');
    await page.getByRole('link', { name: 'Einrichtung öffnen' }).click();
    await heading(page, 'Dein Name');
    await page.getByRole('button', { name: 'Interessen', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Serien', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  } finally {
    await context.close();
  }
});

test('a taken handle is reported, and later sign-ins go straight to the wanted page', async ({
  browser,
  request,
}) => {
  test.setTimeout(120_000);
  const firstName = 'Max' + randomBytes(4).toString('hex');
  const handle = firstName.toLowerCase();
  const first = await newcomer(browser, request, { firstName });
  try {
    await expect(first.page.getByLabel('Benutzername')).toHaveValue(handle);
    await next(first.page);
    await heading(first.page, 'Wie soll Taleshelf aussehen?');
    // The same identity again: the first steps are offered, never forced a second time.
    await first.context.clearCookies({ name: /taleshelf.*session/i });
    await first.page.goto('/api/auth/login?returnTo=/calendar');
    await expect(first.page).toHaveURL(origin + '/calendar');
  } finally {
    await first.context.close();
  }
  const second = await newcomer(browser, request, { firstName, phone: true });
  try {
    const { page } = second;
    await expect(page.getByLabel('Benutzername')).toHaveValue(handle + '_films');
    await page.getByLabel('Benutzername').fill(handle);
    await expect(page.getByText('Dieser Name ist leider schon vergeben.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Weiter', exact: true })).toBeDisabled();
    // Phone: no tab bar, and on no step does anything stick out of its panel.
    await expect(page.locator('.tabbar')).toBeHidden();
    await page.request.post('/api/me/onboarding/done', {
      headers: { Origin: origin, 'X-CSRF-Token': (await session(page)).csrfToken },
      data: {},
    });
    for (const step of ['name', 'look', 'interests', 'bring', 'done']) {
      await page.goto('/onboarding?step=' + step);
      await expect(page.locator('.onb-actions')).toBeVisible();
      const tooWide = await page.locator('.onb-panel').evaluate((panel) => {
        const right = panel.getBoundingClientRect().right;
        return [...panel.querySelectorAll('*')]
          .filter((item) => item.getBoundingClientRect().right > right + 1)
          .map((item) => item.className);
      });
      expect(tooWide, step).toEqual([]);
    }
  } finally {
    await second.context.close();
  }
});

test('put off first steps wait on the home page until they are hidden', async ({
  browser,
  request,
}) => {
  const { context, page } = await newcomer(browser, request, { later: true });
  try {
    await expect(page).toHaveURL(origin + '/');
    const card = page.locator('.onb-card');
    await expect(card.getByRole('link', { name: 'Einrichtung fortsetzen' })).toHaveAttribute(
      'href',
      '/onboarding',
    );
    await card.getByRole('button', { name: 'Ausblenden' }).click();
    await expect(card).toHaveCount(0);
    await page.reload();
    await expect(page.locator('.greeting')).toBeVisible();
    await expect(card).toHaveCount(0);
    // Without a first name nothing is guessed: the member types a name.
    await page.goto('/onboarding');
    await expect(page.getByLabel('Anzeigename')).toHaveValue('');
    await expect(page.getByLabel('Benutzername')).toHaveValue('');
    await next(page);
    await expect(page.getByText('Bitte gib einen Namen mit bis zu 60 Zeichen an.')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('the first steps ask guests to sign in and their data needs a session', async ({ page }) => {
  await page.goto('/onboarding?step=interests&next=//evil.example');
  const login = page.locator('main a[href^="/api/auth/login"]').first();
  await expect(login).toHaveAttribute('href', /returnTo=%2Fonboarding%3Fstep%3Dinterests(&|$)/);
  for (const path of ['/api/me/onboarding', '/api/me/username-check?value=lea'])
    expect((await page.request.get(path)).status()).toBe(401);
  expect((await page.request.post('/api/me/onboarding/done', { data: {} })).status()).toBe(401);
});
