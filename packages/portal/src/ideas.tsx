'use client';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  Award,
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
  Target,
  Trash2,
} from 'lucide-react';
import {
  IDEA_CANDIDATE_SCORE,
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
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { ReportReasonPicker, reportReady } from './report-fields';
import { CoworkerBanner } from './presence';
import { PortalLink, usePortalNavigate } from './links';
import { isStaffSession, useOptionalStaff, useSupport } from './session';
import { useT } from './i18n';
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
  const t = useT();
  const disabled = !session.user || idea.isMine || busy;
  const title = !session.user
    ? t('Zum Abstimmen anmelden')
    : idea.isMine
      ? t('Für eigene Ideen kannst du nicht abstimmen')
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
        aria-label={t('Dafür stimmen')}
        aria-pressed={idea.myVote === 1}
        disabled={disabled}
        onClick={() => vote(1)}
      >
        <ArrowUp size={large ? 20 : 17} />
      </button>
      <strong aria-label={t('Punktestand {score}', { score: idea.score })}>{idea.score}</strong>
      <button
        type="button"
        aria-label={t('Dagegen stimmen')}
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
  const t = useT();
  if (status === 'DECLINED')
    return (
      <div className="sp-declined">
        <IdeaStatusBadge status="DECLINED" />
        <p>{t(ideaStatusDescriptions.DECLINED)}</p>
      </div>
    );
  const index = ideaProgress.indexOf(status as (typeof ideaProgress)[number]);
  return (
    <ol className={cx('sp-progress', vertical && 'is-vertical')} aria-label={t('Umsetzungsstand')}>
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
            {t(ideaStatusLabels[s])}
            {vertical && i === index && <small>{t(ideaStatusDescriptions[s])}</small>}
          </span>
        </li>
      ))}
    </ol>
  );
}

function IdeaCard({ idea, href, staff = false }: { idea: Idea; href: string; staff?: boolean }) {
  const t = useT();
  const candidate = staff && idea.status === 'REVIEW' && idea.score >= IDEA_CANDIDATE_SCORE;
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
          {candidate && (
            <span
              className="sp-chip is-accent"
              title={t('Genug Zuspruch, um sie für die Roadmap zu prüfen')}
            >
              <Target size={12} /> {t('Roadmap-Kandidat')}
            </span>
          )}
          <span>
            {idea.anonymous ? (
              <>
                <EyeOff size={13} /> {t('Anonym')}
              </>
            ) : (
              (idea.author?.displayName ?? t('Gelöschtes Konto'))
            )}
          </span>
          <Time date={idea.createdAt} relative />
          <span>
            <MessageCircle size={13} /> {idea.commentCount}
          </span>
          {idea.response && (
            <span className="sp-team-tag">
              <ShieldCheck size={12} /> {t('Antwort vom Team')}
            </span>
          )}
        </div>
      </div>
    </article>
  );
}

export function IdeasBoard({ staff = false }: { staff?: boolean }) {
  const { session } = useSupport();
  const t = useT();
  const [sort, setSort] = useState<'top' | 'new' | 'discussed'>(staff ? 'new' : 'top');
  const [status, setStatus] = useState<IdeaStatus | ''>('');
  const [mine, setMine] = useState(false);
  const [candidates, setCandidates] = useState(false);
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const [page, setPage] = useState(1);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('mine') === '1') setMine(true);
    if (staff && params.get('candidates') === '1') {
      setCandidates(true);
      setSort('top');
    }
  }, [staff]);
  useEffect(() => setPage(1), [sort, status, mine, q, candidates]);
  const qs = new URLSearchParams({
    page: String(page),
    sort,
    ...(candidates ? { candidates: '1' } : status ? { status } : {}),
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
          label={t('Sortierung')}
          value={sort}
          onChange={setSort}
          options={[
            { value: 'top', label: t('Beliebt') },
            { value: 'new', label: t('Neu') },
            { value: 'discussed', label: t('Meist diskutiert') },
          ]}
        />
        <div className="sp-toolbar-fields">
          <label className="sp-search">
            <Search size={16} />
            <input
              type="search"
              aria-label={t('Ideen durchsuchen')}
              placeholder={t('Ideen durchsuchen …')}
              value={search}
              maxLength={160}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          {session.user && !staff && (
            <label className="sp-check sp-toggle">
              <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />
              {t('Nur meine')}
            </label>
          )}
        </div>
      </div>
      <div className="sp-chips" role="group" aria-label={t('Nach Stand filtern')}>
        <button
          type="button"
          aria-pressed={status === '' && !candidates}
          onClick={() => {
            setStatus('');
            setCandidates(false);
          }}
        >
          {t('Alle')} {total !== undefined && <span className="sp-count">{total}</span>}
        </button>
        {staff && (
          <button
            type="button"
            className="is-accent"
            aria-pressed={candidates}
            title={t('Ideen in Prüfung mit mindestens {score} Punkten', {
              score: IDEA_CANDIDATE_SCORE,
            })}
            onClick={() => {
              setCandidates(true);
              setStatus('');
              setSort('top');
            }}
          >
            <Target size={13} /> {t('Roadmap-Kandidaten')}
          </button>
        )}
        {ideaStatuses.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={status === s && !candidates}
            onClick={() => {
              setStatus(s);
              setCandidates(false);
            }}
          >
            {t(ideaStatusLabels[s])}
            {counts && <span className="sp-count">{counts[s]}</span>}
          </button>
        ))}
      </div>
      {candidates && (
        <p className="sp-callout sp-small">
          <Target size={15} />{' '}
          {t(
            'Ideen in Prüfung mit mindestens {score} Punkten. Prüfe sie und lege passende als Roadmap-Entwurf an – auf die Roadmap kommt nur, was das Team bewusst übernimmt.',
            { score: IDEA_CANDIDATE_SCORE },
          )}
        </p>
      )}
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : !query.data.items.length ? (
        <EmptyState
          icon={<Lightbulb size={22} />}
          title={
            q || status || mine || candidates
              ? t('Keine passenden Ideen')
              : t('Hier beginnt die nächste Idee.')
          }
          text={t(
            q || status || mine || candidates
              ? 'Ändere die Filter oder reiche selbst eine Idee ein.'
              : 'Sei die erste Person, die Taleshelf mit einem Vorschlag weiterbringt.',
          )}
          action={
            !staff && (
              <PortalLink className="sp-btn sp-btn-secondary" href="/support/ideas/new">
                {t('Idee einreichen')}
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
                staff={staff}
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
  const t = useT();
  return (
    <>
      <PageHeader
        eyebrow={t('Ideen & Abstimmungen')}
        title={t('Taleshelf entsteht mit dir')}
        description={t(
          'Teile Vorschläge, stimme für die besten Ideen und verfolge öffentlich, was daraus wird.',
        )}
        actions={
          session.user ? (
            <PortalLink className="sp-btn sp-btn-primary" href="/support/ideas/new">
              <Plus size={17} /> {t('Idee einreichen')}
            </PortalLink>
          ) : (
            <a className="sp-btn sp-btn-primary" href={loginHref('/ideas/new')}>
              {t('Anmelden & mitmachen')}
            </a>
          )
        }
      />
      <aside className="sp-banner">
        <Award size={20} />
        <div>
          <strong>{t('So kommt eine Idee auf die Roadmap.')}</strong>{' '}
          {t(
            'Ideen mit viel Zuspruch prüft das Team regelmäßig. Was wir übernehmen, erscheint auf der Roadmap und die Idee zeigt den Fortschritt. Wird deine öffentliche Idee übernommen, erhältst du das Mitgestalter-Abzeichen in deinem Taleshelf-Profil.',
          )}{' '}
          <PortalLink href="/support/roadmap" className="sp-strong-link">
            {t('Zur Roadmap')}
          </PortalLink>
        </div>
      </aside>
      <IdeasBoard />
    </>
  );
}

export function NewIdeaPage() {
  const { session, ready, run, busy } = useSupport();
  const t = useT();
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
          back={{ href: '/support/ideas', label: t('Alle Ideen') }}
          title={t('Idee einreichen')}
        />
        <LoginPrompt returnTo="/ideas/new" />
      </>
    );
  return (
    <>
      <PageHeader
        back={{ href: '/support/ideas', label: t('Alle Ideen') }}
        eyebrow={t('Ideen & Abstimmungen')}
        title={t('Deine Idee für Taleshelf')}
        description={t(
          'Beschreibe, was dir fehlt und warum. Die Idee ist sofort öffentlich, andere können abstimmen und kommentieren.',
        )}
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
                success: t('Danke! Deine Idee ist veröffentlicht.'),
                done: (data) => navigate('/support/ideas/' + (data as { id: string }).id),
              },
            );
          }}
        >
          <fieldset disabled={busy}>
            <Field
              label={t('Titel')}
              hint={t('Kurz und konkret, z. B. „Listen nach Laufzeit sortieren“')}
            >
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                minLength={4}
                maxLength={160}
              />
            </Field>
            <Field
              label={t('Beschreibung')}
              hint={t('Welches Problem löst die Idee? Wie stellst du dir die Lösung vor?')}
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
                <strong>{t('Ohne meinen Namen veröffentlichen')}</strong>
                <small>
                  {t(
                    'Dein Profil wird nicht angezeigt; intern bleibt die Idee zur Missbrauchsprävention deinem Konto zugeordnet. Anonyme Ideen zählen nicht für das Mitgestalter-Abzeichen. Die Wahl ist danach nicht mehr änderbar.',
                  )}
                </small>
              </span>
            </label>
            <div className="sp-form-foot">
              <span className="sp-muted">
                {anonymous
                  ? t('Erscheint als „Anonym“')
                  : t('Erscheint als {name}', { name: session.user.displayName })}
              </span>
              <button className="sp-btn sp-btn-primary" type="submit">
                <Send size={16} /> {t('Öffentlich einreichen')}
              </button>
            </div>
          </fieldset>
        </form>
        <aside className="sp-aside">
          <div className="sp-card sp-aside-card">
            <h2>
              <Search size={16} /> {t('Gibt es das schon?')}
            </h2>
            {q.length < 4 ? (
              <p className="sp-muted">
                {t('Sobald du einen Titel eingibst, zeigen wir ähnliche Ideen.')}
              </p>
            ) : similar.isPending ? (
              <Loading compact />
            ) : similar.data?.items.length ? (
              <>
                <p className="sp-muted">{t('Stimme lieber für eine bestehende Idee ab:')}</p>
                <ul className="sp-similar">
                  {similar.data.items.slice(0, 5).map((i) => (
                    <li key={i.id}>
                      <PortalLink href={'/support/ideas/' + i.id} target="_blank">
                        <strong>{i.title}</strong>
                        <small>
                          {t('{score} Punkte', { score: i.score })} ·{' '}
                          {t(ideaStatusLabels[i.status])}
                        </small>
                      </PortalLink>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="sp-muted">{t('Keine ähnliche Idee gefunden. Leg los!')}</p>
            )}
          </div>
          <div className="sp-card sp-aside-card">
            <h2>
              <Map size={16} /> {t('Was danach passiert')}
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
  const t = useT();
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
            success: t(
              'Danke! Die Moderation prüft deine Meldung. Den Stand siehst du unter „Meine Anfragen“.',
            ),
            done: onDone,
          },
        );
      }}
    >
      <strong className="sp-report-title">
        <Flag size={14} /> {t('Was stimmt damit nicht?')}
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
        {t('Vertraulich: Die gemeldete Person erfährt nicht, wer gemeldet hat.')}
      </p>
      <div className="sp-inline-actions">
        <button type="button" className="sp-btn sp-btn-ghost sp-btn-sm" onClick={onDone}>
          {t('Abbrechen')}
        </button>
        <button
          type="submit"
          className="sp-btn sp-btn-danger-solid sp-btn-sm"
          disabled={busy || !reportReady(reason, details)}
        >
          {t('Meldung senden')}
        </button>
      </div>
    </form>
  );
}

function Comments({ idea }: { idea: Idea }) {
  const { session, run, busy } = useSupport();
  const t = useT();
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
          {t('Diskussion')} <span className="sp-count">{idea.commentCount}</span>
        </h2>
      </div>
      {comments.isPending ? (
        <Loading compact />
      ) : comments.isError ? (
        <ErrorState error={comments.error} />
      ) : (
        <div className="sp-comments">
          {!comments.data.items.length && (
            <p className="sp-muted">{t('Noch keine Kommentare. Was denkst du über die Idee?')}</p>
          )}
          {comments.data.items.map((c) => (
            <article key={c.id} className="sp-comment">
              <Avatar name={c.author?.displayName ?? '?'} src={c.author?.avatarUrl} size={32} />
              <div>
                <header>
                  {c.author ? (
                    <PortalLink href={'/u/' + c.author.username} className="sp-strong-link">
                      {c.author.displayName}
                    </PortalLink>
                  ) : (
                    <strong>{t('Gelöschtes Konto')}</strong>
                  )}
                  <Time date={c.createdAt} relative />
                </header>
                <div className="sp-prose">{c.body}</div>
                <div className="sp-comment-actions">
                  {c.canDelete ? (
                    <ConfirmButton
                      className="sp-link-btn is-muted"
                      confirm={t('Wirklich löschen?')}
                      onConfirm={() =>
                        void run('/support/ideas/' + idea.id + '/comments/' + c.id, undefined, {
                          method: 'DELETE',
                          success: t('Kommentar gelöscht'),
                        })
                      }
                    >
                      <Trash2 size={13} /> {t('Löschen')}
                    </ConfirmButton>
                  ) : (
                    session.user && (
                      <button
                        type="button"
                        className="sp-link-btn is-muted"
                        onClick={() => setReport(report === c.id ? null : c.id)}
                      >
                        <Flag size={13} /> {t('Melden')}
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
              { success: t('Kommentar veröffentlicht'), done: () => setBody('') },
            );
          }}
        >
          <label className="sr-only" htmlFor="sp-comment-body">
            {t('Dein öffentlicher Kommentar')}
          </label>
          <textarea
            id="sp-comment-body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={t('Öffentlich kommentieren …')}
            required
            maxLength={3000}
            rows={3}
          />
          <div className="sp-composer-foot">
            <span className="sp-muted">
              {t('Du kommentierst als @{user}.', { user: session.user.username })}
            </span>
            <button
              className="sp-btn sp-btn-primary sp-btn-sm"
              type="submit"
              disabled={busy || !body.trim()}
            >
              {t('Kommentieren')}
            </button>
          </div>
        </form>
      ) : (
        <p className="sp-callout">
          <a href={loginHref('/ideas/' + idea.id)}>{t('Melde dich an')}</a>
          {t(', um mitzudiskutieren und abzustimmen.')}
        </p>
      )}
    </section>
  );
}

function TeamResponse({ idea }: { idea: Idea }) {
  const t = useT();
  if (!idea.response) return null;
  return (
    <aside className="sp-official">
      <span className="sp-official-icon">
        <ShieldCheck size={18} />
      </span>
      <div>
        <strong>{t('Antwort vom Taleshelf-Team')}</strong>
        <div className="sp-prose">{idea.response}</div>
      </div>
    </aside>
  );
}

function StaffIdeaPanel({ idea }: { idea: Idea }) {
  const { run, busy } = useSupport();
  const t = useT();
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
      <h2 className="sp-side-title">{t('Idee einordnen')}</h2>
      <form
        className="sp-form"
        onSubmit={(event) => {
          event.preventDefault();
          void run(
            '/staff/ideas/' + idea.id,
            { status, response, version: idea.version },
            { method: 'PATCH', success: t('Idee aktualisiert') },
          );
        }}
      >
        <fieldset disabled={busy}>
          <div className="sp-field">
            <div className="sp-field-row">
              <span className="sp-field-label">{t('Stand')}</span>
              <span className="sp-status-current">
                {t('Aktuell')}: <IdeaStatusBadge status={idea.status} />
              </span>
            </div>
            <div className="sp-status-picker" role="radiogroup" aria-label={t('Stand')}>
              {ideaStatuses.map((s) => (
                <label key={s} data-tone={s}>
                  <input
                    type="radio"
                    name="idea-status"
                    checked={status === s}
                    onChange={() => setStatus(s)}
                  />
                  {t(ideaStatusLabels[s])}
                  {s === idea.status && <span className="sp-chip is-muted">{t('aktuell')}</span>}
                  {s === status && s !== idea.status && (
                    <span className="sp-chip is-accent">{t('neu, noch nicht gespeichert')}</span>
                  )}
                </label>
              ))}
            </div>
            {linked.some((r) => r.published) && (
              <small className="sp-field-hint">
                {t(
                  'Die Idee hängt an einem öffentlichen Roadmap-Eintrag; verschiebst du den Eintrag, zieht der Stand automatisch mit.',
                )}
              </small>
            )}
          </div>
          <Field
            label={t('Öffentliche Antwort des Teams')}
            hint={t('Erscheint hervorgehoben unter der Idee.')}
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
              <Award size={14} /> {t('Der Urheber erhält damit die Mitgestalter-Anerkennung.')}
            </p>
          )}
          <button className="sp-btn sp-btn-primary" type="submit" disabled={!dirty}>
            {t('Speichern')}
          </button>
        </fieldset>
      </form>
      {canRoadmap && (
        <div className="sp-side-block">
          <h3>{t('Roadmap')}</h3>
          {linked.length ? (
            <ul className="sp-linked">
              {linked.map((r) => (
                <li key={r.id}>
                  <PortalLink href="/staff/roadmap">{r.title}</PortalLink>
                  <small>
                    {t(ideaStatusLabels[r.status])} ·{' '}
                    {r.published ? t('veröffentlicht') : t('Entwurf')}
                  </small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="sp-muted sp-small">
              {idea.status === 'REVIEW' && idea.score >= IDEA_CANDIDATE_SCORE
                ? t('Roadmap-Kandidat: genug Zuspruch, noch nicht übernommen.')
                : t('Noch nicht mit der Roadmap verbunden.')}
            </p>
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
                  published: false,
                  ideaId: idea.id,
                },
                { success: t('Roadmap-Entwurf angelegt') },
              )
            }
          >
            <Map size={15} /> {t('Als Roadmap-Entwurf anlegen')}
          </button>
        </div>
      )}
    </div>
  );
}

export function IdeaDetailPage({ id, staff = false }: { id: string; staff?: boolean }) {
  const { session } = useSupport();
  const t = useT();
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
            ? { href: '/staff/ideas', label: t('Ideen') }
            : { href: '/support/ideas', label: t('Alle Ideen') }
        }
        eyebrow={<IdeaStatusBadge status={item.status} />}
        title={item.title}
        description={
          <>
            {item.anonymous ? (
              t('Anonym eingereicht')
            ) : item.author ? (
              <>
                {t('Von')}{' '}
                <PortalLink href={'/u/' + item.author.username} className="sp-strong-link">
                  {item.author.displayName}
                </PortalLink>
              </>
            ) : (
              t('Gelöschtes Konto')
            )}{' '}
            · <Time date={item.createdAt} />
          </>
        }
        actions={
          !staff &&
          isStaffSession(session) && (
            <PortalLink className="sp-btn sp-btn-ghost sp-btn-sm" href={'/staff/ideas/' + item.id}>
              <ShieldCheck size={15} /> {t('Im Staff-Panel öffnen')}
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
            <h2 className="sp-side-title">{t('Fortschritt')}</h2>
            <IdeaProgress status={item.status} vertical />
            <div className="sp-vote-split">
              <span>
                <ArrowUp size={14} /> {t('{count} dafür', { count: item.upvotes })}
              </span>
              <span>
                <ArrowDown size={14} /> {t('{count} dagegen', { count: item.downvotes })}
              </span>
            </div>
            {!!item.roadmap?.length && (
              <div className="sp-side-block">
                <h3>{t('Auf der Roadmap')}</h3>
                <ul className="sp-linked">
                  {item.roadmap.map((r) => (
                    <li key={r.id}>
                      <PortalLink href="/support/roadmap">{r.title}</PortalLink>
                      <small>{t(ideaStatusLabels[r.status])}</small>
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
                  <Flag size={13} /> {t('Idee melden')}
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
  const t = useT();
  return (
    <>
      <PageHeader
        eyebrow={t('Produkt')}
        title={t('Ideen')}
        description={t(
          'Vorschläge sichten, einordnen, öffentlich beantworten und mit der Roadmap verbinden. Auf die Roadmap kommt eine Idee nur, wenn das Team sie bewusst übernimmt.',
        )}
        actions={
          <PortalLink
            className="sp-btn sp-btn-ghost sp-btn-sm"
            href="/support/ideas"
            target="_blank"
          >
            {t('Öffentliche Ansicht')}
          </PortalLink>
        }
      />
      <IdeasBoard staff />
    </>
  );
}
