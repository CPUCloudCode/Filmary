'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import type {
  CustomListInput,
  WatchPlace,
  WatchPrecision,
  DataResetResult,
  CustomListDetail,
  CustomListPage,
  CustomListSummary,
  FavoriteEntityItem,
  FavoriteKind,
  FeaturedMilestonesInput,
  LibraryEntry,
  LibraryIndexItem,
  LibraryInput,
  LibraryPatch,
  MilestoneSummary,
  NotificationPreferences,
  NotificationSettings,
  Profile,
  preferencesInput,
  TitleCriteria,
  CriteriaSettingsInput,
  CriteriaSettings,
  TrackingState,
  YearReviewAvailability,
} from '@taleshelf/contracts';
import { useSession } from '../components/shell/providers';
import { api } from '@taleshelf/ui/api';
import { idempotencyKey } from './format';
import { trackPending } from './pending';

const personalKeys = [
  'reviews',
  'for-you',
  'rating-history',
  'rating-criteria',
  'library',
  'library-index',
  'library-facets',
  'library-stats',
  'entry',
  'tracking',
  'continue',
  'diary',
  'favorites',
  'lists',
  'list',
  'list-membership',
  'activity',
  'airing',
  'cal-week',
  'calendar-season',
  'user',
  'user-library',
  'user-stats',
  'user-milestones',
  'user-people',
  'notifications',
  'notification-count',
  'friends',
  'data-summary',
  'watch-views',
  'tonight',
  'viewing-route',
  'published-list',
  'capsules',
  'recommendations',
  'year-review',
  'person-ratings',
  'person-insights',
];
/**
 * The year in review opens in December only (account time zone, decided by the API). Until the
 * answer is there, links to it stay hidden.
 */
export function useYearReviewWindow() {
  const { session, loading } = useSession();
  return useQuery({
    queryKey: ['year-review', 'availability', session.user?.id ?? null],
    enabled: !loading,
    staleTime: 3_600_000,
    queryFn: () => api<YearReviewAvailability>('/year-review/availability'),
  });
}
export function useLibraryIndex() {
  const { session } = useSession();
  const query = useQuery({
    queryKey: ['library-index', session.user?.id],
    enabled: !!session.user,
    staleTime: 30000,
    queryFn: () => api<{ items: LibraryIndexItem[] }>('/library/index'),
  });
  const map = useMemo(
    () => new Map((query.data?.items ?? []).map((item) => [item.mediaId, item])),
    [query.data],
  );
  return { map, ready: !!session.user && query.isSuccess };
}
export function useActions() {
  const { session } = useSession();
  const client = useQueryClient();
  const csrf = session.csrfToken;
  const refresh = useCallback(
    () =>
      (session.user?.blindRatings
        ? client.invalidateQueries()
        : Promise.all(personalKeys.map((key) => client.invalidateQueries({ queryKey: [key] })))
      ).then(() => undefined),
    [client, session.user?.blindRatings],
  );
  return useMemo(() => {
    const send = <T>(path: string, method: string, body?: unknown) =>
      trackPending(
        path,
        (async () => {
          const result = await api<T>(
            path,
            { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
            csrf,
          );
          await refresh();
          return result;
        })(),
      );
    return {
      refresh,
      patch: (mediaId: string, value: LibraryPatch) =>
        send<LibraryEntry | null>('/library/' + mediaId, 'PATCH', value),
      save: (mediaId: string, value: LibraryInput) =>
        send<LibraryEntry>('/library/' + mediaId, 'PUT', value),
      remove: (mediaId: string) => send<void>('/library/' + mediaId, 'DELETE'),
      criteria: (mediaId: string, criteria: TitleCriteria) =>
        send<LibraryEntry>('/library/' + mediaId + '/criteria', 'PUT', { criteria }),
      next: (mediaId: string) =>
        send<TrackingState>('/tracking/' + mediaId + '/next', 'POST', {
          idempotencyKey: idempotencyKey(),
        }),
      mark: (mediaId: string, episodeIds: string[], watched: boolean) =>
        send<TrackingState>('/tracking/' + mediaId + '/episodes', 'POST', {
          episodeIds,
          watched,
          idempotencyKey: idempotencyKey(),
        }),
      /** Every added episode is logged as watched now; `place` goes with them. */
      progress: (mediaId: string, count: number, place: WatchPlace | null = null) =>
        send<TrackingState>('/tracking/' + mediaId + '/progress', 'POST', {
          count,
          idempotencyKey: idempotencyKey(),
          place,
        }),
      rewatch: (mediaId: string) =>
        send<TrackingState>('/tracking/' + mediaId + '/rewatch', 'POST', {}),
      rewatches: (mediaId: string, count: number) =>
        send<TrackingState>('/tracking/' + mediaId + '/rewatches', 'POST', {
          count,
          idempotencyKey: idempotencyKey(),
        }),
      /** Destructive settings actions below /me/data (scores, lists, favourites, …). */
      resetData: (path: string) => send<DataResetResult>('/me/data/' + path, 'POST', {}),
      recalculate: () =>
        send<{ updated: number; missing: number }>('/tracking/recalculate', 'POST', {}),
      logMovie: (
        mediaId: string,
        watchedAt: string | null,
        key = idempotencyKey(),
        place: WatchPlace | null = null,
        precision: WatchPrecision = 'DAY',
      ) =>
        send<TrackingState>('/tracking/' + mediaId + '/watches', 'POST', {
          watchedAt,
          precision,
          idempotencyKey: key,
          place,
        }),
      /** A film set back to "planned": removes all its viewings. */
      clearWatches: (mediaId: string) =>
        send<TrackingState>('/tracking/' + mediaId + '/watches/clear', 'POST', {}),
      removeWatch: (id: string) => send<void>('/tracking/watches/' + id, 'DELETE'),
      removeWatches: (ids: string[]) => send<void>('/tracking/watches/remove', 'POST', { ids }),
      /** `date`: omitted = unchanged, null = unknown, otherwise a (possibly inexact) date. */
      setWatchDetails: (
        ids: string[],
        place: WatchPlace | null,
        note: string,
        date?: { day: string; precision: WatchPrecision } | null,
        viewingContext?: string | null,
        /** Who watched along (friends by username); omitted = unchanged. */
        companions?: { friends: string[]; names: string[] },
      ) =>
        send<void>('/tracking/watches/details', 'POST', {
          ids,
          place,
          note,
          ...(date !== undefined ? { date } : {}),
          ...(viewingContext !== undefined ? { viewingContext } : {}),
          ...(companions ? { companions } : {}),
        }),
      /** Takes over a friend's film viewing the person was noted on. */
      joinWatch: (id: string) =>
        send<TrackingState>('/tracking/watches/' + id + '/join', 'POST', {}),
      rateEpisode: (mediaId: string, episodeId: string, rating: number | null) =>
        send<TrackingState>('/tracking/' + mediaId + '/episodes/' + episodeId + '/rating', 'PUT', {
          rating,
        }),
      rateSeason: (mediaId: string, season: number, rating: number | null) =>
        send<TrackingState>('/tracking/' + mediaId + '/seasons/' + season + '/rating', 'PUT', {
          rating,
        }),
      follow: (username: string, on: boolean) =>
        send<void>('/users/' + username + '/follow', on ? 'PUT' : 'DELETE'),
      block: (username: string, on: boolean) =>
        send<void>('/users/' + username + '/block', on ? 'PUT' : 'DELETE'),
      createList: (value: CustomListInput) => send<CustomListSummary>('/lists', 'POST', value),
      updateList: (id: string, value: Partial<CustomListInput>) =>
        send<CustomListSummary>('/lists/' + id, 'PATCH', value),
      deleteList: (id: string) => send<void>('/lists/' + id, 'DELETE'),
      removeFromList: (id: string, mediaId: string) =>
        send<void>('/lists/' + id + '/items/' + mediaId, 'DELETE'),
      inviteToList: (id: string, usernames: string[]) =>
        send<CustomListDetail>('/lists/' + id + '/members', 'POST', { usernames }),
      joinList: (id: string) => send<CustomListDetail>('/lists/' + id + '/membership', 'PUT'),
      leaveList: (id: string) => send<void>('/lists/' + id + '/membership', 'DELETE'),
      removeListMember: (id: string, username: string) =>
        send<CustomListDetail>('/lists/' + id + '/members/' + username, 'DELETE'),
      setMembership: (mediaId: string, listIds: string[]) =>
        send<{ listIds: string[] }>('/lists/membership/' + mediaId, 'PUT', { listIds }),
      friendship: (username: string, action: 'request' | 'accept' | 'remove') =>
        send<void>(
          '/users/' + username + '/friendship',
          action === 'request' ? 'PUT' : action === 'accept' ? 'PATCH' : 'DELETE',
        ),
      /** The first steps are done or no longer wanted. */
      finishOnboarding: async () => {
        await api<Profile>('/me/onboarding/done', { method: 'POST', body: '{}' }, csrf);
        await client.invalidateQueries({ queryKey: ['session'] });
      },
      preferences: async (value: import('zod').z.infer<typeof preferencesInput>) => {
        const profile = await send<Profile>('/me/preferences', 'PATCH', value);
        if ('blindRatings' in value || 'episodeShield' in value || 'strictSpoilers' in value) {
          client.setQueryData(['session'], { ...session, user: profile });
          await client.resetQueries({ predicate: (query) => query.queryKey[0] !== 'session' });
        }
        await client.invalidateQueries({ queryKey: ['session'] });
        return profile;
      },
      /** Own criteria per set; removed own criteria lose their values on every entry. */
      criteriaSettings: async (value: CriteriaSettingsInput | CriteriaSettings) => {
        const profile = await send<Profile>('/me/criteria', 'PUT', value);
        client.setQueryData(['session'], { ...session, user: profile });
        await Promise.all([refresh(), client.invalidateQueries({ queryKey: ['session'] })]);
        return profile;
      },
      uploadImage: async (kind: 'avatar' | 'banner', file: Blob) => {
        const profile = await api<Profile>(
          '/me/images/' + kind,
          { method: 'PUT', body: file, headers: { 'content-type': file.type } },
          csrf,
        );
        await Promise.all([refresh(), client.invalidateQueries({ queryKey: ['session'] })]);
        return profile;
      },
      removeImage: async (kind: 'avatar' | 'banner') => {
        const profile = await send<Profile>('/me/images/' + kind, 'DELETE');
        await client.invalidateQueries({ queryKey: ['session'] });
        return profile;
      },
      markNotificationsRead: (ids?: string[]) =>
        send<void>('/me/notifications/read', 'POST', ids ? { ids } : {}),
      /** Without ids, deletes every own notification. */
      deleteNotifications: (ids?: string[]) =>
        send<void>('/me/notifications/delete', 'POST', ids ? { ids } : {}),
      notificationSettings: (value: NotificationSettings) =>
        send<NotificationPreferences>('/me/notifications/settings', 'PUT', value),
      featureMilestones: (categories: FeaturedMilestonesInput['categories']) =>
        send<MilestoneSummary>('/me/milestones/featured', 'PUT', { categories }),
      orderFavoriteMedia: (mediaIds: string[]) =>
        send<void>('/library/favorites/order', 'PUT', { mediaIds }),
      orderFavoriteEntities: (items: { kind: FavoriteKind; externalId: string }[]) =>
        send<void>('/favorites/order', 'PUT', { items }),
      favorite: (kind: FavoriteKind, id: number | string, on: boolean) =>
        send<FavoriteEntityItem | void>(
          '/favorites/' + kind.toLowerCase() + '/' + id,
          on ? 'PUT' : 'DELETE',
        ),
    };
  }, [csrf, refresh, client, session]);
}
export function useLists() {
  const { session } = useSession();
  return useQuery({
    queryKey: ['lists', session.user?.id],
    enabled: !!session.user,
    queryFn: () => api<CustomListPage>('/lists'),
  });
}
export function useFavorites() {
  const { session } = useSession();
  const query = useQuery({
    queryKey: ['favorites', session.user?.id],
    enabled: !!session.user,
    queryFn: () => api<{ items: FavoriteEntityItem[] }>('/favorites'),
  });
  const keys = useMemo(
    () => new Set((query.data?.items ?? []).map((item) => item.kind + ':' + item.externalId)),
    [query.data],
  );
  return {
    items: query.data?.items ?? [],
    has: (kind: FavoriteKind, id: number | string) => keys.has(kind + ':' + id),
    query,
  };
}
export function loginHref(returnTo: string, register = false) {
  return (
    '/api/auth/login?returnTo=' + encodeURIComponent(returnTo) + (register ? '&register=1' : '')
  );
}
