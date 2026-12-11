import { expect, it } from 'vitest';
import { pageRef, parseRef, refRange, slugify } from '../../packages/contracts/src/index.js';

const id = '5923f600-1142-439d-9283-6d663a4c04e9';

it('builds readable addresses from id and title', () => {
  expect(pageRef(id, 'Death of a Unicorn')).toBe('5923f600-death-of-a-unicorn');
  expect(pageRef(id, 'Amélie & Straße: Teil 2!')).toBe('5923f600-amelie-and-strasse-teil-2');
  expect(pageRef(id, 'Ocean’s Eleven')).toBe('5923f600-oceans-eleven');
  // Titles without Latin letters keep only the short id.
  expect(pageRef(id, '千と千尋の神隠し')).toBe('5923f600');
  expect(pageRef(id, null)).toBe('5923f600');
});

it('shortens long slugs at a word boundary', () => {
  const slug = slugify('word '.repeat(40));
  expect(slug.length).toBeLessThanOrEqual(60);
  expect(slug.endsWith('-')).toBe(false);
  expect(slug.endsWith('word')).toBe(true);
});

it('reads full ids, readable references and nothing else', () => {
  expect(parseRef(id)).toEqual({ id });
  expect(parseRef(id.toUpperCase())).toEqual({ id });
  expect(parseRef('5923f600-death-of-a-unicorn')).toEqual({
    prefix: '5923f600',
    slug: 'death-of-a-unicorn',
  });
  expect(parseRef('5923f600')).toEqual({ prefix: '5923f600', slug: '' });
  expect(parseRef('xyz')).toBeNull();
  expect(parseRef('5923f6')).toBeNull();
  expect(parseRef('%E0%A4%A')).toBeNull();
});

it('covers every id with the prefix', () => {
  const range = refRange('5923f600');
  expect(id >= range.gte && id <= range.lte).toBe(true);
  expect('5923f601-0000-0000-0000-000000000000' > range.lte).toBe(true);
});
