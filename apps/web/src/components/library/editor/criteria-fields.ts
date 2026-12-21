'use client';
import {
  criteriaFields,
  criteriaSettingsOf,
  type CriteriaKind,
  type CriterionField,
  type CriterionKey,
  type TitleCriteria,
} from '@taleshelf/contracts';
import { useI18n, type MessageKey } from '../../../i18n';
import { useSession } from '../../shell/providers';

/** The criteria of one set as the own account configured them (own ones, weights, hidden). */
export function useCriteriaFields(type: CriteriaKind): CriterionField[] {
  const { session } = useSession();
  return criteriaFields(type, criteriaSettingsOf(session.user?.criteriaSettings));
}
/** Keeps only values of criteria the account still has, so stale own keys are never sent back. */
export function knownCriteria(value: TitleCriteria, fields: CriterionField[]): TitleCriteria {
  const keys = new Set<string>(fields.map((field) => field.key));
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => keys.has(key)),
  ) as TitleCriteria;
}
export function useKnownCriteria(type: CriteriaKind) {
  const fields = useCriteriaFields(type);
  return (value: TitleCriteria) => knownCriteria(value, fields);
}
/** Built-in criteria are translated; own ones carry the name the person gave them. */
export function useCriterionLabel() {
  const { t } = useI18n();
  return (field: { key: CriterionKey; name: string | null }) =>
    field.name ?? t(('criteria.' + field.key) as MessageKey);
}
