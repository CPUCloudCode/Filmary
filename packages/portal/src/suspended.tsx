'use client';
import { useQuery } from '@tanstack/react-query';
import type { OwnRestriction } from '@filmary/contracts';
import { Ban, ShieldAlert } from 'lucide-react';
import { api } from '@filmary/ui/api';
import { PortalLink } from './links';
import { useSupport } from './session';

function untilText(endsAt: string | null | undefined, zone = 'Europe/Berlin') {
  if (!endsAt) return 'bis auf Weiteres';
  const date = new Date(endsAt);
  if (Number.isNaN(date.getTime())) return 'bis auf Weiteres';
  return (
    'bis ' +
    new Intl.DateTimeFormat('de-DE', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: zone,
    }).format(date) +
    ' Uhr'
  );
}

/** Landing page after a sign-in attempt with a suspended account (support and staff). */
export function AccountSuspendedPage() {
  const query = useQuery({
    queryKey: ['auth', 'suspension'],
    queryFn: () =>
      api<{ restriction: OwnRestriction | null; contact: string | null }>('/auth/suspension'),
    retry: false,
  });
  const info = query.data?.restriction;
  const contact = query.data?.contact;
  return (
    <div className="sp-login-card">
      <span className="sp-empty-icon is-danger">
        <Ban size={22} />
      </span>
      <strong>{info ? 'Dein Konto ist gesperrt' : 'Kontostatus'}</strong>
      {info ? (
        <>
          <p>Die Moderation hat dein Konto {untilText(info.endsAt)} gesperrt.</p>
          <p>
            <b>Grund:</b> {info.reason}
          </p>
        </>
      ) : (
        <p>
          {query.isPending
            ? 'Kontostatus wird geladen …'
            : 'Melde dich an, um deinen aktuellen Kontostatus zu prüfen.'}
        </p>
      )}
      <p className="sp-muted sp-small">
        Wenn du die Entscheidung für falsch hältst, schreib uns über die Kontaktadresse in der
        Datenschutzerklärung.
      </p>
      <div className="sp-inline-actions">
        {contact && (
          <a
            className="sp-btn sp-btn-primary"
            href={
              'mailto:' +
              contact +
              '?subject=' +
              encodeURIComponent('Einspruch gegen eine Kontosperre')
            }
          >
            Einspruch per E-Mail
          </a>
        )}
        {!info && !query.isPending && (
          <a className="sp-btn sp-btn-primary" href="/api/auth/login">
            Anmelden
          </a>
        )}
        <PortalLink className="sp-btn sp-btn-secondary" href="/guidelines">
          Community-Richtlinien
        </PortalLink>
        <PortalLink className="sp-btn sp-btn-ghost" href="/privacy">
          Datenschutz
        </PortalLink>
      </div>
    </div>
  );
}

/** Timeout notice on the support site while the signed-in account is restricted. */
export function RestrictionBanner() {
  const { session } = useSupport();
  const restriction = session.restriction;
  if (!restriction || restriction.kind !== 'MUTE') return null;
  return (
    <div className="sp-restriction" role="status">
      <div className="sp-container">
        <ShieldAlert size={18} />
        <p>
          Dein Konto ist {untilText(restriction.endsAt, session.user?.timezone)} eingeschränkt. Du
          kannst Anfragen stellen und lesen, aber keine Ideen oder Kommentare veröffentlichen.{' '}
          <strong>Grund: {restriction.reason}</strong>
        </p>
      </div>
    </div>
  );
}
