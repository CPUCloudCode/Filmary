'use client';
import { type WatchPartyItem } from '@taleshelf/contracts';
import { useI18n } from '../../i18n';

/** The host's local time next to a date, when the host lives in another time zone. */
export function HostTime({ at, zone, name }: { at: string; zone: string; name: string }) {
  const { t, f } = useI18n();
  const time = f.elsewhere(at, zone);
  if (!time) return null;
  return <small className="party-host-time">{t('party.hostTime', { name, time })}</small>;
}

/** "2026-11-20T20:00" in the browser's time zone, for datetime-local inputs. */
export function localInput(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return (
    date.getFullYear() +
    '-' +
    pad(date.getMonth() + 1) +
    '-' +
    pad(date.getDate()) +
    'T' +
    pad(date.getHours()) +
    ':' +
    pad(date.getMinutes())
  );
}

/** A local day (YYYY-MM-DD) at 20:00, or tomorrow evening. */
export function eveningOf(day?: string) {
  const date = day ? new Date(day + 'T20:00:00') : new Date();
  if (!day) {
    date.setDate(date.getDate() + 1);
    date.setHours(20, 0, 0, 0);
  }
  return localInput(date);
}

export type WhenMode = 'FIXED' | 'POLL' | 'OPEN';

/** Two evenings to start a poll with: the given day (or tomorrow) and the day after. */
export const pollStart = (day?: string) => {
  const first = eveningOf(day);
  return [first, localInput(new Date(new Date(first).getTime() + 86_400_000))];
};

export const modeOf = (party: WatchPartyItem): WhenMode =>
  party.startsAt ? 'FIXED' : party.options.length ? 'POLL' : 'OPEN';

/** Poll dates are valid when there are two to six different, filled ones. */
export const pollValid = (options: string[]) =>
  options.length >= 2 &&
  options.every(Boolean) &&
  new Set(options.map((value) => new Date(value).getTime())).size === options.length;
