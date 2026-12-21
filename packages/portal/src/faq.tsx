'use client';
import { useEffect, useMemo, useState, type DragEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  BookOpen,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Globe,
  GripVertical,
  Inbox,
  Languages,
  Lightbulb,
  Map as MapIcon,
  MessageCircleQuestion,
  Pencil,
  Plus,
  Search,
  Tag,
  Tags,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { Dialog, Menu, MenuContent, MenuItem, MenuTrigger } from '@taleshelf/ui';
import {
  APP_VERSION,
  contentLocaleLabels,
  contentLocales,
  localeCookie,
  type ContentLocale,
  type Faq,
  type FaqCategory,
  type PublicFaqs,
  type StaffFaqs,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { DeleteAction, DeletionRequests } from './deletions';
import { PortalLink } from './links';
import { Markdown } from './markdown';
import { RichTextEditor } from './rich-text';
import { useSupport } from './session';
import { usePortalI18n, useT } from './i18n';
import { Dropdown, EmptyState, ErrorState, Field, Loading, PageHeader, Segmented, cx } from './ui';

function normalize(text: string) {
  return text.toLocaleLowerCase('de').normalize('NFKD').replace(/\p{M}/gu, '');
}
/** Items grouped by category in the given category order. */
function groupBy<T extends { categoryId: string }>(
  categories: { id: string; name: string }[],
  items: T[],
) {
  return categories
    .map((category) => ({ category, items: items.filter((i) => i.categoryId === category.id) }))
    .filter((group) => group.items.length);
}

/**
 * Language for FAQ content. The portal itself is German or English; FAQ can also be
 * translated into French, Spanish and Italian, so the shared TaleShelf cookie decides.
 */
export function useContentLocale(): 'de' | ContentLocale {
  const { locale } = usePortalI18n();
  const [value, setValue] = useState<'de' | ContentLocale>(locale);
  useEffect(() => {
    const cookie = document.cookie
      .split('; ')
      .find((part) => part.startsWith(localeCookie + '='))
      ?.split('=')[1];
    setValue(
      locale === 'de'
        ? 'de'
        : cookie && (contentLocales as readonly string[]).includes(cookie)
          ? (cookie as ContentLocale)
          : 'en',
    );
  }, [locale]);
  return value;
}
export function usePublicFaqs() {
  const locale = useContentLocale();
  return useQuery({
    queryKey: ['support', 'faqs', locale],
    queryFn: () => api<PublicFaqs>('/support/faqs?locale=' + locale),
  });
}

export function HelpHome() {
  const { session } = useSupport();
  const t = useT();
  const locale = useContentLocale();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const faq = usePublicFaqs();
  const categories = faq.data?.categories ?? [];
  const shown = useMemo(() => {
    const terms = normalize(search).split(/\s+/).filter(Boolean);
    return (faq.data?.items ?? []).filter(
      (f) =>
        (!category || f.categoryId === category) &&
        terms.every((term) =>
          normalize(f.question + ' ' + f.answer + ' ' + f.category).includes(term),
        ),
    );
  }, [faq.data, search, category]);
  const actions = [
    {
      href: '/support/tickets/new',
      icon: Inbox,
      title: t('Anfrage stellen'),
      text: t('Persönliche Hilfe vom Team, privat und nachvollziehbar.'),
    },
    {
      href: '/support/ideas',
      icon: Lightbulb,
      title: t('Ideen & Abstimmungen'),
      text: t('Vorschläge teilen, abstimmen und mitdiskutieren.'),
    },
    {
      href: '/support/roadmap',
      icon: MapIcon,
      title: t('Roadmap'),
      text: t('Was wir prüfen, bauen und veröffentlicht haben.'),
    },
    {
      href: '/support/changelog',
      icon: Tag,
      title: t('Neu in {version}', { version: APP_VERSION }),
      text: t('Versionshinweise zu jeder TaleShelf-Version.'),
    },
  ];
  const first = session.user?.displayName.split(' ')[0];
  return (
    <>
      <section className="sp-hero">
        <span className="sp-eyebrow">{t('TaleShelf Support')}</span>
        <h1>
          {first
            ? t('Hallo {name}, wie können wir helfen?', { name: first })
            : t('Wie können wir helfen?')}
        </h1>
        <label className="sp-hero-search">
          <Search size={20} />
          <input
            type="search"
            aria-label={t('Hilfe durchsuchen')}
            placeholder={t('Frage oder Stichwort eingeben …')}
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
            <BookOpen size={19} /> {t('Häufige Fragen')}
          </h2>
        </div>
        {categories.length > 1 && (
          <div className="sp-chips sp-faq-filter" role="group" aria-label={t('Kategorie')}>
            <button type="button" aria-pressed={!category} onClick={() => setCategory('')}>
              {t('Alle')}
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={category === c.id}
                onClick={() => setCategory(category === c.id ? '' : c.id)}
              >
                {c.name}
              </button>
            ))}
          </div>
        )}
        {faq.isPending ? (
          <Loading />
        ) : faq.isError ? (
          <ErrorState error={faq.error} retry={() => void faq.refetch()} />
        ) : !shown.length ? (
          <EmptyState
            icon={<MessageCircleQuestion size={22} />}
            title={
              search
                ? t('Dazu haben wir noch keine Antwort.')
                : t('Das Team ergänzt hier die häufigsten Fragen.')
            }
            text={t('Schreib uns, wir helfen dir persönlich weiter.')}
            action={
              <PortalLink className="sp-btn sp-btn-secondary" href="/support/tickets/new">
                {t('Anfrage stellen')}
              </PortalLink>
            }
          />
        ) : (
          <div className="sp-faq-groups">
            {groupBy(categories, shown).map(({ category: c, items }) => (
              <div key={c.id} className="sp-faq-group">
                <h3>{c.name}</h3>
                <div className="sp-accordion sp-card">
                  {items.map((f) => (
                    <details key={f.id} open={!!search && shown.length <= 3}>
                      <summary>
                        <span>{f.question}</span>
                        {f.locale !== locale && (
                          <span className="sp-chip is-muted" lang="de">
                            {t('Auf Deutsch')}
                          </span>
                        )}
                        <ChevronDown size={18} />
                      </summary>
                      <div lang={f.locale}>
                        <Markdown text={f.answer} />
                      </div>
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
          <strong>{t('Nicht gefunden, was du suchst?')}</strong>
          <span>{t('Das Team antwortet persönlich. Meist innerhalb weniger Tage.')}</span>
        </div>
        <PortalLink className="sp-btn sp-btn-primary" href="/support/tickets/new">
          {t('Anfrage stellen')}
        </PortalLink>
      </aside>
    </>
  );
}

type DraftTranslation = {
  locale: ContentLocale;
  question: string;
  answer: string;
  outdated: boolean;
  current?: boolean;
};
type Draft = {
  id?: string;
  question: string;
  answer: string;
  categoryId: string;
  published: boolean;
  translations: DraftTranslation[];
};
const textOk = (question: string, answer: string) =>
  question.trim().length >= 4 && answer.trim().length >= 4 && answer.length <= 10000;

function FaqEditor({
  draft,
  categories,
  onClose,
}: {
  draft: Draft;
  categories: FaqCategory[];
  onClose: () => void;
}) {
  const { run, busy } = useSupport();
  const t = useT();
  const [d, setD] = useState(draft);
  const [tab, setTab] = useState<'de' | ContentLocale>('de');
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const setTranslation = (locale: ContentLocale, patch: Partial<DraftTranslation>) =>
    set({
      translations: d.translations.map((x) => (x.locale === locale ? { ...x, ...patch } : x)),
    });
  const missing = contentLocales.filter((l) => !d.translations.some((x) => x.locale === l));
  const translation = d.translations.find((x) => x.locale === tab);
  const valid =
    !!d.categoryId &&
    textOk(d.question, d.answer) &&
    d.translations.every((x) => textOk(x.question, x.answer));
  return (
    <form
      className="sp-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid) return;
        void run(
          d.id ? '/staff/faqs/' + d.id : '/staff/faqs',
          {
            question: d.question,
            answer: d.answer,
            categoryId: d.categoryId,
            published: d.published,
            translations: d.translations.map((x) => ({
              locale: x.locale,
              question: x.question,
              answer: x.answer,
              ...(x.current ? { current: true } : {}),
            })),
          },
          {
            method: d.id ? 'PUT' : 'POST',
            success: d.id ? t('FAQ gespeichert') : t('FAQ angelegt'),
            done: onClose,
          },
        );
      }}
    >
      <fieldset disabled={busy}>
        <div className="sp-faq-meta">
          <div className="sp-field">
            <span className="sp-field-label" aria-hidden="true">
              {t('Kategorie')}
            </span>
            <Dropdown
              label={t('Kategorie')}
              value={d.categoryId}
              onChange={(categoryId) => set({ categoryId })}
              options={categories.map((c) => ({ value: c.id, label: c.name }))}
            />
          </div>
          <label className="sp-switch-card">
            <input
              type="checkbox"
              checked={d.published}
              onChange={(e) => set({ published: e.target.checked })}
            />
            <span>
              <strong>{t('Auf der Supportseite veröffentlichen')}</strong>
              <small>{t('Entwürfe sieht nur das Team.')}</small>
            </span>
          </label>
        </div>
        <div className="sp-lang-tabs">
          <Segmented
            label={t('Sprache')}
            value={tab}
            onChange={setTab}
            options={[
              { value: 'de', label: contentLocaleLabels.de },
              ...d.translations.map((x) => ({
                value: x.locale,
                label: (
                  <>
                    {contentLocaleLabels[x.locale]}
                    {x.outdated && !x.current && (
                      <TriangleAlert
                        size={13}
                        className="sp-text-warning"
                        aria-label={t('Veraltet')}
                      />
                    )}
                  </>
                ),
              })),
            ]}
          />
          {missing.length > 0 && (
            <Menu>
              <MenuTrigger className="sp-btn sp-btn-ghost sp-btn-sm">
                <Languages size={15} /> {t('Übersetzung hinzufügen')}
              </MenuTrigger>
              <MenuContent align="end">
                {missing.map((locale) => (
                  <MenuItem
                    key={locale}
                    onSelect={() => {
                      set({
                        translations: [
                          ...d.translations,
                          { locale, question: '', answer: '', outdated: false },
                        ],
                      });
                      setTab(locale);
                    }}
                  >
                    <Globe size={14} /> {contentLocaleLabels[locale]}
                  </MenuItem>
                ))}
              </MenuContent>
            </Menu>
          )}
        </div>
        {tab === 'de' || !translation ? (
          <>
            <Field label={t('Frage')}>
              <input
                value={d.question}
                onChange={(e) => set({ question: e.target.value })}
                required
                minLength={4}
                maxLength={200}
              />
            </Field>
            <div className="sp-field">
              <span className="sp-field-label">{t('Antwort')}</span>
              <RichTextEditor
                key="de"
                label={t('Antwort')}
                value={d.answer}
                onChange={(answer) => set({ answer })}
                placeholder={t('Antwort schreiben …')}
              />
              {d.answer.length > 10000 && (
                <small className="sp-field-hint is-error">{t('Die Antwort ist zu lang.')}</small>
              )}
            </div>
            {d.translations.length > 0 && (
              <p className="sp-muted sp-small">
                {t(
                  'Deutsch ist der Ausgangstext. Änderst du ihn, werden Übersetzungen als veraltet markiert, bis sie geprüft sind.',
                )}
              </p>
            )}
          </>
        ) : (
          <>
            {translation.outdated && !translation.current && (
              <div className="sp-callout is-warning">
                <TriangleAlert size={16} />
                <span>
                  {t(
                    'Der deutsche Text wurde nach dieser Übersetzung geändert. Prüfe sie und passe sie an.',
                  )}
                </span>
                <button
                  type="button"
                  className="sp-btn sp-btn-ghost sp-btn-sm"
                  onClick={() => setTranslation(translation.locale, { current: true })}
                >
                  <Check size={14} /> {t('Ist aktuell')}
                </button>
              </div>
            )}
            <details className="sp-source">
              <summary>{t('Deutscher Ausgangstext')}</summary>
              <strong>{d.question}</strong>
              <Markdown text={d.answer} />
            </details>
            <Field
              label={t('Frage ({language})', { language: contentLocaleLabels[translation.locale] })}
            >
              <input
                lang={translation.locale}
                value={translation.question}
                onChange={(e) => setTranslation(translation.locale, { question: e.target.value })}
                required
                minLength={4}
                maxLength={200}
              />
            </Field>
            <div className="sp-field" lang={translation.locale}>
              <span className="sp-field-label">
                {t('Antwort ({language})', { language: contentLocaleLabels[translation.locale] })}
              </span>
              <RichTextEditor
                key={translation.locale}
                label={t('Antwort')}
                value={translation.answer}
                onChange={(answer) => setTranslation(translation.locale, { answer })}
                placeholder={t('Antwort schreiben …')}
              />
            </div>
            <button
              type="button"
              className="sp-btn sp-btn-ghost sp-btn-sm sp-self-start"
              onClick={() => {
                set({
                  translations: d.translations.filter((x) => x.locale !== translation.locale),
                });
                setTab('de');
              }}
            >
              <Trash2 size={14} /> {t('Übersetzung entfernen')}
            </button>
          </>
        )}
        {!d.id && (
          <p className="sp-muted sp-small">
            {t(
              'Neue Fragen stehen am Ende ihrer Kategorie. Die Reihenfolge änderst du in der Liste.',
            )}
          </p>
        )}
        <div className="sp-form-foot">
          <button type="button" className="sp-btn sp-btn-ghost" onClick={onClose}>
            {t('Abbrechen')}
          </button>
          <button type="submit" className="sp-btn sp-btn-primary" disabled={!valid}>
            {d.id ? t('Speichern') : t('Anlegen')}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

type CategoryDraft = {
  id?: string;
  name: string;
  translations: Partial<Record<ContentLocale, string>>;
};

function CategoryForm({ draft, onDone }: { draft: CategoryDraft; onDone: () => void }) {
  const { run, busy } = useSupport();
  const t = useT();
  const [d, setD] = useState(draft);
  return (
    <form
      className="sp-category-form"
      onSubmit={(event) => {
        event.preventDefault();
        const translations = Object.fromEntries(
          Object.entries(d.translations).filter(([, v]) => v && v.trim().length >= 2),
        );
        void run(
          d.id ? '/staff/faq-categories/' + d.id : '/staff/faq-categories',
          { name: d.name, translations },
          {
            method: d.id ? 'PUT' : 'POST',
            success: d.id ? t('Kategorie gespeichert') : t('Kategorie angelegt'),
            done: onDone,
          },
        );
      }}
    >
      <fieldset disabled={busy}>
        <Field label={t('Name (Deutsch)')}>
          <input
            value={d.name}
            onChange={(e) => setD({ ...d, name: e.target.value })}
            required
            minLength={2}
            maxLength={60}
            autoFocus
          />
        </Field>
        <div className="sp-category-translations">
          {contentLocales.map((locale) => (
            <Field key={locale} label={contentLocaleLabels[locale]}>
              <input
                lang={locale}
                value={d.translations[locale] ?? ''}
                onChange={(e) =>
                  setD({ ...d, translations: { ...d.translations, [locale]: e.target.value } })
                }
                maxLength={60}
                placeholder={d.name}
              />
            </Field>
          ))}
        </div>
        <div className="sp-form-foot">
          <button type="button" className="sp-btn sp-btn-ghost" onClick={onDone}>
            {t('Abbrechen')}
          </button>
          <button
            type="submit"
            className="sp-btn sp-btn-primary"
            disabled={d.name.trim().length < 2}
          >
            {d.id ? t('Speichern') : t('Anlegen')}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

/** Category catalogue: German name plus optional names in the other TaleShelf languages. */
function CategoryManager({ categories }: { categories: FaqCategory[] }) {
  const t = useT();
  const [editing, setEditing] = useState<CategoryDraft | null>(null);
  return (
    <div className="sp-category-manager">
      <p className="sp-muted sp-small">
        {t(
          'Die Kategorien gliedern die Hilfe und dienen auf der Supportseite als Filter. Ohne Übersetzung erscheint der deutsche Name.',
        )}
      </p>
      <ul className="sp-list sp-card">
        {categories.map((c) =>
          editing?.id === c.id ? (
            <li key={c.id} className="sp-category-row is-editing">
              <CategoryForm draft={editing} onDone={() => setEditing(null)} />
            </li>
          ) : (
            <li key={c.id} className="sp-category-row">
              <div>
                <strong>{c.name}</strong>
                <small className="sp-muted">
                  {t('{count} Fragen', { count: c.faqCount })}
                  {contentLocales.map((locale) =>
                    c.translations[locale] ? (
                      <span
                        key={locale}
                        className="sp-chip is-muted"
                        title={c.translations[locale]}
                      >
                        {locale.toUpperCase()}
                      </span>
                    ) : null,
                  )}
                </small>
              </div>
              <div className="sp-row-actions">
                <button
                  type="button"
                  className="sp-icon-btn is-small"
                  aria-label={t('„{title}“ bearbeiten', { title: c.name })}
                  title={t('Bearbeiten')}
                  onClick={() =>
                    setEditing({ id: c.id, name: c.name, translations: c.translations })
                  }
                >
                  <Pencil size={14} />
                </button>
                {c.faqCount > 0 && !c.pendingDeletion ? (
                  <span
                    className="sp-icon-btn is-small is-disabled"
                    title={t('Verschiebe oder lösche zuerst die Fragen dieser Kategorie.')}
                  >
                    <Trash2 size={14} />
                  </span>
                ) : (
                  <DeleteAction
                    kind="FAQ_CATEGORY"
                    id={c.id}
                    label={c.name}
                    mode={c.deleteMode}
                    pending={c.pendingDeletion}
                    compact
                  />
                )}
              </div>
            </li>
          ),
        )}
        {!categories.length && !editing && (
          <li className="sp-category-row">
            <span className="sp-muted">{t('Noch keine Kategorien.')}</span>
          </li>
        )}
        {editing && !editing.id && (
          <li className="sp-category-row is-editing">
            <CategoryForm draft={editing} onDone={() => setEditing(null)} />
          </li>
        )}
      </ul>
      {!editing && (
        <button
          type="button"
          className="sp-btn sp-btn-secondary sp-self-start"
          onClick={() => setEditing({ name: '', translations: {} })}
        >
          <Plus size={15} /> {t('Neue Kategorie')}
        </button>
      )}
    </div>
  );
}

/**
 * Sorting mode: drag questions within their category, move whole categories with the
 * arrows. Saved in one request; the server records it in the audit log.
 */
function FaqSorter({ data, onClose }: { data: StaffFaqs; onClose: () => void }) {
  const { run, busy } = useSupport();
  const t = useT();
  const [groups, setGroups] = useState(() => groupBy(data.categories, data.items));
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const order = groups.flatMap(({ items }) => items.map((f) => f.id));
  const categoryOrder = [
    ...groups.map((g) => g.category.id),
    ...data.categories.map((c) => c.id).filter((id) => !groups.some((g) => g.category.id === id)),
  ];
  const changed =
    order.join() !== data.items.map((f) => f.id).join() ||
    categoryOrder.join() !== data.categories.map((c) => c.id).join();
  const moveItem = (category: string, from: number, to: number) =>
    setGroups((list) =>
      list.map((group) => {
        if (group.category.id !== category || to < 0 || to >= group.items.length) return group;
        const next = [...group.items];
        const [item] = next.splice(from, 1);
        next.splice(to, 0, item!);
        return { ...group, items: next };
      }),
    );
  const moveGroup = (from: number, to: number) =>
    setGroups((list) => {
      if (to < 0 || to >= list.length) return list;
      const next = [...list];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item!);
      return next;
    });
  const dropOn = (event: DragEvent, category: string, index: number) => {
    event.preventDefault();
    setOver(null);
    const items = groups.find((g) => g.category.id === category)?.items ?? [];
    const from = items.findIndex((f) => f.id === dragging);
    if (from >= 0 && from !== index) moveItem(category, from, index);
    setDragging(null);
  };
  return (
    <div className="sp-sorter">
      <div className="sp-sorter-bar">
        <span>
          <ArrowUpDown size={16} />{' '}
          {t('Ziehe Fragen an ihren Platz. Kategorien verschiebst du mit den Pfeilen.')}
        </span>
        <div className="sp-row-actions">
          <button type="button" className="sp-btn sp-btn-ghost sp-btn-sm" onClick={onClose}>
            {t('Abbrechen')}
          </button>
          <button
            type="button"
            className="sp-btn sp-btn-primary sp-btn-sm"
            disabled={busy || !changed}
            onClick={() =>
              void run(
                '/staff/faqs/order',
                { ids: order, categories: categoryOrder },
                { method: 'PUT', success: t('Reihenfolge gespeichert'), done: onClose },
              )
            }
          >
            {t('Reihenfolge speichern')}
          </button>
        </div>
      </div>
      {groups.map(({ category, items }, groupIndex) => (
        <section key={category.id} className="sp-section is-tight">
          <h2 className="sp-group-title">
            {category.name} <span className="sp-count">{items.length}</span>
            <span className="sp-sorter-group-actions">
              <button
                type="button"
                className="sp-icon-btn is-small"
                aria-label={t('Kategorie {name} nach oben', { name: category.name })}
                title={t('Kategorie nach oben')}
                disabled={groupIndex === 0}
                onClick={() => moveGroup(groupIndex, groupIndex - 1)}
              >
                <ArrowUp size={14} />
              </button>
              <button
                type="button"
                className="sp-icon-btn is-small"
                aria-label={t('Kategorie {name} nach unten', { name: category.name })}
                title={t('Kategorie nach unten')}
                disabled={groupIndex === groups.length - 1}
                onClick={() => moveGroup(groupIndex, groupIndex + 1)}
              >
                <ArrowDown size={14} />
              </button>
            </span>
          </h2>
          <ol className="sp-list sp-card sp-sort-list">
            {items.map((f, index) => (
              <li
                key={f.id}
                draggable
                className={cx(
                  'sp-sort-row',
                  dragging === f.id && 'is-dragging',
                  over === f.id && dragging !== f.id && 'is-over',
                  !f.published && 'is-draft',
                )}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('text/plain', f.id);
                  setDragging(f.id);
                }}
                onDragEnd={() => {
                  setDragging(null);
                  setOver(null);
                }}
                onDragOver={(event) => {
                  if (!items.some((x) => x.id === dragging)) return;
                  event.preventDefault();
                  setOver(f.id);
                }}
                onDrop={(event) => dropOn(event, category.id, index)}
              >
                <GripVertical size={16} className="sp-sort-grip" />
                <span className="sp-sort-index">{index + 1}</span>
                <span className="sp-sort-label">
                  {f.question}
                  {!f.published && <span className="sp-chip is-muted">{t('Entwurf')}</span>}
                </span>
                <span className="sp-row-actions">
                  <button
                    type="button"
                    className="sp-icon-btn is-small"
                    aria-label={t('„{name}“ nach oben', { name: f.question })}
                    disabled={index === 0}
                    onClick={() => moveItem(category.id, index, index - 1)}
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    type="button"
                    className="sp-icon-btn is-small"
                    aria-label={t('„{name}“ nach unten', { name: f.question })}
                    disabled={index === items.length - 1}
                    onClick={() => moveItem(category.id, index, index + 1)}
                  >
                    <ArrowDown size={14} />
                  </button>
                </span>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

function TranslationChips({ faq }: { faq: Faq }) {
  const t = useT();
  if (!faq.translations.length) return null;
  return (
    <>
      {faq.translations.map((x) => (
        <span
          key={x.locale}
          className={cx('sp-chip', x.outdated ? 'is-warning' : 'is-muted')}
          title={
            contentLocaleLabels[x.locale] +
            (x.outdated ? ' · ' + t('Veraltet, der deutsche Text hat sich geändert') : '')
          }
        >
          {x.outdated && <TriangleAlert size={11} />}
          {x.locale.toUpperCase()}
        </span>
      ))}
    </>
  );
}

export function StaffFaqPage() {
  const { run } = useSupport();
  const t = useT();
  const [editing, setEditing] = useState<Draft | null>(null);
  const [managing, setManaging] = useState(false);
  const [sorting, setSorting] = useState(false);
  const [filter, setFilter] = useState<'all' | 'published' | 'drafts' | 'outdated'>('all');
  const [categoryFilter, setCategoryFilter] = useState('');
  const query = useQuery({
    queryKey: ['staff', 'faqs'],
    queryFn: () => api<StaffFaqs>('/staff/faqs'),
  });
  const categories = query.data?.categories ?? [];
  const items = query.data?.items ?? [];
  const outdated = items.filter((f) => f.translations.some((x) => x.outdated));
  const shown = items.filter(
    (f) =>
      (!categoryFilter || f.categoryId === categoryFilter) &&
      (filter === 'all'
        ? true
        : filter === 'published'
          ? f.published
          : filter === 'drafts'
            ? !f.published
            : outdated.includes(f)),
  );
  const save = (f: Faq, published: boolean) =>
    void run(
      '/staff/faqs/' + f.id,
      {
        question: f.question,
        answer: f.answer,
        categoryId: f.categoryId,
        published,
      },
      { method: 'PUT', success: published ? t('Veröffentlicht') : t('Als Entwurf zurückgezogen') },
    );
  return (
    <>
      <PageHeader
        eyebrow={t('Inhalte')}
        title={t('FAQ')}
        description={t('Fragen und Antworten für die öffentliche Supportseite.')}
        actions={
          !sorting && (
            <>
              <button
                type="button"
                className="sp-btn sp-btn-secondary"
                onClick={() => setManaging(true)}
              >
                <Tags size={16} /> {t('Kategorien')}
              </button>
              {(items.length > 1 || categories.length > 1) && (
                <button
                  type="button"
                  className="sp-btn sp-btn-secondary"
                  onClick={() => setSorting(true)}
                >
                  <ArrowUpDown size={16} /> {t('Reihenfolge ändern')}
                </button>
              )}
              <button
                type="button"
                className="sp-btn sp-btn-primary"
                onClick={() =>
                  categories.length
                    ? setEditing({
                        question: '',
                        answer: '',
                        categoryId: categoryFilter || categories[0]!.id,
                        published: false,
                        translations: [],
                      })
                    : setManaging(true)
                }
              >
                <Plus size={17} /> {t('Neue Frage')}
              </button>
            </>
          )
        }
      />
      <DeletionRequests kinds={['FAQ', 'FAQ_CATEGORY']} />
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : sorting ? (
        <FaqSorter data={query.data} onClose={() => setSorting(false)} />
      ) : (
        <>
          <div className="sp-toolbar is-wrap">
            <Segmented
              label={t('Filter')}
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: t('Alle'), count: items.length },
                {
                  value: 'published',
                  label: t('Veröffentlicht'),
                  count: items.filter((f) => f.published).length,
                },
                {
                  value: 'drafts',
                  label: t('Entwürfe'),
                  count: items.filter((f) => !f.published).length,
                },
                ...(outdated.length
                  ? [
                      {
                        value: 'outdated' as const,
                        label: t('Übersetzung veraltet'),
                        count: outdated.length,
                      },
                    ]
                  : []),
              ]}
            />
            {categories.length > 1 && (
              <div className="sp-toolbar-fields">
                <Dropdown
                  label={t('Kategorie')}
                  value={categoryFilter}
                  onChange={setCategoryFilter}
                  options={[
                    { value: '', label: t('Alle Kategorien'), icon: <Tags size={15} /> },
                    ...categories.map((c) => ({ value: c.id, label: c.name })),
                  ]}
                />
              </div>
            )}
          </div>
          {!categories.length ? (
            <EmptyState
              icon={<Tags size={22} />}
              title={t('Noch keine Kategorien.')}
              text={t('Lege zuerst eine Kategorie an, dann die erste Frage.')}
              action={
                <button
                  type="button"
                  className="sp-btn sp-btn-secondary"
                  onClick={() => setManaging(true)}
                >
                  <Plus size={15} /> {t('Neue Kategorie')}
                </button>
              }
            />
          ) : !shown.length ? (
            <EmptyState
              icon={<BookOpen size={22} />}
              title={t('Noch keine Einträge')}
              text={t('Lege die erste Frage an.')}
            />
          ) : (
            groupBy(categories, shown).map(({ category, items: list }) => (
              <section key={category.id} className="sp-section is-tight">
                <h2 className="sp-group-title">
                  {category.name} <span className="sp-count">{list.length}</span>
                </h2>
                <div className="sp-list sp-card">
                  {list.map((f) => (
                    <div key={f.id} className={cx('sp-content-row', !f.published && 'is-draft')}>
                      <div>
                        <strong>{f.question}</strong>
                        <small className="sp-content-meta">
                          <span className={cx('sp-chip', f.published ? 'is-success' : 'is-muted')}>
                            {f.published ? t('Öffentlich') : t('Entwurf')}
                          </span>
                          <TranslationChips faq={f} />
                          {f.createdBy && (
                            <span className="sp-muted">
                              {t('angelegt von {name}', { name: f.createdBy.displayName })}
                            </span>
                          )}
                        </small>
                      </div>
                      <div className="sp-row-actions">
                        <button
                          type="button"
                          className="sp-icon-btn is-small"
                          title={f.published ? t('Zurückziehen') : t('Veröffentlichen')}
                          aria-label={f.published ? t('Zurückziehen') : t('Veröffentlichen')}
                          onClick={() => save(f, !f.published)}
                        >
                          {f.published ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                        <button
                          type="button"
                          className="sp-btn sp-btn-ghost sp-btn-sm"
                          onClick={() =>
                            setEditing({
                              id: f.id,
                              question: f.question,
                              answer: f.answer,
                              categoryId: f.categoryId,
                              published: f.published,
                              translations: f.translations.map((x) => ({ ...x })),
                            })
                          }
                        >
                          <Pencil size={14} /> {t('Bearbeiten')}
                        </button>
                        <DeleteAction
                          kind="FAQ"
                          id={f.id}
                          label={f.question}
                          mode={f.deleteMode}
                          pending={f.pendingDeletion}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))
          )}
        </>
      )}
      <Dialog
        open={!!editing}
        onOpenChange={(open) => !open && setEditing(null)}
        title={editing?.id ? t('Frage bearbeiten') : t('Neue Frage')}
        size="lg"
        closeLabel={t('Schließen')}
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
      <Dialog
        open={managing}
        onOpenChange={setManaging}
        title={t('Kategorien')}
        size="lg"
        closeLabel={t('Schließen')}
      >
        <CategoryManager categories={categories} />
      </Dialog>
    </>
  );
}
