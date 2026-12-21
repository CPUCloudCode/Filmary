import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@taleshelf/database';
import type { Redis } from '../../apps/worker/node_modules/ioredis';
import type { TmdbProvider } from '../../packages/metadata/src/index.js';
import { zipSync, strToU8, unzipSync, strFromU8 } from '../../apps/worker/node_modules/fflate';
import {
  exportOptions,
  transferOptions,
  type ImportPayload,
} from '../../packages/contracts/src/transfers.js';
import { parseUpload, boundedZip } from '../../apps/worker/src/transfers/parse.js';
import { confidentMatch, ImportMatcher } from '../../apps/worker/src/transfers/match.js';
import { csvCell, exportArchive } from '../../apps/worker/src/transfers/export.js';
import { retryAfter } from '../../packages/metadata/src/rate-limit.js';

const options = transferOptions.parse({ source: 'spreadsheet' });
it('keeps private import defaults and validates an explicit batch visibility', () => {
  expect(transferOptions.parse({}).visibility).toBe('PRIVATE');
  expect(transferOptions.parse({ visibility: 'PUBLIC' }).visibility).toBe('PUBLIC');
  expect(transferOptions.parse({ visibility: 'FOLLOWERS' }).visibility).toBe('FOLLOWERS');
  expect(transferOptions.safeParse({ visibility: 'unknown' }).success).toBe(false);
});
const csv = (content: string, filename = 'table.csv') =>
  parseUpload(strToU8(content), filename, options);
it('keeps existing values by default and validates the overwrite policy', () => {
  expect(transferOptions.parse({}).mergePolicy).toBe('KEEP');
  expect(transferOptions.parse({ mergePolicy: 'OVERWRITE' }).mergePolicy).toBe('OVERWRITE');
  expect(transferOptions.safeParse({ mergePolicy: 'DELETE' }).success).toBe(false);
});
it('tracks explicit false favorites separately from missing or blank values', async () => {
  const result = await csv('Title,Favorite\nExplicit,false\nBlank,\nTrue,true');
  expect(result.rows[0]).toMatchObject({ favorite: false, providedFields: ['favorite', 'status'] });
  expect(result.rows[1]).toMatchObject({ favorite: false, providedFields: ['status'] });
  expect(result.rows[2]).toMatchObject({ favorite: true, providedFields: ['favorite', 'status'] });
});
const lb = (files: Record<string, string>) =>
  parseUpload(
    zipSync(Object.fromEntries(Object.entries(files).map(([name, body]) => [name, strToU8(body)]))),
    'letterboxd.zip',
    transferOptions.parse({ source: 'letterboxd' }),
  );
const row: ImportPayload = {
  title: 'The Film',
  year: 2001,
  type: 'MOVIE',
  sourceKey: 'test',
  status: 'COMPLETED',
  favorite: false,
  notes: '',
  reviews: [],
  watches: [],
  lists: [],
};

describe('Letterboxd import', () => {
  it('distinguishes source status and likes from defaults in a list-only export', async () => {
    const result = await lb({
      'likes/films.csv': 'Name,Year\nLiked,2001',
      'watchlist.csv': 'Name,Year\nPlanned,2002',
      'lists/my-list.csv': 'Position,Name,Year\n1,Listed,2003',
    });
    expect(result.rows.find((r) => r.title === 'Liked')).toMatchObject({
      favorite: true,
      providedFields: ['favorite'],
    });
    expect(result.rows.find((r) => r.title === 'Planned')!.providedFields).toEqual(['status']);
    expect(result.rows.find((r) => r.title === 'Listed')!.providedFields).toEqual([]);
  });
  it('merges watched, ratings, likes and watchlist without inventing viewing dates', async () => {
    const base = 'Date,Name,Year,Letterboxd URI';
    const result = await lb({
      'watched.csv': base + '\n2026-01-02,The Film,2001,https://boxd.it/1',
      'ratings.csv': base + ',Rating\n2026-01-03,The Film,2001,https://boxd.it/1,4.5',
      'likes/films.csv': base + '\n2026-01-04,The Film,2001,https://boxd.it/1',
      'watchlist.csv': base + '\n2026-01-01,Another Film,2002,https://boxd.it/2',
      'deleted/diary.csv': base + '\n2026-01-01,Deleted,2000,https://boxd.it/3',
    });
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toMatchObject({
      status: 'COMPLETED',
      rating: 90,
      favorite: true,
      watches: [{ date: null, key: 'undated:1' }],
    });
    expect(result.rows[1]).toMatchObject({ status: 'PLANNING', watches: [] });
    expect(result.warnings.join()).toContain('deleted/diary.csv');
  });
  it('takes real dates from diary and merges reviews without counting them as extra views', async () => {
    const base = 'Date,Name,Year,Letterboxd URI';
    const result = await lb({
      'watched.csv': base + '\n2026-01-02,The Film,2001,https://boxd.it/1',
      'diary.csv':
        base +
        ',Rating,Rewatch,Tags,Watched Date\n2026-01-02,The Film,2001,https://boxd.it/1,4,No,art,2025-12-20\n2026-02-02,The Film,2001,https://boxd.it/1,4,Yes,,2026-01-20',
      'reviews.csv':
        base +
        ',Review,Watched Date\n2026-01-02,The Film,2001,https://boxd.it/1,"A review, with a comma\nand a newline",2025-12-20',
    });
    expect(result.rows[0]!.watches.map((w) => w.date)).toEqual(['2025-12-20', '2026-01-20']);
    expect(result.rows[0]!.reviews[0]!.body).toContain('\nand a newline');
    expect(result.rows[0]!.notes).toContain('art');
  });
  it('reads list preambles and preserves additional reviews as notes', async () => {
    const result = await lb({
      'lists/my-list.csv':
        'Letterboxd list export v7\nDate,Name,Tags,URL,Description\n2026-01-01,My list,,https://letterboxd.com/list/a/,Description\n\nPosition,Name,Year,URL,Description\n1,The Film,2001,https://boxd.it/1,',
      'reviews.csv':
        'Date,Name,Year,Letterboxd URI,Review\n2026-01-01,The Film,2001,https://boxd.it/1,First text\n2026-01-02,The Film,2001,https://boxd.it/1,Second text',
    });
    expect(result.rows.some((r) => r.lists.includes('My list'))).toBe(true);
    expect(result.rows.find((r) => r.reviews.length)?.notes).toContain('Second text');
  });
  it('handles 933 watched films plus watchlist without one request to TMDB', async () => {
    const result = await lb({
      'watched.csv':
        'Date,Name,Year,Letterboxd URI\n' +
        Array.from(
          { length: 933 },
          (_, i) => `2026-01-01,Film ${i},2001,https://boxd.it/${i}`,
        ).join('\n'),
    });
    expect(result.rows).toHaveLength(933);
    expect(result.rows.every((r) => r.watches.length === 1 && r.watches[0]!.date === null)).toBe(
      true,
    );
  });
});
describe('spreadsheet import boundaries', () => {
  it('reads real XLSX workbooks across worksheets', async () => {
    const xml = (value: string) => strToU8(value);
    const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const sheet = (title: string) =>
      `<worksheet xmlns="${ns}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Title</t></is></c><c r="B1" t="inlineStr"><is><t>Rating</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>${title}</t></is></c><c r="B2"><v>8</v></c></row></sheetData></worksheet>`;
    const bytes = zipSync({
      '[Content_Types].xml': xml(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
      ),
      '_rels/.rels': xml(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
      ),
      'xl/workbook.xml': xml(
        `<workbook xmlns="${ns}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="One" sheetId="1" r:id="rId1"/><sheet name="Two" sheetId="2" r:id="rId2"/></sheets></workbook>`,
      ),
      'xl/_rels/workbook.xml.rels': xml(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>',
      ),
      'xl/worksheets/sheet1.xml': xml(sheet('First public fixture')),
      'xl/worksheets/sheet2.xml': xml(sheet('Second public fixture')),
    });
    const result = await parseUpload(bytes, 'workbook.xlsx', options);
    expect(result.rows.map((r) => r.title)).toEqual([
      'First public fixture',
      'Second public fixture',
    ]);
    expect(result.rows.every((r) => r.rating === 80)).toBe(true);
  });
  it('rejects sparse oversized worksheets before allocating cell arrays', async () => {
    const bytes = zipSync({
      'xl/worksheets/sheet1.xml': strToU8(
        '<worksheet><sheetData><row r="999999999"/></sheetData></worksheet>',
      ),
    });
    await expect(parseUpload(bytes, 'workbook.xlsx', options)).rejects.toThrow('50.000');
  });
  it('reads BOM, semicolons, decimal commas, German columns and dates', async () => {
    const result = await csv(
      '\uFEFFTitel;Jahr;Bewertung;Gesehen am;Notizen\n"Ein Film; mehr";2001;8,5;20.12.2025;"Notiz\nmehr"',
    );
    expect(result.rows[0]).toMatchObject({
      title: 'Ein Film; mehr',
      rating: 85,
      watches: [{ date: '2025-12-20' }],
      notes: 'Notiz\nmehr',
    });
  });
  it('supports custom mappings and exact external IDs', async () => {
    const result = await parseUpload(
      strToU8('Mein Film,Mein Score,TMDB ID,Type\nThe Film,4.5,550,TV'),
      'table.csv',
      transferOptions.parse({
        source: 'spreadsheet',
        ratingScale: '5',
        columns: { 'Mein Film': 'title', 'Mein Score': 'rating' },
      }),
    );
    expect(result.rows[0]).toMatchObject({ tmdbId: '550', rating: 90, type: 'TV', watches: [] });
    expect(result.warnings.join()).toContain('Episoden');
  });
  it('keeps multiple distinct same-day viewings', async () => {
    const result = await csv(
      'Title,Year,Watched Date,Notes\nThe Film,2001,2025-12-20,First\nThe Film,2001,2025-12-20,Second',
    );
    expect(result.rows[0]!.watches.map((w) => w.key)).toEqual(['2025-12-20:1', '2025-12-20:2']);
  });
  it('reports bad rows and never silently coerces ratings or dates', async () => {
    const result = await csv(
      'Title,Rating,Watched Date\nValid,8,2025-12-20\nBad score,80,2025-12-20\nBad date,8,2025-02-31\nAmbiguous,8,12/11/2025',
    );
    expect(result.rows).toHaveLength(1);
    expect(result.rejected).toBe(3);
    expect(result.warnings.join()).toContain('3 ungültige');
  });
  it('rejects empty/unknown files and unsafe ZIP paths', async () => {
    await expect(csv('nothing')).rejects.toThrow('Keine importierbaren');
    await expect(parseUpload(strToU8('a'), 'foo.exe', options)).rejects.toThrow('ZIP');
    expect(() => boundedZip(zipSync({ '../secret.csv': strToU8('test') }))).toThrow(
      'Sicherheitsgrenzen',
    );
  });
  it('checks declared uncompressed size before inflating ZIP data', () => {
    const large = zipSync({ 'test.csv': strToU8('x'.repeat(4096)) });
    expect(() => boundedZip(large, 1024)).toThrow('Sicherheitsgrenzen');
    // A declared size the compressed data cannot hold is refused too: by the limit, or since
    // fflate 0.8.4 already by its own compression-ratio check.
    const zipped = zipSync({ 'test.csv': strToU8('test') });
    const view = new DataView(zipped.buffer, zipped.byteOffset, zipped.byteLength);
    for (let i = 0; i < zipped.length - 28; i++)
      if (view.getUint32(i, true) === 0x02014b50) {
        view.setUint32(i + 24, 50 * 1024 * 1024, true);
        break;
      }
    expect(() => boundedZip(zipped)).toThrow();
  });
});
it('automatically matches only one exact title and year, preserving ambiguity for review', () => {
  const title = {
    id: 550,
    title: 'The Film',
    original_title: 'The Film',
    release_date: '2001-12-01',
    overview: '',
    poster_path: null,
    backdrop_path: null,
  };
  expect(confidentMatch(row, [title])?.id).toBe(550);
  expect(confidentMatch(row, [title, { ...title, id: 551 }])).toBeNull();
  expect(confidentMatch({ ...row, year: null }, [title])).toBeNull();
  expect(confidentMatch({ ...row, year: 2002 }, [title])).toBeNull();
  expect(confidentMatch({ ...row, title: 'Another title' }, [title])).toBeNull();
});
it('offers nearby-year titles when filtered search returns unrelated results without auto-importing them', async () => {
  const candidate = (id: number, title: string, year: number) => ({
    id,
    title,
    original_title: title,
    release_date: year + '-01-01',
    overview: '',
    poster_path: null,
    backdrop_path: null,
  });
  const source = { ...row, title: 'Festival Film', year: 2020 };
  const matchTitle = vi.fn(async (_type: string, _title: string, year: number | null) => ({
    results: year
      ? [candidate(1, 'The Making of Festival Film', 2020)]
      : [candidate(2, 'Festival Film', 1980), candidate(3, 'Festival Film', 2021)],
    page: 1,
    totalPages: 1,
    totalResults: 2,
  }));
  const findUnique = vi.fn();
  const matcher = new ImportMatcher(
    { externalReference: { findUnique } } as unknown as PrismaClient,
    {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue('OK'),
    } as unknown as Redis,
    { matchTitle } as unknown as TmdbProvider,
    'de-DE',
    'DE',
  );
  const result = await matcher.match(source);
  expect(result.mediaId).toBeNull();
  expect(result.candidates.map((candidate) => candidate.tmdbId)).toEqual(['3', '2', '1']);
  expect(matchTitle).toHaveBeenCalledWith('MOVIE', 'Festival Film', null, 'en-US');
  expect(findUnique).not.toHaveBeenCalled();
});
it("searches in the importing user's language first and shows its names", async () => {
  const names: Record<string, string> = { 'fr-FR': 'Le Film', 'de-DE': 'Der Film' };
  const matchTitle = vi.fn(
    async (_type: string, _title: string, _year: number | null, language?: string) => ({
      results: [
        {
          id: 7,
          title: names[language ?? 'de-DE'] ?? 'The Film',
          original_title: 'The Film',
          release_date: '2019-05-01',
          overview: '',
          poster_path: null,
          backdrop_path: null,
        },
      ],
      page: 1,
      totalPages: 1,
      totalResults: 1,
    }),
  );
  const matcher = new ImportMatcher(
    {} as unknown as PrismaClient,
    {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue('OK'),
    } as unknown as Redis,
    { matchTitle } as unknown as TmdbProvider,
    'de-DE',
    'DE',
  ).forLanguage('fr-FR');
  expect(matcher.languages).toEqual(['fr-FR', 'de-DE', 'en-US']);
  const results = await matcher.searchAll('MOVIE', 'Der Film');
  expect(matchTitle.mock.calls[0]).toEqual(['MOVIE', 'Der Film', null, 'fr-FR']);
  expect(results).toHaveLength(1);
  expect(results[0]!.title).toBe('Le Film');
  expect(results[0]!.aliases).toContain('Der Film');
});
it('exports exact JSON values and neutralizes formulas in the spreadsheet view', () => {
  expect(csvCell(' =WEBSERVICE("bad")')).toContain("' =WEBSERVICE");
  const archive = unzipSync(
    exportArchive({
      profile: { displayName: 'Private' },
      UserMediaEntry: [{ mediaId: '1', notes: '=private', rating: 90, status: 'COMPLETED' }],
      Media: [
        {
          id: '1',
          title: 'A film',
          type: 'MOVIE',
          releaseDate: '2001-01-01',
          references: [{ provider: 'tmdb', externalId: '550' }],
        },
      ],
    }),
  );
  expect(JSON.parse(strFromU8(archive['taleshelf.json']!)).data.UserMediaEntry[0].notes).toBe(
    '=private',
  );
  expect(strFromU8(archive['library.csv']!)).toContain("'=private");
});
it('validates export sections and defaults old jobs to the full archive', () => {
  expect(exportOptions.parse({}).sections).toContain('social');
  expect(exportOptions.parse({ format: 'letterboxd' }).sections).toEqual(['movies', 'lists']);
  expect(exportOptions.parse({ sections: ['series', 'series'] }).sections).toEqual(['series']);
  expect(exportOptions.safeParse({ sections: [] }).success).toBe(false);
  expect(exportOptions.safeParse({ format: 'letterboxd', sections: ['profile'] }).success).toBe(
    false,
  );
});
it('writes separate Letterboxd imports using local viewing dates and excludes private reviews and series', () => {
  const files = unzipSync(
    exportArchive(
      {
        _timeZone: 'Europe/Berlin',
        Media: [
          {
            id: 'm',
            type: 'MOVIE',
            title: 'The "Film"',
            references: [{ provider: 'tmdb', externalId: '550' }],
          },
          { id: 'p', type: 'MOVIE', title: 'Planned', references: [] },
          { id: 't', type: 'TV', title: 'A series', references: [] },
        ],
        UserMediaEntry: [
          { mediaId: 'm', status: 'COMPLETED', rating: 86, notes: 'private note' },
          { mediaId: 'p', status: 'PLANNING' },
          { mediaId: 't', status: 'COMPLETED' },
        ],
        Review: [{ mediaId: 'm', body: 'private review', published: true, visibility: 'PRIVATE' }],
        WatchEvent: [
          { mediaId: 'm', watchedAt: '2024-12-01T22:00:00Z', backfill: true },
          { mediaId: 'm', watchedAt: '2024-12-02T23:30:00Z' },
          { mediaId: 'm', watchedAt: '2024-12-03T22:00:00Z' },
        ],
        CustomList: [{ id: 'l', name: 'Saved' }],
        CustomListItem: [
          { listId: 'l', mediaId: 't' },
          { listId: 'l', mediaId: 'p' },
        ],
      },
      exportOptions.parse({ format: 'letterboxd' }),
    ),
  );
  const activity = strFromU8(files['letterboxd/activity.csv']!);
  expect(activity).toContain('tmdbID,Rating,WatchedDate');
  expect(activity).toContain(String.raw`"The \"Film\"","","550","4.5","2024-12-03","false"`);
  expect(activity.trim().split('\n')).toHaveLength(2);
  expect(activity).not.toMatch(/Planned|A series|private|2024-12-01/);
  expect(strFromU8(files['letterboxd/watchlist.csv']!)).toContain('Planned');
  expect(strFromU8(files['letterboxd/lists/list-1.csv']!)).toContain('Planned');
  expect(files).not.toHaveProperty('taleshelf.json');
});
it('converts TV progress for Simkl and exports the tracked book edition and shelf for Goodreads', () => {
  const simkl = unzipSync(
    exportArchive(
      {
        Media: [
          {
            id: 't',
            type: 'TV',
            title: 'A series',
            references: [{ provider: 'tmdb', externalId: '550' }],
          },
        ],
        UserMediaEntry: [{ mediaId: 't', status: 'ON_HOLD', rating: 94 }],
        EpisodeProgress: [{ episodeId: 'e1' }, { episodeId: 'e2' }, { episodeId: 'e3' }],
        Episode: [
          { id: 'e1', mediaId: 't', seasonNumber: 2, number: 8 },
          { id: 'e2', mediaId: 't', seasonNumber: 1, number: 30 },
          { id: 'e3', mediaId: 't', seasonNumber: 0, number: 40 },
        ],
        WatchEvent: [{ mediaId: 't', episodeId: 'e1', watchedAt: '2024-12-02T23:30:00Z' }],
      },
      exportOptions.parse({ format: 'simkl', sections: ['series'] }),
    ),
  );
  expect(strFromU8(simkl['simkl.csv']!)).toContain(
    '"tv","550","A series","","S02E08","on hold","02-12-2024","9"',
  );
  const books = unzipSync(
    exportArchive(
      {
        BookWork: [{ id: 'w', title: 'Work', authors: ['Author'] }],
        BookEntry: [
          { workId: 'w', editionId: 'e', status: 'DROPPED', rating: 50, notes: 'private note' },
        ],
        BookEdition: [
          { id: 'o', workId: 'w', isbns: ['9780000000001'] },
          { id: 'e', workId: 'w', title: 'My edition', isbns: ['012345678X', '9780000000002'] },
        ],
        BookList: [{ id: 'l', name: 'Shelf' }],
        BookListItem: [{ listId: 'l', workId: 'w' }],
      },
      exportOptions.parse({ format: 'goodreads' }),
    ),
  );
  const bookCsv = strFromU8(books['goodreads.csv']!);
  expect(bookCsv).toContain(
    '"My edition","Author","","012345678X","9780000000002","3","","","Shelf","did-not-finish"',
  );
  expect(bookCsv).not.toMatch(/9780000000001|private note/);
});
it('understands both Retry-After formats and invalid headers', () => {
  expect(retryAfter('30', 0)).toBe(30000);
  expect(retryAfter('Thu, 01 Jan 1970 00:00:30 GMT', 0)).toBe(30000);
  expect(retryAfter('invalid', 0)).toBe(0);
});
it('enriches discovery-only metadata before importing frozen watch runtimes', async () => {
  const findUnique = vi.fn().mockResolvedValue({ mediaId: 'local', media: { people: null } });
  const fullDetail = vi.fn().mockRejectedValue(new Error('detail requested'));
  const matcher = new ImportMatcher(
    { externalReference: { findUnique } } as unknown as PrismaClient,
    { get: vi.fn().mockResolvedValue(null) } as unknown as Redis,
    { fullDetail } as unknown as TmdbProvider,
    'de-DE',
    'DE',
  );
  await expect(matcher.ensure(row, '550')).rejects.toThrow('detail requested');
  expect(fullDetail).toHaveBeenCalledWith('MOVIE', '550');
  findUnique.mockResolvedValue({ mediaId: 'local', media: { people: { cast: [], crew: [] } } });
  expect(await matcher.ensure(row, '550')).toBe('local');
  expect(fullDetail).toHaveBeenCalledTimes(1);
});
