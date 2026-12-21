'use client';
import { usePathname, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePendingCount } from '../../lib/pending';

const START_EVENT = 'taleshelf:navigation-start';
/** Longest time the bar waits for a route and its data before it completes anyway. */
const MAX_WAIT = 10000;
/** Loading after the route change counts towards the bar, but not forever (polling, slow APIs). */
const DATA_WAIT = 6000;
/** Nothing in flight for this long after the route change: the page is there. */
const QUIET = 200;
/** Saves faster than this do not flash the bar. */
const SAVE_DELAY = 250;

/** Starts the bar for programmatic navigation (router.push); links start it on their own. */
export function startNavigationProgress() {
  window.dispatchEvent(new Event(START_EVENT));
}

function isNavigationClick(event: MouseEvent) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    return false;
  const anchor = (event.target as Element | null)?.closest?.('a[href]');
  if (!(anchor instanceof HTMLAnchorElement)) return false;
  if ((anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return false;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin) return false;
  // Same page (or only a different #anchor): nothing loads.
  return url.pathname + url.search !== window.location.pathname + window.location.search;
}

/**
 * Thin progress bar at the very top while moving between pages. It trickles towards
 * 90 % until the new route is committed and the page has stopped loading: Next.js
 * switches the URL before the page payload streams in, and the page then starts its
 * route code and its own API requests. So fetches and newly added scripts count, and
 * the bar completes after a short quiet moment with nothing in flight.
 */
export function NavigationProgress() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState<'idle' | 'loading' | 'done'>('idle');
  const active = useRef(false);
  const committed = useRef(false);
  const pending = useRef(0);
  const quiet = useRef<number | undefined>(undefined);
  const timers = useRef<number[]>([]);
  const trickle = useRef<number | undefined>(undefined);
  const route = useRef(pathname + '?' + search);

  const clear = useCallback(() => {
    window.clearInterval(trickle.current);
    trickle.current = undefined;
    window.clearTimeout(quiet.current);
    quiet.current = undefined;
    timers.current.forEach((timer) => window.clearTimeout(timer));
    timers.current = [];
  }, []);

  const finish = useCallback(() => {
    if (!active.current) return;
    active.current = false;
    committed.current = false;
    clear();
    setProgress(1);
    setPhase('done');
    timers.current.push(
      window.setTimeout(() => {
        setPhase('idle');
        setProgress(0);
      }, 420),
    );
  }, [clear]);

  /** After the route switched: complete once nothing has been loading for a moment. */
  const settle = useCallback(() => {
    window.clearTimeout(quiet.current);
    quiet.current = undefined;
    if (active.current && committed.current && pending.current === 0)
      quiet.current = window.setTimeout(finish, QUIET);
  }, [finish]);

  const start = useCallback(
    (bounded = true) => {
      if (active.current) return;
      clear();
      active.current = true;
      committed.current = false;
      setPhase('loading');
      setProgress(0.08);
      trickle.current = window.setInterval(() => {
        setProgress((value) => value + (0.9 - value) * (value < 0.5 ? 0.12 : 0.05));
      }, 220);
      // A click that did not lead anywhere (prevented, failed) must not leave the bar hanging.
      if (bounded) timers.current.push(window.setTimeout(finish, MAX_WAIT));
    },
    [clear, finish],
  );

  // Slow saves (e.g. completing a long series) show the same bar until they are done.
  const saving = usePendingCount() > 0;
  const saveBar = useRef(false);
  useEffect(() => {
    if (!saving) {
      if (saveBar.current) {
        saveBar.current = false;
        finish();
      }
      return;
    }
    const timer = window.setTimeout(() => {
      if (active.current) return;
      saveBar.current = true;
      start(false);
    }, SAVE_DELAY);
    return () => window.clearTimeout(timer);
  }, [saving, start, finish]);

  useEffect(() => {
    const click = (event: MouseEvent) => {
      if (isNavigationClick(event)) start();
    };
    const begin = () => start();
    // Back/forward between #anchors of the same page loads nothing.
    const history = () => {
      const target = window.location.pathname + '?' + window.location.search.replace(/^\?/, '');
      if (target !== route.current) start();
    };
    /** Counts one load; the returned callback ends it once (or on its own after a while). */
    const track = () => {
      pending.current += 1;
      window.clearTimeout(quiet.current);
      let open = true;
      const end = () => {
        if (!open) return;
        open = false;
        window.clearTimeout(expiry);
        pending.current = Math.max(0, pending.current - 1);
        settle();
      };
      const expiry = window.setTimeout(end, MAX_WAIT);
      return end;
    };
    // Count requests in flight (page payload and API) without changing them;
    // background link prefetches do not hold the bar.
    const original = window.fetch;
    const counted: typeof window.fetch = (input, init) => {
      const headers = new Headers(init?.headers);
      if (headers.has('next-router-prefetch') || headers.has('next-router-segment-prefetch'))
        return original(input, init);
      return original(input, init).finally(track());
    };
    window.fetch = counted;
    // Route code arrives as <script>/<link> elements after the page payload.
    const assets = new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes) {
          const loading =
            (node instanceof HTMLScriptElement && node.src) ||
            (node instanceof HTMLLinkElement && node.rel === 'stylesheet');
          if (!loading) continue;
          const end = track();
          const done = () => {
            node.removeEventListener('load', done);
            node.removeEventListener('error', done);
            end();
          };
          node.addEventListener('load', done);
          node.addEventListener('error', done);
        }
    });
    assets.observe(document.head, { childList: true });
    window.addEventListener('click', click);
    window.addEventListener('popstate', history);
    window.addEventListener(START_EVENT, begin);
    return () => {
      if (window.fetch === counted) window.fetch = original;
      assets.disconnect();
      window.removeEventListener('click', click);
      window.removeEventListener('popstate', history);
      window.removeEventListener(START_EVENT, begin);
      clear();
    };
  }, [start, clear, settle]);

  // Route committed: the page payload and its data may still be on the way.
  useEffect(() => {
    const current = pathname + '?' + search;
    if (current === route.current) return;
    route.current = current;
    if (!active.current) return;
    committed.current = true;
    setProgress((value) => Math.max(value, 0.55));
    timers.current.push(window.setTimeout(finish, DATA_WAIT));
    settle();
  }, [pathname, search, finish, settle]);

  return (
    <div
      className="nav-progress"
      data-phase={phase}
      aria-hidden="true"
      style={{ '--nav-progress': progress } as React.CSSProperties}
    >
      <span />
    </div>
  );
}
