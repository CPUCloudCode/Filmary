'use client';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  Eye,
  EyeOff,
  Inbox,
  Lightbulb,
  Map as MapIcon,
  MessageCircleQuestion,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Dialog } from '@filmary/ui';
import { APP_VERSION, type Faq } from '@filmary/contracts';
import { api } from '@filmary/ui/api';
import { PortalLink } from './links';
import { Markdown } from './markdown';
import { useSupport } from './session';
import {
  ConfirmButton,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  PageHeader,
  Segmented,
  cx,
} from './ui';

function group(faqs: Faq[]) {
  const map = new Map<string, Faq[]>();
  for (const f of faqs) map.set(f.category, [...(map.get(f.category) ?? []), f]);
  return [...map.entries()];
}
function normalize(text: string) {
  return text.toLocaleLowerCase('de').normalize('NFKD').replace(/\p{M}/gu, '');
}

export function HelpHome() {
  const { session } = useSupport();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const faq = useQuery({
    queryKey: ['support', 'faqs'],
    queryFn: () => api<Faq[]>('/support/faqs'),
  });
  const categories = useMemo(
    () => [...new Set((faq.data ?? []).map((f) => f.category))],
    [faq.data],
  );
  const shown = useMemo(() => {
    const terms = normalize(search).split(/\s+/).filter(Boolean);
    return (faq.data ?? []).filter(
      (f) =>
        (!category || f.category === category) &&
        terms.every((t) => normalize(f.question + ' ' + f.answer + ' ' + f.category).includes(t)),
    );
  }, [faq.data, search, category]);
  const actions = [
    {
      href: '/support/tickets/new',
      icon: Inbox,
      title: 'Anfrage stellen',
      text: 'Persönliche Hilfe vom Team, privat und nachvollziehbar.',
    },
    {
      href: '/support/ideas',
      icon: Lightbulb,
      title: 'Ideen & Abstimmungen',
      text: 'Vorschläge teilen, abstimmen und mitdiskutieren.',
    },
    {
      href: '/support/roadmap',
      icon: MapIcon,
      title: 'Roadmap',
      text: 'Was wir prüfen, bauen und veröffentlicht haben.',
    },
    {
      href: '/support/changelog',
      icon: Sparkles,
      title: 'Neu in ' + APP_VERSION,
      text: 'Versionshinweise zu jeder Filmary-Version.',
    },
  ];
  return (
    <>
      <section className="sp-hero">
        <span className="sp-eyebrow">Filmary Support</span>
        <h1>
          {session.user ? 'Hallo ' + session.user.displayName.split(' ')[0] + ', wie' : 'Wie'}{' '}
          können wir helfen?
        </h1>
        <label className="sp-hero-search">
          <Search size={20} />
          <input
            type="search"
            aria-label="Hilfe durchsuchen"
            placeholder="Frage oder Stichwort eingeben …"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </section>
      <div className="sp-actions-grid">
        {actions.map((a) => (
          <PortalLink key={a.href} href={a.href} className="sp-action-card">
            <span className="sp-action-icon">
              <a.icon size={20} />
            </span>
            <strong>{a.title}</strong>
            <span>{a.text}</span>
            <ArrowRight size={16} className="sp-action-arrow" />
          </PortalLink>
        ))}
      </div>
      <section className="sp-section" aria-labelledby="sp-faq-title">
        <div className="sp-section-head">
          <h2 id="sp-faq-title">
            <BookOpen size={19} /> Häufige Fragen
          </h2>
          {categories.length > 1 && (
            <Segmented
              label="Kategorie"
              value={category}
              onChange={setCategory}
              options={[
                { value: '', label: 'Alle' },
                ...categories.map((c) => ({ value: c, label: c })),
              ]}
            />
          )}
        </div>
        {faq.isPending ? (
          <Loading />
        ) : faq.isError ? (
          <ErrorState error={faq.error} retry={() => void faq.refetch()} />
        ) : !shown.length ? (
          <EmptyState
            icon={<MessageCircleQuestion size={22} />}
            title={
              search
                ? 'Dazu haben wir noch keine Antwort.'
                : 'Das Team ergänzt hier die häufigsten Fragen.'
            }
            text="Schreib uns, wir helfen dir persönlich weiter."
            action={
              <PortalLink className="sp-btn sp-btn-secondary" href="/support/tickets/new">
                Anfrage stellen
              </PortalLink>
            }
          />
        ) : (
          <div className="sp-faq-groups">
            {group(shown).map(([name, items]) => (
              <div key={name} className="sp-faq-group">
                <h3>{name}</h3>
                <div className="sp-accordion sp-card">
                  {items.map((f) => (
                    <details key={f.id} open={!!search && shown.length <= 3}>
                      <summary>
                        <span>{f.question}</span>
                        <ChevronDown size={18} />
                      </summary>
                      <Markdown text={f.answer} />
                    </details>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <aside className="sp-cta">
        <div>
          <strong>Nicht gefunden, was du suchst?</strong>
          <span>Das Team antwortet persönlich. Meist innerhalb weniger Tage.</span>
        </div>
        <PortalLink className="sp-btn sp-btn-primary" href="/support/tickets/new">
          Anfrage stellen
        </PortalLink>
      </aside>
    </>
  );
}

type Draft = {
  id?: string;
  question: string;
  answer: string;
  category: string;
  position: number;
  published: boolean;
};

function FaqEditor({
  draft,
  categories,
  onClose,
}: {
  draft: Draft;
  categories: string[];
  onClose: () => void;
}) {
  const { run, busy } = useSupport();
  const [d, setD] = useState(draft);
  const [preview, setPreview] = useState<'write' | 'preview'>('write');
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  return (
    <form
      className="sp-form"
      onSubmit={(event) => {
        event.preventDefault();
        const input = {
          question: d.question,
          answer: d.answer,
          category: d.category,
          position: d.position,
          published: d.published,
        };
        void run(d.id ? '/staff/faqs/' + d.id : '/staff/faqs', input, {
          method: d.id ? 'PUT' : 'POST',
          success: d.id ? 'FAQ gespeichert' : 'FAQ angelegt',
          done: onClose,
        });
      }}
    >
      <fieldset disabled={busy}>
        <Field label="Frage">
          <input
            value={d.question}
            onChange={(e) => set({ question: e.target.value })}
            required
            minLength={4}
            maxLength={200}
          />
        </Field>
        <div className="sp-field">
          <div className="sp-field-row">
            <span className="sp-field-label">Antwort</span>
            <Segmented
              label="Ansicht"
              value={preview}
              onChange={setPreview}
              options={[
                { value: 'write', label: 'Schreiben' },
                { value: 'preview', label: 'Vorschau' },
              ]}
            />
          </div>
          {preview === 'write' ? (
            <textarea
              aria-label="Antwort"
              value={d.answer}
              onChange={(e) => set({ answer: e.target.value })}
              required
              minLength={4}
              maxLength={10000}
              rows={9}
            />
          ) : (
            <div className="sp-preview">
              {d.answer.trim() ? (
                <Markdown text={d.answer} />
              ) : (
                <p className="sp-muted">Noch leer.</p>
              )}
            </div>
          )}
          <small className="sp-field-hint">
            Markdown: **fett**, `Code`, Listen mit „- “, Überschriften mit „## “, Links als
            [Text](/pfad) oder https.
          </small>
        </div>
        <div className="sp-form-row">
          <div className="sp-field">
            <label className="sp-field-wrap">
              <span className="sp-field-label">Kategorie</span>
              <input
                value={d.category}
                onChange={(e) => set({ category: e.target.value })}
                required
                minLength={2}
                maxLength={60}
                autoComplete="off"
              />
            </label>
            {categories.filter((c) => c !== d.category).length > 0 && (
              <div className="sp-suggestions" aria-label="Vorhandene Kategorien">
                {categories
                  .filter((c) => c !== d.category)
                  .map((c) => (
                    <button key={c} type="button" onClick={() => set({ category: c })}>
                      {c}
                    </button>
                  ))}
              </div>
            )}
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
        <label className="sp-switch-card">
          <input
            type="checkbox"
            checked={d.published}
            onChange={(e) => set({ published: e.target.checked })}
          />
          <span>
            <strong>Auf der Supportseite veröffentlichen</strong>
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

export function StaffFaqPage() {
  const { run } = useSupport();
  const [editing, setEditing] = useState<Draft | null>(null);
  const [filter, setFilter] = useState<'all' | 'published' | 'drafts'>('all');
  const query = useQuery({
    queryKey: ['staff', 'faqs'],
    queryFn: () => api<Faq[]>('/staff/faqs'),
  });
  const categories = [...new Set((query.data ?? []).map((f) => f.category))];
  const shown = (query.data ?? []).filter((f) =>
    filter === 'all' ? true : filter === 'published' ? f.published : !f.published,
  );
  const save = (f: Faq, patch: Partial<Faq>) =>
    void run(
      '/staff/faqs/' + f.id,
      {
        question: f.question,
        answer: f.answer,
        category: f.category,
        position: f.position,
        published: f.published,
        ...patch,
      },
      { method: 'PUT', success: patch.published ? 'Veröffentlicht' : 'Als Entwurf zurückgezogen' },
    );
  return (
    <>
      <PageHeader
        eyebrow="Inhalte"
        title="FAQ"
        description="Fragen und Antworten für die öffentliche Supportseite."
        actions={
          <button
            type="button"
            className="sp-btn sp-btn-primary"
            onClick={() =>
              setEditing({
                question: '',
                answer: '',
                category: categories[0] ?? 'Allgemein',
                position: 100,
                published: false,
              })
            }
          >
            <Plus size={17} /> Neue Frage
          </button>
        }
      />
      <div className="sp-toolbar">
        <Segmented
          label="Filter"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'Alle', count: query.data?.length },
            {
              value: 'published',
              label: 'Veröffentlicht',
              count: query.data?.filter((f) => f.published).length,
            },
            {
              value: 'drafts',
              label: 'Entwürfe',
              count: query.data?.filter((f) => !f.published).length,
            },
          ]}
        />
      </div>
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : !shown.length ? (
        <EmptyState
          icon={<BookOpen size={22} />}
          title="Noch keine Einträge"
          text="Lege die erste Frage an."
        />
      ) : (
        group(shown).map(([name, items]) => (
          <section key={name} className="sp-section is-tight">
            <h2 className="sp-group-title">
              {name} <span className="sp-count">{items.length}</span>
            </h2>
            <div className="sp-list sp-card">
              {items.map((f) => (
                <div key={f.id} className={cx('sp-content-row', !f.published && 'is-draft')}>
                  <div>
                    <strong>{f.question}</strong>
                    <small>
                      <span className={cx('sp-chip', f.published ? 'is-success' : 'is-muted')}>
                        {f.published ? 'Öffentlich' : 'Entwurf'}
                      </span>
                      Position {f.position}
                    </small>
                  </div>
                  <div className="sp-row-actions">
                    <button
                      type="button"
                      className="sp-icon-btn is-small"
                      title={f.published ? 'Zurückziehen' : 'Veröffentlichen'}
                      aria-label={f.published ? 'Zurückziehen' : 'Veröffentlichen'}
                      onClick={() => save(f, { published: !f.published })}
                    >
                      {f.published ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                    <button
                      type="button"
                      className="sp-btn sp-btn-ghost sp-btn-sm"
                      onClick={() => setEditing({ ...f })}
                    >
                      <Pencil size={14} /> Bearbeiten
                    </button>
                    <ConfirmButton
                      label="Löschen"
                      confirm="Löschen?"
                      onConfirm={() =>
                        void run('/staff/faqs/' + f.id, undefined, {
                          method: 'DELETE',
                          success: 'FAQ gelöscht',
                        })
                      }
                    >
                      <Trash2 size={14} />
                    </ConfirmButton>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))
      )}
      <Dialog
        open={!!editing}
        onOpenChange={(open) => !open && setEditing(null)}
        title={editing?.id ? 'Frage bearbeiten' : 'Neue Frage'}
        size="lg"
      >
        {editing && (
          <FaqEditor
            key={editing.id ?? 'new'}
            draft={editing}
            categories={categories}
            onClose={() => setEditing(null)}
          />
        )}
      </Dialog>
    </>
  );
}
