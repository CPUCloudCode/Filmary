'use client';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { CheckCheck, Eye, EyeOff, Star, Undo2 } from 'lucide-react';
import { Button, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@taleshelf/ui';
import type {
  MediaDetail,
  SeasonDetail,
  TmdbConnectionInfo,
  TmdbEpisodeRatingPreview,
  TrackingState,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { scoreTone, tmdbImage, todayIso } from '../../lib/format';
import { useScore } from '../../lib/score';
import { useActions } from '../../lib/hooks';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { ErrorState, EmptyState } from '../shared/feedback/states';
import { useConfirm } from '../shared/feedback/confirm';
import { useToast } from '../shared/feedback/toast';
import { useRevealed } from '../reviews/spoiler-gate';

export function Seasons({
  media,
  tracking,
}: {
  media: MediaDetail;
  tracking: TrackingState | undefined;
}) {
  const { t } = useI18n();
  const { session } = useSession();
  const seasons = useMemo(
    () =>
      [...media.seasons].sort((a, b) =>
        a.number === 0 ? 1 : b.number === 0 ? -1 : a.number - b.number,
      ),
    [media.seasons],
  );
  const firstUnfinished = tracking?.nextEpisode?.season;
  const requested = useSearchParams().get('season');
  const [selected, setSelected] = useState<number | null>(
    () => seasons.find(({ number }) => String(number) === requested)?.number ?? null,
  );
  useEffect(() => {
    if (selected === null && seasons.length)
      setSelected(
        firstUnfinished ??
          seasons.find((season) => season.number > 0)?.number ??
          seasons[0]!.number,
      );
  }, [seasons, firstUnfinished, selected]);
  if (seasons.length === 0)
    return (
      <EmptyState title={t('season.none')} compact>
        <p>{t('season.noneText')}</p>
      </EmptyState>
    );
  return (
    <div className="seasons">
      <div className="season-tabs" role="tablist" aria-label={t('season.tabs')}>
        {seasons.map((season) => (
          <button
            key={season.id}
            type="button"
            role="tab"
            aria-selected={selected === season.number}
            className="season-tab"
            onClick={() => setSelected(season.number)}
          >
            {season.number === 0
              ? t('season.specials')
              : t('season.label', { number: season.number })}
            {season.episodeCount !== null && <span>{season.episodeCount}</span>}
          </button>
        ))}
      </div>
      {selected !== null && (
        <SeasonPanel
          key={selected}
          mediaId={media.id}
          number={selected}
          watched={new Set(tracking?.watchedEpisodeIds ?? [])}
          ratings={tracking?.episodeRatings ?? {}}
          seasonRating={tracking?.seasonRatings?.[String(selected)] ?? null}
          signedIn={!!session.user}
        />
      )}
    </div>
  );
}
function SeasonPanel({
  mediaId,
  number,
  watched,
  ratings,
  seasonRating,
  signedIn,
}: {
  mediaId: string;
  number: number;
  watched: Set<string>;
  ratings: Record<string, number>;
  seasonRating: number | null;
  signedIn: boolean;
}) {
  const { t, tp, f, error } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const score = useScore();
  const confirm = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const { session } = useSession();
  const tmdb = useQuery({
    queryKey: ['tmdb-connection', session.user?.id, 'episode-rating'],
    enabled: signedIn && number > 0 && Object.keys(ratings).length > 0,
    staleTime: 30000,
    queryFn: () => api<TmdbConnectionInfo>('/tmdb'),
  });
  // Episode shield: newly watched episodes lose their cover, so progress is part of the key.
  const shield = session.user?.episodeShield ? watched.size : -1;
  const [revealed, reveal] = useRevealed('season:' + mediaId + ':' + number);
  const query = useQuery({
    queryKey: ['season', mediaId, number, shield, revealed],
    placeholderData: (previous) => previous,
    queryFn: () =>
      api<SeasonDetail>(
        '/catalog/' + mediaId + '/seasons/' + number + (revealed ? '?reveal=1' : ''),
      ),
  });
  if (query.isPending)
    return (
      <div className="episode-list" aria-busy="true">
        {Array.from({ length: 5 }, (_, index) => (
          <div key={index} className="skeleton episode-skeleton" />
        ))}
      </div>
    );
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const season = query.data;
  const name =
    season.number === 0
      ? t('season.specials')
      : season.name || t('season.label', { number: season.number });
  const today = todayIso();
  const aired = season.episodes.filter((episode) => episode.airDate && episode.airDate <= today);
  const seen = season.episodes.filter((episode) => watched.has(episode.id)).length;
  const allAiredSeen = aired.length > 0 && aired.every((episode) => watched.has(episode.id));
  const ownEpisodeScores = season.episodes
    .map((episode) => ratings[episode.id])
    .filter((value): value is number => value !== undefined);
  const seasonMean = ownEpisodeScores.length
    ? Math.round(ownEpisodeScores.reduce((sum, value) => sum + value, 0) / ownEpisodeScores.length)
    : null;
  async function rateSeason(value: number | null) {
    setBusy('season-rating');
    try {
      await actions.rateSeason(mediaId, season.number, value);
      toast(value === null ? t('sr.removed') : t('sr.saved', { name, value: score.show(value) }));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(null);
    }
  }
  async function rate(episodeId: string, episodeNumber: number, value: number | null) {
    setBusy(episodeId);
    try {
      await actions.rateEpisode(mediaId, episodeId, value);
      toast(
        value === null
          ? t('toast.ratingRemoved')
          : t('toast.episodeRated', { number: episodeNumber, value: score.show(value) }),
      );
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(null);
    }
  }
  async function sendRating(episodeId: string) {
    setBusy(episodeId);
    try {
      const path = '/tmdb/episode-rating/' + episodeId;
      const preview = await api<TmdbEpisodeRatingPreview>(path);
      if (preview.remote === preview.target) {
        toast(t('tmdb.episodeRatingSame'));
        return;
      }
      if (
        !(await confirm({
          message: t('tmdb.episodeRatingConfirm', {
            before: preview.remote === null ? '—' : f.number(preview.remote, 1),
            next: f.number(preview.target, 1),
          }),
          action: t('tmdb.episodeRatingSend'),
          danger: false,
        }))
      )
        return;
      await api<void>(path, { method: 'PUT', body: JSON.stringify(preview) }, session.csrfToken);
      toast(t('tmdb.episodeRatingSent'));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(null);
    }
  }
  async function mark(ids: string[], value: boolean, key: string, label: string) {
    setBusy(key);
    try {
      await actions.mark(mediaId, ids, value);
      toast(label);
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="season-panel" role="tabpanel" aria-label={name}>
      <div className="season-head">
        <div>
          <h3>{name}</h3>
          <p>
            {[
              f.date(season.airDate),
              tp('common.episodes', season.episodes.length),
              signedIn ? t('season.seen', { count: seen }) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {signedIn && season.number > 0 && (
          <div className="season-score">
            <span className="season-score-label">{t('sr.yours')}</span>
            <RateMenu
              value={seasonRating}
              label={t('sr.rateLabel', { name })}
              empty={t('sr.rate')}
              remove={t('sr.remove')}
              disabled={busy !== null || (seen === 0 && seasonRating === null)}
              title={seen === 0 && seasonRating === null ? t('sr.needsEpisode') : t('sr.private')}
              onRate={(value) => void rateSeason(value)}
            />
            {seasonMean !== null && (
              <span className="muted small">
                {t('sr.episodeMean', { value: score.mean(seasonMean) })}
              </span>
            )}
          </div>
        )}
        {signedIn && aired.length > 0 && (
          <Button
            variant="secondary"
            size="sm"
            disabled={busy !== null}
            onClick={() =>
              void (allAiredSeen
                ? mark(
                    aired.map((episode) => episode.id),
                    false,
                    'season',
                    t('toast.seasonUnmarked', { name }),
                  )
                : mark(
                    aired
                      .filter((episode) => !watched.has(episode.id))
                      .map((episode) => episode.id),
                    true,
                    'season',
                    t('toast.seasonMarked', { name }),
                  ))
            }
          >
            {allAiredSeen ? <Undo2 size={15} /> : <CheckCheck size={15} />}
            {allAiredSeen ? t('season.unmarkAll') : t('season.markAll')}
          </Button>
        )}
      </div>
      {season.overview && <p className="season-overview">{season.overview}</p>}
      {season.episodes.some((episode) => episode.shielded) && (
        <p className="notice episode-shield-note">
          <EyeOff size={15} aria-hidden="true" />
          <span>{t('spoiler.shieldedHint')}</span>
          <button type="button" className="text-button" onClick={reveal}>
            <Eye size={14} aria-hidden="true" /> {t('spoiler.revealSeason')}
          </button>
        </p>
      )}
      <ol className="episode-list">
        {season.episodes.map((episode) => {
          const isAired = !!episode.airDate && episode.airDate <= today;
          const isSeen = watched.has(episode.id);
          const still = tmdbImage(episode.stillPath, 'w185');
          return (
            <li
              key={episode.id}
              className={
                'episode' + (isSeen ? ' is-seen' : '') + (episode.shielded ? ' is-shielded' : '')
              }
            >
              {signedIn && (
                <label className="episode-check">
                  <input
                    type="checkbox"
                    checked={isSeen}
                    disabled={!isAired || busy !== null}
                    onChange={() =>
                      void mark(
                        [episode.id],
                        !isSeen,
                        episode.id,
                        t(isSeen ? 'toast.episodeUntoggled' : 'toast.episodeToggled', {
                          number: episode.number,
                        }),
                      )
                    }
                  />
                  <span className="sr-only">
                    {isSeen
                      ? t('episode.isSeen', { number: episode.number })
                      : t('episode.mark', { number: episode.number })}
                  </span>
                </label>
              )}
              <span className="episode-still" aria-hidden="true">
                {still ? (
                  <img src={still} alt="" loading="lazy" />
                ) : episode.shielded ? (
                  <EyeOff size={18} />
                ) : (
                  <span>E{episode.number}</span>
                )}
              </span>
              <div className="episode-text">
                <h4>
                  <span className="episode-number">{episode.number}</span>{' '}
                  {episode.shielded ? (
                    <span className="episode-shielded" title={t('spoiler.shieldedHint')}>
                      {t('spoiler.shieldedEpisode', { number: episode.number })}
                    </span>
                  ) : (
                    episode.title
                  )}
                </h4>
                <p className="episode-meta">
                  {isAired
                    ? [f.date(episode.airDate, true), f.runtime(episode.runtimeMinutes)]
                        .filter(Boolean)
                        .join(' · ')
                    : episode.airDate
                      ? t('episode.airs', { date: f.date(episode.airDate) ?? '' })
                      : t('episode.tba')}
                </p>
                {episode.overview && <p className="episode-overview">{episode.overview}</p>}
              </div>
              <div className="episode-scores">
                {episode.communityRating !== null && !!episode.voteCount && (
                  <span
                    className={'episode-tmdb score-' + scoreTone(episode.communityRating)}
                    title={t('ratings.tmdb')}
                  >
                    {t('episode.tmdb', { value: Math.round(episode.communityRating) })}
                  </span>
                )}
                {signedIn && isSeen && (
                  <RateMenu
                    value={ratings[episode.id] ?? null}
                    label={t('episode.rateLabel', { number: episode.number })}
                    empty={t('episode.rate')}
                    remove={t('episode.removeRating')}
                    disabled={busy !== null}
                    onRate={(value) => void rate(episode.id, episode.number, value)}
                    onTmdb={
                      tmdb.data?.connected && !tmdb.data.needsReauth && ratings[episode.id]
                        ? () => void sendRating(episode.id)
                        : undefined
                    }
                  />
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
/** Compact score menu for episodes and seasons on the personal scale. */
function RateMenu({
  value,
  label,
  empty,
  remove,
  disabled,
  title,
  onRate,
  onTmdb,
}: {
  value: number | null;
  label: string;
  empty: string;
  remove: string;
  disabled: boolean;
  title?: string;
  onRate: (value: number | null) => void;
  onTmdb?: () => void;
}) {
  const { t } = useI18n();
  const score = useScore();
  // Whole steps keep the menu short; 1–100 users rate in tens here and finely in the editor.
  const options =
    score.format === 'POINT_100'
      ? Array.from({ length: 10 }, (_, index) => (index + 1) * 10)
      : score.format === 'POINT_10_DECIMAL'
        ? Array.from({ length: 10 }, (_, index) => index + 1)
        : score.steps;
  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          className={'episode-rate' + (value !== null ? ' is-rated score-' + scoreTone(value) : '')}
          aria-label={label}
          title={title}
          disabled={disabled}
        >
          <Star size={13} fill={value !== null ? 'currentColor' : 'none'} />
          {value !== null ? score.show(value) : empty}
        </button>
      </MenuTrigger>
      <MenuContent className="rate-menu">
        <div className="rate-grid" role="group">
          {options.map((option) => (
            <MenuItem
              key={option}
              className={'rate-option score-' + scoreTone(score.toStored(option))}
              onSelect={() => onRate(score.toStored(option))}
            >
              {score.label(option)}
            </MenuItem>
          ))}
        </div>
        {value !== null && (
          <>
            <MenuSeparator />
            <MenuItem className="menu-item-danger" onSelect={() => onRate(null)}>
              {remove}
            </MenuItem>
            {onTmdb && <MenuItem onSelect={onTmdb}>{t('tmdb.episodeRatingSend')}</MenuItem>}
          </>
        )}
      </MenuContent>
    </Menu>
  );
}
