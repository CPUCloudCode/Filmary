import { z } from 'zod';
import { canonicalIsbn } from '@taleshelf/contracts';
import type { ProviderGate } from './rate-limit.js';
import { fetchBookSource, httpsCover, plainText } from './book-http.js';

/**
 * New York Times Books API: weekly bestseller lists. Needs a free key; the lists are only cached
 * (never imported wholesale) and shown with the required "Data provided by The New York Times".
 */
const book = z.object({
  rank: z.number().int(),
  weeks_on_list: z.number().int().optional(),
  title: z.string(),
  author: z.string().optional(),
  description: z.string().optional(),
  primary_isbn13: z.string().optional(),
  book_image: z.string().nullable().optional(),
});
const overview = z.object({
  results: z.object({
    published_date: z.string().optional(),
    lists: z.array(
      z.object({
        list_name_encoded: z.string(),
        display_name: z.string(),
        updated: z.string().optional(),
        books: z.array(book),
      }),
    ),
  }),
});
export const nytOverviewData = z.object({
  publishedDate: z.string().nullable(),
  lists: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      updated: z.string().nullable(),
      items: z.array(
        z.object({
          rank: z.number().int(),
          weeksOnList: z.number().int(),
          title: z.string(),
          author: z.string(),
          description: z.string(),
          isbn: z.string().nullable(),
          coverUrl: z.string().nullable(),
        }),
      ),
    }),
  ),
});
export type NytOverview = z.infer<typeof nytOverviewData>;
/** Lists TaleShelf shows, in this order; the overview contains many more. */
export const NYT_LISTS = [
  'combined-print-and-e-book-fiction',
  'combined-print-and-e-book-nonfiction',
  'young-adult-hardcover',
  'hardcover-fiction',
];
/** Title Case instead of the shouting caps the lists use. */
function titleCase(value: string) {
  return value
    .toLowerCase()
    .replace(/(^|[\s\-'"(])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
}
export function nytOverview(raw: unknown): NytOverview {
  const data = overview.parse(raw).results;
  return nytOverviewData.parse({
    publishedDate: data.published_date ?? null,
    lists: NYT_LISTS.flatMap((id) => {
      const list = data.lists.find((item) => item.list_name_encoded === id);
      if (!list) return [];
      return [
        {
          id,
          name: list.display_name.slice(0, 120),
          updated: list.updated ?? null,
          items: list.books.slice(0, 10).map((item) => ({
            rank: item.rank,
            weeksOnList: item.weeks_on_list ?? 0,
            title: titleCase(item.title).slice(0, 300),
            author: (item.author ?? '').slice(0, 300),
            description: plainText(item.description, 1000),
            isbn: canonicalIsbn(item.primary_isbn13 ?? ''),
            coverUrl: httpsCover(item.book_image),
          })),
        },
      ];
    }),
  });
}
export class NytBooksProvider {
  constructor(
    private readonly gate: ProviderGate,
    private readonly key: string,
  ) {}
  async overview() {
    return nytOverview(
      JSON.parse(
        await fetchBookSource(
          'nyt',
          this.gate,
          'https://api.nytimes.com/svc/books/v3/lists/overview.json?' +
            new URLSearchParams({ 'api-key': this.key }),
          { headers: { Accept: 'application/json' } },
        ),
      ),
    );
  }
}
