'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookCopy,
  Eye,
  FilePen,
  GitCompare,
  Info,
  Languages,
  ListTree,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Send,
  Trash2,
  Users,
} from 'lucide-react';
import { Button, Dialog, Select } from '@taleshelf/ui';
import {
  canonicalIsbn,
  isBookCoverUrl,
  type BookContributionItem,
  type BookDetail,
  type BookEdition,
  type BookEditionFields,
  type BookWorkFields,
} from '@taleshelf/contracts';
import { api, ApiError } from '@taleshelf/ui/api';
import {
  applyChangeSet,
  diff,
  editionKeys,
  same,
  sourced,
  workKeys,
  type ChangeSet,
  type DiffRow,
} from '../../../lib/book-changes';
import { bookLanguage, providerNames, splitList, useBookActions } from '../../../lib/books';
import { useI18n, type MessageKey } from '../../../i18n';
import { intlLocales } from '../../../i18n/core';
import { useSession } from '../../shell/providers';
import { EmptyState, ErrorState, LoginPrompt } from '../../shared/feedback/states';
import { useToast } from '../../shared/feedback/toast';
import { useConfirm } from '../../shared/feedback/confirm';
import { BookCover } from '../books';
import { BookPreview, DiffTable } from '../shared/book-preview';
import {
  CharacterEditor,
  CoverField,
  ItemListField,
  TranslationEditor,
  cleanTranslations,
} from './book-fields';
import { bookHref } from '../../../lib/links';

type Tab =
  'general' | 'details' | 'characters' | 'translations' | 'editions' | 'changes' | 'preview';
type WorkValues = Pick<BookWorkFields, (typeof workKeys)[number]>;
type EditionValues = Partial<BookEditionFields>;
type NewEdition = { fields: BookEditionFields; isbns: string };
const tabFields: Record<Exclude<Tab, 'editions' | 'changes' | 'preview'>, string[]> = {
  general: ['title', 'subtitle', 'authors', 'firstPublishedYear', 'series', 'description'],
  details: [
    'originalTitle',
    'originalLanguage',
    'audience',
    'subjects',
    'contentWarnings',
    'awards',
    'coverUrl',
  ],
  characters: ['characters'],
  translations: ['translations'],
};
const languages = [
  'ger',
  'eng',
  'fre',
  'spa',
  'ita',
  'dut',
  'por',
  'pol',
  'swe',
  'jpn',
  'rus',
  'chi',
];
const audiences = ['CHILDREN', 'MIDDLE_GRADE', 'YOUNG_ADULT', 'ADULT'] as const;
const emptyNewEdition = (title: string): NewEdition => ({
  fields: {
    title,
    subtitle: null,
    description: '',
    language: null,
    publishers: [],
    publishDate: null,
    pageCount: null,
    format: null,
    coverId: null,
    coverUrl: null,
  },
  isbns: '',
});
function workValues(book: BookDetail): WorkValues {
  return Object.fromEntries(workKeys.map((key) => [key, book[key]])) as WorkValues;
}
function editionValues(edition: BookEdition): EditionValues {
  return Object.fromEntries(editionKeys.map((key) => [key, edition[key]]));
}
const warningKeys = [
  'violence',
  'death',
  'grief',
  'suicide',
  'selfHarm',
  'abuse',
  'sexualViolence',
  'sexualContent',
  'drugs',
  'alcohol',
  'racism',
  'homophobia',
  'mentalIllness',
  'illness',
  'war',
  'animalCruelty',
  'bullying',
  'pregnancyLoss',
] as const;
const subjectKeys = [
  'fantasy',
  'scienceFiction',
  'crime',
  'thriller',
  'romance',
  'historical',
  'horror',
  'youngAdult',
  'classics',
  'biography',
  'humor',
  'adventure',
  'dystopia',
  'comingOfAge',
  'nonFiction',
] as const;
type Translate = (key: MessageKey) => string;
const warningSuggestions = (t: Translate) =>
  warningKeys.map((key) => t(('books.warning.' + key) as MessageKey));
const subjectSuggestions = (t: Translate) =>
  subjectKeys.map((key) => t(('books.subject.' + key) as MessageKey));

/** One editable field: label, where today's value comes from, changed marker, reset, priority. */
function Field({
  id,
  label,
  origin,
  changed,
  onReset,
  override,
  hint,
  wide,
  children,
}: {
  id: string;
  label: string;
  origin?: string | null;
  changed: boolean;
  onReset: () => void;
  override?: { requested: boolean; onChange: (value: boolean) => void } | null;
  hint?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className={'edit-field' + (changed ? ' is-changed' : '') + (wide ? ' is-wide' : '')}>
      <div className="edit-field-head">
        <label htmlFor={id}>{label}</label>
        {origin && <span className="edit-origin">{origin}</span>}
        {changed && (
          <>
            <span className="edit-changed">{t('books.edit.changed')}</span>
            <button type="button" className="text-button small" onClick={onReset}>
              <RotateCcw size={12} aria-hidden="true" /> {t('books.edit.reset')}
            </button>
          </>
        )}
      </div>
      {children}
      {hint && <p className="field-hint">{hint}</p>}
      {changed && override && (
        <label className="check-row edit-override">
          <input
            type="checkbox"
            checked={override.requested}
            onChange={(event) => override.onChange(event.target.checked)}
          />
          {t('books.edit.requestOverride')}
        </label>
      )}
      {changed && override && !override.requested && (
        <p className="field-hint edit-blocked">
          <Info size={12} aria-hidden="true" /> {t('books.edit.sourceWins')}
        </p>
      )}
    </div>
  );
}
function StatusChip({ item }: { item: BookContributionItem | null }) {
  const { t, tp } = useI18n();
  if (!item) return <span className="chip edit-status">{t('books.edit.statusNew')}</span>;
  return (
    <span className={'chip edit-status is-' + item.status.toLowerCase()}>
      {t(('books.contrib.status.' + item.status) as MessageKey)}
      {item.status === 'PENDING' &&
        ' · ' + tp('books.pr.approvals', item.approvals.moderators + item.approvals.admins)}
    </span>
  );
}

/**
 * /books/<id>/edit: the whole book as one private change set. Saving keeps a draft (nothing
 * official changes), "Meine Änderungen" lists every difference, the preview shows the book page
 * as it would look after publishing, and submitting sends it to review.
 */
export function BookEditPage({ id }: { id: string }) {
  const { t, tp, locale, error: describe } = useI18n();
  const { session, loading } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const actions = useBookActions();
  const toast = useToast();
  const confirm = useConfirm();
  const bookQuery = useQuery({
    queryKey: ['book', id, 1],
    queryFn: () => api<BookDetail>('/books/' + id),
  });
  const own = useQuery({
    queryKey: ['book-contribution', 'change-set', id, session.user?.id],
    enabled: !!session.user,
    queryFn: () => api<{ item: BookContributionItem | null }>('/books/' + id + '/draft'),
  });
  const [item, setItem] = useState<BookContributionItem | null>(null);
  const [work, setWork] = useState<WorkValues | null>(null);
  const [editions, setEditions] = useState<Record<string, EditionValues>>({});
  const [created, setCreated] = useState<NewEdition[]>([]);
  const [override, setOverride] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const requested = (params.get('tab') ?? 'general') as Tab;
  const tab: Tab = [
    'general',
    'details',
    'characters',
    'translations',
    'editions',
    'changes',
    'preview',
  ].includes(requested)
    ? requested
    : 'general';
  const setTab = (next: Tab) =>
    router.replace(path + (next === 'general' ? '' : '?tab=' + next), { scroll: false });
  const book = bookQuery.data;
  // Start from the catalog and lay the own change set (if any) on top, once.
  useEffect(() => {
    if (!book || own.isPending || work) return;
    const current = own.data?.item ?? null;
    const payload = current?.payload.kind === 'EDIT_BOOK' ? current.payload : null;
    setItem(current);
    setWork({ ...workValues(book), ...(payload?.work as Partial<WorkValues>) });
    setEditions(
      Object.fromEntries(
        (payload?.editions ?? []).map((change) => [change.editionId, change.fields]),
      ),
    );
    setCreated(
      (payload?.newEditions ?? []).map((value) => ({
        fields: { ...emptyNewEdition('').fields, ...value.fields } as BookEditionFields,
        isbns: value.isbns.join(', '),
      })),
    );
    setOverride(payload?.override ?? []);
    setReason(payload?.reason ?? '');
  }, [book, own.isPending, own.data, work]);
  // A review can send the proposal back while the author still has the editor open.
  useEffect(() => {
    const current = own.data?.item;
    if (
      item?.status === 'PENDING' &&
      current?.status === 'CHANGES_REQUESTED' &&
      current.id === item.id &&
      current.revision === item.revision
    ) {
      setItem(current);
    }
  }, [item, own.data]);
  const base = useMemo(() => (book ? workValues(book) : null), [book]);
  const normalized = useMemo(
    () => (work ? { ...work, translations: cleanTranslations(work.translations) } : null),
    [work],
  );
  const changeSet: ChangeSet | null = useMemo(() => {
    if (!book || !normalized || !base) return null;
    const patch = Object.fromEntries(
      workKeys
        .filter((key) => !same(normalized[key], base[key]))
        .map((key) => [key, normalized[key]]),
    );
    return {
      kind: 'EDIT_BOOK',
      bookId: book.id,
      baseRevision: book.revision,
      work: patch,
      editions: book.editions.flatMap((edition) => {
        const values = editions[edition.id];
        if (!values) return [];
        const original = editionValues(edition);
        const fields = Object.fromEntries(
          Object.entries(values).filter(
            ([key, item]) => !same(item, original[key as keyof EditionValues]),
          ),
        );
        return Object.keys(fields).length
          ? [{ editionId: edition.id, baseRevision: edition.revision, fields }]
          : [];
      }),
      newEditions: created.map((value) => ({
        fields: value.fields,
        isbns: splitList(value.isbns)
          .map((isbn) => canonicalIsbn(isbn))
          .filter((isbn): isbn is string => !!isbn),
      })),
      override: override.filter((key) => key in patch),
      reason: reason.trim(),
    };
  }, [book, normalized, base, editions, created, override, reason]);
  const fingerprint = JSON.stringify(changeSet);
  useEffect(() => {
    if (changeSet && !saved) setSaved(fingerprint);
  }, [changeSet, saved, fingerprint]);
  const rows: DiffRow[] = useMemo(
    () => (book && changeSet ? diff(book, changeSet) : []),
    [book, changeSet],
  );
  const preview = useMemo(
    () => (book && changeSet ? applyChangeSet(book, changeSet) : null),
    [book, changeSet],
  );
  if (loading)
    return (
      <div className="container page">
        <div className="skeleton skeleton-block" />
      </div>
    );
  if (!session.user)
    return (
      <div className="container page">
        <LoginPrompt
          title={t('books.edit.title')}
          text={t('books.edit.loginText')}
          returnTo={path}
        />
      </div>
    );
  if (bookQuery.error)
    return (
      <div className="container page">
        <ErrorState error={bookQuery.error} onRetry={() => void bookQuery.refetch()} />
      </div>
    );
  if (!book || !work || !base || !changeSet || !preview)
    return (
      <div className="container page">
        <div className="skeleton skeleton-block" role="status" aria-label={t('common.loading')} />
      </div>
    );
  const dirty = fingerprint !== saved;
  const count = rows.length;
  const set = <K extends keyof WorkValues>(key: K, next: WorkValues[K]) =>
    setWork((current) => (current ? { ...current, [key]: next } : current));
  const reset = (key: keyof WorkValues) => set(key, base[key]);
  const origin = (key: string) => {
    const source = book.provenance.fieldSources[key as keyof BookWorkFields];
    return source
      ? source === 'local'
        ? t('books.originLocal')
        : t('books.origin', { source: providerNames[source] })
      : null;
  };
  const changed = (key: keyof WorkValues) => !same(normalized![key], base[key]);
  const overrideFor = (key: string) =>
    sourced(book, key) && key !== 'characters'
      ? {
          requested: override.includes(key),
          onChange: (on: boolean) =>
            setOverride((current) =>
              on ? [...current, key] : current.filter((item) => item !== key),
            ),
        }
      : null;
  const fieldProps = (
    key: keyof WorkValues,
    label: MessageKey,
    extra?: { hint?: string; wide?: boolean },
  ) => ({
    id: 'edit-' + key,
    label: t(label),
    origin: origin(key),
    changed: changed(key),
    onReset: () => reset(key),
    override: overrideFor(key),
    ...extra,
  });
  const tabCount = (name: Tab) =>
    name === 'editions'
      ? rows.filter((row) => row.scope !== 'work').length
      : name in tabFields
        ? rows.filter(
            (row) =>
              row.scope === 'work' && tabFields[name as keyof typeof tabFields].includes(row.field),
          ).length
        : 0;
  async function persist(): Promise<BookContributionItem | null> {
    if (!changeSet) return null;
    for (const url of [work!.coverUrl, ...created.map((value) => value.fields.coverUrl)])
      if (url && !isBookCoverUrl(url)) throw new Error(t('books.contrib.badCover'));
    const next = await actions.saveDraft(item?.id ?? null, item?.revision ?? null, changeSet);
    setItem(next);
    setSaved(fingerprint);
    return next;
  }
  async function save() {
    setBusy(true);
    try {
      await persist();
      toast(t(item?.status === 'PENDING' ? 'books.edit.savedPending' : 'books.edit.saved'));
    } catch (failure) {
      toast(
        failure instanceof ApiError ? describe(failure) : String((failure as Error).message),
        'error',
      );
      if (failure instanceof ApiError && failure.status === 409) void own.refetch();
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    setBusy(true);
    try {
      const next = await persist();
      if (next && next.status !== 'PENDING')
        setItem(await actions.submitDraft(next.id, next.revision));
      setSubmitting(false);
      toast(t('books.edit.submitted'));
    } catch (failure) {
      toast(
        failure instanceof ApiError ? describe(failure) : String((failure as Error).message),
        'error',
      );
      if (failure instanceof ApiError && failure.status === 409) void own.refetch();
    } finally {
      setBusy(false);
    }
  }
  async function discard() {
    if (
      !(await confirm({
        message: t(item ? 'books.edit.discardConfirm' : 'books.edit.resetConfirm'),
        action: t(item ? 'books.edit.discard' : 'books.edit.reset'),
      }))
    )
      return;
    setBusy(true);
    try {
      if (item) await actions.withdraw(item.id);
      setItem(null);
      setWork(workValues(book!));
      setEditions({});
      setCreated([]);
      setOverride([]);
      setReason('');
      setSaved('');
    } catch (failure) {
      toast(describe(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  const tabs: { id: Tab; icon: typeof Info; label: MessageKey }[] = [
    { id: 'general', icon: FilePen, label: 'books.edit.tab.general' },
    { id: 'details', icon: ListTree, label: 'books.edit.tab.details' },
    { id: 'characters', icon: Users, label: 'books.characters' },
    { id: 'translations', icon: Languages, label: 'books.field.translations' },
    { id: 'editions', icon: BookCopy, label: 'books.editions' },
    { id: 'changes', icon: GitCompare, label: 'books.edit.tab.changes' },
    { id: 'preview', icon: Eye, label: 'books.edit.preview' },
  ];
  const latestRequest = item?.reviews
    .filter((review) => review.verdict === 'REQUEST_CHANGES')
    .at(-1);
  return (
    <div className="container page book-edit">
      <header className="book-edit-head">
        <Link href={bookHref(book)} className="book-edit-back">
          <ArrowLeft size={15} aria-hidden="true" /> {t('books.edit.back')}
        </Link>
        <div className="book-edit-title">
          <span className="book-edit-cover">
            <BookCover src={book.coverUrl} title={book.title} size="S" />
          </span>
          <div>
            <h1>{t('books.edit.title')}</h1>
            <p className="muted">
              {book.title}
              {book.authors.length ? ' · ' + book.authors.join(', ') : ''}
            </p>
          </div>
          <StatusChip item={item} />
        </div>
      </header>
      {item?.status === 'CHANGES_REQUESTED' && (
        <div className="notice edit-notice is-warning">
          <AlertTriangle size={16} aria-hidden="true" />
          <div>
            <strong>{t('books.edit.changesRequested')}</strong>
            {latestRequest && (
              <p>
                „{latestRequest.comment}“ – {latestRequest.reviewer.displayName}
              </p>
            )}
          </div>
        </div>
      )}
      {item?.status === 'PENDING' && (
        <div className="notice edit-notice">
          <Info size={16} aria-hidden="true" />
          <div>
            <strong>{t('books.edit.inReview')}</strong>
            <p>{t('books.edit.inReviewText')}</p>
          </div>
          <Link href={'/books/proposals/' + item.id} className="text-link small">
            {t('books.edit.openReview')}
          </Link>
        </div>
      )}
      <div className="book-edit-layout">
        <nav className="book-edit-nav" aria-label={t('books.edit.title')}>
          {tabs.map((entry) => {
            const Icon = entry.icon;
            const number = entry.id === 'changes' ? count : tabCount(entry.id);
            return (
              <button
                key={entry.id}
                type="button"
                aria-current={tab === entry.id ? 'page' : undefined}
                onClick={() => setTab(entry.id)}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{t(entry.label)}</span>
                {number > 0 && <span className="count">{number}</span>}
              </button>
            );
          })}
          <p className="field-hint book-edit-note">{t('books.edit.privateNote')}</p>
        </nav>
        <div className="book-edit-main panel">
          {tab === 'general' && (
            <div className="edit-grid">
              <Field {...fieldProps('title', 'books.field.title', { wide: true })}>
                <input
                  id="edit-title"
                  maxLength={500}
                  value={work.title}
                  onChange={(event) => set('title', event.target.value)}
                />
              </Field>
              <Field {...fieldProps('subtitle', 'books.field.subtitle', { wide: true })}>
                <input
                  id="edit-subtitle"
                  maxLength={500}
                  value={work.subtitle ?? ''}
                  onChange={(event) => set('subtitle', event.target.value || null)}
                />
              </Field>
              <Field {...fieldProps('authors', 'books.field.authors')}>
                <ItemListField
                  id="edit-authors"
                  label={t('books.field.authors')}
                  items={work.authors}
                  onChange={(next) => set('authors', next)}
                  max={20}
                  maxLength={200}
                  placeholder={t('books.items.authorPlaceholder')}
                />
              </Field>
              <Field {...fieldProps('firstPublishedYear', 'books.field.firstPublishedYear')}>
                <input
                  id="edit-firstPublishedYear"
                  type="number"
                  min={1}
                  max={3000}
                  value={work.firstPublishedYear ?? ''}
                  onChange={(event) =>
                    set(
                      'firstPublishedYear',
                      event.target.value ? Number(event.target.value) : null,
                    )
                  }
                />
              </Field>
              <Field {...fieldProps('series', 'books.field.series', { wide: true })}>
                <div className="edit-series">
                  <input
                    id="edit-series"
                    maxLength={200}
                    value={work.series?.name ?? ''}
                    placeholder={t('books.contrib.seriesHint')}
                    onChange={(event) =>
                      set(
                        'series',
                        event.target.value
                          ? { name: event.target.value, position: work.series?.position ?? null }
                          : null,
                      )
                    }
                  />
                  <input
                    aria-label={t('books.field.seriesPosition')}
                    placeholder={t('books.field.seriesPosition')}
                    maxLength={16}
                    disabled={!work.series}
                    value={work.series?.position ?? ''}
                    onChange={(event) =>
                      work.series &&
                      set('series', { ...work.series, position: event.target.value || null })
                    }
                  />
                </div>
              </Field>
              <Field
                {...fieldProps('description', 'books.field.description', {
                  wide: true,
                  hint: t('books.contrib.descriptionHint'),
                })}
              >
                <textarea
                  id="edit-description"
                  rows={10}
                  maxLength={20000}
                  value={work.description}
                  onChange={(event) => set('description', event.target.value)}
                />
              </Field>
            </div>
          )}
          {tab === 'details' && (
            <div className="edit-grid">
              <Field {...fieldProps('originalTitle', 'books.field.originalTitle')}>
                <input
                  id="edit-originalTitle"
                  maxLength={500}
                  value={work.originalTitle ?? ''}
                  onChange={(event) => set('originalTitle', event.target.value || null)}
                />
              </Field>
              <Field {...fieldProps('originalLanguage', 'books.field.originalLanguage')}>
                <Select
                  id="edit-originalLanguage"
                  value={work.originalLanguage ?? ''}
                  onValueChange={(next) => set('originalLanguage', next || null)}
                  options={[
                    { value: '', label: t('books.contrib.unknown') },
                    ...languages.map((code) => ({
                      value: code,
                      label: bookLanguage(code, intlLocales[locale]) ?? code,
                    })),
                  ]}
                />
              </Field>
              <Field {...fieldProps('audience', 'books.field.audience')}>
                <Select
                  id="edit-audience"
                  value={work.audience ?? ''}
                  onValueChange={(next) =>
                    set('audience', (next || null) as WorkValues['audience'])
                  }
                  options={[
                    { value: '', label: t('books.contrib.unknown') },
                    ...audiences.map((audience) => ({
                      value: audience,
                      label: t(('books.audience.' + audience) as MessageKey),
                    })),
                  ]}
                />
              </Field>
              <Field {...fieldProps('subjects', 'books.field.subjects', { wide: true })}>
                <ItemListField
                  id="edit-subjects"
                  label={t('books.field.subjects')}
                  items={work.subjects}
                  onChange={(next) => set('subjects', next)}
                  max={40}
                  maxLength={100}
                  suggestions={subjectSuggestions(t)}
                />
              </Field>
              <Field
                {...fieldProps('contentWarnings', 'books.field.contentWarnings', {
                  wide: true,
                  hint: t('books.edit.warningsHint'),
                })}
              >
                <ItemListField
                  id="edit-contentWarnings"
                  label={t('books.field.contentWarnings')}
                  items={work.contentWarnings}
                  onChange={(next) => set('contentWarnings', next)}
                  max={30}
                  maxLength={100}
                  suggestions={warningSuggestions(t)}
                />
              </Field>
              <Field
                {...fieldProps('awards', 'books.field.awards', {
                  wide: true,
                  hint: t('books.edit.awardsHint'),
                })}
              >
                <ItemListField
                  id="edit-awards"
                  label={t('books.field.awards')}
                  items={work.awards}
                  onChange={(next) => set('awards', next)}
                  max={30}
                  maxLength={200}
                  placeholder={t('books.edit.awardsHint')}
                />
              </Field>
              <Field
                {...fieldProps('coverUrl', 'books.field.coverUrl', {
                  wide: true,
                })}
              >
                <CoverField
                  id="edit-coverUrl"
                  value={work.coverUrl}
                  title={work.title}
                  onChange={(next) => set('coverUrl', next)}
                />
              </Field>
            </div>
          )}
          {tab === 'characters' && (
            <div className="edit-grid">
              <Field
                {...fieldProps('characters', 'books.characters', {
                  wide: true,
                  hint: t('books.edit.charactersHint'),
                })}
              >
                <CharacterEditor
                  value={work.characters}
                  onChange={(next) => set('characters', next)}
                  translations={work.translations}
                  onTranslationsChange={(next) => set('translations', next)}
                  seriesBookId={book.seriesRef || book.series ? book.id : undefined}
                />
              </Field>
            </div>
          )}
          {tab === 'translations' && (
            <div className="edit-grid">
              <Field {...fieldProps('translations', 'books.field.translations', { wide: true })}>
                <TranslationEditor
                  value={work.translations}
                  onChange={(next) => set('translations', next)}
                  original={{
                    title: work.title,
                    subtitle: work.subtitle,
                    series: work.series?.name ?? null,
                    description: work.description,
                    subjects: work.subjects,
                    contentWarnings: work.contentWarnings,
                    awards: work.awards,
                    characters: work.characters,
                  }}
                />
              </Field>
            </div>
          )}
          {tab === 'editions' && (
            <EditionsTab
              book={book}
              editions={editions}
              onChange={(editionId, fields) =>
                setEditions((current) => ({ ...current, [editionId]: fields }))
              }
              created={created}
              onCreated={setCreated}
            />
          )}
          {tab === 'changes' && (
            <section aria-label={t('books.edit.tab.changes')}>
              {rows.length ? (
                <DiffTable rows={rows} />
              ) : (
                <EmptyState icon={GitCompare} title={t('books.edit.noChanges')} compact>
                  <p>{t('books.edit.noChangesText')}</p>
                </EmptyState>
              )}
            </section>
          )}
          {tab === 'preview' && (
            <section aria-label={t('books.edit.preview')}>
              <p className="notice small">
                <Eye size={14} aria-hidden="true" /> {t('books.edit.previewNote')}
                {rows.some((row) => row.blocked) && ' ' + t('books.edit.previewBlocked')}
              </p>
              <BookPreview book={preview.book} changed={preview.changed} />
            </section>
          )}
        </div>
      </div>
      <div className="book-edit-bar" role="region" aria-label={t('books.edit.actions')}>
        <span className="muted small">
          {count ? tp('books.edit.count', count) : t('books.edit.noChanges')}
          {' · '}
          {dirty
            ? t('books.edit.unsaved')
            : item
              ? t('books.edit.allSaved')
              : t('books.edit.notSaved')}
        </span>
        <div className="button-row">
          {(item || count > 0) && (
            <Button variant="danger" onClick={() => void discard()} disabled={busy}>
              <Trash2 size={15} /> {t(item ? 'books.edit.discard' : 'books.edit.resetAll')}
            </Button>
          )}
          <Button
            variant="secondary"
            onClick={() => void save()}
            disabled={busy || (!dirty && !!item) || (!item && !count)}
          >
            {busy ? <Loader2 size={15} className="spin" /> : <Save size={15} />}
            {t('books.edit.saveDraft')}
          </Button>
          {item?.status !== 'PENDING' && (
            <Button onClick={() => setSubmitting(true)} disabled={busy || !count}>
              <Send size={15} /> {t('books.edit.submit')}
            </Button>
          )}
        </div>
      </div>
      {submitting && (
        <Dialog
          open
          onOpenChange={(open) => !open && setSubmitting(false)}
          title={t('books.edit.submitTitle')}
          size="sm"
          closeLabel={t('common.close')}
        >
          <form
            className="goal-form"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <p className="muted">{tp('books.edit.submitText', count)}</p>
            <div className="field">
              <label htmlFor="edit-reason">{t('books.contrib.reason')}</label>
              <textarea
                id="edit-reason"
                rows={3}
                maxLength={2000}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder={t('books.contrib.reasonPlaceholder')}
              />
            </div>
            <p className="field-hint">{t('books.edit.reviewRule')}</p>
            <div className="button-row end">
              <Button type="submit" disabled={busy || reason.trim().length < 5}>
                {busy ? <Loader2 size={15} className="spin" /> : <Send size={15} />}
                {t('books.edit.submit')}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
/** Existing editions (each field resettable) and new ones with ISBNs. */
function EditionsTab({
  book,
  editions,
  onChange,
  created,
  onCreated,
}: {
  book: BookDetail;
  editions: Record<string, EditionValues>;
  onChange: (editionId: string, fields: EditionValues) => void;
  created: NewEdition[];
  onCreated: (value: NewEdition[]) => void;
}) {
  const { t, locale } = useI18n();
  const params = useSearchParams();
  const [open, setOpen] = useState<string | null>(params.get('edition'));
  return (
    <div className="edit-editions">
      {book.editions.map((edition) => {
        const original = editionValues(edition);
        const values = { ...original, ...editions[edition.id] };
        const changedKeys = editionKeys.filter((key) => !same(values[key], original[key]));
        const update = (key: keyof EditionValues, next: unknown) =>
          onChange(edition.id, { ...editions[edition.id], [key]: next });
        const isOpen = open === edition.id;
        return (
          <section
            key={edition.id}
            className={'edit-edition' + (changedKeys.length ? ' is-changed' : '')}
          >
            <button
              type="button"
              className="edit-edition-head"
              aria-expanded={isOpen}
              onClick={() => setOpen(isOpen ? null : edition.id)}
            >
              <span className="edit-edition-cover">
                <BookCover src={edition.coverUrl} title={edition.title} size="S" />
              </span>
              <span>
                <strong>{values.title}</strong>
                <small className="muted">
                  {[
                    bookLanguage(values.language ?? null, intlLocales[locale]),
                    edition.isbns.join(', '),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
              {changedKeys.length > 0 && (
                <span className="edit-changed">
                  {t('books.edit.changedCount', { count: changedKeys.length })}
                </span>
              )}
            </button>
            {isOpen && (
              <div className="edit-grid">
                {editionKeys.map((key) => {
                  const source = edition.fieldSources[key];
                  const props = {
                    id: 'edition-' + edition.id + '-' + key,
                    label: t(
                      ('books.field.' +
                        (key === 'title'
                          ? 'editionTitle'
                          : key === 'description'
                            ? 'editionDescription'
                            : key)) as MessageKey,
                    ),
                    origin: source
                      ? source === 'local'
                        ? t('books.originLocal')
                        : t('books.origin', { source: providerNames[source] })
                      : null,
                    changed: changedKeys.includes(key),
                    onReset: () => update(key, original[key]),
                    wide: key === 'title' || key === 'description' || key === 'coverUrl',
                  };
                  const current = values[key];
                  return (
                    <Field key={key} {...props}>
                      {key === 'language' ? (
                        <Select
                          id={props.id}
                          value={(current as string | null) ?? ''}
                          onValueChange={(next) => update(key, next || null)}
                          options={[
                            { value: '', label: t('books.contrib.unknown') },
                            ...[
                              ...new Set([...languages, ...(current ? [current as string] : [])]),
                            ].map((code) => ({
                              value: code,
                              label: bookLanguage(code, intlLocales[locale]) ?? code,
                            })),
                          ]}
                        />
                      ) : key === 'description' ? (
                        <textarea
                          id={props.id}
                          rows={5}
                          maxLength={20000}
                          value={(current as string) ?? ''}
                          onChange={(event) => update(key, event.target.value)}
                        />
                      ) : key === 'publishers' ? (
                        <ItemListField
                          id={props.id}
                          label={t('books.field.publishers')}
                          items={(current as string[]) ?? []}
                          onChange={(next) => update(key, next)}
                          max={10}
                          maxLength={200}
                        />
                      ) : key === 'coverUrl' ? (
                        <CoverField
                          id={props.id}
                          value={(current as string | null) ?? null}
                          title={values.title ?? ''}
                          onChange={(next) => update(key, next)}
                        />
                      ) : key === 'pageCount' ? (
                        <input
                          id={props.id}
                          type="number"
                          min={1}
                          max={100000}
                          value={(current as number | null) ?? ''}
                          onChange={(event) =>
                            update(key, event.target.value ? Number(event.target.value) : null)
                          }
                        />
                      ) : (
                        <input
                          id={props.id}
                          maxLength={500}
                          value={(current as string | null) ?? ''}
                          onChange={(event) =>
                            update(key, event.target.value || (key === 'title' ? '' : null))
                          }
                        />
                      )}
                    </Field>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
      {created.map((value, index) => {
        const update = (patch: Partial<NewEdition>) =>
          onCreated(
            created.map((item, position) => (position === index ? { ...item, ...patch } : item)),
          );
        const setField = (key: keyof BookEditionFields, next: unknown) =>
          update({ fields: { ...value.fields, [key]: next } });
        const bad = splitList(value.isbns).some((isbn) => !canonicalIsbn(isbn));
        return (
          <section key={index} className="edit-edition is-new is-changed">
            <div className="edit-edition-head">
              <strong>{t('books.edit.newEdition')}</strong>
              <button
                type="button"
                className="text-button small is-danger"
                onClick={() => onCreated(created.filter((_, position) => position !== index))}
              >
                <Trash2 size={13} aria-hidden="true" /> {t('common.remove')}
              </button>
            </div>
            <div className="edit-grid">
              <div className="edit-field is-wide">
                <label htmlFor={'new-title-' + index}>{t('books.field.editionTitle')}</label>
                <input
                  id={'new-title-' + index}
                  maxLength={500}
                  value={value.fields.title}
                  onChange={(event) => setField('title', event.target.value)}
                />
              </div>
              <div className="edit-field">
                <span className="field-label">{t('books.field.isbns')}</span>
                <ItemListField
                  id={'new-isbns-' + index}
                  label={t('books.field.isbns')}
                  items={splitList(value.isbns)}
                  onChange={(next) => update({ isbns: next.join(', ') })}
                  max={20}
                  maxLength={20}
                  placeholder="978-3-…"
                  normalize={(item) => canonicalIsbn(item) ?? item}
                  validate={(item) => (canonicalIsbn(item) ? null : t('books.contrib.badIsbn'))}
                />
                {bad && <p className="form-error">{t('books.contrib.badIsbn')}</p>}
              </div>
              <div className="edit-field">
                <label htmlFor={'new-language-' + index}>{t('books.field.language')}</label>
                <Select
                  id={'new-language-' + index}
                  value={value.fields.language ?? ''}
                  onValueChange={(next) => setField('language', next || null)}
                  options={[
                    { value: '', label: t('books.contrib.unknown') },
                    ...languages.map((code) => ({
                      value: code,
                      label: bookLanguage(code, intlLocales[locale]) ?? code,
                    })),
                  ]}
                />
              </div>
              <div className="edit-field">
                <label htmlFor={'new-pages-' + index}>{t('books.field.pageCount')}</label>
                <input
                  id={'new-pages-' + index}
                  type="number"
                  min={1}
                  max={100000}
                  value={value.fields.pageCount ?? ''}
                  onChange={(event) =>
                    setField('pageCount', event.target.value ? Number(event.target.value) : null)
                  }
                />
              </div>
              <div className="edit-field">
                <span className="field-label">{t('books.field.publishers')}</span>
                <ItemListField
                  id={'new-publishers-' + index}
                  label={t('books.field.publishers')}
                  items={value.fields.publishers}
                  onChange={(next) => setField('publishers', next)}
                  max={10}
                  maxLength={200}
                />
              </div>
              <div className="edit-field">
                <label htmlFor={'new-date-' + index}>{t('books.field.publishDate')}</label>
                <input
                  id={'new-date-' + index}
                  maxLength={80}
                  value={value.fields.publishDate ?? ''}
                  onChange={(event) => setField('publishDate', event.target.value || null)}
                />
              </div>
            </div>
          </section>
        );
      })}
      <Button
        variant="secondary"
        onClick={() => onCreated([...created, emptyNewEdition(book.title)])}
        disabled={created.length >= 10}
      >
        <Plus size={15} /> {t('books.contrib.kind.ADD_EDITION')}
      </Button>
    </div>
  );
}
