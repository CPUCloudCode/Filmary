'use client';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Eye, EyeOff, Lightbulb, Link2, Pencil, Plus, Search, X } from 'lucide-react';
import { Dialog } from '@filmary/ui';
import {
  ideaProgress,
  ideaStatuses,
  ideaStatusLabels,
  type IdeaPage,
  type IdeaStatus,
  type RoadmapItem,
} from '@filmary/contracts';
import { api } from '@filmary/ui/api';
import { PortalLink } from './links';
import { useSupport } from './session';
import {
  ConfirmButton,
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
  LIVE: 'Jetzt in Filmary verfügbar.',
  DECLINED: 'Derzeit nicht geplant.',
};

/** Public roadmap board. Also rendered inside the Filmary app's roadmap page. */
export function ManagedRoadmap() {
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
        title="Die Roadmap wird gerade vorbereitet."
        text="Bis dahin kannst du Ideen einreichen und abstimmen."
      />
    );
  return (
    <div className="sp-board" aria-label="Roadmap">
      {ideaProgress.map((s) => {
        const items = query.data.filter((i) => i.status === s);
        return (
          <section key={s} className={'sp-board-col sp-tone-' + toneOfIdea(s)}>
            <header>
              <IdeaStatusBadge status={s} />
              <span className="sp-count">{items.length}</span>
            </header>
            <p className="sp-board-hint">{columnHints[s]}</p>
            {items.map((i) => (
              <article key={i.id} className="sp-board-card">
                <h3>{i.title}</h3>
                <p>{i.body}</p>
                {i.ideaId && (
                  <PortalLink href={'/support/ideas/' + i.ideaId} className="sp-link-btn">
                    <Lightbulb size={13} /> Aus der Community
                  </PortalLink>
                )}
              </article>
            ))}
            {!items.length && <p className="sp-board-empty">Gerade nichts</p>}
          </section>
        );
      })}
    </div>
  );
}

export function RoadmapPage() {
  return (
    <>
      <PageHeader
        eyebrow="Roadmap"
        title="Woran wir arbeiten"
        description="Was wir prüfen, eingeplant haben, gerade bauen und zuletzt veröffentlicht haben. Viele Einträge stammen direkt aus euren Ideen."
        actions={
          <PortalLink className="sp-btn sp-btn-secondary" href="/support/ideas">
            <Lightbulb size={16} /> Idee einbringen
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
  position: number;
  published: boolean;
  ideaId: string | null;
  ideaTitle?: string;
};
const emptyDraft: Draft = {
  title: '',
  body: '',
  status: 'REVIEW',
  position: 100,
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
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = window.setTimeout(() => setQ(search.trim()), 300);
    return () => window.clearTimeout(t);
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
        <span>{label ?? selected.data?.title ?? 'Verknüpfte Idee'}</span>
        <button
          type="button"
          className="sp-icon-btn is-small"
          aria-label="Verknüpfung entfernen"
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
          aria-label="Idee suchen"
          placeholder="Idee suchen …"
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
                {i.score} Punkte · {ideaStatusLabels[i.status]}
              </small>
            </button>
          </li>
        ))}
        {results.data && !results.data.items.length && <li className="sp-muted">Keine Treffer</li>}
      </ul>
    </div>
  );
}

function RoadmapEditor({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const { run, busy } = useSupport();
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
          position: d.position,
          published: d.published,
          ideaId: d.ideaId,
        };
        void run(d.id ? '/staff/roadmap/' + d.id : '/staff/roadmap', input, {
          method: d.id ? 'PUT' : 'POST',
          success: d.id ? 'Eintrag gespeichert' : 'Eintrag angelegt',
          done: onClose,
        });
      }}
    >
      <fieldset disabled={busy}>
        <Field label="Titel">
          <input
            value={d.title}
            onChange={(e) => set({ title: e.target.value })}
            required
            minLength={4}
            maxLength={160}
          />
        </Field>
        <Field label="Beschreibung" hint="Kurz und verständlich für alle Nutzer.">
          <textarea
            value={d.body}
            onChange={(e) => set({ body: e.target.value })}
            required
            minLength={4}
            maxLength={5000}
            rows={5}
          />
        </Field>
        <div className="sp-form-row">
          <div className="sp-field">
            <span className="sp-field-label">Stand</span>
            <Dropdown
              label="Stand"
              value={d.status}
              onChange={(value) => set({ status: value as IdeaStatus })}
              options={ideaStatuses.map((s) => ({
                value: s,
                label: ideaStatusLabels[s],
                icon: <ToneDot tone={toneOfIdea(s)} />,
              }))}
            />
          </div>
          <Field label="Reihenfolge" hint="Kleinere Zahl steht weiter oben.">
            <input
              type="number"
              min={0}
              max={10000}
              value={d.position}
              onChange={(e) => set({ position: Number(e.target.value) })}
              required
            />
          </Field>
        </div>
        <div className="sp-field">
          <span className="sp-field-label">Verbundene Idee (optional)</span>
          <IdeaPicker
            value={d.ideaId}
            label={d.ideaTitle}
            onChange={(ideaId, ideaTitle) => set({ ideaId, ideaTitle })}
          />
        </div>
        <label className="sp-switch-card">
          <input
            type="checkbox"
            checked={d.published}
            onChange={(e) => set({ published: e.target.checked })}
          />
          <span>
            <strong>Öffentlich anzeigen</strong>
            <small>Entwürfe sieht nur das Team.</small>
          </span>
        </label>
        <div className="sp-form-foot">
          <button type="button" className="sp-btn sp-btn-ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className="sp-btn sp-btn-primary">
            {d.id ? 'Speichern' : 'Anlegen'}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

export function StaffRoadmapPage() {
  const { run } = useSupport();
  const [editing, setEditing] = useState<Draft | null>(null);
  const query = useQuery({
    queryKey: ['staff', 'roadmap'],
    queryFn: () => api<RoadmapItem[]>('/staff/roadmap'),
  });
  const toggle = (r: RoadmapItem) => {
    void run(
      '/staff/roadmap/' + r.id,
      {
        title: r.title,
        body: r.body,
        status: r.status,
        position: r.position,
        ideaId: r.ideaId,
        published: !r.published,
      },
      { method: 'PUT', success: r.published ? 'Als Entwurf zurückgezogen' : 'Veröffentlicht' },
    );
  };
  return (
    <>
      <PageHeader
        eyebrow="Produkt"
        title="Roadmap"
        description="Pflege die öffentliche Roadmap und verbinde Einträge mit Ideen aus der Community."
        actions={
          <>
            <PortalLink
              className="sp-btn sp-btn-ghost sp-btn-sm"
              href="/support/roadmap"
              target="_blank"
            >
              Öffentliche Ansicht <ArrowUpRight size={14} />
            </PortalLink>
            <button
              type="button"
              className="sp-btn sp-btn-primary"
              onClick={() => setEditing(emptyDraft)}
            >
              <Plus size={17} /> Neuer Eintrag
            </button>
          </>
        }
      />
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : (
        <div className="sp-board is-staff">
          {ideaStatuses.map((s) => {
            const items = query.data.filter((i) => i.status === s);
            return (
              <section key={s} className={'sp-board-col sp-tone-' + toneOfIdea(s)}>
                <header>
                  <IdeaStatusBadge status={s} />
                  <span className="sp-count">{items.length}</span>
                </header>
                {items.map((r) => (
                  <article key={r.id} className={cx('sp-board-card', !r.published && 'is-draft')}>
                    <div className="sp-board-card-top">
                      <span className={cx('sp-chip', r.published ? 'is-success' : 'is-muted')}>
                        {r.published ? 'Öffentlich' : 'Entwurf'}
                      </span>
                      <small>#{r.position}</small>
                    </div>
                    <h3>{r.title}</h3>
                    <p>{r.body}</p>
                    {r.ideaId && (
                      <PortalLink href={'/staff/ideas/' + r.ideaId} className="sp-link-btn">
                        <Lightbulb size={13} /> Verbundene Idee
                      </PortalLink>
                    )}
                    <div className="sp-board-actions">
                      <button
                        type="button"
                        className="sp-icon-btn is-small"
                        title="Bearbeiten"
                        aria-label={'„' + r.title + '“ bearbeiten'}
                        onClick={() => setEditing({ ...r })}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        className="sp-icon-btn is-small"
                        title={r.published ? 'Zurückziehen' : 'Veröffentlichen'}
                        aria-label={r.published ? 'Zurückziehen' : 'Veröffentlichen'}
                        onClick={() => toggle(r)}
                      >
                        {r.published ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                      <ConfirmButton
                        className="sp-icon-btn is-small"
                        label="Löschen"
                        confirm="Löschen?"
                        onConfirm={() =>
                          void run('/staff/roadmap/' + r.id, undefined, {
                            method: 'DELETE',
                            success: 'Eintrag gelöscht',
                          })
                        }
                      >
                        <X size={14} />
                      </ConfirmButton>
                    </div>
                  </article>
                ))}
                <button
                  type="button"
                  className="sp-board-add"
                  onClick={() => setEditing({ ...emptyDraft, status: s })}
                >
                  <Plus size={15} /> Eintrag
                </button>
              </section>
            );
          })}
        </div>
      )}
      <Dialog
        open={!!editing}
        onOpenChange={(open) => !open && setEditing(null)}
        title={editing?.id ? 'Roadmap-Eintrag bearbeiten' : 'Neuer Roadmap-Eintrag'}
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
