'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Heart, Scale, Sparkles, Swords } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { PublicProfile, TasteComparison, TasteTitle } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useScore } from '../../lib/score';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { Avatar, PosterImage } from '../shared/media/media';
import { ErrorState, LoginPrompt } from '../shared/feedback/states';
import { ProfileDuel } from './versus';
import { mediaHref } from '../../lib/links';

function level(match: number): MessageKey {
  return match >= 80
    ? 'compare.level4'
    : match >= 65
      ? 'compare.level3'
      : match >= 50
        ? 'compare.level2'
        : 'compare.level1';
}

function Pairs({ items, name }: { items: TasteTitle[]; name: string }) {
  const { t } = useI18n();
  const score = useScore();
  if (!items.length) return <p className="muted small">{t('compare.emptyList')}</p>;
  return (
    <ul className="compare-pairs">
      {items.map((item) => (
        <li key={item.media.id}>
          <Link href={mediaHref(item.media)} className="compare-pair">
            <span className="compare-poster">
              <PosterImage
                path={item.media.posterPath}
                title={item.media.title}
                type={item.media.type}
                size="w92"
              />
            </span>
            <span className="compare-pair-text">
              <strong>{item.media.title}</strong>
              <span className="compare-scores">
                <span>
                  {t('compare.you')} <b>{score.show(item.mine)}</b>
                </span>
                <span>
                  {name} <b>{score.show(item.theirs)}</b>
                </span>
              </span>
            </span>
            <span className="compare-bars" aria-hidden="true">
              <span style={{ width: item.mine + '%' }} />
              <span style={{ width: item.theirs + '%' }} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * Compare tab: the playful duel first (stats, overlap, people), then the taste comparison of the
 * ratings when the library is released.
 */
export function CompareTab({ profile }: { profile: PublicProfile }) {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const taste = useQuery({
    queryKey: ['compare', profile.username, session.user?.id],
    enabled: !!session.user && !profile.isSelf && profile.access.library,
    queryFn: () => api<TasteComparison>('/users/' + profile.username + '/compare'),
  });
  if (!session.user && !loading)
    return (
      <LoginPrompt
        title={t('compare.cta')}
        text={t('compare.loginText')}
        returnTo={'/u/' + profile.username + '/compare'}
      />
    );
  return (
    <>
      <ProfileDuel profile={profile} match={taste.data?.match ?? null} />
      {profile.access.library && <TasteCompare profile={profile} />}
    </>
  );
}

/** Taste comparison between the signed-in viewer and a visible profile. */
export function TasteCompare({ profile }: { profile: PublicProfile }) {
  const { t, tp, f } = useI18n();
  const { session, loading } = useSession();
  const score = useScore();
  const query = useQuery({
    queryKey: ['compare', profile.username, session.user?.id],
    enabled: !!session.user && !profile.isSelf,
    queryFn: () => api<TasteComparison>('/users/' + profile.username + '/compare'),
  });
  if (!session.user && !loading)
    return (
      <LoginPrompt
        title={t('compare.cta')}
        text={t('compare.loginText')}
        returnTo={'/u/' + profile.username + '/compare'}
      />
    );
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const data = query.data;
  if (!data) return <div className="skeleton skeleton-block" />;
  const name = profile.displayName;
  const offset = data.offset === null ? null : (data.offset / 100) * score.max;
  const me = session.user!;
  return (
    <div className="compare">
      <section className="panel compare-hero" aria-labelledby="compare-title">
        <div className="compare-people" aria-hidden="true">
          <Avatar name={me.displayName} src={me.avatarUrl} size="lg" />
          <span className="compare-link">
            <Heart size={14} fill="currentColor" />
          </span>
          <Avatar name={profile.displayName} src={profile.avatarUrl} size="lg" />
        </div>
        <div className="compare-head">
          <h2 id="compare-title">{t('compare.title', { name })}</h2>
          <p className="muted small">{t('compare.intro', { name })}</p>
        </div>
        {data.match !== null ? (
          <div
            className="compare-ring"
            style={{ '--match': data.match * 3.6 + 'deg' } as CSSProperties}
          >
            <span>
              <strong>{data.match}%</strong>
              <small>{t('compare.match')}</small>
            </span>
          </div>
        ) : null}
        <div className="compare-verdict">
          {data.match !== null ? (
            <p className="compare-level">
              <Sparkles size={16} aria-hidden="true" /> {t(level(data.match))}
            </p>
          ) : (
            <p className="notice">
              {data.sharedRated >= data.minimum
                ? t('compare.noVariation')
                : t('compare.tooFew', { minimum: data.minimum, count: data.sharedRated })}
            </p>
          )}
          <dl className="compare-facts">
            <div>
              <dt>{t('compare.sharedTitles')}</dt>
              <dd>{f.number(data.sharedTitles)}</dd>
            </div>
            <div>
              <dt>{t('compare.sharedRated')}</dt>
              <dd>{f.number(data.sharedRated)}</dd>
              <span>
                {t('compare.byType', { movies: data.byType.MOVIE, shows: data.byType.TV })}
              </span>
            </div>
          </dl>
          {offset !== null && (
            <p className="small">
              <Scale size={14} aria-hidden="true" />{' '}
              {Math.abs(offset) < 0.05 * score.max
                ? t('compare.same')
                : t(offset > 0 ? 'compare.more' : 'compare.less', {
                    name,
                    value: f.number(Math.abs(offset), score.max <= 10 ? 1 : 0),
                  })}
            </p>
          )}
          <p className="caption">{t('compare.scaleNote')}</p>
        </div>
      </section>

      {(data.genres.mine.length > 0 || data.genres.theirs.length > 0) && (
        <section className="panel compare-genres" aria-labelledby="compare-genres-title">
          <div className="panel-head">
            <h2 id="compare-genres-title">{t('compare.genres')}</h2>
          </div>
          <div className="compare-genre-columns">
            {[
              { label: t('compare.you'), items: data.genres.mine },
              { label: name, items: data.genres.theirs },
            ].map((side) => (
              <div key={side.label}>
                <h3>{side.label}</h3>
                <ul>
                  {side.items.map((genre) => (
                    <li
                      key={genre}
                      className={'chip' + (data.genres.shared.includes(genre) ? ' is-shared' : '')}
                    >
                      {genre}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {data.genres.shared.length > 0 && (
            <p className="caption">
              {t('compare.sharedGenres')}: {data.genres.shared.join(', ')}
            </p>
          )}
        </section>
      )}

      <div className="compare-grid">
        <section className="panel" aria-labelledby="compare-agree-title">
          <div className="panel-head">
            <h2 id="compare-agree-title">
              <Heart size={16} aria-hidden="true" /> {t('compare.agree')}
            </h2>
          </div>
          <Pairs items={data.agree} name={name} />
        </section>
        <section className="panel" aria-labelledby="compare-disagree-title">
          <div className="panel-head">
            <h2 id="compare-disagree-title">
              <Swords size={16} aria-hidden="true" /> {t('compare.disagree')}
            </h2>
          </div>
          <Pairs items={data.disagree} name={name} />
        </section>
      </div>

      {data.forYou.length > 0 && (
        <section className="panel" aria-labelledby="compare-tips-title">
          <div className="panel-head">
            <h2 id="compare-tips-title">{t('compare.forYou', { name })}</h2>
          </div>
          <p className="caption">{t('compare.forYouHint', { name })}</p>
          <ul className="compare-tips">
            {data.forYou.map((item) => (
              <li key={item.media.id}>
                <Link href={mediaHref(item.media)} title={item.media.title}>
                  <span className="compare-tip-poster">
                    <PosterImage
                      path={item.media.posterPath}
                      title={item.media.title}
                      type={item.media.type}
                      size="w185"
                    />
                    <span className="compare-tip-score">{score.show(item.theirs)}</span>
                  </span>
                  <span className="compare-tip-title">{item.media.title}</span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="sr-only">{tp('common.titles', data.forYou.length)}</p>
        </section>
      )}
    </div>
  );
}
