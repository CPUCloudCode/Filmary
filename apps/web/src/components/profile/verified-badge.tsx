'use client';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from '@taleshelf/ui';
import type { ProfileVerification } from '@taleshelf/contracts';
import { useI18n, type MessageKey } from '../../i18n';

/** Rosette with a check: the verified mark. Filled, so it stays legible at 14px. */
export function VerifiedMark({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={'verified-mark' + (className ? ' ' + className : '')}
      aria-hidden="true"
      focusable="false"
    >
      <path
        className="verified-mark-fill"
        d="M12 1.4 L14.3 3.4 L17.3 2.82 L18.29 5.71 L21.18 6.7 L20.6 9.7 L22.6 12 L20.6 14.3 L21.18 17.3 L18.29 18.29 L17.3 21.18 L14.3 20.6 L12 22.6 L9.7 20.6 L6.7 21.18 L5.71 18.29 L2.82 17.3 L3.4 14.3 L1.4 12 L3.4 9.7 L2.82 6.7 L5.71 5.71 L6.7 2.82 L9.7 3.4Z"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        className="verified-mark-check"
        d="M7.9 12.3l2.75 2.75 5.45-5.6"
        fill="none"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Small mark next to a name in lists (rankings, leaders); the label is for screen readers. */
export function VerifiedIcon({ size = 14 }: { size?: number }) {
  const { t } = useI18n();
  return (
    <span className="verified-icon" title={t('verify.badge')}>
      <VerifiedMark size={size} />
      <span className="sr-only">{t('verify.badge')}</span>
    </span>
  );
}

/**
 * Badge next to the profile name. A click explains what was confirmed: whose account it is,
 * since when and through which official channels.
 */
export function VerifiedBadge({ verification }: { verification: ProfileVerification | null }) {
  const { t, f } = useI18n();
  if (!verification) return null;
  const since = f
    .pattern({ month: 'long', year: 'numeric' })
    .format(new Date(verification.verifiedAt));
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="verified-badge">
          <VerifiedMark size={15} />
          {t('verify.badge')}
        </button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          className="verified-pop"
          side="bottom"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          aria-label={t('verify.popTitle')}
        >
          <div className="verified-pop-head">
            <VerifiedMark size={22} />
            <div>
              <strong>{t('verify.popTitle')}</strong>
              <span>
                {t(('verify.cat.' + verification.category) as MessageKey)} ·{' '}
                {t('verify.since', { date: since })}
              </span>
            </div>
          </div>
          <p>{t('verify.popText', { name: verification.name })}</p>
          {verification.links.length > 0 && (
            <div className="verified-pop-links">
              <span>{t('verify.popChannels')}</span>
              <ul>
                {verification.links.map((link) => (
                  <li key={link.url}>
                    <a href={link.url} target="_blank" rel="noopener noreferrer nofollow">
                      {link.platform === 'WEBSITE'
                        ? link.host
                        : t(('verify.platform.' + link.platform) as MessageKey)}
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="verified-pop-note">
            {t('verify.popNote')}{' '}
            <Link href="/verification" className="text-link">
              {t('verify.popMore')}
            </Link>
          </p>
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}
