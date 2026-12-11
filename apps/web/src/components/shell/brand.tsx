import { useId } from 'react';

/** Film reel with tape running out, cut from one path (28px grid, holes via even-odd). */
export const REEL_PATH =
  'M4.2 12.6a8.4 8.4 0 1 0 16.8 0a8.4 8.4 0 1 0 -16.8 0ZM10.65 8.1a1.95 1.95 0 1 0 3.9 0a1.95 1.95 0 1 0 -3.9 0ZM14.93 11.21a1.95 1.95 0 1 0 3.9 0a1.95 1.95 0 1 0 -3.9 0ZM13.3 16.24a1.95 1.95 0 1 0 3.9 0a1.95 1.95 0 1 0 -3.9 0ZM8 16.24a1.95 1.95 0 1 0 3.9 0a1.95 1.95 0 1 0 -3.9 0ZM6.37 11.21a1.95 1.95 0 1 0 3.9 0a1.95 1.95 0 1 0 -3.9 0ZM11.6 12.6a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z';

/** Filmary mark: a white reel on an accent tile with a soft top light. */
export function LogoMark({ size = 26 }: { size?: number }) {
  const gloss = 'logo-gloss' + useId().replace(/:/g, '');
  return (
    <svg
      className="logo-mark"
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

/** Lowercase wordmark with an accent full stop. */
export function Logo() {
  return (
    <span className="logo">
      <LogoMark />
      <span className="logo-word">
        filmary
        <span className="logo-dot" aria-hidden="true" />
      </span>
    </span>
  );
}
