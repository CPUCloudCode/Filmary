import {
  test,
  expect,
  publishFixtureProfile,
  type APIRequestContext,
  type Browser,
} from './fixtures';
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
  const username = 'spoil_' + randomBytes(5).toString('hex');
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
    await request.delete(identity + '/admin/realms/filmary/users/' + subject, {
      headers: await admin(request),
    });
});

test(
  'episode requirements withhold reviews, threads and notices; personal episode shield',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(300000);
    const author = await member(browser, request);
    const viewer = await member(browser, request);
    const errors: string[] = [];
    viewer.page.on('pageerror', (error) => errors.push(error.message));
    try {
      await publishFixtureProfile(author);
      const showResponse = await author.page.request.get('/api/catalog/resolve/TV/1396');
      expect(showResponse.ok(), 'Series lookup returned HTTP ' + showResponse.status()).toBe(true);
      const show = await showResponse.json();
      const movie = await author.page.request
        .get('/api/catalog/resolve/MOVIE/550')
        .then((r) => r.json());
      const seasonResponse = await author.page.request.get(
        '/api/catalog/' + show.id + '/seasons/1',
      );
      expect(seasonResponse.ok(), 'Season lookup returned HTTP ' + seasonResponse.status()).toBe(
        true,
      );
      const seasonOne = await seasonResponse.json();
      await author.page.request.get('/api/catalog/' + show.id + '/seasons/2');
      const episodes = seasonOne.episodes as { id: string; number: number; title: string }[];
      expect(episodes.length).toBeGreaterThanOrEqual(7);

      // Reviews: the mark must be a real regular episode of a series.
      const secret = 'Geheimnis-' + randomBytes(3).toString('hex');
      const review = (until: unknown, mediaId = show.id) =>
        author.page.request.put('/api/reviews/mine/' + mediaId, {
          headers: author.headers,
          data: {
            title: 'Wendepunkt ' + secret,
            body:
              'In dieser Folge passiert etwas, das alles verändert: ' + secret + '. '.repeat(20),
            published: true,
            visibility: 'PUBLIC',
            spoilerUntil: until,
          },
        });
      expect((await review({ season: 1, episode: 99 })).status()).toBe(400);
      expect((await review({ season: 1, episode: 1 }, movie.id)).status()).toBe(400);
      const saved = await review({ season: 1, episode: 5 }).then((r) => r.json());
      expect(saved.spoilerUntil).toEqual({ season: 1, episode: 5 });
      expect(saved.spoiler).toBe(true);
      expect(saved.withheld).toBeNull();

      // Not there yet: nothing of the text leaves the API (list, detail, guest, comments).
      const list = await viewer.page.request.get(
        '/api/reviews?mediaId=' + show.id + '&username=' + author.username,
      );
      expect(list.ok(), 'Review list returned HTTP ' + list.status()).toBe(true);
      const listText = await list.text();
      expect(listText).not.toContain(secret);
      const listed = JSON.parse(listText).items.find(
        (item: { id: string }) => item.id === saved.id,
      );
      expect(listed.withheld).toMatchObject({
        until: { season: 1, episode: 5 },
        progress: null,
      });
      expect(listed.title).toBe('');
      expect(await (await request.get('/api/reviews/' + saved.id)).text()).not.toContain(secret);
      const comments = await viewer.page.request
        .get('/api/reviews/' + saved.id + '/comments')
        .then((r) => r.json());
      expect(comments).toMatchObject({ items: [], withheld: true });

      await viewer.page.goto('/media/' + show.id + '?tab=reviews');
      const wall = viewer.page.locator('#review-' + saved.id + ' .spoiler-wall');
      await expect(wall).toContainText('S01E05');
      await expect(viewer.page.locator('#main')).not.toContainText(secret);
      await wall.scrollIntoViewIfNeeded();
      await viewer.page.screenshot({ path: 'test-results/spoiler-review-wall.png' });
      await wall.getByRole('button', { name: 'Trotzdem anzeigen' }).click();
      await expect(viewer.page.locator('#main')).toContainText(secret);

      // Gaps count as unseen; the furthest gapless episode is reported.
      const mark = (ids: string[]) =>
        viewer.page.request.post('/api/tracking/' + show.id + '/episodes', {
          headers: viewer.headers,
          data: { episodeIds: ids, watched: true, idempotencyKey: randomUUID() },
        });
      const byNumber = (n: number) => episodes.find((episode) => episode.number === n)!.id;
      expect((await mark([1, 2, 4, 5].map(byNumber))).ok()).toBeTruthy();
      const gap = await viewer.page.request.get('/api/reviews/' + saved.id).then((r) => r.json());
      expect(gap.withheld.progress).toEqual({ season: 1, episode: 2 });
      expect((await mark([byNumber(3)])).ok()).toBeTruthy();
      const open = await viewer.page.request.get('/api/reviews/' + saved.id).then((r) => r.json());
      expect(open.withheld).toBeNull();
      expect(open.body).toContain(secret);

      // Community: channels cannot carry marks; posts can, per linked series.
      const slug = 'e2e_' + randomBytes(4).toString('hex');
      expect(
        (
          await author.page.request.post('/api/community/channels', {
            headers: author.headers,
            data: {
              slug,
              name: 'Spoiler-Test',
              reference: { kind: 'media', id: show.id, until: { season: 1, episode: 1 } },
            },
          })
        ).status(),
      ).toBe(400);
      expect(
        (
          await author.page.request.post('/api/community/channels', {
            headers: author.headers,
            data: { slug, name: 'Spoiler-Test' },
          })
        ).ok(),
      ).toBeTruthy();
      const threadSecret = 'Finale-' + randomBytes(3).toString('hex');
      const post = await author.page.request
        .post('/api/community/posts', {
          headers: author.headers,
          data: {
            community: slug,
            title: 'Was für ein Ende: ' + threadSecret,
            body: 'Hey @' + viewer.username + ', ' + threadSecret + ' hat mich umgehauen.',
            references: [{ kind: 'media', id: show.id, until: { season: 1, episode: 7 } }],
          },
        })
        .then((r) => r.json());
      expect(post.withheld).toEqual([]);
      expect(post.references[0].until).toEqual({ season: 1, episode: 7 });
      await author.page.request.post('/api/community/posts/' + post.id + '/comments', {
        headers: author.headers,
        data: { body: 'Und dann ' + threadSecret + '!' },
      });

      const feedText = await viewer.page.request
        .get('/api/community/posts?community=' + slug)
        .then((r) => r.text());
      expect(feedText).not.toContain(threadSecret);
      const feedItem = JSON.parse(feedText).items[0];
      expect(feedItem.withheld[0]).toMatchObject({
        until: { season: 1, episode: 7 },
        progress: { season: 1, episode: 5 },
      });
      const detailText = await viewer.page.request
        .get('/api/community/posts/' + post.id)
        .then((r) => r.text());
      expect(detailText).not.toContain(threadSecret);
      expect(
        await viewer.page.request
          .get('/api/community/posts/' + post.id + '/comments')
          .then((r) => r.json()),
      ).toMatchObject({ items: [], withheld: true });

      // The mention notice leaves the thread title out as well.
      const notices = await viewer.page.request.get('/api/me/notifications').then((r) => r.json());
      const mention = notices.items.find(
        (item: { type: string; target: { postId: string } | null }) =>
          item.type === 'MENTION' && item.target?.postId === post.id,
      );
      expect(mention.target).toMatchObject({ title: '', withheld: true });

      // Browser: the wall in the feed and the thread, revealing on purpose.
      await viewer.page.goto('/community/c/' + slug);
      await expect(viewer.page.locator('.post-card.is-withheld')).toContainText(
        'Beitrag mit Spoilern bis S01E07',
      );
      await viewer.page.screenshot({ path: 'test-results/spoiler-feed.png' });
      await viewer.page.goto('/community/c/' + slug + '/' + post.id);
      const threadWall = viewer.page.locator('.thread-post .spoiler-wall');
      await expect(threadWall).toContainText('Setzt S01E07 von');
      await expect(threadWall).toContainText('Du bist bei S01E05.');
      await expect(viewer.page.locator('#main')).not.toContainText(threadSecret);
      await viewer.page.screenshot({ path: 'test-results/spoiler-thread.png' });
      await threadWall.getByRole('button', { name: 'Trotzdem anzeigen' }).click();
      await expect(viewer.page.locator('.thread-title')).toContainText(threadSecret);
      await expect(viewer.page.locator('.comment-tree')).toContainText(threadSecret);

      // Personal episode shield: unseen episodes of own series lose title, text and still.
      expect(
        (
          await viewer.page.request.patch('/api/me/preferences', {
            headers: viewer.headers,
            data: { episodeShield: true },
          })
        ).ok(),
      ).toBeTruthy();
      const shielded = await viewer.page.request
        .get('/api/catalog/' + show.id + '/seasons/1')
        .then((r) => r.json());
      const six = shielded.episodes.find((episode: { number: number }) => episode.number === 6);
      const one = shielded.episodes.find((episode: { number: number }) => episode.number === 1);
      expect(six).toMatchObject({ title: '', overview: '', stillPath: null, shielded: true });
      expect(one.shielded).toBe(false);
      expect(one.title).toBe(episodes[0]!.title);
      const revealedSeason = await viewer.page.request
        .get('/api/catalog/' + show.id + '/seasons/1?reveal=1')
        .then((r) => r.json());
      expect(
        revealedSeason.episodes.find((episode: { number: number }) => episode.number === 6)
          .shielded,
      ).toBe(false);
      // Other people and guests are unaffected.
      const guestSeason = await request
        .get('/api/catalog/' + show.id + '/seasons/1')
        .then((r) => r.json());
      expect(guestSeason.episodes[5].title).not.toBe('');

      await viewer.page.goto('/media/' + show.id + '?tab=episodes');
      const shieldedRow = viewer.page.locator('.episode.is-shielded').first();
      await expect(shieldedRow).toContainText('Folge 6');
      await shieldedRow.scrollIntoViewIfNeeded();
      await viewer.page.screenshot({ path: 'test-results/spoiler-shield-season.png' });
      await viewer.page.getByRole('button', { name: 'Alle Titel dieser Staffel anzeigen' }).click();
      await expect(viewer.page.locator('.episode.is-shielded')).toHaveCount(0);

      // Strict spoiler mode: trailers, cast and seasons not started are hidden as well.
      const plainDetail = await viewer.page.request
        .get('/api/catalog/' + show.id)
        .then((r) => r.json());
      expect(plainDetail.spoilerHidden).toBeUndefined();
      expect(
        (
          await viewer.page.request.patch('/api/me/preferences', {
            headers: viewer.headers,
            data: { strictSpoilers: true },
          })
        ).ok(),
      ).toBeTruthy();
      const strictDetail = await viewer.page.request
        .get('/api/catalog/' + show.id)
        .then((r) => r.json());
      expect(strictDetail.spoilerHidden).toEqual(expect.arrayContaining(['cast']));
      expect(strictDetail.cast).toEqual([]);
      expect(strictDetail.videos).toEqual([]);
      expect(strictDetail.trailer).toBeNull();
      const laterSeason = strictDetail.seasons.find(
        (season: { number: number }) => season.number === 2,
      );
      expect(laterSeason).toMatchObject({ overview: '', posterPath: null });
      const strictSeason = await viewer.page.request
        .get('/api/catalog/' + show.id + '/seasons/2')
        .then((r) => r.json());
      expect(strictSeason).toMatchObject({ overview: '', posterPath: null });
      const revealedDetail = await viewer.page.request
        .get('/api/catalog/' + show.id + '?reveal=1')
        .then((r) => r.json());
      expect(revealedDetail.spoilerHidden).toBeUndefined();
      expect(revealedDetail.cast.length).toBeGreaterThan(0);
      const guestDetail = await request.get('/api/catalog/' + show.id).then((r) => r.json());
      expect(guestDetail.cast.length).toBeGreaterThan(0);

      await viewer.page.goto('/media/' + show.id);
      const strictNotice = viewer.page.locator('.strict-spoiler-notice');
      await expect(strictNotice).toContainText('Strenger Spoiler-Modus');
      await viewer.page.screenshot({ path: 'test-results/spoiler-strict-detail.png' });
      await strictNotice.getByRole('button', { name: 'Für diesen Besuch aufdecken' }).click();
      await expect(strictNotice).toHaveCount(0);

      await viewer.page.goto('/settings?section=lists');
      const setting = viewer.page.locator('section[aria-labelledby="episode-shield-title"]');
      await expect(
        setting.getByRole('switch', { name: 'Ungesehene Folgen verbergen' }),
      ).toBeChecked();
      await expect(setting.getByRole('switch', { name: 'Streng verbergen' })).toBeChecked();
      await setting.scrollIntoViewIfNeeded();
      await viewer.page.screenshot({ path: 'test-results/spoiler-shield-setting.png' });
      expect(errors).toEqual([]);
    } finally {
      await author.context.close();
      await viewer.context.close();
    }
  },
);
