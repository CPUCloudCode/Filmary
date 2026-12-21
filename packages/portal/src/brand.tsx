import { LEAN_TRANSFORM, MARK_INK_SMALL, MARK_LEAN, MARK_VIEWBOX } from '@taleshelf/ui/brand';

/** Same mark as the Taleshelf app: books in the text colour, the leaning one in the accent. */
export function LogoMark({ size = 24 }: { size?: number }) {
  return (
    <svg
      className="sp-logo-mark"
      width={Math.round(size * 1.16)}
      height={size}
      viewBox={MARK_VIEWBOX}
      aria-hidden="true"
      focusable="false"
    >
      <path fill="currentColor" d={MARK_INK_SMALL} />
      <path className="sp-logo-mark-lean" transform={LEAN_TRANSFORM} d={MARK_LEAN} />
    </svg>
  );
}

/** Taleshelf wordmark with a product suffix such as "Support" or "Staff". */
export function Logo({ product }: { product: string }) {
  return (
    <span className="sp-logo">
      <LogoMark />
      <span className="sp-logo-word">Taleshelf</span>
      <span className="sp-logo-product">{product}</span>
    </span>
  );
}
