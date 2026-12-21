'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Ban, Plus, ShieldCheck } from 'lucide-react';
import { Dialog } from '@taleshelf/ui';
import {
  sanctionDurations,
  sanctionKindLabels,
  type SanctionKind,
  type SupportPage,
  type UserSanction,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { PortalLink } from './links';
import { useStaff, useSupport } from './session';
import { useT } from './i18n';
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
  const t = useT();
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
          {
            success: t('{kind} gilt ab sofort', { kind: t(sanctionKindLabels[kind]) }),
            done: onClose,
          },
        );
      }}
    >
      <fieldset disabled={busy}>
        <Field label={t('Benutzername')}>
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
          <span className="sp-field-label">{t('Art')}</span>
          <Segmented
            label={t('Art')}
            value={kind}
            onChange={setKind}
            options={[
              { value: 'MUTE', label: t('Timeout') },
              ...(canSuspend ? [{ value: 'SUSPEND' as const, label: t('Kontosperre') }] : []),
            ]}
          />
          <small className="sp-field-hint">
            {t(
              kind === 'MUTE'
                ? 'Kann lesen und die Bibliothek pflegen, aber nichts veröffentlichen, kommentieren oder das öffentliche Profil ändern.'
                : 'Wird sofort abgemeldet und kann sich bis zum Ablauf nicht anmelden.',
            )}
          </small>
        </div>
        <div className="sp-field">
          <span className="sp-field-label">{t('Dauer')}</span>
          <Dropdown
            label={t('Dauer')}
            value={hours}
            onChange={setHours}
            options={sanctionDurations.map((d) => ({
              value: d.hours === null ? '' : String(d.hours),
              label: t(d.label),
            }))}
          />
        </div>
        <Field
          label={t('Begründung für die Person')}
          hint={t('Sieht die Person im Hinweis bzw. auf der Sperrseite.')}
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
        <Field label={t('Interne Notiz (optional)')}>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={1000}
            rows={2}
          />
        </Field>
        <div className="sp-form-foot">
          <button type="button" className="sp-btn sp-btn-ghost" onClick={onClose}>
            {t('Abbrechen')}
          </button>
          <button type="submit" className="sp-btn sp-btn-danger-solid">
            {t('{kind} verhängen', { kind: t(sanctionKindLabels[kind]) })}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

export function SanctionsPage() {
  const { run } = useSupport();
  const t = useT();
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
        eyebrow={t('Moderation')}
        title={t('Sperren & Timeouts')}
        description={t(
          'Aktive Einschränkungen von Konten. Timeouts verhindern das Veröffentlichen, Kontosperren den Zugang. Alles wird im Audit-Protokoll festgehalten.',
        )}
        actions={
          staff.permissions.includes('reports') && (
            <button
              type="button"
              className="sp-btn sp-btn-primary"
              onClick={() => setCreating(true)}
            >
              <Plus size={17} /> {t('Konto einschränken')}
            </button>
          )
        }
      />
      <div className="sp-toolbar">
        <Segmented
          label={t('Anzeige')}
          value={active}
          onChange={(value) => {
            setActive(value);
            setPage(1);
          }}
          options={[
            { value: '1', label: t('Aktiv') },
            { value: '0', label: t('Alle') },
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
          title={active === '1' ? t('Keine aktiven Einschränkungen') : t('Noch keine Maßnahmen')}
          text={t('Maßnahmen entstehen aus Meldungen oder über „Konto einschränken“.')}
        />
      ) : (
        <>
          <div className="sp-list sp-card">
            {query.data.items.map((x) => (
              <div key={x.id} className={cx('sp-sanction-row', !x.active && 'is-past')}>
                <Avatar name={x.user?.displayName ?? '?'} src={x.user?.avatarUrl} size={36} />
                <div className="sp-sanction-main">
                  <strong>
                    {x.user ? (
                      <PortalLink href={'/u/' + x.user.username} target="_blank">
                        {x.user.displayName} <small>@{x.user.username}</small>{' '}
                        <ArrowUpRight size={12} />
                      </PortalLink>
                    ) : (
                      t('Gelöschtes Konto')
                    )}
                  </strong>
                  <span className="sp-sanction-reason">{x.reason}</span>
                  <small>
                    {t('von {name}', { name: x.createdBy?.displayName ?? t('Gelöschtes Konto') })} ·{' '}
                    <Time date={x.createdAt} />
                    {x.ticketId && (
                      <>
                        {' · '}
                        <PortalLink href={'/staff/reports/' + x.ticketId}>
                          {t('Zur Meldung')}
                        </PortalLink>
                      </>
                    )}
                    {x.note && (
                      <>
                        {' · '}
                        {t('Notiz')}: {x.note}
                      </>
                    )}
                  </small>
                </div>
                <div className="sp-sanction-state">
                  <span className={cx('sp-chip', x.active ? 'is-danger' : 'is-muted')}>
                    {x.kind === 'SUSPEND' && <Ban size={12} />}
                    {t(sanctionKindLabels[x.kind])}
                  </span>
                  <small>
                    {x.liftedAt ? (
                      <>
                        {t('aufgehoben')} <Time date={x.liftedAt} relative />
                      </>
                    ) : x.endsAt ? (
                      <>
                        {x.active ? t('bis') : t('abgelaufen')} <Time date={x.endsAt} />
                      </>
                    ) : (
                      t('bis zur Aufhebung')
                    )}
                  </small>
                  {x.active && x.canLift && (
                    <ConfirmButton
                      confirm={t('Wirklich aufheben?')}
                      onConfirm={() =>
                        void run('/staff/sanctions/' + x.id + '/lift', undefined, {
                          success: t('Aufgehoben'),
                        })
                      }
                    >
                      {t('Aufheben')}
                    </ConfirmButton>
                  )}
                </div>
              </div>
            ))}
          </div>
          <Pager page={page} more={query.data.hasMore} change={setPage} />
        </>
      )}
      <Dialog
        open={creating}
        onOpenChange={setCreating}
        title={t('Konto einschränken')}
        description={t('Für Fälle ohne Meldung. Bei Meldungen die Maßnahme direkt dort wählen.')}
      >
        {creating && <SanctionForm onClose={() => setCreating(false)} />}
      </Dialog>
    </>
  );
}
