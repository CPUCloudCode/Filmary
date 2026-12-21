import Link from 'next/link';
import type { CSSProperties } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Clapperboard,
  Compass,
  EyeOff,
  FilePenLine,
  Fingerprint,
  Heart,
  Languages,
  Library,
  ListVideo,
  Lock,
  Map as MapIcon,
  Medal,
  Merge,
  MonitorPlay,
  MessageSquareQuote,
  MessagesSquare,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  UserCheck,
  Sparkles,
  Trophy,
  Tv,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { AboutStats } from '../../components/support/about';
import { AppIcon } from '../../components/shell/brand';
import { createTranslator, type MessageKey } from '../../i18n/core';
import { getLocale, pageTitle } from '../../i18n/server';

export const generateMetadata = () => pageTitle('meta.about');

const reasons: { key: string; icon: LucideIcon }[] = [
  { key: 'why1', icon: Users },
  { key: 'why2', icon: Sparkles },
  { key: 'why3', icon: Lock },
];
const features: { key: string; icon: LucideIcon; href: string }[] = [
  { key: 'library', icon: Library, href: '/library' },
  { key: 'episodes', icon: Tv, href: '/library?status=WATCHING' },
  { key: 'diary', icon: BookOpen, href: '/profile/diary' },
  { key: 'stats', icon: BarChart3, href: '/profile/stats' },
  { key: 'milestones', icon: Medal, href: '/profile' },
  { key: 'reviews', icon: MessageSquareQuote, href: '/reviews' },
  { key: 'lists', icon: ListVideo, href: '/profile' },
  { key: 'social', icon: Heart, href: '/search?type=user' },
  { key: 'community', icon: MessagesSquare, href: '/community' },
  { key: 'discover', icon: Compass, href: '/movies' },
  { key: 'rankings', icon: Trophy, href: '/rankings' },
  { key: 'languages', icon: Languages, href: '/settings' },
];
type Source = {
  key: string;
  href?: string;
  /** Official mark of the source (YouTube: its unmodified icon, linked to YouTube). */
  logo?: string;
  /** The mark fills its box (square favicons with their own background). */
  cover?: boolean;
  /** Neutral icon where no logo may be used without permission (JustWatch) or there is none. */
  icon?: LucideIcon;
};
/** What flows into TaleShelf: external catalogues and reviewed community additions. */
const flowInputs: { key: string; icon: LucideIcon; sources: Source[] }[] = [
  {
    key: 'screen',
    icon: Clapperboard,
    sources: [
      { key: 'tmdb', href: 'https://www.themoviedb.org', logo: '/brand/tmdb.svg' },
      { key: 'justwatch', href: 'https://www.justwatch.com', icon: MonitorPlay },
      { key: 'youtube', href: 'https://www.youtube.com', logo: '/brand/youtube-icon.svg' },
    ],
  },
  {
    key: 'books',
    icon: BookOpen,
    sources: [
      { key: 'hardcover', href: 'https://hardcover.app', logo: '/brand/hardcover.svg' },
      {
        key: 'openlibrary',
        href: 'https://openlibrary.org',
        logo: '/brand/openlibrary.png',
        cover: true,
      },
      { key: 'dnb', href: 'https://www.dnb.de', logo: '/brand/dnb.png', cover: true },
    ],
  },
  {
    key: 'community',
    icon: Users,
    sources: [{ key: 'contrib', icon: FilePenLine }],
  },
];
/** What TaleShelf makes of it. */
const flowOutputs: Source[] = [
  { key: 'you', icon: UserRound },
  { key: 'community', icon: BarChart3 },
];
const hubSteps: { key: string; icon: LucideIcon }[] = [
  { key: 'merge', icon: Merge },
  { key: 'review', icon: UserCheck },
  { key: 'fresh', icon: RefreshCw },
];
const privacy: { key: string; icon: LucideIcon }[] = [
  { key: 'p1', icon: EyeOff },
  { key: 'p2', icon: ShieldCheck },
  { key: 'p3', icon: BarChart3 },
  { key: 'p4', icon: Fingerprint },
];

export default async function Page() {
  const { t } = createTranslator(await getLocale());
  const k = (key: string) => ('aboutPage.' + key) as MessageKey;
  return (
    <div className="about">
      <section className="about-hero" aria-labelledby="about-title">
        <div className="container about-hero-inner">
          <p className="about-overline">{t('aboutPage.title')}</p>
          <h1 id="about-title">{t('aboutPage.headline')}</h1>
          <p className="about-lead">{t('aboutPage.lead')}</p>
          <AboutStats />
        </div>
      </section>

      <div className="container about-body">
        <section className="about-section about-reveal" aria-labelledby="about-why">
          <h2 id="about-why">{t('aboutPage.whyTitle')}</h2>
          <ol className="about-reasons">
            {reasons.map((reason, index) => (
              <li key={reason.key}>
                <span className="about-reason-number" aria-hidden="true">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <reason.icon size={20} aria-hidden="true" className="about-reason-icon" />
                <h3>{t(k(reason.key + 'Title'))}</h3>
                <p>{t(k(reason.key + 'Text'))}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="about-section about-reveal" aria-labelledby="about-features">
          <div className="about-section-head">
            <h2 id="about-features">{t('aboutPage.featuresTitle')}</h2>
            <p>{t('aboutPage.featuresLead')}</p>
          </div>
          <ul className="about-features">
            {features.map((feature, index) => (
              <li key={feature.key} style={{ '--i': index } as CSSProperties}>
                <Link href={feature.href} className="about-feature">
                  <span className="about-feature-icon">
                    <feature.icon size={19} aria-hidden="true" />
                  </span>
                  <strong>{t(k('f.' + feature.key + '.title'))}</strong>
                  <span>{t(k('f.' + feature.key + '.text'))}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="about-section about-reveal" aria-labelledby="about-sources">
          <div className="about-section-head">
            <h2 id="about-sources">{t('aboutPage.sourcesTitle')}</h2>
            <p>{t('aboutPage.sourcesLead')}</p>
          </div>
          <div className="flow">
            <div className="flow-in">
              {flowInputs.map((group, groupIndex) => (
                <section
                  key={group.key}
                  className="flow-group"
                  aria-labelledby={'flow-group-' + group.key}
                >
                  <h3 id={'flow-group-' + group.key} className="flow-group-title">
                    <group.icon size={14} aria-hidden="true" />
                    {t(k('srcGroup.' + group.key))}
                  </h3>
                  <ul className="flow-list">
                    {group.sources.map((source, index) => (
                      <FlowNode
                        key={source.key}
                        source={source}
                        order={flowInputs
                          .slice(0, groupIndex)
                          .reduce((sum, item) => sum + item.sources.length, index)}
                        t={t}
                      />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
            <div className="flow-core">
              <div className="flow-hub">
                <span className="flow-hub-mark">
                  <span className="flow-hub-ring" aria-hidden="true" />
                  <span className="flow-hub-ring is-late" aria-hidden="true" />
                  <AppIcon size={52} />
                </span>
                <strong>TaleShelf</strong>
                <span className="flow-hub-text">{t('aboutPage.hub')}</span>
                <ul className="flow-hub-steps">
                  {hubSteps.map((step) => (
                    <li key={step.key}>
                      <step.icon size={14} aria-hidden="true" />
                      {t(k('hub.' + step.key))}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <section className="flow-out" aria-labelledby="flow-group-out">
              <h3 id="flow-group-out" className="flow-group-title">
                <Library size={14} aria-hidden="true" />
                {t('aboutPage.srcGroup.out')}
              </h3>
              <ul className="flow-list">
                {flowOutputs.map((source, index) => (
                  <FlowNode key={source.key} source={source} order={index} out t={t} />
                ))}
              </ul>
            </section>
          </div>
          <p className="about-notice">
            <a
              href="https://www.themoviedb.org"
              target="_blank"
              rel="noreferrer"
              className="tmdb-logo"
            >
              <img src="/brand/tmdb.svg" alt={t('footer.tmdbLogo')} width={92} height={12} />
            </a>
            <span>{t('aboutPage.tmdbNotice')}</span>
          </p>
          <p className="about-notice">
            <a href="https://trakt.tv" target="_blank" rel="noreferrer" className="trakt-logo">
              <img src="/brand/trakt-mark.svg" alt="Trakt" width={24} height={24} />
            </a>
            <span>{t('aboutPage.traktNotice')}</span>
          </p>
        </section>

        <section className="about-section about-reveal" aria-labelledby="about-privacy">
          <div className="about-privacy">
            <div className="about-privacy-copy">
              <ShieldCheck size={28} aria-hidden="true" className="about-privacy-shield" />
              <h2 id="about-privacy">{t('aboutPage.privacyTitle')}</h2>
              <Link href="/privacy" className="section-link">
                {t('aboutPage.privacyLink')} <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
            <ul className="about-privacy-points">
              {privacy.map((item) => (
                <li key={item.key}>
                  <item.icon size={18} aria-hidden="true" />
                  <span>
                    <strong>{t(k(item.key + 'Title'))}</strong>
                    {t(k(item.key + 'Text'))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="about-section about-reveal" aria-labelledby="about-join">
          <div className="about-section-head">
            <h2 id="about-join">{t('aboutPage.joinTitle')}</h2>
            <p>{t('aboutPage.joinText')}</p>
          </div>
          <ul className="about-join">
            <li>
              <Link href="/community/c/feedback">
                <MessagesSquare size={18} aria-hidden="true" />
                {t('aboutPage.joinFeedback')}
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </li>
            <li>
              <Link href="/guidelines">
                <ScrollText size={18} aria-hidden="true" />
                {t('aboutPage.joinGuidelines')}
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </li>
            <li>
              <Link href="/roadmap">
                <MapIcon size={18} aria-hidden="true" />
                {t('aboutPage.joinRoadmap')}
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
}

/** One source in the flow: its mark, name, what it delivers and the wire to the hub. */
function FlowNode({
  source,
  order,
  out,
  t,
}: {
  source: Source;
  /** Position in the flow; staggers the running dots. */
  order: number;
  /** Outputs take their wire from the hub instead of leading into it. */
  out?: boolean;
  t: (key: MessageKey) => string;
}) {
  const name = t(('aboutPage.src.' + source.key + '.title') as MessageKey);
  return (
    <li
      className={'flow-node' + (out ? ' is-out' : '') + (source.key === 'tmdb' ? ' is-wide' : '')}
      style={{ '--i': order } as CSSProperties}
    >
      <span
        className={'source-mark-box is-' + source.key + (source.cover ? ' is-cover' : '')}
        aria-hidden="true"
      >
        {source.logo ? (
          <img src={source.logo} alt="" />
        ) : source.icon ? (
          <source.icon size={18} />
        ) : null}
      </span>
      <span className="flow-node-copy">
        {source.href ? (
          <a className="source-name" href={source.href} target="_blank" rel="noreferrer">
            {name} <ArrowUpRight size={13} aria-hidden="true" />
          </a>
        ) : (
          <strong className="source-name">{name}</strong>
        )}
        <span>{t(('aboutPage.src.' + source.key + '.text') as MessageKey)}</span>
      </span>
      <span className="flow-wire" aria-hidden="true">
        <span className="flow-dot" />
      </span>
    </li>
  );
}
