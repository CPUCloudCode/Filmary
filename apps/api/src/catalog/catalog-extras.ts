import { type ProviderFullTitle } from '@taleshelf/metadata';
import {
  type Credit,
  type EntityRef,
  type EpisodeRef,
  type MediaCard,
  type MediaDetail,
  type Video,
  type WatchProvider,
  type WatchProviders,
} from '@taleshelf/contracts';

export type Extras = Omit<
  MediaDetail,
  | keyof MediaCard
  | 'tmdbId'
  | 'originalTitle'
  | 'originalLanguage'
  | 'tagline'
  | 'popularity'
  | 'metadataUpdatedAt'
  | 'extrasAvailable'
  | 'seasons'
>;

export const emptyExtras: Extras = {
  imdbId: null,
  homepage: null,
  certification: null,
  budget: null,
  revenue: null,
  lastAirDate: null,
  companies: [],
  networks: [],
  countries: [],
  creators: [],
  directors: [],
  writers: [],
  cast: [],
  crew: [],
  trailer: null,
  videos: [],
  providers: null,
  recommendations: [],
  lastEpisode: null,
  nextEpisode: null,
  keywords: [],
  alternativeTitles: [],
  spokenLanguages: [],
  collection: null,
  seriesType: null,
  links: { wikidata: null, facebook: null, instagram: null, twitter: null },
};

const crewPriority = [
  'Director',
  'Screenplay',
  'Writer',
  'Novel',
  'Story',
  'Original Music Composer',
  'Director of Photography',
  'Editor',
  'Producer',
  'Executive Producer',
  'Casting',
];

const videoPriority = ['Trailer', 'Teaser', 'Clip', 'Featurette', 'Behind the Scenes'];

export function uniqueRefs(values: EntityRef[]) {
  const seen = new Set<number>();
  return values.filter((value) => (seen.has(value.id) ? false : (seen.add(value.id), true)));
}

export function buildExtras(
  type: 'MOVIE' | 'TV',
  data: ProviderFullTitle,
  language: string,
  region: string,
): Omit<Extras, 'recommendations'> {
  const short = language.slice(0, 2);
  let cast: Credit[] = [];
  let crew: Credit[] = [];
  let directors: EntityRef[] = [];
  let writers: EntityRef[] = [];
  if (type === 'MOVIE' && data.credits) {
    cast = [...data.credits.cast]
      .sort((a, b) => a.order - b.order)
      .slice(0, 18)
      .map((item) => ({
        id: item.id,
        name: item.name,
        role: item.character ?? '',
        profilePath: item.profile_path,
      }));
    const seen = new Set<string>();
    crew = data.credits.crew
      .filter((item) => crewPriority.includes(item.job))
      .sort((a, b) => crewPriority.indexOf(a.job) - crewPriority.indexOf(b.job))
      .filter((item) => {
        const key = item.id + ':' + item.job;
        return seen.has(key) ? false : (seen.add(key), true);
      })
      .slice(0, 12)
      .map((item) => ({
        id: item.id,
        name: item.name,
        role: item.job,
        profilePath: item.profile_path,
      }));
    directors = uniqueRefs(
      data.credits.crew
        .filter((item) => item.job === 'Director')
        .map((item) => ({ id: item.id, name: item.name })),
    );
    writers = uniqueRefs(
      data.credits.crew
        .filter((item) => ['Screenplay', 'Writer', 'Novel', 'Story'].includes(item.job))
        .map((item) => ({ id: item.id, name: item.name })),
    ).slice(0, 4);
  }
  if (type === 'TV' && data.aggregate_credits) {
    cast = [...data.aggregate_credits.cast]
      .sort((a, b) => b.total_episode_count - a.total_episode_count || a.order - b.order)
      .slice(0, 18)
      .map((item) => ({
        id: item.id,
        name: item.name,
        role: item.roles[0]?.character ?? '',
        profilePath: item.profile_path,
        episodes: item.total_episode_count,
      }));
    crew = data.aggregate_credits.crew
      .flatMap((item) =>
        item.jobs
          .filter((job) => crewPriority.includes(job.job))
          .map((job) => ({ item, job: job.job, episodes: job.episode_count })),
      )
      .sort((a, b) => b.episodes - a.episodes)
      .slice(0, 12)
      .map(({ item, job, episodes }) => ({
        id: item.id,
        name: item.name,
        role: job,
        profilePath: item.profile_path,
        episodes,
      }));
  }
  const youtube = (data.videos?.results ?? []).filter(
    (video) =>
      video.site === 'YouTube' &&
      videoPriority.includes(video.type) &&
      /^[A-Za-z0-9_-]{6,20}$/.test(video.key),
  );
  const videos: Video[] = [...youtube]
    .sort((a, b) => {
      const score = (video: (typeof youtube)[number]) =>
        (videoPriority.length - videoPriority.indexOf(video.type)) * 4 +
        (video.official ? 1 : 0) +
        (video.iso_639_1 === short ? 2 : 0);
      return score(b) - score(a);
    })
    .slice(0, 10)
    .map((video) => ({ key: video.key, name: video.name, type: video.type, site: 'YouTube' }));
  const regional = data['watch/providers']?.results[region];
  const mapProviders = (
    items?: {
      provider_id: number;
      provider_name: string;
      logo_path: string | null;
      display_priority: number;
    }[],
  ): WatchProvider[] =>
    [...(items ?? [])]
      .sort((a, b) => a.display_priority - b.display_priority)
      .map((item) => ({
        id: item.provider_id,
        name: item.provider_name,
        logoPath: item.logo_path,
      }));
  const providers: WatchProviders | null = regional
    ? {
        region,
        link: regional.link ?? null,
        flatrate: mapProviders(regional.flatrate),
        free: mapProviders([...(regional.free ?? []), ...(regional.ads ?? [])]),
        rent: mapProviders(regional.rent),
        buy: mapProviders(regional.buy),
      }
    : null;
  const certification =
    type === 'MOVIE'
      ? (data.release_dates?.results
          .find((item) => item.iso_3166_1 === region)
          ?.release_dates.find((item) => item.certification)?.certification ?? null)
      : data.content_ratings?.results.find((item) => item.iso_3166_1 === region)?.rating || null;
  const episodeRef = (value: ProviderFullTitle['next_episode_to_air']): EpisodeRef | null =>
    value
      ? {
          season: value.season_number,
          number: value.episode_number,
          title: value.name,
          airDate: value.air_date ?? null,
        }
      : null;
  const refs = (items?: { id?: number; name: string }[]) =>
    uniqueRefs(
      (items ?? []).flatMap((item) => (item.id ? [{ id: item.id, name: item.name }] : [])),
    );
  return {
    imdbId: data.external_ids?.imdb_id ?? null,
    homepage: data.homepage || null,
    certification,
    budget: data.budget || null,
    revenue: data.revenue || null,
    lastAirDate: data.last_air_date ?? null,
    companies: refs(data.production_companies).slice(0, 6),
    networks: refs(data.networks).slice(0, 6),
    countries: (data.production_countries ?? []).map((item) => item.iso_3166_1).slice(0, 4),
    creators: refs(data.created_by),
    directors,
    writers,
    cast,
    crew,
    trailer: videos.find((video) => video.type === 'Trailer' || video.type === 'Teaser') ?? null,
    videos,
    providers,
    lastEpisode: episodeRef(data.last_episode_to_air),
    nextEpisode: episodeRef(data.next_episode_to_air),
    keywords: refs(data.keywords?.keywords ?? data.keywords?.results).slice(0, 24),
    alternativeTitles: [
      ...new Set(
        (data.alternative_titles?.titles ?? data.alternative_titles?.results ?? [])
          .map((item) => item.title.trim())
          .filter(
            (value) =>
              value &&
              value.toLowerCase() !== (data.title ?? data.name ?? '').toLowerCase() &&
              value.toLowerCase() !==
                (data.original_title ?? data.original_name ?? '').toLowerCase(),
          ),
      ),
    ].slice(0, 6),
    spokenLanguages: [
      ...new Set((data.spoken_languages ?? []).map((item) => item.iso_639_1)),
    ].slice(0, 6),
    collection: data.belongs_to_collection
      ? { id: data.belongs_to_collection.id, name: data.belongs_to_collection.name }
      : null,
    seriesType: type === 'TV' ? (data.type ?? null) : null,
    links: {
      wikidata: data.external_ids?.wikidata_id || null,
      facebook: data.external_ids?.facebook_id || null,
      instagram: data.external_ids?.instagram_id || null,
      twitter: data.external_ids?.twitter_id || null,
    },
  };
}
