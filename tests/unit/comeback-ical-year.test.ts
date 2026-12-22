import { describe, expect, it } from 'vitest';
import {
  bookmarkInput,
  calendarFeedInput,
  yearReviewInput,
} from '../../packages/contracts/src/index.js';
import { buildCalendar, escapeText, foldLine } from '../../apps/api/src/calendar/ical.js';
import {
  isoWeekday,
  longestStreak,
  yearReviewWindow,
} from '../../apps/api/src/year-review/rules.js';

describe('"Where was I?" notes', () => {
  it('needs at least one non-empty note and trims each field', () => {
    expect(bookmarkInput.safeParse({}).success).toBe(false);
    expect(bookmarkInput.safeParse({ recap: '   ', curious: '', reason: '' }).success).toBe(false);
    expect(bookmarkInput.parse({ curious: '  Wer ist der Verräter? ' })).toEqual({
      recap: '',
      curious: 'Wer ist der Verräter?',
      reason: '',
    });
  });
  it('rejects unknown fields and overlong notes', () => {
    expect(bookmarkInput.safeParse({ recap: 'x', episodeId: 'y' }).success).toBe(false);
    expect(bookmarkInput.safeParse({ recap: 'x'.repeat(1001) }).success).toBe(false);
  });
});

describe('iCal feed', () => {
  it('escapes RFC 5545 text values', () => {
    expect(escapeText('A, B; C\\D\nE')).toBe('A\\, B\\; C\\\\D\\nE');
  });
  it('folds long lines at 75 octets without splitting multi-byte characters', () => {
    const line = 'SUMMARY:' + 'Ü'.repeat(60);
    const folded = foldLine(line);
    const parts = folded.split('\r\n');
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    expect(parts.map((part, index) => (index ? part.slice(1) : part)).join('')).toBe(line);
  });
  it('builds all-day and timed events with stable UIDs and CRLF line endings', () => {
    const body = buildCalendar(
      [
        {
          uid: 'episode-1@taleshelf',
          summary: 'Show · S01E02',
          description: 'Pilot',
          url: 'https://x/media/1',
          day: '2026-12-31',
        },
        {
          uid: 'episode-2@taleshelf',
          summary: 'Show · S01E03',
          description: '',
          url: 'https://x/media/1',
          start: new Date('2026-11-20T02:00:00Z'),
          minutes: 45,
        },
      ],
      'en',
      new Date('2026-11-14T10:00:00Z'),
    );
    expect(body.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(body.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(body).toContain('X-WR-CALNAME:Taleshelf · Watch calendar');
    expect(body).toContain('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101');
    expect(body).toContain('DTSTART:20261120T020000Z\r\nDTEND:20261120T024500Z');
    expect(body).toContain('DTSTAMP:20261114T100000Z');
    expect(body.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(body.replace(/\r\n/g, '')).not.toMatch(/\n/);
  });
  it('defaults to including films', () => {
    expect(calendarFeedInput.parse({})).toEqual({ includeMovies: true });
    expect(calendarFeedInput.safeParse({ includeMovies: 'yes' }).success).toBe(false);
  });
});

describe('year in review', () => {
  it('counts the longest run of consecutive days', () => {
    expect(longestStreak([])).toBe(0);
    expect(longestStreak(['2026-03-01'])).toBe(1);
    expect(
      longestStreak([
        '2026-03-04',
        '2026-03-01',
        '2026-03-02',
        '2026-03-02',
        '2026-03-03',
        '2026-03-10',
      ]),
    ).toBe(4);
    // Month and year boundaries are ordinary consecutive days.
    expect(longestStreak(['2025-12-31', '2026-01-01', '2026-02-28', '2026-03-01'])).toBe(2);
  });
  it('uses ISO weekdays', () => {
    expect(isoWeekday('2026-11-16')).toBe(1);
    expect(isoWeekday('2026-11-15')).toBe(7);
  });
  it('accepts an optional plausible year', () => {
    expect(yearReviewInput.parse({ year: '2026' })).toEqual({ year: 2026 });
    expect(yearReviewInput.parse({})).toEqual({});
    expect(yearReviewInput.safeParse({ year: '20x6' }).success).toBe(false);
  });
  it('opens in December only, unless the test switch keeps it open', () => {
    expect(yearReviewWindow('2026-12-01')).toEqual({
      open: true,
      year: 2026,
      opensOn: '2026-12-01',
    });
    expect(yearReviewWindow('2026-12-31').open).toBe(true);
    expect(yearReviewWindow('2027-01-01')).toEqual({
      open: false,
      year: 2027,
      opensOn: '2027-12-01',
    });
    expect(yearReviewWindow('2026-11-30')).toEqual({
      open: false,
      year: 2026,
      opensOn: '2026-12-01',
    });
    expect(yearReviewWindow('2026-06-15', true).open).toBe(true);
  });
});
