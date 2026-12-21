'use client';
import type { BookProvider } from '@taleshelf/contracts';
import { providerNames, providerShort } from '../../../lib/books';

const logos: Partial<Record<BookProvider, string>> = {
  hardcover: '/brand/hardcover.svg',
  openlibrary: '/brand/openlibrary.png',
  dnb: '/brand/dnb.png',
};
/**
 * Where a book hit comes from: the source's own small icon (Hardcover, Open Library, DNB) as a
 * plain identifying mark with its name for assistive technology; others fall back to a label.
 */
export function SourceMark({ provider }: { provider: BookProvider }) {
  const logo = logos[provider];
  return (
    <span className={'source-mark is-' + provider} title={providerNames[provider]}>
      {logo ? (
        <img src={logo} alt="" width={14} height={14} />
      ) : (
        <span aria-hidden="true">{providerShort[provider]}</span>
      )}
      <span className="sr-only">{providerNames[provider]}</span>
    </span>
  );
}
