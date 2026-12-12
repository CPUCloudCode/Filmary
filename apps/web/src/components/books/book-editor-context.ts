'use client';
import { createContext, useContext } from 'react';
import type { ReadingStatus } from '../../lib/books';

/** `status` preselects a status once the entry is loaded (e.g. "planned" from a quick action). */
export type BookEditorOptions = { status?: ReadingStatus };
/**
 * Opens the reading entry editor for any book from anywhere (cover quick actions, series pages),
 * like the film editor. The host (book-editor-host) loads the book and renders the editor.
 */
export const BookEditorContext = createContext<{
  open: (bookId: string, options?: BookEditorOptions) => void;
}>({ open: () => {} });
export const useBookEditor = () => useContext(BookEditorContext);
