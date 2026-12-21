import type { Request } from 'express';
import {
  defaultLocale,
  isLocale,
  localeCookie,
  tmdbLanguages,
  type Locale,
} from '@taleshelf/contracts';

/** Interface locale of a request: explicit cookie first, then the browser preference. */
export function requestLocale(req: Request): Locale {
  const cookie = req.cookies?.[localeCookie] as unknown;
  if (isLocale(cookie)) return cookie;
  const header = req.get('accept-language') ?? '';
  for (const part of header.split(',')) {
    const code = part.trim().slice(0, 2).toLowerCase();
    if (isLocale(code)) return code;
  }
  return defaultLocale;
}
/** TMDB language tag (e.g. en-US) for the request. */
export function requestLanguage(req: Request): string {
  return tmdbLanguages[requestLocale(req)];
}
