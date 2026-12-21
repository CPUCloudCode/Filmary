'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import type { CSSProperties } from 'react';
import {
  BookmarkCheck,
  Clock,
  Crown,
  Film,
  Gavel,
  Heart,
  Lock,
  Popcorn,
  Star,
  Swords,
  Tv,
  type LucideIcon,
} from 'lucide-react';
import {
  versusWinner,
  type FavoriteEntityItem,
  type MediaCard,
  type ProfileVersus,
  type PublicProfile,
  type VersusRound,
  type VersusRoundKey,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useScore } from '../../lib/score';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { Avatar, PosterImage } from '../shared/media/media';
import { EntityAvatar, favoriteHref } from '../catalog/people/people';
import { ErrorState } from '../shared/feedback/states';
import { mediaHref } from '../../lib/links';

const icons: Record<VersusRoundKey, LucideIcon> = {
  watchTime: Clock,
  movies: Film,
  shows: Tv,
  episodes: Popcorn,
  rated: Star,
  favorites: Heart,
  critic: Gavel,
};

export function useVersus(username: string, enabled: boolean) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['versus', username, session.user?.id],
    enabled: enabled && !!session.user,
    queryFn: () => api<ProfileVersus>('/users/' + username + '/versus'),
  });
}

function Round({ round, index, name }: { round: VersusRound; index: number; name: string }) {
  const { t, f } = useI18n();
  const score = useScore();
  const winner = versusWinner(round);
  const show = (value: number | null) => {
    if (value === null) return null;
    if (round.unit === 'score') return score.show(Math.round(value));
    if (round.unit === 'minutes')
      return value >= 2880
        ? t('vs.days', { value: f.number(value / 1440, 1) })
        : t('vs.hours', { value: f.number(value / 60, 1) });
    return f.number(value);
  };
  const max = Math.max(round.mine ?? 0, round.theirs ?? 0, 1);
  // Scores fill their own 0–100 scale; counts are relative to the larger side.
  const share = (value: number | null) =>
    value === null
      ? 0
      : round.unit === 'score'
        ? value
        : Math.max(value > 0 ? 6 : 0, (value / max) * 100);
  const Icon = icons[round.key];
  const label = t(('vs.round.' + round.key) as MessageKey);
  const side = (which: 'mine' | 'theirs') => {
    const value = round[which];
    const won = winner === which;
    return (
      <div className={'vs-side is-' + which + (won ? ' is-winner' : '')}>
        <span className="vs-value">
          {won && <Crown size={14} aria-label={t('vs.winner')} />}
          {value === null ? (
            <span className="vs-locked">
              <Lock size={12} aria-hidden="true" /> {t('vs.locked')}
            </span>
          ) : (
            show(value)
          )}
        </span>
        <span className="vs-track" aria-hidden="true">
          <span className="vs-bar" style={{ width: share(value) + '%' }} />
        </span>
      </div>
    );
  };
  return (
    <li
      className={'vs-round' + (winner === 'tie' ? ' is-tie' : '')}
      style={{ '--i': index } as CSSProperties}
      aria-label={
        label +
        ': ' +
        t('vs.you') +
        ' ' +
        (show(round.mine) ?? t('vs.locked')) +
        ', ' +
        name +
        ' ' +
        (show(round.theirs) ?? t('vs.locked'))
      }
    >
      {side('mine')}
      <span className="vs-label" title={round.lowerWins ? t('vs.criticHint') : undefined}>
        <Icon size={16} aria-hidden="true" />
        {label}
        {winner === 'tie' && <small>{t('vs.tieRound')}</small>}
      </span>
      {side('theirs')}
    </li>
  );
}

function Posters({
  items,
  score: scoreOf,
}: {
  items: { media: MediaCard; score?: number }[];
  score?: boolean;
}) {
  const score = useScore();
  return (
    <ul className="vs-posters">
      {items.map(({ media, score: value }) => (
        <li key={media.id}>
          <Link href={mediaHref(media)} title={media.title}>
            <span className="vs-poster">
              <PosterImage
                path={media.posterPath}
                title={media.title}
                type={media.type}
                size="w185"
              />
              {scoreOf && value !== undefined && (
                <span className="vs-poster-score">{score.show(value)}</span>
              )}
            </span>
            <span className="vs-poster-title">{media.title}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Venn({
  mine,
  theirs,
  shared,
  name,
}: {
  mine: number;
  theirs: number;
  shared: number;
  name: string;
}) {
  const { t, f } = useI18n();
  const onlyMine = Math.max(0, mine - shared);
  const onlyTheirs = Math.max(0, theirs - shared);
  return (
    <figure
      className="vs-venn"
      role="img"
      aria-label={t('vs.vennLabel', {
        mine: f.number(onlyMine),
        shared: f.number(shared),
        theirs: f.number(onlyTheirs),
        name,
      })}
    >
      <svg viewBox="0 0 320 160" aria-hidden="true">
        <circle className="vs-venn-mine" cx="115" cy="80" r="72" />
        <circle className="vs-venn-theirs" cx="205" cy="80" r="72" />
      </svg>
      <span className="vs-venn-count is-mine">
        <strong>{f.number(onlyMine)}</strong>
        {t('vs.onlyMine')}
      </span>
      <span className="vs-venn-count is-shared">
        <strong>{f.number(shared)}</strong>
        {t('vs.shared')}
      </span>
      <span className="vs-venn-count is-theirs">
        <strong>{f.number(onlyTheirs)}</strong>
        {t('vs.onlyTheirs', { name })}
      </span>
    </figure>
  );
}

function Entities({ items }: { items: FavoriteEntityItem[] }) {
  return (
    <ul className="vs-entities">
      {items.map((item) => (
        <li key={item.kind + item.externalId}>
          <Link href={favoriteHref(item)}>
            <EntityAvatar kind={item.kind} path={item.imagePath} name={item.name} />
            <span>{item.name}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Playful head-to-head between the viewer and a profile; sections follow its releases. */
export function ProfileDuel({ profile, match }: { profile: PublicProfile; match: number | null }) {
  const { t } = useI18n();
  const { session } = useSession();
  const query = useVersus(profile.username, !profile.isSelf);
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const data = query.data;
  if (!data || !session.user) return <div className="skeleton skeleton-block" />;
  const name = profile.displayName;
  const wins = { mine: 0, theirs: 0 };
  for (const round of data.rounds) {
    const winner = versusWinner(round);
    if (winner === 'mine' || winner === 'theirs') wins[winner]++;
  }
  const played = data.rounds.some((round) => versusWinner(round) !== null);
  const verdict = !played
    ? t('vs.noRounds', { name })
    : wins.mine > wins.theirs
      ? t('vs.leadMine')
      : wins.theirs > wins.mine
        ? t('vs.leadTheirs', { name })
        : t('vs.tie');
  const library = data.library;
  return (
    <div className="vs">
      <section className="vs-hero" aria-labelledby="vs-title">
        <h2 id="vs-title" className="sr-only">
          {t('vs.title')}
        </h2>
        <div className="vs-player is-mine">
          <Avatar name={data.me.displayName} src={data.me.avatarUrl} size="xl" />
          <strong>{t('vs.you')}</strong>
        </div>
        <div className="vs-center">
          <span className="vs-badge" aria-hidden="true">
            <Swords size={18} /> VS
          </span>
          <p
            className="vs-scoreboard"
            aria-label={t('vs.scoreLabel', { mine: wins.mine, theirs: wins.theirs, name })}
          >
            <span className={wins.mine > wins.theirs ? 'is-leading' : undefined}>{wins.mine}</span>
            <span aria-hidden="true">:</span>
            <span className={wins.theirs > wins.mine ? 'is-leading' : undefined}>
              {wins.theirs}
            </span>
          </p>
          <p className="vs-verdict">{verdict}</p>
          {match !== null && <span className="vs-match">{t('vs.match', { value: match })}</span>}
        </div>
        <div className="vs-player is-theirs">
          <Avatar name={data.them.displayName} src={data.them.avatarUrl} size="xl" />
          <strong>{name}</strong>
        </div>
      </section>

      <section className="panel vs-rounds-panel" aria-labelledby="vs-rounds-title">
        <div className="panel-head">
          <h2 id="vs-rounds-title">{t('vs.rounds')}</h2>
        </div>
        <ol className="vs-rounds">
          {data.rounds.map((round, index) => (
            <Round key={round.key} round={round} index={index} name={name} />
          ))}
        </ol>
        <p className="caption">{t('vs.privacy', { name })}</p>
      </section>

      {library && (
        <section className="panel vs-together" aria-labelledby="vs-together-title">
          <div className="panel-head">
            <h2 id="vs-together-title">{t('vs.together')}</h2>
          </div>
          <Venn mine={library.mine} theirs={library.theirs} shared={library.shared} name={name} />
          <div className="vs-blocks">
            {[
              {
                key: 'planned',
                icon: BookmarkCheck,
                title: t('vs.bothPlanned'),
                hint: t('vs.bothPlannedHint'),
                items: library.bothPlanned.map((media) => ({ media })),
                score: false,
              },
              {
                key: 'for-me',
                icon: Star,
                title: t('vs.tipsForMe', { name }),
                hint: t('vs.tipsForMeHint', { name }),
                items: library.tipsForMe,
                score: true,
              },
              {
                key: 'for-them',
                icon: Star,
                title: t('vs.tipsForThem', { name }),
                hint: t('vs.tipsForThemHint', { name }),
                items: library.tipsForThem,
                score: true,
              },
              {
                key: 'favorites',
                icon: Heart,
                title: t('vs.bothFavorites'),
                hint: '',
                items: library.bothFavorites.map((media) => ({ media })),
                score: false,
              },
            ]
              .filter((block) => block.items.length > 0)
              .map((block) => (
                <div key={block.key} className="vs-block">
                  <h3>
                    <block.icon size={16} aria-hidden="true" /> {block.title}
                    <span className="count">{block.items.length}</span>
                  </h3>
                  {block.hint && <p className="caption">{block.hint}</p>}
                  <Posters items={block.items} score={block.score} />
                </div>
              ))}
          </div>
          {!library.bothPlanned.length &&
            !library.tipsForMe.length &&
            !library.tipsForThem.length &&
            !library.bothFavorites.length && <p className="inline-empty">{t('vs.empty')}</p>}
        </section>
      )}

      {data.people && (
        <section className="panel vs-people" aria-labelledby="vs-people-title">
          <div className="panel-head">
            <h2 id="vs-people-title">{t('vs.people')}</h2>
            <span className="muted small">
              {t('vs.peopleCounts', {
                mine: data.people.mineOnly,
                theirs: data.people.theirsOnly,
                name,
              })}
            </span>
          </div>
          <h3>{t('vs.peopleShared')}</h3>
          {data.people.shared.length ? (
            <Entities items={data.people.shared} />
          ) : (
            <p className="inline-empty">{t('vs.peopleNone')}</p>
          )}
          {data.people.discover.length > 0 && (
            <>
              <h3>{t('vs.discover', { name })}</h3>
              <Entities items={data.people.discover} />
            </>
          )}
        </section>
      )}
    </div>
  );
}
