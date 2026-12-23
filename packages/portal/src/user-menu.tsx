'use client';
import {
  ChevronDown,
  Globe,
  Inbox,
  Lightbulb,
  LogOut,
  Monitor,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
  Tag,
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
} from '@taleshelf/ui';
import { APP_VERSION, staffRoles, type StaffRole } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { PortalLink, usePortalLinks } from './links';
import { isStaffSession, useOptionalStaff, useSupport } from './session';
import { themeLabels, useTheme, type ThemePreference } from './theme';
import { Avatar, loginHref, RoleBadge } from './ui';
import { portalLocaleLabels, usePortalI18n, useT } from './i18n';
import { portalLocales, type PortalLocale } from './locale';

/** Interface language of the support site and staff panel (shared cookie with Taleshelf). */
export function LanguageMenu() {
  const { locale, setLocale, t } = usePortalI18n();
  return (
    <Menu>
      <MenuTrigger
        className="sp-lang-trigger"
        aria-label={t('Sprache: {language}', { language: portalLocaleLabels[locale] })}
        title={t('Sprache')}
      >
        <Globe size={16} />
        <span>{locale.toUpperCase()}</span>
      </MenuTrigger>
      <MenuContent>
        <MenuLabel>{t('Sprache')}</MenuLabel>
        <MenuRadioGroup value={locale} onValueChange={(value) => setLocale(value as PortalLocale)}>
          {portalLocales.map((value) => (
            <MenuRadioItem key={value} value={value}>
              {portalLocaleLabels[value]}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

export function ThemeToggle() {
  const { resolved, set } = useTheme();
  const t = useT();
  const next = resolved === 'dark' ? 'light' : 'dark';
  const label = next === 'light' ? t('Helles Design') : t('Dunkles Design');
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
  const { t, error, locale, setLocale } = usePortalI18n();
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
        {t('Anmelden')}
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
      toast(failure instanceof Error ? error(failure) : t('Abmelden fehlgeschlagen.'), 'error');
    }
  }
  return (
    <Menu>
      <MenuTrigger
        className={'sp-user-trigger' + (compact ? ' is-compact' : '')}
        aria-label={t('Konto')}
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
            <Inbox size={16} /> {t('Meine Anfragen')}
          </PortalLink>
        </MenuItem>
        <MenuItem asChild>
          <PortalLink href="/support/ideas?mine=1">
            <Lightbulb size={16} /> {t('Meine Ideen')}
          </PortalLink>
        </MenuItem>
        <MenuItem asChild>
          <PortalLink href={'/u/' + user.username}>
            <UserRound size={16} /> {t('Profil in Taleshelf')}
            <ArrowUpRight size={14} className="sp-menu-end" />
          </PortalLink>
        </MenuItem>
        <MenuItem asChild>
          <PortalLink href="/settings">
            <Settings size={16} /> {t('Einstellungen')}
            <ArrowUpRight size={14} className="sp-menu-end" />
          </PortalLink>
        </MenuItem>
        {app === 'staff' ? (
          <MenuItem asChild>
            <PortalLink href="/support">
              <LifeBuoy size={16} /> {t('Öffentliche Supportseite')}
            </PortalLink>
          </MenuItem>
        ) : (
          isStaffSession(session) && (
            <MenuItem asChild>
              <PortalLink href="/staff">
                <ShieldCheck size={16} /> {t('Staff-Panel')}
              </PortalLink>
            </MenuItem>
          )
        )}
        <MenuSeparator />
        <MenuLabel>{t('Darstellung')}</MenuLabel>
        <MenuRadioGroup
          className="sp-menu-segments"
          value={theme.preference}
          onValueChange={(value) => theme.set(value as ThemePreference)}
        >
          {(['system', 'light', 'dark'] as const).map((value) => {
            const Icon = themeIcons[value];
            return (
              <MenuRadioItem key={value} value={value}>
                <Icon size={15} /> {t(themeLabels[value])}
              </MenuRadioItem>
            );
          })}
        </MenuRadioGroup>
        <MenuSeparator />
        <MenuLabel>{t('Sprache')}</MenuLabel>
        <MenuRadioGroup
          className="sp-menu-segments"
          value={locale}
          onValueChange={(value) => setLocale(value as PortalLocale)}
        >
          {portalLocales.map((value) => (
            <MenuRadioItem key={value} value={value}>
              <Globe size={15} /> {portalLocaleLabels[value]}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
        <MenuSeparator />
        <MenuItem asChild>
          <PortalLink href="/support/changelog" className="sp-menu-version">
            <Tag size={16} /> {t('Neuigkeiten')}
            <span className="sp-version-chip">v{APP_VERSION}</span>
          </PortalLink>
        </MenuItem>
        <MenuItem className="menu-item-danger" onSelect={() => void logout()}>
          <LogOut size={16} /> {t('Abmelden')}
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
