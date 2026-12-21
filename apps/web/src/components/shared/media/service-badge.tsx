'use client';
import type { ReactNode } from 'react';
import type { TraktTier } from '@taleshelf/contracts';
import { useI18n, type MessageKey } from '../../../i18n';

/**
 * Badge of a connected TMDB or Trakt account: the unmodified service logo, the tier for Trakt
 * and an explanation on hover or focus (shared `data-tip` layer). The tip names the connection
 * and says that the service does not endorse Taleshelf, so the logo never reads as a
 * certification. `plain` drops the tip where the explanation already stands next to it.
 */
function ServiceBadge({
  service,
  label,
  tip,
  plain,
  children,
}: {
  service: 'tmdb' | 'trakt';
  label: string;
  tip: string;
  plain?: boolean;
  children: ReactNode;
}) {
  const className = 'service-badge is-' + service;
  if (plain)
    return (
      <span className={className} aria-label={label}>
        {children}
      </span>
    );
  return (
    <button type="button" className={className} data-tip={tip} aria-label={label + '. ' + tip}>
      {children}
    </button>
  );
}

export function TmdbBadge({ visible, plain }: { visible: boolean; plain?: boolean }) {
  const { t } = useI18n();
  if (!visible) return null;
  return (
    <ServiceBadge
      service="tmdb"
      plain={plain}
      label={t('service.badgeLabel', { name: 'TMDB' })}
      tip={t('service.tmdb.tip') + ' ' + t('service.notEndorsed', { name: 'TMDB' })}
    >
      <img src="/brand/tmdb.svg" alt="" width={69} height={9} />
    </ServiceBadge>
  );
}

export function TraktBadge({ tier, plain }: { tier: TraktTier | null; plain?: boolean }) {
  const { t } = useI18n();
  if (!tier) return null;
  return (
    <ServiceBadge
      service="trakt"
      plain={plain}
      label={t('service.badgeLabel', { name: 'Trakt' })}
      tip={
        t(('service.trakt.tip.' + tier) as MessageKey) +
        ' ' +
        t('service.notEndorsed', { name: 'Trakt' })
      }
    >
      {/* Official Trakt Logo Mark, unmodified (app.trakt.tv/branding); the name next to it. */}
      <img src="/brand/trakt-mark.svg" alt="" width={16} height={16} />
      <span>{t(('trakt.tier.' + tier) as MessageKey)}</span>
    </ServiceBadge>
  );
}
