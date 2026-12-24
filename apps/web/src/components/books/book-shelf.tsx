'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import {
  BookMarked,
  CheckSquare,
  Download,
  Heart,
  LayoutGrid,
  Library as LibraryIcon,
  List,
  List as ListIcon,
  Lock,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { Button, Dialog, Select } from '@taleshelf/ui';
import type {
  BookGoalItem,
  BookLibraryEntry,
  BookLibraryFacets,
  BookListDetail,
  BookListSummary,
  PublicProfile,
  Visibility,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { readingOrder, readingTone, useBookActions, type ReadingStatus } from '../../lib/books';
import { scoreTone, todayIso } from '../../lib/format';
import { useScore } from '../../lib/score';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { CalendarField, VisibilityPicker } from '../shared/forms/fields';
import { EmptyState, ErrorState, LoginPrompt, PageHeader } from '../shared/feedback/states';
import { PublishListButton } from '../lists/publish-button';
import { LibrarySwitch } from '../library/library-switch';
import { useToast } from '../shared/feedback/toast';
import { useConfirm } from '../shared/feedback/confirm';
import { useDebounced } from '../catalog/search/search-palette';
import { BookCover, useReadingLabel } from './books';
import { useBookEditor } from './book-editor-context';
import { ProfileShell } from '../profile/profile';
import { bookHref } from '../../lib/links';
import { SharedExtrasButton } from '../library/shared-extras';
import { SelectCheck, type Selection } from '../library/entry-views';
import { useBulkSelection } from '../library/use-bulk-selection';
import { BookBulkBar } from './book-shelf-bulk';

type Page<T> = { items: T[]; nextPage: number | null };
type View = 'list' | 'grid';
const sorts = [
  'updated',
  'title',
  'rating',
  'progress',
  'started',
  'completed',
  'added',
  'favorite',
] as const;
const pageLimits = ['150', '300', '500'];
function readView(): View {
  try {
    return localStorage.getItem('taleshelf-book-shelf-view') === 'grid' ? 'grid' : 'list';
  } catch {
    return 'list';
  }
}
function authors(entry: BookLibraryEntry) {
  return entry.book.authors.slice(0, 2).join(', ');
}
function shownTitle(entry: BookLibraryEntry) {
  return entry.edition?.title ?? entry.book.title;
}
function cover(entry: BookLibraryEntry) {
  return entry.edition?.coverUrl ?? entry.book.coverUrl;
}
function ProgressText({ entry }: { entry: BookLibraryEntry }) {
  const { t, f } = useI18n();
  if (entry.status === 'COMPLETED')
    return (
      <span className="muted small">
        {entry.totalPages ? t('books.pageCount', { count: entry.totalPages }) : '–'}
      </span>
    );
  if (!entry.pagesRead && !entry.totalPages) return <span className="muted">–</span>;
  return (
    <span className="lib-progress">
      <span className="lib-progress-text">
        {f.number(entry.pagesRead)}
        {entry.totalPages ? '/' + f.number(entry.totalPages) : ''}
      </span>
      {entry.progressPercent !== null && (
        <span className="progress thin" aria-hidden="true">
          <span style={{ width: entry.progressPercent + '%' }} />
        </span>
      )}
    </span>
  );
}
function ShelfTable({
  entries,
  readOnly,
  selection,
  onEdit,
}: {
  entries: BookLibraryEntry[];
  readOnly: boolean;
  selection?: Selection;
  onEdit: (entry: BookLibraryEntry) => void;
}) {
  const { t, f } = useI18n();
  const score = useScore();
  const label = useReadingLabel();
  return (
    <table className="lib-table">
      <thead>
        <tr>
          {selection && (
            <th scope="col" className="col-select">
              <span className="sr-only">{t('bulk.select')}</span>
            </th>
          )}
          <th scope="col" className="col-title" colSpan={2}>
            {t('lib.colTitle')}
          </th>
          <th scope="col" className="col-score">
            {t('lib.colScore')}
          </th>
          <th scope="col" className="col-progress">
            {t('books.colPages')}
          </th>
          <th scope="col" className="col-updated">
            {t('lib.colUpdated')}
          </th>
          <th scope="col" className="col-actions">
            <span className="sr-only">{t('lib.colActions')}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {entries.map((entry) => (
          <tr
            key={entry.book.id}
            className={selection?.has(entry.book.id) ? 'is-selected' : undefined}
          >
            {selection && (
              <td className="col-select">
                <SelectCheck
                  checked={selection.has(entry.book.id)}
                  label={t('bulk.selectItem', { title: shownTitle(entry) })}
                  onChange={(_, range) => selection.toggle(entry.book.id, range)}
                />
              </td>
            )}
            <td className="col-cover">
              <Link
                href={bookHref(entry.book)}
                tabIndex={-1}
                aria-hidden="true"
                className="lib-cover book-lib-cover"
              >
                <BookCover src={cover(entry)} title={shownTitle(entry)} size="S" />
              </Link>
            </td>
            <td className="col-title">
              <Link href={bookHref(entry.book)} className="lib-title">
                {shownTitle(entry)}
              </Link>
              <span className="lib-meta">
                {entry.favorite && (
                  <Heart
                    size={12}
                    fill="currentColor"
                    className="lib-heart"
                    aria-label={t('common.favorite')}
                  />
                )}
                {!readOnly && entry.visibility === 'PRIVATE' && (
                  <Lock size={12} className="lib-lock" aria-label={t('privacy.private')} />
                )}
                {entry.status && (
                  <span
                    className={'status-dot tone-' + readingTone[entry.status]}
                    aria-hidden="true"
                  />
                )}
                <span>{entry.status ? label(entry.status) : t('bq.noStatus')}</span>
                <span className="lib-meta-extra">{authors(entry) && ' · ' + authors(entry)}</span>
              </span>
            </td>
            <td className={'col-score score-' + scoreTone(entry.rating)}>
              {entry.rating !== null ? score.show(entry.rating) : <span className="muted">–</span>}
            </td>
            <td className="col-progress">
              <ProgressText entry={entry} />
            </td>
            <td className="col-updated">{f.date(entry.updatedAt.slice(0, 10), true)}</td>
            <td className="col-actions">
              {readOnly && (
                <SharedExtrasButton
                  extras={entry.shared}
                  label={t('extras.show', { title: shownTitle(entry) })}
                />
              )}
              {!readOnly && (
                <button
                  type="button"
                  className="icon-button small"
                  onClick={() => onEdit(entry)}
                  aria-label={t('books.editEntry', { title: shownTitle(entry) })}
                >
                  <Pencil size={15} />
                </button>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
function ShelfGrid({
  entries,
  readOnly,
  selection,
  onEdit,
}: {
  entries: BookLibraryEntry[];
  readOnly: boolean;
  selection?: Selection;
  onEdit: (entry: BookLibraryEntry) => void;
}) {
  const { t } = useI18n();
  const score = useScore();
  const label = useReadingLabel();
  return (
    <ul className="lib-grid book-lib-grid">
      {entries.map((entry) => (
        <li
          key={entry.book.id}
          className={'lib-tile' + (selection?.has(entry.book.id) ? ' is-selected' : '')}
        >
          <div className="lib-tile-cover">
            {selection && (
              <SelectCheck
                className="lib-tile-select"
                checked={selection.has(entry.book.id)}
                label={t('bulk.selectItem', { title: shownTitle(entry) })}
                onChange={(_, range) => selection.toggle(entry.book.id, range)}
              />
            )}
            <Link
              href={bookHref(entry.book)}
              aria-label={shownTitle(entry)}
              tabIndex={selection ? -1 : undefined}
              onClick={(event) => {
                // While selecting, the cover selects instead of opening the book.
                if (!selection) return;
                event.preventDefault();
                selection.toggle(entry.book.id, event.shiftKey);
              }}
            >
              <BookCover src={cover(entry)} title={shownTitle(entry)} />
            </Link>
            {entry.status && (
              <span
                className={'lib-tile-status tone-' + readingTone[entry.status]}
                title={label(entry.status)}
              />
            )}
            {entry.rating !== null && (
              <span className={'lib-tile-score score-' + scoreTone(entry.rating)}>
                {score.show(entry.rating)}
              </span>
            )}
            {entry.favorite && (
              <span className="lib-tile-heart" aria-label={t('common.favorite')}>
                <Heart size={13} fill="currentColor" />
              </span>
            )}
            {readOnly && (
              <SharedExtrasButton
                extras={entry.shared}
                label={t('extras.show', { title: shownTitle(entry) })}
                className="lib-tile-edit is-shared"
              />
            )}
            {!readOnly && (
              <button
                type="button"
                className="lib-tile-edit"
                onClick={() => onEdit(entry)}
                aria-label={t('books.editEntry', { title: shownTitle(entry) })}
              >
                <Pencil size={14} />
              </button>
            )}
            {(entry.status === 'READING' || entry.status === 'REREADING') &&
              (entry.pagesRead > 0 || entry.totalPages) && (
                <span className="lib-tile-progress">
                  <span className="progress thin" aria-hidden="true">
                    <span style={{ width: (entry.progressPercent ?? 0) + '%' }} />
                  </span>
                  <span>
                    {entry.pagesRead}/{entry.totalPages ?? '?'}
                  </span>
                </span>
              )}
          </div>
          <span className="lib-tile-title">{shownTitle(entry)}</span>
        </li>
      ))}
    </ul>
  );
}

/* ───────────────────────── Reading goals ───────────────────────── */

function GoalDialog({ goal, onClose }: { goal: BookGoalItem | null; onClose: () => void }) {
  const { t, error } = useI18n();
  const actions = useBookActions();
  const toast = useToast();
  const year = new Date().getFullYear();
  const [title, setTitle] = useState(goal?.title ?? t('books.goal.defaultTitle', { year }));
  const [metric, setMetric] = useState<'BOOKS' | 'PAGES'>(goal?.metric ?? 'BOOKS');
  const [target, setTarget] = useState(String(goal?.target ?? 24));
  const [startDate, setStart] = useState(goal?.startDate ?? year + '-01-01');
  const [endDate, setEnd] = useState(goal?.endDate ?? year + '-12-31');
  const [visibility, setVisibility] = useState<Visibility>(goal?.visibility ?? 'PRIVATE');
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await actions.saveGoal(goal?.id ?? null, {
        title: title.trim(),
        metric,
        target: Number(target),
        startDate,
        endDate,
        visibility,
      });
      toast(t('books.goal.saved'));
      onClose();
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!goal) return;
    setBusy(true);
    try {
      await actions.deleteGoal(goal.id);
      onClose();
    } catch (failure) {
      toast(error(failure), 'error');
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t(goal ? 'books.goal.edit' : 'books.goal.new')}
      size="sm"
      closeLabel={t('common.close')}
    >
      <form
        className="goal-form"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="field">
          <label htmlFor="goal-title">{t('books.goal.title')}</label>
          <input
            id="goal-title"
            maxLength={120}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            required
          />
        </div>
        <div className="goal-form-row">
          <div className="field">
            <label htmlFor="goal-target">{t('books.goal.target')}</label>
            <input
              id="goal-target"
              type="number"
              min={1}
              max={1000000}
              value={target}
              onChange={(event) => setTarget(event.target.value.replace(/\D/g, '').slice(0, 7))}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="goal-metric">{t('books.goal.metric')}</label>
            <Select
              id="goal-metric"
              value={metric}
              onValueChange={(value) => setMetric(value as 'BOOKS' | 'PAGES')}
              options={[
                { value: 'BOOKS', label: t('books.goal.books') },
                { value: 'PAGES', label: t('books.goal.pages') },
              ]}
            />
          </div>
        </div>
        <div className="goal-form-row">
          <div className="field">
            <label htmlFor="goal-start">{t('books.goal.start')}</label>
            <CalendarField id="goal-start" value={startDate} onValueChange={setStart} />
          </div>
          <div className="field">
            <label htmlFor="goal-end">{t('books.goal.end')}</label>
            <CalendarField
              id="goal-end"
              min={startDate || undefined}
              value={endDate}
              onValueChange={setEnd}
            />
          </div>
        </div>
        <div className="field">
          <span className="field-label">{t('editor.privacy')}</span>
          <VisibilityPicker
            label={t('editor.privacy')}
            value={visibility}
            onChange={setVisibility}
            disabled={busy}
          />
        </div>
        <p className="field-hint">{t('books.goal.hint')}</p>
        <div className="button-row end">
          {goal && (
            <Button variant="danger" size="sm" onClick={() => void remove()} disabled={busy}>
              <Trash2 size={15} /> {t('common.remove')}
            </Button>
          )}
          <Button type="submit" disabled={busy || !title.trim() || !Number(target)}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
/** Goal cards above the shelf; progress comes from finished books, the pace line from the date. */
function GoalsPanel({ source, readOnly }: { source: string; readOnly: boolean }) {
  const { t, f } = useI18n();
  const { session } = useSession();
  const [editing, setEditing] = useState<BookGoalItem | null | 'new'>(null);
  const goals = useQuery({
    queryKey: ['book-goals', source, session.user?.id],
    queryFn: () => api<{ items: BookGoalItem[] }>(source),
  });
  const items = goals.data?.items ?? [];
  const current = items.filter(
    (item) => item.state !== 'FAILED' || item.endDate >= todayIso().slice(0, 4),
  );
  if (readOnly && !current.length) return null;
  return (
    <section className="goals-panel" aria-labelledby="goals-title">
      <header className="goals-head">
        <h2 id="goals-title">
          <Target size={16} aria-hidden="true" /> {t('books.goal.heading')}
        </h2>
        {!readOnly && (
          <Button variant="ghost" size="sm" onClick={() => setEditing('new')}>
            <Plus size={14} /> {t('books.goal.new')}
          </Button>
        )}
      </header>
      {current.length ? (
        <ul className="goal-list">
          {current.slice(0, 4).map((goal) => (
            <li key={goal.id} className={'goal-card is-' + goal.state.toLowerCase()}>
              <div className="goal-card-head">
                <strong>{goal.title}</strong>
                {goal.hardcoverLinked && <span className="chip chip-soft">Hardcover</span>}
                {!readOnly && (
                  <button
                    type="button"
                    className="icon-button small"
                    onClick={() => setEditing(goal)}
                    aria-label={t('books.goal.edit')}
                  >
                    <Pencil size={14} />
                  </button>
                )}
              </div>
              <p className="goal-numbers">
                <span className="goal-progress-value">{f.number(goal.progress)}</span>
                {' / '}
                {f.number(goal.target)}{' '}
                {t(goal.metric === 'PAGES' ? 'books.goal.pagesUnit' : 'books.goal.booksUnit')}
              </p>
              <span
                className="goal-bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={goal.percent}
              >
                <span style={{ width: goal.percent + '%' }} />
                {goal.expected !== null && (
                  <i style={{ left: Math.min(100, (goal.expected / goal.target) * 100) + '%' }} />
                )}
              </span>
              <p className="muted small">
                {goal.state === 'COMPLETED'
                  ? t('books.goal.completed')
                  : goal.state === 'UPCOMING'
                    ? t('books.goal.upcoming', { date: f.date(goal.startDate) ?? '' })
                    : goal.state === 'FAILED'
                      ? t('books.goal.failed')
                      : goal.expected !== null && goal.progress >= goal.expected
                        ? t('books.goal.ahead', { count: goal.progress - goal.expected })
                        : t('books.goal.behind', {
                            count: (goal.expected ?? 0) - goal.progress,
                          })}{' '}
                · {f.date(goal.startDate, true)} – {f.date(goal.endDate, true)}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        !readOnly && goals.data && <p className="muted small">{t('books.goal.empty')}</p>
      )}
      {editing && (
        <GoalDialog goal={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </section>
  );
}

/* ───────────────────────── Book lists ───────────────────────── */

export function BookListDialog({
  list,
  onClose,
  onSaved,
}: {
  list: BookListSummary | null;
  onClose: () => void;
  onSaved?: (list: BookListDetail) => void;
}) {
  const { t, error } = useI18n();
  const actions = useBookActions();
  const toast = useToast();
  const [name, setName] = useState(list?.name ?? '');
  const [description, setDescription] = useState(list?.description ?? '');
  const [visibility, setVisibility] = useState<Visibility>(list?.visibility ?? 'PRIVATE');
  const [ranked, setRanked] = useState(list?.ranked ?? false);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      const saved = await actions.saveList(list?.id ?? null, {
        name: name.trim(),
        description: description.trim(),
        visibility,
        ranked,
      });
      toast(t('books.list.saved'));
      onSaved?.(saved);
      onClose();
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t(list ? 'books.list.edit' : 'books.list.new')}
      size="sm"
      closeLabel={t('common.close')}
    >
      <form
        className="goal-form"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="field">
          <label htmlFor="book-list-name">{t('books.list.name')}</label>
          <input
            id="book-list-name"
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="book-list-description">{t('books.list.description')}</label>
          <textarea
            id="book-list-description"
            rows={3}
            maxLength={2000}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
        <label className="check-row">
          <input
            type="checkbox"
            checked={ranked}
            onChange={(event) => setRanked(event.target.checked)}
          />
          {t('books.list.ranked')}
        </label>
        <div className="field">
          <span className="field-label">{t('editor.privacy')}</span>
          <VisibilityPicker
            label={t('editor.privacy')}
            value={visibility}
            onChange={setVisibility}
            disabled={busy}
          />
        </div>
        <div className="button-row end">
          <Button type="submit" disabled={busy || !name.trim()}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
function BookListView({
  id,
  readOnly,
  view,
  onDeleted,
}: {
  id: string;
  readOnly: boolean;
  view: View;
  onDeleted: () => void;
}) {
  const { t, error } = useI18n();
  const actions = useBookActions();
  const toast = useToast();
  const confirm = useConfirm();
  const score = useScore();
  const label = useReadingLabel();
  const [editing, setEditing] = useState(false);
  const query = useQuery({
    queryKey: ['book-list', id],
    queryFn: () => api<BookListDetail>('/books/lists/' + id),
  });
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data) return <div className="skeleton skeleton-block" />;
  const list = query.data;
  const own = list.isOwner && !readOnly;
  return (
    <section className="book-list-view" aria-labelledby="book-list-title">
      <header className="book-list-head">
        <div>
          <h2 id="book-list-title">
            {list.visibility === 'PRIVATE' && <Lock size={16} aria-label={t('lists.private')} />}{' '}
            {list.name}
          </h2>
          {list.description && <p className="muted">{list.description}</p>}
          <p className="muted small">
            {t('books.list.count', { count: list.count })}
            {list.hardcoverLinked && ' · ' + t('books.list.hardcoverLinked')}
          </p>
        </div>
        {own && (
          <div className="button-row">
            {list.count > 1 && <PublishListButton kind="book" id={list.id} />}
            <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
              <Pencil size={14} /> {t('common.edit')}
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={async () => {
                if (
                  !(await confirm({
                    message: t('books.list.deleteConfirm', { name: list.name }),
                    action: t('common.remove'),
                  }))
                )
                  return;
                void actions
                  .deleteList(list.id)
                  .then(onDeleted)
                  .catch((failure: unknown) => toast(error(failure), 'error'));
              }}
            >
              <Trash2 size={14} /> {t('common.remove')}
            </Button>
          </div>
        )}
      </header>
      {list.items.length ? (
        view === 'grid' ? (
          <ul className="lib-grid book-lib-grid">
            {list.items.map((item, index) => (
              <li key={item.book.id} className="lib-tile">
                <div className="lib-tile-cover">
                  <Link href={bookHref(item.book)} aria-label={item.book.title}>
                    <BookCover src={item.book.coverUrl} title={item.book.title} />
                  </Link>
                  {list.ranked && <span className="book-card-rank">{index + 1}</span>}
                  {item.status && (
                    <span
                      className={'lib-tile-status tone-' + readingTone[item.status]}
                      title={label(item.status)}
                    />
                  )}
                  {item.rating !== null && (
                    <span className={'lib-tile-score score-' + scoreTone(item.rating)}>
                      {score.show(item.rating)}
                    </span>
                  )}
                  {own && (
                    <button
                      type="button"
                      className="lib-tile-edit"
                      aria-label={t('books.list.removeBook', { title: item.book.title })}
                      onClick={() =>
                        void actions
                          .removeFromList(list.id, item.book.id)
                          .catch((failure: unknown) => toast(error(failure), 'error'))
                      }
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
                <span className="lib-tile-title">{item.book.title}</span>
              </li>
            ))}
          </ul>
        ) : (
          <table className="lib-table">
            <tbody>
              {list.items.map((item, index) => (
                <tr key={item.book.id}>
                  <td className="col-cover">
                    <Link
                      href={bookHref(item.book)}
                      tabIndex={-1}
                      aria-hidden="true"
                      className="lib-cover book-lib-cover"
                    >
                      <BookCover src={item.book.coverUrl} title={item.book.title} size="S" />
                    </Link>
                  </td>
                  <td className="col-title">
                    <Link href={bookHref(item.book)} className="lib-title">
                      {list.ranked && index + 1 + '. '}
                      {item.book.title}
                    </Link>
                    <span className="lib-meta">
                      {item.status && (
                        <>
                          <span
                            className={'status-dot tone-' + readingTone[item.status]}
                            aria-hidden="true"
                          />
                          <span>{label(item.status)}</span>
                        </>
                      )}
                      <span className="lib-meta-extra">
                        {item.book.authors.length ? ' · ' + item.book.authors.join(', ') : ''}
                      </span>
                    </span>
                    {item.note && <span className="muted small">{item.note}</span>}
                  </td>
                  <td className={'col-score score-' + scoreTone(item.rating)}>
                    {item.rating !== null ? score.show(item.rating) : ''}
                  </td>
                  <td className="col-actions">
                    {own && (
                      <button
                        type="button"
                        className="icon-button small"
                        aria-label={t('books.list.removeBook', { title: item.book.title })}
                        onClick={() =>
                          void actions
                            .removeFromList(list.id, item.book.id)
                            .catch((failure: unknown) => toast(error(failure), 'error'))
                        }
                      >
                        <X size={15} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      ) : (
        <EmptyState icon={ListIcon} title={t('books.list.empty')} compact>
          <p>{t(own ? 'books.list.emptyOwn' : 'books.list.emptyOther')}</p>
        </EmptyState>
      )}
      {editing && <BookListDialog list={list} onClose={() => setEditing(false)} />}
    </section>
  );
}

/* ───────────────────────── Shelf ───────────────────────── */

/**
 * The reading library, built like the film/TV library: status navigation with counts, own
 * lists, filters, saved layout, list or grid, grouped by status. Used for /books/library and,
 * read-only for others, as the "Bücher" tab of a profile.
 */
export function BookShelf({ owner }: { owner?: PublicProfile }) {
  const { t, tp } = useI18n();
  const { session, loading } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const label = useReadingLabel();
  const [view, setView] = useState<View>('list');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  // The shared editor loads the whole book: all editions and the default one for new choices.
  const editor = useBookEditor();
  const setEditing = (entry: BookLibraryEntry) => editor.open(entry.book.id);
  const [term, setTerm] = useState(params.get('q') ?? '');
  const debounced = useDebounced(term.trim(), 300);
  useEffect(() => setView(readView()), []);
  const readOnly = !!owner && !owner.isSelf;
  const embedded = !!owner;
  const handle = owner ? encodeURIComponent(owner.username) : '';
  const libraryPath = readOnly ? '/books/users/' + handle + '/library' : '/books/library';
  const facetsPath = libraryPath + '/facets';
  const listsPath = readOnly ? '/books/users/' + handle + '/lists' : '/books/lists';
  const goalsPath = readOnly ? '/books/users/' + handle + '/goals' : '/books/goals';
  const status = (params.get('status') ?? '') as ReadingStatus | '';
  const favorite = params.get('favorite') ?? '';
  const sort = params.get('sort') ?? '';
  const maxPages = params.get('maxPages') ?? '';
  const q = params.get('q') ?? '';
  const listId = params.get('list') ?? '';
  function update(next: Record<string, string>) {
    const value = new URLSearchParams(params.toString());
    for (const [key, item] of Object.entries(next)) {
      if (item) value.set(key, item);
      else value.delete(key);
    }
    const search = value.toString();
    router.replace(path + (search ? '?' + search : ''), { scroll: false });
  }
  useEffect(() => {
    if (debounced !== q) update({ q: debounced });
  }, [debounced]);
  function changeView(value: View) {
    setView(value);
    try {
      localStorage.setItem('taleshelf-book-shelf-view', value);
    } catch {
      /* Per-browser convenience only. */
    }
  }
  const viewer = session.user?.id ?? null;
  const enabled = readOnly || !!session.user;
  const libraryAllowed = !readOnly || !!owner?.access.library;
  const listsAllowed = !readOnly || !!owner?.access.lists;
  const facets = useQuery({
    queryKey: ['book-facets', facetsPath, viewer],
    enabled: enabled && libraryAllowed,
    queryFn: () => api<BookLibraryFacets>(facetsPath),
  });
  const lists = useQuery({
    queryKey: ['book-lists', listsPath, viewer],
    enabled: enabled && listsAllowed,
    queryFn: () => api<{ items: BookListSummary[] }>(listsPath),
  });
  const pageSize = view === 'grid' ? 60 : 50;
  const query = useInfiniteQuery({
    queryKey: ['book-library', libraryPath, viewer, status, favorite, sort, maxPages, q, pageSize],
    enabled: enabled && libraryAllowed && !listId,
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api<Page<BookLibraryEntry>>(
        libraryPath +
          '?' +
          new URLSearchParams({
            page: String(pageParam),
            pageSize: String(pageSize),
            ...(status ? { status } : {}),
            ...(favorite ? { favorite } : {}),
            ...(sort ? { sort } : {}),
            ...(maxPages ? { maxPages } : {}),
            ...(q ? { q } : {}),
          }),
      ),
    getNextPageParam: (last) => last.nextPage ?? undefined,
  });
  const counts = useMemo(
    () => new Map((facets.data?.statuses ?? []).map((item) => [item.status, item.count])),
    [facets.data],
  );
  const items = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);
  // Like the film library: grouped by status unless one status is chosen or another order is set.
  const groups = useMemo(() => {
    if (status || (sort && sort !== 'updated'))
      return [{ status: (status || null) as ReadingStatus | null, heartOnly: false, items }];
    return [
      ...readingOrder.map((value) => ({
        status: value as ReadingStatus | null,
        heartOnly: false,
        items: items.filter((entry) => entry.status === value),
      })),
      // Pure favourites (no status) only show up among the favourites, in a group of their own.
      { status: null, heartOnly: true, items: items.filter((entry) => entry.status === null) },
    ].filter((group) => group.items.length > 0);
  }, [items, status, sort]);
  const ordered = useMemo(
    () => groups.flatMap((group) => group.items.map((entry) => entry.book.id)),
    [groups],
  );
  const { selecting, selected, selection, selectMany, clear, stop, toggleMode } = useBulkSelection(
    ordered,
    params.toString(),
  );
  // Without own headings (another order) the whole shelf is one selectable group.
  const groupSelect = (group: (typeof groups)[number], name: string) =>
    selection && (
      <SelectCheck
        className="lib-group-select"
        label={t('bulk.selectAll', { group: name })}
        checked={group.items.every((entry) => selection.has(entry.book.id))}
        mixed={group.items.some((entry) => selection.has(entry.book.id))}
        onChange={(on) =>
          selectMany(
            group.items.map((entry) => entry.book.id),
            on,
          )
        }
      />
    );
  if (!enabled)
    return (
      <div className="container page">
        <PageHeader title={t('books.myShelf')} />
        {!loading && (
          <LoginPrompt
            title={t('books.libraryGateTitle')}
            text={t('books.gateText')}
            returnTo="/books/library"
          />
        )}
      </div>
    );
  const filtered = !!(status || favorite || q || maxPages);
  const extraFilters = [favorite, sort, maxPages].filter(Boolean).length;
  const viewSwitch = (
    <div className="view-switch" role="group" aria-label={t('lib.view')}>
      <button
        type="button"
        aria-pressed={view === 'list'}
        onClick={() => changeView('list')}
        aria-label={t('lib.listView')}
      >
        <List size={17} />
      </button>
      <button
        type="button"
        aria-pressed={view === 'grid'}
        onClick={() => changeView('grid')}
        aria-label={t('lib.gridView')}
      >
        <LayoutGrid size={17} />
      </button>
    </div>
  );
  const filterControls = (prefix: string) => (
    <>
      <label className="check-row">
        <input
          type="checkbox"
          checked={!!favorite}
          onChange={(event) => update({ favorite: event.target.checked ? '1' : '', list: '' })}
        />
        <Heart size={14} aria-hidden="true" /> {t('books.shelf.favoritesOnly')}
      </label>
      <div className="field">
        <label htmlFor={prefix + '-sort'}>{t('lib.sort')}</label>
        <Select
          id={prefix + '-sort'}
          value={sort || 'updated'}
          onValueChange={(value) => update({ sort: value === 'updated' ? '' : value })}
          options={sorts.map((value) => ({
            value,
            label: t(('books.sort.' + value) as MessageKey),
          }))}
        />
      </div>
      <div className="field">
        <label htmlFor={prefix + '-pages'}>{t('books.shelf.maxPages')}</label>
        <Select
          id={prefix + '-pages'}
          value={maxPages || 'all'}
          onValueChange={(value) => update({ maxPages: value === 'all' ? '' : value })}
          options={[
            { value: 'all', label: t('common.all') },
            ...pageLimits.map((value) => ({
              value,
              label: t('books.shelf.upToPages', { count: value }),
            })),
          ]}
        />
      </div>
    </>
  );
  const toolbarActions = (
    <div className="library-toolbar-actions">
      {!readOnly && !embedded && (
        <>
          <Button asChild variant="secondary" size="sm">
            <a href="/api/books/export" download="taleshelf-books.json">
              <Download size={15} /> {t('books.export')}
            </a>
          </Button>
          <Button asChild size="sm">
            <Link href="/books">
              <Plus size={15} /> {t('books.addBook')}
            </Link>
          </Button>
        </>
      )}
      {!readOnly && libraryAllowed && !listId && (
        <Button
          variant={selecting ? 'primary' : 'secondary'}
          size="sm"
          aria-pressed={selecting}
          onClick={toggleMode}
        >
          <CheckSquare size={15} /> {t(selecting ? 'bulk.done' : 'bulk.select')}
        </Button>
      )}
      {viewSwitch}
    </div>
  );
  const content = (
    <>
      {!embedded && <LibrarySwitch current="books" />}
      {embedded ? (
        <div className="library-toolbar">
          <p className="muted small">
            {facets.data ? tp('books.shelf.count', facets.data.total) : ''}
          </p>
          {toolbarActions}
        </div>
      ) : (
        <PageHeader
          title={t('books.myShelf')}
          description={
            facets.data ? tp('books.shelf.count', facets.data.total) : t('books.libraryIntro')
          }
          actions={toolbarActions}
        />
      )}
      <div className="library-layout">
        <aside className="library-side" aria-label={t('lib.filters')}>
          <div className="input-icon">
            <Search size={16} aria-hidden="true" />
            <label htmlFor="book-shelf-search" className="sr-only">
              {t('books.filterPlaceholder')}
            </label>
            <input
              id="book-shelf-search"
              type="search"
              placeholder={t('books.shelf.search')}
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              maxLength={120}
              disabled={!!listId}
            />
          </div>
          {libraryAllowed && (
            <nav className="side-lists" aria-label={t('books.filterStatus')}>
              <button
                type="button"
                aria-current={!status && !listId && !favorite ? 'true' : undefined}
                onClick={() => update({ status: '', list: '', favorite: '' })}
              >
                <span>{t('common.all')}</span>
                <span className="count">{facets.data?.total ?? ''}</span>
              </button>
              {readingOrder.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-current={status === value && !listId ? 'true' : undefined}
                  onClick={() => update({ status: value, list: '' })}
                >
                  <span>
                    <span className={'status-dot tone-' + readingTone[value]} aria-hidden="true" />
                    {label(value)}
                  </span>
                  <span className="count">{counts.get(value) ?? 0}</span>
                </button>
              ))}
              <button
                type="button"
                aria-current={favorite && !status && !listId ? 'true' : undefined}
                onClick={() => update({ favorite: '1', status: '', list: '' })}
              >
                <span>
                  <Heart size={13} className="lib-heart" aria-hidden="true" />
                  {t('panel.favorites')}
                </span>
                <span className="count">{facets.data?.favorites ?? 0}</span>
              </button>
            </nav>
          )}
          {listsAllowed && (
            <nav className="side-lists custom-lists-nav" aria-label={t('books.list.heading')}>
              <p className="side-label">{t('books.list.heading')}</p>
              {lists.data?.items.map((list) => (
                <button
                  key={list.id}
                  type="button"
                  aria-current={listId === list.id ? 'true' : undefined}
                  onClick={() => update({ list: list.id, status: '' })}
                >
                  <span>
                    {list.visibility === 'PRIVATE' ? (
                      <Lock size={13} aria-label={t('lists.private')} />
                    ) : (
                      <ListIcon size={13} aria-hidden="true" />
                    )}
                    {list.name}
                  </span>
                  <span className="count">{list.count}</span>
                </button>
              ))}
              {lists.data && !lists.data.items.length && (
                <p className="muted small side-note">
                  {readOnly ? t('books.list.noneOther') : t('books.list.none')}
                </p>
              )}
              {!readOnly && (
                <button type="button" className="side-add" onClick={() => setCreating(true)}>
                  <span>
                    <Plus size={14} aria-hidden="true" /> {t('books.list.new')}
                  </span>
                </button>
              )}
            </nav>
          )}
          {!listId && libraryAllowed && (
            <>
              <div className="side-filters">{filterControls('side')}</div>
              <Button
                variant="secondary"
                className="mobile-filter-button"
                onClick={() => setFiltersOpen(true)}
              >
                <SlidersHorizontal size={16} /> {t('lib.filters')}
                {extraFilters ? ' (' + extraFilters + ')' : ''}
              </Button>
            </>
          )}
        </aside>
        <div className="library-main">
          {libraryAllowed && !listId && <GoalsPanel source={goalsPath} readOnly={readOnly} />}
          {listId ? (
            listsAllowed ? (
              <BookListView
                id={listId}
                readOnly={readOnly}
                view={view}
                onDeleted={() => update({ list: '' })}
              />
            ) : null
          ) : !libraryAllowed ? (
            <EmptyState icon={Lock} title={t('books.shelf.locked')} compact />
          ) : (
            <>
              {filtered && (
                <div className="active-filters">
                  {q && <span className="chip">„{q}“</span>}
                  {status && <span className="chip">{label(status)}</span>}
                  {favorite && <span className="chip">{t('panel.favorites')}</span>}
                  {maxPages && (
                    <span className="chip">{t('books.shelf.upToPages', { count: maxPages })}</span>
                  )}
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => {
                      setTerm('');
                      router.replace(path, { scroll: false });
                    }}
                  >
                    <X size={14} /> {t('lib.resetFilters')}
                  </button>
                </div>
              )}
              {query.error ? (
                <ErrorState error={query.error} onRetry={() => void query.refetch()} />
              ) : query.isPending ? (
                <div className="lib-loading" role="status" aria-label={t('lib.loading')}>
                  {Array.from({ length: 6 }, (_, index) => (
                    <div key={index} className="skeleton lib-skeleton" />
                  ))}
                </div>
              ) : !items.length ? (
                filtered ? (
                  <EmptyState icon={Search} title={t('books.shelfNoMatch')}>
                    <p>{t('books.shelfNoMatchText')}</p>
                  </EmptyState>
                ) : readOnly ? (
                  <EmptyState icon={LibraryIcon} title={t('books.profileEmpty')}>
                    <p>{t('books.profileEmptyText')}</p>
                  </EmptyState>
                ) : (
                  <EmptyState
                    icon={BookMarked}
                    title={t('books.shelfEmpty')}
                    action={
                      <Button asChild>
                        <Link href="/books">{t('books.findBooks')}</Link>
                      </Button>
                    }
                  >
                    <p>{t('books.shelfEmptyText')}</p>
                  </EmptyState>
                )
              ) : (
                <>
                  {groups.map((group) => (
                    <section
                      key={group.status ?? (group.heartOnly ? 'heart' : 'all')}
                      className="lib-group"
                      aria-labelledby={
                        'book-group-' + (group.status ?? (group.heartOnly ? 'heart' : 'all'))
                      }
                    >
                      {group.heartOnly && (
                        <h2 id="book-group-heart" className="lib-group-title">
                          {groupSelect(group, t('bq.noStatus'))}
                          <Heart size={13} fill="currentColor" aria-hidden="true" />
                          {t('bq.noStatus')}
                          <span className="count">{group.items.length}</span>
                        </h2>
                      )}
                      {group.status && (
                        <h2 id={'book-group-' + group.status} className="lib-group-title">
                          {groupSelect(group, label(group.status))}
                          <span
                            className={'status-dot tone-' + readingTone[group.status]}
                            aria-hidden="true"
                          />
                          {label(group.status)}
                          <span className="count">
                            {counts.get(group.status) ?? group.items.length}
                          </span>
                        </h2>
                      )}
                      {selecting && !group.status && !group.heartOnly && (
                        <h2 id="book-group-all" className="lib-group-title">
                          {groupSelect(group, t('common.all'))}
                          {t('common.all')}
                          <span className="count">{group.items.length}</span>
                        </h2>
                      )}
                      {view === 'list' ? (
                        <ShelfTable
                          entries={group.items}
                          readOnly={readOnly}
                          selection={selection}
                          onEdit={setEditing}
                        />
                      ) : (
                        <ShelfGrid
                          entries={group.items}
                          readOnly={readOnly}
                          selection={selection}
                          onEdit={setEditing}
                        />
                      )}
                    </section>
                  ))}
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
                </>
              )}
            </>
          )}
        </div>
      </div>
      {selecting && (
        <BookBulkBar
          selected={selected}
          lists={lists.data?.items ?? []}
          onClear={clear}
          onClose={stop}
        />
      )}
      {selecting && <p className="caption bulk-hint">{t('bulk.hint')}</p>}
      <Dialog open={filtersOpen} onOpenChange={setFiltersOpen} title={t('lib.filters')} size="sm">
        <div className="dialog-filters">
          {filterControls('sheet')}
          <Button onClick={() => setFiltersOpen(false)}>{t('common.done')}</Button>
        </div>
      </Dialog>
      {creating && (
        <BookListDialog
          list={null}
          onClose={() => setCreating(false)}
          onSaved={(list) => update({ list: list.id, status: '' })}
        />
      )}
    </>
  );
  return embedded ? content : <div className="container page books-page">{content}</div>;
}
export function BookLibrary() {
  return <BookShelf />;
}
/** "Bücher" tab of a profile: the same shelf, read-only for others. */
export function ProfileBooks({ username }: { username: string }) {
  return (
    <ProfileShell username={username} tab="books">
      {(profile) => <BookShelf owner={profile} />}
    </ProfileShell>
  );
}
