'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckSquare,
  Heart,
  LayoutGrid,
  Library as LibraryIcon,
  List,
  ListPlus,
  ListVideo as ListIcon,
  MonitorPlay,
  Lock,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
  AlarmClock,
} from 'lucide-react';
import { Button, Dialog, Select } from '@filmary/ui';
import type {
  CustomListDetail,
  CustomListSummary,
  LibraryEntry,
  LibraryFacets,
  LibraryPage,
  PublicProfile,
  TrackingStatus,
} from '@filmary/contracts';
import { api } from '../lib/api';
import { scoreTone, statusOrder, statusTone, year } from '../lib/format';
import { useActions } from '../lib/hooks';
import { useScore } from '../lib/score';
import { useI18n, type MessageKey } from '../i18n';
import { useSession } from './providers';
import { useEditor } from './list-editor';
import { PosterImage } from './media';
import { useDebounced } from './search-palette';
import { EmptyState, ErrorState, LoadMore, LoginPrompt, PageHeader } from './states';
import { LibrarySwitch } from './library-switch';
import { useToast } from './toast';
import { ProfileShell } from './profile';
import { LockedSection } from './privacy';
import { SavedViews } from './watch-tools';
import { useStreaming } from './streaming';
import { PlanBadges } from './plan';
import { TagNav } from './tags';
import { CompanionNav } from './companions';
import { BulkBar } from './library-bulk';
import { mediaHref } from '../lib/links';
/** Bulk selection (own library): by title, with shift-click ranges. */
type Selection = { has: (id: string) => boolean; toggle: (id: string, range: boolean) => void };

const sortOptions: { id: string; key: MessageKey }[] = [
  { id: 'updated', key: 'lib.sortUpdated' },
  { id: 'added', key: 'lib.sortAdded' },
  { id: 'title', key: 'lib.sortTitle' },
  { id: 'rating', key: 'lib.sortRating' },
  { id: 'community', key: 'lib.sortCommunity' },
  { id: 'release', key: 'lib.sortRelease' },
  { id: 'priority', key: 'plan.sort' },
];
type View = 'list' | 'grid';
function readView(): View {
  try {
    return localStorage.getItem('filmary-library-view') === 'grid' ? 'grid' : 'list';
  } catch {
    return 'list';
  }
}
/** Completed rewatches of a series as a compact count next to its progress. */
function RewatchBadge({ count }: { count: number }) {
  const { tp } = useI18n();
  if (!count) return null;
  const label = tp('lib.rewatches', count);
  return (
    <span className="rewatch-badge" title={label} aria-label={label}>
      <RotateCcw size={11} strokeWidth={2.6} aria-hidden="true" />
      {count}
    </span>
  );
}
function ProgressCell({ entry, readOnly }: { entry: LibraryEntry; readOnly: boolean }) {
  const { t, error } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (entry.media.type === 'MOVIE')
    return (
      <span className="lib-progress-text">
        {entry.watchCount
          ? entry.watchCount === 1
            ? t('lib.watchedOnce')
            : t('lib.watchedTimes', { count: entry.watchCount })
          : '–'}
      </span>
    );
  const progress = entry.progress ?? { watched: 0, total: null };
  const done = progress.total !== null && progress.watched >= progress.total;
  const unknown = progress.total === null && progress.watched === 0;
  async function next() {
    setBusy(true);
    try {
      await actions.next(entry.mediaId);
      toast(t('toast.episodeNumber', { title: entry.media.title, number: progress.watched + 1 }));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="lib-progress">
      <span className="lib-progress-text">
        {unknown ? (
          <span className="muted" title={t('lib.unknownTotal')}>
            –
          </span>
        ) : (
          <>
            {progress.watched}
            <span className="muted">/{progress.total ?? '?'}</span>
          </>
        )}
      </span>
      <RewatchBadge count={entry.rewatchCount} />
      {!done && !readOnly && (
        <button
          type="button"
          className="plus-one"
          onClick={() => void next()}
          disabled={busy}
          aria-label={t('home.plusOneAria', { title: entry.media.title })}
          title={t('lib.plusOne')}
        >
          <Plus size={13} strokeWidth={2.8} />
        </button>
      )}
    </span>
  );
}
function EntryTable({
  entries,
  readOnly,
  selection,
}: {
  entries: LibraryEntry[];
  readOnly: boolean;
  selection?: Selection;
}) {
  const { t, f, status, typeLabel } = useI18n();
  const editor = useEditor();
  const score = useScore();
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
            {t('lib.colProgress')}
          </th>
          <th scope="col" className="col-type">
            {t('lib.colType')}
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
        {entries.map((entry) => {
          const progress = entry.progress;
          const percent = progress?.total
            ? Math.min(100, (progress.watched / progress.total) * 100)
            : 0;
          return (
            <tr
              key={entry.id}
              className={selection?.has(entry.mediaId) ? 'is-selected' : undefined}
            >
              {selection && (
                <td className="col-select">
                  <SelectCheck
                    checked={selection.has(entry.mediaId)}
                    label={t('bulk.selectItem', { title: entry.media.title })}
                    onChange={(_, range) => selection.toggle(entry.mediaId, range)}
                  />
                </td>
              )}
              <td className="col-cover">
                <Link
                  href={mediaHref({
                    id: entry.mediaId,
                    title: entry.media.title,
                    type: entry.media.type,
                  })}
                  tabIndex={-1}
                  aria-hidden="true"
                  className="lib-cover"
                >
                  <PosterImage
                    path={entry.media.posterPath}
                    title={entry.media.title}
                    type={entry.media.type}
                    size="w92"
                  />
                </Link>
              </td>
              <td className="col-title">
                <Link
                  href={mediaHref({
                    id: entry.mediaId,
                    title: entry.media.title,
                    type: entry.media.type,
                  })}
                  className="lib-title"
                >
                  {entry.media.title}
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
                  {entry.status && (
                    <span
                      className={'status-dot tone-' + statusTone[entry.status]}
                      aria-hidden="true"
                    />
                  )}
                  <span>
                    {entry.status ? status(entry.status, entry.media.type) : t('lib.favoriteOnly')}
                  </span>
                  <span className="lib-meta-extra">
                    {[year(entry.media.releaseDate), entry.media.genres[0]]
                      .filter(Boolean)
                      .map((part) => ' · ' + part)}
                  </span>
                  {!readOnly && <PlanBadges entry={entry} />}
                </span>
                {entry.media.type === 'TV' && progress?.total ? (
                  <span className="progress thin" aria-hidden="true">
                    <span style={{ width: percent + '%' }} />
                  </span>
                ) : null}
              </td>
              <td className={'col-score score-' + scoreTone(entry.rating)}>
                {entry.rating !== null ? (
                  score.show(entry.rating)
                ) : (
                  <span className="muted">–</span>
                )}
              </td>
              <td className="col-progress">
                <ProgressCell entry={entry} readOnly={readOnly} />
              </td>
              <td className="col-type">{typeLabel(entry.media.type)}</td>
              <td className="col-updated">{f.date(entry.updatedAt, true)}</td>
              <td className="col-actions">
                {!readOnly && (
                  <button
                    type="button"
                    className="icon-button small"
                    onClick={() => editor.open(entry.media)}
                    aria-label={t('lib.editAria', { title: entry.media.title })}
                  >
                    <Pencil size={15} />
                  </button>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
function EntryGrid({
  entries,
  readOnly,
  selection,
}: {
  entries: LibraryEntry[];
  readOnly: boolean;
  selection?: Selection;
}) {
  const { t, status } = useI18n();
  const editor = useEditor();
  const score = useScore();
  return (
    <ul className="lib-grid">
      {entries.map((entry) => {
        const progress = entry.progress;
        const percent = progress?.total
          ? Math.min(100, (progress.watched / progress.total) * 100)
          : 0;
        return (
          <li
            key={entry.id}
            className={'lib-tile' + (selection?.has(entry.mediaId) ? ' is-selected' : '')}
          >
            <div className="lib-tile-cover">
              {selection && (
                <SelectCheck
                  className="lib-tile-select"
                  checked={selection.has(entry.mediaId)}
                  label={t('bulk.selectItem', { title: entry.media.title })}
                  onChange={(_, range) => selection.toggle(entry.mediaId, range)}
                />
              )}
              <Link
                href={mediaHref({
                  id: entry.mediaId,
                  title: entry.media.title,
                  type: entry.media.type,
                })}
                aria-label={entry.media.title}
                tabIndex={selection ? -1 : undefined}
                onClick={(event) => {
                  // While selecting, the poster selects instead of opening the title.
                  if (!selection) return;
                  event.preventDefault();
                  selection.toggle(entry.mediaId, event.shiftKey);
                }}
              >
                <PosterImage
                  path={entry.media.posterPath}
                  title={entry.media.title}
                  type={entry.media.type}
                />
              </Link>
              {entry.status && (
                <span
                  className={'lib-tile-status tone-' + statusTone[entry.status]}
                  title={status(entry.status, entry.media.type)}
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
              {!readOnly && (
                <button
                  type="button"
                  className="lib-tile-edit"
                  onClick={() => editor.open(entry.media)}
                  aria-label={t('lib.editAria', { title: entry.media.title })}
                >
                  <Pencil size={14} />
                </button>
              )}
              {entry.media.type === 'TV' &&
                progress &&
                (progress.total !== null || progress.watched > 0) && (
                  <span className="lib-tile-progress">
                    <span className="progress thin" aria-hidden="true">
                      <span style={{ width: percent + '%' }} />
                    </span>
                    <span>
                      {progress.watched}/{progress.total ?? '?'}
                    </span>
                    <RewatchBadge count={entry.rewatchCount} />
                  </span>
                )}
            </div>
            <span className="lib-tile-title">{entry.media.title}</span>
            {!readOnly &&
              (entry.priority > 0 ||
                entry.snoozedUntil ||
                entry.bingeWait ||
                entry.tags.length > 0 ||
                entry.companions.friends.length + entry.companions.names.length > 0) && (
                <span className="lib-tile-plan">
                  <PlanBadges entry={entry} />
                </span>
              )}
          </li>
        );
      })}
    </ul>
  );
}
function FilterControls({
  facets,
  params,
  update,
  idPrefix,
  own = false,
}: {
  facets: LibraryFacets | undefined;
  params: URLSearchParams;
  update: (next: Record<string, string>) => void;
  idPrefix: string;
  /** The own library: offers the subscription filter. */
  own?: boolean;
}) {
  const { t } = useI18n();
  const streaming = useStreaming();
  const subscribed = params.get('subscribed') === 'true';
  const type = params.get('type') ?? '';
  const types: [string, MessageKey][] = [
    ['', 'common.all'],
    ['MOVIE', 'common.movies'],
    ['TV', 'common.shows'],
  ];
  return (
    <>
      <fieldset className="side-group">
        <legend>{t('lib.type')}</legend>
        <div className="segmented" role="group">
          {types.map(([value, key]) => (
            <button
              key={value}
              type="button"
              aria-pressed={type === value}
              onClick={() => update({ type: value, genre: '' })}
            >
              {t(key)}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="side-group">
        <label htmlFor={idPrefix + '-genre'} className="side-label">
          {t('lib.genre')}
        </label>
        <Select
          id={idPrefix + '-genre'}
          value={params.get('genre') ?? ''}
          onValueChange={(value) => update({ genre: value })}
        >
          <option value="">{t('lib.allGenres')}</option>
          {facets?.genres.map((genre) => (
            <option key={genre.id} value={genre.id}>
              {genre.name} ({genre.count})
            </option>
          ))}
        </Select>
      </div>
      <div className="side-group">
        <label htmlFor={idPrefix + '-sort'} className="side-label">
          {t('lib.sort')}
        </label>
        <Select
          id={idPrefix + '-sort'}
          value={params.get('sort') ?? 'updated'}
          onValueChange={(value) => update({ sort: value === 'updated' ? '' : value })}
        >
          {sortOptions.map((option) => (
            <option key={option.id} value={option.id}>
              {t(option.key)}
            </option>
          ))}
        </Select>
      </div>
      <div className="side-group">
        <label htmlFor={idPrefix + '-runtime'} className="side-label">
          {t('watch.maxRuntime')}
        </label>
        <Select
          id={idPrefix + '-runtime'}
          value={params.get('maxRuntime') ?? ''}
          onValueChange={(value) => update({ maxRuntime: value })}
        >
          <option value="">{t('common.all')}</option>
          {[30, 45, 60, 90, 120, 180].map((minutes) => (
            <option key={minutes} value={minutes}>
              {t('watch.minutes', { count: minutes })}
            </option>
          ))}
        </Select>
      </div>
      <label className="check-row">
        <input
          type="checkbox"
          checked={params.get('favorite') === 'true'}
          onChange={(event) => update({ favorite: event.target.checked ? 'true' : '' })}
        />
        <Heart size={14} /> {t('lib.onlyFavorites')}{' '}
        {facets ? <span className="muted">({facets.favorites})</span> : null}
      </label>
      {own && (facets?.snoozed || params.get('snoozed') === 'only') ? (
        <label className="check-row">
          <input
            type="checkbox"
            checked={params.get('snoozed') === 'only'}
            onChange={(event) => update({ snoozed: event.target.checked ? 'only' : '' })}
          />
          <AlarmClock size={14} /> {t('plan.showSnoozed')}{' '}
          <span className="muted">({facets?.snoozed ?? 0})</span>
        </label>
      ) : null}
      {own && (streaming.activeIds.size > 0 || subscribed) && (
        <label className="check-row">
          <input
            type="checkbox"
            checked={subscribed}
            onChange={(event) => update({ subscribed: event.target.checked ? 'true' : '' })}
          />
          <MonitorPlay size={14} /> {t('lib.subscribed')}
        </label>
      )}
    </>
  );
}
function ListDialog({
  open,
  onOpenChange,
  list,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  list?: CustomListSummary;
  onSaved?: (list: CustomListSummary) => void;
}) {
  const { t, error: describe } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const [name, setName] = useState(list?.name ?? '');
  const [description, setDescription] = useState(list?.description ?? '');
  const [hidden, setHidden] = useState(list?.private ?? false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!open) return;
    setName(list?.name ?? '');
    setDescription(list?.description ?? '');
    setHidden(list?.private ?? false);
    setProblem('');
  }, [open, list]);
  async function submit() {
    setBusy(true);
    setProblem('');
    try {
      const value = { name: name.trim(), description: description.trim(), private: hidden };
      const saved = list
        ? await actions.updateList(list.id, value)
        : await actions.createList(value);
      toast(list ? t('lists.saved') : t('lists.created', { name: saved.name }));
      onSaved?.(saved);
      onOpenChange(false);
    } catch (failure) {
      setProblem(describe(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={list ? t('lists.edit') : t('lists.new')}
      size="sm"
    >
      <form
        className="dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="field">
          <label htmlFor="list-name">{t('lists.name')}</label>
          <input
            id="list-name"
            value={name}
            maxLength={60}
            required
            placeholder={t('lists.newPlaceholder')}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="list-description">{t('lists.description')}</label>
          <textarea
            id="list-description"
            rows={3}
            maxLength={500}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
        <label className="check-row">
          <input
            type="checkbox"
            checked={hidden}
            onChange={(event) => setHidden(event.target.checked)}
          />
          <Lock size={14} /> {t('lists.privateLabel')}
        </label>
        {problem && (
          <p className="form-error" role="alert">
            {problem}
          </p>
        )}
        <div className="button-row end">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={busy || !name.trim()}>
            {busy ? t('common.saving') : t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
function CustomListView({
  id,
  source,
  readOnly,
  view,
  onDeleted,
}: {
  id: string;
  source: string;
  readOnly: boolean;
  view: View;
  onDeleted: () => void;
}) {
  const { t, tp, f, status, typeLabel, error: describe } = useI18n();
  const { session } = useSession();
  const actions = useActions();
  const toast = useToast();
  const score = useScore();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const query = useQuery({
    queryKey: ['list', source, id, session.user?.id ?? null],
    queryFn: () => api<CustomListDetail>(source + '/' + id),
  });
  if (query.isPending) return <div className="skeleton skeleton-block" />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const list = query.data;
  async function remove(mediaId: string, title: string) {
    try {
      await actions.removeFromList(list.id, mediaId);
      toast(t('lists.itemRemoved', { title, list: list.name }));
    } catch (failure) {
      toast(describe(failure), 'error');
    }
  }
  return (
    <section className="custom-list" aria-labelledby="custom-list-title">
      <header className="custom-list-head">
        <div>
          <h2 id="custom-list-title">
            {list.name}
            {list.private && <Lock size={15} aria-label={t('lists.private')} />}
          </h2>
          <p className="muted small">
            {tp('common.titles', list.count)} ·{' '}
            {t('lists.updated', { date: f.date(list.updatedAt) ?? '' })}
          </p>
          {list.description && <p className="custom-list-description">{list.description}</p>}
        </div>
        {!readOnly && (
          <div className="button-row">
            <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
              <Pencil size={14} /> {t('common.edit')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirm(true)}>
              <Trash2 size={14} /> {t('common.remove')}
            </Button>
          </div>
        )}
      </header>
      {list.items.length === 0 ? (
        <EmptyState icon={ListPlus} title={t('lists.emptyTitle')}>
          <p>{readOnly ? t('lists.emptyOther') : t('lists.emptyText')}</p>
        </EmptyState>
      ) : view === 'grid' ? (
        <ul className="lib-grid">
          {list.items.map(({ media, entry }) => (
            <li key={media.id} className="lib-tile">
              <div className="lib-tile-cover">
                <Link href={mediaHref(media)} aria-label={media.title}>
                  <PosterImage path={media.posterPath} title={media.title} type={media.type} />
                </Link>
                {entry?.status && (
                  <span
                    className={'lib-tile-status tone-' + statusTone[entry.status]}
                    title={status(entry.status, media.type)}
                  />
                )}
                {entry?.rating != null && (
                  <span className={'lib-tile-score score-' + scoreTone(entry.rating)}>
                    {score.show(entry.rating)}
                  </span>
                )}
                {!readOnly && (
                  <button
                    type="button"
                    className="lib-tile-edit"
                    onClick={() => void remove(media.id, media.title)}
                    aria-label={t('lists.removeItem', { title: media.title })}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <span className="lib-tile-title">{media.title}</span>
            </li>
          ))}
        </ul>
      ) : (
        <table className="lib-table">
          <thead>
            <tr>
              <th scope="col" className="col-title" colSpan={2}>
                {t('lib.colTitle')}
              </th>
              <th scope="col" className="col-score">
                {t('lib.colScore')}
              </th>
              <th scope="col" className="col-type">
                {t('lib.colType')}
              </th>
              <th scope="col" className="col-updated">
                {t('lists.added')}
              </th>
              <th scope="col" className="col-actions">
                <span className="sr-only">{t('lib.colActions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {list.items.map(({ media, entry, addedAt }) => (
              <tr key={media.id}>
                <td className="col-cover">
                  <Link
                    href={mediaHref(media)}
                    tabIndex={-1}
                    aria-hidden="true"
                    className="lib-cover"
                  >
                    <PosterImage
                      path={media.posterPath}
                      title={media.title}
                      type={media.type}
                      size="w92"
                    />
                  </Link>
                </td>
                <td className="col-title">
                  <Link href={mediaHref(media)} className="lib-title">
                    {media.title}
                  </Link>
                  <span className="lib-meta">
                    {entry?.status && (
                      <span
                        className={'status-dot tone-' + statusTone[entry.status]}
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {entry?.status ? status(entry.status, media.type) : t('lists.notListed')}
                    </span>
                    <span className="lib-meta-extra">
                      {[year(media.releaseDate), media.genres[0]]
                        .filter(Boolean)
                        .map((part) => ' · ' + part)}
                    </span>
                  </span>
                </td>
                <td className={'col-score score-' + scoreTone(entry?.rating ?? null)}>
                  {entry?.rating != null ? (
                    score.show(entry.rating)
                  ) : (
                    <span className="muted">–</span>
                  )}
                </td>
                <td className="col-type">{typeLabel(media.type)}</td>
                <td className="col-updated">{f.date(addedAt, true)}</td>
                <td className="col-actions">
                  {!readOnly && (
                    <button
                      type="button"
                      className="icon-button small"
                      onClick={() => void remove(media.id, media.title)}
                      aria-label={t('lists.removeItem', { title: media.title })}
                    >
                      <X size={15} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!readOnly && (
        <>
          <ListDialog open={editing} onOpenChange={setEditing} list={list} />
          <Dialog
            open={confirm}
            onOpenChange={setConfirm}
            title={t('lists.deleteTitle', { name: list.name })}
            size="sm"
          >
            <p className="muted">{t('lists.deleteText')}</p>
            <div className="button-row end">
              <Button variant="ghost" onClick={() => setConfirm(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                onClick={() =>
                  void actions
                    .deleteList(list.id)
                    .then(() => {
                      toast(t('lists.deleted', { name: list.name }));
                      setConfirm(false);
                      onDeleted();
                    })
                    .catch((failure: unknown) => toast(describe(failure), 'error'))
                }
              >
                <Trash2 size={15} /> {t('common.remove')}
              </Button>
            </div>
          </Dialog>
        </>
      )}
    </section>
  );
}
/**
 * The library: own (editable) at /library and in the own profile, read-only on visible profiles
 * of other people. Private titles and notes never reach other viewers (enforced by the API).
 */
export function Library({ owner }: { owner?: PublicProfile }) {
  const { t, tp, status: statusLabel } = useI18n();
  const { session, loading } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const [view, setView] = useState<View>('list');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [term, setTerm] = useState(params.get('q') ?? '');
  const debounced = useDebounced(term.trim(), 300);
  useEffect(() => setView(readView()), []);
  const readOnly = !!owner && !owner.isSelf;
  const embedded = !!owner;
  const base = readOnly ? '/users/' + owner.username : '/library';
  const listSource = readOnly ? '/users/' + owner.username + '/lists' : '/lists';
  const status = (params.get('status') ?? '') as TrackingStatus | '';
  const type = params.get('type') ?? '';
  const genre = params.get('genre') ?? '';
  const favorite = params.get('favorite') ?? '';
  const sort = params.get('sort') ?? '';
  const maxRuntime = params.get('maxRuntime') ?? '';
  // Own library only: titles included in the active streaming subscriptions.
  const subscribed = readOnly ? '' : (params.get('subscribed') ?? '');
  const snoozedOnly = readOnly ? '' : (params.get('snoozed') ?? '');
  const tag = readOnly ? '' : (params.get('tag') ?? '');
  const companion = readOnly ? '' : (params.get('with') ?? '');
  const q = params.get('q') ?? '';
  const listId = params.get('list') ?? '';
  const main = useRef<HTMLDivElement>(null);
  /**
   * A new filter shows a new, often shorter list: from further down, go to its start instead of
   * staying at a scroll position the shorter page clamps to the footer.
   */
  function toResults() {
    const node = main.current;
    if (!node) return;
    const offset = parseFloat(getComputedStyle(node).getPropertyValue('--nav-offset')) || 0;
    const top = Math.max(0, node.getBoundingClientRect().top + window.scrollY - offset - 16);
    if (window.scrollY > top) window.scrollTo({ top });
  }
  function update(next: Record<string, string>) {
    toResults();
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
      localStorage.setItem('filmary-library-view', value);
    } catch {
      /* Per-browser convenience only. */
    }
  }
  const viewer = session.user?.id ?? null;
  const enabled = readOnly || !!session.user;
  const libraryAllowed = !readOnly || !!owner?.access.library;
  const listsAllowed = !readOnly || !!owner?.access.lists;
  const facets = useQuery({
    queryKey: ['library-facets', base, viewer, type],
    enabled: enabled && libraryAllowed,
    queryFn: () =>
      api<LibraryFacets>(
        (readOnly ? base + '/facets' : '/library/facets') + (type ? '?type=' + type : ''),
      ),
  });
  const lists = useQuery({
    queryKey: ['lists', listSource, viewer],
    enabled: enabled && listsAllowed,
    queryFn: () => api<{ items: CustomListSummary[] }>(listSource),
  });
  // Endless scrolling, AniList-like: pages walk the status groups in display order.
  const pageSize = 100;
  const query = useInfiniteQuery({
    queryKey: [
      'library',
      base,
      viewer,
      status,
      type,
      genre,
      favorite,
      sort,
      maxRuntime,
      subscribed,
      snoozedOnly,
      tag,
      companion,
      q,
    ],
    enabled: enabled && libraryAllowed && !listId,
    placeholderData: (previous) => previous,
    initialPageParam: 1,
    getNextPageParam: (last: LibraryPage) =>
      last.page < last.totalPages ? last.page + 1 : undefined,
    queryFn: ({ pageParam }) =>
      api<LibraryPage>(
        (readOnly ? base + '/library' : '/library') +
          '?' +
          new URLSearchParams({
            page: String(pageParam),
            pageSize: String(pageSize),
            ...(status ? {} : { group: 'status' }),
            ...(sort ? { sort } : {}),
            ...(maxRuntime ? { maxRuntime } : {}),
            ...(subscribed ? { subscribed } : {}),
            ...(snoozedOnly ? { snoozed: snoozedOnly } : {}),
            ...(tag ? { tag } : {}),
            ...(companion ? { with: companion } : {}),
            ...(status ? { status } : {}),
            ...(type ? { type } : {}),
            ...(genre ? { genre } : {}),
            ...(favorite ? { favorite } : {}),
            ...(q ? { q } : {}),
          }),
      ),
  });
  const counts = useMemo(
    () => new Map((facets.data?.statuses ?? []).map((item) => [item.status, item.count])),
    [facets.data],
  );
  const firstPage = query.data?.pages[0];
  // A refetch after an edit can shift entries across pages; each title appears once.
  const loaded = useMemo(() => {
    const seen = new Set<string>();
    return (query.data?.pages ?? [])
      .flatMap((item) => item.items)
      .filter((entry) => !seen.has(entry.mediaId) && !!seen.add(entry.mediaId));
  }, [query.data]);
  const groups = useMemo(() => {
    const items = loaded;
    if (status) return [{ status: status as TrackingStatus | null, items }];
    return [...statusOrder, null]
      .map((value) => ({
        status: value as TrackingStatus | null,
        items: items.filter((entry) => entry.status === value),
      }))
      .filter((group) => group.items.length > 0);
  }, [loaded, status]);
  // Bulk selection: in visible order, so shift-click selects the range in between.
  const ordered = useMemo(
    () => groups.flatMap((group) => group.items.map((entry) => entry.mediaId)),
    [groups],
  );
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [anchor, setAnchor] = useState<string | null>(null);
  const filterKey = params.toString();
  useEffect(() => setSelected([]), [filterKey]);
  function stopSelecting() {
    setSelecting(false);
    setSelected([]);
  }
  // Escape leaves the selection mode, like the close button of the bulk bar.
  useEffect(() => {
    if (!selecting) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('[role="dialog"]')) stopSelecting();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selecting]);
  function selectMany(ids: string[], on: boolean) {
    setSelected((current) =>
      on ? [...new Set([...current, ...ids])] : current.filter((id) => !ids.includes(id)),
    );
  }
  const selection: Selection | undefined = selecting
    ? {
        has: (id) => selected.includes(id),
        toggle: (id, range) => {
          const on = !selected.includes(id);
          const from = anchor ? ordered.indexOf(anchor) : -1;
          const to = ordered.indexOf(id);
          if (range && from >= 0 && to >= 0)
            selectMany(ordered.slice(Math.min(from, to), Math.max(from, to) + 1), on);
          else selectMany([id], on);
          setAnchor(id);
        },
      }
    : undefined;
  if (!enabled)
    return (
      <div className="container page">
        <PageHeader title={t('lib.title')} />
        {!loading && (
          <LoginPrompt title={t('lib.loginTitle')} text={t('lib.loginText')} returnTo="/library" />
        )}
      </div>
    );
  const filtered = !!(
    status ||
    type ||
    genre ||
    favorite ||
    q ||
    maxRuntime ||
    subscribed ||
    snoozedOnly ||
    tag ||
    companion
  );
  const extraFilters = [type, genre, favorite, sort, maxRuntime, subscribed, snoozedOnly].filter(
    Boolean,
  ).length;
  const genreName = facets.data?.genres.find((item) => item.id === genre)?.name;
  const selectToggle = !readOnly && !listId && (
    <Button
      variant={selecting ? 'primary' : 'secondary'}
      size="sm"
      aria-pressed={selecting}
      onClick={() => {
        setSelecting(!selecting);
        setSelected([]);
      }}
    >
      <CheckSquare size={15} /> {t(selecting ? 'bulk.done' : 'bulk.select')}
    </Button>
  );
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
  const content = (
    <>
      {!embedded && <LibrarySwitch current="screen" />}
      {embedded ? (
        <div className="library-toolbar">
          <p className="muted small">{facets.data ? tp('lib.count', facets.data.total) : ''}</p>
          <div className="library-toolbar-actions">
            {selectToggle}
            {viewSwitch}
          </div>
        </div>
      ) : (
        <PageHeader
          title={t('lib.title')}
          description={facets.data ? tp('lib.count', facets.data.total) : t('lib.private')}
          actions={
            <div className="library-toolbar-actions">
              {selectToggle}
              {viewSwitch}
            </div>
          }
        />
      )}
      <div className="library-layout">
        <aside className="library-side" aria-label={t('lib.filters')}>
          <div className="input-icon">
            <Search size={16} aria-hidden="true" />
            <label htmlFor="library-search" className="sr-only">
              {t('lib.searchLabel')}
            </label>
            <input
              id="library-search"
              type="search"
              placeholder={t('lib.search')}
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              maxLength={120}
              disabled={!!listId}
            />
          </div>
          {libraryAllowed && (
            <nav className="side-lists" aria-label={t('lib.lists')}>
              <button
                type="button"
                aria-current={!status && !listId ? 'true' : undefined}
                onClick={() => update({ status: '', list: '' })}
              >
                <span>{t('common.all')}</span>
                <span className="count">{facets.data?.total ?? ''}</span>
              </button>
              {statusOrder.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-current={status === value && !listId ? 'true' : undefined}
                  onClick={() => update({ status: value, list: '' })}
                >
                  <span>
                    <span className={'status-dot tone-' + statusTone[value]} aria-hidden="true" />
                    {statusLabel(value)}
                  </span>
                  <span className="count">{counts.get(value) ?? 0}</span>
                </button>
              ))}
            </nav>
          )}
          {listsAllowed && (
            <nav className="side-lists custom-lists-nav" aria-label={t('lists.title')}>
              <p className="side-label">{t('lists.title')}</p>
              {lists.data?.items.map((list) => (
                <button
                  key={list.id}
                  type="button"
                  aria-current={listId === list.id ? 'true' : undefined}
                  onClick={() => update({ list: list.id, status: '' })}
                >
                  <span>
                    {list.private ? (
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
                  {readOnly ? t('lists.noneOther') : t('lists.none')}
                </p>
              )}
              {!readOnly && (
                <button type="button" className="side-add" onClick={() => setCreating(true)}>
                  <span>
                    <Plus size={14} aria-hidden="true" /> {t('lists.new')}
                  </span>
                </button>
              )}
            </nav>
          )}
          {!readOnly && libraryAllowed && (
            <TagNav
              tags={facets.data?.tags ?? []}
              current={tag}
              onSelect={(value) => update({ tag: value, list: '' })}
            />
          )}
          {!readOnly && libraryAllowed && (
            <CompanionNav
              companions={facets.data?.companions ?? []}
              current={companion}
              onSelect={(value) => update({ with: value, list: '' })}
            />
          )}
          {!listId && libraryAllowed && (
            <>
              <div className="side-filters">
                <FilterControls
                  facets={facets.data}
                  params={params}
                  update={update}
                  idPrefix="side"
                  own={!readOnly}
                />
              </div>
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
        <div className="library-main" ref={main}>
          {!readOnly && !listId && (
            <SavedViews
              params={params}
              apply={(filters) => {
                const value = new URLSearchParams(filters);
                setTerm(filters.q ?? '');
                toResults();
                router.replace(path + (value.size ? '?' + value.toString() : ''), {
                  scroll: false,
                });
              }}
            />
          )}
          {listId ? (
            listsAllowed ? (
              <CustomListView
                id={listId}
                source={listSource}
                readOnly={readOnly}
                view={view}
                onDeleted={() => update({ list: '' })}
              />
            ) : (
              <LockedSection />
            )
          ) : !libraryAllowed ? (
            <LockedSection />
          ) : (
            <>
              {filtered && (
                <div className="active-filters">
                  {q && <span className="chip">„{q}“</span>}
                  {status && <span className="chip">{statusLabel(status as TrackingStatus)}</span>}
                  {type && (
                    <span className="chip">
                      {type === 'MOVIE' ? t('common.movies') : t('common.shows')}
                    </span>
                  )}
                  {genre && <span className="chip">{genreName ?? genre}</span>}
                  {favorite && <span className="chip">{t('panel.favorites')}</span>}
                  {maxRuntime && (
                    <span className="chip">≤ {t('watch.minutes', { count: maxRuntime })}</span>
                  )}
                  {subscribed && <span className="chip">{t('lib.subscribed')}</span>}
                  {snoozedOnly && <span className="chip">{t('plan.snoozedNotice')}</span>}
                  {tag && <span className="chip">#{tag}</span>}
                  {companion && (
                    <span className="chip">
                      {t('with.chip', {
                        name:
                          facets.data?.companions.find((item) => item.value === companion)?.label ??
                          companion,
                      })}
                    </span>
                  )}
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => {
                      setTerm('');
                      toResults();
                      router.replace(path, { scroll: false });
                    }}
                  >
                    <X size={14} /> {t('lib.resetFilters')}
                  </button>
                </div>
              )}
              {firstPage?.subscription && firstPage.subscription.unknown > 0 && (
                <p className="notice small subscription-unknown">
                  {tp('lib.subscribedUnknown', firstPage.subscription.unknown)}
                </p>
              )}
              {query.error ? (
                <ErrorState error={query.error} onRetry={() => void query.refetch()} />
              ) : query.isPending ? (
                <div className="lib-loading" role="status" aria-label={t('lib.loading')}>
                  {Array.from({ length: 6 }, (_, index) => (
                    <div key={index} className="skeleton lib-skeleton" />
                  ))}
                </div>
              ) : loaded.length === 0 ? (
                filtered ? (
                  <EmptyState icon={Search} title={t('lib.noMatch')}>
                    <p>{t('lib.noMatchText')}</p>
                  </EmptyState>
                ) : readOnly ? (
                  <EmptyState icon={LibraryIcon} title={t('lib.emptyOther')} />
                ) : (
                  <EmptyState
                    icon={LibraryIcon}
                    title={t('lib.empty')}
                    action={
                      <div className="button-row">
                        <Button asChild>
                          <Link href="/movies">{t('lib.discoverMovies')}</Link>
                        </Button>
                        <Button asChild variant="secondary">
                          <Link href="/shows">{t('lib.discoverShows')}</Link>
                        </Button>
                      </div>
                    }
                  >
                    <p>{t('lib.emptyText')}</p>
                  </EmptyState>
                )
              ) : (
                <>
                  {groups.map((group) => (
                    <section
                      key={group.status ?? 'favorite'}
                      className="lib-group"
                      aria-labelledby={'group-' + (group.status ?? 'favorite')}
                    >
                      <h2 id={'group-' + (group.status ?? 'favorite')} className="lib-group-title">
                        {selection && (
                          <SelectCheck
                            className="lib-group-select"
                            label={t('bulk.selectAll', {
                              group: group.status
                                ? statusLabel(group.status)
                                : t('lib.favoriteOnly'),
                            })}
                            checked={
                              group.items.length > 0 &&
                              group.items.every((entry) => selection.has(entry.mediaId))
                            }
                            mixed={group.items.some((entry) => selection.has(entry.mediaId))}
                            onChange={(on) =>
                              selectMany(
                                group.items.map((entry) => entry.mediaId),
                                on,
                              )
                            }
                          />
                        )}
                        {group.status ? (
                          <span
                            className={'status-dot tone-' + statusTone[group.status]}
                            aria-hidden="true"
                          />
                        ) : (
                          <Heart size={14} className="lib-heart" aria-hidden="true" />
                        )}
                        {group.status ? statusLabel(group.status) : t('lib.favoriteOnly')}
                        <span className="count">
                          {(group.status && counts.get(group.status)) || group.items.length}
                        </span>
                      </h2>
                      {view === 'list' ? (
                        <EntryTable
                          entries={group.items}
                          readOnly={readOnly}
                          selection={selection}
                        />
                      ) : (
                        <EntryGrid
                          entries={group.items}
                          readOnly={readOnly}
                          selection={selection}
                        />
                      )}
                    </section>
                  ))}
                  <LoadMore
                    hasMore={!!query.hasNextPage}
                    loading={query.isFetchingNextPage}
                    onLoad={() => void query.fetchNextPage()}
                    label={t('lib.loadMore', {
                      count: Math.max(0, (firstPage?.total ?? 0) - loaded.length),
                    })}
                    loadingLabel={t('lib.loadingMore')}
                  />
                </>
              )}
            </>
          )}
        </div>
      </div>
      {selecting && (
        <BulkBar
          selected={selected}
          tags={(facets.data?.tags ?? []).map((item) => item.name)}
          lists={lists.data?.items ?? []}
          onClear={() => setSelected([])}
          onClose={stopSelecting}
        />
      )}
      {selecting && <p className="caption bulk-hint">{t('bulk.hint')}</p>}
      <Dialog open={filtersOpen} onOpenChange={setFiltersOpen} title={t('lib.filters')} size="sm">
        <div className="dialog-filters">
          <FilterControls
            facets={facets.data}
            params={params}
            update={update}
            idPrefix="sheet"
            own={!readOnly}
          />
          <Button onClick={() => setFiltersOpen(false)}>{t('common.done')}</Button>
        </div>
      </Dialog>
      {!readOnly && (
        <ListDialog
          open={creating}
          onOpenChange={setCreating}
          onSaved={(list) => update({ list: list.id, status: '' })}
        />
      )}
    </>
  );
  return embedded ? content : <div className="container page">{content}</div>;
}
/**
 * Selection checkbox: a native input for keyboard and screen readers under a drawn box, so it
 * looks the same in every browser and stays visible on posters. `range` = shift held.
 */
function SelectCheck({
  checked,
  mixed = false,
  label,
  onChange,
  className,
}: {
  checked: boolean;
  /** Some but not all items of a group are selected. */
  mixed?: boolean;
  label: string;
  onChange: (on: boolean, range: boolean) => void;
  className?: string;
}) {
  const partial = mixed && !checked;
  return (
    <label className={'select-check' + (className ? ' ' + className : '')}>
      <input
        type="checkbox"
        checked={checked}
        aria-checked={partial ? 'mixed' : checked}
        aria-label={label}
        onChange={(event) =>
          onChange(event.target.checked, (event.nativeEvent as MouseEvent).shiftKey === true)
        }
      />
      <span className={'select-check-box' + (partial ? ' is-mixed' : '')} aria-hidden="true">
        {partial ? <Minus size={13} strokeWidth={3.2} /> : <Check size={13} strokeWidth={3.2} />}
      </span>
    </label>
  );
}
/** "Liste" tab of a profile: the person's library, read-only for others. */
export function ProfileLists({ username }: { username: string }) {
  return (
    <ProfileShell username={username} tab="lists">
      {(profile) => <Library owner={profile} />}
    </ProfileShell>
  );
}
