'use client';
import { useQuery } from '@tanstack/react-query';
import { Dialog } from '@taleshelf/ui';
import type { BookDetail } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { localizeBook, type ReadingStatus } from '../../lib/books';
import { useI18n } from '../../i18n';
import { ErrorState } from '../shared/feedback/states';
import { BookEntryEditor } from './books';

/** Loads a book (shared cache with its page) and opens the reading entry editor for it. */
export function BookEditorLoader({
  bookId,
  status,
  onClose,
}: {
  bookId: string;
  status?: ReadingStatus;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const query = useQuery({
    queryKey: ['book', bookId, 1],
    queryFn: () => api<BookDetail>('/books/' + bookId),
  });
  if (!query.data)
    return (
      <Dialog
        open
        onOpenChange={(open) => !open && onClose()}
        title={t('common.loading')}
        size="lg"
        closeLabel={t('common.close')}
      >
        {query.error ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <div className="skeleton skeleton-block" role="status" aria-label={t('common.loading')} />
        )}
      </Dialog>
    );
  const book = localizeBook(query.data, locale);
  return (
    <BookEntryEditor
      book={book}
      editions={book.editions}
      reference={{
        referenceId: book.referenceEditionId,
        originalLanguage: book.originalLanguage,
      }}
      status={status}
      onClose={onClose}
    />
  );
}
