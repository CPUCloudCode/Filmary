'use client';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Clapperboard,
  Compass,
  Loader2,
  MoreHorizontal,
  SlidersHorizontal,
  Sparkles,
  Star,
  Tags,
  Tv,
  Undo2,
} from 'lucide-react';
import {
  Button,
  Dialog,
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
} from '@taleshelf/ui';
import type {
  ForYouItem,
  ForYouMode,
  ForYouPage,
  ForYouReason,
  ForYouSteering,
  Interests,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { communityPercent } from '../../lib/format';
import { useActions } from '../../lib/hooks';
import { useI18n } from '../../i18n';
import { PosterImage, Section } from '../shared/media/media';
import { ForYouTabs } from './recommendations';
import { useSession } from '../shell/providers';
import { EmptyState, ErrorState, LoginPrompt, PageHeader } from '../shared/feedback/states';
import { useToast } from '../shared/feedback/toast';
import { mediaHref } from '../../lib/links';
import { onboardingHref } from '../../lib/onboarding';

type TypeFilter = 'all' | 'MOVIE' | 'TV';

/** Someone who only wants movies or only series starts with just those. */
function preferredType(interests: Interests | undefined): TypeFilter {
  const kinds = interests?.kinds ?? [];
  if (kinds.includes('MOVIE') === kinds.includes('TV')) return 'all';
  return kinds.includes('MOVIE') ? 'MOVIE' : 'TV';
}

function useForYou(type: TypeFilter, mode: ForYouMode, enabled = true) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['for-you', session.user?.id ?? null, type, mode],
    enabled: enabled && !!session.user,
    staleTime: 60_000,
    queryFn: () =>
      api<ForYouPage>(
        '/me/for-you?' +
          new URLSearchParams({ mode, ...(type === 'all' ? {} : { type }) }).toString(),
      ),
  });
}

/** Sends a steering change and refreshes suggestions (and the library after "seen"). */
function useSteer() {
  const { session } = useSession();
  const client = useQueryClient();
  return async (path: string, method: string, body?: unknown) => {
    await api<void>(
      '/me/for-you' + path,
      { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
      session.csrfToken,
    );
    await client.invalidateQueries({ queryKey: ['for-you'] });
    await client.invalidateQueries({ queryKey: ['for-you-steering'] });
  };
}

function quote(title: string) {
  return '„' + title + '“';
}

/** One line per reason, each naming where it comes from. */
export function ReasonLine({ reason }: { reason: ForYouReason }) {
  const { t, f } = useI18n();
  switch (reason.kind) {
    case 'similar': {
      const [first, second] = reason.seeds;
      return (
        <li className="fy-reason is-personal" title={t('fy.similarHint')}>
          <Sparkles size={14} aria-hidden="true" />
          <span>
            {second
              ? t('fy.similarTwo', { a: first!.title, b: second.title })
              : t('fy.similar', { a: first!.title })}
          </span>
        </li>
      );
    }
    case 'director':
      return (
        <li className="fy-reason is-personal">
          <Clapperboard size={14} aria-hidden="true" />
          <span>
            {t('fy.director', { name: reason.person.name, title: quote(reason.seed.title) })}
          </span>
        </li>
      );
    case 'genres':
      return (
        <li className="fy-reason is-personal">
          <Tags size={14} aria-hidden="true" />
          <span>{t('fy.genres', { genres: reason.genres.join(', ') })}</span>
        </li>
      );
    case 'outside':
      return (
        <li className="fy-reason is-explore">
          <Compass size={14} aria-hidden="true" />
          <span>{t('fy.outside', { genres: reason.genres.join(', ') })}</span>
        </li>
      );
    case 'acclaim':
      return (
        <li className="fy-reason" title={t('fy.acclaimHint')}>
          <Star size={14} aria-hidden="true" />
          <span>
            {t('fy.acclaim', {
              score: String(communityPercent(reason.score) ?? ''),
              votes: f.number(reason.votes),
            })}
          </span>
        </li>
      );
    case 'subscription':
      return (
        <li className="fy-reason is-available">
          <Tv size={14} aria-hidden="true" />
          <span>{t('fy.subscription', { providers: reason.providers.join(', ') })}</span>
        </li>
      );
  }
}

function ForYouCard({ item, compact = false }: { item: ForYouItem; compact?: boolean }) {
  const { t, error, typeLabel } = useI18n();
  const actions = useActions();
  const steer = useSteer();
  const toast = useToast();
  const client = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, work: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try {
      await work();
      await client.invalidateQueries({ queryKey: ['for-you'] });
      toast(done);
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(null);
    }
  };
  const media = item.media;
  const year = media.releaseDate?.slice(0, 4);
  return (
    <li className={'fy-card' + (compact ? ' is-compact' : '')}>
      <Link href={mediaHref(media)} className="fy-poster" tabIndex={-1} aria-hidden="true">
        <PosterImage path={media.posterPath} title={media.title} type={media.type} size="w185" />
      </Link>
      <div className="fy-body">
        <div className="fy-head">
          <Link href={mediaHref(media)} className="fy-title">
            {media.title}
          </Link>
          <p className="fy-meta">
            {[typeLabel(media.type), year, media.genres.slice(0, 2).join(', ')]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {!compact && (
          <Menu>
            <MenuTrigger asChild>
              <Button
                size="sm"
                variant="ghost"
                className="fy-more"
                disabled={!!busy}
                aria-label={t('fy.more', { title: media.title })}
              >
                <MoreHorizontal size={16} />
              </Button>
            </MenuTrigger>
            <MenuContent align="end">
              <MenuItem
                onSelect={() =>
                  void run(
                    'snooze',
                    () => steer('/feedback/' + media.id, 'PUT', { kind: 'SNOOZE' }),
                    t('fy.snoozed'),
                  )
                }
              >
                {t('fy.snooze')}
              </MenuItem>
              <MenuItem
                onSelect={() =>
                  void run(
                    'hide',
                    () => steer('/feedback/' + media.id, 'PUT', { kind: 'HIDE' }),
                    t('fy.hidden'),
                  )
                }
              >
                {t('fy.hide')}
              </MenuItem>
              {item.seeds.length > 0 && <MenuSeparator />}
              {item.seeds.length > 0 && <MenuLabel>{t('fy.lessLabel')}</MenuLabel>}
              {item.seeds.map((seed) => (
                <MenuItem
                  key={seed.id}
                  onSelect={() =>
                    void run(
                      'seed',
                      () => steer('/mutes', 'PUT', { kind: 'SEED', key: seed.id }),
                      t('fy.mutedSeed', { title: seed.title }),
                    )
                  }
                >
                  {t('fy.muteSeed', { title: quote(seed.title) })}
                </MenuItem>
              ))}
              {item.genres.length > 0 && <MenuSeparator />}
              {item.genres.slice(0, 3).map((genre) => (
                <MenuItem
                  key={genre.id}
                  onSelect={() =>
                    void run(
                      'genre',
                      () => steer('/mutes', 'PUT', { kind: 'GENRE', key: genre.id }),
                      t('fy.mutedGenre', { genre: genre.name }),
                    )
                  }
                >
                  {t('fy.muteGenre', { genre: genre.name })}
                </MenuItem>
              ))}
            </MenuContent>
          </Menu>
        )}
        <ul className="fy-reasons" aria-label={t('fy.why')}>
          {(compact ? item.reasons.slice(0, 2) : item.reasons).map((reason, index) => (
            <ReasonLine key={reason.kind + index} reason={reason} />
          ))}
        </ul>
        {!compact && (
          <div className="fy-actions">
            <Button
              size="sm"
              disabled={!!busy}
              onClick={() =>
                void run(
                  'plan',
                  () => actions.patch(media.id, { status: 'PLANNING' }),
                  t('toast.planned', { title: media.title }),
                )
              }
            >
              {busy === 'plan' ? (
                <Loader2 size={14} className="spin" />
              ) : (
                <BookmarkPlus size={14} />
              )}{' '}
              {t('quickPlan.label')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={!!busy}
              onClick={() =>
                void run(
                  'seen',
                  () => actions.patch(media.id, { status: 'COMPLETED' }),
                  t('fy.seenToast', { title: media.title }),
                )
              }
            >
              <Check size={14} /> {t('fy.seen')}
            </Button>
          </div>
        )}
      </div>
    </li>
  );
}

/** Everything switched off, with undo. */
function Steering() {
  const { t, f, error } = useI18n();
  const { session } = useSession();
  const steer = useSteer();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const query = useQuery({
    queryKey: ['for-you-steering', session.user?.id ?? null],
    enabled: !!session.user,
    queryFn: () => api<ForYouSteering>('/me/for-you/steering'),
  });
  const count = (query.data?.hidden.length ?? 0) + (query.data?.mutes.length ?? 0);
  const undo = (work: Promise<void>) =>
    void work
      .then(() => toast(t('fy.restored')))
      .catch((failure: unknown) => toast(error(failure), 'error'));
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <SlidersHorizontal size={15} /> {t('fy.steering')}
        {count > 0 && <span className="count-badge">{count}</span>}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t('fy.steering')}
        description={t('fy.steeringText')}
        size="md"
        closeLabel={t('common.close')}
      >
        {!query.data ? (
          <div className="skeleton skeleton-block" />
        ) : !count ? (
          <p className="muted small">{t('fy.steeringEmpty')}</p>
        ) : (
          <div className="fy-steering">
            {query.data.mutes.length > 0 && (
              <section>
                <h3>{t('fy.mutesTitle')}</h3>
                <ul className="fy-steer-list">
                  {query.data.mutes.map((mute) => (
                    <li key={mute.kind + mute.key}>
                      <span>
                        {mute.kind === 'GENRE'
                          ? t('fy.muteGenreDone', { genre: mute.label })
                          : t('fy.muteSeedDone', { title: quote(mute.label) })}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          undo(steer('/mutes', 'DELETE', { kind: mute.kind, key: mute.key }))
                        }
                      >
                        <Undo2 size={14} /> {t('fy.undo')}
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {query.data.hidden.length > 0 && (
              <section>
                <h3>{t('fy.hiddenTitle')}</h3>
                <ul className="fy-steer-list">
                  {query.data.hidden.map((row) => (
                    <li key={row.media.id}>
                      <Link href={mediaHref(row.media)}>{row.media.title}</Link>
                      <span className="muted small">
                        {row.kind === 'SNOOZE' && row.untilDay
                          ? t('fy.snoozedUntil', { date: f.date(row.untilDay) ?? '' })
                          : t('fy.hiddenForGood')}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => undo(steer('/feedback/' + row.media.id, 'DELETE'))}
                      >
                        <Undo2 size={14} /> {t('fy.undo')}
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </Dialog>
    </>
  );
}

/** /for-you: explainable suggestions with filters and steering. */
export function ForYouPageView() {
  const { t, tp } = useI18n();
  const { session, loading } = useSession();
  const [chosen, setType] = useState<TypeFilter | null>(null);
  // Until something else is picked, the kinds from the first steps decide.
  const type = chosen ?? preferredType(session.user?.interests);
  const [mode, setMode] = useState<ForYouMode>('match');
  const query = useForYou(type, mode);
  if (!session.user && !loading)
    return (
      <div className="container page narrow">
        <LoginPrompt title={t('fy.title')} text={t('fy.login')} returnTo="/for-you" />
      </div>
    );
  const data = query.data;
  return (
    <div className="container page">
      <PageHeader title={t('fy.title')} description={t('fy.intro')} actions={<Steering />} />
      <ForYouTabs active="suggestions" />
      <div className="fy-toolbar">
        <div className="segmented" role="group" aria-label={t('fy.typeLabel')}>
          {(['all', 'MOVIE', 'TV'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={type === value}
              onClick={() => setType(value)}
            >
              {value === 'all' ? t('fy.all') : value === 'MOVIE' ? t('nav.movies') : t('nav.shows')}
            </button>
          ))}
        </div>
        <div className="segmented" role="group" aria-label={t('fy.modeLabel')}>
          <button type="button" aria-pressed={mode === 'match'} onClick={() => setMode('match')}>
            <Sparkles size={14} aria-hidden="true" /> {t('fy.match')}
          </button>
          <button
            type="button"
            aria-pressed={mode === 'explore'}
            onClick={() => setMode('explore')}
          >
            <Compass size={14} aria-hidden="true" /> {t('fy.explore')}
          </button>
        </div>
      </div>
      {data && (
        <p className="caption fy-basis">
          {data.coldStart
            ? t('fy.coldStart')
            : data.basis.liked
              ? tp('fy.basis', data.basis.liked, { rated: String(data.basis.rated) })
              : t('onb.basisGenres')}{' '}
          {mode === 'explore' && t('fy.exploreHint')}{' '}
          {data.basis.liked < 5 && (
            <Link href={onboardingHref('interests', '/for-you')} className="text-link">
              {t('onb.chooseGenres')}
            </Link>
          )}
        </p>
      )}
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !data ? (
        <div className="fy-loading">
          <div className="skeleton skeleton-block" />
          <p className="muted small">{t('fy.loading')}</p>
        </div>
      ) : !data.items.length ? (
        <EmptyState icon={Sparkles} title={t('fy.empty')}>
          <p>{data.coldStart ? t('fy.emptyCold') : t('fy.emptyText')}</p>
          <Button asChild>
            <Link href="/movies?list=popular">{t('fy.discover')}</Link>
          </Button>
        </EmptyState>
      ) : (
        <ul className="fy-grid">
          {data.items.map((item) => (
            <ForYouCard key={item.media.id} item={item} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** Home: a short row of personal suggestions with their main reason. */
export function HomeForYou() {
  const { t } = useI18n();
  const { session } = useSession();
  const query = useForYou(preferredType(session.user?.interests), 'match');
  const items = query.data?.items ?? [];
  if (!query.data || query.data.coldStart || items.length < 3) return null;
  return (
    <Section title={t('fy.title')} href="/for-you" hrefLabel={t('fy.allSuggestions')}>
      <ul className="fy-row">
        {items.slice(0, 6).map((item) => (
          <ForYouCard key={item.media.id} item={item} compact />
        ))}
      </ul>
    </Section>
  );
}
