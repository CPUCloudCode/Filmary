'use client';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clock3, Repeat2, Wallet } from 'lucide-react';
import type { StreamingValueReport, SubscriptionValue } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { tmdbImage } from '../../lib/format';
import { useI18n, type MessageKey } from '../../i18n';
import { intlLocales } from '../../i18n/core';
import { useSession } from '../shell/providers';
import { ErrorState } from '../shared/feedback/states';
import { ProviderLogo } from './streaming';

const verdictKey: Record<SubscriptionValue['verdict'], MessageKey> = {
  great: 'value.great',
  ok: 'value.ok',
  low: 'value.low',
  unused: 'value.unused',
};

/** "Is my subscription worth it?": usage estimate, cost per hour and subscription rotation. */
export function SubscriptionValuePanel() {
  const { t, tp, f, locale } = useI18n();
  const { session } = useSession();
  const query = useQuery({
    queryKey: ['streaming-value', session.user?.id],
    enabled: !!session.user,
    queryFn: () => api<StreamingValueReport>('/me/streaming/value'),
  });
  const money = useMemo(
    () => (cents: number, currency: string) => {
      try {
        return new Intl.NumberFormat(intlLocales[locale], { style: 'currency', currency }).format(
          cents / 100,
        );
      } catch {
        return (cents / 100).toFixed(2) + ' ' + currency;
      }
    },
    [locale],
  );
  const data = query.data;
  const maxMinutes = Math.max(1, ...(data?.services.map((item) => item.minutes) ?? []));
  return (
    <section className="panel settings-section is-stacked" aria-labelledby="value-title">
      <div className="settings-intro">
        <h2 id="value-title">{t('value.title')}</h2>
        <p>{t('value.intro', { days: data?.days ?? 30 })}</p>
      </div>
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !data ? (
        <div className="skeleton skeleton-block" />
      ) : (
        <div className="value-report">
          {data.services.length === 0 ? (
            <p className="muted small">{t('value.none')}</p>
          ) : (
            <ul className="value-list">
              {data.services.map((item) => (
                <li key={item.provider.id} className={'value-item is-' + item.verdict}>
                  <ProviderLogo provider={item.provider} size={40} />
                  <div className="value-main">
                    <div className="value-title">
                      <strong>{item.provider.name}</strong>
                      <span className={'value-badge is-' + item.verdict}>
                        {t(verdictKey[item.verdict])}
                      </span>
                    </div>
                    <span className="value-meter" aria-hidden="true">
                      <span style={{ width: (item.minutes / maxMinutes) * 100 + '%' }} />
                    </span>
                    <p className="value-facts">
                      <span>
                        <Clock3 size={13} aria-hidden="true" />{' '}
                        {t('value.hours', { value: f.number(item.minutes / 60, 1) })} ·{' '}
                        {tp('value.views', item.views)}
                      </span>
                      <span>
                        <Wallet size={13} aria-hidden="true" />{' '}
                        {item.costPerHourCents !== null && item.currency
                          ? t('value.perHour', {
                              price: money(item.costPerHourCents, item.currency),
                            })
                          : item.priceCents !== null && item.currency
                            ? money(item.priceCents, item.currency)
                            : t('value.noPrice')}
                      </span>
                    </p>
                    <p className="caption">
                      {item.lastUsed
                        ? t('value.lastUsed', { when: f.relative(item.lastUsed) })
                        : t('value.neverUsed')}
                      {item.waiting > 0 && ' · ' + tp('value.waiting', item.waiting)}
                    </p>
                    {item.verdict === 'unused' && (
                      <p className="value-hint">{t('value.unusedHint')}</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {data.unassignedMinutes > 0 && (
            <p className="caption">
              {t('value.unassigned', { value: f.number(data.unassignedMinutes / 60, 1) })}
            </p>
          )}
          {data.rotation.length > 0 && (
            <div className="value-rotation">
              <h3>
                <Repeat2 size={16} aria-hidden="true" /> {t('value.rotation')}
              </h3>
              <p className="muted small">{t('value.rotationText')}</p>
              <ul>
                {data.rotation.map((item) => (
                  <li key={item.provider.id}>
                    <ProviderLogo provider={item.provider} size={32} />
                    <span className="value-rotation-text">
                      <strong>{item.provider.name}</strong>
                      <span>{t('value.rotationItem', { count: item.waiting })}</span>
                    </span>
                    <span className="value-rotation-posters" aria-hidden="true">
                      {item.posters.map((path, index) =>
                        path ? <img key={index} src={tmdbImage(path, 'w92') ?? ''} alt="" /> : null,
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="caption">{t('value.estimate')}</p>
        </div>
      )}
    </section>
  );
}
