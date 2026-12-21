import { defaultTimeZone } from '@taleshelf/contracts';

/** Include UTC and stored aliases, which supportedValuesOf deliberately omits. */
export function timeZoneOptions(locale: string, current: string) {
  const zones =
    typeof Intl.supportedValuesOf === 'function'
      ? Intl.supportedValuesOf('timeZone')
      : [
          defaultTimeZone,
          'Europe/London',
          'America/New_York',
          'America/Los_Angeles',
          'Asia/Tokyo',
          'Australia/Sydney',
        ];
  const now = new Date();
  return [...new Set(['UTC', current, ...zones])].sort().map((value) => {
    const name =
      new Intl.DateTimeFormat(locale, {
        timeZone: value,
        timeZoneName: value === 'UTC' ? 'long' : 'longGeneric',
      })
        .formatToParts(now)
        .find((part) => part.type === 'timeZoneName')?.value ?? value;
    return { value, label: name + ' · ' + value.replaceAll('_', ' ') };
  });
}
