import {
  publishFixtureProfile,
  test,
  expect,
  type APIRequestContext,
  type Browser,
} from './fixtures';
import { publicPrivacy } from '../../packages/contracts/src/index.js';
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
  const username = 'org_' + randomBytes(5).toString('hex');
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
    displayName: session.user.displayName as string,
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
  'own tags: private labels, filter, rename, merge, bulk and editor',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const me = await member(browser, request);
    const other = await member(browser, request);
    await publishFixtureProfile(me);
    const errors: string[] = [];
    me.page.on('pageerror', (error) => errors.push(error.message));
    try {
      const api = me.page.request;
      const headers = me.headers;
      const ids: string[] = [];
      for (const tmdb of [550, 680, 13])
        ids.push((await api.get('/api/catalog/resolve/MOVIE/' + tmdb).then((r) => r.json())).id);
      const [fight, pulp, gump] = ids as [string, string, string];
      for (const id of ids)
        await api.put('/api/library/' + id, {
          headers,
          data: { status: 'PLANNING', visibility: 'PUBLIC' },
        });
      const plan = (id: string, data: unknown) =>
        api.put('/api/library/' + id + '/plan', { headers, data });

      // Validation: CSRF, odd tags, at most ten; duplicates merge, case is normalized.
      expect(
        (await api.put('/api/library/' + fight + '/plan', { data: { tags: ['x'] } })).status(),
      ).toBe(403);
      expect((await plan(fight, { tags: ['#nope'] })).status()).toBe(400);
      expect(
        (await plan(fight, { tags: Array.from({ length: 11 }, (_, i) => 't' + i) })).status(),
      ).toBe(400);
      const tagged = await plan(fight, { tags: ['Mit Lisa', 'mit lisa', 'Kult'] }).then((r) =>
        r.json(),
      );
      expect(tagged.tags).toEqual(['mit lisa', 'kult']);
      await plan(pulp, { tags: ['kult'] });

      // Filter and facets in the own library.
      const kult = await api.get('/api/library?tag=kult').then((r) => r.json());
      expect(kult.items.map((e: { mediaId: string }) => e.mediaId).sort()).toEqual(
        [fight, pulp].sort(),
      );
      const facets = await api.get('/api/library/facets').then((r) => r.json());
      expect(facets.tags).toEqual([
        { name: 'kult', count: 2 },
        { name: 'mit lisa', count: 1 },
      ]);

      // Others never see or filter by tags.
      const theirs = await other.page.request
        .get('/api/users/' + me.username + '/library?tag=kult')
        .then((r) => r.json());
      expect(theirs.items).toHaveLength(3);
      expect(theirs.items.every((e: { tags: string[] }) => e.tags.length === 0)).toBe(true);
      const theirFacets = await other.page.request
        .get('/api/users/' + me.username + '/facets')
        .then((r) => r.json());
      expect(theirFacets.tags).toEqual([]);

      // Bulk add/remove, then rename (merge) and remove across the library.
      const bulk = (data: unknown) => api.post('/api/library/bulk', { headers, data });
      expect(
        await bulk({ mediaIds: ids, action: { kind: 'tag', tag: 'Kult', mode: 'add' } }).then((r) =>
          r.json(),
        ),
      ).toEqual({ updated: 3, skipped: 0 });
      expect((await api.get('/api/library?tag=kult').then((r) => r.json())).total).toBe(3);
      await bulk({ mediaIds: [gump], action: { kind: 'tag', tag: 'kult', mode: 'remove' } });
      expect((await api.get('/api/library?tag=kult').then((r) => r.json())).total).toBe(2);
      expect(
        await api
          .post('/api/library/tags/rename', { headers, data: { from: 'mit lisa', to: 'Kult' } })
          .then((r) => r.json()),
      ).toEqual({ updated: 1 });
      expect((await api.get('/api/library/' + fight).then((r) => r.json())).tags).toEqual(['kult']);
      expect(
        await api
          .post('/api/library/tags/remove', { headers, data: { tag: 'kult' } })
          .then((r) => r.json()),
      ).toEqual({ updated: 2 });
      expect((await api.get('/api/library/facets').then((r) => r.json())).tags).toEqual([]);

      // Browser: add a tag in the editor, filter by it in the sidebar.
      await me.page.goto('/library?status=PLANNING&sort=title');
      await me.page.getByRole('button', { name: /Fight Club bearbeiten/ }).click();
      // Planning (tags, companions) starts collapsed in the editor.
      await me.page.getByRole('button', { name: 'Planung', exact: true }).click();
      const input = me.page.getByRole('combobox', { name: 'Tag hinzufügen' });
      await input.fill('Filmabend');
      await input.press('Enter');
      await expect(me.page.locator('.tag-chip')).toHaveText(['#filmabend']);
      await expect
        .poll(async () => (await api.get('/api/library/' + fight).then((r) => r.json())).tags)
        .toEqual(['filmabend']);
      await me.page.locator('.plan-section').scrollIntoViewIfNeeded();
      await me.page.locator('.plan-section').screenshot({ path: 'test-results/tags-editor.png' });
      await me.page.keyboard.press('Escape');
      const nav = me.page.getByRole('navigation', { name: 'Tags' });
      await nav.getByRole('button', { name: /filmabend/ }).click();
      await expect(me.page).toHaveURL(/tag=filmabend/);
      await expect(me.page.locator('.lib-table tbody tr')).toHaveCount(1);
      await expect(me.page.locator('.lib-table .tag-badge')).toHaveText('#filmabend');
      await me.page.screenshot({ path: 'test-results/tags-library.png' });
      expect(errors).toEqual([]);
    } finally {
      await me.context.close();
      await other.context.close();
    }
  },
);

test('daily reminder: opt-in, hour and calendar switch', async ({ browser, request }) => {
  test.setTimeout(180000);
  const me = await member(browser, request);
  try {
    const api = me.page.request;
    const settings = await api.get('/api/me/notifications/settings').then((r) => r.json());
    expect(settings.settings.DAILY_EPISODES).toEqual({ app: false, email: false });
    expect(settings.digestHour).toBe(8);
    const hour = (data: unknown, withCsrf = true) =>
      api.put('/api/me/notifications/settings/digest', {
        headers: withCsrf ? me.headers : { Origin: origin },
        data,
      });
    expect((await hour({ hour: 7 }, false)).status()).toBe(403);
    expect((await hour({ hour: 24 })).status()).toBe(400);
    expect((await hour({ hour: 19 }).then((r) => r.json())).digestHour).toBe(19);
    // The daily reminder may also go out by e-mail (opt-in, see the social spec).
    const saved = await api
      .put('/api/me/notifications/settings', {
        headers: me.headers,
        data: { ...settings.settings, DAILY_EPISODES: { app: true, email: true } },
      })
      .then((r) => r.json());
    expect(saved.settings.DAILY_EPISODES).toEqual({ app: true, email: true });
    await api.put('/api/me/notifications/settings', {
      headers: me.headers,
      data: { ...settings.settings },
    });

    await me.page.goto('/calendar');
    await me.page.getByRole('button', { name: 'Tägliche Erinnerung' }).click();
    const dialog = me.page.getByRole('dialog', { name: 'Tägliche Erinnerung' });
    await dialog.getByRole('switch', { name: /Täglich an neue Folgen erinnern/ }).check();
    await expect(dialog.getByText('Uhrzeit', { exact: true })).toBeVisible();
    await expect
      .poll(
        async () =>
          (await api.get('/api/me/notifications/settings').then((r) => r.json())).settings
            .DAILY_EPISODES.app,
      )
      .toBe(true);
    await dialog.screenshot({ path: 'test-results/digest-dialog.png' });
    await me.page.keyboard.press('Escape');
    await expect(me.page.getByRole('button', { name: /Erinnerung um 19/ })).toBeVisible();
  } finally {
    await me.context.close();
  }
});

test(
  'year in review: image card and revocable reduced share link',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const me = await member(browser, request);
    const errors: string[] = [];
    me.page.on('pageerror', (error) => errors.push(error.message));
    try {
      const api = me.page.request;
      const headers = me.headers;
      const today = new Date().toISOString().slice(0, 10);
      const open = (await api.get('/api/catalog/resolve/MOVIE/550').then((r) => r.json())).id;
      const hidden = (await api.get('/api/catalog/resolve/MOVIE/680').then((r) => r.json())).id;
      await api.put('/api/library/' + open, {
        headers,
        data: { status: 'COMPLETED', rating: 90, visibility: 'PUBLIC' },
      });
      await api.put('/api/library/' + hidden, {
        headers,
        data: { status: 'COMPLETED', rating: 80, visibility: 'PRIVATE' },
      });
      for (const id of [open, hidden])
        expect(
          (
            await api.post('/api/tracking/' + id + '/watches', {
              headers,
              data: { watchedAt: today, idempotencyKey: randomUUID() },
            })
          ).ok(),
        ).toBeTruthy();
      const year = Number(today.slice(0, 4));

      // Creating needs CSRF; the status starts empty; creating twice keeps one link.
      expect(
        (await api.get('/api/year-review/share?year=' + year).then((r) => r.json())).token,
      ).toBe(null);
      expect((await api.post('/api/year-review/share', { data: { year } })).status()).toBe(403);
      const created = await api
        .post('/api/year-review/share', { headers, data: { year } })
        .then((r) => r.json());
      expect(created.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      const again = await api
        .post('/api/year-review/share', { headers, data: { year } })
        .then((r) => r.json());
      expect(again.token).toBe(created.token);

      // Anyone with the link: reduced view, public titles only, no ratings.
      const shared = await request.get(origin + '/api/year-review/shared/' + created.token);
      expect(shared.status()).toBe(200);
      const body = await shared.json();
      expect(body.owner.username).toBe(me.username);
      expect(body.totals.movieViews).toBe(2);
      expect(body.topMovies.map((t: { media: { id: string } }) => t.media.id)).toEqual([open]);
      expect(JSON.stringify(body)).not.toContain('"rating"');
      expect(body).not.toHaveProperty('first');
      expect(body).not.toHaveProperty('busiestDay');
      expect((await request.get(origin + '/api/year-review/shared/abc')).status()).toBe(404);

      // Browser: the share dialog renders the image card and shows the link.
      await me.page.goto('/year');
      await me.page.getByRole('button', { name: 'Teilen', exact: true }).click();
      const dialog = me.page.getByRole('dialog', { name: 'Dein Jahr ' + year + ' teilen' });
      await expect(dialog.getByRole('img', { name: /Teilbare Karte/ })).toBeVisible();
      await expect(dialog.getByLabel('Link zu deinem Jahresrückblick')).toHaveValue(
        origin + '/year/shared/' + created.token,
      );
      await dialog.screenshot({ path: 'test-results/year-share-dialog.png' });
      await me.page.keyboard.press('Escape');

      // The public page works without an account.
      const guest = await browser.newContext({ baseURL: origin, locale: 'de-DE' });
      const visitor = await guest.newPage();
      await visitor.goto('/year/shared/' + created.token);
      await expect(
        visitor.getByRole('heading', {
          name: 'Das Jahr ' + year + ' von ' + me.displayName,
          exact: true,
        }),
      ).toBeVisible();
      await expect(visitor.getByRole('heading', { name: 'Top-Filme' })).toBeVisible();
      const poster = visitor.locator('.year-title-poster img').first();
      await poster.scrollIntoViewIfNeeded();
      await expect
        .poll(() => poster.evaluate((image: HTMLImageElement) => image.naturalWidth))
        .toBeGreaterThan(0);
      await visitor.screenshot({ path: 'test-results/year-shared-page.png', fullPage: true });

      // Revoking ends the link at once.
      expect((await api.delete('/api/year-review/share?year=' + year, { headers })).status()).toBe(
        204,
      );
      expect(
        (await request.get(origin + '/api/year-review/shared/' + created.token)).status(),
      ).toBe(404);
      await visitor.reload();
      await expect(visitor.getByText('Dieser Link ist nicht (mehr) gültig')).toBeVisible();
      await guest.close();
      expect(errors).toEqual([]);
    } finally {
      await me.context.close();
    }
  },
);

test(
  'library filters for year, ratings and series progress, sortable table and public list search',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const me = await member(browser, request);
    const other = await member(browser, request);
    await publishFixtureProfile(me);
    try {
      const api = me.page.request;
      const headers = me.headers;
      const resolve = (type: 'MOVIE' | 'TV', tmdb: number) =>
        api
          .get('/api/catalog/resolve/' + type + '/' + tmdb)
          .then((r) => r.json())
          .then((body: { id: string }) => body.id);
      const fight = await resolve('MOVIE', 550);
      const pulp = await resolve('MOVIE', 680);
      const gump = await resolve('MOVIE', 13);
      const breaking = await resolve('TV', 1396);
      const thrones = await resolve('TV', 1399);
      const put = (id: string, data: unknown) => api.put('/api/library/' + id, { headers, data });
      expect(
        (
          await put(fight, {
            status: 'COMPLETED',
            rating: 90,
            completedAt: '2026-01-10',
            visibility: 'PUBLIC',
          })
        ).ok(),
      ).toBeTruthy();
      expect(
        (
          await put(pulp, {
            status: 'COMPLETED',
            rating: 60,
            completedAt: '2026-03-01',
            visibility: 'PUBLIC',
          })
        ).ok(),
      ).toBeTruthy();
      expect((await put(gump, { status: 'PLANNING', visibility: 'PRIVATE' })).ok()).toBeTruthy();
      expect((await put(breaking, { status: 'WATCHING', visibility: 'PUBLIC' })).ok()).toBeTruthy();
      expect((await put(thrones, { status: 'PLANNING', visibility: 'PUBLIC' })).ok()).toBeTruthy();
      const season = await api.get('/api/catalog/' + breaking + '/seasons/1').then((r) => r.json());
      expect(
        (
          await api.post('/api/tracking/' + breaking + '/episodes', {
            headers,
            data: {
              episodeIds: [(season.episodes as { id: string }[])[0]!.id],
              watched: true,
              idempotencyKey: randomUUID(),
            },
          })
        ).ok(),
      ).toBeTruthy();

      const ids = async (query: string) =>
        (
          (await api.get('/api/library?' + query).then((r) => r.json())) as {
            items: { mediaId: string }[];
          }
        ).items.map((item) => item.mediaId);
      expect((await ids('yearFrom=1995&yearTo=2009')).sort()).toEqual([fight, breaking].sort());
      expect(await ids('yearTo=1994&sort=title')).toEqual([gump, pulp]);
      expect((await api.get('/api/library?yearFrom=2010&yearTo=2000')).status()).toBe(400);
      expect(await ids('rating=80')).toEqual([fight]);
      expect((await ids('rating=unrated')).sort()).toEqual([gump, breaking, thrones].sort());
      const community = (await api.get('/api/library?communityMin=70').then((r) => r.json())) as {
        items: { media: { communityRating: number | null } }[];
      };
      expect(community.items.length).toBeGreaterThan(0);
      expect(community.items.every((item) => (item.media.communityRating ?? 0) >= 70)).toBe(true);
      expect(await ids('progress=started')).toEqual([breaking]);
      expect(await ids('progress=unstarted')).toEqual([thrones]);
      expect((await ids('type=MOVIE&progress=started')).sort()).toEqual([fight, pulp, gump].sort());
      expect((await ids('status=COMPLETED&sort=completed')).slice(0, 2)).toEqual([pulp, fight]);
      expect((await api.get('/api/library?sort=popularity')).ok()).toBeTruthy();
      // Other people see the same filters only on titles shared with them.
      const theirs = await other.page.request
        .get('/api/users/' + me.username + '/library?rating=unrated')
        .then((r) => r.json());
      expect((theirs.items as { mediaId: string }[]).map((item) => item.mediaId).sort()).toEqual(
        [breaking, thrones].sort(),
      );

      // Table view: filter chip and sortable headers.
      await me.page.evaluate(() => localStorage.setItem('taleshelf-library-view', 'list'));
      await me.page.goto('/library?rating=unrated');
      await expect(
        me.page.locator('.active-filters').getByText('Ohne eigene Wertung'),
      ).toBeVisible();
      await me.page.getByRole('button', { name: 'Titel', exact: true }).first().click();
      await expect(me.page).toHaveURL(/sort=title/);
      await expect(me.page.locator('th[aria-sort="ascending"]').first()).toContainText('Titel');

      // Public list search: public lists of visible profiles, private titles not counted.
      const tag = randomBytes(3).toString('hex');
      const created = await api
        .post('/api/lists', {
          headers,
          data: {
            name: 'Kultfilme ' + tag + ' der Neunziger',
            description: 'Für lange Abende ' + tag,
          },
        })
        .then((r) => r.json());
      const hidden = await api
        .post('/api/lists', {
          headers,
          data: { name: 'Kultfilme ' + tag + ' geheim', private: true },
        })
        .then((r) => r.json());
      for (const [list, media] of [
        [created.id, fight],
        [created.id, pulp],
        [created.id, gump],
        [hidden.id, fight],
      ] as const)
        expect(
          (await api.put('/api/lists/' + list + '/items/' + media, { headers })).ok(),
        ).toBeTruthy();
      const search = (who: APIRequestContext, q: string) =>
        who.get('/api/lists/discover?' + new URLSearchParams({ q }).toString()).then(
          (r) =>
            r.json() as Promise<{
              items: { list: { id: string; count: number }; owner: { username: string } }[];
            }>,
        );
      const found = await search(other.page.request, 'Kultfilme ' + tag);
      expect(found.items.map((item) => item.list.id)).toEqual([created.id]);
      expect(found.items[0]).toMatchObject({
        list: { count: 2 },
        owner: { username: me.username },
      });
      expect(
        (await search(request, 'lange Abende ' + tag)).items.map((item) => item.list.id),
      ).toEqual([created.id]);
      expect((await search(api, 'Kultfilme ' + tag)).items).toHaveLength(0);

      await other.page.goto('/search?type=lists&q=' + encodeURIComponent('Kultfilme ' + tag));
      const hit = other.page.locator('.list-result', {
        hasText: 'Kultfilme ' + tag + ' der Neunziger',
      });
      await expect(hit).toBeVisible();
      await expect(hit).toContainText('von ' + me.displayName);
      await expect(hit).toContainText('2 Titel');
      await hit.click();
      await expect(other.page).toHaveURL(
        new RegExp('/u/' + me.username + '/lists\\?list=' + created.id),
      );

      // Hiding the list section removes the lists from the search.
      expect(
        (
          await api.patch('/api/me/preferences', {
            headers,
            data: { privacy: { ...publicPrivacy, lists: 'PRIVATE' } },
          })
        ).ok(),
      ).toBeTruthy();
      expect((await search(other.page.request, 'Kultfilme ' + tag)).items).toHaveLength(0);
    } finally {
      await me.context.close();
      await other.context.close();
    }
  },
);
