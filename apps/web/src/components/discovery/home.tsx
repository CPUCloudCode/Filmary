'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ArrowRight, BookOpen, Check, Film, Plus, Sparkles, Tv, Users } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import type { AiringItem, ContinueItem, Discovery, LibraryStats } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { episodeCode, tmdbImage } from '../../lib/format';
import { loginHref, useActions, useYearReviewWindow } from '../../lib/hooks';
import { useScore } from '../../lib/score';
import { ActivityFeed } from '../profile/activity';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { MediaGrid, PosterImage, Section, SkeletonGrid } from '../shared/media/media';
import { ErrorState, NotConfigured } from '../shared/feedback/states';
import { useToast } from '../shared/feedback/toast';
import { WatchTonight } from '../planning/watch-tools';
import { ViewingRoutes } from '../planning/viewing-routes';
import { ComebackPanel } from '../planning/comeback';
import { YearStoryPromo } from '../profile/year-review/year-story';
import { OwnProviderBadge } from '../planning/streaming';
import { HomeRecommendations } from './recommendations';
import { HomeForYou } from './for-you';
import { OnboardingCard } from '../onboarding/onboarding-card';
import { UpcomingParties } from '../parties/parties';
import { mediaHref } from '../../lib/links';
import { HomeBooks } from '../books/books';
import { HomeLists } from '../lists/home-lists';

function CatalogRow({
  title,
  type,
  list,
  href,
}: {
  title: string;
  type: 'MOVIE' | 'TV';
  list: string;
  href: string;
}) {
  const query = useQuery({
    queryKey: ['catalog', type, list, 1],
    queryFn: () => api<Discovery>('/catalog?' + new URLSearchParams({ type, list, page: '1' })),
  });
  return (
    <Section title={title} href={href}>
      {query.isPending ? (
        <SkeletonGrid count={6} variant="row" />
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data.configured ? (
        <NotConfigured />
      ) : (
        <MediaGrid items={query.data.items.slice(0, 6)} variant="row" />
      )}
    </Section>
  );
}
type Scope = 'following' | 'global' | 'mine';
function readScope(): Scope {
  try {
    const value = localStorage.getItem('taleshelf-feed');
    return value === 'global' || value === 'mine' ? value : 'following';
  } catch {
    return 'following';
  }
}
function Feed() {
  const { t } = useI18n();
  const { session } = useSession();
  const [scope, setScope] = useState<Scope>('following');
  useEffect(() => setScope(readScope()), []);
  function change(value: Scope) {
    setScope(value);
    try {
      localStorage.setItem('taleshelf-feed', value);
    } catch {
      /* Remembered per browser only. */
    }
  }
  const scopes: { id: Scope; key: MessageKey }[] = [
    { id: 'following', key: 'activity.following' },
    { id: 'global', key: 'activity.global' },
    { id: 'mine', key: 'activity.mine' },
  ];
  return (
    <section className="home-feed" aria-labelledby="feed-title">
      <header className="section-head">
        <h2 id="feed-title">{t('panel.activity')}</h2>
        <div className="segmented" role="group" aria-label={t('activity.scope')}>
          {scopes.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={scope === item.id}
              onClick={() => change(item.id)}
            >
              {t(item.key)}
            </button>
          ))}
        </div>
      </header>
      <ActivityFeed
        source={'/activity?scope=' + scope}
        queryKey={['feed', scope, session.user?.id]}
        empty={
          scope === 'following' ? (
            <>
              <p>{t('activity.emptyFollowing')}</p>
              <div className="button-row">
                <Button asChild size="sm" variant="secondary">
                  <Link href="/search?type=user">
                    <Users size={15} /> {t('social.find')}
                  </Link>
                </Button>
                <Button size="sm" variant="ghost" onClick={() => change('global')}>
                  {t('activity.showGlobal')}
                </Button>
              </div>
            </>
          ) : scope === 'global' ? (
            <p>{t('activity.emptyGlobal')}</p>
          ) : (
            <p>{t('activity.emptyMine')}</p>
          )
        }
      />
    </section>
  );
}
function Airing() {
  const { t, tp, f, error } = useI18n();
  const { session } = useSession();
  const actions = useActions();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['airing', session.user?.id],
    staleTime: 600000,
    queryFn: () => api<AiringItem[]>('/tracking/airing'),
  });
  // Marks the own next aired episode; the list reloads and offers "+1" again while one is out.
  async function next(item: AiringItem) {
    setBusy(item.media.id);
    try {
      const state = await actions.next(item.media.id);
      const last = state.events[0]?.episode;
      toast(
        last
          ? t('toast.episodeSeen', {
              title: item.media.title,
              code: episodeCode(last.season, last.number),
            })
          : t('toast.updated', { title: item.media.title }),
      );
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(null);
    }
  }
  return (
    <section className="panel" aria-labelledby="airing-title">
      <div className="panel-head">
        <h2 id="airing-title">{t('home.airing')}</h2>
        <Link href="/calendar" className="section-link">
          {t('nav.calendar')}
        </Link>
      </div>
      {query.isPending ? (
        <div className="poster-tiles">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="poster-tile skeleton" />
          ))}
        </div>
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.length === 0 ? (
        <p className="muted small">{t('home.airingEmpty')}</p>
      ) : (
        <ul className="poster-tiles">
          {query.data.slice(0, 8).map((item, index) => {
            const behind = item.behind ?? 0;
            const { watched, total } = item.progress;
            const percent = total ? Math.min(100, (watched / total) * 100) : 0;
            const upcoming = t('home.nextAiring', {
              code: episodeCode(item.episode.season, item.episode.number),
              when: f.relativeDay(item.episode.airDate!),
            });
            return (
              <li
                key={item.media.id}
                // Tiles on the right open their info card to the left.
                className={'progress-tile airing-tile' + (index % 4 >= 2 ? ' opens-left' : '')}
              >
                <Link
                  href={mediaHref(item.media)}
                  className={'poster-tile' + (behind ? ' is-behind' : '')}
                >
                  <PosterImage
                    path={item.media.posterPath}
                    title={item.media.title}
                    type="TV"
                    size="w185"
                  />
                  {behind > 0 && (
                    <span className="airing-behind" aria-hidden="true">
                      <span className="airing-behind-text">
                        {t('home.behindShort', { count: behind })}
                      </span>
                      <span className="airing-behind-count">{behind}</span>
                    </span>
                  )}
                  <span className="poster-tile-info">
                    <strong>{'E' + item.episode.number}</strong>
                    <span>{f.relativeDay(item.episode.airDate!)}</span>
                  </span>
                  {total !== null && (
                    <span className="poster-tile-bar" aria-hidden="true">
                      <span style={{ width: percent + '%' }} />
                    </span>
                  )}
                  <span className="sr-only">
                    {item.media.title}: {upcoming}
                    {' · '}
                    {behind ? tp('home.behindCount', behind) : t('home.caughtUp')}
                  </span>
                </Link>
                {/* Pointer devices: details next to the tile; the link text says the same. */}
                <div className="airing-card" aria-hidden="true">
                  <strong>{item.media.title}</strong>
                  <span className={behind ? 'is-behind' : 'is-current'}>
                    {behind ? tp('home.behindCount', behind) : t('home.caughtUp')}
                  </span>
                  {total !== null && (
                    <span className="airing-card-progress">
                      {t('home.progressOf', { watched, total })}
                      <span>
                        <span style={{ width: percent + '%' }} />
                      </span>
                    </span>
                  )}
                  <span className="muted">{upcoming}</span>
                </div>
                {item.nextUp && (
                  <button
                    type="button"
                    className="tile-plus"
                    onClick={() => void next(item)}
                    disabled={busy === item.media.id}
                    aria-label={t('home.plusOneAria', { title: item.media.title })}
                    title={episodeCode(item.nextUp.season, item.nextUp.number)}
                  >
                    <Plus size={14} strokeWidth={2.8} />1
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {query.data && query.data.length > 0 && <p className="caption">{t('home.airingNote')}</p>}
    </section>
  );
}
function InProgress({ type }: { type: 'MOVIE' | 'TV' }) {
  const { t, error } = useI18n();
  const { session } = useSession();
  const actions = useActions();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['continue', session.user?.id, type],
    queryFn: () => api<ContinueItem[]>('/tracking/continue?type=' + type),
  });
  const titleId = 'progress-title-' + type.toLowerCase();
  async function next(item: ContinueItem) {
    setBusy(item.entry.mediaId);
    try {
      const state = await actions.next(item.entry.mediaId);
      const last = state.events[0]?.episode;
      toast(
        last
          ? t('toast.episodeSeen', {
              title: item.entry.media.title,
              code: episodeCode(last.season, last.number),
            })
          : t('toast.updated', { title: item.entry.media.title }),
      );
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(null);
    }
  }
  return (
    <section className="panel" aria-labelledby={titleId}>
      <div className="panel-head">
        <h2 id={titleId}>{t(type === 'TV' ? 'home.showsInProgress' : 'home.moviesInProgress')}</h2>
        <Link href={'/library?status=WATCHING&type=' + type} className="section-link">
          {t('common.showAll')}
        </Link>
      </div>
      {query.isPending ? (
        <div className="poster-tiles">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="poster-tile skeleton" />
          ))}
        </div>
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.length === 0 ? (
        <div className="inline-empty">
          {type === 'TV' ? <Tv size={18} /> : <Film size={18} />}
          <p>{t(type === 'TV' ? 'home.noContinue' : 'home.noMoviesInProgress')}</p>
        </div>
      ) : (
        <ul className="poster-tiles">
          {query.data.map((item) => {
            const { watched, total } = item.progress;
            const percent = total ? Math.min(100, (watched / total) * 100) : 0;
            const done = total !== null && watched >= total && !item.nextEpisode;
            const media = item.entry.media;
            return (
              <li key={item.entry.id} className="progress-tile">
                <Link href={mediaHref(media)} className="poster-tile" title={media.title}>
                  <PosterImage
                    path={media.posterPath}
                    title={media.title}
                    type={media.type}
                    size="w185"
                  />
                  <OwnProviderBadge providers={item.streaming} />
                  {type === 'TV' && (
                    <>
                      <span className="poster-tile-info">
                        <strong>
                          {watched}/{total ?? '?'}
                        </strong>
                        {item.nextEpisode && (
                          <span>
                            {episodeCode(item.nextEpisode.season, item.nextEpisode.number)}
                          </span>
                        )}
                      </span>
                      <span className="poster-tile-bar" aria-hidden="true">
                        <span style={{ width: percent + '%' }} />
                      </span>
                    </>
                  )}
                  <span className="sr-only">
                    {media.title}
                    {type === 'TV' ? ': ' + watched + '/' + (total ?? '?') : ''}
                  </span>
                </Link>
                {type === 'TV' && !done && (
                  <button
                    type="button"
                    className="tile-plus"
                    onClick={() => void next(item)}
                    disabled={busy === item.entry.mediaId}
                    aria-label={t('home.plusOneAria', { title: media.title })}
                  >
                    <Plus size={14} strokeWidth={2.8} />1
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
function Numbers() {
  const { t, f } = useI18n();
  const { session } = useSession();
  const score = useScore();
  const stats = useQuery({
    queryKey: ['library-stats', session.user?.id],
    queryFn: () => api<LibraryStats>('/library/stats'),
  });
  return (
    <section className="panel" aria-labelledby="numbers-title">
      <div className="panel-head">
        <h2 id="numbers-title">{t('home.yourNumbers')}</h2>
        <Link href={'/u/' + session.user!.username + '/stats'} className="section-link">
          {t('nav.stats')}
        </Link>
      </div>
      {stats.data ? (
        <div className="numbers-split">
          {(['TV', 'MOVIE'] as const).map((type) => {
            const item = stats.data.byType[type];
            return (
              <dl key={type} className="mini-stats">
                <div className="mini-stats-head">
                  {type === 'TV' ? <Tv size={14} /> : <Film size={14} />}
                  {type === 'TV' ? t('common.shows') : t('common.movies')}
                </div>
                <div>
                  <dt>{type === 'TV' ? t('summary.episodes') : t('summary.seen')}</dt>
                  <dd>{f.number(item.unique)}</dd>
                </div>
                <div>
                  <dt>{t('summary.days')}</dt>
                  <dd>{f.number(item.minutes / 1440, 1)}</dd>
                </div>
                <div>
                  <dt>{t('summary.mean')}</dt>
                  <dd>{score.mean(item.meanScore)}</dd>
                </div>
              </dl>
            );
          })}
        </div>
      ) : (
        <div className="skeleton skeleton-block" />
      )}
      <YearTeaser />
    </section>
  );
}
/** In December, while the year in review is open, it gets a teaser on the home page. */
function YearTeaser() {
  const { t } = useI18n();
  const yearWindow = useYearReviewWindow().data;
  if (!yearWindow?.open) return null;
  const year = yearWindow.year;
  return (
    <Link href="/year" className="year-teaser">
      <Sparkles size={16} aria-hidden="true" />
      <span>
        <strong>{t('year.teaser', { year })}</strong>
        <small>{t('year.teaserText')}</small>
      </span>
      <ArrowRight size={15} aria-hidden="true" />
    </Link>
  );
}
function Personal() {
  const { t } = useI18n();
  return (
    <div className="home-personal">
      <OnboardingCard />
      <YearStoryPromo />
      <WatchTonight />
      <ViewingRoutes />
      <HomeLists />
      <div className="home-layout">
        <div className="home-main">
          <Feed />
        </div>
        <aside className="home-aside" aria-label={t('home.overview')}>
          <UpcomingParties />
          <HomeRecommendations />
          <Airing />
          <InProgress type="TV" />
          <ComebackPanel />
          <InProgress type="MOVIE" />
          <Numbers />
        </aside>
      </div>
      <HomeForYou />
      <CatalogRow
        title={t('home.trendingMovies')}
        type="MOVIE"
        list="trending"
        href="/movies?list=trending"
      />
      <CatalogRow
        title={t('home.trendingShows')}
        type="TV"
        list="trending"
        href="/shows?list=trending"
      />
      <HomeBooks />
    </div>
  );
}
/** Tilted wall of trending posters behind the welcome copy; purely decorative. */
function HeroPosters() {
  const query = useQuery({
    queryKey: ['catalog', 'MOVIE', 'trending', 1],
    staleTime: 600000,
    queryFn: () => api<Discovery>('/catalog?type=MOVIE&list=trending&page=1'),
  });
  const posters = (query.data?.items ?? []).filter((item) => item.posterPath).slice(0, 16);
  if (posters.length < 8) return <div className="hero-posters is-empty" aria-hidden="true" />;
  const columns = [0, 1, 2, 3].map((column) => posters.filter((_, index) => index % 4 === column));
  return (
    <div className="hero-posters" aria-hidden="true">
      {columns.map((items, column) => (
        <div key={column} className="hero-poster-column">
          {items.map((item) => (
            <img key={item.id} src={tmdbImage(item.posterPath, 'w342')!} alt="" />
          ))}
        </div>
      ))}
    </div>
  );
}
function Welcome() {
  const { t } = useI18n();
  const points: { icon: typeof Check; title: MessageKey; text: MessageKey }[] = [
    { icon: Check, title: 'welcome.p1Title', text: 'welcome.p1Text' },
    { icon: Tv, title: 'welcome.p2Title', text: 'welcome.p2Text' },
    { icon: BookOpen, title: 'welcome.p3Title', text: 'welcome.p3Text' },
  ];
  return (
    <section className="hero" aria-labelledby="welcome-title">
      <HeroPosters />
      <div className="container hero-inner">
        <div className="hero-copy">
          <h1 id="welcome-title">{t('welcome.title')}</h1>
          <p className="hero-text">{t('welcome.text')}</p>
          <div className="button-row">
            <Button asChild size="lg">
              <a href={loginHref('/', true)}>
                {t('welcome.cta')} <ArrowRight size={16} />
              </a>
            </Button>
            <Button asChild variant="secondary" size="lg">
              <Link href="/movies">{t('welcome.catalog')}</Link>
            </Button>
          </div>
        </div>
        <ul className="hero-points">
          {points.map((point) => (
            <li key={point.title}>
              <span className="hero-point-icon">
                <point.icon size={17} aria-hidden="true" />
              </span>
              <span>
                <strong>{t(point.title)}</strong> {t(point.text)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
export function Home() {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const legacyQuery = params.get('q');
  useEffect(() => {
    if (legacyQuery) router.replace('/search?q=' + encodeURIComponent(legacyQuery));
  }, [legacyQuery, router]);
  return (
    <>
      {!session.user && !loading && <Welcome />}
      <div className="container page">
        {session.user ? (
          <>
            <h1 className="greeting">{t('home.greeting', { name: session.user.displayName })}</h1>
            <Personal />
          </>
        ) : (
          <>
            <CatalogRow
              title={t('home.trendingMovies')}
              type="MOVIE"
              list="trending"
              href="/movies?list=trending"
            />
            <CatalogRow
              title={t('home.trendingShows')}
              type="TV"
              list="trending"
              href="/shows?list=trending"
            />
            <HomeBooks />
            <HomeLists />
            <CatalogRow
              title={t('home.nowPlaying')}
              type="MOVIE"
              list="now_playing"
              href="/movies?list=now_playing"
            />
            <CatalogRow
              title={t('home.topShows')}
              type="TV"
              list="top_rated"
              href="/shows?list=top_rated"
            />
            <p className="attribution">{t('home.attribution')}</p>
          </>
        )}
      </div>
    </>
  );
}
