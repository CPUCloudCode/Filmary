import { useId } from 'react';

/** Same reel mark as the Filmary app (28px grid, holes via even-odd). */
const REEL_PATH =
  'M4.2 12.6a8.4 8.4 0 1 0 16.8 0a8.4 8.4 0 1 0 -16.8 0ZM10.65 8.1a1.95 1.95 0 1 0 3.9 0a1.95 1.95 0 1 0 -3.9 0ZM14.93 11.21a1.95 1.95 0 1 0 3.9 0a1.95 1.95 0 1 0 -3.9 0ZM13.3 16.24a1.95 1.95 0 1 0 3.9 0a1.95 1.95 0 1 0 -3.9 0ZM8 16.24a1.95 1.95 0 1 0 3.9 0a1.95 1.95 0 1 0 -3.9 0ZM6.37 11.21a1.95 1.95 0 1 0 3.9 0a1.95 1.95 0 1 0 -3.9 0ZM11.6 12.6a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z';

export function LogoMark({ size = 26 }: { size?: number }) {
  const gloss = 'sp-gloss' + useId().replace(/:/g, '');
  return (
    <svg
      className="sp-logo-mark"
      width={size}
      height={size}
      viewBox="0 0 28 28"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={gloss} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.28" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="28" height="28" rx="8.5" fill="currentColor" />
      <rect width="28" height="28" rx="8.5" fill={`url(#${gloss})`} />
      <path fillRule="evenodd" fill="#fff" d={REEL_PATH} />
      <rect x="12.6" y="18.95" width="10.9" height="2.05" rx="1.02" fill="#fff" />
    </svg>
  );
}

/** Filmary wordmark with a product suffix such as "Support" or "Staff". */
export function Logo({ product }: { product: string }) {
  return (
    <span className="sp-logo">
      <LogoMark />
      <span className="sp-logo-word">
        filmary
        <span className="sp-logo-dot" aria-hidden="true" />
      </span>
      <span className="sp-logo-product">{product}</span>
    </span>
  );
}
