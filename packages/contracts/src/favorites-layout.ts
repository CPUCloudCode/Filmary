import { z } from 'zod';

/**
 * Favourite blocks of the profile overview. The owner picks which appear and in which order;
 * the favourites tab always shows every block to everyone allowed to see favourites.
 * `ranked` numbers the favourites on the favourites tab by their own order (for everyone).
 */
export const favoriteBlocks = [
  'movies',
  'shows',
  'books',
  'bookSeries',
  'people',
  'characters',
  'authors',
  'companies',
] as const;
export type FavoriteBlock = (typeof favoriteBlocks)[number];
const blockItem = z.object({ id: z.enum(favoriteBlocks), visible: z.boolean() }).strict();
export const favoritesLayoutInput = z
  .object({
    blocks: z.array(blockItem).max(favoriteBlocks.length),
    ranked: z.boolean().default(false),
  })
  .strict()
  .refine((value) => new Set(value.blocks.map((item) => item.id)).size === value.blocks.length, {
    message: 'Doppelter Block.',
    path: ['blocks'],
  });
export type FavoritesLayout = z.infer<typeof favoritesLayoutInput>;
export type FavoriteBlockItem = FavoritesLayout['blocks'][number];

export const defaultFavoritesLayout: FavoritesLayout = {
  blocks: favoriteBlocks.map((id) => ({ id, visible: true })),
  ranked: false,
};

/**
 * Reads a stored layout defensively: unknown blocks are dropped and blocks added in a later
 * release are appended (visible), so a saved order never hides something new by accident.
 */
export function favoritesLayoutOf(value: unknown): FavoritesLayout {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const blocks: FavoriteBlockItem[] = [];
  if (Array.isArray(raw.blocks))
    for (const item of raw.blocks) {
      const parsed = blockItem.safeParse(item);
      if (parsed.success && !blocks.some((known) => known.id === parsed.data.id))
        blocks.push(parsed.data);
    }
  for (const item of defaultFavoritesLayout.blocks)
    if (!blocks.some((known) => known.id === item.id)) blocks.push(item);
  return { blocks, ranked: raw.ranked === true };
}
