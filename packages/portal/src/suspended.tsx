'use client';
import { useQuery } from '@tanstack/react-query';
import type { OwnRestriction } from '@taleshelf/contracts';
import { Ban, ShieldAlert } from 'lucide-react';
import { api } from '@taleshelf/ui/api';
import { PortalLink } from './links';
import { useSupport } from './session';
import { usePortalI18n } from './i18n';

function untilText(
  t: (s: string, v?: Record<string, string>) => string,
  intl: string,
  endsAt: string | null | undefined,
  zone = 'Europe/Berlin',
) {
  if (!endsAt) return t('bis auf Weiteres');
  const date = new Date(endsAt);
  if (Number.isNaN(date.getTime())) return t('bis auf Weiteres');
  return t('bis {date}', {
    date: new Intl.DateTimeFormat(intl, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: zone,
    }).format(date),
  });
}

/** Landing page after a sign-in attempt with a suspended account (support and staff). */
export function AccountSuspendedPage() {
  const query = useQuery({
    queryKey: ['auth', 'suspension'],
    queryFn: () =>
      api<{ restriction: OwnRestriction | null; contact: string | null }>('/auth/suspension'),
    retry: false,
  });
  const { t, intl } = usePortalI18n();
  const info = query.data?.restriction;
  const contact = query.data?.contact;
  return (
    <div className="sp-login-card">
      <span className="sp-empty-icon is-danger">
        <Ban size={22} />
      </span>
      <strong>{info ? t('Dein Konto ist gesperrt') : t('Kontostatus')}</strong>
      {info ? (
        <>
          <p>
            {t('Die Moderation hat dein Konto {until} gesperrt.', {
              until: untilText(t, intl, info.endsAt),
            })}
          </p>
          <p>
            <b>{t('Grund')}:</b> {info.reason}
          </p>
        </>
      ) : (
        <p>
          {query.isPending
            ? t('Kontostatus wird geladen …')
            : t('Melde dich an, um deinen aktuellen Kontostatus zu prüfen.')}
        </p>
      )}
      <p className="sp-muted sp-small">
        {t(
          'Wenn du die Entscheidung für falsch hältst, schreib uns über die Kontaktadresse in der Datenschutzerklärung.',
        )}
      </p>
      <div className="sp-inline-actions">
        {contact && (
          <a
            className="sp-btn sp-btn-primary"
            href={
              'mailto:' +
              contact +
              '?subject=' +
              encodeURIComponent(t('Einspruch gegen eine Kontosperre'))
            }
          >
            {t('Einspruch per E-Mail')}
          </a>
        )}
        {!info && !query.isPending && (
          <a className="sp-btn sp-btn-primary" href="/api/auth/login">
            {t('Anmelden')}
          </a>
        )}
        <PortalLink className="sp-btn sp-btn-secondary" href="/guidelines">
          {t('Community-Richtlinien')}
        </PortalLink>
        <PortalLink className="sp-btn sp-btn-ghost" href="/privacy">
          {t('Datenschutz')}
        </PortalLink>
      </div>
    </div>
  );
}

/** Timeout notice on the support site while the signed-in account is restricted. */
export function RestrictionBanner() {
  const { session } = useSupport();
  const { t, intl } = usePortalI18n();
  const restriction = session.restriction;
  if (!restriction || restriction.kind !== 'MUTE') return null;
  return (
    <div className="sp-restriction" role="status">
      <div className="sp-container">
        <ShieldAlert size={18} />
        <p>
          {t(
            'Dein Konto ist {until} eingeschränkt. Du kannst Anfragen stellen und lesen, aber keine Ideen oder Kommentare veröffentlichen.',
            { until: untilText(t, intl, restriction.endsAt, session.user?.timezone) },
          )}{' '}
          <strong>
            {t('Grund')}: {restriction.reason}
          </strong>
        </p>
      </div>
    </div>
  );
}
