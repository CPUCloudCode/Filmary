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
  const username = 'pe_' + randomBytes(5).toString('hex');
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
  'people: facts under the photo, rated aspects, reviews, insights and timeline',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const catalog = await request.get('/api/catalog?type=MOVIE&list=popular').then((r) => r.json());
    test.skip(!catalog.configured, 'TMDB not configured');
    const me = await member(browser, request);
    const other = await member(browser, request);
    await publishFixtureProfile(me);
    const errors: string[] = [];
    me.page.on('pageerror', (error) => errors.push(error.message));
    const api = me.page.request;
    // Brad Pitt (287) acted in Fight Club (550).
    const person = '/api/people/287';
    try {
      const empty = await request.get(person + '/ratings').then((r) => r.json());
      expect(empty).toMatchObject({ set: 'ACTING', mine: null, threshold: 5 });
      expect((await request.get('/api/people/abc/ratings')).status()).toBe(400);

      const rate = (data: unknown, headers: Record<string, string> = me.headers) =>
        api.put(person + '/rating', { headers, data });
      expect((await rate({ rating: 0 })).status()).toBe(400);
      expect((await rate({ rating: 80 }, { Origin: origin })).status()).toBe(403);
      const review =
        'Spielt jede Figur mit einer leisen Ironie, die hängen bleibt. ' +
        randomBytes(3).toString('hex');
      const saved = await rate({
        rating: 88,
        criteria: { acting: 90, range: 80, craft: 40 },
        body: '  ' + review + '  ',
        visibility: 'PUBLIC',
      }).then((r) => r.json());
      // "craft" is a crew aspect and is dropped for an actor; one rating reveals no numbers.
      expect(saved.mine).toMatchObject({
        rating: 88,
        criteria: { acting: 90, range: 80 },
        body: review,
        visibility: 'PUBLIC',
        hidden: false,
      });
      expect(saved.mine.criteria.craft).toBeUndefined();
      expect(saved).toMatchObject({ count: 0, few: true, mean: null, median: null });
      type Review = { id: string; body: string };
      const mineIn = (list: Review[]) => list.filter((item) => item.body === review);
      expect(mineIn(saved.reviews)).toEqual([]);

      // Others read the public review and can report it; the author cannot report it.
      const seen = await other.page.request.get(person + '/ratings').then((r) => r.json());
      expect(mineIn(seen.reviews)).toHaveLength(1);
      expect(mineIn(seen.reviews)[0]).toMatchObject({ rating: 88, body: review, own: false });
      expect(seen.mine).toBeNull();
      const reviewId = mineIn(seen.reviews)[0]!.id;
      const report = (client = other.page.request, headers = other.headers) =>
        client.post('/api/people/reviews/' + reviewId + '/reports', {
          headers,
          data: { reason: 'Spam oder Werbung' },
        });
      expect((await report()).status()).toBe(201);
      expect((await report(api, me.headers)).status()).toBe(400);
      // Private text: the score still counts anonymously, the text is gone for others.
      expect((await rate({ rating: 88, body: review, visibility: 'PRIVATE' })).ok()).toBeTruthy();
      expect(
        mineIn((await other.page.request.get(person + '/ratings').then((r) => r.json())).reviews),
      ).toEqual([]);
      expect((await report()).status()).toBe(404);
      expect((await rate({ rating: 88, body: review, visibility: 'PUBLIC' })).ok()).toBeTruthy();

      // Insights: own status and score of a title in the filmography.
      const fight = await api.get('/api/catalog/resolve/MOVIE/550').then((r) => r.json());
      expect(
        (
          await api.patch('/api/library/' + fight.id, {
            headers: me.headers,
            data: { status: 'COMPLETED', rating: 85 },
          })
        ).ok(),
      ).toBeTruthy();
      const insights = await api.get(person + '/insights').then((r) => r.json());
      expect(insights.titles.find((t: { tmdbId: number }) => t.tmdbId === 550)).toMatchObject({
        type: 'MOVIE',
        mediaId: fight.id,
        status: 'COMPLETED',
        rating: 85,
      });
      const visitor = await request.get(person + '/insights').then((r) => r.json());
      expect(visitor.titles.every((t: { rating: number | null }) => t.rating === null)).toBe(true);

      // Browser: the facts start right under the favourite button.
      await me.page.goto('/person/287');
      const facts = me.page.locator('.person-facts');
      await expect(facts.locator('.taleshelf-facts')).toContainText('Auf Taleshelf');
      await expect(facts.locator('.taleshelf-facts')).toContainText('Favoriten');
      const favorite = (await me.page.locator('.detail-actions').first().boundingBox())!;
      const gap = (await facts.boundingBox())!.y - (favorite.y + favorite.height);
      expect(gap).toBeLessThan(30);
      await me.page.screenshot({ path: 'test-results/person-header.png' });
      // The tabs follow the biography directly, not the (taller) photo column.
      const summary = (await me.page.locator('.detail-summary').boundingBox())!;
      const tabs = (await me.page.locator('.person-tabs').boundingBox())!;
      expect(tabs.y - (summary.y + summary.height)).toBeLessThan(60);
      expect(tabs.y).toBeLessThan(
        (await facts.boundingBox())!.y + (await facts.boundingBox())!.height,
      );
      // Phones: tabs and content first, the facts box after them.
      await me.page.setViewportSize({ width: 390, height: 844 });
      await expect
        .poll(async () => (await me.page.locator('.person-tabs').boundingBox())!.y)
        .toBeLessThan((await facts.boundingBox())!.y);
      await me.page.setViewportSize({ width: 1360, height: 960 });

      await me.page.getByRole('button', { name: 'Bewertungen', exact: true }).click();
      await expect(me.page).toHaveURL(/tab=ratings/);
      await expect(me.page.locator('.pr-own')).toContainText('Deine Bewertung');
      await expect(me.page.locator('#person-review')).toHaveValue(review);
      await expect(me.page.locator('.pr-community')).toContainText('Noch zu wenige Bewertungen');
      await me.page
        .locator('.person-ratings')
        .screenshot({ path: 'test-results/person-ratings.png' });

      await me.page.getByRole('button', { name: 'Statistik & Timeline' }).click();
      const chart = me.page.locator('.pi-chart svg');
      await expect(chart).toBeVisible();
      await expect(me.page.locator('.pi-tiles')).toContainText('TMDB');
      await expect(me.page.locator('.pi-tiles')).toContainText('Gesehen');
      await me.page.locator('.pi-chart .pi-dot').last().hover();
      await expect(me.page.locator('.pi-tip')).toBeVisible();
      await me.page
        .locator('.person-insights')
        .screenshot({ path: 'test-results/person-insights.png' });
      await me.page.mouse.move(2, 2);
      await chart.focus();
      await me.page.keyboard.press('End');
      await expect(me.page.locator('#pi-live')).not.toHaveText('');
      await me.page.getByRole('button', { name: 'Deine Wertungen' }).click();
      await expect(me.page.locator('.pi-chart .pi-dot')).toHaveCount(1);
      await me.page.getByRole('button', { name: 'Als Tabelle' }).click();
      await expect(me.page.locator('.pi-table')).toContainText('Fight Club');

      // Title pages show Taleshelf favourites and libraries next to the facts.
      await me.page.goto('/media/' + fight.id);
      await expect(me.page.locator('.detail-facts .taleshelf-facts')).toContainText(
        'In Bibliotheken',
      );

      // Removing the own rating removes the review too.
      expect((await api.delete(person + '/rating', { headers: me.headers })).status()).toBe(204);
      expect(
        mineIn((await other.page.request.get(person + '/ratings').then((r) => r.json())).reviews),
      ).toEqual([]);
      expect(errors).toEqual([]);
    } finally {
      await me.context.close();
      await other.context.close();
    }
  },
);

test(
  'characters: favourite roles from the cast, independent of the actor, sortable on the profile',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(180000);
    const catalog = await request.get('/api/catalog?type=MOVIE&list=popular').then((r) => r.json());
    test.skip(!catalog.configured, 'TMDB not configured');
    const me = await member(browser, request);
    const errors: string[] = [];
    me.page.on('pageerror', (error) => errors.push(error.message));
    const api = me.page.request;
    // Fight Club (550): Brad Pitt (287) plays Tyler Durden, Edward Norton (819) the narrator.
    const fight = await api.get('/api/catalog/resolve/MOVIE/550').then((r) => r.json());
    const detail = await api.get('/api/catalog/' + fight.id).then((r) => r.json());
    test.skip(!detail.extrasAvailable, 'Credits not available');
    const tyler = '/api/favorites/character/' + fight.id + '_287';
    const put = (path: string, headers: Record<string, string> = me.headers) =>
      api.put(path, { headers });

    expect((await put(tyler, { Origin: origin })).status()).toBe(403);
    expect((await put('/api/favorites/character/287')).status()).toBe(400);
    expect((await put('/api/favorites/character/' + fight.id + '_abc')).status()).toBe(400);
    // Someone who is not in the cast has no role to save.
    expect((await put('/api/favorites/character/' + fight.id + '_999999999')).status()).toBe(404);

    const saved = await put(tyler).then((r) => r.json());
    expect(saved).toMatchObject({ kind: 'CHARACTER', externalId: fight.id + '_287' });
    expect(saved.name).toMatch(/Tyler/);
    expect(saved.subtitle).toContain('Brad Pitt');
    // The actor stays a separate favourite: both can be saved at the same time.
    expect((await put('/api/favorites/person/287')).ok()).toBeTruthy();
    const mine = await api.get('/api/favorites').then((r) => r.json());
    const keys = (mine.items as { kind: string; externalId: string }[]).map(
      (item) => item.kind + ':' + item.externalId,
    );
    expect(keys).toEqual(expect.arrayContaining(['CHARACTER:' + fight.id + '_287', 'PERSON:287']));

    // Browser: the heart on the narrator's cast card saves the role.
    await me.page.goto('/media/' + fight.id + '?tab=cast');
    const narrator = me.page
      .locator('.credit-item')
      .filter({ has: me.page.locator('a[href="/person/819"]') });
    const heart = narrator.locator('.credit-fav');
    await expect(heart).toHaveAttribute('aria-pressed', 'false');
    await heart.click();
    await expect(heart).toHaveAttribute('aria-pressed', 'true');
    await expect(
      me.page
        .locator('.credit-item')
        .filter({ has: me.page.locator('a[href="/person/287"]') })
        .locator('.credit-fav'),
    ).toHaveAttribute('aria-pressed', 'true');
    await me.page
      .locator('.credit-grid')
      .first()
      .screenshot({ path: 'test-results/cast-hearts.png' });

    // Profile: own section, sortable like the other favourites.
    const session = await api.get('/api/auth/session').then((r) => r.json());
    await me.page.goto('/u/' + session.user.username + '/favorites');
    const section = me.page.locator('section', {
      has: me.page.getByRole('heading', { name: /Lieblingscharaktere/ }),
    });
    await expect(section.locator('.entity-tile')).toHaveCount(2);
    await expect(section.locator('.entity-tile').first()).toHaveAttribute(
      'href',
      '/media/' + fight.id + '?tab=cast',
    );
    const order = async () =>
      (
        (await api.get('/api/favorites').then((r) => r.json())).items as {
          kind: string;
          externalId: string;
        }[]
      )
        .filter((item) => item.kind === 'CHARACTER')
        .map((item) => item.externalId);
    const [first, second] = await order();
    await me.page.getByRole('button', { name: 'Favoriten bearbeiten' }).click();
    const name = (await section.locator('.sort-entity strong').first().textContent())!;
    await me.page.getByRole('button', { name: name + ' verschieben' }).focus();
    await me.page.keyboard.press('End');
    await me.page.getByRole('button', { name: 'Speichern' }).click();
    await expect.poll(order).toEqual([second, first]);
    await expect(me.page.getByRole('button', { name: 'Favoriten bearbeiten' })).toBeVisible();
    await section.screenshot({ path: 'test-results/favorite-characters.png' });

    await me.page.goto('/u/' + session.user.username);
    await expect(me.page.locator('#fav-posters-characters')).toBeVisible();

    // Removing the role keeps the actor.
    expect((await api.delete(tyler, { headers: me.headers })).status()).toBe(204);
    const after = await api.get('/api/favorites').then((r) => r.json());
    expect(
      (after.items as { kind: string; externalId: string }[]).map(
        (i) => i.kind + ':' + i.externalId,
      ),
    ).toEqual(expect.arrayContaining(['PERSON:287', 'CHARACTER:' + fight.id + '_819']));
    expect(errors).toEqual([]);
    await me.context.close();
  },
);
