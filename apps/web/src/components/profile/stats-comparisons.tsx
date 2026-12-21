'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Button, Select } from '@taleshelf/ui';
import { z } from 'zod';
import type { BookStats, LibraryStats } from '@taleshelf/contracts';
import { useI18n } from '../../i18n';

const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const comparison = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(60),
  kind: z.enum(['months', 'reading', 'genres']),
  left: z.string().min(1).max(120),
  right: z.string().min(1).max(120),
});
const saved = z.array(comparison).max(12);
type Comparison = z.infer<typeof comparison>;

export function StatsComparisons({
  owner,
  media,
  books,
}: {
  owner: string;
  media: LibraryStats;
  books?: BookStats;
}) {
  const { t, f } = useI18n();
  const key = 'taleshelf:stats-comparisons:' + owner;
  const [panels, setPanels] = useState<Comparison[]>([]);
  const [kind, setKind] = useState<Comparison['kind']>('months');
  const [name, setName] = useState('');
  const [left, setLeft] = useState('');
  const [right, setRight] = useState('');
  const [storageError, setStorageError] = useState(false);
  useEffect(() => {
    try {
      const state = saved.safeParse(JSON.parse(localStorage.getItem(key) ?? '[]'));
      setPanels(state.success ? state.data : []);
    } catch {
      setPanels([]);
    }
  }, [key]);

  const monthLabel = (month: string) =>
    period.safeParse(month).success
      ? f
          .pattern({ month: 'long', year: 'numeric', timeZone: 'UTC' })
          .format(new Date(month + '-15T12:00:00Z'))
      : month;
  const choices = {
    months: media.monthly.map((row) => ({
      id: row.month,
      label: monthLabel(row.month),
      count: row.views,
      time: row.minutes,
    })),
    reading: (books?.monthly ?? []).map((row) => ({
      id: row.month,
      label: monthLabel(row.month),
      count: row.books,
      time: row.pages,
    })),
    genres: media.genres.map((row) => ({
      id: row.id,
      label: row.name,
      count: row.count,
      time: row.minutes,
    })),
  };
  function save(next: Comparison[]) {
    setPanels(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }
  function add(event: FormEvent) {
    event.preventDefault();
    const result = comparison.safeParse({ id: crypto.randomUUID(), name, kind, left, right });
    if (!result.success || left === right || panels.length >= 12) return;
    save([...panels, result.data]);
    setName('');
  }
  return (
    <section className="panel stats-block" aria-labelledby="own-stats-title">
      <div className="panel-head">
        <h2 id="own-stats-title">{t('sc.title')}</h2>
      </div>
      <p className="caption">{t('sc.local')}</p>
      {panels.map((panel) => {
        const values = [panel.left, panel.right].map((id) =>
          choices[panel.kind].find((item) => item.id === id),
        );
        return (
          <section aria-label={panel.name} key={panel.id}>
            <h3>{panel.name}</h3>
            <dl className="year-book-stats">
              {values.map((row, index) => (
                <div key={index}>
                  <dt>
                    {row?.label ??
                      (panel.kind === 'genres'
                        ? t('sc.unavailable')
                        : monthLabel(index ? panel.right : panel.left))}
                  </dt>
                  {row ? (
                    <dd>
                      {panel.kind === 'reading'
                        ? t('sc.readingValue', {
                            count: f.number(row.count),
                            pages: f.number(row.time),
                          })
                        : t(panel.kind === 'genres' ? 'sc.genreValue' : 'sc.movieValue', {
                            count: f.number(row.count),
                            time: f.runtime(row.time) ?? '0',
                          })}
                    </dd>
                  ) : (
                    <dd>{t('sc.unavailable')}</dd>
                  )}
                </div>
              ))}
            </dl>
            <Button
              type="button"
              variant="danger"
              size="sm"
              onClick={() => save(panels.filter(({ id }) => id !== panel.id))}
            >
              {t('sc.remove', { name: panel.name })}
            </Button>
          </section>
        );
      })}
      {panels.length < 12 && (
        <form className="field" onSubmit={add}>
          <label htmlFor="stats-comparison-name">{t('sc.name')}</label>
          <input
            id="stats-comparison-name"
            required
            maxLength={60}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Select
            label={t('sc.kind')}
            value={kind}
            onValueChange={(value) => {
              setKind(value as Comparison['kind']);
              setLeft('');
              setRight('');
            }}
          >
            <option value="months">{t('sc.months')}</option>
            {!!books && <option value="reading">{t('sc.reading')}</option>}
            <option value="genres">{t('sc.genres')}</option>
          </Select>
          {(['left', 'right'] as const).map((side) => (
            <Select
              key={side}
              label={t(`sc.${side}`)}
              value={side === 'left' ? left : right}
              onValueChange={side === 'left' ? setLeft : setRight}
            >
              <option value="">{t('sc.choose')}</option>
              {choices[kind].map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </Select>
          ))}
          <Button type="submit" disabled={!name.trim() || !left || !right || left === right}>
            {t('sc.add')}
          </Button>
        </form>
      )}
      {storageError && <p role="status">{t('sc.storageError')}</p>}
    </section>
  );
}
