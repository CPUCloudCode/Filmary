import { useId } from 'react';
import {
  LEAN_TRANSFORM,
  MARK_BOOKS,
  MARK_BOOKS_SMALL,
  MARK_INK,
  MARK_INK_SMALL,
  MARK_LEAN,
  MARK_VIEWBOX,
  shelfPath,
} from '@taleshelf/ui/brand';

/**
 * TaleShelf mark without a tile: two books on a shelf in the text colour, the leaning one in the
 * accent. Height is the given size; the mark is a little wider than tall.
 */
export function LogoMark({ size = 24 }: { size?: number }) {
  const small = size <= 32;
  return (
    <svg
      className="logo-mark"
      width={Math.round(size * 1.16)}
      height={size}
      viewBox={MARK_VIEWBOX}
      aria-hidden="true"
      focusable="false"
    >
      <path fill="currentColor" d={small ? MARK_INK_SMALL : MARK_INK} />
      <path className="logo-mark-lean" transform={LEAN_TRANSFORM} d={MARK_LEAN} />
    </svg>
  );
}

/**
 * The app icon: the mark on an accent tile with the shelf running past both edges, so the books
 * live in the tile rather than sitting on a badge. Same artwork as the PWA and native icons.
 */
export function AppIcon({ size = 40 }: { size?: number }) {
  const clip = 'app-icon' + useId().replace(/:/g, '');
  const small = size <= 32;
  return (
    <svg
      className="app-icon"
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <clipPath id={clip}>
          <rect width="100" height="100" rx="23" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clip})`}>
        <rect className="app-icon-tile" width="100" height="100" fill="#5a46e0" />
        <g transform="translate(3.54 7.5) scale(1.28)">
          <path fill="#fff" d={(small ? MARK_BOOKS_SMALL : MARK_BOOKS) + shelfPath(-30, 94)} />
          <path fill="#cfc8ff" transform={LEAN_TRANSFORM} d={MARK_LEAN} />
        </g>
      </g>
    </svg>
  );
}

/** Mark and wordmark; the word is live Figtree text set like the outlined brand wordmark. */
export function Logo() {
  return (
    <span className="logo">
      <LogoMark />
      <span className="logo-word">TaleShelf</span>
    </span>
  );
}
