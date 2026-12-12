'use client';
import dynamic from 'next/dynamic';
import { useState, type ReactNode } from 'react';
import { BookEditorContext, type BookEditorOptions } from './book-editor-context';

// The editor and the book page helpers load only when someone opens it.
const BookEditorLoader = dynamic(() =>
  import('./book-editor-loader').then((module) => module.BookEditorLoader),
);

export function BookEditorProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ bookId: string; options: BookEditorOptions } | null>(null);
  return (
    <BookEditorContext.Provider
      value={{ open: (bookId, options = {}) => setState({ bookId, options }) }}
    >
      {children}
      {state && (
        <BookEditorLoader
          key={state.bookId}
          bookId={state.bookId}
          status={state.options.status}
          onClose={() => setState(null)}
        />
      )}
    </BookEditorContext.Provider>
  );
}
