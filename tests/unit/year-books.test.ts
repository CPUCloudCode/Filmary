import { describe, expect, it } from 'vitest';
import { summarizeBooks, type FinishedBook } from '../../apps/api/src/year-review/books.js';
import { criteriaInsights } from '../../packages/contracts/src/index.js';

const book = (
  id: string,
  completedAt: string,
  extra: Partial<FinishedBook> = {},
): FinishedBook => ({
  id,
  title: 'Book ' + id,
  authors: ['Ann Author'],
  coverUrl: null,
  rating: null,
  pages: 300,
  completedAt,
  ...extra,
});

describe('books in the year in review', () => {
  it('counts finished books of the year only and compares with the year before', () => {
    const summary = summarizeBooks(2026, [
      book('a', '2025-12-31'),
      book('b', '2026-01-02', { rating: 80, pages: 120 }),
      book('c', '2026-03-10', { rating: 95, pages: 640, authors: ['Ann Author', 'Ben Writer'] }),
      book('d', '2026-03-11', { pages: null }),
    ]);
    expect(summary.finished).toBe(3);
    expect(summary.previous).toBe(1);
    expect(summary.previousPages).toBe(300);
    expect(summary.pages).toBe(760);
    expect(summary.rated).toBe(2);
    expect(summary.meanScore).toBe(88);
    expect(summary.months[0]).toEqual({ month: 1, books: 1 });
    expect(summary.months[2]).toEqual({ month: 3, books: 2 });
    expect(summary.longest?.id).toBe('c');
    expect(summary.top.map((item) => item.id)).toEqual(['c', 'b']);
    expect(summary.authors[0]).toEqual({ name: 'Ann Author', count: 3 });
  });

  it('stays empty without finished books', () => {
    const summary = summarizeBooks(2026, []);
    expect(summary).toMatchObject({ finished: 0, pages: 0, meanScore: null, longest: null });
    expect(summary.months).toHaveLength(12);
  });
});

describe('criteria insights for books', () => {
  it('uses the book criteria set and reports the closest criterion', () => {
    const rows = [40, 55, 60, 75, 90].map((rating) => ({
      criteria: { writing: rating, story: 70 },
      rating,
    }));
    const insights = criteriaInsights('BOOK', rows);
    expect(insights.type).toBe('BOOK');
    expect(insights.strongest).toBe('writing');
    expect(insights.items.find((item) => item.criterion === 'story')?.correlation).toBeNull();
  });
});
