import {
  publishFixtureProfile,
  test,
  expect,
  type APIRequestContext,
  type Browser,
} from './fixtures';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const identityOrigin = process.env.IDENTITY_ORIGIN ?? 'http://localhost:4181';
const appOrigin = process.env.APP_ORIGIN ?? 'http://localhost:4180';
const password = randomBytes(24).toString('hex');
const subjects: string[] = [];
let adminToken = '';
let adminExpiresAt = 0;

async function adminHeaders(request: APIRequestContext) {
  if (Date.now() >= adminExpiresAt) {
    const token = await request.post(
      identityOrigin + '/realms/master/protocol/openid-connect/token',
      {
        form: {
          client_id: 'admin-cli',
          grant_type: 'password',
          username: process.env.KEYCLOAK_ADMIN ?? '',
          password: process.env.KEYCLOAK_ADMIN_PASSWORD ?? '',
        },
      },
    );
    expect(token.ok()).toBeTruthy();
    const payload = await token.json();
    adminToken = payload.access_token as string;
    adminExpiresAt = Date.now() + Math.max(1, Number(payload.expires_in) - 5) * 1000;
  }
  return { Authorization: 'Bearer ' + adminToken };
}
async function member(browser: Browser, request: APIRequestContext, prefix: string) {
  const name = prefix + randomBytes(5).toString('hex');
  const created = await request.post(identityOrigin + '/admin/realms/taleshelf/users', {
    headers: await adminHeaders(request),
    data: {
      username: name,
      email: name + '@example.test',
      emailVerified: true,
      enabled: true,
      credentials: [{ type: 'password', value: password, temporary: false }],
    },
  });
  expect(created.status()).toBe(201);
  subjects.push(created.headers().location!.split('/').at(-1)!);
  const context = await browser.newContext({ baseURL: appOrigin, locale: 'de-DE' });
  const page = await context.newPage();
  await page.goto('/api/auth/login?returnTo=/community');
  await page.locator('#username').fill(name);
  await page.locator('#password').fill(password);
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(appOrigin + '/community');
  const session = await page.request.get('/api/auth/session').then((r) => r.json());
  const headers = { Origin: appOrigin, 'x-csrf-token': session.csrfToken as string };
  return { context, page, headers, handle: session.user.username as string };
}

test.beforeAll(() => {
  if (!['localhost', '127.0.0.1'].includes(new URL(identityOrigin).hostname))
    throw new Error('E2E fixtures may only run against a local identity provider.');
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
    if (adminToken)
      await request.delete(identityOrigin + '/admin/realms/taleshelf/users/' + subject, {
        headers: await adminHeaders(request),
      });
});

test('community: channels, threads, nested replies, votes, reports, badges and blocking', async ({
  browser,
  request,
}) => {
  const ana = await member(browser, request, 'forum_a_');
  const ben = await member(browser, request, 'forum_b_');
  await Promise.all([ana, ben].map(publishFixtureProfile));
  const slug = 'e2e_' + randomBytes(4).toString('hex');
  try {
    // Visitors may read but not write.
    expect((await request.get('/api/community/posts')).ok()).toBeTruthy();
    expect(
      (await request.post('/api/community/channels', { data: { slug, name: 'Nope' } })).status(),
    ).toBe(401);

    // Ana founds a channel, optionally about a real title.
    const catalog = await ana.page.request
      .get('/api/catalog?type=MOVIE&list=popular')
      .then((r) => r.json());
    const movie = catalog.configured ? catalog.items[0] : null;
    const channel = await ana.page.request.post('/api/community/channels', {
      headers: ana.headers,
      data: {
        slug,
        name: 'E2E Kino',
        description: 'Testkanal',
        rules: '1. Freundlich bleiben',
        icon: 'rocket',
        ...(movie ? { reference: { kind: 'media', id: movie.id } } : {}),
      },
    });
    expect(channel.ok()).toBeTruthy();
    const created = await channel.json();
    expect(created.role).toBe('OWNER');
    expect(created.icon).toBe('rocket');
    expect(created.image).toBeNull();

    // Moderation sets a picture (raw bytes, validated); others may not, anyone may view it.
    const png = Buffer.from(
      await ana.page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 96;
        canvas.height = 96;
        canvas.getContext('2d')!.fillRect(0, 0, 96, 96);
        return canvas.toDataURL('image/png').split(',')[1]!;
      }),
      'base64',
    );
    const putImage = (who: typeof ana, body: Buffer, type = 'image/png') =>
      who.page.request.put('/api/community/channels/' + slug + '/image', {
        headers: { ...who.headers, 'content-type': type },
        data: body,
      });
    expect((await putImage(ben, png)).status()).toBe(403);
    expect((await putImage(ana, Buffer.from('not an image at all, just some text'))).status()).toBe(
      400,
    );
    const withImage = await putImage(ana, png);
    expect(withImage.ok()).toBeTruthy();
    const imageUrl = (await withImage.json()).image as string;
    expect(imageUrl.startsWith('/api/community/channels/' + slug + '/image?v=')).toBeTruthy();
    const served = await request.get(imageUrl);
    expect(served.status()).toBe(200);
    expect(served.headers()['content-type']).toBe('image/png');
    expect(served.headers()['cache-control']).toContain('immutable');
    await ana.page.goto('/community/c/' + slug);
    await expect(ana.page.locator('.channel-head .channel-icon img')).toBeVisible();
    const unset = await ana.page.request.delete('/api/community/channels/' + slug + '/image', {
      headers: ana.headers,
    });
    expect((await unset.json()).image).toBeNull();
    expect((await request.get(imageUrl)).status()).toBe(404);
    expect(
      (
        await ana.page.request.post('/api/community/channels', {
          headers: ana.headers,
          data: { slug, name: 'Doppelt' },
        })
      ).status(),
    ).toBe(400);
    expect(
      (
        await ana.page.request.post('/api/community/channels', {
          headers: ana.headers,
          data: { slug: 'admin', name: 'Reserviert' },
        })
      ).status(),
    ).toBe(400);

    // Ana writes a post through the form, linking the title in the text.
    await ana.page.goto('/community/submit?c=' + slug + (movie ? '&media=' + movie.id : ''));
    await ana.page
      .getByLabel('Titel', { exact: true })
      .fill('Welcher Film hat euch zuletzt überrascht?');
    await ana.page.locator('.flair-option', { hasText: 'Frage' }).click();
    await ana.page
      .getByRole('textbox', { name: 'Text' })
      .fill(
        'Bei mir war es **eindeutig** ' +
          (movie ? '[' + movie.title + '](/media/' + movie.id + ')' : 'ein Klassiker') +
          '. ||Das Ende!|| Was meinst du, @' +
          ben.handle +
          '?',
      );
    if (movie) await expect(ana.page.locator('.ref-picker .ref-chip')).toHaveCount(1);
    await ana.page.getByRole('button', { name: 'Umfrage hinzufügen' }).click();
    await ana.page.getByRole('textbox', { name: 'Antwort 1' }).fill('Arrival');
    await ana.page.getByRole('textbox', { name: 'Antwort 2' }).fill('Dune');
    await ana.page.getByRole('button', { name: 'Veröffentlichen' }).click();
    await expect(ana.page).toHaveURL(new RegExp('/community/c/' + slug + '/[0-9a-f-]{36}$'));
    const postId = ana.page.url().split('/').at(-1)!;
    await expect(ana.page.getByRole('heading', { name: /zuletzt überrascht/ })).toBeVisible();
    if (movie)
      await expect(ana.page.locator('.thread-text .md-mention.is-media')).toHaveText(movie.title);
    await expect(ana.page.locator('.thread-text .md-mention.is-u')).toHaveText(ben.handle);

    // Ben was mentioned; he votes in the poll and bookmarks the thread.
    const benMentions = await ben.page.request.get('/api/me/notifications').then((r) => r.json());
    expect(benMentions.items[0].type).toBe('MENTION');
    expect(benMentions.items[0].target.postId).toBe(postId);
    await ben.page.goto('/community/c/' + slug + '/' + postId);
    const poll = ben.page.locator('.thread-post .poll');
    await expect(poll).toContainText('Ergebnis nach deiner Stimme');
    await poll.getByRole('button', { name: /Dune/ }).click();
    await expect(poll.getByRole('button', { name: /Dune/ })).toContainText('100');
    await ben.page.locator('.thread-post').getByRole('button', { name: 'Speichern' }).click();
    await expect
      .poll(async () =>
        (
          await ben.page.request
            .get('/api/community/posts?feed=saved&sort=new')
            .then((r) => r.json())
        ).items.map((item: { id: string }) => item.id),
      )
      .toEqual([postId]);
    const anaPoll = await ana.page.request
      .get('/api/community/posts/' + postId)
      .then((r) => r.json());
    expect(anaPoll.poll.total).toBe(1);
    expect(anaPoll.poll.options.map((option: { votes: number }) => option.votes)).toEqual([0, 1]);
    const visitorPoll = await request.get('/api/community/posts/' + postId).then((r) => r.json());
    expect(visitorPoll.poll.options[0].votes).toBeNull();

    // Ben comments in the UI; Ana is notified about the reply.
    await ben.page
      .getByRole('textbox', { name: 'Was denkst du?' })
      .fill('Ganz klar Arrival.\nhttps://media.giphy.com/media/l0MYt5jPR6QX5pnqM/giphy.gif');
    await ben.page.getByRole('button', { name: 'Kommentieren' }).click();
    await expect(
      ben.page.locator('.comment-text', { hasText: 'Ganz klar Arrival.' }),
    ).toBeVisible();
    // Images on other servers wait for a click; "Always load" is remembered on this device.
    const comment = ben.page.locator('.comment-text').first();
    const loaded = comment.locator('.md-image, .md-image-failed');
    await expect(comment.locator('.md-gate')).toContainText('media.giphy.com');
    await expect(loaded).toHaveCount(0);
    await comment.getByRole('button', { name: 'Laden', exact: true }).click();
    await expect(loaded).toHaveCount(1);
    await ben.page.reload();
    await comment.getByRole('button', { name: 'Immer laden' }).click();
    await expect(loaded).toHaveCount(1);
    await ben.page.reload();
    await expect(loaded).toHaveCount(1);
    const comments = await ana.page.request
      .get('/api/community/posts/' + postId + '/comments')
      .then((r) => r.json());
    const benComment = comments.items[0];
    const anaFeed = await ana.page.request.get('/api/me/notifications').then((r) => r.json());
    expect(anaFeed.items[0].type).toBe('POST_REPLY');
    expect(anaFeed.items[0].target.postId).toBe(postId);

    // Limitless nesting: a long reply chain continues on its own view.
    let parentId = benComment.id as string;
    for (let depth = 0; depth < 10; depth++) {
      const who = depth % 2 ? ben : ana;
      const reply = await who.page.request.post('/api/community/posts/' + postId + '/comments', {
        headers: who.headers,
        data: { body: 'Ebene ' + (depth + 2), parentId },
      });
      expect(reply.ok()).toBeTruthy();
      parentId = (await reply.json()).id;
    }
    const benFeed = await ben.page.request.get('/api/me/notifications').then((r) => r.json());
    expect(benFeed.items.some((item: { type: string }) => item.type === 'COMMENT_REPLY')).toBe(
      true,
    );
    await ben.page.reload();
    await expect(ben.page.getByRole('link', { name: /Diesen Faden weiterlesen/ })).toBeVisible();
    await ben.page.getByRole('link', { name: /Diesen Faden weiterlesen/ }).click();
    await expect(ben.page.locator('.comment-text', { hasText: 'Ebene 11' })).toBeVisible();

    // Votes: one per person, never on own content.
    const vote = (who: typeof ana, value: number) =>
      who.page.request.put('/api/community/posts/' + postId + '/vote', {
        headers: who.headers,
        data: { value },
      });
    expect((await (await vote(ben, 1)).json()).score).toBe(1);
    expect((await (await vote(ben, 1)).json()).score).toBe(1);
    expect((await vote(ana, 1)).status()).toBe(400);
    expect(
      (
        await ana.page.request.put('/api/community/comments/' + benComment.id + '/vote', {
          headers: ana.headers,
          data: { value: 1 },
        })
      ).ok(),
    ).toBeTruthy();

    // Community badges count posts, comments and upvotes received.
    const badges = await ana.page.request
      .get('/api/users/' + ana.handle + '/milestones')
      .then((r) => r.json());
    const track = (category: string) =>
      badges.tracks.find((item: { category: string }) => item.category === category);
    expect(track('posts').value).toBe(1);
    expect(track('comments').value).toBe(5);
    expect(track('karma').value).toBe(1);

    // Reports reach the channel's moderation; removing hides the comment for everyone.
    expect(
      (
        await ben.page.request.post('/api/community/comments/' + benComment.id + '/report', {
          headers: ben.headers,
          data: { reason: 'Test' },
        })
      ).status(),
    ).toBe(400);
    const lastAna = comments.items[0].id as string;
    const anaReply = (
      await ana.page.request
        .get('/api/community/posts/' + postId + '/comments?sort=old')
        .then((r) => r.json())
    ).items.find((item: { body: string }) => item.body === 'Ebene 2');
    expect(lastAna).toBeTruthy();
    expect(
      (
        await ben.page.request.post('/api/community/comments/' + anaReply.id + '/report', {
          headers: ben.headers,
          data: { reason: 'Nur zum Testen gemeldet' },
        })
      ).status(),
    ).toBe(204);
    const queue = await ana.page.request.get('/api/community/reports').then((r) => r.json());
    expect(queue.items).toHaveLength(1);
    expect(
      (
        await ana.page.request.post('/api/community/reports/' + queue.items[0].id, {
          headers: ana.headers,
          data: { action: 'remove' },
        })
      ).status(),
    ).toBe(204);
    const afterRemoval = await ben.page.request
      .get('/api/community/posts/' + postId + '/comments')
      .then((r) => r.json());
    const removed = afterRemoval.items.find((item: { id: string }) => item.id === anaReply.id);
    expect(removed.state).toBe('REMOVED');
    expect(removed.body).toBe('');
    expect(
      (
        await ben.page.request.post('/api/community/posts/' + postId + '/moderation', {
          headers: ben.headers,
          data: { action: 'lock' },
        })
      ).status(),
    ).toBe(403);

    if (movie) {
      const about = await request
        .get('/api/community/posts?media=' + movie.id + '&sort=new')
        .then((r) => r.json());
      expect(about.items.some((item: { id: string }) => item.id === postId)).toBe(true);
    }

    // Blocking hides the other person's thread and stops replies both ways.
    await ben.page.request.put('/api/users/' + ana.handle + '/block', { headers: ben.headers });
    expect((await ben.page.request.get('/api/community/posts/' + postId)).status()).toBe(404);
    expect(
      (
        await ben.page.request.post('/api/community/posts/' + postId + '/comments', {
          headers: ben.headers,
          data: { body: 'Hallo?' },
        })
      ).status(),
    ).toBe(403);
    await ben.page.request.delete('/api/users/' + ana.handle + '/block', { headers: ben.headers });

    // The profile lists Ana's posts.
    await ana.page.goto('/u/' + ana.handle + '/community');
    await expect(ana.page.getByRole('link', { name: /zuletzt überrascht/ })).toBeVisible();

    // Only the founder dissolves the community, after typing its short name.
    const remove = (who: typeof ana, confirm: string) =>
      who.page.request.delete('/api/community/channels/' + slug, {
        headers: who.headers,
        data: { confirm },
      });
    expect((await remove(ben, slug)).status()).toBe(403);
    expect((await remove(ana, 'falsch')).status()).toBe(400);
    expect((await remove(ana, slug)).status()).toBe(204);
    expect((await request.get('/api/community/channels/' + slug)).status()).toBe(404);
    expect((await request.get('/api/community/posts/' + postId)).status()).toBe(404);
  } finally {
    // Never leave a test community behind, even after a failure.
    await ana.page.request
      .delete('/api/community/channels/' + slug, { headers: ana.headers, data: { confirm: slug } })
      .catch(() => undefined);
    await Promise.all([ana.context.close(), ben.context.close()]);
  }
});

test('community: official default communities are open to everyone', async ({
  browser,
  request,
}) => {
  const cleo = await member(browser, request, 'forum_c_');
  try {
    const channels = await request
      .get('/api/community/channels?sort=popular')
      .then((r) => r.json());
    const official = (channels.items as { slug: string; official: boolean }[])
      .filter((item) => item.official)
      .map((item) => item.slug);
    expect(official).toEqual(
      expect.arrayContaining(['general', 'recommendations', 'news', 'theories', 'feedback']),
    );

    // Without own memberships, a new post goes to "General" by default.
    await cleo.page.goto('/community/submit');
    await expect(cleo.page.getByText('c/general').first()).toBeVisible();

    // Names are translated; nobody can dissolve an official community.
    await cleo.page.goto('/community/c/general');
    await expect(cleo.page.getByRole('heading', { level: 1, name: /Allgemein/ })).toBeVisible();
    await expect(cleo.page.getByText('Offiziell').first()).toBeVisible();
    expect(
      (
        await cleo.page.request.delete('/api/community/channels/general', {
          headers: cleo.headers,
          data: { confirm: 'general' },
        })
      ).status(),
    ).toBe(403);

    // The feed switch stays on one line.
    await cleo.page.goto('/community');
    const feeds = cleo.page.locator('.forum-tabs');
    await expect(feeds).toBeVisible();
    const tops = await feeds
      .locator('button')
      .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().top));
    expect(new Set(tops.map(Math.round)).size).toBe(1);
    await cleo.page.locator('.forum-bar').screenshot({ path: 'test-results/forum-feeds.png' });
  } finally {
    await cleo.context.close();
  }
});

test(
  'deleting messages leaves tombstones and the danger zone clears own data',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(150000);
    const ana = await member(browser, request, 'purge_a_');
    const ben = await member(browser, request, 'purge_b_');
    const slug = 'e2e_' + randomBytes(4).toString('hex');
    type Node = { id: string; state: string; body: string; replies?: Node[] };
    const flatten = (items: Node[]): Node[] =>
      items.flatMap((item) => [item, ...flatten(item.replies ?? [])]);
    try {
      expect(
        (
          await ana.page.request.post('/api/community/channels', {
            headers: ana.headers,
            data: { slug, name: 'E2E Löschen' },
          })
        ).ok(),
      ).toBeTruthy();
      const post = (title: string) =>
        ana.page.request
          .post('/api/community/posts', {
            headers: ana.headers,
            data: { community: slug, title, body: 'Persönlicher Text ' + title },
          })
          .then((r) => r.json());
      const lonely = await post('Ohne Antworten');
      const discussed = await post('Mit Antworten');
      const comment = (who: typeof ana, body: string, parentId?: string) =>
        who.page.request
          .post('/api/community/posts/' + discussed.id + '/comments', {
            headers: who.headers,
            data: { body, ...(parentId ? { parentId } : {}) },
          })
          .then((r) => r.json());
      const benFirst = await comment(ben, 'BEN_FIRST');
      const anaReply = await comment(ana, 'ANA_SECRET', benFirst.id);
      const benAnswer = await comment(ben, 'BEN_ANSWER', anaReply.id);

      // A post nobody answered disappears completely.
      expect(
        (
          await ana.page.request.delete('/api/community/posts/' + lonely.id, {
            headers: ana.headers,
          })
        ).status(),
      ).toBe(204);
      expect((await ana.page.request.get('/api/community/posts/' + lonely.id)).status()).toBe(404);

      // Deleting all own messages keeps the discussion: tombstones instead of text.
      const purged = await ana.page.request.post('/api/me/data/community', {
        headers: ana.headers,
        data: {},
      });
      expect(purged.ok()).toBeTruthy();
      expect((await purged.json()).count).toBe(2);
      expect(
        (await ana.page.request.get('/api/me/data/summary').then((r) => r.json())).messages,
      ).toBe(0);
      const thread = await ben.page.request
        .get('/api/community/posts/' + discussed.id)
        .then((r) => r.json());
      expect(thread.state).toBe('DELETED');
      expect(thread.author).toBeNull();
      expect(JSON.stringify(thread)).not.toContain('Persönlicher Text');
      const nodes = flatten(
        (
          await ben.page.request
            .get('/api/community/posts/' + discussed.id + '/comments')
            .then((r) => r.json())
        ).items,
      );
      expect(nodes.find((node) => node.id === anaReply.id)).toMatchObject({
        state: 'DELETED',
        body: '',
      });
      expect(nodes.find((node) => node.id === benAnswer.id)).toMatchObject({
        state: 'VISIBLE',
        body: 'BEN_ANSWER',
      });
      await ben.page.goto('/community/c/' + slug + '/' + discussed.id);
      await expect(ben.page.getByText('[Beitrag wurde gelöscht]')).toBeVisible();
      await expect(ben.page.getByText('[Nachricht wurde gelöscht]').first()).toBeVisible();
      await expect(ben.page.getByText('BEN_ANSWER')).toBeVisible();

      // Danger zone: scores, favourites, reviews and the film list.
      const catalog = await ana.page.request
        .get('/api/catalog?type=MOVIE&list=popular')
        .then((r) => r.json());
      test.skip(!catalog.configured || !catalog.items.length, 'TMDB is not configured');
      const movie = catalog.items[0];
      const entry = () => ana.page.request.get('/api/library/' + movie.id).then((r) => r.json());
      expect(
        (
          await ana.page.request.put('/api/library/' + movie.id, {
            headers: ana.headers,
            data: { status: 'COMPLETED', rating: 80, favorite: true },
          })
        ).ok(),
      ).toBeTruthy();
      expect(
        (
          await ana.page.request.put('/api/reviews/mine/' + movie.id, {
            headers: ana.headers,
            data: { title: 'Kurz', body: 'Ein Entwurf.' },
          })
        ).ok(),
      ).toBeTruthy();
      const summary = await ana.page.request.get('/api/me/data/summary').then((r) => r.json());
      expect(summary).toMatchObject({ rated: { MOVIE: 1 }, favorites: 1, reviews: 1 });
      const reset = (path: string) =>
        ana.page.request
          .post('/api/me/data/' + path, { headers: ana.headers, data: {} })
          .then((r) => r.json());
      expect((await reset('scores/MOVIE')).count).toBe(1);
      expect(await entry()).toMatchObject({ rating: null, status: 'COMPLETED', favorite: true });
      expect((await reset('favorites')).count).toBe(1);
      expect(await entry()).toMatchObject({ favorite: false, status: 'COMPLETED' });
      expect((await reset('reviews')).count).toBe(1);
      expect((await ana.page.request.get('/api/reviews/mine/' + movie.id)).status()).not.toBe(500);

      // The film list is deleted in the UI with a typed confirmation.
      await ana.page.goto('/settings?section=data');
      const zone = ana.page.locator('.data-danger');
      await zone.scrollIntoViewIfNeeded();
      await ana.page.screenshot({ path: 'test-results/danger-zone.png', fullPage: true });
      await zone.getByRole('button', { name: /Filmliste löschen/ }).click();
      const dialog = ana.page.getByRole('dialog');
      const confirm = dialog.getByRole('button', { name: 'Filmliste löschen', exact: true });
      await expect(confirm).toBeDisabled();
      await dialog.getByRole('textbox').fill('löschen');
      await confirm.click();
      await expect(dialog).toBeHidden();
      expect(await entry()).toBeNull();
      const stats = await ana.page.request
        .get('/api/library/stats?type=MOVIE')
        .then((r) => r.json());
      expect(stats.movieViews).toBe(0);
    } finally {
      await ana.context.close();
      await ben.context.close();
    }
  },
);
