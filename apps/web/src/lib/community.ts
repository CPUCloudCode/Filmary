/** Communities created by TaleShelf itself; their names are translated by the app. */
export const officialSlugs = [
  'general',
  'recommendations',
  'books',
  'news',
  'theories',
  'feedback',
] as const;
export type OfficialSlug = (typeof officialSlugs)[number];
export const isOfficialSlug = (slug: string): slug is OfficialSlug =>
  (officialSlugs as readonly string[]).includes(slug);
