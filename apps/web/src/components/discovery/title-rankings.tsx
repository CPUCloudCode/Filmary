'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ArrowRight, Eye, Film, Heart, Library, Star, Trophy, Tv, Users } from 'lucide-react';
import { Button } from '@filmary/ui';
import {
  titleRankingCategories,
  type TitleRankingCategory,
  type TitleRankingItem,
  type TitleRankingPage,
} from '@filmary/contracts';
import { api } from '@filmary/ui/api';
import { year } from '../../lib/format';
import { useScore } from '../../lib/score';
import { useI18n, type MessageKey } from '../../i18n';
import { PosterImage } from '../shared/media/media';
import { EmptyState, ErrorState } from '../shared/feedback/states';
import { mediaHref } from '../../lib/links';

export type RankingKind = 'members' | 'movies' | 'shows';

const categoryIcons: Record<TitleRankingCategory, typeof Eye> = {
  watched: Eye,
  score: Star,
  favorites: Heart,
  members: Library,
};

/** Switch between member, film and series rankings. */
export function RankingKinds({ active }: { active: RankingKind }) {
  const { t } = useI18n();
  const items: { kind: RankingKind; href: string; icon: typeof Eye; label: MessageKey }[] = [
    { kind: 'members', href: '/rankings', icon: Users, label: 'titleRankings.kindMembers' },
    {
      kind: 'movies',
      href: '/rankings?kind=movies',
      icon: Film,
      label: 'titleRankings.kindMovies',
    },
    { kind: 'shows', href: '/rankings?kind=shows', icon: Tv, label: 'titleRankings.kindShows' },
  ];
  return (
    <nav className="segmented rank-kinds" aria-label={t('titleRankings.kind')}>
      {items.map((item) => (
        <Link
          key={item.kind}
          href={item.href}
          aria-current={item.kind === active ? 'page' : undefined}
          scroll={false}
        >
          <item.icon size={15} aria-hidden="true" />
          {t(item.label)}
        </Link>
      ))}
    </nav>
  );
}

function medalClass(rank: number) {
  return rank <= 3 ? ' medal-' + rank : '';
}

function useTitleMetric() {
  const { t, tp, f } = useI18n();
  const score = useScore();
  /** Displayed value, raw value for the bar and a short context line per discipline. */
  return (item: TitleRankingItem, category: TitleRankingCategory) => {
    switch (category) {
      case 'watched':
        return {
          value: f.number(item.watchers),
          raw: item.watchers,
          context: tp('common.views', item.views),
        };
      case 'score':
        return {
          value: item.weightedScore !== null ? score.mean(item.weightedScore) : '–',
          raw: item.weightedScore ?? 0,
          context:
            (item.meanScore !== null
              ? t('titleRankings.mean', { value: score.mean(item.meanScore) }) + ' · '
              : '') + tp('titleRankings.ratings', item.ratings),
        };
      case 'favorites':
        return {
          value: f.number(item.favorites),
          raw: item.favorites,
          context: tp('titleRankings.members', item.watchers),
        };
      case 'members':
        return {
          value: f.number(item.members),
          raw: item.members,
          context: tp('titleRankings.members', item.watchers),
        };
    }
  };
}

const columnLabels: Record<TitleRankingCategory, MessageKey> = {
  watched: 'titleRankings.colWatched',
  score: 'titleRankings.colScore',
  favorites: 'titleRankings.colFavorites',
  members: 'titleRankings.colMembers',
};

function TitlePodium({
  items,
  category,
}: {
  items: TitleRankingItem[];
  category: TitleRankingCategory;
}) {
  const { t } = useI18n();
  const metric = useTitleMetric();
  return (
    <ol className="rank-podium title-podium" aria-label={t('rankings.podium')}>
      {items.map((item) => {
        const value = metric(item, category);
        return (
          <li key={item.media.id}>
            <Link href={mediaHref(item.media)} className={'podium-spot' + medalClass(item.rank)}>
              <span className="title-podium-poster">
                <PosterImage
                  path={item.media.posterPath}
                  title={item.media.title}
                  type={item.media.type}
                  size="w185"
                />
                <span className="podium-rank">
                  <span className="sr-only">{t('rankings.colRank')} </span>
                  {item.rank}
                </span>
              </span>
              <span className="podium-name">
                <strong>{item.media.title}</strong>
                <span>{year(item.media.releaseDate) ?? '–'}</span>
              </span>
              <span className="podium-value">
                <strong>{value.value}</strong>
                {value.context && <span>{value.context}</span>}
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

export function TitleRankings({
  kind,
  category,
  page,
  header,
}: {
  kind: 'movies' | 'shows';
  category: TitleRankingCategory;
  page: number;
  /** Page header, rendered with the freshness of the loaded data. */
  header: (freshness: string | null) => ReactNode;
}) {
  const { t, tp, f } = useI18n();
  const metric = useTitleMetric();
  const type = kind === 'movies' ? 'MOVIE' : 'TV';
  const query = useQuery({
    queryKey: ['title-rankings', type, category, page],
    staleTime: 300_000,
    queryFn: () =>
      api<TitleRankingPage>(
        '/rankings/titles?' + new URLSearchParams({ type, category, page: String(page) }),
      ),
  });
  const href = (nextCategory: TitleRankingCategory, nextPage = 1) => {
    const search = new URLSearchParams({ kind });
    if (nextCategory !== 'watched') search.set('category', nextCategory);
    if (nextPage > 1) search.set('page', String(nextPage));
    return '/rankings?' + search.toString();
  };
  const data = query.data;
  const items = data?.items ?? [];
  const podium = data?.page === 1 ? items.slice(0, 3) : [];
  const rest = items.slice(podium.length);
  const others = titleRankingCategories.filter((item) => item !== category);
  const max = Math.max(1, ...items.map((item) => metric(item, category).raw));
  const stamp = f.pattern({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const label = (cat: TitleRankingCategory) => t(('titleRankings.cat.' + cat) as MessageKey);
  const discover =
    (kind === 'movies' ? '/movies' : '/shows') +
    '?source=filmary' +
    (category === 'watched'
      ? '&sort=watched'
      : category === 'score'
        ? '&sort=rating'
        : category === 'favorites'
          ? '&sort=favorites'
          : '');
  return (
    <>
      {header(
        data?.updatedAt
          ? t('titleRankings.freshness', { date: stamp.format(new Date(data.updatedAt)) })
          : null,
      )}
      <div className="rank-filter">
        <RankingKinds active={kind} />
        <nav className="rank-tabs" aria-label={t('titleRankings.categories')}>
          {titleRankingCategories.map((cat) => {
            const Icon = categoryIcons[cat];
            return (
              <Link
                key={cat}
                href={href(cat)}
                className="rank-tab"
                aria-current={cat === category ? 'page' : undefined}
                scroll={false}
              >
                <Icon size={15} aria-hidden="true" />
                {label(cat)}
              </Link>
            );
          })}
        </nav>
        <p className="rank-hint">
          {t(('titleRankings.hint.' + category) as MessageKey)}
          {data && <span> · {tp('titleRankings.rankedCount', data.totalRanked)}</span>}
        </p>
      </div>

      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !data ? (
        <div className="skeleton stats-skeleton-chart" />
      ) : items.length === 0 ? (
        <EmptyState icon={Trophy} title={t('titleRankings.emptyTitle')}>
          <p>{t('titleRankings.emptyText')}</p>
        </EmptyState>
      ) : (
        <>
          {podium.length > 0 && <TitlePodium items={podium} category={category} />}
          {rest.length > 0 && (
            <div className="panel rank-table-panel">
              <table className="rank-table title-rank-table">
                <thead>
                  <tr>
                    <th scope="col" className="col-rank">
                      {t('rankings.colRank')}
                    </th>
                    <th scope="col">{t('titleRankings.colTitle')}</th>
                    <th scope="col" className="col-primary">
                      {t(columnLabels[category])}
                    </th>
                    {others.map((cat) => (
                      <th key={cat} scope="col" className="col-num col-extra">
                        {t(columnLabels[cat])}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rest.map((item) => {
                    const primary = metric(item, category);
                    return (
                      <tr key={item.media.id}>
                        <td className="col-rank">
                          <span className={'rank-num' + medalClass(item.rank)}>{item.rank}</span>
                        </td>
                        <td>
                          <Link href={mediaHref(item.media)} className="rank-user rank-title">
                            <span className="rank-title-poster">
                              <PosterImage
                                path={item.media.posterPath}
                                title={item.media.title}
                                type={item.media.type}
                                size="w92"
                              />
                            </span>
                            <span>
                              <strong>{item.media.title}</strong>
                              <span>{year(item.media.releaseDate) ?? '–'}</span>
                            </span>
                          </Link>
                        </td>
                        <td className="col-primary">
                          <span className="rank-primary">
                            <strong>{primary.value}</strong>
                            <span className="rank-meter" aria-hidden="true">
                              <span style={{ width: (primary.raw / max) * 100 + '%' }} />
                            </span>
                          </span>
                        </td>
                        {others.map((cat) => (
                          <td key={cat} className="col-num col-extra">
                            {metric(item, cat).value}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {data.totalPages > 1 && (
            <nav className="pagination" aria-label={t('common.pages')}>
              {page > 1 ? (
                <Button asChild variant="secondary" size="sm">
                  <Link href={href(category, page - 1)}>{t('common.back')}</Link>
                </Button>
              ) : (
                <Button variant="secondary" size="sm" disabled>
                  {t('common.back')}
                </Button>
              )}
              <span>{t('common.pageOf', { page: data.page, total: data.totalPages })}</span>
              {page < data.totalPages ? (
                <Button asChild variant="secondary" size="sm">
                  <Link href={href(category, page + 1)}>{t('common.next')}</Link>
                </Button>
              ) : (
                <Button variant="secondary" size="sm" disabled>
                  {t('common.next')}
                </Button>
              )}
            </nav>
          )}
          <p className="title-rank-discover">
            <Link href={discover} className="section-link">
              {t('titleRankings.discover')} <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </p>
        </>
      )}
      <p className="caption">{t('titleRankings.footnote')}</p>
    </>
  );
}
