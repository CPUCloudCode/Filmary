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
  const subject = result.headers().location!.split('/').at(-1)!;
  subjects.push(subject);
  if (staffRole) {
    const headers = await admin(request);
    const role = await request.get(identity + '/admin/realms/filmary/roles/' + staffRole, {
      headers,
    });
    expect(role.ok()).toBeTruthy();
    const mapped = await request.post(
      identity + '/admin/realms/filmary/users/' + subject + '/role-mappings/realm',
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
    await request.delete(identity + '/admin/realms/filmary/users/' + subject, {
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
        .get('/api/community/channels?kind=TITLE&tag=kult&access=closed&language=de&media=' + movie)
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
      await guest.page.goto('/community/channels?tag=kult');
      await expect(guest.page.locator('.channel-list')).toContainText('c/' + slug);
      await guest.page.screenshot({ path: 'test-results/community-directory.png' });
      await guest.page.goto('/media/' + movie);
      const section = guest.page.locator('.media-communities');
      await expect(section).toContainText('c/' + slug);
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
      expect(planned).toMatchObject({ status: 'PLANNING', visibility: 'PRIVATE' });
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
      expect(ics).toContain('UID:party-' + party.id + '@filmary');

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
      // The link shows counts, never other guests' names; answers only from Filmary's page.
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
      expect(await ics.text()).toContain('UID:party-' + poll.id + '@filmary');

      // Dragging the invitation in the calendar moves it for everyone (after asking).
      const openDay = async (page: typeof host.page, day: string) => {
        const calendar = page.locator('.mycal');
        await calendar.scrollIntoViewIfNeeded();
        for (let step = 0; step < 2; step += 1) {
          if (await calendar.locator('[data-day="' + day + '"]').count()) break;
          await calendar.getByRole('button', { name: 'Nächster Monat' }).click();
        }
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
