'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  BookmarkPlus,
  CalendarClock,
  Clock3,
  EyeOff,
  Info,
  LockKeyhole,
  Play,
  Trash2,
} from 'lucide-react';
import { Button, Dialog, Select } from '@taleshelf/ui';
import {
  savedLibraryFilters,
  type MediaDetail,
  type SavedLibraryView,
  type TheoryCapsule,
  type TonightResult,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { episodeCode, tmdbImage } from '../../lib/format';
import { useActions, useLibraryIndex } from '../../lib/hooks';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { PosterImage } from '../shared/media/media';
import { ErrorState } from '../shared/feedback/states';
import { useToast } from '../shared/feedback/toast';
import { ProviderLogo, useStreaming } from './streaming';
import { mediaHref } from '../../lib/links';

function useToolAction() {
  const { session } = useSession();
  const client = useQueryClient();
  const { error } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function run(path: string, method: string, body?: unknown) {
    setBusy(true);
    try {
      await api(
        '/me/watch-tools/' + path,
        { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
        session.csrfToken,
      );
      await Promise.all(
        ['watch-views', 'tonight', 'capsules', 'capsule-episodes'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      return true;
    } catch (failure) {
      toast(error(failure), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { run, busy };
}

export function WatchTonight() {
  const { t } = useI18n();
  const { session } = useSession();
  const [minutes, setMinutes] = useState('90');
  const [type, setType] = useState('');
  const [mode, setMode] = useState('');
  const [onlyMine, setOnlyMine] = useState(true);
  const streaming = useStreaming();
  const hasSubscriptions = streaming.activeIds.size > 0;
  const [skipped, setSkipped] = useState<string[]>([]);
  // Storage uses a calendar key independent of the chosen interface language.
  const day = new Intl.DateTimeFormat('en-CA', {
    timeZone: session.user?.timezone ?? 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const storageKey = 'taleshelf-tonight-' + session.user?.id;
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try {
      const value = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as {
        day?: string;
        ids?: string[];
      } | null;
      setSkipped(
        value?.day === day && Array.isArray(value.ids)
          ? value.ids.filter((id) => /^[0-9a-f-]{36}$/.test(id)).slice(-100)
          : [],
      );
    } catch {
      setSkipped([]);
    }
    setReady(true);
  }, [storageKey, day]);
  function skip(ids: string[]) {
    setSkipped(ids);
    try {
      localStorage.setItem(storageKey, JSON.stringify({ day, ids }));
    } catch {
      /* A session-only choice still works. */
    }
  }
  const query = useQuery({
    queryKey: ['tonight', session.user?.id, minutes, type, skipped, onlyMine, mode],
    enabled: !!session.user && ready,
    queryFn: () =>
      api<TonightResult>(
        '/me/watch-tools/tonight?' +
          new URLSearchParams({
            minutes,
            ...(mode ? { mode } : type ? { type } : {}),
            ...(onlyMine ? {} : { mine: 'false' }),
            ...(skipped.length ? { exclude: skipped.join(',') } : {}),
          }),
      ),
  });
  return (
    <section className="panel watch-tonight" aria-labelledby="watch-tonight-title">
      <div className="watch-tool-heading">
        <div>
          <h2 id="watch-tonight-title">{t('watch.tonight')}</h2>
          <p className="muted small">
            {t(
              mode === 'double'
                ? 'watch.doubleIntro'
                : mode === 'discover'
                  ? 'watch.discoverIntro'
                  : 'watch.intro',
            )}
          </p>
        </div>
        <div className="watch-budget" role="group" aria-label={t('watch.filters')}>
          <Select
            id="tonight-minutes"
            label={t('watch.budget')}
            value={minutes}
            onValueChange={setMinutes}
          >
            {[20, 30, 45, 60, 90, 120, 180, 240, 300, 360].map((n) => (
              <option key={n} value={n}>
                {t('watch.minutes', { count: n })}
              </option>
            ))}
          </Select>
          <Select label={t('watch.mode')} value={mode} onValueChange={setMode}>
            <option value="">{t('watch.singleMode')}</option>
            <option value="double">{t('watch.doubleMode')}</option>
            <option value="discover">{t('watch.discoverMode')}</option>
          </Select>
          {!mode && (
            <Select label={t('lib.type')} value={type} onValueChange={setType}>
              <option value="">{t('common.all')}</option>
              <option value="MOVIE">{t('common.movies')}</option>
              <option value="TV">{t('common.shows')}</option>
            </Select>
          )}
          {hasSubscriptions && (
            <label className="switch-row tonight-mine">
              <span>{t('streaming.onlyMine')}</span>
              <input
                role="switch"
                type="checkbox"
                checked={onlyMine}
                onChange={(event) => setOnlyMine(event.target.checked)}
              />
              <span className="switch-track" aria-hidden="true" />
            </label>
          )}
        </div>
      </div>
      {query.isPending ? (
        <div className="skeleton skeleton-block" />
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          {!query.data.items.length && (
            <p className="inline-empty">
              {t(
                mode === 'double'
                  ? 'watch.doubleEmpty'
                  : mode === 'discover'
                    ? 'watch.discoverEmpty'
                    : 'watch.empty',
              )}{' '}
              <Link href="/movies">{t('nav.movies')}</Link>
            </p>
          )}
          {query.data.program && (
            <p className="small">
              {t('watch.doubleTime', {
                minutes: query.data.program.minutes,
                pause: query.data.program.breakMinutes,
              })}{' '}
              {query.data.program.connection === 'director'
                ? t('watch.doubleDirector', { name: query.data.program.director ?? '' })
                : t('watch.doubleGenres')}
            </p>
          )}
          {query.data.discovery && (
            <p className="small">
              {t('watch.discoverReason', { name: query.data.discovery.director })}
              {query.data.discovery.historyIncomplete && ' ' + t('watch.discoverCoverage')}
            </p>
          )}
          <ul className="tonight-picks">
            {query.data.items.map((pick) => {
              const href = mediaHref(pick.media) + (pick.episode ? '?tab=episodes' : '');
              const backdrop = tmdbImage(pick.media.backdropPath, 'w780');
              // How much of the chosen evening this pick fills.
              const share = Math.min(100, Math.round((pick.minutes / Number(minutes)) * 100));
              const fit = t('watch.fit', { minutes: pick.minutes, budget: minutes });
              return (
                <li key={pick.media.id} className={'tonight-card is-' + pick.reason}>
                  {backdrop && (
                    <img
                      className="tonight-backdrop"
                      src={backdrop}
                      alt=""
                      aria-hidden="true"
                      loading="lazy"
                      decoding="async"
                    />
                  )}
                  <Link href={href} className="tonight-poster" tabIndex={-1} aria-hidden="true">
                    <PosterImage
                      path={pick.media.posterPath}
                      title={pick.media.title}
                      type={pick.media.type}
                      size="w185"
                      priority
                    />
                  </Link>
                  <div className="tonight-body">
                    <span className="tonight-reason">
                      {pick.reason === 'continue' ? (
                        <Play size={11} fill="currentColor" aria-hidden="true" />
                      ) : (
                        <CalendarClock size={12} aria-hidden="true" />
                      )}
                      {t(
                        pick.reason === 'continue'
                          ? 'watch.continue'
                          : pick.reason === 'priority'
                            ? 'plan.reason'
                            : 'watch.planned',
                      )}
                    </span>
                    <h3>
                      <Link href={href}>{pick.media.title}</Link>
                    </h3>
                    <p className="tonight-meta">
                      {pick.episode && (
                        <span className="tonight-episode">
                          {episodeCode(pick.episode.season, pick.episode.number)}
                        </span>
                      )}
                      <span>
                        <Clock3 size={13} aria-hidden="true" />
                        {t('watch.minutes', { count: pick.minutes })}
                      </span>
                      {pick.streaming?.length ? (
                        <span className="tonight-providers">
                          {pick.streaming.slice(0, 3).map((item) => (
                            <ProviderLogo key={item.id} provider={item} size={20} />
                          ))}
                          <span className="sr-only">
                            {t('streaming.tileAria', {
                              names: pick.streaming.map((item) => item.name).join(', '),
                            })}
                          </span>
                        </span>
                      ) : null}
                    </p>
                    <div className="tonight-fit">
                      <span
                        className="tonight-fit-bar"
                        role="meter"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={share}
                        aria-label={fit}
                      >
                        <span style={{ width: share + '%' }} />
                      </span>
                      <small>{fit}</small>
                    </div>
                    <div className="tonight-actions">
                      <Button asChild size="sm">
                        <Link href={href}>
                          {t(pick.episode ? 'watch.openEpisode' : 'watch.openTitle')}
                          <ArrowRight size={14} aria-hidden="true" />
                        </Link>
                      </Button>
                      {mode && pick.media.type === 'MOVIE' && (
                        <Link
                          className="text-link small"
                          href={mediaHref(pick.media, '?tab=source#warnings')}
                        >
                          {t('source.warnings')}
                        </Link>
                      )}
                      <button
                        className="text-button small"
                        type="button"
                        onClick={() => skip([...skipped, pick.media.id].slice(-100))}
                      >
                        {t('watch.skip')}
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <div className="watch-tool-footer">
        <p className="caption tonight-note">
          <Info size={13} aria-hidden="true" />
          <span>
            {query.data?.incomplete
              ? t(mode ? 'watch.modeIncomplete' : 'watch.incomplete') + ' '
              : ''}
            {t('watch.availability')}
          </span>
        </p>
        {skipped.length > 0 && (
          <button type="button" className="text-button small" onClick={() => skip([])}>
            {t('watch.reset')}
          </button>
        )}
      </div>
    </section>
  );
}

export function SavedViews({
  params,
  apply,
}: {
  params: URLSearchParams;
  apply: (filters: Record<string, string>) => void;
}) {
  const { t } = useI18n();
  const { session } = useSession();
  const action = useToolAction();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const query = useQuery({
    queryKey: ['watch-views', session.user?.id],
    enabled: !!session.user,
    queryFn: () => api<{ items: SavedLibraryView[] }>('/me/watch-tools/views'),
  });
  function filters() {
    const keys = [
      'status',
      'type',
      'q',
      'genre',
      'favorite',
      'sort',
      'maxRuntime',
      'yearFrom',
      'yearTo',
      'rating',
      'communityMin',
      'progress',
      'subscribed',
      'snoozed',
      'tag',
      'with',
    ];
    return savedLibraryFilters.parse(
      Object.fromEntries(keys.flatMap((key) => (params.get(key) ? [[key, params.get(key)]] : []))),
    );
  }
  return (
    <section className="saved-views" aria-label={t('watch.views')}>
      <p className="side-label">{t('watch.views')}</p>
      {query.error && <ErrorState error={query.error} onRetry={() => void query.refetch()} />}
      {query.data?.items.map((view) => (
        <div className="saved-view" key={view.id}>
          <button
            type="button"
            onClick={() =>
              apply(
                Object.fromEntries(
                  Object.entries(view.filters).map(([key, value]) => [key, String(value)]),
                ),
              )
            }
          >
            <LockKeyhole size={13} />
            {view.name}
          </button>
          <button
            type="button"
            className="icon-button small is-danger"
            disabled={action.busy}
            aria-label={t('watch.deleteView', { name: view.name })}
            onClick={() => void action.run('views/' + view.id, 'DELETE')}
          >
            <Trash2 size={13} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="text-button small"
        onClick={() => {
          setName('');
          setOpen(true);
        }}
      >
        <BookmarkPlus size={14} />
        {t('watch.saveView')}
      </button>
      <Dialog open={open} onOpenChange={setOpen} title={t('watch.saveView')} size="sm">
        <form
          className="dialog-form"
          onSubmit={(event) => {
            event.preventDefault();
            void (async () => {
              if (
                await action.run('views', 'POST', {
                  name: name.trim(),
                  version: 1,
                  filters: filters(),
                })
              ) {
                setOpen(false);
                toast(t('watch.saved'));
              }
            })();
          }}
        >
          <p className="muted small">{t('watch.viewHint')}</p>
          <div className="field">
            <label htmlFor="saved-view-name">{t('watch.viewName')}</label>
            <input
              id="saved-view-name"
              autoFocus
              required
              maxLength={60}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="button-row end">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={action.busy || !name.trim()}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      </Dialog>
    </section>
  );
}

type CapsuleEpisode = { id: string; season: number; number: number; watched: boolean };
export function TheoryCapsules({ media }: { media: MediaDetail }) {
  const { session } = useSession();
  const { t, f, error } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const action = useToolAction();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState('');
  const [target, setTarget] = useState('');
  const [body, setBody] = useState('');
  const [season, setSeason] = useState(
    String(media.seasons.find((s) => s.number > 0)?.number ?? 1),
  );
  const [loadingSeason, setLoadingSeason] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['capsules', media.id, session.user?.id],
    enabled: !!session.user,
    queryFn: () => api<{ items: TheoryCapsule[] }>('/me/watch-tools/capsules/' + media.id),
  });
  const episodes = useQuery({
    queryKey: ['capsule-episodes', media.id, session.user?.id],
    enabled: !!session.user && open,
    queryFn: () => api<{ items: CapsuleEpisode[] }>('/me/watch-tools/episodes/' + media.id),
  });
  if (!session.user) return null;
  const all = episodes.data?.items ?? [];
  const from = all.find((e) => e.id === source);
  const targets = all.filter(
    (e) =>
      !e.watched &&
      from &&
      (e.season > from.season || (e.season === from.season && e.number > from.number)),
  );
  async function loadSeason() {
    setLoadingSeason(true);
    try {
      await api('/catalog/' + media.id + '/seasons/' + season);
      await client.invalidateQueries({ queryKey: ['capsule-episodes', media.id] });
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setLoadingSeason(false);
    }
  }
  return (
    <section className="panel theory-capsules" aria-labelledby="capsule-title">
      <div className="watch-tool-heading">
        <div>
          <h2 id="capsule-title">
            <LockKeyhole size={18} />
            {t('watch.capsules')}
          </h2>
          <p className="muted small">{t('watch.capsuleIntro')}</p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            setSource('');
            setTarget('');
            setBody('');
            setOpen(true);
          }}
        >
          {t('watch.newCapsule')}
        </Button>
      </div>
      {query.isPending ? (
        <div className="skeleton skeleton-block" />
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data.items.length ? (
        <p className="muted small">{t('watch.capsuleEmpty')}</p>
      ) : (
        <ul className="capsule-list">
          {query.data.items.map((capsule) => (
            <li key={capsule.id} className={capsule.openedAt ? 'is-open' : ''}>
              <div>
                <p className="caption">
                  {t('watch.from', {
                    episode: episodeCode(capsule.source.season, capsule.source.number),
                    date: f.date(capsule.createdAt) ?? '',
                  })}
                </p>
                {capsule.openedAt ? (
                  <p className="capsule-body">{capsule.body}</p>
                ) : (
                  <>
                    <strong>
                      <LockKeyhole size={14} />{' '}
                      {t('watch.until', {
                        episode: episodeCode(capsule.target.season, capsule.target.number),
                      })}
                    </strong>
                    {capsule.ready && (
                      <Button
                        size="sm"
                        disabled={action.busy}
                        onClick={() =>
                          void action.run('capsules/' + capsule.id + '/open', 'POST', {})
                        }
                      >
                        {t('watch.openCapsule')}
                      </Button>
                    )}
                  </>
                )}
              </div>
              <button
                type="button"
                className="icon-button small is-danger"
                aria-label={t('watch.deleteCapsule')}
                onClick={() => setDeleting(capsule.id)}
              >
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={open} onOpenChange={setOpen} title={t('watch.newCapsule')}>
        <form
          className="dialog-form"
          onSubmit={(event) => {
            event.preventDefault();
            void (async () => {
              if (
                await action.run('capsules/' + media.id, 'POST', {
                  sourceEpisodeId: source,
                  targetEpisodeId: target,
                  body,
                })
              ) {
                setBody('');
                setOpen(false);
                toast(t('watch.sealed'));
              }
            })();
          }}
        >
          <p className="muted small">{t('watch.sealHint')}</p>
          <div className="capsule-load">
            <Select label={t('season.tabs')} value={season} onValueChange={setSeason}>
              {media.seasons
                .filter((s) => s.number > 0)
                .map((s) => (
                  <option key={s.number} value={s.number}>
                    {s.name}
                  </option>
                ))}
            </Select>
            <Button
              variant="secondary"
              disabled={loadingSeason || !media.seasons.length}
              onClick={() => void loadSeason()}
            >
              {loadingSeason ? t('common.loading') : t('common.loadMore')}
            </Button>
          </div>
          {episodes.error && (
            <ErrorState error={episodes.error} onRetry={() => void episodes.refetch()} />
          )}
          {!all.some((e) => e.watched) && <p className="notice">{t('watch.noEpisodes')}</p>}
          <div className="field">
            <label htmlFor="capsule-source">{t('watch.source')}</label>
            <Select
              id="capsule-source"
              value={source}
              onValueChange={(value) => {
                setSource(value);
                setTarget('');
              }}
            >
              <option value="">–</option>
              {all
                .filter((e) => e.watched)
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {episodeCode(e.season, e.number)}
                  </option>
                ))}
            </Select>
          </div>
          <div className="field">
            <label htmlFor="capsule-target">{t('watch.target')}</label>
            <Select id="capsule-target" value={target} onValueChange={setTarget}>
              <option value="">–</option>
              {targets.map((e) => (
                <option key={e.id} value={e.id}>
                  {episodeCode(e.season, e.number)}
                </option>
              ))}
            </Select>
          </div>
          <div className="field">
            <label htmlFor="capsule-body">{t('watch.theory')}</label>
            <textarea
              id="capsule-body"
              required
              maxLength={3000}
              rows={5}
              value={body}
              onChange={(event) => setBody(event.target.value)}
            />
            <span className="caption">{body.length}/3000</span>
          </div>
          <div className="button-row end">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={action.busy || !source || !target || !body.trim()}>
              <LockKeyhole size={15} />
              {t('watch.seal')}
            </Button>
          </div>
        </form>
      </Dialog>
      <Dialog
        open={!!deleting}
        onOpenChange={(value) => {
          if (!value) setDeleting(null);
        }}
        title={t('watch.deleteCapsule')}
        size="sm"
      >
        <div className="button-row end">
          <Button variant="ghost" onClick={() => setDeleting(null)}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="danger"
            disabled={action.busy}
            onClick={() =>
              void (async () => {
                if (await action.run('capsules/' + deleting, 'DELETE')) setDeleting(null);
              })()
            }
          >
            {t('common.remove')}
          </Button>
        </div>
      </Dialog>
    </section>
  );
}

export function BlindRatingsSettings() {
  const { t, error } = useI18n();
  const { session } = useSession();
  const actions = useActions();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [enabled, setEnabled] = useState(session.user?.blindRatings ?? false);
  useEffect(() => setEnabled(session.user?.blindRatings ?? false), [session.user?.blindRatings]);
  return (
    <section
      className="panel settings-section is-stacked blind-settings"
      aria-labelledby="blind-ratings-title"
    >
      <div className="settings-intro">
        <h2 id="blind-ratings-title">
          <EyeOff size={18} aria-hidden="true" /> {t('watch.blind')}
        </h2>
        <p>{t('watch.blindText')}</p>
      </div>
      <label className="switch-row setting-switch">
        <span>{t('watch.blindToggle')}</span>
        <input
          role="switch"
          type="checkbox"
          checked={enabled}
          disabled={busy}
          onChange={(event) => {
            const blindRatings = event.target.checked;
            setEnabled(blindRatings);
            setBusy(true);
            void actions
              .preferences({ blindRatings })
              .catch((failure: unknown) => {
                setEnabled(!blindRatings);
                toast(error(failure), 'error');
              })
              .finally(() => setBusy(false));
          }}
        />
        <span className="switch-track" aria-hidden="true" />
      </label>
    </section>
  );
}

/**
 * `score` stands in for the hidden community score on the title header (same shape as the
 * score block); `banner` is the full explanation for panels such as the ratings tab.
 */
export function BlindRatingNotice({
  mediaId,
  variant = 'banner',
}: {
  mediaId: string;
  variant?: 'banner' | 'score';
}) {
  const { session } = useSession();
  const { map } = useLibraryIndex();
  const { t } = useI18n();
  if (!session.user?.blindRatings || map.get(mediaId)?.rating != null) return null;
  if (variant === 'score')
    return (
      <div className="score-block blind-score" title={t('watch.blindHidden')}>
        <span className="blind-score-icon" aria-hidden="true">
          <EyeOff size={17} />
        </span>
        <span>
          {t('watch.blindScoreTitle')}
          <small>{t('watch.blindScoreHint')}</small>
        </span>
      </div>
    );
  return (
    <p className="notice blind-rating-notice">
      <EyeOff size={15} />
      {t('watch.blindHidden')}
    </p>
  );
}
