'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import { useI18n } from '../../i18n';
import { useToast } from '../shared/feedback/toast';

/** Read-only field with a copy button for client IDs, secrets and links. */
export function CopyField({ label, value, hint }: { label: string; value: string; hint?: string }) {
  const { t } = useI18n();
  const toast = useToast();
  const field = useId();
  const input = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast(t('developer.copied'));
    } catch {
      // The selected field can still be copied with the browser's native controls.
      input.current?.select();
    }
  }
  return (
    <div className="field developer-copy-field">
      <label htmlFor={field}>{label}</label>
      <span className="developer-copy">
        <input
          id={field}
          ref={input}
          dir="ltr"
          readOnly
          value={value}
          spellCheck={false}
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button
          type="button"
          size="icon"
          aria-label={t('developer.copy') + ' · ' + label}
          variant="secondary"
          onClick={() => void copy()}
        >
          {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
        </Button>
      </span>
      {hint && <p className="field-hint">{hint}</p>}
    </div>
  );
}

export function Badge({ children, tone }: { children: ReactNode; tone?: 'prod' | 'dev' }) {
  return <span className={'developer-badge' + (tone ? ' is-' + tone : '')}>{children}</span>;
}
