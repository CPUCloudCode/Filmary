import { test, expect, type APIRequestContext, type Browser } from './fixtures';
import { randomBytes, randomUUID } from 'node:crypto';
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
  const username = 'nf_' + randomBytes(5).toString('hex');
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
  subjects.push(result.headers().location!.split('/').at(-1)!);
  const context = await browser.newContext({
    baseURL: origin,
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    viewport: { width: 1360, height: 960 },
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
  const session = await page.request.get('/api/auth/session').then((r) => r.json());
  return {
    context,
    page,
    username: session.user.username as string,
    headers: { Origin: origin, 'x-csrf-token': session.csrfToken as string },
  };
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
    await request.delete(identity + '/admin/realms/taleshelf/users/' + subject, {
      headers: await admin(request),
    });
});

// Netflix lists titles in the profile language with M/D/YY dates and no IDs or years.
const netflixCsv = [
  'Title,Date',
  '"Fight Club","3/11/26"',
  '"Breaking Bad: Staffel 1: Folge 1","3/12/26"',
  '"Breaking Bad: Staffel 1: Folge 2","3/13/26"',
  '"Zzqx Nichtexistent Taleshelf 4711","3/14/26"',
].join('\n');

test('Netflix history: matched without years, nothing logged twice, unclear titles reviewed', async ({
  browser,
  request,
}) => {
  test.setTimeout(240000);
  const catalog = await request.get('/api/catalog?type=MOVIE&list=popular').then((r) => r.json());
  test.skip(!catalog.configured, 'TMDB not configured');
  const me = await member(browser, request);
  const errors: string[] = [];
  me.page.on('pageerror', (error) => errors.push(error.message));
  const api = me.page.request;
  try {
    const page = me.page;
    // Already in the diary one day earlier: the Netflix viewing must not be added again.
    const movie = await api.get('/api/catalog/resolve/MOVIE/550').then((r) => r.json());
    expect(
      (
        await api.post('/api/tracking/' + movie.id + '/watches', {
          headers: me.headers,
          data: { watchedAt: '2026-03-10', precision: 'DAY', idempotencyKey: randomUUID() },
        })
      ).ok(),
    ).toBeTruthy();
    await page.goto('/settings?section=data');
    const sources = page.getByRole('group', { name: 'Datenquelle', exact: true });
    await sources.getByRole('radio', { name: 'Netflix', exact: true }).check();
    await expect(
      page.getByRole('link', { name: /netflix\.com\/settings\/viewed/ }),
    ).toHaveAttribute('href', 'https://www.netflix.com/settings/viewed');
    // What wins is a choice for Netflix too: kept by default, Netflix only moves planned titles.
    const merge = page.getByRole('button', {
      name: 'Wenn ein Titel schon in deiner Bibliothek ist',
      exact: true,
    });
    await expect(merge).toHaveText(/Vorhandene Werte behalten/);
    await merge.click();
    await expect(
      page.getByRole('menuitemradio', { name: 'Netflix-Verlauf gewinnt' }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Datei auswählen', exact: true }).click();
    await (
      await chooser
    ).setFiles({
      name: 'NetflixViewingHistory.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(netflixCsv),
    });
    await page.screenshot({ path: 'test-results/netflix-import-form.png', fullPage: true });
    await page.getByRole('button', { name: 'Vorschau vorbereiten', exact: true }).click();
    await expect(page.getByText('Bereit zur Prüfung', { exact: true })).toBeVisible({
      timeout: 150000,
    });
    await page.getByLabel('Nur offene Zuordnungen zeigen').uncheck();
    const rows = page.locator('.transfer-row');
    await expect(rows).toHaveCount(3);
    await expect(rows.filter({ hasText: 'Breaking Bad' })).toContainText('2 Folgen neu');
    await expect(rows.filter({ hasText: 'Fight Club' })).toContainText('Schon in deinem Tagebuch');
    await expect(rows.filter({ hasText: 'Zzqx' })).toContainText('Zu prüfen');
    await page.screenshot({ path: 'test-results/netflix-import-preview.png', fullPage: true });
    // Nothing is written before the confirmation.
    const show = await api.get('/api/catalog/resolve/TV/1396').then((r) => r.json());
    expect(await api.get('/api/library/' + show.id).then((r) => r.json())).toBeNull();
    // The form gives way to the job while it is reviewed.
    await expect(page.getByRole('group', { name: 'Datenquelle', exact: true })).toHaveCount(0);
    // Decisions are noted first and sent together; the import waits for them.
    const unknown = rows.filter({ hasText: 'Zzqx' });
    await unknown.getByRole('button', { name: 'Überspringen', exact: true }).click();
    await expect(unknown).toContainText('Wird übersprungen');
    const bar = page.getByRole('region', { name: 'Vorgemerkte Zuordnungen' });
    await expect(bar).toContainText('1 Entscheidung vorgemerkt');
    const review = page.getByRole('button', {
      name: 'Übersicht ansehen und importieren (1)',
      exact: true,
    });
    await expect(review).toBeDisabled();
    await bar.getByRole('button', { name: 'Zuordnungen übernehmen', exact: true }).click();
    await expect(bar).toBeHidden();
    // Matching runs again once for all decisions, then the preview is back.
    await expect(page.getByText('Bereit zur Prüfung', { exact: true })).toBeVisible({
      timeout: 60000,
    });
    await expect(unknown).toContainText('Übersprungen', { timeout: 15000 });
    await expect(review).toBeEnabled();
    await review.click();
    const overview = page.getByRole('dialog', { name: 'Das wird importiert' });
    await expect(overview.getByRole('checkbox')).toHaveCount(1);
    await expect(overview).toContainText('Breaking Bad');
    await overview.screenshot({ path: 'test-results/netflix-import-overview.png' });
    await overview.getByRole('button', { name: '1 Titel importieren', exact: true }).click();
    await expect
      .poll(
        async () => {
          const jobs = await api.get('/api/me/transfers').then((r) => r.json());
          return jobs.items[0]?.status;
        },
        { timeout: 60000 },
      )
      .toBe('COMPLETED');
    const series = await api.get('/api/library/' + show.id).then((r) => r.json());
    expect(series.status).toBe('WATCHING');
    expect(series.visibility).toBe('PRIVATE');
    const tracking = await api.get('/api/tracking/' + show.id).then((r) => r.json());
    expect(tracking.progress.watched).toBe(2);
    const film = await api.get('/api/tracking/' + movie.id).then((r) => r.json());
    expect(film.watchCount).toBe(1);
    expect(errors).toEqual([]);
  } finally {
    await me.context.close();
  }
});
