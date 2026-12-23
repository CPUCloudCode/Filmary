'use client';
import { useEffect, useState } from 'react';
import { TicketBoardView } from './board';
import { useT } from './i18n';
import { useQuery } from '@tanstack/react-query';
import {
  BadgeCheck,
  ArrowRight,
  BookOpen,
  CircleCheck,
  Flag,
  Inbox,
  Layers,
  Lightbulb,
  List,
  Map,
  Search,
  SquareKanban,
  Users,
  CircleDot,
  Trash2,
} from 'lucide-react';
import {
  ticketPriorities,
  ticketPriorityLabels,
  ticketStatuses,
  ticketStatusLabels,
  type SupportPage,
  type SupportTicket,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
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
type View = 'list' | 'board';
/** List or board, remembered per queue in this browser. */
function useView(key: string) {
  const [view, setView] = useState<View>('list');
  useEffect(() => {
    if (localStorage.getItem(key) === 'board') setView('board');
  }, [key]);
  return [
    view,
    (next: View) => {
      localStorage.setItem(key, next);
      setView(next);
    },
  ] as const;
}
export function StaffTicketQueue({ reports = false }: { reports?: boolean }) {
  const t = useT();
  const [view, setView] = useView(
    reports ? 'taleshelf.staff.reports.view' : 'taleshelf.staff.tickets.view',
  );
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
        eyebrow={reports ? t('Moderation') : t('Support')}
        title={reports ? t('Meldungen') : t('Tickets')}
        description={t(
          reports
            ? 'Gemeldete Profile, Beiträge, Kommentare und Rezensionen. Du siehst die Meldungen, die zu deiner Rolle gehören.'
            : 'Anfragen übernehmen, beantworten und nachvollziehbar abschließen.',
        )}
        actions={
          <Segmented
            label={t('Ansicht')}
            value={view}
            onChange={setView}
            options={[
              {
                value: 'list',
                label: (
                  <>
                    <List size={15} /> {t('Liste')}
                  </>
                ),
              },
              {
                value: 'board',
                label: (
                  <>
                    <SquareKanban size={15} /> {t('Board')}
                  </>
                ),
              },
            ]}
          />
        }
      />
      {view === 'board' ? (
        <TicketBoardView reports={reports} />
      ) : (
        <>
          <div className="sp-toolbar is-wrap">
            <Segmented
              label={t('Zuständigkeit')}
              value={scope}
              onChange={setScope}
              options={[
                { value: 'all', label: t('Alle') },
                { value: 'assigned', label: t('Mir zugewiesen') },
                { value: 'watching', label: t('Beobachtet') },
                { value: 'unassigned', label: t('Nicht zugewiesen') },
              ]}
            />
            <div className="sp-toolbar-fields">
              <label className="sp-search">
                <Search size={16} />
                <input
                  type="search"
                  aria-label={reports ? t('Meldungen durchsuchen') : t('Tickets durchsuchen')}
                  placeholder={t('Titel oder Nummer …')}
                  value={search}
                  maxLength={160}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              <Dropdown
                label={t('Status')}
                value={status}
                onChange={setStatus}
                options={[
                  { value: 'ACTIVE', label: t('Aktiv'), icon: <CircleDot size={15} /> },
                  { value: '', label: t('Alle Status'), icon: <Layers size={15} /> },
                  ...ticketStatuses.map((s) => ({
                    value: s,
                    label: t(ticketStatusLabels[s]),
                    icon: <ToneDot tone={toneOfTicket(s)} />,
                  })),
                ]}
              />
              <Dropdown
                label={t('Priorität')}
                value={priority}
                onChange={setPriority}
                options={[
                  { value: '', label: t('Alle Prioritäten'), icon: <Layers size={15} /> },
                  ...ticketPriorities.map((p) => ({
                    value: p,
                    label: t(ticketPriorityLabels[p]),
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
              title={t('Hier ist alles erledigt.')}
              text={t('Keine Vorgänge für diese Filter.')}
            />
          ) : (
            <>
              <div className="sp-list sp-card sp-table">
                <div className="sp-table-head" aria-hidden="true">
                  <span>{t('Nr.')}</span>
                  <span>{t('Vorgang')}</span>
                  <span>{t('Status')}</span>
                  <span>{t('Priorität')}</span>
                  <span>{t('Bearbeiter')}</span>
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
  const t = useT();
  const staff = useStaff();
  const overview = useStaffOverview();
  const o = overview.data;
  const first = session.user?.displayName.split(' ')[0] ?? '';
  const hour = new Date().getHours();
  const greeting = t(hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Hallo' : 'Guten Abend');
  return (
    <>
      <PageHeader
        eyebrow={t('Übersicht')}
        title={greeting + (first ? ', ' + first : '')}
        description={t('Was gerade ansteht – passend zu deinen Rollen.')}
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
                label={t('Offene Tickets')}
                value={o!.tickets.open}
                hint={t('{count} nicht zugewiesen', { count: o!.tickets.unassigned })}
                href="/staff/tickets"
              />
            )}
            {o!.reports && (
              <Stat
                icon={Flag}
                label={t('Offene Meldungen')}
                value={o!.reports.open}
                hint={t('{count} nicht zugewiesen', { count: o!.reports.unassigned })}
                href="/staff/reports"
              />
            )}
            {o!.verifications && (
              <Stat
                icon={BadgeCheck}
                label={t('Verifizierungen')}
                value={o!.verifications.open}
                hint={t('{count} ohne E-Mail-Code', {
                  count: o!.verifications.waiting,
                })}
                href="/moderation/verification"
              />
            )}
            {o!.ideas && (
              <Stat
                icon={Lightbulb}
                label={t('Ideen in Prüfung')}
                value={o!.ideas.review}
                hint={
                  o!.ideas.candidates
                    ? t('{count} Roadmap-Kandidaten', { count: o!.ideas.candidates })
                    : t('{count} Ideen insgesamt', { count: o!.ideas.total })
                }
                href={o!.ideas.candidates ? '/staff/ideas?candidates=1' : '/staff/ideas'}
              />
            )}
            {o!.roadmap && (
              <Stat
                icon={Map}
                label={t('Roadmap-Einträge')}
                value={o!.roadmap.published}
                hint={t('{count} Entwürfe', { count: o!.roadmap.drafts })}
                href="/staff/roadmap"
              />
            )}
            {o!.faqs && (
              <Stat
                icon={BookOpen}
                label={t('FAQ veröffentlicht')}
                value={o!.faqs.published}
                hint={t('{count} Entwürfe', { count: o!.faqs.drafts })}
                href="/staff/faq"
              />
            )}
            {!!o!.deletions && (
              <Stat
                icon={Trash2}
                label={t('Offene Löschanträge')}
                value={o!.deletions}
                hint={t('Warten auf deine Entscheidung')}
                href={o!.faqs ? '/staff/faq' : '/staff/roadmap'}
              />
            )}
            {o!.team !== null && (
              <Stat icon={Users} label={t('Teammitglieder')} value={o!.team} href="/staff/team" />
            )}
          </div>
          <section className="sp-section">
            <div className="sp-section-head">
              <h2>
                <i className="sp-online-dot" aria-hidden="true" /> {t('Gerade im Panel')}
              </h2>
            </div>
            <OnlineTeam />
          </section>
          {(o!.tickets || o!.reports) && (
            <section className="sp-section">
              <div className="sp-section-head">
                <h2>{t('Dir zugewiesen')}</h2>
                <PortalLink
                  href={o!.tickets ? '/staff/tickets' : '/staff/reports'}
                  className="sp-link-btn"
                >
                  {t('Zur Queue')} <ArrowRight size={14} />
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
                  title={t('Nichts offen für dich.')}
                  text={t(
                    (o!.tickets?.unassigned ?? 0) + (o!.reports?.unassigned ?? 0) > 0
                      ? 'In der Queue warten nicht zugewiesene Vorgänge.'
                      : 'Gerade wartet nichts auf dich.',
                  )}
                />
              )}
            </section>
          )}
          <section className="sp-section">
            <div className="sp-section-head">
              <h2>{t('Dein Zugang')}</h2>
            </div>
            <div className="sp-card sp-rights">
              <div>
                <span>{t('Rollen')}</span>
                {staff.owner && <RoleBadge role="OWNER" />}
                {staff.roles
                  .filter((r) => !(staff.owner && r === 'ADMIN'))
                  .map((r) => (
                    <RoleBadge key={r} role={r} />
                  ))}
              </div>
              <div>
                <span>{t('Bereiche')}</span>
                {staff.permissions.map((p) => (
                  <span key={p} className="sp-chip">
                    {t(permissionLabels[p])}
                  </span>
                ))}
              </div>
              {staff.owner && (
                <p className="sp-muted sp-small">
                  {t(
                    'Die Admin-Bindung deines Kontos ist geschützt und kann nicht im Panel geändert werden.',
                  )}
                </p>
              )}
            </div>
          </section>
        </>
      )}
    </>
  );
}
