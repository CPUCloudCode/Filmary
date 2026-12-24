import { describe, expect, it } from 'vitest';
import {
  draftSection,
  emptyFavoritesDraft,
} from '../../apps/web/src/components/profile/favorites-draft';

const show = (draft: Partial<typeof emptyFavoritesDraft>, items: string[]) =>
  draftSection({ ...emptyFavoritesDraft, ...draft }, 'movies', items, (item) => item);

describe('favourites draft', () => {
  it('shows the saved order until something changes', () => {
    expect(show({}, ['a', 'b'])).toEqual({ shown: ['a', 'b'], removed: [], moved: false });
    expect(show({ order: { shows: ['b', 'a'] } }, ['a', 'b']).moved).toBe(false);
  });
  it('knows moved and removed titles, and a title moved back', () => {
    expect(show({ order: { movies: ['c', 'a', 'b'] } }, ['a', 'b', 'c'])).toEqual({
      shown: ['c', 'a', 'b'],
      removed: [],
      moved: true,
    });
    expect(show({ order: { movies: ['a', 'b', 'c'] } }, ['a', 'b', 'c']).moved).toBe(false);
    expect(show({ removed: { movies: ['b'] } }, ['a', 'b', 'c'])).toEqual({
      shown: ['a', 'c'],
      removed: ['b'],
      moved: false,
    });
  });
  it('keeps up with favourites that change on the server meanwhile', () => {
    const draft = { order: { movies: ['c', 'a', 'gone'] }, removed: { movies: ['gone'] } };
    expect(show(draft, ['new', 'a', 'c'])).toEqual({
      shown: ['c', 'a', 'new'],
      removed: [],
      moved: true,
    });
  });
});
