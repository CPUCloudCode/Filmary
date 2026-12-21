'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  BookOpen,
  Clapperboard,
  Clock,
  Film,
  Layers,
  SlidersHorizontal,
  Star,
  TrendingDown,
  TrendingUp,
  Tv,
} from 'lucide-react';
import { Button } from '@taleshelf/ui';
import {
  RANK_MIN_POPULATION,
  bookWidgets,
  type BookStats,
  type CommunityRanking,
  type LibraryStats,
  type PublicProfile,
  type RankMetric,
  type StatsLayout,
  type StatsType,
  type StatsWidget,
  type TypeColor,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { parseDay, scoreTone, statusTone } from '../../lib/format';
import { useScore } from '../../lib/score';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { PosterImage } from '../shared/media/media';
import { BookCover } from '../books/books';
import { EntityAvatar, PersonLink } from '../catalog/people/people';
import { EmptyState, ErrorState } from '../shared/feedback/states';
import { toWeeks } from './profile-insights';
import { CriteriaPanel } from '../library/editor/rating-criteria';
import { StatsCustomizer } from './stats-layout-editor';
import { StatsComparisons } from './stats-comparisons';
import { typeColorValue } from '../../lib/community-accent';
import { bookHref, mediaHref } from '../../lib/links';

/* ───────────── Data ───────────── */

export function useUserStats(username: string, type = '', enabled = true) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['user-stats', username, type, session.user?.id ?? null],
    enabled,
    queryFn: () =>
      api<LibraryStats>('/users/' + username + '/stats' + (type ? '?type=' + type : '')),
  });
}
export function useBookStats(username: string, enabled = true) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['user-book-stats', username, session.user?.id ?? null],
    enabled,
    queryFn: () => api<BookStats>('/users/' + username + '/book-stats'),
  });
}
function useRanking(username: string, enabled: boolean) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['user-ranking', username, session.user?.id ?? null],
    enabled,
    queryFn: () => api<CommunityRanking>('/users/' + username + '/ranking'),
  });
}

/** CSS variables for the three type colours chosen by the profile owner. */
export function typeColors(colors: Record<StatsType, TypeColor>): CSSProperties {
  return {
    '--type-tv': typeColorValue(colors.TV),
    '--type-movie': typeColorValue(colors.MOVIE),
    '--type-book': typeColorValue(colors.BOOK),
  } as CSSProperties;
}

/* ───────────── Summary strip (overview and statistics) ───────────── */

const milestones: Record<StatsType, number[]> = {
  TV: [50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000],
  MOVIE: [10, 25, 50, 100, 250, 500, 1000, 2500, 5000],
  BOOK: [5, 10, 25, 50, 100, 250, 500, 1000, 2500],
};
const typeIcon = { TV: Tv, MOVIE: Film, BOOK: BookOpen };
/**
 * Films, series and books side by side in one calm strip: four figures each and the way to the
 * next milestone in the type colour. Segments stack when the space gets narrow.
 */
export function SummaryStrip({
  types,
  stats,
  books,
  base,
}: {
  types: StatsType[];
  stats?: LibraryStats;
  books?: BookStats;
  base: string;
}) {
  const { t, f } = useI18n();
  const score = useScore();
  type Segment = {
    type: StatsType;
    title: string;
    href: string;
    count: number;
    figures: (readonly [string, string])[];
    mean: number | null;
    next: MessageKey;
  };
  const segments = types.flatMap((type): Segment[] => {
    if (type === 'BOOK') {
      if (!books) return [];
      return [
        {
          type,
          title: t('summary.books'),
          href: base + '/stats?type=BOOK',
          count: books.completed,
          figures: [
            [f.number(books.total), t('summary.books')],
            [f.number(books.completed), t('summary.read')],
            [f.number(books.pages), t('summary.pages')],
          ],
          mean: books.meanScore,
          next: 'summary.nextBooks' as MessageKey,
        },
      ];
    }
    if (!stats) return [];
    const item = stats.byType[type];
    return [
      {
        type,
        title: type === 'TV' ? t('common.shows') : t('common.movies'),
        href: base + '/stats?type=' + type,
        count: item.unique,
        figures: [
          [f.number(item.titles), type === 'TV' ? t('summary.shows') : t('summary.movies')],
          [f.number(item.unique), type === 'TV' ? t('summary.episodes') : t('summary.seen')],
          [f.number(item.minutes / 1440, 1), t('summary.days')],
        ],
        mean: item.meanScore,
        next: (type === 'TV' ? 'summary.nextEpisodes' : 'summary.nextMovies') as MessageKey,
      },
    ];
  });
  if (!segments.length) return null;
  return (
    <div className="summary-strip" data-count={segments.length}>
      {segments.map((segment) => {
        const steps = milestones[segment.type];
        const next = steps.find((step) => step > segment.count) ?? steps.at(-1)!;
        const previous = [...steps].reverse().find((step) => step <= segment.count) ?? 0;
        const percent =
          segment.count >= next ? 100 : ((segment.count - previous) / (next - previous)) * 100;
        const Icon = typeIcon[segment.type];
        return (
          <section
            key={segment.type}
            className={'summary-seg seg-' + segment.type.toLowerCase()}
            aria-label={segment.title}
          >
            <header>
              <span className="seg-icon" aria-hidden="true">
                <Icon size={15} />
              </span>
              <h2>{segment.title}</h2>
              <Link href={segment.href} className="section-link" scroll={false}>
                {t('nav.stats')}
              </Link>
            </header>
            <dl>
              {segment.figures.map(([value, label]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
              <div>
                <dt>{t('summary.mean')}</dt>
                <dd className={'score-' + scoreTone(segment.mean)}>{score.mean(segment.mean)}</dd>
              </div>
            </dl>
            <div className="seg-milestone">
              <div
                className="seg-track"
                role="progressbar"
                aria-valuemin={previous}
                aria-valuemax={next}
                aria-valuenow={segment.count}
                aria-label={t(segment.next, { count: f.number(next) })}
              >
                <span style={{ width: Math.max(2, percent) + '%' }} />
              </div>
              <div className="seg-labels" aria-hidden="true">
                <span>{f.number(previous)}</span>
                <span>{t(segment.next, { count: f.number(next) })}</span>
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}

/* ───────────── Building blocks ───────────── */

function Panel({
  id,
  title,
  meta,
  wide,
  className = '',
  children,
}: {
  id: string;
  title: string;
  meta?: ReactNode;
  wide?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={'panel stat-panel ' + className + (wide ? ' is-wide' : '')}
      aria-labelledby={id + '-title'}
    >
      <div className="panel-head">
        <h2 id={id + '-title'}>{title}</h2>
        {meta && <span className="panel-meta">{meta}</span>}
      </div>
      {children}
    </section>
  );
}
function Kpis({
  items,
}: {
  items: { label: string; value: string; sub?: string; icon: typeof Film; title?: string }[];
}) {
  return (
    <dl className="kpi-grid">
      {items.map((item) => (
        <div key={item.label} className="kpi">
          <dt>
            <item.icon size={14} aria-hidden="true" />
            {item.label}
          </dt>
          <dd>{item.value}</dd>
          {item.sub && (
            <dd className="kpi-sub" title={item.title}>
              {item.sub}
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}
export function StatusBar({ stats }: { stats: LibraryStats }) {
  const { t, f, status } = useI18n();
  if (stats.total === 0) return null;
  return (
    <figure className="status-bar">
      <figcaption className="sr-only">{t('chart.statusCaption')}</figcaption>
      <div className="status-bar-track" aria-hidden="true">
        {stats.statuses.map((item) => (
          <span
            key={item.status}
            className={'tone-bg-' + statusTone[item.status]}
            style={{ flexGrow: item.count }}
            title={status(item.status) + ': ' + item.count}
          />
        ))}
      </div>
      <ul className="legend status-counts">
        {stats.statuses.map((item) => (
          <li key={item.status}>
            <span className={'status-dot tone-' + statusTone[item.status]} aria-hidden="true" />
            {status(item.status)}
            <strong>{f.number(item.count)}</strong>
          </li>
        ))}
      </ul>
    </figure>
  );
}
function BarChart({
  data,
  label,
  unit,
  colored = false,
}: {
  data: { key: string; label: string; value: number; detail?: string; tone?: string }[];
  label: string;
  unit: string;
  colored?: boolean;
}) {
  const { f } = useI18n();
  const max = Math.max(1, ...data.map((item) => item.value));
  const peak = data.reduce((best, item) => (item.value > best.value ? item : best), data[0]!);
  return (
    <figure className="bar-chart">
      <figcaption className="sr-only">{label}</figcaption>
      <div className="bars" aria-hidden="true">
        {data.map((item) => (
          <div
            key={item.key}
            className="bar-col"
            data-tip={
              item.label +
              ': ' +
              f.number(item.value) +
              ' ' +
              unit +
              (item.detail ? ' · ' + item.detail : '')
            }
          >
            <span className="bar-value">
              {item.value > 0 && item === peak ? f.number(item.value) : ''}
            </span>
            <span
              className={'bar' + (colored && item.tone ? ' bar-' + item.tone : '')}
              style={{ height: Math.max(item.value ? 4 : 0, (item.value / max) * 100) + '%' }}
            />
            <span className="bar-label">{item.label}</span>
          </div>
        ))}
      </div>
      <table className="sr-only">
        <caption>{label}</caption>
        <tbody>
          {data.map((item) => (
            <tr key={item.key}>
              <th scope="row">{item.label}</th>
              <td>
                {item.value} {unit}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
const scoreToneFor = (bucket: number) => (bucket >= 80 ? 'high' : bucket >= 60 ? 'mid' : 'low');
function ScoreChart({
  scores,
  label,
}: {
  scores: { bucket: number; count: number }[];
  label: string;
}) {
  const { t } = useI18n();
  return (
    <BarChart
      label={label}
      unit={t('stats.unitTitles')}
      colored
      data={scores.map((item) => ({
        key: String(item.bucket),
        label: String(item.bucket),
        value: item.count,
        tone: scoreToneFor(item.bucket),
      }))}
    />
  );
}
/** Activity squares: the last half year, or the whole year when the panel spans the row. */
export function Heatmap({ stats, full = false }: { stats: LibraryStats; full?: boolean }) {
  const { t, tp, f } = useI18n();
  const days = useMemo(() => (full ? stats.daily : stats.daily.slice(-182)), [stats.daily, full]);
  const weeks = useMemo(() => toWeeks(days), [days]);
  const max = Math.max(1, ...days.map((day) => day.views));
  const level = (views: number) => (views === 0 ? 0 : Math.min(4, Math.ceil((views / max) * 4)));
  const active = days.filter((day) => day.views > 0).length;
  const dayFormat = f.pattern({ day: 'numeric', month: 'short' });
  // Narrow panels scroll: start at the most recent weeks.
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (grid.current) grid.current.scrollLeft = grid.current.scrollWidth;
  }, [weeks]);
  return (
    <figure className={'heatmap' + (full ? ' is-full' : '')}>
      <figcaption>
        {active ? tp(full ? 'pstats.activeYear' : 'heat.active', active) : t('heat.none')}
      </figcaption>
      <div className="heatmap-grid" aria-hidden="true" ref={grid}>
        {weeks.map((week, index) => (
          <div key={index} className="heatmap-week">
            {week.map((cell, dayIndex) =>
              cell ? (
                <span
                  key={cell.day}
                  className={'heat heat-' + level(cell.views)}
                  data-tip={
                    dayFormat.format(parseDay(cell.day)) + ': ' + tp('common.views', cell.views)
                  }
                />
              ) : (
                <span key={'empty' + dayIndex} className="heat heat-empty" />
              ),
            )}
          </div>
        ))}
      </div>
      <div className="heatmap-scale" aria-hidden="true">
        {t('heat.less')}
        {[0, 1, 2, 3, 4].map((value) => (
          <span key={value} className={'heat heat-' + value} />
        ))}
        {t('heat.more')}
      </div>
    </figure>
  );
}
function GenreList({ stats, limit = 12 }: { stats: LibraryStats; limit?: number }) {
  const { t, f } = useI18n();
  if (!stats.genres.length) return <p className="muted small">{t('panel.noGenres')}</p>;
  const max = Math.max(...stats.genres.map((genre) => genre.count));
  return (
    <ul className="genre-bars">
      {stats.genres.slice(0, limit).map((genre) => (
        <li key={genre.id}>
          <span className="genre-name">{genre.name}</span>
          <span className="genre-track" aria-hidden="true">
            <span style={{ width: (genre.count / max) * 100 + '%' }} />
          </span>
          <span className="genre-count">
            {f.number(genre.count)}
            {genre.meanScore !== null && (
              <small className={'score-' + scoreTone(genre.meanScore)}> Ø {genre.meanScore}</small>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}
function PeopleList({ items, empty }: { items: LibraryStats['people']['cast']; empty: string }) {
  const { tp } = useI18n();
  if (!items.length) return <p className="muted small">{empty}</p>;
  return (
    <ol className="people-rank">
      {items.map((person, index) => (
        <li key={person.id}>
          <span className="people-rank-index">{index + 1}</span>
          <EntityAvatar kind="PERSON" path={person.profilePath} name={person.name} />
          <span className="people-rank-text">
            <PersonLink person={person} />
            <span>
              {tp('common.titles', person.count)}
              {person.meanScore !== null && (
                <span className={'score-' + scoreTone(person.meanScore)}>
                  {' '}
                  · Ø {person.meanScore}
                </span>
              )}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/* ───────────── Films and series ───────────── */

function MediaTiles({ stats }: { stats: LibraryStats }) {
  const { t, tp, f } = useI18n();
  const score = useScore();
  const time = f.watchTime(stats.watchMinutes);
  // Views count every viewing (rewatches too, like the watch time); distinct titles/episodes below.
  const distinct = (views: number, unique: number) =>
    unique < views ? t('tile.distinct', { count: f.number(unique) }) : undefined;
  return (
    <Kpis
      items={[
        { label: t('tile.total'), value: f.number(stats.total), icon: Clapperboard },
        {
          label: t('tile.movieViews'),
          value: f.number(stats.movieViews),
          sub: distinct(stats.movieViews, stats.uniqueMovies),
          title: t('tile.viewsNote'),
          icon: Film,
        },
        {
          label: t('tile.episodes'),
          value: f.number(stats.episodeViews),
          sub: distinct(stats.episodeViews, stats.uniqueEpisodes),
          title: t('tile.viewsNote'),
          icon: Tv,
        },
        { label: time.label, value: time.value, icon: Clock },
        {
          label: t('tile.mean'),
          value: score.mean(stats.meanScore),
          sub: stats.rated ? tp('stats.rated', stats.rated) : undefined,
          icon: Star,
        },
      ]}
    />
  );
}
/** Own scores against TMDB: overall lean, agreement, the biggest differences and the reach. */
function CommunityPanel({ stats, wide }: { stats: LibraryStats; wide: boolean }) {
  const { t, tp, f } = useI18n();
  const score = useScore();
  const delta = stats.communityDelta === null ? null : Math.round(stats.communityDelta);
  const detail = stats.communityDetail;
  const reach = stats.reach;
  const reachTotal = reach.niche + reach.known + reach.blockbuster;
  const verdict =
    reachTotal === 0
      ? null
      : reach.niche / reachTotal >= 0.35
        ? 'pstats.reachNiche'
        : reach.blockbuster / reachTotal >= 0.6
          ? 'pstats.reachMainstream'
          : 'pstats.reachMixed';
  const differences = (items: typeof detail.higher, title: string, icon: typeof TrendingUp) => {
    const Icon = icon;
    return (
      <div className="cmp-diff">
        <h3>
          <Icon size={14} aria-hidden="true" /> {title}
        </h3>
        {items.length ? (
          <ul>
            {items.map((item) => (
              <li key={item.media.id}>
                <Link href={mediaHref(item.media)} className="cmp-diff-row">
                  <span className="cmp-diff-poster">
                    <PosterImage
                      path={item.media.posterPath}
                      title={item.media.title}
                      type={item.media.type}
                      size="w92"
                    />
                  </span>
                  <span className="cmp-diff-text">
                    <strong>{item.media.title}</strong>
                    <span>
                      {t('pstats.vs', {
                        own: score.show(item.rating),
                        community: score.show(item.community),
                      })}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">{t('pstats.noDiff')}</p>
        )}
      </div>
    );
  };
  return (
    <Panel
      id="community"
      title={t('pstats.w.community')}
      wide={wide}
      meta={detail.compared ? tp('pstats.compared', detail.compared) : undefined}
    >
      {delta === null ? (
        <p className="muted small">{t('stats.deltaNone')}</p>
      ) : (
        <div className="cmp">
          <div className="cmp-lean">
            <p className="cmp-value">
              {delta > 0 ? '+' : ''}
              {f.number(delta)}
            </p>
            <div className="cmp-scale" aria-hidden="true">
              <span
                className="cmp-fill"
                style={
                  delta >= 0
                    ? { left: '50%', width: Math.min(50, Math.abs(delta) * 2) + '%' }
                    : { right: '50%', width: Math.min(50, Math.abs(delta) * 2) + '%' }
                }
              />
              <span className="cmp-center" />
            </div>
            <div className="cmp-scale-labels" aria-hidden="true">
              <span>{t('pstats.harsher')}</span>
              <span>{t('pstats.kinder')}</span>
            </div>
            <p className="small">
              {Math.abs(delta) <= 2
                ? t('stats.deltaSame')
                : delta < 0
                  ? t('stats.deltaHarsh', { value: f.number(Math.abs(delta)) })
                  : t('stats.deltaGenerous', { value: f.number(delta) })}{' '}
              {detail.agreement !== null &&
                t('pstats.agreement', { share: f.percent(detail.agreement) })}
            </p>
          </div>
          <div className="cmp-diffs">
            {differences(detail.higher, t('pstats.higher'), TrendingUp)}
            {differences(detail.lower, t('pstats.lower'), TrendingDown)}
          </div>
        </div>
      )}
      {reachTotal > 0 && (
        <div className="cmp-reach">
          <h3>{t('pstats.reach')}</h3>
          <div className="reach-bar" aria-hidden="true">
            {(['niche', 'known', 'blockbuster'] as const).map((key) =>
              reach[key] ? (
                <span key={key} className={'reach-' + key} style={{ flexGrow: reach[key] }} />
              ) : null,
            )}
          </div>
          <ul className="legend">
            {(['niche', 'known', 'blockbuster'] as const).map((key) => (
              <li key={key}>
                <span className={'legend-swatch reach-' + key} aria-hidden="true" />
                {t(('pstats.reach.' + key) as MessageKey)}
                <strong>{f.percent(reach[key] / reachTotal)}</strong>
              </li>
            ))}
          </ul>
          <p className="caption">
            {verdict && t(verdict as MessageKey)} {t('pstats.reachHint')}
          </p>
        </div>
      )}
    </Panel>
  );
}
const rankTypes: Record<RankMetric, StatsType | null> = {
  movies: 'MOVIE',
  episodes: 'TV',
  minutes: null,
  rated: null,
  books: 'BOOK',
  meanScore: null,
};
/** Where the visible figures fall among all members (anonymous nightly distribution). */
function RankingPanel({
  username,
  type,
  wide,
}: {
  username: string;
  type: StatsType | '';
  wide: boolean;
}) {
  const { t, f } = useI18n();
  const score = useScore();
  const ranking = useRanking(username, true);
  const items = (ranking.data?.ranks ?? []).filter(
    (item) => !type || rankTypes[item.metric] === type,
  );
  const value = (metric: RankMetric, raw: number) =>
    metric === 'minutes'
      ? (f.runtime(raw) ?? '0')
      : metric === 'meanScore'
        ? score.mean(raw)
        : f.number(raw);
  return (
    <Panel id="ranking" title={t('pstats.w.ranking')} wide={wide}>
      {ranking.error ? (
        <ErrorState error={ranking.error} onRetry={() => void ranking.refetch()} />
      ) : !ranking.data ? (
        <div className="skeleton skeleton-block" />
      ) : !items.length ? (
        <p className="muted small">{t('pstats.rankEmpty')}</p>
      ) : (
        <>
          <ul className="rank-list">
            {items.map((item) => (
              <li key={item.metric}>
                <div className="rank-head">
                  <span>{t(('pstats.rank.' + item.metric) as MessageKey)}</span>
                  <strong>{value(item.metric, item.value)}</strong>
                </div>
                {item.below === null ? (
                  <p className="muted small">
                    {t('pstats.rankPending', { count: RANK_MIN_POPULATION })}
                  </p>
                ) : (
                  <>
                    <div className="rank-track" aria-hidden="true">
                      <span style={{ width: Math.max(2, item.below) + '%' }} />
                    </div>
                    <p className="small rank-text">
                      {item.metric === 'meanScore'
                        ? t('pstats.rankMeanBelow', { share: f.percent(item.below / 100) })
                        : item.below >= 90
                          ? t('pstats.rankTop', { share: f.percent((100 - item.below) / 100) })
                          : t('pstats.rankBelow', { share: f.percent(item.below / 100) })}
                    </p>
                  </>
                )}
              </li>
            ))}
          </ul>
          <p className="caption">
            {ranking.data.updatedAt
              ? t('pstats.rankNote', {
                  date: f
                    .pattern({ day: 'numeric', month: 'short' })
                    .format(new Date(ranking.data.updatedAt)),
                })
              : t('pstats.rankNoteNone')}
          </p>
        </>
      )}
    </Panel>
  );
}
/** Library by status, plus titles and watch time per type in the type colours. */
function LibraryPanel({ stats, wide }: { stats: LibraryStats; wide: boolean }) {
  const { t, f } = useI18n();
  const minutes = stats.typeMinutes.reduce((sum, item) => sum + item.minutes, 0);
  const count = (type: 'MOVIE' | 'TV') =>
    stats.types.find((item) => item.type === type)?.count ?? 0;
  return (
    <Panel id="library" title={t('pstats.w.library')} wide={wide}>
      <StatusBar stats={stats} />
      <div className="library-split">
        <div>
          <h3>{t('pstats.titles')}</h3>
          <dl className="type-split">
            {(['TV', 'MOVIE'] as const).map((type) => (
              <div key={type} className={'seg-' + type.toLowerCase()}>
                <dt>
                  <span className="legend-swatch type-swatch" aria-hidden="true" />
                  {type === 'MOVIE' ? t('common.movies') : t('common.shows')}
                </dt>
                <dd>{f.number(count(type))}</dd>
              </div>
            ))}
            <div>
              <dt>{t('panel.favorites')}</dt>
              <dd>{f.number(stats.favorites)}</dd>
            </div>
          </dl>
        </div>
        {minutes > 0 && (
          <div>
            <h3>{t('stats.watchTime')}</h3>
            <div className="split-bar" aria-hidden="true">
              {stats.typeMinutes.map((item) =>
                item.minutes ? (
                  <span
                    key={item.type}
                    className={'seg-' + item.type.toLowerCase()}
                    style={{ flexGrow: item.minutes }}
                  />
                ) : null,
              )}
            </div>
            <ul className="legend is-stacked">
              {stats.typeMinutes.map((item) => (
                <li key={item.type} className={'seg-' + item.type.toLowerCase()}>
                  <span className="legend-swatch type-swatch" aria-hidden="true" />
                  {item.type === 'MOVIE' ? t('common.movies') : t('common.shows')}
                  <strong>{f.runtime(item.minutes) ?? '0'}</strong>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Panel>
  );
}
function BoxOfficePanel({ stats, wide }: { stats: LibraryStats; wide: boolean }) {
  const { t, f } = useI18n();
  const box = stats.boxOffice;
  if (!box.withData)
    return (
      <Panel id="box" title={t('stats.box')} wide={wide}>
        <p className="muted small">{t('stats.boxEmpty')}</p>
      </Panel>
    );
  const highlight = (
    label: string,
    item: NonNullable<typeof box.best>,
    icon: typeof TrendingUp,
  ) => {
    const Icon = icon;
    return (
      <Link
        href={mediaHref(item.media)}
        className={'box-highlight ' + (item.profit >= 0 ? 'is-profit' : 'is-loss')}
      >
        <span className="box-poster">
          <PosterImage
            path={item.media.posterPath}
            title={item.media.title}
            type="MOVIE"
            size="w154"
          />
        </span>
        <span className="box-highlight-text">
          <span className="box-label">
            <Icon size={14} aria-hidden="true" /> {label}
          </span>
          <strong>{item.media.title}</strong>
          <span className="box-amount">{f.signedMoney(item.profit)}</span>
          {item.roi !== null && (
            <span className="muted small">{t('fact.roi', { value: f.number(item.roi) })}</span>
          )}
        </span>
      </Link>
    );
  };
  const share = Math.min(100, (box.budget / Math.max(box.budget, box.revenue)) * 100);
  return (
    <Panel
      id="box"
      title={t('stats.box')}
      wide={wide}
      className="box-panel"
      meta={t('stats.boxProfitable', { count: box.profitable, total: box.withData })}
    >
      <div className="box-layout">
        <div>
          <dl className="box-figures">
            <div>
              <dt>{t('stats.boxRevenue')}</dt>
              <dd>{f.money(box.revenue)}</dd>
            </div>
            <div>
              <dt>{t('stats.boxBudget')}</dt>
              <dd>{f.money(box.budget)}</dd>
            </div>
            <div className={box.profit >= 0 ? 'is-profit' : 'is-loss'}>
              <dt>{box.profit >= 0 ? t('stats.boxProfit') : t('stats.boxLoss')}</dt>
              <dd>{f.signedMoney(box.profit)}</dd>
            </div>
          </dl>
          <div className="box-balance" aria-hidden="true">
            <span className="box-balance-budget" style={{ width: share + '%' }} />
          </div>
        </div>
        <div className="box-highlights">
          {box.best && highlight(t('stats.boxBest'), box.best, TrendingUp)}
          {box.worst &&
            highlight(
              box.worst.profit < 0 ? t('stats.boxWorst') : t('stats.boxWeakest'),
              box.worst,
              TrendingDown,
            )}
        </div>
      </div>
      <p className="caption">
        {t('stats.boxCoverage', { count: box.withData, total: box.movies })}
      </p>
    </Panel>
  );
}

/* ───────────── Books ───────────── */

function BookTiles({ books }: { books: BookStats }) {
  const { t, tp, f } = useI18n();
  const score = useScore();
  return (
    <Kpis
      items={[
        {
          label: t('pstats.books.read'),
          value: f.number(books.completed),
          sub: t('pstats.books.thisYear', { count: f.number(books.thisYear) }),
          icon: BookOpen,
        },
        { label: t('pstats.books.pages'), value: f.number(books.pages), icon: Layers },
        { label: t('pstats.books.reading'), value: f.number(books.reading), icon: Clock },
        { label: t('yb.rereads'), value: f.number(books.rereads ?? 0), icon: BookOpen },
        {
          label: t('pstats.books.avgPages'),
          value: books.averagePages === null ? '–' : f.number(books.averagePages),
          sub: books.longest
            ? t('pstats.books.longest', {
                title: books.longest.title,
                pages: f.number(books.longest.pages),
              })
            : undefined,
          title: books.longest?.title,
          icon: BookOpen,
        },
        {
          label: t('pstats.books.mean'),
          value: score.mean(books.meanScore),
          sub: books.rated ? tp('pstats.books.rated', books.rated) : undefined,
          icon: Star,
        },
      ]}
    />
  );
}
function BookAuthors({ books }: { books: BookStats }) {
  const { t, tp } = useI18n();
  if (!books.authors.length) return <p className="muted small">{t('pstats.books.authorsEmpty')}</p>;
  const max = Math.max(...books.authors.map((author) => author.count));
  return (
    <ol className="author-rank">
      {books.authors.map((author, index) => (
        <li key={author.name}>
          <span className="people-rank-index">{index + 1}</span>
          <span className="author-text">
            <strong>{author.name}</strong>
            <span>
              {tp('pstats.books.count', author.count)}
              {author.meanScore !== null && (
                <span className={'score-' + scoreTone(author.meanScore)}>
                  {' '}
                  · Ø {author.meanScore}
                </span>
              )}
            </span>
          </span>
          <span className="author-track" aria-hidden="true">
            <span style={{ width: (author.count / max) * 100 + '%' }} />
          </span>
        </li>
      ))}
    </ol>
  );
}
function LongestBook({ books }: { books: BookStats }) {
  const { t, f } = useI18n();
  if (!books.longest) return null;
  return (
    <Link href={bookHref(books.longest)} className="longest-book">
      <span className="longest-cover" aria-hidden="true">
        <BookCover src={books.longest.coverUrl} title={books.longest.title} size="S" />
      </span>
      <span>
        <span className="muted small">{t('pstats.books.longestLabel')}</span>
        <strong>{books.longest.title}</strong>
        <span className="muted small">
          {t('pstats.books.pagesCount', { count: f.number(books.longest.pages) })}
        </span>
      </span>
    </Link>
  );
}

/* ───────────── The board ───────────── */

/** Renders the owner's panels in their order and width; the type filter narrows them. */
function StatsBoard({
  profile,
  layout,
  type,
  stats,
  books,
}: {
  profile: PublicProfile;
  layout: StatsLayout;
  type: StatsType | '';
  stats: LibraryStats | null;
  books: BookStats | null;
}) {
  const { t, tp, f } = useI18n();
  const month = f.pattern({ month: 'short' });
  const weekday = f.pattern({ weekday: 'short', timeZone: 'UTC' });
  const showBooks = layout.books && (type === '' || type === 'BOOK') && !!books;
  const showMedia = type !== 'BOOK' && !!stats;
  const render = (id: StatsWidget, wide: boolean): ReactNode => {
    const isBook = bookWidgets.includes(id);
    if (isBook && (!showBooks || !books)) return null;
    if (isBook && books!.total === 0) {
      return id === 'bookTiles' ? (
        <Panel key={id} id={id} title={t('pstats.w.bookTiles')} wide={wide}>
          <p className="muted small">{t('pstats.books.empty')}</p>
        </Panel>
      ) : null;
    }
    // The criteria panel loads its own data, also for books.
    if (!isBook && id !== 'ranking' && id !== 'summary' && id !== 'criteria' && !showMedia)
      return null;
    switch (id) {
      case 'summary':
      case 'tiles':
        return null; // Rendered above the board.
      case 'scores':
        return (
          <Panel
            key={id}
            id={id}
            title={t('stats.scores')}
            wide={wide}
            meta={
              tp('stats.rated', stats!.rated) +
              (stats!.medianScore !== null
                ? ' · ' + t('stats.median', { value: stats!.medianScore })
                : '')
            }
          >
            <ScoreChart scores={stats!.scores} label={t('stats.scoresLabel')} />
          </Panel>
        );
      case 'community':
        return <CommunityPanel key={id} stats={stats!} wide={wide} />;
      case 'ranking':
        return <RankingPanel key={id} username={profile.username} type={type} wide={wide} />;
      case 'criteria':
        return profile.isSelf ? (
          <div key={id} className={'stat-slot' + (wide ? ' is-wide' : '')}>
            <CriteriaPanel
              type={type === 'MOVIE' || type === 'TV' || type === 'BOOK' ? type : ''}
            />
          </div>
        ) : null;
      case 'monthly':
        return (
          <Panel key={id} id={id} title={t('stats.monthly')} wide={wide} meta={t('stats.last12')}>
            <BarChart
              label={t('stats.monthlyLabel')}
              unit={t('stats.unitViews')}
              data={stats!.monthly.map((item) => ({
                key: item.month,
                label: month.format(parseDay(item.month + '-15')),
                value: item.views,
                detail: f.runtime(item.minutes) ?? '0',
              }))}
            />
          </Panel>
        );
      case 'weekdays':
        return (
          <Panel key={id} id={id} title={t('stats.weekdays')} wide={wide}>
            <BarChart
              label={t('stats.weekdaysLabel')}
              unit={t('stats.unitViews')}
              data={stats!.weekdays.map((item) => ({
                key: String(item.weekday),
                // 2024-01-01 was a Monday; offsets give localized weekday names.
                label: weekday.format(new Date(Date.UTC(2024, 0, 1 + item.weekday))),
                value: item.views,
              }))}
            />
          </Panel>
        );
      case 'library':
        return <LibraryPanel key={id} stats={stats!} wide={wide} />;
      case 'genres':
        return (
          <Panel key={id} id={id} title={t('stats.genres')} wide={wide} meta={t('stats.genreHint')}>
            <GenreList stats={stats!} />
          </Panel>
        );
      case 'decades':
        return stats!.decades.length ? (
          <Panel key={id} id={id} title={t('stats.decades')} wide={wide}>
            <BarChart
              label={t('stats.decadesLabel')}
              unit={t('stats.unitTitles')}
              data={stats!.decades.map((item) => ({
                key: String(item.decade),
                label: "'" + String(item.decade).slice(2),
                value: item.count,
              }))}
            />
          </Panel>
        ) : null;
      case 'cast':
        return (
          <Panel key={id} id={id} title={t('stats.cast')} wide={wide}>
            <PeopleList
              items={stats!.people.cast.slice(0, wide ? 12 : 8)}
              empty={t('stats.peopleEmpty')}
            />
          </Panel>
        );
      case 'directors':
        return (
          <Panel key={id} id={id} title={t('stats.directors')} wide={wide}>
            <PeopleList items={stats!.people.directors} empty={t('stats.peopleEmpty')} />
          </Panel>
        );
      case 'boxOffice':
        return type === 'TV' ? null : <BoxOfficePanel key={id} stats={stats!} wide={wide} />;
      case 'activity':
        return (
          <Panel key={id} id={id} title={t('panel.activity')} wide={wide}>
            <Heatmap stats={stats!} full={wide} />
          </Panel>
        );
      case 'bookTiles':
        return null; // Rendered above the board.
      case 'bookMonthly':
        return (
          <Panel
            key={id}
            id={id}
            title={t('pstats.w.bookMonthly')}
            wide={wide}
            meta={t('stats.last12')}
          >
            <BarChart
              label={t('pstats.books.monthlyLabel')}
              unit={t('pstats.books.unit')}
              data={books!.monthly.map((item) => ({
                key: item.month,
                label: month.format(parseDay(item.month + '-15')),
                value: item.books,
                detail: t('pstats.books.pagesCount', { count: f.number(item.pages) }),
              }))}
            />
            {books!.yearly?.some((year) => year.books > 0) && (
              <dl className="year-book-stats">
                {books!.yearly.map((year) => (
                  <div key={year.year}>
                    <dt>{year.year}</dt>
                    <dd>{tp('yb.books', year.books)}</dd>
                    <dd className="small">{tp('yb.pageCount', year.pages)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </Panel>
        );
      case 'bookScores':
        return (
          <Panel
            key={id}
            id={id}
            title={t('pstats.w.bookScores')}
            wide={wide}
            meta={
              tp('pstats.books.rated', books!.rated) +
              (books!.medianScore !== null
                ? ' · ' + t('stats.median', { value: books!.medianScore })
                : '')
            }
          >
            <ScoreChart scores={books!.scores} label={t('pstats.books.scoresLabel')} />
          </Panel>
        );
      case 'bookAuthors':
        return (
          <Panel key={id} id={id} title={t('pstats.w.bookAuthors')} wide={wide}>
            <BookAuthors books={books!} />
            <LongestBook books={books!} />
          </Panel>
        );
    }
  };
  const visible = layout.widgets.filter((item) => item.visible);
  const has = (id: StatsWidget) => visible.some((item) => item.id === id);
  const panels = visible.map((item) => render(item.id, item.wide)).filter(Boolean);
  return (
    <>
      {showMedia && has('tiles') && (
        <section className="stats-block" aria-label={t('pstats.w.tiles')}>
          {showBooks && <h2 className="stats-block-title">{t('pstats.mediaTitle')}</h2>}
          <MediaTiles stats={stats!} />
        </section>
      )}
      {showBooks && books!.total > 0 && has('bookTiles') && (
        <section className="stats-block" aria-label={t('pstats.w.bookTiles')}>
          {showMedia && <h2 className="stats-block-title">{t('summary.books')}</h2>}
          <BookTiles books={books!} />
        </section>
      )}
      {panels.length > 0 && <div className="stats-board">{panels}</div>}
    </>
  );
}

export function StatsTab({ profile }: { profile: PublicProfile }) {
  const { t, tp } = useI18n();
  const params = useSearchParams();
  const [draft, setDraft] = useState<StatsLayout | null>(null);
  const [customizing, setCustomizing] = useState(false);
  const layout = draft ?? profile.statsLayout;
  const typeParam = params.get('type');
  const type: StatsType | '' =
    typeParam === 'MOVIE' || typeParam === 'TV' || (typeParam === 'BOOK' && layout.books)
      ? typeParam
      : '';
  const mediaType = type === 'MOVIE' || type === 'TV' ? type : '';
  const stats = useUserStats(profile.username, mediaType, type !== 'BOOK');
  const overall = useUserStats(profile.username);
  const books = useBookStats(profile.username, layout.books);
  const base = '/u/' + profile.username;
  const types: [StatsType | '', MessageKey][] = [
    ['', 'common.all'],
    ['TV', 'common.shows'],
    ['MOVIE', 'common.movies'],
    ...(layout.books ? [['BOOK', 'summary.books'] as [StatsType, MessageKey]] : []),
  ];
  const summaryTypes: StatsType[] = layout.books ? ['TV', 'MOVIE', 'BOOK'] : ['TV', 'MOVIE'];
  const mediaData = type === 'BOOK' ? null : (stats.data ?? null);
  const bookData = layout.books ? (books.data ?? null) : null;
  const loading = (type !== 'BOOK' && !stats.data) || (layout.books && !books.data);
  const error = stats.error ?? (layout.books ? books.error : null);
  const mediaEmpty =
    !mediaData || (mediaData.total === 0 && mediaData.movieViews + mediaData.episodeViews === 0);
  const booksEmpty = !bookData || bookData.total === 0;
  const showSummary = layout.widgets.some((item) => item.id === 'summary' && item.visible);
  return (
    <div className="stats-page-root" style={typeColors(layout.colors)}>
      {showSummary && overall.data && (bookData || !layout.books) && (
        <SummaryStrip
          types={summaryTypes}
          stats={overall.data}
          books={bookData ?? undefined}
          base={base}
        />
      )}
      <div className="stats-toolbar">
        <nav className="segmented" aria-label={t('stats.typeFilter')}>
          {types.map(([value, key]) => (
            <Link
              key={value}
              href={base + '/stats' + (value ? '?type=' + value : '')}
              aria-current={type === value ? 'page' : undefined}
              scroll={false}
            >
              {t(key)}
            </Link>
          ))}
        </nav>
        {profile.isSelf && (
          <Button variant="secondary" size="sm" onClick={() => setCustomizing(true)}>
            <SlidersHorizontal size={15} /> {t('pstats.customize')}
          </Button>
        )}
      </div>
      {error ? (
        <ErrorState
          error={error}
          onRetry={() => void Promise.all([stats.refetch(), books.refetch()])}
        />
      ) : loading ? (
        <div className="skeleton skeleton-block" />
      ) : mediaEmpty && (booksEmpty || type !== '') && type !== 'BOOK' ? (
        <EmptyState title={t('stats.emptyTitle')}>
          <p>{profile.isSelf ? t('stats.emptyText') : t('stats.emptyOther')}</p>
        </EmptyState>
      ) : (
        <>
          <StatsBoard
            profile={profile}
            layout={layout}
            type={type}
            stats={mediaEmpty ? null : mediaData}
            books={bookData}
          />
          {mediaData && !mediaEmpty && (
            <p className="caption">
              {t('stats.footnote', { timezone: mediaData.timezone })} {t('stats.backfillNote')}{' '}
              {mediaData.peopleCoverage.total > 0 &&
                t('stats.peopleCoverage', {
                  count: mediaData.peopleCoverage.withData,
                  total: mediaData.peopleCoverage.total,
                })}{' '}
              {mediaData.incompleteRuntimeViews > 0 &&
                tp('stats.incomplete', mediaData.incompleteRuntimeViews)}
            </p>
          )}
        </>
      )}
      {profile.isSelf && overall.data && (
        <StatsComparisons
          owner={profile.username}
          media={overall.data}
          books={bookData ?? undefined}
        />
      )}
      {profile.isSelf && (
        <StatsCustomizer
          open={customizing}
          value={profile.statsLayout}
          onPreview={setDraft}
          onClose={() => {
            setCustomizing(false);
            setDraft(null);
          }}
        />
      )}
    </div>
  );
}
