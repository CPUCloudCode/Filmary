'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Building2, ExternalLink, Tv } from 'lucide-react';
import type { CompanyDetail } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { tmdbImage } from '../../lib/format';
import { useI18n } from '../../i18n';
import { ResultGrid } from './browse';
import { FavoriteEntityButton } from './people/people';
import { ErrorState } from '../shared/feedback/states';

export function CompanyPage({ kind, id }: { kind: 'COMPANY' | 'NETWORK'; id: string }) {
  const { t, f } = useI18n();
  const [tab, setTab] = useState<'MOVIE' | 'TV'>(kind === 'NETWORK' ? 'TV' : 'MOVIE');
  const query = useQuery({
    queryKey: [kind.toLowerCase(), id],
    queryFn: () => api<CompanyDetail>((kind === 'COMPANY' ? '/companies/' : '/networks/') + id),
  });
  if (query.isPending)
    return (
      <div className="container page" aria-busy="true">
        <div className="skeleton skeleton-block" />
      </div>
    );
  if (query.error)
    return (
      <div className="container page">
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  const company = query.data;
  const logo = tmdbImage(company.logoPath, 'w500');
  const Icon = kind === 'NETWORK' ? Tv : Building2;
  const params: Record<string, string> =
    kind === 'COMPANY'
      ? { type: tab, company: String(company.id), sort: 'popularity' }
      : { type: 'TV', network: String(company.id), sort: 'popularity' };
  return (
    <div className="container page">
      <header className="company-header">
        <span className="company-logo">
          {logo ? <img src={logo} alt={company.name} /> : <Icon size={34} aria-hidden="true" />}
        </span>
        <div className="company-title">
          <p className="detail-kicker">
            {t(kind === 'COMPANY' ? 'company.kindCOMPANY' : 'company.kindNETWORK')}
          </p>
          <h1>{company.name}</h1>
          <dl className="company-facts">
            {company.headquarters && (
              <div>
                <dt>{t('company.headquarters')}</dt>
                <dd>{company.headquarters}</dd>
              </div>
            )}
            {company.originCountry && (
              <div>
                <dt>{t('company.country')}</dt>
                <dd>{f.region(company.originCountry)}</dd>
              </div>
            )}
            {company.parent && (
              <div>
                <dt>{t('company.parent')}</dt>
                <dd>
                  <Link href={'/company/' + company.parent.id} className="entity-link">
                    {company.parent.name}
                  </Link>
                </dd>
              </div>
            )}
          </dl>
        </div>
        <div className="company-actions">
          <FavoriteEntityButton kind={kind} id={company.id} name={company.name} />
          <a
            className="text-link"
            href={
              'https://www.themoviedb.org/' +
              (kind === 'COMPANY' ? 'company/' : 'network/') +
              company.id
            }
            target="_blank"
            rel="noreferrer"
          >
            TMDB <ExternalLink size={13} />
          </a>
          {company.homepage && /^https:\/\//.test(company.homepage) && (
            <a className="text-link" href={company.homepage} target="_blank" rel="noreferrer">
              {t('fact.website')} <ExternalLink size={13} />
            </a>
          )}
        </div>
      </header>
      {company.description && <p className="company-description">{company.description}</p>}
      {kind === 'COMPANY' && (
        <nav className="list-tabs" aria-label={company.name}>
          <button
            type="button"
            aria-current={tab === 'MOVIE' ? 'page' : undefined}
            onClick={() => setTab('MOVIE')}
          >
            {t('company.movies')}
          </button>
          <button
            type="button"
            aria-current={tab === 'TV' ? 'page' : undefined}
            onClick={() => setTab('TV')}
          >
            {t('company.shows')}
          </button>
        </nav>
      )}
      <ResultGrid key={tab} params={params} />
    </div>
  );
}
