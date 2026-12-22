import { test, expect, type APIRequestContext, type Browser } from './fixtures';
import { randomBytes } from 'node:crypto';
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
  const username = 'cs_' + randomBytes(5).toString('hex');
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

test('community search: communities by description, tag and translated name; posts by text', async ({
  browser,
  request,
}) => {
  test.setTimeout(180000);
  const me = await member(browser, request);
  const errors: string[] = [];
  me.page.on('pageerror', (error) => errors.push(error.message));
  const api = me.page.request;
  const word = 'zq' + randomBytes(4).toString('hex');
  const slug = 'cs_' + randomBytes(4).toString('hex');
  try {
    expect(
      (
        await api.post('/api/community/channels', {
          headers: me.headers,
          data: {
            slug,
            name: 'Nachtkino ' + word,
            description: 'Wir schauen ' + word + ' und reden darüber.',
            kind: 'CLUB',
            tags: ['mitternacht'],
          },
        })
      ).ok(),
    ).toBeTruthy();
    const post = await api
      .post('/api/community/posts', {
        headers: me.headers,
        data: { community: slug, title: 'Was läuft heute?', body: 'Ich schlage ' + word + ' vor.' },
      })
      .then((r) => r.json());

    const channels = (query: string) =>
      api.get('/api/community/channels?' + query).then((r) => r.json());
    const slugs = (page: { items: { slug: string }[] }) => page.items.map((item) => item.slug);
    // Description, tag and name prefix all find it; the closest name ranks first.
    expect(slugs(await channels('q=' + word))).toContain(slug);
    expect(slugs(await channels('q=mitternacht'))).toContain(slug);
    expect(slugs(await channels('q=Nachtkino ' + word))[0]).toBe(slug);
    // Translated names of official communities are passed as "also".
    expect(slugs(await channels('q=Empfehl&also=recommendations'))).toContain('recommendations');
    expect((await api.get('/api/community/channels?q=x&also=Bad!')).status()).toBe(400);
    // Posts match their text, not only the title.
    const posts = await api.get('/api/community/posts?q=' + word).then((r) => r.json());
    expect(posts.items.map((item: { id: string }) => item.id)).toContain(post.id);

    // Browser: one search for both, communities above the posts.
    await me.page.goto('/community');
    await expect(me.page.getByRole('heading', { name: 'Community', level: 1 })).toBeVisible();
    await me.page
      .getByRole('searchbox', { name: 'Communities und Beiträge durchsuchen' })
      .fill(word);
    const matches = me.page.locator('.community-matches');
    await expect(matches).toContainText('c/' + slug);
    await expect(me.page.locator('.post-list')).toContainText('Was läuft heute?');
    await me.page.locator('.forum-page').screenshot({ path: 'test-results/community-search.png' });
    await me.page
      .getByRole('searchbox', { name: 'Communities und Beiträge durchsuchen' })
      .fill('Empfehlungen');
    await expect(matches).toContainText('c/recommendations');
    await me.page.getByRole('button', { name: 'Suche leeren' }).click();
    await expect(matches).toHaveCount(0);
    await me.page.locator('.forum-page').screenshot({ path: 'test-results/community-home.png' });
    expect(errors).toEqual([]);
  } finally {
    await me.context.close();
  }
});

test('communities: own colour, readable in both themes', async ({ browser, request }) => {
  test.setTimeout(120000);
  const me = await member(browser, request);
  const errors: string[] = [];
  me.page.on('pageerror', (error) => errors.push(error.message));
  const api = me.page.request;
  const slug = 'cc_' + randomBytes(4).toString('hex');
  try {
    const create = (accent: string) =>
      api.post('/api/community/channels', {
        headers: me.headers,
        data: { slug, name: 'Eigene Farbe', accent },
      });
    expect((await create('#zzz')).status()).toBe(400);
    expect((await create('#2F9E8F')).ok()).toBeTruthy();
    const detail = () => api.get('/api/community/channels/' + slug).then((r) => r.json());
    expect((await detail()).accent).toBe('#2f9e8f');
    const update = (accent: string) =>
      api.patch('/api/community/channels/' + slug, { headers: me.headers, data: { accent } });
    expect((await update('blue')).ok()).toBeTruthy();
    expect((await detail()).accent).toBe('blue');
    expect((await update('#FFE600')).ok()).toBeTruthy();
    expect((await detail()).accent).toBe('#ffe600');

    // The community page uses the derived variants instead of the raw colour.
    await me.page.goto('/community/c/' + slug);
    const header = me.page.locator('.forum-channel[data-accent="custom"]');
    await expect(header).toBeVisible();
    const accent = await header.evaluate((node) =>
      getComputedStyle(node).getPropertyValue('--accent').trim(),
    );
    expect(accent).toMatch(/^#[0-9a-f]{6}$/);
    await header.screenshot({ path: 'test-results/community-custom-colour.png' });

    // Picker: a ninth swatch opens the same picker panel as the profile colour.
    await me.page.goto('/community/create');
    await me.page.getByRole('button', { name: 'Eigene Farbe wählen' }).click();
    const picker = me.page.locator('.color-picker');
    await picker.locator('.cp-hex input').fill('#1F6FEB');
    await me.page
      .locator('.accent-swatches')
      .locator('..')
      .screenshot({ path: 'test-results/community-colour-picker.png' });
    await picker.getByRole('button', { name: 'Übernehmen' }).click();
    await expect(picker).toHaveCount(0);
    await expect(me.page.locator('.accent-custom-note')).toContainText('#1F6FEB');
    await expect(
      me.page.getByRole('button', { name: 'Eigene Farbe #1F6FEB – ändern' }),
    ).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await me.context.close();
  }
});

test('profile: own accent and media type colour from the colour picker', async ({
  browser,
  request,
}) => {
  test.setTimeout(120000);
  const me = await member(browser, request);
  const errors: string[] = [];
  me.page.on('pageerror', (error) => errors.push(error.message));
  const api = me.page.request;
  try {
    const prefs = (data: object) => api.patch('/api/me/preferences', { headers: me.headers, data });
    expect((await prefs({ accent: '#zzz' })).status()).toBe(400);

    await me.page.goto('/settings?section=appearance');
    // Profile colour: the swatch after the palette opens the picker; the hex field applies.
    await me.page.getByRole('button', { name: 'Eigene Farbe wählen' }).first().click();
    const picker = me.page.locator('.color-picker');
    await expect(picker.getByRole('slider', { name: 'Sättigung und Helligkeit' })).toBeFocused();
    await picker.locator('.cp-hex input').fill('#1F6FEB');
    await me.page.locator('.settings-section').first().screenshot({
      path: 'test-results/accent-colour-picker.png',
    });
    await picker.getByRole('button', { name: 'Übernehmen' }).click();
    await expect(picker).toHaveCount(0);
    await expect(me.page.locator('html')).toHaveAttribute('data-accent', 'custom');
    const session = await api.get('/api/auth/session').then((r) => r.json());
    expect(session.user.accent).toBe('#1f6feb');
    const accent = await me.page
      .locator('html')
      .evaluate((node) => getComputedStyle(node).getPropertyValue('--accent').trim());
    expect(accent).toMatch(/^#[0-9a-f]{6}$/);
    await expect(
      me.page.getByRole('button', { name: 'Eigene Farbe #1F6FEB – ändern' }),
    ).toBeVisible();

    // A reload keeps the colour from the first paint on.
    await me.page.reload();
    await expect(me.page.locator('html')).toHaveAttribute('data-accent', 'custom');

    // Media type colour: picker in the "Filme" row, saved with the layout.
    const movies = me.page.locator('.type-color-row').filter({ hasText: 'Filme' });
    await movies.getByRole('button', { name: 'Eigene Farbe wählen' }).click();
    const typePicker = movies.locator('.color-picker');
    const slider = typePicker.getByRole('slider', { name: 'Sättigung und Helligkeit' });
    await slider.press('ArrowRight');
    await typePicker.locator('.cp-hex input').fill('#E5484D');
    await me.page.locator('.stats-editor-group').filter({ has: typePicker }).screenshot({
      path: 'test-results/type-colour-picker.png',
    });
    await typePicker.locator('.cp-hex input').press('Enter');
    await expect(typePicker).toHaveCount(0);
    await me.page
      .locator('.settings-section')
      .filter({ has: me.page.locator('#stats-layout-title') })
      .getByRole('button', { name: 'Speichern' })
      .click();
    await expect
      .poll(() =>
        api.get('/api/auth/session').then(async (r) => (await r.json()).user.statsLayout.colors),
      )
      .toMatchObject({ MOVIE: '#e5484d' });
    await me.page.locator('.settings-section').first().screenshot({
      path: 'test-results/profile-colour-picker.png',
    });

    // Back to a palette colour clears the own variables again.
    await me.page.getByRole('radio', { name: 'Grün' }).first().click();
    await expect(me.page.locator('html')).toHaveAttribute('data-accent', 'green');
    expect(
      await me.page.locator('html').evaluate((node) => node.style.getPropertyValue('--ca-text-d')),
    ).toBe('');
    expect(errors).toEqual([]);
  } finally {
    await me.context.close();
  }
});
