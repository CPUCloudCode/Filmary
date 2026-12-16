'use client';
import type { ReactNode } from 'react';
import { useI18n } from '../../../i18n';

/**
 * Rounded progress bar for background jobs (imports, exports, syncs). Without a value it shows
 * a sliding segment; with one it fills smoothly and shows the share on the right.
 */
export function ProgressBar({
  value,
  max = 100,
  label,
  detail,
}: {
  value?: number | null;
  max?: number;
  /** Accessible name. */
  label: string;
  /** Visible text above the bar, e.g. "120 of 340 titles matched". */
  detail?: ReactNode;
}) {
  const { f } = useI18n();
  const known = value !== undefined && value !== null && max > 0;
  const share = known ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <div className="progress-bar">
      {(detail || known) && (
        <div className="progress-bar-head">
          <span>{detail}</span>
          {known && <span className="progress-bar-share">{f.percent(share)}</span>}
        </div>
      )}
      <div
        className={'progress-bar-track' + (known ? '' : ' is-indeterminate')}
        role="progressbar"
        aria-label={label}
        aria-valuemin={known ? 0 : undefined}
        aria-valuemax={known ? max : undefined}
        aria-valuenow={known ? value : undefined}
      >
        <span style={known ? { width: share * 100 + '%' } : undefined} />
      </div>
    </div>
  );
}
