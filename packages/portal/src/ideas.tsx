'use client';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  Check,
  EyeOff,
  Flag,
  Lightbulb,
  Map,
  MessageCircle,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  ideaProgress,
  ideaStatusDescriptions,
  ideaStatuses,
  ideaStatusLabels,
  type Idea,
  type IdeaComment,
  type IdeaPage,
  type IdeaStatus,
  type RoadmapItem,
  type SupportPage,
  type ReportReason,
  composeReportReason,
} from '@filmary/contracts';
import { api } from '@filmary/ui/api';
import { ReportReasonPicker, reportReady } from './report-fields';
import { CoworkerBanner } from './presence';
import { PortalLink, usePortalNavigate } from './links';
import { isStaffSession, useOptionalStaff, useSupport } from './session';
import {
  Avatar,
  ConfirmButton,
  EmptyState,
  ErrorState,
  Field,
  IdeaStatusBadge,
  Loading,
  LoginPrompt,
  PageHeader,
  Pager,
  Segmented,
  Time,
  cx,
  loginHref,
} from './ui';

function useDebounced<T>(value: T, ms = 300) {
  const [current, setCurrent] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setCurrent(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return current;
}

export function IdeaVotes({ idea, large = false }: { idea: Idea; large?: boolean }) {
  const { session, busy, run } = useSupport();
  const disabled = !session.user || idea.isMine || busy;
  const title = !session.user
    ? 'Zum Abstimmen anmelden'
    : idea.isMine
      ? 'Für eigene Ideen kannst du nicht abstimmen'
      : undefined;
  const vote = (n: 1 | -1) =>
    void run(
      '/support/ideas/' + idea.id + '/vote',
      { value: idea.myVote === n ? 0 : n },
      { method: 'PUT' },
    );
  return (
    <div className={cx('sp-votes', large && 'is-large')} title={title}>
      <button
        type="button"
        aria-label="Dafür stimmen"
        aria-pressed={idea.myVote === 1}
        disabled={disabled}
        onClick={() => vote(1)}
      >
        <ArrowUp size={large ? 20 : 17} />
      </button>
      <strong aria-label={'Punktestand ' + idea.score}>{idea.score}</strong>
      <button
        type="button"
        aria-label="Dagegen stimmen"
        aria-pressed={idea.myVote === -1}
        disabled={disabled}
        onClick={() => vote(-1)}
      >
        <ArrowDown size={large ? 20 : 17} />
      </button>
    </div>
  );
}

/** REVIEW → ACCEPTED → DEVELOPING → LIVE; DECLINED is shown as a separate state. */
export function IdeaProgress({
  status,
  vertical = false,
}: {
  status: IdeaStatus;
  vertical?: boolean;
}) {
  if (status === 'DECLINED')
    return (
      <div className="sp-declined">
        <IdeaStatusBadge status="DECLINED" />
        <p>{ideaStatusDescriptions.DECLINED}</p>
      </div>
    );
  const index = ideaProgress.indexOf(status as (typeof ideaProgress)[number]);
  return (
    <ol className={cx('sp-progress', vertical && 'is-vertical')} aria-label="Umsetzungsstand">
      {ideaProgress.map((s, i) => (
        <li
          key={s}
          data-state={i < index ? 'done' : i === index ? 'current' : 'todo'}
          aria-current={i === index ? 'step' : undefined}
        >
          <span className="sp-progress-dot">
            {i < index || (s === 'LIVE' && i === index) ? <Check size={12} /> : null}
          </span>
          <span>
            {ideaStatusLabels[s]}
            {vertical && i === index && <small>{ideaStatusDescriptions[s]}</small>}
          </span>
        </li>
      ))}
    </ol>
  );
}

function IdeaCard({ idea, href }: { idea: Idea; href: string }) {
  return (
    <article className="sp-idea-card">
      <IdeaVotes idea={idea} />
      <div className="sp-idea-main">
        <h2>
          <PortalLink href={href}>{idea.title}</PortalLink>
        </h2>
        <p className="sp-excerpt">{idea.body}</p>
        <div className="sp-idea-meta">
          <IdeaStatusBadge status={idea.status} />
          <span>
            {idea.anonymous ? (
              <>
                <EyeOff size={13} /> Anonym
              </>
            ) : (
              (idea.author?.displayName ?? 'Gelöschtes Konto')
            )}
          </span>
          <Time date={idea.createdAt} relative />
          <span>
            <MessageCircle size={13} /> {idea.commentCount}
          </span>
          {idea.response && (
            <span className="sp-team-tag">
              <ShieldCheck size={12} /> Antwort vom Team
            </span>
          )}
        </div>
      </div>
    </article>
  );
}

export function IdeasBoard({ staff = false }: { staff?: boolean }) {
  const { session } = useSupport();
  const [sort, setSort] = useState<'top' | 'new' | 'discussed'>(staff ? 'new' : 'top');
  const [status, setStatus] = useState<IdeaStatus | ''>('');
  const [mine, setMine] = useState(false);
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const [page, setPage] = useState(1);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('mine') === '1') setMine(true);
  }, []);
  useEffect(() => setPage(1), [sort, status, mine, q]);
  const qs = new URLSearchParams({
    page: String(page),
    sort,
    ...(status ? { status } : {}),
    ...(mine && session.user ? { mine: '1' } : {}),
    ...(q ? { q } : {}),
  });
  const query = useQuery({
    queryKey: ['support', 'ideas', qs.toString()],
    queryFn: () => api<IdeaPage>('/support/ideas?' + qs),
    placeholderData: (previous) => previous,
  });
  const counts = query.data?.counts;
  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : undefined;
  return (
    <>
      <div className="sp-toolbar is-wrap">
        <Segmented
          label="Sortierung"
          value={sort}
          onChange={setSort}
          options={[
            { value: 'top', label: 'Beliebt' },
            { value: 'new', label: 'Neu' },
            { value: 'discussed', label: 'Meist diskutiert' },
          ]}
        />
        <div className="sp-toolbar-fields">
          <label className="sp-search">
            <Search size={16} />
            <input
              type="search"
              aria-label="Ideen durchsuchen"
              placeholder="Ideen durchsuchen …"
              value={search}
              maxLength={160}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          {session.user && !staff && (
            <label className="sp-check sp-toggle">
              <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />
              Nur meine
            </label>
          )}
        </div>
      </div>
      <div className="sp-chips" role="group" aria-label="Nach Stand filtern">
        <button type="button" aria-pressed={status === ''} onClick={() => setStatus('')}>
          Alle {total !== undefined && <span className="sp-count">{total}</span>}
        </button>
        {ideaStatuses.map((s) => (
          <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)}>
            {ideaStatusLabels[s]}
            {counts && <span className="sp-count">{counts[s]}</span>}
          </button>
        ))}
      </div>
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : !query.data.items.length ? (
        <EmptyState
          icon={<Lightbulb size={22} />}
          title={q || status || mine ? 'Keine passenden Ideen' : 'Hier beginnt die nächste Idee.'}
          text={
            q || status || mine
              ? 'Ändere die Filter oder reiche selbst eine Idee ein.'
              : 'Sei die erste Person, die Filmary mit einem Vorschlag weiterbringt.'
          }
          action={
            !staff && (
              <PortalLink className="sp-btn sp-btn-secondary" href="/support/ideas/new">
                Idee einreichen
              </PortalLink>
            )
          }
        />
      ) : (
        <>
          <div className="sp-idea-list">
            {query.data.items.map((idea) => (
              <IdeaCard
                key={idea.id}
                idea={idea}
                href={(staff ? '/staff/ideas/' : '/support/ideas/') + idea.id}
              />
            ))}
          </div>
          <Pager page={page} more={query.data.hasMore} change={setPage} />
        </>
      )}
    </>
  );
}

export function IdeasPage() {
  const { session } = useSupport();
  return (
    <>
      <PageHeader
        eyebrow="Ideen & Abstimmungen"
        title="Filmary entsteht mit dir"
        description="Teile Vorschläge, stimme für die besten Ideen und verfolge öffentlich, was daraus wird."
        actions={
          session.user ? (
            <PortalLink className="sp-btn sp-btn-primary" href="/support/ideas/new">
              <Plus size={17} /> Idee einreichen
            </PortalLink>
          ) : (
            <a className="sp-btn sp-btn-primary" href={loginHref('/ideas/new')}>
              Anmelden & mitmachen
            </a>
          )
        }
      />
      <aside className="sp-banner">
        <Sparkles size={20} />
        <div>
          <strong>Werde Mitgestalter.</strong> Wird deine öffentliche Idee übernommen, erhältst du
          das Mitgestalter-Abzeichen in deinem Filmary-Profil – mit Zähler und Liste deiner
          Beiträge.
        </div>
      </aside>
      <IdeasBoard />
    </>
  );
}

export function NewIdeaPage() {
  const { session, ready, run, busy } = useSupport();
  const navigate = usePortalNavigate();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const q = useDebounced(title.trim(), 400);
  const similar = useQuery({
    queryKey: ['support', 'ideas', 'similar', q],
    queryFn: () => api<IdeaPage>('/support/ideas?sort=top&q=' + encodeURIComponent(q)),
    enabled: q.length >= 4,
  });
  if (!ready) return <Loading />;
  if (!session.user)
    return (
      <>
        <PageHeader
          back={{ href: '/support/ideas', label: 'Alle Ideen' }}
          title="Idee einreichen"
        />
        <LoginPrompt returnTo="/ideas/new" />
      </>
    );
  return (
    <>
      <PageHeader
        back={{ href: '/support/ideas', label: 'Alle Ideen' }}
        eyebrow="Ideen & Abstimmungen"
        title="Deine Idee für Filmary"
        description="Beschreibe, was dir fehlt und warum. Die Idee ist sofort öffentlich, andere können abstimmen und kommentieren."
      />
      <div className="sp-split">
        <form
          className="sp-card sp-form"
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              '/support/ideas',
              { title, body, anonymous },
              {
                success: 'Danke! Deine Idee ist veröffentlicht.',
                done: (data) => navigate('/support/ideas/' + (data as { id: string }).id),
              },
            );
          }}
        >
          <fieldset disabled={busy}>
            <Field label="Titel" hint="Kurz und konkret, z. B. „Listen nach Laufzeit sortieren“">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                minLength={4}
                maxLength={160}
              />
            </Field>
            <Field
              label="Beschreibung"
              hint="Welches Problem löst die Idee? Wie stellst du dir die Lösung vor?"
            >
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                required
                minLength={10}
                maxLength={10000}
                rows={8}
              />
            </Field>
            <label className="sp-switch-card">
              <input
                type="checkbox"
                checked={anonymous}
                onChange={(e) => setAnonymous(e.target.checked)}
              />
              <span>
                <strong>Ohne meinen Namen veröffentlichen</strong>
                <small>
                  Dein Profil wird nicht angezeigt; intern bleibt die Idee zur Missbrauchsprävention
                  deinem Konto zugeordnet. Anonyme Ideen zählen nicht für das
                  Mitgestalter-Abzeichen. Die Wahl ist danach nicht mehr änderbar.
                </small>
              </span>
            </label>
            <div className="sp-form-foot">
              <span className="sp-muted">
                {anonymous ? 'Erscheint als „Anonym“' : 'Erscheint als ' + session.user.displayName}
              </span>
              <button className="sp-btn sp-btn-primary" type="submit">
                <Send size={16} /> Öffentlich einreichen
              </button>
            </div>
          </fieldset>
        </form>
        <aside className="sp-aside">
          <div className="sp-card sp-aside-card">
            <h2>
              <Search size={16} /> Gibt es das schon?
            </h2>
            {q.length < 4 ? (
              <p className="sp-muted">Sobald du einen Titel eingibst, zeigen wir ähnliche Ideen.</p>
            ) : similar.isPending ? (
              <Loading compact />
            ) : similar.data?.items.length ? (
              <>
                <p className="sp-muted">Stimme lieber für eine bestehende Idee ab:</p>
                <ul className="sp-similar">
                  {similar.data.items.slice(0, 5).map((i) => (
                    <li key={i.id}>
                      <PortalLink href={'/support/ideas/' + i.id} target="_blank">
                        <strong>{i.title}</strong>
                        <small>
                          {i.score} Punkte · {ideaStatusLabels[i.status]}
                        </small>
                      </PortalLink>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="sp-muted">Keine ähnliche Idee gefunden. Leg los!</p>
            )}
          </div>
          <div className="sp-card sp-aside-card">
            <h2>
              <Map size={16} /> Was danach passiert
            </h2>
            <IdeaProgress status="REVIEW" vertical />
          </div>
        </aside>
      </div>
    </>
  );
}

function ReportForm({ path, onDone }: { path: string; onDone: () => void }) {
  const { run, busy } = useSupport();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  return (
    <form
      className="sp-inline-form sp-report-box"
      onSubmit={(event) => {
        event.preventDefault();
        if (!reason) return;
        void run(
          path,
          { reason: composeReportReason(reason, details, 1000) },
          {
            success:
              'Danke! Die Moderation prüft deine Meldung. Den Stand siehst du unter „Meine Anfragen“.',
            done: onDone,
          },
        );
      }}
    >
      <strong className="sp-report-title">
        <Flag size={14} /> Was stimmt damit nicht?
      </strong>
      <fieldset disabled={busy} className="sp-report-fields">
        <ReportReasonPicker
          target="idea"
          reason={reason}
          onReason={setReason}
          details={details}
          onDetails={setDetails}
          id={path}
        />
      </fieldset>
      <p className="sp-muted sp-small">
        Vertraulich: Die gemeldete Person erfährt nicht, wer gemeldet hat.
      </p>
      <div className="sp-inline-actions">
        <button type="button" className="sp-btn sp-btn-ghost sp-btn-sm" onClick={onDone}>
          Abbrechen
        </button>
        <button
          type="submit"
          className="sp-btn sp-btn-danger-solid sp-btn-sm"
          disabled={busy || !reportReady(reason, details)}
        >
          Meldung senden
        </button>
      </div>
    </form>
  );
}

function Comments({ idea }: { idea: Idea }) {
  const { session, run, busy } = useSupport();
  const [page, setPage] = useState(1);
  const [body, setBody] = useState('');
  const [report, setReport] = useState<string | null>(null);
  const comments = useQuery({
    queryKey: ['support', 'idea-comments', idea.id, page],
    queryFn: () =>
      api<SupportPage<IdeaComment>>('/support/ideas/' + idea.id + '/comments?page=' + page),
  });
  return (
    <section className="sp-section" aria-labelledby="sp-comments">
      <div className="sp-section-head">
        <h2 id="sp-comments">
          Diskussion <span className="sp-count">{idea.commentCount}</span>
        </h2>
      </div>
      {comments.isPending ? (
        <Loading compact />
      ) : comments.isError ? (
        <ErrorState error={comments.error} />
      ) : (
        <div className="sp-comments">
          {!comments.data.items.length && (
            <p className="sp-muted">Noch keine Kommentare. Was denkst du über die Idee?</p>
          )}
          {comments.data.items.map((c) => (
            <article key={c.id} className="sp-comment">
              <Avatar name={c.author?.displayName ?? '?'} size={32} />
              <div>
                <header>
                  {c.author ? (
                    <PortalLink href={'/u/' + c.author.username} className="sp-strong-link">
                      {c.author.displayName}
                    </PortalLink>
                  ) : (
                    <strong>Gelöschtes Konto</strong>
                  )}
                  <Time date={c.createdAt} relative />
                </header>
                <div className="sp-prose">{c.body}</div>
                <div className="sp-comment-actions">
                  {c.canDelete ? (
                    <ConfirmButton
                      className="sp-link-btn is-muted"
                      confirm="Wirklich löschen?"
                      onConfirm={() =>
                        void run('/support/ideas/' + idea.id + '/comments/' + c.id, undefined, {
                          method: 'DELETE',
                          success: 'Kommentar gelöscht',
                        })
                      }
                    >
                      <Trash2 size={13} /> Löschen
                    </ConfirmButton>
                  ) : (
                    session.user && (
                      <button
                        type="button"
                        className="sp-link-btn is-muted"
                        onClick={() => setReport(report === c.id ? null : c.id)}
                      >
                        <Flag size={13} /> Melden
                      </button>
                    )
                  )}
                </div>
                {report === c.id && (
                  <ReportForm
                    path={'/support/ideas/' + idea.id + '/comments/' + c.id + '/report'}
                    onDone={() => setReport(null)}
                  />
                )}
              </div>
            </article>
          ))}
          <Pager page={page} more={comments.data.hasMore} change={setPage} />
        </div>
      )}
      {session.user ? (
        <form
          className="sp-composer"
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              '/support/ideas/' + idea.id + '/comments',
              { body },
              { success: 'Kommentar veröffentlicht', done: () => setBody('') },
            );
          }}
        >
          <label className="sr-only" htmlFor="sp-comment-body">
            Dein öffentlicher Kommentar
          </label>
          <textarea
            id="sp-comment-body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Öffentlich kommentieren …"
            required
            maxLength={3000}
            rows={3}
          />
          <div className="sp-composer-foot">
            <span className="sp-muted">Du kommentierst als @{session.user.username}.</span>
            <button
              className="sp-btn sp-btn-primary sp-btn-sm"
              type="submit"
              disabled={busy || !body.trim()}
            >
              Kommentieren
            </button>
          </div>
        </form>
      ) : (
        <p className="sp-callout">
          <a href={loginHref('/ideas/' + idea.id)}>Melde dich an</a>, um mitzudiskutieren und
          abzustimmen.
        </p>
      )}
    </section>
  );
}

function TeamResponse({ idea }: { idea: Idea }) {
  if (!idea.response) return null;
  return (
    <aside className="sp-official">
      <span className="sp-official-icon">
        <ShieldCheck size={18} />
      </span>
      <div>
        <strong>Antwort vom Filmary-Team</strong>
        <div className="sp-prose">{idea.response}</div>
      </div>
    </aside>
  );
}

function StaffIdeaPanel({ idea }: { idea: Idea }) {
  const { run, busy } = useSupport();
  const staff = useOptionalStaff();
  const [status, setStatus] = useState<IdeaStatus>(idea.status);
  const [response, setResponse] = useState(idea.response);
  useEffect(() => {
    setStatus(idea.status);
    setResponse(idea.response);
  }, [idea.version, idea.status, idea.response]);
  const canRoadmap = !!staff?.permissions.includes('roadmap');
  const roadmap = useQuery({
    queryKey: ['staff', 'roadmap'],
    queryFn: () => api<RoadmapItem[]>('/staff/roadmap'),
    enabled: canRoadmap,
  });
  const linked = (roadmap.data ?? []).filter((r) => r.ideaId === idea.id);
  const dirty = status !== idea.status || response.trim() !== idea.response;
  return (
    <div className="sp-card sp-side-card">
      <h2 className="sp-side-title">Idee einordnen</h2>
      <form
        className="sp-form"
        onSubmit={(event) => {
          event.preventDefault();
          void run(
            '/staff/ideas/' + idea.id,
            { status, response, version: idea.version },
            { method: 'PATCH', success: 'Idee aktualisiert' },
          );
        }}
      >
        <fieldset disabled={busy}>
          <div className="sp-field">
            <span className="sp-field-label">Stand</span>
            <div className="sp-status-picker" role="radiogroup" aria-label="Stand">
              {ideaStatuses.map((s) => (
                <label key={s} data-tone={s}>
                  <input
                    type="radio"
                    name="idea-status"
                    checked={status === s}
                    onChange={() => setStatus(s)}
                  />
                  {ideaStatusLabels[s]}
                </label>
              ))}
            </div>
          </div>
          <Field
            label="Öffentliche Antwort des Teams"
            hint="Erscheint hervorgehoben unter der Idee."
          >
            <textarea
              value={response}
              onChange={(e) => setResponse(e.target.value)}
              maxLength={3000}
              rows={5}
            />
          </Field>
          {['ACCEPTED', 'DEVELOPING', 'LIVE'].includes(status) && !idea.anonymous && (
            <p className="sp-callout is-accent sp-small">
              <Sparkles size={14} /> Der Urheber erhält damit die Mitgestalter-Anerkennung.
            </p>
          )}
          <button className="sp-btn sp-btn-primary" type="submit" disabled={!dirty}>
            Speichern
          </button>
        </fieldset>
      </form>
      {canRoadmap && (
        <div className="sp-side-block">
          <h3>Roadmap</h3>
          {linked.length ? (
            <ul className="sp-linked">
              {linked.map((r) => (
                <li key={r.id}>
                  <PortalLink href="/staff/roadmap">{r.title}</PortalLink>
                  <small>
                    {ideaStatusLabels[r.status]} · {r.published ? 'veröffentlicht' : 'Entwurf'}
                  </small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="sp-muted sp-small">Noch nicht mit der Roadmap verbunden.</p>
          )}
          <button
            type="button"
            className="sp-btn sp-btn-secondary sp-btn-sm"
            disabled={busy}
            onClick={() =>
              void run(
                '/staff/roadmap',
                {
                  title: idea.title.length >= 4 ? idea.title : idea.title + ' …',
                  body: idea.body.slice(0, 5000),
                  status: idea.status === 'DECLINED' ? 'REVIEW' : idea.status,
                  position: 100,
                  published: false,
                  ideaId: idea.id,
                },
                { success: 'Roadmap-Entwurf angelegt' },
              )
            }
          >
            <Map size={15} /> Als Roadmap-Entwurf anlegen
          </button>
        </div>
      )}
    </div>
  );
}

export function IdeaDetailPage({ id, staff = false }: { id: string; staff?: boolean }) {
  const { session } = useSupport();
  const [reporting, setReporting] = useState(false);
  const idea = useQuery({
    queryKey: ['support', 'idea', id],
    queryFn: () => api<Idea>('/support/ideas/' + id),
  });
  if (idea.isPending) return <Loading />;
  if (idea.isError) return <ErrorState error={idea.error} retry={() => void idea.refetch()} />;
  const item = idea.data;
  return (
    <>
      <PageHeader
        back={
          staff
            ? { href: '/staff/ideas', label: 'Ideen' }
            : { href: '/support/ideas', label: 'Alle Ideen' }
        }
        eyebrow={<IdeaStatusBadge status={item.status} />}
        title={item.title}
        description={
          <>
            {item.anonymous ? (
              'Anonym eingereicht'
            ) : item.author ? (
              <>
                Von{' '}
                <PortalLink href={'/u/' + item.author.username} className="sp-strong-link">
                  {item.author.displayName}
                </PortalLink>
              </>
            ) : (
              'Gelöschtes Konto'
            )}{' '}
            · <Time date={item.createdAt} />
          </>
        }
        actions={
          !staff &&
          isStaffSession(session) && (
            <PortalLink className="sp-btn sp-btn-ghost sp-btn-sm" href={'/staff/ideas/' + item.id}>
              <ShieldCheck size={15} /> Im Staff-Panel öffnen
            </PortalLink>
          )
        }
      />
      <div className="sp-ticket">
        <div className="sp-ticket-main">
          {staff && <CoworkerBanner ideaId={item.id} />}
          <article className="sp-card sp-idea-body">
            <IdeaVotes idea={item} large />
            <div className="sp-prose">{item.body}</div>
          </article>
          <TeamResponse idea={item} />
          <Comments idea={item} />
        </div>
        <aside className="sp-ticket-side">
          {staff && <StaffIdeaPanel idea={item} />}
          <div className="sp-card sp-side-card">
            <h2 className="sp-side-title">Fortschritt</h2>
            <IdeaProgress status={item.status} vertical />
            <div className="sp-vote-split">
              <span>
                <ArrowUp size={14} /> {item.upvotes} dafür
              </span>
              <span>
                <ArrowDown size={14} /> {item.downvotes} dagegen
              </span>
            </div>
            {!!item.roadmap?.length && (
              <div className="sp-side-block">
                <h3>Auf der Roadmap</h3>
                <ul className="sp-linked">
                  {item.roadmap.map((r) => (
                    <li key={r.id}>
                      <PortalLink href="/support/roadmap">{r.title}</PortalLink>
                      <small>{ideaStatusLabels[r.status]}</small>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          {session.user && !item.isMine && !staff && (
            <div className="sp-side-plain">
              {reporting ? (
                <ReportForm
                  path={'/support/ideas/' + id + '/report'}
                  onDone={() => setReporting(false)}
                />
              ) : (
                <button
                  type="button"
                  className="sp-link-btn is-muted"
                  onClick={() => setReporting(true)}
                >
                  <Flag size={13} /> Idee melden
                </button>
              )}
            </div>
          )}
        </aside>
      </div>
    </>
  );
}

export function StaffIdeasPage() {
  return (
    <>
      <PageHeader
        eyebrow="Produkt"
        title="Ideen"
        description="Vorschläge sichten, einordnen, öffentlich beantworten und mit der Roadmap verbinden."
        actions={
          <PortalLink
            className="sp-btn sp-btn-ghost sp-btn-sm"
            href="/support/ideas"
            target="_blank"
          >
            Öffentliche Ansicht
          </PortalLink>
        }
      />
      <IdeasBoard staff />
    </>
  );
}
