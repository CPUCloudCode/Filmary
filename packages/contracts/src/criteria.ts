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
/**
 * Own criteria a person adds to a set ("Humor", "Soundtrack" …). The key is random and never
 * reused, so renaming one keeps its values and a deleted one cannot come back with old values.
 */
export type CustomCriterion = `x_${string}`;
export type CriterionKey = TitleCriterion | CustomCriterion;
export type TitleCriteria = Partial<Record<CriterionKey, number>>;
export const CUSTOM_CRITERION_PATTERN = /^x_[a-z0-9]{8}$/;
export const CUSTOM_CRITERIA_MAX = 5;
export const CUSTOM_CRITERION_NAME_MAX = 32;
export const isCustomCriterion = (key: string): key is CustomCriterion =>
  CUSTOM_CRITERION_PATTERN.test(key);
const builtIn = (key: string): key is TitleCriterion =>
  (titleCriteria as readonly string[]).includes(key);

const score = z.number().int().min(1).max(100);
const criterionKey = z.union([z.enum(titleCriteria), z.string().regex(CUSTOM_CRITERION_PATTERN)]);
/** Criteria values as sent by clients: known or own keys only, each 1–100. */
export const criteriaValues = z
  .record(criterionKey, score)
  .refine((value) => Object.keys(value).length <= titleCriteria.length + CUSTOM_CRITERIA_MAX, {
    message: 'Zu viele Kriterien.',
  })
  .transform((value) => value as TitleCriteria);
/** Replaces all criteria of one own entry; an empty object removes them. */
export const titleCriteriaInput = z.object({ criteria: criteriaValues }).strict();
export type TitleCriteriaInput = z.input<typeof titleCriteriaInput>;

/** Weight of a criterion in the suggested overall score: normal, more, most important. */
export const criterionWeight = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type CriterionWeight = z.infer<typeof criterionWeight>;
const kindSettings = z
  .object({
    /** Only weights other than 1 are stored. */
    weights: z.record(criterionKey, criterionWeight).default({}),
    /** Built-in criteria the person does not want to see in the editor. */
    hidden: z.array(z.enum(titleCriteria)).max(titleCriteria.length).default([]),
    custom: z
      .array(
        z
          .object({
            key: z.string().regex(CUSTOM_CRITERION_PATTERN),
            name: z.string().trim().min(1).max(CUSTOM_CRITERION_NAME_MAX),
          })
          .strict(),
      )
      .max(CUSTOM_CRITERIA_MAX)
      .default([]),
  })
  .strict();
/** Own criteria, weights and hidden criteria per set; stored on the account. */
export const criteriaSettingsInput = z
  .object({
    MOVIE: kindSettings.optional(),
    TV: kindSettings.optional(),
    BOOK: kindSettings.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    for (const kind of ['MOVIE', 'TV', 'BOOK'] as const) {
      const set = value[kind];
      if (!set) continue;
      const allowed: readonly string[] = titleCriteriaSets[kind];
      const keys = set.custom.map((item) => item.key);
      const names = set.custom.map((item) => item.name.toLocaleLowerCase('de'));
      if (new Set(keys).size !== keys.length || new Set(names).size !== names.length)
        ctx.addIssue({ code: 'custom', path: [kind, 'custom'], message: 'Doppelte Kriterien.' });
      if (set.hidden.some((key) => !allowed.includes(key)))
        ctx.addIssue({ code: 'custom', path: [kind, 'hidden'], message: 'Unbekanntes Kriterium.' });
      if (Object.keys(set.weights).some((key) => !allowed.includes(key) && !keys.includes(key)))
        ctx.addIssue({
          code: 'custom',
          path: [kind, 'weights'],
          message: 'Unbekanntes Kriterium.',
        });
    }
  });
export type CriteriaSettingsInput = z.input<typeof criteriaSettingsInput>;
export interface CriteriaKindSettings {
  weights: Partial<Record<CriterionKey, CriterionWeight>>;
  hidden: TitleCriterion[];
  custom: { key: CustomCriterion; name: string }[];
}
export type CriteriaSettings = Record<CriteriaKind, CriteriaKindSettings>;
const emptyKind = (): CriteriaKindSettings => ({ weights: {}, hidden: [], custom: [] });
/** Reads stored settings defensively; anything invalid falls back to the plain sets. */
export function criteriaSettingsOf(value: unknown): CriteriaSettings {
  const parsed = criteriaSettingsInput.safeParse(value ?? {});
  const data = parsed.success ? parsed.data : {};
  const out = { MOVIE: emptyKind(), TV: emptyKind(), BOOK: emptyKind() };
  for (const kind of ['MOVIE', 'TV', 'BOOK'] as const) {
    const set = data[kind];
    if (!set) continue;
    out[kind] = {
      weights: Object.fromEntries(
        Object.entries(set.weights).filter(([, weight]) => weight !== 1),
      ) as CriteriaKindSettings['weights'],
      hidden: set.hidden,
      custom: set.custom as CriteriaKindSettings['custom'],
    };
  }
  return out;
}
/** A criterion as the editor shows it: built-in (translated by key) or own (with its name). */
export interface CriterionField {
  key: CriterionKey;
  /** Own name for custom criteria; null for built-in ones. */
  name: string | null;
  weight: CriterionWeight;
  hidden: boolean;
}
/** The criteria of one set in order: built-in first, then own ones. */
export function criteriaFields(kind: CriteriaKind, settings?: CriteriaSettings): CriterionField[] {
  const own = settings?.[kind] ?? emptyKind();
  return [
    ...titleCriteriaSets[kind].map((key) => ({
      key,
      name: null,
      weight: own.weights[key] ?? 1,
      hidden: own.hidden.includes(key),
    })),
    ...own.custom.map((item) => ({
      key: item.key,
      name: item.name,
      weight: own.weights[item.key] ?? 1,
      hidden: false,
    })),
  ];
}

/**
 * Whether every given criterion belongs to this set: built-in ones of the type, own ones only if
 * the account has them (`'any'` accepts every well-formed own key, for checks without settings).
 */
export function criteriaFit(
  type: CriteriaKind,
  criteria: TitleCriteria,
  custom: readonly string[] | 'any' = [],
) {
  const allowed: readonly string[] = titleCriteriaSets[type];
  return Object.keys(criteria).every((key) =>
    isCustomCriterion(key) ? custom === 'any' || custom.includes(key) : allowed.includes(key),
  );
}
/** Reads stored criteria defensively: unknown keys and invalid values are dropped. */
export function criteriaOf(value: unknown): TitleCriteria {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: TitleCriteria = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!builtIn(key) && !isCustomCriterion(key)) continue;
    if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= 100)
      out[key as CriterionKey] = raw;
  }
  return out;
}
/** A criterion shown with a review: built-in by key, own ones with the author's name. */
export interface ReviewCriterion {
  key: CriterionKey;
  name: string | null;
  value: number;
}
/** The author's criteria in set order, own ones with names; unknown own keys are left out. */
export function reviewCriteria(
  kind: CriteriaKind,
  criteria: TitleCriteria,
  settings: CriteriaSettings,
): ReviewCriterion[] {
  return criteriaFields(kind, settings).flatMap((field) => {
    const value = criteria[field.key];
    return value === undefined ? [] : [{ key: field.key, name: field.name, value }];
  });
}
/**
 * Criteria and notes another person chose to show the viewer on one entry; only set where
 * something is shared (never in the own library, where the full values are available).
 */
export interface SharedEntryExtras {
  notes: string;
  criteria: ReviewCriterion[];
}
/** Community mean of one built-in criterion. */
export interface CommunityCriterion {
  key: TitleCriterion;
  mean: number;
  count: number;
}
/** Means per built-in criterion of the set; a criterion needs `threshold` values. */
export function communityCriteria(
  kind: CriteriaKind,
  rows: unknown[],
  threshold: number,
): CommunityCriterion[] {
  const parsed = rows.map(criteriaOf);
  return titleCriteriaSets[kind].flatMap((key) => {
    const values = parsed.flatMap((row) => (row[key] === undefined ? [] : [row[key]!]));
    return values.length >= threshold
      ? [
          {
            key,
            mean: Math.round(values.reduce((sum, value) => sum + value, 0) / values.length),
            count: values.length,
          },
        ]
      : [];
  });
}
/** Only the built-in criteria, as they may count anonymously for the community. */
export function builtInCriteria(criteria: TitleCriteria): Partial<Record<TitleCriterion, number>> {
  return Object.fromEntries(Object.entries(criteria).filter(([key]) => builtIn(key)));
}
/** Criteria with double weight for each optional, manually chosen suggestion. */
export const criteriaFocus = {
  MOVIE: ['direction', 'visuals', 'sound'],
  TV: ['story', 'characters', 'consistency'],
  BOOK: ['writing', 'narration', 'world'],
} as const satisfies Record<CriteriaKind, readonly TitleCriterion[]>;

/**
 * Weighted mean of the filled criteria (1–100), or null without any. Own weights (1–3) apply to
 * every suggestion; the optional focus doubles its criteria on top for this one suggestion.
 */
export function criteriaSuggestion(
  criteria: TitleCriteria,
  focus: readonly CriterionKey[] = [],
  own: Partial<Record<CriterionKey, CriterionWeight>> = {},
): number | null {
  let total = 0;
  let weights = 0;
  for (const [criterion, value] of Object.entries(criteria) as [CriterionKey, number][]) {
    if (value === undefined) continue;
    const weight = (own[criterion] ?? 1) * (focus.includes(criterion) ? 2 : 1);
    total += value * weight;
    weights += weight;
  }
  return weights ? Math.round(total / weights) : null;
}

/** Pairs of criterion and overall rating needed before a relation is reported at all. */
export const CRITERIA_MIN_PAIRS = 5;
export interface CriteriaInsightItem {
  criterion: CriterionKey;
  /** Own name of a custom criterion; null for built-in ones. */
  name: string | null;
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
  strongest: CriterionKey | null;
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
  /** Own criteria with their names; values of own criteria without a name are left out. */
  custom: { key: CustomCriterion; name: string }[] = [],
): CriteriaInsights {
  const rated = rows.filter((row) => Object.keys(row.criteria).length > 0);
  const items: CriteriaInsightItem[] = [];
  const names = new Map<CriterionKey, string>(custom.map((item) => [item.key, item.name]));
  for (const criterion of [...titleCriteria, ...names.keys()] as CriterionKey[]) {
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
      name: names.get(criterion) ?? null,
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
