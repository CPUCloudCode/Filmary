'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpRight,
  BadgeCheck,
  Ban,
  BookOpen,
  ClipboardList,
  Flag,
  Inbox,
  LayoutDashboard,
  LifeBuoy,
  Lightbulb,
  Map,
  Menu as MenuIcon,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import {
  APP_VERSION,
  type StaffIdentity,
  type StaffOverview,
  type StaffPermission,
} from '@taleshelf/contracts';
import { api, ApiError } from '@taleshelf/ui/api';
import { Logo } from './brand';
import { PortalLink } from './links';
import { StaffIdentityProvider, useStaff, useSupport } from './session';
import { Loading, LoginPrompt, cx } from './ui';
import { LanguageMenu, ThemeToggle, UserMenu } from './user-menu';
import { useT } from './i18n';
import { PresenceProvider, PresenceStack } from './presence';

type NavItem = {
  href: string;
  match: string;
  label: string;
  icon: typeof Inbox;
  allowed: (p: StaffPermission[]) => boolean;
  count?: (o: StaffOverview) => number | undefined;
  /** Tooltip for the counter. */
  countLabel?: string;
};
const groups: { label: string; items: NavItem[] }[] = [
  {
    label: 'Arbeitsbereich',
    items: [
      {
        href: '/staff',
        match: '/',
        label: 'Übersicht',
        icon: LayoutDashboard,
        allowed: () => true,
      },
    ],
  },
  {
    label: 'Support',
    items: [
      {
        href: '/staff/tickets',
        match: '/tickets',
        label: 'Tickets',
        icon: Inbox,
        allowed: (p) => p.includes('tickets'),
        count: (o) => o.tickets?.open,
        countLabel: 'offene Tickets',
      },
      {
        href: '/staff/reports',
        match: '/reports',
        label: 'Meldungen',
        icon: Flag,
        allowed: (p) => p.includes('reports') || p.includes('community'),
        count: (o) => o.reports?.open,
        countLabel: 'offene Meldungen',
      },
      {
        // Decided in the moderation area of Taleshelf itself.
        href: '/moderation/verification',
        match: '/verification',
        label: 'Verifizierungen',
        icon: BadgeCheck,
        allowed: (p) => p.includes('reports'),
        count: (o) => o.verifications?.open,
        countLabel: 'offene Verifizierungen',
      },
      {
        href: '/staff/sanctions',
        match: '/sanctions',
        label: 'Sperren',
        icon: Ban,
        allowed: (p) => p.includes('reports') || p.includes('community'),
      },
    ],
  },
  {
    label: 'Produkt',
    items: [
      {
        href: '/staff/ideas',
        match: '/ideas',
        label: 'Ideen',
        icon: Lightbulb,
        allowed: (p) => p.includes('ideas'),
        count: (o) => o.ideas?.review,
        countLabel: 'Ideen in Prüfung',
      },
      {
        href: '/staff/roadmap',
        match: '/roadmap',
        label: 'Roadmap',
        icon: Map,
        allowed: (p) => p.includes('roadmap'),
      },
      {
        href: '/staff/faq',
        match: '/faq',
        label: 'FAQ',
        icon: BookOpen,
        allowed: (p) => p.includes('content'),
      },
    ],
  },
  {
    label: 'Verwaltung',
    items: [
      {
        href: '/staff/team',
        match: '/team',
        label: 'Team & Rollen',
        icon: Users,
        allowed: (p) => p.includes('team'),
      },
      {
        href: '/staff/audit',
        match: '/audit',
        label: 'Audit-Protokoll',
        icon: ClipboardList,
        allowed: (p) => p.includes('audit'),
      },
    ],
  },
];
function isActive(path: string, match: string) {
  return match === '/' ? path === '/' : path === match || path.startsWith(match + '/');
}
export function useStaffOverview() {
  return useQuery({
    queryKey: ['staff', 'overview'],
    queryFn: () => api<StaffOverview>('/staff/overview'),
    refetchInterval: 60000,
  });
}

function Sidebar({ path, onNavigate }: { path: string; onNavigate: () => void }) {
  const staff = useStaff();
  const t = useT();
  const overview = useStaffOverview();
  return (
    <>
      <PortalLink href="/staff" className="sp-sidebar-brand" onClick={onNavigate}>
        <Logo product="Staff" />
      </PortalLink>
      <nav className="sp-sidebar-nav" aria-label={t('Staff-Navigation')}>
        {groups.map((group) => {
          const items = group.items.filter((item) => item.allowed(staff.permissions));
          if (!items.length) return null;
          return (
            <div key={group.label} className="sp-sidebar-group">
              <span className="sp-sidebar-label">{t(group.label)}</span>
              {items.map((item) => {
                const count = overview.data ? item.count?.(overview.data) : undefined;
                return (
                  <PortalLink
                    key={item.href}
                    href={item.href}
                    className="sp-sidebar-link"
                    aria-current={isActive(path, item.match) ? 'page' : undefined}
                    onClick={onNavigate}
                  >
                    <item.icon size={17} />
                    <span>{t(item.label)}</span>
                    {count !== undefined && (
                      <span
                        className={cx('sp-count', !count && 'is-zero')}
                        title={count + ' ' + t(item.countLabel ?? '')}
                      >
                        {count}
                      </span>
                    )}
                  </PortalLink>
                );
              })}
            </div>
          );
        })}
      </nav>
      <div className="sp-sidebar-foot">
        <PortalLink href="/support" className="sp-sidebar-link is-muted">
          <LifeBuoy size={16} />
          <span>{t('Supportseite')}</span>
          <ArrowUpRight size={14} />
        </PortalLink>
        <PortalLink href="/" className="sp-sidebar-link is-muted">
          <ArrowUpRight size={16} />
          <span>{t('Zu Taleshelf')}</span>
        </PortalLink>
        <PortalLink href="/support/changelog" className="sp-version-chip">
          Taleshelf v{APP_VERSION}
        </PortalLink>
      </div>
    </>
  );
}

function Workspace({ children }: { children: ReactNode }) {
  const path = usePathname() ?? '/';
  const t = useT();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);
  const current = groups
    .flatMap((g) => g.items)
    .filter((item) => isActive(path, item.match))
    .at(-1);
  return (
    <div className={cx('sp-staff', open && 'is-nav-open')}>
      <a className="sp-skip" href="#staff-main">
        {t('Zum Inhalt springen')}
      </a>
      <aside className="sp-sidebar" id="sp-staff-sidebar">
        <Sidebar path={path} onNavigate={() => setOpen(false)} />
      </aside>
      {open && <div className="sp-sidebar-overlay" onClick={() => setOpen(false)} />}
      <div className="sp-staff-body">
        <header className="sp-staff-top">
          <button
            type="button"
            className="sp-icon-btn sp-menu-toggle"
            aria-label={open ? t('Navigation schließen') : t('Navigation öffnen')}
            aria-expanded={open}
            aria-controls="sp-staff-sidebar"
            onClick={() => setOpen(!open)}
          >
            {open ? <X size={20} /> : <MenuIcon size={20} />}
          </button>
          <div className="sp-crumbs">
            <span>Staff</span>
            {current && (
              <>
                <span aria-hidden="true">/</span>
                <strong>{t(current.label)}</strong>
              </>
            )}
          </div>
          <div className="sp-staff-actions">
            <PresenceStack />
            <LanguageMenu />
            <ThemeToggle />
            <UserMenu />
          </div>
        </header>
        <main id="staff-main" className="sp-staff-main">
          {children}
        </main>
      </div>
    </div>
  );
}

function Gate({ children }: { children: ReactNode }) {
  const { session, ready } = useSupport();
  const t = useT();
  const identity = useQuery({
    queryKey: ['staff', 'me'],
    queryFn: () => api<StaffIdentity>('/staff/me'),
    enabled: !!session.user,
    retry: false,
    staleTime: 30000,
    refetchInterval: 30000,
  });
  if (!ready || (session.user && identity.isPending))
    return (
      <div className="sp-gate">
        <Loading label={t('Staff-Panel wird geladen …')} />
      </div>
    );
  if (!session.user)
    return (
      <div className="sp-gate">
        <Logo product="Staff" />
        <LoginPrompt
          title={t('Willkommen im Staff-Panel')}
          text={t(
            'Melde dich mit deinem Taleshelf-Konto an. Zugang erhalten Konten mit einer Teamrolle.',
          )}
          returnTo="/staff"
        />
      </div>
    );
  if (identity.isError || !identity.data)
    return (
      <div className="sp-gate">
        <Logo product="Staff" />
        <div className="sp-login-card">
          <span className="sp-empty-icon">
            <ShieldAlert size={22} />
          </span>
          <strong>{t('Kein Zugang zum Staff-Panel')}</strong>
          <p>
            {identity.error instanceof ApiError && identity.error.status === 403
              ? t('Dein Konto hat derzeit keine Teamrolle. Ein Admin kann dir eine Rolle zuweisen.')
              : (identity.error?.message ?? t('Unbekannter Fehler.'))}
          </p>
          <PortalLink className="sp-btn sp-btn-secondary" href="/support">
            {t('Zur Supportseite')}
          </PortalLink>
        </div>
      </div>
    );
  return <StaffIdentityProvider identity={identity.data}>{children}</StaffIdentityProvider>;
}

export function StaffShell({ children }: { children: ReactNode }) {
  return (
    <Gate>
      <PresenceProvider>
        <Workspace>{children}</Workspace>
      </PresenceProvider>
    </Gate>
  );
}

/** Page-level guard for areas a role may not open by URL. */
export function RequirePermission({
  permission,
  children,
}: {
  permission: StaffPermission | StaffPermission[];
  children: ReactNode;
}) {
  const staff = useStaff();
  const t = useT();
  const needed = Array.isArray(permission) ? permission : [permission];
  if (!needed.some((p) => staff.permissions.includes(p)))
    return (
      <div className="sp-empty">
        <span className="sp-empty-icon">
          <ShieldAlert size={22} />
        </span>
        <strong>{t('Dieser Bereich gehört nicht zu deiner Rolle.')}</strong>
        <p>{t('Frag einen Admin, wenn du hier mitarbeiten möchtest.')}</p>
        <PortalLink className="sp-btn sp-btn-secondary" href="/staff">
          {t('Zur Übersicht')}
        </PortalLink>
      </div>
    );
  return <>{children}</>;
}
