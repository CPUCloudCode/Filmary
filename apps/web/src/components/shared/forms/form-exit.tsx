'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import { useI18n } from '../../../i18n';

/** Asks the browser to confirm closing or reloading the tab while a form holds unsaved input. */
export function useLeaveGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
}

/** Leaves a form; with unsaved input it first asks whether to discard the draft. */
function useExit(href: string, dirty: boolean) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  return {
    asking,
    setAsking,
    leave: () => router.push(href),
    request: () => (dirty ? setAsking(true) : router.push(href)),
  };
}

function DiscardDialog({
  open,
  onOpenChange,
  onDiscard,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  onDiscard: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('form.discardTitle')}
      size="sm"
      closeLabel={t('common.close')}
    >
      <p>{t('form.discardText')}</p>
      <div className="button-row end">
        <Button variant="secondary" onClick={() => onOpenChange(false)}>
          {t('form.keepEditing')}
        </Button>
        <Button variant="danger" onClick={onDiscard}>
          {t('form.discard')}
        </Button>
      </div>
    </Dialog>
  );
}

/** "Back" link above a form. */
export function FormBack({ href, label, dirty }: { href: string; label: string; dirty: boolean }) {
  const exit = useExit(href, dirty);
  return (
    <>
      <Link
        href={href}
        className="thread-back form-back"
        onClick={(event) => {
          if (!dirty) return;
          event.preventDefault();
          exit.request();
        }}
      >
        <ArrowLeft size={15} aria-hidden="true" /> {label}
      </Link>
      <DiscardDialog open={exit.asking} onOpenChange={exit.setAsking} onDiscard={exit.leave} />
    </>
  );
}

/** "Cancel" next to the submit button. */
export function FormCancel({ href, dirty }: { href: string; dirty: boolean }) {
  const { t } = useI18n();
  const exit = useExit(href, dirty);
  return (
    <>
      <Button type="button" variant="secondary" onClick={exit.request}>
        {t('common.cancel')}
      </Button>
      <DiscardDialog open={exit.asking} onOpenChange={exit.setAsking} onDiscard={exit.leave} />
    </>
  );
}
