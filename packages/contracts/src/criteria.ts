import { z } from 'zod';

/**
 * Own ratings of a title or book by criteria (F05). Optional, private and on the internal 1–100
 * scale; the overall rating stays the one that counts. A score derived from the criteria only
 * becomes it when the person takes it over (or has chosen automatic scores and confirms).
 */
export const titleCriteriaSets = {
  MOVIE: ['story', 'characters', 'acting', 'direction', 'atmosphere', 'visuals', 'sound'],
  TV: ['story', 'characters', 'acting', 'atmosphere', 'pacing', 'sound', 'consistency'],
  BOOK: ['story', 'characters', 'writing', 'narration', 'world', 'pacing', 'impact'],
} as const;
export type CriteriaKind = keyof typeof titleCriteriaSets;
export const titleCriteria = [
  'story',
  'characters',
  'acting',
  'atmosphere',
  'visuals',
  'pacing',
  'sound',
  'writing',
  'world',
  'impact',
  'direction',
  'consistency',
  'narration',
] as const;
export type TitleCriterion = (typeof titleCriteria)[number];
export type TitleCriteria = Partial<Record<TitleCriterion, number>>;

const score = z.number().int().min(1).max(100);
/** Criteria values as sent by clients: known keys only, each 1–100. */
export const criteriaValues = z.partialRecord(z.enum(titleCriteria), score);
/** Replaces all criteria of one own entry; an empty object removes them. */
export const titleCriteriaInput = z.object({ criteria: criteriaValues }).strict();
export type TitleCriteriaInput = z.input<typeof titleCriteriaInput>;

/** Whether every given criterion belongs to the set of this title type (or books). */
export function criteriaFit(type: CriteriaKind, criteria: TitleCriteria) {
  const allowed: readonly string[] = titleCriteriaSets[type];
  return Object.keys(criteria).every((key) => allowed.includes(key));
}
/** Reads stored criteria defensively: unknown keys and invalid values are dropped. */
export function criteriaOf(value: unknown): TitleCriteria {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: TitleCriteria = {};
  for (const key of titleCriteria) {
    const raw = (value as Record<string, unknown>)[key];
    if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= 100) out[key] = raw;
  }
  return out;
}
/** Criteria with double weight for each optional, manually chosen suggestion. */
export const criteriaFocus = {
  MOVIE: ['direction', 'visuals', 'sound'],
  TV: ['story', 'characters', 'consistency'],
  BOOK: ['writing', 'narration', 'world'],
} as const satisfies Record<CriteriaKind, readonly TitleCriterion[]>;

/** Mean of the filled criteria (1–100), or null without any. */
export function criteriaSuggestion(
  criteria: TitleCriteria,
  focus: readonly TitleCriterion[] = [],
): number | null {
  let total = 0;
  let weights = 0;
  for (const criterion of titleCriteria) {
    const value = criteria[criterion];
    if (value === undefined) continue;
    const weight = focus.includes(criterion) ? 2 : 1;
    total += value * weight;
    weights += weight;
  }
  return weights ? Math.round(total / weights) : null;
}

/** Pairs of criterion and overall rating needed before a relation is reported at all. */
export const CRITERIA_MIN_PAIRS = 5;
export interface CriteriaInsightItem {
  criterion: TitleCriterion;
  /** Titles with this criterion rated. */
  titles: number;
  /** Mean of this criterion (1–100). */
  average: number;
  /** Pearson correlation with the overall rating; null below the minimum or without spread. */
  correlation: number | null;
}
export interface CriteriaInsights {
  type: CriteriaKind | null;
  /** Titles with at least one criterion. */
  titles: number;
  items: CriteriaInsightItem[];
  /** Criterion that follows the overall rating most closely (correlation ≥ 0.35), if any. */
  strongest: TitleCriterion | null;
  /** True once at least one criterion has enough pairs for a statement. */
  enough: boolean;
}
function pearson(pairs: [number, number][]) {
  const n = pairs.length;
  const mx = pairs.reduce((sum, [x]) => sum + x, 0) / n;
  const my = pairs.reduce((sum, [, y]) => sum + y, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (const [x, y] of pairs) {
    sxy += (x - mx) * (y - my);
    sxx += (x - mx) ** 2;
    syy += (y - my) ** 2;
  }
  if (!sxx || !syy) return null;
  return Math.round((sxy / Math.sqrt(sxx * syy)) * 100) / 100;
}
/**
 * What the own criteria say: mean per criterion and how closely each follows the overall rating.
 * Only criteria that were actually rated appear; nothing is derived from empty criteria.
 */
export function criteriaInsights(
  type: CriteriaKind | null,
  rows: { criteria: TitleCriteria; rating: number | null }[],
): CriteriaInsights {
  const rated = rows.filter((row) => Object.keys(row.criteria).length > 0);
  const items: CriteriaInsightItem[] = [];
  for (const criterion of titleCriteria) {
    const values = rated.flatMap((row) =>
      row.criteria[criterion] === undefined ? [] : [row.criteria[criterion]!],
    );
    if (!values.length) continue;
    const pairs = rated.flatMap((row): [number, number][] =>
      row.criteria[criterion] !== undefined && row.rating !== null
        ? [[row.criteria[criterion]!, row.rating]]
        : [],
    );
    items.push({
      criterion,
      titles: values.length,
      average: Math.round(values.reduce((sum, value) => sum + value, 0) / values.length),
      correlation: pairs.length >= CRITERIA_MIN_PAIRS ? pearson(pairs) : null,
    });
  }
  const ranked = items
    .filter((item) => item.correlation !== null && item.correlation >= 0.35)
    .sort((a, b) => b.correlation! - a.correlation! || b.titles - a.titles);
  return {
    type,
    titles: rated.length,
    items,
    strongest: ranked[0]?.criterion ?? null,
    enough: items.some((item) => item.correlation !== null),
  };
}
