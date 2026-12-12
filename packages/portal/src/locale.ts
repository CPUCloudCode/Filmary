import { isLocale } from '@filmary/contracts';

/**
 * Interface languages of the support site and staff panel. The portal is written in German
 * and translated to English; the other Filmary languages (fr, es, it) fall back to English.
 */
export const portalLocales = ['de', 'en'] as const;
export type PortalLocale = (typeof portalLocales)[number];

/** Same order as the Filmary app: the shared language cookie, then the browser preference. */
export function resolvePortalLocale(
  cookie: string | undefined,
  acceptLanguage: string | null | undefined,
): PortalLocale {
  let locale = isLocale(cookie) ? cookie : null;
  if (!locale)
    for (const part of (acceptLanguage ?? '').split(',')) {
      const code = part.trim().slice(0, 2).toLowerCase();
      if (isLocale(code)) {
        locale = code;
        break;
      }
    }
  return !locale || locale === 'de' ? 'de' : 'en';
}
