'use client';
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Button, Dialog } from '@taleshelf/ui';
import { useI18n } from '../../../i18n';

export interface ConfirmOptions {
  /** "Question? Explanation." The question becomes the title, the rest the description. */
  message: string;
  /** Label of the confirming button, e.g. "Disconnect". */
  action: string;
  /** Destructive actions get the danger button. Defaults to true. */
  danger?: boolean;
  /** Label of the dismissing button; defaults to "Cancel". */
  cancel?: string;
}
type Pending = ConfirmOptions & { resolve: (value: boolean) => void };

/** Splits at the first question mark so existing one-line confirm texts read as title + text. */
export function splitQuestion(message: string) {
  const index = message.indexOf('?');
  if (index < 0 || index === message.length - 1) return { title: message, description: '' };
  return {
    title: message.slice(0, index + 1).trim(),
    description: message.slice(index + 1).trim(),
  };
}

const ConfirmContext = createContext<(options: ConfirmOptions) => Promise<boolean>>(() =>
  Promise.resolve(false),
);

/** In-app confirmation dialog in place of window.confirm; resolves true on confirm. */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [pending, setPending] = useState<Pending | null>(null);
  const current = useRef<Pending | null>(null);
  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        current.current?.resolve(false);
        const next = { ...options, resolve };
        current.current = next;
        setPending(next);
      }),
    [],
  );
  const close = (value: boolean) => {
    current.current?.resolve(value);
    current.current = null;
    setPending(null);
  };
  const text = pending ? splitQuestion(pending.message) : null;
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Dialog
        open={!!pending}
        onOpenChange={(open) => !open && close(false)}
        title={text?.title ?? ''}
        description={text?.description || undefined}
        size="sm"
      >
        <form
          className="button-row end"
          onSubmit={(event) => {
            event.preventDefault();
            close(true);
          }}
        >
          <Button type="button" variant="ghost" onClick={() => close(false)}>
            {pending?.cancel ?? t('common.cancel')}
          </Button>
          <Button
            type="submit"
            variant={pending?.danger === false ? 'primary' : 'danger'}
            autoFocus
          >
            {pending?.action}
          </Button>
        </form>
      </Dialog>
    </ConfirmContext.Provider>
  );
}
export const useConfirm = () => useContext(ConfirmContext);
