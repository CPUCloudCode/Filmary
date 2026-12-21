'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import {
  ArrowRight,
  FilePen,
  GitPullRequestArrow,
  Loader2,
  Eye,
  Pencil,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { Button, Dialog, Select } from '@taleshelf/ui';
import {
  canonicalIsbn,
  isBookCoverUrl,
  proposalBookId,
  type BookCharacter,
  type BookContributionInput,
  type BookContributionItem,
  type BookDetail,
  type BookEdition,
  type BookEditionFields,
  type BookTranslation,
  type BookTranslations,
  type BookWorkFields,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { bookLanguage, splitList, useBookActions } from '../../../lib/books';
import { useI18n, type MessageKey } from '../../../i18n';
import { intlLocales } from '../../../i18n/core';
import { useSession } from '../../shell/providers';
import {
  CharacterEditor,
  CoverField,
  ItemListField,
  TranslationEditor,
  cleanTranslations,
  SpoilerText,
} from './book-fields';
import { EmptyState, ErrorState, LoginPrompt, PageHeader } from '../../shared/feedback/states';
import { useToast } from '../../shared/feedback/toast';
import { SourceProposalFields } from '../../catalog/media-sources';
import { mediaHref } from '../../../lib/links';

type Page<T> = { items: T[]; nextPage: number | null };
export type ContributionTarget =
  | { kind: 'CREATE' }
  | { kind: 'EDIT_WORK'; book: BookDetail }
  | { kind: 'ADD_EDITION'; book: BookDetail }
  | { kind: 'EDIT_EDITION'; book: BookDetail; edition: BookEdition };
/**
 * propose: a new proposal (save as draft or submit); draft: continue an own draft. Moderators
 * no longer rewrite proposals – they request changes on the review page instead.
 */
export type ProposalMode = { type: 'propose' } | { type: 'draft'; item: BookContributionItem };

const languages = ['ger', 'eng', 'fre', 'spa', 'ita', 'dut', 'por', 'pol', 'swe', 'jpn'];
type WorkForm = {
  title: string;
  subtitle: string;
  authors: string;
  description: string;
  subjects: string;
  year: string;
  seriesName: string;
  seriesPosition: string;
  coverUrl: string;
  characters: BookCharacter[];
  translations: BookTranslations;
};
type EditionForm = {
  title: string;
  subtitle: string;
  description: string;
  language: string;
  publishers: string;
  publishDate: string;
  pageCount: string;
  format: string;
  isbns: string;
  coverUrl: string;
};
function workForm(value: Partial<BookWorkFields> = {}): WorkForm {
  return {
    title: value.title ?? '',
    subtitle: value.subtitle ?? '',
    authors: value.authors?.join('\n') ?? '',
    description: value.description ?? '',
    subjects: value.subjects?.join(', ') ?? '',
    year: value.firstPublishedYear ? String(value.firstPublishedYear) : '',
    seriesName: value.series?.name ?? '',
    seriesPosition: value.series?.position ?? '',
    coverUrl: value.coverUrl ?? '',
    characters: value.characters ?? [],
    translations: value.translations ?? {},
  };
}
function editionForm(value: Partial<BookEditionFields> = {}, isbns: string[] = []): EditionForm {
  return {
    title: value.title ?? '',
    subtitle: value.subtitle ?? '',
    description: value.description ?? '',
    language: value.language ?? '',
    publishers: value.publishers?.join(', ') ?? '',
    publishDate: value.publishDate ?? '',
    pageCount: value.pageCount ? String(value.pageCount) : '',
    format: value.format ?? '',
    isbns: isbns.join(', '),
    coverUrl: value.coverUrl ?? '',
  };
}
function workFields(form: WorkForm, coverId: number | null): BookWorkFields {
  const series = form.seriesName.trim();
  return {
    title: form.title.trim(),
    subtitle: form.subtitle.trim() || null,
    description: form.description.trim(),
    authors: splitList(form.authors.replace(/,/g, '\n')),
    subjects: splitList(form.subjects),
    firstPublishedYear: form.year ? Number(form.year) : null,
    series: series ? { name: series, position: form.seriesPosition.trim() || null } : null,
    characters: form.characters
      .map((item) => ({ ...item, name: item.name.trim(), description: item.description.trim() }))
      .filter((item) => item.name),
    // Empty translations are dropped, so an untouched language never shows up as a change.
    translations: cleanTranslations(form.translations),
    // Extra fields are edited on the book edit page; the dialog leaves them alone.
    originalTitle: null,
    originalLanguage: null,
    audience: null,
    contentWarnings: [],
    awards: [],
    coverId,
    coverUrl: form.coverUrl.trim() || null,
  };
}
function editionFields(form: EditionForm, coverId: number | null): BookEditionFields {
  return {
    title: form.title.trim(),
    subtitle: form.subtitle.trim() || null,
    description: form.description.trim(),
    language: form.language || null,
    publishers: splitList(form.publishers),
    publishDate: form.publishDate.trim() || null,
    pageCount: form.pageCount ? Number(form.pageCount) : null,
    format: form.format.trim() || null,
    coverId,
    coverUrl: form.coverUrl.trim() || null,
  };
}
/** Only changed fields go into an edit proposal, so moderators see exactly what differs. */
function changed<T extends object>(next: T, previous: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(next).filter(
      ([key, value]) => JSON.stringify(value) !== JSON.stringify(previous[key as keyof T]),
    ),
  ) as Partial<T>;
}
function WorkFieldset({
  value,
  onChange,
  seriesBookId,
}: {
  value: WorkForm;
  onChange: Dispatch<SetStateAction<WorkForm>>;
  seriesBookId?: string;
}) {
  const { t } = useI18n();
  const set = (key: keyof WorkForm) => (event: { target: { value: string } }) =>
    onChange({ ...value, [key]: event.target.value });
  return (
    <div className="contribution-grid">
      <div className="field contribution-wide">
        <label htmlFor="contrib-title">{t('books.field.title')}</label>
        <input id="contrib-title" maxLength={500} value={value.title} onChange={set('title')} />
      </div>
      <div className="field contribution-wide">
        <label htmlFor="contrib-subtitle">{t('books.field.subtitle')}</label>
        <input
          id="contrib-subtitle"
          maxLength={500}
          value={value.subtitle}
          onChange={set('subtitle')}
        />
      </div>
      <div className="field">
        <span className="field-label">{t('books.field.authors')}</span>
        <ItemListField
          id="contrib-authors"
          label={t('books.field.authors')}
          items={splitList(value.authors.replace(/,/g, '\n'))}
          onChange={(items) => onChange({ ...value, authors: items.join('\n') })}
          max={20}
          maxLength={200}
        />
      </div>
      <div className="field">
        <label htmlFor="contrib-year">{t('books.field.firstPublishedYear')}</label>
        <input
          id="contrib-year"
          type="number"
          inputMode="numeric"
          min={1}
          max={3000}
          value={value.year}
          onChange={set('year')}
        />
      </div>
      <div className="field">
        <label htmlFor="contrib-series">{t('books.field.series')}</label>
        <input
          id="contrib-series"
          maxLength={200}
          value={value.seriesName}
          onChange={set('seriesName')}
          placeholder={t('books.contrib.seriesHint')}
        />
      </div>
      <div className="field">
        <label htmlFor="contrib-position">{t('books.field.seriesPosition')}</label>
        <input
          id="contrib-position"
          maxLength={16}
          value={value.seriesPosition}
          onChange={set('seriesPosition')}
          placeholder="1"
          disabled={!value.seriesName.trim()}
        />
      </div>
      <div className="field contribution-wide">
        <span className="field-label">{t('books.field.subjects')}</span>
        <ItemListField
          id="contrib-subjects"
          label={t('books.field.subjects')}
          items={splitList(value.subjects)}
          onChange={(items) => onChange({ ...value, subjects: items.join('\n') })}
          max={40}
          maxLength={100}
        />
      </div>
      <div className="field contribution-wide">
        <label htmlFor="contrib-description">{t('books.field.description')}</label>
        <textarea
          id="contrib-description"
          rows={5}
          maxLength={20000}
          value={value.description}
          onChange={set('description')}
          placeholder={t('books.contrib.descriptionHint')}
        />
      </div>
      <div className="field contribution-wide">
        <span className="field-label">{t('books.field.coverUrl')}</span>
        <CoverField
          id="contrib-cover"
          value={value.coverUrl || null}
          title={value.title}
          onChange={(coverUrl) => onChange({ ...value, coverUrl: coverUrl ?? '' })}
        />
      </div>
      <fieldset className="field contribution-wide">
        <legend className="field-label">{t('books.characters')}</legend>
        <CharacterEditor
          value={value.characters}
          onChange={(characters) => onChange((current) => ({ ...current, characters }))}
          translations={value.translations}
          onTranslationsChange={(translations) =>
            onChange((current) => ({ ...current, translations }))
          }
          seriesBookId={seriesBookId}
        />
      </fieldset>
      <fieldset className="field contribution-wide">
        <legend className="field-label">{t('books.field.translations')}</legend>
        <TranslationEditor
          value={value.translations}
          onChange={(translations) => onChange({ ...value, translations })}
          original={{
            title: value.title,
            subtitle: value.subtitle || null,
            series: value.seriesName || null,
            description: value.description,
            subjects: splitList(value.subjects),
            contentWarnings: [],
            awards: [],
            characters: value.characters,
          }}
        />
      </fieldset>
    </div>
  );
}
function EditionFieldset({
  value,
  onChange,
  isbns,
}: {
  value: EditionForm;
  onChange: (v: EditionForm) => void;
  isbns: boolean;
}) {
  const { t, locale } = useI18n();
  const set = (key: keyof EditionForm) => (event: { target: { value: string } }) =>
    onChange({ ...value, [key]: event.target.value });
  return (
    <div className="contribution-grid">
      <div className="field contribution-wide">
        <label htmlFor="contrib-edition-title">{t('books.field.editionTitle')}</label>
        <input
          id="contrib-edition-title"
          maxLength={500}
          value={value.title}
          onChange={set('title')}
        />
      </div>
      <div className="field contribution-wide">
        <label htmlFor="contrib-edition-subtitle">{t('books.field.subtitle')}</label>
        <input
          id="contrib-edition-subtitle"
          maxLength={500}
          value={value.subtitle}
          onChange={set('subtitle')}
        />
      </div>
      <div className="field">
        <label htmlFor="contrib-language">{t('books.field.language')}</label>
        <Select
          id="contrib-language"
          value={value.language}
          onValueChange={(language) => onChange({ ...value, language })}
          options={[
            { value: '', label: t('books.contrib.unknown') },
            ...[...new Set([...languages, ...(value.language ? [value.language] : [])])].map(
              (code) => ({ value: code, label: bookLanguage(code, intlLocales[locale]) ?? code }),
            ),
          ]}
        />
      </div>
      <div className="field">
        <label htmlFor="contrib-pages">{t('books.field.pageCount')}</label>
        <input
          id="contrib-pages"
          type="number"
          inputMode="numeric"
          min={1}
          max={100000}
          value={value.pageCount}
          onChange={set('pageCount')}
        />
      </div>
      <div className="field">
        <span className="field-label">{t('books.field.publishers')}</span>
        <ItemListField
          id="contrib-publishers"
          label={t('books.field.publishers')}
          items={splitList(value.publishers)}
          onChange={(items) => onChange({ ...value, publishers: items.join('\n') })}
          max={10}
          maxLength={200}
        />
      </div>
      <div className="field">
        <label htmlFor="contrib-date">{t('books.field.publishDate')}</label>
        <input
          id="contrib-date"
          maxLength={80}
          value={value.publishDate}
          onChange={set('publishDate')}
          placeholder="2003"
        />
      </div>
      <div className="field">
        <label htmlFor="contrib-format">{t('books.field.format')}</label>
        <input
          id="contrib-format"
          maxLength={100}
          value={value.format}
          onChange={set('format')}
          placeholder={t('books.contrib.formatHint')}
        />
      </div>
      {isbns && (
        <div className="field">
          <span className="field-label">{t('books.field.isbns')}</span>
          <ItemListField
            id="contrib-isbns"
            label={t('books.field.isbns')}
            items={splitList(value.isbns)}
            onChange={(items) => onChange({ ...value, isbns: items.join('\n') })}
            max={20}
            maxLength={20}
            placeholder="978-3-551-55167-2"
            normalize={(item) => canonicalIsbn(item) ?? item}
            validate={(item) => (canonicalIsbn(item) ? null : t('books.contrib.badIsbn'))}
          />
        </div>
      )}
      <div className="field contribution-wide">
        <label htmlFor="contrib-edition-description">{t('books.field.editionDescription')}</label>
        <textarea
          id="contrib-edition-description"
          rows={4}
          maxLength={20000}
          value={value.description}
          onChange={set('description')}
          placeholder={t('books.contrib.editionDescriptionHint')}
        />
      </div>
      <div className="field contribution-wide">
        <span className="field-label">{t('books.field.coverUrl')}</span>
        <CoverField
          id="contrib-edition-cover"
          value={value.coverUrl || null}
          title={value.title}
          onChange={(coverUrl) => onChange({ ...value, coverUrl: coverUrl ?? '' })}
        />
      </div>
    </div>
  );
}
/** Form values a dialog starts with: the proposal (draft/moderation) over the current values. */
function initial(target: ContributionTarget, payload: BookContributionInput | null) {
  const book = target.kind === 'CREATE' ? undefined : target.book;
  const edition = target.kind === 'EDIT_EDITION' ? target.edition : undefined;
  let work = workForm(book);
  let editionValue = editionForm(
    edition ?? (target.kind === 'ADD_EDITION' ? { title: book?.title } : {}),
    edition?.isbns,
  );
  let withEdition = false;
  if (payload?.kind === 'CREATE') {
    work = workForm(payload.fields);
    if (payload.edition) {
      withEdition = true;
      editionValue = editionForm(payload.edition.fields, payload.edition.isbns);
    }
  } else if (payload?.kind === 'EDIT_WORK') work = workForm({ ...book, ...payload.fields });
  else if (payload?.kind === 'EDIT_EDITION')
    editionValue = editionForm({ ...edition, ...payload.fields }, edition?.isbns);
  else if (payload?.kind === 'ADD_EDITION')
    editionValue = editionForm(payload.fields, payload.isbns);
  return { work, editionValue, withEdition, reason: payload?.reason ?? '' };
}
export function ContributionDialog({
  target,
  mode = { type: 'propose' },
  onClose,
}: {
  target: ContributionTarget;
  mode?: ProposalMode;
  onClose: () => void;
}) {
  const { t, error: describe } = useI18n();
  const actions = useBookActions();
  const toast = useToast();
  const book = target.kind === 'CREATE' ? undefined : target.book;
  const edition = target.kind === 'EDIT_EDITION' ? target.edition : undefined;
  const original = mode.type === 'propose' ? null : mode.item.payload;
  const [start] = useState(() => initial(target, original));
  const [work, setWork] = useState(start.work);
  const [draft, setDraft] = useState(mode.type === 'draft' ? mode.item : null);
  const [editionValue, setEditionValue] = useState(start.editionValue);
  const [withEdition, setWithEdition] = useState(start.withEdition);
  const [reason, setReason] = useState(start.reason);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  function isbnList() {
    const raw = splitList(editionValue.isbns);
    const parsed = raw.map((value) => canonicalIsbn(value));
    return parsed.every(Boolean) ? [...new Set(parsed as string[])] : null;
  }
  function build(): BookContributionInput | string {
    const why = reason.trim();
    if (why.length < 5) return t('books.contrib.reasonShort');
    for (const url of [work.coverUrl, editionValue.coverUrl])
      if (url.trim() && !isBookCoverUrl(url.trim())) return t('books.contrib.badCover');
    if (target.kind === 'CREATE' || target.kind === 'EDIT_WORK') {
      const fields = workFields(work, book?.coverId ?? null);
      if (!fields.title) return t('books.contrib.titleRequired');
      if (target.kind === 'EDIT_WORK') {
        const diff = changed(fields, workFields(workForm(book), book!.coverId));
        if (!Object.keys(diff).length) return t('books.contrib.noChange');
        return {
          kind: 'EDIT_WORK',
          bookId: book!.id,
          baseRevision: book!.revision,
          fields: diff,
          reason: why,
        };
      }
      if (!withEdition) return { kind: 'CREATE', fields, reason: why };
      const isbns = isbnList();
      if (!isbns) return t('books.contrib.badIsbn');
      const first = editionFields(editionValue, null);
      if (!first.title) return t('books.contrib.titleRequired');
      return { kind: 'CREATE', fields, edition: { fields: first, isbns }, reason: why };
    }
    const fields = editionFields(editionValue, edition?.coverId ?? null);
    if (!fields.title) return t('books.contrib.titleRequired');
    if (target.kind === 'EDIT_EDITION') {
      const diff = changed(fields, editionFields(editionForm(edition), edition!.coverId));
      if (!Object.keys(diff).length) return t('books.contrib.noChange');
      return {
        kind: 'EDIT_EDITION',
        bookId: book!.id,
        editionId: edition!.id,
        baseRevision: edition!.revision,
        fields: diff,
        reason: why,
      };
    }
    const isbns = isbnList();
    if (!isbns) return t('books.contrib.badIsbn');
    return {
      kind: 'ADD_EDITION',
      bookId: book!.id,
      baseRevision: book!.revision,
      fields,
      isbns,
      reason: why,
    };
  }
  async function run(action: 'draft' | 'submit') {
    const value = build();
    if (typeof value === 'string') {
      setProblem(value);
      return;
    }
    setBusy(true);
    setProblem('');
    try {
      if (action === 'draft') {
        await actions.saveDraft(draft?.id ?? null, draft?.revision ?? null, value);
        toast(t('books.contrib.draftSaved'));
      } else if (draft) {
        const saved = await actions.saveDraft(draft.id, draft.revision, value);
        setDraft(saved);
        await actions.submitDraft(saved.id, saved.revision);
        toast(t('books.contrib.sent'));
      } else {
        await actions.propose(value);
        toast(t('books.contrib.sent'));
      }
      onClose();
    } catch (failure) {
      setProblem(describe(failure));
    } finally {
      setBusy(false);
    }
  }
  const showWork = target.kind === 'CREATE' || target.kind === 'EDIT_WORK';
  const showEdition = !showWork || withEdition;
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t(('books.contrib.kind.' + target.kind) as MessageKey)}
      description={book ? book.title : t('books.contrib.createIntro')}
      size="lg"
      dismissible={!busy}
      closeLabel={t('common.close')}
    >
      <form
        className="contribution-form"
        onSubmit={(event) => {
          event.preventDefault();
          void run('submit');
        }}
      >
        <p className="notice small">{t('books.contrib.reviewNotice')}</p>
        {showWork && (
          <WorkFieldset
            value={work}
            onChange={setWork}
            seriesBookId={book?.seriesRef || book?.series ? book.id : undefined}
          />
        )}
        {target.kind === 'CREATE' && (
          <label className="check-row">
            <input
              type="checkbox"
              checked={withEdition}
              onChange={(event) => setWithEdition(event.target.checked)}
            />
            {t('books.contrib.withEdition')}
          </label>
        )}
        {showEdition && (
          <EditionFieldset
            value={editionValue}
            onChange={setEditionValue}
            isbns={target.kind !== 'EDIT_EDITION'}
          />
        )}
        <div className="field">
          <label htmlFor="contrib-reason">{t('books.contrib.reason')}</label>
          <textarea
            id="contrib-reason"
            rows={2}
            maxLength={2000}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder={t('books.contrib.reasonPlaceholder')}
            required
          />
        </div>
        {problem && (
          <p className="form-error" role="alert">
            {problem}
          </p>
        )}
        <div className="button-row end">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => void run('draft')}>
            <FilePen size={15} /> {t('books.contrib.saveDraft')}
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? <Loader2 size={15} className="spin" /> : <Send size={15} />}
            {t('books.contrib.submit')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
/** Loads the affected book for a draft, then opens the dialog. */
export function ProposalEditor({
  item,
  mode,
  onClose,
}: {
  item: BookContributionItem;
  mode: Exclude<ProposalMode, { type: 'propose' }>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const payload = item.payload;
  const bookId = proposalBookId(payload);
  const query = useQuery({
    queryKey: ['book', bookId, 1],
    enabled: !!bookId,
    queryFn: () => api<BookDetail>('/books/' + bookId),
  });
  if (payload.kind === 'CREATE')
    return <ContributionDialog target={{ kind: 'CREATE' }} mode={mode} onClose={onClose} />;
  // Change sets are edited on /books/<id>/edit; author edits, restores and sources have no drafts.
  if (
    payload.kind === 'EDIT_BOOK' ||
    payload.kind === 'EDIT_AUTHOR' ||
    payload.kind === 'RESTORE' ||
    payload.kind === 'MEDIA_SOURCE'
  )
    return null;
  const missingEdition =
    !!query.data &&
    payload.kind === 'EDIT_EDITION' &&
    !query.data.editions.some((edition) => edition.id === payload.editionId);
  if (query.error || missingEdition)
    return (
      <Dialog
        open
        onOpenChange={(open) => !open && onClose()}
        title={t('books.notFound')}
        closeLabel={t('common.close')}
      >
        {query.error ? (
          <ErrorState error={query.error} />
        ) : (
          <p>{t('books.contrib.editionMissing')}</p>
        )}
      </Dialog>
    );
  if (!query.data) return null;
  const book = query.data;
  const target: ContributionTarget =
    payload.kind === 'EDIT_EDITION'
      ? {
          kind: 'EDIT_EDITION',
          book,
          edition: book.editions.find((edition) => edition.id === payload.editionId)!,
        }
      : { kind: payload.kind, book };
  return <ContributionDialog target={target} mode={mode} onClose={onClose} />;
}
/** Readable value of a proposed field; characters and series get their own wording. */
/** Book translations (title, subjects, characters …) and author translations (bio only). */
type TranslationShape = Partial<BookTranslation> & { bio?: string };
export function useShow() {
  const { t, locale } = useI18n();
  return (key: string, value: unknown): React.ReactNode => {
    if (
      value === null ||
      value === undefined ||
      value === '' ||
      (Array.isArray(value) && !value.length)
    )
      return '–';
    if (key === 'characters' && Array.isArray(value))
      return (
        <ul className="diff-characters">
          {(value as BookCharacter[]).map((item) => (
            <li key={item.name} className={item.image ? 'has-image' : undefined}>
              {item.image && (
                // Pictures are shown in full size on request so moderation can check them.
                <a
                  href={item.image}
                  target="_blank"
                  rel="noreferrer"
                  className="diff-character-image"
                  title={t('books.pr.openImage')}
                >
                  <img src={item.image} alt={t('books.char.imageOf', { name: item.name })} />
                </a>
              )}
              <span>
                <strong>{item.name}</strong>
                {item.role && ' · ' + t(('books.charRole.' + item.role) as MessageKey)}
                {item.spoiler && ' (' + t('books.char.spoilerChip') + ')'}
                {item.description && (
                  <>
                    {' '}
                    – <SpoilerText text={item.description} />
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      );
    if (key === 'series' && typeof value === 'object') {
      const series = value as { name: string; position: string | null };
      return series.position
        ? t('books.seriesPart', { series: series.name, position: series.position })
        : series.name;
    }
    if (key === 'translations' && typeof value === 'object') {
      if (!Object.keys(value as object).length) return '–';
      const names = new Intl.DisplayNames([intlLocales[locale]], { type: 'language' });
      return (
        <ul className="diff-translations">
          {Object.entries(value as Record<string, TranslationShape | null>).map(
            ([language, item]) =>
              item ? (
                <li key={language}>
                  <span className="chip character-language-chip">
                    {names.of(language) ?? language}
                  </span>
                  <div lang={language} className="diff-translation-text">
                    {(
                      [
                        ['title', item.title],
                        ['subtitle', item.subtitle],
                        ['series', item.series],
                        ['description', item.description],
                        ['bio', item.bio],
                        ['subjects', item.subjects?.join(', ')],
                        ['contentWarnings', item.contentWarnings?.join(', ')],
                        ['awards', item.awards?.join(', ')],
                      ] as const
                    ).map(([field, text]) =>
                      text?.trim() ? (
                        <p key={field}>
                          <strong>{t(('books.field.' + field) as MessageKey)}</strong>
                          {' · '}
                          {text}
                        </p>
                      ) : null,
                    )}
                    {!!item.characters?.length && (
                      <ul
                        className="diff-translation-characters"
                        aria-label={t('books.characters')}
                      >
                        {item.characters.map((row) => (
                          <li key={row.name}>
                            <strong>{row.translatedName || row.name}</strong>
                            {row.translatedName && row.translatedName !== row.name && (
                              <span className="muted"> · {row.name}</span>
                            )}
                            {row.description && (
                              <p>
                                <SpoilerText text={row.description} />
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </li>
              ) : null,
          )}
        </ul>
      );
    }
    if (
      (key === 'coverUrl' || key === 'photoUrl') &&
      typeof value === 'string' &&
      isBookCoverUrl(value)
    )
      return (
        <a href={value} target="_blank" rel="noreferrer" title={t('books.pr.openImage')}>
          <img className="proposal-cover" src={value} alt="" loading="lazy" />
        </a>
      );
    if (Array.isArray(value)) return value.join(', ');
    return String(value);
  };
}
/** Proposed values; for edits with the current catalog value next to it (before → after). */
export function ProposalFields({
  item,
  payload = item.payload,
}: {
  item: BookContributionItem;
  payload?: BookContributionInput;
}) {
  const { t } = useI18n();
  const show = useShow();
  const groups: { title?: MessageKey; fields: Record<string, unknown> }[] =
    payload.kind === 'CREATE'
      ? [
          { fields: payload.fields },
          ...(payload.edition
            ? [
                {
                  title: 'books.contrib.firstEdition' as MessageKey,
                  fields: { ...payload.edition.fields, isbns: payload.edition.isbns },
                },
              ]
            : []),
        ]
      : payload.kind === 'ADD_EDITION'
        ? [{ fields: { ...payload.fields, isbns: payload.isbns } }]
        : payload.kind === 'EDIT_BOOK'
          ? [
              { fields: payload.work },
              ...payload.editions.map((change) => ({
                title: 'books.editions' as MessageKey,
                fields: change.fields,
              })),
              ...payload.newEditions.map((created) => ({
                title: 'books.edit.newEdition' as MessageKey,
                fields: { ...created.fields, isbns: created.isbns },
              })),
            ].filter((group) => Object.keys(group.fields).length)
          : payload.kind === 'RESTORE' || payload.kind === 'MEDIA_SOURCE'
            ? []
            : [{ fields: payload.fields as Record<string, unknown> }];
  const current = payload === item.payload && !item.resolvedAt ? item.current : null;
  if (payload.kind === 'MEDIA_SOURCE')
    return (
      <SourceProposalFields
        media={item.media}
        sources={item.sources}
        archived={!['PENDING', 'CHANGES_REQUESTED', 'DRAFT'].includes(item.status)}
      />
    );
  return (
    <>
      {groups.map((group, index) => (
        <div key={index} className="proposal-fields">
          {group.title && <h4>{t(group.title)}</h4>}
          <dl>
            {Object.entries(group.fields)
              .filter(([key, value]) => key !== 'coverId' && value !== undefined)
              .map(([key, value]) => (
                <div key={key}>
                  <dt>{t(('books.field.' + key) as MessageKey)}</dt>
                  <dd className={key === 'description' ? 'is-long' : undefined}>
                    {current && key in current ? (
                      <span className="proposal-diff">
                        <del>{show(key, current[key])}</del>
                        <ArrowRight size={13} aria-label={t('books.contrib.becomes')} />
                        <ins>{show(key, value)}</ins>
                      </span>
                    ) : (
                      show(key, value)
                    )}
                  </dd>
                </div>
              ))}
          </dl>
        </div>
      ))}
    </>
  );
}
export function ProposalStatus({ status }: { status: BookContributionItem['status'] }) {
  const { t } = useI18n();
  return (
    <span className={'chip proposal-status is-' + status.toLowerCase()}>
      {t(('books.contrib.status.' + status) as MessageKey)}
    </span>
  );
}
function ProposalCard({
  item,
  onEdit,
}: {
  item: BookContributionItem;
  onEdit: (item: BookContributionItem) => void;
}) {
  const { t, f, error } = useI18n();
  const actions = useBookActions();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const act = (work: () => Promise<unknown>, message: MessageKey) => {
    setBusy(true);
    void work()
      .then(() => toast(t(message)))
      .catch((failure: unknown) => toast(error(failure), 'error'))
      .finally(() => setBusy(false));
  };
  return (
    <li className={'panel proposal' + (item.status === 'DRAFT' ? ' is-draft' : '')}>
      <header className="proposal-head">
        <strong>{t(('books.contrib.kind.' + item.kind) as MessageKey)}</strong>
        <ProposalStatus status={item.status} />
        <time dateTime={item.updatedAt}>{f.dateTime(item.updatedAt)}</time>
      </header>
      {item.bookTitle && (
        <p className="proposal-book">
          {item.media ? (
            <Link href={mediaHref(item.media)} className="text-link">
              {item.bookTitle}
            </Link>
          ) : item.bookId ? (
            <Link href={'/books/' + item.bookId} className="text-link">
              {item.bookTitle}
            </Link>
          ) : (
            item.bookTitle
          )}
        </p>
      )}
      <ProposalFields item={item} />
      <p className="proposal-reason">
        <span>{t('books.contrib.reason')}:</span> {item.payload.reason}
      </p>
      {item.override && item.status === 'APPROVED' && (
        <p className="proposal-reason">{t('books.contrib.overridden')}</p>
      )}
      {item.appliedPayload && (
        <details className="proposal-applied">
          <summary>{t('books.contrib.adjusted')}</summary>
          <ProposalFields item={item} payload={item.appliedPayload} />
        </details>
      )}
      {item.decisionReason && (
        <p className="proposal-reason">
          <span>{t('books.contrib.decision')}:</span> {item.decisionReason}
        </p>
      )}
      <div className="button-row end">
        {item.status !== 'DRAFT' && (
          <Button asChild variant="ghost" size="sm">
            <Link href={'/books/proposals/' + item.id}>
              <Eye size={15} /> {t('books.pr.view')}
            </Link>
          </Button>
        )}
        {item.kind === 'EDIT_BOOK' &&
          item.bookId &&
          item.status !== 'APPROVED' &&
          item.status !== 'REJECTED' &&
          item.status !== 'WITHDRAWN' && (
            <Button asChild variant="secondary" size="sm">
              <Link href={'/books/' + item.bookId + '/edit'}>
                <Pencil size={15} />{' '}
                {t(item.status === 'DRAFT' ? 'books.contrib.editDraft' : 'books.pr.editAgain')}
              </Link>
            </Button>
          )}
        {item.kind === 'EDIT_BOOK' && item.status === 'DRAFT' && (
          <Button
            variant="danger"
            size="sm"
            disabled={busy}
            onClick={() => act(() => actions.withdraw(item.id), 'books.contrib.draftDeleted')}
          >
            <Trash2 size={15} /> {t('common.remove')}
          </Button>
        )}
        {item.status === 'DRAFT' && item.kind !== 'EDIT_BOOK' && (
          <>
            <Button
              variant="danger"
              size="sm"
              disabled={busy}
              onClick={() => act(() => actions.withdraw(item.id), 'books.contrib.draftDeleted')}
            >
              <Trash2 size={15} /> {t('common.remove')}
            </Button>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => onEdit(item)}>
              <Pencil size={15} /> {t('books.contrib.editDraft')}
            </Button>
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                act(() => actions.submitDraft(item.id, item.revision), 'books.contrib.sent')
              }
            >
              <Send size={15} /> {t('books.contrib.submit')}
            </Button>
          </>
        )}
        {(item.status === 'PENDING' || item.status === 'CHANGES_REQUESTED') && (
          <Button
            variant="danger"
            size="sm"
            disabled={busy}
            onClick={() => act(() => actions.withdraw(item.id), 'books.contrib.withdrawn')}
          >
            <X size={15} /> {t('books.contrib.withdraw')}
          </Button>
        )}
        {(item.status === 'REJECTED' || item.status === 'WITHDRAWN') && (
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() =>
              act(() => actions.saveDraft(null, null, item.payload), 'books.contrib.draftSaved')
            }
          >
            <FilePen size={15} /> {t('books.contrib.reuse')}
          </Button>
        )}
      </div>
    </li>
  );
}
export function BookContributions() {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const params = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<BookContributionItem | null>(null);
  const [tab, setTab] = useState<'DRAFT' | 'SENT'>('SENT');
  useEffect(() => {
    if (params.get('new') === '1') setCreating(true);
  }, [params]);
  const query = useInfiniteQuery({
    queryKey: ['book-contributions', session.user?.id],
    enabled: !!session.user,
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api<Page<BookContributionItem>>('/books/contributions/mine?page=' + pageParam),
    getNextPageParam: (last) => last.nextPage ?? undefined,
  });
  const all = query.data?.pages.flatMap((page) => page.items) ?? [];
  const drafts = all.filter((item) => item.status === 'DRAFT');
  useEffect(() => {
    // Open the drafts first when there are any and nothing was submitted yet.
    if (drafts.length && all.length === drafts.length) setTab('DRAFT');
  }, [drafts.length, all.length]);
  if (loading) return <div className="container page" />;
  if (!session.user)
    return (
      <div className="container page">
        <LoginPrompt
          title={t('books.contrib.title')}
          text={t('books.contrib.gateText')}
          returnTo="/books/contributions"
        />
      </div>
    );
  const items = tab === 'DRAFT' ? drafts : all.filter((item) => item.status !== 'DRAFT');
  return (
    <div className="container page narrow books-page">
      <PageHeader
        title={t('books.contrib.title')}
        description={t('books.contrib.intro')}
        actions={
          <Button onClick={() => setCreating(true)}>
            <GitPullRequestArrow size={16} /> {t('books.contrib.kind.CREATE')}
          </Button>
        }
      />
      <div className="segmented small book-mod-tabs" role="group">
        <button type="button" aria-pressed={tab === 'SENT'} onClick={() => setTab('SENT')}>
          {t('books.contrib.sentTab')}
        </button>
        <button type="button" aria-pressed={tab === 'DRAFT'} onClick={() => setTab('DRAFT')}>
          {t('books.contrib.draftsTab')}
          {drafts.length ? ' (' + drafts.length + ')' : ''}
        </button>
      </div>
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.isPending ? (
        <div className="skeleton skeleton-block" />
      ) : items.length ? (
        <ul className="proposal-list">
          {items.map((item) => (
            <ProposalCard key={item.id} item={item} onEdit={setEditing} />
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={tab === 'DRAFT' ? FilePen : GitPullRequestArrow}
          title={t(tab === 'DRAFT' ? 'books.contrib.noDrafts' : 'books.contrib.empty')}
        >
          <p>{t(tab === 'DRAFT' ? 'books.contrib.noDraftsText' : 'books.contrib.emptyText')}</p>
        </EmptyState>
      )}
      {query.hasNextPage && (
        <div className="load-more">
          <Button
            variant="secondary"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {t('common.loadMore')}
          </Button>
        </div>
      )}
      {creating && (
        <ContributionDialog target={{ kind: 'CREATE' }} onClose={() => setCreating(false)} />
      )}
      {editing && (
        <ProposalEditor
          item={editing}
          mode={{ type: 'draft', item: editing }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
