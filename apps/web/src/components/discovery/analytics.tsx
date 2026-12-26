'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useId, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Clapperboard,
  Clock,
  Library,
  List,
  Lock,
  MessageCircle,
  MessageSquareText,
  MessagesSquare,
  PartyPopper,
  PenLine,
  Route,
  Trophy,
  Users,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@taleshelf/ui';
import {
  auraLevel,
  rankingCategories,
  siteCommunityMetrics,
  titleRankingCategories,
  type TitleRankingCategory,
  type RankingCategory,
  type SiteCommunityMetric,
  type SiteStats,
  type UserRankingItem,
  type UserRankingPage,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { parseDay, scoreTone, statusTone } from '../../lib/format';
import { runningTotals } from '../../lib/running-totals';
import { useScore } from '../../lib/score';
import { useI18n, type MessageKey } from '../../i18n';
import { intlLocales } from '../../i18n/core';
import { Avatar } from '../shared/media/media';
import { EmptyState, ErrorState } from '../shared/feedback/states';
import { RankingKinds, TitleRankings } from './title-rankings';
import { InfoTip } from '../shared/feedback/info-tip';
import { VerifiedIcon } from '../profile/verified-badge';
import { auraLevelName } from '../profile/aura';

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
type ChartPoint = { key: string; label: string; axis: string; value: number };

/**
 * Running total as a line: values sit on the points (every few points on long ranges), the
 * rest appear on hover. The scale starts near the lowest value so growth stays visible.
 */
function LineChart({
  points,
  digits,
  caption,
}: {
  points: ChartPoint[];
  digits: number;
  caption: string;
}) {
  const { f } = useI18n();
  const gradient = useId();
  if (!points.length) return null;
  const values = points.map((point) => point.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low || Math.max(1, high * 0.1);
  const floor = Math.max(0, low - span * 0.4);
  const ceil = high + span * 0.15;
  const x = (index: number) => (points.length === 1 ? 50 : (index / (points.length - 1)) * 100);
  const y = (value: number) => 100 - ((value - floor) / (ceil - floor || 1)) * 100;
  // Roughly six labels on 30 days, all twelve on months; always the latest value.
  const step = points.length > 14 ? 5 : 1;
  const labelled = (index: number) => (points.length - 1 - index) % step === 0;
  const line = points.map((point, index) => x(index).toFixed(2) + ' ' + y(point.value).toFixed(2));
  return (
    <figure className="line-chart">
      <figcaption className="sr-only">{caption}</figcaption>
      <div className="line-plot" aria-hidden="true">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" className="line-grad-top" />
              <stop offset="100%" className="line-grad-bottom" />
            </linearGradient>
          </defs>
          <path
            className="line-area"
            d={'M0 100 L' + line.join(' L') + ' L100 100 Z'}
            fill={'url(#' + gradient + ')'}
          />
          <path className="line-path" d={'M' + line.join(' L')} vectorEffect="non-scaling-stroke" />
        </svg>
        {points.map((point, index) => (
          <span
            key={point.key}
            className={'line-point' + (labelled(index) ? ' is-labelled' : '')}
            style={{ left: x(index) + '%', top: y(point.value) + '%' }}
            data-tip={point.label + ': ' + f.number(point.value, digits)}
          >
            {labelled(index) && <span className="line-value">{f.number(point.value, digits)}</span>}
          </span>
        ))}
      </div>
      <div className="line-axis" aria-hidden="true">
        {points.map((point, index) =>
          point.axis ? (
            <span key={point.key} style={{ left: x(index) + '%' }}>
              {point.axis}
            </span>
          ) : null,
        )}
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
  );
}

function RangeSwitch({
  range,
  onChange,
}: {
  range: ActivityWindow;
  onChange: (range: ActivityWindow) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="segmented small" role="group" aria-label={t('siteStats.windowLabel')}>
      <button type="button" aria-pressed={range === '30d'} onClick={() => onChange('30d')}>
        {t('siteStats.window30d')}
      </button>
      <button type="button" aria-pressed={range === '12m'} onClick={() => onChange('12m')}>
        {t('siteStats.window12m')}
      </button>
    </div>
  );
}

/**
 * One figure over 30 days or 12 months: the running total as a growth curve, or what was added
 * per period as bars.
 */
function Trend({
  series,
  current,
  range,
  hours = false,
  caption,
  overall,
  added,
}: {
  /** What was added per day (`YYYY-MM-DD`) or month (`YYYY-MM`), oldest first. */
  series: { key: string; value: number }[];
  /** The total as of now. */
  current: number;
  range: ActivityWindow;
  /** Minutes, shown as hours: summed first and rounded once, so totals and bars agree. */
  hours?: boolean;
  caption: string;
  /** Words after the total and after the sum of the period. */
  overall: string;
  added: string;
}) {
  const { t, f } = useI18n();
  const [view, setView] = useState<'total' | 'new'>('total');
  const dayFormat = f.pattern({ day: 'numeric', month: 'short', timeZone: 'UTC' });
  const monthFormat = f.pattern({ month: 'short', timeZone: 'UTC' });
  const monthLong = f.pattern({ month: 'long', year: 'numeric', timeZone: 'UTC' });
  const cumulative = view === 'total';
  const digits = hours ? 1 : 0;
  const raw = series.map((item) => item.value);
  const shown = cumulative ? runningTotals(raw, current) : raw;
  const scale = (value: number) => (hours ? Math.round((value / 60) * 10) / 10 : value);
  const points: ChartPoint[] = series.map(({ key }, index, list) => {
    const value = scale(shown[index] ?? 0);
    if (range === '30d')
      return {
        key,
        label: dayFormat.format(parseDay(key)),
        axis:
          // Weekly ticks, but none right before the last day so labels never collide.
          (index % 7 === 0 && index < list.length - 3) || index === list.length - 1
            ? String(Number(key.slice(8)))
            : '',
        value,
      };
    const date = parseDay(key + '-15');
    return { key, label: monthLong.format(date), axis: monthFormat.format(date), value };
  });
  const total = points.reduce((sum, point) => sum + point.value, 0);
  const max = Math.max(1, ...points.map((point) => point.value));
  const peak = points.reduce<ChartPoint | null>(
    (best, point) => (point.value > (best?.value ?? 0) ? point : best),
    null,
  );
  // Growth over the window: from the total before the first period to the latest total.
  const addedRaw = raw.reduce((sum, value) => sum + value, 0);
  const latestRaw = Math.max(0, current);
  const beforeRaw = Math.max(0, latestRaw - addedRaw);
  return (
    <>
      <div className="activity-summary" aria-live="polite">
        <div>
          {cumulative ? (
            <>
              <p className="activity-total">
                <strong>{f.number(scale(latestRaw), digits)}</strong> {overall}
                {addedRaw > 0 && (
                  <span className="activity-delta">+{f.number(scale(addedRaw), digits)}</span>
                )}
              </p>
              {/* More than tenfold says nothing as a percentage. */}
              {addedRaw > 0 && addedRaw < beforeRaw * 10 && (
                <p className="activity-peak">
                  {t(range === '30d' ? 'siteStats.growth30d' : 'siteStats.growth12m', {
                    value: f.percent(addedRaw / beforeRaw),
                  })}
                </p>
              )}
            </>
          ) : (
            <>
              <p className="activity-total">
                <strong>{f.number(total, digits)}</strong> {added}{' '}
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
            </>
          )}
        </div>
        <div className="segmented small" role="group" aria-label={t('siteStats.view')}>
          <button type="button" aria-pressed={view === 'total'} onClick={() => setView('total')}>
            {t('siteStats.viewTotal')}
          </button>
          <button type="button" aria-pressed={view === 'new'} onClick={() => setView('new')}>
            {t('siteStats.viewNew')}
          </button>
        </div>
      </div>
      {cumulative ? (
        <LineChart points={points} digits={digits} caption={caption} />
      ) : (
        <figure className={'bar-chart activity-chart is-' + range}>
          <figcaption className="sr-only">{caption}</figcaption>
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
      )}
    </>
  );
}

function ActivityPanel({ stats }: { stats: SiteStats }) {
  const { t } = useI18n();
  const [metric, setMetric] = useState<ActivityMetric>('views');
  const [range, setRange] = useState<ActivityWindow>('30d');
  const { totals } = stats;
  const metrics: Record<
    ActivityMetric,
    {
      label: MessageKey;
      overall: MessageKey;
      added: MessageKey;
      current: number;
      of: (point: SiteStats['daily'][number] | SiteStats['monthly'][number]) => number;
    }
  > = {
    views: {
      label: 'siteStats.metricViews',
      overall: 'siteStats.totalViews',
      added: 'siteStats.sumViews',
      current: totals.movieViews + totals.episodeViews,
      of: (point) => point.views,
    },
    hours: {
      label: 'siteStats.metricHours',
      overall: 'siteStats.totalHours',
      added: 'siteStats.sumHours',
      current: totals.watchMinutes,
      of: (point) => point.minutes,
    },
    entries: {
      label: 'siteStats.metricEntries',
      overall: 'siteStats.totalEntries',
      added: 'siteStats.sumEntries',
      current: totals.entries,
      of: (point) => point.entries,
    },
    members: {
      label: 'siteStats.metricMembers',
      overall: 'siteStats.totalMembers',
      added: 'siteStats.sumMembers',
      current: totals.users,
      of: (point) => point.users,
    },
  };
  const shown = metrics[metric];
  return (
    <section className="panel activity-panel" aria-labelledby="site-activity-title">
      <div className="activity-head">
        <h2 id="site-activity-title">{t('siteStats.activity')}</h2>
        <div className="activity-controls">
          <div className="segmented small" role="group" aria-label={t('siteStats.metricLabel')}>
            {(Object.keys(metrics) as ActivityMetric[]).map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={metric === id}
                onClick={() => setMetric(id)}
              >
                {t(metrics[id].label)}
              </button>
            ))}
          </div>
          <RangeSwitch range={range} onChange={setRange} />
        </div>
      </div>
      <Trend
        series={
          range === '30d'
            ? stats.daily.map((point) => ({ key: point.day, value: shown.of(point) }))
            : stats.monthly.map((point) => ({ key: point.month, value: shown.of(point) }))
        }
        current={shown.current}
        range={range}
        hours={metric === 'hours'}
        caption={t(shown.label)}
        overall={t(shown.overall)}
        added={t(shown.added)}
      />
    </section>
  );
}

const communityTiles: Record<
  SiteCommunityMetric,
  {
    icon: LucideIcon;
    label: MessageKey;
    /** A share or a size next to the total. */
    detail: [keyof SiteStats['community']['totals'], MessageKey];
    href?: string;
  }
> = {
  lists: {
    icon: List,
    label: 'search.kindLists',
    detail: ['officialLists', 'siteStats.partOfficial'],
    href: '/search?type=lists',
  },
  routes: {
    icon: Route,
    label: 'route.title',
    detail: ['routeSteps', 'siteStats.partSteps'],
    href: '/routes',
  },
  parties: {
    icon: PartyPopper,
    label: 'party.nav',
    detail: ['cinemaParties', 'siteStats.partCinema'],
    href: '/parties',
  },
  circles: {
    icon: UsersRound,
    label: 'circle.nav',
    detail: ['circleMembers', 'siteStats.partCircleMembers'],
    href: '/circles',
  },
  communities: {
    icon: MessagesSquare,
    label: 'siteStats.figCommunities',
    detail: ['communityMembers', 'siteStats.partMemberships'],
    href: '/community',
  },
  posts: {
    icon: MessageSquareText,
    label: 'siteStats.figPosts',
    detail: ['polls', 'siteStats.partPolls'],
    href: '/community',
  },
  comments: {
    icon: MessageCircle,
    label: 'siteStats.figComments',
    detail: ['reviewComments', 'siteStats.partReviewComments'],
  },
  reviews: {
    icon: PenLine,
    label: 'siteStats.figReviews',
    detail: ['bookReviews', 'siteStats.partBooks'],
  },
};

/** What members build together: eight figures, the chosen one with its course underneath. */
function CommunityPanel({ community }: { community: SiteStats['community'] }) {
  const { t, tp, f } = useI18n();
  const [metric, setMetric] = useState<SiteCommunityMetric>('lists');
  const [range, setRange] = useState<ActivityWindow>('30d');
  const trend = useRef<HTMLDivElement>(null);
  const { totals, daily, monthly } = community;
  const shown = communityTiles[metric];
  return (
    <section className="panel site-figures site-community" aria-labelledby="site-community-title">
      <div className="panel-head">
        <h2 id="site-community-title">{t('siteStats.community')}</h2>
        <span className="muted small">{t('siteStats.communityHint')}</span>
      </div>
      <div className="site-figures-grid" role="group" aria-label={t('siteStats.metricLabel')}>
        {siteCommunityMetrics.map((id) => {
          const tile = communityTiles[id];
          const [part, detail] = tile.detail;
          const recent = daily.reduce((sum, point) => sum + point[id], 0);
          return (
            <button
              key={id}
              type="button"
              className="site-figure"
              aria-pressed={metric === id}
              onClick={() => {
                setMetric(id);
                // On phones the course may be below the screen.
                trend.current?.scrollIntoView({ block: 'nearest' });
              }}
            >
              <span className="site-figure-label">
                <tile.icon size={14} aria-hidden="true" />
                {t(tile.label)}
              </span>
              <span className="site-figure-value">{f.number(totals[id])}</span>
              {recent > 0 && (
                <span className="site-figure-delta">
                  {t('siteStats.last30', { value: f.number(recent) })}
                </span>
              )}
              {totals[part] > 0 && (
                <span className="site-figure-part">{tp(detail, totals[part])}</span>
              )}
            </button>
          );
        })}
      </div>
      <div className="site-community-trend" ref={trend}>
        <div className="activity-head">
          <div className="site-community-title">
            <h3>{t(shown.label)}</h3>
            {shown.href && (
              <Link href={shown.href} className="section-link">
                {t('siteStats.openArea')} <ArrowRight size={14} aria-hidden="true" />
              </Link>
            )}
          </div>
          <div className="activity-controls">
            <RangeSwitch range={range} onChange={setRange} />
          </div>
        </div>
        {totals[metric] ? (
          <Trend
            series={
              range === '30d'
                ? daily.map((point) => ({ key: point.day, value: point[metric] }))
                : monthly.map((point) => ({ key: point.month, value: point[metric] }))
            }
            current={totals[metric]}
            range={range}
            caption={t(shown.label)}
            overall={t('siteStats.sumTotal')}
            added={t('siteStats.sumNew')}
          />
        ) : (
          <p className="activity-empty">{t('siteStats.trendEmpty')}</p>
        )}
      </div>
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
                <span className="rank-num">{item.rank}</span>
                <Avatar name={item.user.displayName} src={item.user.avatarUrl} size="sm" />
                <span className="leader-name">
                  <strong>
                    <span>{item.user.displayName}</span>
                    {item.verified && <VerifiedIcon />}
                  </strong>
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
          <CommunityPanel community={data.community} />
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
      case 'aura':
        return {
          value: f.number(item.auraPoints),
          raw: item.auraPoints,
          context: t(auraLevelName(auraLevel(item.auraPoints).level)),
        };
    }
  };
}

function MyStanding({
  me,
  category,
  total,
}: {
  me: NonNullable<UserRankingPage['me']>;
  category: RankingCategory;
  total: number;
}) {
  const { t, f } = useI18n();
  const metric = useRankingMetric();
  if (me.item)
    return (
      <div className="rank-me is-ranked">
        <span className="rank-me-place">
          <small>{t('rankings.mePlace')}</small>
          <strong>{f.number(me.item.rank)}</strong>
        </span>
        <p>
          <strong>{t('rankings.meRanked', { rank: me.item.rank })}</strong>
          <span>
            {metric(me.item, category).value} · {t('rankings.meOf', { total: f.number(total) })}
          </span>
        </p>
        <Link
          href={
            '/u/' + me.item.user.username + (category === 'aura' ? '/milestones#aura' : '/stats')
          }
          className="section-link"
        >
          {t(category === 'aura' ? 'rankings.meAura' : 'rankings.meStats')}{' '}
          <ArrowRight size={14} aria-hidden="true" />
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

/** Name with handle and, for verified profiles, the badge. */
function RankName({ item }: { item: UserRankingItem }) {
  return (
    <span className="rank-name">
      <strong>
        <span>{item.user.displayName}</span>
        {item.verified && <VerifiedIcon />}
      </strong>
      <span>@{item.user.username}</span>
    </span>
  );
}

/**
 * Top three without medal colours: the leader gets the large card, second and third sit beside
 * it. Rank, avatar and figure carry the hierarchy.
 */
function Podium({ items, category }: { items: UserRankingItem[]; category: RankingCategory }) {
  const { t } = useI18n();
  const metric = useRankingMetric();
  const max = Math.max(1, ...items.map((item) => metric(item, category).raw));
  return (
    <ol className="rank-podium member-podium" aria-label={t('rankings.podium')}>
      {items.map((item, index) => {
        const value = metric(item, category);
        return (
          <li key={item.user.username} className={index === 0 ? 'is-lead' : undefined}>
            <Link href={'/u/' + item.user.username} className="podium-spot">
              <span className="podium-rank">
                <span className="sr-only">{t('rankings.colRank')} </span>
                {item.rank}
              </span>
              <Avatar
                name={item.user.displayName}
                src={item.user.avatarUrl}
                size={index === 0 ? 'xl' : 'lg'}
              />
              <RankName item={item} />
              <span className="podium-value">
                <strong>{value.value}</strong>
                {value.context && <span>{value.context}</span>}
              </span>
              {index > 0 && (
                <span className="podium-meter" aria-hidden="true">
                  <span style={{ width: (value.raw / max) * 100 + '%' }} />
                </span>
              )}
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
          {rankingCategories.map((cat) => (
            <Link
              key={cat}
              href={href(cat)}
              className="rank-tab"
              aria-current={cat === category ? 'page' : undefined}
              scroll={false}
            >
              {label(cat)}
            </Link>
          ))}
        </nav>
        <div className="rank-hint">
          <p>
            {t(('rankings.catHint.' + category) as MessageKey)}
            {data && <span> · {tp('rankings.rankedCount', data.totalRanked)}</span>}
          </p>
          <InfoTip label={t('rankings.uniqueTitle')}>
            <p>{t('rankings.uniqueNote')}</p>
          </InfoTip>
        </div>
      </div>

      {data?.me && <MyStanding me={data.me} category={category} total={data.totalRanked} />}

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
                  {rest.map((item, index) => {
                    const primary = metric(item, category);
                    // Shared places: the number is shown once, quieter on the following rows.
                    const previous = index > 0 ? rest[index - 1] : podium.at(-1);
                    const tie = previous?.rank === item.rank;
                    return (
                      <tr
                        key={item.user.username}
                        className={item.user.username === myName ? 'is-me' : undefined}
                      >
                        <td className="col-rank">
                          <span className={'rank-num' + (tie ? ' is-tie' : '')}>{item.rank}</span>
                        </td>
                        <td>
                          <Link href={'/u/' + item.user.username} className="rank-user">
                            <Avatar
                              name={item.user.displayName}
                              src={item.user.avatarUrl}
                              size="sm"
                            />
                            <RankName item={item} />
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
