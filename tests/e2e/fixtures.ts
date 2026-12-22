import { expect, test as base, type BrowserContext, type Page } from '@playwright/test';
import { ONBOARDING_COOKIE, publicPrivacy } from '../../packages/contracts/src/index.js';
export * from '@playwright/test';

/** Confirms a reviewed import through the final overview, keeping all `count` matched titles. */
export async function importReviewed(page: Page, count: number) {
  await page
    .getByRole('button', { name: `Übersicht ansehen und importieren (${count})`, exact: true })
    .click();
  const overview = page.getByRole('dialog', { name: 'Das wird importiert' });
  await expect(overview.getByRole('checkbox')).toHaveCount(count);
  await overview.getByRole('button', { name: count + ' Titel importieren', exact: true }).click();
  await expect(overview).toBeHidden();
}

export async function publishFixtureProfile(person: {
  page: Page;
  headers: Record<string, string>;
}) {
  const response = await person.page.request.patch(
    new URL('/api/me/preferences', person.headers.Origin).href,
    {
      headers: person.headers,
      data: { visibility: 'PUBLIC', privacy: publicPrivacy },
    },
  );
  expect(response.ok(), 'Fixture profile update returned HTTP ' + response.status()).toBe(true);
}

/**
 * Most tests create an account to reach one certain page. They put the first steps off, exactly
 * as the cookie does for anyone; onboarding.spec.ts removes it to test the steps themselves.
 */
async function postponeOnboarding(context: BrowserContext) {
  await context.addCookies([
    {
      name: ONBOARDING_COOKIE,
      value: 'later',
      url: process.env.APP_ORIGIN ?? 'http://localhost:4180',
    },
  ]);
  return context;
}

/** Explicit provider prerequisites; a missing provider is never an obscure fixture failure. */
export const test = base.extend<{ providerAvailability: void }>({
  browser: [
    async ({ browser }, use) => {
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (options) => postponeOnboarding(await newContext(options));
      await use(browser);
      browser.newContext = newContext;
    },
    { scope: 'worker' },
  ],
  context: async ({ context }, use) => {
    await postponeOnboarding(context);
    await use(context);
  },
  providerAvailability: [
    async ({ request }, use, info) => {
      // The whole suite shares one client address. Retry after the API's 60-second
      // window instead of repeatedly exercising the same exhausted rate bucket.
      if (info.retry) await new Promise((resolve) => setTimeout(resolve, 61_000));
      if (info.tags.includes('@tmdb')) {
        const response = await request.get('/api/catalog?type=MOVIE');
        if (!response.ok())
          throw new Error('Catalog prerequisite failed: HTTP ' + response.status());
        const catalog = await response.json();
        if (!catalog.configured || !catalog.items?.length) {
          if (process.env.E2E_REQUIRE_METADATA === 'true')
            throw new Error('Release E2E requires a configured TMDB catalog with real results.');
          base.skip(true, 'Requires a configured real TMDB catalog (@tmdb).');
        }
      }
      if (info.tags.includes('@openlibrary') && process.env.E2E_EXTERNAL_PROVIDERS !== 'true') {
        if (process.env.E2E_REQUIRE_METADATA === 'true')
          throw new Error('Release E2E requires E2E_EXTERNAL_PROVIDERS=true for Open Library.');
        base.skip(true, 'External Open Library integration is opt-in (@openlibrary).');
      }
      await use();
    },
    { auto: true, timeout: 75_000 },
  ],
});
