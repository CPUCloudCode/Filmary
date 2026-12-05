import { test as base } from '@playwright/test';
export * from '@playwright/test';

/** Explicit provider prerequisites; a missing provider is never an obscure fixture failure. */
export const test = base.extend<{ providerAvailability: void }>({
  providerAvailability: [
    async ({ request }, use, info) => {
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
    { auto: true },
  ],
});
