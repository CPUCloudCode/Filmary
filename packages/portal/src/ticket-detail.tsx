'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpRight,
  BookOpen,
  Check,
  Clock3,
  Eye,
  EyeOff,
  Flag,
  History,
  LockKeyhole,
  MessageSquare,
  Send,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  sanctionDurations,
  sanctionKindLabels,
  splitReportReason,
  type SanctionKind,
  permissionsFor,
  ticketCategoryLabels,
  ticketPriorities,
  ticketPriorityLabels,
  ticketStatuses,
  ticketStatusLabels,
  type StaffMember,
  type SupportPerson,
  type SupportTicketDetail,
} from '@filmary/contracts';
import { api } from '@filmary/ui/api';
import { PortalLink, useAppAsset } from './links';
import { ReportReasonText } from './report-fields';
import { CoworkerBanner, useOptionalPresence } from './presence';
import { useOptionalStaff, useSupport } from './session';
import {
  Avatar,
  ErrorState,
  Loading,
  LoginPrompt,
  PageHeader,
  Dropdown,
  PriorityIcon,
  Segmented,
  Time,
  TicketStatusBadge,
  ToneDot,
  cx,
  toneOfTicket,
} from './ui';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@filmary/ui';

type Entry =
  | { kind: 'message'; at: string; m: SupportTicketDetail['messages'][number] }
  | { kind: 'event'; at: string; e: SupportTicketDetail['history'][number] };

function useTicket(id: string, page: number) {
  const presence = useOptionalPresence();
  // While teammates are on the same ticket, pick up their changes within seconds.
  const shared = !!presence?.others.some((p) => p.ticketId === id);
  return useQuery({
    queryKey: ['support', 'ticket', id, page],
    queryFn: () => api<SupportTicketDetail>('/support/tickets/' + id + '?page=' + page),
    refetchInterval: shared ? 5000 : 30000,
  });
}

/** Requester-facing progress: received → in progress → solved. */
function RequesterProgress({ status }: { status: string }) {
  const step = ['RESOLVED', 'CLOSED'].includes(status)
    ? 2
    : ['IN_PROGRESS', 'WAITING'].includes(status)
      ? 1
      : 0;
  const steps = ['Eingegangen', 'In Bearbeitung', 'Gelöst'];
  return (
    <ol className="sp-progress is-vertical" aria-label="Bearbeitungsstand">
      {steps.map((label, i) => (
        <li key={label} data-state={i < step ? 'done' : i === step ? 'current' : 'todo'}>
          <span className="sp-progress-dot">{i < step ? <Check size={12} /> : null}</span>
          <span>{label}</span>
        </li>
      ))}
    </ol>
  );
}

function Message({
  m,
  requesterId,
}: {
  m: SupportTicketDetail['messages'][number];
  requesterId?: string;
}) {
  const fromRequester = !!requesterId && m.author?.id === requesterId;
  return (
    <article className={cx('sp-message', m.internal && 'is-internal', !fromRequester && 'is-team')}>
      <Avatar name={m.author?.displayName ?? '?'} size={34} />
      <div className="sp-message-body">
        <header>
          <strong>{m.author?.displayName ?? 'Gelöschtes Konto'}</strong>
          {!fromRequester && !m.internal && (
            <span className="sp-team-tag">
              <ShieldCheck size={12} /> Filmary-Team
            </span>
          )}
          {m.internal && (
            <span className="sp-internal-tag">
              <LockKeyhole size={12} /> Interne Notiz
            </span>
          )}
          <Time date={m.createdAt} relative />
        </header>
        <div className="sp-prose">{m.body}</div>
      </div>
    </article>
  );
}

function Composer({ ticket, staff }: { ticket: SupportTicketDetail; staff: boolean }) {
  const { run, busy } = useSupport();
  const [mode, setMode] = useState<'reply' | 'note'>('reply');
  const [body, setBody] = useState('');
  const [waiting, setWaiting] = useState(true);
  const presence = useOptionalPresence();
  const typing = staff && body.trim().length > 0;
  useEffect(() => {
    presence?.setTyping(typing);
  }, [presence, typing]);
  if (ticket.status === 'CLOSED')
    return (
      <p className="sp-callout">
        <LockKeyhole size={16} /> Dieses Ticket ist geschlossen. Für ein neues Anliegen stelle bitte
        eine neue Anfrage.
      </p>
    );
  if (!staff && ticket.kind === 'REPORT')
    return ['RESOLVED', 'CLOSED'].includes(ticket.status) ? (
      <p className="sp-callout is-success">
        <Check size={16} /> Deine Meldung ist abgeschlossen. Die Entscheidung der Moderation steht
        oben.
      </p>
    ) : (
      <p className="sp-callout">
        <ShieldCheck size={16} /> Die Moderation prüft deine Meldung. Sobald sie entschieden hat,
        erfährst du es hier.
      </p>
    );
  const internal = staff && mode === 'note';
  return (
    <form
      className={cx('sp-composer', internal && 'is-internal')}
      onSubmit={async (event) => {
        event.preventDefault();
        const ok = await run(
          '/support/tickets/' + ticket.id + '/messages',
          { body, internal },
          { success: internal ? 'Notiz gespeichert' : 'Nachricht gesendet' },
        );
        if (!ok) return;
        setBody('');
        if (
          staff &&
          !internal &&
          waiting &&
          ticket.kind === 'SUPPORT' &&
          ticket.targetKind !== 'BOOK_PROPOSAL' &&
          ticket.status !== 'WAITING'
        ) {
          const fresh = await api<SupportTicketDetail>('/support/tickets/' + ticket.id);
          await run(
            '/staff/tickets/' + ticket.id,
            { status: 'WAITING', version: fresh.version },
            { method: 'PATCH' },
          );
        }
      }}
    >
      {staff && (
        <div className="sp-composer-tabs" role="tablist" aria-label="Art der Nachricht">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'reply'}
            onClick={() => setMode('reply')}
          >
            <MessageSquare size={15} /> Antworten
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'note'}
            onClick={() => setMode('note')}
          >
            <LockKeyhole size={15} /> Interne Notiz
          </button>
        </div>
      )}
      <label className="sr-only" htmlFor={'composer-' + ticket.id}>
        {internal ? 'Interne Notiz' : 'Deine Nachricht'}
      </label>
      <textarea
        id={'composer-' + ticket.id}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        required
        maxLength={10000}
        rows={4}
        placeholder={
          internal
            ? 'Nur für das Team sichtbar …'
            : staff
              ? 'Antwort an ' + (ticket.requester?.displayName ?? 'die anfragende Person') + ' …'
              : 'Antwort oder Ergänzung schreiben …'
        }
      />
      <div className="sp-composer-foot">
        {staff &&
        !internal &&
        ticket.kind === 'SUPPORT' &&
        ticket.targetKind !== 'BOOK_PROPOSAL' ? (
          <label className="sp-check">
            <input
              type="checkbox"
              checked={waiting}
              onChange={(e) => setWaiting(e.target.checked)}
            />
            Danach auf „Wartet auf Antwort“ setzen
          </label>
        ) : (
          <span className="sp-muted">
            {internal ? (
              <>
                <EyeOff size={14} /> Die anfragende Person sieht diese Notiz nicht.
              </>
            ) : null}
          </span>
        )}
        <button className="sp-btn sp-btn-primary" type="submit" disabled={busy || !body.trim()}>
          <Send size={15} /> {internal ? 'Notiz speichern' : 'Senden'}
        </button>
      </div>
    </form>
  );
}

function SideRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="sp-side-row">
      <span>{label}</span>
      <div>{children}</div>
    </div>
  );
}

function StaffControls({ ticket }: { ticket: SupportTicketDetail }) {
  const { session, run, busy } = useSupport();
  const identity = useOptionalStaff()!;
  const team = useQuery({
    queryKey: ['staff', 'team'],
    queryFn: () => api<StaffMember[]>('/staff/team'),
  });
  const needed =
    ticket.kind === 'REPORT'
      ? ticket.targetKind?.startsWith('COMMUNITY_')
        ? 'community'
        : 'reports'
      : 'tickets';
  const eligible = (team.data ?? []).filter((m) =>
    permissionsFor([...m.roles, ...m.realmRoles], m.owner).includes(needed),
  );
  const me: SupportPerson = {
    id: session.user!.id,
    username: session.user!.username,
    displayName: session.user!.displayName,
  };
  const people: SupportPerson[] = [...eligible];
  if (!people.some((p) => p.id === me.id) && identity.permissions.includes(needed)) people.push(me);
  if (ticket.assignee && !people.some((p) => p.id === ticket.assignee!.id))
    people.push(ticket.assignee);
  const update = (data: object, success?: string) =>
    void run(
      '/staff/tickets/' + ticket.id,
      { ...data, version: ticket.version },
      { method: 'PATCH', ...(success ? { success } : {}) },
    );
  const watching = ticket.watchers.some((w) => w.id === me.id);
  const addable = eligible.filter((m) => !ticket.watchers.some((w) => w.id === m.id));
  const isReport = ticket.kind === 'REPORT';
  const done = ['RESOLVED', 'CLOSED'].includes(ticket.status);
  return (
    <fieldset className="sp-card sp-side-card" disabled={busy}>
      <div className="sp-side-actions">
        {ticket.assignee?.id !== me.id ? (
          <button
            type="button"
            className="sp-btn sp-btn-primary sp-btn-sm"
            onClick={() =>
              update(
                {
                  assigneeId: me.id,
                  ...(['OPEN', 'TRIAGED'].includes(ticket.status) ? { status: 'IN_PROGRESS' } : {}),
                },
                'Ticket übernommen',
              )
            }
          >
            <UserPlus size={15} /> Übernehmen
          </button>
        ) : (
          <span className="sp-chip is-accent">
            <Check size={14} /> Du bearbeitest dieses Ticket
          </span>
        )}
        <button
          type="button"
          className="sp-btn sp-btn-secondary sp-btn-sm"
          aria-pressed={watching}
          onClick={() =>
            void run(
              '/staff/tickets/' + ticket.id + '/watchers/' + me.id,
              { watching: !watching },
              {
                method: 'PUT',
                success: watching ? 'Beobachtung beendet' : 'Du beobachtest das Ticket',
              },
            )
          }
        >
          {watching ? <EyeOff size={15} /> : <Eye size={15} />}
          {watching ? 'Nicht beobachten' : 'Beobachten'}
        </button>
      </div>
      <SideRow label="Status">
        {ticket.targetKind === 'BOOK_PROPOSAL' ? (
          <TicketStatusBadge status={ticket.status} />
        ) : (
          <Dropdown
            label="Status"
            value={ticket.status}
            onChange={(value) => update({ status: value }, 'Status geändert')}
            options={ticketStatuses
              .filter((s) => !isReport || done || !['RESOLVED', 'CLOSED'].includes(s))
              .map((s) => ({
                value: s,
                label: ticketStatusLabels[s],
                icon: <ToneDot tone={toneOfTicket(s)} />,
              }))}
          />
        )}
      </SideRow>
      <SideRow label="Priorität">
        <Dropdown
          label="Priorität"
          value={ticket.priority}
          onChange={(value) => update({ priority: value }, 'Priorität geändert')}
          options={ticketPriorities.map((p) => ({
            value: p,
            label: ticketPriorityLabels[p],
            icon: <PriorityIcon priority={p} />,
          }))}
        />
      </SideRow>
      <SideRow label="Bearbeiter">
        <Dropdown
          label="Bearbeiter"
          value={ticket.assignee?.id ?? ''}
          onChange={(value) => update({ assigneeId: value || null }, 'Bearbeiter geändert')}
          options={[
            { value: '', label: 'Nicht zugewiesen', icon: <span className="sp-avatar-empty" /> },
            ...people.map((m) => ({
              value: m.id,
              label: (
                <span className="sp-option-person">
                  {m.displayName}
                  <small>@{m.username}</small>
                </span>
              ),
              icon: <Avatar name={m.displayName} size={22} />,
            })),
          ]}
        />
      </SideRow>
      <SideRow label={'Beobachter (' + ticket.watchers.length + ')'}>
        <ul className="sp-people">
          {ticket.watchers.map((w) => (
            <li key={w.id}>
              <Avatar name={w.displayName} size={24} />
              <span>{w.displayName}</span>
              <button
                type="button"
                className="sp-icon-btn is-small"
                aria-label={w.displayName + ' als Beobachter entfernen'}
                onClick={() =>
                  void run(
                    '/staff/tickets/' + ticket.id + '/watchers/' + w.id,
                    { watching: false },
                    { method: 'PUT' },
                  )
                }
              >
                <X size={14} />
              </button>
            </li>
          ))}
          {!ticket.watchers.length && <li className="sp-muted">Noch niemand</li>}
        </ul>
        {addable.length > 0 && (
          <Menu>
            <MenuTrigger className="sp-link-btn">
              <UserPlus size={14} /> Beobachter hinzufügen
            </MenuTrigger>
            <MenuContent align="start" className="sp-people-menu">
              <MenuLabel>Teammitglied auswählen</MenuLabel>
              {addable.map((m) => (
                <MenuItem
                  key={m.id}
                  onSelect={() =>
                    void run(
                      '/staff/tickets/' + ticket.id + '/watchers/' + m.id,
                      { watching: true },
                      { method: 'PUT', success: m.displayName + ' beobachtet jetzt' },
                    )
                  }
                >
                  <Avatar name={m.displayName} size={22} />
                  <span className="sp-option-person">
                    {m.displayName}
                    <small>@{m.username}</small>
                  </span>
                </MenuItem>
              ))}
            </MenuContent>
          </Menu>
        )}
      </SideRow>
      <SideRow label="Anfragende Person">
        {ticket.requester ? (
          <PortalLink
            href={'/u/' + ticket.requester.username}
            className="sp-person-link"
            target="_blank"
          >
            <Avatar name={ticket.requester.displayName} size={24} />
            {ticket.requester.displayName}
            <ArrowUpRight size={13} />
          </PortalLink>
        ) : (
          <span className="sp-muted">Gelöschtes Konto</span>
        )}
      </SideRow>
      <SideRow label="Kategorie">
        {ticketCategoryLabels[ticket.category] ?? ticket.category}
      </SideRow>
      <SideRow label="Erstellt">
        <Time date={ticket.createdAt} />
      </SideRow>
      <SideRow label="Aktualisiert">
        <Time date={ticket.updatedAt} relative />
      </SideRow>
    </fieldset>
  );
}

function SanctionHistory({ subject }: { subject: NonNullable<SupportTicketDetail['subject']> }) {
  if (!subject.sanctions.length)
    return <p className="sp-muted sp-small">Bisher keine Maßnahmen gegen dieses Konto.</p>;
  return (
    <ul className="sp-sanction-history">
      {subject.sanctions.map((x) => (
        <li key={x.id}>
          <span className={cx('sp-chip', x.active ? 'is-danger' : 'is-muted')}>
            {sanctionKindLabels[x.kind]}
            {x.active ? ' · aktiv' : x.liftedAt ? ' · aufgehoben' : ' · abgelaufen'}
          </span>
          <span>{x.reason}</span>
          <small>
            <Time date={x.createdAt} />
            {x.endsAt ? (
              <>
                {' '}
                bis <Time date={x.endsAt} />
              </>
            ) : (
              ' · bis zur Aufhebung'
            )}
          </small>
        </li>
      ))}
    </ul>
  );
}

/** One picture of a book proposal, loaded from the Filmary app (moderation may see uploads). */
function ProposalImage({ path }: { path: string }) {
  const src = useAppAsset(path);
  if (!src) return null;
  return (
    <a href={src} target="_blank" rel="noreferrer" className="sp-proposal-image">
      <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" />
    </a>
  );
}
/** Book proposals are reviewed in the Filmary app; the ticket shows what and links there. */
function BookProposalCard({ ticket }: { ticket: SupportTicketDetail }) {
  const images = ticket.target?.images ?? [];
  const [showExternal, setShowExternal] = useState(false);
  const visibleImages = images.filter((path) => showExternal || path.startsWith('/'));
  return (
    <section className="sp-card sp-report-card sp-proposal-card">
      <h2>
        <BookOpen size={17} /> Buchvorschlag
      </h2>
      {ticket.target ? (
        <>
          <blockquote className="sp-quote">{ticket.target.text || '(ohne Text)'}</blockquote>
          {images.length > 0 && (
            <div className="sp-proposal-images">
              <p className="sp-muted">
                {images.length === 1 ? '1 Bild' : images.length + ' Bilder'} im Vorschlag – vor der
                Freigabe prüfen:
              </p>
              <div>
                {visibleImages.map((path) => (
                  <ProposalImage key={path} path={path} />
                ))}
              </div>
              {visibleImages.length < images.length && (
                <button
                  type="button"
                  className="sp-btn sp-btn-secondary sp-btn-sm"
                  onClick={() => setShowExternal(true)}
                >
                  Externe Bilder laden
                </button>
              )}
            </div>
          )}
          <p className="sp-muted">
            Geprüft und freigegeben wird in Filmary: zwei Zustimmungen aus der Moderation oder eine
            eines Admins. Der Status dieses Tickets folgt dem Vorschlag.
          </p>
          <PortalLink
            href={ticket.target.href}
            target="_blank"
            rel="noreferrer"
            className="sp-btn sp-btn-primary sp-btn-sm"
          >
            Vorschlag prüfen <ArrowUpRight size={14} />
          </PortalLink>
        </>
      ) : (
        <p className="sp-muted">Der Vorschlag ist nicht mehr verfügbar.</p>
      )}
    </section>
  );
}

function Moderation({ ticket }: { ticket: SupportTicketDetail }) {
  const { run, busy } = useSupport();
  const staff = useOptionalStaff();
  const isUser = ticket.targetKind === 'USER';
  const canSuspend = !!staff?.permissions.includes('reports');
  const [action, setAction] = useState<'dismiss' | 'remove' | 'sanction'>('dismiss');
  const [note, setNote] = useState('');
  const [reset, setReset] = useState(false);
  const [kind, setKind] = useState<'' | SanctionKind>('');
  const [hours, setHours] = useState<string>('24');
  const suggested = splitReportReason(ticket.body).label ?? '';
  const [reason, setReason] = useState(
    suggested ? 'Verstoß gegen die Community-Richtlinien: ' + suggested : '',
  );
  const done = ['RESOLVED', 'CLOSED'].includes(ticket.status);
  const subject = ticket.subject;
  const measuring = action !== 'dismiss' && !!subject;
  const sanction = measuring && kind ? { kind, hours: hours ? Number(hours) : null, reason } : null;
  const nothingChosen = action === 'sanction' && !reset && !kind;
  return (
    <section className="sp-card sp-report-card">
      <h2>
        <Flag size={17} /> {isUser ? 'Gemeldetes Profil' : 'Gemeldeter Inhalt'}
      </h2>
      {ticket.target ? (
        <>
          <blockquote className="sp-quote">{ticket.target.text || '(ohne Text)'}</blockquote>
          <PortalLink
            href={ticket.target.href}
            target="_blank"
            rel="noreferrer"
            className="sp-link-btn"
          >
            Im Kontext öffnen <ArrowUpRight size={14} />
          </PortalLink>
        </>
      ) : (
        <p className="sp-muted">Der Inhalt ist nicht mehr verfügbar.</p>
      )}
      {ticket.related.length > 0 && (
        <details className="sp-related" open={ticket.related.length <= 3}>
          <summary>
            {ticket.related.length === 1
              ? '1 weitere Meldung zu diesem Inhalt'
              : ticket.related.length + ' weitere Meldungen zu diesem Inhalt'}
          </summary>
          <ul>
            {ticket.related.map((r) => (
              <li key={r.id}>
                <PortalLink href={'/staff/reports/' + r.id}>REL-{r.number}</PortalLink>
                <ReportReasonText text={r.body} />
                <small>
                  {r.requester?.displayName ?? 'Gelöschtes Konto'} ·{' '}
                  <Time date={r.createdAt} relative /> · {ticketStatusLabels[r.status]}
                </small>
              </li>
            ))}
          </ul>
        </details>
      )}
      {subject && (
        <details className="sp-related" open={subject.sanctions.some((x) => x.active)}>
          <summary>
            {isUser ? 'Konto' : 'Konto des Autors'} @{subject.username}: bisherige Maßnahmen (
            {subject.sanctions.length})
          </summary>
          <SanctionHistory subject={subject} />
        </details>
      )}
      {done ? (
        <p className="sp-callout is-success">
          <Check size={16} /> Diese Meldung ist abgeschlossen. Die Entscheidung steht im Verlauf.
        </p>
      ) : (
        <form
          className="sp-form"
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              '/staff/tickets/' + ticket.id + '/resolve',
              {
                action,
                note,
                resetProfile: isUser && action === 'sanction' && reset,
                sanction,
              },
              { success: 'Entscheidung dokumentiert', done: () => setNote('') },
            );
          }}
        >
          <fieldset disabled={busy}>
            <div className="sp-field">
              <span className="sp-field-label">Entscheidung</span>
              <div className="sp-radio-list">
                <label className="sp-radio-card">
                  <input
                    type="radio"
                    name={'action-' + ticket.id}
                    checked={action === 'dismiss'}
                    onChange={() => setAction('dismiss')}
                  />
                  <span>
                    <strong>Kein Verstoß</strong>
                    <small>
                      Meldung schließen, {isUser ? 'Profil' : 'Inhalt'} bleibt unverändert. Meldende
                      erhalten eine Rückmeldung.
                    </small>
                  </span>
                </label>
                {isUser ? (
                  <label className="sp-radio-card is-danger">
                    <input
                      type="radio"
                      name={'action-' + ticket.id}
                      checked={action === 'sanction'}
                      onChange={() => setAction('sanction')}
                    />
                    <span>
                      <strong>Maßnahmen ergreifen</strong>
                      <small>Profil zurücksetzen, Timeout oder Kontosperre.</small>
                    </span>
                  </label>
                ) : (
                  <label className="sp-radio-card is-danger">
                    <input
                      type="radio"
                      name={'action-' + ticket.id}
                      checked={action === 'remove'}
                      onChange={() => setAction('remove')}
                    />
                    <span>
                      <strong>Inhalt entfernen</strong>
                      <small>
                        Blendet den Inhalt aus und schließt alle Meldungen dazu. Optional den Autor
                        zusätzlich einschränken.
                      </small>
                    </span>
                  </label>
                )}
              </div>
            </div>
            {measuring && (
              <div className="sp-measures">
                <strong className="sp-measures-title">Maßnahmen gegen @{subject.username}</strong>
                {isUser && canSuspend && (
                  <label className="sp-switch-card">
                    <input
                      type="checkbox"
                      checked={reset}
                      onChange={(e) => setReset(e.target.checked)}
                    />
                    <span>
                      <strong>Profil zurücksetzen</strong>
                      <small>
                        Entfernt Bio, Profilbild und Banner und setzt den Anzeigenamen auf @
                        {subject.username}.
                      </small>
                    </span>
                  </label>
                )}
                <div className="sp-field">
                  <span className="sp-field-label">Einschränkung des Kontos</span>
                  <Segmented
                    label="Einschränkung"
                    value={kind || 'NONE'}
                    onChange={(value) => setKind(value === 'NONE' ? '' : (value as SanctionKind))}
                    options={[
                      { value: 'NONE', label: 'Keine' },
                      { value: 'MUTE', label: 'Timeout' },
                      ...(canSuspend ? [{ value: 'SUSPEND', label: 'Kontosperre' }] : []),
                    ]}
                  />
                  <small className="sp-field-hint">
                    {kind === 'MUTE'
                      ? 'Kann weiter lesen und die Bibliothek pflegen, aber nichts veröffentlichen, kommentieren oder das öffentliche Profil ändern.'
                      : kind === 'SUSPEND'
                        ? 'Wird sofort abgemeldet und kann sich bis zum Ablauf nicht anmelden.'
                        : canSuspend
                          ? 'Optional. Ein Timeout schränkt das Veröffentlichen ein, eine Sperre den Zugang.'
                          : 'Optional. Kontosperren und Zurücksetzen vergibt die Moderation.'}
                  </small>
                </div>
                {kind && (
                  <div className="sp-form-row">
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
                    <label className="sp-field-wrap">
                      <span className="sp-field-label">Begründung für die Person</span>
                      <textarea
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        minLength={5}
                        maxLength={500}
                        required
                        rows={2}
                      />
                    </label>
                  </div>
                )}
              </div>
            )}
            {action !== 'dismiss' && !subject && (
              <p className="sp-muted sp-small">Zu diesem Inhalt gibt es kein Konto mehr.</p>
            )}
            <label className="sp-field">
              <span className="sp-field-label">Interne Begründung (nur für das Team)</span>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                minLength={5}
                maxLength={1000}
                required
                rows={3}
              />
            </label>
            <button
              className={cx(
                'sp-btn',
                action === 'dismiss' ? 'sp-btn-primary' : 'sp-btn-danger-solid',
              )}
              type="submit"
              disabled={nothingChosen}
            >
              {action === 'dismiss'
                ? 'Entscheidung dokumentieren'
                : action === 'remove'
                  ? kind
                    ? 'Entfernen und einschränken'
                    : 'Inhalt entfernen'
                  : 'Maßnahmen anwenden'}
            </button>
          </fieldset>
        </form>
      )}
    </section>
  );
}

export function TicketDetailPage({ id, staff = false }: { id: string; staff?: boolean }) {
  const { session, ready, run, busy } = useSupport();
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState<'all' | 'messages' | 'history'>('all');
  const query = useTicket(id, page);
  if (!ready) return <Loading />;
  if (!session.user) return <LoginPrompt returnTo={'/tickets/' + id} />;
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorState error={query.error} retry={() => void query.refetch()} />;
  const t = query.data;
  const back = staff
    ? t.kind === 'REPORT'
      ? { href: '/staff/reports', label: 'Meldungen' }
      : { href: '/staff/tickets', label: 'Tickets' }
    : { href: '/support/tickets', label: 'Deine Anfragen' };
  const entries: Entry[] = [
    ...(tab !== 'history'
      ? t.messages.map((m) => ({ kind: 'message' as const, at: m.createdAt, m }))
      : []),
    ...(staff && tab !== 'messages'
      ? t.history.map((e) => ({ kind: 'event' as const, at: e.createdAt, e }))
      : []),
  ].sort((a, b) => a.at.localeCompare(b.at));
  return (
    <>
      <PageHeader
        back={back}
        eyebrow={
          <>
            REL-{t.number} · {ticketCategoryLabels[t.category] ?? t.category}
          </>
        }
        title={t.title}
        actions={<TicketStatusBadge status={t.status} />}
      />
      <div className="sp-ticket">
        <div className="sp-ticket-main">
          {staff && <CoworkerBanner ticketId={t.id} />}
          {staff && t.kind === 'REPORT' && <Moderation ticket={t} />}
          {staff && t.targetKind === 'BOOK_PROPOSAL' && <BookProposalCard key={t.id} ticket={t} />}
          <article className="sp-card sp-ticket-description">
            <header>
              <Avatar name={t.requester?.displayName ?? '?'} size={34} />
              <div>
                <strong>{t.requester?.displayName ?? 'Gelöschtes Konto'}</strong>
                <small>
                  {t.kind === 'REPORT' ? 'hat gemeldet' : 'hat die Anfrage gestellt'} ·{' '}
                  <Time date={t.createdAt} />
                </small>
              </div>
            </header>
            {t.kind === 'REPORT' ? (
              <ReportReasonText text={t.body} />
            ) : (
              <div className="sp-prose">{t.body}</div>
            )}
            {!staff && t.notifyOnReply !== null && (
              <label>
                <input
                  type="checkbox"
                  checked={t.notifyOnReply}
                  disabled={busy}
                  onChange={(event) =>
                    void run(
                      '/support/tickets/' + id + '/reply-mail',
                      { enabled: event.target.checked },
                      { method: 'PUT', success: 'E-Mail-Einstellung gespeichert' },
                    )
                  }
                />{' '}
                Bei Antworten per E-Mail benachrichtigen
              </label>
            )}
          </article>
          <section className="sp-activity" aria-label="Verlauf">
            <div className="sp-activity-head">
              <h2>Aktivität</h2>
              {staff && (
                <div className="sp-tabs" role="tablist" aria-label="Aktivität filtern">
                  {(
                    [
                      ['all', 'Alles'],
                      ['messages', 'Nachrichten'],
                      ['history', 'Änderungen'],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      role="tab"
                      aria-selected={tab === value}
                      onClick={() => setTab(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {(t.messagesHasMore || page > 1) && (
              <div className="sp-activity-pager">
                {t.messagesHasMore && (
                  <button type="button" className="sp-link-btn" onClick={() => setPage(page + 1)}>
                    <History size={14} /> Ältere Nachrichten anzeigen
                  </button>
                )}
                {page > 1 && (
                  <button type="button" className="sp-link-btn" onClick={() => setPage(1)}>
                    Zu den neuesten Nachrichten
                  </button>
                )}
              </div>
            )}
            <div className="sp-timeline">
              {!entries.length && (
                <p className="sp-muted sp-timeline-empty">
                  {staff ? 'Noch keine Aktivität.' : 'Noch keine Antwort. Wir melden uns hier.'}
                </p>
              )}
              {entries.map((entry) =>
                entry.kind === 'message' ? (
                  <Message key={entry.m.id} m={entry.m} requesterId={t.requester?.id} />
                ) : (
                  <div key={entry.e.id} className="sp-event">
                    <span className="sp-event-dot" aria-hidden="true">
                      <Clock3 size={12} />
                    </span>
                    <span>
                      <strong>{entry.e.actor?.displayName ?? 'System'}</strong> {entry.e.action}
                    </span>
                    <Time date={entry.e.createdAt} relative />
                  </div>
                ),
              )}
            </div>
            <Composer ticket={t} staff={staff} />
          </section>
        </div>
        <aside className="sp-ticket-side">
          {staff ? (
            <StaffControls ticket={t} />
          ) : (
            <div className="sp-card sp-side-card">
              <h2 className="sp-side-title">Bearbeitungsstand</h2>
              <RequesterProgress status={t.status} />
              {t.targetKind === 'BOOK_PROPOSAL' && t.target && (
                <PortalLink href={t.target.href} className="sp-btn sp-btn-secondary sp-btn-sm">
                  Vorschlag in Filmary öffnen <ArrowUpRight size={14} />
                </PortalLink>
              )}
              {t.status === 'WAITING' && (
                <p className="sp-callout is-accent">
                  {t.targetKind === 'BOOK_PROPOSAL'
                    ? 'Die Moderation bittet um Änderungen. In Filmary findest du die Begründung und kannst deinen Vorschlag erneut einreichen.'
                    : 'Das Team wartet auf deine Antwort. Schreib einfach unten weiter.'}
                </p>
              )}
              <SideRow label={t.kind === 'REPORT' ? 'Zuständig' : 'Bearbeitet von'}>
                {t.assignee ? (
                  <span className="sp-person-link">
                    <Avatar name={t.assignee.displayName} size={24} /> {t.assignee.displayName}
                  </span>
                ) : (
                  <span className="sp-muted">
                    {t.kind === 'REPORT'
                      ? 'Filmary-Moderation'
                      : ['RESOLVED', 'CLOSED'].includes(t.status)
                        ? 'Filmary-Team'
                        : 'Wird zugeteilt'}
                  </span>
                )}
              </SideRow>
              <SideRow label="Erstellt">
                <Time date={t.createdAt} />
              </SideRow>
              <p className="sp-muted sp-small">
                <LockKeyhole size={13} /> Nur du und das zuständige Team sehen diese Anfrage.
              </p>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
