import { describe, expect, it } from 'vitest';
import {
  appOnlyNotificationTypes,
  defaultNotificationSettings,
  digestHourInput,
  libraryBulkInput,
  libraryTag,
  notificationSettings,
  planInput,
  savedLibraryFilters,
  tagRenameInput,
  yearShareInput,
} from '../../packages/contracts/src/index.js';

const id = '00000000-0000-4000-8000-000000000001';

describe('own tags', () => {
  it('normalizes to trimmed lowercase with single spaces', () => {
    expect(libraryTag.parse('  Mit   Lisa ')).toBe('mit lisa');
    expect(libraryTag.parse('Sci-Fi')).toBe('sci-fi');
    expect(libraryTag.parse('Ärzte & Co.')).toBe('ärzte & co.');
    expect(libraryTag.parse('2024')).toBe('2024');
  });
  it('rejects empty, too long and odd tags', () => {
    expect(libraryTag.safeParse('   ').success).toBe(false);
    expect(libraryTag.safeParse('#horror').success).toBe(false);
    expect(libraryTag.safeParse('-start').success).toBe(false);
    expect(libraryTag.safeParse('a,b').success).toBe(false);
    expect(libraryTag.safeParse('x'.repeat(33)).success).toBe(false);
    expect(libraryTag.safeParse('x'.repeat(32)).success).toBe(true);
  });
  it('plan updates merge duplicate tags and allow at most ten', () => {
    expect(planInput.parse({ tags: ['Horror', 'horror ', 'Mit Lisa'] })).toEqual({
      tags: ['horror', 'mit lisa'],
    });
    expect(planInput.parse({ tags: [] })).toEqual({ tags: [] });
    const eleven = Array.from({ length: 11 }, (_, index) => 'tag' + index);
    expect(planInput.safeParse({ tags: eleven }).success).toBe(false);
    expect(planInput.safeParse({ tags: [...eleven.slice(0, 10), 'TAG0'] }).success).toBe(true);
  });
  it('bulk tagging adds or removes one normalized tag', () => {
    const parsed = libraryBulkInput.parse({
      mediaIds: [id],
      action: { kind: 'tag', tag: ' Halloween ', mode: 'add' },
    });
    expect(parsed.action).toEqual({ kind: 'tag', tag: 'halloween', mode: 'add' });
    expect(
      libraryBulkInput.safeParse({
        mediaIds: [id],
        action: { kind: 'tag', tag: 'x', mode: 'toggle' },
      }).success,
    ).toBe(false);
  });
  it('saved views and renames use the same rules', () => {
    expect(savedLibraryFilters.parse({ tag: 'Mit Lisa' })).toEqual({ tag: 'mit lisa' });
    expect(tagRenameInput.parse({ from: 'Horror', to: 'Grusel' })).toEqual({
      from: 'horror',
      to: 'grusel',
    });
  });
});

describe('daily episode reminder', () => {
  it('is opt-in and may also come by e-mail', () => {
    expect(defaultNotificationSettings.DAILY_EPISODES).toEqual({ app: false, email: false });
    expect(appOnlyNotificationTypes).not.toContain('DAILY_EPISODES');
    expect(notificationSettings.safeParse(defaultNotificationSettings).success).toBe(true);
  });
  it('accepts whole local hours only', () => {
    expect(digestHourInput.safeParse({ hour: 0 }).success).toBe(true);
    expect(digestHourInput.safeParse({ hour: 23 }).success).toBe(true);
    expect(digestHourInput.safeParse({ hour: 24 }).success).toBe(false);
    expect(digestHourInput.safeParse({ hour: 7.5 }).success).toBe(false);
    expect(digestHourInput.safeParse({ hour: 8, minute: 30 }).success).toBe(false);
  });
});

describe('year share links', () => {
  it('take a plausible year and nothing else', () => {
    expect(yearShareInput.safeParse({ year: 2026 }).success).toBe(true);
    expect(yearShareInput.safeParse({ year: 1800 }).success).toBe(false);
    expect(yearShareInput.safeParse({ year: 2026, public: true }).success).toBe(false);
  });
});
