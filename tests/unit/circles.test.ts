import { describe, expect, it } from 'vitest';
import {
  circleCandidateInput,
  circleInput,
  circleInviteInput,
  circleUpdateInput,
  circleVoteInput,
  partyInput,
} from '../../packages/contracts/src/index.js';
import { rankCandidates, reasonsOf, type RankInput } from '../../apps/api/src/circles/rank.js';

const row = (
  id: string,
  tally: Partial<RankInput['tally']>,
  extra: Partial<RankInput> = {},
): RankInput => ({
  id,
  createdAt: new Date('2026-12-01T00:00:00Z'),
  tally: { yes: 0, maybe: 0, no: 0, missing: 0, ...tally },
  overBudget: false,
  available: null,
  ...extra,
});

describe('watch circles', () => {
  it('rank: objections last, then budget and services, then yes and maybe', () => {
    const { ordered, pick } = rankCandidates(
      [
        row('veto', { yes: 3, no: 1 }),
        row('long', { yes: 4 }, { overBudget: true }),
        row('elsewhere', { yes: 4 }, { available: false }),
        row('maybe', { yes: 1, maybe: 3 }),
        row('strong', { yes: 3, maybe: 1 }),
        row('open', { missing: 4 }),
      ],
      4,
    );
    expect(ordered.map((item) => item.id)).toEqual([
      'strong',
      'maybe',
      'open',
      'elsewhere',
      'long',
      'veto',
    ]);
    // The pick needs at least one yes and nothing against it.
    expect(pick).toEqual(['strong', 'maybe']);
  });
  it('rank: ties go to fewer missing votes, then the older proposal', () => {
    const { ordered } = rankCandidates(
      [
        row('newer', { yes: 2, missing: 1 }, { createdAt: new Date('2026-12-03T00:00:00Z') }),
        row('older', { yes: 2, missing: 1 }, { createdAt: new Date('2026-12-02T00:00:00Z') }),
        row('complete', { yes: 2, no: 0 }),
      ],
      3,
    );
    expect(ordered.map((item) => item.id)).toEqual(['complete', 'older', 'newer']);
  });
  it('explain the ranking in plain reasons', () => {
    expect(reasonsOf(row('a', { yes: 3 }), 3)).toEqual(['ALL_YES']);
    expect(reasonsOf(row('a', { yes: 2, maybe: 1 }), 3)).toEqual(['NO_OBJECTION']);
    expect(reasonsOf(row('a', { yes: 2, missing: 1 }), 3)).toEqual(['MAJORITY', 'WAITING']);
    expect(reasonsOf(row('a', { yes: 1, no: 1, missing: 1 }), 3)).toEqual(['OBJECTION', 'WAITING']);
    expect(
      reasonsOf(row('a', { yes: 1, missing: 2 }, { overBudget: true, available: true }), 3),
    ).toEqual(['WAITING', 'OVER_BUDGET', 'AVAILABLE']);
    expect(reasonsOf(row('a', { yes: 3 }, { available: false }), 3)).toEqual([
      'ALL_YES',
      'NOT_AVAILABLE',
    ]);
  });
  it('validate circles, invitations, proposals and votes', () => {
    expect(circleInput.parse({ name: ' Freitag ', invite: ['ana_1', 'ana_1'] })).toEqual({
      name: 'Freitag',
      description: '',
      budgetMinutes: null,
      region: null,
      providerIds: [],
      invite: ['ana_1'],
    });
    expect(circleInput.safeParse({ name: '' }).success).toBe(false);
    expect(circleInput.safeParse({ name: 'x', budgetMinutes: 20 }).success).toBe(false);
    expect(circleInput.safeParse({ name: 'x', region: 'de' }).success).toBe(false);
    expect(
      circleInput.safeParse({ name: 'x', providerIds: Array.from({ length: 13 }, (_, i) => i + 1) })
        .success,
    ).toBe(false);
    expect(circleUpdateInput.safeParse({}).success).toBe(false);
    expect(circleUpdateInput.parse({ budgetMinutes: null })).toEqual({ budgetMinutes: null });
    expect(circleInviteInput.safeParse({ usernames: [] }).success).toBe(false);
    expect(
      circleCandidateInput.safeParse({ mediaId: '00000000-0000-4000-8000-000000000001' }).success,
    ).toBe(true);
    expect(circleVoteInput.safeParse({ vote: 'NO' }).success).toBe(true);
    expect(circleVoteInput.safeParse({ vote: null }).success).toBe(true);
    expect(circleVoteInput.safeParse({ vote: 'LATER' }).success).toBe(false);
    expect(
      partyInput.safeParse({
        mediaId: '00000000-0000-4000-8000-000000000001',
        guests: ['ana_1'],
        circleId: '00000000-0000-4000-8000-000000000002',
      }).success,
    ).toBe(true);
  });
});
