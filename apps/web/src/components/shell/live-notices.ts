'use client';
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSession } from './providers';

/** Several notices in a row (a worker run, a busy thread) are fetched together. */
const COLLECT_MS = 300;
const RETRY_MIN_MS = 15_000;
const RETRY_MAX_MS = 10 * 60_000;

/**
 * Keeps the bell current while the app is on screen: the server signals changes of the own
 * notifications and friend requests, this loads them. A tab in the background has no connection
 * and catches up when it is shown again. The regular refresh stays as a fallback.
 */
export function useLiveNotices() {
  const { session } = useSession();
  const client = useQueryClient();
  const userId = session.user?.id;
  useEffect(() => {
    if (!userId || typeof EventSource === 'undefined') return;
    let source: EventSource | null = null;
    let retry: number | undefined;
    let collect: number | undefined;
    let delay = RETRY_MIN_MS;
    let fresh = false;
    const refresh = (isNew: boolean) => {
      fresh ||= isNew;
      collect ??= window.setTimeout(() => {
        // Without a new notice the lists stay as they are: read items keep their highlight.
        const keys = ['notification-count', 'friends', ...(fresh ? ['notifications'] : [])];
        collect = undefined;
        fresh = false;
        for (const key of keys) void client.invalidateQueries({ queryKey: [key] });
      }, COLLECT_MS);
    };
    const close = () => {
      window.clearTimeout(retry);
      source?.close();
      source = null;
    };
    const open = () => {
      close();
      if (document.visibilityState !== 'visible') return;
      const next = new EventSource('/api/me/notifications/stream');
      source = next;
      next.addEventListener('ready', () => {
        delay = RETRY_MIN_MS;
        // Whatever happened while there was no connection.
        refresh(false);
      });
      next.addEventListener('notice', (event) =>
        refresh((event as MessageEvent<string>).data === 'new'),
      );
      next.onerror = () => {
        // The browser reconnects after a dropped connection, but not after an error answer.
        if (next.readyState !== EventSource.CLOSED || source !== next) return;
        close();
        retry = window.setTimeout(open, delay);
        delay = Math.min(delay * 2, RETRY_MAX_MS);
      };
    };
    const onVisibility = () => (document.visibilityState === 'visible' ? open() : close());
    open();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearTimeout(collect);
      close();
    };
  }, [client, userId]);
}
