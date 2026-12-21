'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { WatchCircleDetail, WatchCirclePage } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useSession } from '../shell/providers';

export function useCircles() {
  const { session } = useSession();
  return useQuery({
    queryKey: ['circles', session.user?.id ?? null],
    enabled: !!session.user,
    queryFn: () => api<WatchCirclePage>('/circles'),
  });
}

export function useCircle(id: string) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['circle', id, session.user?.id ?? null],
    enabled: !!session.user,
    retry: false,
    queryFn: () => api<WatchCircleDetail>('/circles/' + id),
  });
}

/** Writes return the fresh circle; the list and the circle are refreshed. */
export function useCircleActions() {
  const { session } = useSession();
  const client = useQueryClient();
  return useMemo(() => {
    const send = async <T,>(path: string, method: string, body?: unknown) => {
      const result = await api<T>(
        '/circles' + path,
        { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
        session.csrfToken,
      );
      if (result && typeof result === 'object' && 'id' in result && 'members' in result)
        client.setQueryData(
          ['circle', (result as unknown as WatchCircleDetail).id, session.user?.id ?? null],
          result,
        );
      void client.invalidateQueries({ queryKey: ['circles'] });
      return result;
    };
    return {
      create: (body: Record<string, unknown>) => send<WatchCircleDetail>('', 'POST', body),
      update: (id: string, body: Record<string, unknown>) =>
        send<WatchCircleDetail>('/' + id, 'PATCH', body),
      remove: (id: string) => send<void>('/' + id, 'DELETE'),
      invite: (id: string, usernames: string[]) =>
        send<WatchCircleDetail>('/' + id + '/members', 'POST', { usernames }),
      join: (id: string) => send<WatchCircleDetail>('/' + id + '/membership', 'PUT'),
      leave: (id: string) => send<void>('/' + id + '/membership', 'DELETE'),
      setRole: (id: string, username: string, role: 'ADMIN' | 'MEMBER') =>
        send<WatchCircleDetail>('/' + id + '/members/' + username, 'PATCH', { role }),
      removeMember: (id: string, username: string) =>
        send<WatchCircleDetail>('/' + id + '/members/' + username, 'DELETE'),
      propose: (id: string, mediaId: string, note: string) =>
        send<WatchCircleDetail>('/' + id + '/candidates', 'POST', { mediaId, note }),
      updateCandidate: (id: string, candidateId: string, body: { done?: boolean }) =>
        send<WatchCircleDetail>('/' + id + '/candidates/' + candidateId, 'PATCH', body),
      removeCandidate: async (id: string, candidateId: string) => {
        await send<void>('/' + id + '/candidates/' + candidateId, 'DELETE');
        await client.invalidateQueries({ queryKey: ['circle', id] });
      },
      vote: (id: string, candidateId: string, vote: 'YES' | 'MAYBE' | 'NO' | null) =>
        send<WatchCircleDetail>('/' + id + '/candidates/' + candidateId + '/vote', 'PUT', {
          vote,
        }),
      sharing: (id: string, body: { shareWatchlist?: boolean; shareServices?: boolean }) =>
        send<WatchCircleDetail>('/' + id + '/membership', 'PATCH', body),
      servicesFromMembers: (id: string) =>
        send<WatchCircleDetail>('/' + id + '/providers/members', 'POST'),
      addSeries: (id: string, mediaId: string) =>
        send<WatchCircleDetail>('/' + id + '/series', 'POST', { mediaId }),
      seriesPosition: (id: string, seriesId: string, season: number, episode: number) =>
        send<WatchCircleDetail>('/' + id + '/series/' + seriesId, 'PUT', { season, episode }),
      removeSeries: async (id: string, seriesId: string) => {
        await send<void>('/' + id + '/series/' + seriesId, 'DELETE');
        await client.invalidateQueries({ queryKey: ['circle', id] });
      },
      adoptSeries: async (id: string, seriesId: string, mediaId: string) => {
        const result = await send<WatchCircleDetail>(
          '/' + id + '/series/' + seriesId + '/adopt',
          'POST',
        );
        // The own progress changed: tracking views of that series reload.
        await client.invalidateQueries({ queryKey: ['tracking', mediaId] });
        await client.invalidateQueries({ queryKey: ['entry', mediaId] });
        return result;
      },
      setLink: (id: string, days: number) =>
        send<WatchCircleDetail>('/' + id + '/link', 'PUT', { days }),
      removeLink: (id: string) => send<WatchCircleDetail>('/' + id + '/link', 'DELETE'),
    };
  }, [session.csrfToken, session.user?.id, client]);
}
