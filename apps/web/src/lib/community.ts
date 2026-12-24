/** Communities created by Taleshelf itself; their names are translated by the app. */
export const officialSlugs = [
  'general',
  'recommendations',
  'books',
  'news',
  'theories',
  'feedback',
  'public_lists',
] as const;
export type OfficialSlug = (typeof officialSlugs)[number];
export const isOfficialSlug = (slug: string): slug is OfficialSlug =>
  (officialSlugs as readonly string[]).includes(slug);
