'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import {
  ArrowUpRight,
  BookOpen,
  Inbox,
  Lightbulb,
  Map,
  Menu as MenuIcon,
  Tag,
  X,
} from 'lucide-react';
import { APP_VERSION } from '@taleshelf/contracts';
import { Logo } from './brand';
import { PortalLink } from './links';
import { LanguageMenu, ThemeToggle, UserMenu } from './user-menu';
import { portalLocaleLabels, usePortalI18n } from './i18n';
import { portalLocales } from './locale';
import { themeLabels, useTheme } from './theme';
import { RestrictionBanner } from './suspended';
import { Segmented, cx } from './ui';

const navigation = [
  { href: '/support', match: '/', label: 'Hilfe', icon: BookOpen },
  { href: '/support/tickets', match: '/tickets', label: 'Meine Anfragen', icon: Inbox },
  { href: '/support/ideas', match: '/ideas', label: 'Ideen', icon: Lightbulb },
  { href: '/support/roadmap', match: '/roadmap', label: 'Roadmap', icon: Map },
  { href: '/support/changelog', match: '/changelog', label: 'Neuigkeiten', icon: Tag },
];
function active(path: string, match: string) {
  return match === '/' ? path === '/' : path === match || path.startsWith(match + '/');
}

export function SupportShell({ children }: { children: ReactNode }) {
  const path = usePathname() ?? '/';
  const [open, setOpen] = useState(false);
  const theme = useTheme();
  const { t, locale, setLocale } = usePortalI18n();
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);
  const links = navigation.map((item) => (
    <PortalLink
      key={item.href}
      href={item.href}
      className="sp-nav-link"
      aria-current={active(path, item.match) ? 'page' : undefined}
    >
      <item.icon size={16} />
      {t(item.label)}
    </PortalLink>
  ));
  return (
    <div className="sp-app">
      <a className="sp-skip" href="#main">
        {t('Zum Inhalt springen')}
      </a>
      <header className="sp-topnav">
        <div className="sp-container sp-topnav-inner">
          <PortalLink
            href="/support"
            className="sp-brand"
            aria-label={t('Taleshelf Support – Startseite')}
          >
            <Logo product="Support" />
          </PortalLink>
          <nav className="sp-topnav-links" aria-label={t('Hauptnavigation')}>
            {links}
          </nav>
          <div className="sp-topnav-actions">
            <PortalLink href="/" className="sp-btn sp-btn-ghost sp-btn-sm sp-hide-sm">
              {t('Zu Taleshelf')} <ArrowUpRight size={15} />
            </PortalLink>
            {/* On phones theme and language live in the menu. */}
            <span className="sp-hide-sm">
              <LanguageMenu />
            </span>
            <span className="sp-hide-sm">
              <ThemeToggle />
            </span>
            <UserMenu />
            <button
              type="button"
              className="sp-icon-btn sp-menu-toggle"
              aria-label={open ? t('Menü schließen') : t('Menü öffnen')}
              aria-expanded={open}
              aria-controls="sp-mobile-nav"
              onClick={() => setOpen(!open)}
            >
              {open ? <X size={20} /> : <MenuIcon size={20} />}
            </button>
          </div>
        </div>
        {open && (
          <nav id="sp-mobile-nav" className="sp-mobile-nav" aria-label={t('Mobile Navigation')}>
            {links}
            <PortalLink href="/" className="sp-nav-link">
              <ArrowUpRight size={16} /> {t('Zu Taleshelf')}
            </PortalLink>
            <div className="sp-mobile-theme">
              <span>{t('Darstellung')}</span>
              <Segmented
                label={t('Darstellung')}
                value={theme.preference}
                onChange={(value) => theme.set(value)}
                options={(['system', 'light', 'dark'] as const).map((value) => ({
                  value,
                  label: t(themeLabels[value]),
                }))}
              />
            </div>
            <div className="sp-mobile-theme">
              <span>{t('Sprache')}</span>
              <Segmented
                label={t('Sprache')}
                value={locale}
                onChange={setLocale}
                options={portalLocales.map((value) => ({
                  value,
                  label: portalLocaleLabels[value],
                }))}
              />
            </div>
          </nav>
        )}
      </header>
      <RestrictionBanner />
      <main id="main" className="sp-main">
        {children}
      </main>
      <footer className="sp-footer">
        <div className="sp-container sp-footer-grid">
          <div className="sp-footer-brand">
            <Logo product="Support" />
            <p>
              {t('Hilfe, Ideen und Neuigkeiten rund um Taleshelf. Mit deinem Taleshelf-Konto.')}
            </p>
          </div>
          <div>
            <h2>{t('Hilfe')}</h2>
            <PortalLink href="/support">{t('Häufige Fragen')}</PortalLink>
            <PortalLink href="/support/tickets/new">{t('Anfrage stellen')}</PortalLink>
            <PortalLink href="/support/report">{t('Profil melden')}</PortalLink>
          </div>
          <div>
            <h2>{t('Mitgestalten')}</h2>
            <PortalLink href="/support/ideas">{t('Ideen & Abstimmungen')}</PortalLink>
            <PortalLink href="/support/roadmap">{t('Roadmap')}</PortalLink>
            <PortalLink href="/support/changelog">{t('Versionshinweise')}</PortalLink>
          </div>
          <div>
            <h2>Taleshelf</h2>
            <PortalLink href="/">{t('Zur App')}</PortalLink>
            <PortalLink href="/guidelines">{t('Community-Richtlinien')}</PortalLink>
            <PortalLink href="/privacy">{t('Datenschutz')}</PortalLink>
            <PortalLink href="/imprint">{t('Impressum')}</PortalLink>
          </div>
        </div>
        <div className="sp-container sp-footer-bottom">
          <span>© {new Date().getFullYear()} Taleshelf</span>
          <PortalLink href="/support/changelog" className="sp-version-chip">
            {t('Version {version}', { version: APP_VERSION })}
          </PortalLink>
        </div>
      </footer>
    </div>
  );
}

/** Narrow, centred column for reading and forms. */
export function PageContainer({
  children,
  width = 'wide',
}: {
  children: ReactNode;
  width?: 'wide' | 'narrow' | 'medium';
}) {
  return <div className={cx('sp-container sp-page', 'sp-page-' + width)}>{children}</div>;
}
