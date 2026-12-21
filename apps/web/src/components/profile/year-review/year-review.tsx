'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo, type CSSProperties } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  CalendarCheck,
  CalendarClock,
  Clapperboard,
  Flame,
  MessageSquareText,
  Play,
  Trophy,
  Tv,
} from 'lucide-react';
import type { YearReview, YearReviewTitle } from '@taleshelf/contracts';
import { Button } from '@taleshelf/ui';
import { api } from '@taleshelf/ui/api';
import { useYearReviewWindow } from '../../../lib/hooks';
import { episodeCode, tmdbImage } from '../../../lib/format';
import { useScore } from '../../../lib/score';
import { useI18n } from '../../../i18n';
import { intlLocales } from '../../../i18n/core';
import { useSession } from '../../shell/providers';
import { PosterImage } from '../../shared/media/media';
import { startNavigationProgress } from '../../shell/navigation-progress';
import { EmptyState, ErrorState, LoginPrompt } from '../../shared/feedback/states';
import { YearStory } from './year-story';
import { YearShareButton } from './year-share';
import { PlaceBadge } from '../../library/editor/watch-details';
import { YearBooks } from './year-books';
import { mediaHref } from '../../../lib/links';

/** Whole hours, with one decimal below ten hours so short years don't round up visibly. */
function hours(minutes: number) {
  const value = minutes / 60;
  return value < 10 ? Math.round(value * 10) / 10 : Math.round(value);
}

function TitleList({ items, kind }: { items: YearReviewTitle[]; kind: 'TV' | 'MOVIE' }) {
  const { tp, f } = useI18n();
  const score = useScore();
  return (
    <ol className="year-titles">
      {items.map((item, index) => (
        <li key={item.media.id}>
          <span className="year-rank">{index + 1}</span>
          <Link href={mediaHref(item.media)} className="year-title">
            <span className="year-title-poster">
              <PosterImage
                path={item.media.posterPath}
                title={item.media.title}
                type={item.media.type}
                size="w154"
              />
            </span>
            <span className="year-title-text">
              <strong>{item.media.title}</strong>
              <span>
                {kind === 'TV' ? tp('year.episodeCount', item.views) : tp('year.views', item.views)}
                {item.minutes > 0 ? ' · ' + f.runtime(item.minutes) : ''}
              </span>
            </span>
            {item.rating !== null && <span className="year-score">{score.show(item.rating)}</span>}
          </Link>
        </li>
      ))}
    </ol>
  );
}

/**
 * Viewings without a real date (catch-up, imports without date) belong to no year. Says how many
 * there are, so "1 film" next to a library of hundreds does not look like a bug.
 */
function UndatedNote({ undated }: { undated: YearReview['undated'] }) {
  const { t, tp } = useI18n();
  if (!undated.movies && !undated.episodes) return null;
  const parts = [
    undated.movies ? tp('year.undatedMovies', undated.movies) : null,
    undated.episodes ? tp('year.undatedEpisodes', undated.episodes) : null,
  ].filter(Boolean);
  return (
    <p className="notice year-undated">
      {t('year.undated', { what: parts.join(t('year.undatedAnd')) })}
    </p>
  );
}

/** Personal year in review from the own dated viewings; private to the signed-in person. */
export function YearReviewPage() {
  const { t, tp, f, locale } = useI18n();
  const { session, loading } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const requested = Number(params.get('year')) || undefined;
  const story = params.get('story') === '1';
  /** Opens/closes the story through the URL, so it can be linked from the home page. */
  function setStory(open: boolean, year?: number) {
    const next = new URLSearchParams(params.toString());
    if (year) next.set('year', String(year));
    if (open) next.set('story', '1');
    else next.delete('story');
    const query = next.toString();
    router.replace(path + (query ? '?' + query : ''), { scroll: false });
  }
  // Open in December only; outside it the page explains when it opens.
  const yearWindow = useYearReviewWindow().data;
  const query = useQuery({
    queryKey: ['year-review', session.user?.id, requested ?? 'current'],
    enabled: !!session.user && yearWindow?.open === true,
    queryFn: () => api<YearReview>('/year-review' + (requested ? '?year=' + requested : '')),
    // Switching years keeps the current one on screen (dimmed) until the next has loaded.
    placeholderData: keepPreviousData,
  });
  const monthName = useMemo(
    () => new Intl.DateTimeFormat(intlLocales[locale], { month: 'short', timeZone: 'UTC' }),
    [locale],
  );
  const monthLong = useMemo(
    () => new Intl.DateTimeFormat(intlLocales[locale], { month: 'long', timeZone: 'UTC' }),
    [locale],
  );
  const weekdayName = useMemo(
    () => new Intl.DateTimeFormat(intlLocales[locale], { weekday: 'long', timeZone: 'UTC' }),
    [locale],
  );
  const weekdayShort = useMemo(
    () => new Intl.DateTimeFormat(intlLocales[locale], { weekday: 'short', timeZone: 'UTC' }),
    [locale],
  );

  if (!session.user && !loading)
    return (
      <div className="container page">
        <LoginPrompt
          title={t('year.nav')}
          text={t('year.loginText')}
          returnTo={path + (requested ? '?year=' + requested : '')}
        />
      </div>
    );
  if (yearWindow && !yearWindow.open)
    return (
      <div className="container page">
        <EmptyState icon={CalendarClock} title={t('year.closedTitle')}>
          <p>
            {t('year.closedText', {
              year: yearWindow.year,
              date: new Intl.DateTimeFormat(intlLocales[locale], {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
                timeZone: 'UTC',
              }).format(new Date(yearWindow.opensOn + 'T00:00:00Z')),
            })}
          </p>
          <Button asChild>
            <Link href="/profile/stats">{t('year.closedStats')}</Link>
          </Button>
        </EmptyState>
      </div>
    );
  if (query.error)
    return (
      <div className="container page">
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  const data = query.data;
  if (!data)
    return (
      <div className="container page year-page">
        <div className="skeleton year-skeleton" />
      </div>
    );

  const { totals } = data;
  const views = totals.movieViews + totals.episodeViews;
  const empty = views === 0;
  const hasStory = !empty || data.books.finished > 0;
  const maxMonth = Math.max(1, ...data.months.map((m) => m.minutes));
  const busiestMonth = data.months.reduce((best, m) => (m.minutes > best.minutes ? m : best));
  const maxWeekday = Math.max(1, ...data.weekdays.map((d) => d.minutes));
  const favoriteWeekday = data.weekdays.reduce((best, d) => (d.minutes > best.minutes ? d : best));
  const maxGenre = Math.max(1, ...data.genres.map((g) => g.minutes));
  // 2024-01-01 was a Monday, so ISO weekday n maps to January n of that year.
  const weekdayDate = (weekday: number) => new Date(Date.UTC(2024, 0, weekday));
  const monthDate = (month: number) => new Date(Date.UTC(2024, month - 1, 1));
  const change =
    data.previous && data.previous.minutes > 0
      ? (totals.minutes - data.previous.minutes) / data.previous.minutes
      : null;
  const backdrop = tmdbImage(
    data.topShows[0]?.media.backdropPath ?? data.topMovies[0]?.media.backdropPath ?? null,
    'w1280',
  );

  return (
    <div
      className={'container page year-page' + (query.isPlaceholderData ? ' is-switching' : '')}
      aria-busy={query.isPlaceholderData}
    >
      <header className="year-hero">
        {backdrop && <img className="year-hero-art" src={backdrop} alt="" />}
        <div className="year-hero-body">
          <p className="year-kicker">{t('year.nav')}</p>
          <h1>{t('year.title', { year: data.year })}</h1>
          <p className="year-intro">{t('year.intro')}</p>
          {data.partial && <p className="year-partial">{t('year.partial')}</p>}
          {hasStory && (
            <div className="year-hero-actions">
              <button
                type="button"
                className="story-button is-primary year-story-open"
                onClick={() => setStory(true, data.year)}
              >
                <Play size={15} /> {t('story.open')}
              </button>
              <YearShareButton data={data} />
            </div>
          )}
          {data.years.length > 1 && (
            <nav className="year-switch" aria-label={t('year.select')}>
              {data.years.map((year) => (
                <button
                  key={year}
                  type="button"
                  // The chosen year lights up right away, even while it still loads.
                  aria-current={year === (requested ?? data.year) ? 'page' : undefined}
                  onClick={() => {
                    if (year === (requested ?? data.year)) return;
                    startNavigationProgress();
                    router.replace(path + '?year=' + year, { scroll: false });
                  }}
                >
                  {year}
                </button>
              ))}
            </nav>
          )}
        </div>
        {!empty && (
          <div className="year-hero-stat">
            <span className="year-hero-label">{t('year.watchtime')}</span>
            <strong>{f.number(hours(totals.minutes), 1)}</strong>
            <span className="year-hero-unit">{tp('year.hoursUnit', hours(totals.minutes))}</span>
            {totals.minutes >= 1440 && (
              <span className="year-hero-note">
                {t('year.daysEquivalent', { value: f.number(totals.minutes / 1440, 1) })}
              </span>
            )}
            {change !== null && (
              <span className={'year-change ' + (change >= 0 ? 'is-up' : 'is-down')}>
                {t('year.vsPrevious', {
                  value: (change >= 0 ? '+' : '−') + f.percent(Math.abs(change)),
                  year: data.year - 1,
                })}
              </span>
            )}
          </div>
        )}
      </header>

      {(data.previous || data.books.previous > 0) && (
        <section className="panel year-comparison" aria-labelledby="year-comparison-title">
          <div className="panel-head">
            <h2 id="year-comparison-title">{t('yb.comparison')}</h2>
          </div>
          {data.partial && <p className="caption">{t('yb.comparisonPartial')}</p>}
          <table>
            <thead>
              <tr>
                <th scope="col">{t('yb.comparisonMetric')}</th>
                <th scope="col">{data.year}</th>
                <th scope="col">{data.year - 1}</th>
              </tr>
            </thead>
            <tbody>
              {(views > 0 || data.previous) && (
                <>
                  <tr>
                    <th scope="row">{t('year.watchtime')}</th>
                    <td>{f.runtime(totals.minutes) ?? '0'}</td>
                    <td>{f.runtime(data.previous?.minutes ?? 0) ?? '0'}</td>
                  </tr>
                  <tr>
                    <th scope="row">{t('yb.comparisonViews')}</th>
                    <td>{f.number(views)}</td>
                    <td>{f.number(data.previous?.views ?? 0)}</td>
                  </tr>
                </>
              )}
              {(data.books.finished > 0 || data.books.previous > 0) && (
                <>
                  <tr>
                    <th scope="row">{t('yb.finished')}</th>
                    <td>{f.number(data.books.finished)}</td>
                    <td>{f.number(data.books.previous)}</td>
                  </tr>
                  <tr>
                    <th scope="row">{t('yb.comparisonPages')}</th>
                    <td>{f.number(data.books.pages)}</td>
                    <td>{f.number(data.books.previousPages ?? 0)}</td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </section>
      )}
      {empty && data.books.finished > 0 ? (
        <YearBooks books={data.books} monthName={(month) => monthLong.format(monthDate(month))} />
      ) : empty ? (
        <>
          <EmptyState icon={CalendarCheck} title={t('year.empty', { year: data.year })}>
            <p>{t('year.emptyHint')}</p>
          </EmptyState>
          <UndatedNote undated={data.undated} />
        </>
      ) : (
        <>
          <dl className="year-stats">
            <div>
              <dt>
                <Clapperboard size={15} aria-hidden="true" /> {t('year.movies')}
              </dt>
              <dd>{f.number(totals.movies)}</dd>
              <span>{tp('year.views', totals.movieViews)}</span>
            </div>
            <div>
              <dt>
                <Tv size={15} aria-hidden="true" /> {t('year.shows')}
              </dt>
              <dd>{f.number(totals.shows)}</dd>
              <span>{tp('year.episodeCount', totals.episodes)}</span>
            </div>
            <div>
              <dt>
                <CalendarCheck size={15} aria-hidden="true" /> {t('year.activeDays')}
              </dt>
              <dd>{f.number(totals.activeDays)}</dd>
            </div>
            <div>
              <dt>
                <Flame size={15} aria-hidden="true" /> {t('year.streak')}
              </dt>
              <dd>{f.number(totals.longestStreak)}</dd>
              <span>{tp('year.daysUnit', totals.longestStreak)}</span>
            </div>
            <div>
              <dt>
                <Trophy size={15} aria-hidden="true" /> {t('year.completed')}
              </dt>
              <dd>{f.number(totals.completedShows)}</dd>
            </div>
            <div>
              <dt>
                <MessageSquareText size={15} aria-hidden="true" /> {t('year.reviews')}
              </dt>
              <dd>{f.number(totals.reviews)}</dd>
            </div>
          </dl>
          <UndatedNote undated={data.undated} />

          <div className="year-grid">
            <section className="panel year-months" aria-labelledby="year-months-title">
              <div className="panel-head">
                <h2 id="year-months-title">{t('year.months')}</h2>
              </div>
              <p className="caption">
                {t('year.busiestMonth', { month: monthLong.format(monthDate(busiestMonth.month)) })}
              </p>
              <ol className="year-bars">
                {data.months.map((month) => (
                  <li
                    key={month.month}
                    className={month.month === busiestMonth.month ? 'is-top' : ''}
                    title={
                      monthLong.format(monthDate(month.month)) +
                      ': ' +
                      (f.runtime(month.minutes) ?? '0')
                    }
                  >
                    <span className="year-bar">
                      <span style={{ height: (month.minutes / maxMonth) * 100 + '%' }} />
                    </span>
                    <span className="year-bar-label">
                      {monthName.format(monthDate(month.month))}
                    </span>
                    <span className="sr-only">{f.runtime(month.minutes) ?? '0'}</span>
                  </li>
                ))}
              </ol>
            </section>
            <section className="panel year-weekdays" aria-labelledby="year-weekdays-title">
              <div className="panel-head">
                <h2 id="year-weekdays-title">{t('year.weekdays')}</h2>
              </div>
              <p className="caption">
                {t('year.favoriteWeekday', {
                  weekday: weekdayName.format(weekdayDate(favoriteWeekday.weekday)),
                })}
              </p>
              <ul className="year-weekday-list">
                {data.weekdays.map((day) => (
                  <li
                    key={day.weekday}
                    className={day.weekday === favoriteWeekday.weekday ? 'is-top' : ''}
                  >
                    <span>{weekdayShort.format(weekdayDate(day.weekday))}</span>
                    <span className="year-hbar">
                      <span style={{ width: (day.minutes / maxWeekday) * 100 + '%' }} />
                    </span>
                    <span className="year-hbar-value">{f.runtime(day.minutes) ?? '–'}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <div className="year-moments">
            {data.busiestDay && (
              <div className="year-moment is-record">
                <span className="year-moment-label">{t('year.busiestDay')}</span>
                <strong>{f.date(data.busiestDay.date)}</strong>
                <span>
                  {t('year.busiestDayText', { time: f.runtime(data.busiestDay.minutes) ?? '0' })}
                  {' · '}
                  {tp('year.views', data.busiestDay.views)}
                </span>
              </div>
            )}
            {[
              { label: t('year.first'), value: data.first },
              { label: t('year.last'), value: data.last },
            ].map(
              (moment) =>
                moment.value && (
                  <Link
                    key={moment.label}
                    href={mediaHref(moment.value.media)}
                    className="year-moment"
                  >
                    <span className="year-moment-poster">
                      <PosterImage
                        path={moment.value.media.posterPath}
                        title={moment.value.media.title}
                        type={moment.value.media.type}
                        size="w92"
                      />
                    </span>
                    <span className="year-moment-text">
                      <span className="year-moment-label">{moment.label}</span>
                      <strong>{moment.value.media.title}</strong>
                      <span>
                        {moment.value.episode
                          ? episodeCode(moment.value.episode.season, moment.value.episode.number) +
                            ' · '
                          : ''}
                        {f.date(moment.value.date)}
                      </span>
                    </span>
                  </Link>
                ),
            )}
          </div>

          <div
            className={
              'year-grid' + (data.topShows.length && data.topMovies.length ? '' : ' is-single')
            }
          >
            {data.topShows.length > 0 && (
              <section className="panel" aria-labelledby="year-shows-title">
                <div className="panel-head">
                  <h2 id="year-shows-title">{t('year.topShows')}</h2>
                </div>
                <p className="caption">{t('year.topShowsHint')}</p>
                <TitleList items={data.topShows} kind="TV" />
              </section>
            )}
            {data.topMovies.length > 0 && (
              <section className="panel" aria-labelledby="year-movies-title">
                <div className="panel-head">
                  <h2 id="year-movies-title">{t('year.topMovies')}</h2>
                </div>
                <p className="caption">{t('year.topMoviesHint')}</p>
                <TitleList items={data.topMovies} kind="MOVIE" />
              </section>
            )}
          </div>

          {data.genres.length > 0 && (
            <section className="panel year-genres" aria-labelledby="year-genres-title">
              <div className="panel-head">
                <h2 id="year-genres-title">{t('year.genres')}</h2>
              </div>
              <ul>
                {data.genres.map((genre, index) => (
                  <li key={genre.name} style={{ '--rank': index } as CSSProperties}>
                    <span className="year-genre-name">{genre.name}</span>
                    <span className="year-hbar">
                      <span style={{ width: (genre.minutes / maxGenre) * 100 + '%' }} />
                    </span>
                    <span className="year-hbar-value">
                      {f.runtime(genre.minutes) ?? '–'} · {tp('year.genreTitles', genre.titles)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {data.books.finished > 0 && (
            <YearBooks
              books={data.books}
              monthName={(month) => monthLong.format(monthDate(month))}
            />
          )}

          {(data.places ?? []).length > 0 && (
            <section className="panel year-genres year-places" aria-labelledby="year-places-title">
              <div className="panel-head">
                <h2 id="year-places-title">{t('wd.yearTitle')}</h2>
                <span className="muted small">{t('wd.private')}</span>
              </div>
              <ul>
                {data.places.map((item) => (
                  <li key={item.place}>
                    <PlaceBadge place={item.place} />
                    <span className="year-hbar">
                      <span style={{ width: (item.views / data.places[0]!.views) * 100 + '%' }} />
                    </span>
                    <span className="year-hbar-value">{tp('common.views', item.views)}</span>
                  </li>
                ))}
              </ul>
              <p className="caption">{t('wd.yearHint')}</p>
            </section>
          )}

          <p className="caption year-note">
            {t('year.note', { timezone: data.timezone })}
            {totals.unknownRuntime > 0 && ' ' + tp('year.unknownRuntime', totals.unknownRuntime)}
          </p>
        </>
      )}
      {story && hasStory && (
        <YearStory key={data.year} data={data} onClose={() => setStory(false)} />
      )}
    </div>
  );
}
