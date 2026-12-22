import { publishFixtureProfile, test, expect, type BrowserContext } from './fixtures';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { publicPrivacy } from '../../packages/contracts/src/index.js';
import { unzipSync, strFromU8 } from '../../apps/worker/node_modules/fflate/esm/index.mjs';

const origin = process.env.APP_ORIGIN ?? 'http://localhost:4180';
const identity = process.env.IDENTITY_ORIGIN ?? 'http://localhost:4181';
const subjects: string[] = [];
const contexts: BrowserContext[] = [];
test.use({ actionTimeout: 15000 });
let adminToken = '';
test.beforeAll(async () => {
  // The foundation suite uses the same address for real OIDC logins. Give this file its own
  // rate-limit window; keep the production authentication limits unchanged.
  test.setTimeout(90000);
  await new Promise((resolve) => setTimeout(resolve, 61000));
});
test.afterAll(async ({ request }) => {
  for (const context of contexts) await context.close();
  const fixtureDir = test.info().project.outputDir;
  await mkdir(fixtureDir, { recursive: true });
  const fixturePath = join(fixtureDir, 'identity-subjects.json');
  const previous = JSON.parse(await readFile(fixturePath, 'utf8').catch(() => '[]')) as string[];
  await writeFile(fixturePath, JSON.stringify([...new Set([...previous, ...subjects])]));
  for (const id of subjects)
    await request.delete(identity + '/admin/realms/taleshelf/users/' + id, {
      headers: { Authorization: 'Bearer ' + adminToken },
    });
});

test(
  'reviews: editor, privacy, network groups, interactions, moderation and deletion',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(300000);
    if (!['localhost', '127.0.0.1'].includes(new URL(identity).hostname))
      throw new Error('Local fixtures only.');
    const catalog = await (await request.get('/api/catalog?type=MOVIE&list=popular')).json();
    test.skip(!catalog.configured || !catalog.items.length, 'TMDB not configured');
    const media = catalog.items[0];
    const token = await request.post(identity + '/realms/master/protocol/openid-connect/token', {
      form: {
        client_id: 'admin-cli',
        grant_type: 'password',
        username: process.env.KEYCLOAK_ADMIN ?? '',
        password: process.env.KEYCLOAK_ADMIN_PASSWORD ?? '',
      },
    });
    expect(token.ok()).toBe(true);
    adminToken = (await token.json()).access_token;
    const admin = { Authorization: 'Bearer ' + adminToken };
    async function member(prefix: string, moderator = false) {
      const username = prefix + randomBytes(5).toString('hex');
      const password = randomBytes(24).toString('hex');
      const created = await request.post(identity + '/admin/realms/taleshelf/users', {
        headers: admin,
        data: {
          username,
          email: username + '@example.test',
          emailVerified: true,
          enabled: true,
          credentials: [{ type: 'password', value: password, temporary: false }],
        },
      });
      expect(created.status()).toBe(201);
      const subject = created.headers().location!.split('/').at(-1)!;
      subjects.push(subject);
      if (moderator) {
        const role = await request.get(identity + '/admin/realms/taleshelf/roles/moderator', {
          headers: admin,
        });
        expect(role.ok()).toBe(true);
        expect(
          (
            await request.post(
              identity + '/admin/realms/taleshelf/users/' + subject + '/role-mappings/realm',
              { headers: admin, data: [await role.json()] },
            )
          ).ok(),
        ).toBe(true);
      }
      const context = await browser.newContext({
        baseURL: origin,
        locale: 'de-DE',
        timezoneId: 'Europe/Berlin',
        viewport: { width: 1440, height: 1000 },
        reducedMotion: 'reduce',
      });
      await context.addInitScript(() => localStorage.setItem('taleshelf-theme', 'dark'));
      contexts.push(context);
      const page = await context.newPage();
      for (let attempt = 0; attempt < 3; attempt++) {
        const response = await page.goto('/api/auth/login?returnTo=/settings');
        if (response?.status() !== 429) break;
        // Other local suites share the address. Honor the real server window rather than
        // resetting Redis or weakening production authentication limits for a test.
        if (attempt === 2) throw new Error('Local authentication rate limit remained busy.');
        await new Promise((resolve) => setTimeout(resolve, 61000));
      }
      await page.locator('#username').fill(username);
      await page.locator('#password').fill(password);
      await page.locator('#kc-login').click();
      await expect(page).toHaveURL(origin + '/settings');
      const session = await (await page.request.get('/api/auth/session')).json();
      return {
        page,
        username,
        headers: { Origin: origin, 'x-csrf-token': session.csrfToken as string },
      };
    }
    const owner = await member('review_a_');
    const viewer = await member('review_b_');
    const mod = await member('review_m_', true);
    await Promise.all([owner, viewer, mod].map(publishFixtureProfile));
    // The account zone persists independently of the device zone and follows the UI language.
    await viewer.page.goto('/settings?section=appearance');
    const zoneButton = viewer.page.getByRole('button', { name: 'Zeitzone', exact: true });
    await zoneButton.click();
    await viewer.page
      .getByRole('searchbox', { name: 'Zeitzone oder Stadt suchen …' })
      .fill('Los Angeles');
    await viewer.page.getByRole('radio', { name: /America\/Los Angeles/ }).click();
    await expect(zoneButton).toContainText('America/Los Angeles');
    await expect(viewer.page.getByRole('dialog', { name: 'Zeitzone', exact: true })).toBeHidden();
    await viewer.page.reload();
    await expect(zoneButton).toContainText('America/Los Angeles');
    expect((await (await viewer.page.request.get('/api/auth/session')).json()).user.timezone).toBe(
      'America/Los_Angeles',
    );
    await viewer.page.getByRole('button', { name: 'Zeitzone dieses Geräts übernehmen' }).click();
    await expect(zoneButton).toContainText('Europe/Berlin');
    await zoneButton.click();
    await viewer.page
      .getByRole('searchbox', { name: 'Zeitzone oder Stadt suchen …' })
      .fill('Los Angeles');
    await viewer.page.getByRole('radio', { name: /America\/Los Angeles/ }).click();
    await expect(zoneButton).toContainText('America/Los Angeles');
    expect(
      (
        await viewer.page.request.patch('/api/me/preferences', {
          headers: viewer.headers,
          data: { timezone: 'Mars/Olympus' },
        })
      ).status(),
    ).toBe(400);
    await viewer.page.getByRole('radio', { name: 'EN English' }).click();
    await expect(
      viewer.page.getByRole('heading', { name: 'Time zone', exact: true }),
    ).toBeVisible();
    await expect(viewer.page.getByRole('button', { name: 'Time zone', exact: true })).toContainText(
      'Pacific Time',
    );
    await viewer.page.getByRole('radio', { name: 'DE Deutsch' }).click();
    await viewer.page.screenshot({
      path: test.info().outputPath('timezone-settings-desktop.png'),
      fullPage: true,
    });
    await viewer.page.setViewportSize({ width: 390, height: 844 });
    await zoneButton.scrollIntoViewIfNeeded();
    await zoneButton.click();
    await viewer.page.getByRole('searchbox', { name: 'Zeitzone oder Stadt suchen …' }).fill('UTC');
    await expect(viewer.page.getByRole('radio', { name: /· UTC/ })).toBeVisible();
    await viewer.page.screenshot({ path: test.info().outputPath('timezone-settings-mobile.png') });
    await viewer.page.keyboard.press('Escape');
    await viewer.page.setViewportSize({ width: 1440, height: 1000 });
    const timestamp = (value: string, timezone: string) =>
      new Intl.DateTimeFormat('de-DE', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZoneName: 'short',
        timeZone: timezone,
      }).format(new Date(value));
    const me = '/api/reviews/mine/' + media.id;
    const profile = '/api/users/' + owner.username;
    const network = '/api/reviews/network/' + media.id;
    const body =
      'Eine sorgfältig erzählte Geschichte mit präziser Bildsprache und überzeugenden Figuren. SPOILER_TEST Das Ende verändert den Blick auf die gesamte Handlung. '.repeat(
        8,
      ) + 'LAZY_FULL_TEXT_END';
    // Protected writes and moderation boundaries.
    expect((await request.put(me, { data: { title: 'forged' } })).status()).toBe(401);
    expect(
      (await owner.page.request.put(me, { headers: { Origin: origin }, data: {} })).status(),
    ).toBe(403);
    expect((await viewer.page.request.get('/api/moderation/reports')).status()).toBe(403);
    // Write a draft in the actual editor; drafts do not leak over lists or direct links.
    await owner.page.route('**/api/me/trakt', (route) =>
      route.fulfill({ json: { connected: true } }),
    );
    await owner.page.route('**/api/me/trakt/reviews/' + media.id, (route) => {
      expect(route.request().method()).toBe('GET');
      return route.fulfill({
        json: {
          snapshot: 'a'.repeat(64),
          items: [
            {
              id: '42',
              body: 'A separate Trakt review.',
              spoiler: false,
              createdAt: '2026-01-01T10:00:00Z',
            },
          ],
        },
      });
    });
    await owner.page.goto('/media/' + media.id + '?tab=reviews');
    await owner.page.getByRole('button', { name: 'Rezension schreiben', exact: true }).click();
    const compare = owner.page.getByRole('button', {
      name: 'Eigene Trakt-Rezensionen vergleichen',
      exact: true,
    });
    await compare.click();
    await compare.click();
    await owner.page.getByRole('menuitemradio', { name: /A separate Trakt review/ }).click();
    await owner.page
      .getByRole('button', { name: 'Stand von Trakt übernehmen', exact: true })
      .click();
    await expect(owner.page.getByLabel('Deine Rezension', { exact: true })).toHaveValue(
      'A separate Trakt review.',
    );
    await owner.page.getByLabel('Überschrift', { exact: true }).fill('REVIEW_SPOILER_HEAD');
    await owner.page.getByLabel('Deine Rezension', { exact: true }).fill(body);
    await owner.page.getByLabel('Enthält Spoiler', { exact: true }).check();
    await expect(
      owner.page
        .getByRole('radiogroup', { name: 'Sichtbarkeit' })
        .getByRole('radio', { name: 'Öffentlich' }),
    ).toBeChecked();
    await owner.page.getByLabel('Bewertung', { exact: true }).fill('87');
    await owner.page.getByRole('button', { name: 'Entwurf speichern', exact: true }).click();
    await expect(owner.page.getByRole('dialog')).toBeHidden();
    let review = await (await owner.page.request.get(me)).json();
    const id = review.id as string;
    expect(review.rating).toBe(87);
    const scoreOnly = await (await owner.page.request.get('/api/library/' + media.id)).json();
    expect(scoreOnly).toMatchObject({
      status: null,
      rating: 87,
      favorite: false,
      // New entries start public; the profile and library settings still limit them.
      visibility: 'PUBLIC',
    });
    const path = '/api/reviews/' + id;
    expect(review.published).toBe(false);
    expect((await request.get(path)).status()).toBe(404);
    expect(
      (await (await request.get('/api/reviews?mediaId=' + media.id)).json()).items.some(
        (r: { id: string }) => r.id === id,
      ),
    ).toBe(false);
    // Publication creates one stable review and unlocks the reviewer milestone.
    expect(
      (
        await owner.page.request.put('/api/library/' + media.id, {
          headers: owner.headers,
          data: { status: null, rating: 87, visibility: 'PUBLIC' },
        })
      ).ok(),
    ).toBe(true);
    await owner.page.getByRole('button', { name: 'Rezension bearbeiten', exact: true }).click();
    await owner.page.getByRole('button', { name: 'Veröffentlichen', exact: true }).click();
    await expect(owner.page.getByRole('dialog')).toBeHidden();
    review = await (await request.get(path)).json();
    expect(review.id).toBe(id);
    expect(review.publishedAt).toBeTruthy();
    const milestone = await (await owner.page.request.get(profile + '/milestones')).json();
    expect(
      milestone.tracks.find((track: { category: string }) => track.category === 'reviews'),
    ).toMatchObject({ planned: false, value: 1 });
    await viewer.page.goto('/reviews/' + id);
    await expect(
      viewer.page.locator('time[datetime="' + review.publishedAt + '"]').first(),
    ).toHaveText(timestamp(review.publishedAt, 'America/Los_Angeles'));
    await expect(viewer.page.getByText('REVIEW_SPOILER_HEAD', { exact: true })).toHaveCount(0);
    await expect(viewer.page.getByText(body, { exact: true })).toHaveCount(0);
    await viewer.page.getByRole('button', { name: 'Spoiler anzeigen', exact: true }).click();
    await expect(viewer.page.getByText(body, { exact: true })).toBeVisible();
    await viewer.page.getByRole('button', { name: /^Gefällt mir/ }).click();
    await expect(viewer.page.getByRole('button', { name: /^Gefällt mir/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // Idempotent likes, own-like and ownership protections.
    expect(
      (await viewer.page.request.put(path + '/like', { headers: viewer.headers })).status(),
    ).toBe(204);
    expect((await (await viewer.page.request.get(path)).json()).likes).toBe(1);
    expect(
      (await owner.page.request.put(path + '/like', { headers: owner.headers })).status(),
    ).toBe(400);
    expect((await viewer.page.request.delete(path, { headers: viewer.headers })).status()).toBe(
      404,
    );
    await viewer.page
      .getByLabel('Kommentar schreiben', { exact: true })
      .fill('COMMENT_SPOILER_TEST');
    await viewer.page.getByLabel('Enthält Spoiler', { exact: true }).check();
    await viewer.page.getByRole('button', { name: 'Kommentar senden', exact: true }).click();
    await expect(viewer.page.getByText('COMMENT_SPOILER_TEST', { exact: true })).toHaveCount(0);
    const comments = await (await viewer.page.request.get(path + '/comments')).json();
    const commentId = comments.items[0].id;
    expect(
      (
        await owner.page.request.put(path + '/comments/' + commentId, {
          headers: owner.headers,
          data: { body: 'forged' },
        })
      ).status(),
    ).toBe(404);
    expect(
      (
        await viewer.page.request.put(path + '/comments/' + commentId, {
          headers: viewer.headers,
          data: { body: '<script>window.__review_xss=1</script> Edited comment', spoiler: false },
        })
      ).status(),
    ).toBe(204);
    await viewer.page.reload();
    await expect(
      viewer.page.locator('time[datetime="' + comments.items[0].createdAt + '"]'),
    ).toHaveText(timestamp(comments.items[0].createdAt, 'America/Los_Angeles'));
    await expect(
      viewer.page.getByText('<script>window.__review_xss=1</script> Edited comment', {
        exact: true,
      }),
    ).toBeVisible();
    expect(await viewer.page.evaluate(() => '__review_xss' in window)).toBe(false);
    // No comment or full-text requests until explicitly expanding an overview card.
    const top = await mod.page.request
      .post(path + '/comments', { headers: mod.headers, data: { body: 'TOP_UPVOTED_COMMENT' } })
      .then((r) => r.json());
    const newest = await owner.page.request
      .post(path + '/comments', { headers: owner.headers, data: { body: 'NEWEST_COMMENT' } })
      .then((r) => r.json());
    const votePath = path + '/comments/' + top.id + '/vote';
    expect((await request.put(votePath)).status()).toBe(401);
    expect((await owner.page.request.put(votePath, { headers: { Origin: origin } })).status()).toBe(
      403,
    );
    for (const person of [owner, viewer])
      expect((await person.page.request.put(votePath, { headers: person.headers })).status()).toBe(
        204,
      );
    expect((await viewer.page.request.put(votePath, { headers: viewer.headers })).status()).toBe(
      204,
    );
    expect(
      (
        await viewer.page.request.put(path + '/comments/' + commentId + '/vote', {
          headers: viewer.headers,
        })
      ).status(),
    ).toBe(400);
    const overviewLoads: { pathname: string; params: URLSearchParams }[] = [];
    viewer.page.on('request', (req) => {
      const url = new URL(req.url());
      if (req.method() === 'GET' && (url.pathname === path || url.pathname === path + '/comments'))
        overviewLoads.push({ pathname: url.pathname, params: url.searchParams });
    });
    await viewer.page.goto('/media/' + media.id + '?tab=reviews');
    const card = viewer.page.locator('#review-' + id);
    await expect(
      card.getByRole('button', { name: 'Kommentare anzeigen', exact: true }),
    ).toBeVisible();
    expect(overviewLoads).toHaveLength(0);
    const excerpt = await (await request.get('/api/reviews?mediaId=' + media.id)).json();
    expect(excerpt.items.find((item: { id: string }) => item.id === id)).toMatchObject({
      bodyTruncated: true,
    });
    expect(
      excerpt.items.find((item: { id: string }) => item.id === id).body.length,
    ).toBeLessThanOrEqual(600);
    await card.getByRole('button', { name: 'Spoiler anzeigen', exact: true }).click();
    await expect(card.getByText('LAZY_FULL_TEXT_END', { exact: false })).toHaveCount(0);
    expect(overviewLoads).toHaveLength(0);
    await card.getByRole('button', { name: 'Mehr lesen', exact: true }).click();
    await expect(card.getByText(body, { exact: true })).toBeVisible();
    await expect(card.getByText('TOP_UPVOTED_COMMENT', { exact: true })).toBeVisible();
    await expect(card.locator('.review-comment')).toHaveCount(1);
    expect(overviewLoads.filter((load) => load.pathname === path)).toHaveLength(1);
    expect(overviewLoads.filter((load) => load.pathname === path + '/comments')).toHaveLength(1);
    expect(
      overviewLoads.find((load) => load.pathname === path + '/comments')!.params.get('limit'),
    ).toBe('1');
    expect(overviewLoads.some((load) => load.params.has('parentId'))).toBe(false);
    const topCard = card.locator('#comment-' + top.id);
    await expect(topCard.getByRole('button', { name: 'Upvote entfernen', exact: true })).toHaveText(
      '2',
    );
    await topCard.getByRole('button', { name: 'Upvote entfernen', exact: true }).click();
    await expect(
      topCard.getByRole('button', { name: 'Kommentar upvoten', exact: true }),
    ).toHaveText('1');
    await topCard.getByRole('button', { name: 'Kommentar upvoten', exact: true }).click();
    await expect(topCard.getByRole('button', { name: 'Upvote entfernen', exact: true })).toHaveText(
      '2',
    );
    await card.getByRole('button', { name: 'Mehr Kommentare laden', exact: true }).click();
    await expect(card.locator('.review-comment')).toHaveCount(3);
    expect(
      overviewLoads.some((load) => load.params.has('cursor') && load.params.get('limit') === '10'),
    ).toBe(true);
    await card.getByRole('button', { name: 'Kommentare sortieren', exact: true }).click();
    await viewer.page.getByRole('menuitemradio', { name: 'Neueste zuerst', exact: true }).click();
    await expect(card.locator('.review-comment')).toHaveCount(1);
    await expect(card.locator('#comment-' + newest.id)).toBeVisible();
    await card.getByRole('button', { name: 'Kommentare sortieren', exact: true }).click();
    await viewer.page.getByRole('menuitemradio', { name: 'Meiste Upvotes', exact: true }).click();
    await topCard.getByRole('button', { name: 'Antworten', exact: true }).click();
    await topCard
      .getByLabel('Antwort auf ' + mod.username, { exact: true })
      .fill('INLINE_REPLY_TEST');
    await topCard
      .locator('.review-reply-editor')
      .getByRole('button', { name: 'Kommentar senden', exact: true })
      .click();
    await expect(topCard.getByText('INLINE_REPLY_TEST', { exact: true })).toBeVisible();
    await expect(viewer.page).toHaveURL(
      new RegExp('/(movies|shows)/' + media.id.slice(0, 8) + '(-[a-z0-9-]+)?[?]tab=reviews$'),
    );
    await viewer.page.screenshot({
      path: test.info().outputPath('reviews-inline-desktop.png'),
      fullPage: true,
      animations: 'disabled',
    });
    await viewer.page.setViewportSize({ width: 390, height: 844 });
    await viewer.page.screenshot({
      path: test.info().outputPath('reviews-inline-mobile.png'),
      fullPage: true,
      animations: 'disabled',
    });
    expect(
      await viewer.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await viewer.page.setViewportSize({ width: 1440, height: 1000 });
    await expect(card.getByRole('link', { name: 'Rezension lesen', exact: true })).toHaveAttribute(
      'href',
      '/reviews/' + id,
    );
    // A shared rating updates in both directions, without storing a second review score.
    await owner.page.request.patch('/api/library/' + media.id, {
      headers: owner.headers,
      data: { rating: 66 },
    });
    expect((await (await request.get(path)).json()).rating).toBe(66);
    await owner.page.goto('/media/' + media.id + '?tab=reviews');
    await owner.page.getByRole('button', { name: 'Rezension bearbeiten', exact: true }).click();
    await expect(owner.page.getByLabel('Bewertung', { exact: true })).toHaveValue('66');
    await owner.page.getByLabel('Bewertung', { exact: true }).fill('87');
    await owner.page.getByRole('button', { name: 'Veröffentlichen', exact: true }).click();
    await expect(owner.page.getByRole('dialog')).toBeHidden();
    expect((await (await owner.page.request.get('/api/library/' + media.id)).json()).rating).toBe(
      87,
    );
    // Ranking and filtering apply before pagination and use the shared title score.
    const others = [];
    for (const [person, rating] of [
      [mod, 40],
      [viewer, 95],
    ] as const) {
      expect(
        (
          await person.page.request.put('/api/library/' + media.id, {
            headers: person.headers,
            data: { status: null, rating, visibility: 'PUBLIC' },
          })
        ).ok(),
      ).toBe(true);
      const result = await person.page.request.put(me, {
        headers: person.headers,
        data: { title: 'REVIEW_RANK_' + rating, body, rating, published: true },
      });
      expect(result.ok()).toBe(true);
      others.push(await result.json());
    }
    const ids = new Set([id, ...others.map((r) => r.id)]);
    const ranked = async (query = '') =>
      (await (await request.get('/api/reviews?mediaId=' + media.id + query)).json()).items.filter(
        (r: { id: string }) => ids.has(r.id),
      );
    expect((await ranked()).map((r: { id: string }) => r.id)[0]).toBe(id);
    expect((await ranked('&sort=newest'))[0].id).toBe(others[1].id);
    expect((await ranked('&sort=oldest'))[0].id).toBe(id);
    expect((await ranked('&sort=score_high'))[0].rating).toBe(95);
    expect((await ranked('&sort=score_low'))[0].rating).toBe(40);
    expect((await ranked('&minScore=85&maxScore=94')).map((r: { id: string }) => r.id)).toEqual([
      id,
    ]);
    expect((await request.get('/api/reviews?minScore=90&maxScore=30')).status()).toBe(400);
    await viewer.page.request.patch('/api/me/preferences', {
      headers: viewer.headers,
      data: { scoreFormat: 'POINT_5_DECIMAL' },
    });
    await viewer.page.goto('/media/' + media.id + '?tab=reviews');
    await viewer.page.getByRole('button', { name: 'Score von', exact: true }).click();
    await viewer.page.getByRole('menuitemradio', { name: '4,5 ★ / 5', exact: true }).click();
    await viewer.page.getByRole('button', { name: 'Score bis', exact: true }).click();
    await viewer.page.getByRole('menuitemradio', { name: '4,5 ★ / 5', exact: true }).click();
    await expect(viewer.page.locator('#review-' + id + ' .review-score')).toContainText('4,5');
    await expect(viewer.page.locator('#review-' + others[1].id)).toHaveCount(0);
    await viewer.page.getByRole('button', { name: 'Rezensionen sortieren', exact: true }).click();
    await viewer.page.getByRole('menuitemradio', { name: 'Neueste zuerst', exact: true }).click();
    await viewer.page.screenshot({
      path: test.info().outputPath('reviews-score-filters.png'),
      fullPage: true,
    });
    await viewer.page.request.patch('/api/me/preferences', {
      headers: viewer.headers,
      data: { scoreFormat: 'POINT_100' },
    });
    // Reply to a reply, preserve levels and redact blocked/deleted ancestors without losing replies.
    await viewer.page.goto('/reviews/' + id);
    const root = viewer.page.locator('#comment-' + commentId);
    await root.getByRole('button', { name: 'Antworten', exact: true }).click();
    await root.getByLabel('Antwort auf ' + viewer.username, { exact: true }).fill('CHILD_REPLY');
    const replySaved = viewer.page.waitForResponse(
      (response) =>
        response.url().endsWith(path + '/comments') && response.request().method() === 'POST',
    );
    await root
      .locator('.review-reply-editor')
      .getByRole('button', { name: 'Kommentar senden', exact: true })
      .click();
    expect((await replySaved).ok()).toBe(true);
    await expect(
      root.locator('.review-replies').getByText('CHILD_REPLY', { exact: true }),
    ).toBeVisible();
    const children = await (
      await viewer.page.request.get(path + '/comments?parentId=' + commentId)
    ).json();
    const childId = children.items[0].id;
    const grand = await mod.page.request
      .post(path + '/comments', {
        headers: mod.headers,
        data: { body: 'GRAND_REPLY', parentId: childId },
      })
      .then((r) => r.json());
    await owner.page.request.post(path + '/comments', {
      headers: owner.headers,
      data: { body: 'GREAT_GRAND_REPLY', parentId: grand.id },
    });
    await viewer.page.reload();
    await viewer.page
      .locator('#comment-' + childId)
      .getByRole('button', { name: '1 Antwort', exact: true })
      .click();
    await expect(viewer.page.getByText('GRAND_REPLY', { exact: true })).toBeVisible();
    await viewer.page
      .locator('#comment-' + grand.id)
      .getByRole('button', { name: '1 Antwort', exact: true })
      .click();
    await expect(viewer.page.getByText('GREAT_GRAND_REPLY', { exact: true })).toBeVisible();
    await viewer.page.screenshot({
      path: test.info().outputPath('reviews-thread-desktop.png'),
      fullPage: true,
    });
    await viewer.page.setViewportSize({ width: 390, height: 844 });
    await viewer.page.screenshot({
      path: test.info().outputPath('reviews-thread-mobile.png'),
      fullPage: true,
      animations: 'disabled',
    });
    expect(
      await viewer.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await viewer.page.setViewportSize({ width: 1440, height: 1000 });
    expect(
      (
        await viewer.page.request.post('/api/reviews/' + others[1].id + '/comments', {
          headers: viewer.headers,
          data: { body: 'Wrong parent', parentId: commentId },
        })
      ).status(),
    ).toBe(404);
    await viewer.page.request.put('/api/users/' + mod.username + '/block', {
      headers: viewer.headers,
    });
    const redactedGrand = await (
      await viewer.page.request.get(path + '/comments?parentId=' + childId)
    ).json();
    expect(redactedGrand.items[0]).toMatchObject({
      id: grand.id,
      body: '',
      author: null,
      unavailable: true,
      replies: 1,
    });
    await viewer.page.request.delete(path + '/comments/' + commentId, { headers: viewer.headers });
    const roots = await (await viewer.page.request.get(path + '/comments')).json();
    expect(roots.items.find((r: { id: string }) => r.id === commentId)).toMatchObject({
      author: null,
      body: '',
      unavailable: true,
      replies: 1,
    });
    expect(
      (await (await viewer.page.request.get(path + '/comments?parentId=' + commentId)).json())
        .items[0].id,
    ).toBe(childId);
    await viewer.page.request.delete('/api/users/' + mod.username + '/block', {
      headers: viewer.headers,
    });
    // Following never grants friends-only access; accepting a request moves one person to Friends.
    expect(
      (
        await owner.page.request.put('/api/library/' + media.id, {
          headers: owner.headers,
          data: { status: 'COMPLETED', rating: 87, visibility: 'PUBLIC' },
        })
      ).ok(),
    ).toBe(true);
    expect(
      (await viewer.page.request.put(profile + '/follow', { headers: viewer.headers })).status(),
    ).toBe(204);
    const entries = async (scope: string) =>
      (await (await viewer.page.request.get(network + '?scope=' + scope)).json()).items;
    expect(
      (await entries('following')).find(
        (item: { user: { username: string } }) => item.user.username === owner.username,
      ),
    ).toMatchObject({ status: 'COMPLETED', rating: 87, reviewId: id });
    const saveReview = (data: object) =>
      owner.page.request.put(me, {
        headers: owner.headers,
        data: {
          title: 'REVIEW_SPOILER_HEAD',
          body,
          spoiler: true,
          visibility: 'PUBLIC',
          published: true,
          ...data,
        },
      });
    expect((await saveReview({ visibility: 'FOLLOWERS' })).ok()).toBe(true);
    expect((await viewer.page.request.get(path)).status()).toBe(404);
    expect(
      (
        await viewer.page.request.put(profile + '/friendship', { headers: viewer.headers })
      ).status(),
    ).toBe(204);
    expect((await viewer.page.request.get(path)).status()).toBe(404);
    expect(
      (
        await owner.page.request.patch('/api/users/' + viewer.username + '/friendship', {
          headers: owner.headers,
        })
      ).status(),
    ).toBe(204);
    expect((await viewer.page.request.get(path)).ok()).toBe(true);
    expect(
      (await entries('friends')).find(
        (item: { user: { username: string } }) => item.user.username === owner.username,
      ),
    ).toMatchObject({ rating: 87, reviewId: id });
    expect(
      (await entries('following')).some(
        (item: { user: { username: string } }) => item.user.username === owner.username,
      ),
    ).toBe(false);
    // Dynamic title and section privacy hide both the review and the network entry.
    expect(
      (
        await owner.page.request.put('/api/library/' + media.id, {
          headers: owner.headers,
          data: { status: 'COMPLETED', rating: 87, visibility: 'PRIVATE' },
        })
      ).ok(),
    ).toBe(true);
    expect((await viewer.page.request.get(path)).status()).toBe(404);
    expect(await entries('friends')).toEqual([]);
    expect(
      (
        await owner.page.request.delete('/api/library/' + media.id, { headers: owner.headers })
      ).status(),
    ).toBe(204);
    expect((await viewer.page.request.get(path)).status()).toBe(404);
    expect((await (await owner.page.request.get(me)).json()).visibility).toBe('PRIVATE');
    await owner.page.request.put('/api/library/' + media.id, {
      headers: owner.headers,
      data: { status: 'COMPLETED', rating: 87, visibility: 'PUBLIC' },
    });
    await saveReview({ visibility: 'FOLLOWERS' });
    await owner.page.request.patch('/api/me/preferences', {
      headers: owner.headers,
      data: { privacy: { ...publicPrivacy, library: 'PRIVATE' } },
    });
    expect((await viewer.page.request.get(path)).status()).toBe(404);
    expect(await entries('friends')).toEqual([]);
    const redacted = await (await viewer.page.request.get(profile + '/milestones')).json();
    expect(
      redacted.tracks.find((track: { category: string }) => track.category === 'reviews').value,
    ).toBe(0);
    await owner.page.request.patch('/api/me/preferences', {
      headers: owner.headers,
      data: { privacy: publicPrivacy },
    });
    await saveReview({ visibility: 'PUBLIC' });
    await viewer.page.goto('/media/' + media.id + '?tab=ratings');
    const friends = viewer.page.getByRole('region', { name: 'Freunde', exact: true });
    await expect(friends.getByRole('link', { name: owner.username, exact: true })).toBeVisible();
    await expect(friends.getByText('87 / 100', { exact: true })).toBeVisible();
    await viewer.page.screenshot({
      path: test.info().outputPath('reviews-network-desktop.png'),
      fullPage: true,
    });
    await viewer.page.setViewportSize({ width: 390, height: 844 });
    await viewer.page.screenshot({
      path: test.info().outputPath('reviews-network-mobile.png'),
      fullPage: true,
    });
    expect(
      await viewer.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await viewer.page.evaluate(() => {
      document.documentElement.dataset.theme = 'light';
    });
    await viewer.page.screenshot({
      path: test.info().outputPath('reviews-network-mobile-light.png'),
      fullPage: true,
    });
    await owner.page.goto('/media/' + media.id + '?tab=reviews');
    await owner.page.getByRole('button', { name: 'Rezension bearbeiten', exact: true }).click();
    await owner.page.screenshot({
      path: test.info().outputPath('reviews-editor-desktop.png'),
      fullPage: true,
    });
    await owner.page.setViewportSize({ width: 390, height: 844 });
    await owner.page.screenshot({
      path: test.info().outputPath('reviews-editor-mobile.png'),
      fullPage: true,
    });
    await owner.page.evaluate(() => {
      document.documentElement.dataset.theme = 'light';
    });
    await owner.page.screenshot({
      path: test.info().outputPath('reviews-editor-mobile-light.png'),
      fullPage: true,
    });
    await owner.page.getByRole('button', { name: 'Abbrechen', exact: true }).click();
    // Reporting and moderation hide the target across all public endpoints; editing cannot unhide it.
    expect(
      (
        await viewer.page.request.post(path + '/reports', {
          headers: viewer.headers,
          data: { reason: 'Fixture: spoiler without warning' },
        })
      ).status(),
    ).toBe(204);
    expect(
      (
        await viewer.page.request.post(path + '/reports', {
          headers: viewer.headers,
          data: { reason: 'Fixture: repeated report' },
        })
      ).status(),
    ).toBe(204);
    const reports = await (await mod.page.request.get('/api/moderation/reports')).json();
    expect(
      reports.items.filter((report: { reviewId: string }) => report.reviewId === id),
    ).toHaveLength(1);
    const reportId = reports.items.find(
      (report: { reviewId: string }) => report.reviewId === id,
    ).id;
    await mod.page.goto('/moderation');
    await expect(mod.page.getByText('Fixture: spoiler without warning')).toBeVisible();
    expect(
      (
        await mod.page.request.put('/api/moderation/reports/' + reportId, {
          headers: mod.headers,
          data: { action: 'hide' },
        })
      ).status(),
    ).toBe(204);
    expect((await request.get(path)).status()).toBe(404);
    await saveReview({ title: 'Edited after moderation' });
    expect((await request.get(path)).status()).toBe(404);
    expect((await (await owner.page.request.get(me)).json()).hidden).toBe(true);
    // Blocking removes network entries and access even for accepted friends.
    await owner.page.request.put('/api/users/' + viewer.username + '/block', {
      headers: owner.headers,
    });
    expect(await entries('friends')).toEqual([]);
    expect((await viewer.page.request.get(path + '/comments')).status()).toBe(404);
    const exportJob = await owner.page.request
      .post('/api/me/transfers/export', { headers: owner.headers, data: {} })
      .then((response) => response.json());
    await expect
      .poll(
        async () =>
          (
            await owner.page.request.get('/api/me/transfers').then((response) => response.json())
          ).items.find((item: { id: string }) => item.id === exportJob.id)?.status,
        { timeout: 30000 },
      )
      .toBe('COMPLETED');
    const exportResponse = await owner.page.request.get(
      '/api/me/transfers/' + exportJob.id + '/download',
    );
    const archive = unzipSync(await exportResponse.body());
    const exported = JSON.parse(strFromU8(archive['taleshelf.json']!)).data;
    expect(exported.Review.some((item: { id: string }) => item.id === id)).toBe(true);
    expect((await owner.page.request.delete(path, { headers: owner.headers })).status()).toBe(204);
    expect(await (await owner.page.request.get(me)).json()).toBeNull();
    expect((await request.get(path)).status()).toBe(404);
  },
);
