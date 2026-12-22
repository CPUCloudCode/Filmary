import {
  publishFixtureProfile,
  test,
  expect,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Page,
} from './fixtures';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { APP_VERSION } from '../../packages/contracts/src/index.js';

const appOrigin = process.env.APP_ORIGIN ?? 'http://localhost:4180';
const origin = process.env.SUPPORT_ORIGIN ?? 'http://localhost:4185';
const identity = process.env.IDENTITY_ORIGIN ?? 'http://localhost:4181';
const stepUpEnabled = process.env.STAFF_STEP_UP_ACR === '2';
const subjects: string[] = [];
let adminToken = '';
let adminExpiresAt = 0;
type Member = {
  context: BrowserContext;
  page: Page;
  headers: Record<string, string>;
  appHeaders: Record<string, string>;
  id: string;
  username: string;
  verifyStaff?: () => Promise<void>;
};
async function adminHeaders(request: APIRequestContext) {
  if (!adminToken || Date.now() >= adminExpiresAt) {
    const response = await request.post(identity + '/realms/master/protocol/openid-connect/token', {
      form: {
        client_id: 'admin-cli',
        grant_type: 'password',
        username: process.env.KEYCLOAK_ADMIN ?? '',
        password: process.env.KEYCLOAK_ADMIN_PASSWORD ?? '',
      },
    });
    expect(response.ok()).toBe(true);
    const token = await response.json();
    adminToken = token.access_token;
    adminExpiresAt = Date.now() + Math.max(1, Number(token.expires_in) - 5) * 1000;
  }
  return { Authorization: 'Bearer ' + adminToken };
}
async function member(
  browser: Browser,
  request: APIRequestContext,
  admin = false,
): Promise<Member> {
  const username = 'sp_' + randomBytes(6).toString('hex');
  const password = randomBytes(24).toString('hex');
  const otpSecret = admin && stepUpEnabled ? randomBytes(20).toString('hex') : undefined;
  const created = await request.post(identity + '/admin/realms/taleshelf/users', {
    headers: await adminHeaders(request),
    data: {
      username,
      email: username + '@example.test',
      emailVerified: true,
      enabled: true,
      credentials: [
        { type: 'password', value: password, temporary: false },
        ...(otpSecret
          ? [
              {
                type: 'otp',
                secretData: JSON.stringify({ value: otpSecret }),
                credentialData: JSON.stringify({
                  subType: 'totp',
                  digits: 6,
                  counter: 0,
                  period: 30,
                  algorithm: 'HmacSHA1',
                }),
              },
            ]
          : []),
      ],
    },
  });
  expect(created.status()).toBe(201);
  const subject = created.headers().location!.split('/').at(-1)!;
  subjects.push(subject);
  // Playwright clears test-results between runs; keep exact fixture IDs in ignored local state.
  await mkdir('.local', { recursive: true });
  const recorded = JSON.parse(
    await readFile('.local/support-e2e-subjects.json', 'utf8').catch(() => '[]'),
  ) as string[];
  await writeFile(
    '.local/support-e2e-subjects.json',
    JSON.stringify([...new Set([...recorded, subject])]),
  );
  if (admin) {
    const role = await request.get(identity + '/admin/realms/taleshelf/roles/admin', {
      headers: await adminHeaders(request),
    });
    expect(role.ok()).toBe(true);
    expect(
      (
        await request.post(
          identity + '/admin/realms/taleshelf/users/' + subject + '/role-mappings/realm',
          { headers: await adminHeaders(request), data: [await role.json()] },
        )
      ).ok(),
    ).toBe(true);
  }
  const context = await browser.newContext({
    baseURL: origin,
    locale: 'de-DE',
    viewport: { width: 1440, height: 1000 },
  });
  // A missing element fails the step with its name instead of running into the test timeout.
  context.setDefaultTimeout(30_000);
  const page = await context.newPage();
  let lastOtp = -1;
  const submitOtp = async () => {
    if (!otpSecret) return;
    await expect(page.locator('#otp')).toBeVisible({ timeout: 10000 });
    const now = Date.now();
    if (Math.floor(now / 30_000) === lastOtp)
      await new Promise((resolve) => setTimeout(resolve, 30_100 - (now % 30_000)));
    lastOtp = Math.floor(Date.now() / 30_000);
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(lastOtp));
    const digest = createHmac('sha1', otpSecret).update(counter).digest();
    const code = (digest.readUInt32BE(digest[19]! & 15) & 0x7fffffff) % 1_000_000;
    await page.locator('#otp').fill(String(code).padStart(6, '0'));
    await page.locator('#otp').press('Enter');
  };
  await page.goto(appOrigin + '/api/auth/login?returnTo=/');
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  await page.locator('#kc-login').click();
  if (otpSecret) await submitOtp();
  await expect(page).toHaveURL(appOrigin + '/');
  const appSession = await page.request.get(appOrigin + '/api/auth/session').then((r) => r.json());
  await publishFixtureProfile({
    page,
    headers: { Origin: appOrigin, 'x-csrf-token': appSession.csrfToken as string },
  });
  await page.goto(origin + '/api/auth/login?returnTo=/');
  // Keycloak reuses its existing login; the support client creates its own BFF session.
  await expect(page).toHaveURL(origin + '/');
  const session = await page.request.get(origin + '/api/auth/session').then((r) => r.json());
  expect(session.user.id).toBe(appSession.user.id);
  expect(session.csrfToken).not.toBe(appSession.csrfToken);
  const cookies = await context.cookies(origin);
  const appCookie = cookies.find((c) => c.name === 'taleshelf_session')!;
  const supportCookie = cookies.find((c) => c.name === 'taleshelf_support_session')!;
  expect(appCookie.httpOnly && supportCookie.httpOnly).toBe(true);
  expect(appCookie.value === supportCookie.value).toBe(false);
  await context.addCookies([
    {
      name: supportCookie.name,
      value: appCookie.value,
      url: origin,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
  expect(
    (await page.request.get(origin + '/api/auth/session').then((r) => r.json())).user,
  ).toBeNull();
  await context.addCookies([
    {
      name: supportCookie.name,
      value: supportCookie.value,
      url: origin,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
  const headers = { Origin: origin, 'x-csrf-token': session.csrfToken as string };
  return {
    context,
    page,
    username,
    id: session.user.id,
    headers,
    appHeaders: { Origin: appOrigin, 'x-csrf-token': appSession.csrfToken },
    ...(otpSecret
      ? {
          verifyStaff: async () => {
            await page.goto(origin + '/api/auth/staff-verify?returnTo=/staff/team');
            const passwordInput = page.locator('#password');
            await expect(passwordInput.or(page.locator('#otp'))).toBeVisible({ timeout: 10000 });
            if (await passwordInput.isVisible()) {
              const usernameInput = page.locator('#username');
              if ((await usernameInput.isVisible()) && (await usernameInput.isEditable()))
                await usernameInput.fill(username);
              await passwordInput.fill(password);
              await page.locator('#kc-login').click();
            }
            await submitOtp();
            await expect(page).toHaveURL(origin + '/staff/team');
            const verified = await page.request
              .get(origin + '/api/auth/session')
              .then((r) => r.json());
            headers['x-csrf-token'] = verified.csrfToken as string;
          },
        }
      : {}),
  };
}

test.beforeAll(async () => {
  if (!['localhost', '127.0.0.1'].includes(new URL(identity).hostname))
    throw new Error('Local fixtures only.');
  // Four members sign into both applications. Keep their real OIDC flows in a fresh
  // address-based authentication window after the preceding browser suites.
  test.setTimeout(90000);
  await new Promise((resolve) => setTimeout(resolve, 61000));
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
      await request.delete(identity + '/admin/realms/taleshelf/users/' + subject, {
        headers: await adminHeaders(request),
      });
});

test('support workspace: real SSO, private tickets, roles, moderation, ideas and editorial publishing', async ({
  browser,
  request,
}) => {
  test.setTimeout(360000);
  expect((await request.get(origin + '/api/staff/me')).status()).toBe(401);
  expect((await request.get(appOrigin + '/api/staff/me')).status()).toBe(404);
  expect((await request.get(origin + '/api/library')).status()).toBe(404);
  expect((await request.get(origin + '/api/support/tickets')).status()).toBe(401);
  expect((await request.get(origin + '/api/releases')).ok()).toBe(true);
  const staff = await member(browser, request, true);
  const ana = await member(browser, request);
  const ben = await member(browser, request);
  const expert = await member(browser, request);
  const editorial: { path: string; id: string }[] = [];
  const post = (m: Member, path: string, data: unknown) =>
    m.page.request.post((path.startsWith('/community/') ? appOrigin : origin) + '/api' + path, {
      headers: path.startsWith('/community/') ? m.appHeaders : m.headers,
      data,
    });
  const put = (m: Member, path: string, data: unknown) =>
    m.page.request.put('/api' + path, { headers: m.headers, data });
  const setRoles = (m: Member, target: Member, roles: string[], previousRoles: string[] = []) =>
    put(m, '/staff/team', { userId: target.id, previousRoles, roles });
  try {
    expect((await ana.page.request.get(origin + '/api/staff/me')).status()).toBe(403);
    expect(
      (
        await ana.page.request.post('/api/support/tickets', {
          data: { title: 'A useful question', body: 'How does this feature work?' },
          headers: { Origin: origin },
        })
      ).status(),
    ).toBe(403);
    if (staff.verifyStaff) {
      expect((await setRoles(staff, expert, ['COMMUNITY_EXPERT'])).status()).toBe(428);
      await staff.verifyStaff();
    }
    expect((await setRoles(staff, expert, ['COMMUNITY_EXPERT'])).ok()).toBe(true);
    expect(
      (await expert.page.request.get(origin + '/api/staff/me').then((r) => r.json())).permissions,
    ).toEqual(['community']);
    expect(
      (
        await expert.page.request
          .get(origin + '/api/staff/tickets?kind=SUPPORT')
          .then((r) => r.json())
      ).items,
    ).toEqual([]);
    expect((await setRoles(expert, ana, ['ADMIN'])).status()).toBe(403);
    expect((await setRoles(staff, ana, ['OWNER'])).status()).toBe(400);
    expect((await setRoles(staff, ana, ['ADMIN'])).status()).toBe(403);

    const ticketResponse = await post(ana, '/support/tickets', {
      title: 'E2E Supportanfrage',
      body: 'Die Anzeige in meiner Bibliothek ist unklar.',
      category: 'QUESTION',
    });
    expect(ticketResponse.ok()).toBe(true);
    const ticket = await ticketResponse.json();
    expect(
      (await ben.page.request.get(origin + '/api/support/tickets/' + ticket.id)).status(),
    ).toBe(404);
    expect(
      (await expert.page.request.get(origin + '/api/support/tickets/' + ticket.id)).status(),
    ).toBe(404);

    // Attachments: checked by their bytes, linked only by their uploader, private like the ticket.
    const upload = (m: Member, name: string, type: string, data: Buffer) =>
      m.page.request.post(origin + '/api/support/attachments?name=' + encodeURIComponent(name), {
        headers: { ...m.headers, 'content-type': type },
        data,
      });
    expect(
      (
        await upload(ana, 'fake.png', 'image/png', Buffer.from('<script>alert(1)</script>'))
      ).status(),
    ).toBe(400);
    expect(
      (
        await upload(ana, 'bild.svg', 'image/svg+xml', Buffer.from('<svg onload="alert(1)"/>'))
      ).status(),
    ).toBe(400);
    expect(
      (
        await ana.page.request.post(origin + '/api/support/attachments?name=x.txt', {
          headers: { 'content-type': 'text/plain' },
          data: Buffer.from('ohne CSRF'),
        })
      ).status(),
    ).toBe(403);
    // PDFs with scripts (also behind escaped names) are refused, plain documents pass.
    const pdf = (body: string) =>
      Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog ' + body + ' >>\nendobj\n%%EOF\n');
    const scripted = await upload(
      ana,
      'rechnung.pdf',
      'application/pdf',
      pdf('/OpenAction << /S /J#61vaScript /JS (app.alert(1)) >>'),
    );
    expect(scripted.status()).toBe(400);
    expect((await scripted.json()).message).toContain('aktive Inhalte');
    const document = await upload(ana, 'bericht.pdf', 'application/pdf', pdf('/Pages 2 0 R'));
    expect(document.status()).toBe(201);
    expect(
      (
        await ana.page.request.delete(
          origin + '/api/support/attachments/' + (await document.json()).id,
          { headers: ana.headers },
        )
      ).status(),
    ).toBe(204);
    const log = await upload(ana, '../logs/app.log', 'text/plain', Buffer.from('Fehler 42\n'));
    expect(log.status()).toBe(201);
    const logFile = await log.json();
    expect(logFile).toMatchObject({ name: 'app.log', mime: 'text/plain', size: 10 });
    const foreign = await upload(ben, 'ben.txt', 'text/plain', Buffer.from('nicht deins')).then(
      (r) => r.json(),
    );
    expect(
      (
        await ben.page.request.delete(origin + '/api/support/attachments/' + logFile.id, {
          headers: ben.headers,
        })
      ).status(),
    ).toBe(404);
    expect(
      (
        await post(ana, '/support/tickets', {
          title: 'E2E Anhang fremd',
          body: 'Dieser Anhang gehört jemand anderem.',
          attachmentIds: [foreign.id],
        })
      ).status(),
    ).toBe(400);
    const withFile = await post(ana, '/support/tickets', {
      title: 'E2E Anfrage mit Anhang',
      body: 'Das Protokoll hängt an.',
      category: 'BUG',
      attachmentIds: [logFile.id],
    }).then((r) => r.json());
    const fileUrl = origin + '/api/support/attachments/' + logFile.id;
    const own = await ana.page.request.get(fileUrl);
    expect(own.status()).toBe(200);
    expect(own.headers()['x-content-type-options']).toBe('nosniff');
    expect(own.headers()['content-disposition']).toContain('attachment');
    expect(await own.text()).toBe('Fehler 42\n');
    expect((await ben.page.request.get(fileUrl)).status()).toBe(404);
    expect((await request.get(fileUrl)).status()).toBe(404);
    expect(
      (
        await post(ana, '/support/tickets/' + withFile.id + '/messages', {
          body: 'Noch einmal derselbe Anhang.',
          attachmentIds: [logFile.id],
        })
      ).status(),
    ).toBe(400);
    const noteFile = await upload(staff, 'intern.txt', 'text/plain', Buffer.from('intern')).then(
      (r) => r.json(),
    );
    expect(
      (
        await post(staff, '/support/tickets/' + withFile.id + '/messages', {
          body: 'Interne Notiz mit Datei.',
          internal: true,
          attachmentIds: [noteFile.id],
        })
      ).ok(),
    ).toBe(true);
    const noteUrl = origin + '/api/support/attachments/' + noteFile.id;
    expect((await staff.page.request.get(noteUrl)).status()).toBe(200);
    expect((await ana.page.request.get(noteUrl)).status()).toBe(404);
    const anaView = await ana.page.request
      .get(origin + '/api/support/tickets/' + withFile.id)
      .then((r) => r.json());
    expect(anaView.attachments.map((a: { id: string }) => a.id)).toEqual([logFile.id]);
    expect(anaView.messages).toEqual([]);
    expect(
      (
        await staff.page.request.patch('/api/staff/tickets/' + ticket.id, {
          headers: staff.headers,
          data: { version: 0, assigneeId: staff.id, status: 'IN_PROGRESS' },
        })
      ).ok(),
    ).toBe(true);
    expect(
      (
        await staff.page.request.patch('/api/staff/tickets/' + ticket.id, {
          headers: staff.headers,
          data: { version: 0, priority: 'URGENT' },
        })
      ).status(),
    ).toBe(409);
    expect(
      (await put(staff, '/staff/tickets/' + ticket.id + '/watch', { watching: true })).ok(),
    ).toBe(true);
    // Presence: who has the panel open, without revealing tickets outside one's permissions.
    expect(
      (
        await put(staff, '/staff/presence', { area: 'tickets', ticketId: ticket.id, typing: true })
      ).ok(),
    ).toBe(true);
    const presenceForExpert = await expert.page.request
      .get(origin + '/api/staff/presence')
      .then((r) => r.json());
    const staffEntry = presenceForExpert.find((p: { userId: string }) => p.userId === staff.id);
    expect(staffEntry).toMatchObject({ area: 'tickets', ticketId: null, typing: false });
    const presenceForStaff = await staff.page.request
      .get('/api/staff/presence')
      .then((r) => r.json());
    expect(presenceForStaff.find((p: { userId: string }) => p.userId === staff.id)).toMatchObject({
      ticketId: ticket.id,
      typing: true,
    });
    expect((await ana.page.request.get(origin + '/api/staff/presence')).status()).toBe(403);
    expect(
      (
        await post(staff, '/support/tickets/' + ticket.id + '/messages', {
          body: 'Interne vertrauliche Notiz',
          internal: true,
        })
      ).ok(),
    ).toBe(true);
    expect(
      (
        await post(staff, '/support/tickets/' + ticket.id + '/messages', {
          body: 'Wir helfen dir weiter.',
          internal: false,
        })
      ).ok(),
    ).toBe(true);
    const visible = await ana.page.request
      .get('/api/support/tickets/' + ticket.id)
      .then((r) => r.json());
    expect(visible.messages.map((m: { body: string }) => m.body)).toEqual([
      'Wir helfen dir weiter.',
    ]);
    expect(visible.history).toEqual([]);
    expect(visible.watcherCount).toBe(0);
    expect(
      (
        await post(ana, '/support/tickets/' + ticket.id + '/messages', {
          body: 'Kann ich intern schreiben?',
          internal: true,
        })
      ).status(),
    ).toBe(403);

    const anonymous = await post(ana, '/support/ideas', {
      title: 'E2E anonymer Vorschlag',
      body: 'Eine hilfreiche Idee ohne öffentlichen Namen.',
      anonymous: true,
    }).then((r) => r.json());
    const idea = await post(ana, '/support/ideas', {
      title: 'E2E bessere Listenfilter',
      body: 'Ein neuer Filter würde viele Klicks sparen.',
      anonymous: false,
    }).then((r) => r.json());
    const anon = await request
      .get(origin + '/api/support/ideas/' + anonymous.id)
      .then((r) => r.json());
    expect(anon.author).toBeNull();
    expect(JSON.stringify(anon)).not.toContain(ana.id);
    expect(JSON.stringify(anon)).not.toContain(ana.username);
    expect((await put(ana, '/support/ideas/' + idea.id + '/vote', { value: 1 })).status()).toBe(
      400,
    );
    expect((await put(ben, '/support/ideas/' + idea.id + '/vote', { value: 1 })).ok()).toBe(true);
    await put(ben, '/support/ideas/' + idea.id + '/vote', { value: 1 });
    expect(
      (await request.get(origin + '/api/support/ideas/' + idea.id).then((r) => r.json())).score,
    ).toBe(1);
    await put(ben, '/support/ideas/' + idea.id + '/vote', { value: -1 });
    expect(
      (await request.get(origin + '/api/support/ideas/' + idea.id).then((r) => r.json())).score,
    ).toBe(-1);
    expect(
      (
        await staff.page.request.patch('/api/staff/ideas/' + idea.id, {
          headers: staff.headers,
          data: { status: 'ACCEPTED', response: 'Das übernehmen wir.', version: 0 },
        })
      ).ok(),
    ).toBe(true);
    expect(
      (
        await staff.page.request.patch('/api/staff/ideas/' + anonymous.id, {
          headers: staff.headers,
          data: { status: 'ACCEPTED', response: 'Vielen Dank.', version: 0 },
        })
      ).ok(),
    ).toBe(true);
    const recognition = await request
      .get('/api/support/recognition/' + ana.username)
      .then((r) => r.json());
    expect(recognition.count).toBe(1);
    expect(recognition.contributions.map((c: { id: string }) => c.id)).toEqual([idea.id]);
    const comment = await post(ben, '/support/ideas/' + idea.id + '/comments', {
      body: 'Ein öffentlicher Kommentar.',
    }).then((r) => r.json());
    const commentReport = await post(
      ana,
      '/support/ideas/' + idea.id + '/comments/' + comment.id + '/report',
      { reason: 'Bitte auf den Inhalt prüfen.' },
    ).then((r) => r.json());
    expect(
      (
        await post(expert, '/staff/tickets/' + commentReport.id + '/resolve', {
          action: 'remove',
          note: 'Außerhalb der Berechtigung.',
        })
      ).status(),
    ).toBe(404);
    expect(
      (
        await post(staff, '/staff/tickets/' + commentReport.id + '/resolve', {
          action: 'remove',
          note: 'E2E Moderationsentscheidung.',
        })
      ).ok(),
    ).toBe(true);
    expect(
      (
        await request
          .get(origin + '/api/support/ideas/' + idea.id + '/comments')
          .then((r) => r.json())
      ).items,
    ).toEqual([]);
    // The reporter learns the outcome; the internal reasoning stays internal.
    const reporterView = await ana.page.request
      .get('/api/support/tickets/' + commentReport.id)
      .then((r) => r.json());
    expect(reporterView.status).toBe('RESOLVED');
    expect(reporterView.messages.map((m: { body: string }) => m.body).join(' ')).toContain(
      'entfernt',
    );
    expect(JSON.stringify(reporterView)).not.toContain('E2E Moderationsentscheidung');

    const slug = 'sp_' + randomBytes(4).toString('hex');
    expect(
      (await post(ana, '/community/channels', { slug, name: 'E2E Staff Community' })).ok(),
    ).toBe(true);
    const thread = await post(ana, '/community/posts', {
      community: slug,
      title: 'E2E gemeldeter Beitrag',
      body: 'Ein zu prüfender Beitrag.',
    }).then((r) => r.json());
    expect(
      (
        await post(ben, '/community/posts/' + thread.id + '/report', {
          reason: 'Bitte moderieren.',
        })
      ).ok(),
    ).toBe(true);
    const queue = await expert.page.request
      .get('/api/staff/tickets?kind=REPORT')
      .then((r) => r.json());
    const report = queue.items.find(
      (r: { category: string; requester: { id: string } | null }) =>
        r.category === 'COMMUNITY_POST' && r.requester?.id === ben.id,
    );
    expect(report).toBeTruthy();
    expect(
      (
        await post(expert, '/staff/tickets/' + report.id + '/resolve', {
          action: 'remove',
          note: 'E2E Community Expert entfernt.',
        })
      ).ok(),
    ).toBe(true);
    expect(
      (await ana.page.request.get(appOrigin + '/api/community/reports').then((r) => r.json()))
        .items,
    ).toEqual([]);

    const category = await post(staff, '/staff/faq-categories', {
      name: 'E2E ' + ana.username,
      translations: { en: 'E2E EN ' + ana.username },
    }).then((r) => r.json());
    editorial.push({ path: '/staff/faq-categories', id: category.id });
    const faqQuestion = 'E2E Wie helfen wir? ' + ana.username;
    const faq = await post(staff, '/staff/faqs', {
      question: faqQuestion,
      answer: 'Mit einer **Supportanfrage**.',
      categoryId: category.id,
      published: false,
      translations: [
        {
          locale: 'en',
          question: 'E2E How do we help? ' + ana.username,
          answer: 'With a **support request**.',
        },
      ],
    }).then((r) => r.json());
    editorial.push({ path: '/staff/faqs', id: faq.id });
    const publicFaqs = (locale = 'de') =>
      request.get(origin + '/api/support/faqs?locale=' + locale).then(
        (r) =>
          r.json() as Promise<{
            items: { id: string; question: string; locale: string; category: string }[];
          }>,
      );
    expect((await publicFaqs()).items.some((f) => f.id === faq.id)).toBe(false);
    await put(staff, '/staff/faqs/' + faq.id, {
      question: faqQuestion,
      answer: 'Mit einer **Supportanfrage**.',
      categoryId: category.id,
      published: true,
    });
    expect((await publicFaqs()).items.some((f) => f.id === faq.id)).toBe(true);
    // Translations: English text and category, French falls back to German.
    expect((await publicFaqs('en')).items.find((f) => f.id === faq.id)).toMatchObject({
      question: 'E2E How do we help? ' + ana.username,
      category: 'E2E EN ' + ana.username,
      locale: 'en',
    });
    expect((await publicFaqs('fr')).items.find((f) => f.id === faq.id)).toMatchObject({
      question: faqQuestion,
      locale: 'de',
    });
    // Changing the German text marks the translation as outdated.
    await put(staff, '/staff/faqs/' + faq.id, {
      question: faqQuestion,
      answer: 'Mit einer **Supportanfrage** im Hilfeportal.',
      categoryId: category.id,
      published: true,
    });
    const staffFaqs = await staff.page.request.get('/api/staff/faqs').then((r) => r.json());
    expect(
      staffFaqs.items.find((f: { id: string }) => f.id === faq.id).translations[0].outdated,
    ).toBe(true);
    // Deleting someone else's entry needs approval; the requester cannot approve it.
    const doomed = await post(staff, '/staff/faqs', {
      question: 'E2E Löschtest ' + ana.username,
      answer: 'Wird gleich gelöscht.',
      categoryId: category.id,
      published: false,
    }).then((r) => r.json());
    editorial.push({ path: '/staff/faqs', id: doomed.id });
    expect(
      (await setRoles(staff, expert, ['COMMUNITY_EXPERT', 'EDITOR'], ['COMMUNITY_EXPERT'])).ok(),
    ).toBe(true);
    expect(
      (await post(expert, '/staff/deletions', { kind: 'FAQ', targetId: doomed.id })).status(),
    ).toBe(400);
    const requested = await post(expert, '/staff/deletions', {
      kind: 'FAQ',
      targetId: doomed.id,
      reason: 'Doppelt vorhanden.',
    }).then((r) => r.json());
    expect(requested.deleted).toBe(false);
    // The request shows above the list and on the entry; the editor offers translations.
    await staff.page.goto('/staff/faq');
    await expect(staff.page.getByRole('heading', { name: /Offene Löschanträge/ })).toBeVisible();
    await expect(staff.page.getByRole('button', { name: /Löschantrag für/ }).first()).toBeVisible();
    await staff.page.screenshot({ path: 'test-results/staff-faq.png', fullPage: true });
    await staff.page
      .locator('.sp-content-row', { hasText: faqQuestion })
      .getByRole('button', { name: 'Bearbeiten' })
      .click();
    await staff.page
      .getByRole('group', { name: 'Sprache' })
      .getByRole('button', { name: /English/ })
      .click();
    await expect(
      staff.page.getByText('Der deutsche Text wurde nach dieser Übersetzung geändert', {
        exact: false,
      }),
    ).toBeVisible();
    await staff.page.screenshot({ path: 'test-results/staff-faq-editor.png' });
    await staff.page.keyboard.press('Escape');
    await staff.page.getByRole('button', { name: 'Kategorien' }).click();
    await expect(staff.page.getByText('E2E ' + ana.username, { exact: true })).toBeVisible();
    await expect(staff.page.getByRole('dialog')).toHaveCSS('opacity', '1');
    await staff.page.screenshot({ path: 'test-results/staff-faq-categories.png' });
    await staff.page.keyboard.press('Escape');
    // Sorting needs at least two questions; the doomed one still exists here.
    await staff.page.getByRole('button', { name: 'Reihenfolge ändern' }).click();
    await expect(staff.page.getByRole('button', { name: 'Reihenfolge speichern' })).toBeVisible();
    await staff.page.screenshot({ path: 'test-results/staff-faq-order.png' });
    await staff.page.getByRole('button', { name: 'Abbrechen' }).click();
    expect(
      (
        await post(expert, '/staff/deletions/' + requested.request.id + '/vote', {
          approve: true,
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await post(staff, '/staff/deletions/' + requested.request.id + '/vote', {
          approve: true,
        }).then((r) => r.json())
      ).deleted,
    ).toBe(true);
    expect(
      (await setRoles(staff, expert, ['COMMUNITY_EXPERT'], ['COMMUNITY_EXPERT', 'EDITOR'])).ok(),
    ).toBe(true);
    const roadmap = await post(staff, '/staff/roadmap', {
      title: 'E2E neue Filter',
      body: 'Mehr Möglichkeiten für deine Bibliothek.',
      status: 'DEVELOPING',
      position: 9999,
      published: true,
      ideaId: idea.id,
    }).then((r) => r.json());
    editorial.push({ path: '/staff/roadmap', id: roadmap.id });
    expect(
      (await request.get(origin + '/api/support/roadmap').then((r) => r.json())).some(
        (r: { id: string }) => r.id === roadmap.id,
      ),
    ).toBe(true);

    await staff.page.goto('/staff');
    const staffNav = staff.page.getByRole('navigation', { name: 'Staff-Navigation' });
    await expect(staffNav).toBeVisible();
    await expect(staff.page.getByText('Offene Tickets', { exact: true })).toBeVisible();
    await staff.page.screenshot({ path: 'test-results/staff-overview.png', fullPage: true });
    // Old query links land on the new routes.
    await staff.page.goto('/staff?ticket=' + ticket.id);
    await expect(staff.page).toHaveURL(new RegExp('/staff/tickets/' + ticket.id));
    await expect(staff.page.getByRole('heading', { name: 'E2E Supportanfrage' })).toBeVisible();
    // The assignee picker is searchable and marks the current assignee.
    await staff.page.getByRole('button', { name: 'Bearbeiter', exact: true }).click();
    await staff.page.getByRole('combobox', { name: 'Teammitglied suchen' }).fill(staff.username);
    await expect(
      staff.page.getByRole('option', { name: new RegExp('@' + staff.username) }),
    ).toHaveAttribute('aria-selected', 'true');
    await staff.page.keyboard.press('Escape');
    // Custom dropdown: options open as a menu and are chosen from it.
    await staff.page.getByRole('button', { name: 'Priorität', exact: true }).click();
    await staff.page.getByRole('menuitemradio', { name: 'Hoch' }).click();
    await expect(staff.page.getByRole('button', { name: 'Priorität', exact: true })).toContainText(
      'Hoch',
    );
    await expect(staff.page.getByText('Interne vertrauliche Notiz')).toBeVisible();
    // Board view: every status is a column; the choice is remembered per list.
    await staff.page.goto('/staff/tickets');
    const view = staff.page.getByRole('group', { name: 'Ansicht' });
    await view.getByRole('button', { name: /Board/ }).click();
    const allBoard = staff.page.waitForResponse(
      (r) => r.url().includes('/api/staff/board') && r.url().includes('scope=all') && r.ok(),
    );
    await staff.page.getByRole('button', { name: 'Alle Vorgänge' }).click();
    await allBoard;
    await expect(staff.page.locator('.sp-kanban[aria-busy]')).toHaveCount(0);
    await expect(staff.page.getByRole('region', { name: 'In Bearbeitung' })).toBeVisible();
    await expect(staff.page.getByRole('region', { name: 'Offen' })).toBeVisible();
    await staff.page.screenshot({ path: 'test-results/staff-board.png', fullPage: true });
    await view.getByRole('button', { name: /Liste/ }).click();
    // Audit log: readable sentences with a link to the subject, raw JSON in the dev view.
    await staff.page.goto('/staff/audit');
    await expect(staff.page.getByText('hat die Frage', { exact: false }).first()).toBeVisible();
    await staff.page.getByRole('button', { name: 'Dev-Ansicht' }).click();
    await expect(staff.page.locator('pre.sp-audit-json').first()).toContainText('"action"');
    await staff.page.getByRole('button', { name: 'Klartext' }).click();
    await staff.page.screenshot({ path: 'test-results/staff-audit.png' });
    // Details fold out; the actor card shows roles and offers the profile link.
    await staff.page
      .getByRole('button', { name: /Details/ })
      .first()
      .click();
    await staff.page.locator('.sp-audit-actor').first().hover();
    await expect(staff.page.getByRole('link', { name: 'Profil in Taleshelf' })).toBeVisible();
    await staff.page.screenshot({ path: 'test-results/staff-audit-actor.png' });
    await staff.page.mouse.move(0, 0);
    // Interface language: shared cookie, switches without reload.
    await staff.page.getByRole('button', { name: 'Sprache: Deutsch' }).click();
    await staff.page.getByRole('menuitemradio', { name: 'English' }).click();
    await expect(staff.page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(staff.page.getByRole('heading', { name: 'Audit log' })).toBeVisible();
    await staff.page.screenshot({ path: 'test-results/staff-audit-en.png' });
    await staff.page.getByRole('button', { name: 'Language: English' }).click();
    await staff.page.getByRole('menuitemradio', { name: 'Deutsch' }).click();
    await expect(staff.page.locator('html')).toHaveAttribute('lang', 'de');
    await staffNav.getByRole('link', { name: /Ideen/ }).click();
    await expect(staff.page).toHaveURL(/\/staff\/ideas$/);
    // The first visit follows the system preference; the toggle switches and is remembered.
    const html = staff.page.locator('html');
    const system = await html.getAttribute('data-theme');
    const chosen = system === 'dark' ? 'light' : 'dark';
    await staff.page
      .getByRole('button', { name: chosen === 'light' ? 'Helles Design' : 'Dunkles Design' })
      .click();
    await expect(html).toHaveAttribute('data-theme', chosen);
    await staff.page.screenshot({
      path: 'test-results/staff-desktop-' + chosen + '.png',
      fullPage: true,
    });
    await staff.page.reload();
    await expect(html).toHaveAttribute('data-theme', chosen);
    await staff.page.setViewportSize({ width: 390, height: 844 });
    await staff.page.getByRole('button', { name: 'Navigation öffnen' }).click();
    await expect(staffNav.getByRole('link', { name: /Übersicht/ })).toBeInViewport();
    expect(
      await staff.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await staff.page.screenshot({ path: 'test-results/staff-mobile.png', fullPage: true });
    await staff.page.keyboard.press('Escape');
    await ana.page.goto('/ideas/' + idea.id);
    await expect(ana.page.getByText('Das übernehmen wir.')).toBeVisible();
    await ana.page.goto(appOrigin + '/u/' + ana.username);
    await expect(ana.page.getByText('Mitgestalter', { exact: false })).toBeVisible();
    await ana.page.goto('/');
    await expect(ana.page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible();
    await expect(ana.page.getByText(faqQuestion)).toBeVisible();
    await ana.page.getByRole('button', { name: 'Konto' }).click();
    await expect(ana.page.getByRole('menuitem', { name: /Meine Anfragen/ })).toBeVisible();
    await expect(
      ana.page.getByRole('menuitem').filter({ hasText: 'v' + APP_VERSION }),
    ).toBeVisible();
    await ana.page.keyboard.press('Escape');
    await ana.page.setViewportSize({ width: 390, height: 844 });
    await ana.page.screenshot({ path: 'test-results/support-mobile-dark.png', fullPage: true });
    await ana.page.goto('/changelog');
    await expect(ana.page.getByRole('heading', { name: 'Standalone support' })).toBeVisible();
    await expect(ana.page.getByRole('heading', { name: 'New support portal' })).toBeVisible();
    await ana.page.goto('/tickets');
    await ana.page.getByRole('link', { name: 'Neue Anfrage', exact: true }).click();
    await ana.page.getByText('Fehler melden', { exact: true }).click();
    await ana.page.getByLabel('Betreff', { exact: true }).fill('E2E Anfrage aus dem Formular');
    await ana.page
      .getByLabel('Was ist passiert?', { exact: true })
      .fill('Diese Anfrage wurde im Browser erstellt.');
    await ana.page.locator('input[type="file"]').setInputFiles({
      name: 'Bildschirmfoto.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
        'base64',
      ),
    });
    await expect(
      ana.page.getByRole('button', { name: 'Bildschirmfoto.png entfernen' }),
    ).toBeEnabled();
    await ana.page.getByRole('button', { name: 'Anfrage absenden', exact: true }).click();
    await expect(
      ana.page.getByRole('heading', { name: 'E2E Anfrage aus dem Formular' }),
    ).toBeVisible();
    await expect(ana.page.getByRole('img', { name: 'Bildschirmfoto.png' })).toBeVisible();
    await ana.page.goto('/tickets');
    await expect(
      ana.page.getByRole('link', { name: /E2E Anfrage aus dem Formular/ }),
    ).toBeVisible();
    await ana.page.goto('/ideas');
    await ana.page.getByLabel('Ideen durchsuchen').fill('E2E bessere Listenfilter');
    // The linked roadmap entry carried the idea along to "In Entwicklung".
    const developing = ana.page.getByRole('button', { name: /^In Entwicklung/ });
    await developing.click();
    await expect(developing).toHaveAttribute('aria-pressed', 'true');
    await expect(
      ana.page.getByRole('link', { name: 'E2E bessere Listenfilter' }).first(),
    ).toBeVisible();
    expect((await setRoles(staff, ana, ['SUPPORT'])).ok()).toBe(true);
    await ana.page.setViewportSize({ width: 1440, height: 1000 });
    await ana.page.goto(appOrigin + '/u/' + ana.username);
    const meta = ana.page.locator('.profile-identity-meta');
    await expect(meta.getByText('Support', { exact: true })).toBeVisible();
    const visibility = await meta
      .getByText('Öffentlich', { exact: true })
      .boundingBox({ timeout: 5000 });
    const badge = await meta.getByText('Support', { exact: true }).boundingBox({ timeout: 5000 });
    expect(badge!.x).toBeGreaterThanOrEqual(visibility!.x + visibility!.width);
    await ana.page.screenshot({ path: 'test-results/profile-admin-placement.png', fullPage: true });
    // Profiles are reported from the profile menu inside the app, with a reason to choose.
    await ben.page.goto(appOrigin + '/u/' + ana.username);
    await ben.page.getByRole('button', { name: 'Weitere Aktionen' }).click();
    await ben.page.getByRole('menuitem', { name: 'Profil melden' }).click();
    const reportDialog = ben.page.getByRole('dialog', { name: 'Profil melden' });
    await expect(reportDialog.getByRole('button', { name: 'Meldung senden' })).toBeDisabled();
    await reportDialog.getByLabel('Fake-Profil oder Identitätsmissbrauch').check();
    await reportDialog.getByLabel('Details (optional)').fill('E2E nutzt fremde Bilder.');
    await ben.page.screenshot({ path: 'test-results/report-profile-dialog.png' });
    await reportDialog.getByRole('button', { name: 'Meldung senden' }).click();
    await expect(ben.page.getByText('Danke! Die Moderation prüft deine Meldung.')).toBeVisible();
    const profileReport = (
      await ben.page.request.get(origin + '/api/support/tickets').then((r) => r.json())
    ).items.find((t: { title: string }) => t.title === 'Profil @' + ana.username);
    expect(profileReport).toBeTruthy();
    const staffView = await staff.page.request
      .get('/api/support/tickets/' + profileReport.id)
      .then((r) => r.json());
    expect(staffView.body).toBe('Fake-Profil oder Identitätsmissbrauch: E2E nutzt fremde Bilder.');
    expect(staffView.target.href).toBe('/u/' + ana.username);
    await staff.page.goto('/staff/reports/' + profileReport.id);
    await expect(staff.page.getByText('Fake-Profil oder Identitätsmissbrauch')).toBeVisible();
    await staff.page.screenshot({ path: 'test-results/report-staff-view.png', fullPage: true });
    expect(
      (
        await post(staff, '/staff/tickets/' + profileReport.id + '/resolve', {
          action: 'dismiss',
          note: 'E2E kein Verstoß erkennbar.',
        })
      ).ok(),
    ).toBe(true);
    await ben.page.goto(origin + '/tickets/' + profileReport.id);
    await expect(
      ben.page.getByText(/keinen Verstoß gegen die Community-Richtlinien/),
    ).toBeVisible();

    // Account measures: a timeout blocks publishing, a suspension ends every session.
    const mute = await post(staff, '/staff/sanctions', {
      username: ben.username,
      kind: 'MUTE',
      hours: 1,
      reason: 'E2E Timeout wegen Spam.',
    }).then((r) => r.json());
    const muted = await post(ben, '/support/ideas/' + idea.id + '/comments', {
      body: 'Kommentar im Timeout',
    });
    expect(muted.status()).toBe(403);
    expect((await muted.json()).message).toContain('E2E Timeout wegen Spam.');
    expect(
      (await ben.page.request.get(origin + '/api/auth/session').then((r) => r.json())).restriction,
    ).toMatchObject({ kind: 'MUTE', reason: 'E2E Timeout wegen Spam.' });
    await ben.page.goto(origin + '/ideas');
    await expect(ben.page.getByText(/Dein Konto ist bis .* eingeschränkt/)).toBeVisible();
    expect(
      (
        await post(expert, '/staff/sanctions', {
          username: ben.username,
          kind: 'SUSPEND',
          hours: 1,
          reason: 'Nicht erlaubt für Community Experts.',
        })
      ).status(),
    ).toBe(403);
    expect((await post(staff, '/staff/sanctions/' + mute.id + '/lift', {})).ok()).toBe(true);
    expect(
      (
        await post(ben, '/support/ideas/' + idea.id + '/comments', { body: 'Wieder erlaubt.' })
      ).ok(),
    ).toBe(true);
    await staff.page.goto('/staff/sanctions');
    await expect(staff.page.getByRole('heading', { name: 'Sperren & Timeouts' })).toBeVisible();
    const suspension = await post(staff, '/staff/sanctions', {
      username: ben.username,
      kind: 'SUSPEND',
      hours: 1,
      reason: 'E2E Kontosperre.',
    }).then((r) => r.json());
    expect(
      (await ben.page.request.get(origin + '/api/auth/session').then((r) => r.json())).user,
    ).toBeNull();
    expect(
      (await ben.page.request.get(appOrigin + '/api/auth/session').then((r) => r.json())).user,
    ).toBeNull();
    await ben.page.goto(origin + '/api/auth/login?returnTo=/');
    await expect(ben.page).toHaveURL(origin + '/account-suspended');
    await expect(ben.page.getByText('E2E Kontosperre.')).toBeVisible();
    expect((await post(staff, '/staff/sanctions/' + suspension.id + '/lift', {})).ok()).toBe(true);
    const legacy = await ana.page.request.get(appOrigin + '/support/ideas/' + idea.id, {
      maxRedirects: 0,
    });
    expect(legacy.headers().location).toBe(origin + '/ideas/' + idea.id);
    expect((await setRoles(staff, ana, [], ['SUPPORT'])).ok()).toBe(true);
    expect((await setRoles(staff, expert, [], ['COMMUNITY_EXPERT'])).ok()).toBe(true);
    expect((await expert.page.request.get(origin + '/api/staff/me')).status()).toBe(403);
  } finally {
    // Newest first: questions go before their category.
    for (const e of [...editorial].reverse())
      await staff.page.request.delete('/api' + e.path + '/' + e.id, { headers: staff.headers });
    for (const m of [staff, ana, ben, expert]) await m.context.close();
  }
});
