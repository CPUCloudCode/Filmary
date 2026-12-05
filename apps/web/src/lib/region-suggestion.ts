import { timeZoneCountries } from './timezone-countries';

export type RegionSuggestion = {
  region: string;
  /** What the suggestion is based on, shown to the user for transparency. */
  source: 'timezone' | 'language' | 'default';
};

/**
 * Suggests the streaming country from signals the browser already has, in this order:
 * device time zone (IANA zone -> country), explicit region in the browser languages
 * (`de-AT` -> AT; a bare `de` says nothing about the country), then the server default.
 * Only countries with availability data qualify. Runs locally; nothing leaves the browser.
 */
export function suggestRegion({
  timeZone,
  languages,
  supported,
  fallback,
}: {
  timeZone: string | undefined;
  languages: readonly string[];
  supported: ReadonlySet<string>;
  fallback: string;
}): RegionSuggestion {
  const fromZone = timeZone ? timeZoneCountries[timeZone] : undefined;
  if (fromZone && supported.has(fromZone)) return { region: fromZone, source: 'timezone' };
  for (const tag of languages) {
    let region: string | undefined;
    try {
      region = new Intl.Locale(tag).region;
    } catch {
      continue;
    }
    if (region && supported.has(region)) return { region, source: 'language' };
  }
  return { region: fallback, source: 'default' };
}

/** Reads the browser signals; call only on the client. */
export function browserRegionSignals() {
  let timeZone: string | undefined;
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    timeZone = undefined;
  }
  const languages =
    typeof navigator === 'undefined'
      ? []
      : navigator.languages?.length
        ? navigator.languages
        : [navigator.language];
  return { timeZone, languages };
}
