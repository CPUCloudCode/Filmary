import { describe, expect, it } from 'vitest';
import { preferencesInput, timeZone } from '../../packages/contracts/src/index.js';
import { createTranslator } from '../../apps/web/src/i18n/core.js';
import { createFormat } from '../../apps/web/src/lib/format.js';
import { timeZoneOptions } from '../../apps/web/src/lib/timezone.js';

const format = (zone: string, locale = 'de-DE') =>
  createFormat(locale, createTranslator('de').t, zone);

describe('account time zones', () => {
  it('accepts real IANA zones and aliases, rejecting invalid zones and fixed offsets', () => {
    for (const timezone of ['UTC', 'Europe/Berlin', 'Asia/Kathmandu', 'US/Pacific']) {
      expect(preferencesInput.parse({ timezone })).toEqual({ timezone });
    }
    for (const value of ['', 'Mars/Olympus', '+01:00', 'Europe/Berlin<script>', 'A'.repeat(101)]) {
      expect(timeZone.safeParse(value).success, value).toBe(false);
    }
  });

  it('handles both daylight saving transitions using the timestamp’s actual offset', () => {
    const f = format('Europe/Berlin');
    expect(f.dateTime('2026-03-29T00:30:00Z')).toContain('01:30');
    expect(f.dateTime('2026-03-29T01:30:00Z')).toContain('03:30');
    const first = f.dateTime('2026-10-25T00:30:00Z');
    const second = f.dateTime('2026-10-25T01:30:00Z');
    expect(first).toContain('02:30');
    expect(second).toContain('02:30');
    expect(first).not.toEqual(second); // The zone abbreviation disambiguates repeated hours.
  });

  it('converts timestamps across years without moving date-only release or diary days', () => {
    const west = format('America/Los_Angeles');
    expect(west.dateTime('2026-01-01T00:30:00Z')).toContain('31. Dezember 2025');
    expect(west.dateTime('2026-01-01T00:30:00Z')).toContain('16:30');
    expect(west.date('2026-01-01T00:30:00Z')).toBe('31. Dezember 2025');
    expect(west.date('2026-01-01')).toBe('1. Januar 2026');
    expect(format('Pacific/Kiritimati').dateTime('2026-01-01T00:30:00Z')).toContain('14:30');
  });

  it('uses localized dates, times and zone labels in all supported languages', () => {
    for (const [locale, month] of [
      ['de-DE', 'März'],
      ['en-GB', 'March'],
      ['fr-FR', 'mars'],
      ['es-ES', 'marzo'],
      ['it-IT', 'marzo'],
    ]) {
      expect(format('UTC', locale).dateTime('2026-03-29T14:05:00Z')).toContain(month);
      expect(format('UTC', locale).dateTime('2026-03-29T14:05:00Z')).toContain('14:05');
    }
    const german = timeZoneOptions('de-DE', 'US/Pacific');
    expect(german.find((option) => option.value === 'UTC')?.label).toContain(
      'Koordinierte Weltzeit',
    );
    expect(german.some((option) => option.value === 'US/Pacific')).toBe(true);
    expect(
      timeZoneOptions('fr-FR', 'UTC').find((option) => option.value === 'UTC')?.label,
    ).toContain('temps universel');
  });

  it('returns no timestamp for absent or invalid values', () => {
    const f = format('UTC');
    expect(f.dateTime(null)).toBeNull();
    expect(f.dateTime(undefined)).toBeNull();
    expect(f.dateTime('not a date')).toBeNull();
  });
});
