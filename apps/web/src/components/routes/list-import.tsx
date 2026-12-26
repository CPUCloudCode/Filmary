'use client';
import { useEffect, useRef, useState } from 'react';
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { ArrowLeft, ChevronRight, ListPlus, Search } from 'lucide-react';
import { Button, Dialog, Select } from '@taleshelf/ui';
import { api } from '@taleshelf/ui/api';
import {
  type CustomListDetail,
  type MediaDetail,
  type PublishedListDetail,
  type PublishedListSummary,
} from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { year } from '../../lib/format';
import { useLists } from '../../lib/hooks';
import {
  byRelease,
  planRoute,
  routeOrders,
  routeSeriesScopes,
  type PlannedStep,
  type RouteListSource,
  type RouteOrder,
  type RouteSeason,
  type RouteSeriesScope,
  type RouteTitle,
} from '../../lib/route-draft';
import { useDebounced } from '../catalog/search/search-palette';
import { useRun } from '../circles/circle-search';
import { useCountsText } from '../lists/list-parts';
import { usePublishedLists, useSavedLists } from '../lists/use-lists';
import { ErrorState, LoadMore } from '../shared/feedback/states';
import { useToast } from '../shared/feedback/toast';
import { RoutePoster } from './route-view';

/** A title with its seasons, shared by everything in the editor. */
export const titleQuery = (id: string) => ({
  queryKey: ['route-title', id],
  staleTime: 10 * 60_000,
  queryFn: () => api<MediaDetail>('/catalog/' + id),
});

/** What a list offers for a route. Books cannot be a step. */
interface PickedList {
  name: string;
  /** Its order means something, so it is taken over as it is. */
  ranked: boolean;
  titles: RouteTitle[];
  books: number;
}
async function loadList(client: QueryClient, { own, id }: RouteListSource): Promise<PickedList> {
  // Always the current titles: a list may have changed in another tab.
  if (own) {
    const list = await client.fetchQuery({
      queryKey: ['list', '/lists', id, 'route'],
      staleTime: 0,
      queryFn: () => api<CustomListDetail>('/lists/' + id),
    });
    return {
      name: list.name,
      ranked: false,
      titles: list.items.map(({ media }) => media),
      books: 0,
    };
  }
  const list = await client.fetchQuery({
    queryKey: ['published-list', 'route', id],
    staleTime: 0,
    queryFn: () => api<PublishedListDetail>('/public-lists/' + id),
  });
  const titles = list.items.flatMap((item) => (item.kind === 'media' ? [item.media] : []));
  return {
    name: list.title,
    ranked: list.ranked,
    titles,
    books: list.items.length - titles.length,
  };
}
type Seasons = Record<string, RouteSeason[]>;
/** Seasons of the series among the titles, a few at a time to go easy on the catalog. */
async function loadSeasons(client: QueryClient, titles: RouteTitle[]): Promise<Seasons> {
  const waiting = titles.filter(({ type }) => type === 'TV').map(({ id }) => id);
  const result: Seasons = {};
  const next = async (): Promise<void> => {
    const id = waiting.shift();
    if (!id) return;
    result[id] = (await client.fetchQuery(titleQuery(id))).seasons;
    return next();
  };
  await Promise.all(Array.from({ length: 5 }, next));
  return result;
}

interface Row extends RouteListSource {
  name: string;
  poster: string | null;
  sub: string;
}
function Rows({
  rows,
  busy,
  onPick,
}: {
  rows: Row[];
  busy: boolean;
  onPick: (source: RouteListSource) => void;
}) {
  return (
    <ul className="route-lists">
      {rows.map(({ own, id, name, poster, sub }) => (
        <li key={id}>
          <button type="button" disabled={busy} onClick={() => onPick({ own, id })}>
            <RoutePoster path={poster} title={name} />
            <span>
              <strong>{name}</strong>
              <small>{sub}</small>
            </span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

const groups = ['own', 'official', 'community'] as const;
type Group = (typeof groups)[number];
interface PickerProps {
  q: string;
  busy: boolean;
  onPick: (source: RouteListSource) => void;
}
function usePublishedRow() {
  const { t } = useI18n();
  const counts = useCountsText();
  return (list: PublishedListSummary): Row => {
    const cover = list.covers.find((item) => item.kind === 'media');
    return {
      own: false,
      id: list.id,
      name: list.title,
      poster: cover?.kind === 'media' ? cover.media.posterPath : null,
      sub: [
        counts(list.counts),
        list.ranked ? t('routes.list.ranked') : null,
        list.author ? t('search.listBy', { name: list.author.displayName }) : null,
      ]
        .filter(Boolean)
        .join(' · '),
    };
  };
}
/** Lists of books only have nothing to watch. */
const watchable = ({ counts }: PublishedListSummary) => counts.movies + counts.shows > 0;

function OwnLists({ q, busy, onPick }: PickerProps) {
  const { t, tp } = useI18n();
  const row = usePublishedRow();
  const own = useLists();
  const saved = useSavedLists();
  const failed = own.error ?? saved.error;
  if (failed)
    return (
      <ErrorState
        error={failed}
        onRetry={() => void Promise.all([own.refetch(), saved.refetch()])}
      />
    );
  if (!own.data || !saved.data) return <div className="skeleton skeleton-block" />;
  const matches = ({ name }: Row) => name.toLocaleLowerCase().includes(q.toLocaleLowerCase());
  const mine = own.data.items
    .filter(({ count }) => count)
    .map((list) => ({
      own: true,
      id: list.id,
      name: list.name,
      poster: list.covers.find(Boolean) ?? null,
      sub: [
        tp('common.titles', list.count),
        list.shared && !list.shared.mine
          ? t('search.listBy', { name: list.shared.owner.displayName })
          : null,
      ]
        .filter(Boolean)
        .join(' · '),
    }))
    .filter(matches);
  const kept = saved.data.pages
    .flatMap(({ items }) => items)
    .filter(watchable)
    .map(row)
    .filter(matches);
  return (
    <>
      {mine.length > 0 && <Rows rows={mine} busy={busy} onPick={onPick} />}
      {kept.length > 0 && (
        <>
          <h3>{t('routes.list.saved')}</h3>
          <Rows rows={kept} busy={busy} onPick={onPick} />
        </>
      )}
      <LoadMore
        hasMore={saved.hasNextPage}
        loading={saved.isFetchingNextPage}
        onLoad={() => void saved.fetchNextPage()}
        label={t('plist.more')}
        loadingLabel={t('common.loading')}
      />
      {!mine.length && !kept.length && !saved.hasNextPage && (
        <p className="muted">{t(q ? 'routes.list.none' : 'routes.list.emptyOwn')}</p>
      )}
    </>
  );
}
function PublishedLists({
  kind,
  q,
  busy,
  onPick,
}: PickerProps & { kind: 'OFFICIAL' | 'COMMUNITY' }) {
  const { t } = useI18n();
  const row = usePublishedRow();
  const query = usePublishedLists(kind, q, 'popular');
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data) return <div className="skeleton skeleton-block" />;
  const rows = query.data.pages
    .flatMap(({ items }) => items)
    .filter(watchable)
    .map(row);
  return (
    <>
      {rows.length > 0 && <Rows rows={rows} busy={busy} onPick={onPick} />}
      <LoadMore
        hasMore={query.hasNextPage}
        loading={query.isFetchingNextPage}
        onLoad={() => void query.fetchNextPage()}
        label={t('plist.more')}
        loadingLabel={t('common.loading')}
      />
      {!rows.length && !query.hasNextPage && <p className="muted">{t('routes.list.none')}</p>}
    </>
  );
}

function ListPicker({
  busy,
  onPick,
}: {
  busy: boolean;
  onPick: (source: RouteListSource) => void;
}) {
  const { t } = useI18n();
  const [group, setGroup] = useState<Group>('own');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim(), 250);
  return (
    <>
      <p className="muted route-import-lead">{t('routes.list.lead')}</p>
      <div className="segmented" role="group" aria-label={t('routes.list.group')}>
        {groups.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={group === value}
            onClick={() => setGroup(value)}
          >
            {t(`routes.list.${value}`)}
          </button>
        ))}
      </div>
      <label className="entity-search-input route-import-search">
        <Search size={16} aria-hidden="true" />
        <input
          type="text"
          value={search}
          maxLength={80}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t('routes.list.search')}
          aria-label={t('routes.list.search')}
        />
      </label>
      <div className="route-import-results" aria-busy={busy}>
        {group === 'own' ? (
          <OwnLists q={q} busy={busy} onPick={onPick} />
        ) : (
          <PublishedLists
            key={group}
            kind={group === 'official' ? 'OFFICIAL' : 'COMMUNITY'}
            q={q}
            busy={busy}
            onPick={onPick}
          />
        )}
      </div>
    </>
  );
}

/** Which titles come along, in which order, and how much of each series. */
function TitlePicker({
  list,
  free,
  fresh,
  onBack,
  onTake,
}: {
  list: PickedList;
  free: number;
  fresh: (steps: PlannedStep[]) => PlannedStep[];
  onBack: () => void;
  onTake: (steps: PlannedStep[]) => void;
}) {
  const { t, tp, typeLabel } = useI18n();
  const client = useQueryClient();
  const [order, setOrder] = useState<RouteOrder>(list.ranked ? 'list' : 'release');
  const [series, setSeries] = useState<RouteSeriesScope>('all');
  // Too many titles for a route: only the person knows which ones matter.
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () => new Set(list.titles.length > free ? [] : list.titles.map(({ id }) => id)),
  );
  const titles =
    order === 'release' ? byRelease(list.titles, ({ releaseDate }) => releaseDate) : list.titles;
  const picked = titles.filter(({ id }) => chosen.has(id));
  const shows = picked.filter(({ type }) => type === 'TV');
  const showIds = shows.map(({ id }) => id).sort();
  // Every title is at least one step, so with too many of them the seasons do not matter yet.
  const seasons = useQuery({
    queryKey: ['route-title', 'seasons', showIds],
    enabled: series !== 'whole' && showIds.length > 0 && picked.length <= free,
    staleTime: 10 * 60_000,
    placeholderData: keepPreviousData,
    queryFn: () => loadSeasons(client, shows),
  });
  const known = seasons.data ?? {};
  const pending = series !== 'whole' && shows.some(({ id }) => !known[id]);
  const steps = fresh(planRoute(picked, (id) => known[id] ?? [], { order, series }));
  const count = picked.length > free ? picked.length : steps.length;
  const toggle = (id: string) =>
    setChosen((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <>
      <button type="button" className="text-button route-import-back" onClick={onBack}>
        <ArrowLeft size={15} aria-hidden="true" /> {t('routes.list.back')}
      </button>
      {list.titles.length === 0 ? (
        <p className="muted">{t('routes.list.noTitles')}</p>
      ) : (
        <>
          <div className="route-edit-selects">
            <Select
              label={t('routes.list.order')}
              value={order}
              onValueChange={(value) => setOrder(value as RouteOrder)}
              options={routeOrders.map((value) => ({
                value,
                label: t(`routes.list.order.${value}`),
              }))}
            />
            {list.titles.some(({ type }) => type === 'TV') && (
              <Select
                label={t('routes.list.series')}
                value={series}
                onValueChange={(value) => setSeries(value as RouteSeriesScope)}
                options={routeSeriesScopes.map((value) => ({
                  value,
                  label: t(`routes.list.series.${value}`),
                }))}
              />
            )}
          </div>
          <div className="route-import-count">
            <span className="muted">
              {t('routes.list.chosen', { count: picked.length, total: titles.length })}
            </span>
            <button
              type="button"
              className="text-button"
              onClick={() => setChosen(new Set(chosen.size ? [] : list.titles.map(({ id }) => id)))}
            >
              {t(chosen.size ? 'routes.list.selectNone' : 'routes.list.selectAll')}
            </button>
          </div>
          {list.titles.length > free && (
            <p className="field-hint">
              {t('routes.list.choose', { count: list.titles.length, free })}
            </p>
          )}
          <ul className="route-import-titles">
            {titles.map((title) => (
              <li key={title.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={chosen.has(title.id)}
                    onChange={() => toggle(title.id)}
                  />
                  <RoutePoster path={title.posterPath} title={title.title} />
                  <span>
                    <strong>{title.title}</strong>
                    <small>
                      {[typeLabel(title.type), year(title.releaseDate)].filter(Boolean).join(' · ')}
                    </small>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {list.books > 0 && <p className="field-hint">{tp('routes.list.books', list.books)}</p>}
          <div className="route-import-foot">
            {seasons.error ? (
              <ErrorState error={seasons.error} onRetry={() => void seasons.refetch()} />
            ) : (
              <>
                <p role="status">
                  {count > free
                    ? t('routes.list.tooMany', { count, free })
                    : picked.length > 0 && !pending && !steps.length
                      ? t('routes.list.nothingNew')
                      : ''}
                </p>
                <Button
                  type="button"
                  disabled={!steps.length || count > free || pending}
                  onClick={() => onTake(steps)}
                >
                  {pending && picked.length <= free
                    ? t('common.loading')
                    : tp('routes.list.take', count)}
                </Button>
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}

/**
 * Fills the draft of a route from a list. A list with an order of its own goes straight into the
 * draft; for all others the titles are chosen and sorted first.
 */
export function ListImport({
  free,
  initial,
  fresh,
  onTake,
}: {
  /** Steps the route still has room for. */
  free: number;
  /** List to start with, from its page. */
  initial: RouteListSource | null;
  /** Leaves out what is part of the draft already. */
  fresh: (steps: PlannedStep[]) => PlannedStep[];
  onTake: (steps: PlannedStep[], name: string) => void;
}) {
  const { t, tp } = useI18n();
  const client = useQueryClient();
  const toast = useToast();
  const { busy, run } = useRun();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<PickedList | null>(null);
  const take = (steps: PlannedStep[], name: string) => {
    onTake(steps, name);
    setOpen(false);
    toast(tp('routes.list.taken', steps.length));
  };
  const pick = (source: RouteListSource) =>
    run(async () => {
      const next = await loadList(client, source);
      if (next.ranked && next.titles.length && next.titles.length <= free) {
        const seasons = await loadSeasons(client, next.titles);
        const steps = fresh(
          planRoute(next.titles, (id) => seasons[id] ?? [], { order: 'list', series: 'all' }),
        );
        if (steps.length && steps.length <= free) return take(steps, next.name);
      }
      setList(next);
      setOpen(true);
    });
  const started = useRef(false);
  useEffect(() => {
    if (!initial || started.current) return;
    started.current = true;
    void pick(initial);
  });
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={busy || free < 1}
        onClick={() => {
          setList(null);
          setOpen(true);
        }}
      >
        <ListPlus size={15} aria-hidden="true" />{' '}
        {t(busy && !open ? 'common.loading' : 'routes.list.open')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={list?.name ?? t('routes.list.open')}
        closeLabel={t('common.close')}
      >
        <div className="route-import">
          {list ? (
            <TitlePicker
              list={list}
              free={free}
              fresh={fresh}
              onBack={() => setList(null)}
              onTake={(steps) => take(steps, list.name)}
            />
          ) : (
            <ListPicker busy={busy} onPick={(source) => void pick(source)} />
          )}
        </div>
      </Dialog>
    </>
  );
}
