'use client';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  BookPlus,
  ExternalLink,
  Globe,
  History,
  Layers,
  Library,
  Loader2,
  MapPin,
  Pencil,
  Search,
  Send,
  UserRound,
} from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import type {
  BookAuthorCatalog,
  BookAuthorDetail,
  BookAuthorFields,
  BookSearchResult,
  Locale,
} from '@taleshelf/contracts';
import { api, ApiError } from '@taleshelf/ui/api';
import { providerNames, useBookActions } from '../../lib/books';
import { useI18n } from '../../i18n';
import { intlLocales } from '../../i18n/core';
import { useSession } from '../shell/providers';
import { EmptyState, ErrorState } from '../shared/feedback/states';
import { useToast } from '../shared/feedback/toast';
import { BookCardView, openBookHref } from './books';
import { CoverField, translationLocales } from './contributions/book-fields';
import { ChangeHistory } from './contributions/book-history';
import { SeriesCards } from './book-series';
import { SourceMark } from './shared/book-source-mark';
import { FavoriteEntityButton } from '../catalog/people/people';

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
type Editable = Omit<BookAuthorFields, 'translations'> & {
  translations: Partial<Record<Locale, string>>;
};
function editableOf(author: BookAuthorDetail): Editable {
  return {
    bio: author.bio,
    photoUrl: author.photoUrl,
    bornYear: author.bornYear,
    diedYear: author.diedYear,
    location: author.location,
    website: author.website,
    translations: Object.fromEntries(
      Object.entries(author.translations).map(([language, value]) => [language, value?.bio ?? '']),
    ),
  };
}
function fieldsOf(value: Editable): BookAuthorFields {
  return {
    bio: value.bio.trim(),
    photoUrl: value.photoUrl,
    bornYear: value.bornYear,
    diedYear: value.diedYear,
    location: value.location?.trim() || null,
    website: value.website?.trim() || null,
    translations: Object.fromEntries(
      Object.entries(value.translations)
        .filter(([, bio]) => bio?.trim())
        .map(([language, bio]) => [language, { bio: bio!.trim() }]),
    ),
  };
}
/**
 * Author data is proposed like book changes: only changed fields, reviewed by two moderators or
 * one admin. Fields from Hardcover only fill gaps unless priority is requested.
 */
function AuthorEditDialog({ author, onClose }: { author: BookAuthorDetail; onClose: () => void }) {
  const { t, locale, error: describe } = useI18n();
  const actions = useBookActions();
  const toast = useToast();
  const base = fieldsOf(editableOf(author));
  const [value, setValue] = useState<Editable>(editableOf(author));
  const [language, setLanguage] = useState<Locale>(locale);
  const [override, setOverride] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const next = fieldsOf(value);
  const changed = (Object.keys(next) as (keyof BookAuthorFields)[]).filter(
    (key) => !same(next[key], base[key]),
  );
  const names = new Intl.DisplayNames([intlLocales[locale]], { type: 'language' });
  const sourced = (key: keyof BookAuthorFields) => author.fieldSources[key] === 'hardcover';
  const set = <K extends keyof Editable>(key: K, item: Editable[K]) =>
    setValue((current) => ({ ...current, [key]: item }));
  const priority = (key: keyof BookAuthorFields) =>
    changed.includes(key) && sourced(key) ? (
      <label className="check-row edit-override">
        <input
          type="checkbox"
          checked={override.includes(key)}
          onChange={(event) =>
            setOverride((current) =>
              event.target.checked ? [...current, key] : current.filter((item) => item !== key),
            )
          }
        />
        {t('books.edit.requestOverride')}
      </label>
    ) : null;
  async function submit() {
    setBusy(true);
    try {
      const fields = Object.fromEntries(changed.map((key) => [key, next[key]]));
      const item = await actions.propose({
        kind: 'EDIT_AUTHOR',
        authorId: author.id,
        fields,
        override: override.filter((key) => changed.includes(key as keyof BookAuthorFields)),
        reason: reason.trim(),
      });
      setSent(item.id);
      toast(t('books.edit.submitted'));
    } catch (failure) {
      toast(failure instanceof ApiError ? describe(failure) : String(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={t('books.author.editTitle', { name: author.name })}
      size="lg"
      closeLabel={t('common.close')}
    >
      {sent ? (
        <div className="author-sent">
          <p>{t('books.author.sentText')}</p>
          <div className="button-row end">
            <Button asChild variant="secondary">
              <Link href={'/books/proposals/' + sent}>{t('books.edit.openReview')}</Link>
            </Button>
            <Button onClick={onClose}>{t('common.close')}</Button>
          </div>
        </div>
      ) : (
        <form
          className="author-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <p className="notice small">{t('books.author.editIntro')}</p>
          <div className="author-form-grid">
            <div className="field">
              <span className="field-label">
                {t('books.field.photoUrl')}
                {sourced('photoUrl') && <span className="edit-origin">Hardcover</span>}
              </span>
              <CoverField
                id="author-photo"
                kind="author"
                value={value.photoUrl}
                title={author.name}
                onChange={(photoUrl) => set('photoUrl', photoUrl)}
              />
              {priority('photoUrl')}
            </div>
            <div className="author-form-side">
              <div className="author-years">
                <div className="field">
                  <label htmlFor="author-born">{t('books.field.bornYear')}</label>
                  <input
                    id="author-born"
                    type="number"
                    min={-3000}
                    max={3000}
                    value={value.bornYear ?? ''}
                    onChange={(event) =>
                      set('bornYear', event.target.value ? Number(event.target.value) : null)
                    }
                  />
                  {priority('bornYear')}
                </div>
                <div className="field">
                  <label htmlFor="author-died">{t('books.field.diedYear')}</label>
                  <input
                    id="author-died"
                    type="number"
                    min={-3000}
                    max={3000}
                    value={value.diedYear ?? ''}
                    onChange={(event) =>
                      set('diedYear', event.target.value ? Number(event.target.value) : null)
                    }
                  />
                  {priority('diedYear')}
                </div>
              </div>
              <div className="field">
                <label htmlFor="author-location">{t('books.field.location')}</label>
                <input
                  id="author-location"
                  maxLength={200}
                  value={value.location ?? ''}
                  onChange={(event) => set('location', event.target.value || null)}
                />
                {priority('location')}
              </div>
              <div className="field">
                <label htmlFor="author-website">{t('books.field.website')}</label>
                <input
                  id="author-website"
                  type="url"
                  maxLength={500}
                  placeholder="https://"
                  value={value.website ?? ''}
                  onChange={(event) => set('website', event.target.value || null)}
                />
              </div>
            </div>
          </div>
          <div className="field">
            <label htmlFor="author-bio">
              {t('books.field.bio')}
              {sourced('bio') && <span className="edit-origin">Hardcover</span>}
            </label>
            <textarea
              id="author-bio"
              rows={6}
              maxLength={10000}
              value={value.bio}
              onChange={(event) => set('bio', event.target.value)}
            />
            {priority('bio')}
          </div>
          <fieldset className="field author-translations">
            <legend className="field-label">{t('books.author.bioTranslations')}</legend>
            <div className="translation-languages" role="group">
              {translationLocales.map((code) => (
                <button
                  key={code}
                  type="button"
                  aria-pressed={language === code}
                  onClick={() => setLanguage(code)}
                >
                  <span>{names.of(code) ?? code}</span>
                  {value.translations[code]?.trim() && <span className="count">1</span>}
                </button>
              ))}
            </div>
            <label className="sr-only" htmlFor="author-bio-translation">
              {t('books.field.bio')} · {names.of(language)}
            </label>
            <textarea
              id="author-bio-translation"
              rows={5}
              maxLength={10000}
              placeholder={value.bio.slice(0, 300)}
              value={value.translations[language] ?? ''}
              onChange={(event) =>
                set('translations', { ...value.translations, [language]: event.target.value })
              }
            />
          </fieldset>
          <div className="field">
            <label htmlFor="author-reason">{t('books.contrib.reason')}</label>
            <textarea
              id="author-reason"
              rows={2}
              maxLength={2000}
              value={reason}
              placeholder={t('books.contrib.reasonPlaceholder')}
              onChange={(event) => setReason(event.target.value)}
            />
          </div>
          <p className="field-hint">{t('books.edit.reviewRule')}</p>
          <div className="button-row end">
            <span className="muted small">
              {changed.length
                ? t('books.author.changed', { count: changed.length })
                : t('books.edit.noChanges')}
            </span>
            <Button variant="ghost" onClick={onClose} disabled={busy}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={busy || !changed.length || reason.trim().length < 5}>
              {busy ? <Loader2 size={15} className="spin" /> : <Send size={15} />}
              {t('books.edit.submit')}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
/** Books by this author at the sources; adding one imports it (by ISBN) and links it. */
function Candidates({ author }: { author: BookAuthorDetail }) {
  const { t, error } = useI18n();
  const actions = useBookActions();
  const client = useQueryClient();
  const toast = useToast();
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['book-author', author.id, 'candidates'],
    enabled: asked,
    queryFn: () => api<BookSearchResult>('/books/authors/' + author.id + '/candidates'),
  });
  if (!asked)
    return (
      <div className="author-candidates-start">
        <p className="muted">{t('books.author.candidatesIntro')}</p>
        <Button variant="secondary" onClick={() => setAsked(true)}>
          <Search size={15} /> {t('books.author.findBooks')}
        </Button>
      </div>
    );
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data) return <div className="skeleton skeleton-block" />;
  const items = query.data.items;
  return items.length ? (
    <div className="book-grid">
      {items.map((item) => {
        const key = item.seed?.refs[0]?.externalId ?? item.title;
        return (
          <BookCardView
            key={key}
            book={{
              ...item,
              title: item.preferredEdition?.title ?? item.title,
              coverUrl: item.preferredEdition?.coverUrl ?? item.coverUrl,
            }}
            sources={item.sources}
            href={openBookHref(item.bookId, item.seed)}
            action={
              item.seed && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy !== null}
                  onClick={() => {
                    setBusy(key);
                    void actions
                      .import(item.seed!)
                      .then(async () => {
                        toast(t('books.author.added', { title: item.title }));
                        await client.invalidateQueries({ queryKey: ['book-author', author.id] });
                      })
                      .catch((failure: unknown) => toast(error(failure), 'error'))
                      .finally(() => setBusy(null));
                  }}
                >
                  {busy === key ? <Loader2 size={14} className="spin" /> : <BookPlus size={14} />}{' '}
                  {t('books.author.add')}
                </Button>
              )
            }
          />
        );
      })}
    </div>
  ) : (
    <EmptyState icon={Search} title={t('books.author.noCandidates')} compact>
      <p>{t('books.author.noCandidatesText')}</p>
    </EmptyState>
  );
}
/** Author page: like a person page for films, with works, data from Hardcover or the community. */
export function AuthorPage({ id }: { id: string }) {
  const { t, f, locale } = useI18n();
  const { session } = useSession();
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState<'works' | 'series' | 'history'>('works');
  const query = useQuery({
    queryKey: ['book-author', id],
    queryFn: () => api<BookAuthorDetail>('/books/authors/' + id),
  });
  // Hardcover's book list and series for this person (only when Hardcover knows the author).
  const hardcover = useQuery({
    queryKey: ['book-author', id, 'hardcover', locale],
    queryFn: () => api<BookAuthorCatalog>('/books/authors/' + id + '/hardcover?language=' + locale),
  });
  if (query.error)
    return (
      <div className="container page">
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  const author = query.data;
  if (!author)
    return (
      <div className="container page">
        <div className="skeleton skeleton-block" role="status" aria-label={t('common.loading')} />
      </div>
    );
  const bio = author.translations[locale]?.bio || author.bio;
  const catalog = hardcover.data;
  const series = catalog?.series ?? [];
  // TaleShelf books Hardcover does not list for this author stay visible next to its list.
  const known = new Set(
    (catalog?.books ?? []).flatMap((item) => (item.bookId ? [item.bookId] : [])),
  );
  const onlyLocal = author.works.filter((work) => !known.has(work.id));
  const bookCount = catalog?.available
    ? catalog.books.length + onlyLocal.length
    : author.works.length;
  const years =
    author.bornYear || author.diedYear
      ? [author.bornYear ?? '?', author.diedYear ?? ''].join(author.diedYear ? '–' : '')
      : null;
  const hasData = !!(author.bio || author.photoUrl || years || author.location);
  return (
    <div className="container page author-page">
      <header className="author-hero">
        <span className="author-photo">
          {author.photoUrl ? (
            <img src={author.photoUrl} alt="" />
          ) : (
            <UserRound size={42} strokeWidth={1.4} aria-hidden="true" />
          )}
        </span>
        <div className="author-hero-main">
          <p className="detail-kicker">{t('books.author.kicker')}</p>
          <h1>{author.name}</h1>
          <p className="author-facts">
            {years && (
              <span>{author.diedYear ? years : t('books.author.born', { year: years })}</span>
            )}
            {author.location && (
              <span>
                <MapPin size={14} aria-hidden="true" /> {author.location}
              </span>
            )}
            <span>
              <Library size={14} aria-hidden="true" />{' '}
              {t('books.author.works', { count: author.works.length })}
            </span>
          </p>
          <div className="button-row">
            <FavoriteEntityButton kind="AUTHOR" id={author.id} name={author.name} />
            {session.user && (
              <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
                <Pencil size={14} /> {t('books.author.edit')}
              </Button>
            )}
            {author.website && (
              <a href={author.website} target="_blank" rel="noreferrer" className="text-link small">
                <Globe size={14} aria-hidden="true" /> {t('books.field.website')}
              </a>
            )}
            {author.hardcoverUrl && (
              <a
                href={author.hardcoverUrl}
                target="_blank"
                rel="noreferrer"
                className="text-link small"
              >
                {providerNames.hardcover} <ExternalLink size={12} aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      </header>
      <section className="author-bio" aria-label={t('books.field.bio')}>
        {bio ? (
          <>
            <p>{bio}</p>
            <p className="muted small">
              {author.fieldSources.bio === 'hardcover'
                ? t('books.origin', { source: providerNames.hardcover })
                : t('books.originLocal')}
              {author.lastChangedAt &&
                ' · ' +
                  t('books.history.lastChanged', { date: f.date(author.lastChangedAt) ?? '' })}
            </p>
          </>
        ) : (
          <p className="muted">{hasData ? t('books.author.noBio') : t('books.author.onlyName')}</p>
        )}
      </section>
      <div className="segmented review-tabs author-tabs" role="group">
        <button type="button" aria-pressed={tab === 'works'} onClick={() => setTab('works')}>
          <Library size={14} aria-hidden="true" /> {t('books.author.worksTab')}
          <span className="count">{bookCount}</span>
        </button>
        {series.length > 0 && (
          <button type="button" aria-pressed={tab === 'series'} onClick={() => setTab('series')}>
            <Layers size={14} aria-hidden="true" /> {t('books.author.seriesTab')}
            <span className="count">{series.length}</span>
          </button>
        )}
        <button type="button" aria-pressed={tab === 'history'} onClick={() => setTab('history')}>
          <History size={14} aria-hidden="true" /> {t('books.history.title')}
        </button>
      </div>
      {tab === 'works' ? (
        catalog?.available ? (
          <>
            <p className="muted small author-source-note">
              <SourceMark provider="hardcover" /> {t('books.author.fromHardcover')}
            </p>
            <div className="book-grid author-works">
              {catalog.books.map((item, index) => (
                <BookCardView
                  key={item.bookId ?? item.seed?.refs[0]?.externalId ?? index}
                  book={{
                    ...item,
                    title: item.preferredEdition?.title ?? item.title,
                    coverUrl: item.preferredEdition?.coverUrl ?? item.coverUrl,
                  }}
                  href={openBookHref(item.bookId, item.seed)}
                  series={item.series}
                />
              ))}
              {onlyLocal.map((work) => (
                <BookCardView key={work.id} book={{ ...work, bookId: work.id }} />
              ))}
            </div>
          </>
        ) : (
          <>
            {author.works.length > 0 && (
              <div className="book-grid author-works">
                {author.works.map((work) => (
                  <BookCardView key={work.id} book={{ ...work, bookId: work.id }} />
                ))}
              </div>
            )}
            {hardcover.isPending ? (
              <div className="skeleton skeleton-block" />
            ) : (
              <section className="author-candidates" aria-labelledby="author-candidates-title">
                <h2 id="author-candidates-title">{t('books.author.moreAtSources')}</h2>
                <Candidates author={author} />
              </section>
            )}
          </>
        )
      ) : tab === 'series' ? (
        <SeriesCards series={series} />
      ) : (
        <ChangeHistory path={'/books/authors/' + author.id + '/history'} />
      )}
      {editing && <AuthorEditDialog author={author} onClose={() => setEditing(false)} />}
    </div>
  );
}
