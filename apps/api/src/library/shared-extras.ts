import {
  criteriaOf,
  criteriaSettingsOf,
  reviewCriteria,
  type CriteriaKind,
  type SharedEntryExtras,
  type Visibility,
} from '@taleshelf/contracts';
import { privacyOf, restrictVisibility } from '../users/access.js';

/** Owner fields that decide whether criteria and notes of an entry reach other people. */
export const extrasOwnerSelect = {
  visibility: true,
  privacy: true,
  criteriaSettings: true,
  criteriaVisibility: true,
  notesVisibility: true,
} as const;
export interface ExtrasOwner {
  visibility: Visibility;
  privacy: unknown;
  criteriaSettings: unknown;
  criteriaVisibility: Visibility;
  notesVisibility: Visibility;
}
export interface ExtrasEntry {
  visibility: Visibility;
  notes: string;
  criteria: unknown;
  criteriaVisibility: Visibility | null;
  notesVisibility: Visibility | null;
}

/**
 * Criteria and notes of one entry as far as `audience` (see `entryAudience`) may see them. Never
 * wider than the profile, the library area and the entry itself; entries without an own choice
 * follow the account default, which starts private. Undefined when nothing is shared.
 */
export function sharedExtras(
  kind: CriteriaKind,
  owner: ExtrasOwner,
  entry: ExtrasEntry,
  audience: readonly Visibility[],
): SharedEntryExtras | undefined {
  const cap = restrictVisibility(
    owner.visibility,
    privacyOf(owner.privacy).library,
    entry.visibility,
  );
  const reaches = (choice: Visibility) => audience.includes(restrictVisibility(cap, choice));
  const notes = reaches(entry.notesVisibility ?? owner.notesVisibility) ? entry.notes.trim() : '';
  const criteria = reaches(entry.criteriaVisibility ?? owner.criteriaVisibility)
    ? reviewCriteria(kind, criteriaOf(entry.criteria), criteriaSettingsOf(owner.criteriaSettings))
    : [];
  return notes || criteria.length ? { notes, criteria } : undefined;
}
