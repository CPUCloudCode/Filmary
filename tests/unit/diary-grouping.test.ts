import { expect, it } from 'vitest';
import { groupEvents, type EventRow } from '../../apps/api/src/tracking/group.js';

function episode(id: string, season: number, number: number): EventRow['episode'] {
  return { id, number, title: 'Episode ' + number, season: { number: season }, translations: [] };
}
function event(
  id: string,
  at: string,
  options: Partial<EventRow> & { ep?: EventRow['episode'] } = {},
): EventRow {
  return {
    id,
    mediaId: options.mediaId ?? 'show',
    watchedAt: new Date(at),
    runtimeMinutes: 40,
    batchId: options.batchId ?? null,
    backfill: options.backfill ?? false,
    episode: options.ep === undefined ? episode('e' + id, 1, Number(id)) : options.ep,
  };
}
it('collapses a batch into one ranged diary entry', () => {
  const batch = '00000000-0000-4000-8000-000000000001';
  const groups = groupEvents(
    [
      event('7', '2026-11-08T20:00:00Z', { batchId: batch }),
      event('6', '2026-11-08T20:00:00Z', { batchId: batch }),
      event('5', '2026-11-08T20:00:00Z', { batchId: batch }),
    ],
    'Europe/Berlin',
  );
  expect(groups).toHaveLength(1);
  expect(groups[0]!.range).toMatchObject({ count: 3, first: { number: 5 }, last: { number: 7 } });
  expect(groups[0]!.ids).toEqual(['7', '6', '5']);
  expect(groups[0]!.runtimeMinutes).toBe(120);
});
it('merges single episodes of one show on the same local day, but not other days or titles', () => {
  const groups = groupEvents(
    [
      event('3', '2026-11-08T21:00:00Z'),
      event('2', '2026-11-08T19:00:00Z'),
      event('1', '2026-11-06T19:00:00Z'),
      event('9', '2026-11-06T18:00:00Z', { mediaId: 'other' }),
      event('m', '2026-11-06T17:00:00Z', { mediaId: 'movie', ep: null }),
    ],
    'Europe/Berlin',
  );
  expect(groups.map((group) => group.ids)).toEqual([['3', '2'], ['1'], ['9'], ['m']]);
  expect(groups[3]!.episode).toBeNull();
  expect(groups[3]!.range).toBeNull();
});
it('marks catch-up logging when every viewing in the group is backfilled', () => {
  const batch = '00000000-0000-4000-8000-000000000002';
  const [group] = groupEvents(
    [
      event('2', '2026-11-08T10:00:00Z', {
        batchId: batch,
        backfill: true,
        ep: episode('a', 2, 1),
      }),
      event('1', '2026-11-08T10:00:00Z', {
        batchId: batch,
        backfill: true,
        ep: episode('b', 1, 9),
      }),
    ],
    'UTC',
  );
  expect(group!.backfill).toBe(true);
  expect(group!.range).toMatchObject({
    first: { season: 1, number: 9 },
    last: { season: 2, number: 1 },
  });
});
