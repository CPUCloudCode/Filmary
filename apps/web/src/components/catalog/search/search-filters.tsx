'use client';
import { useEffect, useState, type ReactNode, type CSSProperties } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MonitorPlay, SlidersHorizontal, X } from 'lucide-react';
import {
  Button,
  Dialog,
  MultiSelect,
  Popover,
  PopoverContent,
  PopoverPortal,
  PopoverTrigger,
  Select,
} from '@taleshelf/ui';
import { catalogQueryInput, legacyCatalogSource, type Genre } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { tmdbImage } from '../../../lib/format';
import { searchFilterKeys, type SearchKind } from '../../../lib/search';
import { useI18n, type MessageKey } from '../../../i18n';
import { useSession } from '../../shell/providers';
import { useStreaming } from '../../planning/streaming';

type Option = { value: string; label: string; icon?: ReactNode };
type ProviderPage = {
  region: string;
  items: { id: number; name: string; logoPath: string | null }[];
};
export function useSearchOptions(kind: SearchKind) {
  const { t, f } = useI18n();
  const media = kind !== 'person' && kind !== 'user' && kind !== 'lists';
  const movies = useQuery({
    queryKey: ['genres', 'MOVIE'],
    enabled: media && kind !== 'tv',
    staleTime: 3600000,
    queryFn: () => api<{ genres: Genre[] }>('/catalog/genres?type=MOVIE'),
  });
  const shows = useQuery({
    queryKey: ['genres', 'TV'],
    enabled: media && kind !== 'movie',
    staleTime: 3600000,
    queryFn: () => api<{ genres: Genre[] }>('/catalog/genres?type=TV'),
  });
  const movieProviders = useQuery({
    queryKey: ['providers', 'MOVIE'],
    enabled: media && kind !== 'tv',
    staleTime: 3600000,
    queryFn: () => api<ProviderPage>('/catalog/providers?type=MOVIE'),
  });
  const showProviders = useQuery({
    queryKey: ['providers', 'TV'],
    enabled: media && kind !== 'movie',
    staleTime: 3600000,
    queryFn: () => api<ProviderPage>('/catalog/providers?type=TV'),
  });
  const movieGenres = kind === 'tv' ? [] : (movies.data?.genres ?? []);
  const tvGenres = kind === 'movie' ? [] : (shows.data?.genres ?? []);
  const genreRows = new Map(
    [...movieGenres, ...tvGenres].map((genre) => [String(genre.id), genre]),
  );
  const genres: Option[] = [...genreRows.values()]
    .map((genre) => {
      const movie = movieGenres.some((item) => item.id === genre.id);
      const tv = tvGenres.some((item) => item.id === genre.id);
      return {
        value: String(genre.id),
        label:
          genre.name +
          (kind === 'all' && movie !== tv
            ? ' · ' + t(movie ? 'common.movies' : 'common.shows')
            : ''),
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
  const providerRows = new Map(
    [
      ...(kind === 'tv' ? [] : (movieProviders.data?.items ?? [])),
      ...(kind === 'movie' ? [] : (showProviders.data?.items ?? [])),
    ].map((item) => [item.id, item]),
  );
  const providers: Option[] = [...providerRows.values()].map((item) => ({
    value: String(item.id),
    label: item.name,
    icon: item.logoPath ? (
      <img src={tmdbImage(item.logoPath, 'w92')!} alt="" width={22} height={22} loading="lazy" />
    ) : undefined,
  }));
  const region =
    (kind === 'tv' ? showProviders.data?.region : movieProviders.data?.region) ??
    showProviders.data?.region;
  return {
    genres,
    providers,
    streamingLabel: t('search.streaming', { region: region ? (f.region(region) ?? region) : '…' }),
  };
}
export type SearchOptions = ReturnType<typeof useSearchOptions>;
const languages = [
  'en',
  'de',
  'fr',
  'es',
  'it',
  'ja',
  'ko',
  'zh',
  'hi',
  'sv',
  'da',
  'no',
  'tr',
  'pt',
  'nl',
  'pl',
];
const countries = [
  'US',
  'GB',
  'DE',
  'FR',
  'IT',
  'ES',
  'JP',
  'KR',
  'CN',
  'IN',
  'CA',
  'AU',
  'NZ',
  'AT',
  'CH',
  'BE',
  'NL',
  'SE',
  'DK',
  'NO',
  'FI',
  'PL',
  'TR',
  'BR',
  'MX',
  'AR',
];
const years = Array.from({ length: new Date().getFullYear() + 2 - 1870 }, (_, index) =>
  String(new Date().getFullYear() + 1 - index),
);
type Update = (next: Record<string, string>) => void;
const split = (value: string | null | undefined) => (value ?? '').split(',').filter(Boolean);

function Picker({
  label,
  id,
  value,
  options,
  onChange,
  placeholder,
  max,
  searchLabel,
}: {
  label: string;
  id: string;
  value: string[];
  options: Option[];
  onChange: (value: string[]) => void;
  placeholder?: string;
  max?: number;
  searchLabel?: string;
}) {
  const { t } = useI18n();
  return (
    <MultiSelect
      id={id}
      label={label}
      value={value}
      options={options}
      onValueChange={onChange}
      max={max}
      placeholder={placeholder ?? t('common.all')}
      searchLabel={searchLabel ?? label}
      emptyLabel={t('searchUi.noOptions')}
      clearLabel={t('common.reset')}
      disabled={!options.length}
    />
  );
}
function AdvancedForm({
  kind,
  params,
  options,
  apply,
  close,
}: {
  kind: SearchKind;
  params: URLSearchParams;
  options: SearchOptions;
  apply: Update;
  close: () => void;
}) {
  const { t, f } = useI18n();
  const { session } = useSession();
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(params));
  const [invalid, setInvalid] = useState(false);
  const change: Update = (values) =>
    setDraft((current) => {
      const next = { ...current, ...values };
      if ('yearFrom' in values || 'yearTo' in values) delete next.year;
      return next;
    });
  const allOption = { value: '', label: t('common.all') };
  const number = (key: string, label: string, min: number, max: number, placeholder = label) => (
    <input
      id={'advanced-' + key}
      aria-label={label}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={draft[key] ?? ''}
      placeholder={placeholder}
      onChange={(event) => change({ [key]: event.target.value })}
    />
  );
  return (
    <form
      className="search-advanced-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const values = Object.fromEntries(
          searchFilterKeys.filter((key) => draft[key]).map((key) => [key, draft[key]!]),
        );
        const check = catalogQueryInput.safeParse({
          ...values,
          type: kind === 'movie' ? 'MOVIE' : kind === 'tv' ? 'TV' : 'ALL',
        });
        if (!check.success) {
          setInvalid(true);
          return;
        }
        apply({ ...Object.fromEntries(searchFilterKeys.map((key) => [key, ''])), ...values });
        close();
      }}
    >
      <div className="search-advanced-grid">
        <div className="field">
          <label htmlFor="advanced-providers">{options.streamingLabel}</label>
          <Picker
            id="advanced-providers"
            label={options.streamingLabel}
            value={split(draft.providers)}
            options={options.providers}
            onChange={(value) => change({ providers: value.join(',') })}
            searchLabel={t('searchUi.providerSearch')}
          />
        </div>
        <div className="field">
          <label htmlFor="advanced-country">{t('searchUi.country')}</label>
          <Select
            id="advanced-country"
            value={draft.country ?? ''}
            onValueChange={(value) => change({ country: value })}
            options={[
              allOption,
              ...countries
                .map((code) => ({ value: code, label: f.region(code) ?? code }))
                .sort((a, b) => a.label.localeCompare(b.label)),
            ]}
          />
        </div>
        <div className="field">
          <label htmlFor="advanced-language">{t('search.language')}</label>
          <Select
            id="advanced-language"
            value={draft.lang ?? ''}
            onValueChange={(value) => change({ lang: value })}
            options={[
              allOption,
              ...languages
                .map((code) => ({ value: code, label: f.language(code) ?? code }))
                .sort((a, b) => a.label.localeCompare(b.label)),
            ]}
          />
        </div>
        <fieldset className="field">
          <legend className="field-label">{t('search.years')}</legend>
          <div className="range-pair">
            {number('yearFrom', t('search.yearFrom'), 1870, 2100)}
            <span>–</span>
            {number('yearTo', t('search.yearTo'), 1870, 2100)}
          </div>
        </fieldset>
        <fieldset className="field">
          <legend className="field-label">
            {t(kind === 'tv' ? 'search.episodeRuntime' : 'search.runtime')} · min
          </legend>
          <div className="range-pair">
            {number('runtimeMin', t('searchUi.runtimeFrom'), 0, 1000, t('search.yearFrom'))}
            <span>–</span>
            {number('runtimeMax', t('searchUi.runtimeTo'), 0, 1000, t('search.yearTo'))}
          </div>
        </fieldset>
        <div className="field">
          <label htmlFor="advanced-votes">{t('search.votesMin')}</label>
          <Select
            id="advanced-votes"
            value={draft.votesMin ?? ''}
            onValueChange={(value) => change({ votesMin: value })}
            options={[
              allOption,
              ...[50, 200, 1000, 5000, 20000].map((value) => ({
                value: String(value),
                label: t('search.votesFrom', { value: f.number(value) }),
              })),
            ]}
          />
        </div>
        <div className="field">
          <label htmlFor="advanced-rating">
            {t('search.ratingMin')}{' '}
            <strong>{draft.ratingMin ? draft.ratingMin + ' %' : t('common.all')}</strong>
          </label>
          <input
            id="advanced-rating"
            type="range"
            style={
              { '--range-fill': (Number(draft.ratingMin ?? 0) / 95) * 100 + '%' } as CSSProperties
            }
            min={0}
            max={95}
            step={5}
            value={draft.ratingMin ?? 0}
            onChange={(event) =>
              change({ ratingMin: event.target.value === '0' ? '' : event.target.value })
            }
          />
        </div>
        <div className="field">
          <label htmlFor="advanced-excluded">{t('searchUi.excludeGenres')}</label>
          <Picker
            id="advanced-excluded"
            label={t('searchUi.excludeGenres')}
            value={split(draft.excludedGenres)}
            options={options.genres}
            max={6}
            searchLabel={t('searchUi.genreSearch')}
            onChange={(value) =>
              change({
                excludedGenres: value.join(','),
                genres: split(draft.genres)
                  .filter((id) => !value.includes(id))
                  .join(','),
              })
            }
          />
        </div>
        {kind !== 'movie' && (
          <div className="field">
            <label htmlFor="advanced-status">{t('search.tvStatus')}</label>
            <Select
              id="advanced-status"
              value={draft.tvStatus ?? ''}
              onValueChange={(value) => change({ tvStatus: value })}
              options={[
                allOption,
                ...['returning', 'production', 'ended', 'canceled'].map((value) => ({
                  value,
                  label: t(('search.tvStatus.' + value) as MessageKey),
                })),
              ]}
            />
          </div>
        )}
      </div>
      <div className="search-advanced-options">
        <label className="check-row">
          <input
            type="checkbox"
            checked={draft.hide === 'listed'}
            disabled={!session.user}
            onChange={(event) => change({ hide: event.target.checked ? 'listed' : '' })}
          />
          {t('search.hideListed')}
        </label>
        {params.get('q') && <p className="field-hint">{t('searchUi.relevanceHint')}</p>}
      </div>
      {invalid && (
        <p className="form-error" role="alert">
          {t('searchUi.invalidRange')}
        </p>
      )}
      <div className="search-advanced-footer">
        <Button
          variant="ghost"
          onClick={() => {
            setDraft({});
            setInvalid(false);
          }}
        >
          {t('searchUi.resetFilters')}
        </Button>
        <Button type="submit">{t('searchUi.apply')}</Button>
      </div>
    </form>
  );
}
/** Sorts offered per data source; the first one is the default (no URL parameter). */
export function sortOptions(source: string | null) {
  return source === 'taleshelf'
    ? ['popularity', 'watched', 'rating', 'votes', 'favorites', 'newest', 'oldest', 'title']
    : source === 'combined'
      ? ['popularity', 'rating', 'votes', 'watched', 'favorites', 'newest', 'oldest', 'title']
      : ['popularity', 'rating', 'votes', 'newest', 'oldest', 'title'];
}
/** Taleshelf's own popularity, rating and votes get their own names; combined uses the plain ones. */
export function sortLabel(t: (key: MessageKey) => string, sort: string, source: string | null) {
  if (source === 'taleshelf' && ['popularity', 'rating', 'votes'].includes(sort))
    return t(('sort.taleshelf.' + sort) as MessageKey);
  return t(('sort.' + sort) as MessageKey);
}
/**
 * "In my subscriptions": a rule, not a list of services, so it follows subscription changes.
 * Shown when the person has active subscriptions (or the filter is already on).
 */
function MineToggle({ params, update }: { params: URLSearchParams; update: Update }) {
  const { t, f } = useI18n();
  const { session } = useSession();
  const streaming = useStreaming();
  const on = params.get('mine') === 'true';
  if (!session.user || (!streaming.activeIds.size && !on)) return null;
  const country = streaming.data ? (f.region(streaming.data.region) ?? streaming.data.region) : '';
  return (
    <div className="field catalog-filter-mine">
      <span className="field-label" aria-hidden="true">
        {t('searchUi.mineLabel')}
      </span>
      <button
        type="button"
        className={'mine-toggle' + (on ? ' is-on' : '')}
        aria-pressed={on}
        title={t('searchUi.mineHint', { country })}
        onClick={() => update({ mine: on ? '' : 'true' })}
      >
        <MonitorPlay size={16} aria-hidden="true" />
        {t('searchUi.mine')}
      </button>
    </div>
  );
}
export function SearchFilters({
  kind,
  params,
  update,
  options,
  children,
}: {
  kind: SearchKind;
  params: URLSearchParams;
  update: Update;
  options: SearchOptions;
  children: ReactNode;
}) {
  const { t, f } = useI18n();
  const [open, setOpen] = useState(false);
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const media = matchMedia('(max-width: 760px)');
    const sync = () => setMobile(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  const yearRange = params.get('yearFrom') || params.get('yearTo');
  const count = searchFilterKeys.filter((key) => params.get(key)).length;
  const trigger = (
    <Button
      variant="secondary"
      size="icon"
      className={'advanced-filter-trigger' + (count ? ' is-on' : '')}
      aria-label={t('searchUi.advanced')}
      aria-expanded={open}
      title={t('searchUi.advanced')}
      onClick={mobile ? () => setOpen(true) : undefined}
    >
      <SlidersHorizontal size={19} />
      {count > 0 && <span>{count}</span>}
    </Button>
  );
  const advanced = (
    <AdvancedForm
      kind={kind}
      params={params}
      options={options}
      apply={update}
      close={() => setOpen(false)}
    />
  );
  return (
    <div className="catalog-filter-bar" role="search">
      {children}
      <div className="field">
        <label htmlFor="search-genres">{t('filter.genre')}</label>
        <Picker
          id="search-genres"
          label={t('filter.genre')}
          value={split(params.get('genres'))}
          options={options.genres}
          max={6}
          searchLabel={t('searchUi.genreSearch')}
          onChange={(value) =>
            update({
              genres: value.join(','),
              excludedGenres: split(params.get('excludedGenres'))
                .filter((id) => !value.includes(id))
                .join(','),
            })
          }
        />
      </div>
      <div className="field">
        <label htmlFor="search-year">{t('filter.year')}</label>
        <Select
          id="search-year"
          value={yearRange ? 'range' : (params.get('year') ?? '')}
          onValueChange={(value) => {
            if (value !== 'range') update({ year: value, yearFrom: '', yearTo: '' });
          }}
          options={[
            { value: '', label: t('common.all') },
            ...(yearRange
              ? [
                  {
                    value: 'range',
                    label: (params.get('yearFrom') ?? '…') + ' – ' + (params.get('yearTo') ?? '…'),
                  },
                ]
              : []),
            ...years.map((value) => ({ value, label: value })),
          ]}
        />
      </div>
      <div className="field catalog-filter-secondary">
        {kind === 'tv' ? (
          <>
            <label htmlFor="search-status">{t('search.tvStatus')}</label>
            <Select
              id="search-status"
              value={params.get('tvStatus') ?? ''}
              onValueChange={(value) => update({ tvStatus: value })}
              options={[
                { value: '', label: t('common.all') },
                ...['returning', 'production', 'ended', 'canceled'].map((value) => ({
                  value,
                  label: t(('search.tvStatus.' + value) as MessageKey),
                })),
              ]}
            />
          </>
        ) : kind === 'movie' ? (
          <>
            <label htmlFor="search-providers">{options.streamingLabel}</label>
            <Picker
              id="search-providers"
              label={options.streamingLabel}
              value={split(params.get('providers'))}
              options={options.providers}
              onChange={(value) => update({ providers: value.join(',') })}
              searchLabel={t('searchUi.providerSearch')}
            />
          </>
        ) : (
          <>
            <label htmlFor="search-language">{t('search.language')}</label>
            <Select
              id="search-language"
              value={params.get('lang') ?? ''}
              onValueChange={(value) => update({ lang: value })}
              options={[
                { value: '', label: t('common.all') },
                ...languages
                  .map((code) => ({ value: code, label: f.language(code) ?? code }))
                  .sort((a, b) => a.label.localeCompare(b.label)),
              ]}
            />
          </>
        )}
      </div>
      <div className="field catalog-filter-sort">
        <label htmlFor="search-sort">{t('filter.sort')}</label>
        <Select
          id="search-sort"
          value={params.get('q') ? 'relevance' : (params.get('sort') ?? '')}
          disabled={!!params.get('q')}
          onValueChange={(value) => update({ sort: value })}
          options={
            params.get('q')
              ? [{ value: 'relevance', label: t('searchUi.relevance') }]
              : sortOptions(kind === 'all' ? null : legacyCatalogSource(params.get('source'))).map(
                  (value) => ({
                    value: value === 'popularity' ? '' : value,
                    label: sortLabel(
                      t,
                      value,
                      kind === 'all' ? null : legacyCatalogSource(params.get('source')),
                    ),
                  }),
                )
          }
        />
      </div>
      {(kind === 'movie' || kind === 'tv') && <MineToggle params={params} update={update} />}
      <div className="catalog-filter-more">
        {mobile ? (
          <>
            {trigger}
            <Dialog
              open={open}
              onOpenChange={setOpen}
              title={t('searchUi.advanced')}
              size="lg"
              closeLabel={t('common.close')}
            >
              {advanced}
            </Dialog>
          </>
        ) : (
          <Popover modal open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>{trigger}</PopoverTrigger>
            <PopoverPortal>
              <PopoverContent
                align="end"
                sideOffset={12}
                collisionPadding={16}
                className="search-filter-popover"
                aria-label={t('searchUi.advanced')}
              >
                <div className="search-filter-popover-head">
                  <h2>{t('searchUi.advanced')}</h2>
                  <button
                    type="button"
                    className="icon-button small"
                    aria-label={t('common.close')}
                    onClick={() => setOpen(false)}
                  >
                    <X size={17} />
                  </button>
                </div>
                {advanced}
              </PopoverContent>
            </PopoverPortal>
          </Popover>
        )}
      </div>
    </div>
  );
}
