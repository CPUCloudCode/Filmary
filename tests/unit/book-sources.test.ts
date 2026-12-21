import { describe, expect, it, vi } from 'vitest';
import {
  bookContributionInput,
  bookDecisionInput,
  bookImportInput,
  bookMatchKey,
  bookSearchInput,
  bookWorkFields,
  isBookCoverUrl,
  mergeEdition,
  mergeWork,
  recordIsbns,
  type BookSourceRecord,
} from '../../packages/contracts/src/index.js';
import { dnbRecord, parseMarcRecords, personName } from '../../packages/metadata/src/dnb.js';
import { googleBooksRecord } from '../../packages/metadata/src/google-books.js';
import {
  hardcoverBookRecord,
  hardcoverEditionRecord,
  hardcoverSearchRecords,
} from '../../packages/metadata/src/hardcover.js';
import { nytOverview } from '../../packages/metadata/src/nyt-books.js';
import { fetchBookSource, marcLanguage, plainText } from '../../packages/metadata/src/book-http.js';

it('rejects a mismatched book provider URL before acquiring a request slot', async () => {
  const gate = { beforeRequest: vi.fn(), cooldown: vi.fn() };
  await expect(fetchBookSource('hardcover', gate, 'https://example.invalid/books')).rejects.toThrow(
    'BOOK_SOURCE_ORIGIN_MISMATCH',
  );
  expect(gate.beforeRequest).not.toHaveBeenCalled();
});

const record = (
  provider: BookSourceRecord['provider'],
  work: BookSourceRecord['work'],
  edition: BookSourceRecord['edition'] = null,
): BookSourceRecord => ({
  provider,
  externalId: provider + '1',
  workExternalId: null,
  url: null,
  work,
  edition,
});

describe('book source merge', () => {
  it('takes each field from the strongest source, Hardcover first, and keeps its origin', () => {
    const merged = mergeWork([
      record('googlebooks', { title: 'Hostage', description: 'Google blurb', authors: ['C. B.'] }),
      record('openlibrary', { title: 'Bodyguard', authors: ['Chris Bradford'], coverId: 12 }),
      record('hardcover', {
        title: 'Hostage',
        description: 'Hardcover text',
        series: { name: 'Bodyguard', position: '1' },
        characters: [{ name: 'Connor Reeves', description: '', spoiler: false }],
        coverUrl: 'https://assets.hardcover.app/edition/1/cover.jpg',
      }),
    ]);
    expect(merged.fields).toMatchObject({
      title: 'Hostage',
      authors: ['Chris Bradford'],
      description: 'Hardcover text',
      series: { name: 'Bodyguard', position: '1' },
      coverId: 12,
      // Hardcover's cover is shown before the Open Library cover.
      coverUrl: 'https://assets.hardcover.app/edition/1/cover.jpg',
    });
    expect(merged.fields.characters.map((item) => item.name)).toEqual(['Connor Reeves']);
    expect(merged.sources).toMatchObject({
      title: 'hardcover',
      authors: 'openlibrary',
      description: 'hardcover',
      series: 'hardcover',
      characters: 'hardcover',
      coverUrl: 'hardcover',
    });
    // A Google cover is dropped next to an Open Library cover.
    expect(
      mergeWork([
        record('openlibrary', { title: 'A', coverId: 3 }),
        record('googlebooks', { coverUrl: 'https://books.google.com/books/content?id=x' }),
      ]).fields.coverUrl,
    ).toBeNull();
  });
  it('lets source data win; approved values fill gaps unless a moderator locked them', () => {
    const records = [
      record('hardcover', { title: 'Source', description: 'From source', subjects: ['A'] }),
    ];
    const local = { description: 'Community text', subjects: ['Local'], subtitle: 'Filled' };
    const filled = mergeWork(records, local);
    expect(filled.fields).toMatchObject({
      description: 'From source',
      subjects: ['A'],
      subtitle: 'Filled',
    });
    expect(filled.sources).toMatchObject({ description: 'hardcover', subtitle: 'local' });
    const locked = mergeWork(records, { ...local, description: '' }, ['description', 'subjects']);
    expect(locked.fields.description).toBe('');
    expect(locked.fields.subjects).toEqual(['Local']);
    expect(locked.sources).toMatchObject({ description: 'local', subjects: 'local' });
  });
  it('adds community characters to source characters and keeps spoiler marks', () => {
    const merged = mergeWork(
      [
        record('hardcover', {
          title: 'T',
          characters: [{ name: 'Mira', description: '', spoiler: false }],
        }),
      ],
      {
        characters: [
          { name: 'mira', description: 'Pilotin', spoiler: true },
          { name: 'Der Verräter', description: '', spoiler: true },
        ],
      },
    );
    expect(merged.fields.characters).toEqual([
      { name: 'Mira', description: 'Pilotin', spoiler: true },
      { name: 'Der Verräter', description: '', spoiler: true },
    ]);
  });
  it('keeps community translations, which no source provides', () => {
    const merged = mergeWork([record('hardcover', { title: 'Hostage' })], {
      translations: { de: { title: 'Die Geisel', description: 'Deutsche Beschreibung' } },
    });
    expect(merged.fields.translations.de?.title).toBe('Die Geisel');
    expect(merged.sources.translations).toBe('local');
  });
  it('uses the earliest known year and falls back to an edition title', () => {
    const merged = mergeWork([
      record('dnb', { firstPublishedYear: 2015 }, { title: 'Die Geisel', isbns: [] }),
      record('hardcover', { firstPublishedYear: 2013 }),
    ]);
    expect(merged.fields.firstPublishedYear).toBe(2013);
    expect(merged.fields.title).toBe('Die Geisel');
  });
  it('prefers the national library for German edition facts and Google for blurbs', () => {
    const records = [
      record(
        'googlebooks',
        {},
        {
          title: 'Bodyguard',
          description: 'Deutscher Klappentext',
          pageCount: 470,
          isbns: ['9783570402757'],
        },
      ),
      record(
        'dnb',
        {},
        {
          title: 'Bodyguard - die Geisel',
          pageCount: 476,
          language: 'ger',
          isbns: ['9783570402757'],
        },
      ),
    ];
    const edition = mergeEdition(records);
    expect(edition.fields).toMatchObject({
      title: 'Bodyguard - die Geisel',
      pageCount: 476,
      language: 'ger',
      description: 'Deutscher Klappentext',
    });
    expect(edition.sources).toMatchObject({ pageCount: 'dnb', description: 'googlebooks' });
    expect(recordIsbns(records)).toEqual(['9783570402757']);
  });
  it('folds duplicate hits by title and first author surname', () => {
    expect(bookMatchKey('Hostage: Bodyguard 1', ['Chris Bradford'])).toBe(
      bookMatchKey('HOSTAGE (Bodyguard)', ['Bradford, C.'.split(', ').reverse().join(' ')]),
    );
    expect(bookMatchKey('Café', ['Émile Zola'])).toBe('cafe|zola');
  });
});

describe('book contracts for sources and drafts', () => {
  it('accepts covers only from known catalog CDNs over HTTPS', () => {
    expect(isBookCoverUrl('https://covers.openlibrary.org/b/id/1-L.jpg')).toBe(true);
    expect(isBookCoverUrl('https://books.google.com/books/content?id=x&img=1')).toBe(true);
    expect(isBookCoverUrl('http://covers.openlibrary.org/b/id/1-L.jpg')).toBe(false);
    expect(isBookCoverUrl('https://evil.example/pixel.gif')).toBe(false);
    expect(isBookCoverUrl('https://user:pw@covers.openlibrary.org/x.jpg')).toBe(false);
  });
  it('keeps proposals stored before 0.14 readable', () => {
    const legacy = {
      kind: 'CREATE',
      fields: {
        title: 'Old',
        description: '',
        authors: ['A'],
        subjects: [],
        firstPublishedYear: null,
        coverId: null,
      },
      reason: 'Stored before the new fields existed',
    };
    expect(bookContributionInput.safeParse(legacy).success).toBe(true);
    expect(bookWorkFields.safeParse(legacy.fields).success).toBe(false);
  });
  it('lets moderators attach a corrected payload and accepts all import seeds', () => {
    expect(
      bookDecisionInput.safeParse({
        action: 'APPROVE',
        reason: 'Fixed typo',
        payload: {
          kind: 'EDIT_WORK',
          bookId: '00000000-0000-4000-8000-000000000000',
          baseRevision: 2,
          fields: { characters: [{ name: 'Connor', description: '', spoiler: true }] },
          reason: 'Add characters',
        },
      }).success,
    ).toBe(true);
    expect(bookImportInput.safeParse({ isbn: '978-3-570-40275-7' }).data).toEqual({
      isbn: '9783570402757',
    });
    expect(
      bookImportInput.safeParse({ refs: [{ provider: 'dnb', externalId: '1062649362' }] }).success,
    ).toBe(true);
    expect(
      bookImportInput.safeParse({ refs: [{ provider: 'evil', externalId: 'x' }] }).success,
    ).toBe(false);
    expect(bookSearchInput.parse({ q: 'abc', source: 'openlibrary' }).source).toBe('external');
  });
});

const marc = `<searchRetrieveResponse><records><record><recordData><record xmlns="http://www.loc.gov/MARC21/slim">
<controlfield tag="001">1062649362</controlfield>
<datafield tag="020" ind1=" " ind2=" "><subfield code="a">9783570402757</subfield><subfield code="c">kart. : EUR 9.99</subfield></datafield>
<datafield tag="020" ind1=" " ind2=" "><subfield code="a">3570402754</subfield></datafield>
<datafield tag="041" ind1=" " ind2=" "><subfield code="a">ger</subfield><subfield code="h">eng</subfield></datafield>
<datafield tag="100" ind1="1" ind2=" "><subfield code="a">Bradford, Chris</subfield><subfield code="4">aut</subfield></datafield>
<datafield tag="245" ind1="1" ind2="0"><subfield code="a">Bodyguard - die Geisel</subfield><subfield code="c">Chris Bradford</subfield></datafield>
<datafield tag="264" ind1=" " ind2="1"><subfield code="a">München</subfield><subfield code="b">cbj</subfield><subfield code="c">2015</subfield></datafield>
<datafield tag="300" ind1=" " ind2=" "><subfield code="a">476 S.</subfield></datafield>
<datafield tag="490" ind1="1" ind2=" "><subfield code="a">Bodyguard ;</subfield><subfield code="v">1</subfield></datafield>
<datafield tag="650" ind1=" " ind2="7"><subfield code="a">Leibw&#228;chter</subfield><subfield code="2">gnd</subfield></datafield>
<datafield tag="653" ind1=" " ind2=" "><subfield code="a">(Produktform)Paperback / softback</subfield></datafield>
<datafield tag="700" ind1="1" ind2=" "><subfield code="a">D&#252;rr, Karlheinz</subfield><subfield code="4">trl</subfield></datafield>
<datafield tag="700" ind1="1" ind2=" "><subfield code="a">Bradford, Chris</subfield><subfield code="t">Bodyguard - hostage</subfield></datafield>
</record></recordData></record></records></searchRetrieveResponse>`;

describe('book source adapters', () => {
  it('drops MARC non-sorting markers from DNB titles', () => {
    const marked = marc.replace(
      'Bodyguard - die Geisel',
      String.fromCharCode(0x98) + 'Der' + String.fromCharCode(0x9c) + ' Name des Windes',
    );
    const [fields] = parseMarcRecords(marked);
    expect(dnbRecord(fields!)!.work.title).toBe('Der Name des Windes');
  });
  it('reads German National Library MARC21 records', () => {
    const [fields] = parseMarcRecords(marc);
    const parsed = dnbRecord(fields!)!;
    expect(parsed).toMatchObject({
      provider: 'dnb',
      externalId: '1062649362',
      url: 'https://d-nb.info/1062649362',
      work: {
        title: 'Bodyguard - die Geisel',
        authors: ['Chris Bradford'],
        subjects: ['Leibwächter'],
        series: { name: 'Bodyguard', position: '1' },
      },
      edition: {
        language: 'ger',
        publishers: ['cbj'],
        publishDate: '2015',
        pageCount: 476,
        format: 'Paperback / softback',
        isbns: ['9783570402757'],
      },
    });
    // A translation's year is not the work's first publication.
    expect(parsed.work.firstPublishedYear).toBeUndefined();
    expect(personName('Rowling, J. K. [Verfasser]')).toBe('J. K. Rowling');
  });
  it('maps Google Books volumes with HTTPS covers, MARC languages and plain text', () => {
    const parsed = googleBooksRecord({
      id: 'abcDEF12345',
      volumeInfo: {
        title: 'Die Geisel',
        authors: ['Chris Bradford'],
        description: '<p>Ein <b>Leibwächter</b> &amp; mehr</p>',
        language: 'de',
        pageCount: 480,
        industryIdentifiers: [{ type: 'ISBN_13', identifier: '9783570402757' }],
        imageLinks: {
          thumbnail:
            'http://books.google.com/books/content?id=abc&printsec=frontcover&img=1&edge=curl',
        },
      },
    })!;
    expect(parsed.edition).toMatchObject({
      language: 'ger',
      pageCount: 480,
      description: 'Ein Leibwächter & mehr',
      coverUrl: 'https://books.google.com/books/content?id=abc&printsec=frontcover&img=1',
      isbns: ['9783570402757'],
    });
    expect(googleBooksRecord({ id: 'x', volumeInfo: {} })).toBeNull();
    expect(marcLanguage('deu')).toBe('ger');
    expect(plainText('a<br>b')).toBe('a\nb');
  });
  it('decodes provider entities once and survives hostile values', () => {
    // "&amp;lt;" is an escaped "&lt;", not a "<".
    expect(plainText('5 &amp;lt; 6 &#x41;&#66;&apos;')).toBe("5 &lt; 6 AB'");
    expect(plainText('a&#99999999;b&#0;c')).toBe('abc');
    expect(personName('Müller, Hans [Hrsg.]')).toBe('Hans Müller');
    expect(personName('Verlag [a] [b]')).toBe('Verlag [a]');
    expect(personName('[' + '['.repeat(50_000))).toHaveLength(50_001);
    expect(personName('+,' + '\t'.repeat(50_000))).toBe('+,');
  });
  it('maps Hardcover editions and search hits, dropping covers from unknown hosts', () => {
    const edition = hardcoverEditionRecord({
      id: 7,
      title: 'Hostage',
      pages: 384,
      isbn_13: '9780141332543',
      image: { url: 'https://evil.example/c.jpg' },
      language: { code3: 'eng' },
      book: {
        id: 42,
        slug: 'hostage',
        title: 'Hostage',
        description: 'Connor protects…',
        release_year: 2013,
        cached_contributors: [
          { author: { name: 'Chris Bradford' }, contribution: null },
          { author: { name: 'Someone' }, contribution: 'Illustrator' },
        ],
        cached_tags: { Genre: [{ tag: 'Thriller' }] },
        featured_book_series: { position: 1, series: { name: 'Bodyguard' } },
        book_characters: [
          { spoiler: false, character: { name: 'Connor Reeves' } },
          { spoiler: true, character: { name: 'The Traitor' } },
          { spoiler: false, character: { name: 'Connor Reeves' } },
        ],
      },
    })!;
    expect(edition).toMatchObject({
      externalId: 'e7',
      workExternalId: 'b42',
      url: 'https://hardcover.app/books/hostage',
      work: {
        authors: ['Chris Bradford'],
        subjects: ['Thriller'],
        series: { name: 'Bodyguard', position: '1' },
        firstPublishedYear: 2013,
      },
      edition: { pageCount: 384, language: 'eng', isbns: ['9780141332543'] },
    });
    expect(edition.edition?.coverUrl).toBeUndefined();
    // Characters come inline with Hardcover's spoiler flag, without duplicates.
    expect(edition.work.characters).toEqual([
      { name: 'Connor Reeves', description: '', spoiler: false },
      { name: 'The Traitor', description: '', spoiler: true },
    ]);
    // A book record carries its default edition's ISBN so imports can ask the other sources.
    expect(
      hardcoverBookRecord({
        id: 1,
        title: 'Hostage',
        default_physical_edition: { isbn_13: '9780141332543' },
      }).edition,
    ).toEqual({ isbns: ['9780141332543'] });
    // Hardcover aggregates (shown credited as Hardcover data), never invented when absent.
    expect(
      hardcoverBookRecord({ id: 2, title: 'X', rating: 4.5123, ratings_count: 10, users_count: 0 })
        .stats,
    ).toEqual({ rating: 4.51, ratingsCount: 10, readers: null });
    expect(hardcoverBookRecord({ id: 3, title: 'Y' }).stats).toBeNull();
    const hits = hardcoverSearchRecords({
      found: 2,
      hits: [
        {
          document: {
            id: '42',
            title: 'Hostage',
            author_names: ['Chris Bradford'],
            isbns: ['9780141332543'],
          },
        },
        { document: { id: 'nope' } },
      ],
    });
    expect(hits.records).toHaveLength(1);
    expect(hits.records[0]).toMatchObject({
      externalId: 'b42',
      edition: { isbns: ['9780141332543'] },
    });
  });
  it('reduces the NYT overview to the shown lists in title case', () => {
    const data = nytOverview({
      results: {
        published_date: '2026-11-29',
        lists: [
          {
            list_name_encoded: 'hardcover-fiction',
            display_name: 'Hardcover Fiction',
            books: [
              {
                rank: 1,
                weeks_on_list: 3,
                title: 'THE BIG BOOK',
                author: 'A',
                primary_isbn13: '9780141332543',
              },
            ],
          },
          { list_name_encoded: 'manga', display_name: 'Manga', books: [] },
        ],
      },
    });
    expect(data.lists.map((list) => list.id)).toEqual(['hardcover-fiction']);
    expect(data.lists[0]!.items[0]).toMatchObject({ title: 'The Big Book', isbn: '9780141332543' });
  });
});

describe('Hardcover connection and new shelf contracts', async () => {
  const { ratingFrom, ratingTo } = await import('../../apps/api/src/books/hardcover.js');
  const { pkce, HARDCOVER_SCOPES } = await import('../../apps/api/src/books/hardcover-client.js');
  const contracts = await import('../../packages/contracts/src/index.js');
  it('maps 0.5–5 stars to 1–100 and back to half stars', () => {
    expect(ratingFrom(4.5)).toBe(90);
    expect(ratingFrom(0.5)).toBe(10);
    expect(ratingFrom(null)).toBeNull();
    expect(ratingFrom(0)).toBeNull();
    expect(ratingTo(90)).toBe(4.5);
    expect(ratingTo(73)).toBe(3.5);
    expect(ratingTo(1)).toBe(0.5);
    expect(ratingTo(null)).toBeNull();
  });
  it('derives badges from roles and keeps PKCE verifiable', async () => {
    // Every account is a reader; "appender" is Hardcover's default role, not a librarian.
    expect(contracts.hardcoverBadge([])).toBe('READER');
    expect(contracts.hardcoverBadge(['', 'appender'])).toBe('READER');
    expect(contracts.hardcoverBadge(['appender'], true)).toBe('SUPPORTER');
    expect(contracts.hardcoverBadge(['appender', 'librarian'])).toBe('LIBRARIAN');
    expect(contracts.hardcoverBadge(['editor'], true)).toBe('LIBRARIAN');
    expect(contracts.hardcoverBadge(['hardcover_admin', 'appender'])).toBe('TEAM');
    const { verifier, challenge, state } = pkce();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(state).not.toBe(verifier);
    const { createHash } = await import('node:crypto');
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
    expect(HARDCOVER_SCOPES).toContain('offline_access');
    expect(HARDCOVER_SCOPES).not.toContain('all');
  });
  it('validates goals, lists and shelf queries', () => {
    expect(
      contracts.bookGoalInput.safeParse({
        title: 'Ziel',
        metric: 'BOOKS',
        target: 12,
        startDate: '2026-12-31',
        endDate: '2026-01-01',
      }).success,
    ).toBe(false);
    expect(contracts.bookListInput.parse({ name: 'Sommer' })).toMatchObject({
      visibility: 'PRIVATE',
      ranked: false,
    });
    expect(contracts.bookLibraryQuery.parse({ sort: 'rating', maxPages: '300' })).toMatchObject({
      sort: 'rating',
      maxPages: 300,
      pageSize: 20,
    });
    expect(contracts.bookLibraryQuery.safeParse({ sort: 'evil' }).success).toBe(false);
    expect(
      contracts.hardcoverSettingsInput.safeParse({
        mode: 'TWO_WAY',
        schedule: 'AUTO',
        syncReviews: true,
        syncLists: true,
        syncGoals: true,
        syncFollows: false,
        showBadge: true,
      }).success,
    ).toBe(true);
  });
});

describe('book change sets (edit page, review diff and preview)', async () => {
  const changes = await import('../../apps/web/src/lib/book-changes.js');
  const contracts = await import('../../packages/contracts/src/index.js');
  const edition = {
    id: '22222222-2222-4222-8222-222222222222',
    bookId: '11111111-1111-4111-8111-111111111111',
    title: 'Der Marsianer',
    subtitle: null,
    description: '',
    language: 'ger',
    publishers: ['Heyne'],
    publishDate: '2015',
    pageCount: 500,
    format: null,
    coverId: null,
    coverUrl: null,
    openLibraryId: null,
    isbns: ['9783453316911'],
    revision: 1,
    fieldSources: { pageCount: 'hardcover', format: 'local' },
  };
  const book = {
    id: '11111111-1111-4111-8111-111111111111',
    revision: 3,
    title: 'The Martian',
    subtitle: null,
    description: 'From the source',
    authors: ['Andy Weir'],
    subjects: [],
    firstPublishedYear: 2011,
    series: null,
    characters: [{ name: 'Mark Watney', description: '', spoiler: false }],
    translations: {},
    originalTitle: null,
    originalLanguage: null,
    audience: null,
    contentWarnings: [],
    awards: [],
    coverId: null,
    coverUrl: null,
    editions: [edition],
    provenance: {
      fieldSources: { title: 'hardcover', description: 'hardcover', characters: 'hardcover' },
      lockedFields: [],
    },
  } as unknown as Parameters<typeof changes.diff>[0];
  const set = contracts.bookContributionInput.parse({
    kind: 'EDIT_BOOK',
    bookId: '11111111-1111-4111-8111-111111111111',
    baseRevision: 3,
    work: {
      description: 'Better text',
      title: 'The Martian (corrected)',
      awards: ['Hugo Award 2015'],
      characters: [{ name: 'Melissa Lewis', description: 'Commander', spoiler: false }],
    },
    editions: [
      {
        editionId: '22222222-2222-4222-8222-222222222222',
        baseRevision: 1,
        fields: { pageCount: 512, format: 'Paperback' },
      },
    ],
    newEditions: [
      {
        fields: {
          title: 'Le Martien',
          subtitle: null,
          description: '',
          language: 'fre',
          publishers: [],
          publishDate: null,
          pageCount: null,
          format: null,
          coverId: null,
          coverUrl: null,
        },
        isbns: ['9780306406157'],
      },
    ],
    override: ['title'],
    reason: 'Verified with the publisher',
  });
  if (set.kind !== 'EDIT_BOOK') throw new Error('expected a change set');
  it('lists every difference and marks what the source keeps', () => {
    const rows = changes.diff(book, set);
    const row = (field: string) => rows.find((item) => item.field === field);
    expect(row('awards')).toMatchObject({ blocked: false, override: false, before: [] });
    expect(row('description')?.blocked).toBe(true);
    expect(row('title')).toMatchObject({ blocked: false, override: true });
    // Characters are merged, never blocked.
    expect(row('characters')?.blocked).toBe(false);
    expect(rows.find((item) => item.field === 'pageCount')?.blocked).toBe(true);
    expect(rows.find((item) => item.field === 'format')?.blocked).toBe(false);
    expect(rows.filter((item) => item.scope === 'new')).toHaveLength(1);
    expect(contracts.changeSetSize(set)).toBe(7);
  });
  it('previews the published page with source priority and requested overrides', () => {
    const { book: next, changed } = changes.applyChangeSet(book, set);
    expect(next.description).toBe('From the source');
    expect(next.title).toBe('The Martian (corrected)');
    expect(next.awards).toEqual(['Hugo Award 2015']);
    expect(next.characters.map((item) => item.name).sort()).toEqual([
      'Mark Watney',
      'Melissa Lewis',
    ]);
    expect(next.editions[0]?.pageCount).toBe(500);
    expect(next.editions[0]?.format).toBe('Paperback');
    expect(next.editions).toHaveLength(2);
    expect([...changed]).toEqual(
      expect.arrayContaining([
        'title',
        'awards',
        'characters',
        'edition:22222222-2222-4222-8222-222222222222:format',
        'edition:new-0',
      ]),
    );
    expect(changed.has('description')).toBe(false);
    // The original book stays untouched.
    expect(book.awards).toEqual([]);
  });
  it('turns older proposal kinds into change sets', () => {
    const legacy = contracts.bookContributionInput.parse({
      kind: 'EDIT_EDITION',
      bookId: '11111111-1111-4111-8111-111111111111',
      editionId: '22222222-2222-4222-8222-222222222222',
      baseRevision: 1,
      fields: { pageCount: 510 },
      reason: 'Page count from the imprint',
    });
    expect(changes.asChangeSet(legacy)?.editions[0]?.fields).toEqual({ pageCount: 510 });
    expect(changes.asChangeSet({ kind: 'CREATE' } as never)).toBeNull();
  });
  it('requires a reason for every review and every publish', () => {
    expect(contracts.bookProposalVoteInput.safeParse({ verdict: 'APPROVE' }).success).toBe(false);
    expect(
      contracts.bookProposalVoteInput.safeParse({ verdict: 'APPROVE', comment: 'Checked it' })
        .success,
    ).toBe(true);
    expect(contracts.bookPublishInput.safeParse({ reason: 'ok' }).success).toBe(false);
    expect(
      contracts.bookProposalVoteInput.safeParse({ verdict: 'REJECT', comment: 'no' }).success,
    ).toBe(false);
    expect(
      contracts.bookProposalVoteInput.safeParse({
        verdict: 'REQUEST_CHANGES',
        comment: 'Please cite a source',
      }).success,
    ).toBe(true);
  });
});

describe('uploaded covers and full translations', async () => {
  const contracts = await import('../../packages/contracts/src/index.js');
  const id = '0b7e6c1e-5a43-4c51-9b77-2f2f8e1d9c10';
  it('accepts own uploads next to the known cover hosts', () => {
    expect(contracts.isBookCoverUrl('/api/books/covers/' + id)).toBe(true);
    expect(contracts.isBookCoverUrl('/api/books/covers/../me')).toBe(false);
    expect(contracts.isBookCoverUrl('https://evil.example/cover.jpg')).toBe(false);
    expect(contracts.uploadedCoverId('/api/books/covers/' + id)).toBe(id);
    expect(contracts.uploadedCoverId('https://covers.openlibrary.org/b/id/1-L.jpg')).toBeNull();
    const payload = {
      work: { coverUrl: '/api/books/covers/' + id },
      newEditions: [{ fields: { coverUrl: '/api/books/covers/' + id } }],
    };
    expect(contracts.uploadedCoverIds(payload)).toEqual([id]);
  });
  it('reads translations from before 0.17 and keeps every text field', () => {
    const old = contracts.bookTranslations.parse({
      de: { title: 'Der Marsianer', description: '' },
    });
    expect(old.de).toMatchObject({ subtitle: null, subjects: [], characters: [] });
    const full = contracts.bookTranslation.parse({
      title: null,
      description: '',
      subjects: ['Science-Fiction'],
      characters: [
        { name: 'Mark Watney', translatedName: null, description: 'Botaniker ||überlebt||' },
      ],
    });
    expect(contracts.hasTranslation(full)).toBe(true);
    expect(
      contracts.hasTranslation(contracts.bookTranslation.parse({ title: null, description: ' ' })),
    ).toBe(false);
  });
  it('localizes the book for the UI language', async () => {
    const { localizeBook } = await import('../../apps/web/src/lib/book-changes.js');
    const book = {
      subtitle: 'A novel',
      series: { name: 'Mars', position: '1' },
      subjects: ['Space'],
      contentWarnings: [],
      awards: ['Hugo'],
      characters: [
        { name: 'Mark Watney', description: 'Botanist', spoiler: false },
        { name: 'Lewis', description: 'Commander', spoiler: false },
      ],
      translations: {
        de: contracts.bookTranslation.parse({
          title: 'Der Marsianer',
          description: '',
          subtitle: 'Roman',
          series: 'Mars-Reihe',
          subjects: ['Weltraum'],
          characters: [{ name: 'Lewis', translatedName: 'Kommandantin Lewis', description: '' }],
        }),
      },
    } as unknown as Parameters<typeof localizeBook>[0];
    const german = localizeBook(book, 'de');
    expect(german.subtitle).toBe('Roman');
    expect(german.series).toEqual({ name: 'Mars-Reihe', position: '1' });
    expect(german.subjects).toEqual(['Weltraum']);
    expect(german.awards).toEqual(['Hugo']);
    expect(german.characters[1]).toMatchObject({
      name: 'Kommandantin Lewis',
      originalName: 'Lewis',
      description: 'Commander',
    });
    expect(localizeBook(book, 'fr').subtitle).toBe('A novel');
  });
});

describe('author pages', async () => {
  const contracts = await import('../../packages/contracts/src/index.js');
  it('links works to authors by a normalized name', () => {
    expect(contracts.authorKey('  Ursula  K. Le Guin ')).toBe('ursula k. le guin');
    expect(contracts.authorKey('ＵＲＳＵＬＡ K. LE GUIN')).toBe('ursula k. le guin');
  });
  it('validates author proposals and restores', () => {
    const edit = contracts.bookContributionInput.safeParse({
      kind: 'EDIT_AUTHOR',
      authorId: '11111111-1111-4111-8111-111111111111',
      fields: { bio: 'Neue Biografie', website: 'http://unsafe.example' },
      reason: 'Biografie ergänzt',
    });
    expect(edit.success).toBe(false);
    const restore = contracts.bookContributionInput.parse({
      kind: 'RESTORE',
      contributionId: '11111111-1111-4111-8111-111111111111',
      bookId: null,
      authorId: '22222222-2222-4222-8222-222222222222',
      reason: 'Falsch freigegeben',
    });
    expect(contracts.proposalBookId(restore)).toBeNull();
    expect(
      contracts.bookCharacter.safeParse({
        name: 'Rhea',
        description: '',
        spoiler: false,
        image: 'https://evil.example/a.png',
      }).success,
    ).toBe(false);
  });
});

describe('character roles and favourite authors', async () => {
  const contracts = await import('../../packages/contracts/src/index.js');
  const changes = await import('../../apps/web/src/lib/book-changes.js');
  it('sorts characters by role and keeps the entered order within a role', () => {
    const sorted = changes.sortCharacters([
      { name: 'Hagrid', role: 'SUPPORTING' as const },
      { name: 'Peeves', role: 'MENTIONED' as const },
      { name: 'Ron', role: null },
      { name: 'Harry', role: 'PROTAGONIST' as const },
      { name: 'Voldemort', role: 'ANTAGONIST' as const },
      { name: 'Hermione', role: 'FEMALE_LEAD' as const },
    ]);
    expect(sorted.map((item) => item.name)).toEqual([
      'Harry',
      'Hermione',
      'Voldemort',
      'Hagrid',
      'Ron',
      'Peeves',
    ]);
    expect(changes.characterGroup('MALE_LEAD')).toBe('main');
    expect(changes.characterGroup(null)).toBe('supporting');
  });
  it('lets a community role fill what the source does not know', () => {
    const merged = contracts.mergeCharacters(
      [{ name: 'Harry Potter', description: '', spoiler: false }],
      [
        {
          name: 'harry potter',
          description: 'Der Junge, der überlebte',
          spoiler: false,
          role: 'PROTAGONIST',
        },
      ],
    );
    expect(merged[0]).toMatchObject({
      role: 'PROTAGONIST',
      description: 'Der Junge, der überlebte',
    });
    expect(contracts.characterRole.safeParse('VILLAIN').success).toBe(false);
  });
  it('accepts author pages as favourites next to TMDB ids', () => {
    const order = contracts.favoriteEntityOrder.safeParse({
      items: [
        { kind: 'PERSON', externalId: '287' },
        { kind: 'AUTHOR', externalId: '0b7e6c1e-5a43-4c51-9b77-2f2f8e1d9c10' },
      ],
    });
    expect(order.success).toBe(true);
    expect(contracts.favoriteExternalId.safeParse('../me').success).toBe(false);
  });
});

describe('Hardcover series and similar books', async () => {
  const hardcover = await import('../../packages/metadata/src/hardcover.js');
  const book = (id: number, title: string, readers: number) => ({
    id,
    title,
    users_count: readers,
    cached_contributors: [{ author: { name: 'Chris Bradford' } }],
  });
  it('keeps the best known book per position and marks extras', () => {
    const series = hardcover.hardcoverSeriesRecord({
      id: 32787,
      name: 'Bodyguard',
      slug: 'bodyguard',
      books_count: 14,
      primary_books_count: 7,
      author: { id: 189616, name: 'Chris Bradford' },
      book_series: [
        { position: 1, details: '1', book: book(763185, 'Hostage', 42) },
        { position: 1, details: '1', book: book(1, 'Rukojmí', 2) },
        { position: 1.2, details: '1.2', book: book(2, 'Split Edition 2', 1) },
        { position: 2, details: '2', book: book(3, 'Ransom', 13) },
      ],
    });
    expect(series.id).toBe('s32787');
    expect(series.url).toBe('https://hardcover.app/series/bodyguard');
    expect(series.books.map((entry) => entry.position + ':' + entry.record.work.title)).toEqual([
      '1:Hostage',
      '1.2:Split Edition 2',
      '2:Ransom',
    ]);
  });
  it('links a book to its series and similar books', () => {
    const record = hardcover.hardcoverBookRecord({
      id: 763185,
      title: 'Hostage',
      featured_book_series: {
        position: 1,
        details: '1',
        series: { id: 32787, name: 'Bodyguard', primary_books_count: 7 },
      },
      cached_similar_book_ids: [580810, 127125],
    });
    expect(record.related).toEqual({
      seriesId: 's32787',
      seriesTotal: 7,
      similar: ['b580810', 'b127125'],
    });
    expect(record.work.series).toEqual({ name: 'Bodyguard', position: '1' });
    // Older snapshots without links can be recognised by the missing key.
    expect(hardcover.hardcoverBookRecord({ id: 5, title: 'Solo' }).related).toEqual({});
  });
});

describe('Hardcover search ranking and German editions', async () => {
  const hardcover = await import('../../packages/metadata/src/hardcover.js');
  const hit = (
    id: number,
    title: string,
    users: number,
    match: number,
    extra: { position?: number; compilation?: boolean } = {},
  ) => ({
    text_match: match,
    document: {
      id,
      title,
      users_count: users,
      featured_series_position: extra.position ?? null,
      compilation: extra.compilation ?? false,
      author_names: ['Chris Bradford'],
    },
  });
  it('puts the read book before split editions of equal relevance', () => {
    const result = hardcover.hardcoverSearchRecords({
      found: 2,
      hits: [
        hit(1, 'Bodyguard (Split Edition), Book 2: Hostage', 1, 1157451470904230000, {
          position: 1.2,
        }),
        hit(763185, 'Hostage', 42, 1155190875669135400, { position: 1 }),
      ],
    });
    expect(result.records.map((record) => record.externalId)).toEqual(['b763185', 'b1']);
  });
  it('keeps clearly better text matches first and weighs compilations down', () => {
    const ranked = hardcover.rankHardcoverHits([
      hit(1, 'Collection', 900, 100, { compilation: true }),
      hit(2, 'Book', 400, 100),
      hit(3, 'Popular namesake', 5000, 80),
    ]);
    expect(ranked.map((entry) => entry.document.id)).toEqual([2, 1, 3]);
  });
  it('names the ISBN of the most-read German edition', () => {
    const record = hardcover.hardcoverBookRecord({
      id: 763185,
      title: 'Hostage',
      german: [{ isbn_13: '978-3-641-15087-7' }],
    });
    expect(record.related?.germanIsbn).toBe('9783641150877');
    expect(hardcover.hardcoverBookRecord({ id: 5, title: 'Solo', german: [] }).related).toEqual({});
  });
});

describe('Supplementary hits of their own', async () => {
  const { supplementWorthShowing } = await import('../../apps/api/src/books/catalog.js');
  const record = (title: string, authors: string[], year?: number) => ({
    provider: 'dnb' as const,
    externalId: title,
    workExternalId: null,
    url: null,
    work: { title, authors, ...(year ? { firstPublishedYear: year } : {}) },
    edition: null,
  });
  it('keeps books and drops merchandise, announcements and loose matches', () => {
    const query = 'Harry Potter';
    expect(
      supplementWorthShowing(
        record('Vom Steuerrecht und Harry Potter', ['F. Heidemann'], 2024),
        query,
        2026,
      ),
    ).toBe(true);
    expect(
      supplementWorthShowing(
        record('CreArt, Malen nach Zahlen - Harry Potter', [], 2025),
        query,
        2026,
      ),
    ).toBe(false);
    expect(
      supplementWorthShowing(record('memory® Harry Potter', ['W. Hurter'], 2027), query, 2026),
    ).toBe(false);
    expect(
      supplementWorthShowing(record('Europas literarische Orte', ['S. Sukola'], 2025), query, 2026),
    ).toBe(false);
    expect(
      supplementWorthShowing(record('Härry Pötter', ['J. K. Rowling']), 'harry potter', 2026),
    ).toBe(true);
  });
});

describe('Book proposal tickets', async () => {
  const { proposalImages } = await import('../../apps/api/src/books/proposal-tickets.js');
  it('lists uploaded and linked pictures of a proposal once', () => {
    const upload = '/api/books/covers/0b1c2d3e-4f50-4617-8899-aabbccddeeff';
    const images = proposalImages({
      kind: 'EDIT_BOOK',
      work: {
        coverUrl: upload,
        characters: [
          { name: 'Connor', image: upload },
          { name: 'Alicia', image: 'https://assets.hardcover.app/x.jpg' },
          { name: 'Ohne Bild', image: null },
        ],
      },
      reason: 'Fehlende Hauptcharaktere',
    });
    expect(images).toEqual([upload, 'https://assets.hardcover.app/x.jpg']);
  });
});
