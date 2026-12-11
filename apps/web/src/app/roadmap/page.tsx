import Link from 'next/link';
import { ManagedRoadmap } from '../../components/support/support-public';
import {
  ArrowRight,
  BarChart3,
  Check,
  Clock3,
  Compass,
  Languages,
  Library,
  MessageSquarePlus,
  MessagesSquare,
  MonitorPlay,
  ShieldCheck,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { createTranslator, intlLocales, type MessageKey } from '../../i18n/core';
import { getLocale, pageTitle } from '../../i18n/server';

export const generateMetadata = () => pageTitle('meta.roadmap');

/** Date of the last content review of this page (YYYY-MM-DD). */
const UPDATED = '2026-12-06';

/** Shipped areas; every bullet must describe something that works today. */
const available: { id: string; icon: LucideIcon; href: string }[] = [
  { id: 'discover', icon: Compass, href: '/movies' },
  { id: 'library', icon: Library, href: '/library' },
  { id: 'streaming', icon: MonitorPlay, href: '/settings?section=streaming' },
  { id: 'stats', icon: BarChart3, href: '/site-stats' },
  { id: 'community', icon: MessagesSquare, href: '/community' },
  { id: 'tools', icon: Sparkles, href: '/settings?section=data' },
  { id: 'privacy', icon: ShieldCheck, href: '/settings?section=privacy' },
  { id: 'languages', icon: Languages, href: '/settings?section=appearance' },
];
export default async function Page() {
  const locale = await getLocale();
  const { t } = createTranslator(locale);
  const k = (key: string) => t(key as MessageKey);
  const updated = new Intl.DateTimeFormat(intlLocales[locale], { dateStyle: 'long' }).format(
    new Date(UPDATED + 'T12:00:00Z'),
  );
  const summary = [
    {
      href: '#available',
      key: 'roadmapPage.summaryAvailable',
      count: available.length,
      tone: 'done',
    },
  ] as const;
  return (
    <div className="container page roadmap-page">
      <header className="roadmap-hero">
        <h1>{t('meta.roadmap')}</h1>
        <p className="lead">{t('roadmapPage.lead')}</p>
        <nav className="roadmap-summary" aria-label={t('meta.roadmap')}>
          {summary.map((item) => (
            <a key={item.href} href={item.href} className={'roadmap-pill is-' + item.tone}>
              <span className="roadmap-pill-dot" aria-hidden="true" />
              {t(item.key, { count: item.count })}
            </a>
          ))}
          <span className="roadmap-updated">
            <Clock3 size={13} aria-hidden="true" /> {t('roadmapPage.updated', { date: updated })}
          </span>
        </nav>
      </header>

      <div id="plans">
        <ManagedRoadmap />
      </div>

      <section id="available" className="roadmap-section" aria-labelledby="roadmap-available">
        <div className="roadmap-section-head is-done">
          <span className="roadmap-section-icon" aria-hidden="true">
            <Check size={16} strokeWidth={3} />
          </span>
          <div>
            <h2 id="roadmap-available">{t('roadmapPage.availableTitle')}</h2>
            <p>{t('roadmapPage.availableText')}</p>
          </div>
        </div>
        <ul className="roadmap-cards">
          {available.map((area) => (
            <li key={area.id} className="roadmap-card">
              <div className="roadmap-card-head">
                <span className="roadmap-card-icon" aria-hidden="true">
                  <area.icon size={19} />
                </span>
                <div>
                  <h3>{k('roadmapPage.a.' + area.id + '.title')}</h3>
                  <p>{k('roadmapPage.a.' + area.id + '.text')}</p>
                </div>
              </div>
              <ul className="roadmap-checks">
                {[1, 2, 3, 4].map((n) => (
                  <li key={n}>
                    <Check size={14} strokeWidth={3} aria-hidden="true" />
                    <span>{k('roadmapPage.a.' + area.id + '.' + n)}</span>
                  </li>
                ))}
              </ul>
              <Link href={area.href} className="roadmap-card-link">
                {t('roadmapPage.try')} <ArrowRight size={14} aria-hidden="true" />
                <span className="sr-only">: {k('roadmapPage.a.' + area.id + '.title')}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <aside className="roadmap-cta" aria-labelledby="roadmap-cta-title">
        <span className="roadmap-cta-icon" aria-hidden="true">
          <MessageSquarePlus size={22} />
        </span>
        <div>
          <h2 id="roadmap-cta-title">{t('roadmapPage.ctaTitle')}</h2>
          <p>{t('roadmapPage.ctaText')}</p>
        </div>
        <div className="roadmap-cta-actions">
          <Link href="/support/ideas" className="button button-primary">
            {t('roadmapPage.ctaButton')} <ArrowRight size={16} aria-hidden="true" />
          </Link>
          <Link href="/about" className="button button-secondary">
            {t('roadmapPage.ctaAbout')}
          </Link>
        </div>
      </aside>
    </div>
  );
}
