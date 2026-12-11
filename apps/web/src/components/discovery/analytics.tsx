'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Clapperboard,
  Clock,
  Film,
  Info,
  Library,
  Lock,
  MessageSquareQuote,
  Star,
  Trophy,
  Tv,
  Users,
} from 'lucide-react';
import { Button } from '@filmary/ui';
import {
  rankingCategories,
  titleRankingCategories,
  type TitleRankingCategory,
  type RankingCategory,
  type SiteStats,
  type UserRankingItem,
  type UserRankingPage,
} from '@filmary/contracts';
import { api } from '@filmary/ui/api';
import { parseDay, scoreTone, statusTone } from '../../lib/format';
import { useScore } from '../../lib/score';
import { useI18n, type MessageKey } from '../../i18n';
import { intlLocales } from '../../i18n/core';
import { Avatar } from '../shared/media/media';
import { EmptyState, ErrorState } from '../shared/feedback/states';
import { RankingKinds, TitleRankings } from './title-rankings';

const categoryIcons: Record<RankingCategory, typeof Clock> = {
  watchTime: Clock,
  movies: Film,
  shows: Tv,
  episodes: Clapperboard,
  ratings: Star,
  reviews: MessageSquareQuote,
};

/** Duration formatting with the locale's own unit names ("517 Std.", "28,2 Tage"). */
function useUnits() {
  const { locale } = useI18n();
  return useMemo(() => {
    const intl = intlLocales[locale];
    const unit = (name: 'hour' | 'day', display: 'short' | 'long', digits: number) =>
      new Intl.NumberFormat(intl, {
        style: 'unit',
        unit: name,
        unitDisplay: display,
        maximumFractionDigits: digits,
      });
    const hoursFine = unit('hour', 'short', 1);
    const hoursRound = unit('hour', 'short', 0);
    const daysLong = unit('day', 'long', 1);
    const hoursLong = unit('hour', 'long', 1);
    return {
      /** Compact hours for lists and tables. */
      hours(minutes: number) {
        const hours = minutes / 60;
        return (hours < 10 ? hoursFine : hoursRound).format(hours);
      },
      /** A large figure split into number and unit, so both can be styled separately. */
      duration(minutes: number) {
        const parts =
          minutes >= 1440
            ? daysLong.formatToParts(minutes / 1440)
            : hoursLong.formatToParts(minutes / 60);
        return {
          value: parts
            .filter((part) => part.type !== 'unit' && part.type !== 'literal')
            .map((part) => part.value)
            .join(''),
          unit: parts
            .filter((part) => part.type === 'unit')
            .map((part) => part.value)
            .join(''),
        };
      },
    };
  }, [locale]);
}

function medalClass(rank: number) {
  return rank <= 3 ? ' medal-' + rank : '';
}

function AnalyticsHeader({
  active,
  updatedAt,
  nextUpdateAt,
  lead,
  freshness,
}: {
  active: 'site-stats' | 'rankings';
  updatedAt?: string;
  nextUpdateAt?: string;
  /** Replaces the default lead (title rankings). */
  lead?: string;
  /** Replaces the nightly freshness line (title rankings refresh hourly). */
  freshness?: string | null;
}) {
  const { t, f } = useI18n();
  const stamp = f.pattern({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <header className="stats-page-head">
      <div>
        <h1>{t(active === 'site-stats' ? 'siteStats.title' : 'rankings.title')}</h1>
        <p className="stats-page-lead">
          {lead ?? t(active === 'site-stats' ? 'siteStats.lead' : 'rankings.lead')}
        </p>
        {freshness ? (
          <p className="stats-freshness">{freshness}</p>
        ) : (
          updatedAt &&
          nextUpdateAt && (
            <p className="stats-freshness">
              {t('analytics.freshness', {
                date: stamp.format(new Date(updatedAt)),
                next: stamp.format(new Date(nextUpdateAt)),
              })}
            </p>
          )
        )}
      </div>
      <nav className="segmented stats-switch" aria-label={t('analytics.switch')}>
        <Link href="/site-stats" aria-current={active === 'site-stats' ? 'page' : undefined}>
          <BarChart3 size={15} aria-hidden="true" />
          {t('analytics.tabSiteStats')}
        </Link>
        <Link href="/rankings" aria-current={active === 'rankings' ? 'page' : undefined}>
          <Trophy size={15} aria-hidden="true" />
          {t('analytics.tabRankings')}
        </Link>
      </nav>
    </header>
  );
}

/* ───────────────────────────── Site statistics ───────────────────────────── */

function HeadlineFigures({ totals }: { totals: SiteStats['totals'] }) {
  const { t, tp, f } = useI18n();
  const units = useUnits();
  const time = units.duration(totals.watchMinutes);
  const since = (value: string) => t('siteStats.last30', { value });
  const figures = [
    {
      key: 'time',
      icon: Clock,
      tone: 'watching',
      label: t('siteStats.figWatchTime'),
      value: time.value,
      unit: time.unit,
      delta: totals.watchMinutes30d > 0 ? since(units.hours(totals.watchMinutes30d)) : null,
    },
    {
      key: 'members',
      icon: Users,
      tone: 'completed',
      label: t('siteStats.figMembers'),
      value: f.number(totals.users),
      delta: totals.users30d > 0 ? since(f.number(totals.users30d)) : null,
    },
    {
      key: 'views',
      icon: Clapperboard,
      tone: 'rewatching',
      label: t('siteStats.figViews'),
      value: f.number(totals.movieViews + totals.episodeViews),
      delta: totals.views30d > 0 ? since(f.number(totals.views30d)) : null,
    },
    {
      key: 'entries',
      icon: Library,
      tone: 'planning',
      label: t('siteStats.figEntries'),
      value: f.number(totals.entries),
      delta: totals.entries30d > 0 ? since(f.number(totals.entries30d)) : null,
    },
  ];
  const facts: { key: string; count: number; label: MessageKey; extra?: string }[] = [
    {
      key: 'ratings',
      count: totals.ratings,
      label: 'siteStats.factRatings',
      extra: totals.meanScore !== null ? 'Ø ' + f.number(totals.meanScore, 1) : undefined,
    },
    { key: 'reviews', count: totals.reviews, label: 'siteStats.factReviews' },
    { key: 'posts', count: totals.posts, label: 'siteStats.factPosts' },
    { key: 'comments', count: totals.comments, label: 'siteStats.factComments' },
    { key: 'lists', count: totals.lists, label: 'siteStats.factLists' },
    { key: 'favorites', count: totals.favorites, label: 'siteStats.factFavorites' },
    { key: 'public', count: totals.publicUsers, label: 'siteStats.factPublic' },
    { key: 'catalog', count: totals.media, label: 'siteStats.factCatalog' },
  ];
  return (
    <section className="panel site-figures" aria-label={t('siteStats.figuresLabel')}>
      <dl className="site-figures-grid">
        {figures.map((figure) => (
          <div key={figure.key} className={'site-figure tile-' + figure.tone}>
            <dt>
              <figure.icon size={14} aria-hidden="true" />
              {figure.label}
            </dt>
            <dd className="site-figure-value">
              {figure.value}
              {figure.unit && <span>{figure.unit}</span>}
            </dd>
            {figure.delta && <dd className="site-figure-delta">{figure.delta}</dd>}
          </div>
        ))}
      </dl>
      <ul className="site-facts">
        {facts.map((fact) => (
          <li key={fact.key}>
            <strong>{f.number(fact.count)}</strong> {tp(fact.label, fact.count)}
            {fact.extra && <span className="site-fact-extra"> · {fact.extra}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

type ActivityMetric = 'views' | 'hours' | 'entries' | 'members';
type ActivityWindow = '30d' | '12m';

function ActivityPanel({ stats }: { stats: SiteStats }) {
  const { t, f } = useI18n();
  const [metric, setMetric] = useState<ActivityMetric>('views');
  const [range, setRange] = useState<ActivityWindow>('30d');
  const dayFormat = f.pattern({ day: 'numeric', month: 'short', timeZone: 'UTC' });
  const monthFormat = f.pattern({ month: 'short', timeZone: 'UTC' });
  const monthLong = f.pattern({ month: 'long', year: 'numeric', timeZone: 'UTC' });
  const valueOf = (item: SiteStats['daily'][number] | SiteStats['monthly'][number]) =>
    metric === 'views'
      ? item.views
      : metric === 'hours'
        ? Math.round((item.minutes / 60) * 10) / 10
        : metric === 'entries'
          ? item.entries
          : item.users;
  const points =
    range === '30d'
      ? stats.daily.map((item, index, list) => ({
          key: item.day,
          label: dayFormat.format(parseDay(item.day)),
          axis:
            // Weekly ticks, but none right before the last day so labels never collide.
            (index % 7 === 0 && index < list.length - 3) || index === list.length - 1
              ? String(Number(item.day.slice(8)))
              : '',
          value: valueOf(item),
        }))
      : stats.monthly.map((item) => {
          const date = parseDay(item.month + '-15');
          return {
            key: item.month,
            label: monthLong.format(date),
            axis: monthFormat.format(date),
            value: valueOf(item),
          };
        });
  const digits = metric === 'hours' ? 1 : 0;
  const total = points.reduce((sum, point) => sum + point.value, 0);
  const max = Math.max(1, ...points.map((point) => point.value));
  const peak = points.reduce<(typeof points)[number] | null>(
    (best, point) => (point.value > (best?.value ?? 0) ? point : best),
    null,
  );
  const metrics: [ActivityMetric, MessageKey][] = [
    ['views', 'siteStats.metricViews'],
    ['hours', 'siteStats.metricHours'],
    ['entries', 'siteStats.metricEntries'],
    ['members', 'siteStats.metricMembers'],
  ];
  const totalKey: Record<ActivityMetric, MessageKey> = {
    views: 'siteStats.sumViews',
    hours: 'siteStats.sumHours',
    entries: 'siteStats.sumEntries',
    members: 'siteStats.sumMembers',
  };
  return (
    <section className="panel activity-panel" aria-labelledby="site-activity-title">
      <div className="activity-head">
        <h2 id="site-activity-title">{t('siteStats.activity')}</h2>
        <div className="activity-controls">
          <div className="segmented small" role="group" aria-label={t('siteStats.metricLabel')}>
            {metrics.map(([id, key]) => (
              <button
                key={id}
                type="button"
                aria-pressed={metric === id}
                onClick={() => setMetric(id)}
              >
                {t(key)}
              </button>
            ))}
          </div>
          <div className="segmented small" role="group" aria-label={t('siteStats.windowLabel')}>
            <button type="button" aria-pressed={range === '30d'} onClick={() => setRange('30d')}>
              {t('siteStats.window30d')}
            </button>
            <button type="button" aria-pressed={range === '12m'} onClick={() => setRange('12m')}>
              {t('siteStats.window12m')}
            </button>
          </div>
        </div>
      </div>
      <div className="activity-summary" aria-live="polite">
        <p className="activity-total">
          <strong>{f.number(total, digits)}</strong> {t(totalKey[metric])}{' '}
          {t(range === '30d' ? 'siteStats.in30d' : 'siteStats.in12m')}
        </p>
        {peak && (
          <p className="activity-peak">
            {t('siteStats.peak', { value: f.number(peak.value, digits), date: peak.label })}
            {' · '}
            {t(range === '30d' ? 'siteStats.avgDay' : 'siteStats.avgMonth', {
              value: f.number(total / points.length, 1),
            })}
          </p>
        )}
      </div>
      <figure className={'bar-chart activity-chart is-' + range}>
        <figcaption className="sr-only">{t(metrics.find(([id]) => id === metric)![1])}</figcaption>
        <div className="bars" aria-hidden="true">
          {points.map((point) => (
            <div
              key={point.key}
              className="bar-col"
              data-tip={point.label + ': ' + f.number(point.value, digits)}
            >
              <span className="bar-value">
                {peak && point.key === peak.key ? f.number(point.value, digits) : ''}
              </span>
              <span
                className={'bar' + (point.value ? '' : ' is-empty')}
                style={{ height: Math.max(point.value ? 3 : 0, (point.value / max) * 100) + '%' }}
              />
              <span className="bar-label">{point.axis}</span>
            </div>
          ))}
        </div>
        <table className="sr-only">
          <tbody>
            {points.map((point) => (
              <tr key={point.key}>
                <th scope="row">{point.label}</th>
                <td>{f.number(point.value, digits)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </figure>
    </section>
  );
}

function LeadersPanel({ leaders }: { leaders: UserRankingItem[] }) {
  const { t } = useI18n();
  const units = useUnits();
  return (
    <section className="panel" aria-labelledby="site-leaders-title">
      <div className="panel-head">
        <h2 id="site-leaders-title">{t('siteStats.leaders')}</h2>
        <Link href="/rankings" className="section-link">
          {t('siteStats.leadersAll')} <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
      {leaders.length === 0 ? (
        <p className="muted small">{t('siteStats.leadersEmpty')}</p>
      ) : (
        <ol className="leader-list">
          {leaders.map((item) => (
            <li key={item.user.username}>
              <Link href={'/u/' + item.user.username} className="leader-row">
                <span className={'rank-num' + medalClass(item.rank)}>{item.rank}</span>
                <Avatar name={item.user.displayName} src={item.user.avatarUrl} size="sm" />
                <span className="leader-name">
                  <strong>{item.user.displayName}</strong>
                  <span>@{item.user.username}</span>
                </span>
                <span className="leader-value">{units.hours(item.watchMinutes)}</span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function GenresPanel({ genres }: { genres: SiteStats['genres'] }) {
  const { t, f } = useI18n();
  const shown = genres.slice(0, 8);
  const max = Math.max(1, ...shown.map((genre) => genre.entries));
  return (
    <section className="panel" aria-labelledby="site-genres-title">
      <div className="panel-head">
        <h2 id="site-genres-title">{t('siteStats.genres')}</h2>
        <span className="muted small">{t('siteStats.genresHint')}</span>
      </div>
      {shown.length > 0 ? (
        <ul className="genre-bars">
          {shown.map((genre) => (
            <li key={genre.id + genre.name}>
              <span className="genre-name">{genre.name}</span>
              <span className="genre-track" aria-hidden="true">
                <span style={{ width: (genre.entries / max) * 100 + '%' }} />
              </span>
              <span className="genre-count">
                {f.number(genre.entries)}
                {genre.meanScore !== null && (
                  <small className={'score-' + scoreTone(genre.meanScore)}>
                    {' '}
                    · Ø {genre.meanScore}
                  </small>
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">{t('panel.noGenres')}</p>
      )}
    </section>
  );
}

function ScoresPanel({ stats }: { stats: SiteStats }) {
  const { t, tp, f } = useI18n();
  const max = Math.max(1, ...stats.scores.map((item) => item.count));
  const peak = stats.scores.reduce<SiteStats['scores'][number] | null>(
    (best, item) => (item.count > (best?.count ?? 0) ? item : best),
    null,
  );
  const tone = (bucket: number) => (bucket >= 80 ? 'high' : bucket >= 60 ? 'mid' : 'low');
  return (
    <section className="panel" aria-labelledby="site-scores-title">
      <div className="panel-head">
        <h2 id="site-scores-title">{t('siteStats.scores')}</h2>
        <span className="muted small">
          {tp('stats.rated', stats.totals.ratings)}
          {stats.totals.meanScore !== null ? ' · Ø ' + f.number(stats.totals.meanScore, 1) : ''}
        </span>
      </div>
      {stats.totals.ratings === 0 ? (
        <p className="muted small">{t('siteStats.scoresEmpty')}</p>
      ) : (
        <figure className="bar-chart">
          <figcaption className="sr-only">{t('siteStats.scores')}</figcaption>
          <div className="bars" aria-hidden="true">
            {stats.scores.map((item) => (
              <div
                key={item.bucket}
                className="bar-col"
                data-tip={item.bucket + ': ' + tp('common.titles', item.count)}
              >
                <span className="bar-value">
                  {peak && item.bucket === peak.bucket ? f.number(item.count) : ''}
                </span>
                <span
                  className={'bar bar-' + tone(item.bucket)}
                  style={{
                    height: Math.max(item.count ? 3 : 0, (item.count / max) * 100) + '%',
                  }}
                />
                <span className="bar-label">{item.bucket}</span>
              </div>
            ))}
          </div>
          <table className="sr-only">
            <tbody>
              {stats.scores.map((item) => (
                <tr key={item.bucket}>
                  <th scope="row">{item.bucket}</th>
                  <td>{tp('common.titles', item.count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </figure>
      )}
    </section>
  );
}

function SplitPanel({ totals }: { totals: SiteStats['totals'] }) {
  const { t, f } = useI18n();
  const units = useUnits();
  const rows = [
    {
      key: 'time',
      label: t('siteStats.splitTime'),
      movies: totals.movieMinutes,
      shows: totals.tvMinutes,
      format: units.hours,
    },
    {
      key: 'views',
      label: t('siteStats.splitViews'),
      movies: totals.movieViews,
      shows: totals.episodeViews,
      format: (value: number) => f.number(value),
    },
    {
      key: 'entries',
      label: t('siteStats.splitEntries'),
      movies: totals.movieEntries,
      shows: totals.tvEntries,
      format: (value: number) => f.number(value),
    },
  ];
  return (
    <section className="panel" aria-labelledby="site-split-title">
      <div className="panel-head">
        <h2 id="site-split-title">{t('siteStats.split')}</h2>
      </div>
      <ul className="split-list">
        {rows.map((row) => {
          const total = row.movies + row.shows;
          const movieShare = total ? row.movies / total : 0;
          return (
            <li key={row.key}>
              <div className="split-row-head">
                <span>{row.label}</span>
                <span>
                  {row.format(row.movies)} · {row.format(row.shows)}
                </span>
              </div>
              {total > 0 ? (
                <div
                  className="split-bar"
                  role="img"
                  aria-label={
                    t('common.movies') +
                    ' ' +
                    f.percent(movieShare) +
                    ', ' +
                    t('common.shows') +
                    ' ' +
                    f.percent(1 - movieShare)
                  }
                >
                  {row.movies > 0 && (
                    <span className="split-movie" style={{ flexGrow: row.movies }} />
                  )}
                  {row.shows > 0 && <span className="split-tv" style={{ flexGrow: row.shows }} />}
                </div>
              ) : (
                <div className="split-bar is-empty" aria-hidden="true" />
              )}
            </li>
          );
        })}
      </ul>
      <ul className="legend split-legend">
        <li>
          <span className="legend-swatch split-movie" aria-hidden="true" />
          {t('common.movies')}
        </li>
        <li>
          <span className="legend-swatch split-tv" aria-hidden="true" />
          {t('common.shows')}
        </li>
      </ul>
    </section>
  );
}

function StatusPanel({ stats }: { stats: SiteStats }) {
  const { t, f, status } = useI18n();
  const active = stats.statuses.filter((item) => item.count > 0);
  return (
    <section className="panel span-2" aria-labelledby="site-status-title">
      <div className="panel-head">
        <h2 id="site-status-title">{t('siteStats.status')}</h2>
        <span className="muted small">{f.number(stats.totals.entries)}</span>
      </div>
      {active.length > 0 ? (
        <figure className="status-bar">
          <figcaption className="sr-only">{t('siteStats.status')}</figcaption>
          <div className="status-bar-track" aria-hidden="true">
            {active.map((item) => (
              <span
                key={item.status}
                className={'tone-bg-' + statusTone[item.status]}
                style={{ flexGrow: item.count }}
              />
            ))}
          </div>
          <ul className="legend status-legend">
            {active.map((item) => (
              <li key={item.status}>
                <span className={'status-dot tone-' + statusTone[item.status]} aria-hidden="true" />
                <span className="status-legend-name">
                  {status(item.status)}
                  <small>
                    {t('siteStats.statusSplit', {
                      movies: f.number(item.movies),
                      shows: f.number(item.shows),
                    })}
                  </small>
                </span>
                <strong>{f.number(item.count)}</strong>
              </li>
            ))}
          </ul>
        </figure>
      ) : (
        <p className="muted small">{t('stats.emptyTitle')}</p>
      )}
    </section>
  );
}

export function SiteStatsView() {
  const { t } = useI18n();
  const query = useQuery({
    queryKey: ['site-stats'],
    staleTime: 300_000,
    queryFn: () => api<SiteStats>('/site-stats'),
  });
  const data = query.data;
  return (
    <div className="container page stats-page">
      <AnalyticsHeader
        active="site-stats"
        updatedAt={data?.updatedAt}
        nextUpdateAt={data?.nextUpdateAt}
      />
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !data ? (
        <>
          <div className="skeleton stats-skeleton-figures" />
          <div className="skeleton stats-skeleton-chart" />
        </>
      ) : (
        <>
          <HeadlineFigures totals={data.totals} />
          <ActivityPanel stats={data} />
          <div className="profile-grid stats-grid">
            <LeadersPanel leaders={data.leaders} />
            <GenresPanel genres={data.genres} />
            <ScoresPanel stats={data} />
            <SplitPanel totals={data.totals} />
            <StatusPanel stats={data} />
          </div>
          <p className="caption">{t('siteStats.footnote')}</p>
        </>
      )}
    </div>
  );
}

/* ───────────────────────────────── Rankings ──────────────────────────────── */

function useRankingMetric() {
  const { t, tp, f } = useI18n();
  const units = useUnits();
  const score = useScore();
  /** Displayed value, raw value for the bar, and a short context line. */
  return (item: UserRankingItem, category: RankingCategory) => {
    switch (category) {
      case 'watchTime':
        return {
          value: units.hours(item.watchMinutes),
          raw: item.watchMinutes,
          context: t('rankings.ctxWatchTime', {
            movies: f.number(item.moviesCount),
            episodes: f.number(item.episodesCount),
          }),
        };
      case 'movies':
        return {
          value: f.number(item.moviesCount),
          raw: item.moviesCount,
          context: units.hours(item.movieMinutes),
        };
      case 'shows':
        return {
          value: f.number(item.showsCount),
          raw: item.showsCount,
          context: tp('common.episodes', item.episodesCount),
        };
      case 'episodes':
        return {
          value: f.number(item.episodesCount),
          raw: item.episodesCount,
          context: units.hours(item.tvMinutes),
        };
      case 'ratings':
        return {
          value: f.number(item.ratingsCount),
          raw: item.ratingsCount,
          context: item.meanScore !== null ? 'Ø ' + score.mean(item.meanScore) : '',
        };
      case 'reviews':
        return {
          value: f.number(item.reviewsCount),
          raw: item.reviewsCount,
          context: tp('rankings.ctxRatings', item.ratingsCount),
        };
    }
  };
}

function MyStanding({
  me,
  category,
}: {
  me: NonNullable<UserRankingPage['me']>;
  category: RankingCategory;
}) {
  const { t } = useI18n();
  const metric = useRankingMetric();
  if (me.item)
    return (
      <div className="rank-me is-ranked">
        <span className={'rank-num' + medalClass(me.item.rank)}>{me.item.rank}</span>
        <Avatar name={me.item.user.displayName} src={me.item.user.avatarUrl} size="sm" />
        <p>
          <strong>{t('rankings.meRanked', { rank: me.item.rank })}</strong>
          <span>{metric(me.item, category).value}</span>
        </p>
        <Link href={'/u/' + me.item.user.username + '/stats'} className="section-link">
          {t('rankings.meStats')} <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
    );
  return (
    <div className="rank-me">
      {me.eligible ? (
        <Trophy size={16} aria-hidden="true" />
      ) : (
        <Lock size={16} aria-hidden="true" />
      )}
      <p>{t(me.eligible ? 'rankings.meUnranked' : 'rankings.mePrivate')}</p>
      {!me.eligible && (
        <Link href="/settings?section=privacy" className="section-link">
          {t('rankings.privacyLink')} <ArrowRight size={14} aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

function Podium({ items, category }: { items: UserRankingItem[]; category: RankingCategory }) {
  const { t } = useI18n();
  const metric = useRankingMetric();
  return (
    <ol className="rank-podium" aria-label={t('rankings.podium')}>
      {items.map((item) => {
        const value = metric(item, category);
        return (
          <li key={item.user.username}>
            <Link
              href={'/u/' + item.user.username}
              className={'podium-spot' + medalClass(item.rank)}
            >
              <span className="podium-top">
                <Avatar name={item.user.displayName} src={item.user.avatarUrl} size="lg" />
                <span className="podium-name">
                  <strong>{item.user.displayName}</strong>
                  <span>@{item.user.username}</span>
                </span>
                <span className="podium-rank">
                  <span className="sr-only">{t('rankings.colRank')} </span>
                  {item.rank}
                </span>
              </span>
              <span className="podium-value">
                <strong>{value.value}</strong>
                {value.context && <span>{value.context}</span>}
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

export function RankingsView() {
  const { t } = useI18n();
  const params = useSearchParams();
  const kind = params.get('kind');
  if (kind === 'movies' || kind === 'shows') {
    const raw = params.get('category');
    const category: TitleRankingCategory = (titleRankingCategories as readonly string[]).includes(
      raw ?? '',
    )
      ? (raw as TitleRankingCategory)
      : 'watched';
    return (
      <div className="container page stats-page">
        <TitleRankings
          key={kind}
          kind={kind}
          category={category}
          page={Math.max(1, Math.min(100, Number(params.get('page')) || 1))}
          header={(freshness) => (
            <AnalyticsHeader
              active="rankings"
              lead={t(kind === 'movies' ? 'titleRankings.leadMovies' : 'titleRankings.leadShows')}
              freshness={freshness}
            />
          )}
        />
      </div>
    );
  }
  return <MemberRankings />;
}

function MemberRankings() {
  const { t, tp } = useI18n();
  const params = useSearchParams();
  const metric = useRankingMetric();
  const rawCategory = params.get('category');
  const category: RankingCategory = (rankingCategories as readonly string[]).includes(
    rawCategory ?? '',
  )
    ? (rawCategory as RankingCategory)
    : 'watchTime';
  const page = Math.max(1, Math.min(100, Number(params.get('page')) || 1));
  const query = useQuery({
    queryKey: ['rankings', category, page],
    staleTime: 300_000,
    queryFn: () =>
      api<UserRankingPage>('/rankings?' + new URLSearchParams({ category, page: String(page) })),
  });
  const href = (nextCategory: RankingCategory, nextPage = 1) => {
    const search = new URLSearchParams();
    if (nextCategory !== 'watchTime') search.set('category', nextCategory);
    if (nextPage > 1) search.set('page', String(nextPage));
    return '/rankings' + (search.size ? '?' + search.toString() : '');
  };
  const data = query.data;
  const items = data?.items ?? [];
  const podium = data?.page === 1 ? items.slice(0, 3) : [];
  const rest = items.slice(podium.length);
  const others = rankingCategories.filter((item) => item !== category);
  const max = Math.max(1, ...items.map((item) => metric(item, category).raw));
  const myName = data?.me?.item?.user.username;
  const label = (cat: RankingCategory) => t(('rankings.cat.' + cat) as MessageKey);

  return (
    <div className="container page stats-page">
      <AnalyticsHeader
        active="rankings"
        updatedAt={data?.updatedAt}
        nextUpdateAt={data?.nextUpdateAt}
      />

      <div className="rank-filter">
        <RankingKinds active="members" />
        <nav className="rank-tabs" aria-label={t('rankings.categories')}>
          {rankingCategories.map((cat) => {
            const Icon = categoryIcons[cat];
            return (
              <Link
                key={cat}
                href={href(cat)}
                className="rank-tab"
                aria-current={cat === category ? 'page' : undefined}
                scroll={false}
              >
                <Icon size={15} aria-hidden="true" />
                {label(cat)}
              </Link>
            );
          })}
        </nav>
        <p className="rank-hint">
          {t(('rankings.catHint.' + category) as MessageKey)}
          {data && <span> · {tp('rankings.rankedCount', data.totalRanked)}</span>}
        </p>
        <p className="rank-note">
          <Info size={14} aria-hidden="true" />
          <span>{t('rankings.uniqueNote')}</span>
        </p>
      </div>

      {data?.me && <MyStanding me={data.me} category={category} />}

      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !data ? (
        <div className="skeleton stats-skeleton-chart" />
      ) : items.length === 0 ? (
        <EmptyState icon={Trophy} title={t('rankings.emptyTitle')}>
          <p>{t('rankings.emptyText')}</p>
        </EmptyState>
      ) : (
        <>
          {podium.length > 0 && <Podium items={podium} category={category} />}
          {rest.length > 0 && (
            <div className="panel rank-table-panel">
              <table className="rank-table">
                <thead>
                  <tr>
                    <th scope="col" className="col-rank">
                      {t('rankings.colRank')}
                    </th>
                    <th scope="col">{t('rankings.colUser')}</th>
                    <th scope="col" className="col-primary">
                      {label(category)}
                    </th>
                    {others.map((cat) => (
                      <th key={cat} scope="col" className="col-num col-extra">
                        {label(cat)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rest.map((item) => {
                    const primary = metric(item, category);
                    return (
                      <tr
                        key={item.user.username}
                        className={item.user.username === myName ? 'is-me' : undefined}
                      >
                        <td className="col-rank">
                          <span className={'rank-num' + medalClass(item.rank)}>{item.rank}</span>
                        </td>
                        <td>
                          <Link href={'/u/' + item.user.username} className="rank-user">
                            <Avatar
                              name={item.user.displayName}
                              src={item.user.avatarUrl}
                              size="sm"
                            />
                            <span>
                              <strong>{item.user.displayName}</strong>
                              <span>@{item.user.username}</span>
                            </span>
                          </Link>
                        </td>
                        <td className="col-primary">
                          <span className="rank-primary">
                            <strong>{primary.value}</strong>
                            <span className="rank-meter" aria-hidden="true">
                              <span style={{ width: (primary.raw / max) * 100 + '%' }} />
                            </span>
                          </span>
                        </td>
                        {others.map((cat) => (
                          <td key={cat} className="col-num col-extra">
                            {metric(item, cat).value}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {data.totalPages > 1 && (
            <nav className="pagination" aria-label={t('common.pages')}>
              {page > 1 ? (
                <Button asChild variant="secondary" size="sm">
                  <Link href={href(category, page - 1)}>{t('common.back')}</Link>
                </Button>
              ) : (
                <Button variant="secondary" size="sm" disabled>
                  {t('common.back')}
                </Button>
              )}
              <span>{t('common.pageOf', { page: data.page, total: data.totalPages })}</span>
              {page < data.totalPages ? (
                <Button asChild variant="secondary" size="sm">
                  <Link href={href(category, page + 1)}>{t('common.next')}</Link>
                </Button>
              ) : (
                <Button variant="secondary" size="sm" disabled>
                  {t('common.next')}
                </Button>
              )}
            </nav>
          )}
        </>
      )}

      <p className="caption">{t('siteStats.footnote')}</p>
    </div>
  );
}
