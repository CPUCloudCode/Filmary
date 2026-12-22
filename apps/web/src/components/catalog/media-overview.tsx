'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { CircleHelp, Clapperboard, Heart, PenSquare } from 'lucide-react';
import type {
  CommunityStats,
  Credit,
  MediaDetail,
  MediaRelations,
  ReviewPage,
} from '@taleshelf/contracts';
import { episodeCode } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { communityPercent, scoreTone, statusTone, tmdbImage, year } from '../../lib/format';
import { useScore } from '../../lib/score';
import { useI18n, type MessageKey } from '../../i18n';
import { Avatar } from '../shared/media/media';
import { CreditCard } from './people/people';
import { mediaHref } from '../../lib/links';

/* ---------- shared data (same keys as the ratings tab, so caches are shared) ---------- */

function useCommunity(mediaId: string) {
  return useQuery({
    queryKey: ['community', mediaId],
    queryFn: () => api<CommunityStats>('/catalog/' + mediaId + '/community'),
  });
}

/** Counts one anonymous visit for Taleshelf's popularity (deduplicated per visitor and day). */
export function useViewBeacon(mediaId: string) {
  useEffect(() => {
    const url = '/api/catalog/' + mediaId + '/view';
    try {
      if (!navigator.sendBeacon?.(url))
        void fetch(url, { method: 'POST', keepalive: true, credentials: 'same-origin' });
    } catch {
      /* Counting is best effort and never disturbs the page. */
    }
  }, [mediaId]);
}

/* ---------- fact column: scores, tags, links ---------- */

function ScoreFact({
  label,
  value,
  sub,
  hint,
}: {
  label: string;
  value: number | null;
  sub?: string;
  hint?: string;
}) {
  return (
    <div className="fact">
      <dt>
        {label}
        {hint && (
          <span className="fact-hint" data-tip={hint} tabIndex={0} aria-label={hint}>
            <CircleHelp size={13} aria-hidden="true" />
          </span>
        )}
      </dt>
      <dd>
        <span className={'fact-score tone-' + scoreTone(value)}>
          {value === null ? '–' : value + '%'}
        </span>
        {sub && <span className="fact-sub">{sub}</span>}
      </dd>
    </div>
  );
}
/** TMDB and Taleshelf scores, popularity and favourites, in the fact list (AniList order). */
export function ScoreFacts({ media }: { media: MediaDetail }) {
  const { t, tp, f } = useI18n();
  const community = useCommunity(media.id).data;
  const few = community ? t('detail.fewMembers', { count: community.threshold }) : undefined;
  const taleshelfSub = (value: number | null | undefined) =>
    value != null && community?.scored ? tp('common.votes', community.scored) : few;
  return (
    <>
      <ScoreFact
        label={t('fact.tmdbCommunity')}
        value={communityPercent(media.communityRating)}
        sub={media.voteCount ? tp('common.votes', media.voteCount) : undefined}
      />
      <ScoreFact
        label={t('fact.weighted')}
        value={community?.weightedScore ?? null}
        sub={taleshelfSub(community?.weightedScore)}
        hint={t('fact.weightedHint')}
      />
      <ScoreFact
        label={t('fact.mean')}
        value={community?.meanScore ?? null}
        sub={taleshelfSub(community?.meanScore)}
      />
      {media.popularity !== null && (
        <div className="fact">
          <dt>
            {t('fact.popularity')}
            <span
              className="fact-hint"
              data-tip={t('fact.popularityHint')}
              tabIndex={0}
              aria-label={t('fact.popularityHint')}
            >
              <CircleHelp size={13} aria-hidden="true" />
            </span>
          </dt>
          <dd>{f.number(media.popularity, 0)}</dd>
        </div>
      )}
      <div className="fact">
        <dt>
          {t('fact.taleshelfPopularity')}
          <span
            className="fact-hint"
            data-tip={t('fact.taleshelfPopularityHint')}
            tabIndex={0}
            aria-label={t('fact.taleshelfPopularityHint')}
          >
            <CircleHelp size={13} aria-hidden="true" />
          </span>
        </dt>
        <dd>
          {community?.popularity ? (
            <>
              <span className="fact-popularity">{f.number(community.popularity.score, 1)}</span>
              {community.popularity.rank && (
                <span className="fact-rank">
                  {t('fact.taleshelfRank', { rank: community.popularity.rank })}
                </span>
              )}
            </>
          ) : (
            <>
              –<span className="fact-sub">{t('fact.taleshelfPopularityFew')}</span>
            </>
          )}
        </dd>
      </div>
      {community?.available && (
        <div className="fact">
          <dt>{t('fact.favorites')}</dt>
          <dd className="fact-favorites">
            <Heart size={13} aria-hidden="true" /> {tp('ratings.favorites', community.favorites)}
          </dd>
        </div>
      )}
    </>
  );
}
export function FactTags({ keywords }: { keywords: { id: number; name: string }[] }) {
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  if (!keywords.length) return null;
  const shown = all ? keywords : keywords.slice(0, 12);
  return (
    <section className="fact-tags" aria-labelledby="tags-title">
      <h2 id="tags-title">{t('fact.tags')}</h2>
      <ul>
        {shown.map((keyword) => (
          <li key={keyword.id}>{keyword.name}</li>
        ))}
      </ul>
      {keywords.length > 12 && (
        <button type="button" className="text-button" onClick={() => setAll(!all)}>
          {all ? t('detail.less') : t('fact.tagsMore', { count: keywords.length })}
        </button>
      )}
    </section>
  );
}

/* ---------- relations ---------- */

export function RelationsSection({ mediaId }: { mediaId: string }) {
  const { t, typeLabel } = useI18n();
  const query = useQuery({
    queryKey: ['relations', mediaId],
    staleTime: 3_600_000,
    queryFn: () => api<MediaRelations>('/catalog/' + mediaId + '/relations'),
  });
  const data = query.data;
  if (!data?.items.length) return null;
  return (
    <section className="detail-section overview-relations" aria-labelledby="relations-title">
      <div className="section-head">
        <h2 id="relations-title">{t('detail.relations')}</h2>
        {data.collection && (
          <span className="muted small">
            {t('detail.relationCollection', { name: data.collection })}
          </span>
        )}
      </div>
      <ul className="relation-grid">
        {data.items.map((item) => {
          const poster = tmdbImage(item.posterPath, 'w154');
          return (
            <li key={item.id}>
              <Link href={mediaHref(item)} className="relation-card">
                <span className="relation-poster">
                  {poster ? <img src={poster} alt="" loading="lazy" /> : <Clapperboard size={18} />}
                </span>
                <span className="relation-text">
                  <span className={'relation-kind is-' + item.relation.toLowerCase()}>
                    {t(('detail.rel' + item.relation) as MessageKey, { n: item.position })}
                  </span>
                  <strong>{item.title}</strong>
                  <span className="relation-meta">
                    {[typeLabel(item.type), year(item.releaseDate)].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ---------- cast and staff ---------- */

/** Key creative roles first, as TMDB names them; everyone else after. */
const staffOrder = [
  'Creator',
  'Director',
  'Screenplay',
  'Writer',
  'Novel',
  'Story',
  'Original Music Composer',
  'Director of Photography',
  'Producer',
  'Executive Producer',
];
export function keyStaff(crew: Credit[], limit = 6) {
  const rank = (role: string) => {
    const index = staffOrder.findIndex((job) => role.split(/,\s*/).includes(job));
    return index < 0 ? staffOrder.length : index;
  };
  const seen = new Set<number>();
  return [...crew]
    .sort((a, b) => rank(a.role) - rank(b.role))
    .filter((credit) => !seen.has(credit.id) && seen.add(credit.id))
    .slice(0, limit);
}
export function PeopleSection({ media, onShowAll }: { media: MediaDetail; onShowAll: () => void }) {
  const { t } = useI18n();
  const staff = keyStaff(media.crew);
  if (!media.cast.length && !staff.length) return null;
  return (
    <>
      {media.cast.length > 0 && (
        <section className="detail-section" aria-labelledby="cast-title">
          <div className="section-head">
            <h2 id="cast-title">{t('detail.cast')}</h2>
            <button type="button" className="section-link" onClick={onShowAll}>
              {t('common.showAll')}
            </button>
          </div>
          <ul className="credit-grid is-compact">
            {media.cast.slice(0, 6).map((credit) => (
              <CreditCard key={credit.id} credit={credit} mediaId={media.id} />
            ))}
          </ul>
        </section>
      )}
      {staff.length > 0 && (
        <section className="detail-section" aria-labelledby="staff-title">
          <div className="section-head">
            <h2 id="staff-title">{t('detail.crew')}</h2>
            <button type="button" className="section-link" onClick={onShowAll}>
              {t('common.showAll')}
            </button>
          </div>
          <ul className="credit-grid is-compact">
            {staff.map((credit) => (
              <CreditCard key={credit.id + credit.role} credit={credit} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/* ---------- distributions ---------- */

export function DistributionSection({ media }: { media: MediaDetail }) {
  const { t, tp, status, f } = useI18n();
  const stats = useCommunity(media.id).data;
  if (!stats) return null;
  // Until enough members track the title, one slim note replaces both empty charts.
  if (!stats.available)
    return (
      <section className="detail-section" aria-labelledby="dist-title">
        <h2 id="dist-title">{t('detail.distributions')}</h2>
        <p className="dist-note">{t('ratings.tooFew', { count: stats.threshold })}</p>
      </section>
    );
  const statusTotal = stats.statuses.reduce((sum, item) => sum + item.count, 0);
  const scoreMax = Math.max(1, ...stats.scores.map((item) => item.count));
  return (
    <div className="overview-pair">
      <section className="detail-section" aria-labelledby="status-dist-title">
        <h2 id="status-dist-title">{t('ratings.statusDist')}</h2>
        <div className="dist-card">
          {stats.available && statusTotal > 0 ? (
            <>
              <ul className="status-pills">
                {stats.statuses.map((item) => (
                  <li key={item.status} className={'tone-' + statusTone[item.status]}>
                    <span className={'status-pill tone-bg-' + statusTone[item.status]}>
                      {status(item.status, media.type)}
                    </span>
                    <span className="status-count">
                      <strong>{f.number(item.count)}</strong>
                    </span>
                  </li>
                ))}
              </ul>
              <div className="status-bar-track" aria-hidden="true">
                {stats.statuses.map((item) => (
                  <span
                    key={item.status}
                    className={'tone-bg-' + statusTone[item.status]}
                    style={{ flexGrow: item.count }}
                  />
                ))}
              </div>
            </>
          ) : (
            <p className="dist-empty">{t('ratings.tooFew', { count: stats.threshold })}</p>
          )}
        </div>
      </section>
      <section className="detail-section" aria-labelledby="score-dist-title">
        <h2 id="score-dist-title">{t('ratings.scoreDist')}</h2>
        <div className="dist-card">
          {stats.available && stats.scores.some((item) => item.count) ? (
            <div className="score-dist" role="list" aria-label={t('ratings.scoreDist')}>
              {stats.scores.map((item) => {
                // Each bar covers ten points: "100" holds 91–100, so a 96 lands there.
                const label =
                  (item.bucket === 10 ? 1 : item.bucket - 9) +
                  '–' +
                  item.bucket +
                  ' · ' +
                  tp('common.votes', item.count);
                return (
                  <span
                    key={item.bucket}
                    role="listitem"
                    data-tip={label}
                    aria-label={label}
                    tabIndex={item.count ? 0 : -1}
                  >
                    <i
                      className={'bar-' + scoreTone(item.bucket)}
                      style={{
                        height: Math.max(item.count ? 8 : 3, (item.count / scoreMax) * 100) + '%',
                      }}
                    />
                    <b aria-hidden="true">{item.bucket}</b>
                  </span>
                );
              })}
            </div>
          ) : (
            <p className="dist-empty">{t('ratings.tooFew', { count: stats.threshold })}</p>
          )}
        </div>
      </section>
    </div>
  );
}

/* ---------- reviews teaser ---------- */

/** Top reviews as links only; reading, liking and discussing happens on the review page. */
export function ReviewTeasers({ mediaId, onOpenAll }: { mediaId: string; onOpenAll: () => void }) {
  const { t, f } = useI18n();
  const score = useScore();
  const query = useQuery({
    queryKey: ['reviews', 'teaser', mediaId],
    queryFn: () =>
      api<ReviewPage>('/reviews?' + new URLSearchParams({ mediaId, scope: 'all', sort: 'likes' })),
  });
  const items = query.data?.items.slice(0, 4) ?? [];
  return (
    <section className="detail-section review-teasers" aria-labelledby="review-teasers-title">
      <div className="section-head">
        <h2 id="review-teasers-title">
          <PenSquare size={17} aria-hidden="true" /> {t('review.title')}
        </h2>
        <button type="button" className="section-link" onClick={onOpenAll}>
          {items.length ? t('common.showAll') : t('review.write')}
        </button>
      </div>
      {!query.data ? (
        <div className="skeleton discussion-skeleton" />
      ) : items.length ? (
        <ul className="discussion-list">
          {items.map((review) => (
            <li key={review.id}>
              <Link href={'/reviews/' + review.id} className="discussion-row review-teaser">
                <Avatar name={review.author.displayName} src={review.author.avatarUrl} size="sm" />
                <span className="discussion-text">
                  <strong className={review.withheld ? 'is-withheld' : undefined}>
                    {review.withheld
                      ? t('spoiler.hiddenReview', { code: episodeCode(review.withheld.until) })
                      : review.title}
                  </strong>
                  <span>
                    {review.author.displayName}
                    {review.publishedAt ? ' · ' + f.relative(review.publishedAt) : ''}
                  </span>
                </span>
                {review.rating !== null && (
                  <span className={'teaser-score tone-' + scoreTone(review.rating)}>
                    {score.show(review.rating)}
                  </span>
                )}
                <span className="teaser-likes">
                  <Heart size={13} aria-hidden="true" /> {f.number(review.likes)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">{t('detail.noReviews')}</p>
      )}
    </section>
  );
}

/* ---------- layout ---------- */

/** Two blocks side by side on wide screens, stacked on narrow ones; empty halves collapse. */
export function OverviewPair({ children }: { children: ReactNode }) {
  return <div className="overview-pair">{children}</div>;
}
