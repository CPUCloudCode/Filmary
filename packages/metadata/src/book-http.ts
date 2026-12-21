import { isBookCoverUrl } from '@taleshelf/contracts';
import type { ProviderGate } from './rate-limit.js';
import { retryAfter } from './rate-limit.js';

/** An upstream HTTP failure of a book source; 404 is cached as "unknown", nothing else is. */
export class BookProviderError extends Error {
  constructor(
    readonly provider: string,
    readonly status: number,
  ) {
    super(provider + ' request failed (' + status + ')');
  }
}
export const BOOK_USER_AGENT = 'TaleShelf/0.1 book-lookup';
const bookSourceOrigins = {
  dnb: 'https://services.dnb.de',
  googlebooks: 'https://www.googleapis.com',
  hardcover: 'https://api.hardcover.app',
  nyt: 'https://api.nytimes.com',
  openlibrary: 'https://openlibrary.org',
} as const;
/**
 * Fixed hosts only, no redirects, no automatic retries, 8 s timeout by default and a 2 MB body limit. Every
 * request passes the shared per-source gate; 429/503 pause the source for all instances.
 */
export async function fetchBookSource(
  provider: keyof typeof bookSourceOrigins,
  gate: ProviderGate,
  url: string,
  init: {
    headers?: Record<string, string>;
    method?: 'GET' | 'POST';
    body?: string;
    timeout?: number;
  } = {},
): Promise<string> {
  const requested = new URL(url);
  const target = new URL(bookSourceOrigins[provider]);
  if (requested.origin !== target.origin || requested.username || requested.password)
    throw new Error('BOOK_SOURCE_ORIGIN_MISMATCH');
  target.pathname = requested.pathname;
  target.search = requested.search;
  const release = await gate.beforeRequest();
  try {
    const response = await fetch(target.href, {
      method: init.method ?? 'GET',
      headers: { 'User-Agent': BOOK_USER_AGENT, ...init.headers },
      body: init.body,
      redirect: 'error',
      signal: AbortSignal.timeout(init.timeout ?? 8000),
    });
    if (response.status === 429 || response.status === 503)
      await gate.cooldown(
        Math.max(60000, Math.min(86400000, retryAfter(response.headers.get('retry-after')))),
      );
    if (!response.ok) {
      await response.body?.cancel();
      throw new BookProviderError(provider, response.status);
    }
    if (Number(response.headers.get('content-length')) > 2_000_000) {
      await response.body?.cancel();
      throw new Error('BOOK_RESPONSE_TOO_LARGE');
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error('BOOK_EMPTY_RESPONSE');
    const chunks: Uint8Array[] = [];
    let length = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.byteLength;
      if (length > 2_000_000) {
        await reader.cancel();
        throw new Error('BOOK_RESPONSE_TOO_LARGE');
      }
      chunks.push(chunk.value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder().decode(bytes);
  } finally {
    if (typeof release === 'function') await release();
  }
}
/** Unique, trimmed, length-bounded strings; provider lists are untrusted. */
export function boundedList(
  values: (string | null | undefined)[] | undefined,
  count: number,
  length: number,
) {
  return [
    ...new Set(
      (values ?? [])
        .map((value) => (value ?? '').replace(/\s+/g, ' ').trim().slice(0, length))
        .filter(Boolean),
    ),
  ].slice(0, count);
}
const namedEntities: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};
/**
 * Decodes the common HTML/XML entities in one pass, so "&amp;lt;" stays "&lt;" instead of
 * turning into "<". Code points outside Unicode (or NUL) are dropped instead of throwing.
 */
export function decodeEntities(value: string): string {
  return value.replace(
    /&(?:#x([0-9a-f]+)|#(\d+)|(nbsp|amp|lt|gt|quot|apos));/gi,
    (entity, hex?: string, decimal?: string, name?: string) => {
      if (name) return namedEntities[name.toLowerCase()] ?? entity;
      const code = hex ? parseInt(hex, 16) : Number(decimal);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    },
  );
}
/**
 * Plain text from provider HTML (Google descriptions contain <p>, <br>, <b> …). The result is
 * text, not markup: it is always rendered escaped and never as HTML.
 */
export function plainText(value: string | null | undefined, max = 20000): string {
  if (!value) return '';
  let text = value.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*/gi, '\n\n');
  // Repeated until stable, so no removal can leave a new tag behind.
  for (let previous = ''; previous !== text; ) {
    previous = text;
    text = text.replace(/<[^>]+>/g, '');
  }
  return decodeEntities(text)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}
/** ISO 639-1 (Google) to the MARC/ISO 639-2 bibliographic codes Open Library and DNB use. */
const marcLanguages: Record<string, string> = {
  de: 'ger',
  en: 'eng',
  fr: 'fre',
  es: 'spa',
  it: 'ita',
  nl: 'dut',
  pt: 'por',
  pl: 'pol',
  sv: 'swe',
  da: 'dan',
  no: 'nor',
  nb: 'nor',
  fi: 'fin',
  ru: 'rus',
  ja: 'jpn',
  zh: 'chi',
  ko: 'kor',
  tr: 'tur',
  cs: 'cze',
  hu: 'hun',
  el: 'gre',
  la: 'lat',
  ar: 'ara',
  he: 'heb',
};
export function marcLanguage(code: string | null | undefined): string | null {
  if (!code) return null;
  const value = code.toLowerCase().trim();
  if (/^[a-z]{3}$/.test(value)) return value === 'deu' ? 'ger' : value === 'fra' ? 'fre' : value;
  return marcLanguages[value.slice(0, 2)] ?? null;
}
/** Page counts outside 1–100000 are data errors, not books. */
export function pageCount(value: unknown): number | null {
  const number = typeof value === 'string' ? Number(value.match(/\d+/)?.[0]) : Number(value);
  return Number.isInteger(number) && number > 0 && number <= 100000 ? number : null;
}
export function yearOf(value: unknown): number | null {
  const year = Number(String(value ?? '').match(/\b(\d{4})\b/)?.[1]);
  return Number.isInteger(year) && year >= 1 && year <= 3000 ? year : null;
}
/** Only HTTPS covers from known CDNs reach the catalog (see bookCoverHosts in the contracts). */
export function httpsCover(value: string | null | undefined): string | null {
  if (!value) return null;
  const url = value.replace(/^http:\/\//, 'https://').replace(/&edge=curl/, '');
  return url.length <= 1000 && isBookCoverUrl(url) ? url : null;
}
