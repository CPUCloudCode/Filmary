import { BadRequestException } from '@nestjs/common';
import type { SyncConflictResolution, SyncConflictsPage } from '@taleshelf/contracts';
import { direction, type Field, type MergeRules } from '../tmdb/merge.js';
import { planSchema, type Plan } from '../tmdb/plan.js';

type ConflictTask = { id: string; title: string; type: 'MOVIE' | 'TV'; plan: unknown };
const filled = (value: number | boolean | null) => value !== null && value !== false;
const allowed = (rules: MergeRules, plan: Plan, field: Field) => {
  const mode = direction(rules, field);
  const sources: SyncConflictsPage['items'][number]['fields'][number]['sources'] = [];
  if (
    (mode === 'EXPORT' || mode === 'TWO_WAY') &&
    (rules.syncRemovals || filled(plan.local[field]))
  )
    sources.push('TALESHELF');
  if (
    (mode === 'IMPORT' || mode === 'TWO_WAY') &&
    (field !== 'watchlist' || plan.protectedStatus === false) &&
    (rules.syncRemovals || filled(plan.remote[field]))
  )
    sources.push('REMOTE');
  return sources;
};

export const conflictPageSize = 20;
export function conflictPage(rows: ConflictTask[], rules: MergeRules): SyncConflictsPage {
  const page = rows.slice(0, conflictPageSize);
  return {
    next: rows.length > conflictPageSize ? page.at(-1)!.id : null,
    items: page.map(({ id, title, type, plan }) => {
      const parsed = planSchema.parse(plan);
      return {
        id,
        title,
        type,
        fields: parsed.conflicts.map((field) => ({
          field,
          local: parsed.local[field],
          remote: parsed.remote[field],
          sources: allowed(rules, parsed, field),
        })),
      };
    }),
  };
}

export function resolveConflicts(
  rows: { id: string; plan: unknown }[],
  resolutions: SyncConflictResolution[],
  rules: MergeRules,
) {
  const choices = new Map(resolutions.map((choice) => [choice.taskId, choice.fields]));
  const invalid = () => new BadRequestException('Ungültige Konfliktauswahl für diese Vorschau.');
  if (choices.size !== resolutions.length || choices.size !== rows.length) throw invalid();
  return rows.map(({ id, plan }) => {
    const parsed = planSchema.parse(plan);
    const selected = choices.get(id);
    if (!selected || Object.keys(selected).length !== parsed.conflicts.length) throw invalid();
    for (const field of parsed.conflicts) {
      const source = selected[field];
      if (!source || !allowed(rules, parsed, field).includes(source)) throw invalid();
      if (source === 'REMOTE') Object.assign(parsed.next, { [field]: parsed.remote[field] });
      else Object.assign(parsed.push, { [field]: parsed.local[field] });
    }
    return { id, plan: { ...parsed, conflicts: [] } };
  });
}
