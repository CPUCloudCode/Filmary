import { defaultTimeZone, type TrackingStatus } from '@taleshelf/contracts';
import type { Translate } from '../i18n/core';

export const statusOrder: TrackingStatus[] = [
  'WATCHING',
  'REWATCHING',
  'PLANNING',
  'COMPLETED',
  'ON_HOLD',
  'DROPPED',
];
export const statusTone: Record<TrackingStatus, string> = {
  WATCHING: 'watching',
  REWATCHING: 'rewatching',
  PLANNING: 'planning',
  COMPLETED: 'completed',
  ON_HOLD: 'paused',
  DROPPED: 'dropped',
};
export type ImageSize = 'w92' | 'w154' | 'w185' | 'w342' | 'w500' | 'w780' | 'w1280' | 'h632';
export function tmdbImage(path: string | null | undefined, size: ImageSize) {
  return path ? 'https://image.tmdb.org/t/p/' + size + path : null;
}
export function year(date: string | null | undefined) {
  return date ? date.slice(0, 4) : null;
}
export function parseDay(value: string) {
  return new Date(value.length === 10 ? value + 'T12:00:00Z' : value);
}
export function scoreTone(score: number | null | undefined) {
  if (score === null || score === undefined) return 'none';
  return score >= 75 ? 'high' : score >= 60 ? 'mid' : 'low';
}
export function communityPercent(rating: number | null | undefined) {
  return rating === null || rating === undefined ? null : Math.round(rating);
}
export function episodeCode(season: number, number: number) {
  return 'S' + season + ' · E' + number;
}
export function idempotencyKey() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
}
export function todayIso() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
export function ageOn(birthday: string, until?: string | null) {
  const born = parseDay(birthday);
  const end = until ? parseDay(until) : new Date();
  let age = end.getUTCFullYear() - born.getUTCFullYear();
  const beforeBirthday =
    end.getUTCMonth() < born.getUTCMonth() ||
    (end.getUTCMonth() === born.getUTCMonth() && end.getUTCDate() < born.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age;
}
/** Format absolute timestamps in the viewer's zone, calendar dates without conversion. */
export function createFormat(intlLocale: string, t: Translate, timeZone = defaultTimeZone) {
  const long = new Intl.DateTimeFormat(intlLocale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone,
  });
  const short = new Intl.DateTimeFormat(intlLocale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone,
  });
  const day = new Intl.DateTimeFormat(intlLocale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const shortDay = new Intl.DateTimeFormat(intlLocale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const timestamp = new Intl.DateTimeFormat(intlLocale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
    timeZone,
  });
  const numbers = new Intl.NumberFormat(intlLocale);
  const relativeAuto = new Intl.RelativeTimeFormat(intlLocale, { numeric: 'auto' });
  const compactMoney = new Intl.NumberFormat(intlLocale, {
    style: 'currency',
    currency: 'USD',
    notation: 'compact',
    maximumFractionDigits: 1,
  });
  const amounts = new Map<string, Intl.NumberFormat>();
  let languages: Intl.DisplayNames | null = null;
  let regions: Intl.DisplayNames | null = null;
  try {
    languages = new Intl.DisplayNames([intlLocale], { type: 'language' });
    regions = new Intl.DisplayNames([intlLocale], { type: 'region' });
  } catch {
    /* Older engines fall back to raw codes. */
  }
  return {
    date(value: string | null | undefined, compact = false) {
      if (!value) return null;
      const date = parseDay(value);
      if (Number.isNaN(date.getTime())) return null;
      const formatter = value.length === 10 ? (compact ? shortDay : day) : compact ? short : long;
      return formatter.format(date);
    },
    dateTime(value: string | null | undefined) {
      if (!value) return null;
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? null : timestamp.format(date);
    },
    /** An amount in cents ("12,50 €"). */
    amount(cents: number, currency: string) {
      let formatter = amounts.get(currency);
      if (!formatter) {
        formatter = new Intl.NumberFormat(intlLocale, { style: 'currency', currency });
        amounts.set(currency, formatter);
      }
      return formatter.format(cents / 100);
    },
    /** The same as typed into a price field ("12,50"). */
    price(cents: number) {
      return (cents / 100).toLocaleString(intlLocale, {
        minimumFractionDigits: 2,
        useGrouping: false,
      });
    },
    /** The zone timestamps are shown in. */
    timeZone,
    /**
     * Weekday and time of a timestamp in another zone ("Fr., 21:00 GMT+1"), or null when that
     * zone shows the same wall time as the viewer's at that moment.
     */
    elsewhere(value: string, zone: string) {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return null;
      try {
        const offset = (inZone: string) =>
          new Intl.DateTimeFormat('en', { timeZone: inZone, timeZoneName: 'longOffset' })
            .formatToParts(date)
            .find((part) => part.type === 'timeZoneName')?.value;
        if (offset(zone) === offset(timeZone)) return null;
        return new Intl.DateTimeFormat(intlLocale, {
          weekday: 'short',
          hour: '2-digit',
          minute: '2-digit',
          timeZoneName: 'short',
          timeZone: zone,
        }).format(date);
      } catch {
        return null;
      }
    },
    pattern(options: Intl.DateTimeFormatOptions) {
      return new Intl.DateTimeFormat(intlLocale, options);
    },
    number(value: number, digits = 0) {
      return value.toLocaleString(intlLocale, { maximumFractionDigits: digits });
    },
    /** Share between 0 and 1 as a localized percentage ("40 %", "40%"). */
    percent(share: number) {
      return share.toLocaleString(intlLocale, { style: 'percent', maximumFractionDigits: 0 });
    },
    runtime(minutes: number | null | undefined) {
      if (!minutes) return null;
      const hours = Math.floor(minutes / 60);
      const rest = minutes % 60;
      const h = new Intl.NumberFormat(intlLocale, {
        style: 'unit',
        unit: 'hour',
        unitDisplay: 'short',
      });
      const m = new Intl.NumberFormat(intlLocale, {
        style: 'unit',
        unit: 'minute',
        unitDisplay: 'short',
      });
      return hours ? h.format(hours) + (rest ? ' ' + m.format(rest) : '') : m.format(rest);
    },
    watchTime(minutes: number) {
      const days = minutes / 1440;
      if (days >= 1) return { value: this.number(days, 1), label: t('tile.days') };
      return { value: this.number(minutes / 60, 1), label: t('tile.hours') };
    },
    money(value: number | null | undefined) {
      return value ? compactMoney.format(value) : null;
    },
    signedMoney(value: number) {
      return (value > 0 ? '+' : value < 0 ? '−' : '') + compactMoney.format(Math.abs(value));
    },
    language(code: string | null | undefined) {
      if (!code) return null;
      try {
        return languages?.of(code) ?? code;
      } catch {
        return code;
      }
    },
    region(code: string | null | undefined) {
      if (!code) return null;
      try {
        return regions?.of(code) ?? code;
      } catch {
        return code;
      }
    },
    plainNumber: numbers,
    /** "vor 5 Minuten", "gestern", "vor 3 Wochen". */
    relative(value: string) {
      const seconds = (new Date(value).getTime() - Date.now()) / 1000;
      const abs = Math.abs(seconds);
      const steps: [Intl.RelativeTimeFormatUnit, number][] = [
        ['second', 1],
        ['minute', 60],
        ['hour', 3600],
        ['day', 86400],
        ['week', 604800],
        ['month', 2629800],
        ['year', 31557600],
      ];
      let unit = steps[0]!;
      for (const step of steps) if (abs >= step[1]) unit = step;
      if (abs < 45) return relativeAuto.format(0, 'second');
      return relativeAuto.format(Math.round(seconds / unit[1]), unit[0]);
    },
    /** Calendar distance to a YYYY-MM-DD day: "heute", "morgen", "in 3 Tagen". */
    relativeDay(day: string) {
      const days = Math.round(
        (parseDay(day).getTime() - parseDay(todayIso()).getTime()) / 86400000,
      );
      return relativeAuto.format(days, 'day');
    },
  };
}
export type Format = ReturnType<typeof createFormat>;
