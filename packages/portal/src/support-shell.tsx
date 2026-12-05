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
  Sparkles,
  X,
} from 'lucide-react';
import { APP_VERSION } from '@filmary/contracts';
import { Logo } from './brand';
import { PortalLink } from './links';
import { ThemeToggle, UserMenu } from './user-menu';
import { themeLabels, useTheme } from './theme';
import { RestrictionBanner } from './suspended';
import { Segmented, cx } from './ui';

const navigation = [
  { href: '/support', match: '/', label: 'Hilfe', icon: BookOpen },
  { href: '/support/tickets', match: '/tickets', label: 'Meine Anfragen', icon: Inbox },
  { href: '/support/ideas', match: '/ideas', label: 'Ideen', icon: Lightbulb },
  { href: '/support/roadmap', match: '/roadmap', label: 'Roadmap', icon: Map },
  { href: '/support/changelog', match: '/changelog', label: 'Neuigkeiten', icon: Sparkles },
];
function active(path: string, match: string) {
  return match === '/' ? path === '/' : path === match || path.startsWith(match + '/');
}

export function SupportShell({ children }: { children: ReactNode }) {
  const path = usePathname() ?? '/';
  const [open, setOpen] = useState(false);
  const theme = useTheme();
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
      {item.label}
    </PortalLink>
  ));
  return (
    <div className="sp-app">
      <a className="sp-skip" href="#main">
        Zum Inhalt springen
      </a>
      <header className="sp-topnav">
        <div className="sp-container sp-topnav-inner">
          <PortalLink
            href="/support"
            className="sp-brand"
            aria-label="Filmary Support – Startseite"
          >
            <Logo product="Support" />
          </PortalLink>
          <nav className="sp-topnav-links" aria-label="Hauptnavigation">
            {links}
          </nav>
          <div className="sp-topnav-actions">
            <PortalLink href="/" className="sp-btn sp-btn-ghost sp-btn-sm sp-hide-sm">
              Zu Filmary <ArrowUpRight size={15} />
            </PortalLink>
            {/* On phones the theme choice lives in the menu. */}
            <span className="sp-hide-sm">
              <ThemeToggle />
            </span>
            <UserMenu />
            <button
              type="button"
              className="sp-icon-btn sp-menu-toggle"
              aria-label={open ? 'Menü schließen' : 'Menü öffnen'}
              aria-expanded={open}
              aria-controls="sp-mobile-nav"
              onClick={() => setOpen(!open)}
            >
              {open ? <X size={20} /> : <MenuIcon size={20} />}
            </button>
          </div>
        </div>
        {open && (
          <nav id="sp-mobile-nav" className="sp-mobile-nav" aria-label="Mobile Navigation">
            {links}
            <PortalLink href="/" className="sp-nav-link">
              <ArrowUpRight size={16} /> Zu Filmary
            </PortalLink>
            <div className="sp-mobile-theme">
              <span>Darstellung</span>
              <Segmented
                label="Darstellung"
                value={theme.preference}
                onChange={(value) => theme.set(value)}
                options={(['system', 'light', 'dark'] as const).map((value) => ({
                  value,
                  label: themeLabels[value],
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
            <p>Hilfe, Ideen und Neuigkeiten rund um Filmary. Mit deinem Filmary-Konto.</p>
          </div>
          <div>
            <h2>Hilfe</h2>
            <PortalLink href="/support">Häufige Fragen</PortalLink>
            <PortalLink href="/support/tickets/new">Anfrage stellen</PortalLink>
            <PortalLink href="/support/report">Profil melden</PortalLink>
          </div>
          <div>
            <h2>Mitgestalten</h2>
            <PortalLink href="/support/ideas">Ideen & Abstimmungen</PortalLink>
            <PortalLink href="/support/roadmap">Roadmap</PortalLink>
            <PortalLink href="/support/changelog">Versionshinweise</PortalLink>
          </div>
          <div>
            <h2>Filmary</h2>
            <PortalLink href="/">Zur App</PortalLink>
            <PortalLink href="/guidelines">Community-Richtlinien</PortalLink>
            <PortalLink href="/privacy">Datenschutz</PortalLink>
          </div>
        </div>
        <div className="sp-container sp-footer-bottom">
          <span>© {new Date().getFullYear()} Filmary</span>
          <PortalLink href="/support/changelog" className="sp-version-chip">
            Version {APP_VERSION}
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
