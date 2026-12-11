'use client';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  BookOpen,
  CircleCheck,
  Flag,
  Inbox,
  Lightbulb,
  Map,
  Search,
  Users,
} from 'lucide-react';
import {
  ticketPriorities,
  ticketPriorityLabels,
  ticketStatuses,
  ticketStatusLabels,
  type SupportPage,
  type SupportTicket,
} from '@filmary/contracts';
import { api } from '@filmary/ui/api';
import { PortalLink } from './links';
import { useStaff, useSupport } from './session';
import { useStaffOverview } from './staff-shell';
import { TicketRow } from './tickets';
import { OnlineTeam, useViewersOf, Viewers } from './presence';
import { permissionLabels } from './labels';
import {
  Dropdown,
  EmptyState,
  ErrorState,
  Loading,
  PageHeader,
  Pager,
  PriorityIcon,
  RoleBadge,
  Segmented,
  ToneDot,
  toneOfTicket,
} from './ui';

function useDebounced<T>(value: T, ms = 300) {
  const [current, setCurrent] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setCurrent(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return current;
}

type Scope = 'all' | 'assigned' | 'watching' | 'unassigned';
export function StaffTicketQueue({ reports = false }: { reports?: boolean }) {
  const [scope, setScope] = useState<Scope>('all');
  const [status, setStatus] = useState('ACTIVE');
  const [priority, setPriority] = useState('');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const viewersOf = useViewersOf();
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [scope, status, priority, q]);
  const qs = new URLSearchParams({
    page: String(page),
    kind: reports ? 'REPORT' : 'SUPPORT',
    ...(status ? { status } : {}),
    ...(priority ? { priority } : {}),
    ...(scope !== 'all' ? { mine: scope } : {}),
    ...(q ? { q } : {}),
  });
  const query = useQuery({
    queryKey: ['staff', 'tickets', qs.toString()],
    queryFn: () => api<SupportPage<SupportTicket>>('/staff/tickets?' + qs),
    refetchInterval: 30000,
    placeholderData: (previous) => previous,
  });
  return (
    <>
      <PageHeader
        eyebrow={reports ? 'Moderation' : 'Support'}
        title={reports ? 'Meldungen' : 'Tickets'}
        description={
          reports
            ? 'Gemeldete Profile, Beiträge, Kommentare und Rezensionen. Du siehst die Meldungen, die zu deiner Rolle gehören.'
            : 'Anfragen übernehmen, beantworten und nachvollziehbar abschließen.'
        }
      />
      <div className="sp-toolbar is-wrap">
        <Segmented
          label="Zuständigkeit"
          value={scope}
          onChange={setScope}
          options={[
            { value: 'all', label: 'Alle' },
            { value: 'assigned', label: 'Mir zugewiesen' },
            { value: 'watching', label: 'Beobachtet' },
            { value: 'unassigned', label: 'Nicht zugewiesen' },
          ]}
        />
        <div className="sp-toolbar-fields">
          <label className="sp-search">
            <Search size={16} />
            <input
              type="search"
              aria-label={reports ? 'Meldungen durchsuchen' : 'Tickets durchsuchen'}
              placeholder="Titel oder Nummer …"
              value={search}
              maxLength={160}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <Dropdown
            label="Status"
            value={status}
            onChange={setStatus}
            options={[
              { value: 'ACTIVE', label: 'Aktiv' },
              { value: '', label: 'Alle Status' },
              ...ticketStatuses.map((s) => ({
                value: s,
                label: ticketStatusLabels[s],
                icon: <ToneDot tone={toneOfTicket(s)} />,
              })),
            ]}
          />
          <Dropdown
            label="Priorität"
            value={priority}
            onChange={setPriority}
            options={[
              { value: '', label: 'Alle Prioritäten' },
              ...ticketPriorities.map((p) => ({
                value: p,
                label: ticketPriorityLabels[p],
                icon: <PriorityIcon priority={p} />,
              })),
            ]}
          />
        </div>
      </div>
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : !query.data.items.length ? (
        <EmptyState
          icon={<CircleCheck size={22} />}
          title="Hier ist alles erledigt."
          text="Keine Vorgänge für diese Filter."
        />
      ) : (
        <>
          <div className="sp-list sp-card sp-table">
            <div className="sp-table-head" aria-hidden="true">
              <span>Nr.</span>
              <span>Vorgang</span>
              <span>Status</span>
              <span>Priorität</span>
              <span>Bearbeiter</span>
            </div>
            {query.data.items.map((t) => (
              <TicketRow
                key={t.id}
                ticket={t}
                staff
                href={(reports ? '/staff/reports/' : '/staff/tickets/') + t.id}
                viewers={<Viewers people={viewersOf({ ticketId: t.id })} />}
              />
            ))}
          </div>
          <Pager page={page} more={query.data.hasMore} change={setPage} />
        </>
      )}
    </>
  );
}

function Stat({
  label,
  value,
  hint,
  href,
  icon: Icon,
}: {
  label: string;
  value: number | undefined;
  hint?: string;
  href: string;
  icon: typeof Inbox;
}) {
  return (
    <PortalLink href={href} className="sp-stat">
      <span className="sp-stat-icon">
        <Icon size={18} />
      </span>
      <span className="sp-stat-value">{value ?? '–'}</span>
      <span className="sp-stat-label">{label}</span>
      {hint && <span className="sp-stat-hint">{hint}</span>}
    </PortalLink>
  );
}

export function StaffDashboard() {
  const { session } = useSupport();
  const staff = useStaff();
  const overview = useStaffOverview();
  const o = overview.data;
  const first = session.user?.displayName.split(' ')[0] ?? '';
  const hour = new Date().getHours();
  const greeting = hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Hallo' : 'Guten Abend';
  return (
    <>
      <PageHeader
        eyebrow="Übersicht"
        title={greeting + (first ? ', ' + first : '')}
        description="Was gerade ansteht – passend zu deinen Rollen."
      />
      {overview.isPending ? (
        <Loading />
      ) : overview.isError ? (
        <ErrorState error={overview.error} retry={() => void overview.refetch()} />
      ) : (
        <>
          <div className="sp-stats">
            {o!.tickets && (
              <Stat
                icon={Inbox}
                label="Offene Tickets"
                value={o!.tickets.open}
                hint={o!.tickets.unassigned + ' nicht zugewiesen'}
                href="/staff/tickets"
              />
            )}
            {o!.reports && (
              <Stat
                icon={Flag}
                label="Offene Meldungen"
                value={o!.reports.open}
                hint={o!.reports.unassigned + ' nicht zugewiesen'}
                href="/staff/reports"
              />
            )}
            {o!.ideas && (
              <Stat
                icon={Lightbulb}
                label="Ideen in Prüfung"
                value={o!.ideas.review}
                hint={o!.ideas.total + ' Ideen insgesamt'}
                href="/staff/ideas"
              />
            )}
            {o!.roadmap && (
              <Stat
                icon={Map}
                label="Roadmap-Einträge"
                value={o!.roadmap.published}
                hint={o!.roadmap.drafts + ' Entwürfe'}
                href="/staff/roadmap"
              />
            )}
            {o!.faqs && (
              <Stat
                icon={BookOpen}
                label="FAQ veröffentlicht"
                value={o!.faqs.published}
                hint={o!.faqs.drafts + ' Entwürfe'}
                href="/staff/faq"
              />
            )}
            {o!.team !== null && (
              <Stat icon={Users} label="Teammitglieder" value={o!.team} href="/staff/team" />
            )}
          </div>
          <section className="sp-section">
            <div className="sp-section-head">
              <h2>
                <i className="sp-online-dot" aria-hidden="true" /> Gerade im Panel
              </h2>
            </div>
            <OnlineTeam />
          </section>
          {(o!.tickets || o!.reports) && (
            <section className="sp-section">
              <div className="sp-section-head">
                <h2>Dir zugewiesen</h2>
                <PortalLink
                  href={o!.tickets ? '/staff/tickets' : '/staff/reports'}
                  className="sp-link-btn"
                >
                  Zur Queue <ArrowRight size={14} />
                </PortalLink>
              </div>
              {o!.assigned.length ? (
                <div className="sp-list sp-card">
                  {o!.assigned.map((t) => (
                    <TicketRow
                      key={t.id}
                      ticket={t}
                      staff
                      href={(t.kind === 'REPORT' ? '/staff/reports/' : '/staff/tickets/') + t.id}
                    />
                  ))}
                </div>
              ) : (
                <EmptyState
                  compact
                  icon={<CircleCheck size={20} />}
                  title="Nichts offen für dich."
                  text={
                    (o!.tickets?.unassigned ?? 0) + (o!.reports?.unassigned ?? 0) > 0
                      ? 'In der Queue warten nicht zugewiesene Vorgänge.'
                      : 'Gerade wartet nichts auf dich.'
                  }
                />
              )}
            </section>
          )}
          <section className="sp-section">
            <div className="sp-section-head">
              <h2>Dein Zugang</h2>
            </div>
            <div className="sp-card sp-rights">
              <div>
                <span>Rollen</span>
                {staff.owner && <RoleBadge role="OWNER" />}
                {staff.roles
                  .filter((r) => !(staff.owner && r === 'ADMIN'))
                  .map((r) => (
                    <RoleBadge key={r} role={r} />
                  ))}
              </div>
              <div>
                <span>Bereiche</span>
                {staff.permissions.map((p) => (
                  <span key={p} className="sp-chip">
                    {permissionLabels[p]}
                  </span>
                ))}
              </div>
              {staff.owner && (
                <p className="sp-muted sp-small">
                  Die Admin-Bindung deines Kontos ist geschützt und kann nicht im Panel geändert
                  werden.
                </p>
              )}
            </div>
          </section>
        </>
      )}
    </>
  );
}
