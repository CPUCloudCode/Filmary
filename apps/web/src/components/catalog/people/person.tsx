'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ExternalLink, Film, Tv, UserRound } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import type { ExternalCredit, PersonDetail } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { ageOn, scoreTone, tmdbImage, year } from '../../../lib/format';
import { useI18n } from '../../../i18n';
import { MediaGrid } from '../../shared/media/media';
import { FavoriteEntityButton } from './people';
import { ErrorState } from '../../shared/feedback/states';
import { ForumDiscussions } from '../../community/forum-discussions';
import { PersonTaleShelfFacts } from '../../support/taleshelf-facts';
import { PersonRatings, usePersonRatings } from './person-ratings';
import { PersonInsights } from './person-insights';

type Filter = 'all' | 'cast' | 'crew';
function creditHref(credit: ExternalCredit) {
  return '/open/' + credit.type.toLowerCase() + '/' + credit.tmdbId;
}
function Filmography({ person }: { person: PersonDetail }) {
  const { t, tp, typeLabel } = useI18n();
  const [filter, setFilter] = useState<Filter>(
    person.department === 'Acting' || !person.department ? 'cast' : 'all',
  );
  const [expanded, setExpanded] = useState(false);
  const rows = useMemo(() => {
    const source =
      filter === 'cast'
        ? person.cast
        : filter === 'crew'
          ? person.crew
          : [...person.cast, ...person.crew];
    // Undated (announced) titles first, then newest to oldest.
    return [...source].sort((a, b) => (b.date ?? '9999').localeCompare(a.date ?? '9999'));
  }, [person, filter]);
  const visible = expanded ? rows : rows.slice(0, 50);
  const filters: { id: Filter; label: string; count: number }[] = [
    { id: 'all', label: t('person.filterAll'), count: person.cast.length + person.crew.length },
    { id: 'cast', label: t('person.filterCast'), count: person.cast.length },
    { id: 'crew', label: t('person.filterCrew'), count: person.crew.length },
  ];
  return (
    <section className="detail-section" aria-labelledby="filmography-title">
      <div className="section-head">
        <h2 id="filmography-title">{t('person.filmography')}</h2>
      </div>
      <div className="list-tabs" role="group" aria-label={t('person.filmography')}>
        {filters
          .filter((item) => item.count > 0 || item.id === 'all')
          .map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={filter === item.id ? 'page' : undefined}
              onClick={() => {
                setFilter(item.id);
                setExpanded(false);
              }}
            >
              {item.label} <span className="count">{item.count}</span>
            </button>
          ))}
      </div>
      <table className="lib-table credits-table">
        <thead>
          <tr>
            <th scope="col" className="col-year">
              {t('person.colYear')}
            </th>
            <th scope="col" colSpan={2}>
              {t('person.colTitle')}
            </th>
            <th scope="col" className="col-score">
              {t('person.colScore')}
            </th>
          </tr>
        </thead>
        <tbody>
          {visible.map((credit, index) => {
            const poster = tmdbImage(credit.posterPath, 'w92');
            return (
              <tr key={credit.type + credit.tmdbId + credit.role + index}>
                <td className="col-year">
                  {year(credit.date) ?? <span className="muted">{t('person.upcoming')}</span>}
                </td>
                <td className="col-cover">
                  <Link
                    href={creditHref(credit)}
                    className="lib-cover"
                    tabIndex={-1}
                    aria-hidden="true"
                  >
                    {poster ? (
                      <img src={poster} alt="" loading="lazy" />
                    ) : (
                      <span className="poster-fallback">
                        {credit.type === 'MOVIE' ? <Film size={14} /> : <Tv size={14} />}
                      </span>
                    )}
                  </Link>
                </td>
                <td className="col-title">
                  <Link href={creditHref(credit)} className="lib-title">
                    {credit.title}
                  </Link>
                  <span className="lib-meta">
                    {typeLabel(credit.type)}
                    {credit.role ? ' · ' + credit.role : ''}
                    {credit.episodes ? ' · ' + tp('common.episodes', credit.episodes) : ''}
                  </span>
                </td>
                <td className={'col-score score-' + scoreTone(credit.communityRating)}>
                  {credit.communityRating !== null ? (
                    credit.communityRating + '%'
                  ) : (
                    <span className="muted">–</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length > visible.length && (
        <div className="load-more">
          <Button variant="secondary" onClick={() => setExpanded(true)}>
            {t('person.showMore', { count: rows.length })}
          </Button>
        </div>
      )}
    </section>
  );
}
type PersonTab = 'overview' | 'stats' | 'ratings' | 'discussion';
const personTabs: PersonTab[] = ['overview', 'stats', 'ratings', 'discussion'];
export function PersonPage({ id }: { id: string }) {
  const { t, f, department } = useI18n();
  const [bioOpen, setBioOpen] = useState(false);
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const query = useQuery({
    queryKey: ['person', id],
    queryFn: () => api<PersonDetail>('/people/' + id),
  });
  const ratings = usePersonRatings(Number(id));
  const requested = params.get('tab') as PersonTab | null;
  const tab: PersonTab = requested && personTabs.includes(requested) ? requested : 'overview';
  const setTab = (value: PersonTab) =>
    router.replace(path + (value === 'overview' ? '' : '?tab=' + value), { scroll: false });
  if (query.isPending)
    return (
      <div className="container page" aria-busy="true">
        <div className="person-header">
          <div className="skeleton person-photo" />
          <div className="skeleton skeleton-block" />
        </div>
      </div>
    );
  if (query.error)
    return (
      <div className="container page">
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  const person = query.data;
  const photo = tmdbImage(person.profilePath, 'h632');
  const backdrop = person.knownForMedia.find((item) => item.backdropPath)?.backdropPath;
  return (
    <article className="detail person">
      <div className="detail-banner person-banner">
        {backdrop && <img src={tmdbImage(backdrop, 'w1280')!} alt="" />}
        <div className="detail-banner-shade" />
      </div>
      <div className="container detail-header">
        <div className="detail-cover">
          <div className="detail-poster">
            {photo ? (
              <img src={photo} alt="" />
            ) : (
              <span className="poster-fallback">
                <UserRound size={36} />
              </span>
            )}
          </div>
          <div className="detail-actions single">
            <FavoriteEntityButton kind="PERSON" id={person.id} name={person.name} />
          </div>
          <aside className="detail-facts person-facts" aria-label={t('detail.data')}>
            <PersonTaleShelfFacts stats={ratings.data} />
            <dl>
              <div className="fact">
                <dt>{t('person.department')}</dt>
                <dd>{department(person.department) ?? '–'}</dd>
              </div>
              {person.birthday && (
                <div className="fact">
                  <dt>{t('person.born')}</dt>
                  <dd>{f.date(person.birthday)}</dd>
                </div>
              )}
              {person.deathday && (
                <div className="fact">
                  <dt>{t('person.died')}</dt>
                  <dd>{f.date(person.deathday)}</dd>
                </div>
              )}
              {person.placeOfBirth && (
                <div className="fact">
                  <dt>{t('person.birthplace')}</dt>
                  <dd>{person.placeOfBirth}</dd>
                </div>
              )}
              {person.alsoKnownAs.length > 0 && (
                <div className="fact">
                  <dt>{t('person.alsoKnown')}</dt>
                  <dd>{person.alsoKnownAs.slice(0, 4).join(', ')}</dd>
                </div>
              )}
            </dl>
            <div className="fact-links">
              <a
                href={'https://www.themoviedb.org/person/' + person.id}
                target="_blank"
                rel="noreferrer"
              >
                TMDB <ExternalLink size={13} />
              </a>
              {person.imdbId && (
                <a
                  href={'https://www.imdb.com/name/' + person.imdbId}
                  target="_blank"
                  rel="noreferrer"
                >
                  IMDb <ExternalLink size={13} />
                </a>
              )}
              {person.instagram && /^[A-Za-z0-9._]+$/.test(person.instagram) && (
                <a
                  href={'https://www.instagram.com/' + person.instagram}
                  target="_blank"
                  rel="noreferrer"
                >
                  Instagram <ExternalLink size={13} />
                </a>
              )}
              {person.homepage && /^https:\/\//.test(person.homepage) && (
                <a href={person.homepage} target="_blank" rel="noreferrer">
                  {t('fact.website')} <ExternalLink size={13} />
                </a>
              )}
            </div>
          </aside>
        </div>
        <div className="detail-intro">
          <p className="detail-kicker">{department(person.department)}</p>
          <h1>{person.name}</h1>
          {person.birthday && (
            <p className="detail-original">
              {f.date(person.birthday)}
              {' · '}
              {t('person.age', { age: ageOn(person.birthday, person.deathday) })}
              {person.deathday ? ' · † ' + f.date(person.deathday) : ''}
            </p>
          )}
        </div>
        <div className="detail-summary">
          <dl className="person-stats">
            <div>
              <dt>{t('person.credits')}</dt>
              <dd>{f.number(person.stats.credits)}</dd>
            </div>
            <div>
              <dt>{t('common.movies')}</dt>
              <dd>{f.number(person.stats.movies)}</dd>
            </div>
            <div>
              <dt>{t('common.shows')}</dt>
              <dd>{f.number(person.stats.shows)}</dd>
            </div>
            {person.stats.firstYear && (
              <div>
                <dt>{t('person.since')}</dt>
                <dd>{person.stats.firstYear}</dd>
              </div>
            )}
            {person.stats.meanRating !== null && (
              <div>
                <dt>{t('person.meanRating')}</dt>
                <dd className={'score-' + scoreTone(person.stats.meanRating)}>
                  {person.stats.meanRating}%
                </dd>
              </div>
            )}
          </dl>
          <div className={'detail-overview' + (bioOpen ? ' is-open' : '')}>
            <p>{person.biography || t('person.noBio')}</p>
          </div>
          {person.biography.length > 420 && (
            <button
              type="button"
              className="text-button"
              onClick={() => setBioOpen(!bioOpen)}
              aria-expanded={bioOpen}
            >
              {bioOpen ? t('detail.less') : t('detail.more')}
            </button>
          )}
        </div>
        <div className="person-main">
          <nav className="detail-tabs person-tabs" aria-label={t('detail.areas')}>
            {personTabs.map((item) => (
              <button
                key={item}
                type="button"
                aria-current={tab === item ? 'page' : undefined}
                onClick={() => setTab(item)}
              >
                {t(
                  item === 'overview'
                    ? 'px.tabOverview'
                    : item === 'stats'
                      ? 'px.tabStats'
                      : item === 'ratings'
                        ? 'px.tabRatings'
                        : 'px.tabDiscussion',
                )}
              </button>
            ))}
          </nav>
          <div className="detail-content">
            {tab === 'overview' && (
              <>
                {person.knownForMedia.length > 0 && (
                  <section className="detail-section" aria-labelledby="known-title">
                    <h2 id="known-title">{t('person.knownFor')}</h2>
                    <MediaGrid items={person.knownForMedia.slice(0, 12)} />
                  </section>
                )}
                <Filmography person={person} />
              </>
            )}
            {tab === 'stats' && <PersonInsights person={person} />}
            {tab === 'ratings' && <PersonRatings personId={person.id} name={person.name} />}
            {tab === 'discussion' && <ForumDiscussions person={String(person.id)} />}
          </div>
        </div>
      </div>
    </article>
  );
}
