'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  Heart,
  LayoutGrid,
  Library as LibraryIcon,
  List,
  ListVideo as ListIcon,
  Lock,
  Plus,
  Search,
  SlidersHorizontal,
  UsersRound,
  X,
} from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import type {
  CustomListInvite,
  CustomListSummary,
  LibraryFacets,
  LibraryPage,
  PublicProfile,
  TrackingStatus,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { statusOrder, statusTone } from '../../lib/format';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { useDebounced } from '../catalog/search/search-palette';
import {
  EmptyState,
  ErrorState,
  LoadMore,
  LoginPrompt,
  PageHeader,
} from '../shared/feedback/states';
import { LibrarySwitch } from './library-switch';
import { ProfileShell } from '../profile/profile';
import { LockedSection } from '../profile/privacy';
import { SavedViews } from '../planning/watch-tools';
import { useScore } from '../../lib/score';
import { TagNav } from './editor/tags';
import { CompanionNav } from './editor/companions';
import { BulkBar } from './library-bulk';
import { type Selection, EntryTable, EntryGrid, SelectCheck } from './entry-views';
import { FilterControls } from './library-filters';
import { type View, ListDialog, CustomListView } from './custom-list';
import { ListInvites } from './shared-lists';

function readView(): View {
  try {
    return localStorage.getItem('taleshelf-library-view') === 'grid' ? 'grid' : 'list';
  } catch {
    return 'list';
  }
}

/**
 * The library: own (editable) at /library and in the own profile, read-only on visible profiles
 * of other people. Private titles and notes never reach other viewers (enforced by the API).
 */
export function Library({ owner }: { owner?: PublicProfile }) {
  const { t, tp, status: statusLabel } = useI18n();
  const score = useScore();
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
  const yearFrom = params.get('yearFrom') ?? '';
  const yearTo = params.get('yearTo') ?? '';
  const rating = params.get('rating') ?? '';
  const communityMin = params.get('communityMin') ?? '';
  const progress = params.get('progress') ?? '';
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
      localStorage.setItem('taleshelf-library-view', value);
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
    queryFn: () => api<{ items: CustomListSummary[]; invites?: CustomListInvite[] }>(listSource),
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
      yearFrom,
      yearTo,
      rating,
      communityMin,
      progress,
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
            ...(yearFrom ? { yearFrom } : {}),
            ...(yearTo ? { yearTo } : {}),
            ...(rating ? { rating } : {}),
            ...(communityMin ? { communityMin } : {}),
            ...(progress ? { progress } : {}),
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
    yearFrom ||
    yearTo ||
    rating ||
    communityMin ||
    progress ||
    subscribed ||
    snoozedOnly ||
    tag ||
    companion
  );
  const extraFilters = [
    type,
    genre,
    favorite,
    sort,
    maxRuntime,
    yearFrom || yearTo,
    rating,
    communityMin,
    progress,
    subscribed,
    snoozedOnly,
  ].filter(Boolean).length;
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
                    {list.shared ? (
                      <UsersRound size={13} aria-label={t('sharedLists.shared')} />
                    ) : list.private ? (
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
                <ListInvites
                  invites={lists.data?.invites ?? []}
                  onJoined={(id) => update({ list: id, status: '' })}
                />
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
                  {(yearFrom || yearTo) && (
                    <span className="chip">
                      {yearFrom && yearTo
                        ? yearFrom === yearTo
                          ? yearFrom
                          : yearFrom + '–' + yearTo
                        : yearFrom
                          ? t('lib.yearSince', { year: yearFrom })
                          : t('lib.yearUntil', { year: yearTo })}
                    </span>
                  )}
                  {rating && (
                    <span className="chip">
                      {rating === 'unrated'
                        ? t('lib.unrated')
                        : t('lib.ownAtLeast', { value: score.show(Number(rating)) })}
                    </span>
                  )}
                  {communityMin && (
                    <span className="chip">
                      {t('lib.communityAtLeast', { value: communityMin + ' %' })}
                    </span>
                  )}
                  {progress && (
                    <span className="chip">
                      {t(progress === 'started' ? 'lib.progressStarted' : 'lib.progressUnstarted')}
                    </span>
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
                          sort={{
                            value: sort || 'updated',
                            onChange: (value) => update({ sort: value === 'updated' ? '' : value }),
                          }}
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

/** "Liste" tab of a profile: the person's library, read-only for others. */
export function ProfileLists({ username }: { username: string }) {
  return (
    <ProfileShell username={username} tab="lists">
      {(profile) => <Library owner={profile} />}
    </ProfileShell>
  );
}
