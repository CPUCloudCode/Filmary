'use client';
import { useEffect, useState, type DragEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpRight,
  Eye,
  EyeOff,
  GripVertical,
  Lightbulb,
  Link2,
  Pencil,
  Plus,
  Search,
  ThumbsUp,
  X,
} from 'lucide-react';
import { Dialog } from '@taleshelf/ui';
import {
  ideaProgress,
  ideaStatuses,
  ideaStatusLabels,
  type IdeaPage,
  type IdeaStatus,
  type RoadmapItem,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { DeleteAction, DeletionRequests } from './deletions';
import { PortalLink } from './links';
import { useSupport } from './session';
import { useT } from './i18n';
import {
  EmptyState,
  ErrorState,
  Field,
  IdeaStatusBadge,
  Loading,
  PageHeader,
  cx,
  Dropdown,
  ToneDot,
  toneOfIdea,
} from './ui';

const columnHints: Record<IdeaStatus, string> = {
  REVIEW: 'Wir prüfen Aufwand und Nutzen.',
  ACCEPTED: 'Fest eingeplant.',
  DEVELOPING: 'Wird gerade gebaut.',
  LIVE: 'Jetzt in Taleshelf verfügbar.',
  DECLINED: 'Derzeit nicht geplant.',
};

function CommunityLink({ item, staff = false }: { item: RoadmapItem; staff?: boolean }) {
  const t = useT();
  if (!item.ideaId) return null;
  return (
    <PortalLink
      href={(staff ? '/staff/ideas/' : '/support/ideas/') + item.ideaId}
      className="sp-roadmap-origin"
      title={t('Zur Idee aus der Community')}
    >
      <Lightbulb size={13} /> {t('Aus der Community')}
      {item.ideaScore !== null && (
        <span className="sp-roadmap-score">
          <ThumbsUp size={12} /> {item.ideaScore}
        </span>
      )}
    </PortalLink>
  );
}

/** Public roadmap board. Also rendered inside the Taleshelf app's roadmap page. */
export function ManagedRoadmap() {
  const t = useT();
  const query = useQuery({
    queryKey: ['support', 'roadmap'],
    queryFn: () => api<RoadmapItem[]>('/support/roadmap'),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorState error={query.error} />;
  if (!query.data.length)
    return (
      <EmptyState
        icon={<Lightbulb size={22} />}
        title={t('Die Roadmap wird gerade vorbereitet.')}
        text={t('Bis dahin kannst du Ideen einreichen und abstimmen.')}
      />
    );
  return (
    <div className="sp-board" aria-label={t('Roadmap')}>
      {ideaProgress.map((s) => {
        const items = query.data.filter((i) => i.status === s);
        return (
          <section key={s} className={'sp-board-col sp-tone-' + toneOfIdea(s)}>
            <header>
              <IdeaStatusBadge status={s} />
              <span className="sp-count">{items.length}</span>
            </header>
            <p className="sp-board-hint">{t(columnHints[s])}</p>
            {items.map((i) => (
              <article key={i.id} className="sp-board-card">
                <h3>{i.title}</h3>
                <p>{i.body}</p>
                <CommunityLink item={i} />
              </article>
            ))}
            {!items.length && <p className="sp-board-empty">{t('Gerade nichts')}</p>}
          </section>
        );
      })}
    </div>
  );
}

export function RoadmapPage() {
  const t = useT();
  return (
    <>
      <PageHeader
        eyebrow={t('Roadmap')}
        title={t('Woran wir arbeiten')}
        description={t(
          'Was wir prüfen, eingeplant haben, gerade bauen und zuletzt veröffentlicht haben. Die Roadmap pflegt das Taleshelf-Team; Ideen mit viel Zuspruch prüfen wir regelmäßig und übernehmen sie mit Verweis auf die Idee.',
        )}
        actions={
          <PortalLink className="sp-btn sp-btn-secondary" href="/support/ideas">
            <Lightbulb size={16} /> {t('Idee einbringen')}
          </PortalLink>
        }
      />
      <ManagedRoadmap />
    </>
  );
}

type Draft = {
  id?: string;
  title: string;
  body: string;
  status: IdeaStatus;
  published: boolean;
  ideaId: string | null;
  ideaTitle?: string;
};
const emptyDraft: Draft = {
  title: '',
  body: '',
  status: 'REVIEW',
  published: false,
  ideaId: null,
};

function IdeaPicker({
  value,
  label,
  onChange,
}: {
  value: string | null;
  label?: string;
  onChange: (id: string | null, title?: string) => void;
}) {
  const t = useT();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setQ(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);
  const selected = useQuery({
    queryKey: ['support', 'idea', value],
    queryFn: () => api<{ title: string }>('/support/ideas/' + value),
    enabled: !!value && !label,
  });
  const results = useQuery({
    queryKey: ['support', 'ideas', 'picker', q],
    queryFn: () => api<IdeaPage>('/support/ideas?sort=top&q=' + encodeURIComponent(q)),
    enabled: !value,
  });
  if (value)
    return (
      <div className="sp-picked">
        <Link2 size={15} />
        <span>{label ?? selected.data?.title ?? t('Verknüpfte Idee')}</span>
        <button
          type="button"
          className="sp-icon-btn is-small"
          aria-label={t('Verknüpfung entfernen')}
          onClick={() => onChange(null)}
        >
          <X size={14} />
        </button>
      </div>
    );
  return (
    <div className="sp-picker">
      <label className="sp-search">
        <Search size={15} />
        <input
          type="search"
          aria-label={t('Idee suchen')}
          placeholder={t('Idee suchen …')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      <ul>
        {(results.data?.items ?? []).slice(0, 6).map((i) => (
          <li key={i.id}>
            <button type="button" onClick={() => onChange(i.id, i.title)}>
              <strong>{i.title}</strong>
              <small>
                {t('{score} Punkte', { score: i.score })} · {t(ideaStatusLabels[i.status])}
              </small>
            </button>
          </li>
        ))}
        {results.data && !results.data.items.length && (
          <li className="sp-muted">{t('Keine Treffer')}</li>
        )}
      </ul>
    </div>
  );
}

function RoadmapEditor({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const { run, busy } = useSupport();
  const t = useT();
  const [d, setD] = useState(draft);
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  return (
    <form
      className="sp-form"
      onSubmit={(event) => {
        event.preventDefault();
        const input = {
          title: d.title,
          body: d.body,
          status: d.status,
          published: d.published,
          ideaId: d.ideaId,
        };
        void run(d.id ? '/staff/roadmap/' + d.id : '/staff/roadmap', input, {
          method: d.id ? 'PUT' : 'POST',
          success: d.id ? t('Eintrag gespeichert') : t('Eintrag angelegt'),
          done: onClose,
        });
      }}
    >
      <fieldset disabled={busy}>
        <Field label={t('Titel')}>
          <input
            value={d.title}
            onChange={(e) => set({ title: e.target.value })}
            required
            minLength={4}
            maxLength={160}
          />
        </Field>
        <Field label={t('Beschreibung')} hint={t('Kurz und verständlich für alle Nutzer.')}>
          <textarea
            value={d.body}
            onChange={(e) => set({ body: e.target.value })}
            required
            minLength={4}
            maxLength={5000}
            rows={5}
          />
        </Field>
        <div className="sp-field">
          <span className="sp-field-label">{t('Stand')}</span>
          <Dropdown
            label={t('Stand')}
            value={d.status}
            onChange={(value) => set({ status: value as IdeaStatus })}
            options={ideaStatuses.map((s) => ({
              value: s,
              label: t(ideaStatusLabels[s]),
              icon: <ToneDot tone={toneOfIdea(s)} />,
            }))}
          />
          <small className="sp-field-hint">
            {t(
              'Neue Einträge stehen unten in ihrer Spalte. Auf dem Board ziehst du sie an ihren Platz.',
            )}
          </small>
        </div>
        <div className="sp-field">
          <span className="sp-field-label">{t('Verbundene Idee (optional)')}</span>
          <IdeaPicker
            value={d.ideaId}
            label={d.ideaTitle}
            onChange={(ideaId, ideaTitle) => set({ ideaId, ideaTitle })}
          />
          {d.ideaId && (
            <small className="sp-field-hint">
              {t(
                'Solange der Eintrag öffentlich ist, folgt der Stand der Idee dem Eintrag. Unterstützer sehen so, wo ihre Idee steht.',
              )}
            </small>
          )}
        </div>
        <label className="sp-switch-card">
          <input
            type="checkbox"
            checked={d.published}
            onChange={(e) => set({ published: e.target.checked })}
          />
          <span>
            <strong>{t('Öffentlich anzeigen')}</strong>
            <small>{t('Entwürfe sieht nur das Team.')}</small>
          </span>
        </label>
        <div className="sp-form-foot">
          <button type="button" className="sp-btn sp-btn-ghost" onClick={onClose}>
            {t('Abbrechen')}
          </button>
          <button type="submit" className="sp-btn sp-btn-primary">
            {d.id ? t('Speichern') : t('Anlegen')}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

export function StaffRoadmapPage() {
  const { run } = useSupport();
  const t = useT();
  const [editing, setEditing] = useState<Draft | null>(null);
  const query = useQuery({
    queryKey: ['staff', 'roadmap'],
    queryFn: () => api<RoadmapItem[]>('/staff/roadmap'),
  });
  // Board order while dragging and until the server confirmed it.
  const [local, setLocal] = useState<RoadmapItem[] | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<{ status: IdeaStatus; before: string | null } | null>(null);
  useEffect(() => setLocal(null), [query.data]);
  const items = local ?? query.data ?? [];
  const toggle = (r: RoadmapItem) => {
    void run(
      '/staff/roadmap/' + r.id,
      {
        title: r.title,
        body: r.body,
        status: r.status,
        ideaId: r.ideaId,
        published: !r.published,
      },
      {
        method: 'PUT',
        success: r.published ? t('Als Entwurf zurückgezogen') : t('Veröffentlicht'),
      },
    );
  };
  const drop = async (event: DragEvent, status: IdeaStatus, before: string | null) => {
    event.preventDefault();
    event.stopPropagation();
    setOver(null);
    const moving = items.find((i) => i.id === dragging);
    setDragging(null);
    if (!moving || before === moving.id) return;
    const rest = items.filter((i) => i.id !== moving.id);
    const moved = { ...moving, status };
    const index = before ? rest.findIndex((i) => i.id === before) : -1;
    const next =
      index >= 0
        ? [...rest.slice(0, index), moved, ...rest.slice(index)]
        : (() => {
            // End of the column: after its last entry.
            const last = rest.map((i) => i.status).lastIndexOf(status);
            return last >= 0
              ? [...rest.slice(0, last + 1), moved, ...rest.slice(last + 1)]
              : [...rest, moved];
          })();
    const ordered = ideaStatuses.flatMap((s) => next.filter((i) => i.status === s));
    if (ordered.map((i) => i.id + i.status).join() === items.map((i) => i.id + i.status).join())
      return;
    setLocal(ordered);
    const ok = await run(
      '/staff/roadmap/order',
      { items: ordered.map((i) => ({ id: i.id, status: i.status })) },
      {
        method: 'PUT',
        success:
          moving.status !== status
            ? t('„{title}“ → {status}', {
                title: moving.title,
                status: t(ideaStatusLabels[status]),
              })
            : t('Reihenfolge gespeichert'),
      },
    );
    if (!ok) setLocal(null);
  };
  return (
    <>
      <PageHeader
        eyebrow={t('Produkt')}
        title={t('Roadmap')}
        description={t(
          'Pflege die öffentliche Roadmap und verbinde Einträge mit Ideen aus der Community. Ziehe Karten zwischen und innerhalb der Spalten.',
        )}
        actions={
          <>
            <PortalLink
              className="sp-btn sp-btn-ghost sp-btn-sm"
              href="/support/roadmap"
              target="_blank"
            >
              {t('Öffentliche Ansicht')} <ArrowUpRight size={14} />
            </PortalLink>
            <button
              type="button"
              className="sp-btn sp-btn-primary"
              onClick={() => setEditing(emptyDraft)}
            >
              <Plus size={17} /> {t('Neuer Eintrag')}
            </button>
          </>
        }
      />
      <DeletionRequests kinds={['ROADMAP']} />
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : (
        <div className="sp-board is-staff">
          {ideaStatuses.map((s) => {
            const column = items.filter((i) => i.status === s);
            return (
              <section
                key={s}
                className={cx(
                  'sp-board-col sp-tone-' + toneOfIdea(s),
                  dragging && over?.status === s && 'is-over',
                )}
                onDragOver={(event) => {
                  if (!dragging) return;
                  event.preventDefault();
                  if (over?.status !== s || over.before !== null)
                    setOver({ status: s, before: null });
                }}
                onDrop={(event) => void drop(event, s, null)}
              >
                <header>
                  <IdeaStatusBadge status={s} />
                  <span className="sp-count">{column.length}</span>
                </header>
                {column.map((r) => (
                  <article
                    key={r.id}
                    draggable
                    className={cx(
                      'sp-board-card is-draggable',
                      !r.published && 'is-draft',
                      dragging === r.id && 'is-dragging',
                      over?.before === r.id && dragging !== r.id && 'is-drop-before',
                    )}
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = 'move';
                      event.dataTransfer.setData('text/plain', r.id);
                      setDragging(r.id);
                    }}
                    onDragEnd={() => {
                      setDragging(null);
                      setOver(null);
                    }}
                    onDragOver={(event) => {
                      if (!dragging) return;
                      event.preventDefault();
                      event.stopPropagation();
                      if (over?.before !== r.id) setOver({ status: s, before: r.id });
                    }}
                    onDrop={(event) => void drop(event, s, r.id)}
                  >
                    <div className="sp-board-card-top">
                      <span className={cx('sp-chip', r.published ? 'is-success' : 'is-muted')}>
                        {r.published ? t('Öffentlich') : t('Entwurf')}
                      </span>
                      <GripVertical size={14} className="sp-board-grip" aria-hidden="true" />
                    </div>
                    <h3>{r.title}</h3>
                    <p>{r.body}</p>
                    <CommunityLink item={r} staff />
                    <div className="sp-board-actions">
                      <button
                        type="button"
                        className="sp-icon-btn is-small"
                        title={t('Bearbeiten')}
                        aria-label={t('„{title}“ bearbeiten', { title: r.title })}
                        onClick={() => setEditing({ ...r })}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        className="sp-icon-btn is-small"
                        title={r.published ? t('Zurückziehen') : t('Veröffentlichen')}
                        aria-label={r.published ? t('Zurückziehen') : t('Veröffentlichen')}
                        onClick={() => toggle(r)}
                      >
                        {r.published ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                      <DeleteAction
                        kind="ROADMAP"
                        id={r.id}
                        label={r.title}
                        mode={r.deleteMode ?? 'request'}
                        pending={r.pendingDeletion ?? null}
                        compact
                      />
                    </div>
                  </article>
                ))}
                <button
                  type="button"
                  className="sp-board-add"
                  onClick={() => setEditing({ ...emptyDraft, status: s })}
                >
                  <Plus size={15} /> {t('Eintrag')}
                </button>
              </section>
            );
          })}
        </div>
      )}
      <Dialog
        open={!!editing}
        onOpenChange={(open) => !open && setEditing(null)}
        title={editing?.id ? t('Roadmap-Eintrag bearbeiten') : t('Neuer Roadmap-Eintrag')}
        size="lg"
      >
        {editing && (
          <RoadmapEditor
            key={editing.id ?? 'new'}
            draft={editing}
            onClose={() => setEditing(null)}
          />
        )}
      </Dialog>
    </>
  );
}
