'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import { useI18n } from '../../../i18n';
import { useConfirm } from '../feedback/confirm';

/** Whether to give up what was entered; `message` replaces the wording for forms. */
export function useDiscard(message?: string) {
  const { t } = useI18n();
  const confirm = useConfirm();
  return () =>
    confirm({
      message: message ?? t('form.discardTitle') + ' ' + t('form.discardText'),
      action: t('form.discard'),
      cancel: t('form.keepEditing'),
    });
}
/** The link of a click that would leave this page in the same tab. */
function leavingLink(event: MouseEvent) {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const link =
    event.target instanceof Element && event.target.closest<HTMLAnchorElement>('a[href]');
  if (!link || link.download || (link.target && link.target !== '_self')) return null;
  const url = new URL(link.href, location.href);
  if (!url.protocol.startsWith('http')) return null;
  return url.origin === location.origin && url.pathname === location.pathname ? null : link;
}
/**
 * Asks before unsaved input is lost, with the dialog of the app: on links, on going back or
 * forward (button or gesture, where the browser knows the Navigation API) and on reloading with
 * the keyboard. Browsers allow only their own question for closing the tab and their reload button.
 */
export function useLeaveGuard(dirty: boolean, message?: string) {
  const latest = useDiscard(message);
  const discard = useRef(latest);
  useEffect(() => {
    discard.current = latest;
  });
  useEffect(() => {
    if (!dirty) return;
    let leaving = false;
    const ask = async (leave: () => void) => {
      if (!(await discard.current())) return;
      leaving = true;
      leave();
    };
    const onClick = (event: MouseEvent) => {
      const link = leaving ? null : leavingLink(event);
      if (!link) return;
      event.preventDefault();
      event.stopPropagation();
      // The same click again keeps how the link works; one from a closed menu is gone by then.
      void ask(() => (link.isConnected ? link.click() : location.assign(link.href)));
    };
    const onKey = (event: KeyboardEvent) => {
      const reload =
        event.key === 'F5' ||
        ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'r');
      if (!reload || leaving) return;
      event.preventDefault();
      if (!event.repeat) void ask(() => location.reload());
    };
    const onNavigate = (event: NavigateEvent) => {
      if (leaving || event.navigationType !== 'traverse' || !event.cancelable) return;
      const { url, key, sameDocument } = event.destination;
      // Leaving the app itself ends in `beforeunload`.
      if (!sameDocument || new URL(url).pathname === location.pathname) return;
      event.preventDefault();
      void ask(() => void navigation.traverseTo(key));
    };
    const history = 'navigation' in window ? navigation : null;
    const onUnload = (event: BeforeUnloadEvent) => {
      if (!leaving) event.preventDefault();
    };
    document.addEventListener('click', onClick, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('beforeunload', onUnload);
    history?.addEventListener('navigate', onNavigate);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', onUnload);
      history?.removeEventListener('navigate', onNavigate);
    };
  }, [dirty]);
}

/** "Back" link above a form; `useLeaveGuard` asks when something was entered. */
export function FormBack({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="thread-back form-back">
      <ArrowLeft size={15} aria-hidden="true" /> {label}
    </Link>
  );
}

/** "Cancel" next to the submit button. */
export function FormCancel({ href, dirty }: { href: string; dirty: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const discard = useDiscard();
  return (
    <Button
      type="button"
      variant="secondary"
      onClick={async () => {
        if (!dirty || (await discard())) router.push(href);
      }}
    >
      {t('common.cancel')}
    </Button>
  );
}
