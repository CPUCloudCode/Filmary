'use client';
import { useEffect, useState, type DragEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, Flag, GripVertical, Layers, LockKeyhole, Users } from 'lucide-react';
import {
  ticketCategoryLabels,
  ticketPriorities,
  ticketPriorityLabels,
  ticketStatusLabels,
  type SupportTicket,
  type TicketBoard,
  type TicketStatus,
} from '@taleshelf/contracts';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@taleshelf/ui';
import { api } from '@taleshelf/ui/api';
import { PortalLink } from './links';
import { useSupport } from './session';
import { useT } from './i18n';
import { useViewersOf, Viewers } from './presence';
import {
  Avatar,
  Dropdown,
  EmptyState,
  ErrorState,
  Loading,
  PriorityIcon,
  Segmented,
  Time,
  ToneDot,
  cx,
  toneOfTicket,
} from './ui';

const finished: TicketStatus[] = ['RESOLVED', 'CLOSED'];

/**
 * Kanban view of the queue: one column per status. On the own board ("Meine") tickets can be
 * dragged between columns; the change goes through the same PATCH as the ticket page, with the
 * ticket version against parallel edits. "Alle" is read-only to keep the team's work stable.
 */
export function TicketBoardView({ reports = false }: { reports?: boolean }) {
  const t = useT();
  const { run } = useSupport();
  const client = useQueryClient();
  const viewersOf = useViewersOf();
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [priority, setPriority] = useState('');
  const [dragging, setDragging] = useState<SupportTicket | null>(null);
  const [over, setOver] = useState<TicketStatus | null>(null);
  // Moves shown right away until the refetch confirms them.
  const [pending, setPending] = useState<Record<string, TicketStatus>>({});
  const qs = new URLSearchParams({
    kind: reports ? 'REPORT' : 'SUPPORT',
    scope,
    ...(priority ? { priority } : {}),
  });
  const query = useQuery({
    queryKey: ['staff', 'board', qs.toString()],
    queryFn: () => api<TicketBoard>('/staff/board?' + qs),
    refetchInterval: 30000,
    placeholderData: (previous) => previous,
  });
  useEffect(() => setPending({}), [query.data]);
  const editable = scope === 'mine';
  const locked = new Set(query.data?.locked ?? []);
  /** Why a ticket may not go to a column, or null when it may. */
  const blocked = (ticket: SupportTicket, status: TicketStatus) => {
    if (locked.has(ticket.id)) return t('Folgt der Prüfung des Buchvorschlags');
    if (ticket.kind === 'REPORT' && finished.includes(status) && !finished.includes(ticket.status))
      return t('Meldungen werden über die Entscheidung im Ticket abgeschlossen.');
    return null;
  };
  const move = async (ticket: SupportTicket, status: TicketStatus) => {
    if (ticket.status === status || blocked(ticket, status)) return;
    setPending((p) => ({ ...p, [ticket.id]: status }));
    const ok = await run(
      '/staff/tickets/' + ticket.id,
      { status, version: ticket.version },
      {
        method: 'PATCH',
        success: t('REL-{number} → {status}', {
          number: ticket.number,
          status: t(ticketStatusLabels[status]),
        }),
      },
    );
    if (!ok) {
      setPending((p) => {
        const next = { ...p };
        delete next[ticket.id];
        return next;
      });
      void client.invalidateQueries({ queryKey: ['staff', 'board'] });
    }
  };
  const columns = (query.data?.columns ?? []).map((column) => ({
    ...column,
    items: [] as SupportTicket[],
  }));
  for (const column of query.data?.columns ?? [])
    for (const item of column.items) {
      const status = pending[item.id] ?? column.status;
      const target = columns.find((c) => c.status === status);
      if (!target) continue;
      target.items.push(item);
      if (status !== column.status) {
        target.total++;
        columns.find((c) => c.status === column.status)!.total--;
      }
    }
  const onDrop = (event: DragEvent, status: TicketStatus) => {
    event.preventDefault();
    setOver(null);
    if (dragging) void move(dragging, status);
    setDragging(null);
  };
  return (
    <>
      <div className="sp-toolbar is-wrap">
        <Segmented
          label={t('Board')}
          value={scope}
          onChange={setScope}
          options={[
            { value: 'mine', label: t('Mein Board') },
            { value: 'all', label: t('Alle Vorgänge') },
          ]}
        />
        <div className="sp-toolbar-fields">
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
      <p className="sp-muted sp-small sp-board-hint">
        {editable
          ? t(
              'Ziehe deine Tickets in eine andere Spalte, um den Status zu ändern. Erledigte Spalten zeigen die letzten 14 Tage.',
            )
          : t(
              'Alle Vorgänge deiner Bereiche, nur zum Lesen. Status änderst du im Ticket oder auf deinem Board.',
            )}
      </p>
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : !columns.some((c) => c.items.length) ? (
        <EmptyState
          icon={<Users size={22} />}
          title={editable ? t('Dir ist gerade nichts zugewiesen.') : t('Keine Vorgänge.')}
          text={
            editable
              ? t('Übernimm ein Ticket aus der Liste, dann erscheint es hier.')
              : t('Für diesen Filter gibt es nichts zu tun.')
          }
        />
      ) : (
        <div
          className={cx('sp-kanban', query.isPlaceholderData && 'is-stale')}
          aria-label={t('Board')}
          aria-busy={query.isPlaceholderData || undefined}
        >
          {columns.map((column) => {
            const disallowed = dragging ? blocked(dragging, column.status) : null;
            return (
              <section
                key={column.status}
                className={cx(
                  'sp-kanban-col',
                  over === column.status && !disallowed && 'is-over',
                  dragging && disallowed && 'is-blocked',
                )}
                aria-label={t(ticketStatusLabels[column.status])}
                onDragOver={(event) => {
                  if (!dragging || disallowed) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'move';
                  setOver(column.status);
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node)) setOver(null);
                }}
                onDrop={(event) => onDrop(event, column.status)}
              >
                <header>
                  <ToneDot tone={toneOfTicket(column.status)} />
                  <strong>{t(ticketStatusLabels[column.status])}</strong>
                  <span className="sp-count">{column.total}</span>
                </header>
                <div className="sp-kanban-list">
                  {column.items.map((ticket) => {
                    const isLocked = locked.has(ticket.id);
                    const draggable = editable && !isLocked;
                    return (
                      <article
                        key={ticket.id}
                        className={cx(
                          'sp-kanban-card',
                          draggable && 'is-draggable',
                          dragging?.id === ticket.id && 'is-dragging',
                          pending[ticket.id] && 'is-pending',
                        )}
                        draggable={draggable}
                        onDragStart={(event) => {
                          event.dataTransfer.effectAllowed = 'move';
                          event.dataTransfer.setData('text/plain', ticket.id);
                          setDragging(ticket);
                        }}
                        onDragEnd={() => {
                          setDragging(null);
                          setOver(null);
                        }}
                      >
                        <div className="sp-kanban-card-top">
                          <span className="sp-ticket-key">
                            {ticket.kind === 'REPORT' && <Flag size={12} />}REL-{ticket.number}
                          </span>
                          <Viewers people={viewersOf({ ticketId: ticket.id })} />
                          {isLocked ? (
                            <span
                              className="sp-kanban-lock"
                              title={t('Folgt der Prüfung des Buchvorschlags')}
                            >
                              <LockKeyhole size={13} />
                            </span>
                          ) : (
                            draggable && <GripVertical size={14} className="sp-kanban-grip" />
                          )}
                        </div>
                        <PortalLink
                          className="sp-kanban-title"
                          href={(reports ? '/staff/reports/' : '/staff/tickets/') + ticket.id}
                          draggable={false}
                        >
                          {ticket.title}
                        </PortalLink>
                        <small className="sp-muted">
                          {t(ticketCategoryLabels[ticket.category] ?? ticket.category)} ·{' '}
                          <Time date={ticket.updatedAt} relative />
                        </small>
                        <div className="sp-kanban-card-foot">
                          <span title={t(ticketPriorityLabels[ticket.priority])}>
                            <PriorityIcon priority={ticket.priority} />
                          </span>
                          {draggable && (
                            <Menu>
                              <MenuTrigger
                                className="sp-icon-btn is-small"
                                aria-label={t('REL-{number} verschieben', {
                                  number: ticket.number,
                                })}
                                title={t('Verschieben nach …')}
                              >
                                <ArrowRightLeft size={13} />
                              </MenuTrigger>
                              <MenuContent align="end">
                                <MenuLabel>{t('Verschieben nach …')}</MenuLabel>
                                {columns
                                  .filter(
                                    (c) => c.status !== column.status && !blocked(ticket, c.status),
                                  )
                                  .map((c) => (
                                    <MenuItem
                                      key={c.status}
                                      onSelect={() => void move(ticket, c.status)}
                                    >
                                      <ToneDot tone={toneOfTicket(c.status)} />
                                      {t(ticketStatusLabels[c.status])}
                                    </MenuItem>
                                  ))}
                              </MenuContent>
                            </Menu>
                          )}
                          <span className="sp-kanban-assignee">
                            {ticket.assignee ? (
                              <span title={ticket.assignee.displayName}>
                                <Avatar
                                  name={ticket.assignee.displayName}
                                  src={ticket.assignee.avatarUrl}
                                  size={24}
                                />
                              </span>
                            ) : (
                              <span className="sp-avatar-empty" title={t('Nicht zugewiesen')} />
                            )}
                          </span>
                        </div>
                      </article>
                    );
                  })}
                  {column.total > column.items.length && (
                    <p className="sp-muted sp-small sp-kanban-more">
                      {t('+{count} weitere in der Liste', {
                        count: column.total - column.items.length,
                      })}
                    </p>
                  )}
                  {dragging && disallowed && column.status !== dragging.status && (
                    <p className="sp-kanban-blocked">{disallowed}</p>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
