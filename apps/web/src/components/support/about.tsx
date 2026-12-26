'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, Mail } from 'lucide-react';
import type { LegalInfo, SiteStats } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n, type MessageKey } from '../../i18n';

/** Live platform figures for the about page (precomputed site statistics). */
export function AboutStats() {
  const { t, f } = useI18n();
  const query = useQuery({
    queryKey: ['site-stats'],
    staleTime: 300_000,
    queryFn: () => api<SiteStats>('/site-stats'),
  });
  const totals = query.data?.totals;
  const items: { key: MessageKey; value: number | undefined }[] = [
    { key: 'aboutPage.statMembers', value: totals?.users },
    { key: 'aboutPage.statTitles', value: totals?.media },
    {
      key: 'aboutPage.statViews',
      value: totals ? totals.movieViews + totals.episodeViews : undefined,
    },
    { key: 'aboutPage.statReviews', value: query.data?.community.totals.reviews },
  ];
  if (query.error) return null;
  return (
    <div className="about-stats">
      <dl aria-label={t('aboutPage.statsLabel')}>
        {items.map((item) => (
          <div key={item.key}>
            <dt>{t(item.key)}</dt>
            <dd className={item.value === undefined ? 'is-loading' : undefined}>
              {item.value === undefined ? '–' : f.number(item.value)}
            </dd>
          </div>
        ))}
      </dl>
      <Link href="/site-stats" className="section-link">
        {t('aboutPage.statsLink')} <ArrowRight size={14} aria-hidden="true" />
      </Link>
    </div>
  );
}

/** Controller details from the server configuration; missing details are stated openly. */
export function LegalOperator() {
  const { t } = useI18n();
  const query = useQuery({
    queryKey: ['legal'],
    staleTime: 3_600_000,
    queryFn: () => api<LegalInfo>('/legal'),
  });
  if (query.isPending) return <div className="skeleton policy-operator-skeleton" />;
  const info = query.data;
  if (!info?.configured)
    return (
      <p className="policy-missing" role="note">
        <AlertTriangle size={16} aria-hidden="true" />
        {t('policy.controller.missing')}
      </p>
    );
  return (
    <address className="policy-operator">
      <strong>{info.name}</strong>
      {info.address.map((line) => (
        <span key={line}>{line}</span>
      ))}
      <a href={'mailto:' + info.email}>
        <Mail size={14} aria-hidden="true" />
        {t('policy.contact')}: {info.email}
      </a>
    </address>
  );
}
