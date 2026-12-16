import type { MediaCard } from './index.js';

type RouteStep = {
  id: string;
  tmdbId: string;
  optional?: boolean;
} & (
  | { kind: 'movie' }
  | { kind: 'episode'; season: number; episode: number }
  | { kind: 'season'; season: number; episodes: number }
);

interface Route {
  id: string;
  version: number;
  title: string;
  source: string;
  steps: RouteStep[];
}

export const viewingRoutes: Route[] = [
  {
    id: 'clone-wars',
    version: 1,
    title: 'The Clone Wars',
    source: 'https://www.starwars.com/news/star-wars-the-clone-wars-chronological-episodeorder',
    steps: [
      { id: 'attack', tmdbId: '1894', kind: 'movie', optional: true },
      { id: 'cat', tmdbId: '4194', kind: 'episode', season: 2, episode: 16 },
      { id: 'enemy', tmdbId: '4194', kind: 'episode', season: 1, episode: 16 },
      { id: 'clone-film', tmdbId: '12180', kind: 'movie' },
    ],
  },
  {
    id: 'andor',
    version: 1,
    title: 'Andor → Rogue One',
    source: 'https://www.starwars.com/news/star-wars-movies-and-series-guide',
    steps: [
      { id: 'andor-one', tmdbId: '83867', kind: 'season', season: 1, episodes: 12 },
      { id: 'andor-two', tmdbId: '83867', kind: 'season', season: 2, episodes: 12 },
      { id: 'rogue', tmdbId: '330459', kind: 'movie' },
      { id: 'hope', tmdbId: '11', kind: 'movie', optional: true },
    ],
  },
];

export type ViewingRouteMedia = Pick<MediaCard, 'id' | 'title' | 'type' | 'posterPath'>;

export interface ViewingRouteProgress {
  steps: {
    id: string;
    media: ViewingRouteMedia | null;
    /** Null when the catalog does not have enough data to calculate progress. */
    seen: number | null;
    total: number;
  }[];
}
