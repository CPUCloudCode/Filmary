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
  Shapes,
} from 'lucide-react';
import { ticketCategoryLabels, type SupportPage, type SupportTicket } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { PortalLink, usePortalNavigate } from './links';
import { usePublicFaqs } from './faq';
import { Markdown } from './markdown';
import { useSupport } from './session';
import { AttachmentPicker, useAttachmentDraft } from './attachments';
import { useT } from './i18n';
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
    text: 'Wie funktioniert etwas in TaleShelf?',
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
    icon: Shapes,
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
  const t = useT();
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
          {t(ticketCategoryLabels[ticket.category] ?? ticket.category)}
          {staff && ticket.requester && (
            <> · {t('von {name}', { name: ticket.requester.displayName })}</>
          )}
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
              <span title={t('Bearbeiter: {name}', { name: ticket.assignee.displayName })}>
                <Avatar
                  name={ticket.assignee.displayName}
                  src={ticket.assignee.avatarUrl}
                  size={26}
                />
              </span>
            ) : (
              <span className="sp-unassigned" title={t('Noch nicht zugewiesen')}>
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
  const t = useT();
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
        <PageHeader eyebrow={t('Persönlicher Support')} title={t('Deine Anfragen')} />
        <LoginPrompt returnTo="/tickets" />
      </>
    );
  return (
    <>
      <PageHeader
        eyebrow={t('Persönlicher Support')}
        title={t('Deine Anfragen')}
        description={t(
          'Alle Anfragen und Meldungen an einem Ort, mit Status und jeder Antwort des Teams. Nur du und das zuständige Team sehen sie.',
        )}
        actions={
          <PortalLink className="sp-btn sp-btn-primary" href="/support/tickets/new">
            <Plus size={17} /> {t('Neue Anfrage')}
          </PortalLink>
        }
      />
      <div className="sp-toolbar">
        <Segmented
          label={t('Anfragen filtern')}
          value={filter}
          onChange={(value) => {
            setFilter(value);
            setPage(1);
          }}
          options={[
            { value: 'ACTIVE', label: t('Offen') },
            { value: 'RESOLVED', label: t('Erledigt') },
            { value: 'ALL', label: t('Alle') },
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
          title={filter === 'ACTIVE' ? t('Keine offenen Anfragen') : t('Noch keine Anfragen')}
          text={t(
            'Wenn du Hilfe brauchst oder etwas nicht funktioniert, schreib uns. Wir antworten hier.',
          )}
          action={
            <PortalLink className="sp-btn sp-btn-secondary" href="/support/tickets/new">
              {t('Anfrage stellen')}
            </PortalLink>
          }
        />
      ) : (
        <>
          <div className="sp-list sp-card">
            {query.data.items.map((item) => (
              <TicketRow key={item.id} ticket={item} href={'/support/tickets/' + item.id} />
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
  const t = useT();
  const navigate = usePortalNavigate();
  const [category, setCategory] = useState<string>('QUESTION');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [notifyOnReply, setNotifyOnReply] = useState(false);
  const attachments = useAttachmentDraft();
  const faqs = usePublicFaqs();
  const suggestions = useMemo(() => {
    const terms = words(title + ' ' + body.slice(0, 200));
    if (!terms.length) return [];
    return (faqs.data?.items ?? [])
      .map((f) => {
        const hay = (f.question + ' ' + f.category).toLocaleLowerCase('de');
        return { f, score: terms.filter((term) => hay.includes(term)).length };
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
          back={{ href: '/support/tickets', label: t('Deine Anfragen') }}
          title={t('Neue Anfrage')}
        />
        <LoginPrompt returnTo="/tickets/new" />
      </>
    );
  return (
    <>
      <PageHeader
        back={{ href: '/support/tickets', label: t('Deine Anfragen') }}
        eyebrow={t('Persönlicher Support')}
        title={t('Wie können wir helfen?')}
        description={t(
          'Beschreibe dein Anliegen so genau wie möglich. Du bekommst die Antwort hier und kannst jederzeit nachschreiben.',
        )}
      />
      <div className="sp-split">
        <form
          className="sp-card sp-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (attachments.uploading) return;
            void run(
              '/support/tickets',
              { title, body, category, notifyOnReply, attachmentIds: attachments.ids },
              {
                success: t('Anfrage gesendet. Wir melden uns hier.'),
                done: (data) => {
                  attachments.clear();
                  navigate('/support/tickets/' + (data as { id: string }).id);
                },
              },
            );
          }}
        >
          <fieldset disabled={busy}>
            <div className="sp-field">
              <span className="sp-field-label" id="sp-category-label">
                {t('Worum geht es?')}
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
                      <strong>{t(c.label)}</strong>
                      <small>{t(c.text)}</small>
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <Field label={t('Betreff')} hint={title.length + ' / 160'}>
              <input
                name="title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                minLength={4}
                maxLength={160}
                placeholder={t('Kurz zusammengefasst')}
              />
            </Field>
            <Field
              label={t('Was ist passiert?')}
              hint={t(
                'Was hast du getan, was hast du erwartet, was ist stattdessen passiert? Bitte keine Passwörter oder Zugangsdaten senden.',
              )}
            >
              <textarea
                name="body"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                onPaste={attachments.onPaste}
                required
                minLength={10}
                maxLength={10000}
                rows={8}
              />
            </Field>
            <AttachmentPicker draft={attachments} />
            <label>
              <input
                type="checkbox"
                checked={notifyOnReply}
                onChange={(event) => setNotifyOnReply(event.target.checked)}
              />{' '}
              {t('Bei Antworten per E-Mail benachrichtigen')}
            </label>
            <div className="sp-form-foot">
              <span className="sp-muted">
                <LockKeyhole size={14} /> {t('Privat: nur du und das Support-Team')}
              </span>
              <button
                className="sp-btn sp-btn-primary"
                type="submit"
                disabled={attachments.uploading}
              >
                <Send size={16} /> {busy ? t('Wird gesendet …') : t('Anfrage absenden')}
              </button>
            </div>
          </fieldset>
        </form>
        <aside className="sp-aside">
          <div className="sp-card sp-aside-card">
            <h2>
              <Search size={16} /> {t('Vielleicht hilft das')}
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
                {t(
                  'Während du den Betreff tippst, schlagen wir passende Antworten aus der Hilfe vor.',
                )}
              </p>
            )}
          </div>
          <div className="sp-card sp-aside-card">
            <h2>
              <MessageSquareText size={16} /> {t('So geht es weiter')}
            </h2>
            <ol className="sp-steps">
              <li>{t('Das Team ordnet deine Anfrage ein.')}</li>
              <li>{t('Eine Person übernimmt und antwortet dir hier.')}</li>
              <li>{t('Du kannst jederzeit nachschreiben, bis alles gelöst ist.')}</li>
            </ol>
          </div>
        </aside>
      </div>
    </>
  );
}
