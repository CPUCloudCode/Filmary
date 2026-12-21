'use client';

import Link from 'next/link';
import { BookOpen } from 'lucide-react';
import type { YearReviewBooks } from '@taleshelf/contracts';
import { useScore } from '../../../lib/score';
import { useI18n } from '../../../i18n';
import { bookHref } from '../../../lib/links';

/** Books finished in the year; only shown when at least one book was finished. */
export function YearBooks({
  books,
  monthName,
}: {
  books: YearReviewBooks;
  monthName: (month: number) => string;
}) {
  const { t, tp, f } = useI18n();
  const score = useScore();
  const max = Math.max(1, ...books.months.map((month) => month.books));
  const change = books.previous > 0 ? books.finished - books.previous : null;
  return (
    <section className="panel year-books" aria-labelledby="year-books-title">
      <div className="panel-head">
        <h2 id="year-books-title">
          <BookOpen size={17} aria-hidden="true" /> {t('yb.title')}
        </h2>
        {change !== null && (
          <span className="muted small">
            {t(change >= 0 ? 'yb.more' : 'yb.fewer', { count: Math.abs(change) })}
          </span>
        )}
      </div>
      <dl className="year-book-stats">
        <div>
          <dt>{t('yb.finished')}</dt>
          <dd>{f.number(books.finished)}</dd>
        </div>
        <div>
          <dt>{t('yb.pages')}</dt>
          <dd>{books.pages > 0 ? f.number(books.pages) : '–'}</dd>
        </div>
        <div>
          <dt>{t('yb.mean')}</dt>
          <dd>{books.meanScore === null ? '–' : score.show(books.meanScore)}</dd>
        </div>
      </dl>
      <ol className="year-bars year-book-bars" aria-label={t('yb.months')}>
        {books.months.map((month) => (
          <li key={month.month} title={monthName(month.month) + ': ' + month.books}>
            <span className="year-bar">
              <span style={{ height: (month.books / max) * 100 + '%' }} />
            </span>
            <span className="year-bar-label" aria-hidden="true">
              {monthName(month.month).slice(0, 3)}
            </span>
            <span className="sr-only">
              {monthName(month.month)}: {tp('yb.books', month.books)}
            </span>
          </li>
        ))}
      </ol>
      {books.top.length > 0 && (
        <>
          <h3>{t('yb.top')}</h3>
          <ol className="year-titles">
            {books.top.map((book, index) => (
              <li key={book.id}>
                <span className="year-rank">{index + 1}</span>
                <Link href={bookHref(book)} className="year-title">
                  <span className="year-title-poster">
                    {book.coverUrl ? (
                      <img src={book.coverUrl} alt="" loading="lazy" />
                    ) : (
                      <BookOpen size={18} aria-hidden="true" />
                    )}
                  </span>
                  <span className="year-title-text">
                    <strong>{book.title}</strong>
                    <span>
                      {book.authors.slice(0, 2).join(', ')}
                      {book.pages ? ' · ' + tp('yb.pageCount', book.pages) : ''}
                    </span>
                  </span>
                  {book.rating !== null && (
                    <span className="year-score">{score.show(book.rating)}</span>
                  )}
                </Link>
              </li>
            ))}
          </ol>
        </>
      )}
      <div className="year-book-facts">
        {books.longest && (
          <p>
            {t('yb.longest', { title: books.longest.title })}{' '}
            <span className="muted">{tp('yb.pageCount', books.longest.pages ?? 0)}</span>
          </p>
        )}
        {books.authors.length > 0 && (
          <p>
            {t('yb.authors')}{' '}
            {books.authors.map((author, index) => (
              <span key={author.name}>
                {index > 0 && ', '}
                {author.name} <span className="muted">({f.number(author.count)})</span>
              </span>
            ))}
          </p>
        )}
      </div>
      <p className="caption">{t('yb.note')}</p>
    </section>
  );
}
