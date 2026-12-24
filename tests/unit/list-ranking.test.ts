import { describe, expect, it } from 'vitest';
import { listTaste, rankLists, type ListSignal } from '../../apps/api/src/public-lists/ranking';
import { quickSearchQuery, QUICK_SEARCH_LIMITS } from '../../packages/contracts/src';
import { jumpLinks, legalLinks, siteLinks } from '../../apps/web/src/components/shell/site-links';
import { dictionaries } from '../../apps/web/src/i18n/core';

const list = (id: string, more: Partial<ListSignal> = {}): ListSignal => ({
  id,
  saved: false,
  count: 10,
  progress: { done: 0, started: 0, planned: 0 },
  taste: 0,
  score: 0,
  ...more,
});
const done = (count: number) => ({ done: count, started: 0, planned: 0 });

describe('lists on the home page', () => {
  it('leads with saved lists, then those under way, then taste, then votes', () => {
    expect(
      rankLists(
        [
          list('popular', { score: 400 }),
          list('quiet'),
          list('taste', { taste: 0.6 }),
          list('started', { progress: done(5) }),
          list('saved', { saved: true }),
        ],
        6,
      ),
    ).toEqual([
      { id: 'saved', reason: 'SAVED' },
      { id: 'started', reason: 'STARTED' },
      { id: 'taste', reason: 'TASTE' },
      { id: 'popular', reason: 'POPULAR' },
      { id: 'quiet', reason: 'POPULAR' },
    ]);
  });

  it('leaves out finished and empty lists, even when they are saved', () => {
    const items = [
      list('done', { saved: true, progress: done(10) }),
      list('empty', { count: 0 }),
      list('open'),
    ];
    expect(rankLists(items, 6).map((item) => item.id)).toEqual(['open']);
  });

  it('does not call a long list started because of one title', () => {
    const [item] = rankLists([list('long', { count: 60, progress: done(1), taste: 0.4 })], 6);
    expect(item!.reason).toBe('TASTE');
  });

  it('keeps to the limit and is stable', () => {
    const items = ['c', 'a', 'b'].map((id) => list(id));
    expect(rankLists(items, 2).map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('reads the taste from the genres and from whether one reads', () => {
    const themes = new Map([
      ['28', 1],
      ['35', -0.5],
    ]);
    const action = [{ genreId: 'tmdb:MOVIE:28', titles: 4 }];
    const films = { media: 4, books: 0, reads: false };
    expect(listTaste(themes, action, films)).toBe(1);
    expect(listTaste(themes, [{ genreId: 'tmdb:MOVIE:35', titles: 4 }], films)).toBe(-0.5);
    expect(listTaste(themes, [], films)).toBe(0);
    const books = { media: 0, books: 5 };
    expect(listTaste(themes, [], { ...books, reads: true })).toBeGreaterThan(0.25);
    expect(listTaste(themes, [], { ...books, reads: false })).toBeLessThan(0);
    expect(listTaste(themes, [], { media: 0, books: 0, reads: true })).toBe(0);
  });
});

describe('ways to every area', () => {
  it('searches lists on their own and within everything', () => {
    expect(quickSearchQuery.parse({ q: 'marvel', scope: 'lists' }).scope).toBe('lists');
    expect(QUICK_SEARCH_LIMITS.all.lists).toBeGreaterThan(0);
  });

  it('has each area once per place and a name in every language', () => {
    const menu = Object.values(siteLinks).flat();
    for (const links of [menu, jumpLinks, legalLinks]) {
      const hrefs = links.map((link) => link.href);
      expect(new Set(hrefs).size).toBe(hrefs.length);
      for (const { key } of links)
        for (const messages of Object.values(dictionaries)) expect(messages[key]).toBeTruthy();
    }
    // What only the footer and the top bar offered before.
    for (const href of ['/support', '/books', '/search?type=lists', '/routes', '/calendar'])
      expect(menu.map((link) => link.href)).toContain(href);
  });
});
