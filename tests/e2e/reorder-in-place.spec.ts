import { expect, test, type Page } from './fixtures';
import { localOnly, member, origin, removeSubjects } from './book-accounts';

test.beforeAll(localOnly);
test.afterAll(({ request }) => removeSubjects(request));

const listId = '00000000-0000-4000-8000-0000000000aa';
const media = Array.from({ length: 38 }, (_, index) => ({
  id: '00000000-0000-4000-8000-0000000002' + String(index + 1).padStart(2, '0'),
  type: 'MOVIE',
  title: 'Titel ' + (index + 1) + '.',
  overview: '',
  posterPath: null,
  releaseDate: '2020-01-01',
}));

/** Clicks an arrow of a row several times without moving the pointer in between. */
async function clickInPlace(page: Page, title: string, arrow: 'oben' | 'unten', times: number) {
  const button = page.getByRole('button', { name: title + ' nach ' + arrow, exact: true });
  await button.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const start = (await button.boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  for (let index = 0; index < times; index++) {
    await page.mouse.down();
    await page.mouse.up();
    // Whatever the browser corrects by itself happens before the next frame is drawn.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const box = (await button.boundingBox())!;
    expect(Math.abs(box.y - start.y), arrow + ' ' + (index + 1)).toBeLessThanOrEqual(1);
  }
  await expect(button).toBeFocused();
}

test('the arrows of an ordered list stay under the pointer', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const me = await member(browser, request);
  try {
    for (const phone of [false, true]) {
      const context = await browser.newContext({
        baseURL: origin,
        locale: 'de-DE',
        colorScheme: 'dark',
        viewport: phone ? { width: 393, height: 852 } : { width: 1280, height: 900 },
        storageState: await me.page.context().storageState(),
      });
      const page = await context.newPage();
      await page.route('**/api/lists/' + listId, (route) =>
        route.fulfill({
          json: {
            id: listId,
            name: 'Lange Liste',
            description: '',
            items: media.map((item) => ({ media: item })),
          },
        }),
      );
      await page.route('**/api/public-lists/' + listId, (route) =>
        route.fulfill({
          json: {
            id: listId,
            title: 'Lange Liste',
            ranked: true,
            items: media.map((item) => ({ kind: 'media', media: item })),
          },
        }),
      );
      for (const [path, selector] of [
        ['/lists/new?source=media:' + listId, '.plist-edit-row'],
        ['/routes/new?from=list:' + listId, '.route-edit-step'],
      ] as const) {
        await page.goto(path);
        const rows = page.locator(selector);
        await expect(rows).toHaveCount(media.length);
        const place = (title: string) =>
          rows.filter({ hasText: title }).locator('.position-input').inputValue();
        // Rows of different heights: an open step stands in the way.
        if (selector === '.route-edit-step')
          await page.getByRole('button', { name: /^Titel 25\. .*bearbeiten/ }).click();
        await clickInPlace(page, 'Titel 30.', 'oben', 10);
        expect(await place('Titel 30.')).toBe('20');
        await clickInPlace(page, 'Titel 30.', 'unten', 10);
        expect(await place('Titel 30.')).toBe('30');
      }
      await context.close();
    }
  } finally {
    await me.context.close();
  }
});
