import { describe, expect, it } from 'vitest';
import {
  publishedListArchiveInput,
  publishedListCreateInput,
  publishedListQuery,
  publishedListTagQuery,
  publishedListTags,
  publishedListTagsFrom,
  publishedListTextFor,
  publishedListTexts,
  samePublishedListWording,
  publishedListUpdateInput,
  libraryBulkAddInput,
  LIBRARY_BULK_ADD_MAX,
} from '../../packages/contracts/src';
import { parseSignal } from '../../apps/api/src/notifications/live';
import { entriesOf, similarTitles } from '../../apps/api/src/public-lists/rules';
import { doneWord, percentOf } from '../../apps/web/src/components/lists/list-parts';
import { parseSource } from '../../apps/web/src/components/lists/list-editor';
import {
  languageOrder,
  moveOriginal,
  textProblem,
  textsOf,
} from '../../apps/web/src/components/lists/list-texts';
import { publishedListMessages } from '../../apps/web/src/i18n/messages/published-lists';
import { describeWording, textFor, threadTitle } from '../../apps/api/src/public-lists/wording';

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const items = [
  { kind: 'media', id: id(1) },
  { kind: 'book', id: id(1) },
];
const text = (title: string, description = '', sourceUrl: string | null = null) => ({
  title,
  description,
  sourceUrl,
});
const english = (item: object) => ({ texts: { en: { title: 'Best of 2026', ...item } } });
const base = { language: 'en', texts: { en: text('Best of 2026') }, kind: 'COMMUNITY', items };

describe('published lists', () => {
  it('fills defaults and trims texts', () => {
    expect(
      publishedListCreateInput.parse({ ...base, ...english({ title: '  Best of 2026 ' }) }),
    ).toEqual({
      ...base,
      ranked: false,
      tags: [],
      reason: '',
      base: null,
      source: null,
    });
  });

  it.each([
    ['a single title', { items: items.slice(0, 1) }],
    ['a title twice', { items: [items[0], items[0]] }],
    [
      'too many titles',
      { items: Array.from({ length: 501 }, (_, n) => ({ kind: 'media', id: id(n) })) },
    ],
    ['a short name', english({ title: ' ab ' })],
    ['an unknown kind', { kind: 'EDITORIAL' }],
    ['an unsafe source', english({ sourceUrl: 'javascript:alert(1)' })],
    ['a source without TLS', english({ sourceUrl: 'http://example.com' })],
    ['a source with credentials', english({ sourceUrl: 'https://user:pass@example.com' })],
    ['a missing original language', { language: undefined }],
    ['an unknown language', { language: 'pt' }],
    ['a translation nobody can read', { texts: { en: text('Best'), pt: text('Melhores') } }],
    ['no English version', { language: 'de', texts: { de: text('Beste Filme') } }],
    ['no version in the original language', { language: 'de' }],
    [
      'a description without an English one',
      { texts: { en: text('Best films'), de: text('Beste Filme', 'Meine Auswahl.') } },
    ],
    [
      'an own list behind an official one',
      { kind: 'OFFICIAL', source: { kind: 'media', id: id(2) } },
    ],
    ['fields of the server', { authorId: id(3) }],
    ['a tag outside the vocabulary', { tags: ['my own tag'] }],
    ['more than five tags', { tags: publishedListTags.slice(0, 6) }],
  ])('rejects %s', (_, change) => {
    expect(publishedListCreateInput.safeParse({ ...base, ...change }).success).toBe(false);
  });

  it('accepts an official version of a published list, which asks for it to become official', () => {
    const input = { ...base, kind: 'OFFICIAL', base: { listId: id(4), version: 2 } };
    expect(publishedListCreateInput.safeParse(input).success).toBe(true);
    // Whether it is one is up to the server.
    expect(publishedListCreateInput.safeParse({ ...input, promotion: true }).success).toBe(false);
  });

  it('ties an edit to the revision that was read', () => {
    const { language, texts } = base;
    const edit = { language, texts, items };
    expect(publishedListUpdateInput.safeParse(edit).success).toBe(false);
    expect(publishedListUpdateInput.safeParse({ ...edit, revision: 2 }).success).toBe(true);
    expect(
      publishedListUpdateInput.safeParse({ ...edit, language: 'fr', revision: 2 }).success,
    ).toBe(false);
    expect(publishedListArchiveInput.safeParse({ reason: 'x' }).success).toBe(false);
    expect(publishedListQuery.parse({})).toEqual({
      kind: 'COMMUNITY',
      sort: 'popular',
      page: 1,
      q: '',
      tags: [],
    });
  });

  it('keeps tags in one order and ignores unknown ones only in addresses', () => {
    const tags = ['christmas', 'universe', 'christmas'];
    expect(publishedListCreateInput.parse({ ...base, tags }).tags).toEqual([
      'universe',
      'christmas',
    ]);
    expect(publishedListQuery.parse({ tags: 'christmas,gone,universe' }).tags).toEqual([
      'universe',
      'christmas',
    ]);
    expect(publishedListTagQuery.parse({})).toEqual({ q: '', tags: [] });
    expect(publishedListTagsFrom([''])).toEqual([]);
    expect(new Set(publishedListTags).size).toBe(publishedListTags.length);
    for (const messages of Object.values(publishedListMessages))
      for (const tag of publishedListTags)
        expect(messages[('plist.tag.' + tag) as keyof typeof messages]).toBeTruthy();
  });

  it('adds titles in small parts and only as planned or finished', () => {
    const mediaIds = Array.from({ length: LIBRARY_BULK_ADD_MAX + 1 }, (_, n) => id(n));
    expect(libraryBulkAddInput.safeParse({ mediaIds, status: 'PLANNING' }).success).toBe(false);
    const few = mediaIds.slice(0, 2);
    expect(libraryBulkAddInput.safeParse({ mediaIds: few, status: 'PLANNING' }).success).toBe(true);
    expect(libraryBulkAddInput.safeParse({ mediaIds: few, status: 'DROPPED' }).success).toBe(false);
  });

  it('keeps the first of a title that a merge left twice', () => {
    expect(entriesOf([...items, items[1]])).toEqual(items);
    expect(() => entriesOf([{ kind: 'media', id: 'nope' }])).toThrow();
  });

  it('finds official lists with a similar title', () => {
    const lists = ['Marvel Cinematic Universe (MCU)', 'Studio Ghibli', 'The Dark Tower'].map(
      (title) => ({ titles: [title] }),
    );
    lists[2]!.titles.push('Der Dunkle Turm');
    const found = (...titles: string[]) =>
      similarTitles(titles, lists).map((list) => list.titles[0]);
    expect(found('Dunkler Turm')).toEqual(['The Dark Tower']);
    expect(found('Etwas anderes', 'Ghibli')).toEqual(['Studio Ghibli']);
    expect(found('mcu')).toEqual(['Marvel Cinematic Universe (MCU)']);
    expect(found('Marvel Universe')).toEqual(['Marvel Cinematic Universe (MCU)']);
    expect(found('The best of the best')).toEqual([]);
    expect(found('')).toEqual([]);
  });

  it('shows 100 % only for a finished list', () => {
    expect([
      percentOf(0, 300),
      percentOf(1, 300),
      percentOf(299, 300),
      percentOf(300, 300),
      percentOf(0, 0),
    ]).toEqual([0, 1, 99, 100, 0]);
    expect(doneWord({ movies: 1, shows: 1, books: 0 })).toBe('seen');
    expect(doneWord({ movies: 0, shows: 0, books: 2 })).toBe('read');
    expect(doneWord({ movies: 1, shows: 0, books: 2 })).toBe('done');
  });

  it('accepts only own-list references from the address', () => {
    expect(parseSource('book:' + id(1))).toEqual({ kind: 'book', id: id(1) });
    expect(parseSource('media:../../admin')).toBeNull();
    expect(parseSource(null)).toBeNull();
  });
});

describe('texts of published lists', () => {
  const french = {
    language: 'fr' as const,
    texts: {
      fr: text('Univers Matrix', 'Tous les films.', 'https://example.com/fr'),
      en: text('Matrix universe', 'All films.'),
      de: text('Matrix-Universum'),
    },
  };

  it('shows the language of the reader, then English, then the original', () => {
    expect(publishedListTextFor(french, 'fr')).toEqual({ ...french.texts.fr, language: 'fr' });
    expect(publishedListTextFor(french, 'it')).toEqual({
      language: 'en',
      title: 'Matrix universe',
      description: 'All films.',
      sourceUrl: 'https://example.com/fr',
    });
    expect(publishedListTextFor(french, 'de')).toMatchObject({
      language: 'de',
      title: 'Matrix-Universum',
      description: 'All films.',
    });
    // Requests carry a metadata tag; an unknown one reads English.
    expect(textFor(french, 'fr-FR').title).toBe('Univers Matrix');
    expect(textFor(french, 'pt-BR').title).toBe('Matrix universe');
    expect(threadTitle({ title: 'Stored', publicList: french }, 'de-DE')).toBe('Matrix-Universum');
    expect(threadTitle({ title: 'Stored', publicList: null }, 'de-DE')).toBe('Stored');
  });

  it('recognizes any changed text, whatever the order of the languages', () => {
    const { fr, en, de } = french.texts;
    expect(samePublishedListWording(french, { language: 'fr', texts: { de, en, fr } })).toBe(true);
    expect(samePublishedListWording(french, { ...french, language: 'en' })).toBe(false);
    expect(samePublishedListWording(french, { language: 'fr', texts: { en, fr } })).toBe(false);
    expect(
      samePublishedListWording(french, { language: 'fr', texts: { ...french.texts, it: en } }),
    ).toBe(false);
  });

  it('names every language for the staff, the original first', () => {
    expect(describeWording(french)).toBe(
      'Französisch (Original): Univers Matrix\nBeschreibung: Tous les films.\nQuelle: https://example.com/fr\n\nDeutsch: Matrix-Universum\n\nEnglisch: Matrix universe\nBeschreibung: All films.',
    );
  });

  it('sends only languages with text and points at the first gap', () => {
    const drafts = {
      de: { title: ' Beste Filme ', description: 'Meine Auswahl.', sourceUrl: '' },
      fr: { title: ' ', description: '', sourceUrl: '' },
    };
    const texts = textsOf(drafts);
    expect(texts).toEqual({ de: text('Beste Filme', 'Meine Auswahl.') });
    expect(publishedListTexts.safeParse(texts).success).toBe(true);
    const problem = (more: object) => textProblem({ language: 'de', texts: { ...texts, ...more } });
    expect(problem({})).toEqual({ language: 'en', field: 'title' });
    expect(problem({ en: text('Best films') })).toEqual({ language: 'en', field: 'description' });
    const en = text('Best films', 'My picks.');
    expect(problem({ en })).toBeNull();
    expect(problem({ en, fr: text('', 'Ma sélection.') })).toEqual({
      language: 'fr',
      field: 'title',
    });
    expect(problem({ en, it: text('Film', '', 'http://a.it') })).toEqual({
      language: 'it',
      field: 'sourceUrl',
    });
  });

  it('moves the original text along with its language, but never over another text', () => {
    const de = { title: 'Best films', description: '', sourceUrl: '' };
    const en = { ...de, title: 'Taken' };
    expect(moveOriginal({ de }, 'de', 'en')).toEqual({ en: de });
    expect(moveOriginal({ de, en }, 'de', 'en')).toEqual({ de, en });
    expect(languageOrder('fr')).toEqual(['fr', 'en', 'de', 'es', 'it']);
    expect(languageOrder('en')).toEqual(['en', 'de', 'fr', 'es', 'it']);
  });
});

describe('live notices', () => {
  it('reads only well-formed signals', () => {
    expect(parseSignal(id(1) + ':new')).toEqual({ userId: id(1), signal: 'new' });
    expect(parseSignal(id(1) + ':change')).toEqual({ userId: id(1), signal: 'change' });
    expect(parseSignal(id(1) + ':new\nevent: x')).toBeNull();
    expect(parseSignal('nobody:new')).toBeNull();
  });
});
