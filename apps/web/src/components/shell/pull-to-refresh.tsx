'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { ArrowDown, LoaderCircle } from 'lucide-react';
import { ApiError } from '@taleshelf/ui/api';
import { useI18n } from '../../i18n';
import { useAppShell } from '../../lib/native/shell-context';
import { useToast } from '../shared/feedback/toast';

/** Finger travel that triggers, and how far the indicator follows. */
const TRIGGER = 120;
const MAX_OFFSET = 84;
/** Shorter flashes look like a glitch; a hanging request must not keep the spinner forever. */
const MIN_SPIN = 500;
const MAX_WAIT = 12_000;

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/** Follows the finger at first and gets heavier towards the end. */
const offsetFor = (travel: number) => MAX_OFFSET * (1 - Math.exp(-travel / TRIGGER));

const openLayer =
  '[aria-modal="true"], :is([role="dialog"], [role="menu"], [role="listbox"])[data-state="open"]';

/** Pulling belongs to the page only when nothing under the finger wants the movement itself. */
function pageOwnsTouch(target: EventTarget | null) {
  if (window.scrollY > 0 || document.body.hasAttribute('data-scroll-locked')) return false;
  if (document.querySelector(openLayer)) return false;
  if (document.activeElement?.matches('input, textarea, select, [contenteditable="true"]'))
    return false;
  for (let node = target as Element | null; node && node !== document.body;) {
    if (node.matches('input[type="range"], textarea, iframe, video')) return false;
    if (node.scrollTop > 0 || getComputedStyle(node).touchAction === 'none') return false;
    node = node.parentElement;
  }
  return true;
}

/**
 * Pull down at the top of a page to load it anew: in the phone apps and in the installed web app,
 * which have no browser bar with a reload button. Only the data is fetched again, so the page,
 * its filters and the sign-in stay as they are. Browsers keep their own gesture.
 */
export function PullToRefresh() {
  const shell = useAppShell();
  const client = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const { t } = useI18n();
  const indicator = useRef<HTMLDivElement>(null);
  const [enabled, setEnabled] = useState(shell?.kind === 'mobile');
  const [refreshing, setRefreshing] = useState(false);
  const busy = useRef(false);

  useEffect(() => {
    if (shell) return;
    const installed = window.matchMedia('(display-mode: standalone) and (pointer: coarse)');
    const update = () => setEnabled(installed.matches);
    update();
    installed.addEventListener('change', update);
    return () => installed.removeEventListener('change', update);
  }, [shell]);

  useEffect(() => {
    if (!enabled) return;
    const root = document.documentElement;
    // Switches the browser's own pull gesture and the rubber band off (app-mode.css).
    root.dataset.pull = '';
    let start: { x: number; y: number } | null = null;
    let pulling = false;
    let travel = 0;
    // Fresh data could reset a form that holds unsaved input.
    let editedAt: string | null = null;

    const show = (offset: number, animate: boolean) => {
      const node = indicator.current;
      if (!node) return;
      node.dataset.settling = animate ? '' : 'no';
      node.style.setProperty('--pull', offset.toFixed(1) + 'px');
      node.style.setProperty('--pull-progress', Math.min(1, travel / TRIGGER).toFixed(3));
    };
    const reset = () => {
      start = null;
      pulling = false;
      travel = 0;
      if (!busy.current) show(0, true);
    };
    const refresh = async () => {
      if (!navigator.onLine) {
        toast(t('app.refreshFailed'), 'error');
        return;
      }
      busy.current = true;
      setRefreshing(true);
      show(offsetFor(TRIGGER), true);
      const since = Date.now();
      // Endless lists start over with their first page instead of loading every page again.
      client.setQueriesData<InfiniteData<unknown>>({ type: 'active' }, (data) =>
        data && Array.isArray(data.pages) && Array.isArray(data.pageParams) && data.pages.length > 1
          ? { pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) }
          : data,
      );
      router.refresh();
      await Promise.all([
        Promise.race([client.invalidateQueries(), wait(MAX_WAIT)]),
        wait(MIN_SPIN),
      ]);
      // A page may rightly refuse something (404, private); only a missing answer is reported.
      const unreachable = client
        .getQueryCache()
        .findAll({ type: 'active' })
        .some(
          ({ state }) =>
            state.error && state.errorUpdatedAt >= since && !(state.error instanceof ApiError),
        );
      if (unreachable) toast(t('app.refreshFailed'), 'error');
      busy.current = false;
      setRefreshing(false);
      reset();
    };
    const onStart = (event: TouchEvent) => {
      if (start) return reset();
      if (busy.current || event.touches.length !== 1 || editedAt === window.location.href) return;
      if (!pageOwnsTouch(event.target)) return;
      start = { x: event.touches[0]!.clientX, y: event.touches[0]!.clientY };
    };
    const onMove = (event: TouchEvent) => {
      if (!start) return;
      const down = event.touches[0]!.clientY - start.y;
      if (!pulling) {
        const across = Math.abs(event.touches[0]!.clientX - start.x);
        if (Math.max(Math.abs(down), across) < 4) return;
        // Scrolling down, a swipe through a row of posters, or a browser that already scrolls.
        if (down <= across || !event.cancelable || window.scrollY > 0) return reset();
        pulling = true;
      }
      if (event.cancelable) event.preventDefault();
      travel = Math.max(0, down);
      show(offsetFor(travel), false);
    };
    const onEnd = (event: TouchEvent) => {
      if (!start) return;
      const go = event.type === 'touchend' && pulling && travel >= TRIGGER;
      if (go) void refresh();
      reset();
    };
    const onInput = (event: Event) => {
      if (!(event.target as Element).matches('[type="search"]')) editedAt = window.location.href;
    };
    const main = document.getElementById('main');
    main?.addEventListener('input', onInput);
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onEnd);
    document.addEventListener('touchcancel', onEnd);
    return () => {
      delete root.dataset.pull;
      main?.removeEventListener('input', onInput);
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', onEnd);
    };
  }, [enabled, client, router, toast, t]);

  if (!enabled) return null;
  return (
    <>
      <div
        ref={indicator}
        className="pull-indicator"
        data-refreshing={refreshing || undefined}
        aria-hidden="true"
      >
        {refreshing ? (
          <LoaderCircle size={20} className="spin" />
        ) : (
          <ArrowDown size={20} strokeWidth={2.4} />
        )}
      </div>
      <span className="sr-only" role="status">
        {refreshing ? t('app.refreshing') : ''}
      </span>
    </>
  );
}
