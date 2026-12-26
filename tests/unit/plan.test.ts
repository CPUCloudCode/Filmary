import { describe, expect, it } from 'vitest';
import { shownPlan } from '../../apps/web/src/lib/plan.js';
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

describe('what the library shows of a plan', () => {
  const now = Date.parse('2026-12-26T12:00:00Z');
  const entry = {
    status: 'PLANNING' as const,
    priority: 2 as const,
    snoozedUntil: null,
    bingeWait: false,
    plannedAt: '2026-12-15T19:00:00.000Z',
  };
  it('keeps priority and date while a title is open, also when the date was missed', () => {
    expect(shownPlan(entry, now)).toMatchObject({ priority: 2, plannedAt: entry.plannedAt });
  });
  it.each(['COMPLETED', 'DROPPED'] as const)('shows nothing of an old plan once %s', (status) => {
    expect(Object.values(shownPlan({ ...entry, status }, now)).some(Boolean)).toBe(false);
    expect(Object.values(shownPlan({ ...entry, status, plannedAt: null }, now)).some(Boolean)).toBe(
      false,
    );
  });
  it('shows the plan for another viewing of a finished title', () => {
    const plannedAt = '2026-12-30T19:00:00.000Z';
    expect(shownPlan({ ...entry, status: 'COMPLETED', plannedAt }, now)).toMatchObject({
      priority: 2,
      plannedAt,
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
