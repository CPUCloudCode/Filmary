import { describe, expect, it } from 'vitest';
import {
  characterFavoriteId,
  favoriteEntityOrder,
  favoriteMediaOrder,
  parseCharacterFavoriteId,
} from '../../packages/contracts/src/index.js';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('favourite order contracts', () => {
  it('accepts a section of distinct title ids', () => {
    expect(favoriteMediaOrder.safeParse({ mediaIds: [id(1), id(2), id(3)] }).success).toBe(true);
  });
  it('rejects duplicates, empty lists, foreign fields and non-uuids', () => {
    expect(favoriteMediaOrder.safeParse({ mediaIds: [id(1), id(1)] }).success).toBe(false);
    expect(favoriteMediaOrder.safeParse({ mediaIds: [] }).success).toBe(false);
    expect(favoriteMediaOrder.safeParse({ mediaIds: [id(1)], userId: id(9) }).success).toBe(false);
    expect(favoriteMediaOrder.safeParse({ mediaIds: ['1; DROP TABLE'] }).success).toBe(false);
    expect(
      favoriteMediaOrder.safeParse({ mediaIds: Array.from({ length: 501 }, (_, n) => id(n)) })
        .success,
    ).toBe(false);
  });
  it('orders people, studios and networks by TMDB id', () => {
    expect(
      favoriteEntityOrder.safeParse({
        items: [
          { kind: 'COMPANY', externalId: '420' },
          { kind: 'NETWORK', externalId: '420' },
          { kind: 'PERSON', externalId: '287' },
        ],
      }).success,
    ).toBe(true);
    expect(
      favoriteEntityOrder.safeParse({
        items: [
          { kind: 'PERSON', externalId: '287' },
          { kind: 'PERSON', externalId: '287' },
        ],
      }).success,
    ).toBe(false);
    expect(
      favoriteEntityOrder.safeParse({ items: [{ kind: 'PERSON', externalId: '0' }] }).success,
    ).toBe(false);
    expect(
      favoriteEntityOrder.safeParse({ items: [{ kind: 'USER', externalId: '1' }] }).success,
    ).toBe(false);
  });
  it('identifies characters by title and actor, independent of the person favourite', () => {
    const character = characterFavoriteId(id(7), 4724);
    expect(character).toBe(id(7) + '_4724');
    expect(parseCharacterFavoriteId(character)).toEqual({ mediaId: id(7), personId: 4724 });
    for (const bad of ['4724', id(7), id(7) + '_0', id(7) + '_', id(7) + '_12a', 'x_4724'])
      expect(parseCharacterFavoriteId(bad)).toBeNull();
    expect(
      favoriteEntityOrder.safeParse({
        items: [
          { kind: 'CHARACTER', externalId: character },
          { kind: 'PERSON', externalId: '4724' },
        ],
      }).success,
    ).toBe(true);
    expect(
      favoriteEntityOrder.safeParse({ items: [{ kind: 'CHARACTER', externalId: id(7) + '_x' }] })
        .success,
    ).toBe(false);
  });
});
