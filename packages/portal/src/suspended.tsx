'use client';
import { useEffect, useState } from 'react';
import { Ban, ShieldAlert } from 'lucide-react';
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
  const [info, setInfo] = useState<{ reason: string; until: string | null } | null>(null);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    setInfo({ reason: (query.get('reason') ?? '').slice(0, 500), until: query.get('until') });
  }, []);
  return (
    <div className="sp-login-card">
      <span className="sp-empty-icon is-danger">
        <Ban size={22} />
      </span>
      <strong>Dein Konto ist gesperrt</strong>
      <p>
        Die Moderation hat dein Konto {untilText(info?.until)} gesperrt. Solange kannst du dich
        weder bei Filmary noch im Support anmelden.
      </p>
      {info?.reason && (
        <p>
          <b>Grund:</b> {info.reason}
        </p>
      )}
      <p className="sp-muted sp-small">
        Wenn du die Entscheidung für falsch hältst, schreib uns über die Kontaktadresse in der
        Datenschutzerklärung.
      </p>
      <div className="sp-inline-actions">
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
