'use client';
import Link from 'next/link';
import {
  ChevronRight,
  Globe,
  Menu as MenuIcon,
  Moon,
  Settings,
  Shield,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { useId, useState } from 'react';
import { APP_VERSION, isLocale, locales } from '@taleshelf/contracts';
import { Button, Dialog, Select } from '@taleshelf/ui';
import { useTheme } from '@taleshelf/ui/theme';
import { useI18n, type MessageKey } from '../../i18n';
import { localeNames } from '../../i18n/core';
import { loginHref } from '../../lib/hooks';
import { useAppShell } from '../../lib/native/shell-context';
import { Avatar } from '../shared/media/media';
import { useSession } from './providers';
import { legalLinks, siteLinks, type SiteLink } from './site-links';
import { SocialLinks } from './social-links';

function Group({
  title,
  items,
  tiles = false,
}: {
  title: MessageKey;
  items: SiteLink[];
  tiles?: boolean;
}) {
  const { t } = useI18n();
  const { session } = useSession();
  const id = useId();
  const shown = items.filter((item) => !item.account || session.user);
  if (!shown.length) return null;
  return (
    <nav className="site-menu-group" aria-labelledby={id}>
      <h3 id={id}>{t(title)}</h3>
      <ul className={tiles ? 'site-menu-tiles' : 'site-menu-rows'}>
        {shown.map((item) => (
          <li key={item.href}>
            <Link href={item.href}>
              <item.icon size={tiles ? 21 : 18} strokeWidth={1.8} aria-hidden="true" />
              <span>{t(item.key)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Account({ path }: { path: string }) {
  const { t } = useI18n();
  const { session } = useSession();
  const { user } = session;
  if (!user)
    return (
      <div className="site-menu-guest">
        <p>{t('site.guest')}</p>
        <div className="button-row">
          <Button asChild>
            <a href={loginHref(path, true)}>{t('nav.register')}</a>
          </Button>
          <Button asChild variant="secondary">
            <a href={loginHref(path)}>{t('nav.login')}</a>
          </Button>
        </div>
      </div>
    );
  return (
    <div className="site-menu-account">
      <Link href={'/u/' + user.username}>
        <Avatar name={user.displayName} src={user.avatarUrl} size="sm" />
        <span>
          <strong>{user.displayName}</strong>
          <small>{t('site.viewProfile')}</small>
        </span>
        <ChevronRight size={17} aria-hidden="true" />
      </Link>
      <Link href="/settings" className="site-menu-settings" aria-label={t('nav.settings')}>
        <Settings size={20} strokeWidth={1.8} aria-hidden="true" />
      </Link>
    </div>
  );
}

function Preferences() {
  const { t, locale, setLocale } = useI18n();
  const { resolved, set } = useTheme();
  return (
    <div className="site-menu-preferences">
      <div className="segmented" role="group" aria-label={t('settings.theme')}>
        {(['light', 'dark'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={resolved === value}
            onClick={() => set(value)}
          >
            {value === 'light' ? (
              <Sun size={15} aria-hidden="true" />
            ) : (
              <Moon size={15} aria-hidden="true" />
            )}
            {t(value === 'light' ? 'settings.themeLight' : 'settings.themeDark')}
          </button>
        ))}
      </div>
      <div className="site-menu-language">
        <Globe size={16} aria-hidden="true" />
        <Select
          label={t('nav.language')}
          value={locale}
          onValueChange={(value) => isLocale(value) && setLocale(value)}
        >
          {locales.map((code) => (
            <option key={code} value={code} lang={code}>
              {localeNames[code]}
            </option>
          ))}
        </Select>
      </div>
    </div>
  );
}

/**
 * Last tab on phones: every area in one sheet. The footer sits below an endless feed there, and
 * the apps have none.
 */
export function SiteMenuTab({ path }: { path: string }) {
  const { t } = useI18n();
  const { session } = useSession();
  const shell = useAppShell();
  const [open, setOpen] = useState(false);
  const has = (...roles: string[]) => session.roles.some((role) => roles.includes(role));
  const moderator = has('admin', 'moderator');
  const staff = moderator || has('developer', 'support', 'community_expert', 'editor');
  return (
    <>
      <button
        type="button"
        className="tabbar-link"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <MenuIcon size={21} strokeWidth={1.8} aria-hidden="true" />
        <span>{t('site.menu')}</span>
      </button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t('site.title')}
        description={t('site.text')}
        hideHeader
        className="site-menu"
        closeLabel={t('common.close')}
      >
        <div
          className="site-menu-body"
          onClick={(event) => {
            // Any link leaves the sheet, also one to the page that is already open.
            if ((event.target as Element).closest('a')) setOpen(false);
          }}
        >
          <Account path={path} />
          <Group title="footer.discover" items={siteLinks.discover} tiles />
          <Group title="footer.yours" items={siteLinks.yours} />
          <Group title="site.together" items={siteLinks.together} />
          <Group title="site.help" items={siteLinks.help} />
          {staff && (
            <nav className="site-menu-group" aria-label={t('menu.team')}>
              <h3>{t('menu.team')}</h3>
              <ul className="site-menu-rows">
                {moderator && (
                  <li>
                    <Link href="/moderation">
                      <Shield size={18} strokeWidth={1.8} aria-hidden="true" />
                      <span>{t('menu.moderation')}</span>
                    </Link>
                  </li>
                )}
                <li>
                  <a href="/staff">
                    <ShieldCheck size={18} strokeWidth={1.8} aria-hidden="true" />
                    <span>{t('menu.staff')}</span>
                  </a>
                </li>
              </ul>
            </nav>
          )}
          <Preferences />
          <footer className="site-menu-about">
            <SocialLinks />
            <ul>
              {legalLinks
                .filter((link) => !shell || link.href !== '/download')
                .map((link) => (
                  <li key={link.href}>
                    <Link href={link.href}>{t(link.key)}</Link>
                  </li>
                ))}
            </ul>
            <p>Taleshelf {APP_VERSION}</p>
          </footer>
        </div>
      </Dialog>
    </>
  );
}
