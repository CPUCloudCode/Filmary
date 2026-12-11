'use client';
import { useQuery } from '@tanstack/react-query';
import { Lock } from 'lucide-react';
import { CRITERIA_MIN_PAIRS, type CriteriaInsights } from '@filmary/contracts';
import { api } from '@filmary/ui/api';
import { useScore } from '../../../lib/score';
import { useI18n, type MessageKey } from '../../../i18n';
import { useSession } from '../../shell/providers';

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
  const name = (key: string) => t(('criteria.' + key) as MessageKey);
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
