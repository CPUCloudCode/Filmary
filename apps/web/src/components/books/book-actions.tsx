'use client';
import { useState } from 'react';
import { Bookmark, BookOpen, Check, Heart, Loader2, Pencil } from 'lucide-react';
import type { BookIndexItem } from '@taleshelf/contracts';
import {
  readingTone,
  resolveBook,
  useBookActions,
  useBookIndex,
  type ImportSeed,
  type ReadingStatus,
} from '../../lib/books';
import { todayIso } from '../../lib/format';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { useToast } from '../shared/feedback/toast';
import { useBookEditor } from './book-editor-context';

/** A book as covers know it: TaleShelf books have an id, others only a seed to import them. */
export interface QuickBook {
  bookId: string | null;
  seed?: ImportSeed | null;
  title: string;
}
const quickStatuses: { status: ReadingStatus; icon: typeof Bookmark }[] = [
  { status: 'PLANNING', icon: Bookmark },
  { status: 'READING', icon: BookOpen },
  { status: 'COMPLETED', icon: Check },
];
/**
 * Status from a quick action (book page, covers). Pressing the current status again opens the
 * editor, like on film posters; "planned" for a book that is already further along opens the
 * editor too instead of silently dropping progress. Finished books get today as end date, like
 * the editor; the editor (or a series' "mark volumes") changes that.
 */
export function useQuickBookStatus() {
  const { t, locale, error } = useI18n();
  const actions = useBookActions();
  const editor = useBookEditor();
  const toast = useToast();
  return async (book: QuickBook, status: ReadingStatus, current: BookIndexItem | undefined) => {
    if (
      book.bookId &&
      (current?.status === status ||
        (status === 'PLANNING' && current?.status && current.status !== 'PLANNING'))
    ) {
      editor.open(book.bookId, current?.status === status ? {} : { status });
      return;
    }
    try {
      const id = await resolveBook(book.bookId, book.seed ?? null);
      await actions.bulk({
        bookIds: [id],
        status,
        date: todayIso(),
        dated: true,
        language: locale,
      });
      toast(
        t('bq.statusSet', {
          title: book.title,
          status: t(('books.status.' + status) as MessageKey),
        }),
      );
    } catch (failure) {
      toast(
        failure instanceof Error && failure.message === 'BOOK_UNKNOWN'
          ? t('bq.unknown')
          : error(failure),
        'error',
      );
    }
  };
}
/** The heart alone: independent of the shelf (a book outside it becomes a pure favourite). */
export function useBookHeart() {
  const { t, error } = useI18n();
  const actions = useBookActions();
  const toast = useToast();
  return async (book: QuickBook, on: boolean) => {
    try {
      const id = await resolveBook(book.bookId, book.seed ?? null);
      await actions.setFavorite(id, on);
      toast(t(on ? 'books.favorited' : 'books.unfavorited'));
    } catch (failure) {
      toast(
        failure instanceof Error && failure.message === 'BOOK_UNKNOWN'
          ? t('bq.unknown')
          : error(failure),
        'error',
      );
    }
  };
}
/**
 * Hover shortcuts on a book cover (pointer devices): planned, reading, read and the editor in a
 * column, the heart top right. Books TaleShelf does not store yet are imported on the first click.
 * `compact` fits the narrow cover strips (series, similar books).
 */
export function BookQuickActions({
  book,
  compact = false,
}: {
  book: QuickBook;
  compact?: boolean;
}) {
  const { session } = useSession();
  const { t } = useI18n();
  const { map } = useBookIndex();
  const editor = useBookEditor();
  const setStatus = useQuickBookStatus();
  const toggleHeart = useBookHeart();
  const [busy, setBusy] = useState(false);
  if (!session.user || (!book.bookId && !book.seed)) return null;
  const entry = book.bookId ? map.get(book.bookId) : undefined;
  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await task();
    } finally {
      setBusy(false);
    }
  };
  const openEditor = () =>
    void run(async () => {
      try {
        editor.open(await resolveBook(book.bookId, book.seed ?? null));
      } catch {
        // resolveBook failures surface through the status actions; nothing to edit then.
      }
    });
  return (
    <div
      className={'book-quick' + (compact ? ' is-compact' : '')}
      role="group"
      aria-label={t('bq.quick', { title: book.title })}
    >
      <button
        type="button"
        className={'book-quick-heart' + (entry?.favorite ? ' is-on' : '')}
        aria-pressed={!!entry?.favorite}
        aria-label={t('bq.favAria', { title: book.title })}
        title={t('common.favorite')}
        disabled={busy}
        onClick={() => void run(() => toggleHeart(book, !entry?.favorite))}
      >
        <Heart size={compact ? 13 : 15} fill={entry?.favorite ? 'currentColor' : 'none'} />
      </button>
      <div className="card-actions">
        {quickStatuses.map(({ status, icon: Icon }) => {
          const label = t(('books.status.' + status) as MessageKey);
          const on = entry?.status === status;
          return (
            <button
              key={status}
              type="button"
              className={'card-action tone-' + readingTone[status] + (on ? ' is-on' : '')}
              aria-pressed={on}
              aria-label={t('bq.statusAria', { status: label, title: book.title })}
              title={label}
              disabled={busy}
              onClick={() => void run(() => setStatus(book, status, entry))}
            >
              {busy ? <Loader2 size={13} className="spin" /> : <Icon size={compact ? 13 : 15} />}
            </button>
          );
        })}
        <button
          type="button"
          className="card-action"
          aria-label={t('bq.editAria', { title: book.title })}
          title={t('bq.edit')}
          disabled={busy}
          onClick={openEditor}
        >
          <Pencil size={compact ? 12 : 14} />
        </button>
      </div>
    </div>
  );
}
