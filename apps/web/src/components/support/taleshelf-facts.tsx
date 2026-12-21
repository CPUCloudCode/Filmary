'use client';
import { useQuery } from '@tanstack/react-query';
import { BookmarkCheck, Heart, Star } from 'lucide-react';
import type { CommunityStats, PersonRatingStats } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { scoreTone } from '../../lib/format';
import { useI18n } from '../../i18n';

function Row({
  icon: Icon,
  label,
  value,
  detail,
  hint,
  tone,
  kind,
}: {
  icon: typeof Heart;
  /** Colour of the icon badge. */
  kind: 'favorites' | 'libraries' | 'score';
  label: string;
  value: string;
  detail?: string;
  hint?: string;
  tone?: string;
}) {
  return (
    <div className={'taleshelf-fact is-' + kind} title={hint}>
      <Icon size={15} aria-hidden="true" />
      <dt>{label}</dt>
      <dd className={tone}>
        {value}
        {detail && <small>{detail}</small>}
      </dd>
    </div>
  );
}

/** TaleShelf-wide numbers of a title next to its facts: favourites and libraries (k-anonymous). */
export function MediaTaleShelfFacts({ mediaId }: { mediaId: string }) {
  const { t, f } = useI18n();
  // Same query as the ratings panel, so both share one request.
  const community = useQuery({
    queryKey: ['community', mediaId],
    queryFn: () => api<CommunityStats>('/catalog/' + mediaId + '/community'),
  });
  const stats = community.data;
  if (!stats) return null;
  const few = t('rf.few', { count: stats.threshold });
  const hint = stats.available ? undefined : t('rf.fewHint', { count: stats.threshold });
  return (
    <section className="taleshelf-facts" aria-labelledby="taleshelf-facts-title">
      <h2 id="taleshelf-facts-title">{t('rf.title')}</h2>
      <dl>
        <Row
          kind="favorites"
          icon={Heart}
          label={t('rf.favorites')}
          value={stats.available ? f.number(stats.favorites) : few}
          hint={hint}
        />
        <Row
          kind="libraries"
          icon={BookmarkCheck}
          label={t('rf.members')}
          value={stats.available ? f.number(stats.members) : few}
          hint={hint}
        />
      </dl>
    </section>
  );
}

/** TaleShelf-wide numbers of a person: favourites and the community's person score. */
export function PersonTaleShelfFacts({ stats }: { stats: PersonRatingStats | undefined }) {
  const { t, tp, f } = useI18n();
  if (!stats) return null;
  const few = t('rf.few', { count: stats.threshold });
  const hint = t('rf.fewHint', { count: stats.threshold });
  return (
    <section className="taleshelf-facts" aria-labelledby="taleshelf-facts-title">
      <h2 id="taleshelf-facts-title">{t('rf.title')}</h2>
      <dl>
        <Row
          kind="favorites"
          icon={Heart}
          label={t('rf.favorites')}
          value={stats.favorites === null ? few : f.number(stats.favorites)}
          hint={stats.favorites === null ? hint : undefined}
        />
        <Row
          kind="score"
          icon={Star}
          label={t('rf.score')}
          value={stats.mean === null ? (stats.few ? few : '–') : stats.mean + '%'}
          detail={
            stats.mean !== null && stats.median !== null
              ? t('rf.scoreDetail', {
                  median: stats.median + '%',
                  count: tp('ratings.scored', stats.count),
                })
              : undefined
          }
          hint={stats.mean === null && stats.few ? hint : undefined}
          tone={stats.mean === null ? undefined : 'score-' + scoreTone(stats.mean)}
        />
      </dl>
    </section>
  );
}
