'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { SyncConflictResolution, SyncConflictsPage } from '@taleshelf/contracts';
import { Button, Select } from '@taleshelf/ui';
import { api } from '@taleshelf/ui/api';
import { useI18n } from '../../../i18n';
import { useSession } from '../../shell/providers';

type Conflict = SyncConflictsPage['items'][number];
export type ConflictChoice = SyncConflictResolution & { fieldCount: number };
const fieldLabels = {
  rating: 'tmdb.ratings',
  favorite: 'tmdb.favorites',
  watchlist: 'tmdb.watchlist',
} as const;

export function SyncConflicts({
  provider,
  runId,
  disabled,
  choices,
  onChange,
}: {
  provider: 'TMDB' | 'Trakt';
  runId: string;
  disabled: boolean;
  choices: ConflictChoice[];
  onChange: (choices: ConflictChoice[]) => void;
}) {
  const { t, f, error } = useI18n();
  const { session } = useSession();
  const [cursors, setCursors] = useState<string[]>([]);
  const after = cursors.at(-1);
  const path = provider === 'TMDB' ? '/tmdb/conflicts' : '/me/trakt/conflicts';
  const query = useQuery({
    queryKey: ['sync-conflicts', provider, session.user?.id, runId, after],
    queryFn: async () => {
      const page = await api<SyncConflictsPage>(
        path + '?' + new URLSearchParams({ runId, ...(after ? { after } : {}) }),
      );
      if (!Array.isArray(page?.items)) throw new Error('Invalid sync conflict page');
      return page;
    },
  });
  const formatValue = (value: number | boolean | null) =>
    typeof value === 'number' ? f.number(value) : t(value ? 'tmdb.conflict.present' : 'tmdb.none');
  function choose(item: Conflict, field: Conflict['fields'][number]['field'], value: string) {
    const fields = { ...choices.find((choice) => choice.taskId === item.id)?.fields };
    if (value === 'TALESHELF' || value === 'REMOTE') fields[field] = value;
    else delete fields[field];
    const rest = choices.filter((choice) => choice.taskId !== item.id);
    onChange(
      Object.keys(fields).length
        ? [...rest, { taskId: item.id, fields, fieldCount: item.fields.length }]
        : rest,
    );
  }
  return (
    <details className="tmdb-samples" open>
      <summary>{t('tmdb.conflict.choose')}</summary>
      <p className="field-hint">{t('tmdb.conflict.chooseHint')}</p>
      {query.isPending && <p role="status">{t('common.loading')}</p>}
      {query.error && (
        <p className="form-error" role="alert">
          {error(query.error)}
        </p>
      )}
      {query.data && (
        <ul>
          {query.data.items.map((item) => (
            <li key={item.id}>
              <strong>
                {item.title} · {t(item.type === 'MOVIE' ? 'common.movie' : 'common.show')}
              </strong>
              {item.fields.map(({ field, local, remote, sources }) => (
                <label key={field} className="field">
                  <span>
                    {t(fieldLabels[field])} · Taleshelf {formatValue(local)} · {provider}{' '}
                    {formatValue(remote)}
                  </span>
                  <Select
                    label={item.title + ' · ' + t(fieldLabels[field])}
                    disabled={disabled || sources.length === 0}
                    value={choices.find((choice) => choice.taskId === item.id)?.fields[field] ?? ''}
                    onValueChange={(value) => choose(item, field, value)}
                  >
                    <option value="">{t('tmdb.conflict.leave')}</option>
                    {sources.map((source) => (
                      <option key={source} value={source}>
                        {t('tmdb.conflict.use', {
                          source: source === 'TALESHELF' ? 'Taleshelf' : provider,
                        })}
                      </option>
                    ))}
                  </Select>
                </label>
              ))}
            </li>
          ))}
        </ul>
      )}
      <div className="button-row">
        {!!cursors.length && (
          <Button size="sm" variant="ghost" onClick={() => setCursors(cursors.slice(0, -1))}>
            {t('common.back')}
          </Button>
        )}
        {query.data?.next && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setCursors([...cursors, query.data!.next!])}
          >
            {t('common.next')}
          </Button>
        )}
      </div>
    </details>
  );
}
