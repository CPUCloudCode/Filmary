'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Ban, Plus, ShieldCheck } from 'lucide-react';
import { Dialog } from '@filmary/ui';
import {
  sanctionDurations,
  sanctionKindLabels,
  type SanctionKind,
  type SupportPage,
  type UserSanction,
} from '@filmary/contracts';
import { api } from './api';
import { PortalLink } from './links';
import { useStaff, useSupport } from './session';
import {
  Avatar,
  ConfirmButton,
  Dropdown,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  PageHeader,
  Pager,
  Segmented,
  Time,
  cx,
} from './ui';

function SanctionForm({ onClose }: { onClose: () => void }) {
  const { run, busy } = useSupport();
  const staff = useStaff();
  const canSuspend = staff.permissions.includes('reports');
  const [username, setUsername] = useState('');
  const [kind, setKind] = useState<SanctionKind>('MUTE');
  const [hours, setHours] = useState('24');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  return (
    <form
      className="sp-form"
      onSubmit={(event) => {
        event.preventDefault();
        void run(
          '/staff/sanctions',
          {
            username: username.trim().replace(/^@/, ''),
            kind,
            hours: hours ? Number(hours) : null,
            reason,
            note,
          },
          { success: sanctionKindLabels[kind] + ' gilt ab sofort', done: onClose },
        );
      }}
    >
      <fieldset disabled={busy}>
        <Field label="Benutzername">
          <div className="sp-input-prefix">
            <span>@</span>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              minLength={3}
              maxLength={25}
              autoComplete="off"
            />
          </div>
        </Field>
        <div className="sp-field">
          <span className="sp-field-label">Art</span>
          <Segmented
            label="Art"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'MUTE', label: 'Timeout' },
              ...(canSuspend ? [{ value: 'SUSPEND' as const, label: 'Kontosperre' }] : []),
            ]}
          />
          <small className="sp-field-hint">
            {kind === 'MUTE'
              ? 'Kann lesen und die Bibliothek pflegen, aber nichts veröffentlichen, kommentieren oder das öffentliche Profil ändern.'
              : 'Wird sofort abgemeldet und kann sich bis zum Ablauf nicht anmelden.'}
          </small>
        </div>
        <div className="sp-field">
          <span className="sp-field-label">Dauer</span>
          <Dropdown
            label="Dauer"
            value={hours}
            onChange={setHours}
            options={sanctionDurations.map((d) => ({
              value: d.hours === null ? '' : String(d.hours),
              label: d.label,
            }))}
          />
        </div>
        <Field
          label="Begründung für die Person"
          hint="Sieht die Person im Hinweis bzw. auf der Sperrseite."
        >
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
            minLength={5}
            maxLength={500}
            rows={2}
          />
        </Field>
        <Field label="Interne Notiz (optional)">
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={1000}
            rows={2}
          />
        </Field>
        <div className="sp-form-foot">
          <button type="button" className="sp-btn sp-btn-ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className="sp-btn sp-btn-danger-solid">
            {sanctionKindLabels[kind]} verhängen
          </button>
        </div>
      </fieldset>
    </form>
  );
}

export function SanctionsPage() {
  const { run } = useSupport();
  const staff = useStaff();
  const [active, setActive] = useState<'1' | '0'>('1');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const query = useQuery({
    queryKey: ['staff', 'sanctions', active, page],
    queryFn: () =>
      api<SupportPage<UserSanction>>('/staff/sanctions?active=' + active + '&page=' + page),
  });
  return (
    <>
      <PageHeader
        eyebrow="Moderation"
        title="Sperren & Timeouts"
        description="Aktive Einschränkungen von Konten. Timeouts verhindern das Veröffentlichen, Kontosperren den Zugang. Alles wird im Audit-Protokoll festgehalten."
        actions={
          <button type="button" className="sp-btn sp-btn-primary" onClick={() => setCreating(true)}>
            <Plus size={17} /> Konto einschränken
          </button>
        }
      />
      <div className="sp-toolbar">
        <Segmented
          label="Anzeige"
          value={active}
          onChange={(value) => {
            setActive(value);
            setPage(1);
          }}
          options={[
            { value: '1', label: 'Aktiv' },
            { value: '0', label: 'Alle' },
          ]}
        />
      </div>
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : !query.data.items.length ? (
        <EmptyState
          icon={<ShieldCheck size={22} />}
          title={active === '1' ? 'Keine aktiven Einschränkungen' : 'Noch keine Maßnahmen'}
          text="Maßnahmen entstehen aus Meldungen oder über „Konto einschränken“."
        />
      ) : (
        <>
          <div className="sp-list sp-card">
            {query.data.items.map((x) => {
              const mayLift =
                x.kind === 'MUTE'
                  ? staff.permissions.includes('reports') || staff.permissions.includes('community')
                  : staff.permissions.includes('reports');
              return (
                <div key={x.id} className={cx('sp-sanction-row', !x.active && 'is-past')}>
                  <Avatar name={x.user?.displayName ?? '?'} size={36} />
                  <div className="sp-sanction-main">
                    <strong>
                      {x.user ? (
                        <PortalLink href={'/u/' + x.user.username} target="_blank">
                          {x.user.displayName} <small>@{x.user.username}</small>{' '}
                          <ArrowUpRight size={12} />
                        </PortalLink>
                      ) : (
                        'Gelöschtes Konto'
                      )}
                    </strong>
                    <span className="sp-sanction-reason">{x.reason}</span>
                    <small>
                      von {x.createdBy?.displayName ?? 'Gelöschtes Konto'} ·{' '}
                      <Time date={x.createdAt} />
                      {x.ticketId && (
                        <>
                          {' · '}
                          <PortalLink href={'/staff/reports/' + x.ticketId}>Zur Meldung</PortalLink>
                        </>
                      )}
                      {x.note && <> · Notiz: {x.note}</>}
                    </small>
                  </div>
                  <div className="sp-sanction-state">
                    <span className={cx('sp-chip', x.active ? 'is-danger' : 'is-muted')}>
                      {x.kind === 'SUSPEND' && <Ban size={12} />}
                      {sanctionKindLabels[x.kind]}
                    </span>
                    <small>
                      {x.liftedAt ? (
                        <>
                          aufgehoben <Time date={x.liftedAt} relative />
                        </>
                      ) : x.endsAt ? (
                        <>
                          {x.active ? 'bis ' : 'abgelaufen '}
                          <Time date={x.endsAt} />
                        </>
                      ) : (
                        'bis zur Aufhebung'
                      )}
                    </small>
                    {x.active && mayLift && (
                      <ConfirmButton
                        confirm="Wirklich aufheben?"
                        onConfirm={() =>
                          void run('/staff/sanctions/' + x.id + '/lift', undefined, {
                            success: 'Aufgehoben',
                          })
                        }
                      >
                        Aufheben
                      </ConfirmButton>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <Pager page={page} more={query.data.hasMore} change={setPage} />
        </>
      )}
      <Dialog
        open={creating}
        onOpenChange={setCreating}
        title="Konto einschränken"
        description="Für Fälle ohne Meldung. Bei Meldungen die Maßnahme direkt dort wählen."
      >
        {creating && <SanctionForm onClose={() => setCreating(false)} />}
      </Dialog>
    </>
  );
}
