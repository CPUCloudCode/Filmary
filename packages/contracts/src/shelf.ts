import { z } from 'zod';
import type { PublishedListTitle } from './public-lists.js';
import type { Visibility } from './index.js';

/**
 * The shelf of a profile: one board each for films, series and books with exactly four places.
 * Favourites are endless and ordered; the shelf asks for the four that stay. Places have no rank,
 * and some may stay empty.
 */
export const shelfBoards = ['MOVIE', 'TV', 'BOOK'] as const;
export type ShelfBoardKind = (typeof shelfBoards)[number];
export const shelfBoardKind = z.enum(shelfBoards);
export const SHELF_PLACES = 4;
export const SHELF_NOTE_MAX = 300;

/** How the shelf looks, for everyone who sees it: `glow` lights the wall in the covers' colours. */
export const shelfStyles = ['glow', 'wood', 'glass', 'rental', 'cinema'] as const;
export type ShelfStyle = (typeof shelfStyles)[number];
export const shelfStyle = z.enum(shelfStyles);
/** Stored designs that no longer exist fall back to the first one. */
export const shelfStyleOf = (value: unknown): ShelfStyle =>
  shelfStyle.catch(shelfStyles[0]).parse(value);

const place = z
  .object({
    /** Taleshelf id of the title or book. */
    id: z.uuid(),
    /** Why it stands here, on the back. */
    note: z
      .string()
      .trim()
      .max(SHELF_NOTE_MAX)
      .transform((value) => value.replace(/\n{3,}/g, '\n\n'))
      .default(''),
    /** The note gives something away: others uncover it first. */
    spoiler: z.boolean().default(false),
  })
  .strict();
/** One board from left to right, with up to four titles. */
export const shelfBoardInput = z
  .object({
    items: z
      .array(place)
      .max(SHELF_PLACES)
      .refine(
        (items) => new Set(items.map((item) => item.id)).size === items.length,
        'Jeder Titel steht nur einmal auf dem Shelf.',
      ),
  })
  .strict();
export type ShelfBoardInput = z.infer<typeof shelfBoardInput>;

export interface ShelfItem {
  /** Id of the place, for links and reports. */
  id: string;
  title: PublishedListTitle;
  note: string;
  spoiler: boolean;
  /** Owner only: moderation hid the note, everyone else sees none. */
  noteHidden: boolean;
  /** Rating of the owner (1–100), where the viewer may see it. */
  rating: number | null;
}
export interface ShelfBoard {
  kind: ShelfBoardKind;
  items: ShelfItem[];
  /** Owner only: titles that some viewers miss, as their library entry is less visible. */
  restricted: string[];
}
export interface ProfileShelf {
  /** For others only boards with something on them; for the owner all three. */
  boards: ShelfBoard[];
  /** Owner only: who may see the shelf (follows the favourites). */
  audience: Visibility | null;
}
