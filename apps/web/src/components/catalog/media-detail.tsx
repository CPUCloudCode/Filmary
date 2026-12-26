'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Fragment, useState, type ReactNode } from 'react';
import {
  CalendarCheck,
  ChevronDown,
  ExternalLink,
  EyeOff,
  Heart,
  Loader2,
  Pencil,
  Play,
  Plus,
} from 'lucide-react';
import { Button } from '@taleshelf/ui';
import type {
  EntityRef,
  MediaDetail as Detail,
  TrackingState,
  Video,
  WatchProvider,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import {
  communityPercent,
  episodeCode,
  scoreTone,
  statusTone,
  tmdbImage,
  todayIso,
  year,
} from '../../lib/format';
import { loginHref, useActions, useLibraryIndex } from '../../lib/hooks';
import { useMediaPending } from '../../lib/pending';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { useEditor } from '../library/editor/list-editor';
import { MediaGrid, PosterImage, StatusMenu } from '../shared/media/media';
import { CompanyLink, CreditCard, PersonLink } from './people/people';
import { Seasons } from './seasons';
import { EpisodeGrid, RatingsPanel } from '../library/editor/ratings';
import { MediaTaleshelfFacts } from '../support/taleshelf-facts';
import { EmptyState, ErrorState } from '../shared/feedback/states';
import { VideoDialog, VideoGallery } from '../shared/media/video';
import { useToast } from '../shared/feedback/toast';
import { useConfirm } from '../shared/feedback/confirm';
import { viewingDay } from '../library/editor/movie-watches';
import { MediaNetwork, MediaReviews } from '../reviews/reviews';
import { ForumDiscussions } from '../community/forum-discussions';
import { MediaCommunities } from '../community/community-extras';
import { ShareButton } from '../discovery/share';
import { TitleSocial } from '../discovery/recommendations';
import { PartyPlanner, TitleParties } from '../parties/parties';
import {
  FriendsStreaming,
  OwnStreamingNotice,
  StreamingCountry,
  useStreaming,
} from '../planning/streaming';
import { BlindRatingNotice, TheoryCapsules } from '../planning/watch-tools';
import { ComebackCard } from '../planning/comeback';
import { mediaHref, useCanonicalPath } from '../../lib/links';
import { TitleLists } from '../lists/title-lists';
import { PassingRoutes, TitleRoutes } from '../routes/title-routes';
import { MediaSourcesTab, SourceTeaser } from './media-sources';
import {
  DistributionSection,
  FactTags,
  PeopleSection,
  RelationsSection,
  ReviewTeasers,
  ScoreFacts,
  useViewBeacon,
} from './media-overview';

type Tab =
  'overview' | 'episodes' | 'capsules' | 'ratings' | 'cast' | 'similar' | 'reviews' | 'source';
function Fact({ label, children }: { label: string; children: ReactNode }) {
  if (
    children === null ||
    children === undefined ||
    children === '' ||
    (Array.isArray(children) && !children.length)
  )
    return null;
  return (
    <div className="fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
function joinNodes(nodes: ReactNode[]) {
  return nodes.map((node, index) => (
    <Fragment key={index}>
      {index > 0 && ', '}
      {node}
    </Fragment>
  ));
}
function People({ items }: { items: EntityRef[] }) {
  return items.length ? (
    <>{joinNodes(items.map((item) => <PersonLink key={item.id} person={item} />))}</>
  ) : null;
}
function Companies({ items, kind }: { items: EntityRef[]; kind: 'COMPANY' | 'NETWORK' }) {
  return items.length ? (
    <>{joinNodes(items.map((item) => <CompanyLink key={item.id} entity={item} kind={kind} />))}</>
  ) : null;
}
function ProviderGroup({
  title,
  items,
  own,
}: {
  title: string;
  items: WatchProvider[];
  /** Own active subscriptions are highlighted (flat-rate/free groups only). */
  own?: ReadonlySet<number>;
}) {
  const { t } = useI18n();
  if (!items.length) return null;
  return (
    <div className="provider-group">
      <h3>{title}</h3>
      <ul>
        {items.slice(0, 8).map((item) => (
          <li
            key={item.id}
            title={own?.has(item.id) ? item.name + ' · ' + t('streaming.yours') : item.name}
            className={own?.has(item.id) ? 'is-own' : undefined}
          >
            {item.logoPath ? (
              <img
                src={tmdbImage(item.logoPath, 'w92')!}
                alt={item.name}
                width={40}
                height={40}
                loading="lazy"
              />
            ) : (
              <span>{item.name}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
function DetailSkeleton() {
  const { t } = useI18n();
  return (
    <div className="detail" aria-busy="true">
      <div className="detail-banner skeleton" />
      <div className="container detail-header">
        <div className="detail-cover">
          <div className="skeleton poster-skeleton" />
        </div>
        <div className="detail-intro">
          <div className="skeleton skeleton-line" style={{ width: '40%', height: 34 }} />
          <div className="skeleton skeleton-block" />
        </div>
      </div>
      <p className="sr-only" role="status">
        {t('detail.loading')}
      </p>
    </div>
  );
}
function ListActions({ media, tracking }: { media: Detail; tracking: TrackingState | undefined }) {
  const { t, status: statusLabel, error } = useI18n();
  const { session } = useSession();
  const { map } = useLibraryIndex();
  const editor = useEditor();
  const actions = useActions();
  const toast = useToast();
  const confirm = useConfirm();
  const [running, setRunning] = useState(false);
  // Also busy while a save started elsewhere (status menu, editor) is still running.
  const pending = useMediaPending(media.id);
  const busy = running || pending;
  const entry = map.get(media.id);
  if (!session.user)
    return (
      <Button asChild className="detail-primary">
        <a href={loginHref(mediaHref(media))}>
          <Plus size={16} /> {t('detail.loginSave')}
        </a>
      </Button>
    );
  async function run(task: () => Promise<unknown>, message: string) {
    setRunning(true);
    try {
      await task();
      toast(message);
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setRunning(false);
    }
  }
  /**
   * "Seen today" on a film that already has viewings is a rewatch: a further viewing. A second one
   * on the same day is asked for first, so a double click does not count the film twice.
   */
  const views = tracking?.watchCount ?? 0;
  async function watchedToday() {
    const today = todayIso();
    const sameDay = tracking?.events.some(
      (event) =>
        !event.backfill &&
        (event.datePrecision ?? 'DAY') === 'DAY' &&
        viewingDay(event.watchedAt) === today,
    );
    if (
      sameDay &&
      !(await confirm({
        message: t('detail.watchedTodayAgain', { title: media.title }),
        action: t('detail.watchedTodayAgainAction'),
        danger: false,
      }))
    )
      return;
    await run(
      () => actions.logMovie(media.id, null),
      views ? t('toast.rewatchLogged', { count: views + 1 }) : t('toast.loggedToday'),
    );
  }
  const caughtUp =
    !!tracking &&
    !tracking.nextEpisode &&
    tracking.progress.total !== null &&
    tracking.progress.watched >= tracking.progress.total;
  return (
    <div className="detail-actions">
      <div className="split-button">
        {entry?.status ? (
          <Button
            className={'detail-primary tone-btn-' + statusTone[entry.status]}
            onClick={() => editor.open(media)}
            disabled={busy}
            aria-busy={busy || undefined}
          >
            {busy ? <Loader2 size={15} className="spin" /> : <Pencil size={15} />}{' '}
            {statusLabel(entry.status, media.type)}
          </Button>
        ) : (
          <Button
            className="detail-primary"
            disabled={busy}
            onClick={() =>
              session.user?.quickAdd
                ? void run(
                    () => actions.patch(media.id, { status: 'PLANNING' }),
                    t('toast.planned', { title: media.title }),
                  )
                : editor.open(media)
            }
          >
            {busy ? <Loader2 size={15} className="spin" /> : <Plus size={16} />}{' '}
            {t('detail.addList')}
          </Button>
        )}
        <StatusMenu
          media={media}
          entry={entry}
          align="start"
          trigger={
            <Button className="split-toggle" aria-label={t('detail.chooseStatus')} disabled={busy}>
              <ChevronDown size={16} />
            </Button>
          }
        />
      </div>
      <Button
        variant="secondary"
        size="icon"
        className={'favorite-button' + (entry?.favorite ? ' is-on' : '')}
        aria-pressed={!!entry?.favorite}
        aria-label={entry?.favorite ? t('detail.favOff') : t('detail.favOn')}
        disabled={busy}
        onClick={() =>
          void run(
            // Independent of the list status: a heart alone does not plan a title.
            () => actions.patch(media.id, { favorite: !entry?.favorite }),
            entry?.favorite ? t('toast.favRemoved') : t('toast.favAdded', { title: media.title }),
          )
        }
      >
        <Heart size={17} fill={entry?.favorite ? 'currentColor' : 'none'} />
      </Button>
      {/* Second row mirrors the first: a wide action and an icon button. */}
      <PartyPlanner media={media} wide />
      <ShareButton
        kind="media"
        target={media.id}
        title={media.title}
        path={mediaHref(media)}
        compact
      />
      {media.type === 'MOVIE' ? (
        <Button
          variant="secondary"
          className="detail-wide"
          disabled={busy}
          onClick={() => void watchedToday()}
        >
          <CalendarCheck size={16} /> {t(views ? 'detail.rewatchedToday' : 'detail.watchedToday')}
        </Button>
      ) : (
        <Button
          variant="secondary"
          className="detail-wide"
          disabled={busy || caughtUp}
          onClick={() => void run(() => actions.next(media.id), t('toast.nextMarked'))}
        >
          <Plus size={16} />
          {tracking?.nextEpisode
            ? t('detail.nextSeen', {
                code: episodeCode(tracking.nextEpisode.season, tracking.nextEpisode.number),
              })
            : t('detail.nextEpisodeSeen')}
        </Button>
      )}
      <StreamingCountry variant="compact" />
      <OwnStreamingNotice providers={media.providers} type={media.type} title={media.title} />
      <FriendsStreaming mediaId={media.id} title={media.title} />
    </div>
  );
}
function BoxOffice({ budget, revenue }: { budget: number | null; revenue: number | null }) {
  const { t, f } = useI18n();
  if (!budget || !revenue) return null;
  const profit = revenue - budget;
  const roi = Math.round((profit / budget) * 100);
  return (
    <div className="fact box-office" title={t('fact.profitNote')}>
      <dt>{profit >= 0 ? t('fact.profit') : t('fact.loss')}</dt>
      <dd className={profit >= 0 ? 'is-profit' : 'is-loss'}>
        {f.signedMoney(profit)}
        <small>{t('fact.roi', { value: f.number(roi) })}</small>
      </dd>
      <span className="box-bar" aria-hidden="true">
        <span style={{ width: Math.min(100, (budget / Math.max(budget, revenue)) * 100) + '%' }} />
      </span>
    </div>
  );
}
export function MediaDetail({ id }: { id: string }) {
  const { t, tp, f, typeLabel, production } = useI18n();
  const { session } = useSession();
  const streaming = useStreaming();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  // Strict spoiler mode: hidden parts can be revealed for this visit only.
  const [reveal, setReveal] = useState(false);
  const media = useQuery({
    queryKey: ['media', id, reveal],
    queryFn: () => api<Detail>('/catalog/' + id + (reveal ? '?reveal=1' : '')),
  });
  const tracking = useQuery({
    queryKey: ['tracking', id, session.user?.id],
    enabled: !!session.user,
    queryFn: () => api<TrackingState>('/tracking/' + id),
  });
  useViewBeacon(id);
  useCanonicalPath(media.data ? mediaHref(media.data) : null);
  const [expanded, setExpanded] = useState(false);
  const [playing, setPlaying] = useState<Video | null>(null);
  const requested = (params.get('tab') ?? 'overview') as Tab;
  if (media.isPending) return <DetailSkeleton />;
  if (media.error || !media.data)
    return (
      <div className="container page">
        <ErrorState error={media.error} onRetry={() => void media.refetch()} />
      </div>
    );
  const title = media.data;
  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: t('detail.tabOverview') },
    ...(title.type === 'TV' ? [{ id: 'episodes' as Tab, label: t('detail.tabEpisodes') }] : []),
    ...(title.type === 'TV' && session.user
      ? [{ id: 'capsules' as Tab, label: t('watch.capsules') }]
      : []),
    { id: 'cast', label: t('detail.tabCast') },
    { id: 'reviews', label: t('review.title') },
    { id: 'ratings', label: t('ratings.title') },
    { id: 'similar', label: t('detail.tabSimilar') },
    { id: 'source', label: t('source.tab') },
  ];
  const tab = tabs.some((item) => item.id === requested) ? requested : 'overview';
  const setTab = (value: Tab) =>
    router.replace(path + (value === 'overview' ? '' : '?tab=' + value), { scroll: false });
  const backdrop = tmdbImage(title.backdropPath, 'w1280');
  const score = communityPercent(title.communityRating);
  const tmdbUrl = title.tmdbId
    ? 'https://www.themoviedb.org/' + (title.type === 'MOVIE' ? 'movie/' : 'tv/') + title.tmdbId
    : null;
  const kicker = [
    typeLabel(title.type),
    year(title.releaseDate),
    title.certification ? t('fact.certificationValue', { value: title.certification }) : null,
    title.type === 'MOVIE'
      ? f.runtime(title.runtimeMinutes)
      : title.seasonCount
        ? tp('common.seasons', title.seasonCount)
        : null,
  ].filter(Boolean);
  const hasProviders =
    !!title.providers &&
    title.providers.flatrate.length +
      title.providers.rent.length +
      title.providers.buy.length +
      title.providers.free.length >
      0;
  return (
    <article className="detail">
      <div className="detail-banner">
        {backdrop && <img src={backdrop} alt="" />}
        <div className="detail-banner-shade" />
      </div>
      <div className="container detail-header">
        <div className="detail-cover">
          <div className="detail-poster">
            <PosterImage
              path={title.posterPath}
              title={title.title}
              type={title.type}
              size="w500"
              priority
            />
          </div>
          <ListActions media={title} tracking={tracking.data} />
        </div>
        <div className="detail-intro">
          <p className="detail-kicker">{kicker.join(' · ')}</p>
          <h1>{title.title}</h1>
          {title.originalTitle && title.originalTitle !== title.title && (
            <p className="detail-original">{title.originalTitle}</p>
          )}
          {title.tagline && <p className="detail-tagline">{title.tagline}</p>}
        </div>
        <div className="detail-summary">
          <div className="detail-scores">
            <BlindRatingNotice mediaId={title.id} variant="score" />
            {score !== null && (
              <div className={'score-block score-' + scoreTone(score)}>
                <strong>{score}%</strong>
                <span>
                  {t('detail.community')}
                  {title.voteCount ? <small>{tp('common.votes', title.voteCount)}</small> : null}
                </span>
              </div>
            )}
            {title.trailer && (
              <Button
                variant="secondary"
                onClick={() => setPlaying(title.trailer)}
                className="trailer-button"
              >
                <Play size={15} fill="currentColor" />{' '}
                {t(('video.type.' + title.trailer.type) as MessageKey)}
              </Button>
            )}
            {title.genres.length > 0 && (
              <ul className="genre-list" aria-label={t('detail.genres')}>
                {title.genres.map((genre) => (
                  <li key={genre} className="chip">
                    {genre}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className={'detail-overview' + (expanded ? ' is-open' : '')}>
            <p>{title.overview || t('detail.noOverview')}</p>
          </div>
          {title.overview.length > 420 && (
            <button
              type="button"
              className="text-button"
              onClick={() => setExpanded(!expanded)}
              aria-expanded={expanded}
            >
              {expanded ? t('detail.less') : t('detail.more')}
            </button>
          )}
          <TitleSocial
            mediaId={title.id}
            type={title.type}
            onOpenNetwork={() => setTab('reviews')}
          />
          <TitleParties media={title} planner={false} />
        </div>
      </div>
      <div className="container">
        <nav className="detail-tabs" aria-label={t('detail.areas')}>
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={tab === item.id ? 'page' : undefined}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </div>
      <div className="container detail-body">
        <aside className="detail-facts" aria-label={t('detail.data')}>
          <MediaTaleshelfFacts mediaId={title.id} />
          <dl>
            <Fact label={t('fact.format')}>
              {typeLabel(title.type)}
              {title.seriesType && title.seriesType !== 'Scripted'
                ? ' · ' + t(('fact.seriesType.' + title.seriesType) as MessageKey)
                : ''}
            </Fact>
            {title.type === 'TV' && <Fact label={t('fact.episodes')}>{title.episodeCount}</Fact>}
            <Fact label={title.type === 'MOVIE' ? t('fact.runtime') : t('fact.episodeRuntime')}>
              {f.runtime(title.runtimeMinutes)}
            </Fact>
            <Fact label={t('fact.status')}>{production(title.productionStatus)}</Fact>
            <Fact label={title.type === 'MOVIE' ? t('fact.released') : t('fact.firstAir')}>
              {f.date(title.releaseDate)}
            </Fact>
            {title.type === 'TV' && (
              <Fact label={t('fact.lastAir')}>{f.date(title.lastAirDate)}</Fact>
            )}
            {title.type === 'TV' && title.nextEpisode && (
              <Fact label={t('fact.nextEpisode')}>
                {episodeCode(title.nextEpisode.season, title.nextEpisode.number)}
                {title.nextEpisode.airDate ? ' · ' + f.date(title.nextEpisode.airDate) : ''}
              </Fact>
            )}
            {title.type === 'TV' && <Fact label={t('fact.seasons')}>{title.seasonCount}</Fact>}
            <ScoreFacts media={title} />
            <Fact label={t('fact.certification')}>
              {title.certification
                ? t('fact.certificationValue', { value: title.certification })
                : null}
            </Fact>
            {title.genres.length > 0 && (
              <Fact label={t('fact.genres')}>
                <span className="fact-lines">
                  {title.genres.map((genre) => (
                    <span key={genre}>{genre}</span>
                  ))}
                </span>
              </Fact>
            )}
            {title.directors.length > 0 && (
              <Fact label={t('fact.directors')}>
                <People items={title.directors} />
              </Fact>
            )}
            {title.creators.length > 0 && (
              <Fact label={t('fact.creators')}>
                <People items={title.creators} />
              </Fact>
            )}
            {title.writers.length > 0 && (
              <Fact label={t('fact.writers')}>
                <People items={title.writers} />
              </Fact>
            )}
            {title.networks.length > 0 && (
              <Fact label={t('fact.networks')}>
                <Companies items={title.networks} kind="NETWORK" />
              </Fact>
            )}
            {title.companies.length > 0 && (
              <Fact label={t('fact.companies')}>
                <Companies items={title.companies.slice(0, 4)} kind="COMPANY" />
              </Fact>
            )}
            <Fact label={t('fact.collection')}>{title.collection?.name}</Fact>
            <Fact label={t('fact.countries')}>
              {title.countries.map((code) => f.region(code)).join(', ')}
            </Fact>
            <Fact label={t('fact.language')}>{f.language(title.originalLanguage)}</Fact>
            {title.spokenLanguages.length > 1 && (
              <Fact label={t('fact.spokenLanguages')}>
                {title.spokenLanguages.map((code) => f.language(code)).join(', ')}
              </Fact>
            )}
            {title.originalTitle && title.originalTitle !== title.title && (
              <Fact label={t('fact.originalTitle')}>{title.originalTitle}</Fact>
            )}
            {title.alternativeTitles.length > 0 && (
              <Fact label={t('fact.alternativeTitles')}>
                <span className="fact-lines">
                  {title.alternativeTitles.map((value) => (
                    <span key={value}>{value}</span>
                  ))}
                </span>
              </Fact>
            )}
            <Fact label={t('fact.budget')}>{f.money(title.budget)}</Fact>
            <Fact label={t('fact.revenue')}>{f.money(title.revenue)}</Fact>
            <BoxOffice budget={title.budget} revenue={title.revenue} />
          </dl>
          <FactTags keywords={title.keywords} />
          <div className="fact-links">
            {tmdbUrl && (
              <a href={tmdbUrl} target="_blank" rel="noreferrer">
                TMDB <ExternalLink size={13} />
              </a>
            )}
            {title.imdbId && (
              <a
                href={'https://www.imdb.com/title/' + title.imdbId}
                target="_blank"
                rel="noreferrer"
              >
                IMDb <ExternalLink size={13} />
              </a>
            )}
            {title.homepage && /^https:\/\//.test(title.homepage) && (
              <a href={title.homepage} target="_blank" rel="noreferrer">
                {t('fact.website')} <ExternalLink size={13} />
              </a>
            )}
            {title.links.wikidata && /^Q\d+$/.test(title.links.wikidata) && (
              <a
                href={'https://www.wikidata.org/wiki/' + title.links.wikidata}
                target="_blank"
                rel="noreferrer"
              >
                Wikidata <ExternalLink size={13} />
              </a>
            )}
            {title.links.instagram && /^[\w.]{1,40}$/.test(title.links.instagram) && (
              <a
                href={'https://www.instagram.com/' + title.links.instagram}
                target="_blank"
                rel="noreferrer"
              >
                Instagram <ExternalLink size={13} />
              </a>
            )}
            {title.links.facebook && /^[\w.-]{1,80}$/.test(title.links.facebook) && (
              <a
                href={'https://www.facebook.com/' + title.links.facebook}
                target="_blank"
                rel="noreferrer"
              >
                Facebook <ExternalLink size={13} />
              </a>
            )}
            {title.links.twitter && /^\w{1,30}$/.test(title.links.twitter) && (
              <a href={'https://x.com/' + title.links.twitter} target="_blank" rel="noreferrer">
                X <ExternalLink size={13} />
              </a>
            )}
          </div>
        </aside>
        <div className="detail-content">
          {!title.extrasAvailable && <p className="notice">{t('detail.extrasMissing')}</p>}
          {!!title.spoilerHidden?.length && (
            <p className="notice strict-spoiler-notice">
              <EyeOff size={16} aria-hidden="true" />
              <span>{t('spoiler.strictHidden')}</span>
              <button type="button" className="text-button" onClick={() => setReveal(true)}>
                {t('spoiler.strictReveal')}
              </button>
            </p>
          )}
          {tab === 'overview' && (
            <>
              {title.type === 'TV' && session.user && (
                <ComebackCard
                  media={title}
                  watched={tracking.data?.progress.watched}
                  onEpisodes={() => setTab('episodes')}
                />
              )}
              <TitleRoutes mediaId={title.id} />
              <RelationsSection mediaId={title.id} />
              <SourceTeaser mediaId={title.id} onOpen={() => setTab('source')} />
              <PeopleSection media={title} onShowAll={() => setTab('cast')} />
              <DistributionSection media={title} />
              {title.videos.length > 0 && (
                <section className="detail-section" aria-labelledby="videos-title">
                  <h2 id="videos-title">{t('detail.videos')}</h2>
                  <VideoGallery videos={title.videos.slice(0, 4)} backdrop={title.backdropPath} />
                </section>
              )}
              <div className={'overview-pair' + (session.user && hasProviders ? '' : ' is-single')}>
                {hasProviders && title.providers && (
                  <section className="detail-section" aria-labelledby="providers-title">
                    <div className="section-head">
                      <h2 id="providers-title">
                        {t('detail.providers', {
                          region: f.region(title.providers.region) ?? title.providers.region,
                        })}
                      </h2>
                      {title.providers.link && (
                        <a
                          href={title.providers.link}
                          target="_blank"
                          rel="noreferrer"
                          className="section-link"
                        >
                          {t('detail.allOffers')} <ExternalLink size={13} />
                        </a>
                      )}
                    </div>
                    <div className="providers">
                      <ProviderGroup
                        title={t('detail.flatrate')}
                        items={title.providers.flatrate}
                        own={streaming.activeIds}
                      />
                      <ProviderGroup
                        title={t('detail.free')}
                        items={title.providers.free}
                        own={streaming.activeIds}
                      />
                      <ProviderGroup title={t('detail.rent')} items={title.providers.rent} />
                      <ProviderGroup title={t('detail.buy')} items={title.providers.buy} />
                    </div>
                    <p className="caption">{t('detail.providerNote')}</p>
                  </section>
                )}
                <MediaNetwork mediaId={title.id} type={title.type} />
              </div>
              {title.recommendations.length > 0 && (
                <section className="detail-section" aria-labelledby="recommendations-title">
                  <div className="section-head">
                    <h2 id="recommendations-title">{t('detail.recommendations')}</h2>
                    <button
                      type="button"
                      className="section-link"
                      onClick={() => setTab('similar')}
                    >
                      {t('common.showAll')}
                    </button>
                  </div>
                  <MediaGrid items={title.recommendations.slice(0, 6)} variant="row" />
                </section>
              )}
              <TitleLists title={{ media: title.id }} />
              <PassingRoutes mediaId={title.id} />
              {title.extrasAvailable &&
                !title.cast.length &&
                !title.recommendations.length &&
                !title.overview && (
                  <EmptyState title={t('detail.little')} compact>
                    <p>{t('detail.littleText')}</p>
                  </EmptyState>
                )}
              {/* Opinions come last: reviews only link to their page, threads to the forum. */}
              <div className="overview-pair">
                <ReviewTeasers mediaId={title.id} onOpenAll={() => setTab('reviews')} />
                <ForumDiscussions media={title.id} />
              </div>
              <MediaCommunities mediaId={title.id} title={title.title} />
            </>
          )}
          {tab === 'ratings' && (
            <>
              <RatingsPanel media={title} tracking={tracking.data} />
              <MediaNetwork mediaId={title.id} type={title.type} />
              {title.type === 'TV' && <EpisodeGrid media={title} tracking={tracking.data} />}
            </>
          )}
          {tab === 'reviews' && <MediaReviews mediaId={title.id} />}
          {tab === 'source' && <MediaSourcesTab media={title} />}
          {tab === 'episodes' && title.type === 'TV' && (
            <Seasons media={title} tracking={tracking.data} />
          )}
          {tab === 'capsules' && title.type === 'TV' && <TheoryCapsules media={title} />}
          {tab === 'cast' && (
            <>
              <section className="detail-section" aria-labelledby="cast-all">
                <h2 id="cast-all">{t('detail.cast')}</h2>
                {title.cast.length ? (
                  <ul className="credit-grid">
                    {title.cast.map((credit) => (
                      <CreditCard key={credit.id} credit={credit} mediaId={title.id} />
                    ))}
                  </ul>
                ) : (
                  <p className="muted">
                    {title.spoilerHidden?.includes('cast')
                      ? t('spoiler.strictCast')
                      : t('detail.noCast')}
                  </p>
                )}
              </section>
              {title.crew.length > 0 && (
                <section className="detail-section" aria-labelledby="crew-all">
                  <h2 id="crew-all">{t('detail.crew')}</h2>
                  <ul className="credit-grid">
                    {title.crew.map((credit) => (
                      <CreditCard key={credit.id + credit.role} credit={credit} />
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
          {tab === 'similar' &&
            (title.recommendations.length ? (
              <section className="detail-section" aria-labelledby="similar-all">
                <h2 id="similar-all">{t('detail.similarAll')}</h2>
                <MediaGrid items={title.recommendations} />
              </section>
            ) : (
              <EmptyState title={t('detail.noRecs')} compact>
                <p>{t('detail.noRecsText')}</p>
              </EmptyState>
            ))}
        </div>
      </div>
      <VideoDialog video={playing} onClose={() => setPlaying(null)} />
    </article>
  );
}
