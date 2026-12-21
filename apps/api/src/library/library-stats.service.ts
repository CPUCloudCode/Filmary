import { Inject, Injectable } from '@nestjs/common';
import {
  trackingStatus,
  type LibraryStats,
  type TypeSummary,
  type Visibility,
} from '@taleshelf/contracts';
import { summarizeWatches } from '@taleshelf/utils';
import { DB, type PrismaClient } from '../platform.js';
import { mediaCard, mediaInclude } from '@taleshelf/metadata';
import { CatalogService } from '../catalog/catalog.module.js';
import { localDay, userTimezone } from '../tracking/progress.js';

function median(values: number[]) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

@Injectable()
export class LibraryStatsService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {}
  /** Everything the statistics derive from, loaded once (variants then compute in memory). */
  async statsSource(ownerId: string, language: string) {
    const [timezone, names] = await Promise.all([
      userTimezone(this.db, ownerId),
      this.catalog.genreLookup(language),
    ]);
    const [allEntries, allEventsRaw] = await this.db.$transaction([
      this.db.userMediaEntry.findMany({
        where: { userId: ownerId },
        include: { media: { include: mediaInclude(language) } },
      }),
      this.db.watchEvent.findMany({
        where: { userId: ownerId },
        select: {
          mediaId: true,
          episodeId: true,
          runtimeMinutes: true,
          watchedAt: true,
          backfill: true,
          datePrecision: true,
          media: { select: { type: true } },
        },
      }),
    ]);
    return { timezone, names, allEntries, allEventsRaw };
  }

  /**
   * Computes the statistics live. Requests go through `StatsCache`, which serves precomputed
   * snapshots; this is the fallback and what the snapshots are built from.
   */
  async stats(
    ownerId: string,
    language: string,
    {
      publicOnly = false,
      type,
      audience = ['PUBLIC'],
    }: { publicOnly?: boolean; type?: 'MOVIE' | 'TV'; audience?: Visibility[] } = {},
    source?: Awaited<ReturnType<LibraryStatsService['statsSource']>>,
  ): Promise<LibraryStats> {
    const { timezone, names, allEntries, allEventsRaw } =
      source ?? (await this.statsSource(ownerId, language));
    // Others never see titles the owner marked as private, nor viewings of them.
    const hidden = new Set(
      publicOnly
        ? allEntries
            .filter((entry) => !audience.includes(entry.visibility))
            .map((entry) => entry.mediaId)
        : [],
    );
    const visibleEntries = allEntries.filter((entry) => !hidden.has(entry.mediaId));
    const visibleIds = new Set(visibleEntries.map((entry) => entry.mediaId));
    const allEvents = allEventsRaw.filter(
      (event) => !hidden.has(event.mediaId) && (!publicOnly || visibleIds.has(event.mediaId)),
    );
    const entries = type
      ? visibleEntries.filter((entry) => entry.media.type === type)
      : visibleEntries;
    const events = type ? allEvents.filter((event) => event.media.type === type) : allEvents;
    const count = <K extends string | number>(keys: K[]) => {
      const map = new Map<K, number>();
      for (const key of keys) map.set(key, (map.get(key) ?? 0) + 1);
      return map;
    };
    const mean = (values: number[]) =>
      values.length
        ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10
        : null;
    const ratings = entries.flatMap((entry) => (entry.rating ? [entry.rating] : []));
    // Favourite-only entries are not on a list and do not count as library titles.
    const listed = entries.filter((entry) => entry.status !== null);
    const statusCounts = count(listed.map((entry) => entry.status!));
    const typeCounts = count(listed.map((entry) => entry.media.type));
    const scoreCounts = count(ratings.map((rating) => Math.min(100, Math.ceil(rating / 10) * 10)));
    // Film and series genres share names but not ids; they are grouped by the localized name.
    const genreStats = new Map<
      string,
      {
        name: string;
        ids: Set<string>;
        count: number;
        movies: number;
        shows: number;
        favorites: number;
        minutes: number;
        ratings: number[];
        entries: typeof entries;
      }
    >();
    const genresOf = new Map<string, string[]>();
    for (const entry of entries)
      for (const { genre } of entry.media.genres) {
        const name = names.get(genre.id) ?? genre.name;
        const current = genreStats.get(name) ?? {
          name,
          ids: new Set<string>(),
          count: 0,
          movies: 0,
          shows: 0,
          favorites: 0,
          minutes: 0,
          ratings: [],
          entries: [],
        };
        current.ids.add(genre.id);
        current.count += 1;
        current[entry.media.type === 'MOVIE' ? 'movies' : 'shows'] += 1;
        if (entry.favorite) current.favorites += 1;
        if (entry.rating) current.ratings.push(entry.rating);
        current.entries.push(entry);
        genreStats.set(name, current);
        genresOf.set(entry.mediaId, [...(genresOf.get(entry.mediaId) ?? []), name]);
      }
    for (const event of events)
      for (const name of genresOf.get(event.mediaId) ?? [])
        genreStats.get(name)!.minutes += Math.max(0, event.runtimeMinutes);
    const decades = count(
      entries.flatMap((entry) =>
        entry.media.releaseDate
          ? [Math.floor(entry.media.releaseDate.getUTCFullYear() / 10) * 10]
          : [],
      ),
    );
    const now = new Date();
    const months: string[] = [];
    for (let offset = 11; offset >= 0; offset--) {
      const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 15));
      months.push(date.toISOString().slice(0, 7));
    }
    const monthly = new Map(months.map((month) => [month, { views: 0, minutes: 0 }]));
    // 53 weeks: the profile panel shows the last 26, the detail view the whole year.
    const days: string[] = [];
    for (let offset = 370; offset >= 0; offset--)
      days.push(localDay(timezone, new Date(now.getTime() - offset * 86400000)));
    const daily = new Map(days.map((day) => [day, { views: 0, minutes: 0 }]));
    const weekdays = Array.from({ length: 7 }, () => 0);
    const typeMinutes = { MOVIE: 0, TV: 0 };
    const weekdayFormat = new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      timeZone: timezone,
    });
    const weekdayIndex: Record<string, number> = {
      Mon: 0,
      Tue: 1,
      Wed: 2,
      Thu: 3,
      Fri: 4,
      Sat: 5,
      Sun: 6,
    };
    // Catch-up logging (a series set to completed) has no real date and stays out of dated charts.
    // Inexact dates count for their month (MONTH) but never for a single day or weekday.
    for (const event of events.filter((item) => !item.backfill)) {
      const day = localDay(timezone, event.watchedAt);
      const month = event.datePrecision === 'YEAR' ? undefined : monthly.get(day.slice(0, 7));
      if (month) {
        month.views += 1;
        month.minutes += event.runtimeMinutes;
      }
      if (event.datePrecision !== 'DAY') continue;
      const date = daily.get(day);
      if (date) {
        date.views += 1;
        date.minutes += Math.max(0, event.runtimeMinutes);
      }
      weekdays[weekdayIndex[weekdayFormat.format(event.watchedAt)] ?? 0]! += 1;
    }
    // Watch time by type counts catch-up logging too, like the totals (it has no date only).
    for (const event of events) typeMinutes[event.media.type] += Math.max(0, event.runtimeMinutes);
    // Box office of watched films: revenue minus production budget (marketing is unknown).
    const watchedMovies = entries.filter(
      (entry) =>
        entry.media.type === 'MOVIE' &&
        (entry.status === 'COMPLETED' || entry.status === 'REWATCHING'),
    );
    const withMoney = watchedMovies.filter((entry) => entry.media.budget && entry.media.revenue);
    const money = withMoney.map((entry) => {
      const profit = entry.media.revenue! - entry.media.budget!;
      return { entry, profit, roi: Math.round((profit / entry.media.budget!) * 100) };
    });
    const best = money.reduce<(typeof money)[number] | null>(
      (top, item) => (!top || item.profit > top.profit ? item : top),
      null,
    );
    const worst = money.reduce<(typeof money)[number] | null>(
      (low, item) => (!low || item.profit < low.profit ? item : low),
      null,
    );
    // People from stored credit snapshots, weighted by the user's own library.
    type Person = { id: number; name: string; profilePath: string | null };
    const tally = (key: 'cast' | 'directors') => {
      const map = new Map<number, Person & { count: number; ratings: number[] }>();
      for (const entry of entries) {
        const people = entry.media.people as { cast?: Person[]; directors?: Person[] } | null;
        for (const person of people?.[key] ?? []) {
          const current = map.get(person.id) ?? { ...person, count: 0, ratings: [] };
          current.count += 1;
          if (entry.rating) current.ratings.push(entry.rating);
          map.set(person.id, current);
        }
      }
      return [...map.values()]
        .sort((a, b) => b.count - a.count || (mean(b.ratings) ?? 0) - (mean(a.ratings) ?? 0))
        .slice(0, key === 'cast' ? 12 : 8)
        .map((person) => ({
          id: person.id,
          name: person.name,
          profilePath: person.profilePath,
          count: person.count,
          meanScore: person.ratings.length ? Math.round(mean(person.ratings)!) : null,
        }));
    };
    const compared = entries.flatMap((entry) =>
      entry.rating && entry.media.communityRating
        ? [{ entry, rating: entry.rating, community: Math.round(entry.media.communityRating) }]
        : [],
    );
    const deltas = compared.map((item) => item.rating - item.entry.media.communityRating!);
    const differences = (direction: 1 | -1) =>
      compared
        .filter((item) => (item.rating - item.community) * direction >= 10)
        .sort(
          (a, b) =>
            (b.rating - b.community) * direction - (a.rating - a.community) * direction ||
            (b.entry.media.voteCount ?? 0) - (a.entry.media.voteCount ?? 0),
        )
        .slice(0, 3)
        .map((item) => ({
          media: mediaCard(item.entry.media, names),
          rating: item.rating,
          community: item.community,
        }));
    // Reach by TMDB votes: under 1,000 is niche, from 10,000 on a blockbuster.
    const reach = { niche: 0, known: 0, blockbuster: 0 };
    for (const entry of listed) {
      const votes = entry.media.voteCount;
      if (!votes) continue;
      reach[votes < 1000 ? 'niche' : votes < 10000 ? 'known' : 'blockbuster'] += 1;
    }
    const summary = (kind: 'MOVIE' | 'TV'): TypeSummary => {
      const own = visibleEntries.filter((entry) => entry.media.type === kind);
      const views = allEvents.filter((event) => event.media.type === kind);
      const scores = own.flatMap((entry) => (entry.rating ? [entry.rating] : []));
      return {
        titles: own.filter((entry) => entry.status !== null).length,
        completed: own.filter((entry) => entry.status === 'COMPLETED').length,
        views: views.length,
        unique: new Set(views.map((event) => event.episodeId ?? event.mediaId)).size,
        minutes: views.reduce((sum, event) => sum + Math.max(0, event.runtimeMinutes), 0),
        meanScore: mean(scores),
        rated: scores.length,
      };
    };
    return {
      byType: { MOVIE: summary('MOVIE'), TV: summary('TV') },
      statuses: trackingStatus.options
        .filter((status) => statusCounts.has(status))
        .map((status) => ({ status, count: statusCounts.get(status)! })),
      ...summarizeWatches(events),
      total: listed.length,
      favorites: entries.filter((entry) => entry.favorite).length,
      rated: ratings.length,
      meanScore: mean(ratings),
      medianScore: median(ratings),
      types: (['MOVIE', 'TV'] as const).map((type) => ({ type, count: typeCounts.get(type) ?? 0 })),
      scores: Array.from({ length: 10 }, (_, index) => (index + 1) * 10).map((bucket) => ({
        bucket,
        count: scoreCounts.get(bucket) ?? 0,
      })),
      genres: [...genreStats.entries()]
        .map(([id, value]) => ({
          id,
          ids: [...value.ids].sort().join(','),
          name: value.name,
          count: value.count,
          movies: value.movies,
          shows: value.shows,
          favorites: value.favorites,
          minutes: value.minutes,
          meanScore: value.ratings.length ? Math.round(mean(value.ratings)!) : null,
          // Best rated first, then favourites, then the most recently changed.
          top: [...value.entries]
            .sort(
              (a, b) =>
                (b.rating ?? 0) - (a.rating ?? 0) ||
                Number(b.favorite) - Number(a.favorite) ||
                b.updatedAt.getTime() - a.updatedAt.getTime(),
            )
            .slice(0, 4)
            .map((entry) => mediaCard(entry.media, names)),
        }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
        .slice(0, 16),
      decades: [...decades.entries()]
        .map(([decade, value]) => ({ decade, count: value }))
        .sort((a, b) => a.decade - b.decade),
      monthly: months.map((month) => ({ month, ...monthly.get(month)! })),
      daily: days.map((day) => ({ day, ...daily.get(day)! })),
      incompleteRuntimeViews: events.filter((event) => event.runtimeMinutes === 0).length,
      timezone,
      weekdays: weekdays.map((views, weekday) => ({ weekday, views })),
      typeMinutes: (['MOVIE', 'TV'] as const).map((type) => ({ type, minutes: typeMinutes[type] })),
      communityDelta: mean(deltas),
      communityDetail: {
        compared: compared.length,
        agreement: compared.length
          ? Math.round(
              (compared.filter((item) => Math.abs(item.rating - item.community) <= 10).length /
                compared.length) *
                100,
            ) / 100
          : null,
        higher: differences(1),
        lower: differences(-1),
      },
      reach,
      boxOffice: {
        movies: watchedMovies.length,
        withData: withMoney.length,
        budget: withMoney.reduce((sum, entry) => sum + entry.media.budget!, 0),
        revenue: withMoney.reduce((sum, entry) => sum + entry.media.revenue!, 0),
        profit: money.reduce((sum, item) => sum + item.profit, 0),
        profitable: money.filter((item) => item.profit > 0).length,
        best: best
          ? { media: mediaCard(best.entry.media, names), profit: best.profit, roi: best.roi }
          : null,
        worst:
          worst && worst !== best
            ? { media: mediaCard(worst.entry.media, names), profit: worst.profit, roi: worst.roi }
            : null,
      },
      people: { cast: tally('cast'), directors: tally('directors') },
      peopleCoverage: {
        withData: entries.filter((entry) => entry.media.people !== null).length,
        total: entries.length,
      },
    };
  }
}
