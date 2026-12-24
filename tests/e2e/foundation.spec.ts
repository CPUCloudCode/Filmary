import {
  publishFixtureProfile,
  test,
  expect,
  type APIRequestContext,
  importReviewed,
} from './fixtures';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { publicPrivacy } from '../../packages/contracts/src/index.js';
import { unzipSync, strFromU8 } from '../../apps/worker/node_modules/fflate/esm/index.mjs';
const identityOrigin = process.env.IDENTITY_ORIGIN ?? 'http://localhost:4181';
const appOrigin = process.env.APP_ORIGIN ?? 'http://localhost:4180';
let adminToken = '';
let userId = '';
const fixtureSubjects: string[] = [];
const email = 'taleshelf-e2e-' + randomBytes(5).toString('hex') + '@example.test';
const password = randomBytes(24).toString('hex');
const fixtureUsername = 'e2e_' + randomBytes(5).toString('hex');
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

test.beforeAll(async ({ request }) => {
  // Rapid local reruns share the same real authentication budget as the preceding run.
  // Start with a quiet window; each later phase also starts after a quiet window.
  test.setTimeout(90000);
  await new Promise((resolve) => setTimeout(resolve, 61000));
  if (!['localhost', '127.0.0.1'].includes(new URL(identityOrigin).hostname))
    throw new Error('E2E fixtures may only run against a local identity provider.');
  const user = await request.post(identityOrigin + '/admin/realms/taleshelf/users', {
    headers: await adminHeaders(request),
    data: {
      username: fixtureUsername,
      email,
      emailVerified: true,
      enabled: true,
      firstName: 'Cinema',
      credentials: [{ type: 'password', value: password, temporary: false }],
    },
  });
  expect(user.status()).toBe(201);
  userId = user.headers().location!.split('/').at(-1)!;
  fixtureSubjects.push(userId);
});
test.afterAll(async ({ request }) => {
  await mkdir('test-results', { recursive: true });
  // Playwright starts a new worker after a failure; retain fixtures from earlier workers too.
  const previous = JSON.parse(
    await readFile('test-results/identity-subjects.json', 'utf8').catch(() => '[]'),
  ) as string[];
  await writeFile(
    'test-results/identity-subjects.json',
    JSON.stringify([...new Set([...previous, ...fixtureSubjects])]),
  );
  for (const subject of fixtureSubjects) {
    if (adminToken)
      await request.delete(identityOrigin + '/admin/realms/taleshelf/users/' + subject, {
        headers: await adminHeaders(request),
      });
  }
});
test('anonymous boundaries and responsive discovery shell', async ({ page, request }) => {
  expect((await request.get('/api/health/ready')).ok()).toBeTruthy();
  expect((await request.get('/api/me')).status()).toBe(401);
  expect((await request.get('/api/library')).status()).toBe(401);
  expect((await request.get('/api/auth/callback?code=invalid&state=invalid')).status()).toBe(401);
  await page.goto('/');
  await expect(
    page.getByRole('heading', {
      name: 'Behalte den Überblick über alles, was du schaust und liest.',
    }),
  ).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({
    path: 'test-results/discover-desktop.png',
    fullPage: true,
    animations: 'disabled',
  });
  await page.getByRole('button', { name: 'Taleshelf durchsuchen' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Taleshelf durchsuchen' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: 'test-results/discover-mobile.png',
    fullPage: true,
    animations: 'disabled',
  });
  const mobileNavigation = page.getByRole('navigation', { name: 'Mobile Navigation' });
  await expect(mobileNavigation).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeHidden();
  await mobileNavigation.getByRole('link', { name: 'Bibliothek' }).click();
  await expect(page.getByRole('heading', { name: 'Deine Bibliothek wartet' })).toBeVisible();
});
test('interface and catalogue follow the chosen language', async ({ page, context }) => {
  await context.addCookies([{ name: 'taleshelf_locale', value: 'en', url: appOrigin }]);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(
    page.getByRole('heading', { name: 'Keep track of everything you watch and read.' }),
  ).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
  const genres = await (await page.request.get('/api/catalog/genres?type=MOVIE')).json();
  if (genres.configured)
    expect(genres.genres.map((g: { name: string }) => g.name)).toContain('Comedy');
  await context.addCookies([{ name: 'taleshelf_locale', value: 'fr', url: appOrigin }]);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Paramètres', level: 1 })).toBeVisible();
});

test(
  'people pages, previews and in-app trailers use real TMDB data',
  { tag: '@tmdb' },
  async ({ page }) => {
    const catalog = await (await page.request.get('/api/catalog?type=MOVIE&list=popular')).json();
    test.skip(!catalog.configured, 'TMDB is not configured');
    let detail: { id: string; cast: { id: number; name: string }[]; trailer: unknown } | null =
      null;
    for (const item of catalog.items.slice(0, 6)) {
      const candidate = await (await page.request.get('/api/catalog/' + item.id)).json();
      if (candidate.cast.length && candidate.trailer) {
        detail = candidate;
        break;
      }
    }
    test.skip(!detail, 'No title with cast and trailer found');
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/media/' + detail!.id);
    const person = detail!.cast[0]!;
    await page
      .getByRole('button', { name: /Trailer|Teaser/ })
      .first()
      .click();
    await expect(
      page.locator('iframe[src^="https://www.youtube-nocookie.com/embed/"]'),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    // First complete a client interaction: SSR links may be visible before
    // hydration has attached the pointer handlers used by the hover preview.
    await page
      .getByRole('link', { name: new RegExp(person.name) })
      .first()
      .hover();
    await expect(page.locator('.person-pop strong')).toHaveText(person.name);
    await page
      .getByRole('link', { name: new RegExp(person.name) })
      .first()
      .click();
    await expect(page).toHaveURL(new RegExp('/person/' + person.id));
    await expect(page.getByRole('heading', { level: 1, name: person.name })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Filmografie' })).toBeVisible();
  },
);

test('real OIDC login, private provisioning, CSRF, roles, profile, export and logout', async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(240000);
  await page.goto('/api/auth/login?returnTo=/settings');
  await page.screenshot({
    path: 'test-results/identity-login.png',
    fullPage: true,
    animations: 'disabled',
  });
  await page.locator('#username').fill(email);
  await page.locator('#password').fill(password);
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(appOrigin + '/settings');
  await expect(page.getByRole('heading', { name: 'Dein Profil', exact: true })).toBeVisible();
  const cookies = await context.cookies(appOrigin);
  expect(cookies.find((cookie) => cookie.name === 'taleshelf_session')?.httpOnly).toBe(true);
  const session = await (await page.request.get('/api/auth/session')).json();
  expect(session.user.visibility).toBe('PRIVATE');
  expect(Object.values(session.user.privacy).every((visibility) => visibility === 'PRIVATE')).toBe(
    true,
  );
  expect((await page.request.get('/api/users/' + fixtureUsername)).status()).toBe(200);
  expect((await request.get('/api/users/' + fixtureUsername)).status()).toBe(404);
  expect(session.user.quickAdd).toBe(false);
  expect(session.user.username).toBe(fixtureUsername);
  expect(
    (
      await page.request.patch('/api/me', {
        data: { displayName: 'attack' },
        headers: { Origin: appOrigin },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await page.request.patch('/api/me', {
        data: {},
        headers: { Origin: 'https://evil.example', 'x-csrf-token': session.csrfToken },
      })
    ).status(),
  ).toBe(403);
  expect((await page.request.get('/api/me/audit')).status()).toBe(403);
  await page.getByLabel('Anzeigename', { exact: true }).fill('Filmfreund E2E');
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.locator('.toast')).toContainText('Dein Profil wurde gespeichert.', {
    timeout: 15000,
  });
  const transferHeaders = { Origin: appOrigin, 'x-csrf-token': session.csrfToken };
  expect(
    (
      await page.request.post('/api/me/transfers/export', { headers: { Origin: appOrigin } })
    ).status(),
  ).toBe(403);
  const requested = await page.request.post('/api/me/transfers/export', {
    headers: transferHeaders,
  });
  expect(requested.status()).toBe(202);
  const exportJob = await requested.json();
  await expect
    .poll(
      async () => {
        const jobs = await (await page.request.get('/api/me/transfers')).json();
        return jobs.items.find((job: { id: string }) => job.id === exportJob.id)?.status;
      },
      { timeout: 45000, intervals: [1000, 3000] },
    )
    .toBe('COMPLETED');
  const download = await page.request.get('/api/me/transfers/' + exportJob.id + '/download');
  expect(download.headers()['content-type']).toContain('application/zip');
  const archive = unzipSync(await download.body());
  const exported = JSON.parse(strFromU8(archive['taleshelf.json']!)).data.profile;
  expect(exported.displayName).toBe('Filmfreund E2E');
  expect(exported).not.toHaveProperty('subject');
  expect(exported).not.toHaveProperty('password');
  expect(
    (
      await page.request.post('/api/me/transfers/export', {
        headers: transferHeaders,
        data: { format: 'letterboxd', sections: ['profile'] },
      })
    ).status(),
  ).toBe(400);
  await page.goto('/settings?section=data');
  const sections = page.getByRole('group', { name: 'Daten auswählen' });
  await sections.getByRole('button', { name: 'Auswahl leeren' }).click();
  const requestExport = page.getByRole('button', { name: 'Datenexport anfordern' });
  await expect(requestExport).toBeDisabled();
  await sections.getByRole('checkbox', { name: /^Bücher/ }).check();
  const created = page.waitForResponse(
    (response) => response.url().endsWith('/api/me/transfers/export') && response.status() === 202,
  );
  await requestExport.click();
  const bookJob = await (await created).json();
  const bookDownload = page.getByRole('link', { name: 'Export herunterladen' });
  await expect(bookDownload).toHaveAttribute(
    'href',
    '/api/me/transfers/' + bookJob.id + '/download',
    {
      timeout: 45000,
    },
  );
  const selectedDownload = await page.request.get('/api/me/transfers/' + bookJob.id + '/download');
  const selectedFiles = unzipSync(await selectedDownload.body());
  const selectedExport = JSON.parse(strFromU8(selectedFiles['taleshelf.json']!));
  expect(selectedExport.sections).toEqual(['books']);
  expect(selectedExport.data).toHaveProperty('BookEntry');
  expect(selectedExport.data).not.toHaveProperty('profile');
  expect(selectedFiles).not.toHaveProperty('library.csv');
  const catalog = await (await page.request.get('/api/catalog?type=MOVIE&list=popular')).json();
  if (catalog.configured && catalog.items.length) {
    const title = catalog.items[0];
    const details = await (await page.request.get('/api/catalog/' + title.id)).json();
    const entry = '/api/library/' + title.id;
    const save = (visibility?: 'PRIVATE' | 'PUBLIC') =>
      page.request.put(entry, {
        headers: transferHeaders,
        data: { status: 'PLANNING', ...(visibility ? { visibility } : {}) },
      });
    expect(await (await save()).json()).toMatchObject({ visibility: 'PRIVATE' });
    expect(await (await save('PUBLIC')).json()).toMatchObject({ visibility: 'PUBLIC' });
    expect(await (await save()).json()).toMatchObject({ visibility: 'PUBLIC' });
    expect((await page.request.delete(entry, { headers: transferHeaders })).status()).toBe(204);
    const setProfile = (visibility: 'PRIVATE' | 'PUBLIC') =>
      page.request.patch('/api/me/preferences', {
        headers: transferHeaders,
        data: { visibility },
      });
    expect((await setProfile('PUBLIC')).ok()).toBe(true);
    try {
      const quickAdd = await page.request.patch(entry, {
        headers: transferHeaders,
        data: { status: 'PLANNING' },
      });
      expect(await quickAdd.json()).toMatchObject({ visibility: 'PUBLIC' });
      expect(await (await save('PRIVATE')).json()).toMatchObject({ visibility: 'PRIVATE' });
      expect(await (await save()).json()).toMatchObject({ visibility: 'PRIVATE' });
    } finally {
      expect((await setProfile('PRIVATE')).ok()).toBe(true);
      expect((await page.request.delete(entry, { headers: transferHeaders })).status()).toBe(204);
    }
    const importCsv =
      'Title,TMDB ID,Rating,Watched Date,Favorite,Notes,List,Review\n' +
      [
        'E2E import',
        details.tmdbId,
        '8',
        '2020-01-02',
        'true',
        'Private import note',
        'E2E import list',
        'Private draft review',
      ]
        .map((value) => '"' + String(value).replaceAll('"', '""') + '"')
        .join(',');
    await page.goto('/settings?section=data');
    await expect(
      page.getByRole('heading', { name: 'Bibliothek importieren', exact: true }),
    ).toBeVisible({ timeout: 15000 });
    // Import and export are separate cards.
    await expect(
      page
        .locator('.transfer-export-section')
        .getByRole('heading', { name: 'Daten exportieren', exact: true }),
    ).toBeVisible();
    await page.screenshot({ path: 'test-results/import-form-desktop.png', fullPage: true });
    await expect(page.getByText(/komplette Letterboxd-ZIP hochladen/)).toBeVisible();
    const sources = page.getByRole('group', { name: 'Datenquelle', exact: true });
    await expect(sources.getByRole('radio', { name: 'Letterboxd', exact: true })).toBeChecked();
    await sources.getByRole('radio', { name: 'Netflix', exact: true }).check();
    await expect(page.getByRole('link', { name: /netflix\.com\/settings\/viewed/ })).toBeVisible();
    await expect(page.getByText(/werden nicht doppelt angelegt/)).toBeVisible();
    await page.screenshot({
      path: 'test-results/import-source-menu.png',
      fullPage: true,
      animations: 'disabled',
    });
    const spreadsheet = sources.getByRole('radio', {
      name: 'Eigene Tabelle',
      exact: true,
    });
    await spreadsheet.check();
    await expect(spreadsheet).toBeChecked();
    await page.getByRole('button', { name: 'Bewertungsskala', exact: true }).click();
    await page.getByRole('menuitemradio', { name: '0–10', exact: true }).click();
    await page.getByRole('button', { name: 'Status ohne Statusspalte', exact: true }).click();
    await page.getByRole('menuitemradio', { name: 'Gesehen', exact: true }).click();
    const visibility = page.getByRole('radiogroup', { name: 'Sichtbarkeit für neue Einträge' });
    await expect(visibility.getByRole('radio', { name: 'Nur ich', exact: true })).toBeChecked();
    const chooserPromise = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Datei auswählen', exact: true }).click();
    await (
      await chooserPromise
    ).setFiles({ name: 'fixture.csv', mimeType: 'text/csv', buffer: Buffer.from(importCsv) });
    await expect(page.locator('.transfer-file-info')).toContainText('fixture.csv');
    await page.getByRole('button', { name: 'Datei entfernen', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Vorschau vorbereiten', exact: true }),
    ).toBeDisabled();
    const invalidDrop = await page.evaluateHandle(() => {
      const data = new DataTransfer();
      data.items.add(new File(['invalid'], 'invalid.exe'));
      return data;
    });
    await page.locator('.transfer-dropzone').dispatchEvent('drop', { dataTransfer: invalidDrop });
    await invalidDrop.dispose();
    await expect(page.locator('.transfer-file-field [role="alert"]')).toContainText(
      'ZIP-, CSV-, XLSX- oder JSON-Datei',
    );
    const drop = await page.evaluateHandle((body) => {
      const data = new DataTransfer();
      data.items.add(new File([body], 'fixture.csv', { type: 'text/csv' }));
      return data;
    }, importCsv);
    await page.locator('.transfer-dropzone').dispatchEvent('dragenter', { dataTransfer: drop });
    await expect(page.locator('.transfer-dropzone')).toHaveAttribute('data-dragging', 'true');
    await page.locator('.transfer-dropzone').dispatchEvent('drop', { dataTransfer: drop });
    await drop.dispose();
    await expect(page.locator('.transfer-file-info')).toContainText('fixture.csv');
    await expect(page.locator('.transfer-dropzone')).not.toHaveAttribute('data-dragging', 'true');
    await page.getByRole('button', { name: 'Vorschau vorbereiten', exact: true }).click();
    await expect(page.getByText('Bereit zur Prüfung', { exact: true })).toBeVisible({
      timeout: 45000,
    });
    expect(await (await page.request.get('/api/library/' + title.id)).json()).toBeNull();
    // The job replaces the form while it is reviewed; its choices stay editable there.
    await expect(spreadsheet).toHaveCount(0);
    await visibility.getByRole('radio', { name: 'Öffentlich', exact: true }).check();
    await expect(visibility.getByRole('radio', { name: 'Öffentlich', exact: true })).toBeChecked();
    await page.getByLabel('Nur offene Zuordnungen zeigen').uncheck();
    await expect(page.locator('.transfer-row')).toContainText('E2E import');
    await page.evaluate(() => {
      (document.activeElement as HTMLElement)?.blur();
      window.scrollTo(0, 0);
    });
    await page.screenshot({ path: 'test-results/import-preview-desktop.png', fullPage: true });
    const darkTheme = page.getByRole('button', { name: 'Dunkles Design aktivieren', exact: true });
    if (await darkTheme.isVisible()) await darkTheme.click();
    await page.screenshot({ path: 'test-results/import-preview-dark.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: 'test-results/import-preview-mobile.png', fullPage: true });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await importReviewed(page, 1);
    await expect(page.getByText('Abgeschlossen', { exact: true })).toBeVisible({ timeout: 45000 });
    const imported = await (await page.request.get('/api/library/' + title.id)).json();
    expect(imported.rating).toBe(80);
    expect(imported.visibility).toBe('PUBLIC');
    expect(imported.notes).toBe('Private import note');
    const transferList = await (await page.request.get('/api/me/transfers')).json();
    const importedJob = transferList.items.find((job: { kind: string }) => job.kind === 'IMPORT');
    expect(importedJob.visibility).toBe('PUBLIC');
    expect(importedJob.mergePolicy).toBe('KEEP');
    // Repeat upload, then undo the repeat and the original. The single view must survive
    // the repeat undo and disappear only when its creating import is undone.
    const repeated = await page.request.post(
      '/api/me/transfers/import?filename=fixture.csv&options=' +
        encodeURIComponent(JSON.stringify({ source: 'spreadsheet', visibility: 'PUBLIC' })),
      {
        headers: { ...transferHeaders, 'content-type': 'application/octet-stream' },
        data: Buffer.from(importCsv),
      },
    );
    expect(repeated.status()).toBe(202);
    const repeatedJob = await repeated.json();
    expect(repeatedJob.visibility).toBe('PUBLIC');
    const waitTransfer = async (id: string, status: string) =>
      expect
        .poll(
          async () => {
            const jobs = await (await page.request.get('/api/me/transfers')).json();
            return jobs.items.find((job: { id: string }) => job.id === id)?.status;
          },
          { timeout: 45000, intervals: [1000, 3000] },
        )
        .toBe(status);
    await waitTransfer(repeatedJob.id, 'PREVIEW');
    const previewRows = await (
      await page.request.get('/api/me/transfers/' + repeatedJob.id + '/rows')
    ).json();
    expect(previewRows.items[0].existingEntry.rating).toBe(80);
    expect(
      (
        await page.request.post('/api/me/transfers/' + repeatedJob.id + '/confirm', {
          headers: transferHeaders,
          data: {},
        })
      ).status(),
    ).toBe(202);
    await waitTransfer(repeatedJob.id, 'COMPLETED');
    const repeatedTransfers = await (await page.request.get('/api/me/transfers')).json();
    expect(
      repeatedTransfers.items.find((job: { id: string }) => job.id === repeatedJob.id).visibility,
    ).toBe('PUBLIC');
    expect((await (await page.request.get('/api/library/' + title.id)).json()).visibility).toBe(
      'PUBLIC',
    );
    expect((await (await page.request.get('/api/tracking/diary')).json()).total).toBe(1);
    const overwriteUpload = await page.request.post(
      '/api/me/transfers/import?filename=overwrite.csv&options=' +
        encodeURIComponent(JSON.stringify({ source: 'spreadsheet', mergePolicy: 'OVERWRITE' })),
      {
        headers: { ...transferHeaders, 'content-type': 'application/octet-stream' },
        data: Buffer.from(
          importCsv.replace(',"8",', ',"9",').replace('Private import note', 'Updated import note'),
        ),
      },
    );
    expect(overwriteUpload.status()).toBe(202);
    const overwriteJob = await overwriteUpload.json();
    expect(overwriteJob.mergePolicy).toBe('OVERWRITE');
    await waitTransfer(overwriteJob.id, 'PREVIEW');
    await page.reload();
    await page
      .getByRole('button', { name: 'Übertragungen der letzten 7 Tage', exact: true })
      .click();
    await page.getByRole('menuitemradio', { name: /overwrite.csv/ }).click();
    await expect(
      page.getByRole('button', {
        name: 'Wenn ein Titel schon in deiner Bibliothek ist',
        exact: true,
      }),
    ).toContainText('Importierte Werte übernehmen');
    if (await page.getByLabel('Nur offene Zuordnungen zeigen').isChecked())
      await page.getByLabel('Nur offene Zuordnungen zeigen').uncheck();
    await expect(page.locator('.transfer-existing')).toContainText('Schon in deiner Bibliothek');
    // Changing the policy in preview must be possible with the standard custom dropdown.
    const policy = page.getByRole('button', {
      name: 'Wenn ein Titel schon in deiner Bibliothek ist',
      exact: true,
    });
    await policy.click();
    await page
      .getByRole('menuitemradio', { name: 'Vorhandene Werte behalten', exact: true })
      .click();
    await expect(policy).toContainText('Vorhandene Werte behalten');
    await policy.click();
    await page
      .getByRole('menuitemradio', { name: 'Importierte Werte übernehmen', exact: true })
      .click();
    await importReviewed(page, 1);
    await waitTransfer(overwriteJob.id, 'COMPLETED');
    const overwrittenEntry = await (await page.request.get('/api/library/' + title.id)).json();
    expect(overwrittenEntry.id).toBe(imported.id);
    expect(overwrittenEntry.rating).toBe(90);
    expect(overwrittenEntry.notes).toBe('Updated import note');
    expect(overwrittenEntry.visibility).toBe('PUBLIC');
    expect((await (await page.request.get('/api/tracking/diary')).json()).total).toBe(1);
    expect(
      (
        await page.request.post('/api/me/transfers/' + overwriteJob.id + '/undo', {
          headers: transferHeaders,
        })
      ).status(),
    ).toBe(202);
    await waitTransfer(overwriteJob.id, 'UNDONE');
    const restoredEntry = await (await page.request.get('/api/library/' + title.id)).json();
    expect(restoredEntry.rating).toBe(80);
    expect(restoredEntry.notes).toBe('Private import note');
    for (const id of [repeatedJob.id, importedJob.id]) {
      expect(
        (
          await page.request.post('/api/me/transfers/' + id + '/undo', { headers: transferHeaders })
        ).status(),
      ).toBe(202);
      await waitTransfer(id, 'UNDONE');
    }
    expect(await (await page.request.get('/api/library/' + title.id)).json()).toBeNull();
    expect((await (await page.request.get('/api/tracking/diary')).json()).total).toBe(0);
    await page.goto('/media/' + title.id);
    await expect(page.getByRole('heading', { level: 1, name: title.title })).toBeVisible();
    await page.getByRole('button', { name: 'Auf die Liste' }).click();
    await expect(page.locator('#editor-status')).toHaveText(/Noch kein Status/);
    expect(
      await page.request.get('/api/library/' + title.id).then((response) => response.json()),
    ).toBeNull();
    await page.locator('#editor-status').click();
    await page.getByRole('menuitemradio', { name: 'Geplant', exact: true }).click();
    await page
      .locator('.editor-footer')
      .getByRole('button', { name: 'Speichern', exact: true })
      .click();
    await expect(page.locator('.editor')).toBeHidden();
    // The status button of the title, not the poster shortcuts of the recommendations.
    await expect(page.locator('.detail-primary', { hasText: 'Geplant' })).toBeVisible();
    await page.getByRole('button', { name: 'Heute gesehen' }).click();
    await expect(page.locator('.detail-primary', { hasText: 'Gesehen' })).toBeVisible();
    await page.goto('/library?status=COMPLETED');
    await expect(page.getByRole('link', { name: title.title, exact: true })).toBeVisible();
    const diary = await (await page.request.get('/api/tracking/diary')).json();
    expect(diary.total).toBe(1);
    await page.goto('/settings');
  }
  await page.getByRole('button', { name: 'Kontomenü' }).click();
  // Grouped menu with an icon per entry; support lives in the footer, team links need a role.
  const menu = page.getByRole('menu');
  await expect(menu).toContainText('Deins');
  await expect(menu).toContainText('Entdecken & Planen');
  await expect(menu).not.toContainText('Lesebibliothek');
  await expect(menu).not.toContainText('Support & Ideen');
  await expect(menu.getByRole('menuitem', { name: 'Staff-Panel' })).toHaveCount(0);
  const plain = await menu
    .getByRole('menuitem')
    .evaluateAll((items) => items.filter((item) => !item.querySelector('svg')).length);
  expect(plain).toBe(0);
  await menu.screenshot({ path: 'test-results/account-menu.png' });
  // The open menu hides the page from assistive technology, so the link is found by address.
  await expect(page.locator('footer a[href="/support"]')).toHaveText('Support & Ideen');
  await page.getByRole('menuitem', { name: 'Abmelden' }).click();
  await expect(page).toHaveURL(appOrigin + '/');
  expect((await page.request.get('/api/me')).status()).toBe(401);
  await expect(page.getByRole('link', { name: 'Anmelden', exact: true })).toBeVisible();
});

for (const { optionalFirstName, verification } of [
  { optionalFirstName: undefined, verification: 'same-tab' },
  { optionalFirstName: 'Lea', verification: 'same-tab' },
  { optionalFirstName: undefined, verification: 'new-tab' },
  { optionalFirstName: undefined, verification: 'missing-cookie' },
  { optionalFirstName: undefined, verification: 'new-browser' },
]) {
  test(
    'registration with ' +
      (optionalFirstName ? 'optional first name' : 'username only') +
      ' verifies email in ' +
      verification +
      ' and provisions the chosen handle',
    async ({ page, request, context, browser }) => {
      const registrationEmail =
        'taleshelf-registration-' + randomBytes(5).toString('hex') + '@example.test';
      await page.goto('/api/auth/login?returnTo=/settings');
      await page.getByRole('link', { name: /Register|Registrieren/i }).click();
      const registrationUsername = 'registration_' + randomBytes(4).toString('hex');
      await page.locator('#username').fill(registrationUsername);
      await expect(page.locator('#firstName')).not.toHaveAttribute('required', '');
      await expect(page.locator('#lastName')).toHaveCount(0);
      if (optionalFirstName) await page.locator('#firstName').fill(optionalFirstName);
      await page.locator('#email').fill(registrationEmail);
      await page.screenshot({ path: 'test-results/registration-form.png', fullPage: true });
      await page.locator('#kc-register-form [type="submit"]').click();
      const registered = await request.get(
        identityOrigin +
          '/admin/realms/taleshelf/users?exact=true&email=' +
          encodeURIComponent(registrationEmail),
        { headers: await adminHeaders(request) },
      );
      const users = (await registered.json()) as { id: string }[];
      expect(users).toHaveLength(1);
      fixtureSubjects.push(users[0]!.id);
      expect(
        (await page.request.get('/api/auth/session').then((response) => response.json())).user,
      ).toBeNull();
      const mailbox = 'http://localhost:' + (process.env.MAIL_PORT ?? '4182');
      let messageId = '';
      await expect
        .poll(async () => {
          const messages = await (
            await request.get(
              mailbox + '/api/v1/search?query=' + encodeURIComponent('to:' + registrationEmail),
            )
          ).json();
          messageId = messages.messages?.[0]?.ID ?? '';
          return messageId;
        })
        .not.toBe('');
      const message = (await (
        await request.get(mailbox + '/api/v1/message/' + messageId)
      ).json()) as {
        HTML: string;
      };
      const link = /href="([^"]*login-actions\/action-token[^"]*)"/
        .exec(message.HTML)?.[1]
        ?.replaceAll('&amp;', '&');
      expect(link).toBeTruthy();
      expect(message.HTML).toContain('E-Mail-Adresse bestätigen</a>');
      expect(message.HTML).toContain(appOrigin + '/icons/mail-banner.png');
      const verificationContext =
        verification === 'new-browser'
          ? await browser.newContext({ locale: 'de-DE', baseURL: appOrigin })
          : context;
      const verificationPage =
        verification === 'same-tab' ? page : await verificationContext.newPage();
      await verificationPage.goto(link!);
      if (verification === 'new-browser')
        await verificationPage.getByRole('link', { name: 'Weiter', exact: true }).click();
      await verificationPage.locator('#password-new').fill(password);
      await verificationPage.locator('#password-confirm').fill(password);
      if (verification === 'missing-cookie') await context.clearCookies({ name: 'taleshelf_tx' });
      await verificationPage.locator('[type="submit"]').click();
      if (verification === 'new-browser') {
        // Keycloak intentionally ends a verification completed in a different browser.
        // Return to Taleshelf and start a fresh login with the credentials just chosen.
        await expect(verificationPage.locator('main')).toContainText(/aktualisiert|updated/i);
        await verificationPage
          .getByRole('main')
          .getByRole('link', { name: 'Zurück zu Taleshelf', exact: true })
          .click();
        await verificationPage.goto(appOrigin + '/api/auth/login?returnTo=/settings');
        await verificationPage.locator('#username').fill(registrationUsername);
        await verificationPage.locator('#password').fill(password);
        await verificationPage.locator('#kc-login').click();
      }
      if (verification === 'missing-cookie') {
        await expect(verificationPage).toHaveURL(appOrigin + '/auth/continue');
        expect(
          (await verificationPage.request.get('/api/auth/session').then((r) => r.json())).user,
        ).toBeNull();
        await verificationPage
          .getByRole('link', { name: 'Anmeldung fortsetzen', exact: true })
          .click();
      }
      await expect(verificationPage).toHaveURL(appOrigin + '/settings');
      await expect(
        verificationPage.getByRole('heading', { name: 'Dein Profil', exact: true }),
      ).toBeVisible();
      const registeredSession = await (
        await verificationPage.request.get('/api/auth/session')
      ).json();
      expect(registeredSession.user.username).toBe(registrationUsername);
      expect(registeredSession.user.displayName).toBe(optionalFirstName ?? registrationUsername);
      // Keycloak can redirect the original verification tab again after the other tab finished.
      // Replaying that callback must preserve the authenticated account and never reuse its code.
      await verificationPage.goto('/api/auth/callback?code=already-used&state=already-used');
      await expect(verificationPage).toHaveURL(appOrigin + '/settings');
      expect(
        (await verificationPage.request.get('/api/auth/session').then((r) => r.json())).user.id,
      ).toBe(registeredSession.user.id);
      const revoked = await request.post(
        identityOrigin + '/admin/realms/taleshelf/users/' + users[0]!.id + '/logout',
        { headers: await adminHeaders(request) },
      );
      expect(revoked.status()).toBe(204);
      await expect
        .poll(async () => (await verificationPage.request.get('/api/me')).status())
        .toBe(401);
      if (verification === 'new-browser') await verificationContext.close();
    },
  );
}

test('expired browser callbacks offer a fresh login without accepting an unbound code', async ({
  page,
}) => {
  // Keep the production auth/API limits intact when the full suite runs quickly.
  // Registration cases and the remaining scenarios use separate time windows.
  test.setTimeout(120000);
  await new Promise((resolve) => setTimeout(resolve, 61000));
  await page.goto('/api/auth/callback?code=unbound&state=unbound');
  await expect(page).toHaveURL(appOrigin + '/auth/continue');
  await expect(
    page.getByRole('heading', { name: 'Anmeldung fortsetzen', exact: true }),
  ).toBeVisible();
  expect((await page.request.get('/api/auth/session').then((r) => r.json())).user).toBeNull();
  await page.getByRole('link', { name: 'Anmeldung fortsetzen', exact: true }).click();
  await expect(page.locator('#username')).toBeVisible();
  // A fresh transaction still rejects an incorrect state and cannot establish a session.
  await page.goto('/api/auth/callback?error=access_denied&state=incorrect');
  await expect(page).toHaveURL(appOrigin + '/auth/continue');
  expect((await page.request.get('/api/auth/session').then((r) => r.json())).user).toBeNull();
  expect((await page.request.get('/api/auth/callback?code=unbound&state=unbound')).status()).toBe(
    401,
  );
});

test('legacy email login keeps an existing application profile', async ({ page, request }) => {
  const legacyEmail = 'legacy-' + randomBytes(5).toString('hex') + '@example.test';
  const created = await request.post(identityOrigin + '/admin/realms/taleshelf/users', {
    headers: await adminHeaders(request),
    data: {
      username: legacyEmail,
      email: legacyEmail,
      emailVerified: true,
      enabled: true,
      credentials: [{ type: 'password', value: password, temporary: false }],
    },
  });
  expect(created.status()).toBe(201);
  const subject = created.headers().location!.split('/').at(-1)!;
  fixtureSubjects.push(subject);
  async function login() {
    await page.goto('/api/auth/login?returnTo=/settings');
    await page.locator('#username').fill(legacyEmail);
    await page.locator('#password').fill(password);
    await page.locator('#kc-login').click();
    await expect(page).toHaveURL(appOrigin + '/settings');
    await expect(page.getByRole('heading', { name: 'Dein Profil', exact: true })).toBeVisible();
    return (await page.request.get('/api/auth/session')).json();
  }
  const first = await login();
  expect(first.user.username).toMatch(/^viewer_/);
  expect(first.user.displayName).not.toContain('@');
  const saved = await page.request.patch('/api/me', {
    headers: { Origin: appOrigin, 'x-csrf-token': first.csrfToken },
    data: {
      username: first.user.username,
      displayName: 'Legacy fixture',
      bio: '',
      visibility: 'PRIVATE',
    },
  });
  expect(saved.ok()).toBeTruthy();
  await request.post(identityOrigin + '/admin/realms/taleshelf/users/' + subject + '/logout', {
    headers: await adminHeaders(request),
  });
  const next = await login();
  expect(next.user.id).toBe(first.user.id);
  expect(next.user.username).toBe(first.user.username);
  expect(next.user.displayName).toBe('Legacy fixture');
});

test(
  'library drafts, custom fields, centered dialogs and mobile dismissal',
  { tag: '@tmdb' },
  async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
    const browserErrors: string[] = [];
    page.on('pageerror', (error) => browserErrors.push(error.message));
    await page.goto('/api/auth/login?returnTo=/shows');
    await page.locator('#username').fill(email);
    await page.locator('#password').fill(password);
    await page.locator('#kc-login').click();
    await expect(page).toHaveURL(appOrigin + '/shows');
    const catalog = await page.request
      .get('/api/catalog?type=TV&list=popular')
      .then((response) => response.json());
    test.skip(!catalog.configured || !catalog.items.length, 'TMDB is not configured');
    const media = catalog.items[0];
    const session = await page.request.get('/api/auth/session').then((response) => response.json());
    const headers = { Origin: appOrigin, 'x-csrf-token': session.csrfToken };
    expect((await page.request.delete('/api/library/' + media.id, { headers })).ok()).toBeTruthy();
    await page.goto('/shows?list=popular');
    await page
      .getByRole('button', { name: media.title + ' zur Bibliothek hinzufügen', exact: true })
      .click();
    await expect(page.locator('#editor-status')).toHaveText(/Noch kein Status/);
    await page.keyboard.press('Escape');
    expect(
      await page.request.get('/api/library/' + media.id).then((response) => response.json()),
    ).toBeNull();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/media/' + media.id);
    await page.getByRole('button', { name: 'Auf die Liste', exact: true }).click();
    const editor = page.locator('.editor[role="dialog"]');
    await expect(editor.locator('#editor-status')).toHaveText(/Noch kein Status/);
    await expect(
      editor.getByRole('radio', {
        name: session.user.visibility === 'PRIVATE' ? 'Nur ich' : 'Öffentlich',
        exact: true,
      }),
    ).toBeChecked();
    expect(
      await page.request.get('/api/library/' + media.id).then((response) => response.json()),
    ).toBeNull();
    const box = await editor.boundingBox();
    expect(Math.abs(box!.x + box!.width / 2 - 720)).toBeLessThan(2);
    expect(Math.abs(box!.y + box!.height / 2 - 500)).toBeLessThan(2);
    const tracking = await page.request
      .get('/api/tracking/' + media.id)
      .then((response) => response.json());
    if (tracking.seasons.length >= 2) {
      // Season/episode and the running total are two views of the same progress.
      const [first, second] = tracking.seasons;
      const episode = Math.min(3, second.episodes);
      await editor.locator('#editor-season').click();
      await page
        .getByRole('menuitemradio', { name: 'Staffel ' + second.season, exact: true })
        .click();
      // Entering progress without choosing a status means the series is being watched.
      await expect(editor.locator('#editor-status')).toHaveText(/Am Schauen/);
      await expect(editor.getByText('Automatisch gesetzt', { exact: false })).toBeVisible();
      await editor.locator('#editor-episode').fill(String(episode));
      await expect(editor.locator('#editor-progress')).toHaveValue(
        String(first.episodes + episode),
      );
      await editor.locator('#editor-progress').fill(String(first.episodes));
      await expect(editor.locator('#editor-season')).toHaveText(
        new RegExp('Staffel ' + first.season),
      );
      await expect(editor.locator('#editor-episode')).toHaveValue(String(first.episodes));
      await editor.getByRole('button', { name: 'Eine Episode mehr', exact: true }).click();
      await expect(editor.locator('#editor-season')).toHaveText(
        new RegExp('Staffel ' + second.season),
      );
      await expect(editor.locator('#editor-episode')).toHaveValue('1');
      await page.screenshot({
        path: 'test-results/editor-progress-desktop.png',
        animations: 'disabled',
      });
      // Back to zero restores the status that was there before.
      await editor.locator('#editor-progress').fill('0');
      await expect(editor.locator('#editor-status')).toHaveText(/Noch kein Status/);
    }
    // A mis-click on "completed" fills an end date and full progress; choosing again undoes both.
    await editor.locator('#editor-status').click();
    await page.getByRole('menuitemradio', { name: 'Abgeschlossen', exact: true }).click();
    await expect(editor.locator('#editor-end')).not.toHaveText(/Datum auswählen/);
    if (tracking.progress.total)
      await expect(editor.locator('#editor-progress')).toHaveValue(String(tracking.progress.total));
    await editor.locator('#editor-status').click();
    await page.getByRole('menuitemradio', { name: 'Am Schauen', exact: true }).click();
    await expect(editor.locator('#editor-end')).toHaveText(/Datum auswählen/);
    await expect(editor.locator('#editor-progress')).toHaveValue('0');
    await editor.locator('#editor-start').click();
    await expect(page.locator('.calendar-popover')).toBeVisible();
    await page.screenshot({
      path: 'test-results/editor-calendar-desktop.png',
      animations: 'disabled',
    });
    await page
      .locator('.calendar-popover')
      .getByRole('button', { name: 'Jahr', exact: true })
      .click();
    await page.getByRole('menuitemradio', { name: '2025', exact: true }).click();
    await page
      .locator('.calendar-popover')
      .getByRole('button', { name: 'Heute', exact: true })
      .click();
    await editor
      .getByRole('radiogroup', { name: 'Sichtbarkeit' })
      .getByLabel('Nur Freunde', { exact: true })
      .check();
    await editor.getByRole('button', { name: 'Abbrechen', exact: true }).click();
    expect(
      await page.request.get('/api/library/' + media.id).then((response) => response.json()),
    ).toBeNull();
    await page.getByRole('button', { name: 'Helles Design aktivieren', exact: true }).click();
    await page.getByRole('button', { name: 'Auf die Liste', exact: true }).click();
    await expect(editor.locator('#editor-status')).toHaveText(/Noch kein Status/);
    await page.screenshot({
      path: 'test-results/editor-desktop-light.png',
      animations: 'disabled',
    });
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByRole('button', { name: 'Dunkles Design aktivieren', exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Auf die Liste', exact: true }).click();
    await expect(editor.locator('#editor-status')).toHaveText(/Noch kein Status/);
    const handle = editor.locator('.dialog-handle');
    await expect(handle).toBeVisible();
    const grip = await handle.boundingBox();
    await page.mouse.move(grip!.x + grip!.width / 2, grip!.y + grip!.height / 2);
    await page.mouse.down();
    await page.mouse.move(grip!.x + grip!.width / 2, grip!.y + 145, { steps: 10 });
    await page.mouse.up();
    await expect(editor).toBeHidden();
    expect(
      await page.request.get('/api/library/' + media.id).then((response) => response.json()),
    ).toBeNull();
    await page.getByRole('button', { name: 'Auf die Liste', exact: true }).click();
    await editor.locator('#editor-status').click();
    await page.getByRole('menuitemradio', { name: 'Geplant', exact: true }).click();
    await page.screenshot({ path: 'test-results/editor-mobile-top.png', animations: 'disabled' });
    await editor
      .getByRole('radiogroup', { name: 'Sichtbarkeit' })
      .getByLabel('Nur ich', { exact: true })
      .check();
    await editor.locator('#editor-notes').fill('Privater Entwurf');
    await page.screenshot({ path: 'test-results/editor-mobile.png', animations: 'disabled' });
    expect(await editor.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
    await editor
      .locator('.editor-footer')
      .getByRole('button', { name: 'Speichern', exact: true })
      .click();
    await expect(editor).toBeHidden();
    const entry = await page.request
      .get('/api/library/' + media.id)
      .then((response) => response.json());
    expect(entry).toMatchObject({
      status: 'PLANNING',
      visibility: 'PRIVATE',
      notes: 'Privater Entwurf',
    });
    await page.goto('/settings?section=privacy');
    await expect(page.getByRole('heading', { name: 'Privatsphäre', exact: true })).toBeVisible();
    await page.screenshot({
      path: 'test-results/privacy-mobile.png',
      fullPage: true,
      animations: 'disabled',
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({
      path: 'test-results/privacy-desktop.png',
      fullPage: true,
      animations: 'disabled',
    });
    await page.goto('/settings?section=lists');
    await page.getByRole('switch', { name: 'Mit + direkt als Geplant speichern' }).check();
    await expect
      .poll(
        async () =>
          (await page.request.get('/api/auth/session').then((response) => response.json())).user
            .quickAdd,
      )
      .toBe(true);
    expect((await page.request.delete('/api/library/' + media.id, { headers })).ok()).toBeTruthy();
    await page.goto('/media/' + media.id);
    await page.getByRole('button', { name: 'Auf die Liste', exact: true }).click();
    await expect(page.locator('.detail-primary', { hasText: 'Geplant' })).toBeVisible();
    await expect(editor).toBeHidden();
    expect(
      (
        await page.request.patch('/api/me/preferences', { headers, data: { quickAdd: false } })
      ).ok(),
    ).toBeTruthy();
    expect(browserErrors).toEqual([]);
  },
);

test(
  'entered rewatches add catch-up watch time and finished rewatches count',
  { tag: '@tmdb' },
  async ({ page }) => {
    test.setTimeout(120000);
    await page.goto('/api/auth/login?returnTo=/shows');
    await page.locator('#username').fill(email);
    await page.locator('#password').fill(password);
    await page.locator('#kc-login').click();
    await expect(page).toHaveURL(appOrigin + '/shows');
    const catalog = await page.request
      .get('/api/catalog?type=TV&list=top_rated')
      .then((response) => response.json());
    test.skip(!catalog.configured || !catalog.items.length, 'TMDB is not configured');
    const session = await page.request.get('/api/auth/session').then((response) => response.json());
    const headers = { Origin: appOrigin, 'x-csrf-token': session.csrfToken };
    const media = catalog.items[catalog.items.length - 1];
    await page.request.delete('/api/library/' + media.id, { headers });
    const json = (response: { json: () => Promise<unknown> }) =>
      response.json() as Promise<{ watchMinutes: number; rewatchCount: number }>;
    const minutes = () => page.request.get('/api/library/stats?type=TV').then(json);
    const before = (await minutes()).watchMinutes;
    const saved = await page.request.put('/api/library/' + media.id, {
      headers,
      data: { status: 'COMPLETED', visibility: 'PRIVATE' },
    });
    expect(saved.ok()).toBeTruthy();
    expect((await saved.json()).rewatchCount).toBe(0);
    const once = (await minutes()).watchMinutes - before;
    expect(once).toBeGreaterThan(0);
    const rewatched = await page.request.post('/api/tracking/' + media.id + '/rewatches', {
      headers,
      data: { count: 2, idempotencyKey: 'e2e-rewatch-' + randomBytes(6).toString('hex') },
    });
    expect(rewatched.ok()).toBeTruthy();
    expect((await page.request.get('/api/library/' + media.id).then(json)).rewatchCount).toBe(2);
    expect((await minutes()).watchMinutes - before).toBe(once * 3);
    // Lowering removes entered rewatches again.
    await page.request.post('/api/tracking/' + media.id + '/rewatches', {
      headers,
      data: { count: 1, idempotencyKey: 'e2e-rewatch-' + randomBytes(6).toString('hex') },
    });
    expect((await minutes()).watchMinutes - before).toBe(once * 2);
    // Starting and finishing a rewatch counts it.
    expect(
      (
        await page.request.post('/api/tracking/' + media.id + '/rewatch', { headers, data: {} })
      ).ok(),
    ).toBeTruthy();
    await page.request.patch('/api/library/' + media.id, {
      headers,
      data: { status: 'COMPLETED' },
    });
    expect((await page.request.get('/api/library/' + media.id).then(json)).rewatchCount).toBe(2);
    expect((await minutes()).watchMinutes - before).toBe(once * 3);
    await page.goto('/media/' + media.id);
    await page.locator('.detail-actions .detail-primary').click();
    const editor = page.locator('.editor[role="dialog"]');
    await expect(editor.locator('#editor-rewatches')).toHaveValue('2');
    await page.screenshot({ path: 'test-results/editor-rewatches.png', animations: 'disabled' });
    await page.keyboard.press('Escape');
    // The library shows the rewatch count; profile tiles separate views from distinct episodes.
    await page.goto('/library');
    await expect(page.getByLabel('2 Rewatches', { exact: true }).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/library-rewatches.png', animations: 'disabled' });
    await page.goto('/u/' + session.user.username + '/stats');
    await expect(page.locator('.kpi-sub').first()).toContainText('verschieden');
    const recalculated = await page.request.post('/api/tracking/recalculate', {
      headers,
      data: {},
    });
    expect(recalculated.ok()).toBeTruthy();
    expect(await recalculated.json()).toMatchObject({ updated: expect.any(Number) });
    await page.goto('/settings?section=data');
    await page.getByRole('button', { name: 'Watchtime neu berechnen', exact: true }).click();
    await expect(
      page.locator('#stats-title ~ * [role="status"], .settings-section [role="status"]').first(),
    ).toBeVisible();
    await page.request.delete('/api/library/' + media.id, { headers });
  },
);
test(
  'section privacy and title visibility enforce accepted friendships across all public APIs',
  { tag: '@tmdb' },
  async ({ page, browser, request }) => {
    await page.goto('/api/auth/login?returnTo=/settings');
    await page.locator('#username').fill(email);
    await page.locator('#password').fill(password);
    await page.locator('#kc-login').click();
    await expect(page).toHaveURL(appOrigin + '/settings');
    const owner = await page.request.get('/api/auth/session').then((response) => response.json());
    const headers = { Origin: appOrigin, 'x-csrf-token': owner.csrfToken };
    const path = '/api/users/' + owner.user.username;
    expect(
      (
        await page.request.patch('/api/me/preferences', {
          headers,
          data: {
            privacy: { ...publicPrivacy, stats: 'FOLLOWERS', social: 'PRIVATE' },
            visibility: 'PUBLIC',
          },
        })
      ).ok(),
    ).toBeTruthy();
    const catalog = await page.request
      .get('/api/catalog?type=MOVIE&list=popular')
      .then((response) => response.json());
    test.skip(!catalog.configured || catalog.items.length < 6, 'TMDB is not configured');
    const titles = catalog.items.slice(3, 6);
    for (const [index, visibility] of ['PUBLIC', 'FOLLOWERS', 'PRIVATE'].entries()) {
      expect(
        (
          await page.request.put('/api/library/' + titles[index].id, {
            headers,
            data: { status: 'COMPLETED', visibility, favorite: true, notes: 'NEVER SHARE THIS' },
          })
        ).ok(),
      ).toBeTruthy();
    }
    const list = await page.request
      .post('/api/lists', { headers, data: { name: 'Privacy E2E' } })
      .then((response) => response.json());
    for (const title of titles)
      expect(
        (await page.request.put('/api/lists/' + list.id + '/items/' + title.id, { headers })).ok(),
      ).toBeTruthy();
    const publicList = await request
      .get(path + '/lists/' + list.id)
      .then((response) => response.json());
    expect(publicList.items.map((item: { media: { id: string } }) => item.media.id)).toEqual([
      titles[0].id,
    ]);
    expect(publicList.count).toBe(1);
    const publicLibrary = await request.get(path + '/library').then((response) => response.json());
    expect(JSON.stringify(publicLibrary)).not.toContain('NEVER SHARE THIS');
    expect(
      publicLibrary.items.some(
        (item: { mediaId: string }) =>
          item.mediaId === titles[1].id || item.mediaId === titles[2].id,
      ),
    ).toBe(false);
    expect((await request.get(path + '/stats')).status()).toBe(403);
    expect((await request.get(path + '/followers')).status()).toBe(403);
    const friendName = 'friend_' + randomBytes(5).toString('hex');
    const created = await request.post(identityOrigin + '/admin/realms/taleshelf/users', {
      headers: await adminHeaders(request),
      data: {
        username: friendName,
        email: friendName + '@example.test',
        emailVerified: true,
        enabled: true,
        credentials: [{ type: 'password', value: password, temporary: false }],
      },
    });
    expect(created.status()).toBe(201);
    fixtureSubjects.push(created.headers().location!.split('/').at(-1)!);
    const friendContext = await browser.newContext({ baseURL: appOrigin, locale: 'de-DE' });
    try {
      const friendPage = await friendContext.newPage();
      await friendPage.goto('/api/auth/login?returnTo=/settings');
      await friendPage.locator('#username').fill(friendName);
      await friendPage.locator('#password').fill(password);
      await friendPage.locator('#kc-login').click();
      await expect(friendPage).toHaveURL(appOrigin + '/settings');
      const friend = await friendPage.request
        .get('/api/auth/session')
        .then((response) => response.json());
      const friendHeaders = { Origin: appOrigin, 'x-csrf-token': friend.csrfToken };
      expect(
        (await friendPage.request.put(path + '/follow', { headers: friendHeaders })).ok(),
      ).toBeTruthy();
      expect((await friendPage.request.get(path + '/stats')).status()).toBe(403);
      expect(
        (await friendPage.request.put(path + '/friendship', { headers: friendHeaders })).ok(),
      ).toBeTruthy();
      expect((await friendPage.request.get(path + '/stats')).status()).toBe(403);
      expect(
        (await friendPage.request.patch(path + '/friendship', { headers: friendHeaders })).status(),
      ).toBe(404);
      await page.goto('/settings?section=privacy');
      await expect(page.getByText(friendName, { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Annehmen', exact: true }).click();
      await expect
        .poll(
          async () =>
            (await friendPage.request.get(path).then((response) => response.json())).relation
              .friendship,
        )
        .toBe('FRIENDS');
      expect((await friendPage.request.get(path + '/stats')).ok()).toBeTruthy();
      const friendLibrary = await friendPage.request
        .get(path + '/library')
        .then((response) => response.json());
      expect(
        friendLibrary.items.some((item: { mediaId: string }) => item.mediaId === titles[1].id),
      ).toBe(true);
      expect(
        friendLibrary.items.some((item: { mediaId: string }) => item.mediaId === titles[2].id),
      ).toBe(false);
      const friendList = await friendPage.request
        .get(path + '/lists/' + list.id)
        .then((response) => response.json());
      expect(friendList.count).toBe(2);
      expect(
        (await page.request.delete('/api/library/' + titles[2].id, { headers })).ok(),
      ).toBeTruthy();
      const afterRemoval = await friendPage.request
        .get(path + '/lists/' + list.id)
        .then((response) => response.json());
      expect(afterRemoval.count).toBe(2);
      expect(
        afterRemoval.items.some(
          (item: { media: { id: string } }) => item.media.id === titles[2].id,
        ),
      ).toBe(false);
      expect(
        (
          await page.request.patch('/api/me/preferences', {
            headers,
            data: { visibility: 'FOLLOWERS' },
          })
        ).ok(),
      ).toBeTruthy();
      const restrictedProfile = await request.get(path).then((response) => response.json());
      expect(Object.values(restrictedProfile.access).every((value) => value === false)).toBe(true);
      expect(restrictedProfile.bio).toBe('');
      expect((await request.get(path + '/library')).status()).toBe(404);
      expect((await friendPage.request.get(path + '/library')).ok()).toBeTruthy();
      const feed = await friendPage.request
        .get(path + '/activity')
        .then((response) => response.json());
      expect(
        feed.items.some((item: { media: { id: string } }) => item.media.id === titles[2].id),
      ).toBe(false);
      expect(
        (
          await page.request.patch('/api/me/preferences', {
            headers,
            data: {
              privacy: {
                ...publicPrivacy,
                library: 'PRIVATE',
                activity: 'PRIVATE',
                stats: 'PRIVATE',
                favorites: 'PRIVATE',
              },
            },
          })
        ).ok(),
      ).toBeTruthy();
      expect((await friendPage.request.get(path + '/library')).status()).toBe(403);
      expect((await friendPage.request.get(path + '/library?favorite=true')).status()).toBe(403);
      expect((await friendPage.request.get(path + '/stats')).status()).toBe(403);
      const hiddenFeed = await friendPage.request
        .get('/api/activity?scope=global')
        .then((response) => response.json());
      expect(
        hiddenFeed.items.some(
          (item: { user: { username: string } }) => item.user.username === owner.user.username,
        ),
      ).toBe(false);
      const redactedList = await friendPage.request
        .get(path + '/lists/' + list.id)
        .then((response) => response.json());
      expect(redactedList.items.every((item: { entry: unknown }) => item.entry === null)).toBe(
        true,
      );
      await friendPage.goto('/u/' + owner.user.username + '/stats');
      await expect(
        friendPage.getByRole('heading', { name: 'Dieser Bereich ist geschützt' }),
      ).toBeVisible();
      await friendPage.screenshot({
        path: 'test-results/profile-locked.png',
        fullPage: true,
        animations: 'disabled',
      });
      expect(
        (await page.request.put('/api/users/' + friendName + '/block', { headers })).ok(),
      ).toBeTruthy();
      expect((await friendPage.request.get(path)).status()).toBe(404);
      expect(
        (await friendPage.request.put(path + '/friendship', { headers: friendHeaders })).status(),
      ).toBe(404);
      const connections = await page.request
        .get('/api/me/friends')
        .then((response) => response.json());
      expect(
        connections.items.some(
          (item: { user: { username: string } }) => item.user.username === friendName,
        ),
      ).toBe(false);
    } finally {
      await friendContext.close();
      await page.request.patch('/api/me/preferences', {
        headers,
        data: { privacy: publicPrivacy, visibility: 'PUBLIC' },
      });
    }
  },
);

test(
  'own favourites can be reordered by keyboard and drag and keep that order',
  { tag: '@tmdb' },
  async ({ page }) => {
    await page.goto('/api/auth/login?returnTo=/settings');
    await page.locator('#username').fill(email);
    await page.locator('#password').fill(password);
    await page.locator('#kc-login').click();
    await expect(page).toHaveURL(appOrigin + '/settings');
    const session = await page.request.get('/api/auth/session').then((response) => response.json());
    const headers = { Origin: appOrigin, 'x-csrf-token': session.csrfToken };
    const catalog = await page.request
      .get('/api/catalog?type=MOVIE&list=popular')
      .then((response) => response.json());
    test.skip(!catalog.configured || catalog.items.length < 10, 'TMDB is not configured');
    const titles: { id: string; title: string }[] = catalog.items.slice(7, 10);
    for (const title of titles)
      expect(
        (
          await page.request.patch('/api/library/' + title.id, {
            headers,
            data: { favorite: true },
          })
        ).ok(),
      ).toBeTruthy();
    const ids = titles.map((title) => title.id);
    // Order of the three fixture titles as the public profile API returns it.
    const order = async () => {
      const result = await page.request
        .get(
          '/api/users/' +
            session.user.username +
            '/library?favorite=true&type=MOVIE&sort=favorite&pageSize=200',
        )
        .then((response) => response.json());
      return (result.items as { mediaId: string }[])
        .map((entry) => entry.mediaId)
        .filter((id) => ids.includes(id));
    };
    try {
      expect(
        (await page.request.put('/api/favorites/order', { data: { items: [] } })).status(),
      ).toBe(403);
      // Over the profile, so that "back" is a page of the app.
      await page.goto('/u/' + session.user.username);
      await page.locator('.profile-tabs a[href$="/favorites"]').click();
      await page.getByRole('button', { name: 'Favoriten bearbeiten' }).click();
      const [first, second, third] = await order();
      const byId = (id: string) => titles.find((title) => title.id === id)!.title;
      const handle = (id: string) => page.getByRole('button', { name: byId(id) + ' verschieben' });

      const bar = page.getByRole('region', { name: 'Nicht gespeichert' });
      const dialog = page.getByRole('dialog', { name: 'Änderungen verwerfen?' });
      let writes = 0;
      page.on('request', (request) => {
        if (request.method() !== 'GET' && request.url().includes('/api/')) writes++;
      });

      // Keyboard: the first title jumps to the end of the section, as a draft only.
      await expect(bar).toHaveCount(0);
      await handle(first!).focus();
      await page.keyboard.press('End');
      await expect(handle(first!)).toBeFocused();
      await expect(bar).toContainText('Filme');
      await page.screenshot({ path: 'test-results/favorites-draft.png' });
      await page.setViewportSize({ width: 393, height: 852 });
      await page.screenshot({ path: 'test-results/favorites-draft-phone.png' });
      await page.setViewportSize({ width: 1280, height: 720 });
      expect(await order()).toEqual([first, second, third]);

      // Leaving asks first: by link, with the browser's back button and with "Cancel".
      for (const leave of [
        () => page.locator('.profile-tabs a').first().click(),
        () => page.evaluate(() => history.back()),
        () => page.getByRole('button', { name: 'Abbrechen', exact: true }).click(),
      ]) {
        await leave();
        await expect(dialog).toBeVisible();
        await dialog.getByRole('button', { name: 'Weiter bearbeiten' }).click();
        await expect(dialog).toHaveCount(0);
        await expect(page).toHaveURL(/\/favorites$/);
        await expect(bar).toBeVisible();
      }

      // Reset brings back the saved order, also of removed titles, and the edit mode stays.
      await page
        .getByRole('button', { name: byId(second!) + ' aus den Favoriten entfernen', exact: true })
        .click();
      await expect(handle(second!)).toHaveCount(0);
      await bar.getByRole('button', { name: 'Zurücksetzen' }).click();
      await expect(bar).toHaveCount(0);
      await expect(handle(second!)).toBeVisible();
      expect(writes).toBe(0);

      // Moving back to the saved place leaves nothing to save.
      await handle(first!).focus();
      await page.keyboard.press('ArrowRight');
      await expect(bar).toBeVisible();
      await page.keyboard.press('ArrowLeft');
      await expect(bar).toHaveCount(0);

      await page.keyboard.press('End');
      await bar.getByRole('button', { name: 'Speichern' }).click();
      await expect(page.getByText('Favoriten gespeichert')).toBeVisible();
      await expect(bar).toHaveCount(0);
      expect(writes).toBe(1);
      expect(await order()).toEqual([second, third, first]);
      await page.getByRole('button', { name: 'Favoriten bearbeiten' }).click();

      // Mouse: drag it back onto the slot of the (now) first fixture title.
      const tile = (id: string) => page.locator('.sort-item', { has: handle(id) });
      await tile(second!).scrollIntoViewIfNeeded();
      const from = (await tile(first!).boundingBox())!;
      const to = (await tile(second!).boundingBox())!;
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
      await expect(page.locator('.sort-ghost')).toBeVisible();
      await page.screenshot({ path: 'test-results/favorites-arrange.png' });
      await page.mouse.up();
      await expect(page.locator('.sort-ghost')).toHaveCount(0);
      expect(await order()).toEqual([second, third, first]);
      await bar.getByRole('button', { name: 'Speichern' }).click();
      await expect.poll(order).toEqual([first, second, third]);
      await expect(page.getByRole('button', { name: 'Favoriten bearbeiten' })).toBeVisible();
      await page.reload();
      await expect(page.getByRole('heading', { name: /Filme/ })).toBeVisible();
      await expect.poll(order).toEqual([first, second, third]);
    } finally {
      for (const id of ids) await page.request.delete('/api/library/' + id, { headers });
    }
  },
);
test('friend requests notify in the bell, by e-mail when chosen, and can be declined quietly', async ({
  browser,
  request,
}) => {
  test.setTimeout(180000);
  const mailbox = 'http://localhost:' + (process.env.MAIL_PORT ?? '4182');
  async function member(prefix: string) {
    const name = prefix + randomBytes(5).toString('hex');
    const address = name + '@example.test';
    const created = await request.post(identityOrigin + '/admin/realms/taleshelf/users', {
      headers: await adminHeaders(request),
      data: {
        username: name,
        email: address,
        emailVerified: true,
        enabled: true,
        credentials: [{ type: 'password', value: password, temporary: false }],
      },
    });
    expect(created.status()).toBe(201);
    fixtureSubjects.push(created.headers().location!.split('/').at(-1)!);
    const context = await browser.newContext({ baseURL: appOrigin, locale: 'de-DE' });
    const page = await context.newPage();
    const login = await page.goto('/api/auth/login?returnTo=/settings');
    // A long suite can exhaust the shared address's authentication budget. Respect the
    // server's retry window instead of waiting for a form on the 429 error page.
    if (login?.status() === 429) {
      const seconds = Math.min(120, Math.max(1, Number(login.headers()['retry-after']) || 60));
      await new Promise((resolve) => setTimeout(resolve, (seconds + 1) * 1000));
      await page.goto('/api/auth/login?returnTo=/settings');
    }
    await page.locator('#username').fill(name);
    await page.locator('#password').fill(password);
    const callbackResponse = page.waitForResponse((response) =>
      response.url().startsWith(appOrigin + '/api/auth/callback?'),
    );
    await page.locator('#kc-login').click();
    const callback = await callbackResponse;
    if (callback.status() === 429) {
      const seconds = Math.min(120, Math.max(1, Number(callback.headers()['retry-after']) || 60));
      await new Promise((resolve) => setTimeout(resolve, (seconds + 1) * 1000));
      // The IdP session already exists. Start fresh state/nonce/PKCE after the rate window;
      // never replay the callback's code or weaken the application's authentication budget.
      await page.goto('/api/auth/login?returnTo=/settings');
    }
    await expect(page).toHaveURL(appOrigin + '/settings');
    const session = await page.request.get('/api/auth/session').then((r) => r.json());
    const headers = { Origin: appOrigin, 'x-csrf-token': session.csrfToken as string };
    return { context, page, headers, address, handle: session.user.username as string };
  }
  const anna = await member('notif_a_');
  const ben = await member('notif_b_');
  const cleo = await member('notif_c_');
  try {
    await Promise.all([anna, ben, cleo].map(publishFixtureProfile));
    const user = (handle: string) => '/api/users/' + handle;
    const count = (who: typeof anna) =>
      who.page.request.get('/api/me/notifications/count').then((r) => r.json());

    // Ben wants follower e-mails; Anna follows and sends a friend request.
    const settings = await ben.page.request
      .get('/api/me/notifications/settings')
      .then((r) => r.json());
    expect(settings.settings.FOLLOW).toEqual({ app: true, email: false });
    expect(settings.email).toMatch(/^no\*\*\*@example\.test$/);
    expect(
      (
        await ben.page.request.put('/api/me/notifications/settings', {
          headers: ben.headers,
          data: { ...settings.settings, FOLLOW: { app: true, email: true } },
        })
      ).ok(),
    ).toBeTruthy();
    expect(
      (
        await ben.page.request.put('/api/me/notifications/settings', {
          headers: ben.headers,
          data: { FOLLOW: { app: true, email: true, sms: true } },
        })
      ).status(),
    ).toBe(400);
    expect(
      (await anna.page.request.put(user(ben.handle) + '/follow', { headers: anna.headers })).ok(),
    ).toBeTruthy();
    expect(
      (
        await anna.page.request.put(user(ben.handle) + '/friendship', { headers: anna.headers })
      ).status(),
    ).toBe(204);
    // Following again does not notify twice.
    await anna.page.request.delete(user(ben.handle) + '/follow', { headers: anna.headers });
    await anna.page.request.put(user(ben.handle) + '/follow', { headers: anna.headers });
    expect(await count(ben)).toEqual({ unread: 2, requests: 1 });
    await expect
      .poll(async () => {
        const found = await (
          await request.get(
            mailbox + '/api/v1/search?query=' + encodeURIComponent('to:' + ben.address),
          )
        ).json();
        return (found.messages ?? []).map((message: { Subject: string }) => message.Subject);
      })
      .toEqual([expect.stringContaining('folgt dir jetzt')]);

    // Ben answers from the bell.
    await ben.page.goto('/');
    const bell = ben.page.getByRole('button', { name: /Benachrichtigungen öffnen/ });
    await expect(bell).toContainText('2');
    await bell.click();
    const panel = ben.page.getByRole('dialog', { name: 'Benachrichtigungen' });
    await expect(panel.getByText('möchte mit dir befreundet sein')).toBeVisible();
    await expect(panel.getByText('folgt dir jetzt')).toBeVisible();
    await panel.getByRole('button', { name: 'Annehmen' }).click();
    await expect(panel.getByText('Ihr seid jetzt befreundet')).toBeVisible();
    await ben.page.keyboard.press('Escape');
    await expect.poll(() => count(ben)).toEqual({ unread: 0, requests: 0 });

    const annaSees = await anna.page.request.get(user(ben.handle)).then((r) => r.json());
    expect(annaSees.relation.friendship).toBe('FRIENDS');
    expect(annaSees.friends).toBe(1);
    const annaFeed = await anna.page.request.get('/api/me/notifications').then((r) => r.json());
    expect(annaFeed.items.map((item: { type: string }) => item.type)).toEqual(['FRIEND_ACCEPTED']);
    const benFriends = await anna.page.request
      .get(user(ben.handle) + '/friends')
      .then((r) => r.json());
    expect(benFriends.items.map((item: { username: string }) => item.username)).toEqual([
      anna.handle,
    ]);

    // Cleo's request is declined quietly: she still sees it as sent and cannot re-notify.
    await cleo.page.request.put(user(ben.handle) + '/friendship', { headers: cleo.headers });
    expect((await count(ben)).requests).toBe(1);
    await ben.page.request.delete(user(cleo.handle) + '/friendship', { headers: ben.headers });
    expect(await count(ben)).toEqual({ unread: 0, requests: 0 });
    expect(
      (await cleo.page.request.get(user(ben.handle)).then((r) => r.json())).relation.friendship,
    ).toBe('OUTGOING');
    expect(
      (await ben.page.request.get(user(cleo.handle)).then((r) => r.json())).relation.friendship,
    ).toBe('NONE');
    await cleo.page.request.put(user(ben.handle) + '/friendship', { headers: cleo.headers });
    expect((await count(ben)).requests).toBe(0);
    // Asking back after declining means yes.
    await ben.page.request.put(user(cleo.handle) + '/friendship', { headers: ben.headers });
    expect(
      (await cleo.page.request.get(user(ben.handle)).then((r) => r.json())).relation.friendship,
    ).toBe('FRIENDS');

    // Blocking removes what the two sent each other.
    await ben.page.request.put(user(anna.handle) + '/block', { headers: ben.headers });
    const afterBlock = await ben.page.request.get('/api/me/notifications').then((r) => r.json());
    expect(
      afterBlock.items.some(
        (item: { actor: { username: string } }) => item.actor.username === anna.handle,
      ),
    ).toBe(false);
    expect((await request.get('/api/me/notifications')).status()).toBe(401);
    expect((await ben.page.request.post('/api/me/notifications/read', { data: {} })).status()).toBe(
      403,
    );
  } finally {
    await request.delete(
      mailbox + '/api/v1/search?query=' + encodeURIComponent('to:' + ben.address),
    );
    await Promise.all([anna.context.close(), ben.context.close(), cleo.context.close()]);
  }
});
