'use client';
import { ShieldAlert } from 'lucide-react';
import { intlLocales } from '../../i18n/core';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';

/** Shown on every page while the signed-in account is in a timeout. */
export function RestrictionNotice() {
  const { session } = useSession();
  const { t, locale } = useI18n();
  const restriction = session.restriction;
  if (!restriction || restriction.kind !== 'MUTE') return null;
  const until = restriction.endsAt
    ? t('restriction.until', {
        date: new Intl.DateTimeFormat(intlLocales[locale], {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: session.user?.timezone,
        }).format(new Date(restriction.endsAt)),
      })
    : t('restriction.indefinite');
  return (
    <div className="restriction-notice" role="status">
      <div className="container">
        <ShieldAlert size={18} aria-hidden="true" />
        <p>
          {t('restriction.mute', { until })}{' '}
          <strong>{t('restriction.reason', { reason: restriction.reason })}</strong>
        </p>
      </div>
    </div>
  );
}
