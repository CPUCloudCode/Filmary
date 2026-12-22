import {
  publishFixtureProfile,
  test,
  expect,
  type APIRequestContext,
  type Browser,
} from './fixtures';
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
  const username = 'crit_' + randomBytes(5).toString('hex');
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
  const context = await browser.newContext({ baseURL: origin, locale: 'de-DE' });
  const page = await context.newPage();
  const login = await page.goto('/api/auth/login?returnTo=/');
  if (login?.status() === 429) {
    const seconds = Math.min(120, Math.max(1, Number(login.headers()['retry-after']) || 60));
    await new Promise((resolve) => setTimeout(resolve, (seconds + 1) * 1000));
    await page.goto('/api/auth/login?returnTo=/');
  }
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(origin + '/');
  const session = await page.request.get('/api/auth/session').then((r) => r.json());
  return {
    context,
    page,
    username,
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

test(
  'ratings by criteria: optional, private, suggestion only on request, insights and reset',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const owner = await member(browser, request);
    const visitor = await member(browser, request);
    await publishFixtureProfile(owner);
    const { page, headers } = owner;
    const resolve = async (type: 'MOVIE' | 'TV', tmdb: number) =>
      (await page.request.get('/api/catalog/resolve/' + type + '/' + tmdb).then((r) => r.json()))
        .id as string;
    const entry = async (id: string) =>
      page.request.get('/api/library/' + id).then((response) => response.json());
    const criteria = (id: string, value: Record<string, number>) =>
      page.request.put('/api/library/' + id + '/criteria', { headers, data: { criteria: value } });
    const movie = await resolve('MOVIE', 13);
    expect(
      (
        await page.request.put('/api/library/' + movie, {
          headers,
          data: { status: 'COMPLETED', rating: 60, visibility: 'PUBLIC' },
        })
      ).ok(),
    ).toBe(true);
    // Only criteria of the title type, only on own entries.
    expect((await criteria(movie, { pacing: 50 })).status()).toBe(400);
    expect((await criteria(movie, { story: 0 })).status()).toBe(400);
    expect((await criteria(await resolve('MOVIE', 550), { story: 50 })).status()).toBe(404);

    // The editor keeps the section collapsed; the mean is a suggestion until it is taken over.
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.goto('/media/' + movie);
    await page.locator('.detail-actions .detail-primary').click();
    const editor = page.locator('.editor[role="dialog"]');
    const toggle = editor.getByRole('button', { name: /Nach Kriterien bewerten/ });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(editor.getByLabel('Tempo & Spannung', { exact: true })).toHaveCount(0);
    await editor.getByLabel('Handlung', { exact: true }).fill('90');
    await editor.getByLabel('Schauspiel', { exact: true }).fill('79');
    await expect(editor.locator('.criteria-suggestion')).toContainText(
      'Mittel aus 2 Kriterien: 85',
    );
    await expect(editor.locator('#editor-score')).toHaveValue('60');
    await editor
      .locator('.criteria-editor')
      .screenshot({ path: 'test-results/criteria-editor.png' });
    await editor.getByRole('button', { name: 'Als Gesamtwertung übernehmen' }).click();
    await expect(editor.locator('#editor-score')).toHaveValue('85');
    await expect(editor.locator('.criteria-suggestion')).toContainText(
      'Entspricht deiner Gesamtwertung',
    );
    await editor.getByRole('button', { name: 'Speichern', exact: true }).first().click();
    await expect(editor).toBeHidden();
    expect(await entry(movie)).toMatchObject({ rating: 85, criteria: { story: 90, acting: 79 } });
    // Other ways of saving the title keep the criteria.
    await page.request.patch('/api/library/' + movie, { headers, data: { favorite: true } });
    expect((await entry(movie)).criteria).toEqual({ story: 90, acting: 79 });
    // Reopened, the section is open and counts the filled criteria; cancel discards changes.
    await page.reload();
    await page.locator('.detail-actions .detail-primary').click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(editor.locator('.criteria-count')).toHaveText('2/7');
    await editor.getByLabel('Atmosphäre', { exact: true }).fill('20');
    await page.keyboard.press('Escape');
    await expect(editor).toBeHidden();
    expect((await entry(movie)).criteria).toEqual({ story: 90, acting: 79 });

    // Never visible to others, even on a public entry.
    const seen = await visitor.page.request
      .get('/api/users/' + owner.username + '/library')
      .then((response) => response.json());
    const theirs = seen.items.find((item: { mediaId: string }) => item.mediaId === movie);
    expect(theirs).toMatchObject({ rating: 85, criteria: {} });
    expect((await visitor.page.request.get('/api/library/criteria')).ok()).toBe(true);
    expect(
      await visitor.page.request.get('/api/library/criteria').then((response) => response.json()),
    ).toMatchObject({ titles: 0, items: [] });

    // Series use their own set; with enough titles the own statistics name what drives a score.
    const show = await resolve('TV', 1396);
    await page.request.put('/api/library/' + show, {
      headers,
      data: { status: 'WATCHING', rating: 95 },
    });
    expect((await criteria(show, { pacing: 95, visuals: 50 })).status()).toBe(400);
    expect((await criteria(show, { pacing: 95, atmosphere: 40 })).ok()).toBe(true);
    const films = [
      [550, 40, 35],
      [680, 70, 75],
      [155, 90, 92],
      [27205, 55, 50],
    ] as const;
    for (const [tmdb, rating, story] of films) {
      const id = await resolve('MOVIE', tmdb);
      await page.request.put('/api/library/' + id, {
        headers,
        data: { status: 'COMPLETED', rating },
      });
      expect((await criteria(id, { story, sound: 60 + (tmdb % 7) })).ok()).toBe(true);
    }
    const insights = await page.request
      .get('/api/library/criteria?type=MOVIE')
      .then((response) => response.json());
    expect(insights).toMatchObject({ type: 'MOVIE', titles: 5, strongest: 'story', enough: true });
    await page.goto('/u/' + owner.username + '/stats');
    const panel = page.locator('.criteria-panel');
    await expect(panel).toContainText('Am deutlichsten folgt deine Gesamtwertung');
    await expect(panel.locator('li.is-strongest')).toContainText('Handlung');
    await panel.scrollIntoViewIfNeeded();
    await panel.screenshot({ path: 'test-results/criteria-stats.png' });
    await visitor.page.goto('/u/' + owner.username + '/stats');
    await expect(visitor.page.locator('.kpi-grid, .empty').first()).toBeVisible();
    await expect(visitor.page.locator('.criteria-panel')).toHaveCount(0);

    // Resetting film scores clears their criteria too, series keep theirs.
    expect((await page.request.post('/api/me/data/scores/MOVIE', { headers, data: {} })).ok()).toBe(
      true,
    );
    expect((await entry(movie)).criteria).toEqual({});
    expect((await entry(show)).criteria).toEqual({ pacing: 95, atmosphere: 40 });
  },
);

test(
  'own criteria with weights, criteria in reviews and opt-in community means',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(300000);
    const owner = await member(browser, request);
    const visitor = await member(browser, request);
    await publishFixtureProfile(owner);
    const { page, headers } = owner;
    const resolve = async (type: 'MOVIE' | 'TV', tmdb: number) =>
      (await page.request.get('/api/catalog/resolve/' + type + '/' + tmdb).then((r) => r.json()))
        .id as string;
    const entry = async (id: string) =>
      page.request.get('/api/library/' + id).then((response) => response.json());
    const humor = 'x_' + randomBytes(4).toString('hex');
    const settings = (data: unknown) => page.request.put('/api/me/criteria', { headers, data });

    // Settings are validated: unknown own keys in weights and duplicate names are refused.
    expect((await settings({ MOVIE: { weights: { x_ghost123: 2 } } })).status()).toBe(400);
    expect(
      (
        await settings({
          MOVIE: {
            custom: [
              { key: humor, name: 'Humor' },
              { key: 'x_' + randomBytes(4).toString('hex'), name: 'humor' },
            ],
          },
        })
      ).status(),
    ).toBe(400);
    const saved = await settings({
      MOVIE: { weights: { story: 3 }, hidden: ['sound'], custom: [{ key: humor, name: 'Humor' }] },
    });
    expect(saved.ok()).toBe(true);
    expect((await saved.json()).criteriaSettings.MOVIE).toEqual({
      weights: { story: 3 },
      hidden: ['sound'],
      custom: [{ key: humor, name: 'Humor' }],
    });
    // Without the header nothing changes.
    expect((await page.request.put('/api/me/criteria', { data: {} })).status()).toBe(403);

    const movie = await resolve('MOVIE', 603);
    await page.request.put('/api/library/' + movie, {
      headers,
      data: { status: 'COMPLETED', rating: 50, visibility: 'PUBLIC' },
    });
    const criteria = (value: Record<string, number>) =>
      page.request.put('/api/library/' + movie + '/criteria', {
        headers,
        data: { criteria: value },
      });
    expect((await criteria({ x_ghost123: 50 })).status()).toBe(400);

    // The editor shows the own criterion, the weight and leaves the hidden one out.
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.goto('/media/' + movie);
    await page.locator('.detail-actions .detail-primary').click();
    const editor = page.locator('.editor[role="dialog"]');
    await editor.getByRole('button', { name: /Nach Kriterien bewerten/ }).click();
    await expect(editor.getByLabel('Musik & Ton', { exact: true })).toHaveCount(0);
    await expect(editor.locator('.criteria-row', { hasText: 'Handlung' })).toContainText('×3');
    await editor.getByRole('textbox', { name: 'Handlung', exact: true }).fill('90');
    await editor.getByRole('textbox', { name: 'Humor', exact: true }).fill('30');
    // (90 × 3 + 30) / 4
    await expect(editor.locator('.criteria-suggestion')).toContainText(
      'Mittel aus 2 Kriterien: 75',
    );
    await editor.getByRole('button', { name: 'Speichern', exact: true }).first().click();
    await expect(editor).toBeHidden();
    expect((await entry(movie)).criteria).toEqual({ story: 90, [humor]: 30 });

    // A review can show the author's current criteria, own names included.
    const review = await page.request.put('/api/reviews/mine/' + movie, {
      headers,
      data: {
        title: 'Kriterien in der Rezension',
        body: 'Eine Rezension mit genug Text, damit sie veröffentlicht werden kann. '.repeat(3),
        published: true,
        visibility: 'PUBLIC',
        showCriteria: true,
      },
    });
    expect(review.ok()).toBe(true);
    const reviewId = (await review.json()).id as string;
    const shown = await visitor.page.request
      .get('/api/reviews/' + reviewId)
      .then((response) => response.json());
    expect(shown.criteria).toEqual([
      { key: 'story', name: null, value: 90 },
      { key: humor, name: 'Humor', value: 30 },
    ]);
    await visitor.page.goto('/reviews/' + reviewId);
    await expect(visitor.page.locator('.review-criteria')).toContainText('Humor');

    // Deleting the own criterion removes its values everywhere, also from the review.
    expect(
      (await settings({ MOVIE: { weights: { story: 3 }, hidden: ['sound'], custom: [] } })).ok(),
    ).toBe(true);
    expect((await entry(movie)).criteria).toEqual({ story: 90 });
    expect(
      (await visitor.page.request.get('/api/reviews/' + reviewId).then((r) => r.json())).criteria,
    ).toEqual([{ key: 'story', name: null, value: 90 }]);

    // Community means only come from people who opted in, built-in criteria only.
    expect((await criteria({ story: 90, acting: 20 })).ok()).toBe(true);
    for (let index = 0; index < 5; index++) {
      const sharer = await member(browser, request);
      await publishFixtureProfile(sharer);
      const opt = await sharer.page.request.patch('/api/me/preferences', {
        headers: sharer.headers,
        data: { criteriaShare: true },
      });
      expect((await opt.json()).criteriaShare).toBe(true);
      await sharer.page.request.put('/api/library/' + movie, {
        headers: sharer.headers,
        data: { status: 'COMPLETED', rating: 70, visibility: 'PUBLIC' },
      });
      expect(
        (
          await sharer.page.request.put('/api/library/' + movie + '/criteria', {
            headers: sharer.headers,
            data: { criteria: { story: 60 + index } },
          })
        ).ok(),
      ).toBe(true);
      await sharer.context.close();
    }
    const community = await page.request
      .get('/api/catalog/' + movie + '/community')
      .then((response) => response.json());
    const story = community.criteria.find((item: { key: string }) => item.key === 'story');
    expect(story.count).toBeGreaterThanOrEqual(5);
    // The owner does not share: their acting value never counts.
    expect(community.criteria.some((item: { key: string }) => item.key === 'acting')).toBe(false);
    await page.goto('/media/' + movie + '?tab=ratings');
    const compare = page.locator('.criteria-compare');
    await expect(compare).toContainText('Handlung');
    await expect(compare.locator('.criteria-mean').first()).toBeVisible();
    await compare.screenshot({ path: 'test-results/criteria-compare.png' });

    // Settings page: own criteria section with the share switch.
    await page.goto('/settings?section=lists');
    const section = page.locator('#criteria');
    await expect(section).toContainText('Eigene Kriterien');
    await expect(section.getByRole('switch', { name: /anonym/ })).not.toBeChecked();
    await section.screenshot({ path: 'test-results/criteria-settings.png' });
  },
);
