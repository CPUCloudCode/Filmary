'use client';
import { useQueries, useQuery } from '@tanstack/react-query';
import { BookMarked, Film, Heart, Loader2, Search, Tv } from 'lucide-react';
import { useState } from 'react';
import {
  INTEREST_GENRES_MAX,
  type Discovery,
  type InterestKind,
  type MediaCard,
} from '@taleshelf/contracts';
import { Button } from '@taleshelf/ui';
import { api } from '@taleshelf/ui/api';
import { useI18n, type MessageKey } from '../../i18n';
import { useActions, useLibraryIndex } from '../../lib/hooks';
import { genreChoices, interleave } from '../../lib/onboarding';
import { useDebounced } from '../catalog/search/search-palette';
import { useToast } from '../shared/feedback/toast';
import { PosterImage } from '../shared/media/media';
import { NextLabel, StepActions, type StepProps } from './step-parts';

const kinds: { id: InterestKind; key: MessageKey; icon: typeof Film }[] = [
  { id: 'MOVIE', key: 'nav.movies', icon: Film },
  { id: 'TV', key: 'nav.shows', icon: Tv },
  { id: 'BOOK', key: 'books.nav', icon: BookMarked },
];
type GenreList = { configured: boolean; genres: { id: number; name: string }[] };
const useGenres = (type: 'MOVIE' | 'TV') => {
  const { locale } = useI18n();
  return useQuery({
    queryKey: ['genres', type, 'onboarding', locale],
    staleTime: 3_600_000,
    queryFn: () => api<GenreList>('/catalog/genres?type=' + type),
  });
};
const toggle = <T,>(list: T[], value: T) =>
  list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

export function InterestsStep({ user, onNext, onBack }: StepProps) {
  const { t, error: describe } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const [chosen, setChosen] = useState(user.interests.kinds);
  const [genres, setGenres] = useState(user.interests.genres);
  const [busy, setBusy] = useState(false);
  const movieGenres = useGenres('MOVIE');
  const tvGenres = useGenres('TV');
  // Nothing chosen yet shows everything; only books needs neither genres nor titles.
  const screen = (['MOVIE', 'TV'] as const).filter(
    (kind) => !chosen.length || chosen.includes(kind),
  );
  const choices = genreChoices(
    movieGenres.data?.genres ?? [],
    tvGenres.data?.genres ?? [],
    screen.includes('TV'),
  );
  const changed = JSON.stringify({ kinds: chosen, genres }) !== JSON.stringify(user.interests);
  async function save() {
    setBusy(true);
    try {
      if (changed) await actions.preferences({ interests: { kinds: chosen, genres } });
      onNext();
    } catch (failure) {
      toast(describe(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="panel onb-panel">
      <div className="field">
        <h2 className="field-label" id="onb-kinds">
          {t('onb.interests.kinds')}
        </h2>
        <div className="onb-kinds" role="group" aria-labelledby="onb-kinds">
          {kinds.map((kind) => (
            <button
              key={kind.id}
              type="button"
              className="onb-kind"
              aria-pressed={chosen.includes(kind.id)}
              onClick={() => setChosen(toggle(chosen, kind.id))}
            >
              <kind.icon size={20} strokeWidth={1.8} aria-hidden="true" /> {t(kind.key)}
            </button>
          ))}
        </div>
      </div>
      {screen.length > 0 && choices.length > 0 && (
        <div className="field">
          <h2 className="field-label" id="onb-genres">
            {t('onb.interests.genres')}
          </h2>
          <div className="chip-picker onb-genres" role="group" aria-labelledby="onb-genres">
            {choices.map((genre) => (
              <button
                key={genre.id}
                type="button"
                className="chip"
                aria-pressed={genres.includes(genre.id)}
                disabled={genres.length >= INTEREST_GENRES_MAX && !genres.includes(genre.id)}
                onClick={() => setGenres(toggle(genres, genre.id))}
              >
                {genre.name}
              </button>
            ))}
          </div>
          {genres.length >= INTEREST_GENRES_MAX && (
            <p className="field-hint" role="status">
              {t('onb.interests.genresMax', { count: INTEREST_GENRES_MAX })}
            </p>
          )}
        </div>
      )}
      {screen.length > 0 && <Titles types={screen} />}
      {!screen.length && <p className="notice onb-notice">{t('onb.interests.booksOnly')}</p>}
      <p className="field-hint">{t('onb.interests.private')}</p>
      <StepActions onBack={onBack}>
        <Button variant="ghost" onClick={onNext}>
          {t('onb.skip')}
        </Button>
        <Button onClick={() => void save()} disabled={busy}>
          <NextLabel busy={busy} />
        </Button>
      </StepActions>
    </div>
  );
}

const PER_PAGE = 12;
/** The best-known titles first (most TMDB votes), or a search; a tap makes one a favourite. */
function Titles({ types }: { types: ('MOVIE' | 'TV')[] }) {
  const { t, tp, locale, error: describe } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const { map, ready } = useLibraryIndex();
  const [pages, setPages] = useState(1);
  const [term, setTerm] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const q = useDebounced(term.trim(), 300);
  const known = useQueries({
    queries: types.flatMap((type) =>
      Array.from({ length: pages }, (_, index) => ({
        queryKey: ['catalog', type, 'known', index + 1, locale],
        staleTime: 3_600_000,
        queryFn: () =>
          api<Discovery>(
            '/catalog?' + new URLSearchParams({ type, sort: 'votes', page: String(index + 1) }),
          ),
      })),
    ),
  });
  const found = useQuery({
    queryKey: ['catalog', types.join(), 'onboarding-search', q, locale],
    enabled: q.length > 1,
    queryFn: () =>
      api<Discovery>(
        '/catalog?' + new URLSearchParams({ type: types.length > 1 ? 'ALL' : types[0]!, q }),
      ),
  });
  const searching = q.length > 1;
  const loading = searching ? found.isPending : known.some((query) => query.isPending);
  const failed = searching ? found.isError : known.every((query) => query.isError);
  const byType = types.map((_, position) =>
    known
      .slice(position * pages, (position + 1) * pages)
      .flatMap((query) => query.data?.items ?? []),
  );
  const items: MediaCard[] = searching
    ? (found.data?.items ?? []).slice(0, PER_PAGE)
    : interleave(byType).slice(0, PER_PAGE * pages);
  const favourites = [...map.values()].filter((item) => item.favorite).length;
  async function like(item: MediaCard) {
    setPending(item.id);
    try {
      await actions.patch(item.id, { favorite: !map.get(item.id)?.favorite });
    } catch (failure) {
      toast(describe(failure), 'error');
    } finally {
      setPending(null);
    }
  }
  if (failed && !searching) return null;
  return (
    <div className="field">
      <div className="onb-titles-head">
        <h2 className="field-label" id="onb-titles">
          {t('onb.interests.titles')}
        </h2>
        <span className="field-hint" role="status">
          {favourites > 0 ? tp('onb.interests.liked', favourites) : ''}
        </span>
      </div>
      <p className="field-hint">{t('onb.interests.titlesHint')}</p>
      <div className="input-icon">
        <Search size={16} aria-hidden="true" />
        <input
          type="search"
          value={term}
          maxLength={120}
          placeholder={t('onb.interests.search')}
          aria-label={t('onb.interests.search')}
          onChange={(event) => setTerm(event.target.value)}
        />
      </div>
      {loading && !items.length ? (
        <div className="onb-titles" aria-hidden="true">
          {Array.from({ length: PER_PAGE }, (_, index) => (
            <span key={index} className="onb-title skeleton" />
          ))}
        </div>
      ) : items.length ? (
        <ul className="onb-titles" aria-labelledby="onb-titles">
          {items.map((item) => {
            const liked = map.get(item.id)?.favorite === true;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className="onb-title"
                  aria-pressed={liked}
                  aria-label={item.title}
                  title={item.title}
                  disabled={!ready || pending === item.id}
                  onClick={() => void like(item)}
                >
                  <PosterImage
                    path={item.posterPath}
                    title={item.title}
                    type={item.type}
                    size="w185"
                  />
                  <span className="onb-title-mark" aria-hidden="true">
                    {pending === item.id ? (
                      <Loader2 size={15} className="spin" />
                    ) : (
                      <Heart size={15} fill={liked ? 'currentColor' : 'none'} />
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted small">{t('onb.interests.noResults')}</p>
      )}
      {!searching && pages < 3 && items.length > 0 && (
        <div>
          <Button variant="secondary" size="sm" onClick={() => setPages(pages + 1)}>
            {t('onb.interests.more')}
          </Button>
        </div>
      )}
    </div>
  );
}
