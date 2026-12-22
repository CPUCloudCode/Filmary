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
  const username = 'vs_' + randomBytes(5).toString('hex');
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

test(
  'duel: rounds, overlap, mutual tips and people follow the other profile releases',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const catalog = await request.get('/api/catalog?type=MOVIE&list=popular').then((r) => r.json());
    test.skip(!catalog.configured, 'TMDB not configured');
    const me = await member(browser, request);
    const other = await member(browser, request);
    await Promise.all([me, other].map(publishFixtureProfile));
    const errors: string[] = [];
    me.page.on('pageerror', (error) => errors.push(error.message));
    try {
      const resolve = (id: number) =>
        me.page.request
          .get('/api/catalog/resolve/MOVIE/' + id)
          .then((r) => r.json() as Promise<{ id: string }>);
      const [fight, inception, knight] = [
        (await resolve(550)).id,
        (await resolve(27205)).id,
        (await resolve(155)).id,
      ];
      const set = (who: typeof me, id: string, data: object) =>
        who.page.request.put('/api/library/' + id, {
          headers: who.headers,
          data: { ...data, visibility: 'PUBLIC' },
        });
      const visibility = (id: string, value: string) =>
        other.page.request.post('/api/library/bulk', {
          headers: other.headers,
          data: { mediaIds: [id], action: { kind: 'visibility', visibility: value } },
        });
      for (const [who, id, data] of [
        [me, fight, { status: 'COMPLETED', rating: 90, favorite: true }],
        [me, inception, { status: 'PLANNING' }],
        [me, knight, { status: 'PLANNING' }],
        [other, inception, { status: 'PLANNING' }],
        [other, knight, { status: 'COMPLETED', rating: 95 }],
        [other, fight, { status: 'PLANNING', favorite: true }],
      ] as const)
        expect((await set(who, id, data)).ok()).toBeTruthy();
      for (const who of [me, other])
        expect(
          (await who.page.request.put('/api/favorites/person/287', { headers: who.headers })).ok(),
        ).toBeTruthy();

      const path = '/api/users/' + other.username + '/versus';
      expect((await request.get(path)).status()).toBe(401);
      expect((await me.page.request.get('/api/users/' + me.username + '/versus')).status()).toBe(
        400,
      );
      const duel = await me.page.request.get(path).then((r) => r.json());
      expect(duel.access).toEqual({ stats: true, library: true, favorites: true });
      expect(duel.rounds.map((round: { key: string }) => round.key)).toEqual([
        'watchTime',
        'movies',
        'shows',
        'episodes',
        'rated',
        'favorites',
        'critic',
      ]);
      const critic = duel.rounds.find((round: { key: string }) => round.key === 'critic');
      expect(critic).toMatchObject({ mine: 90, theirs: 95, lowerWins: true, unit: 'score' });
      const ids = (list: { id?: string; media?: { id: string } }[]) =>
        list.map((item) => item.media?.id ?? item.id);
      expect(ids(duel.library.bothPlanned)).toEqual([inception]);
      expect(duel.library.tipsForMe).toMatchObject([{ media: { id: knight }, score: 95 }]);
      expect(duel.library.tipsForThem).toMatchObject([{ media: { id: fight }, score: 90 }]);
      expect(ids(duel.library.bothFavorites)).toEqual([fight]);
      expect(duel.library).toMatchObject({ mine: 3, theirs: 3, shared: 3 });
      expect(duel.people.shared).toMatchObject([{ kind: 'PERSON', externalId: '287' }]);

      // A private title of theirs is no tip; closed sections leave their parts empty.
      expect((await visibility(knight, 'PRIVATE')).ok()).toBeTruthy();
      expect((await me.page.request.get(path).then((r) => r.json())).library.tipsForMe).toEqual([]);
      const privacy = (data: Record<string, string>) =>
        other.page.request.patch('/api/me/preferences', {
          headers: other.headers,
          data: {
            privacy: {
              library: 'PUBLIC',
              stats: 'PUBLIC',
              activity: 'PUBLIC',
              favorites: 'PUBLIC',
              lists: 'PUBLIC',
              social: 'PUBLIC',
              ...data,
            },
          },
        });
      expect((await privacy({ library: 'PRIVATE', favorites: 'PRIVATE' })).ok()).toBeTruthy();
      const closed = await me.page.request.get(path).then((r) => r.json());
      expect(closed.access).toEqual({ stats: true, library: false, favorites: false });
      expect(closed.library).toBeNull();
      expect(closed.people).toBeNull();
      expect(
        closed.rounds.find((round: { key: string }) => round.key === 'favorites').theirs,
      ).toBeNull();
      expect(
        (await me.page.request.get('/api/users/' + other.username + '/compare')).status(),
      ).toBe(403);
      expect((await privacy({})).ok()).toBeTruthy();
      expect((await visibility(knight, 'PUBLIC')).ok()).toBeTruthy();

      // Browser: the profile header leads to the duel.
      await me.page.goto('/u/' + other.username);
      await me.page.getByRole('link', { name: 'Vergleichen' }).click();
      await expect(me.page).toHaveURL(new RegExp('/u/' + other.username + '/compare$'));
      await expect(me.page.locator('.vs-hero')).toContainText('VS');
      await expect(me.page.locator('.vs-round')).toHaveCount(7);
      await expect(me.page.locator('.vs-together')).toContainText('Zusammen schauen');
      await expect(me.page.locator('.vs-people')).toContainText('Ihr mögt beide');
      await expect(me.page.locator('.compare-hero')).toBeVisible();
      // Reduced motion shows the final state right away.
      await me.page.emulateMedia({ reducedMotion: 'reduce' });
      await me.page.locator('.vs').screenshot({ path: 'test-results/versus.png' });
      await me.page.setViewportSize({ width: 390, height: 844 });
      await me.page
        .locator('.vs-rounds-panel')
        .screenshot({ path: 'test-results/versus-mobile.png' });
      expect(errors).toEqual([]);
    } finally {
      await me.context.close();
      await other.context.close();
    }
  },
);
