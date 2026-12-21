'use client';
import { useEffect, useState } from 'react';
import { Heart, MonitorPlay, AlarmClock } from 'lucide-react';
import { Select } from '@taleshelf/ui';
import type { LibraryFacets } from '@taleshelf/contracts';
import { useI18n, type MessageKey } from '../../i18n';
import { useStreaming } from '../planning/streaming';
import { useScore } from '../../lib/score';

const sortOptions: { id: string; key: MessageKey }[] = [
  { id: 'updated', key: 'lib.sortUpdated' },
  { id: 'added', key: 'lib.sortAdded' },
  { id: 'title', key: 'lib.sortTitle' },
  { id: 'rating', key: 'lib.sortRating' },
  { id: 'community', key: 'lib.sortCommunity' },
  { id: 'release', key: 'lib.sortRelease' },
  { id: 'completed', key: 'lib.sortCompleted' },
  { id: 'popularity', key: 'lib.sortPopularity' },
  { id: 'priority', key: 'plan.sort' },
];
const ratingSteps = [50, 60, 70, 80, 90];
const communitySteps = [50, 60, 70, 80];

/** Release year field: applies a complete four-digit year or an empty value. */
function YearInput({
  id,
  label,
  value,
  onCommit,
}: {
  id: string;
  label: string;
  value: string;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const year = draft.trim();
    if (year === value) return;
    if (!year || /^(18[7-9][0-9]|19[0-9]{2}|20[0-9]{2}|2100)$/.test(year)) onCommit(year);
    else setDraft(value);
  };
  return (
    <input
      id={id}
      type="number"
      inputMode="numeric"
      min={1870}
      max={2100}
      placeholder={label}
      aria-label={label}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
      }}
    />
  );
}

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
  const score = useScore();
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
              onClick={() =>
                update({ type: value, genre: '', ...(value === 'MOVIE' ? { progress: '' } : {}) })
              }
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
        <span className="side-label" id={idPrefix + '-year-label'}>
          {t('lib.year')}
        </span>
        <div className="year-range" role="group" aria-labelledby={idPrefix + '-year-label'}>
          <YearInput
            id={idPrefix + '-year-from'}
            label={t('lib.yearFrom')}
            value={params.get('yearFrom') ?? ''}
            onCommit={(value) => update({ yearFrom: value })}
          />
          <span aria-hidden="true">–</span>
          <YearInput
            id={idPrefix + '-year-to'}
            label={t('lib.yearTo')}
            value={params.get('yearTo') ?? ''}
            onCommit={(value) => update({ yearTo: value })}
          />
        </div>
      </div>
      <div className="side-group">
        <label htmlFor={idPrefix + '-rating'} className="side-label">
          {t('lib.ownRating')}
        </label>
        <Select
          id={idPrefix + '-rating'}
          value={params.get('rating') ?? ''}
          onValueChange={(value) => update({ rating: value })}
        >
          <option value="">{t('common.all')}</option>
          <option value="unrated">{t('lib.unrated')}</option>
          {ratingSteps.map((value) => (
            <option key={value} value={value}>
              {t('lib.atLeast', { value: score.show(value) })}
            </option>
          ))}
        </Select>
      </div>
      <div className="side-group">
        <label htmlFor={idPrefix + '-community'} className="side-label">
          {t('lib.communityRating')}
        </label>
        <Select
          id={idPrefix + '-community'}
          value={params.get('communityMin') ?? ''}
          onValueChange={(value) => update({ communityMin: value })}
        >
          <option value="">{t('common.all')}</option>
          {communitySteps.map((value) => (
            <option key={value} value={value}>
              {t('lib.atLeast', { value: value + ' %' })}
            </option>
          ))}
        </Select>
      </div>
      {type !== 'MOVIE' && (
        <div className="side-group">
          <label htmlFor={idPrefix + '-progress'} className="side-label">
            {t('lib.seriesProgress')}
          </label>
          <Select
            id={idPrefix + '-progress'}
            value={params.get('progress') ?? ''}
            onValueChange={(value) => update({ progress: value })}
          >
            <option value="">{t('common.all')}</option>
            <option value="unstarted">{t('lib.progressUnstarted')}</option>
            <option value="started">{t('lib.progressStarted')}</option>
          </Select>
        </div>
      )}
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
