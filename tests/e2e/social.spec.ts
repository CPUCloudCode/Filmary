import {
  publishFixtureProfile,
  test,
  expect,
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
async function member(browser: Browser, request: APIRequestContext, staffRole?: string) {
  const username = 'soc_' + randomBytes(5).toString('hex');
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
  const subject = result.headers().location!.split('/').at(-1)!;
  subjects.push(subject);
  if (staffRole) {
    const headers = await admin(request);
    const role = await request.get(identity + '/admin/realms/taleshelf/roles/' + staffRole, {
      headers,
    });
    expect(role.ok()).toBeTruthy();
    const mapped = await request.post(
      identity + '/admin/realms/taleshelf/users/' + subject + '/role-mappings/realm',
      { headers, data: [await role.json()] },
    );
    expect(mapped.ok()).toBeTruthy();
  }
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
  await publishFixtureProfile({
    page,
    headers: { Origin: origin, 'x-csrf-token': session.csrfToken as string },
  });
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

async function befriend(
  a: Awaited<ReturnType<typeof member>>,
  b: Awaited<ReturnType<typeof member>>,
) {
  expect(
    (
      await a.page.request.put('/api/users/' + b.username + '/friendship', { headers: a.headers })
    ).ok(),
  ).toBeTruthy();
  expect(
    (
      await b.page.request.patch('/api/users/' + a.username + '/friendship', {
        headers: b.headers,
      })
    ).ok(),
  ).toBeTruthy();
}

test(
  'forms can be left, calendar posters plan in one click, inputs have one focus ring',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const me = await member(browser, request);
    const errors: string[] = [];
    me.page.on('pageerror', (error) => errors.push(error.message));
    try {
      const page = me.page;
      // Leaving the post form: back link, cancel and a discard question once something is typed.
      await page.goto('/community/submit');
      await expect(page.getByRole('link', { name: 'Zurück zur Community' })).toBeVisible();
      await page.locator('#post-title').fill('Ein Entwurf');
      await page.getByRole('button', { name: 'Abbrechen', exact: true }).click();
      const discard = page.getByRole('dialog', { name: 'Entwurf verwerfen?' });
      await expect(discard).toBeVisible();
      await discard.getByRole('button', { name: 'Weiter bearbeiten' }).click();
      await expect(page.locator('#post-title')).toHaveValue('Ein Entwurf');
      await page.getByRole('button', { name: 'Abbrechen', exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Verwerfen' }).click();
      await expect(page).toHaveURL(origin + '/community');
      // Without input, cancelling leaves at once.
      await page.goto('/community/create');
      await page.getByRole('button', { name: 'Abbrechen', exact: true }).click();
      await expect(page).toHaveURL(origin + '/community/channels');

      // Embedded search fields show focus on their frame only.
      await page.locator('.forum-search input').focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      expect(
        await page
          .locator('.forum-search input')
          .evaluate((input) => getComputedStyle(input).outlineStyle),
      ).toBe('none');

      // Calendar: one click plans a title, then the poster shows a marker instead.
      for (const view of ['season', 'movies'] as const) {
        await page.goto('/calendar?view=' + view);
        const host = page.locator('.quick-plan-host').first();
        await expect(host).toBeVisible();
        await host.hover();
        const plan = host.locator('.quick-plan');
        await expect(plan).toBeVisible();
        const label = (await plan.getAttribute('aria-label'))!;
        await plan.click();
        await expect(host.locator('.quick-plan-mark')).toBeVisible();
        await expect(page.getByText(/ist jetzt geplant/).first()).toBeVisible();
        const title = label.replace(/ planen$/, '');
        const library = await page.request
          .get('/api/library?status=PLANNING&q=' + encodeURIComponent(title))
          .then((r) => r.json());
        expect(library.total).toBeGreaterThan(0);
        await host.locator('.quick-plan-mark').hover();
        await page.screenshot({ path: 'test-results/quick-plan-' + view + '.png' });
      }
      expect(errors).toEqual([]);
    } finally {
      await me.context.close();
    }
  },
);

test(
  'watching together: friends and names, private, filterable',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const me = await member(browser, request);
    const friend = await member(browser, request);
    const stranger = await member(browser, request);
    const errors: string[] = [];
    me.page.on('pageerror', (error) => errors.push(error.message));
    try {
      await befriend(me, friend);
      const api = me.page.request;
      const headers = me.headers;
      const movie = (await api.get('/api/catalog/resolve/MOVIE/550').then((r) => r.json())).id;
      const other = (await api.get('/api/catalog/resolve/MOVIE/680').then((r) => r.json())).id;
      for (const id of [movie, other])
        await api.put('/api/library/' + id, { headers, data: { status: 'PLANNING' } });
      const plan = (id: string, data: unknown) =>
        api.put('/api/library/' + id + '/plan', { headers, data });
      // Only accepted friends; everybody else is a free name.
      expect(
        (await plan(movie, { companions: { friends: [stranger.username], names: [] } })).status(),
      ).toBe(400);
      const saved = await plan(movie, {
        companions: { friends: [friend.username], names: ['Oma', ' oma '] },
      }).then((r) => r.json());
      expect(saved.companions.friends.map((f: { username: string }) => f.username)).toEqual([
        friend.username,
      ]);
      expect(saved.companions.names).toEqual(['Oma']);
      await plan(other, { companions: { friends: [], names: ['Oma'] } });

      const withFriend = await api
        .get('/api/library?with=@' + friend.username)
        .then((r) => r.json());
      expect(withFriend.items.map((e: { mediaId: string }) => e.mediaId)).toEqual([movie]);
      expect((await api.get('/api/library?with=Oma').then((r) => r.json())).total).toBe(2);
      const facets = await api.get('/api/library/facets').then((r) => r.json());
      expect(facets.companions).toEqual([
        { value: 'Oma', label: 'Oma', avatarUrl: null, count: 2 },
        expect.objectContaining({ value: '@' + friend.username, count: 1 }),
      ]);
      // Other people never see companions.
      const theirs = await friend.page.request
        .get('/api/users/' + me.username + '/library')
        .then((r) => r.json());
      expect(
        theirs.items.every(
          (e: { companions: { friends: unknown[]; names: unknown[] } }) =>
            !e.companions.friends.length && !e.companions.names.length,
        ),
      ).toBe(true);

      // Browser: chips in the editor, suggestion from the friend list, sidebar filter.
      await me.page.goto('/library?status=PLANNING&sort=title');
      await me.page.getByRole('button', { name: /Pulp Fiction bearbeiten/ }).click();
      // Planning (tags, companions) starts collapsed in the editor.
      await me.page.getByRole('button', { name: 'Planung', exact: true }).click();
      const input = me.page.getByRole('combobox', { name: 'Person hinzufügen' });
      await input.click();
      await me.page.locator('.companion-suggestions button').first().click();
      await expect(me.page.locator('.companion-chip.is-friend')).toHaveCount(1);
      await input.fill('Tom');
      await input.press('Enter');
      await expect(me.page.locator('.companion-chip')).toHaveCount(3);
      await expect
        .poll(async () => (await api.get('/api/library/' + other).then((r) => r.json())).companions)
        .toMatchObject({ names: ['Oma', 'Tom'] });
      await me.page.locator('.plan-section').scrollIntoViewIfNeeded();
      await me.page.locator('.plan-section').screenshot({ path: 'test-results/with-editor.png' });
      await me.page.keyboard.press('Escape');
      await me.page
        .getByRole('navigation', { name: 'Zusammen schauen' })
        .getByRole('button', { name: /Tom/ })
        .click();
      await expect(me.page).toHaveURL(/with=Tom/);
      await expect(me.page.locator('.lib-table tbody tr')).toHaveCount(1);
      await expect(me.page.locator('.plan-badge.is-with')).toContainText('mit');
      await me.page.screenshot({ path: 'test-results/with-library.png' });
      expect(errors).toEqual([]);
    } finally {
      await me.context.close();
      await friend.context.close();
      await stranger.context.close();
    }
  },
);

test(
  'emoji reactions on activity: visibility, toggling and a bundled notice',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const actor = await member(browser, request);
    const fan = await member(browser, request);
    const errors: string[] = [];
    fan.page.on('pageerror', (error) => errors.push(error.message));
    try {
      const movie = (
        await actor.page.request.get('/api/catalog/resolve/MOVIE/13').then((r) => r.json())
      ).id;
      const secret = (
        await actor.page.request.get('/api/catalog/resolve/MOVIE/155').then((r) => r.json())
      ).id;
      await actor.page.request.put('/api/library/' + movie, {
        headers: actor.headers,
        data: { status: 'COMPLETED', visibility: 'PUBLIC' },
      });
      await actor.page.request.put('/api/library/' + secret, {
        headers: actor.headers,
        data: { status: 'COMPLETED', visibility: 'PRIVATE' },
      });
      const today = new Date().toISOString().slice(0, 10);
      const watched = await actor.page.request
        .post('/api/tracking/' + movie + '/watches', {
          headers: actor.headers,
          data: { watchedAt: today, idempotencyKey: randomUUID() },
        })
        .then((r) => r.json());
      expect(watched).toBeTruthy();
      const feed = await fan.page.request
        .get('/api/users/' + actor.username + '/activity')
        .then((r) => r.json());
      const item = feed.items.find(
        (entry: { kind: string; media: { id: string } }) =>
          entry.kind === 'WATCH' && entry.media.id === movie,
      );
      expect(item).toBeTruthy();
      const react = (who: typeof fan, data: unknown) =>
        who.page.request.put('/api/activity/reactions', { headers: who.headers, data });
      // Own items and unknown emojis are refused, CSRF is required.
      expect(
        (await react(actor, { kind: 'WATCH', id: item.id, reaction: 'fire', on: true })).status(),
      ).toBe(400);
      expect(
        (await react(fan, { kind: 'WATCH', id: item.id, reaction: 'party', on: true })).status(),
      ).toBe(400);
      expect(
        (
          await fan.page.request.put('/api/activity/reactions', {
            data: { kind: 'WATCH', id: item.id, reaction: 'fire', on: true },
          })
        ).status(),
      ).toBe(403);
      expect(
        (await react(fan, { kind: 'WATCH', id: item.id, reaction: 'fire', on: true })).status(),
      ).toBe(204);
      // Twice is still one reaction.
      await react(fan, { kind: 'WATCH', id: item.id, reaction: 'fire', on: true });
      const again = await fan.page.request
        .get('/api/users/' + actor.username + '/activity')
        .then((r) => r.json());
      const reacted = again.items.find((entry: { id: string }) => entry.id === item.id);
      expect(reacted.reactions).toEqual([
        { reaction: 'fire', count: 1, mine: true, names: [expect.any(String)] },
      ]);
      const notices = await actor.page.request.get('/api/me/notifications').then((r) => r.json());
      expect(notices.items[0]).toMatchObject({
        type: 'ACTIVITY_REACTION',
        reactions: 1,
        media: { id: movie },
      });
      // Private activity stays out of reach (the status change of the private title).
      const statuses = await actor.page.request
        .get('/api/activity?scope=mine')
        .then((r) => r.json());
      const hidden = statuses.items.find(
        (entry: { media: { id: string } }) => entry.media.id === secret,
      );
      expect(hidden).toBeTruthy();
      expect(
        (
          await react(fan, { kind: hidden.kind, id: hidden.id, reaction: 'heart', on: true })
        ).status(),
      ).toBe(403);

      // Browser: add a second reaction through the picker, then take it back.
      await fan.page.goto('/u/' + actor.username);
      const row = fan.page.locator('.activity-row').filter({ hasText: 'Forrest Gump' }).first();
      await expect(row.locator('.reaction.is-mine')).toContainText('1');
      await row.getByRole('button', { name: 'Reagieren' }).click();
      await fan.page.locator('.reaction-picker').getByRole('button', { name: 'Lachen' }).click();
      await expect(row.locator('.reaction.is-mine')).toHaveCount(2);
      await row.screenshot({ path: 'test-results/reactions-row.png' });
      await row.locator('.reaction.is-mine', { hasText: '🔥' }).click();
      await expect(row.locator('.reaction.is-mine')).toHaveCount(1);
      await expect
        .poll(async () => {
          const list = await fan.page.request
            .get('/api/users/' + actor.username + '/activity')
            .then((r) => r.json());
          return list.items
            .find((entry: { id: string }) => entry.id === item.id)
            .reactions.map((entry: { reaction: string }) => entry.reaction);
        })
        .toEqual(['laugh']);
      await actor.page.goto('/notifications');
      await expect(actor.page.getByText(/reagiert/).first()).toBeVisible();
      expect(errors).toEqual([]);
    } finally {
      await actor.context.close();
      await fan.context.close();
    }
  },
);

test(
  'communities: traits, closed access, requests, own moderators and directory filters',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(300000);
    const owner = await member(browser, request);
    const guest = await member(browser, request);
    const errors: string[] = [];
    guest.page.on('pageerror', (error) => errors.push(error.message));
    try {
      const slug = 'e2e_' + randomBytes(4).toString('hex');
      const secretSlug = slug + 'pw';
      const movie = (
        await owner.page.request.get('/api/catalog/resolve/MOVIE/550').then((r) => r.json())
      ).id;
      const create = (data: unknown) =>
        owner.page.request.post('/api/community/channels', { headers: owner.headers, data });
      expect(
        (await create({ slug: secretSlug, name: 'Passwort-Club', access: 'PASSWORD' })).status(),
      ).toBe(400);
      const club = await create({
        slug,
        name: 'Fight Club Fans',
        description: 'E2E',
        kind: 'TITLE',
        tags: ['Kult', 'Rewatch'],
        language: 'de',
        access: 'REQUEST',
        references: [{ kind: 'media', id: movie }],
      }).then((r) => r.json());
      expect(club).toMatchObject({
        kind: 'TITLE',
        tags: ['kult', 'rewatch'],
        language: 'de',
        access: 'REQUEST',
        canManage: true,
      });
      expect(club.references[0].media.id).toBe(movie);
      expect(
        (
          await create({
            slug: secretSlug,
            name: 'Passwort-Club',
            access: 'PASSWORD',
            password: 'geheim42',
          })
        ).ok(),
      ).toBeTruthy();
      const post = await owner.page.request
        .post('/api/community/posts', {
          headers: owner.headers,
          data: { community: slug, title: 'Nur für Mitglieder' },
        })
        .then((r) => r.json());

      // Outsiders see the community, not its posts; they cannot post or join directly.
      const g = guest.page.request;
      const seen = await g.get('/api/community/channels/' + slug).then((r) => r.json());
      expect(seen).toMatchObject({ locked: true, role: null, request: null });
      expect((await g.get('/api/community/posts/' + post.id)).status()).toBe(403);
      const list = await g.get('/api/community/posts?community=' + slug).then((r) => r.json());
      expect(list.items).toHaveLength(0);
      expect(
        (
          await g.post('/api/community/posts', {
            headers: guest.headers,
            data: { community: slug, title: 'Hallo von außen' },
          })
        ).status(),
      ).toBe(403);
      expect(
        (
          await g.put('/api/community/channels/' + slug + '/membership', { headers: guest.headers })
        ).status(),
      ).toBe(403);
      // Password community: wrong password fails, the right one joins.
      expect(
        (
          await g.put('/api/community/channels/' + secretSlug + '/membership', {
            headers: guest.headers,
            data: { password: 'falsch' },
          })
        ).status(),
      ).toBe(403);
      expect(
        (
          await g.put('/api/community/channels/' + secretSlug + '/membership', {
            headers: guest.headers,
            data: { password: 'geheim42' },
          })
        ).status(),
      ).toBe(204);

      // Directory filters and the title page find the community.
      const filtered = await g
        .get(
          '/api/community/channels?sort=new&kind=TITLE&tag=kult&access=closed&language=de&media=' +
            movie,
        )
        .then((r) => r.json());
      expect(filtered.items.map((c: { slug: string }) => c.slug)).toContain(slug);
      for (const item of filtered.items)
        expect(item).toMatchObject({ kind: 'TITLE', access: 'REQUEST', language: 'de' });
      const facets = await g.get('/api/community/channels/facets').then((r) => r.json());
      expect(facets.tags).toEqual(
        expect.arrayContaining([expect.objectContaining({ name: 'kult' })]),
      );

      // Browser: the closed page, the join request dialog.
      await guest.page.goto('/community/c/' + slug);
      await expect(
        guest.page.getByRole('heading', { name: 'Geschlossene Community' }),
      ).toBeVisible();
      await guest.page.screenshot({ path: 'test-results/community-locked.png' });
      await guest.page.getByRole('button', { name: 'Beitritt anfragen' }).first().click();
      const dialog = guest.page.getByRole('dialog', { name: 'Beitritt anfragen' });
      await dialog.getByRole('textbox').fill('Ich liebe den Film!');
      await dialog.getByRole('button', { name: 'Anfrage senden' }).click();
      await expect(guest.page.getByRole('button', { name: /Angefragt/ }).first()).toBeVisible();

      // The owner is told, sees the request and accepts it.
      const notices = await owner.page.request.get('/api/me/notifications').then((r) => r.json());
      expect(notices.items[0]).toMatchObject({
        type: 'COMMUNITY_REQUEST',
        community: { slug },
        actor: { username: guest.username },
      });
      await owner.page.goto('/community/c/' + slug + '?manage=requests');
      const members = owner.page.getByRole('dialog', { name: /Mitglieder von/ });
      await expect(members.getByText('Ich liebe den Film!')).toBeVisible();
      await members.screenshot({ path: 'test-results/community-requests.png' });
      await members.getByRole('button', { name: 'Annehmen' }).click();
      await expect(members.getByText('Keine offenen Anfragen.')).toBeVisible();
      await expect
        .poll(
          async () => (await g.get('/api/community/channels/' + slug).then((r) => r.json())).role,
        )
        .toBe('MEMBER');
      expect((await g.get('/api/community/posts/' + post.id)).status()).toBe(200);
      const accepted = await g.get('/api/me/notifications').then((r) => r.json());
      expect(accepted.items[0]).toMatchObject({ type: 'COMMUNITY_ACCEPTED', community: { slug } });

      // Own moderators: the owner appoints, the moderator cannot remove the owner.
      await members.getByRole('tab', { name: 'Mitglieder' }).click();
      await members.getByRole('button', { name: 'Zur Moderation' }).click();
      await expect(members.getByRole('button', { name: 'Moderation entziehen' })).toBeVisible();
      await members.screenshot({ path: 'test-results/community-members.png' });
      expect(
        (
          await g.delete('/api/community/channels/' + slug + '/members/' + owner.username, {
            headers: guest.headers,
          })
        ).status(),
      ).toBe(403);
      const modView = await g.get('/api/community/channels/' + slug).then((r) => r.json());
      expect(modView).toMatchObject({ role: 'MODERATOR', canModerate: true, canManage: false });
      // Moderators edit traits but not the access.
      expect(
        (
          await g.patch('/api/community/channels/' + slug, {
            headers: guest.headers,
            data: { access: 'OPEN' },
          })
        ).status(),
      ).toBe(403);
      expect(
        (
          await g.patch('/api/community/channels/' + slug, {
            headers: guest.headers,
            data: { tags: ['kult', 'fincher'] },
          })
        ).ok(),
      ).toBeTruthy();

      // The directory with its filter column and the title page section.
      await guest.page.goto('/community/channels?tag=kult&sort=new');
      await expect(guest.page.locator('.channel-list')).toContainText('c/' + slug);
      await guest.page.screenshot({ path: 'test-results/community-directory.png' });
      await guest.page.goto('/media/' + movie);
      const section = guest.page.locator('.media-communities');
      // The section shows the four most popular ones; earlier runs can leave equally popular
      // communities behind, so the filter itself is checked through the newest entries.
      await expect(section).toContainText('Fight Club Fans');
      const about = await g
        .get('/api/community/channels?sort=new&media=' + movie)
        .then((r) => r.json());
      expect(about.items.map((c: { slug: string }) => c.slug)).toContain(slug);
      await section.scrollIntoViewIfNeeded();
      await section.screenshot({ path: 'test-results/community-media.png' });
      expect(errors).toEqual([]);
    } finally {
      await owner.context.close();
      await guest.context.close();
    }
  },
);

test('community: bans, lifting them and app staff in other people’s communities', async ({
  browser,
  request,
}) => {
  test.setTimeout(180000);
  const owner = await member(browser, request);
  const troll = await member(browser, request);
  const staff = await member(browser, request, 'moderator');
  const errors: string[] = [];
  troll.page.on('pageerror', (error) => errors.push(error.message));
  owner.page.on('pageerror', (error) => errors.push(error.message));
  try {
    const slug = 'e2e_' + randomBytes(4).toString('hex');
    const o = owner.page.request;
    const tr = troll.page.request;
    const s = staff.page.request;
    expect(
      (
        await o.post('/api/community/channels', {
          headers: owner.headers,
          data: { slug, name: 'Bann-Test', access: 'REQUEST' },
        })
      ).ok(),
    ).toBeTruthy();
    const post = await o
      .post('/api/community/posts', {
        headers: owner.headers,
        data: { community: slug, title: 'Nur für Mitglieder' },
      })
      .then((r) => r.json());

    // App staff are ordinary visitors in a closed community of someone else.
    const staffView = await s.get('/api/community/channels/' + slug).then((r) => r.json());
    expect(staffView).toMatchObject({
      locked: true,
      role: null,
      canModerate: false,
      canManage: false,
    });
    expect((await s.get('/api/community/posts/' + post.id)).status()).toBe(403);
    const staffFeed = await s.get('/api/community/posts?community=' + slug).then((r) => r.json());
    expect(staffFeed.items).toHaveLength(0);
    expect(
      (
        await s.patch('/api/community/channels/' + slug, {
          headers: staff.headers,
          data: { name: 'Übernommen' },
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await s.put('/api/community/channels/' + slug + '/membership', { headers: staff.headers })
      ).status(),
    ).toBe(403);
    expect((await s.get('/api/community/channels/' + slug + '/log')).status()).toBe(403);
    // ... but they still take down content (reports), without pinning or locking.
    const moderate = (action: string) =>
      s.post('/api/community/posts/' + post.id + '/moderation', {
        headers: staff.headers,
        data: { action },
      });
    expect((await moderate('remove')).status()).toBe(204);
    expect((await moderate('restore')).status()).toBe(204);
    expect((await moderate('pin')).status()).toBe(403);

    // The community opens; the troll joins and posts.
    expect(
      (
        await o.patch('/api/community/channels/' + slug, {
          headers: owner.headers,
          data: { access: 'OPEN' },
        })
      ).ok(),
    ).toBeTruthy();
    expect(
      (
        await tr.put('/api/community/channels/' + slug + '/membership', { headers: troll.headers })
      ).status(),
    ).toBe(204);

    // Members cannot ban, nobody bans the owner.
    expect(
      (
        await tr.put('/api/community/channels/' + slug + '/bans/' + owner.username, {
          headers: troll.headers,
          data: { days: 7 },
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await o.put('/api/community/channels/' + slug + '/bans/' + troll.username, {
          headers: owner.headers,
          data: { days: 2 },
        })
      ).status(),
    ).toBe(400);

    // A temporary ban ends the membership and closes every way to take part.
    expect(
      (
        await o.put('/api/community/channels/' + slug + '/bans/' + troll.username, {
          headers: owner.headers,
          data: { days: 7, reason: 'Spam' },
        })
      ).status(),
    ).toBe(204);
    const banned = await tr.get('/api/community/channels/' + slug).then((r) => r.json());
    expect(banned).toMatchObject({ role: null, ban: { reason: 'Spam' } });
    expect(Date.parse(banned.ban.until)).toBeGreaterThan(Date.now() + 6 * 86_400_000);
    for (const attempt of [
      tr.put('/api/community/channels/' + slug + '/membership', { headers: troll.headers }),
      tr.post('/api/community/posts', {
        headers: troll.headers,
        data: { community: slug, title: 'Ich bin wieder da' },
      }),
      tr.post('/api/community/posts/' + post.id + '/comments', {
        headers: troll.headers,
        data: { body: 'Hallo' },
      }),
      tr.put('/api/community/posts/' + post.id + '/vote', {
        headers: troll.headers,
        data: { value: -1 },
      }),
    ])
      expect((await attempt).status()).toBe(403);
    const thread = await tr.get('/api/community/posts/' + post.id).then((r) => r.json());
    expect(thread.canReply).toBe(false);
    const bans = await o.get('/api/community/channels/' + slug + '/bans').then((r) => r.json());
    expect(bans.items[0]).toMatchObject({
      user: { username: troll.username },
      reason: 'Spam',
      by: { username: owner.username },
    });
    expect((await tr.get('/api/community/channels/' + slug + '/bans')).status()).toBe(403);
    const log = await o.get('/api/community/channels/' + slug + '/log').then((r) => r.json());
    expect(log.items[0]).toMatchObject({
      action: 'member_banned',
      detail: '7',
      target: { username: troll.username },
    });

    // The banned person is told in the app, with end and reason but without the moderator.
    const bannedNotice = await tr.get('/api/me/notifications').then((r) => r.json());
    expect(bannedNotice.items[0]).toMatchObject({
      type: 'COMMUNITY_BAN',
      actor: null,
      community: { slug },
      ban: { event: 'BANNED', reason: 'Spam' },
    });
    expect(Date.parse(bannedNotice.items[0].ban.until)).toBeGreaterThan(
      Date.now() + 6 * 86_400_000,
    );
    await troll.page.goto('/notifications');
    await expect(troll.page.getByText(/Du wurdest bis .* ausgeschlossen\./).first()).toBeVisible();
    await expect(troll.page.getByText('Grund: Spam').first()).toBeVisible();

    // The banned person sees why, and no way to join or post.
    await troll.page.goto('/community/c/' + slug);
    await expect(
      troll.page.getByRole('heading', { name: 'Du bist aus dieser Community ausgeschlossen' }),
    ).toBeVisible();
    await expect(troll.page.getByText('Grund: Spam')).toBeVisible();
    await expect(troll.page.getByRole('button', { name: 'Beitreten' })).toHaveCount(0);
    await troll.page.screenshot({ path: 'test-results/community-banned.png' });

    // Lifting the ban lets the person back in.
    expect(
      (
        await o.delete('/api/community/channels/' + slug + '/bans/' + troll.username, {
          headers: owner.headers,
        })
      ).status(),
    ).toBe(204);
    const liftedNotice = await tr.get('/api/me/notifications').then((r) => r.json());
    expect(liftedNotice.items[0]).toMatchObject({
      type: 'COMMUNITY_BAN',
      ban: { event: 'LIFTED', until: null, reason: '' },
    });
    // The ban notice was read on /notifications, so it stays next to the lift.
    expect(
      liftedNotice.items
        .filter((item: { type: string }) => item.type === 'COMMUNITY_BAN')
        .map((item: { ban: { event: string } }) => item.ban.event),
    ).toEqual(['LIFTED', 'BANNED']);
    expect(
      (
        await tr.put('/api/community/channels/' + slug + '/membership', { headers: troll.headers })
      ).status(),
    ).toBe(204);

    // The owner bans from the member list and finds the person under "Ausgeschlossen".
    await owner.page.goto('/community/c/' + slug + '?manage=members');
    const members = owner.page.getByRole('dialog', { name: /Mitglieder von/ });
    await members.getByRole('button', { name: troll.displayName + ' ausschließen' }).click();
    const dialog = owner.page.getByRole('dialog', { name: troll.displayName + ' ausschließen' });
    await dialog.getByRole('textbox').fill('Wiederholt beleidigend');
    await dialog.screenshot({ path: 'test-results/community-ban-dialog.png' });
    await dialog.getByRole('button', { name: 'Ausschließen', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect
      .poll(async () => (await tr.get('/api/community/channels/' + slug).then((r) => r.json())).ban)
      .toMatchObject({ reason: 'Wiederholt beleidigend' });
    await members.getByRole('tab', { name: 'Ausgeschlossen' }).click();
    await expect(members.getByText('Wiederholt beleidigend')).toBeVisible();
    await members.getByRole('button', { name: 'Aufheben' }).click();
    await expect(members.getByText('Niemand ist ausgeschlossen.')).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await owner.context.close();
    await troll.context.close();
    await staff.context.close();
  }
});

test(
  'sharing: links for titles, communities and profiles, sending to friends',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const sender = await member(browser, request);
    const friend = await member(browser, request);
    const stranger = await member(browser, request);
    const errors: string[] = [];
    sender.page.on('pageerror', (error) => errors.push(error.message));
    try {
      await befriend(sender, friend);
      const movie = (
        await sender.page.request.get('/api/catalog/resolve/MOVIE/550').then((r) => r.json())
      ).id;
      const share = (data: unknown, withCsrf = true) =>
        sender.page.request.post('/api/share', {
          headers: withCsrf ? sender.headers : { Origin: origin },
          data,
        });
      expect(
        (
          await share({ kind: 'media', target: movie, recipients: [friend.username] }, false)
        ).status(),
      ).toBe(403);
      expect((await share({ kind: 'media', target: movie, recipients: [] })).status()).toBe(400);
      expect(
        (
          await share({ kind: 'community', target: 'gibt_es_nicht', recipients: [friend.username] })
        ).status(),
      ).toBe(404);
      // Only friends are reached; others are counted as skipped.
      expect(
        await share({
          kind: 'media',
          target: movie,
          recipients: [friend.username, stranger.username],
          message: 'Musst du sehen!',
        }).then((r) => r.json()),
      ).toEqual({ sent: 1, skipped: 1 });
      const notices = await friend.page.request.get('/api/me/notifications').then((r) => r.json());
      expect(notices.items[0]).toMatchObject({
        type: 'SHARED',
        actor: { username: sender.username },
        shared: { kind: 'media', href: '/media/' + movie, message: 'Musst du sehen!' },
      });
      expect(
        (await stranger.page.request.get('/api/me/notifications').then((r) => r.json())).items,
      ).toHaveLength(0);
      // A plain share is a notice only; recommending is opt-in.
      expect(
        (await friend.page.request.get('/api/me/recommendations').then((r) => r.json())).total,
      ).toBe(0);
      // Communities and profiles; a profile is never sent to its owner.
      expect(
        await share({ kind: 'community', target: 'general', recipients: [friend.username] }).then(
          (r) => r.json(),
        ),
      ).toEqual({ sent: 1, skipped: 0 });
      expect(
        await share({ kind: 'user', target: friend.username, recipients: [friend.username] }).then(
          (r) => r.json(),
        ),
      ).toEqual({ sent: 0, skipped: 1 });

      // Browser: the dialog on a title page, copy link and send to the friend.
      await sender.page.goto('/media/' + movie);
      await sender.page.getByRole('button', { name: /^Teilen: / }).click();
      const dialog = sender.page.getByRole('dialog', { name: 'Titel teilen' });
      // Readable address: /movies/<first eight hex digits>-<slug>.
      const link = origin + '/movies/' + movie.slice(0, 8) + '-';
      await expect(dialog.getByLabel('Link zum Teilen')).toHaveValue(new RegExp('^' + link));
      await expect(dialog.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute(
        'href',
        /^https:\/\/wa\.me\/\?text=/,
      );
      const targets: [string, RegExp][] = [
        ['Telegram', /^https:\/\/t\.me\/share\/url\?url=/],
        ['Bluesky', /^https:\/\/bsky\.app\/intent\/compose\?text=/],
        ['X', /^https:\/\/x\.com\/intent\/post\?text=/],
        ['Reddit', /^https:\/\/www\.reddit\.com\/submit\?url=/],
      ];
      for (const [name, href] of targets)
        await expect(dialog.getByRole('link', { name, exact: true })).toHaveAttribute('href', href);
      // Discord has no share link: message and link go to the clipboard.
      await sender.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
      await dialog.getByRole('button', { name: 'Discord' }).click();
      await expect(sender.page.getByText('Kopiert – jetzt in Discord einfügen')).toBeVisible();
      expect(await sender.page.evaluate(() => navigator.clipboard.readText())).toContain(link);
      await dialog.locator('.send-friend').first().click();
      await dialog.getByRole('textbox', { name: /Nachricht/ }).fill('Heute Abend?');
      await dialog.getByRole('checkbox', { name: /Auch als Empfehlung vorschlagen/ }).check();
      await dialog.screenshot({ path: 'test-results/share-dialog.png' });
      await dialog.getByRole('button', { name: 'An 1 Person empfehlen' }).click();
      await expect(sender.page.getByText('An 1 Person empfohlen').first()).toBeVisible();
      expect(
        (await friend.page.request.get('/api/me/recommendations').then((r) => r.json())).items[0],
      ).toMatchObject({ media: { id: movie }, senders: [{ message: 'Heute Abend?' }] });
      await sender.page.keyboard.press('Escape');
      // Profile and community pages offer the same button.
      await sender.page.goto('/u/' + friend.username);
      await expect(sender.page.getByRole('button', { name: /^Teilen: / })).toBeVisible();
      await sender.page.goto('/community/c/general');
      await expect(sender.page.getByRole('button', { name: /^Teilen: / })).toBeVisible();

      await friend.page.goto('/notifications');
      await expect(friend.page.getByText('Heute Abend?')).toBeVisible();
      await friend.page
        .locator('.notif-layout')
        .screenshot({ path: 'test-results/share-notice.png' });
      expect(errors).toEqual([]);
    } finally {
      await sender.context.close();
      await friend.context.close();
      await stranger.context.close();
    }
  },
);

test(
  'recommendations from friends: inbox, per friend, plan, remove, done, title page',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(300000);
    const sender = await member(browser, request);
    const friend = await member(browser, request);
    const other = await member(browser, request);
    const errors: string[] = [];
    friend.page.on('pageerror', (error) => errors.push(error.message));
    try {
      await befriend(sender, friend);
      await befriend(other, friend);
      const movie = (
        await sender.page.request.get('/api/catalog/resolve/MOVIE/680').then((r) => r.json())
      ).id;
      // The sender plans it with the friend; the friend plans it too below.
      await sender.page.request.put('/api/library/' + movie, {
        headers: sender.headers,
        data: { status: 'PLANNING' },
      });
      await sender.page.request.put('/api/library/' + movie + '/plan', {
        headers: sender.headers,
        data: { companions: { friends: [friend.username], names: [] } },
      });
      await sender.page.request.post('/api/share', {
        headers: sender.headers,
        data: {
          kind: 'media',
          target: movie,
          recipients: [friend.username],
          message: 'Kult!',
          recommend: true,
        },
      });
      const inbox = await friend.page.request.get('/api/me/recommendations').then((r) => r.json());
      expect(inbox.total).toBe(1);
      expect(inbox.items[0]).toMatchObject({
        media: { id: movie },
        status: null,
        senders: [{ user: { username: sender.username }, message: 'Kult!' }],
      });
      expect(inbox.friends).toMatchObject([{ user: { username: sender.username }, count: 1 }]);

      // A second friend recommends the same title and another one.
      const second = (
        await other.page.request.get('/api/catalog/resolve/MOVIE/603').then((r) => r.json())
      ).id;
      for (const target of [movie, second])
        await other.page.request.post('/api/share', {
          headers: other.headers,
          data: {
            kind: 'media',
            target,
            recipients: [friend.username],
            message: 'Von mir auch',
            recommend: true,
          },
        });
      const byOther = await friend.page.request
        .get('/api/me/recommendations?from=' + other.username)
        .then((r) => r.json());
      expect(byOther.total).toBe(2);
      expect(byOther.friends).toHaveLength(2);
      expect(
        (
          await friend.page.request
            .get('/api/me/recommendations?from=' + sender.username)
            .then((r) => r.json())
        ).total,
      ).toBe(1);
      expect((await friend.page.request.get('/api/me/recommendations?from=Nope!')).status()).toBe(
        400,
      );

      // Per friend: filter chips, groups and removing one friend's part only.
      await friend.page.goto('/recommendations?view=friends');
      const groups = friend.page.locator('.reco-group');
      await expect(groups).toHaveCount(2);
      await friend.page.screenshot({ path: 'test-results/reco-by-friend.png' });
      const otherGroup = friend.page.getByRole('region', { name: other.displayName, exact: true });
      await otherGroup
        .locator('.reco-card')
        .filter({ hasText: 'Von mir auch' })
        .first()
        .getByRole('button', { name: 'Entfernen' })
        .click();
      await expect(otherGroup.locator('.reco-card')).toHaveCount(1);
      await friend.page.locator('.reco-friend-chip').filter({ hasText: other.displayName }).click();
      await expect(friend.page).toHaveURL(new RegExp('from=' + other.username));
      await friend.page.getByRole('button', { name: 'Alle entfernen' }).click();
      await friend.page.getByRole('dialog').getByRole('button', { name: 'Alle entfernen' }).click();
      await expect(friend.page).not.toHaveURL(/from=/);
      const left = await friend.page.request.get('/api/me/recommendations').then((r) => r.json());
      expect(left.total).toBe(1);
      expect(left.friends).toMatchObject([{ user: { username: sender.username }, count: 1 }]);

      // Home panel and the full page: plan with one click.
      await friend.page.goto('/');
      await expect(
        friend.page.getByRole('heading', { name: 'Von Freund:innen empfohlen' }),
      ).toBeVisible();
      await friend.page.goto('/recommendations');
      const card = friend.page.locator('.reco-card').first();
      await expect(card).toContainText('Kult!');
      await card.getByRole('button', { name: 'Planen' }).click();
      await expect(card.locator('.chip')).toContainText('Geplant');
      await friend.page.screenshot({ path: 'test-results/reco-page.png' });

      // Title page of the friend: the recommendation; of the sender: the friend plans it too.
      await friend.page.goto('/media/' + movie);
      await expect(friend.page.locator('.title-reco')).toContainText('Kult!');
      await friend.page
        .locator('.title-social')
        .screenshot({ path: 'test-results/reco-title.png' });
      const planned = await friend.page.request
        .get('/api/library/' + movie)
        .then((response) => response.json());
      expect(planned).toMatchObject({ status: 'PLANNING', visibility: 'PUBLIC' });
      expect(
        (
          await friend.page.request.put('/api/library/' + movie, {
            headers: friend.headers,
            data: { status: 'PLANNING', visibility: 'PUBLIC' },
          })
        ).ok(),
      ).toBe(true);
      await sender.page.goto('/media/' + movie);
      await expect(sender.page.locator('.title-friends')).toBeVisible();
      await expect(sender.page.locator('.title-together')).toContainText('plant den Titel auch');
      await sender.page
        .locator('.title-social')
        .screenshot({ path: 'test-results/reco-friends.png' });

      // Done: it leaves the list, the library stays.
      await friend.page.locator('.title-reco').getByRole('button', { name: 'Erledigt' }).click();
      await expect(friend.page.locator('.title-reco')).toHaveCount(0);
      expect(
        (await friend.page.request.get('/api/me/recommendations').then((r) => r.json())).total,
      ).toBe(0);
      expect(
        (await friend.page.request.get('/api/library/' + movie).then((r) => r.json())).status,
      ).toBe('PLANNING');
      expect(errors).toEqual([]);
    } finally {
      await sender.context.close();
      await friend.context.close();
      await other.context.close();
    }
  },
);

test(
  'watch nights: invite friends, answer, change, cancel, calendar feed',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const host = await member(browser, request);
    const guest = await member(browser, request);
    const stranger = await member(browser, request);
    const errors: string[] = [];
    host.page.on('pageerror', (error) => errors.push(error.message));
    guest.page.on('pageerror', (error) => errors.push(error.message));
    try {
      await befriend(host, guest);
      const movie = (
        await host.page.request.get('/api/catalog/resolve/MOVIE/13').then((r) => r.json())
      ).id;
      const api = host.page.request;
      const soon = new Date(Date.now() + 2 * 86_400_000).toISOString();
      const create = (data: unknown) => api.post('/api/parties', { headers: host.headers, data });
      // Only friends; no past dates; CSRF required.
      expect(
        (
          await api.post('/api/parties', {
            data: { mediaId: movie, startsAt: soon, guests: [guest.username] },
          })
        ).status(),
      ).toBe(403);
      expect(
        (await create({ mediaId: movie, startsAt: soon, guests: [stranger.username] })).status(),
      ).toBe(400);
      expect(
        (
          await create({
            mediaId: movie,
            startsAt: '2020-01-01T20:00:00Z',
            guests: [guest.username],
          })
        ).status(),
      ).toBe(400);
      const party = await create({
        mediaId: movie,
        startsAt: soon,
        location: 'Bei mir',
        note: 'Popcorn!',
        guests: [guest.username, stranger.username],
      }).then((r) => r.json());
      expect(party).toMatchObject({
        isHost: true,
        location: 'Bei mir',
        guests: [{ user: { username: guest.username }, response: 'PENDING' }],
      });
      // Strangers never see it.
      expect((await stranger.page.request.get('/api/parties/' + party.id)).status()).toBe(404);
      const invite = await guest.page.request.get('/api/me/notifications').then((r) => r.json());
      expect(invite.items[0]).toMatchObject({
        type: 'WATCH_PARTY',
        party: { id: party.id, event: 'INVITE' },
        media: { id: movie },
      });

      // The guest answers in the browser; the host is told.
      await guest.page.goto('/parties');
      const card = guest.page.locator('#party-' + party.id);
      await expect(card).toContainText('Popcorn!');
      await card.getByRole('button', { name: 'Bin dabei' }).click();
      await expect(card.getByRole('button', { name: 'Bin dabei' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await guest.page.screenshot({ path: 'test-results/party-guest.png' });
      const answers = await api.get('/api/me/notifications').then((r) => r.json());
      expect(answers.items[0]).toMatchObject({ party: { event: 'RESPONSE', response: 'YES' } });

      // The host plans from the title page: the friend to watch with is preselected.
      await api.put('/api/library/' + movie, {
        headers: host.headers,
        data: { status: 'PLANNING' },
      });
      await api.put('/api/library/' + movie + '/plan', {
        headers: host.headers,
        data: { companions: { friends: [guest.username], names: [] } },
      });
      await host.page.goto('/media/' + movie);
      await expect(host.page.locator('.title-parties .title-party')).toHaveCount(1);
      // The planner sits next to "Share" in the action column, no lone button row.
      const actions = host.page.locator('.detail-actions');
      const plan = actions.getByRole('button', { name: 'Watch-Abend planen' });
      const share = actions.getByRole('button', { name: /^Teilen: / });
      expect(Math.abs((await plan.boundingBox())!.y - (await share.boundingBox())!.y)).toBeLessThan(
        4,
      );
      await actions.screenshot({ path: 'test-results/detail-actions.png' });
      await plan.click();
      const dialog = host.page.getByRole('dialog', { name: 'Zum Schauen einladen' });
      await expect(dialog.locator('.companion-chip.is-friend')).toHaveCount(1);
      await dialog.screenshot({ path: 'test-results/party-planner.png' });
      await dialog.getByRole('button', { name: 'Einladen (1)' }).click();
      await expect(host.page.locator('.title-parties .title-party')).toHaveCount(2);
      await host.page.locator('.title-social, .title-parties').first().scrollIntoViewIfNeeded();
      await host.page
        .locator('.detail-summary')
        .screenshot({ path: 'test-results/party-title.png' });

      // Changing the time tells the guest; cancelling too.
      const later = new Date(Date.now() + 3 * 86_400_000).toISOString();
      expect(
        (
          await api.patch('/api/parties/' + party.id, {
            headers: host.headers,
            data: { startsAt: later },
          })
        ).ok(),
      ).toBeTruthy();
      const changed = await guest.page.request.get('/api/me/notifications').then((r) => r.json());
      expect(changed.items[0]).toMatchObject({ party: { event: 'CHANGED' } });

      // The guest suggests another date; the host takes it over for everyone.
      const proposal = new Date(Date.now() + 4 * 86_400_000).toISOString();
      expect(
        (
          await guest.page.request.post('/api/parties/' + party.id + '/response', {
            headers: guest.headers,
            data: { proposedAt: proposal },
          })
        ).ok(),
      ).toBeTruthy();
      const proposed = await api.get('/api/me/notifications').then((r) => r.json());
      expect(proposed.items[0]).toMatchObject({
        party: { id: party.id, event: 'PROPOSAL', proposedAt: proposal },
      });
      const adopted = await api
        .patch('/api/parties/' + party.id, { headers: host.headers, data: { startsAt: proposal } })
        .then((r) => r.json());
      expect(adopted).toMatchObject({
        startsAt: proposal,
        guests: [{ user: { username: guest.username }, response: 'YES', proposedAt: null }],
      });

      // An open suggestion without a date, with someone who has no account, as a cinema visit.
      const open = await create({
        mediaId: movie,
        startsAt: null,
        kind: 'CINEMA',
        guests: [guest.username],
        guestNames: ['Oma Inge'],
      }).then((r) => r.json());
      expect(open).toMatchObject({ startsAt: null, kind: 'CINEMA', guestNames: ['Oma Inge'] });
      const names = await create({ mediaId: movie, guestNames: ['Nur Name'] });
      expect(names.ok()).toBeTruthy();

      // Own calendar: plans and invitations on their days; plans move by drag and drop.
      const pad = (value: number) => String(value).padStart(2, '0');
      const localDay = (date: Date) =>
        date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
      const noon = new Date();
      noon.setHours(12, 0, 0, 0);
      const today = localDay(noon);
      // A neighbouring day in the same week row is always visible in the month grid.
      const target = new Date(noon);
      target.setDate(noon.getDate() + (noon.getDay() === 0 ? -1 : 1));
      const targetDay = localDay(target);
      expect(
        (
          await api.put('/api/library/' + movie + '/plan', {
            headers: host.headers,
            data: { plannedAt: noon.toISOString() },
          })
        ).ok(),
      ).toBeTruthy();
      const range = (from: string, to: string) =>
        api.get('/api/calendar/mine?from=' + from + '&to=' + to).then((r) => r.json());
      const mine = await range(today, today);
      expect(mine.events.map((event: { kind: string }) => event.kind)).toContain('PLAN');
      expect(mine.undated.map((item: { id: string }) => item.id)).toContain(open.id);
      expect((await api.get('/api/calendar/mine?from=2026-01-01&to=2026-06-01')).status()).toBe(
        400,
      );
      await host.page.goto('/calendar');
      const calendar = host.page.locator('.mycal');
      await calendar.scrollIntoViewIfNeeded();
      const planChip = calendar.locator('[data-day="' + today + '"] .mycal-event.is-plan a');
      await expect(planChip).toHaveCount(1);
      await planChip.click({ button: 'right' });
      const menu = host.page.getByRole('menu');
      await expect(menu.getByRole('menuitem', { name: 'Verschieben …' })).toBeVisible();
      await calendar.screenshot({ path: 'test-results/my-calendar-menu.png' });
      await host.page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await planChip.dragTo(calendar.locator('[data-day="' + targetDay + '"]'));
      await expect(
        calendar.locator('[data-day="' + targetDay + '"] .mycal-event.is-plan'),
      ).toHaveCount(1);
      await expect
        .poll(async () => {
          const entry = await api.get('/api/library/' + movie).then((r) => r.json());
          return entry?.plannedAt ? localDay(new Date(entry.plannedAt)) : null;
        })
        .toBe(targetDay);
      await calendar.screenshot({ path: 'test-results/my-calendar.png' });
      await host.page.goto('/parties');
      await expect(host.page.locator('#party-' + party.id)).toContainText('Popcorn!');
      await host.page.screenshot({ path: 'test-results/party-host.png' });

      // The watch night shows up in the host's calendar subscription.
      const feed = await api
        .post('/api/calendar/feed', { headers: host.headers, data: {} })
        .then((r) => r.json());
      const ics = await request
        .get(new URL(feed.url).pathname.replace(/^/, origin))
        .then((r) => r.text());
      expect(ics).toContain('UID:party-' + party.id + '@taleshelf');

      expect(
        (await api.post('/api/parties/' + party.id + '/cancel', { headers: host.headers })).ok(),
      ).toBeTruthy();
      const cancelled = await guest.page.request.get('/api/me/notifications').then((r) => r.json());
      expect(cancelled.items[0]).toMatchObject({ party: { event: 'CANCELLED' } });
      expect(
        (
          await guest.page.request.post('/api/parties/' + party.id + '/response', {
            headers: guest.headers,
            data: { response: 'NO' },
          })
        ).status(),
      ).toBe(400);
      expect(errors).toEqual([]);
    } finally {
      await host.context.close();
      await guest.context.close();
      await stranger.context.close();
    }
  },
);

test(
  'date polls, invitation links for people without an account and dragging invitations',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const host = await member(browser, request);
    const guest = await member(browser, request);
    const outsider = await browser.newContext({ baseURL: origin, locale: 'de-DE' });
    const errors: string[] = [];
    for (const page of [host.page, guest.page])
      page.on('pageerror', (error) => errors.push(error.message));
    try {
      await befriend(host, guest);
      const movie = (
        await host.page.request.get('/api/catalog/resolve/MOVIE/13').then((r) => r.json())
      ).id;
      const api = host.page.request;
      const pad = (value: number) => String(value).padStart(2, '0');
      const localDay = (date: Date) =>
        date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
      const evening = (days: number) => {
        const date = new Date();
        date.setDate(date.getDate() + days);
        date.setHours(20, 0, 0, 0);
        return date;
      };
      const [first, second] = [evening(1), evening(2)];

      // A poll with two dates, a friend and a shared link.
      const poll = await api
        .post('/api/parties', {
          headers: host.headers,
          data: {
            mediaId: movie,
            options: [first.toISOString(), second.toISOString()],
            guests: [guest.username],
            link: true,
          },
        })
        .then((r) => r.json());
      expect(poll).toMatchObject({ startsAt: null, options: [{}, {}], invitees: [] });
      expect(poll.inviteUrl).toMatch(/\/invite\/[A-Za-z0-9_-]{43}$/);
      const [optionA, optionB] = poll.options as { id: string; startsAt: string }[];

      // The friend votes; the host hears about the first vote.
      expect(
        (
          await guest.page.request.post('/api/parties/' + poll.id + '/response', {
            headers: guest.headers,
            data: { votes: { [optionA!.id]: 'YES', [optionB!.id]: 'NO' } },
          })
        ).ok(),
      ).toBeTruthy();
      const voted = await api.get('/api/me/notifications').then((r) => r.json());
      expect(voted.items[0]).toMatchObject({ party: { id: poll.id, event: 'VOTE' } });
      // Votes only for dates of this poll.
      expect(
        (
          await guest.page.request.post('/api/parties/' + poll.id + '/response', {
            headers: guest.headers,
            data: { votes: { [randomUUID()]: 'YES' } },
          })
        ).status(),
      ).toBe(400);
      await guest.page.goto('/parties');
      const guestCard = guest.page.locator('#party-' + poll.id);
      const secondRow = guestCard.locator('.party-poll li').nth(1);
      await secondRow.getByRole('button', { name: 'Vielleicht' }).click();
      await expect(secondRow.getByRole('button', { name: 'Vielleicht' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );

      // Someone without an account answers via the shared link and gets a personal link.
      const shared = new URL(poll.inviteUrl).pathname;
      const sharedToken = shared.split('/').pop()!;
      const visitor = await outsider.newPage();
      visitor.on('pageerror', (error) => errors.push(error.message));
      await visitor.goto(shared);
      await expect(visitor.getByText('lädt dich ein')).toBeVisible();
      await visitor.getByLabel('Dein Name').fill('Oma Inge');
      await visitor
        .locator('.invite-poll li')
        .first()
        .getByRole('button', { name: 'Passt', exact: true })
        .click();
      await visitor.getByRole('button', { name: 'Antwort senden' }).click();
      await expect(visitor.locator('.invite-personal')).toBeVisible();
      await expect(visitor).not.toHaveURL(new RegExp(sharedToken));
      const personal = new URL(visitor.url()).pathname;
      await visitor.screenshot({ path: 'test-results/invite-page.png', fullPage: true });
      const guestNotice = await api.get('/api/me/notifications').then((r) => r.json());
      expect(guestNotice.items[0]).toMatchObject({
        actor: null,
        party: { id: poll.id, event: 'VOTE', guestName: 'Oma Inge' },
      });
      // Back on the shared link, this device continues with the personal one.
      await visitor.goto(shared);
      await expect(visitor.getByRole('button', { name: 'Antwort aktualisieren' })).toBeVisible();
      await expect(visitor.getByLabel('Dein Name')).toHaveValue('Oma Inge');
      // The link shows counts, never other guests' names; answers only from Taleshelf's page.
      const view = await request.get(origin + '/api/invites/' + sharedToken).then((r) => r.json());
      expect(JSON.stringify(view)).not.toContain(guest.username);
      expect(view.options[0]).toMatchObject({ yes: 2 });
      expect(
        (
          await request.post(origin + '/api/invites/' + sharedToken + '/response', {
            headers: { origin: 'https://evil.example' },
            data: { name: 'X', response: 'YES' },
          })
        ).status(),
      ).toBe(403);
      expect((await request.get(origin + '/api/invites/' + 'x'.repeat(43))).status()).toBe(404);
      // E-mail invitations need SMTP; without it the host is told openly.
      const address = 'invite-' + randomBytes(4).toString('hex') + '@example.org';
      const mailed = await api.post('/api/parties/' + poll.id + '/mail', {
        headers: host.headers,
        data: { invites: [{ name: 'Tom', email: address }] },
      });
      expect(mailed.status()).toBe(poll.canMail ? 200 : 503);
      if (poll.canMail) {
        expect(await mailed.json()).toMatchObject({
          invitees: [{ name: 'Oma Inge' }, { name: 'Tom', viaMail: true, response: 'PENDING' }],
        });
        // Local stack: the worker delivers to Mailpit; the mail carries a personal link.
        const mailbox = process.env.MAILPIT_URL ?? 'http://127.0.0.1:4182';
        await expect
          .poll(
            async () =>
              (
                await request
                  .get(mailbox + '/api/v1/search?query=' + encodeURIComponent('to:' + address))
                  .then((r) => r.json())
                  .catch(() => ({ messages: [] }))
              ).messages?.length ?? 0,
            { timeout: 30000 },
          )
          .toBe(1);
      }

      // Poll dates show up in the own calendar as tentative entries.
      const mine = await api
        .get('/api/calendar/mine?from=' + localDay(first) + '&to=' + localDay(second))
        .then((r) => r.json());
      expect(mine.events.filter((event: { kind: string }) => event.kind === 'OPTION')).toHaveLength(
        2,
      );

      await guest.page.goto('/calendar');
      const pollDays = guest.page.locator('.mycal');
      await pollDays.scrollIntoViewIfNeeded();
      if (!(await pollDays.locator('[data-day="' + localDay(second) + '"]').count()))
        await pollDays.getByRole('button', { name: 'Nächster Monat' }).click();
      await expect(pollDays.locator('.mycal-grid .mycal-event.is-option')).toHaveCount(2);
      await pollDays.screenshot({ path: 'test-results/my-calendar-poll.png' });

      // The host fixes the first date: the votes for it become answers.
      await host.page.goto('/parties');
      const hostCard = host.page.locator('#party-' + poll.id);
      await expect(hostCard.locator('.party-poll li')).toHaveCount(2);
      await expect(hostCard.locator('.party-invite-panel')).toBeVisible();
      await hostCard.screenshot({ path: 'test-results/party-poll.png' });
      await hostCard
        .locator('.party-poll li')
        .first()
        .getByRole('button', { name: 'Festlegen' })
        .click();
      await host.page.getByRole('dialog').getByRole('button', { name: 'Festlegen' }).click();
      await expect
        .poll(async () => (await api.get('/api/parties/' + poll.id).then((r) => r.json())).startsAt)
        .toBe(optionA!.startsAt);
      const fixed = await api.get('/api/parties/' + poll.id).then((r) => r.json());
      expect(fixed).toMatchObject({
        options: [],
        guests: [{ response: 'YES' }],
      });
      expect(fixed.invitees[0]).toMatchObject({
        name: 'Oma Inge',
        response: 'YES',
        viaMail: false,
      });
      const ics = await request.get(
        origin + '/api/invites' + personal.replace('/invite', '') + '/ics',
      );
      expect(await ics.text()).toContain('UID:party-' + poll.id + '@taleshelf');

      // Dragging the invitation in the calendar moves it for everyone (after asking).
      const openDay = async (page: typeof host.page, day: string) => {
        const calendar = page.locator('.mycal');
        await calendar.scrollIntoViewIfNeeded();
        for (let step = 0; step < 2; step += 1) {
          if (await calendar.locator('[data-day="' + day + '"]').count()) break;
          await calendar.getByRole('button', { name: 'Nächster Monat' }).click();
        }
        // A week at the bottom edge would scroll while dragging, which ends the drag.
        await calendar
          .locator('[data-day="' + day + '"]')
          .evaluate((cell) => cell.scrollIntoView({ block: 'center' }));
        return calendar;
      };
      await host.page.goto('/calendar');
      let calendar = await openDay(host.page, localDay(second));
      const chip = calendar.locator('[data-day="' + localDay(first) + '"] .mycal-event.is-party a');
      await expect(chip).toHaveCount(1);
      await chip.dragTo(calendar.locator('[data-day="' + localDay(second) + '"]'));
      await host.page.getByRole('dialog').getByRole('button', { name: 'Verschieben' }).click();
      await expect
        .poll(async () => (await api.get('/api/parties/' + poll.id).then((r) => r.json())).startsAt)
        .toBe(second.toISOString());
      const moved = await guest.page.request.get('/api/me/notifications').then((r) => r.json());
      expect(moved.items[0]).toMatchObject({ party: { id: poll.id, event: 'CHANGED' } });

      // A guest dragging it suggests the new day to the host instead.
      const third = evening(3);
      await guest.page.goto('/calendar');
      calendar = await openDay(guest.page, localDay(third));
      await calendar
        .locator('[data-day="' + localDay(second) + '"] .mycal-event.is-party a')
        .dragTo(calendar.locator('[data-day="' + localDay(third) + '"]'));
      await guest.page.getByRole('dialog').getByRole('button', { name: 'Vorschlagen' }).click();
      await expect
        .poll(async () => (await api.get('/api/me/notifications').then((r) => r.json())).items[0])
        .toMatchObject({
          party: { id: poll.id, event: 'PROPOSAL', proposedAt: third.toISOString() },
        });

      // A renewed link locks the old one out; removing the link guest ends the personal link.
      await api.patch('/api/parties/' + poll.id, {
        headers: host.headers,
        data: { link: 'renew' },
      });
      expect((await request.get(origin + '/api/invites/' + sharedToken)).status()).toBe(404);
      expect(
        (await request.get(origin + '/api' + personal.replace('/invite', '/invites'))).ok(),
      ).toBeTruthy();
      await api.patch('/api/parties/' + poll.id, {
        headers: host.headers,
        data: { removeInvitees: [fixed.invitees[0].id] },
      });
      expect(
        (await request.get(origin + '/api' + personal.replace('/invite', '/invites'))).status(),
      ).toBe(404);
      expect(errors).toEqual([]);
    } finally {
      await host.context.close();
      await guest.context.close();
      await outsider.close();
    }
  },
);

test(
  'guests add poll dates, link guests get reminders by e-mail and see the host’s time',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const host = await member(browser, request);
    const guest = await member(browser, request);
    const outsider = await browser.newContext({ baseURL: origin, locale: 'de-DE' });
    const errors: string[] = [];
    for (const page of [host.page, guest.page])
      page.on('pageerror', (error) => errors.push(error.message));
    try {
      await befriend(host, guest);
      const api = host.page.request;
      // The host lives in New York; the guest keeps the default zone.
      expect(
        (
          await api.patch('/api/me/preferences', {
            headers: host.headers,
            data: { timezone: 'America/New_York' },
          })
        ).ok(),
      ).toBeTruthy();
      const movie = (await api.get('/api/catalog/resolve/MOVIE/13').then((r) => r.json())).id;
      const evening = (days: number) => {
        const date = new Date();
        date.setDate(date.getDate() + days);
        date.setHours(20, 0, 0, 0);
        return date.toISOString();
      };
      const poll = await api
        .post('/api/parties', {
          headers: host.headers,
          data: {
            mediaId: movie,
            options: [evening(2), evening(3)],
            guests: [guest.username],
            link: true,
            guestOptions: true,
          },
        })
        .then((r) => r.json());
      expect(poll).toMatchObject({
        guestOptions: true,
        canAddOption: false,
        hostTimezone: 'America/New_York',
      });

      // The friend adds a date: it joins the poll with their yes, and the host hears about it.
      const respond = (data: Record<string, unknown>) =>
        guest.page.request.post('/api/parties/' + poll.id + '/response', {
          headers: guest.headers,
          data,
        });
      const added = await respond({ addOption: evening(4) });
      expect(added.ok()).toBeTruthy();
      const withOption = await added.json();
      expect(withOption.options).toHaveLength(3);
      expect(withOption.options[2]).toMatchObject({
        startsAt: evening(4),
        addedBy: guest.displayName,
        mine: 'YES',
      });
      expect(withOption.canAddOption).toBe(true);
      const notices = await api.get('/api/me/notifications').then((r) => r.json());
      expect(notices.items[0]).toMatchObject({ party: { id: poll.id, event: 'OPTION' } });
      // Dates already in the poll and a third own date are refused.
      expect((await respond({ addOption: evening(2) })).status()).toBe(400);
      expect((await respond({ addOption: evening(5) })).ok()).toBeTruthy();
      expect((await respond({ addOption: evening(6) })).status()).toBe(400);

      // In the app the guest sees who added a date and the host's local time.
      await guest.page.goto('/parties');
      const card = guest.page.locator('#party-' + poll.id);
      await expect(card.locator('.party-poll li')).toHaveCount(4);
      await expect(card.getByText('von ' + guest.displayName).first()).toBeVisible();
      await expect(card.getByText(/Ortszeit bei/).first()).toBeVisible();
      await expect(card.getByRole('button', { name: 'Eigenen Termin vorschlagen' })).toHaveCount(0);
      await card.screenshot({ path: 'test-results/party-guest-options.png' });

      // A link guest answers, adds a date and asks for e-mails.
      const shared = new URL(poll.inviteUrl).pathname;
      const sharedToken = shared.split('/').pop()!;
      const address = 'guest-' + randomBytes(4).toString('hex') + '@example.org';
      const answered = await request.post(origin + '/api/invites/' + sharedToken + '/response', {
        headers: { origin },
        data: { name: 'Lea', addOption: evening(7) },
      });
      expect(answered.ok()).toBeTruthy();
      const personalToken = (await answered.json()).personalToken as string;
      const linkView = (await answered.json()) as {
        options: { byGuest: boolean }[];
        canAddOption: boolean;
        canMail: boolean;
        hostTimezone: string;
      };
      expect(linkView.options).toHaveLength(5);
      expect(linkView.options[4]).toMatchObject({ byGuest: true, yes: 1 });
      expect(linkView.hostTimezone).toBe('America/New_York');
      const guestNotice = await api.get('/api/me/notifications').then((r) => r.json());
      expect(guestNotice.items[0]).toMatchObject({
        actor: null,
        party: { id: poll.id, event: 'OPTION', guestName: 'Lea' },
      });

      const visitor = await outsider.newPage();
      visitor.on('pageerror', (error) => errors.push(error.message));
      await visitor.goto('/invite/' + personalToken);
      await expect(visitor.locator('.invite-poll li')).toHaveCount(5);
      await expect(visitor.getByText('von einem Gast vorgeschlagen').first()).toBeVisible();
      await expect(visitor.getByText(/Ortszeit bei/).first()).toBeVisible();
      if (!linkView.canMail) {
        await expect(visitor.locator('.invite-mail')).toHaveCount(0);
        expect(errors).toEqual([]);
        return;
      }
      await visitor.getByLabel('E-Mail-Adresse').fill(address);
      await visitor.getByRole('button', { name: 'Erinnern lassen' }).click();
      await expect(
        visitor.getByText(/Wir haben eine Bestätigung an gu\*\*\*@example\.org/),
      ).toBeVisible();
      await visitor.screenshot({ path: 'test-results/invite-mail-optin.png', fullPage: true });

      // Mails arrive through the worker in Mailpit; links in them are signed.
      const mailbox = process.env.MAILPIT_URL ?? 'http://127.0.0.1:4182';
      const mails = async () =>
        (
          await request
            .get(mailbox + '/api/v1/search?query=' + encodeURIComponent('to:' + address))
            .then((r) => r.json())
            .catch(() => ({ messages: [] }))
        ).messages as { ID: string; Subject: string }[];
      const mailText = async (subject: RegExp) => {
        await expect
          .poll(async () => (await mails()).some((mail) => subject.test(mail.Subject)), {
            timeout: 30000,
          })
          .toBe(true);
        const mail = (await mails()).find((item) => subject.test(item.Subject))!;
        return (await request.get(mailbox + '/api/v1/message/' + mail.ID).then((r) => r.json()))
          .Text as string;
      };
      const confirmText = await mailText(/Bitte bestätige/);
      const confirmUrl = confirmText.match(/https?:\/\/\S+\/invite\/mail\?\S+a=confirm/)![0];
      const confirmParams = new URL(confirmUrl).searchParams;
      // Opening does nothing; a forged signature or another origin changes nothing either.
      expect(
        (
          await request.post(origin + '/api/invites/mail', {
            headers: { origin: 'https://evil.example' },
            data: {
              invitee: confirmParams.get('i'),
              token: confirmParams.get('t'),
              action: 'confirm',
            },
          })
        ).status(),
      ).toBe(403);
      expect(
        await request
          .post(origin + '/api/invites/mail', {
            headers: { origin },
            data: { invitee: confirmParams.get('i'), token: 'A'.repeat(43), action: 'confirm' },
          })
          .then((r) => r.json()),
      ).toMatchObject({ ok: false });
      await visitor.goto(new URL(confirmUrl).pathname + new URL(confirmUrl).search);
      await expect(visitor.getByText('E-Mails zur Einladung bestätigen')).toBeVisible();
      await visitor.getByRole('button', { name: 'Bestätigen' }).click();
      await expect(visitor.getByRole('heading', { name: 'Bestätigt' })).toBeVisible();
      const confirmed = await request
        .get(origin + '/api/invites/' + personalToken)
        .then((r) => r.json());
      expect(confirmed.me.email).toEqual({ address: 'gu***@example.org', confirmed: true });

      // The host fixes a date: the link guest hears about it, then about the cancellation.
      await api.patch('/api/parties/' + poll.id, {
        headers: host.headers,
        data: { startsAt: evening(4), location: 'Bei Sam' },
      });
      const changed = await mailText(/Neuer Stand/);
      expect(changed).toContain('Bei Sam');
      expect(changed).toContain('/invite/' + personalToken);
      const stopUrl = changed.match(/https?:\/\/\S+\/invite\/mail\?\S+a=stop/)![0];
      await api.post('/api/parties/' + poll.id + '/cancel', { headers: host.headers, data: {} });
      await mailText(/Abgesagt/);

      // Unsubscribing deletes the address; the old link then no longer works.
      await visitor.goto(new URL(stopUrl).pathname + new URL(stopUrl).search);
      await visitor.getByRole('button', { name: 'Keine E-Mails mehr' }).click();
      await expect(visitor.getByRole('heading', { name: 'Abgemeldet' })).toBeVisible();
      const stopped = await request
        .get(origin + '/api/invites/' + personalToken)
        .then((r) => r.json());
      expect(stopped.me.email).toBeNull();
      await visitor.goto(new URL(stopUrl).pathname + new URL(stopUrl).search);
      await visitor.getByRole('button', { name: 'Keine E-Mails mehr' }).click();
      await expect(
        visitor.getByRole('heading', { name: 'Dieser Link gilt nicht mehr' }),
      ).toBeVisible();
      expect(errors).toEqual([]);
    } finally {
      await host.context.close();
      await guest.context.close();
      await outsider.close();
    }
  },
);

test('moderation log, daily reminder by e-mail and the watch night reminder notice', async ({
  browser,
  request,
}) => {
  test.setTimeout(240000);
  const owner = await member(browser, request);
  const helper = await member(browser, request);
  const errors: string[] = [];
  owner.page.on('pageerror', (error) => errors.push(error.message));
  try {
    const slug = 'log_' + randomBytes(4).toString('hex');
    const api = owner.page.request;
    await api.post('/api/community/channels', {
      headers: owner.headers,
      data: { slug, name: 'Protokoll-Test', access: 'OPEN' },
    });
    await helper.page.request.put('/api/community/channels/' + slug + '/membership', {
      headers: helper.headers,
    });
    await api.put('/api/community/channels/' + slug + '/moderators/' + helper.username, {
      headers: owner.headers,
      data: { role: 'MODERATOR' },
    });
    await api.patch('/api/community/channels/' + slug, {
      headers: owner.headers,
      data: { tags: ['test'] },
    });
    const post = await helper.page.request
      .post('/api/community/posts', {
        headers: helper.headers,
        data: { community: slug, title: 'Wird angepinnt' },
      })
      .then((r) => r.json());
    await api.post('/api/community/posts/' + post.id + '/moderation', {
      headers: owner.headers,
      data: { action: 'pin' },
    });
    // Only moderation reads the log; members do not.
    const outsider = await request.get(origin + '/api/community/channels/' + slug + '/log');
    expect([401, 403]).toContain(outsider.status());
    const log = await api.get('/api/community/channels/' + slug + '/log').then((r) => r.json());
    expect(log.items.map((entry: { action: string }) => entry.action)).toEqual([
      'post_pin',
      'settings',
      'role',
      'created',
    ]);
    expect(log.items[2]).toMatchObject({
      target: { username: helper.username },
      detail: 'MODERATOR',
    });
    await owner.page.goto('/community/c/' + slug + '?manage=log');
    const dialog = owner.page.getByRole('dialog', { name: /Mitglieder von/ });
    await expect(dialog.locator('.mod-log li')).toHaveCount(4);
    await expect(dialog).toContainText('hat einen Beitrag angepinnt von');
    await expect(dialog).toContainText('hat die Einstellungen geändert · Tags');
    await dialog.screenshot({ path: 'test-results/modlog.png' });
    await owner.page.keyboard.press('Escape');

    // Daily reminder by e-mail: allowed now and switchable in the calendar dialog.
    const settings = await api.get('/api/me/notifications/settings').then((r) => r.json());
    const saved = await api
      .put('/api/me/notifications/settings', {
        headers: owner.headers,
        data: { ...settings.settings, DAILY_EPISODES: { app: false, email: true } },
      })
      .then((r) => r.json());
    expect(saved.settings.DAILY_EPISODES).toEqual({ app: false, email: true });
    await owner.page.goto('/calendar');
    await owner.page.getByRole('button', { name: /Tägliche Erinnerung|Erinnerung um/ }).click();
    const digest = owner.page.getByRole('dialog', { name: 'Tägliche Erinnerung' });
    await expect(digest.getByRole('switch', { name: /Per E-Mail erinnern/ })).toBeChecked();
    await expect(digest.getByText('Uhrzeit', { exact: true })).toBeVisible();
    await digest.screenshot({ path: 'test-results/digest-email.png' });
    expect(errors).toEqual([]);
  } finally {
    await owner.context.close();
    await helper.context.close();
  }
});

test(
  'watch circles: invitations, independent votes, the joint pick and a watch night for the circle',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240_000);
    const owner = await member(browser, request);
    const friend = await member(browser, request);
    const other = await member(browser, request);
    try {
      // The owner is friends with both; the two others do not know each other.
      await befriend(owner, friend);
      await befriend(owner, other);
      const resolve = (tmdb: number) =>
        owner.page.request
          .get('/api/catalog/resolve/MOVIE/' + tmdb)
          .then((r) => r.json())
          .then((body: { id: string }) => body.id);
      const forrest = await resolve(13);
      const fight = await resolve(550);

      // Only friends get an invitation; other names are left out.
      const stranger = await owner.page.request.post('/api/circles', {
        headers: owner.headers,
        data: { name: 'Nur ich', invite: [friend.username.replace('soc_', 'soc_x')] },
      });
      expect(stranger.ok()).toBeTruthy();
      const lonely = (await stranger.json()) as { id: string; members: unknown[] };
      expect(lonely.members).toHaveLength(1);
      expect(
        (
          await owner.page.request.delete('/api/circles/' + lonely.id, { headers: owner.headers })
        ).ok(),
      ).toBeTruthy();

      await owner.page.goto('/circles');
      await expect(
        owner.page.getByRole('heading', { name: 'Noch keine Watch Circles' }),
      ).toBeVisible();
      await owner.page.getByRole('button', { name: 'Neuer Kreis' }).click();
      const create = owner.page.getByRole('dialog');
      await create.getByLabel('Name').fill('Dienstagsrunde');
      await create.getByRole('checkbox', { name: friend.displayName }).check();
      await create.getByRole('checkbox', { name: other.displayName }).check();
      await create.getByRole('button', { name: 'Kreis erstellen' }).click();
      await expect(owner.page).toHaveURL(/\/circles\/[0-9a-f-]{36}$/);
      const circleId = owner.page.url().split('/').at(-1)!;
      await expect(owner.page.getByRole('heading', { name: 'Dienstagsrunde' })).toBeVisible();

      // Invitations show up as notifications and on /circles; only joining reveals the circle.
      const invited = await friend.page.request.get('/api/me/notifications').then((r) => r.json());
      expect(
        (invited.items as { circle: { id: string; event: string } | null }[]).some(
          (item) => item.circle?.id === circleId && item.circle.event === 'INVITE',
        ),
      ).toBeTruthy();
      expect((await friend.page.request.get('/api/circles/' + circleId)).status()).toBe(404);
      await friend.page.goto('/circles');
      await expect(friend.page.getByRole('heading', { name: 'Einladungen' })).toBeVisible();
      await expect(friend.page.getByText(owner.displayName + ' lädt dich ein')).toBeVisible();
      await friend.page.getByRole('button', { name: 'Beitreten' }).click();
      await expect(friend.page).toHaveURL(origin + '/circles/' + circleId);
      expect(
        (
          await other.page.request.put('/api/circles/' + circleId + '/membership', {
            headers: other.headers,
          })
        ).ok(),
      ).toBeTruthy();
      const joined = await owner.page.request.get('/api/me/notifications').then((r) => r.json());
      expect(
        (joined.items as { circle: { event: string } | null }[]).filter(
          (item) => item.circle?.event === 'JOINED',
        ),
      ).toHaveLength(2);

      // The owner proposes a title through the search; proposing counts as a yes.
      await owner.page.reload();
      await owner.page.getByRole('button', { name: 'Titel vorschlagen' }).first().click();
      const propose = owner.page.getByRole('dialog');
      await propose.getByRole('combobox').fill('Forrest Gump');
      await propose
        .getByRole('option', { name: /Forrest Gump/ })
        .first()
        .click();
      await propose.getByLabel(/Notiz/).fill('Klassiker');
      await propose.getByRole('button', { name: 'Vorschlagen' }).click();
      await expect(owner.page.getByText('„Forrest Gump“ vorgeschlagen')).toBeVisible();
      const again = await owner.page.request.post('/api/circles/' + circleId + '/candidates', {
        headers: owner.headers,
        data: { mediaId: forrest },
      });
      expect(again.status()).toBe(409);

      // Votes stay hidden until one's own vote.
      type Detail = {
        pick: string[];
        candidates: {
          id: string;
          media: { id: string };
          myVote: string | null;
          votes: { yes: number; no: number; missing: number } | null;
          reasons: string[];
        }[];
        sessions: { id: string; media: { id: string } }[];
      };
      const detail = (who: typeof owner) =>
        who.page.request.get('/api/circles/' + circleId).then((r) => r.json() as Promise<Detail>);
      const before = (await detail(friend)).candidates[0]!;
      expect(before.media.id).toBe(forrest);
      expect(before.votes).toBeNull();
      expect(before.reasons).not.toContain('WAITING');
      await friend.page.reload();
      const card = friend.page.locator('.circle-candidate', { hasText: 'Forrest Gump' });
      await expect(card.getByText('Stimm ab, um die Stimmen der anderen zu sehen.')).toBeVisible();
      await expect(
        card.getByText('Vorgeschlagen von ' + owner.displayName + ': „Klassiker“'),
      ).toBeVisible();
      await card.getByRole('button', { name: 'Ja', exact: true }).click();
      await expect(card.getByText('2 × Ja')).toBeVisible();
      await expect(card.getByText('1 Stimme fehlt')).toBeVisible();
      await expect(card.getByText(owner.displayName + ': Ja')).toBeVisible();
      await expect(
        friend.page.locator('.circle-candidates.is-pick .circle-candidate', {
          hasText: 'Forrest Gump',
        }),
      ).toBeVisible();

      // One "not tonight" moves a title out of the pick; another title takes its place.
      const vote = (who: typeof owner, candidate: string, value: string | null) =>
        who.page.request.put('/api/circles/' + circleId + '/candidates/' + candidate + '/vote', {
          headers: who.headers,
          data: { vote: value },
        });
      expect((await vote(other, before.id, 'NO')).ok()).toBeTruthy();
      const second = await other.page.request.post('/api/circles/' + circleId + '/candidates', {
        headers: other.headers,
        data: { mediaId: fight },
      });
      expect(second.ok()).toBeTruthy();
      const afterNo = await detail(friend);
      const fightId = afterNo.candidates.find((item) => item.media.id === fight)!.id;
      expect(afterNo.pick).toEqual([fightId]);
      expect(afterNo.candidates.find((item) => item.id === before.id)!.reasons).toContain(
        'OBJECTION',
      );
      // Members cannot remove other people's proposals.
      expect(
        (
          await friend.page.request.delete('/api/circles/' + circleId + '/candidates/' + fightId, {
            headers: friend.headers,
          })
        ).status(),
      ).toBe(403);

      // Planning from the circle invites the other members, even ones who are not friends.
      await friend.page.reload();
      const pickCard = friend.page.locator('.circle-candidates.is-pick .circle-candidate', {
        hasText: 'Fight Club',
      });
      await friend.page
        .locator('.circle-page')
        .screenshot({ path: 'test-results/circle-page.png' });
      await pickCard.getByRole('button', { name: 'Als Watch-Abend planen' }).click();
      const plan = friend.page.getByRole('dialog');
      await plan.getByRole('button', { name: 'Einladen (2)' }).click();
      await expect(plan).toBeHidden();
      await expect
        .poll(async () => (await detail(other)).sessions.map((item) => item.media.id))
        .toEqual([fight]);
      const parties = await other.page.request
        .get('/api/parties?scope=upcoming')
        .then((r) => r.json());
      expect(
        (parties.items as { media: { id: string } }[]).some((item) => item.media.id === fight),
      ).toBeTruthy();
      // Without the circle, a party with a non-friend is refused.
      const direct = await friend.page.request.post('/api/parties', {
        headers: friend.headers,
        data: {
          mediaId: forrest,
          kind: 'HOME',
          startsAt: new Date(Date.now() + 86_400_000).toISOString(),
          guests: [other.username],
        },
      });
      expect(direct.ok()).toBeFalsy();

      // A removed member loses access and their votes.
      expect(
        (
          await owner.page.request.delete(
            '/api/circles/' + circleId + '/members/' + other.username,
            {
              headers: owner.headers,
            },
          )
        ).ok(),
      ).toBeTruthy();
      expect((await other.page.request.get('/api/circles/' + circleId)).status()).toBe(404);
      const afterRemoval = await detail(owner);
      const forrestAfter = afterRemoval.candidates.find((item) => item.id === before.id)!;
      expect(forrestAfter.votes).toMatchObject({ yes: 2, no: 0, missing: 0 });
      expect(afterRemoval.pick).toContain(before.id);

      // Marking as done moves a title out of the choice.
      await owner.page.reload();
      await owner.page
        .locator('.circle-candidate', { hasText: 'Forrest Gump' })
        .getByRole('button', { name: 'Erledigt' })
        .click();
      await expect(owner.page.getByText('1 gesehener oder beiseitegelegter Titel')).toBeVisible();

      // When the owner leaves, the longest-standing member takes over.
      await owner.page.getByRole('button', { name: 'Verlassen' }).click();
      await owner.page.getByRole('dialog').getByRole('button', { name: 'Verlassen' }).click();
      await expect(owner.page).toHaveURL(origin + '/circles');
      const list = await friend.page.request.get('/api/circles').then((r) => r.json());
      expect(list.items[0]).toMatchObject({ id: circleId, role: 'OWNER', memberCount: 1 });
    } finally {
      await owner.context.close();
      await friend.context.close();
      await other.context.close();
    }
  },
);

test(
  'watch circles: a series watched together, suggestions by opt-in and voting by link',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240_000);
    const owner = await member(browser, request);
    const friend = await member(browser, request);
    const guestContext = await browser.newContext({ baseURL: origin, locale: 'de-DE' });
    try {
      await befriend(owner, friend);
      const resolve = (type: 'MOVIE' | 'TV', tmdb: number) =>
        owner.page.request
          .get('/api/catalog/resolve/' + type + '/' + tmdb)
          .then((r) => r.json())
          .then((body: { id: string }) => body.id);
      const show = await resolve('TV', 1396);
      const forrest = await resolve('MOVIE', 13);
      const planned = await resolve('MOVIE', 680);
      const created = await owner.page.request.post('/api/circles', {
        headers: owner.headers,
        data: { name: 'Serienabend', invite: [friend.username] },
      });
      expect(created.ok()).toBeTruthy();
      const circleId = ((await created.json()) as { id: string }).id;
      expect(
        (
          await friend.page.request.put('/api/circles/' + circleId + '/membership', {
            headers: friend.headers,
          })
        ).ok(),
      ).toBeTruthy();
      type Series = {
        id: string;
        media: { id: string };
        position: { season: number; episode: number } | null;
        watched: number;
        aired: number;
        mine: number;
      };
      type Detail = {
        series: Series[];
        link: { token: string; guests: number } | null;
        candidates: {
          id: string;
          media: { id: string };
          votes: { yes: number; guests: { name: string; vote: string }[] } | null;
        }[];
      };
      const detail = (who: typeof owner) =>
        who.page.request.get('/api/circles/' + circleId).then((r) => r.json() as Promise<Detail>);

      // The owner adds a series through the search; nobody's own progress changes.
      await owner.page.goto('/circles/' + circleId);
      await owner.page.getByRole('button', { name: 'Serie gemeinsam schauen' }).click();
      const add = owner.page.getByRole('dialog');
      await add.getByRole('combobox').fill('Breaking Bad');
      await add
        .getByRole('option', { name: /Breaking Bad/ })
        .first()
        .click();
      await expect(
        owner.page.getByText('Breaking Bad wird jetzt gemeinsam geschaut'),
      ).toBeVisible();
      const added = (await detail(owner)).series[0]!;
      expect(added).toMatchObject({ media: { id: show }, position: null, watched: 0, mine: 0 });
      expect(added.aired).toBeGreaterThan(10);

      // One click moves the circle on; the other members get one notice per series.
      const section = owner.page.locator('.circle-series-card', { hasText: 'Breaking Bad' });
      await section.getByRole('button', { name: /zusammen geschaut/ }).click();
      await expect(owner.page.getByText('Gemeinsamer Stand gespeichert')).toBeVisible();
      const move = (who: typeof owner, season: number, episode: number) =>
        who.page.request.put('/api/circles/' + circleId + '/series/' + added.id, {
          headers: who.headers,
          data: { season, episode },
        });
      expect((await move(owner, 1, 3)).ok()).toBeTruthy();
      expect((await move(owner, 99, 1)).status()).toBe(400);
      const notices = await friend.page.request.get('/api/me/notifications').then((r) => r.json());
      expect(
        (notices.items as { circle: { id: string; event: string } | null }[]).filter(
          (item) => item.circle?.id === circleId && item.circle.event === 'PROGRESS',
        ),
      ).toHaveLength(1);
      const shared = (await detail(friend)).series[0]!;
      expect(shared).toMatchObject({ position: { season: 1, episode: 3 }, watched: 3, mine: 0 });

      // Taking the position over only adds the missing episodes to the own progress.
      await friend.page.goto('/circles/' + circleId);
      await friend.page
        .locator('.circle-series-card', { hasText: 'Breaking Bad' })
        .getByRole('button', { name: 'Bei mir eintragen' })
        .click();
      await expect(friend.page.getByText('Folgen in deinem Fortschritt eingetragen')).toBeVisible();
      expect((await detail(friend)).series[0]!.mine).toBe(3);
      expect((await detail(owner)).series[0]!.mine).toBe(0);
      await friend.page
        .locator('.circle-section', { hasText: 'Gemeinsam schauen' })
        .screenshot({ path: 'test-results/circle-series.png' });

      // Suggestions come only from watchlists that are shared, without names.
      expect(
        (
          await friend.page.request.put('/api/library/' + planned, {
            headers: friend.headers,
            data: { status: 'PLANNING' },
          })
        ).ok(),
      ).toBeTruthy();
      const suggestions = () =>
        owner.page.request.get('/api/circles/' + circleId + '/suggestions').then((r) => r.json());
      expect(await suggestions()).toMatchObject({ sharing: 0, items: [] });
      expect(
        (
          await friend.page.request.patch('/api/circles/' + circleId + '/membership', {
            headers: friend.headers,
            data: { shareWatchlist: true },
          })
        ).ok(),
      ).toBeTruthy();
      const offered = await suggestions();
      expect(offered.sharing).toBe(1);
      expect(offered.items).toEqual([
        expect.objectContaining({ media: expect.objectContaining({ id: planned }), lists: 1 }),
      ]);
      expect(JSON.stringify(offered)).not.toContain(friend.username);

      // Only admins open the link; guests vote under a name and never see members.
      expect(
        (
          await owner.page.request.post('/api/circles/' + circleId + '/candidates', {
            headers: owner.headers,
            data: { mediaId: forrest },
          })
        ).ok(),
      ).toBeTruthy();
      expect(
        (
          await friend.page.request.put('/api/circles/' + circleId + '/link', {
            headers: friend.headers,
            data: { days: 7 },
          })
        ).status(),
      ).toBe(403);
      expect(
        (
          await owner.page.request.put('/api/circles/' + circleId + '/link', {
            headers: owner.headers,
            data: { days: 7 },
          })
        ).ok(),
      ).toBeTruthy();
      const token = (await detail(owner)).link!.token;
      expect((await detail(friend)).link).toBeNull();
      const guest = await guestContext.newPage();
      await guest.goto('/vote/' + token);
      await expect(guest.getByRole('heading', { name: 'Serienabend' })).toBeVisible();
      await expect(guest.getByText(friend.displayName)).toHaveCount(0);
      const vote = guest.locator('.circle-vote-list li', { hasText: 'Forrest Gump' });
      await expect(vote.getByText('Stimm ab, um die Stimmen der anderen zu sehen.')).toBeVisible();
      await guest.getByLabel('Dein Name').fill('Oma Gerda');
      await vote.getByRole('button', { name: 'Ja', exact: true }).click();
      await guest.getByRole('button', { name: 'Stimmen senden' }).click();
      await expect(guest.getByText('Stimmen gespeichert')).toBeVisible();
      await expect(guest.getByText('Du stimmst als Oma Gerda ab.')).toBeVisible();
      await expect(vote.getByText('2 × Ja')).toBeVisible();
      await expect(guest).not.toHaveURL(new RegExp(token));
      await guest.screenshot({ path: 'test-results/circle-vote.png', fullPage: true });
      const tallied = (await detail(owner)).candidates.find((item) => item.media.id === forrest)!;
      expect(tallied.votes?.guests).toEqual([{ name: 'Oma Gerda', vote: 'YES' }]);
      // A write without the app's origin is refused.
      const foreign = await request.post(origin + '/api/circle-links/' + token + '/votes', {
        headers: { origin: 'https://evil.example' },
        data: { name: 'Fremd', votes: { [tallied.id]: 'NO' } },
      });
      expect(foreign.ok()).toBeFalsy();

      // Closing the link removes the guests and their votes at once.
      expect(
        (
          await owner.page.request.delete('/api/circles/' + circleId + '/link', {
            headers: owner.headers,
          })
        ).ok(),
      ).toBeTruthy();
      expect((await request.get(origin + '/api/circle-links/' + token)).status()).toBe(404);
      const closed = (await detail(owner)).candidates.find((item) => item.media.id === forrest)!;
      expect(closed.votes?.guests).toEqual([]);
      await guest.reload();
      await expect(guest.getByText('Dieser Link gilt nicht mehr')).toBeVisible();
    } finally {
      await guestContext.close();
      await owner.context.close();
      await friend.context.close();
    }
  },
);

test(
  'shared lists: invitations among friends, shared editing, owner rights and leaving',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(180_000);
    const owner = await member(browser, request);
    const friend = await member(browser, request);
    const stranger = await member(browser, request);
    try {
      await befriend(owner, friend);
      const resolve = (tmdb: number) =>
        owner.page.request
          .get('/api/catalog/resolve/MOVIE/' + tmdb)
          .then((r) => r.json())
          .then((body: { id: string }) => body.id);
      const first = await resolve(13);
      const second = await resolve(680);
      const created = await owner.page.request.post('/api/lists', {
        headers: owner.headers,
        data: { name: 'Filmabend-Ideen', private: true },
      });
      expect(created.ok()).toBeTruthy();
      const listId = ((await created.json()) as { id: string }).id;
      expect(
        (
          await owner.page.request.put('/api/lists/' + listId + '/items/' + first, {
            headers: owner.headers,
          })
        ).ok(),
      ).toBeTruthy();
      const invite = (usernames: string[]) =>
        owner.page.request.post('/api/lists/' + listId + '/members', {
          headers: owner.headers,
          data: { usernames },
        });

      // Only friends can be invited; the list stays closed until the invitation is accepted.
      expect((await invite([stranger.username])).status()).toBe(400);
      expect((await invite([friend.username])).ok()).toBeTruthy();
      const page = (who: typeof owner) => who.page.request.get('/api/lists').then((r) => r.json());
      const pending = await page(friend);
      expect(pending.invites).toEqual([
        expect.objectContaining({
          list: { id: listId, name: 'Filmabend-Ideen', count: 1 },
          owner: expect.objectContaining({ username: owner.username }),
        }),
      ]);
      expect((await friend.page.request.get('/api/lists/' + listId)).status()).toBe(404);
      expect(
        (
          await friend.page.request.put('/api/lists/' + listId + '/items/' + second, {
            headers: friend.headers,
          })
        ).status(),
      ).toBe(404);
      const notices = await friend.page.request.get('/api/me/notifications').then((r) => r.json());
      expect(
        (notices.items as { list: { id: string; event: string } | null }[]).some(
          (item) => item.list?.id === listId && item.list.event === 'INVITE',
        ),
      ).toBeTruthy();

      // Accepting in the library opens the list; members add titles like the owner.
      await friend.page.goto('/library');
      const invitation = friend.page.locator('.list-invites li', { hasText: 'Filmabend-Ideen' });
      await expect(invitation).toContainText(
        owner.displayName + ' lädt dich auf „Filmabend-Ideen“ ein',
      );
      await invitation.getByRole('button', { name: 'Annehmen' }).click();
      await expect(friend.page).toHaveURL(new RegExp('list=' + listId));
      await expect(friend.page.getByRole('heading', { name: 'Filmabend-Ideen' })).toBeVisible();
      await expect(friend.page.getByText('Liste von ' + owner.displayName)).toBeVisible();
      expect(
        (
          await friend.page.request.put('/api/lists/' + listId + '/items/' + second, {
            headers: friend.headers,
          })
        ).ok(),
      ).toBeTruthy();
      const membership = await friend.page.request
        .get('/api/lists/membership/' + second)
        .then((r) => r.json());
      expect(membership.listIds).toContain(listId);
      // Name, visibility, members and deletion stay with the owner.
      expect(
        (
          await friend.page.request.patch('/api/lists/' + listId, {
            headers: friend.headers,
            data: { name: 'Meine Liste' },
          })
        ).status(),
      ).toBe(403);
      expect(
        (
          await friend.page.request.delete('/api/lists/' + listId, { headers: friend.headers })
        ).status(),
      ).toBe(403);
      expect(
        (
          await friend.page.request.post('/api/lists/' + listId + '/members', {
            headers: friend.headers,
            data: { usernames: [owner.username] },
          })
        ).status(),
      ).toBe(403);

      // The owner sees who added what and who joined.
      type Detail = {
        shared: { mine: boolean; members: number } | null;
        members: { user: { username: string }; joined: boolean }[];
        items: { media: { id: string }; addedBy: { username: string } | null }[];
      };
      const detail = (await owner.page.request
        .get('/api/lists/' + listId)
        .then((r) => r.json())) as Detail;
      expect(detail.shared).toMatchObject({ mine: true, members: 1 });
      expect(detail.members).toEqual([
        expect.objectContaining({
          user: expect.objectContaining({ username: friend.username }),
          joined: true,
        }),
      ]);
      expect(detail.items.find((item) => item.media.id === second)!.addedBy?.username).toBe(
        friend.username,
      );
      const joinedNotice = await owner.page.request
        .get('/api/me/notifications')
        .then((r) => r.json());
      expect(
        (joinedNotice.items as { list: { id: string; event: string } | null }[]).some(
          (item) => item.list?.id === listId && item.list.event === 'JOINED',
        ),
      ).toBeTruthy();
      // A private list stays off the owner's profile for everybody else.
      const profile = await stranger.page.request
        .get('/api/users/' + owner.username + '/lists')
        .then((r) => r.json());
      expect((profile.items ?? []) as unknown[]).toHaveLength(0);
      await owner.page.goto('/library?list=' + listId);
      await expect(owner.page.getByText('von ' + friend.displayName)).toBeVisible();
      await owner.page.getByRole('button', { name: 'Teilen' }).click();
      const share = owner.page.getByRole('dialog');
      await expect(share.getByText(friend.displayName)).toBeVisible();
      await owner.page
        .locator('.library-main')
        .screenshot({ path: 'test-results/shared-list.png' });
      await share.getByRole('button', { name: 'Schließen' }).click();

      // Leaving keeps what one added; the owner can take people off again.
      await friend.page.reload();
      await friend.page.getByRole('button', { name: 'Verlassen' }).click();
      await friend.page.getByRole('dialog').getByRole('button', { name: 'Verlassen' }).click();
      await expect(friend.page.getByText('Du hast „Filmabend-Ideen“ verlassen')).toBeVisible();
      const after = await page(friend);
      expect((after.items as { id: string }[]).some((item) => item.id === listId)).toBeFalsy();
      const kept = (await owner.page.request
        .get('/api/lists/' + listId)
        .then((r) => r.json())) as Detail;
      expect(kept.items.map((item) => item.media.id)).toContain(second);
      expect(kept.members).toEqual([]);
      expect((await invite([friend.username])).ok()).toBeTruthy();
      expect(
        (
          await owner.page.request.delete('/api/lists/' + listId + '/members/' + friend.username, {
            headers: owner.headers,
          })
        ).ok(),
      ).toBeTruthy();
      expect((await page(friend)).invites).toEqual([]);
      const cleared = await friend.page.request.get('/api/me/notifications').then((r) => r.json());
      expect(
        (cleared.items as { list: { id: string } | null }[]).some(
          (item) => item.list?.id === listId,
        ),
      ).toBeFalsy();
    } finally {
      await owner.context.close();
      await friend.context.close();
      await stranger.context.close();
    }
  },
);
