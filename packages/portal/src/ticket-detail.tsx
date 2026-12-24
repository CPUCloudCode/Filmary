'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpRight,
  BookOpen,
  ListOrdered,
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
  isProposalTarget,
  ticketCategoryLabels,
  ticketPriorities,
  ticketPriorityLabels,
  ticketStatuses,
  ticketStatusLabels,
  type StaffMember,
  type SupportPerson,
  type SupportTicketDetail,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { PortalLink, useAppAsset } from './links';
import { ReportReasonText } from './report-fields';
import { CoworkerBanner, useOptionalPresence } from './presence';
import { useOptionalStaff, useSupport } from './session';
import { AttachmentList, AttachmentPicker, useAttachmentDraft } from './attachments';
import { useT } from './i18n';
import {
  Avatar,
  ErrorState,
  Loading,
  LoginPrompt,
  PageHeader,
  Dropdown,
  PersonPicker,
  PriorityIcon,
  Segmented,
  Time,
  TicketStatusBadge,
  ToneDot,
  cx,
  toneOfTicket,
} from './ui';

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
  const t = useT();
  const step = ['RESOLVED', 'CLOSED'].includes(status)
    ? 2
    : ['IN_PROGRESS', 'WAITING'].includes(status)
      ? 1
      : 0;
  const steps = ['Eingegangen', 'In Bearbeitung', 'Gelöst'];
  return (
    <ol className="sp-progress is-vertical" aria-label={t('Bearbeitungsstand')}>
      {steps.map((label, i) => (
        <li key={label} data-state={i < step ? 'done' : i === step ? 'current' : 'todo'}>
          <span className="sp-progress-dot">{i < step ? <Check size={12} /> : null}</span>
          <span>{t(label)}</span>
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
  const t = useT();
  const fromRequester = !!requesterId && m.author?.id === requesterId;
  return (
    <article className={cx('sp-message', m.internal && 'is-internal', !fromRequester && 'is-team')}>
      <Avatar name={m.author?.displayName ?? '?'} src={m.author?.avatarUrl} size={34} />
      <div className="sp-message-body">
        <header>
          <strong>{m.author?.displayName ?? t('Gelöschtes Konto')}</strong>
          {!fromRequester && !m.internal && (
            <span className="sp-team-tag">
              <ShieldCheck size={12} /> {t('Taleshelf-Team')}
            </span>
          )}
          {m.internal && (
            <span className="sp-internal-tag">
              <LockKeyhole size={12} /> {t('Interne Notiz')}
            </span>
          )}
          <Time date={m.createdAt} relative />
        </header>
        <div className="sp-prose">{m.body}</div>
        <AttachmentList items={m.attachments} />
      </div>
    </article>
  );
}

function Composer({ ticket, staff }: { ticket: SupportTicketDetail; staff: boolean }) {
  const { run, busy } = useSupport();
  const t = useT();
  // Without a requester account a reply reaches nobody; the team can still take notes.
  const orphan = staff && !ticket.requester;
  const [mode, setMode] = useState<'reply' | 'note'>(orphan ? 'note' : 'reply');
  const [body, setBody] = useState('');
  const [waiting, setWaiting] = useState(true);
  const attachments = useAttachmentDraft();
  const presence = useOptionalPresence();
  const typing = staff && body.trim().length > 0;
  useEffect(() => {
    presence?.setTyping(typing);
  }, [presence, typing]);
  if (ticket.status === 'CLOSED')
    return (
      <p className="sp-callout">
        <LockKeyhole size={16} />{' '}
        {staff
          ? t('Dieses Ticket ist geschlossen. Öffne es über den Status wieder, um zu antworten.')
          : t(
              'Dieses Ticket ist geschlossen. Für ein neues Anliegen stelle bitte eine neue Anfrage.',
            )}
      </p>
    );
  if (!staff && ticket.kind === 'REPORT')
    return ['RESOLVED', 'CLOSED'].includes(ticket.status) ? (
      <p className="sp-callout is-success">
        <Check size={16} />{' '}
        {t('Deine Meldung ist abgeschlossen. Die Entscheidung der Moderation steht oben.')}
      </p>
    ) : (
      <p className="sp-callout">
        <ShieldCheck size={16} />{' '}
        {t('Die Moderation prüft deine Meldung. Sobald sie entschieden hat, erfährst du es hier.')}
      </p>
    );
  const internal = staff && mode === 'note';
  return (
    <form
      className={cx('sp-composer', internal && 'is-internal')}
      onSubmit={async (event) => {
        event.preventDefault();
        if (attachments.uploading) return;
        const ok = await run(
          '/support/tickets/' + ticket.id + '/messages',
          { body, internal, attachmentIds: attachments.ids },
          { success: internal ? t('Notiz gespeichert') : t('Nachricht gesendet') },
        );
        if (!ok) return;
        setBody('');
        attachments.clear();
        if (
          staff &&
          !internal &&
          waiting &&
          ticket.kind === 'SUPPORT' &&
          !isProposalTarget(ticket.targetKind) &&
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
        <div className="sp-composer-tabs" role="tablist" aria-label={t('Art der Nachricht')}>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'reply'}
            disabled={orphan}
            title={orphan ? t('Die anfragende Person hat kein Konto mehr.') : undefined}
            onClick={() => setMode('reply')}
          >
            <MessageSquare size={15} /> {t('Antworten')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'note'}
            onClick={() => setMode('note')}
          >
            <LockKeyhole size={15} /> {t('Interne Notiz')}
          </button>
        </div>
      )}
      {orphan && (
        <p className="sp-callout">
          <EyeOff size={15} />{' '}
          {t(
            'Die anfragende Person hat ihr Konto gelöscht. Antworten erreichen niemanden mehr, interne Notizen sind weiter möglich.',
          )}
        </p>
      )}
      <label className="sr-only" htmlFor={'composer-' + ticket.id}>
        {internal ? t('Interne Notiz') : t('Deine Nachricht')}
      </label>
      <textarea
        id={'composer-' + ticket.id}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onPaste={attachments.onPaste}
        required
        maxLength={10000}
        rows={4}
        placeholder={
          internal
            ? t('Nur für das Team sichtbar …')
            : staff
              ? t('Antwort an {name} …', {
                  name: ticket.requester?.displayName ?? t('die anfragende Person'),
                })
              : t('Antwort oder Ergänzung schreiben …')
        }
      />
      <AttachmentPicker draft={attachments} disabled={busy} />
      <div className="sp-composer-foot">
        {staff && !internal && ticket.kind === 'SUPPORT' && !isProposalTarget(ticket.targetKind) ? (
          <label className="sp-check">
            <input
              type="checkbox"
              checked={waiting}
              onChange={(e) => setWaiting(e.target.checked)}
            />
            {t('Danach auf „Wartet auf Antwort“ setzen')}
          </label>
        ) : (
          <span className="sp-muted">
            {internal ? (
              <>
                <EyeOff size={14} /> {t('Die anfragende Person sieht diese Notiz nicht.')}
              </>
            ) : null}
          </span>
        )}
        <button
          className="sp-btn sp-btn-primary"
          type="submit"
          disabled={busy || !body.trim() || attachments.uploading}
        >
          <Send size={15} /> {internal ? t('Notiz speichern') : t('Senden')}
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
  const t = useT();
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
    avatarUrl: session.user!.avatarUrl,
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
  // A proposal ticket mirrors the proposal's review. Once the proposal is gone (deleted
  // by its author or with the account) the team sets the status by hand again.
  const proposalLocked = isProposalTarget(ticket.targetKind) && !!ticket.target;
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
                  ...(!proposalLocked && ['OPEN', 'TRIAGED'].includes(ticket.status)
                    ? { status: 'IN_PROGRESS' }
                    : {}),
                },
                t('Ticket übernommen'),
              )
            }
          >
            <UserPlus size={15} /> {t('Übernehmen')}
          </button>
        ) : (
          <span className="sp-chip is-accent">
            <Check size={14} /> {t('Du bearbeitest dieses Ticket')}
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
                success: watching ? t('Beobachtung beendet') : t('Du beobachtest das Ticket'),
              },
            )
          }
        >
          {watching ? <EyeOff size={15} /> : <Eye size={15} />}
          {watching ? t('Nicht beobachten') : t('Beobachten')}
        </button>
      </div>
      <SideRow label={t('Status')}>
        {proposalLocked ? (
          <div className="sp-side-locked">
            <TicketStatusBadge status={ticket.status} />
            <small className="sp-muted">{t('Folgt der Prüfung des Vorschlags')}</small>
          </div>
        ) : (
          <Dropdown
            label={t('Status')}
            value={ticket.status}
            onChange={(value) => update({ status: value }, t('Status geändert'))}
            options={ticketStatuses
              .filter((s) => !isReport || done || !['RESOLVED', 'CLOSED'].includes(s))
              .map((s) => ({
                value: s,
                label: t(ticketStatusLabels[s]),
                icon: <ToneDot tone={toneOfTicket(s)} />,
              }))}
          />
        )}
      </SideRow>
      <SideRow label={t('Priorität')}>
        <Dropdown
          label={t('Priorität')}
          value={ticket.priority}
          onChange={(value) => update({ priority: value }, t('Priorität geändert'))}
          options={ticketPriorities.map((p) => ({
            value: p,
            label: t(ticketPriorityLabels[p]),
            icon: <PriorityIcon priority={p} />,
          }))}
        />
      </SideRow>
      <SideRow label={t('Bearbeiter')}>
        <PersonPicker
          label={t('Bearbeiter')}
          people={people}
          value={ticket.assignee?.id ?? ''}
          emptyOption={t('Nicht zugewiesen')}
          onSelect={(id) => update({ assigneeId: id || null }, t('Bearbeiter geändert'))}
        />
      </SideRow>
      <SideRow label={t('Beobachter ({count})', { count: ticket.watchers.length })}>
        <ul className="sp-people">
          {ticket.watchers.map((w) => (
            <li key={w.id}>
              <Avatar name={w.displayName} src={w.avatarUrl} size={24} />
              <span>{w.displayName}</span>
              <button
                type="button"
                className="sp-icon-btn is-small"
                aria-label={t('{name} als Beobachter entfernen', { name: w.displayName })}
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
          {!ticket.watchers.length && <li className="sp-muted">{t('Noch niemand')}</li>}
        </ul>
        {addable.length > 0 && (
          <PersonPicker
            label={t('Beobachter hinzufügen')}
            people={addable}
            trigger={
              <>
                <UserPlus size={14} /> {t('Beobachter hinzufügen')}
              </>
            }
            onSelect={(id) => {
              const m = addable.find((x) => x.id === id);
              if (m)
                void run(
                  '/staff/tickets/' + ticket.id + '/watchers/' + m.id,
                  { watching: true },
                  { method: 'PUT', success: t('{name} beobachtet jetzt', { name: m.displayName }) },
                );
            }}
          />
        )}
      </SideRow>
      <SideRow label={t('Anfragende Person')}>
        {ticket.requester ? (
          <PortalLink
            href={'/u/' + ticket.requester.username}
            className="sp-person-link"
            target="_blank"
          >
            <Avatar
              name={ticket.requester.displayName}
              src={ticket.requester.avatarUrl}
              size={24}
            />
            {ticket.requester.displayName}
            <ArrowUpRight size={13} />
          </PortalLink>
        ) : (
          <span className="sp-muted">{t('Gelöschtes Konto')}</span>
        )}
      </SideRow>
      <SideRow label={t('Kategorie')}>
        {t(ticketCategoryLabels[ticket.category] ?? ticket.category)}
      </SideRow>
      <SideRow label={t('Erstellt')}>
        <Time date={ticket.createdAt} />
      </SideRow>
      <SideRow label={t('Aktualisiert')}>
        <Time date={ticket.updatedAt} relative />
      </SideRow>
    </fieldset>
  );
}

function SanctionHistory({ subject }: { subject: NonNullable<SupportTicketDetail['subject']> }) {
  const t = useT();
  if (!subject.sanctions.length)
    return <p className="sp-muted sp-small">{t('Bisher keine Maßnahmen gegen dieses Konto.')}</p>;
  return (
    <ul className="sp-sanction-history">
      {subject.sanctions.map((x) => (
        <li key={x.id}>
          <span className={cx('sp-chip', x.active ? 'is-danger' : 'is-muted')}>
            {t(sanctionKindLabels[x.kind])} ·{' '}
            {x.active ? t('aktiv') : x.liftedAt ? t('aufgehoben') : t('abgelaufen')}
          </span>
          <span>{x.reason}</span>
          <small>
            <Time date={x.createdAt} />
            {x.endsAt ? (
              <>
                {' '}
                {t('bis')} <Time date={x.endsAt} />
              </>
            ) : (
              ' · ' + t('bis zur Aufhebung')
            )}
          </small>
        </li>
      ))}
    </ul>
  );
}

/** One picture of a book proposal, loaded from the Taleshelf app (moderation may see uploads). */
function ProposalImage({ path }: { path: string }) {
  const src = useAppAsset(path);
  if (!src) return null;
  return (
    <a href={src} target="_blank" rel="noreferrer" className="sp-proposal-image">
      <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" />
    </a>
  );
}
/** Proposals are reviewed in the Taleshelf app; the ticket shows what and links there. */
function ProposalCard({ ticket }: { ticket: SupportTicketDetail }) {
  const t = useT();
  const images = ticket.target?.images ?? [];
  const [showExternal, setShowExternal] = useState(false);
  const visibleImages = images.filter((path) => showExternal || path.startsWith('/'));
  return (
    <section className="sp-card sp-report-card sp-proposal-card">
      <h2>
        {ticket.targetKind === 'LIST_PROPOSAL' ? <ListOrdered size={17} /> : <BookOpen size={17} />}{' '}
        {t(ticketCategoryLabels[ticket.targetKind ?? ''] ?? 'Vorschlag')}
      </h2>
      {ticket.target ? (
        <>
          <blockquote className="sp-quote">{ticket.target.text || t('(ohne Text)')}</blockquote>
          {images.length > 0 && (
            <div className="sp-proposal-images">
              <p className="sp-muted">
                {images.length === 1
                  ? t('1 Bild im Vorschlag – vor der Freigabe prüfen:')
                  : t('{count} Bilder im Vorschlag – vor der Freigabe prüfen:', {
                      count: images.length,
                    })}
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
                  {t('Externe Bilder laden')}
                </button>
              )}
            </div>
          )}
          <p className="sp-muted">
            {t(
              'Geprüft und freigegeben wird in Taleshelf: zwei Zustimmungen aus der Moderation oder eine eines Admins. Der Status dieses Tickets folgt dem Vorschlag.',
            )}
          </p>
          <PortalLink
            href={ticket.target.href}
            target="_blank"
            rel="noreferrer"
            className="sp-btn sp-btn-primary sp-btn-sm"
          >
            {t('Vorschlag prüfen')} <ArrowUpRight size={14} />
          </PortalLink>
        </>
      ) : (
        <p className="sp-muted">
          {t(
            'Der Vorschlag wurde gelöscht, etwa weil die Person ihn zurückgezogen oder ihr Konto gelöscht hat. Das Ticket wurde dabei automatisch geschlossen; den Status kannst du wieder selbst setzen.',
          )}
        </p>
      )}
    </section>
  );
}

function Moderation({ ticket }: { ticket: SupportTicketDetail }) {
  const { run, busy } = useSupport();
  const t = useT();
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
    suggested
      ? t('Verstoß gegen die Community-Richtlinien: {reason}', { reason: t(suggested) })
      : '',
  );
  const done = ['RESOLVED', 'CLOSED'].includes(ticket.status);
  const subject = ticket.subject;
  const measuring = action !== 'dismiss' && !!subject;
  const sanction = measuring && kind ? { kind, hours: hours ? Number(hours) : null, reason } : null;
  const nothingChosen = action === 'sanction' && !reset && !kind;
  return (
    <section className="sp-card sp-report-card">
      <h2>
        <Flag size={17} /> {isUser ? t('Gemeldetes Profil') : t('Gemeldeter Inhalt')}
      </h2>
      {ticket.target ? (
        <>
          <blockquote className="sp-quote">{ticket.target.text || t('(ohne Text)')}</blockquote>
          <PortalLink
            href={ticket.target.href}
            target="_blank"
            rel="noreferrer"
            className="sp-link-btn"
          >
            {t('Im Kontext öffnen')} <ArrowUpRight size={14} />
          </PortalLink>
        </>
      ) : (
        <p className="sp-muted">{t('Der Inhalt ist nicht mehr verfügbar.')}</p>
      )}
      {ticket.related.length > 0 && (
        <details className="sp-related" open={ticket.related.length <= 3}>
          <summary>
            {ticket.related.length === 1
              ? t('1 weitere Meldung zu diesem Inhalt')
              : t('{count} weitere Meldungen zu diesem Inhalt', { count: ticket.related.length })}
          </summary>
          <ul>
            {ticket.related.map((r) => (
              <li key={r.id}>
                <PortalLink href={'/staff/reports/' + r.id}>REL-{r.number}</PortalLink>
                <ReportReasonText text={r.body} />
                <small>
                  {r.requester?.displayName ?? t('Gelöschtes Konto')} ·{' '}
                  <Time date={r.createdAt} relative /> · {t(ticketStatusLabels[r.status])}
                </small>
              </li>
            ))}
          </ul>
        </details>
      )}
      {subject && (
        <details className="sp-related" open={subject.sanctions.some((x) => x.active)}>
          <summary>
            {t(
              isUser
                ? 'Konto @{user}: bisherige Maßnahmen ({count})'
                : 'Konto des Autors @{user}: bisherige Maßnahmen ({count})',
              {
                user: subject.username,
                count: subject.sanctions.length,
              },
            )}
          </summary>
          <SanctionHistory subject={subject} />
        </details>
      )}
      {done ? (
        <p className="sp-callout is-success">
          <Check size={16} />{' '}
          {t('Diese Meldung ist abgeschlossen. Die Entscheidung steht im Verlauf.')}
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
              { success: t('Entscheidung dokumentiert'), done: () => setNote('') },
            );
          }}
        >
          <fieldset disabled={busy}>
            <div className="sp-field">
              <span className="sp-field-label">{t('Entscheidung')}</span>
              <div className="sp-radio-list">
                <label className="sp-radio-card">
                  <input
                    type="radio"
                    name={'action-' + ticket.id}
                    checked={action === 'dismiss'}
                    onChange={() => setAction('dismiss')}
                  />
                  <span>
                    <strong>{t('Kein Verstoß')}</strong>
                    <small>
                      {isUser
                        ? t(
                            'Meldung schließen, Profil bleibt unverändert. Meldende erhalten eine Rückmeldung.',
                          )
                        : t(
                            'Meldung schließen, Inhalt bleibt unverändert. Meldende erhalten eine Rückmeldung.',
                          )}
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
                      <strong>{t('Maßnahmen ergreifen')}</strong>
                      <small>{t('Profil zurücksetzen, Timeout oder Kontosperre.')}</small>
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
                      <strong>{t('Inhalt entfernen')}</strong>
                      <small>
                        {t(
                          'Blendet den Inhalt aus und schließt alle Meldungen dazu. Optional den Autor zusätzlich einschränken.',
                        )}
                      </small>
                    </span>
                  </label>
                )}
              </div>
            </div>
            {measuring && (
              <div className="sp-measures">
                <strong className="sp-measures-title">
                  {t('Maßnahmen gegen @{user}', { user: subject.username })}
                </strong>
                {isUser && canSuspend && (
                  <label className="sp-switch-card">
                    <input
                      type="checkbox"
                      checked={reset}
                      onChange={(e) => setReset(e.target.checked)}
                    />
                    <span>
                      <strong>{t('Profil zurücksetzen')}</strong>
                      <small>
                        {t(
                          'Entfernt Bio, Profilbild und Banner und setzt den Anzeigenamen auf @{user}.',
                          { user: subject.username },
                        )}
                      </small>
                    </span>
                  </label>
                )}
                <div className="sp-field">
                  <span className="sp-field-label">{t('Einschränkung des Kontos')}</span>
                  <Segmented
                    label={t('Einschränkung')}
                    value={kind || 'NONE'}
                    onChange={(value) => setKind(value === 'NONE' ? '' : (value as SanctionKind))}
                    options={[
                      { value: 'NONE', label: t('Keine') },
                      { value: 'MUTE', label: t('Timeout') },
                      ...(canSuspend ? [{ value: 'SUSPEND', label: t('Kontosperre') }] : []),
                    ]}
                  />
                  <small className="sp-field-hint">
                    {t(
                      kind === 'MUTE'
                        ? 'Kann weiter lesen und die Bibliothek pflegen, aber nichts veröffentlichen, kommentieren oder das öffentliche Profil ändern.'
                        : kind === 'SUSPEND'
                          ? 'Wird sofort abgemeldet und kann sich bis zum Ablauf nicht anmelden.'
                          : canSuspend
                            ? 'Optional. Ein Timeout schränkt das Veröffentlichen ein, eine Sperre den Zugang.'
                            : 'Optional. Kontosperren und Zurücksetzen vergibt die Moderation.',
                    )}
                  </small>
                </div>
                {kind && (
                  <div className="sp-form-row">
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
                    <label className="sp-field-wrap">
                      <span className="sp-field-label">{t('Begründung für die Person')}</span>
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
              <p className="sp-muted sp-small">{t('Zu diesem Inhalt gibt es kein Konto mehr.')}</p>
            )}
            <label className="sp-field">
              <span className="sp-field-label">{t('Interne Begründung (nur für das Team)')}</span>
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
              {t(
                action === 'dismiss'
                  ? 'Entscheidung dokumentieren'
                  : action === 'remove'
                    ? kind
                      ? 'Entfernen und einschränken'
                      : 'Inhalt entfernen'
                    : 'Maßnahmen anwenden',
              )}
            </button>
          </fieldset>
        </form>
      )}
    </section>
  );
}

export function TicketDetailPage({ id, staff = false }: { id: string; staff?: boolean }) {
  const { session, ready, run, busy } = useSupport();
  const t = useT();
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState<'all' | 'messages' | 'history'>('all');
  const query = useTicket(id, page);
  if (!ready) return <Loading />;
  if (!session.user) return <LoginPrompt returnTo={'/tickets/' + id} />;
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorState error={query.error} retry={() => void query.refetch()} />;
  const d = query.data;
  const back = staff
    ? d.kind === 'REPORT'
      ? { href: '/staff/reports', label: t('Meldungen') }
      : { href: '/staff/tickets', label: t('Tickets') }
    : { href: '/support/tickets', label: t('Deine Anfragen') };
  const entries: Entry[] = [
    ...(tab !== 'history'
      ? d.messages.map((m) => ({ kind: 'message' as const, at: m.createdAt, m }))
      : []),
    ...(staff && tab !== 'messages'
      ? d.history.map((e) => ({ kind: 'event' as const, at: e.createdAt, e }))
      : []),
  ].sort((a, b) => a.at.localeCompare(b.at));
  return (
    <>
      <PageHeader
        back={back}
        eyebrow={
          <>
            REL-{d.number} · {t(ticketCategoryLabels[d.category] ?? d.category)}
          </>
        }
        title={d.title}
        actions={<TicketStatusBadge status={d.status} />}
      />
      <div className="sp-ticket">
        <div className="sp-ticket-main">
          {staff && <CoworkerBanner ticketId={d.id} />}
          {staff && d.kind === 'REPORT' && <Moderation ticket={d} />}
          {staff && isProposalTarget(d.targetKind) && <ProposalCard key={d.id} ticket={d} />}
          <article className="sp-card sp-ticket-description">
            <header>
              <Avatar
                name={d.requester?.displayName ?? '?'}
                src={d.requester?.avatarUrl}
                size={34}
              />
              <div>
                <strong>{d.requester?.displayName ?? t('Gelöschtes Konto')}</strong>
                <small>
                  {d.kind === 'REPORT' ? t('hat gemeldet') : t('hat die Anfrage gestellt')} ·{' '}
                  <Time date={d.createdAt} />
                </small>
              </div>
            </header>
            {d.kind === 'REPORT' ? (
              <ReportReasonText text={d.body} />
            ) : (
              <div className="sp-prose">{d.body}</div>
            )}
            <AttachmentList items={d.attachments} />
            {!staff && d.notifyOnReply !== null && (
              <label>
                <input
                  type="checkbox"
                  checked={d.notifyOnReply}
                  disabled={busy}
                  onChange={(event) =>
                    void run(
                      '/support/tickets/' + id + '/reply-mail',
                      { enabled: event.target.checked },
                      { method: 'PUT', success: t('E-Mail-Einstellung gespeichert') },
                    )
                  }
                />{' '}
                {t('Bei Antworten per E-Mail benachrichtigen')}
              </label>
            )}
          </article>
          <section className="sp-activity" aria-label={t('Verlauf')}>
            <div className="sp-activity-head">
              <h2>{t('Aktivität')}</h2>
              {staff && (
                <div className="sp-tabs" role="tablist" aria-label={t('Aktivität filtern')}>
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
                      {t(label)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {(d.messagesHasMore || page > 1) && (
              <div className="sp-activity-pager">
                {d.messagesHasMore && (
                  <button type="button" className="sp-link-btn" onClick={() => setPage(page + 1)}>
                    <History size={14} /> {t('Ältere Nachrichten anzeigen')}
                  </button>
                )}
                {page > 1 && (
                  <button type="button" className="sp-link-btn" onClick={() => setPage(1)}>
                    {t('Zu den neuesten Nachrichten')}
                  </button>
                )}
              </div>
            )}
            <div className="sp-timeline">
              {!entries.length && (
                <p className="sp-muted sp-timeline-empty">
                  {staff
                    ? t('Noch keine Aktivität.')
                    : t('Noch keine Antwort. Wir melden uns hier.')}
                </p>
              )}
              {entries.map((entry) =>
                entry.kind === 'message' ? (
                  <Message key={entry.m.id} m={entry.m} requesterId={d.requester?.id} />
                ) : (
                  <div key={entry.e.id} className="sp-event">
                    <span className="sp-event-dot" aria-hidden="true">
                      <Clock3 size={12} />
                    </span>
                    <span>
                      <strong>{entry.e.actor?.displayName ?? t('System')}</strong> {entry.e.action}
                    </span>
                    <Time date={entry.e.createdAt} relative />
                  </div>
                ),
              )}
            </div>
            <Composer ticket={d} staff={staff} />
          </section>
        </div>
        <aside className="sp-ticket-side">
          {staff ? (
            <StaffControls ticket={d} />
          ) : (
            <div className="sp-card sp-side-card">
              <h2 className="sp-side-title">{t('Bearbeitungsstand')}</h2>
              <RequesterProgress status={d.status} />
              {isProposalTarget(d.targetKind) && d.target && (
                <PortalLink href={d.target.href} className="sp-btn sp-btn-secondary sp-btn-sm">
                  {t('Vorschlag in Taleshelf öffnen')} <ArrowUpRight size={14} />
                </PortalLink>
              )}
              {d.status === 'WAITING' && (
                <p className="sp-callout is-accent">
                  {t(
                    isProposalTarget(d.targetKind)
                      ? 'Die Moderation bittet um Änderungen. In Taleshelf findest du die Begründung und kannst deinen Vorschlag erneut einreichen.'
                      : 'Das Team wartet auf deine Antwort. Schreib einfach unten weiter.',
                  )}
                </p>
              )}
              <SideRow label={d.kind === 'REPORT' ? t('Zuständig') : t('Bearbeitet von')}>
                {d.assignee ? (
                  <span className="sp-person-link">
                    <Avatar name={d.assignee.displayName} src={d.assignee.avatarUrl} size={24} />{' '}
                    {d.assignee.displayName}
                  </span>
                ) : (
                  <span className="sp-muted">
                    {t(
                      d.kind === 'REPORT'
                        ? 'Taleshelf-Moderation'
                        : ['RESOLVED', 'CLOSED'].includes(d.status)
                          ? 'Taleshelf-Team'
                          : 'Wird zugeteilt',
                    )}
                  </span>
                )}
              </SideRow>
              <SideRow label={t('Erstellt')}>
                <Time date={d.createdAt} />
              </SideRow>
              <p className="sp-muted sp-small">
                <LockKeyhole size={13} /> {t('Nur du und das zuständige Team sehen diese Anfrage.')}
              </p>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
