'use client';

import type { OwnRestriction } from '@taleshelf/contracts';
import { useQuery } from '@tanstack/react-query';
import { Ban } from 'lucide-react';
import Link from 'next/link';
import { useI18n } from '../../i18n';
import { api } from '@taleshelf/ui/api';

export function SuspensionDetails() {
  const { t, f } = useI18n();
  const query = useQuery({
    queryKey: ['auth', 'suspension'],
    queryFn: () =>
      api<{ restriction: OwnRestriction | null; contact: string | null }>('/auth/suspension'),
    retry: false,
  });
  const restriction = query.data?.restriction;
  const contact = query.data?.contact;
  const untilDate = f.dateTime(restriction?.endsAt);
  const until = untilDate
    ? t('restriction.until', { date: untilDate })
    : t('restriction.indefinite');
  return (
    <div className="empty account-deleted">
      <span className="empty-icon" aria-hidden="true">
        <Ban size={22} strokeWidth={1.7} />
      </span>
      <h1 className="empty-title">{t(restriction ? 'suspended.title' : 'suspended.status')}</h1>
      <div className="empty-text" aria-live="polite">
        {restriction ? (
          <>
            <p>{t('suspended.text', { until })}</p>
            <p>
              <strong>{t('suspended.reason')}:</strong> {restriction.reason}
            </p>
          </>
        ) : (
          <p>{t(query.isPending ? 'suspended.loading' : 'suspended.check')}</p>
        )}
        <p>{t('suspended.help')}</p>
      </div>
      <div className="empty-action button-row">
        {contact && (
          <a
            className="button button-primary"
            href={'mailto:' + contact + '?subject=' + encodeURIComponent(t('suspended.appeal'))}
          >
            {t('suspended.appeal')}
          </a>
        )}
        <Link className="button button-secondary" href="/guidelines">
          {t('suspended.guidelines')}
        </Link>
        <Link className="button button-ghost" href="/privacy">
          {t('suspended.privacy')}
        </Link>
      </div>
    </div>
  );
}
