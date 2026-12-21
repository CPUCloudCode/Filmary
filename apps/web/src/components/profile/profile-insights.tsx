'use client';
import Link from 'next/link';
import { useMemo, useState, type CSSProperties } from 'react';
import { ArrowRight, Flame, Heart, Maximize2, Trophy } from 'lucide-react';
import { Dialog } from '@taleshelf/ui';
import type { LibraryStats, UserAccent } from '@taleshelf/contracts';
import { parseDay, scoreTone } from '../../lib/format';
import { useScore } from '../../lib/score';
import { useI18n } from '../../i18n';
import { accentProps } from '../../lib/community-accent';
import { PosterImage } from '../shared/media/media';
import { mediaHref } from '../../lib/links';

type Day = LibraryStats['daily'][number];
type Genre = LibraryStats['genres'][number];

/** Small icon button in a panel head that opens the detail view of that panel. */
export function ExpandButton({ onClick }: { onClick: () => void }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className="icon-button small panel-expand"
      onClick={onClick}
      aria-label={t('insights.expand')}
      title={t('insights.expand')}
    >
      <Maximize2 size={15} />
    </button>
  );
}

/** Days grouped into Monday-first weeks; leading gaps stay null. */
export function toWeeks(days: Day[]) {
  if (!days.length) return [];
  const offset = (parseDay(days[0]!.day).getUTCDay() + 6) % 7;
  const cells: (Day | null)[] = [...Array<null>(offset).fill(null), ...days];
  const weeks: (Day | null)[][] = [];
  for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7));
  return weeks;
}

/** Longest and current run of consecutive days with at least one view. */
function streaks(days: Day[]) {
  let longest = 0;
  let run = 0;
  for (const day of days) {
    run = day.views > 0 ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  // Today without a view yet does not break a streak that ran until yesterday.
  let index = days.length - 1;
  if (index >= 0 && days[index]!.views === 0) index -= 1;
  let current = 0;
  while (index >= 0 && days[index]!.views > 0) {
    current += 1;
    index -= 1;
  }
  return { longest, current };
}

function heatLevel(value: number, max: number) {
  return value <= 0 ? 0 : Math.min(4, Math.ceil((value / Math.max(1, max)) * 4));
}

/* ─────────────────────────────── Activity ─────────────────────────────── */

export function ActivityDialog({
  stats,
  accent,
  open,
  onOpenChange,
}: {
  stats: LibraryStats;
  accent: UserAccent;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, tp, f } = useI18n();
  const [metric, setMetric] = useState<'views' | 'minutes'>('views');
  const days = stats.daily;
  const summary = useMemo(() => {
    const active = days.filter((day) => day.views > 0);
    const views = active.reduce((sum, day) => sum + day.views, 0);
    const minutes = days.reduce((sum, day) => sum + day.minutes, 0);
    const best = active.reduce<Day | null>(
      (top, day) => (!top || day.views > top.views ? day : top),
      null,
    );
    const weekdays = Array.from({ length: 7 }, () => ({ views: 0, minutes: 0 }));
    const months = new Map<string, { views: number; minutes: number }>();
    for (const day of days) {
      const weekday = weekdays[(parseDay(day.day).getUTCDay() + 6) % 7]!;
      weekday.views += day.views;
      weekday.minutes += day.minutes;
      const key = day.day.slice(0, 7);
      const month = months.get(key) ?? { views: 0, minutes: 0 };
      month.views += day.views;
      month.minutes += day.minutes;
      months.set(key, month);
    }
    return {
      active: active.length,
      views,
      minutes,
      best,
      weekdays,
      // The first month is usually cut off by the 53-week window; show the last twelve.
      months: [...months.entries()].slice(-12),
      ...streaks(days),
    };
  }, [days]);
  const weeks = useMemo(() => toWeeks(days), [days]);
  const max = Math.max(1, ...days.map((day) => day[metric]));
  const dayFormat = f.pattern({
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
  const monthFormat = f.pattern({ month: 'short', timeZone: 'UTC' });
  const weekdayFormat = f.pattern({ weekday: 'short', timeZone: 'UTC' });
  // 2024-01-01 was a Monday.
  const weekdayNames = Array.from({ length: 7 }, (_, index) =>
    weekdayFormat.format(new Date(Date.UTC(2024, 0, 1 + index))),
  );
  const value = (amount: number) =>
    metric === 'views' ? f.number(amount) : (f.runtime(amount) ?? f.number(0));
  const tip = (day: Day) =>
    dayFormat.format(parseDay(day.day)) +
    ': ' +
    tp('common.views', day.views) +
    (day.minutes ? ' · ' + f.runtime(day.minutes) : '');
  const weekdayMax = Math.max(1, ...summary.weekdays.map((item) => item[metric]));
  const monthMax = Math.max(1, ...summary.months.map(([, item]) => item[metric]));
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('profile.activityHistory')}
      description={t('insights.activityLead')}
      size="lg"
      closeLabel={t('common.close')}
      className="insight-dialog"
    >
      <div {...accentProps(accent)} className="insight-body">
        <dl className="insight-tiles">
          <div>
            <dt>{t('insights.activeDays')}</dt>
            <dd>{f.number(summary.active)}</dd>
          </div>
          <div>
            <dt>{t('insights.views')}</dt>
            <dd>{f.number(summary.views)}</dd>
          </div>
          <div>
            <dt>{t('insights.time')}</dt>
            <dd>{f.runtime(summary.minutes) ?? f.number(0)}</dd>
            {summary.active > 0 && (
              <span>
                {t('insights.perActiveDay', {
                  value: f.runtime(Math.round(summary.minutes / summary.active)) ?? '–',
                })}
              </span>
            )}
          </div>
          <div>
            <dt>
              <Flame size={13} aria-hidden="true" /> {t('insights.currentStreak')}
            </dt>
            <dd>{tp('insights.days', summary.current)}</dd>
          </div>
          <div>
            <dt>
              <Trophy size={13} aria-hidden="true" /> {t('insights.longestStreak')}
            </dt>
            <dd>{tp('insights.days', summary.longest)}</dd>
          </div>
          <div>
            <dt>{t('insights.bestDay')}</dt>
            <dd>
              {summary.best ? dayFormat.format(parseDay(summary.best.day)) : t('insights.none')}
            </dd>
            {summary.best && <span>{tp('common.views', summary.best.views)}</span>}
          </div>
        </dl>

        <div className="insight-toolbar">
          <div className="segmented" role="group" aria-label={t('insights.metric')}>
            {(['views', 'minutes'] as const).map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={metric === item}
                onClick={() => setMetric(item)}
              >
                {t(item === 'views' ? 'insights.metricViews' : 'insights.metricTime')}
              </button>
            ))}
          </div>
        </div>

        <figure className="year-heat" style={{ '--weeks': weeks.length } as CSSProperties}>
          <figcaption className="sr-only">{t('insights.heatLabel')}</figcaption>
          <div
            className="year-heat-scroll"
            aria-hidden="true"
            // Narrow screens scroll: start at the most recent weeks.
            ref={(element) => {
              if (element) element.scrollLeft = element.scrollWidth;
            }}
          >
            <div className="year-heat-months">
              {weeks.map((week, index) => {
                const first = week.find((cell) => cell && cell.day.endsWith('-01'));
                const label =
                  first || index === 0
                    ? monthFormat.format(parseDay((first ?? week.find(Boolean))!.day))
                    : '';
                return <span key={index}>{index > weeks.length - 3 && !first ? '' : label}</span>;
              })}
            </div>
            <div className="year-heat-body">
              <div className="year-heat-days">
                {weekdayNames.map((name, index) => (
                  <span key={name}>{index % 2 === 0 ? name : ''}</span>
                ))}
              </div>
              <div className="year-heat-grid">
                {weeks.map((week, index) => (
                  <div key={index} className="year-heat-week">
                    {week.map((cell, dayIndex) =>
                      cell ? (
                        <span
                          key={cell.day}
                          className={'heat heat-' + heatLevel(cell[metric], max)}
                          data-tip={tip(cell)}
                        />
                      ) : (
                        <span key={'empty' + dayIndex} className="heat heat-empty" />
                      ),
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="heatmap-scale" aria-hidden="true">
            {t('heat.less')}
            {[0, 1, 2, 3, 4].map((level) => (
              <span key={level} className={'heat heat-' + level} />
            ))}
            {t('heat.more')}
          </div>
        </figure>

        <div className="insight-columns">
          <section aria-labelledby="insight-weekdays">
            <h3 id="insight-weekdays">{t('insights.weekdays')}</h3>
            <ul className="insight-hbars">
              {summary.weekdays.map((item, index) => (
                <li key={index}>
                  <span>{weekdayNames[index]}</span>
                  <span className="insight-track" aria-hidden="true">
                    <span style={{ width: (item[metric] / weekdayMax) * 100 + '%' }} />
                  </span>
                  <strong>{value(item[metric])}</strong>
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="insight-months">
            <h3 id="insight-months">{t('insights.months')}</h3>
            <ol className="insight-columns-chart">
              {summary.months.map(([month, item]) => (
                <li
                  key={month}
                  data-tip={
                    f
                      .pattern({ month: 'long', year: 'numeric', timeZone: 'UTC' })
                      .format(parseDay(month + '-15')) +
                    ': ' +
                    tp('common.views', item.views) +
                    (item.minutes ? ' · ' + f.runtime(item.minutes) : '')
                  }
                >
                  <span className="insight-column" aria-hidden="true">
                    <span
                      style={{
                        height:
                          Math.max(item[metric] ? 4 : 0, (item[metric] / monthMax) * 100) + '%',
                      }}
                    />
                  </span>
                  <span className="insight-column-label">
                    {monthFormat.format(parseDay(month + '-15'))}
                  </span>
                  <span className="sr-only">{value(item[metric])}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>
        <p className="caption">{t('insights.yearCaption', { timezone: stats.timezone })}</p>
      </div>
    </Dialog>
  );
}

/* ──────────────────────────────── Genres ──────────────────────────────── */

const DONUT_SLICES = 6;

function GenreDonut({ genres }: { genres: Genre[] }) {
  const { t, tp, f } = useI18n();
  const total = genres.reduce((sum, genre) => sum + genre.count, 0);
  const slices = genres.slice(0, DONUT_SLICES).map((genre, index) => ({
    key: genre.id,
    name: genre.name,
    count: genre.count,
    tone: 'genre-tone-' + (index + 1),
  }));
  const rest = genres.slice(DONUT_SLICES).reduce((sum, genre) => sum + genre.count, 0);
  if (rest)
    slices.push({
      key: 'others',
      name: t('insights.others'),
      count: rest,
      tone: 'genre-tone-rest',
    });
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const gap = slices.length > 1 ? 2.2 : 0;
  let offset = 0;
  return (
    <div className="genre-donut">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        {slices.map((slice) => {
          const length = (slice.count / total) * circumference;
          const dash = Math.max(0.5, length - gap);
          const circle = (
            <circle
              key={slice.key}
              className={slice.tone}
              cx="50"
              cy="50"
              r={radius}
              strokeDasharray={dash + ' ' + (circumference - dash)}
              strokeDashoffset={-offset}
            />
          );
          offset += length;
          return circle;
        })}
      </svg>
      <div className="genre-donut-center">
        <strong>{f.number(genres.length)}</strong>
        <span>{tp('insights.genreWord', genres.length)}</span>
      </div>
      <ul className="genre-donut-legend">
        {slices.map((slice) => (
          <li key={slice.key}>
            <span className={'genre-dot ' + slice.tone} aria-hidden="true" />
            <span>{slice.name}</span>
            <span>{f.number(slice.count)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function GenreDialog({
  stats,
  accent,
  base,
  open,
  onOpenChange,
}: {
  stats: LibraryStats;
  accent: UserAccent;
  /** Profile path, used to open the list filtered by a genre. */
  base: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, tp, f } = useI18n();
  const score = useScore();
  const [sort, setSort] = useState<'count' | 'score' | 'minutes'>('count');
  const genres = stats.genres;
  const sorted = useMemo(
    () =>
      [...genres].sort((a, b) =>
        sort === 'score'
          ? (b.meanScore ?? -1) - (a.meanScore ?? -1) || b.count - a.count
          : sort === 'minutes'
            ? b.minutes - a.minutes || b.count - a.count
            : b.count - a.count || a.name.localeCompare(b.name),
      ),
    [genres, sort],
  );
  const titles = Math.max(stats.total, ...genres.map((genre) => genre.count), 1);
  const maxCount = Math.max(1, ...genres.map((genre) => genre.count));
  const best = genres
    .filter((genre) => genre.meanScore !== null)
    .reduce<Genre | null>(
      (top, genre) => (!top || genre.meanScore! > top.meanScore! ? genre : top),
      null,
    );
  const most = genres.reduce<Genre | null>(
    (top, genre) => (!top || genre.minutes > top.minutes ? genre : top),
    null,
  );
  const highlights = [
    {
      label: t('insights.topGenre'),
      genre: genres[0],
      detail: genres[0] && tp('common.titles', genres[0].count),
    },
    {
      label: t('insights.bestGenre'),
      genre: best,
      detail: best && 'Ø ' + score.mean(best.meanScore),
    },
    {
      label: t('insights.timeGenre'),
      genre: most && most.minutes > 0 ? most : null,
      detail: most && most.minutes > 0 ? f.runtime(most.minutes) : null,
    },
  ];
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('profile.genreOverview')}
      description={t('insights.genreLead')}
      size="lg"
      closeLabel={t('common.close')}
      className="insight-dialog"
    >
      <div {...accentProps(accent)} className="insight-body">
        <div className="genre-hero">
          <GenreDonut genres={genres} />
          <dl className="genre-highlights">
            {highlights.map((item) => (
              <div key={item.label}>
                <dt>{item.label}</dt>
                <dd>{item.genre ? item.genre.name : t('insights.none')}</dd>
                {item.genre && item.detail && <span>{item.detail}</span>}
              </div>
            ))}
          </dl>
        </div>

        <div className="insight-toolbar">
          <div className="segmented" role="group" aria-label={t('insights.sortBy')}>
            {(
              [
                ['count', 'insights.sortTitles'],
                ['score', 'insights.sortScore'],
                ['minutes', 'insights.sortTime'],
              ] as const
            ).map(([value, key]) => (
              <button
                key={value}
                type="button"
                aria-pressed={sort === value}
                onClick={() => setSort(value)}
              >
                {t(key)}
              </button>
            ))}
          </div>
        </div>

        <ol className="genre-rows">
          {sorted.map((genre, index) => (
            <li key={genre.id} className="genre-row">
              <span className="genre-row-rank">{index + 1}</span>
              <div className="genre-row-main">
                <div className="genre-row-head">
                  <strong>{genre.name}</strong>
                  <span>
                    {tp('common.titles', genre.count)} ·{' '}
                    {t('insights.shareOfTitles', {
                      share: f.percent(Math.min(1, genre.count / titles)),
                    })}
                  </span>
                </div>
                <span className="genre-row-bar" aria-hidden="true">
                  <span
                    className="is-movies"
                    style={{ width: (genre.movies / maxCount) * 100 + '%' }}
                  />
                  <span
                    className="is-shows"
                    style={{ width: (genre.shows / maxCount) * 100 + '%' }}
                  />
                </span>
                <p className="genre-row-meta">
                  <span>
                    <i className="genre-key is-movies" aria-hidden="true" />
                    {tp('insights.movies', genre.movies)}
                  </span>
                  <span>
                    <i className="genre-key is-shows" aria-hidden="true" />
                    {tp('insights.shows', genre.shows)}
                  </span>
                  {genre.meanScore !== null ? (
                    <span className={'score-' + scoreTone(genre.meanScore)}>
                      Ø {score.mean(genre.meanScore)}
                    </span>
                  ) : (
                    <span className="muted">{t('insights.noScore')}</span>
                  )}
                  {genre.minutes > 0 && <span>{f.runtime(genre.minutes)}</span>}
                  {genre.favorites > 0 && (
                    <span>
                      <Heart size={12} aria-hidden="true" />{' '}
                      {tp('insights.favorites', genre.favorites)}
                    </span>
                  )}
                </p>
              </div>
              <div className="genre-row-side">
                <ul className="genre-row-posters">
                  {genre.top.map((media) => (
                    <li key={media.id}>
                      <Link href={mediaHref(media)} title={media.title}>
                        <PosterImage
                          path={media.posterPath}
                          title={media.title}
                          type={media.type}
                          size="w92"
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
                <Link
                  href={base + '/lists?' + new URLSearchParams({ genre: genre.ids })}
                  className="section-link"
                  onClick={() => onOpenChange(false)}
                >
                  {t('insights.showInList')} <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </div>
            </li>
          ))}
        </ol>
        <p className="caption">{t('insights.genreNote')}</p>
      </div>
    </Dialog>
  );
}
