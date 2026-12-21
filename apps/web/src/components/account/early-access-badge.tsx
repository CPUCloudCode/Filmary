'use client';
import { useId, useRef } from 'react';
import type { PublicProfile } from '@taleshelf/contracts';
import { useI18n, type MessageKey } from '../../i18n';

/** Permanent mark for people who joined during the closed alpha test or the open beta. */
export function EarlyAccessBadge({ value }: { value: PublicProfile['earlyAccess'] }) {
  const { t } = useI18n();
  const tip = useId();
  const tipRef = useRef<HTMLSpanElement>(null);
  if (!value) return null;
  // Keep the explanation inside the screen, also when the badge wraps to the right edge.
  const place = () => {
    const element = tipRef.current;
    if (!element) return;
    element.style.setProperty('--tip-x', '0px');
    const box = element.getBoundingClientRect();
    const edge = 12;
    const right = box.right - (document.documentElement.clientWidth - edge);
    const left = edge - box.left;
    element.style.setProperty('--tip-x', (right > 0 ? -right : left > 0 ? left : 0) + 'px');
  };
  return (
    <span
      className={'early-badge is-' + value.toLowerCase()}
      onPointerEnter={place}
      onFocus={place}
    >
      <button type="button" className="early-badge-chip" aria-describedby={tip}>
        <span className="early-badge-mark" aria-hidden="true">
          {value === 'ALPHA' ? 'α' : 'β'}
        </span>
        {t(('early.' + value) as MessageKey)}
      </button>
      <span role="tooltip" id={tip} ref={tipRef} className="early-badge-tip">
        {t(('early.hint.' + value) as MessageKey)} <span>{t('early.kept')}</span>
      </span>
    </span>
  );
}
