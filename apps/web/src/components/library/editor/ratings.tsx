'use client';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Heart, History, Users } from 'lucide-react';
import type {
  CommunityStats,
  EpisodeRatings,
  LibraryEntry,
  MediaDetail,
  RatingHistory,
  TrackingState,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { communityPercent, episodeCode, scoreTone, statusTone } from '../../../lib/format';
import { useScore } from '../../../lib/score';
import { useI18n } from '../../../i18n';
import { useSession } from '../../shell/providers';
import { ErrorState } from '../../shared/feedback/states';
import { BlindRatingNotice } from '../../planning/watch-tools';
import { CriteriaCompare } from './rating-criteria';

function ScoreCard({
  label,
  value,
  detail,
  accent,
  display,
}: {
  label: string;
  value: number | null;
  detail?: string;
  accent?: boolean;
  /** Personal scores use the personal scale; community values stay in percent. */
  display?: string;
}) {
  return (
    <div className={'rating-card' + (accent ? ' is-accent' : '')}>
      <span className="rating-card-label">{label}</span>
      <strong className={'score-' + scoreTone(value)}>
        {value === null ? '–' : (display ?? value + '%')}
      </strong>
      {detail && <span className="rating-card-detail">{detail}</span>}
    </div>
  );
}
/** AniList-style rating overview: TMDB, Taleshelf community (k-anonymous), you, your episodes. */
export function RatingsPanel({
  media,
  tracking,
}: {
  media: MediaDetail;
  tracking: TrackingState | undefined;
}) {
  const { t, tp, status } = useI18n();
  const { session } = useSession();
  const score = useScore();
  const community = useQuery({
    queryKey: ['community', media.id],
    queryFn: () => api<CommunityStats>('/catalog/' + media.id + '/community'),
  });
  const entry = useQuery({
    queryKey: ['entry', media.id, session.user?.id],
    enabled: !!session.user,
    queryFn: () => api<LibraryEntry | null>('/library/' + media.id),
  });
  const stats = community.data;
  const blind = !!session.user?.blindRatings && entry.data?.rating == null;
  const statusTotal = stats?.statuses.reduce((sum, item) => sum + item.count, 0) ?? 0;
  const scoreMax = Math.max(1, ...(stats?.scores.map((item) => item.count) ?? [0]));
  return (
    <section className="panel ratings-panel" aria-labelledby="ratings-title">
      <div className="panel-head">
        <h2 id="ratings-title">{t('ratings.title')}</h2>
        {stats?.available && (
          <span className="muted small ratings-meta">
            <Users size={13} /> {tp('ratings.members', stats.members)} · <Heart size={13} />{' '}
            {tp('ratings.favorites', stats.favorites)}
          </span>
        )}
      </div>
      <BlindRatingNotice mediaId={media.id} />
      <div className="rating-cards">
        <ScoreCard
          label={t('ratings.tmdb')}
          value={blind ? null : communityPercent(media.communityRating)}
          detail={!blind && media.voteCount ? tp('common.votes', media.voteCount) : undefined}
        />
        <ScoreCard
          label={t('ratings.taleshelf') + ' · ' + t('ratings.mean')}
          value={blind ? null : (stats?.meanScore ?? null)}
          detail={stats?.scored ? tp('ratings.scored', stats.scored) : undefined}
        />
        {session.user && (
          <ScoreCard
            label={t('ratings.yours')}
            value={entry.data?.rating ?? null}
            display={score.show(entry.data?.rating)}
            detail={score.format !== 'POINT_100' ? score.suffix : undefined}
            accent
          />
        )}
        {session.user && media.type === 'TV' && (
          <ScoreCard
            label={t('ratings.episodeMean')}
            value={tracking?.episodeMean ?? null}
            display={score.mean(tracking?.episodeMean)}
          />
        )}
      </div>
      {session.user && <RatingTimeline mediaId={media.id} type={media.type} />}
      <CriteriaCompare
        kind={media.type}
        own={entry.data?.criteria}
        community={stats?.criteria ?? []}
        threshold={stats?.threshold ?? 5}
        blind={blind}
      />
      {stats && !stats.available && (
        <p className="caption">{t('ratings.tooFew', { count: stats.threshold })}</p>
      )}
      {stats?.available && !blind && (
        <div className="ratings-dist">
          {statusTotal > 0 && (
            <figure>
              <figcaption>{t('ratings.statusDist')}</figcaption>
              <div className="status-bar-track" aria-hidden="true">
                {stats.statuses.map((item) => (
                  <span
                    key={item.status}
                    className={'tone-bg-' + statusTone[item.status]}
                    style={{ flexGrow: item.count }}
                  />
                ))}
              </div>
              <ul className="legend">
                {stats.statuses.map((item) => (
                  <li key={item.status}>
                    <span
                      className={'status-dot tone-' + statusTone[item.status]}
                      aria-hidden="true"
                    />
                    {status(item.status, media.type)}
                    <strong>{item.count}</strong>
                  </li>
                ))}
              </ul>
            </figure>
          )}
          {stats.scores.length > 0 && (
            <figure>
              <figcaption>{t('ratings.scoreDist')}</figcaption>
              <div className="mini-bars" role="img" aria-label={t('ratings.scoreDist')}>
                {stats.scores.map((item) => (
                  <span key={item.bucket} data-tip={item.bucket + ': ' + item.count}>
                    <i
                      className={'bar-' + scoreTone(item.bucket)}
                      style={{
                        height: Math.max(item.count ? 6 : 2, (item.count / scoreMax) * 100) + '%',
                      }}
                    />
                    <b>{item.bucket}</b>
                  </span>
                ))}
              </div>
            </figure>
          )}
        </div>
      )}
    </section>
  );
}
/**
 * Own rating history ("früher 9, heute 7"), private. Hidden while it holds nothing but the
 * starting point recorded when the history was introduced.
 */
function RatingTimeline({ mediaId, type }: { mediaId: string; type: 'MOVIE' | 'TV' }) {
  const { t, f } = useI18n();
  const { session } = useSession();
  const score = useScore();
  const query = useQuery({
    queryKey: ['rating-history', mediaId, session.user?.id],
    queryFn: () => api<RatingHistory>('/library/' + mediaId + '/ratings'),
  });
  const items = query.data?.items ?? [];
  if (!items.some((item) => item.kind !== 'BASELINE')) return null;
  const values = items.filter((item) => item.rating !== null);
  const now = values[0]?.rating ?? null;
  const first = values.at(-1)?.rating ?? null;
  const label = (kind: RatingHistory['items'][number]['kind']) =>
    kind === 'AFTER_WATCH'
      ? t(type === 'TV' ? 'rh.afterWatchTv' : 'rh.afterWatch')
      : t(('rh.kind.' + kind) as 'rh.kind.CHANGE');
  return (
    <section className="rating-timeline" aria-labelledby="rating-timeline-title">
      <h3 id="rating-timeline-title">
        <History size={15} aria-hidden="true" /> {t('rh.title')}
      </h3>
      {now !== null && first !== null && now !== first && (
        <p className="rating-timeline-summary">
          {t('rh.summary', { before: score.show(first), now: score.show(now) })}
        </p>
      )}
      <ol>
        {items.map((item, index) => (
          <li key={item.at + index} className={'is-' + item.kind.toLowerCase()}>
            <time dateTime={item.at}>{f.date(item.at.slice(0, 10))}</time>
            <strong>{item.rating === null ? '–' : score.show(item.rating)}</strong>
            <span className="muted">
              {item.previous !== null && item.kind !== 'BASELINE'
                ? t('rh.from', { value: score.show(item.previous) })
                : ''}
            </span>
            <span className="rating-timeline-kind">{label(item.kind)}</span>
          </li>
        ))}
      </ol>
      <p className="caption">{t('rh.private')}</p>
    </section>
  );
}
function level(value: number | null) {
  if (value === null) return 'none';
  return value >= 85 ? 'g5' : value >= 75 ? 'g4' : value >= 65 ? 'g3' : value >= 55 ? 'g2' : 'g1';
}
/** IMDb-style heat grid: seasons as columns, episodes as rows. */
export function EpisodeGrid({
  media,
  tracking,
}: {
  media: MediaDetail;
  tracking: TrackingState | undefined;
}) {
  const { t } = useI18n();
  const { session } = useSession();
  const score = useScore();
  const [source, setSource] = useState<'tmdb' | 'mine'>('tmdb');
  // Colours always use 0–100; own values are labelled on the personal scale.
  const label = (value: number | null) =>
    value === null ? null : source === 'mine' ? score.label(score.value(value)) : String(value);
  const query = useQuery({
    queryKey: ['episode-ratings', media.id],
    staleTime: 600000,
    queryFn: () => api<EpisodeRatings>('/catalog/' + media.id + '/episode-ratings'),
  });
  const mine = useMemo(() => tracking?.episodeRatings ?? {}, [tracking]);
  const seasonScores = useMemo(() => tracking?.seasonRatings ?? {}, [tracking]);
  const view = useMemo(() => {
    const seasons = (query.data?.seasons ?? []).filter((season) => season.episodes.length);
    const value = (episode: EpisodeRatings['seasons'][number]['episodes'][number]) =>
      source === 'tmdb'
        ? episode.voteCount && episode.communityRating !== null
          ? Math.round(episode.communityRating)
          : null
        : (mine[episode.id] ?? null);
    const rows = Math.max(
      0,
      ...seasons.map((season) => Math.max(...season.episodes.map((e) => e.number))),
    );
    const cells = seasons.map((season) => {
      const byNumber = new Map(season.episodes.map((episode) => [episode.number, episode]));
      const values = season.episodes.map(value).filter((v): v is number => v !== null);
      return {
        season,
        byNumber,
        average: values.length
          ? Math.round(values.reduce((sum, v) => sum + v, 0) / values.length)
          : null,
      };
    });
    const ranked = seasons
      .flatMap((season) =>
        season.episodes.map((episode) => ({
          season: season.number,
          episode,
          value: value(episode),
        })),
      )
      .filter((item) => item.value !== null) as {
      season: number;
      episode: EpisodeRatings['seasons'][number]['episodes'][number];
      value: number;
    }[];
    ranked.sort((a, b) => b.value - a.value);
    // Own season scores: best one, ties go to the earlier season.
    const bestSeason = Object.entries(seasonScores)
      .map(([number, value]) => ({ number: Number(number), value }))
      .sort((a, b) => b.value - a.value || a.number - b.number)[0];
    return {
      bestSeason: source === 'mine' ? bestSeason : undefined,
      seasonRows: source === 'mine' && Object.keys(seasonScores).length > 0,
      cells,
      rows,
      value,
      best: ranked[0],
      worst: ranked.length > 1 ? ranked.at(-1) : undefined,
      count: ranked.length,
    };
  }, [query.data, source, mine, seasonScores]);
  if (query.isPending)
    return (
      <p className="open-loading" role="status">
        {t('grid.loading')}
      </p>
    );
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return (
    <section className="detail-section" aria-labelledby="grid-title">
      <div className="section-head">
        <h2 id="grid-title">{t('grid.title')}</h2>
        {session.user && (
          <div className="segmented grid-source" role="group" aria-label={t('grid.source')}>
            <button
              type="button"
              aria-pressed={source === 'tmdb'}
              onClick={() => setSource('tmdb')}
            >
              {t('grid.tmdb')}
            </button>
            <button
              type="button"
              aria-pressed={source === 'mine'}
              onClick={() => setSource('mine')}
            >
              {t('grid.mine')}
            </button>
          </div>
        )}
      </div>
      <p className="muted small">{t('grid.text')}</p>
      {!query.data.complete && <p className="notice">{t('grid.incomplete')}</p>}
      {view.count === 0 && !view.seasonRows ? (
        <p className="inline-empty">{source === 'mine' ? t('grid.mineEmpty') : t('grid.empty')}</p>
      ) : (
        <>
          <div className="grid-highlights">
            {view.bestSeason && (
              <p>
                <span className="muted">{t('sr.best')}</span>{' '}
                <strong>
                  {t('grid.season')} {view.bestSeason.number}
                </strong>{' '}
                <b className={'score-' + scoreTone(view.bestSeason.value)}>
                  {label(view.bestSeason.value)}
                </b>
              </p>
            )}
            {view.best && (
              <p>
                <span className="muted">{t('grid.best')}</span>{' '}
                <strong>{episodeCode(view.best.season, view.best.episode.number)}</strong>{' '}
                {view.best.episode.title}{' '}
                <b className={'score-' + scoreTone(view.best.value)}>{label(view.best.value)}</b>
              </p>
            )}
            {view.worst && (
              <p>
                <span className="muted">{t('grid.worst')}</span>{' '}
                <strong>{episodeCode(view.worst.season, view.worst.episode.number)}</strong>{' '}
                {view.worst.episode.title}{' '}
                <b className={'score-' + scoreTone(view.worst.value)}>{label(view.worst.value)}</b>
              </p>
            )}
          </div>
          <div className="heat-grid-wrap">
            <table className="heat-grid">
              <caption className="sr-only">{t('grid.title')}</caption>
              <thead>
                <tr>
                  <th scope="col" className="heat-corner">
                    <span className="sr-only">{t('grid.episode')}</span>
                  </th>
                  {view.cells.map(({ season }) => (
                    <th key={season.number} scope="col">
                      <abbr title={t('grid.season') + ' ' + season.number}>S{season.number}</abbr>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: view.rows }, (_, index) => index + 1).map((number) => (
                  <tr key={number}>
                    <th scope="row">
                      <abbr title={t('grid.episode') + ' ' + number}>E{number}</abbr>
                    </th>
                    {view.cells.map(({ season, byNumber }) => {
                      const episode = byNumber.get(number);
                      if (!episode)
                        return <td key={season.number} className="heat-cell is-empty" />;
                      const value = view.value(episode);
                      const code = episodeCode(season.number, number);
                      return (
                        <td
                          key={season.number}
                          className={'heat-cell lvl-' + level(value)}
                          data-tip={t('grid.tip', {
                            code,
                            title: episode.title,
                            value: label(value) ?? '–',
                          })}
                        >
                          {label(value) ?? '·'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">{t('grid.average')}</th>
                  {view.cells.map(({ season, average }) => (
                    <td
                      key={season.number}
                      className={'heat-cell is-average lvl-' + level(average)}
                    >
                      {label(average) ?? '–'}
                    </td>
                  ))}
                </tr>
                {view.seasonRows && (
                  <tr>
                    <th scope="row">
                      <abbr title={t('sr.gridRowTitle')}>{t('sr.gridRow')}</abbr>
                    </th>
                    {view.cells.map(({ season }) => {
                      const own = seasonScores[String(season.number)] ?? null;
                      return (
                        <td
                          key={season.number}
                          className={'heat-cell is-average is-season lvl-' + level(own)}
                        >
                          {label(own) ?? '–'}
                        </td>
                      );
                    })}
                  </tr>
                )}
              </tfoot>
            </table>
          </div>
          <div className="heat-legend" aria-hidden="true">
            <span className="heat-cell lvl-g1">&lt;55</span>
            <span className="heat-cell lvl-g2">55</span>
            <span className="heat-cell lvl-g3">65</span>
            <span className="heat-cell lvl-g4">75</span>
            <span className="heat-cell lvl-g5">85+</span>
          </div>
        </>
      )}
    </section>
  );
}
