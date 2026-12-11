'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Crown, Pencil, ShieldCheck, UserPlus } from 'lucide-react';
import { Dialog } from '@filmary/ui';
import {
  permissionsFor,
  staffPermissions,
  staffRoles,
  staffRoleLabels,
  type StaffAuditEntry,
  type StaffMember,
  type StaffRole,
  type SupportPage,
} from '@filmary/contracts';
import { api } from '@filmary/ui/api';
import { auditAreas, auditLabels, permissionLabels, roleDescriptions } from './labels';
import { PortalLink } from './links';
import { useStaff, useSupport } from './session';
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
          label="Filmary-Benutzername"
          hint="Das Konto muss sich bereits bei Filmary angemeldet haben."
        >
          <input
            value={handle}
            onChange={(event) => {
              setHandle(event.target.value);
              setSubmitted('');
            }}
            required
            autoComplete="off"
            maxLength={25}
            pattern="@?[A-Za-z][A-Za-z0-9_]{2,23}"
          />
        </Field>
        <button type="submit" className="sp-btn sp-btn-secondary">
          Konto suchen
        </button>
      </form>
      {lookup.isFetching && <Loading compact />}
      {lookup.isError && <ErrorState error={lookup.error} />}
      {member && !lookup.isError && (
        <div className="sp-team-row">
          <Avatar name={member.displayName} size={36} />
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
            {protectedAccount ? 'Geschützt' : 'Konto bestätigen'}
          </button>
        </div>
      )}
    </div>
  );
}

function MemberEditor({ member, onClose }: { member: StaffMember; onClose: () => void }) {
  const { run, busy } = useSupport();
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
            success: 'Filmary-Rollen gespeichert',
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
          <span className="sp-field-label">Rollen (kombinierbar)</span>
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
                  <strong>{staffRoleLabels[r]}</strong>
                  <small>{roleDescriptions[r]}</small>
                </span>
              </label>
            ))}
          </div>
        </div>
        <div className="sp-perm-preview">
          <span className="sp-field-label">Ergibt Zugriff auf</span>
          <div>
            {permissions.length ? (
              permissions.map((p) => (
                <span key={p} className="sp-chip is-accent">
                  {permissionLabels[p]}
                </span>
              ))
            ) : (
              <span className="sp-muted">
                Keinen Bereich – das Konto verliert den Staff-Zugang.
              </span>
            )}
          </div>
        </div>
        {member.realmRoles.length > 0 && (
          <p className="sp-muted sp-small">
            Keycloak: {member.realmRoles.map((role) => staffRoleLabels[role]).join(', ')}. Diese
            Rollen werden im Identitätsdienst verwaltet.
          </p>
        )}
        <div className="sp-form-foot">
          <button type="button" className="sp-btn sp-btn-ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button
            type="submit"
            className={cx('sp-btn', roles.length ? 'sp-btn-primary' : 'sp-btn-danger-solid')}
            disabled={!roles.length && !member.roles.length}
          >
            {roles.length ? 'Rollen speichern' : 'Filmary-Rollen entfernen'}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

export function TeamPage() {
  const { session } = useSupport();
  const staff = useStaff();
  const [editing, setEditing] = useState<StaffMember | 'new' | null>(null);
  const team = useQuery({
    queryKey: ['staff', 'team'],
    queryFn: () => api<StaffMember[]>('/staff/team'),
  });
  return (
    <>
      <PageHeader
        eyebrow="Verwaltung"
        title="Team & Rollen"
        description="Rollen gelten sofort bei der nächsten Anfrage und werden im Audit-Protokoll festgehalten. Staff-Rollen erscheinen als Abzeichen im Filmary-Profil."
        actions={
          <button type="button" className="sp-btn sp-btn-primary" onClick={() => setEditing('new')}>
            <UserPlus size={17} /> Mitglied hinzufügen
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
                <Avatar name={m.displayName} size={38} />
                <div className="sp-team-name">
                  <strong>
                    {m.displayName}
                    {self && <span className="sp-chip is-muted">Du</span>}
                  </strong>
                  <PortalLink href={'/u/' + m.username} target="_blank" className="sp-muted">
                    @{m.username} <ArrowUpRight size={12} />
                  </PortalLink>
                </div>
                <div className="sp-team-roles">
                  {m.owner && (
                    <span className="sp-role sp-role-admin" title="Geschützte Admin-Bindung">
                      <Crown size={12} /> Admin · Inhaber
                    </span>
                  )}
                  {m.roles
                    .filter((r) => !(m.owner && r === 'ADMIN'))
                    .map((r) => (
                      <RoleBadge key={r} role={r} />
                    ))}
                  {m.realmRoles.map((role) => (
                    <span key={role} className="sp-chip sp-accent">
                      Keycloak · {staffRoleLabels[role]}
                    </span>
                  ))}
                </div>
                <div className="sp-row-actions">
                  {protectedAccount ? (
                    <span
                      className="sp-muted sp-small"
                      title="Dieses Konto ist vor Rollenänderungen geschützt"
                    >
                      <ShieldCheck size={14} /> Geschützt
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="sp-btn sp-btn-ghost sp-btn-sm"
                      onClick={() => setEditing(m)}
                    >
                      <Pencil size={14} /> Rollen
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="sp-muted sp-small sp-note">
        Die Liste zeigt die zuletzt von Keycloak bestätigten Rollen. Sie werden bei der nächsten
        erfolgreichen Anmeldung oder Sitzungsprüfung aktualisiert.
      </p>
      <section className="sp-section">
        <div className="sp-section-head">
          <h2>Was die Rollen dürfen</h2>
        </div>
        <div className="sp-card sp-matrix-wrap">
          <table className="sp-matrix">
            <thead>
              <tr>
                <th scope="col">Rolle</th>
                {staffPermissions.map((p) => (
                  <th key={p} scope="col">
                    {permissionLabels[p]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {staffRoles.map((r) => {
                const granted = permissionsFor([r]);
                return (
                  <tr key={r}>
                    <th scope="row">{staffRoleLabels[r]}</th>
                    {staffPermissions.map((p) => (
                      <td key={p}>
                        {granted.includes(p) ? (
                          <span className="sp-yes" aria-label="ja">
                            ●
                          </span>
                        ) : (
                          <span className="sp-no" aria-label="nein">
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
          editing === 'new' ? 'Mitglied hinzufügen' : 'Rollen von ' + (editing?.displayName ?? '')
        }
        description={
          editing === 'new'
            ? 'Vergib einem bestehenden Filmary-Konto eine oder mehrere Rollen.'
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

function describe(e: StaffAuditEntry): string | null {
  const d = (e.detail ?? {}) as Record<string, unknown>;
  if (e.action === 'team.roles') {
    const label = (list: unknown) =>
      Array.isArray(list) && list.length
        ? list.map((r) => staffRoleLabels[r as StaffRole] ?? String(r)).join(', ')
        : 'keine';
    return label(d.before) + ' → ' + label(d.after);
  }
  if (e.action.startsWith('report.')) return typeof d.note === 'string' ? d.note : null;
  if (typeof d.title === 'string') return d.title;
  if (typeof d.question === 'string') return d.question;
  if (e.action === 'idea.status' && typeof d.status === 'string')
    return String(d.before ?? '') + ' → ' + d.status;
  return null;
}

export function AuditPage() {
  const staff = useStaff();
  const [page, setPage] = useState(1);
  const [area, setArea] = useState('');
  const query = useQuery({
    queryKey: ['staff', 'audit', page],
    queryFn: () => api<SupportPage<StaffAuditEntry>>('/staff/audit?page=' + page),
  });
  const items = (query.data?.items ?? []).filter((e) => !area || e.action.startsWith(area + '.'));
  if (!staff.permissions.includes('audit')) return null;
  return (
    <>
      <PageHeader
        eyebrow="Verwaltung"
        title="Audit-Protokoll"
        description="Rollenänderungen, Moderationsentscheidungen und redaktionelle Änderungen. Einträge sind unveränderlich."
      />
      <div className="sp-toolbar">
        <Segmented
          label="Bereich"
          value={area}
          onChange={setArea}
          options={[
            { value: '', label: 'Alle' },
            ...Object.entries(auditAreas).map(([value, label]) => ({ value, label })),
          ]}
        />
      </div>
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : !items.length ? (
        <EmptyState
          title="Keine Einträge"
          text="Für diesen Filter gibt es auf dieser Seite keine Einträge."
        />
      ) : (
        <>
          <ol className="sp-audit sp-card">
            {items.map((e) => {
              const summary = describe(e);
              return (
                <li key={e.id}>
                  <Avatar name={e.actor?.displayName ?? '?'} size={30} />
                  <div>
                    <p>
                      <strong>{e.actor?.displayName ?? 'Gelöschtes Konto'}</strong>{' '}
                      <span className="sp-chip">{auditLabels[e.action] ?? e.action}</span>
                    </p>
                    {summary && <p className="sp-audit-summary">{summary}</p>}
                    <details>
                      <summary>Details</summary>
                      <p className="sp-muted sp-small">Ziel: {e.target}</p>
                      <pre>{JSON.stringify(e.detail, null, 2)}</pre>
                    </details>
                  </div>
                  <Time date={e.createdAt} relative />
                </li>
              );
            })}
          </ol>
          <Pager page={page} more={query.data.hasMore} change={setPage} />
        </>
      )}
    </>
  );
}
