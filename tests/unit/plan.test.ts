import { describe, expect, it } from 'vitest';
import { planInput, savedLibraryFilters } from '../../packages/contracts/src/index.js';

describe('private planning contracts', () => {
  it('accepts the four priorities and snooze days, nothing else', () => {
    expect(planInput.safeParse({ priority: 3 }).success).toBe(true);
    expect(planInput.safeParse({ priority: 4 }).success).toBe(false);
    expect(planInput.safeParse({ priority: 1.5 }).success).toBe(false);
    expect(planInput.safeParse({ snoozedUntil: '2026-12-24' }).success).toBe(true);
    expect(planInput.safeParse({ snoozedUntil: null }).success).toBe(true);
    expect(planInput.safeParse({ snoozedUntil: '24.12.2026' }).success).toBe(false);
    expect(planInput.safeParse({}).success).toBe(false);
    expect(planInput.safeParse({ priority: 1, notes: 'x' }).success).toBe(false);
  });
  it('saved views can sort by priority and show snoozed titles', () => {
    expect(savedLibraryFilters.parse({ sort: 'priority', snoozed: 'only' })).toEqual({
      sort: 'priority',
      snoozed: 'only',
    });
  });
});

describe('library bulk contract', () => {
  const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
  it('accepts one known action for up to 200 distinct titles', async () => {
    const { libraryBulkInput } = await import('../../packages/contracts/src/index.js');
    expect(
      libraryBulkInput.safeParse({
        mediaIds: [id(1)],
        action: { kind: 'status', status: 'PLANNING' },
      }).success,
    ).toBe(true);
    expect(
      libraryBulkInput.safeParse({ mediaIds: [id(1), id(1)], action: { kind: 'remove' } }).success,
    ).toBe(false);
    expect(
      libraryBulkInput.safeParse({
        mediaIds: Array.from({ length: 201 }, (_, n) => id(n)),
        action: { kind: 'remove' },
      }).success,
    ).toBe(false);
    expect(
      libraryBulkInput.safeParse({ mediaIds: [id(1)], action: { kind: 'priority', priority: 7 } })
        .success,
    ).toBe(false);
    expect(
      libraryBulkInput.safeParse({ mediaIds: [id(1)], action: { kind: 'rate', rating: 50 } })
        .success,
    ).toBe(false);
  });
});
