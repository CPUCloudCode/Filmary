'use client';
import Link from 'next/link';
import { useState } from 'react';
import { ArrowDown, Check, Heart, Minus, Pencil, Plus, RotateCcw } from 'lucide-react';
import type { LibraryEntry } from '@taleshelf/contracts';
import { scoreTone, statusTone, year } from '../../lib/format';
import { useActions } from '../../lib/hooks';
import { useScore } from '../../lib/score';
import { useI18n } from '../../i18n';
import { useEditor } from './editor/list-editor';
import { PosterImage } from '../shared/media/media';
import { useToast } from '../shared/feedback/toast';
import { PlanBadges } from '../planning/plan';
import { mediaHref } from '../../lib/links';
import { SharedExtrasButton } from './shared-extras';

/** Bulk selection (own library): by title, with shift-click ranges. */
export type Selection = {
  has: (id: string) => boolean;
  toggle: (id: string, range: boolean) => void;
};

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

/** Columns that map to a server sort order (title A–Z, highest rating, latest change first). */
const columnSorts = { title: 'title', score: 'rating', updated: 'updated' } as const;
type SortableColumn = keyof typeof columnSorts;

export function EntryTable({
  entries,
  readOnly,
  selection,
  sort,
}: {
  entries: LibraryEntry[];
  readOnly: boolean;
  selection?: Selection;
  /** Current library sort and a way to change it; makes the matching headers clickable. */
  sort?: { value: string; onChange: (value: string) => void };
}) {
  const { t, f, status, typeLabel } = useI18n();
  const editor = useEditor();
  const score = useScore();
  const heading = (column: SortableColumn, label: string) => {
    if (!sort) return label;
    const active = sort.value === columnSorts[column];
    return (
      <button
        type="button"
        className={'th-sort' + (active ? ' is-active' : '')}
        onClick={() => sort.onChange(columnSorts[column])}
        title={t('lib.sortBy', { column: label })}
      >
        {label}
        {active && <ArrowDown size={12} aria-hidden="true" />}
      </button>
    );
  };
  const ariaSort = (column: SortableColumn) =>
    sort?.value === columnSorts[column]
      ? column === 'title'
        ? ('ascending' as const)
        : ('descending' as const)
      : undefined;
  return (
    <table className="lib-table">
      <thead>
        <tr>
          {selection && (
            <th scope="col" className="col-select">
              <span className="sr-only">{t('bulk.select')}</span>
            </th>
          )}
          <th scope="col" className="col-title" colSpan={2} aria-sort={ariaSort('title')}>
            {heading('title', t('lib.colTitle'))}
          </th>
          <th scope="col" className="col-score" aria-sort={ariaSort('score')}>
            {heading('score', t('lib.colScore'))}
          </th>
          <th scope="col" className="col-progress">
            {t('lib.colProgress')}
          </th>
          <th scope="col" className="col-type">
            {t('lib.colType')}
          </th>
          <th scope="col" className="col-updated" aria-sort={ariaSort('updated')}>
            {heading('updated', t('lib.colUpdated'))}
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
                {readOnly && (
                  <SharedExtrasButton
                    extras={entry.shared}
                    label={t('extras.show', { title: entry.media.title })}
                  />
                )}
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

export function EntryGrid({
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
              {readOnly && (
                <SharedExtrasButton
                  extras={entry.shared}
                  label={t('extras.show', { title: entry.media.title })}
                  className="lib-tile-edit is-shared"
                />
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

/**
 * Selection checkbox: a native input for keyboard and screen readers under a drawn box, so it
 * looks the same in every browser and stays visible on posters. `range` = shift held.
 */
export function SelectCheck({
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
