'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { ArrowRight, BarChart3, Film, Library, Loader2, Search, Trophy, Tv } from 'lucide-react';
import { Dialog } from '@filmary/ui';
import type { Discovery } from '@filmary/contracts';
import { api } from '../lib/api';
import { communityPercent, tmdbImage, year } from '../lib/format';
import { useI18n } from '../i18n';
import { startNavigationProgress } from './navigation-progress';

export function useDebounced<T>(value: T, delay = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
export function SearchPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
}) {
  const router = useRouter();
  const { t, typeLabel, error: describe } = useI18n();
  const listId = useId();
  const [term, setTerm] = useState('');
  const [active, setActive] = useState(0);
  const debounced = useDebounced(term.trim());
  const enabled = open && debounced.length >= 2;
  const query = useQuery({
    queryKey: ['search-palette', debounced],
    enabled,
    staleTime: 60000,
    queryFn: () => api<Discovery>('/catalog?' + new URLSearchParams({ type: 'ALL', q: debounced })),
  });
  const items = enabled ? (query.data?.items.slice(0, 8) ?? []) : [];
  useEffect(() => setActive(0), [debounced]);
  // The list scrolls on short windows: keep the keyboard selection visible.
  useEffect(() => {
    document.getElementById(listId + '-option-' + active)?.scrollIntoView({ block: 'nearest' });
  }, [active, listId]);
  useEffect(() => {
    if (!open) setTerm('');
  }, [open]);
  function go(href: string) {
    onOpenChange(false);
    startNavigationProgress();
    router.push(href);
  }
  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' && items.length) {
      event.preventDefault();
      setActive((value) => (value + 1) % items.length);
    } else if (event.key === 'ArrowUp' && items.length) {
      event.preventDefault();
      setActive((value) => (value - 1 + items.length) % items.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = items[active];
      if (item && debounced === term.trim()) go('/media/' + item.id);
      else if (term.trim()) go('/search?q=' + encodeURIComponent(term.trim()));
    }
  }
  const optionId = (index: number) => listId + '-option-' + index;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('palette.title')}
      description={t('palette.description')}
      hideHeader
      className="palette"
    >
      <div className="palette-input">
        <Search size={19} aria-hidden="true" />
        <input
          autoFocus
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t('palette.placeholder')}
          maxLength={120}
          role="combobox"
          aria-label={t('nav.search')}
          aria-expanded={items.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={items.length ? optionId(active) : undefined}
        />
        {query.isFetching && enabled && (
          <Loader2 size={17} className="spin" aria-label={t('common.loading')} />
        )}
      </div>
      {enabled ? (
        query.error ? (
          <p className="palette-empty" role="alert">
            {describe(query.error)}
          </p>
        ) : query.data && !query.data.configured ? (
          <p className="palette-empty">{t('palette.notConfigured')}</p>
        ) : query.data && items.length === 0 ? (
          <p className="palette-empty">{t('palette.none', { q: debounced })}</p>
        ) : (
          <ul id={listId} role="listbox" aria-label={t('palette.results')} className="palette-list">
            {items.map((item, index) => {
              const poster = tmdbImage(item.posterPath, 'w92');
              const score = communityPercent(item.communityRating);
              return (
                <li
                  key={item.id}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === active}
                  className="palette-option"
                  onMouseEnter={() => setActive(index)}
                  onClick={() => go('/media/' + item.id)}
                >
                  <span className="palette-thumb">
                    {poster ? (
                      <img src={poster} alt="" width={40} height={60} loading="lazy" />
                    ) : item.type === 'MOVIE' ? (
                      <Film size={16} />
                    ) : (
                      <Tv size={16} />
                    )}
                  </span>
                  <span className="palette-text">
                    <strong>{item.title}</strong>
                    <span>
                      {[typeLabel(item.type), year(item.releaseDate), item.genres[0]]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  {score !== null && <span className="palette-score">{score}%</span>}
                </li>
              );
            })}
          </ul>
        )
      ) : (
        <div className="palette-hints">
          <p>{t('palette.jump')}</p>
          <div className="palette-shortcuts">
            <Link href="/movies" onClick={() => onOpenChange(false)}>
              <Film size={16} /> {t('nav.movies')}
            </Link>
            <Link href="/shows" onClick={() => onOpenChange(false)}>
              <Tv size={16} /> {t('nav.shows')}
            </Link>
            <Link href="/library" onClick={() => onOpenChange(false)}>
              <Library size={16} /> {t('nav.library')}
            </Link>
            <Link href="/rankings" onClick={() => onOpenChange(false)}>
              <Trophy size={16} /> {t('nav.rankings')}
            </Link>
            <Link href="/site-stats" onClick={() => onOpenChange(false)}>
              <BarChart3 size={16} /> {t('nav.siteStats')}
            </Link>
          </div>
        </div>
      )}
      <div className="palette-footer">
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd> {t('palette.select')} · <kbd>Enter</kbd> {t('palette.open')} · <kbd>Esc</kbd>{' '}
          {t('palette.close')}
        </span>
        {term.trim().length >= 2 && (
          <Link
            href={'/search?q=' + encodeURIComponent(term.trim())}
            onClick={() => onOpenChange(false)}
          >
            {t('palette.all')} <ArrowRight size={14} />
          </Link>
        )}
      </div>
    </Dialog>
  );
}
