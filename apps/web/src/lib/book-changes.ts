import {
  characterRoles,
  mainCharacterRoles,
  mergeCharacters,
  type BookCharacter,
  type CharacterRole,
  type BookContributionInput,
  type BookDetail,
  type BookEdition,
  type BookEditionFields,
  type BookWorkFields,
  type Locale,
} from '@taleshelf/contracts';

export type ChangeSet = Extract<BookContributionInput, { kind: 'EDIT_BOOK' }>;
/** Work fields of the edit page, in tab order. */
export const workKeys = [
  'title',
  'subtitle',
  'authors',
  'firstPublishedYear',
  'series',
  'description',
  'originalTitle',
  'originalLanguage',
  'audience',
  'subjects',
  'contentWarnings',
  'awards',
  'coverUrl',
  'characters',
  'translations',
] as const satisfies readonly (keyof BookWorkFields)[];
export const editionKeys = [
  'title',
  'subtitle',
  'language',
  'publishers',
  'publishDate',
  'pageCount',
  'format',
  'description',
  'coverUrl',
] as const satisfies readonly (keyof BookEditionFields)[];
export const same = (a: unknown, b: unknown) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** Older proposal kinds as change sets, so every proposal gets the same diff and preview. */
export function asChangeSet(payload: BookContributionInput): ChangeSet | null {
  if (payload.kind === 'EDIT_BOOK') return payload;
  if (
    payload.kind === 'CREATE' ||
    payload.kind === 'EDIT_AUTHOR' ||
    payload.kind === 'RESTORE' ||
    payload.kind === 'MEDIA_SOURCE'
  )
    return null;
  const base = {
    kind: 'EDIT_BOOK' as const,
    bookId: payload.bookId,
    baseRevision: payload.baseRevision,
    work: {},
    editions: [],
    newEditions: [],
    override: [],
    reason: payload.reason,
  };
  if (payload.kind === 'EDIT_WORK') return { ...base, work: payload.fields };
  if (payload.kind === 'EDIT_EDITION')
    return {
      ...base,
      editions: [
        {
          editionId: payload.editionId,
          baseRevision: payload.baseRevision,
          fields: payload.fields,
        },
      ],
    };
  return { ...base, newEditions: [{ fields: payload.fields, isbns: payload.isbns }] };
}
export type DiffRow = {
  scope: 'work' | 'edition' | 'new';
  editionId?: string;
  editionTitle?: string;
  field: string;
  before: unknown;
  after: unknown;
  /** The source has the field and the author did not ask for priority: stays hidden until a moderator overrides. */
  blocked: boolean;
  override: boolean;
};
/** Whether a source supplies this work field today (then a community value only fills gaps). */
export function sourced(book: BookDetail, key: string) {
  const origin = book.provenance.fieldSources[key as keyof BookWorkFields];
  return !!origin && origin !== 'local' && !book.provenance.lockedFields.includes(key);
}
export function diff(book: BookDetail, set: ChangeSet): DiffRow[] {
  const rows: DiffRow[] = [];
  const work = book as unknown as Record<string, unknown>;
  for (const [field, after] of Object.entries(set.work)) {
    if (same(work[field], after)) continue;
    const override = set.override.includes(field);
    rows.push({
      scope: 'work',
      field,
      before: work[field],
      after,
      override,
      blocked: !override && sourced(book, field) && field !== 'characters',
    });
  }
  for (const change of set.editions) {
    const edition = book.editions.find((item) => item.id === change.editionId);
    const current = (edition ?? {}) as Record<string, unknown>;
    for (const [field, after] of Object.entries(change.fields)) {
      if (same(current[field], after)) continue;
      const origin = edition?.fieldSources[field as keyof BookEditionFields];
      rows.push({
        scope: 'edition',
        editionId: change.editionId,
        editionTitle: edition?.title ?? '?',
        field,
        before: current[field],
        after,
        override: false,
        blocked: !!origin && origin !== 'local',
      });
    }
  }
  set.newEditions.forEach((created, index) =>
    rows.push({
      scope: 'new',
      editionId: 'new-' + index,
      editionTitle: created.fields.title,
      field: 'edition',
      before: null,
      after: created,
      override: false,
      blocked: false,
    }),
  );
  return rows;
}
/**
 * The book as it would look after publishing: community values fill gaps, fields with requested
 * priority replace the source, characters are combined. Used by the preview on both sides.
 */
export function applyChangeSet(book: BookDetail, set: ChangeSet) {
  const next = structuredClone(book) as BookDetail;
  const target = next as unknown as Record<string, unknown>;
  const changed = new Set<string>();
  for (const [field, value] of Object.entries(set.work)) {
    if (same(target[field], value)) continue;
    if (field === 'characters' && !set.override.includes(field) && sourced(book, field)) {
      next.characters = mergeCharacters(book.characters, value as BookWorkFields['characters']);
      changed.add(field);
      continue;
    }
    if (sourced(book, field) && !set.override.includes(field)) continue;
    target[field] = value;
    if (field === 'coverUrl') next.coverUrl = (value as string | null) ?? book.coverUrl;
    changed.add(field);
  }
  next.editions = book.editions.map((edition) => {
    const change = set.editions.find((item) => item.editionId === edition.id);
    if (!change) return edition;
    const copy = { ...edition } as BookEdition & Record<string, unknown>;
    for (const [field, value] of Object.entries(change.fields)) {
      const origin = edition.fieldSources[field as keyof BookEditionFields];
      if (origin && origin !== 'local') continue;
      copy[field] = value;
      changed.add('edition:' + edition.id + ':' + field);
    }
    return copy;
  });
  set.newEditions.forEach((created, index) => {
    next.editions.push({
      title: created.fields.title,
      subtitle: created.fields.subtitle ?? null,
      description: created.fields.description ?? '',
      language: created.fields.language,
      publishers: created.fields.publishers,
      publishDate: created.fields.publishDate,
      pageCount: created.fields.pageCount,
      format: created.fields.format,
      coverId: null,
      coverUrl: created.fields.coverUrl ?? null,
      id: 'new-' + index,
      bookId: book.id,
      openLibraryId: null,
      isbns: created.isbns,
      revision: 1,
      fieldSources: {},
    });
    changed.add('edition:new-' + index);
  });
  return { book: next, changed };
}

export type LocalizedCharacter = BookCharacter & { originalName: string | null };
/**
 * The work with community translations for the UI language applied: subtitle, series name,
 * themes, content warnings, awards and characters. Title and description keep their own order
 * (edition in the reader's language first), so they are left to the page.
 */
export function localizeBook(
  book: BookDetail,
  locale: Locale,
): BookDetail & { characters: LocalizedCharacter[] } {
  const translation = book.translations[locale];
  const characters = book.characters.map((item) => {
    const entry = translation?.characters.find((row) => row.name === item.name);
    const name = entry?.translatedName || item.name;
    return {
      ...item,
      name,
      description: entry?.description || item.description,
      originalName: name !== item.name ? item.name : null,
    };
  });
  if (!translation) return { ...book, characters };
  return {
    ...book,
    subtitle: translation.subtitle || book.subtitle,
    series:
      book.series && translation.series
        ? { ...book.series, name: translation.series }
        : book.series,
    subjects: translation.subjects.length ? translation.subjects : book.subjects,
    contentWarnings: translation.contentWarnings.length
      ? translation.contentWarnings
      : book.contentWarnings,
    awards: translation.awards.length ? translation.awards : book.awards,
    characters,
  };
}

/** Display order of characters: by role (protagonists first), otherwise as entered. */
export function characterRank(role: CharacterRole | null | undefined) {
  if (!role) return characterRoles.indexOf('SUPPORTING') + 0.5;
  return characterRoles.indexOf(role);
}
export function sortCharacters<T extends { role?: CharacterRole | null }>(items: T[]) {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => characterRank(a.item.role) - characterRank(b.item.role) || a.index - b.index)
    .map(({ item }) => item);
}
export type CharacterGroup = 'all' | 'main' | 'supporting' | 'mentioned';
export function characterGroup(
  role: CharacterRole | null | undefined,
): Exclude<CharacterGroup, 'all'> {
  if (role && mainCharacterRoles.includes(role)) return 'main';
  return role === 'MENTIONED' ? 'mentioned' : 'supporting';
}
