'use client';
import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Bug,
  CircleHelp,
  Flag,
  Inbox,
  LockKeyhole,
  MessageSquareText,
  Plus,
  Search,
  Send,
  UserRound,
  Sparkles,
} from 'lucide-react';
import {
  ticketCategoryLabels,
  type Faq,
  type SupportPage,
  type SupportTicket,
} from '@filmary/contracts';
import { api } from '@filmary/ui/api';
import { PortalLink, usePortalNavigate } from './links';
import { Markdown } from './markdown';
import { useSupport } from './session';
import {
  Avatar,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  LoginPrompt,
  PageHeader,
  Pager,
  PriorityBadge,
  Segmented,
  Time,
  TicketStatusBadge,
  cx,
} from './ui';

export const categoryOptions = [
  {
    value: 'QUESTION',
    label: 'Frage zur App',
    text: 'Wie funktioniert etwas in Filmary?',
    icon: CircleHelp,
  },
  {
    value: 'BUG',
    label: 'Fehler melden',
    text: 'Etwas funktioniert nicht wie erwartet.',
    icon: Bug,
  },
  {
    value: 'ACCOUNT',
    label: 'Mein Konto',
    text: 'Anmeldung, Profil, Daten oder Privatsphäre.',
    icon: UserRound,
  },
  {
    value: 'OTHER',
    label: 'Sonstiges',
    text: 'Alles andere, was dich beschäftigt.',
    icon: Sparkles,
  },
] as const;

/** One row in a ticket list; shared by requesters and the staff queue. */
export function TicketRow({
  ticket,
  href,
  staff = false,
  viewers,
}: {
  ticket: SupportTicket;
  href: string;
  staff?: boolean;
  /** Team members who have this ticket open right now. */
  viewers?: ReactNode;
}) {
  return (
    <PortalLink href={href} className={cx('sp-ticket-row', staff && 'is-staff')}>
      <span className="sp-ticket-key">
        {ticket.kind === 'REPORT' ? <Flag size={13} /> : null}REL-{ticket.number}
      </span>
      <span className="sp-ticket-title">
        <strong>
          {ticket.title}
          {viewers}
        </strong>
        <small>
          {ticketCategoryLabels[ticket.category] ?? ticket.category}
          {staff && ticket.requester && <> · von {ticket.requester.displayName}</>}
          {' · '}
          <Time date={ticket.updatedAt} relative />
        </small>
      </span>
      <span className="sp-ticket-status">
        <TicketStatusBadge status={ticket.status} />
      </span>
      {staff && (
        <>
          <span className="sp-ticket-priority">
            <PriorityBadge priority={ticket.priority} />
          </span>
          <span className="sp-ticket-assignee">
            {ticket.assignee ? (
              <span title={'Bearbeiter: ' + ticket.assignee.displayName}>
                <Avatar name={ticket.assignee.displayName} size={26} />
              </span>
            ) : (
              <span className="sp-unassigned" title="Noch nicht zugewiesen">
                –
              </span>
            )}
          </span>
        </>
      )}
    </PortalLink>
  );
}

export function MyTicketsPage() {
  const { session, ready } = useSupport();
  const [filter, setFilter] = useState<'ACTIVE' | 'RESOLVED' | 'ALL'>('ACTIVE');
  const [page, setPage] = useState(1);
  const qs = new URLSearchParams({
    page: String(page),
    ...(filter !== 'ALL' ? { status: filter } : {}),
  });
  const query = useQuery({
    queryKey: ['support', 'tickets', qs.toString()],
    queryFn: () => api<SupportPage<SupportTicket>>('/support/tickets?' + qs),
    enabled: !!session.user,
  });
  if (!ready) return <Loading />;
  if (!session.user)
    return (
      <>
        <PageHeader eyebrow="Persönlicher Support" title="Deine Anfragen" />
        <LoginPrompt returnTo="/tickets" />
      </>
    );
  return (
    <>
      <PageHeader
        eyebrow="Persönlicher Support"
        title="Deine Anfragen"
        description="Alle Anfragen und Meldungen an einem Ort, mit Status und jeder Antwort des Teams. Nur du und das zuständige Team sehen sie."
        actions={
          <PortalLink className="sp-btn sp-btn-primary" href="/support/tickets/new">
            <Plus size={17} /> Neue Anfrage
          </PortalLink>
        }
      />
      <div className="sp-toolbar">
        <Segmented
          label="Anfragen filtern"
          value={filter}
          onChange={(value) => {
            setFilter(value);
            setPage(1);
          }}
          options={[
            { value: 'ACTIVE', label: 'Offen' },
            { value: 'RESOLVED', label: 'Erledigt' },
            { value: 'ALL', label: 'Alle' },
          ]}
        />
      </div>
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : !query.data.items.length ? (
        <EmptyState
          icon={<Inbox size={22} />}
          title={filter === 'ACTIVE' ? 'Keine offenen Anfragen' : 'Noch keine Anfragen'}
          text="Wenn du Hilfe brauchst oder etwas nicht funktioniert, schreib uns. Wir antworten hier."
          action={
            <PortalLink className="sp-btn sp-btn-secondary" href="/support/tickets/new">
              Anfrage stellen
            </PortalLink>
          }
        />
      ) : (
        <>
          <div className="sp-list sp-card">
            {query.data.items.map((t) => (
              <TicketRow key={t.id} ticket={t} href={'/support/tickets/' + t.id} />
            ))}
          </div>
          <Pager page={page} more={query.data.hasMore} change={setPage} />
        </>
      )}
    </>
  );
}

function words(text: string) {
  return text
    .toLocaleLowerCase('de')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 4);
}

export function NewTicketPage() {
  const { session, ready, run, busy } = useSupport();
  const navigate = usePortalNavigate();
  const [category, setCategory] = useState<string>('QUESTION');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [notifyOnReply, setNotifyOnReply] = useState(false);
  const faqs = useQuery({
    queryKey: ['support', 'faqs'],
    queryFn: () => api<Faq[]>('/support/faqs'),
  });
  const suggestions = useMemo(() => {
    const terms = words(title + ' ' + body.slice(0, 200));
    if (!terms.length) return [];
    return (faqs.data ?? [])
      .map((f) => {
        const hay = (f.question + ' ' + f.category).toLocaleLowerCase('de');
        return { f, score: terms.filter((t) => hay.includes(t)).length };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((x) => x.f);
  }, [faqs.data, title, body]);
  if (!ready) return <Loading />;
  if (!session.user)
    return (
      <>
        <PageHeader
          back={{ href: '/support/tickets', label: 'Deine Anfragen' }}
          title="Neue Anfrage"
        />
        <LoginPrompt returnTo="/tickets/new" />
      </>
    );
  return (
    <>
      <PageHeader
        back={{ href: '/support/tickets', label: 'Deine Anfragen' }}
        eyebrow="Persönlicher Support"
        title="Wie können wir helfen?"
        description="Beschreibe dein Anliegen so genau wie möglich. Du bekommst die Antwort hier und kannst jederzeit nachschreiben."
      />
      <div className="sp-split">
        <form
          className="sp-card sp-form"
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              '/support/tickets',
              { title, body, category, notifyOnReply },
              {
                success: 'Anfrage gesendet. Wir melden uns hier.',
                done: (data) => navigate('/support/tickets/' + (data as { id: string }).id),
              },
            );
          }}
        >
          <fieldset disabled={busy}>
            <div className="sp-field">
              <span className="sp-field-label" id="sp-category-label">
                Worum geht es?
              </span>
              <div className="sp-choice-grid" role="radiogroup" aria-labelledby="sp-category-label">
                {categoryOptions.map((c) => (
                  <label key={c.value} className="sp-choice">
                    <input
                      type="radio"
                      name="category"
                      value={c.value}
                      checked={category === c.value}
                      onChange={() => setCategory(c.value)}
                    />
                    <c.icon size={19} />
                    <span>
                      <strong>{c.label}</strong>
                      <small>{c.text}</small>
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <Field label="Betreff" hint={title.length + ' / 160'}>
              <input
                name="title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                minLength={4}
                maxLength={160}
                placeholder="Kurz zusammengefasst"
              />
            </Field>
            <Field
              label="Was ist passiert?"
              hint="Was hast du getan, was hast du erwartet, was ist stattdessen passiert? Bitte keine Passwörter oder Zugangsdaten senden."
            >
              <textarea
                name="body"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                required
                minLength={10}
                maxLength={10000}
                rows={8}
              />
            </Field>
            <label>
              <input
                type="checkbox"
                checked={notifyOnReply}
                onChange={(event) => setNotifyOnReply(event.target.checked)}
              />{' '}
              Bei Antworten per E-Mail benachrichtigen
            </label>
            <div className="sp-form-foot">
              <span className="sp-muted">
                <LockKeyhole size={14} /> Privat: nur du und das Support-Team
              </span>
              <button className="sp-btn sp-btn-primary" type="submit">
                <Send size={16} /> {busy ? 'Wird gesendet …' : 'Anfrage absenden'}
              </button>
            </div>
          </fieldset>
        </form>
        <aside className="sp-aside">
          <div className="sp-card sp-aside-card">
            <h2>
              <Search size={16} /> Vielleicht hilft das
            </h2>
            {suggestions.length ? (
              <div className="sp-faq-mini">
                {suggestions.map((f) => (
                  <details key={f.id}>
                    <summary>{f.question}</summary>
                    <Markdown text={f.answer} />
                  </details>
                ))}
              </div>
            ) : (
              <p className="sp-muted">
                Während du den Betreff tippst, schlagen wir passende Antworten aus der Hilfe vor.
              </p>
            )}
          </div>
          <div className="sp-card sp-aside-card">
            <h2>
              <MessageSquareText size={16} /> So geht es weiter
            </h2>
            <ol className="sp-steps">
              <li>Das Team ordnet deine Anfrage ein.</li>
              <li>Eine Person übernimmt und antwortet dir hier.</li>
              <li>Du kannst jederzeit nachschreiben, bis alles gelöst ist.</li>
            </ol>
          </div>
        </aside>
      </div>
    </>
  );
}
