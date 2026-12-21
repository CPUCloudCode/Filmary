import type { CircleReason } from '@taleshelf/contracts';

export interface Tally {
  yes: number;
  maybe: number;
  no: number;
  /** Joined members without a vote. */
  missing: number;
}
export interface RankInput {
  id: string;
  createdAt: Date;
  tally: Tally;
  overBudget: boolean;
  /** Null when the circle chose no services. */
  available: boolean | null;
}

/** Reasons for one candidate, in the order they matter. */
export function reasonsOf(row: RankInput, members: number): CircleReason[] {
  const { yes, no, missing } = row.tally;
  const reasons: CircleReason[] = [];
  if (no > 0) reasons.push('OBJECTION');
  else if (yes === members && missing === 0) reasons.push('ALL_YES');
  else if (missing === 0) reasons.push('NO_OBJECTION');
  else if (yes * 2 > members) reasons.push('MAJORITY');
  if (missing > 0) reasons.push('WAITING');
  if (row.overBudget) reasons.push('OVER_BUDGET');
  if (row.available === true) reasons.push('AVAILABLE');
  if (row.available === false) reasons.push('NOT_AVAILABLE');
  return reasons;
}

/**
 * Orders open candidates for a circle and picks up to three for the next session. A single
 * "not tonight" moves a title behind all others; then titles over the time budget and titles
 * none of the circle's services offers. Within a group: yes counts twice, maybe once, then
 * fewer missing votes, then the older proposal.
 */
export function rankCandidates<T extends RankInput>(rows: T[], members: number) {
  const penalty = (row: T) =>
    (row.tally.no > 0 ? 4 : 0) + (row.overBudget ? 2 : 0) + (row.available === false ? 1 : 0);
  const score = (row: T) => row.tally.yes * 2 + row.tally.maybe;
  const ordered = [...rows].sort(
    (a, b) =>
      penalty(a) - penalty(b) ||
      score(b) - score(a) ||
      a.tally.missing - b.tally.missing ||
      a.createdAt.getTime() - b.createdAt.getTime() ||
      a.id.localeCompare(b.id),
  );
  const pick = ordered
    .filter((row) => penalty(row) === 0 && row.tally.yes > 0)
    .slice(0, 3)
    .map((row) => row.id);
  return {
    ordered,
    pick,
    reasons: new Map(ordered.map((row) => [row.id, reasonsOf(row, members)])),
  };
}

/** Vote-based reasons stay hidden until the viewer voted on that candidate. */
export const voteReasons: ReadonlySet<CircleReason> = new Set([
  'ALL_YES',
  'NO_OBJECTION',
  'MAJORITY',
  'OBJECTION',
  'WAITING',
]);
