import type { FavoriteEntityItem, MediaCard, UserRef } from './index.js';

/** Below this many titles rated by both, no summarising match value is shown. */
export const COMPARE_MINIMUM = 10;

export interface TasteTitle {
  media: MediaCard;
  /** Both on the stored 1–100 scale. */
  mine: number;
  theirs: number;
}
/**
 * Taste comparison between the viewer and a profile they may see. The other side only uses
 * titles released to the viewer; the viewer's own side is the viewer's full library.
 */
export interface TasteComparison {
  user: UserRef;
  /** Titles both have on a list (any status). */
  sharedTitles: number;
  /** Titles both rated. */
  sharedRated: number;
  byType: { MOVIE: number; TV: number };
  minimum: number;
  /** 0–100 from the rating correlation; null below `minimum` or without variation. */
  match: number | null;
  /** Average of (theirs − mine) on 1–100: positive = they rate more generously. */
  offset: number | null;
  agree: TasteTitle[];
  disagree: TasteTitle[];
  /** Titles they rated highly that are not in the viewer's library at all. */
  forYou: { media: MediaCard; theirs: number }[];
  genres: { shared: string[]; mine: string[]; theirs: string[] };
}

/** Head-to-head rounds of the profile duel; values follow the other side's released sections. */
export const versusRounds = [
  'watchTime',
  'movies',
  'shows',
  'episodes',
  'rated',
  'favorites',
  'critic',
] as const;
export type VersusRoundKey = (typeof versusRounds)[number];
export interface VersusRound {
  key: VersusRoundKey;
  mine: number | null;
  theirs: number | null;
  /** "critic": the lower mean score (the stricter judge) wins. */
  lowerWins: boolean;
  /** Minutes, counts or scores on 1–100. */
  unit: 'minutes' | 'count' | 'score';
}
export interface VersusTip {
  media: MediaCard;
  /** Score of the person who already watched it (1–100). */
  score: number;
}
/**
 * Playful duel between the viewer and a visible profile. Each part is only filled when the other
 * profile releases the matching section to the viewer (stats, library, favourites).
 */
export interface ProfileVersus {
  me: UserRef;
  them: UserRef;
  access: { stats: boolean; library: boolean; favorites: boolean };
  rounds: VersusRound[];
  library: {
    mine: number;
    theirs: number;
    shared: number;
    /** Both plan it: something to watch together. */
    bothPlanned: MediaCard[];
    /** They watched and loved it, you plan it. */
    tipsForMe: VersusTip[];
    /** You watched and loved it, they plan it. */
    tipsForThem: VersusTip[];
    bothFavorites: MediaCard[];
  } | null;
  people: {
    shared: FavoriteEntityItem[];
    mineOnly: number;
    theirsOnly: number;
    /** A few of their favourite people, companies and networks you have not marked. */
    discover: FavoriteEntityItem[];
  } | null;
}
/** Who wins a duel round: 'mine', 'theirs', 'tie' or null when a side has no value. */
export function versusWinner(round: VersusRound): 'mine' | 'theirs' | 'tie' | null {
  if (round.mine === null || round.theirs === null) return null;
  if (round.mine === round.theirs) return 'tie';
  const mineAhead = round.lowerWins ? round.mine < round.theirs : round.mine > round.theirs;
  return mineAhead ? 'mine' : 'theirs';
}
