'use client';
import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clapperboard, Search } from 'lucide-react';
import { api } from '@taleshelf/ui/api';
import type { Discovery, MediaCard } from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { tmdbImage } from '../../lib/format';
import { useToast } from '../shared/feedback/toast';

/** Runs a circle write with a toast for the outcome; returns whether it worked. */
export function useRun() {
  const { error } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (task: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await task();
      if (done) toast(done);
      return true;
    } catch (failure) {
      toast(error(failure), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function useDebounced(value: string, delay = 250) {
  const [current, setCurrent] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setCurrent(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return current;
}

/** Title search (movies and series) for a proposal or a series watched together. */
export function TitleSearch({
  onPick,
  taken,
  type = 'ALL',
  takenLabel,
  autoFocus = true,
  label,
}: {
  onPick: (media: MediaCard) => void;
  taken: string[];
  type?: 'ALL' | 'TV';
  /** Shown next to titles already in `taken`. */
  takenLabel?: string;
  /** Off where the search is part of a longer form. */
  autoFocus?: boolean;
  /** What is searched for, where a page has more than one search. */
  label?: string;
}) {
  const { t, typeLabel } = useI18n();
  const ids = useId();
  const [query, setQuery] = useState('');
  const q = useDebounced(query.trim());
  const titles = useQuery({
    queryKey: ['circle-search', type, q],
    enabled: q.length >= 2,
    staleTime: 60_000,
    queryFn: () => api<Discovery>('/catalog?' + new URLSearchParams({ type, q })),
  });
  const options = (titles.data?.items ?? []).slice(0, 8);
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [q]);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((index) => Math.min(options.length - 1, index + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === 'Enter' && options[active]) {
      event.preventDefault();
      onPick(options[active]!);
    }
  };
  return (
    <div className="entity-search">
      <label className="entity-search-input">
        <Search size={16} aria-hidden="true" />
        <input
          autoFocus={autoFocus}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={label ?? t('circle.searchTitle')}
          aria-label={label ?? t('circle.searchTitle')}
          role="combobox"
          aria-expanded={options.length > 0}
          aria-controls={ids + 'results'}
          aria-activedescendant={options[active] ? ids + active : undefined}
        />
      </label>
      {q.length >= 2 && (
        <ul className="entity-results" id={ids + 'results'} role="listbox">
          {titles.data && !titles.data.configured && (
            <li className="entity-empty">{t('circle.searchUnconfigured')}</li>
          )}
          {options.map((item, index) => {
            const image = tmdbImage(item.posterPath, 'w92');
            const already = taken.includes(item.id);
            return (
              <li key={item.id} role="presentation">
                <button
                  type="button"
                  id={ids + index}
                  role="option"
                  aria-selected={index === active}
                  className="entity-option is-media"
                  onMouseEnter={() => setActive(index)}
                  onClick={() => onPick(item)}
                >
                  <span className="entity-thumb">
                    {image ? <img src={image} alt="" /> : <Clapperboard size={15} />}
                  </span>
                  <span>
                    <strong>{item.title}</strong>
                    <small>
                      {typeLabel(item.type)}
                      {item.releaseDate ? ' · ' + item.releaseDate.slice(0, 4) : ''}
                      {already ? ' · ' + (takenLabel ?? t('circle.alreadyProposed')) : ''}
                    </small>
                  </span>
                </button>
              </li>
            );
          })}
          {!titles.isFetching && titles.data?.configured && !options.length && (
            <li className="entity-empty">{t('forum.noResults')}</li>
          )}
        </ul>
      )}
    </div>
  );
}
