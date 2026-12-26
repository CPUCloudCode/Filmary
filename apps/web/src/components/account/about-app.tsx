'use client';
import Link from 'next/link';
import { useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { APP_VERSION } from '@taleshelf/contracts';
import { Button } from '@taleshelf/ui';
import { useI18n, type MessageKey } from '../../i18n';
import { useAppShell } from '../../lib/native/shell-context';
import { checkShellUpdate, restartToUpdate } from '../../lib/native/bridge';
import { useToast } from '../shared/feedback/toast';

const platformNames = {
  android: 'Android',
  ios: 'iOS',
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
} as const;

const links: { href: string; key: MessageKey }[] = [
  { href: '/about', key: 'footer.about' },
  { href: '/changelog', key: 'menu.changes' },
  { href: '/roadmap', key: 'footer.roadmap' },
  { href: '/support', key: 'menu.support' },
  { href: '/guidelines', key: 'footer.guidelines' },
  { href: '/privacy', key: 'footer.privacy' },
  { href: '/copyright', key: 'footer.copyright' },
  { href: '/imprint', key: 'footer.imprint' },
  { href: '/developers', key: 'developer.title' },
  { href: '/brand', key: 'footer.brandKit' },
];

/**
 * Version, legal links and data-source attribution. Inside the apps (and the installed web app)
 * this replaces the website footer, so the TMDB notice (TMDB terms, section 3) stays reachable.
 */
export function AboutSection() {
  const { t } = useI18n();
  const shell = useAppShell();
  const toast = useToast();
  const [checking, setChecking] = useState(false);
  const [ready, setReady] = useState<string | null>(null);
  async function check() {
    setChecking(true);
    const result = await checkShellUpdate();
    setChecking(false);
    if (result === 'unsupported' || result === null) {
      if (result === null) toast(t('about.upToDate'));
      return;
    }
    setReady(result.version);
  }
  const selfUpdating = shell?.kind === 'desktop' && shell.channel === 'direct';
  return (
    <section className="panel settings-section is-stacked about-app" aria-labelledby="about-title">
      <div className="settings-intro">
        <h2 id="about-title">{t('about.section')}</h2>
        <p>{t('about.text')}</p>
      </div>
      <dl className="about-versions">
        <div>
          <dt>{t('about.web')}</dt>
          <dd>
            <Link href="/changelog">v{APP_VERSION}</Link>
          </dd>
        </div>
        {shell && (
          <div>
            <dt>{t('about.shell', { platform: platformNames[shell.platform] })}</dt>
            <dd>
              v{shell.version} ·{' '}
              {shell.channel === 'store' ? t('about.channelStore') : t('about.channelDirect')}
            </dd>
          </div>
        )}
      </dl>
      {shell && (
        <div className="about-update">
          <p>
            {t('about.liveUpdates')}{' '}
            {shell.channel === 'store' || !selfUpdating ? t('about.storeUpdates') : null}
          </p>
          {selfUpdating &&
            (ready ? (
              <Button size="sm" onClick={restartToUpdate}>
                <RefreshCw size={15} /> {t('app.updateReady', { version: ready })}{' '}
                {t('app.updateRestart')}
              </Button>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void check()}
                disabled={checking}
              >
                <RefreshCw size={15} className={checking ? 'spin' : undefined} />{' '}
                {t('about.checkUpdate')}
              </Button>
            ))}
        </div>
      )}
      <nav aria-label={t('about.links')} className="about-links">
        <h3>{t('about.links')}</h3>
        <ul>
          {links.map((link) => (
            <li key={link.href}>
              <Link href={link.href}>{t(link.key)}</Link>
            </li>
          ))}
          {!shell && (
            <li>
              <Link href="/download">{t('about.apps')}</Link>
            </li>
          )}
        </ul>
      </nav>
      <div className="about-sources">
        <h3>{t('about.sources')}</h3>
        {/* TMDB terms, section 3: official logo plus notice, smaller than Taleshelf's own logo. */}
        <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer" className="tmdb-logo">
          <img src="/brand/tmdb.svg" alt={t('footer.tmdbLogo')} width={92} height={12} />
        </a>
        <p>{t('footer.note')}</p>
        <ul>
          <li>
            <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer">
              {t('footer.tmdb')} <ExternalLink size={12} aria-hidden="true" />
            </a>
          </li>
          <li>
            <a href="https://www.justwatch.com" target="_blank" rel="noreferrer">
              JustWatch <ExternalLink size={12} aria-hidden="true" />
            </a>
          </li>
          <li>
            <a href="https://hardcover.app" target="_blank" rel="noreferrer">
              {t('footer.hardcover')} <ExternalLink size={12} aria-hidden="true" />
            </a>
          </li>
        </ul>
        <p className="about-copyright">© {new Date().getFullYear()} Taleshelf</p>
      </div>
    </section>
  );
}
