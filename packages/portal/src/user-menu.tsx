'use client';
import {
  ChevronDown,
  Inbox,
  Lightbulb,
  LogOut,
  Monitor,
  Moon,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  UserRound,
  LifeBuoy,
  ArrowUpRight,
} from 'lucide-react';
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from '@filmary/ui';
import { APP_VERSION, staffRoles, type StaffRole } from '@filmary/contracts';
import { api } from '@filmary/ui/api';
import { PortalLink, usePortalLinks } from './links';
import { isStaffSession, useOptionalStaff, useSupport } from './session';
import { themeLabels, useTheme, type ThemePreference } from './theme';
import { Avatar, loginHref, RoleBadge } from './ui';

export function ThemeToggle() {
  const { resolved, set } = useTheme();
  const next = resolved === 'dark' ? 'light' : 'dark';
  const label = next === 'light' ? 'Helles Design' : 'Dunkles Design';
  return (
    <button
      type="button"
      className="sp-icon-btn"
      onClick={() => set(next)}
      aria-label={label}
      title={label}
    >
      {resolved === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}

const themeIcons = { system: Monitor, light: Sun, dark: Moon };

export function UserMenu({ compact = false }: { compact?: boolean }) {
  const { session, ready, toast } = useSupport();
  const { app } = usePortalLinks();
  const staff = useOptionalStaff();
  const theme = useTheme();
  if (!ready) return <span className="sp-avatar-skeleton" aria-hidden="true" />;
  const user = session.user;
  if (!user)
    return (
      <a
        className="sp-btn sp-btn-primary sp-btn-sm"
        href={loginHref(
          typeof window === 'undefined' ? '/' : window.location.pathname + window.location.search,
        )}
      >
        Anmelden
      </a>
    );
  // The session carries staff roles in lower case; the staff panel knows the exact set.
  const roles = staff
    ? staff.roles
    : session.roles
        .map((r) => r.toUpperCase())
        .filter((r): r is StaffRole => (staffRoles as readonly string[]).includes(r));
  async function logout() {
    try {
      const data = await api<{ url: string }>(
        '/auth/logout',
        { method: 'POST' },
        session.csrfToken,
      );
      window.location.assign(data.url);
    } catch (failure) {
      toast(failure instanceof Error ? failure.message : 'Abmelden fehlgeschlagen.', 'error');
    }
  }
  return (
    <Menu>
      <MenuTrigger
        className={'sp-user-trigger' + (compact ? ' is-compact' : '')}
        aria-label="Konto"
      >
        <Avatar name={user.displayName} src={user.avatarUrl} size={30} />
        {!compact && <span className="sp-user-name">{user.displayName}</span>}
        <ChevronDown size={15} className="sp-user-chevron" />
      </MenuTrigger>
      <MenuContent className="sp-user-menu">
        <MenuLabel className="sp-user-head">
          <Avatar name={user.displayName} src={user.avatarUrl} size={40} />
          <span>
            <strong>{user.displayName}</strong>
            <small>@{user.username}</small>
          </span>
        </MenuLabel>
        {roles.length > 0 && (
          <div className="sp-user-roles">
            {[...new Set(roles)].map((r) => (
              <RoleBadge key={r} role={r} />
            ))}
          </div>
        )}
        <MenuSeparator />
        <MenuItem asChild>
          <PortalLink href="/support/tickets">
            <Inbox size={16} /> Meine Anfragen
          </PortalLink>
        </MenuItem>
        <MenuItem asChild>
          <PortalLink href="/support/ideas?mine=1">
            <Lightbulb size={16} /> Meine Ideen
          </PortalLink>
        </MenuItem>
        <MenuItem asChild>
          <PortalLink href={'/u/' + user.username}>
            <UserRound size={16} /> Profil in Filmary
            <ArrowUpRight size={14} className="sp-menu-end" />
          </PortalLink>
        </MenuItem>
        <MenuItem asChild>
          <PortalLink href="/settings">
            <Settings size={16} /> Einstellungen
            <ArrowUpRight size={14} className="sp-menu-end" />
          </PortalLink>
        </MenuItem>
        {app === 'staff' ? (
          <MenuItem asChild>
            <PortalLink href="/support">
              <LifeBuoy size={16} /> Öffentliche Supportseite
            </PortalLink>
          </MenuItem>
        ) : (
          isStaffSession(session) && (
            <MenuItem asChild>
              <PortalLink href="/staff">
                <ShieldCheck size={16} /> Staff-Panel
              </PortalLink>
            </MenuItem>
          )
        )}
        <MenuSeparator />
        <MenuLabel>Darstellung</MenuLabel>
        <MenuRadioGroup
          value={theme.preference}
          onValueChange={(value) => theme.set(value as ThemePreference)}
        >
          {(['system', 'light', 'dark'] as const).map((value) => {
            const Icon = themeIcons[value];
            return (
              <MenuRadioItem key={value} value={value}>
                <Icon size={15} /> {themeLabels[value]}
              </MenuRadioItem>
            );
          })}
        </MenuRadioGroup>
        <MenuSeparator />
        <MenuItem asChild>
          <PortalLink href="/support/changelog" className="sp-menu-version">
            <Sparkles size={16} /> Neuigkeiten
            <span className="sp-version-chip">v{APP_VERSION}</span>
          </PortalLink>
        </MenuItem>
        <MenuItem className="menu-item-danger" onSelect={() => void logout()}>
          <LogOut size={16} /> Abmelden
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
