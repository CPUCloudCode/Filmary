import { test, expect } from './fixtures';
import { createHmac, randomBytes } from 'node:crypto';
import {
  admin,
  identity,
  localOnly,
  member,
  origin,
  removeSubjects,
  subjects,
} from './book-accounts';

test.use({ actionTimeout: 15000 });
test.beforeAll(localOnly);
test.afterAll(async ({ request }) => removeSubjects(request));

const flow = 'Taleshelf broker sign-in';
const DAY = 86_400;

/** RFC 6238 code (SHA-1, 6 digits, 30 s) for a raw secret. */
function totp(secret: string) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac('sha1', secret).update(counter).digest();
  const offset = hash[hash.length - 1]! & 0xf;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

test('external sign-ins stay signed in and still ask for the second factor', async ({
  browser,
  request,
}) => {
  test.setTimeout(120_000);
  let headers = await admin(request);
  const realms = identity + '/admin/realms';
  const flows = (await (
    await request.get(realms + '/taleshelf/authentication/flows', { headers })
  ).json()) as { alias: string }[];
  test.skip(
    !flows.some((item) => item.alias === flow),
    'External sign-in is optional in local development.',
  );
  // A second realm stands in for Google & Co.; no external account is used.
  const provider = 'e2e-idp-' + randomBytes(5).toString('hex');
  const secret = randomBytes(24).toString('hex');
  const password = randomBytes(24).toString('hex');
  const me = await member(browser, request);
  const context = await browser.newContext({ baseURL: origin, locale: 'de-DE' });
  try {
    const created = await request.post(realms, {
      headers,
      data: {
        realm: provider,
        enabled: true,
        sslRequired: 'none',
        clients: [
          {
            clientId: 'taleshelf',
            secret,
            redirectUris: [identity + '/realms/taleshelf/broker/' + provider + '/endpoint*'],
          },
        ],
        users: [
          {
            username: 'external',
            email: 'external@example.test',
            emailVerified: true,
            firstName: 'Ex',
            lastName: 'Ternal',
            enabled: true,
            credentials: [{ type: 'password', value: password, temporary: false }],
          },
        ],
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    // Tokens carry the realms of their time: the new realm needs a fresh one.
    headers = await admin(request);
    const [external] = (await (
      await request.get(realms + '/' + provider + '/users?username=external', { headers })
    ).json()) as { id: string }[];
    const inside = 'http://localhost:8080/realms/' + provider + '/protocol/openid-connect';
    const added = await request.post(realms + '/taleshelf/identity-provider/instances', {
      headers,
      data: {
        alias: provider,
        providerId: 'oidc',
        enabled: true,
        postBrokerLoginFlowAlias: flow,
        config: {
          clientId: 'taleshelf',
          clientSecret: secret,
          clientAuthMethod: 'client_secret_post',
          authorizationUrl: identity + '/realms/' + provider + '/protocol/openid-connect/auth',
          tokenUrl: inside + '/token',
          jwksUrl: inside + '/certs',
          useJwksUrl: 'true',
          validateSignature: 'true',
          defaultScope: 'openid profile email',
          syncMode: 'IMPORT',
        },
      },
    });
    expect(added.status(), await added.text()).toBe(201);
    const [own] = (await (
      await request.get(realms + '/taleshelf/users?exact=true&username=' + me.username, { headers })
    ).json()) as { id: string }[];
    const account = realms + '/taleshelf/users/' + own!.id;
    const linked = await request.post(account + '/federated-identity/' + provider, {
      headers,
      data: { identityProvider: provider, userId: external!.id, userName: 'external' },
    });
    expect(linked.ok(), await linked.text()).toBeTruthy();

    const page = await context.newPage();
    // Nothing outlives the browser without the person's own choice.
    const signIn = async () => {
      await page.goto('/api/auth/login?returnTo=/settings');
      await page.locator('#social-' + provider).click();
      await page.locator('#username').fill('external');
      await page.locator('#password').fill(password);
      await page.locator('#kc-login').click();
    };
    const session = async () =>
      (await context.cookies(origin)).find((cookie) => /taleshelf_session$/.test(cookie.name));
    const remaining = (expires: number) => expires - Date.now() / 1000;

    // The form's own sign-in without the tick still ends with the browser …
    const plain = (await me.page.context().cookies(origin)).find((cookie) =>
      /taleshelf_session$/.test(cookie.name),
    );
    expect(plain?.expires).toBe(-1);
    const device = async () =>
      (await context.cookies(origin)).find((cookie) => /taleshelf_device$/.test(cookie.name));
    // … the external one asks, and lasts like one with the tick after a "Yes".
    await signIn();
    await expect(page.getByRole('heading', { name: 'Angemeldet bleiben?' })).toBeVisible();
    expect(await session()).toBeUndefined();
    await page.screenshot({ path: 'test-results/external-remember.png' });
    await page.getByRole('button', { name: 'Ja, angemeldet bleiben' }).click();
    await expect(page).toHaveURL(origin + '/settings');
    const cookie = await session();
    expect(remaining(cookie!.expires)).toBeGreaterThan(25 * DAY);
    expect(remaining(cookie!.expires)).toBeLessThan(91 * DAY);
    expect(remaining((await device())!.expires)).toBeLessThan(91 * DAY);

    // "No": over with the browser, and the device forgets who signed in before.
    await context.clearCookies({ name: /^(?!taleshelf_device$)/ });
    await signIn();
    await page.getByRole('button', { name: 'Nein, nur für jetzt' }).click();
    await expect(page).toHaveURL(origin + '/settings');
    expect((await session())!.expires).toBe(-1);
    expect(await device()).toBeUndefined();

    // With an authenticator app, the code is still required before anything is remembered.
    await context.clearCookies();
    const otp = randomBytes(10).toString('hex');
    const factor = await request.put(account, {
      headers: await admin(request),
      data: {
        credentials: [
          {
            type: 'otp',
            userLabel: 'E2E',
            secretData: JSON.stringify({ value: otp }),
            credentialData: JSON.stringify({
              subType: 'totp',
              digits: 6,
              counter: 0,
              period: 30,
              algorithm: 'HmacSHA1',
            }),
          },
        ],
      },
    });
    expect(factor.ok(), await factor.text()).toBeTruthy();
    await signIn();
    await expect(page.locator('#otp')).toBeVisible();
    expect(await session()).toBeUndefined();
    await page.locator('#otp').fill(totp(otp));
    await page.locator('[type="submit"]').first().click();
    await page.locator('#rl-remember-yes').click();
    await expect(page).toHaveURL(origin + '/settings');
    expect(remaining((await session())!.expires)).toBeGreaterThan(25 * DAY);
  } finally {
    headers = await admin(request);
    await request.delete(realms + '/taleshelf/identity-provider/instances/' + provider, {
      headers,
    });
    await request.delete(realms + '/' + provider, { headers });
    await context.close();
    await me.page.request.post('/api/me/account/delete', {
      headers: me.headers,
      data: { confirm: me.username },
    });
    await me.page.context().close();
  }
});

test('a trusted provider spares new accounts the second e-mail, but nothing else', async ({
  browser,
  request,
}) => {
  test.setTimeout(120_000);
  const realms = identity + '/admin/realms';
  let headers = await admin(request);
  const provider = 'e2e-idp-' + randomBytes(5).toString('hex');
  const secret = randomBytes(24).toString('hex');
  const password = randomBytes(24).toString('hex');
  const id = randomBytes(4).toString('hex');
  const owner = await member(browser, request);
  const find = async (query: string) =>
    (await (
      await request.get(realms + '/taleshelf/users?exact=true&' + query, {
        headers: await admin(request),
      })
    ).json()) as { id: string; username: string; emailVerified: boolean }[];
  try {
    const user = (name: string, email?: string, emailVerified = true) => ({
      username: name + '_' + id,
      ...(email ? { email, emailVerified } : {}),
      firstName: 'Ex',
      lastName: 'Ternal',
      enabled: true,
      credentials: [{ type: 'password', value: password, temporary: false }],
    });
    const created = await request.post(realms, {
      headers,
      data: {
        realm: provider,
        enabled: true,
        sslRequired: 'none',
        clients: [
          {
            clientId: 'taleshelf',
            secret,
            redirectUris: [identity + '/realms/taleshelf/broker/' + provider + '/endpoint*'],
          },
        ],
        users: [
          user('plain', `plain-${id}@example.test`),
          user('typed'),
          user('open', `open-${id}@example.test`, false),
          user('taken', owner.username + '@example.test'),
        ],
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    headers = await admin(request);
    const inside = 'http://localhost:8080/realms/' + provider + '/protocol/openid-connect';
    const added = await request.post(realms + '/taleshelf/identity-provider/instances', {
      headers,
      data: {
        alias: provider,
        providerId: 'oidc',
        enabled: true,
        trustEmail: true,
        firstBrokerLoginFlowAlias: 'first broker login',
        config: {
          clientId: 'taleshelf',
          clientSecret: secret,
          clientAuthMethod: 'client_secret_post',
          authorizationUrl: identity + '/realms/' + provider + '/protocol/openid-connect/auth',
          tokenUrl: inside + '/token',
          jwksUrl: inside + '/certs',
          useJwksUrl: 'true',
          validateSignature: 'true',
          defaultScope: 'openid profile email',
          syncMode: 'IMPORT',
        },
      },
    });
    expect(added.status(), await added.text()).toBe(201);

    const register = async (name: string) => {
      const context = await browser.newContext({ baseURL: origin, locale: 'de-DE' });
      const page = await context.newPage();
      await page.goto('/api/auth/login?returnTo=/settings');
      await page.locator('#social-' + provider).click();
      await expect(page).toHaveURL(new RegExp('/realms/' + provider + '/'));
      await page.locator('#username').fill(name + '_' + id);
      await page.locator('#password').fill(password);
      await page.locator('#kc-login').click();
      return { page, context };
    };
    const verified = async (email: string) => (await find('email=' + email))[0]?.emailVerified;
    const notice = 'Bitte bestätige deine E-Mail-Adresse, um dein Konto zu aktivieren.';

    // The confirmed address of the provider: straight into Taleshelf.
    const plain = await register('plain');
    await expect(plain.page).toHaveURL((url) => url.origin === origin);
    expect(await verified(`plain-${id}@example.test`)).toBe(true);
    await plain.context.close();

    // An address typed in here is nobody's word but the person's own.
    const typed = await register('typed');
    await typed.page.locator('#email').fill(`typed-${id}@example.test`);
    await typed.page.locator('[type="submit"]').first().click();
    await expect(typed.page.getByText(notice)).toBeVisible();
    expect(await verified(`typed-${id}@example.test`)).toBe(false);
    await typed.context.close();

    // An address the provider itself has not confirmed.
    const open = await register('open');
    await expect(open.page.getByText(notice)).toBeVisible();
    expect(await verified(`open-${id}@example.test`)).toBe(false);
    await open.context.close();

    // The address of an existing account never opens that account.
    const taken = await register('taken');
    await expect(taken.page.locator('#linkAccount')).toBeVisible();
    const [existing] = await find('username=' + owner.username);
    const links = await request.get(
      realms + '/taleshelf/users/' + existing!.id + '/federated-identity',
      { headers: await admin(request) },
    );
    expect(await links.json()).toEqual([]);
    await taken.page.screenshot({ path: 'test-results/external-existing-account.png' });
    // Its owner is asked by e-mail, in the Taleshelf frame and with one button.
    await taken.page.locator('#linkAccount').click();
    const mailbox = 'http://localhost:' + (process.env.MAIL_PORT ?? '4182');
    let mail = '';
    await expect
      .poll(async () => {
        const query = encodeURIComponent('to:' + owner.username + '@example.test');
        const found = await (await request.get(mailbox + '/api/v1/search?query=' + query)).json();
        mail = found.messages?.[0]?.ID ?? '';
        return mail;
      })
      .not.toBe('');
    const message = (await (await request.get(mailbox + '/api/v1/message/' + mail)).json()) as {
      HTML: string;
      Text: string;
    };
    expect(message.HTML).toContain('/icons/mail-banner.png');
    expect(message.HTML).toContain('Konten verknüpfen</a>');
    // The account at the provider, so the owner can tell whose it is.
    expect(message.Text).toContain('„taken_' + id + '“');
    expect(message.Text).toContain('/login-actions/action-token');
    await taken.context.close();
  } finally {
    headers = await admin(request);
    await request.delete(realms + '/taleshelf/identity-provider/instances/' + provider, {
      headers,
    });
    await request.delete(realms + '/' + provider, { headers });
    for (const name of ['plain', 'typed', 'open'])
      for (const account of await find(`email=${name}-${id}@example.test`))
        subjects.push(account.id);
    await owner.page.context().close();
  }
});
