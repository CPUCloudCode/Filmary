import { canonicalIsbn, type BookSourceRecord } from '@taleshelf/contracts';
import type { ProviderGate } from './rate-limit.js';
import {
  boundedList,
  decodeEntities,
  fetchBookSource,
  marcLanguage,
  pageCount,
  yearOf,
} from './book-http.js';

/**
 * German National Library (DNB) SRU interface: free, no key, metadata under CC0 1.0. Strong for
 * German editions (title, pages, publisher, translation, GND subjects); it has no descriptions
 * Taleshelf may reuse and no covers.
 */
const SRU = 'https://services.dnb.de/sru/dnb';
type Field = { tag: string; subfields: [string, string][] };

function decode(value: string) {
  return (
    decodeEntities(value)
      // MARC non-sorting markers (e.g. around "Der" in "Der Name des Windes") are not text.
      .replace(/[\u0088\u0089\u0098\u009c]/g, '')
      // The DNB sends decomposed umlauts (u + U+0308); stored text is composed so searches match.
      .normalize('NFC')
  );
}
/** MARC21-xml as returned by DNB; a narrow reader, not a general XML parser. */
export function parseMarcRecords(xml: string): Field[][] {
  return xml
    .split(/<recordData>/)
    .slice(1)
    .map((record) => {
      const fields: Field[] = [];
      for (const match of record.matchAll(
        /<(?:marc:)?datafield\b[^>]*\btag="(\d{3})"[^>]*>([\s\S]*?)<\/(?:marc:)?datafield>/g,
      )) {
        const subfields: [string, string][] = [];
        for (const sub of match[2]!.matchAll(
          /<(?:marc:)?subfield\b[^>]*\bcode="(.)"[^>]*>([\s\S]*?)<\/(?:marc:)?subfield>/g,
        ))
          subfields.push([sub[1]!, decode(sub[2]!).trim()]);
        fields.push({ tag: match[1]!, subfields });
      }
      for (const match of record.matchAll(
        /<(?:marc:)?controlfield\b[^>]*\btag="(\d{3})"[^>]*>([\s\S]*?)<\/(?:marc:)?controlfield>/g,
      ))
        fields.push({ tag: 'c' + match[1]!, subfields: [['a', decode(match[2]!).trim()]] });
      return fields;
    });
}
const all = (fields: Field[], tag: string) => fields.filter((field) => field.tag === tag);
const sub = (field: Field | undefined, code: string) =>
  field?.subfields.find(([key]) => key === code)?.[1] ?? null;
const subs = (field: Field, code: string) =>
  field.subfields.filter(([key]) => key === code).map(([, value]) => value);
/** Drops a closing "[…]" note ("Müller, Hans [Hrsg.]"), the first "[" after any earlier "]". */
function withoutTrailingBracket(value: string) {
  if (!value.endsWith(']')) return value;
  const open = value.indexOf('[', value.lastIndexOf(']', value.length - 2) + 1);
  return open >= 0 && open < value.length - 1 ? value.slice(0, open) : value;
}
/** "Bradford, Chris" → "Chris Bradford"; corporate names stay as they are. */
export function personName(value: string) {
  // Linear patterns only: the values come from an external service.
  const clean = withoutTrailingBracket(value).trim();
  const match = clean.match(/^([^,]+),(.+)$/);
  return match ? match[2]!.trim() + ' ' + match[1] : clean;
}
/** MARC title fields carry ISBD punctuation (" :", " /", " ;") at the end. */
const isbd = (value: string | null) =>
  value
    ?.trimEnd()
    .replace(/[:/;=,.]$/, '')
    .trim() || null;

export function dnbRecord(fields: Field[]): BookSourceRecord | null {
  const idn = sub(all(fields, 'c001')[0], 'a') ?? sub(all(fields, '016')[0], 'a');
  const titleField = all(fields, '245')[0];
  const title = isbd(sub(titleField, 'a'));
  if (!idn || !/^[0-9X]{8,10}$/.test(idn) || !title) return null;
  // Multi-part titles: "Bodyguard ; 1: Die Geisel" style parts live in $n/$p.
  const part = [sub(titleField, 'n'), sub(titleField, 'p')].filter(Boolean).join(' ');
  const subtitle = isbd(sub(titleField, 'b'));
  const people = [...all(fields, '100'), ...all(fields, '700')].filter(
    (field) => !sub(field, 't') && (subs(field, '4').includes('aut') || field.tag === '100'),
  );
  const authors = boundedList(
    people.map((field) => personName(sub(field, 'a') ?? '')),
    20,
    200,
  );
  const imprint = all(fields, '264')[0] ?? all(fields, '260')[0];
  const language = all(fields, '041')[0];
  const translated = !!(language && sub(language, 'h'));
  const year = yearOf(sub(imprint, 'c'));
  const seriesField = all(fields, '490')[0] ?? all(fields, '830')[0] ?? all(fields, '800')[0];
  const seriesName = isbd(sub(seriesField, seriesField?.tag === '800' ? 't' : 'a'));
  // Translations name the original in a 700 field with a title ($t), e.g. "Bodyguard - hostage".
  const original = all(fields, '700').find((field) => sub(field, 't'));
  const originalTitle = isbd(sub(original, 't'))?.slice(0, 500) ?? null;
  const originalLanguage = marcLanguage(sub(language, 'h'));
  // "(Lesealter)ab 12 Jahre" from the publisher's VLB data → intended readership.
  const age = Number(
    all(fields, '653')
      .map((field) => sub(field, 'a') ?? '')
      .find((value) => value.startsWith('(Lesealter)'))
      ?.match(/ab (\d{1,2})/)?.[1],
  );
  const audience = !Number.isInteger(age)
    ? null
    : age < 8
      ? 'CHILDREN'
      : age < 12
        ? 'MIDDLE_GRADE'
        : age < 16
          ? 'YOUNG_ADULT'
          : 'ADULT';
  const product = all(fields, '653')
    .map((field) => sub(field, 'a') ?? '')
    .find((value) => value.startsWith('(Produktform)'));
  const subjects = boundedList(
    [...all(fields, '650'), ...all(fields, '655')]
      .filter((field) => sub(field, '2')?.startsWith('gnd'))
      .map((field) => sub(field, 'a')),
    20,
    100,
  );
  const isbns = [
    ...new Set(
      all(fields, '020')
        .map((field) => canonicalIsbn(sub(field, 'a') ?? sub(field, '9') ?? ''))
        .filter((isbn): isbn is string => !!isbn),
    ),
  ].slice(0, 10);
  return {
    provider: 'dnb',
    externalId: idn,
    workExternalId: null,
    url: 'https://d-nb.info/' + idn,
    work: {
      title,
      authors,
      subjects,
      ...(originalTitle && translated ? { originalTitle } : {}),
      ...(originalLanguage && translated ? { originalLanguage } : {}),
      ...(audience ? { audience } : {}),
      // Translations carry the year of the translation, not of the work.
      ...(year && !translated ? { firstPublishedYear: year } : {}),
      ...(seriesName
        ? {
            series: {
              name: seriesName.slice(0, 200),
              position: isbd(sub(seriesField, 'v'))?.slice(0, 16) ?? null,
            },
          }
        : {}),
    },
    edition: {
      title: (part ? title + ' – ' + part : title).slice(0, 500),
      subtitle: subtitle?.slice(0, 500) ?? null,
      language: marcLanguage(sub(language, 'a')),
      publishers: boundedList([isbd(sub(imprint, 'b'))], 10, 200),
      publishDate: year ? String(year) : null,
      pageCount: pageCount(sub(all(fields, '300')[0], 'a')),
      format: product?.replace('(Produktform)', '').trim().slice(0, 100) || null,
      isbns,
    },
  };
}
export class DnbProvider {
  constructor(private readonly gate: ProviderGate) {}
  private async query(cql: string, start = 1, size = 20) {
    const params = new URLSearchParams({
      version: '1.1',
      operation: 'searchRetrieve',
      query: cql,
      recordSchema: 'MARC21-xml',
      maximumRecords: String(size),
      startRecord: String(start),
    });
    const xml = await fetchBookSource('dnb', this.gate, SRU + '?' + params, {
      headers: { Accept: 'application/xml' },
    });
    if (/<diagnostics?\b/.test(xml) && !/<records>/.test(xml))
      throw new Error('DNB_QUERY_REJECTED');
    const total = Number(xml.match(/<numberOfRecords>(\d+)<\/numberOfRecords>/)?.[1] ?? 0);
    return {
      total,
      records: parseMarcRecords(xml).flatMap((fields) => dnbRecord(fields) ?? []),
    };
  }
  async isbn(isbn: string) {
    const records = (await this.query('num=' + isbn, 1, 3)).records;
    return records.find((record) => record.edition?.isbns.includes(isbn)) ?? records[0] ?? null;
  }
  async record(idn: string) {
    if (!/^[0-9X]{8,10}$/.test(idn)) return null;
    return (await this.query('idn=' + idn, 1, 1)).records[0] ?? null;
  }
  /** Word search over title, people and keywords, restricted to printed books. */
  async search(query: string, page: number) {
    const words = query
      .split(/\s+/)
      .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ''))
      .filter((word) => word.length > 1)
      .slice(0, 8);
    if (!words.length) return { total: 0, records: [] };
    return this.query(
      words.map((word) => 'WOE=' + word).join(' and ') + ' and mat=books',
      (page - 1) * 20 + 1,
    );
  }
}
