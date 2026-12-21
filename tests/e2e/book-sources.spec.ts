import { publishFixtureProfile, test, expect } from './fixtures';
import { randomBytes } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import type { Page } from '@playwright/test';
import { localOnly, member, removeSubjects } from './book-accounts';

/** Adds entries to a chip list field through its dialog. */
async function addItems(page: Page, field: string, label: string, values: string[]) {
  await page
    .locator('#' + field)
    .getByRole('button', { name: /Hinzufügen|Bearbeiten/ })
    .click();
  const dialog = page.getByRole('dialog', { name: label });
  for (const value of values) {
    await dialog.locator('#' + field + '-input').fill(value);
    await dialog.locator('#' + field + '-input').press('Enter');
  }
  await dialog.getByRole('button', { name: 'Fertig' }).click();
  await expect(dialog).toBeHidden();
}
/** Adds a character through the character dialog. */
async function addCharacter(
  page: Page,
  name: string,
  description = '',
  spoiler = false,
  role = '',
) {
  await page.getByRole('button', { name: 'Charakter hinzufügen' }).last().click();
  const dialog = page.getByRole('dialog', { name: 'Charakter hinzufügen' });
  await dialog.getByLabel('Name', { exact: true }).fill(name);
  if (role) {
    await dialog.getByLabel('Rolle').click();
    await page.getByRole('menuitemradio', { name: role }).click();
  }
  if (description) await dialog.getByRole('textbox', { name: 'Beschreibung' }).fill(description);
  if (spoiler) await dialog.getByRole('switch').check();
  await dialog.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(dialog).toBeHidden();
}
/** A plain PNG (solid colour) for the cover upload. */
function png(width: number, height: number) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (data: Buffer) => {
    let c = 0xffffffff;
    for (const byte of data) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) row.set([40, 90, 160], 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

test.beforeAll(localOnly);
test.afterAll(async ({ request }) => removeSubjects(request));

test('drafts, submission and a two-moderator review publish a new book', async ({
  browser,
  request,
}) => {
  test.setTimeout(180000);
  const author = await member(browser, request);
  const moderator = await member(browser, request, true);
  const second = await member(browser, request, true);
  const title = 'E2E Quellenbuch ' + randomBytes(3).toString('hex');
  try {
    // A new book is saved as a private draft first.
    const page = author.page;
    await page.goto('/books/contributions?new=1');
    const dialog = page.getByRole('dialog', { name: 'Buch vorschlagen' });
    await dialog.getByLabel('Titel', { exact: true }).fill(title);
    await addItems(page, 'contrib-authors', 'Autor:innen', ['Erika Testerin']);
    await dialog.getByLabel('Reihe').fill('Testreihe');
    await dialog.getByLabel('Band').fill('2');
    await addCharacter(page, 'Mira');
    await addCharacter(page, 'Der Verräter', '', true);
    await dialog.getByLabel('Begründung').fill('Fehlt im Katalog, Angaben vom Buchrücken.');
    await dialog.getByRole('button', { name: 'Als Entwurf speichern' }).click();
    await expect(dialog).toBeHidden();
    await page.getByRole('button', { name: /Entwürfe/ }).click();
    const draft = page.locator('.proposal').filter({ hasText: title });
    await expect(draft.getByText('Entwurf', { exact: true })).toBeVisible();
    // Drafts are invisible to moderators until submitted.
    const queue = await moderator.page.request
      .get('/api/moderation/books/contributions')
      .then((response) => response.json());
    expect(JSON.stringify(queue)).not.toContain(title);
    await draft.getByRole('button', { name: 'Vorschlag senden' }).click();
    await expect(page.locator('.proposal').filter({ hasText: title })).toHaveCount(0);
    await page.getByRole('button', { name: 'Eingereicht' }).click();
    await expect(page.locator('.proposal').filter({ hasText: title })).toContainText('Offen');

    // Review like a pull request: two moderators approve, then one of them publishes.
    const mod = moderator.page;
    await mod.goto('/moderation/books');
    await mod.locator('.proposal-queue-card').filter({ hasText: title }).click();
    await expect(mod).toHaveURL(/\/books\/proposals\//);
    const review = mod.url();
    await expect(mod.locator('.proposal-fields')).toContainText('Testreihe');
    await expect(mod.locator('.review-stats')).toContainText('Vorschläge');
    await mod.getByLabel('Kommentar').fill('Angaben geprüft, passt.');
    await mod.getByRole('button', { name: 'Zustimmen' }).click();
    await expect(mod.getByText('Zustimmung gespeichert')).toBeVisible();
    await expect(mod.locator('.review-progress').first()).toContainText('1/2');
    await expect(mod.getByRole('button', { name: 'Jetzt veröffentlichen' })).toHaveCount(0);
    const other = second.page;
    await other.goto(review);
    await other.getByLabel('Kommentar').fill('Stimmt mit dem Klappentext überein.');
    await other.getByRole('button', { name: 'Zustimmen' }).click();
    await expect(other.getByText('Genug Zustimmungen – kann veröffentlicht werden.')).toBeVisible();
    await other.locator('#publish-reason').fill('Zwei Zustimmungen, Daten geprüft.');
    await other.getByRole('button', { name: 'Jetzt veröffentlichen' }).click();
    await expect(
      other.getByText('Veröffentlicht – die Person wurde benachrichtigt.'),
    ).toBeVisible();
    await other.getByRole('button', { name: /^Verlauf/ }).click();
    await expect(other.locator('.review-event')).toHaveCount(4);

    const mine = await page.request
      .get('/api/books/contributions/mine')
      .then((response) => response.json());
    const item = mine.items.find((row: { bookTitle: string }) => row.bookTitle === title);
    expect(item.status).toBe('APPROVED');
    expect(item.approvals.moderators).toBe(2);
    // The author is told in the app.
    await page.goto('/notifications');
    await expect(page.locator('.notif').filter({ hasText: title })).toContainText(
      'hat deine Buch-Änderungen veröffentlicht',
    );

    // The book page shows series, subtitle, characters (spoiler hidden) and the community origin.
    await page.goto('/books/' + item.bookId);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.locator('.book-series')).toHaveText('Testreihe · Band 2');
    await expect(page.locator('.book-sources')).toContainText('Von der Community angelegt.');
    // Characters have their own tab; spoiler characters stay hidden until revealed.
    await page.getByRole('button', { name: /^Charaktere/ }).click();
    const characters = page.locator('.book-characters');
    await expect(characters).toContainText('Mira');
    await expect(characters).not.toContainText('Der Verräter');
    await characters.getByRole('button', { name: /weitere anzeigen/ }).click();
    await expect(characters).toContainText('Der Verräter');
    await page.screenshot({ path: 'test-results/book-sources-detail.png', fullPage: true });
  } finally {
    for (const account of [author, moderator, second])
      await account.page.request.post('/api/me/account/delete', {
        headers: account.headers,
        data: { confirm: account.username },
      });
    await Promise.all([author.context.close(), moderator.context.close(), second.context.close()]);
  }
});

test('the edit page keeps a private draft, shows changes and a preview, and goes through review', async ({
  browser,
  request,
}) => {
  test.setTimeout(240000);
  const creator = await member(browser, request);
  const author = await member(browser, request);
  const moderator = await member(browser, request, true);
  const admin = await member(browser, request, 'admin');
  const title = 'E2E Quellenbuch ' + randomBytes(3).toString('hex');
  const supportOrigin = process.env.SUPPORT_ORIGIN ?? 'http://localhost:4185';
  expect(['localhost', '127.0.0.1']).toContain(new URL(supportOrigin).hostname);
  const description =
    'Captain Rhea leads the expedition across the stars. '.repeat(8) + 'This is the last line.';
  const originalDescription =
    'Führt die Expedition. '.repeat(12) + '||Stirbt im Finale.|| Ende der Beschreibung.';
  try {
    const publishBook = async (extra: object) => {
      const created = await creator.page.request.post('/api/books/contributions', {
        headers: creator.headers,
        data: {
          kind: 'CREATE',
          fields: {
            title,
            description: 'Testbuch für die Bearbeiten-Seite.',
            authors: ['Erika Testerin'],
            subjects: [],
            firstPublishedYear: 2021,
            coverId: null,
            series: { name: title, position: '2' },
            ...extra,
          },
          reason: 'E2E-Fixture für die Bearbeiten-Seite',
        },
      });
      expect(created.ok()).toBe(true);
      const proposal = await created.json();
      const published = await admin.page.request.post(
        '/api/moderation/books/contributions/' + proposal.id + '/decision',
        {
          headers: admin.headers,
          data: { action: 'APPROVE', reason: 'E2E-Fixture freigeben' },
        },
      );
      expect(published.ok()).toBe(true);
      return published.json();
    };
    const book = await publishBook({});
    const portrait = await creator.page.request.post('/api/books/covers?kind=character', {
      headers: { ...creator.headers, 'content-type': 'image/png' },
      data: png(300, 300),
    });
    expect(portrait.status()).toBe(201);
    const seriesImage = (await portrait.json()).url as string;
    await publishBook({
      title: 'Erster Band von ' + title,
      series: { name: title, position: '1' },
      characters: [
        {
          name: 'Sternenlotse',
          description: 'Kennt die Route.',
          role: 'SUPPORTING',
          spoiler: false,
          image: seriesImage,
        },
      ],
      translations: {
        en: {
          title: null,
          description: '',
          characters: [
            { name: 'Sternenlotse', translatedName: 'Star Pilot', description: 'Knows the route.' },
          ],
        },
      },
    });
    const bookId = book.bookId as string;

    // "Korrektur vorschlagen" opens the full edit page instead of a dialog.
    const page = author.page;
    await page.goto('/books/' + bookId);
    await page.getByRole('link', { name: 'Korrektur vorschlagen' }).click();
    await expect(page).toHaveURL(new RegExp('/books/' + bookId + '/edit$'));
    await page.getByLabel('Untertitel').fill('Ein Testroman');
    await expect(page.locator('.edit-field.is-changed')).toHaveCount(1);
    await page.getByRole('button', { name: /^Details/ }).click();
    // Lists are chips edited in a dialog; content warnings offer suggestions.
    await addItems(page, 'edit-awards', 'Auszeichnungen', ['Testpreis 2024']);
    await page.locator('#edit-contentWarnings').getByRole('button', { name: 'Hinzufügen' }).click();
    const warnings = page.getByRole('dialog', { name: 'Inhaltshinweise' });
    await warnings.getByRole('button', { name: 'Krieg' }).click();
    await warnings.getByRole('button', { name: 'Fertig' }).click();
    await expect(page.locator('#edit-contentWarnings .item-chip')).toHaveText(['Krieg']);
    // An own cover: upload, crop to 2:3, private until published.
    await page
      .locator('.cover-field input[type=file]')
      .setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: png(400, 600) });
    const crop = page.getByRole('dialog', { name: 'Cover zuschneiden' });
    await crop.getByRole('button', { name: 'Übernehmen' }).click();
    await expect(crop).toBeHidden();
    const coverSrc = await page.locator('.cover-field-preview img').getAttribute('src');
    expect(coverSrc).toMatch(/^\/api\/books\/covers\/[0-9a-f-]{36}$/);
    expect((await request.get(coverSrc!)).status()).toBe(404);
    expect((await page.request.get(coverSrc!)).status()).toBe(200);
    // Characters with an inline spoiler in the description.
    await page.getByRole('button', { name: /^Charaktere/ }).click();
    const copy = page.getByRole('button', { name: 'Aus der Reihe übernehmen' });
    await copy.click();
    const series = page.getByRole('dialog', { name: 'Aus der Reihe übernehmen' });
    await expect(series.getByRole('heading', { name: 'Erster Band von ' + title })).toBeVisible();
    await series.getByRole('button', { name: 'Sternenlotse' }).click();
    const copied = page.getByRole('dialog', { name: 'Charakter hinzufügen' });
    await expect(copied.getByLabel('Name', { exact: true })).toHaveValue('Sternenlotse');
    await expect(copied.locator('.cover-field-preview img')).toHaveAttribute('src', seriesImage);
    await copied.getByRole('button', { name: 'Übernehmen' }).click();
    await expect(page.locator('.character-card')).toContainText('Englisch');
    await copy.click();
    await expect(series.getByRole('button', { name: 'Sternenlotse' })).toHaveCount(0);
    await series.getByRole('button', { name: 'Schließen' }).click();
    await addCharacter(page, 'Kapitänin Rhea', originalDescription, false, 'Protagonist:in');
    const rheaCard = page.locator('.character-card').filter({ hasText: 'Kapitänin Rhea' });
    await expect(rheaCard).toContainText('Protagonist:in');
    await expect(rheaCard).toContainText('Führt die Expedition.');
    await expect(rheaCard.locator('.character-card-text')).toHaveCSS('overflow', 'visible');
    await expect(page.locator('.character-card .inline-spoiler')).toHaveCount(1);
    // Translations cover every text, including characters.
    await page.getByRole('button', { name: /^Übersetzungen/ }).click();
    await page.getByRole('button', { name: /^Englisch/ }).click();
    await page.locator('#tr-en-subtitle').fill('A test novel');
    const rheaTranslation = page
      .locator('.translation-characters li')
      .filter({ hasText: 'Kapitänin Rhea' });
    await rheaTranslation.getByLabel('Name in dieser Sprache').fill('Captain Rhea');
    await rheaTranslation.locator('textarea').fill(description);
    await page.getByRole('button', { name: 'Entwurf speichern' }).click();
    await expect(
      page.getByText('Entwurf gespeichert – offiziell hat sich nichts geändert.'),
    ).toBeVisible();
    // Nothing changed officially.
    const official = await page.request
      .get('/api/books/' + bookId)
      .then((response) => response.json());
    expect(official.subtitle).toBeNull();
    expect(official.awards).toEqual([]);
    expect(official.characters).toEqual([]);
    // Own changes and a preview of the page with them.
    await page.getByRole('button', { name: /^Meine Änderungen/ }).click();
    // Subtitle, content warnings, awards, cover, characters, translations.
    await expect(page.locator('.diff-row')).toHaveCount(6);
    await expect(page.locator('.diff-translations')).toContainText('Captain Rhea');
    await page.getByRole('button', { name: /^Vorschau/ }).click();
    await expect(page.locator('.book-preview .book-subtitle')).toHaveText('Ein Testroman');
    await expect(page.locator('.book-preview')).toContainText('Testpreis 2024');
    await page.screenshot({ path: 'test-results/book-edit-preview.png', fullPage: true });
    // The draft survives a reload.
    await page.goto('/books/' + bookId + '/edit');
    await expect(page.getByLabel('Untertitel')).toHaveValue('Ein Testroman');
    await page.getByRole('button', { name: /^Charaktere/ }).click();
    await expect(rheaCard.locator('.character-language-chip')).toHaveText('Englisch');
    await page.getByRole('button', { name: 'Zur Prüfung einreichen' }).click();
    const submit = page.getByRole('dialog');
    await submit.getByLabel('Begründung').fill('Angaben vom Verlag geprüft.');
    await submit.getByRole('button', { name: 'Zur Prüfung einreichen' }).click();
    await expect(
      page.getByText('Eingereicht – du wirst benachrichtigt, sobald entschieden ist.'),
    ).toBeVisible();
    await expect(page.locator('.edit-notice')).toContainText('In Prüfung');
    const own = await page.request
      .get('/api/books/' + bookId + '/draft')
      .then((response) => response.json());
    expect(own.item.status).toBe('PENDING');

    // A moderator sees the diff, the preview and the author's stats, and asks for changes.
    const mod = moderator.page;
    await mod.goto('/books/proposals/' + own.item.id);
    await expect(mod.locator('.diff-row')).toHaveCount(6);
    // Moderators can see the not yet public cover.
    expect((await mod.request.get(coverSrc!)).status()).toBe(200);
    await expect(mod.locator('.diff-list')).toContainText('Ein Testroman');
    await expect(mod.locator('.diff-translations')).toContainText(description);
    await expect(mod.locator('.diff-translations')).toContainText('Knows the route.');
    await expect(mod.locator('.review-stats')).toContainText('Vorschläge');
    await mod.getByRole('button', { name: /^Vorschau/ }).click();
    await expect(mod.locator('.book-preview .book-subtitle')).toHaveText('Ein Testroman');
    await mod.getByRole('button', { name: /^Änderungen\s*\d+$/ }).click();
    await mod.getByLabel('Kommentar').fill('Bitte den Preis mit Jahr und Kategorie angeben.');
    await mod.getByRole('button', { name: 'Änderungen anfragen' }).click();
    await expect(mod.getByText('Zurück an die Person – sie wird benachrichtigt.')).toBeVisible();
    await expect(mod.getByRole('button', { name: 'Zustimmen' })).toHaveCount(0);
    await mod.screenshot({ path: 'test-results/book-proposal-review.png', fullPage: true });

    // The requester can get back to the exact proposal from the Support app.
    const supportPage = await author.context.newPage();
    await supportPage.goto(supportOrigin + '/api/auth/login?returnTo=/');
    await expect(supportPage).toHaveURL(supportOrigin + '/');
    const tickets = await supportPage.request
      .get(supportOrigin + '/api/support/tickets?status=ACTIVE')
      .then((response) => response.json());
    const ticket = tickets.items.find((row: { title: string }) => row.title.includes(title));
    expect(ticket?.status).toBe('WAITING');
    await supportPage.goto(supportOrigin + '/tickets/' + ticket.id);
    const proposalLink = supportPage.getByRole('link', { name: 'Vorschlag in TaleShelf öffnen' });
    await expect(proposalLink).toHaveAttribute(
      'href',
      new URL('/books/proposals/' + own.item.id, page.url()).href,
    );
    await proposalLink.click();
    await expect(
      supportPage.getByText('Bitte den Preis mit Jahr und Kategorie angeben.'),
    ).toBeVisible();
    await supportPage.close();

    // The author sees the request on the edit page, adjusts and resubmits.
    await page.goto('/books/' + bookId + '/edit?tab=details');
    await expect(page.locator('.edit-notice.is-warning')).toContainText(
      'Bitte den Preis mit Jahr und Kategorie angeben.',
    );
    await page.locator('#edit-awards').getByRole('button', { name: 'Bearbeiten' }).click();
    const awards = page.getByRole('dialog', { name: 'Auszeichnungen' });
    await awards.getByLabel('Eintrag 1').fill('Testpreis 2024 (Roman)');
    await awards.getByRole('button', { name: 'Fertig' }).click();
    await page.getByRole('button', { name: 'Zur Prüfung einreichen' }).click();
    await submit.getByRole('button', { name: 'Zur Prüfung einreichen' }).click();
    await expect(page.locator('.edit-notice')).toContainText('In Prüfung');

    // One admin approval is enough; the admin publishes.
    const boss = admin.page;
    await boss.goto('/books/proposals/' + own.item.id);
    await boss.getByRole('button', { name: /^Verlauf/ }).click();
    await expect(boss.locator('.review-event.is-outdated')).toHaveCount(1);
    await boss.getByLabel('Kommentar').fill('Preis jetzt korrekt angegeben.');
    await boss.getByRole('button', { name: 'Zustimmen' }).click();
    await boss.locator('#publish-reason').fill('Admin-Freigabe nach Korrektur.');
    await boss.getByRole('button', { name: 'Jetzt veröffentlichen' }).click();
    await expect(boss.getByText('Veröffentlicht – die Person wurde benachrichtigt.')).toBeVisible();
    await boss.getByRole('button', { name: 'Änderungen', exact: true }).click();
    await expect(boss.locator('.proposal-fields').first()).toContainText(description);
    await expect(boss.locator('.proposal-fields del, .proposal-fields ins')).toHaveCount(0);

    const published = await page.request
      .get('/api/books/' + bookId)
      .then((response) => response.json());
    expect(published.subtitle).toBe('Ein Testroman');
    expect(published.awards).toEqual(['Testpreis 2024 (Roman)']);
    expect(published.contentWarnings).toEqual(['Krieg']);
    expect(published.coverUrl).toBe(coverSrc);
    expect(published.translations.en.subtitle).toBe('A test novel');
    expect(published.translations.en.characters).toEqual(
      expect.arrayContaining([
        { name: 'Kapitänin Rhea', translatedName: 'Captain Rhea', description },
        { name: 'Sternenlotse', translatedName: 'Star Pilot', description: 'Knows the route.' },
      ]),
    );
    expect(
      published.characters.find((item: { name: string }) => item.name === 'Sternenlotse').image,
    ).toBe(seriesImage);
    // Published covers are public.
    expect((await request.get(coverSrc!)).status()).toBe(200);
    // The history shows the change with the reasons; authors link to their own page.
    await page.goto('/books/' + bookId + '?tab=history');
    await expect(page.locator('.history-entry').first()).toContainText(
      'Admin-Freigabe nach Korrektur.',
    );
    await page.goto('/books/' + bookId);
    await page.locator('.book-authors').getByRole('link', { name: 'Erika Testerin' }).click();
    await expect(page).toHaveURL(/\/books\/authors\//);
    await expect(page.locator('.author-works')).toContainText(title);
    // Authors can be favourites and appear on the favourites tab.
    await page.getByRole('button', { name: 'Favorit' }).first().click();
    await expect(page.locator('.favorite-button.is-on')).toBeVisible();
    await page.goto('/u/' + author.username + '/favorites');
    await expect(page.locator('#fav-authors')).toBeVisible();
    await expect(page.locator('.entity-tile').filter({ hasText: 'Erika Testerin' })).toBeVisible();
    // The book page hides the inline spoiler until it is clicked.
    await page.goto('/books/' + bookId);
    await page.getByRole('button', { name: /^Charaktere/ }).click();
    const rhea = page.locator('.book-characters li').filter({ hasText: 'Kapitänin Rhea' });
    // Long descriptions start shortened and open completely on request.
    await expect(rhea.locator('.character-tile-text')).toHaveCSS('overflow', 'hidden');
    await rhea.getByRole('button', { name: 'Mehr anzeigen' }).click();
    await expect(rhea.getByRole('button', { name: 'Weniger anzeigen' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(rhea.locator('.character-tile-text')).toContainText('Ende der Beschreibung.');
    await expect(rhea.locator('.character-tile-text')).toHaveCSS('overflow', 'visible');
    await expect(rhea.locator('.inline-spoiler')).toBeVisible();
    await rhea.getByRole('button', { name: 'Spoiler anzeigen' }).click();
    await expect(rhea.locator('.inline-spoiler.is-open')).toHaveText('Stirbt im Finale.');
    await expect(rhea.locator('.character-tile-role')).toHaveText('Protagonist:in');
    await page.goto('/notifications');
    await expect(page.locator('.notif').filter({ hasText: title }).first()).toContainText(
      'hat deine Buch-Änderungen veröffentlicht',
    );
    await expect(page.locator('.notif').filter({ hasText: 'bittet um Änderungen' })).toHaveCount(1);
  } finally {
    for (const account of [creator, author, moderator, admin])
      await account.page.request.post('/api/me/account/delete', {
        headers: account.headers,
        data: { confirm: account.username },
      });
    await Promise.all(
      [creator, author, moderator, admin].map((account) => account.context.close()),
    );
  }
});

test(
  'an ISBN is looked up at every source and imported with German edition data',
  { tag: '@openlibrary' },
  async ({ browser, request }) => {
    test.setTimeout(180000);
    const reader = await member(browser, request);
    try {
      const page = reader.page;
      await page.goto('/books?q=' + encodeURIComponent('978-3-570-40275-7') + '&source=external');
      await expect(page.getByText(/ISBN 9783570402757 erkannt/)).toBeVisible({ timeout: 60000 });
      await expect(page.locator('.book-provider-states')).toContainText(
        'Deutsche Nationalbibliothek',
      );
      await page.screenshot({ path: 'test-results/book-sources-isbn.png', fullPage: true });
      const card = page.locator('.book-card').first();
      await expect(card.locator('.source-mark.is-dnb')).toBeVisible();
      // No "take over" step: the card opens the book page, importing it on first visit.
      await card.locator('h3 a').click();
      // Readable address: first eight hex digits of the id plus a slug of the title.
      await expect(page).toHaveURL(/\/books\/[0-9a-f]{8}(-[a-z0-9-]+)?$/, { timeout: 60000 });
      await page.getByRole('button', { name: /Ausgaben/ }).click();
      await expect(page.locator('.edition-row').filter({ hasText: '9783570402757' })).toContainText(
        '476',
      );
      await page.screenshot({ path: 'test-results/book-sources-import.png', fullPage: true });
      await page.getByRole('button', { name: 'Übersicht' }).click();
      const sync = page.getByRole('button', { name: 'Mit Quellen abgleichen' });
      // Once per book and day: a repeated run may find the sync already used.
      if (await sync.isEnabled()) {
        await sync.click();
        await expect(page.getByText('Mit den Quellen abgeglichen')).toBeVisible({
          timeout: 90000,
        });
      }
      await expect(page.locator('.book-sources')).toContainText('Deutsche Nationalbibliothek');
      await page.screenshot({ path: 'test-results/book-sources-synced.png', fullPage: true });
    } finally {
      await reader.page.request.post('/api/me/account/delete', {
        headers: reader.headers,
        data: { confirm: reader.username },
      });
      await reader.context.close();
    }
  },
);

test('book page shows friends, the heart toggle, characters tab and TaleShelf figures', async ({
  browser,
  request,
}) => {
  test.setTimeout(180000);
  const reader = await member(browser, request);
  const friend = await member(browser, request);
  await Promise.all([reader, friend].map(publishFixtureProfile));
  const moderator = await member(browser, request, 'admin');
  const title = 'E2E Quellenbuch ' + randomBytes(3).toString('hex');
  try {
    // A community book without sources, created through the normal proposal flow.
    const proposal = await friend.page.request
      .post('/api/books/contributions', {
        headers: friend.headers,
        data: {
          kind: 'CREATE',
          fields: {
            title,
            description: 'Testbuch für die Detailseite.',
            authors: ['Erika Testerin'],
            subjects: [],
            firstPublishedYear: 2020,
            coverId: null,
            characters: [{ name: 'Mira', description: 'Pilotin', spoiler: false }],
          },
          reason: 'E2E-Fixture für die Detailseite',
        },
      })
      .then((response) => response.json());
    const approved = await moderator.page.request
      .post('/api/moderation/books/contributions/' + proposal.id + '/decision', {
        headers: moderator.headers,
        data: { action: 'APPROVE', reason: 'E2E-Fixture freigeben' },
      })
      .then((response) => response.json());
    const bookId = approved.bookId as string;
    // Friendship, then the friend shares a rated entry with friends.
    expect(
      (
        await reader.page.request.put('/api/users/' + friend.username + '/friendship', {
          headers: reader.headers,
        })
      ).ok(),
    ).toBeTruthy();
    expect(
      (
        await friend.page.request.patch('/api/users/' + reader.username + '/friendship', {
          headers: friend.headers,
        })
      ).ok(),
    ).toBeTruthy();
    expect(
      (
        await friend.page.request.put('/api/books/' + bookId + '/library', {
          headers: friend.headers,
          data: { revision: null, status: 'READING', rating: 80, visibility: 'FOLLOWERS' },
        })
      ).ok(),
    ).toBeTruthy();
    const page = reader.page;
    await page.goto('/books/' + bookId);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.locator('.book-friends-strip')).toContainText(
      'hat das Buch in der Lesebibliothek',
    );
    await expect(page.locator('.book-friends')).toContainText('Lese ich');
    // Five readers are needed before TaleShelf shows figures.
    await expect(page.locator('.book-community-facts')).toContainText('ab 5 Leser:innen');
    // The heart creates a pure favourite without a reading status and without the editor.
    await page.locator('.book-entry-panel .favorite-toggle').click();
    await expect(page.getByText('Als Favorit markiert')).toBeVisible();
    const own = await page.request
      .get('/api/books/' + bookId + '/library')
      .then((response) => response.json());
    expect(own).toMatchObject({ favorite: true, status: null, visibility: 'PUBLIC' });
    // A quick status keeps the heart and adds the book to the reading library.
    await page.locator('.book-status-choice', { hasText: 'Geplant' }).click();
    await expect
      .poll(() =>
        page.request
          .get('/api/books/' + bookId + '/library')
          .then((response) => response.json())
          .then((entry) => entry.status + ':' + entry.favorite),
      )
      .toBe('PLANNING:true');
    await page
      .getByRole('button', { name: /Charaktere/ })
      .first()
      .click();
    await expect(page.locator('.book-characters')).toContainText('Pilotin');
    await page.getByRole('button', { name: 'Übersicht' }).click();
    await page.screenshot({ path: 'test-results/book-detail-social.png', fullPage: true });
  } finally {
    for (const account of [reader, friend, moderator])
      await account.page.request.post('/api/me/account/delete', {
        headers: account.headers,
        data: { confirm: account.username },
      });
    await Promise.all([reader.context.close(), friend.context.close(), moderator.context.close()]);
  }
});
