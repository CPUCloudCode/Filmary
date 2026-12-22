'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  ExternalCredit,
  PersonDetail,
  PersonInsights as Insights,
  TrackingStatus,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { scoreTone } from '../../../lib/format';
import { useScore } from '../../../lib/score';
import { useI18n } from '../../../i18n';
import { useSession } from '../../shell/providers';

type Source = 'tmdb' | 'taleshelf' | 'mine';
type Role = 'all' | 'cast' | 'crew';
/** TMDB scores from fewer votes say little; they stay out of averages and the chart. */
const MIN_VOTES = 50;
const CHART_VOTES = 10;
const SEEN: TrackingStatus[] = ['COMPLETED', 'REWATCHING'];

interface Item {
  key: string;
  type: 'MOVIE' | 'TV';
  title: string;
  date: string;
  /** Fractional year for the time axis. */
  at: number;
  year: number;
  roles: string[];
  cast: boolean;
  crew: boolean;
  tmdb: number | null;
  votes: number;
  taleshelf: number | null;
  status: TrackingStatus | null;
  rating: number | null;
  href: string;
}

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]!
    : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
}
const mean = (values: number[]) =>
  values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;

/** One entry per title, roles merged; undated (announced) titles are left out. */
function itemsOf(person: PersonDetail, insights: Insights | undefined): Item[] {
  const extra = new Map(
    (insights?.titles ?? []).map((title) => [title.type + ':' + title.tmdbId, title]),
  );
  const items = new Map<string, Item>();
  const add = (credit: ExternalCredit, side: 'cast' | 'crew') => {
    if (!credit.date) return;
    const key = credit.type + ':' + credit.tmdbId;
    const known = items.get(key);
    if (known) {
      if (credit.role && !known.roles.includes(credit.role)) known.roles.push(credit.role);
      known[side] = true;
      return;
    }
    const day = new Date(credit.date + 'T00:00:00Z');
    const year = day.getUTCFullYear();
    const start = Date.UTC(year, 0, 1);
    const info = extra.get(key);
    items.set(key, {
      key,
      type: credit.type,
      title: credit.title,
      date: credit.date,
      at: year + (day.getTime() - start) / (365.25 * 86400000),
      year,
      roles: credit.role ? [credit.role] : [],
      cast: side === 'cast',
      crew: side === 'crew',
      tmdb: credit.communityRating,
      votes: credit.votes ?? 0,
      taleshelf: info?.taleshelf ?? null,
      status: info?.status ?? null,
      rating: info?.rating ?? null,
      href: info?.mediaId
        ? '/media/' + info.mediaId
        : '/open/' + credit.type.toLowerCase() + '/' + credit.tmdbId,
    });
  };
  for (const credit of person.cast) add(credit, 'cast');
  for (const credit of person.crew) add(credit, 'crew');
  return [...items.values()].sort((a, b) => a.at - b.at);
}
function valueOf(item: Item, source: Source) {
  if (source === 'tmdb') return item.votes >= CHART_VOTES ? item.tmdb : null;
  return source === 'taleshelf' ? item.taleshelf : item.rating;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}
function niceStep(span: number) {
  for (const step of [1, 2, 5, 10, 20]) if (span / step <= 8) return step;
  return 25;
}

function Timeline({ items, source, name }: { items: Item[]; source: Source; name: string }) {
  const { t, typeLabel } = useI18n();
  const score = useScore();
  const router = useRouter();
  const [wrap, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const plotted = items.filter((item) => valueOf(item, source) !== null);
  const show = (value: number) => (source === 'mine' ? score.show(value) : value + '%');
  const height = 300;
  const margin = { top: 14, right: 16, bottom: 30, left: 40 };
  const inner = {
    w: Math.max(0, width - margin.left - margin.right),
    h: height - margin.top - margin.bottom,
  };
  const geometry = useMemo(() => {
    if (!plotted.length) return null;
    const values = plotted.map((item) => valueOf(item, source)!);
    const low = Math.max(0, Math.floor((Math.min(...values) - 5) / 10) * 10);
    const first = Math.floor(plotted[0]!.at);
    const last = Math.ceil(plotted.at(-1)!.at);
    const x0 = first - 0.5;
    const x1 = Math.max(last, first + 1) + 0.5;
    const x = (at: number) => ((at - x0) / (x1 - x0)) * inner.w;
    const y = (value: number) => inner.h - ((value - low) / (100 - low)) * inner.h;
    const step = niceStep(x1 - x0);
    const xTicks: number[] = [];
    for (let year = Math.ceil(x0 / step) * step; year <= x1; year += step) xTicks.push(year);
    const yStep = 100 - low > 50 ? 20 : 10;
    const yTicks: number[] = [];
    for (let value = low; value <= 100; value += yStep) yTicks.push(value);
    // Trend: mean of the titles within one year either side, per year with titles.
    const years = [...new Set(plotted.map((item) => item.year))].sort((a, b) => a - b);
    const trend = years.map((year) => {
      const near = plotted.filter((item) => Math.abs(item.year - year) <= 1);
      return [x(year + 0.5), y(mean(near.map((item) => valueOf(item, source)!))!)] as const;
    });
    const points = plotted.map((item) => ({
      item,
      cx: x(item.at),
      cy: y(valueOf(item, source)!),
    }));
    return { xTicks, yTicks, x, y, trend, points };
  }, [plotted, source, inner.w, inner.h]);
  useEffect(() => setActive(null), [source, items]);
  if (!plotted.length) return <p className="inline-empty">{t('pi.empty')}</p>;
  const current = active !== null ? geometry?.points[active] : undefined;
  const nearest = (clientX: number, clientY: number, box: DOMRect) => {
    if (!geometry) return null;
    const px = clientX - box.left - margin.left;
    const py = clientY - box.top - margin.top;
    let best: number | null = null;
    let distance = 28 * 28;
    geometry.points.forEach((point, index) => {
      const d = (point.cx - px) ** 2 + (point.cy - py) ** 2;
      if (d < distance) {
        distance = d;
        best = index;
      }
    });
    return best;
  };
  return (
    <div className="pi-chart" ref={wrap}>
      {width > 0 && geometry && (
        <svg
          width={width}
          height={height}
          tabIndex={0}
          role="application"
          aria-label={t('pi.timelineLabel', { name })}
          aria-describedby="pi-live"
          onPointerMove={(event) =>
            setActive(
              nearest(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect()),
            )
          }
          onPointerLeave={() => setActive(null)}
          onClick={() => current && router.push(current.item.href)}
          onBlur={() => setActive(null)}
          onKeyDown={(event) => {
            const count = geometry.points.length;
            if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
              event.preventDefault();
              setActive((value) => (value === null ? 0 : Math.min(count - 1, value + 1)));
            } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
              event.preventDefault();
              setActive((value) => (value === null ? count - 1 : Math.max(0, value - 1)));
            } else if (event.key === 'Home') setActive(0);
            else if (event.key === 'End') setActive(count - 1);
            else if (event.key === 'Enter' && current) router.push(current.item.href);
            else if (event.key === 'Escape') setActive(null);
          }}
          className={current ? 'is-pointing' : undefined}
        >
          <g transform={`translate(${margin.left},${margin.top})`}>
            {geometry.yTicks.map((value) => (
              <g key={value} className="pi-grid">
                <line x1={0} x2={inner.w} y1={geometry.y(value)} y2={geometry.y(value)} />
                <text x={-8} y={geometry.y(value)} dy="0.32em" textAnchor="end">
                  {source === 'mine' ? score.label(score.value(value)) : value}
                </text>
              </g>
            ))}
            {geometry.xTicks.map((year) => (
              <text
                key={year}
                className="pi-axis"
                x={geometry.x(year + 0.5)}
                y={inner.h + 20}
                textAnchor="middle"
              >
                {year}
              </text>
            ))}
            {geometry.trend.length > 1 && (
              <polyline
                className="pi-trend"
                points={geometry.trend.map(([px, py]) => px + ',' + py).join(' ')}
              />
            )}
            {current && (
              <line className="pi-cross" x1={current.cx} x2={current.cx} y1={0} y2={inner.h} />
            )}
            {geometry.points.map(({ item, cx, cy }, index) => {
              const seen = SEEN.includes(item.status as TrackingStatus) || item.rating !== null;
              const className =
                'pi-dot is-' +
                item.type.toLowerCase() +
                (seen ? ' is-seen' : '') +
                (index === active ? ' is-active' : '');
              const r = index === active ? 6.5 : 4.5;
              return item.type === 'MOVIE' ? (
                <circle key={item.key} className={className} cx={cx} cy={cy} r={r} />
              ) : (
                <rect
                  key={item.key}
                  className={className}
                  x={cx - r}
                  y={cy - r}
                  width={r * 2}
                  height={r * 2}
                  rx={1.5}
                />
              );
            })}
          </g>
        </svg>
      )}
      {current && (
        <div
          className={'pi-tip' + (current.cy < 120 ? ' is-below' : '')}
          style={{
            left: Math.min(Math.max(current.cx + margin.left, 110), width - 110),
            top: current.cy + margin.top,
          }}
          role="presentation"
        >
          <strong className="pi-tip-value">{show(valueOf(current.item, source)!)}</strong>
          <span className="pi-tip-title">{current.item.title}</span>
          <span className="pi-tip-meta">
            {current.item.year} · {typeLabel(current.item.type)}
            {current.item.roles.length ? ' · ' + current.item.roles.slice(0, 2).join(', ') : ''}
          </span>
          <span className="pi-tip-scores">
            {current.item.tmdb !== null && current.item.votes >= CHART_VOTES && (
              <span>TMDB {current.item.tmdb}%</span>
            )}
            {current.item.taleshelf !== null && <span>Taleshelf {current.item.taleshelf}%</span>}
            {current.item.rating !== null && (
              <span>{t('pi.yourScore', { value: score.show(current.item.rating) })}</span>
            )}
          </span>
        </div>
      )}
      <p id="pi-live" className="sr-only" aria-live="polite">
        {current
          ? current.item.title +
            ', ' +
            current.item.year +
            ', ' +
            show(valueOf(current.item, source)!)
          : ''}
      </p>
    </div>
  );
}

function Tile({
  label,
  value,
  detail,
  tone,
  href,
}: {
  label: string;
  value: string;
  detail?: string;
  tone?: number | null;
  href?: string;
}) {
  const body = (
    <>
      <span className="pi-tile-label">{label}</span>
      <strong
        className={
          'pi-tile-value' + (tone !== undefined ? ' score-' + scoreTone(tone ?? null) : '')
        }
      >
        {value}
      </strong>
      {detail && <span className="pi-tile-detail">{detail}</span>}
    </>
  );
  return href ? (
    <Link href={href} className="pi-tile is-link">
      {body}
    </Link>
  ) : (
    <div className="pi-tile">{body}</div>
  );
}

/** "Statistics & timeline" tab: the filmography in numbers, TMDB and Taleshelf side by side. */
export function PersonInsights({ person }: { person: PersonDetail }) {
  const { t, tp } = useI18n();
  const { session } = useSession();
  const score = useScore();
  const query = useQuery({
    queryKey: ['person-insights', person.id, session.user?.id],
    queryFn: () => api<Insights>('/people/' + person.id + '/insights'),
  });
  const all = useMemo(() => itemsOf(person, query.data), [person, query.data]);
  const hasCast = all.some((item) => item.cast);
  const hasCrew = all.some((item) => item.crew);
  const [role, setRole] = useState<Role>('all');
  const [source, setSource] = useState<Source>('tmdb');
  const [table, setTable] = useState(false);
  const items = useMemo(() => all.filter((item) => role === 'all' || item[role]), [all, role]);
  const tmdb = items.filter((item) => item.tmdb !== null && item.votes >= MIN_VOTES);
  const taleshelf = items.filter((item) => item.taleshelf !== null);
  const mine = items.filter((item) => item.rating !== null);
  const seen = items.filter(
    (item) => SEEN.includes(item.status as TrackingStatus) || item.rating !== null,
  ).length;
  const ranked = (source === 'tmdb' ? tmdb : source === 'taleshelf' ? taleshelf : mine)
    .map((item) => ({ item, value: valueOf(item, source) ?? item.tmdb! }))
    .sort((a, b) => b.value - a.value);
  const show = (value: number) => (source === 'mine' ? score.show(value) : value + '%');
  const perYear = new Map<number, number>();
  for (const item of items) perYear.set(item.year, (perYear.get(item.year) ?? 0) + 1);
  const busiest = [...perYear.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
  const decades = [...new Set(items.map((item) => Math.floor(item.year / 10) * 10))]
    .sort((a, b) => a - b)
    .map((decade) => {
      const inDecade = items.filter((item) => Math.floor(item.year / 10) * 10 === decade);
      const values = inDecade.flatMap((item) => {
        const value = valueOf(item, source);
        return value === null ? [] : [value];
      });
      return { decade, count: inDecade.length, mean: mean(values) };
    });
  const maxDecade = Math.max(1, ...decades.map((row) => row.count));
  const unscored = items.filter((item) => valueOf(item, source) === null).length;
  const pair = (values: number[], format: (value: number) => string) => {
    const m = mean(values);
    const md = median(values);
    return m === null || md === null
      ? '–'
      : t('pi.mean', { value: format(m) }) + ' · ' + t('pi.median', { value: format(md) });
  };
  const sources: [Source, string][] = [
    ['tmdb', t('pi.tmdb')],
    ['taleshelf', t('pi.taleshelf')],
    ...(session.user ? ([['mine', t('pi.mine')]] as [Source, string][]) : []),
  ];
  return (
    <section className="detail-section person-insights person-viz" aria-labelledby="pi-title">
      <h2 id="pi-title">{t('pi.title')}</h2>
      <div className="pi-filters">
        {hasCast && hasCrew && (
          <div className="segmented small" role="group" aria-label={t('pi.role')}>
            {(
              [
                ['all', t('pi.roleAll')],
                ['cast', t('pi.roleCast')],
                ['crew', t('pi.roleCrew')],
              ] as [Role, string][]
            ).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={role === id} onClick={() => setRole(id)}>
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="segmented small" role="group" aria-label={t('pi.source')}>
          {sources.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={source === id}
              onClick={() => setSource(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className={'pi-tiles' + (query.isFetching ? ' is-refreshing' : '')}>
        <Tile
          label={t('pi.tmdb')}
          value={pair(
            tmdb.map((item) => item.tmdb!),
            (value) => value + '%',
          )}
          detail={t('pi.basisTmdb', { count: tmdb.length })}
          tone={mean(tmdb.map((item) => item.tmdb!))}
        />
        <Tile
          label={t('pi.taleshelf')}
          value={pair(
            taleshelf.map((item) => item.taleshelf!),
            (value) => value + '%',
          )}
          detail={t('pi.basisTaleshelf', {
            count: taleshelf.length,
            min: query.data?.threshold ?? 5,
          })}
          tone={mean(taleshelf.map((item) => item.taleshelf!))}
        />
        {session.user && (
          <Tile
            label={t('pi.mine')}
            value={pair(
              mine.map((item) => item.rating!),
              (value) => score.show(value),
            )}
            detail={
              t('pi.basisMine', { count: mine.length }) +
              ' · ' +
              t('pi.seen') +
              ' ' +
              t('pi.seenOf', { seen, total: items.length })
            }
            tone={mean(mine.map((item) => item.rating!))}
          />
        )}
        {ranked[0] && (
          <Tile
            label={t('pi.best')}
            value={ranked[0].item.title}
            detail={ranked[0].item.year + ' · ' + show(ranked[0].value)}
            href={ranked[0].item.href}
          />
        )}
        {ranked.length > 1 && (
          <Tile
            label={t('pi.weakest')}
            value={ranked.at(-1)!.item.title}
            detail={ranked.at(-1)!.item.year + ' · ' + show(ranked.at(-1)!.value)}
            href={ranked.at(-1)!.item.href}
          />
        )}
        {busiest && (
          <Tile
            label={t('pi.busiest')}
            value={String(busiest[0])}
            detail={tp('pi.titles', busiest[1])}
          />
        )}
      </div>

      <div className="pi-head">
        <h3>{t('pi.timeline')}</h3>
        <button type="button" className="text-button" onClick={() => setTable(!table)}>
          {table ? t('pi.asChart') : t('pi.asTable')}
        </button>
      </div>
      <p className="caption">{t('pi.timelineText')}</p>
      {!table && (
        <ul className="pi-legend" aria-label={t('pi.timeline')}>
          <li>
            <svg width="12" height="12" aria-hidden="true">
              <circle className="pi-dot is-movie is-seen" cx="6" cy="6" r="4.5" />
            </svg>
            {t('pi.movie')}
          </li>
          <li>
            <svg width="12" height="12" aria-hidden="true">
              <rect
                className="pi-dot is-tv is-seen"
                x="1.5"
                y="1.5"
                width="9"
                height="9"
                rx="1.5"
              />
            </svg>
            {t('pi.show')}
          </li>
          <li>
            <svg width="12" height="12" aria-hidden="true">
              <circle className="pi-dot is-movie" cx="6" cy="6" r="4" />
            </svg>
            {t('pi.unseenMark')}
          </li>
          <li>
            <svg width="18" height="12" aria-hidden="true">
              <line className="pi-trend" x1="1" x2="17" y1="6" y2="6" />
            </svg>
            {t('pi.trend')}
          </li>
        </ul>
      )}
      {table ? (
        <div className="pi-table-wrap">
          <table className="lib-table pi-table">
            <thead>
              <tr>
                <th scope="col">{t('pi.colYear')}</th>
                <th scope="col">{t('pi.colTitle')}</th>
                <th scope="col">{t('pi.colRole')}</th>
                <th scope="col">TMDB</th>
                <th scope="col">Taleshelf</th>
                {session.user && <th scope="col">{t('pi.colMine')}</th>}
              </tr>
            </thead>
            <tbody>
              {[...items].reverse().map((item) => (
                <tr key={item.key}>
                  <td>{item.year}</td>
                  <td>
                    <Link href={item.href}>{item.title}</Link>
                  </td>
                  <td className="muted">{item.roles.slice(0, 2).join(', ')}</td>
                  <td>{item.tmdb !== null && item.votes >= CHART_VOTES ? item.tmdb + '%' : '–'}</td>
                  <td>{item.taleshelf !== null ? item.taleshelf + '%' : '–'}</td>
                  {session.user && <td>{item.rating !== null ? score.show(item.rating) : '–'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Timeline items={items} source={source} name={person.name} />
      )}
      {!table && unscored > 0 && <p className="caption">{t('pi.unscored', { count: unscored })}</p>}

      {decades.length > 1 && (
        <>
          <h3>{t('pi.decades')}</h3>
          <ul className="pi-decades">
            {decades.map((row) => (
              <li key={row.decade}>
                <span>{t('pi.decade', { decade: row.decade })}</span>
                <span className="pi-decade-bar" aria-hidden="true">
                  <span style={{ width: (row.count / maxDecade) * 100 + '%' }} />
                </span>
                <span className="pi-decade-value">
                  {tp('pi.titles', row.count)}
                  {row.mean !== null ? ' · ' + t('pi.mean', { value: show(row.mean) }) : ''}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
