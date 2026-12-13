import { expect, it } from 'vitest';
import {
  bookContributionInput,
  canRequestBookProposalChanges,
  MEDIA_SOURCE_LIMIT,
  proposalBookId,
} from '../../packages/contracts/src/books.js';

const mediaId = '7f9c2a5e-4b1d-4c3e-9a6f-2d8e1b0c3a41';
const book = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');

it('accepts an ordered list of books for a film or series', () => {
  const parsed = bookContributionInput.parse({
    kind: 'MEDIA_SOURCE',
    mediaId,
    books: [book(1), book(2)],
    reason: 'Laut Abspann nach den Romanen.',
  });
  expect(parsed.kind === 'MEDIA_SOURCE' && parsed.books).toEqual([book(1), book(2)]);
  expect(proposalBookId(parsed)).toBeNull();
});

it('allows removing the link but not duplicates or too many books', () => {
  const base = { kind: 'MEDIA_SOURCE', mediaId, reason: 'Falsch verknüpft.' };
  expect(bookContributionInput.safeParse({ ...base, books: [] }).success).toBe(true);
  expect(bookContributionInput.safeParse({ ...base, books: [book(1), book(1)] }).success).toBe(
    false,
  );
  const many = Array.from({ length: MEDIA_SOURCE_LIMIT + 1 }, (_, index) => book(index + 1));
  expect(bookContributionInput.safeParse({ ...base, books: many }).success).toBe(false);
});

it('is only accepted or rejected, never sent back for changes', () => {
  expect(canRequestBookProposalChanges('MEDIA_SOURCE')).toBe(false);
  expect(canRequestBookProposalChanges('EDIT_BOOK')).toBe(true);
});

it('accepts a sourced comic while requiring a citation and rejecting duplicate works', () => {
  const proposal = {
    kind: 'MEDIA_SOURCE',
    mediaId,
    books: [],
    reason: 'Der Abspann nennt die Vorlage.',
  };
  const comic = { kind: 'COMIC', title: 'Ausgabe 1', citation: 'Verlag, Impressum und Abspann' };
  expect(bookContributionInput.safeParse({ ...proposal, other: [comic] }).success).toBe(true);
  expect(
    bookContributionInput.safeParse({ ...proposal, other: [{ ...comic, citation: '' }] }).success,
  ).toBe(false);
  expect(
    bookContributionInput.safeParse({
      ...proposal,
      other: [comic, { ...comic, title: 'ausgabe 1' }],
    }).success,
  ).toBe(false);
});

it('keeps older restore payloads valid without a title', () => {
  const parsed = bookContributionInput.parse({
    kind: 'RESTORE',
    contributionId: book(9),
    bookId: book(1),
    authorId: null,
    reason: 'Rückgängig machen.',
  });
  expect(parsed.kind === 'RESTORE' && parsed.mediaId).toBeNull();
});
