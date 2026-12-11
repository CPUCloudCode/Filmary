'use client';

import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useI18n } from '../../i18n';

/** A documentation code sample with a copy button. `copy` overrides the copied text. */
export function DeveloperCode({
  code,
  label,
  copy,
}: {
  code: string;
  label: string;
  copy?: string;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <figure className="developer-code">
      <figcaption>
        <span>{label}</span>
        <button
          type="button"
          aria-label={t('developer.copy') + ' · ' + label}
          onClick={() =>
            void navigator.clipboard.writeText(copy ?? code).then(
              () => setCopied(true),
              () => undefined,
            )
          }
        >
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          <span aria-live="polite">{copied ? t('developer.copied') : t('developer.copy')}</span>
        </button>
      </figcaption>
      <pre tabIndex={0}>
        <code>{code}</code>
      </pre>
    </figure>
  );
}
