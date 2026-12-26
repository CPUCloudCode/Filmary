import { test, expect } from './fixtures';

test('site statistics and public rankings render the nightly snapshot and switch views', async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });

  await page.goto('/site-stats');
  await expect(
    page.getByRole('heading', { name: 'Taleshelf in Zahlen', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.stats-freshness')).toContainText('nächste Aktualisierung');
  await expect(page.locator('.site-figures').first().locator('.site-figure')).toHaveCount(4);

  // What members build together, with the numbers of the snapshot and ways to the areas.
  const { community } = await request.get('/api/site-stats').then((r) => r.json());
  const together = page.getByRole('region', { name: 'Gemeinsam entstanden' });
  await expect(together.locator('.site-figure-label')).toHaveText([
    'Listen',
    'Sichtungsrouten',
    'Watch-Abende',
    'Watch Circles',
    'Communities',
    'Beiträge',
    'Kommentare',
    'Rezensionen',
  ]);
  await expect(together.locator('.site-figure-value').first()).toHaveText(
    community.totals.lists.toLocaleString('de-DE'),
  );
  // Every figure shows its course; range and view work as in the activity chart. The official
  // communities always exist, everything else may still be at zero.
  const channels = together.getByRole('button', { name: /^Communities/ });
  await channels.click();
  await expect(channels).toHaveAttribute('aria-pressed', 'true');
  await expect(together.getByRole('heading', { name: 'Communities' })).toBeVisible();
  await expect(together.locator('.activity-total strong')).toHaveText(
    community.totals.communities.toLocaleString('de-DE'),
  );
  await expect(together.locator('.line-point')).toHaveCount(30);
  await together.getByRole('button', { name: '12 Monate', exact: true }).click();
  await together.getByRole('button', { name: 'Neu', exact: true }).click();
  await expect(together.locator('.bar-col')).toHaveCount(12);
  await together.getByRole('button', { name: /^Sichtungsrouten/ }).click();
  await expect(together.getByRole('link', { name: 'Zum Bereich' })).toHaveAttribute(
    'href',
    '/routes',
  );
  if (!community.totals.routes)
    await expect(together.getByText('Hier gibt es noch nichts zu zeigen.')).toBeVisible();

  // Switch metric and period of the activity chart: every metric starts as the running total.
  const activity = page.getByRole('region', { name: 'Aktivität' });
  const year = activity.getByRole('button', { name: '12 Monate', exact: true });
  await year.click();
  await expect(year).toHaveAttribute('aria-pressed', 'true');
  await expect(activity.locator('.line-chart .line-point')).toHaveCount(12);
  await expect(activity.locator('.activity-total')).toContainText('Sichtungen insgesamt');
  const hours = activity.getByRole('button', { name: 'Stunden', exact: true });
  await hours.click();
  await expect(hours).toHaveAttribute('aria-pressed', 'true');
  await expect(activity.locator('.activity-total')).toContainText('Stunden insgesamt geschaut');

  // "Neu" shows what was added per period as bars, for whichever metric is selected.
  await activity.getByRole('button', { name: 'Neu', exact: true }).click();
  await expect(activity.locator('.activity-total')).toContainText('in den letzten 12 Monaten');
  await expect(activity.locator('.activity-chart .bar-col')).toHaveCount(12);
  await activity.getByRole('button', { name: 'Mitglieder', exact: true }).click();
  await expect(activity.locator('.activity-total')).toContainText('neue Mitglieder');
  await activity.getByRole('button', { name: 'Gesamt', exact: true }).click();
  await expect(activity.locator('.activity-total')).toContainText('Mitglieder insgesamt');
  await expect(activity.locator('.line-chart .line-point')).toHaveCount(12);

  // From the leaders preview to the full rankings.
  await page.locator('#site-leaders-title + a').click();
  await expect(page).toHaveURL(/\/rankings$/);
  await expect(page.getByRole('heading', { name: 'Rangliste', exact: true })).toBeVisible();
  await expect(page.locator('.rank-tab')).toHaveCount(7);
  const leaders = await request.get('/api/rankings?category=watchTime').then((r) => r.json());
  await expect(page.locator('.rank-podium .podium-spot')).toHaveCount(
    Math.min(3, leaders.items.length),
  );

  // Switch the discipline; the podium follows.
  await page.locator('.rank-tab').filter({ hasText: 'Episoden' }).click();
  await expect(page).toHaveURL(/\/rankings\?category=episodes$/);
  await expect(page.locator('.rank-tab[aria-current="page"]')).toContainText('Episoden');
  const episodes = await request.get('/api/rankings?category=episodes').then((r) => r.json());
  if (episodes.items.length)
    await expect(page.locator('.rank-podium .podium-spot').first()).toContainText(
      '@' + episodes.items[0].user.username,
    );
  else await expect(page.locator('.rank-podium .podium-spot')).toHaveCount(0);

  expect(errors).toEqual([]);
});

test(
  'film and series rankings, Taleshelf discovery sources and the community guidelines',
  { tag: '@tmdb' },
  async ({ page, request }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize({ width: 1440, height: 1000 });

    await page.goto('/rankings');
    // Member rankings explain that rewatches do not count (behind the info button).
    await page.getByRole('button', { name: 'Wie gezählt wird', exact: true }).click();
    await expect(page.locator('.info-pop')).toContainText(
      'Rewatches zählen in den Ranglisten nicht',
    );
    await page.screenshot({ path: 'test-results/rankings-note.png', animations: 'disabled' });
    await page.locator('.rank-kinds a').filter({ hasText: 'Filme' }).click();
    await expect(page).toHaveURL(/\/rankings\?kind=movies$/);
    await expect(page.locator('.stats-freshness')).toContainText('stündlich');
    await expect(page.locator('.rank-tab')).toHaveCount(4);
    await page.locator('.rank-tab').filter({ hasText: 'Beste Wertung' }).click();
    await expect(page).toHaveURL(/kind=movies&category=score/);
    await expect(page.locator('.rank-tab[aria-current="page"]')).toContainText('Beste Wertung');

    const titles = await (
      await request.get('/api/rankings/titles?type=TV&category=watched')
    ).json();
    expect(titles).toMatchObject({ type: 'TV', category: 'watched', page: 1 });
    expect((await request.get('/api/rankings/titles?type=PERSON')).status()).toBe(400);
    // Taleshelf-only sorts need a Taleshelf source; unsupported filters are reported, not hidden.
    expect((await request.get('/api/catalog?type=MOVIE&sort=watched')).status()).toBe(400);
    const local = await (
      await request.get('/api/catalog?type=MOVIE&source=combined&sort=rating&providers=8')
    ).json();
    expect(local.ignoredFilters).toEqual(['providers']);

    await page.goto('/movies');
    await page.locator('.catalog-source button').filter({ hasText: 'Taleshelf' }).click();
    await expect(page).toHaveURL(/source=taleshelf/);
    await expect(page.locator('.catalog-source-hint')).toContainText(
      'öffentlichen Taleshelf-Bibliotheken',
    );
    await expect(page.locator('#search-sort')).toContainText('Im Trend auf Taleshelf');

    await page.goto('/guidelines');
    await expect(
      page.getByRole('heading', { name: 'Community-Richtlinien', exact: true }),
    ).toBeVisible();
    await expect(page.locator('.guidelines-section')).toHaveCount(10);
    await expect(page.locator('footer a[href="/guidelines"]')).toBeVisible();

    expect(errors).toEqual([]);
  },
);

test('about page explains Taleshelf and the privacy policy states missing operator details', async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });

  await page.goto('/about');
  await expect(page.locator('.about-feature')).toHaveCount(12);
  await expect(page.locator('.flow-in .flow-node')).toHaveCount(7);
  await expect(page.locator('.flow-out .flow-node')).toHaveCount(2);
  await expect(page.locator('.flow-hub')).toBeVisible();
  await expect(page.locator('.flow-node img[src="/brand/hardcover.svg"]')).toBeVisible();
  await expect(page.locator('.flow-node img[src="/brand/youtube-icon.svg"]')).toBeVisible();
  await expect(page.locator('footer a[href="https://hardcover.app"]')).toBeVisible();
  await expect(page.locator('.about-notice img[src="/brand/tmdb.svg"]')).toBeVisible();
  // Internal setup hints do not belong on a public page.
  await expect(page.locator('body')).not.toContainText('TMDB_ACCESS_TOKEN');

  const legal = await (await request.get('/api/legal')).json();
  await page.goto('/privacy');
  await expect(
    page.getByRole('heading', { name: 'Datenschutzerklärung', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.policy-section')).toHaveCount(16);
  await expect(page.getByRole('heading', { name: 'Hosting und Empfänger' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Verbundene Entwickler-Apps' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Taleshelf-Apps und Downloads' })).toBeVisible();
  if (legal.configured) await expect(page.locator('.policy-operator')).toContainText(legal.email);
  else await expect(page.locator('.policy-missing')).toBeVisible();
  await expect(page.locator('footer a[href="/privacy"]')).toBeVisible();

  await page.locator('footer a[href="/imprint"]').click();
  await expect(page.getByRole('heading', { name: 'Impressum', exact: true })).toBeVisible();
  if (legal.configured) await expect(page.locator('.policy-operator')).toContainText(legal.name);
  else await expect(page.locator('.policy-missing')).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);

  expect(errors).toEqual([]);
});

test('media kit offers every logo file, the ZIP and the brand colours', async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/brand');
  await expect(page.getByRole('heading', { level: 1, name: 'Medienpaket' })).toBeVisible();
  await expect(page.locator('.bk-asset')).toHaveCount(15);
  await expect(page.locator('.bk-colors li')).toHaveCount(6);
  await expect(page.locator('.bk-colors')).toContainText('#5a46e0');

  const links = await page
    .locator('a[href^="/brand/taleshelf/"]')
    .evaluateAll((anchors) => [...new Set(anchors.map((a) => a.getAttribute('href')!))]);
  expect(links).toHaveLength(31);
  for (const href of links) {
    const response = await request.get(href);
    expect(response.status(), href).toBe(200);
  }
  const zip = await request.get('/brand/taleshelf/taleshelf-media-kit.zip');
  expect((await zip.body()).subarray(0, 2).toString()).toBe('PK');

  await expect(page.locator('footer a[href="/brand"]')).toBeVisible();
  expect(errors).toEqual([]);
});
