'use client';
import { Heart, MonitorPlay, AlarmClock } from 'lucide-react';
import { Select } from '@filmary/ui';
import type { LibraryFacets } from '@filmary/contracts';
import { useI18n, type MessageKey } from '../../i18n';
import { useStreaming } from '../planning/streaming';

const sortOptions: { id: string; key: MessageKey }[] = [
  { id: 'updated', key: 'lib.sortUpdated' },
  { id: 'added', key: 'lib.sortAdded' },
  { id: 'title', key: 'lib.sortTitle' },
  { id: 'rating', key: 'lib.sortRating' },
  { id: 'community', key: 'lib.sortCommunity' },
  { id: 'release', key: 'lib.sortRelease' },
  { id: 'priority', key: 'plan.sort' },
];

export function FilterControls({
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
