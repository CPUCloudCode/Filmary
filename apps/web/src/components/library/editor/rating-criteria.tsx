'use client';
import { useQuery } from '@tanstack/react-query';
import { Lock, SlidersHorizontal } from 'lucide-react';
import {
  CRITERIA_MIN_PAIRS,
  type CommunityCriterion,
  type CriteriaInsights,
  type CriteriaKind,
  type ReviewCriterion,
  type TitleCriteria,
} from '@taleshelf/contracts';
import { scoreTone } from '../../../lib/format';
import { api } from '@taleshelf/ui/api';
import { useScore } from '../../../lib/score';
import { useI18n, type MessageKey } from '../../../i18n';
import { useSession } from '../../shell/providers';
import { useCriteriaFields, useCriterionLabel } from './criteria-fields';

/**
 * Private panel on the own statistics: the mean per criterion and how closely each follows the
 * overall rating. Statements only appear once enough titles carry both.
 */
export function CriteriaPanel({ type }: { type: 'MOVIE' | 'TV' | 'BOOK' | '' }) {
  const { t, tp } = useI18n();
  const score = useScore();
  const { session } = useSession();
  const query = useQuery({
    queryKey: ['rating-criteria', session.user?.id, type],
    enabled: !!session.user,
    queryFn: () => api<CriteriaInsights>('/library/criteria' + (type ? '?type=' + type : '')),
  });
  const data = query.data;
  if (!data) return null;
  const custom = new Map(data.items.map((item) => [item.criterion, item.name]));
  const name = (key: string) =>
    custom.get(key as CriteriaInsights['items'][number]['criterion']) ??
    t(('criteria.' + key) as MessageKey);
  const link = (value: number) =>
    t(
      value >= 0.6
        ? 'criteria.link.strong'
        : value >= 0.35
          ? 'criteria.link.medium'
          : 'criteria.link.weak',
    );
  const items = [...data.items].sort((a, b) => b.average - a.average);
  return (
    <section className="panel criteria-panel" aria-labelledby="criteria-title">
      <div className="panel-head">
        <h2 id="criteria-title">{t('criteria.statsTitle')}</h2>
        <span className="muted small criteria-private">
          <Lock size={12} aria-hidden="true" /> {t('common.onlyYou')}
          {data.titles > 0 && ' · ' + tp('criteria.titles', data.titles)}
        </span>
      </div>
      {!items.length ? (
        <p className="muted small">{t('criteria.statsEmpty')}</p>
      ) : (
        <>
          <p className="criteria-verdict">
            {data.strongest
              ? t('criteria.strongest', { criterion: name(data.strongest) })
              : data.enough
                ? t('criteria.noStrongest')
                : t('criteria.notEnough', { count: CRITERIA_MIN_PAIRS })}
          </p>
          <ul className="criteria-bars" aria-label={t('criteria.barsLabel')}>
            {items.map((item) => (
              <li
                key={item.criterion}
                className={item.criterion === data.strongest ? 'is-strongest' : undefined}
              >
                <span className="criteria-bar-label">{name(item.criterion)}</span>
                <span className="criteria-bar-track" aria-hidden="true">
                  <span style={{ width: item.average + '%' }} />
                </span>
                <span className="criteria-bar-value">{score.mean(item.average)}</span>
                <span className="criteria-bar-note muted small">
                  {item.correlation === null
                    ? tp('criteria.titles', item.titles)
                    : link(item.correlation)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/**
 * Criteria on a title or book page: the own values (private, own criteria included) next to the
 * community means of built-in criteria, which only exist from `threshold` sharing people on.
 * Renders nothing while neither side has anything to show.
 */
export function CriteriaCompare({
  kind,
  own,
  community,
  threshold,
  blind = false,
}: {
  kind: CriteriaKind;
  own: TitleCriteria | undefined;
  community: CommunityCriterion[];
  threshold: number;
  /** Blind ratings: community values stay hidden until the own rating is set. */
  blind?: boolean;
}) {
  const { t, tp } = useI18n();
  const score = useScore();
  const label = useCriterionLabel();
  const fields = useCriteriaFields(kind);
  const means = new Map<string, CommunityCriterion>(
    (blind ? [] : community).map((item) => [item.key, item]),
  );
  const rows = fields.filter((field) => own?.[field.key] !== undefined || means.has(field.key));
  if (!rows.length) return null;
  const mine = rows.some((field) => own?.[field.key] !== undefined);
  return (
    <section className="criteria-compare" aria-labelledby="criteria-compare-title">
      <h3 id="criteria-compare-title">
        <SlidersHorizontal size={15} aria-hidden="true" /> {t('criteria.compareTitle')}
      </h3>
      <ul className="criteria-bars">
        {rows.map((field) => {
          const value = own?.[field.key];
          const mean = means.get(field.key);
          return (
            <li key={field.key}>
              <span className="criteria-bar-label">{label(field)}</span>
              <span className="criteria-bar-track" aria-hidden="true">
                {value !== undefined && <span style={{ width: value + '%' }} />}
                {mean && <i className="criteria-mean" style={{ left: mean.mean + '%' }} />}
              </span>
              <span className="criteria-bar-value">
                {value !== undefined ? score.show(value) : '–'}
              </span>
              <span className="criteria-bar-note muted small">
                {mean
                  ? tp('criteria.communityMean', mean.count, { value: score.mean(mean.mean) })
                  : ''}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="caption criteria-compare-legend">
        {mine && (
          <span>
            <Lock size={12} aria-hidden="true" /> {t('criteria.compareOwn')}
          </span>
        )}
        <span>
          {means.size
            ? t('criteria.compareCommunity', { count: threshold })
            : t('criteria.compareFew', { count: threshold })}
        </span>
      </p>
    </section>
  );
}

/** Criteria the author chose to show with a review, in the viewer's score format. */
export function ReviewCriteriaList({ items }: { items: ReviewCriterion[] }) {
  const { t } = useI18n();
  const score = useScore();
  const label = useCriterionLabel();
  if (!items.length) return null;
  return (
    <ul className="review-criteria" aria-label={t('criteria.reviewLabel')}>
      {items.map((item) => (
        <li key={item.key}>
          <span>{label(item)}</span>
          <strong className={'score-' + scoreTone(item.value)}>{score.show(item.value)}</strong>
        </li>
      ))}
    </ul>
  );
}
