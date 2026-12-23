import { test, expect, publishFixtureProfile } from './fixtures';
import { localOnly, member, origin, removeSubjects } from './book-accounts';

test.beforeAll(localOnly);
test.afterAll(async ({ request }) => removeSubjects(request));

test('a creator asks for verification, two moderators approve and the profile shows the badge', async ({
  browser,
  request,
}) => {
  test.setTimeout(180000);
  const creator = await member(browser, request);
  const first = await member(browser, request, true);
  const second = await member(browser, request, true);
  try {
    // Private profiles cannot ask.
    await creator.page.goto('/verification');
    await expect(creator.page.locator('.verify-blocked')).toContainText('Nur öffentliche Profile');
    await publishFixtureProfile(creator);

    // The way in: Settings → Dein Profil shows the state and links to the request page.
    await creator.page.goto('/settings');
    const entry = creator.page.locator('section[aria-labelledby="verification-settings-profile"]');
    await expect(entry).toContainText('Dein Profil ist nicht verifiziert.');
    await entry.getByRole('link', { name: 'Verifizierung beantragen' }).click();
    await expect(creator.page).toHaveURL(/\/verification$/);

    const form = creator.page.locator('.verify-form');
    await expect(form).toBeVisible();
    const code = (await form.locator('.verify-code code').textContent())!.trim();
    expect(code).toMatch(/^taleshelf-[0-9a-z]{8}$/);
    await form.getByText('Kritik & Journalismus', { exact: true }).click();
    await form.getByLabel('Öffentlicher Name').fill('E2E Filmkritik');
    await form.getByLabel('Link 1').fill('https://www.youtube.com/@e2e-filmkritik');
    await form.getByRole('button', { name: 'Weiteren Link hinzufügen' }).click();
    await form.getByLabel('Link 2').fill('https://e2e-filmkritik.example');
    await form
      .getByLabel('Begründung')
      .fill(
        'Ich schreibe seit Jahren Filmkritiken und werde auf anderen Plattformen oft nachgeahmt.',
      );
    const submit = form.getByRole('button', { name: 'Antrag senden' });
    await expect(submit).toBeDisabled();
    const missing = form.locator('.verify-missing');
    await expect(missing).toHaveText('Noch offen: Bestätigung, dass der Code im Kanal steht');
    await form.getByText('Der Code steht im markierten Kanal').click();
    await expect(missing).toBeEmpty();
    await submit.click();
    await expect(creator.page.locator('.verify-status')).toContainText('Dein Antrag wird geprüft');
    await expect(creator.page.locator('.verify-status .verify-code code')).toHaveText(code);

    // A second request while one is open is refused.
    const again = await creator.page.request.post('/api/me/verification', {
      headers: creator.headers,
      data: {
        category: 'CREATOR',
        publicName: 'E2E',
        reason: 'x'.repeat(50),
        links: [{ url: 'https://example.com' }],
        proofIndex: 0,
        showLinks: true,
      },
    });
    expect(again.status()).toBe(409);

    // Members cannot see the queue; nobody decides on their own request.
    expect((await creator.page.request.get('/api/moderation/verification')).status()).toBe(403);

    // First moderator: an approval needs the proof code confirmation.
    await first.page.goto('/moderation/verification');
    const card = first.page.locator('.verify-card').filter({ hasText: '@' + creator.username });
    await expect(card).toContainText('E2E Filmkritik');
    await expect(card.locator('.verify-code code')).toHaveText(code);
    const approve = card.getByRole('button', { name: 'Zustimmen' });
    await expect(approve).toBeDisabled();
    await card.getByText('Ich habe den Code im markierten Kanal gefunden').click();
    await approve.click();
    await expect(card).toContainText('Zustimmungen: 1');

    // Still pending after one moderator.
    const pending = await creator.page.request
      .get('/api/me/verification')
      .then((response) => response.json());
    expect(pending.current.status).toBe('PENDING');

    // Second moderator decides.
    await second.page.goto('/moderation/verification');
    const secondCard = second.page
      .locator('.verify-card')
      .filter({ hasText: '@' + creator.username });
    await secondCard.getByText('Ich habe den Code im markierten Kanal gefunden').click();
    await secondCard.getByRole('button', { name: 'Zustimmen' }).click();
    await expect(secondCard).toBeHidden();

    // The profile shows the badge with its explanation.
    await creator.page.goto('/u/' + creator.username);
    const badge = creator.page.locator('.verified-badge');
    await expect(badge).toHaveText('Verifiziert');
    await badge.click();
    const pop = creator.page.locator('.verified-pop');
    await expect(pop).toContainText('E2E Filmkritik');
    await expect(pop).toContainText('Kritik & Journalismus');
    await expect(pop.getByRole('link', { name: /YouTube/ })).toHaveAttribute(
      'href',
      'https://www.youtube.com/@e2e-filmkritik',
    );
    await creator.page.screenshot({
      path: 'test-results/verified-profile.png',
      animations: 'disabled',
    });

    // The requester is notified without naming the moderators.
    const notices = await creator.page.request
      .get('/api/me/notifications')
      .then((response) => response.json());
    expect(
      notices.items.find((item: { type: string }) => item.type === 'VERIFICATION'),
    ).toMatchObject({ actor: null, verification: { event: 'APPROVED' } });

    // Both settings entries show the confirmed name.
    await creator.page.goto('/settings?section=account');
    await expect(
      creator.page.locator('section[aria-labelledby="verification-settings-account"]'),
    ).toContainText('Verifiziert als E2E Filmkritik');

    // Giving the badge back removes it.
    await creator.page.goto('/verification');
    await creator.page.getByRole('button', { name: 'Verifizierung zurückgeben' }).click();
    await creator.page
      .getByRole('dialog')
      .getByRole('button', { name: 'Verifizierung zurückgeben' })
      .click();
    await expect(creator.page.locator('.verify-form')).toBeVisible();
    await creator.page.goto('/u/' + creator.username);
    await expect(creator.page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(creator.page.locator('.verified-badge')).toHaveCount(0);
  } finally {
    await Promise.all([creator, first, second].map((person) => person.context.close()));
  }
});

test('an organisation confirms its official address by mail code before moderators can approve', async ({
  browser,
  request,
}) => {
  test.setTimeout(180000);
  const studio = await member(browser, request);
  const reviewer = await member(browser, request, 'admin');
  const domain = 'studio-' + studio.username.replace(/_/g, '-') + '.example';
  const address = 'presse@' + domain;
  const mailbox = process.env.MAILPIT_URL ?? 'http://127.0.0.1:4182';
  try {
    await publishFixtureProfile(studio);
    await studio.page.goto('/verification');
    const form = studio.page.locator('.verify-form');
    // The grey button says what it is waiting for.
    await form.getByLabel('Begründung').fill('Official Taleshelf Account.');
    await expect(form.locator('.verify-missing')).toContainText(
      /Öffentlicher Name, Offizielle Kanäle, .*Begründung \(noch 13 Zeichen\)/,
    );
    await form.locator('.verify-missing').scrollIntoViewIfNeeded();
    await form.screenshot({ path: 'test-results/verification-missing.png' });
    await form.getByText('Organisation', { exact: true }).click();
    await form.getByLabel('Öffentlicher Name').fill('E2E Studio');
    await form.getByLabel('Link 1').fill('https://www.instagram.com/e2e-studio');
    await form.getByRole('button', { name: 'Weiteren Link hinzufügen' }).click();
    await form.getByLabel('Link 2').fill('https://www.' + domain + '/impressum');
    await form
      .getByLabel('Begründung')
      .fill(
        'Wir sind ein unabhängiges Filmstudio und möchten unser offizielles Konto kennzeichnen.',
      );

    // Mail proof: the address has to belong to the linked website.
    await form.getByText('Code per E-Mail', { exact: true }).click();
    const email = form.getByLabel('Offizielle E-Mail-Adresse');
    await email.fill('presse@gmail.com');
    await expect(form.locator('.verify-match')).toContainText('Die Domain muss');
    const submit = form.getByRole('button', { name: 'Antrag senden' });
    await expect(submit).toBeDisabled();
    await email.fill(address);
    await expect(form.locator('.verify-match.is-ok')).toContainText('Passt zu ' + domain);
    await submit.click();

    const status = studio.page.locator('.verify-status');
    await expect(status).toContainText('Code gesendet an ' + address);
    await expect(status).toContainText('1 von 5 Codes gesendet');
    await expect(status).toContainText('Startet, sobald deine Adresse bestätigt ist');
    await expect(status.getByRole('button', { name: 'Antrag zurückziehen' })).toHaveClass(
      /button-danger/,
    );
    await status.screenshot({ path: 'test-results/verification-status.png' });

    // The staff panel counts the open request and leads to it.
    const support = process.env.SUPPORT_ORIGIN ?? 'http://localhost:4185';
    await reviewer.page.goto(support + '/api/auth/login?returnTo=/staff');
    await expect(reviewer.page).toHaveURL(support + '/staff');
    const overview = await reviewer.page.request
      .get(support + '/api/staff/overview')
      .then((r) => r.json());
    expect(overview.verifications.open).toBeGreaterThanOrEqual(1);
    expect(overview.verifications.waiting).toBeGreaterThanOrEqual(1);
    const tile = reviewer.page.locator('.sp-stat', { hasText: 'Verifizierungen' });
    await expect(tile.locator('.sp-stat-value')).toHaveText(String(overview.verifications.open));
    await reviewer.page.screenshot({ path: 'test-results/staff-verifications.png' });
    await tile.click();
    await expect(reviewer.page).toHaveURL(origin + '/moderation/verification');
    // The next code has to wait.
    const early = await studio.page.request.post('/api/me/verification/email/send', {
      headers: studio.headers,
    });
    expect(early.status()).toBe(429);

    // Reviewers see the procedure, but cannot approve before the code came back.
    await reviewer.page.goto('/moderation/verification');
    const card = reviewer.page.locator('.verify-card').filter({ hasText: '@' + studio.username });
    await expect(card.locator('.verify-method')).toHaveText('E-Mail-Verfahren');
    await expect(card.locator('.verify-address')).toHaveText(address);
    await expect(card).toContainText('Code noch nicht bestätigt');
    await card
      .getByText('Ich habe geprüft, dass ' + domain + ' die offizielle Website ist')
      .click();
    await expect(card.getByRole('button', { name: 'Zustimmen' })).toBeDisabled();
    const blocked = await reviewer.page.request.get('/api/moderation/verification');
    const requestId = (await blocked.json()).items.find(
      (item: { user: { username: string } }) => item.user.username === studio.username,
    ).id;
    const direct = await reviewer.page.request.put(
      '/api/moderation/verification/' + requestId + '/vote',
      { headers: reviewer.headers, data: { verdict: 'APPROVE', codeConfirmed: true } },
    );
    expect(direct.status()).toBe(409);

    // The worker delivers the code to Mailpit; it carries only handle, domain and code.
    let messageId = '';
    await expect
      .poll(
        async () => {
          const found = await request
            .get(mailbox + '/api/v1/search?query=' + encodeURIComponent('to:' + address))
            .then((r) => r.json())
            .catch(() => ({ messages: [] }));
          messageId = found.messages?.[0]?.ID ?? '';
          return found.messages?.length ?? 0;
        },
        { timeout: 30000 },
      )
      .toBe(1);
    const mail = await request.get(mailbox + '/api/v1/message/' + messageId).then((r) => r.json());
    expect(mail.Text).toContain('@' + studio.username);
    expect(mail.Text).not.toContain('E2E Studio');
    const code = mail.Text.match(/^(\d{6})\s*$/m)![1] as string;

    // A wrong code costs an attempt; the right one confirms the address.
    const wrong = code === '000000' ? '111111' : '000000';
    const codeInput = status.getByLabel('Code aus der E-Mail');
    await codeInput.fill(wrong);
    await status.getByRole('button', { name: 'Bestätigen' }).click();
    await expect(studio.page.locator('.toast').last()).toContainText('Noch 4 Versuche');
    await codeInput.fill(code);
    await status.getByRole('button', { name: 'Bestätigen' }).click();
    await expect(status.locator('.verify-ok')).toContainText(address + ' ist bestätigt');
    await expect(status).toContainText('0 von 2 Zustimmungen');

    // Now one admin decides.
    await reviewer.page.reload();
    await expect(card.locator('.verify-ok')).toContainText('Adresse bestätigt am');
    await card
      .getByText('Ich habe geprüft, dass ' + domain + ' die offizielle Website ist')
      .click();
    await card.getByRole('button', { name: 'Zustimmen' }).click();
    await expect(card).toBeHidden();
    await studio.page.goto('/u/' + studio.username);
    await expect(studio.page.locator('.verified-badge')).toHaveText('Verifiziert');
  } finally {
    await Promise.all([studio, reviewer].map((person) => person.context.close()));
  }
});
