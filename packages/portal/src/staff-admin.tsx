'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpDown,
  ArrowUpRight,
  Ban,
  Braces,
  ChevronDown,
  ClipboardList,
  Copy,
  Crown,
  FileText,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  Undo2,
  UserPlus,
  Vote,
} from 'lucide-react';
import { Dialog, Popover, PopoverContent, PopoverPortal, PopoverTrigger } from '@taleshelf/ui';
import {
  ideaStatusLabels,
  permissionsFor,
  sanctionDurations,
  sanctionKindLabels,
  staffPermissions,
  staffRoles,
  staffRoleLabels,
  ticketPriorityLabels,
  ticketStatusLabels,
  type IdeaStatus,
  type SanctionKind,
  type StaffAuditActor,
  type StaffAuditEntry,
  type StaffAuditSubject,
  type TicketPriority,
  type TicketStatus,
  type StaffMember,
  type StaffRole,
  type SupportPage,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { auditAreas, auditLabels, permissionLabels, roleDescriptions } from './labels';
import { PortalLink } from './links';
import { useStaff, useSupport } from './session';
import { usePortalI18n, useT } from './i18n';
import {
  Avatar,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  PageHeader,
  Pager,
  RoleBadge,
  Segmented,
  Time,
  cx,
} from './ui';

function MemberLookup({ onSelect }: { onSelect: (member: StaffMember) => void }) {
  const { session } = useSupport();
  const t = useT();
  const staff = useStaff();
  const [handle, setHandle] = useState('');
  const [submitted, setSubmitted] = useState('');
  const lookup = useQuery({
    queryKey: ['staff', 'team-lookup', submitted],
    queryFn: () => api<StaffMember>('/staff/team/account/' + encodeURIComponent(submitted)),
    enabled: !!submitted,
    retry: false,
  });
  const member = lookup.data;
  const protectedAccount =
    member &&
    (member.owner ||
      member.id === session.user?.id ||
      (!staff.owner && (member.roles.includes('ADMIN') || member.realmRoles.includes('ADMIN'))));
  return (
    <div className="sp-form">
      <form
        className="sp-form"
        onSubmit={(event) => {
          event.preventDefault();
          const username = handle.trim().replace(/^@/, '').toLowerCase();
          if (username === submitted) void lookup.refetch();
          else setSubmitted(username);
        }}
      >
        <Field
          label={t('Taleshelf-Benutzername')}
          hint={t(
            'Der Name hinter dem @ im Profil. Das Konto muss schon einmal angemeldet gewesen sein.',
          )}
        >
          <input
            value={handle}
            onChange={(event) => {
              setHandle(event.target.value);
              setSubmitted('');
            }}
            required
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={25}
            pattern="@?[A-Za-z][A-Za-z0-9_]{2,23}"
          />
        </Field>
        <button type="submit" className="sp-btn sp-btn-secondary">
          {t('Konto suchen')}
        </button>
      </form>
      {lookup.isFetching && <Loading compact />}
      {lookup.isError && <ErrorState error={lookup.error} />}
      {member && !lookup.isError && (
        <div className="sp-team-row">
          <Avatar name={member.displayName} src={member.avatarUrl} size={36} />
          <div className="sp-team-name">
            <strong>{member.displayName}</strong>
            <PortalLink href={'/u/' + member.username} target="_blank" rel="noreferrer">
              @{member.username}
            </PortalLink>
          </div>
          <button
            type="button"
            className="sp-btn sp-btn-primary"
            disabled={!!protectedAccount}
            onClick={() => onSelect(member)}
          >
            {protectedAccount ? t('Geschützt') : t('Konto bestätigen')}
          </button>
        </div>
      )}
    </div>
  );
}

function MemberEditor({ member, onClose }: { member: StaffMember; onClose: () => void }) {
  const { run, busy } = useSupport();
  const t = useT();
  const staff = useStaff();
  const [roles, setRoles] = useState<StaffRole[]>(member.roles);
  const permissions = permissionsFor([...roles, ...member.realmRoles]);
  return (
    <form
      className="sp-form"
      onSubmit={(event) => {
        event.preventDefault();
        void run(
          '/staff/team',
          { userId: member.id, previousRoles: member.roles, roles },
          {
            method: 'PUT',
            success: t('Taleshelf-Rollen gespeichert'),
            done: onClose,
          },
        );
      }}
    >
      <fieldset disabled={busy}>
        <p>
          <strong>{member.displayName}</strong> · @{member.username}
        </p>
        <div className="sp-field">
          <span className="sp-field-label">{t('Rollen (kombinierbar)')}</span>
          <div className="sp-role-grid">
            {staffRoles.map((r) => (
              <label key={r} className="sp-role-choice">
                <input
                  type="checkbox"
                  checked={roles.includes(r)}
                  disabled={r === 'ADMIN' && !staff.owner}
                  onChange={(e) =>
                    setRoles(e.target.checked ? [...roles, r] : roles.filter((x) => x !== r))
                  }
                />
                <span>
                  <strong>{t(staffRoleLabels[r])}</strong>
                  <small>{t(roleDescriptions[r])}</small>
                </span>
              </label>
            ))}
          </div>
        </div>
        <div className="sp-perm-preview">
          <span className="sp-field-label">{t('Ergibt Zugriff auf')}</span>
          <div>
            {permissions.length ? (
              permissions.map((p) => (
                <span key={p} className="sp-chip is-accent">
                  {t(permissionLabels[p])}
                </span>
              ))
            ) : (
              <span className="sp-muted">
                {t('Keinen Bereich – das Konto verliert den Staff-Zugang.')}
              </span>
            )}
          </div>
        </div>
        {member.realmRoles.length > 0 && (
          <p className="sp-muted sp-small">
            {t('Keycloak: {roles}. Diese Rollen werden im Identitätsdienst verwaltet.', {
              roles: member.realmRoles.map((role) => t(staffRoleLabels[role])).join(', '),
            })}
          </p>
        )}
        <div className="sp-form-foot">
          <button type="button" className="sp-btn sp-btn-ghost" onClick={onClose}>
            {t('Abbrechen')}
          </button>
          <button
            type="submit"
            className={cx('sp-btn', roles.length ? 'sp-btn-primary' : 'sp-btn-danger-solid')}
            disabled={!roles.length && !member.roles.length}
          >
            {roles.length ? t('Rollen speichern') : t('Taleshelf-Rollen entfernen')}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

export function TeamPage() {
  const { session } = useSupport();
  const t = useT();
  const staff = useStaff();
  const [editing, setEditing] = useState<StaffMember | 'new' | null>(null);
  const team = useQuery({
    queryKey: ['staff', 'team'],
    queryFn: () => api<StaffMember[]>('/staff/team'),
  });
  return (
    <>
      <PageHeader
        eyebrow={t('Verwaltung')}
        title={t('Team & Rollen')}
        description={t(
          'Rollen gelten sofort bei der nächsten Anfrage und werden im Audit-Protokoll festgehalten. Staff-Rollen erscheinen als Abzeichen im Taleshelf-Profil.',
        )}
        actions={
          <button type="button" className="sp-btn sp-btn-primary" onClick={() => setEditing('new')}>
            <UserPlus size={17} /> {t('Mitglied hinzufügen')}
          </button>
        }
      />
      {team.isPending ? (
        <Loading />
      ) : team.isError ? (
        <ErrorState error={team.error} retry={() => void team.refetch()} />
      ) : (
        <div className="sp-list sp-card sp-team">
          {team.data.map((m) => {
            const self = m.id === session.user?.id;
            const protectedAccount =
              m.owner ||
              self ||
              (!staff.owner && (m.roles.includes('ADMIN') || m.realmRoles.includes('ADMIN')));
            return (
              <div key={m.id} className="sp-team-row">
                <Avatar name={m.displayName} src={m.avatarUrl} size={38} />
                <div className="sp-team-name">
                  <strong>
                    {m.displayName}
                    {self && <span className="sp-chip is-muted">{t('Du')}</span>}
                  </strong>
                  <PortalLink href={'/u/' + m.username} target="_blank" className="sp-muted">
                    @{m.username} <ArrowUpRight size={12} />
                  </PortalLink>
                </div>
                <div className="sp-team-roles">
                  {m.owner && (
                    <span className="sp-role sp-role-admin" title={t('Geschützte Admin-Bindung')}>
                      <Crown size={12} /> {t('Admin · Inhaber')}
                    </span>
                  )}
                  {m.roles
                    .filter((r) => !(m.owner && r === 'ADMIN'))
                    .map((r) => (
                      <RoleBadge key={r} role={r} />
                    ))}
                  {m.realmRoles.map((role) => (
                    <span key={role} className="sp-chip sp-accent">
                      Keycloak · {t(staffRoleLabels[role])}
                    </span>
                  ))}
                </div>
                <div className="sp-row-actions">
                  {protectedAccount ? (
                    <span
                      className="sp-muted sp-small"
                      title={t('Dieses Konto ist vor Rollenänderungen geschützt')}
                    >
                      <ShieldCheck size={14} /> {t('Geschützt')}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="sp-btn sp-btn-ghost sp-btn-sm"
                      onClick={() => setEditing(m)}
                    >
                      <Pencil size={14} /> {t('Rollen')}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="sp-muted sp-small sp-note">
        {t(
          'Die Liste zeigt die zuletzt von Keycloak bestätigten Rollen. Sie werden bei der nächsten erfolgreichen Anmeldung oder Sitzungsprüfung aktualisiert.',
        )}
      </p>
      <section className="sp-section">
        <div className="sp-section-head">
          <h2>{t('Was die Rollen dürfen')}</h2>
        </div>
        <div className="sp-card sp-matrix-wrap">
          <table className="sp-matrix">
            <thead>
              <tr>
                <th scope="col">{t('Rolle')}</th>
                {staffPermissions.map((p) => (
                  <th key={p} scope="col">
                    {t(permissionLabels[p])}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {staffRoles.map((r) => {
                const granted = permissionsFor([r]);
                return (
                  <tr key={r}>
                    <th scope="row">{t(staffRoleLabels[r])}</th>
                    {staffPermissions.map((p) => (
                      <td key={p}>
                        {granted.includes(p) ? (
                          <span className="sp-yes" aria-label={t('ja')}>
                            ●
                          </span>
                        ) : (
                          <span className="sp-no" aria-label={t('nein')}>
                            –
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      <Dialog
        open={!!editing}
        onOpenChange={(open) => !open && setEditing(null)}
        title={
          editing === 'new'
            ? t('Mitglied hinzufügen')
            : t('Rollen von {name}', { name: editing?.displayName ?? '' })
        }
        description={
          editing === 'new'
            ? t('Vergib einem bestehenden Taleshelf-Konto eine oder mehrere Rollen.')
            : undefined
        }
        size="lg"
      >
        {editing === 'new' ? (
          <MemberLookup onSelect={setEditing} />
        ) : (
          editing && (
            <MemberEditor key={editing.id} member={editing} onClose={() => setEditing(null)} />
          )
        )}
      </Dialog>
    </>
  );
}

type Sentence = { text: string; vars?: Record<string, string> };
type Fact = { label: string; value: ReactNode };
const ideaWord = (status: unknown) =>
  ideaStatusLabels[status as IdeaStatus] ?? String(status ?? '–');
const durationWord = (hours: unknown) =>
  sanctionDurations.find((d) => d.hours === (typeof hours === 'number' ? hours : null))?.label ??
  String(hours) + ' h';
const fieldWords: Record<string, string> = {
  question: 'Frage',
  answer: 'Antwort',
  category: 'Kategorie',
  published: 'Sichtbarkeit',
  title: 'Titel',
  body: 'Beschreibung',
  status: 'Status',
  ideaId: 'verknüpfte Idee',
  translations: 'Übersetzungen',
  name: 'Name',
};
const languages = (value: unknown) =>
  Array.isArray(value) ? (value as string[]).map((l) => l.toUpperCase()).join(', ') : '';

/** Colour and icon of an action: created green, changed amber, removed red, roles violet. */
function actionLook(action: string): { tone: string; icon: ReactNode } {
  const verb = action.split('.').at(-1)!;
  if (action === 'team.roles') return { tone: 'violet', icon: <ShieldCheck size={12} /> };
  if (action === 'user.suspend' || action === 'report.remove' || verb === 'delete')
    return { tone: 'red', icon: <Trash2 size={12} /> };
  if (action === 'user.mute' || action === 'report.sanction' || action === 'user.reset')
    return { tone: 'orange', icon: <Ban size={12} /> };
  if (verb === 'request' || verb === 'reject') return { tone: 'red', icon: <Trash2 size={12} /> };
  if (verb === 'create') return { tone: 'green', icon: <Plus size={12} /> };
  if (action === 'user.lift' || action === 'report.dismiss' || verb === 'cancel')
    return { tone: 'blue', icon: <Undo2 size={12} /> };
  if (verb === 'vote') return { tone: 'blue', icon: <Vote size={12} /> };
  if (verb === 'reorder') return { tone: 'amber', icon: <ArrowUpDown size={12} /> };
  return { tone: 'amber', icon: <Pencil size={12} /> };
}

function Roles({ value }: { value: unknown }) {
  const t = useT();
  return Array.isArray(value) && value.length ? (
    <span className="sp-role-list">
      {(value as string[]).map((role) => (
        <RoleBadge key={role} role={role} />
      ))}
    </span>
  ) : (
    <span className="sp-muted">{t('keine')}</span>
  );
}

/**
 * Plain-language summary of an audit entry. `{subject}` marks where the linked object goes;
 * the rest are already-translated values filled in by the caller.
 */
function sentence(
  e: StaffAuditEntry,
  t: (s: string, v?: Record<string, string | number>) => string,
): { main: Sentence; facts: Fact[] } {
  const d = (e.detail ?? {}) as Record<string, unknown>;
  const str = (key: string) => (typeof d[key] === 'string' && d[key] ? (d[key] as string) : null);
  const facts: Fact[] = [];
  /** Changed fields, without those that get their own line with the new value. */
  const changed = (...shown: string[]) =>
    Array.isArray(d.changed)
      ? (d.changed as string[])
          .filter((key) => !shown.includes(key))
          .map((key) => t(fieldWords[key] ?? key))
          .join(', ')
      : '';
  const visibility = () =>
    facts.push({ label: t('Sichtbarkeit'), value: d.published ? t('Öffentlich') : t('Entwurf') });
  /** How a deletion was cleared: own entry, admin or approval of a request. */
  const deletion = () => {
    if (d.via === 'admin') facts.push({ label: t('Freigabe'), value: t('direkt als Admin') });
    if (d.via === 'approval') {
      if (str('requestedBy'))
        facts.push({ label: t('Beantragt von'), value: '@' + str('requestedBy') });
      if (Array.isArray(d.approvedBy) && d.approvedBy.length)
        facts.push({
          label: t('Freigegeben von'),
          value: (d.approvedBy as string[]).map((u) => '@' + u).join(', '),
        });
    }
    if (str('reason')) facts.push({ label: t('Begründung'), value: str('reason') });
  };
  const area = e.action.split('.')[0];
  const what = (faq: string, category: string, roadmap: string) =>
    area === 'roadmap' ? roadmap : d.kind === 'FAQ_CATEGORY' ? category : faq;
  switch (e.action) {
    case 'team.roles':
      facts.push({ label: t('Vorher'), value: <Roles value={d.before} /> });
      facts.push({ label: t('Nachher'), value: <Roles value={d.after} /> });
      return { main: { text: 'hat die Rollen von {subject} geändert' }, facts };
    case 'ticket.update': {
      if (str('status'))
        facts.push({
          label: t('Status'),
          value: t(ticketStatusLabels[str('status') as TicketStatus] ?? str('status')!),
        });
      if (str('priority'))
        facts.push({
          label: t('Priorität'),
          value: t(ticketPriorityLabels[str('priority') as TicketPriority] ?? str('priority')!),
        });
      if ('assigneeId' in d)
        facts.push({
          label: t('Bearbeiter'),
          value: e.assignee ? e.assignee.label : t('Zuweisung entfernt'),
        });
      return { main: { text: 'hat {subject} aktualisiert' }, facts };
    }
    case 'report.dismiss':
    case 'report.remove':
    case 'report.sanction': {
      if (Array.isArray(d.measures) && d.measures.length)
        facts.push({
          label: t('Maßnahmen'),
          value: (d.measures as string[]).map((m) => t(m)).join(', '),
        });
      if (str('note')) facts.push({ label: t('Interne Begründung'), value: str('note') });
      return {
        main: {
          text:
            e.action === 'report.dismiss'
              ? 'hat {subject} ohne Verstoß abgeschlossen'
              : e.action === 'report.remove'
                ? 'hat den Inhalt aus {subject} ausgeblendet'
                : 'hat {subject} mit Maßnahmen abgeschlossen',
        },
        facts,
      };
    }
    case 'user.mute':
    case 'user.suspend': {
      facts.push({ label: t('Dauer'), value: t(durationWord(d.hours)) });
      if (str('reason'))
        facts.push({ label: t('Begründung für die Person'), value: str('reason') });
      return {
        main: {
          text:
            e.action === 'user.mute'
              ? 'hat {subject} einen Timeout gegeben'
              : 'hat {subject} gesperrt',
        },
        facts,
      };
    }
    case 'user.lift':
      return {
        main: {
          text: 'hat die Maßnahme „{kind}“ für {subject} aufgehoben',
          vars: { kind: t(sanctionKindLabels[d.kind as SanctionKind] ?? String(d.kind ?? '')) },
        },
        facts,
      };
    case 'user.reset':
      return { main: { text: 'hat das Profil von {subject} zurückgesetzt' }, facts };
    case 'idea.status': {
      facts.push({ label: t('Vorher'), value: t(ideaWord(d.before)) });
      facts.push({ label: t('Nachher'), value: t(ideaWord(d.status)) });
      if (str('response'))
        facts.push({ label: t('Antwort an die Community'), value: str('response') });
      return {
        main: {
          text:
            d.via === 'roadmap'
              ? 'hat die Idee {subject} über die Roadmap mitbewegt'
              : 'hat die Idee {subject} eingeordnet',
        },
        facts,
      };
    }
    case 'faq.create':
      if (str('category')) facts.push({ label: t('Kategorie'), value: str('category') });
      visibility();
      if (languages(d.translations))
        facts.push({ label: t('Übersetzungen'), value: languages(d.translations) });
      return { main: { text: 'hat die Frage {subject} angelegt' }, facts };
    case 'faq.update': {
      const shown = ['published', 'category', 'translations'];
      if (changed(...shown)) facts.push({ label: t('Geändert'), value: changed(...shown) });
      if (Array.isArray(d.changed) && d.changed.includes('published')) visibility();
      if (str('beforeCategory'))
        facts.push({
          label: t('Kategorie'),
          value: str('beforeCategory') + ' → ' + (str('category') ?? ''),
        });
      const tr = (d.translations ?? {}) as Record<string, unknown>;
      if (languages(tr.added))
        facts.push({ label: t('Übersetzung neu'), value: languages(tr.added) });
      if (languages(tr.updated))
        facts.push({ label: t('Übersetzung geändert'), value: languages(tr.updated) });
      if (languages(tr.removed))
        facts.push({ label: t('Übersetzung entfernt'), value: languages(tr.removed) });
      return { main: { text: 'hat die Frage {subject} bearbeitet' }, facts };
    }
    case 'faq.delete':
      if (str('category')) facts.push({ label: t('Kategorie'), value: str('category') });
      deletion();
      return { main: { text: 'hat die Frage {subject} gelöscht' }, facts };
    case 'faq.reorder':
      if (Array.isArray(d.categories) && d.categories.length)
        facts.push({ label: t('Kategorien'), value: (d.categories as string[]).join(' · ') });
      if (Array.isArray(d.moved) && d.moved.length)
        facts.push({ label: t('Verschoben'), value: (d.moved as string[]).join(' · ') });
      return { main: { text: 'hat die Reihenfolge der FAQ geändert' }, facts };
    case 'faq.category.create':
      if (d.translations && typeof d.translations === 'object')
        for (const [locale, name] of Object.entries(d.translations as Record<string, string>))
          facts.push({ label: locale.toUpperCase(), value: name });
      return { main: { text: 'hat die Kategorie {subject} angelegt' }, facts };
    case 'faq.category.update':
      if (str('before'))
        facts.push({ label: t('Name'), value: str('before') + ' → ' + (str('name') ?? '') });
      if (languages(d.languages))
        facts.push({ label: t('Übersetzungen'), value: languages(d.languages) });
      return { main: { text: 'hat die Kategorie {subject} bearbeitet' }, facts };
    case 'faq.category.delete':
      deletion();
      return { main: { text: 'hat die Kategorie {subject} gelöscht' }, facts };
    case 'roadmap.create':
      facts.push({ label: t('Spalte'), value: t(ideaWord(d.status)) });
      visibility();
      return { main: { text: 'hat den Roadmap-Eintrag {subject} angelegt' }, facts };
    case 'roadmap.update':
      if (changed('status')) facts.push({ label: t('Geändert'), value: changed('status') });
      if (str('before') && str('status') && str('before') !== str('status'))
        facts.push({
          label: t('Spalte'),
          value: t(ideaWord(d.before)) + ' → ' + t(ideaWord(d.status)),
        });
      return { main: { text: 'hat den Roadmap-Eintrag {subject} bearbeitet' }, facts };
    case 'roadmap.delete':
      deletion();
      return { main: { text: 'hat den Roadmap-Eintrag {subject} gelöscht' }, facts };
    case 'roadmap.reorder':
      return { main: { text: 'hat die Roadmap neu sortiert' }, facts };
    case 'faq.deletion.request':
    case 'roadmap.deletion.request':
      if (str('reason')) facts.push({ label: t('Begründung'), value: str('reason') });
      return {
        main: {
          text: what(
            'hat die Löschung der Frage {subject} beantragt',
            'hat die Löschung der Kategorie {subject} beantragt',
            'hat die Löschung des Roadmap-Eintrags {subject} beantragt',
          ),
        },
        facts,
      };
    case 'faq.deletion.vote':
    case 'roadmap.deletion.vote':
      return {
        main: {
          text: d.approve
            ? 'hat der Löschung von {subject} zugestimmt'
            : 'hat die Löschung von {subject} abgelehnt',
        },
        facts,
      };
    case 'faq.deletion.reject':
    case 'roadmap.deletion.reject':
      return { main: { text: 'hat den Löschantrag für {subject} abgelehnt' }, facts };
    case 'faq.deletion.cancel':
    case 'roadmap.deletion.cancel':
      return { main: { text: 'hat den Löschantrag für {subject} zurückgezogen' }, facts };
    default:
      return { main: { text: 'hat „{action}“ ausgeführt', vars: { action: e.action } }, facts };
  }
}

function SubjectLink({ subject }: { subject: StaffAuditSubject }) {
  return subject.href ? (
    <PortalLink
      href={subject.href}
      className="sp-audit-subject"
      {...(subject.kind === 'user' ? { target: '_blank', rel: 'noreferrer' } : {})}
    >
      {subject.label}
    </PortalLink>
  ) : (
    <span className="sp-audit-subject is-gone">{subject.label}</span>
  );
}

/** Name of who acted; hovering or clicking shows roles, profile link and a copy action. */
function ActorCard({ actor }: { actor: StaffAuditActor }) {
  const t = useT();
  const { toast } = useSupport();
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const hover = (next: boolean) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(next), next ? 250 : 150);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const roles = actor.owner ? ['OWNER', ...actor.roles.filter((r) => r !== 'ADMIN')] : actor.roles;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className="sp-audit-actor"
        onPointerEnter={(event) => event.pointerType === 'mouse' && hover(true)}
        onPointerLeave={(event) => event.pointerType === 'mouse' && hover(false)}
      >
        {actor.displayName}
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          className="sp-picker-panel sp-person-card"
          align="start"
          sideOffset={6}
          onPointerEnter={() => hover(true)}
          onPointerLeave={() => hover(false)}
        >
          <div className="sp-person-card-head">
            <Avatar name={actor.displayName} src={actor.avatarUrl} size={44} />
            <div>
              <strong>{actor.displayName}</strong>
              <small className="sp-muted">@{actor.username}</small>
            </div>
          </div>
          <div className="sp-role-list">
            {roles.length ? (
              roles.map((role) => <RoleBadge key={role} role={role} />)
            ) : (
              <span className="sp-muted sp-small">{t('Keine Teamrolle mehr')}</span>
            )}
          </div>
          <div className="sp-person-card-actions">
            <PortalLink
              href={'/u/' + actor.username}
              target="_blank"
              rel="noreferrer"
              className="sp-btn sp-btn-secondary sp-btn-sm"
            >
              <ArrowUpRight size={14} /> {t('Profil in Taleshelf')}
            </PortalLink>
            <button
              type="button"
              className="sp-btn sp-btn-ghost sp-btn-sm"
              onClick={() =>
                void navigator.clipboard
                  .writeText('@' + actor.username)
                  .then(() => toast(t('@{user} kopiert', { user: actor.username })))
                  .catch(() => toast(t('Kopieren hat nicht geklappt.'), 'error'))
              }
            >
              <Copy size={14} /> {t('Namen kopieren')}
            </button>
          </div>
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}

function AuditRow({ entry: e, dev }: { entry: StaffAuditEntry; dev: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { main, facts } = sentence(e, t);
  const look = actionLook(e.action);
  const parts = t(main.text, main.vars).split('{subject}');
  const expanded = open || dev;
  return (
    <li className={'sp-tone-' + look.tone}>
      <span className="sp-audit-avatar">
        <Avatar name={e.actor?.displayName ?? '?'} src={e.actor?.avatarUrl} size={32} />
        <span className="sp-audit-action-icon" aria-hidden="true">
          {look.icon}
        </span>
      </span>
      <div className="sp-audit-body">
        <p className="sp-audit-line">
          {e.actor ? <ActorCard actor={e.actor} /> : <strong>{t('Gelöschtes Konto')}</strong>}{' '}
          {parts[0]}
          {parts.length > 1 && (e.subject ? <SubjectLink subject={e.subject} /> : t('ein Objekt'))}
          {parts[1]}
        </p>
        <div className="sp-audit-meta">
          <span className="sp-audit-chip">{t(auditLabels[e.action] ?? e.action)}</span>
          {e.ticket && (
            <span>
              {t('aus')} <SubjectLink subject={e.ticket} />
            </span>
          )}
          {facts.length > 0 && !dev && (
            <button
              type="button"
              className="sp-audit-toggle"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              <ChevronDown size={13} className={cx(open && 'is-open')} />
              {open ? t('Weniger') : t('Details ({count})', { count: facts.length })}
            </button>
          )}
        </div>
        {expanded && facts.length > 0 && (
          <dl className="sp-audit-facts">
            {facts.map((f) => (
              <div key={f.label}>
                <dt>{f.label}</dt>
                <dd>{f.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {dev && (
          <pre className="sp-audit-json">
            {JSON.stringify(
              {
                id: e.id,
                action: e.action,
                target: e.target,
                actor: e.actor?.id ?? null,
                detail: e.detail,
                createdAt: e.createdAt,
              },
              null,
              2,
            )}
          </pre>
        )}
      </div>
      <Time date={e.createdAt} relative />
    </li>
  );
}

/** Entries grouped by calendar day: today, yesterday, then the date. */
function byDay(items: StaffAuditEntry[], intl: string, t: (s: string) => string) {
  const key = (date: Date) => date.toDateString();
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400_000);
  const groups: { label: string; items: StaffAuditEntry[] }[] = [];
  for (const item of items) {
    const date = new Date(item.createdAt);
    const label =
      key(date) === key(today)
        ? t('Heute')
        : key(date) === key(yesterday)
          ? t('Gestern')
          : new Intl.DateTimeFormat(intl, {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric',
            }).format(date);
    const last = groups.at(-1);
    if (last?.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}

export function AuditPage() {
  const staff = useStaff();
  const { t, intl } = usePortalI18n();
  const [page, setPage] = useState(1);
  const [area, setArea] = useState('');
  const [dev, setDev] = useState(false);
  const query = useQuery({
    queryKey: ['staff', 'audit', area, page],
    queryFn: () =>
      api<SupportPage<StaffAuditEntry>>(
        '/staff/audit?page=' + page + (area ? '&area=' + area : ''),
      ),
    enabled: staff.permissions.includes('audit'),
    placeholderData: (previous) => previous,
  });
  if (!staff.permissions.includes('audit')) return null;
  const items = query.data?.items ?? [];
  return (
    <>
      <PageHeader
        eyebrow={t('Verwaltung')}
        title={t('Audit-Protokoll')}
        description={t(
          'Rollenänderungen, Moderationsentscheidungen und redaktionelle Änderungen. Einträge sind unveränderlich.',
        )}
        actions={
          <Segmented
            label={t('Darstellung')}
            value={dev ? 'dev' : 'plain'}
            onChange={(value) => setDev(value === 'dev')}
            options={[
              {
                value: 'plain',
                label: (
                  <>
                    <FileText size={15} /> {t('Klartext')}
                  </>
                ),
              },
              {
                value: 'dev',
                label: (
                  <>
                    <Braces size={15} /> {t('Dev-Ansicht')}
                  </>
                ),
              },
            ]}
          />
        }
      />
      <div className="sp-toolbar">
        <Segmented
          label={t('Bereich')}
          value={area}
          onChange={(value) => {
            setArea(value);
            setPage(1);
          }}
          options={[
            { value: '', label: t('Alle') },
            ...Object.entries(auditAreas).map(([value, label]) => ({ value, label: t(label) })),
          ]}
        />
      </div>
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : !items.length ? (
        <EmptyState
          icon={<ClipboardList size={22} />}
          title={t('Keine Einträge')}
          text={t('Für diesen Bereich gibt es noch keine Einträge.')}
        />
      ) : (
        <>
          {byDay(items, intl, t).map((group) => (
            <section key={group.label} className="sp-audit-day">
              <h2 className="sp-audit-day-title">{group.label}</h2>
              <ol className={cx('sp-audit sp-card', dev && 'is-dev')}>
                {group.items.map((e) => (
                  <AuditRow key={e.id} entry={e} dev={dev} />
                ))}
              </ol>
            </section>
          ))}
          <Pager page={page} more={query.data.hasMore} change={setPage} />
        </>
      )}
    </>
  );
}
