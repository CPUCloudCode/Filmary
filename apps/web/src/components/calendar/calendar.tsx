'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  CalendarDays,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Clock3,
  Film,
  Loader2,
  MonitorPlay,
  Play,
  Plus,
  Sparkles,
  Tv,
} from 'lucide-react';
import { Button, Select } from '@taleshelf/ui';
import {
  seasonKeyFor,
  seasonKeyPattern,
  shiftSeason,
  type CalendarReleases,
  type CalendarSeasonItem,
  type CalendarSeasonPage,
  type CalendarShowEpisode,
  type CalendarUpcoming,
  type CalendarWeek,
  type ContinueItem,
  type Genre,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { episodeCode, tmdbImage } from '../../lib/format';
import { useActions, useLibraryIndex } from '../../lib/hooks';
import { useI18n, type MessageKey } from '../../i18n';
import { intlLocales } from '../../i18n/core';
import { useSession } from '../shell/providers';
import { PosterImage, StatusMenu } from '../shared/media/media';
import { EmptyState, ErrorState, PageHeader } from '../shared/feedback/states';
import { DigestButton } from '../account/daily-digest';
import { CalendarFeedButton } from './calendar-feed';
import { OwnProviderBadge, ProviderLogo, useStreaming } from '../planning/streaming';
import { useToast } from '../shared/feedback/toast';
import { QuickPlan } from '../planning/quick-plan';
import { UpcomingParties } from '../parties/parties';
import { MyCalendar } from './my-calendar';
import { ScrollStrip } from '../shared/media/scroll-strip';
import { mediaHref } from '../../lib/links';

type View = 'week' | 'season' | 'movies';
const views: { id: View; key: MessageKey; icon: typeof Tv }[] = [
  { id: 'week', key: 'calendar.week', icon: CalendarDays },
  { id: 'season', key: 'calendar.season', icon: CalendarRange },
  { id: 'movies', key: 'calendar.movies', icon: Clapperboard },
];

export function CalendarPage() {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const requested = params.get('view') as View | null;
  // Signed out: the personal week makes no sense, the season chart is the public entry.
  const view: View =
    requested && views.some((item) => item.id === requested)
      ? requested
      : session.user || loading
        ? 'week'
        : 'season';
  function go(next: View) {
    router.replace(path + (next === 'week' ? '' : '?view=' + next), { scroll: false });
  }
  return (
    <div className="container page calendar-page">
      <PageHeader
        title={t('calendar.title')}
        description={t('calendar.description')}
        actions={
          session.user ? (
            <div className="button-row">
              <DigestButton />
              <CalendarFeedButton />
            </div>
          ) : undefined
        }
      />
      <nav className="calendar-tabs" aria-label={t('calendar.title')}>
        {views.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-current={view === item.id ? 'page' : undefined}
            onClick={() => go(item.id)}
          >
            <item.icon size={16} aria-hidden="true" /> {t(item.key)}
          </button>
        ))}
      </nav>
      {view === 'week' && <WeekView />}
      {view === 'season' && <SeasonView />}
      {view === 'movies' && <MoviesView />}
    </div>
  );
}

/* ───────────────────────── Meine Woche ───────────────────────── */

function useDayLabel(today: string | undefined) {
  const { t, f } = useI18n();
  const weekday = useMemo(
    () => f.pattern({ weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }),
    [f],
  );
  return (day: string) => {
    if (today && day === today) return t('calendar.today');
    if (today && day === addDays(today, 1)) return t('calendar.tomorrow');
    return weekday.format(new Date(day + 'T00:00:00Z'));
  };
}
function addDays(day: string, days: number) {
  return new Date(new Date(day + 'T00:00:00Z').getTime() + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

function WeekView() {
  const { t, tp } = useI18n();
  const { session, loading } = useSession();
  const [days, setDays] = useState(7);
  const query = useQuery({
    queryKey: ['cal-week', session.user?.id, days],
    enabled: !!session.user,
    // While new titles get their dates in the background, look again shortly.
    refetchInterval: (state) => ((state.state.data?.pending ?? 0) > 0 ? 2000 : false),
    queryFn: () => api<CalendarWeek>('/calendar/week?days=' + days),
  });
  if (!session.user && !loading)
    return (
      <EmptyState icon={CalendarDays} title={t('calendar.loginTitle')}>
        <p>{t('calendar.loginText')}</p>
        <Button asChild>
          <a href="/api/auth/login?returnTo=/calendar">{t('nav.login')}</a>
        </Button>
      </EmptyState>
    );
  return (
    <div className="cal-week">
      <UpcomingParties limit={3} />
      <ContinueStrip />
      <section aria-labelledby="calendar-board-title">
        <div className="calendar-section-head">
          <div className="calendar-head-title">
            <h2 id="calendar-board-title">{t('calendar.upcoming')}</h2>
            {(query.data?.pending ?? 0) > 0 && (
              <span className="calendar-syncing" role="status">
                <Loader2 size={13} className="spin" aria-hidden="true" />
                {t('calendar.pending')}
              </span>
            )}
          </div>
          <div className="segmented" role="group" aria-label={t('calendar.range')}>
            {[7, 14].map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={days === value}
                onClick={() => setDays(value)}
              >
                {tp('calendar.days', value)}
              </button>
            ))}
          </div>
        </div>
        {query.isPending ? (
          <div className="calendar-board is-loading">
            {Array.from({ length: 7 }, (_, index) => (
              <div key={index} className="skeleton cal-day-skeleton" />
            ))}
          </div>
        ) : query.error ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : query.data.tracked === 0 && query.data.trackedMovies === 0 ? (
          <EmptyState icon={Tv} title={t('calendar.noShowsTitle')}>
            <p>{t('calendar.noShowsText')}</p>
            <Button asChild variant="secondary">
              <Link href="/calendar?view=season">{t('calendar.toSeason')}</Link>
            </Button>
          </EmptyState>
        ) : (
          <>
            {query.data.tracked > 0 ? (
              <WeekBoard week={query.data} />
            ) : (
              <div className="inline-empty calendar-empty">
                <Tv size={18} aria-hidden="true" />
                <p>{t('calendar.noShowsShort')}</p>
              </div>
            )}
            {query.data.recent.length > 0 && <RecentList week={query.data} />}
            <UpcomingList week={query.data} />
            <p className="caption calendar-source">
              <Clock3 size={13} aria-hidden="true" />
              {/* One flex item, so the sentence wraps as text. */}
              <span>
                {t('calendar.weekSource', { zone: query.data.timezone })}
                {query.data.timesFromTvmaze && (
                  <>
                    {' '}
                    {t('calendar.timesFrom')}{' '}
                    <a href="https://www.tvmaze.com" target="_blank" rel="noreferrer">
                      TVmaze
                    </a>
                    .
                  </>
                )}
              </span>
            </p>
          </>
        )}
      </section>
      <MyCalendar />
    </div>
  );
}

function WeekBoard({ week }: { week: CalendarWeek }) {
  const { t, tp } = useI18n();
  const label = useDayLabel(week.today);
  const empty = week.days.every((day) => !day.items.length);
  if (empty)
    return (
      <div className="inline-empty calendar-empty">
        <CalendarDays size={18} aria-hidden="true" />
        <p>{t('calendar.nothingUpcoming')}</p>
      </div>
    );
  return (
    <ScrollStrip ordered className="calendar-board" label={t('calendar.upcoming')}>
      {week.days.map((day) => (
        <li
          key={day.date}
          className={
            'cal-day' +
            (day.date === week.today ? ' is-today' : '') +
            (day.items.length ? '' : ' is-empty')
          }
        >
          <h3>
            <span>{label(day.date)}</span>
            {day.items.length > 0 && <small>{tp('calendar.episodes', day.items.length)}</small>}
          </h3>
          {day.items.length ? (
            <ul>
              {day.items.map((item) => (
                <EpisodeCard key={item.episode.id} item={item} timezone={week.timezone} />
              ))}
            </ul>
          ) : (
            <p className="cal-day-empty">{t('calendar.free')}</p>
          )}
        </li>
      ))}
    </ScrollStrip>
  );
}

function EpisodeCard({ item, timezone }: { item: CalendarShowEpisode; timezone: string }) {
  const { t, f } = useI18n();
  const time = useMemo(
    () => f.pattern({ hour: '2-digit', minute: '2-digit', timeZone: timezone }),
    [f, timezone],
  );
  const { media, episode } = item;
  return (
    <li
      className={
        'calendar-episode' + (episode.seen ? ' is-seen' : '') + (item.waiting ? ' is-waiting' : '')
      }
    >
      <Link href={mediaHref(media) + '?tab=episodes'} className="calendar-episode-link">
        <span className="calendar-episode-poster">
          <PosterImage path={media.posterPath} title={media.title} type="TV" size="w185" />
        </span>
        <span className="calendar-episode-body">
          <strong>{media.title}</strong>
          <span className="calendar-episode-code">
            {episodeCode(episode.season, episode.number)}
            {episode.airsAt && (
              <time dateTime={episode.airsAt}>{time.format(new Date(episode.airsAt))}</time>
            )}
          </span>
          {episode.title && <span className="calendar-episode-title">{episode.title}</span>}
          <span className="calendar-episode-tags">
            {episode.premiere && (
              <span className="calendar-tag is-premiere">
                {t(episode.season === 1 ? 'calendar.seriesPremiere' : 'calendar.premiere')}
              </span>
            )}
            {episode.finale && (
              <span className="calendar-tag is-finale">{t('calendar.finale')}</span>
            )}
            {item.waiting && !episode.seen && (
              <span className="calendar-tag is-waiting">
                {item.waiting.until
                  ? t('plan.waitingUntil', { date: f.date(item.waiting.until) ?? '' })
                  : t('plan.waiting')}
              </span>
            )}
            {episode.seen && (
              <span className="calendar-tag is-seen">
                <Check size={11} strokeWidth={3} aria-hidden="true" /> {t('calendar.seen')}
              </span>
            )}
          </span>
        </span>
      </Link>
      <OwnProviderBadge providers={item.streaming} />
    </li>
  );
}

/** Calendar distance: days up to two months, then months ("in 4 Monaten"). */
function useCountdown() {
  const { t, f, locale } = useI18n();
  const months = useMemo(
    () => new Intl.RelativeTimeFormat(intlLocales[locale], { numeric: 'auto' }),
    [locale],
  );
  return (day: string, today: string) => {
    if (day === today) return t('calendar.today');
    const days = Math.round(
      (new Date(day + 'T00:00:00Z').getTime() - new Date(today + 'T00:00:00Z').getTime()) /
        86_400_000,
    );
    return days <= 60 ? f.relativeDay(day) : months.format(Math.round(days / 30.44), 'month');
  };
}

/** Planned and watched titles with their next date beyond the shown days, plus open dates. */
function UpcomingList({ week }: { week: CalendarWeek }) {
  const { t, f } = useI18n();
  const countdown = useCountdown();
  if (!week.upcoming.length && !week.undated.length) return null;
  const label = (item: CalendarUpcoming) =>
    item.kind === 'SEASON_PREMIERE'
      ? t('calendar.next.SEASON_PREMIERE', { season: item.season ?? '' })
      : item.kind === 'EPISODE'
        ? episodeCode(item.season ?? 0, item.number ?? 0)
        : t(('calendar.next.' + item.kind) as MessageKey);
  return (
    <section className="calendar-upcoming" aria-labelledby="calendar-upcoming-title">
      <div className="calendar-section-head">
        <div>
          <h2 id="calendar-upcoming-title">{t('calendar.upcomingTitle')}</h2>
          <p className="muted small">{t('calendar.upcomingText')}</p>
        </div>
      </div>
      {week.upcoming.length > 0 && (
        <ul className="release-grid upcoming-grid">
          {week.upcoming.map((item) => (
            <li key={item.media.id}>
              <Link href={mediaHref(item.media)} className="release-card">
                <span className="release-poster">
                  <PosterImage
                    path={item.media.posterPath}
                    title={item.media.title}
                    type={item.media.type}
                    size="w342"
                  />
                  <span className="upcoming-countdown">{countdown(item.date!, week.today)}</span>
                </span>
                <strong>{item.media.title}</strong>
                <small className={'upcoming-kind is-' + item.kind.toLowerCase()}>
                  {item.media.type === 'MOVIE' ? (
                    item.kind === 'DIGITAL' ? (
                      <MonitorPlay size={12} aria-hidden="true" />
                    ) : (
                      <Clapperboard size={12} aria-hidden="true" />
                    )
                  ) : (
                    <Tv size={12} aria-hidden="true" />
                  )}
                  {label(item)}
                </small>
                <small>{f.date(item.date) ?? item.date}</small>
                {item.later && (
                  <small className="upcoming-later">
                    {t('calendar.digitalLater', {
                      date: f.date(item.later.date) ?? item.later.date,
                    })}
                  </small>
                )}
              </Link>
              <OwnProviderBadge providers={item.streaming} />
            </li>
          ))}
        </ul>
      )}
      {week.undated.length > 0 && (
        <div className="upcoming-undated">
          <h3>{t('calendar.undated')}</h3>
          <ul>
            {week.undated.map((item) => (
              <li key={item.media.id}>
                <Link href={mediaHref(item.media)}>
                  {item.media.type === 'MOVIE' ? (
                    <Film size={13} aria-hidden="true" />
                  ) : (
                    <Tv size={13} aria-hidden="true" />
                  )}
                  {item.media.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function RecentList({ week }: { week: CalendarWeek }) {
  const { t } = useI18n();
  const label = useDayLabel(week.today);
  return (
    <section className="calendar-recent" aria-labelledby="calendar-recent-title">
      <h3 id="calendar-recent-title">
        <Sparkles size={15} aria-hidden="true" /> {t('calendar.recent')}
      </h3>
      <ul>
        {week.recent.map((item) => (
          <li key={item.episode.id}>
            <Link href={mediaHref(item.media) + '?tab=episodes'}>
              <span className="calendar-recent-poster">
                <PosterImage
                  path={item.media.posterPath}
                  title={item.media.title}
                  type="TV"
                  size="w185"
                />
              </span>
              <span>
                <strong>{item.media.title}</strong>
                <small>
                  {episodeCode(item.episode.season, item.episode.number)} ·{' '}
                  {label(item.episode.day)}
                </small>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Next unwatched episode per series, with +1 straight from the calendar. */
function ContinueStrip() {
  const { t, error } = useI18n();
  const { session } = useSession();
  const actions = useActions();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['continue', session.user?.id, 'TV'],
    enabled: !!session.user,
    queryFn: () => api<ContinueItem[]>('/tracking/continue?type=TV'),
  });
  const items = (query.data ?? []).filter((item) => item.nextEpisode);
  if (!items.length) return null;
  async function next(item: ContinueItem) {
    setBusy(item.entry.mediaId);
    try {
      const state = await actions.next(item.entry.mediaId);
      const last = state.events[0]?.episode;
      toast(
        last
          ? t('toast.episodeSeen', {
              title: item.entry.media.title,
              code: episodeCode(last.season, last.number),
            })
          : t('toast.updated', { title: item.entry.media.title }),
      );
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(null);
    }
  }
  return (
    <section className="calendar-continue" aria-labelledby="calendar-continue-title">
      <div className="calendar-section-head">
        <h2 id="calendar-continue-title">{t('calendar.continue')}</h2>
        <Link href="/library?status=WATCHING&type=TV" className="section-link">
          {t('common.showAll')}
        </Link>
      </div>
      <ScrollStrip className="continue-strip" label={t('calendar.continue')}>
        {items.map((item) => {
          const media = item.entry.media;
          const backdrop = tmdbImage(media.backdropPath, 'w780');
          return (
            <li key={item.entry.id}>
              <Link href={mediaHref(media) + '?tab=episodes'} className="continue-card">
                {backdrop ? (
                  <img src={backdrop} alt="" loading="lazy" decoding="async" />
                ) : (
                  <span className="continue-card-fallback" aria-hidden="true">
                    <Tv size={22} />
                  </span>
                )}
                <span className="continue-card-shade" aria-hidden="true" />
                <span className="continue-card-body">
                  <strong>{media.title}</strong>
                  <span>
                    <Play size={11} fill="currentColor" aria-hidden="true" />
                    {episodeCode(item.nextEpisode!.season, item.nextEpisode!.number)}
                    {item.nextEpisode!.title ? ' · ' + item.nextEpisode!.title : ''}
                  </span>
                </span>
                {item.progress.total ? (
                  <span className="continue-card-bar" aria-hidden="true">
                    <span
                      style={{
                        width:
                          Math.min(100, (item.progress.watched / item.progress.total) * 100) + '%',
                      }}
                    />
                  </span>
                ) : null}
              </Link>
              <OwnProviderBadge providers={item.streaming} />
              <button
                type="button"
                className="continue-plus"
                disabled={busy === item.entry.mediaId}
                onClick={() => void next(item)}
                aria-label={t('home.plusOneAria', { title: media.title })}
              >
                <Plus size={14} strokeWidth={2.8} />1
              </button>
            </li>
          );
        })}
      </ScrollStrip>
    </section>
  );
}

/* ───────────────────────── Saison (AniChart-Stil) ───────────────────────── */

const seasonKinds = ['', 'NEW', 'RETURNING', 'CONTINUING'] as const;

function useSeasonName() {
  const { t } = useI18n();
  return (key: string) => {
    const match = seasonKeyPattern.exec(key);
    if (!match) return key;
    return t(('calendar.season.' + match[2]) as MessageKey) + ' ' + match[1];
  };
}

function SeasonView() {
  const { t, tp, f } = useI18n();
  const { session } = useSession();
  const streaming = useStreaming();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const seasonName = useSeasonName();
  const current = seasonKeyFor(new Date().toISOString().slice(0, 10));
  const season =
    params.get('season') && seasonKeyPattern.test(params.get('season')!)
      ? params.get('season')!
      : current;
  const kind = (params.get('kind') ?? '') as (typeof seasonKinds)[number];
  const genre = params.get('genre') ?? '';
  const sort = params.get('sort') ?? 'popularity';
  const mine = params.get('mine') === 'true';
  function update(next: Record<string, string>) {
    const value = new URLSearchParams(params.toString());
    value.set('view', 'season');
    for (const [key, item] of Object.entries(next)) {
      if (item) value.set(key, item);
      else value.delete(key);
    }
    router.replace(path + '?' + value.toString(), { scroll: false });
  }
  const genres = useQuery({
    queryKey: ['genres', 'TV'],
    staleTime: 3600000,
    queryFn: () => api<{ genres: Genre[] }>('/catalog/genres?type=TV'),
  });
  const filters = {
    season,
    ...(kind ? { kind } : {}),
    ...(genre ? { genre } : {}),
    ...(mine ? { mine: 'true' } : {}),
    ...(sort !== 'popularity' ? { sort } : {}),
  };
  const query = useInfiniteQuery({
    queryKey: ['calendar-season', session.user?.id, filters],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api<CalendarSeasonPage>(
        '/calendar/season?' + new URLSearchParams({ ...filters, page: String(pageParam) }),
      ),
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  });
  const first = query.data?.pages[0];
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const available = first?.available ?? [];
  const has = (key: string) => available.some((item) => item.season === key);
  const previous = shiftSeason(season, -1);
  const next = shiftSeason(season, 1);
  return (
    <div className="calendar-season">
      <div className="season-switch">
        <button
          type="button"
          className="icon-button"
          disabled={!has(previous)}
          onClick={() => update({ season: previous })}
          aria-label={seasonName(previous)}
          title={seasonName(previous)}
        >
          <ChevronLeft size={20} />
        </button>
        <h2>{seasonName(season)}</h2>
        <button
          type="button"
          className="icon-button"
          disabled={!has(next)}
          onClick={() => update({ season: next })}
          aria-label={seasonName(next)}
          title={seasonName(next)}
        >
          <ChevronRight size={20} />
        </button>
        {season !== current && (
          <button
            type="button"
            className="text-button small"
            onClick={() => update({ season: '' })}
          >
            {t('calendar.currentSeason')}
          </button>
        )}
      </div>
      <div className="season-filters">
        <div className="segmented season-kinds" role="group" aria-label={t('calendar.kind')}>
          {seasonKinds.map((value) => (
            <button
              key={value || 'all'}
              type="button"
              aria-pressed={kind === value}
              onClick={() => update({ kind: value })}
            >
              {t(('calendar.kind.' + (value || 'ALL')) as MessageKey)}
              {first && (
                <small>
                  {value
                    ? first.counts[value]
                    : first.counts.NEW + first.counts.RETURNING + first.counts.CONTINUING}
                </small>
              )}
            </button>
          ))}
        </div>
        <div className="season-filter-fields">
          <Select
            label={t('filter.genre')}
            value={genre}
            onValueChange={(value) => update({ genre: value })}
            options={[
              { value: '', label: t('lib.allGenres') },
              ...(genres.data?.genres ?? [])
                .map((item) => ({ value: String(item.id), label: item.name }))
                .sort((a, b) => a.label.localeCompare(b.label)),
            ]}
          />
          <Select
            label={t('filter.sort')}
            value={sort}
            onValueChange={(value) => update({ sort: value === 'popularity' ? '' : value })}
            options={(['popularity', 'start', 'next', 'title'] as const).map((value) => ({
              value,
              label: t(('calendar.sort.' + value) as MessageKey),
            }))}
          />
          {session.user && (streaming.activeIds.size > 0 || mine) && (
            <button
              type="button"
              className={'mine-toggle' + (mine ? ' is-on' : '')}
              aria-pressed={mine}
              onClick={() => update({ mine: mine ? '' : 'true' })}
            >
              <MonitorPlay size={16} aria-hidden="true" /> {t('searchUi.mine')}
            </button>
          )}
        </div>
      </div>
      {query.isPending ? (
        <div className="season-grid">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="skeleton season-card-skeleton" />
          ))}
        </div>
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !available.length ? (
        <EmptyState icon={CalendarRange} title={t('calendar.seasonPreparing')}>
          <p>{t('calendar.seasonPreparingText')}</p>
        </EmptyState>
      ) : !items.length ? (
        <EmptyState icon={CalendarRange} title={t('calendar.seasonEmpty')}>
          <p>{t(has(season) ? 'calendar.seasonEmptyText' : 'calendar.seasonMissingText')}</p>
        </EmptyState>
      ) : (
        <>
          <p className="result-count">{tp('common.titles', first!.total)}</p>
          <ul className="season-grid">
            {items.map((item) => (
              <SeasonCard key={item.media.id} item={item} />
            ))}
          </ul>
          {query.hasNextPage && (
            <div className="load-more">
              <Button
                variant="secondary"
                onClick={() => void query.fetchNextPage()}
                disabled={query.isFetchingNextPage}
              >
                {query.isFetchingNextPage ? t('common.loading') : t('common.loadMore')}
              </Button>
            </div>
          )}
        </>
      )}
      {first?.updatedAt && (
        <p className="caption calendar-source">
          {t('calendar.seasonSource', { date: f.dateTime(first.updatedAt) ?? '' })}
        </p>
      )}
    </div>
  );
}

function SeasonCard({ item }: { item: CalendarSeasonItem }) {
  const { t, f } = useI18n();
  const { session } = useSession();
  const { map } = useLibraryIndex();
  const { media } = item;
  const entry = map.get(media.id);
  const today = new Date().toISOString().slice(0, 10);
  const next = item.nextEpisode;
  return (
    <li className="season-card">
      <div className="season-card-poster-host quick-plan-host">
        <Link href={mediaHref(media)} className="season-card-poster" tabIndex={-1}>
          <PosterImage path={media.posterPath} title={media.title} type="TV" size="w342" />
          {next?.date && (
            <span className="season-card-countdown">
              <small>{episodeCode(next.season, next.number)}</small>
              {next.date === today ? t('calendar.today') : f.relativeDay(next.date)}
            </span>
          )}
        </Link>
        <QuickPlan media={media} />
      </div>
      <div className="season-card-body">
        <div className="season-card-head">
          <span className={'season-kind is-' + item.kind.toLowerCase()}>
            {item.kind === 'RETURNING' && item.seasonNumber
              ? t('calendar.kindSeason', { number: item.seasonNumber })
              : t(('calendar.kind.' + item.kind) as MessageKey)}
          </span>
          {item.network && (
            <span className="season-network" title={item.network.name}>
              {item.network.logoPath ? (
                <img
                  src={tmdbImage(item.network.logoPath, 'w92')!}
                  alt={item.network.name}
                  loading="lazy"
                />
              ) : (
                item.network.name
              )}
            </span>
          )}
        </div>
        <h3>
          <Link href={mediaHref(media)}>{media.title}</Link>
        </h3>
        <p className="season-card-date">
          {item.startDate
            ? t(item.startDate > today ? 'calendar.starts' : 'calendar.started', {
                date: f.date(item.startDate) ?? item.startDate,
              })
            : next?.date
              ? t('calendar.nextOn', {
                  code: episodeCode(next.season, next.number),
                  date: f.date(next.date) ?? next.date,
                })
              : t('calendar.running')}
        </p>
        {media.genres.length > 0 && (
          <ul className="season-card-genres">
            {media.genres.slice(0, 3).map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        )}
        {media.overview && <p className="season-card-overview">{media.overview}</p>}
        <div className="season-card-foot">
          {item.streaming?.length ? (
            <span
              className="season-card-providers"
              title={item.streaming.map((p) => p.name).join(', ')}
            >
              {item.streaming.slice(0, 3).map((provider) => (
                <ProviderLogo key={provider.id} provider={provider} size={22} />
              ))}
              <span className="sr-only">
                {t('streaming.tileAria', { names: item.streaming.map((p) => p.name).join(', ') })}
              </span>
            </span>
          ) : (
            <span />
          )}
          {session.user && (
            <StatusMenu
              media={media}
              entry={entry}
              trigger={
                <Button size="sm" variant={entry?.status ? 'secondary' : 'primary'}>
                  {entry?.status ? <Check size={14} /> : <Plus size={14} />}
                  {entry?.status ? t('calendar.onList') : t('calendar.addToList')}
                </Button>
              }
            />
          )}
        </div>
      </div>
    </li>
  );
}

/* ───────────────────────── Filmstarts ───────────────────────── */

/** Monday of the ISO week of a day. */
function weekStart(day: string) {
  const date = new Date(day + 'T00:00:00Z');
  return addDays(day, -((date.getUTCDay() + 6) % 7));
}

function MoviesView() {
  const { t, f } = useI18n();
  const { session } = useSession();
  const streaming = useStreaming();
  const [kind, setKind] = useState<'' | 'CINEMA' | 'DIGITAL'>('');
  const [mine, setMine] = useState(false);
  useEffect(() => {
    if (!streaming.activeIds.size) setMine(false);
  }, [streaming.activeIds.size]);
  const query = useQuery({
    queryKey: ['calendar-releases', session.user?.id, kind, mine],
    refetchInterval: (state) => (state.state.data?.pending ? 20000 : false),
    queryFn: () =>
      api<CalendarReleases>(
        '/calendar/releases?' +
          new URLSearchParams({ ...(kind ? { kind } : {}), ...(mine ? { mine: 'true' } : {}) }),
      ),
  });
  const today = new Date().toISOString().slice(0, 10);
  const range = useMemo(() => f.pattern({ day: 'numeric', month: 'short', timeZone: 'UTC' }), [f]);
  const groups = useMemo(() => {
    const map = new Map<string, NonNullable<typeof query.data>['items']>();
    for (const item of query.data?.items ?? []) {
      const key = weekStart(item.date);
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    // From last week on: recent starts stay visible, older ones would push this week down.
    const from = addDays(weekStart(today), -7);
    return [...map.entries()].filter(([start]) => start >= from);
  }, [query.data, today]);
  const thisWeek = weekStart(today);
  const weekLabel = (start: string) => {
    if (start === thisWeek) return t('calendar.thisWeek');
    if (start === addDays(thisWeek, 7)) return t('calendar.nextWeek');
    if (start === addDays(thisWeek, -7)) return t('calendar.lastWeek');
    return (
      range.format(new Date(start + 'T00:00:00Z')) +
      ' – ' +
      range.format(new Date(addDays(start, 6) + 'T00:00:00Z'))
    );
  };
  const country = query.data ? (f.region(query.data.region) ?? query.data.region) : '';
  return (
    <div className="calendar-movies">
      <div className="season-filters">
        <div className="segmented" role="group" aria-label={t('calendar.kind')}>
          {(['', 'CINEMA', 'DIGITAL'] as const).map((value) => (
            <button
              key={value || 'all'}
              type="button"
              aria-pressed={kind === value}
              onClick={() => setKind(value)}
            >
              {value === 'CINEMA' ? (
                <Clapperboard size={14} aria-hidden="true" />
              ) : value === 'DIGITAL' ? (
                <MonitorPlay size={14} aria-hidden="true" />
              ) : (
                <Film size={14} aria-hidden="true" />
              )}
              {t(('calendar.release.' + (value || 'ALL')) as MessageKey)}
            </button>
          ))}
        </div>
        <div className="season-filter-fields">
          {country && (
            <span className="calendar-country">
              {t('calendar.releasesIn', { country })}{' '}
              {session.user && (
                <Link href="/settings?section=streaming" className="text-button small">
                  {t('calendar.changeCountry')}
                </Link>
              )}
            </span>
          )}
          {session.user && streaming.activeIds.size > 0 && (
            <button
              type="button"
              className={'mine-toggle' + (mine ? ' is-on' : '')}
              aria-pressed={mine}
              onClick={() => setMine(!mine)}
            >
              <MonitorPlay size={16} aria-hidden="true" /> {t('searchUi.mine')}
            </button>
          )}
        </div>
      </div>
      {query.isPending ? (
        <div className="release-grid">
          {Array.from({ length: 12 }, (_, index) => (
            <div key={index} className="skeleton release-skeleton" />
          ))}
        </div>
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.pending ? (
        <EmptyState icon={Clapperboard} title={t('calendar.releasesPreparing')}>
          <p>{t('calendar.releasesPreparingText', { country })}</p>
        </EmptyState>
      ) : !groups.length ? (
        <EmptyState icon={Clapperboard} title={t('calendar.releasesEmpty')}>
          <p>{t('calendar.releasesEmptyText')}</p>
        </EmptyState>
      ) : (
        groups.map(([start, items]) => (
          <section
            key={start}
            className={'release-week' + (start === thisWeek ? ' is-current' : '')}
            aria-label={weekLabel(start)}
          >
            <h2>{weekLabel(start)}</h2>
            <ul className="release-grid">
              {items.map((item) => (
                <li
                  key={item.media.id + item.kind}
                  className={'quick-plan-host' + (item.date < today ? ' is-past' : '')}
                >
                  <QuickPlan media={item.media} />
                  <Link href={mediaHref(item.media)} className="release-card">
                    <span className="release-poster">
                      <PosterImage
                        path={item.media.posterPath}
                        title={item.media.title}
                        type="MOVIE"
                        size="w342"
                      />
                      <span className={'release-kind is-' + item.kind.toLowerCase()}>
                        {item.kind === 'CINEMA' ? (
                          <Clapperboard size={12} aria-hidden="true" />
                        ) : (
                          <MonitorPlay size={12} aria-hidden="true" />
                        )}
                        {t(
                          item.kind === 'CINEMA'
                            ? 'calendar.release.CINEMA'
                            : 'calendar.release.DIGITAL_SHORT',
                        )}
                      </span>
                    </span>
                    <strong>{item.media.title}</strong>
                    <small>
                      {item.date === today ? t('calendar.today') : (f.date(item.date) ?? item.date)}
                    </small>
                  </Link>
                  <OwnProviderBadge providers={item.streaming} />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      {query.data?.updatedAt && (
        <p className="caption calendar-source">
          {t('calendar.releasesSource', { date: f.dateTime(query.data.updatedAt) ?? '' })}
        </p>
      )}
    </div>
  );
}
