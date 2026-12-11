'use client';
import type { ReactNode } from 'react';
import { useResolvedId } from '../../lib/links';
import { MediaDetail } from './media-detail';
import { BookDetail } from '../books/book-detail';
import { BookEditPage } from '../books/contributions/book-editor';
import { PageFallback } from '../shared/feedback/page-fallback';
import { ErrorState } from '../shared/feedback/states';

/** Turns the route segment (full id or readable reference) into the id the page works with. */
function Resolved({
  kind,
  segment,
  render,
}: {
  kind: 'media' | 'books';
  segment: string;
  render: (id: string) => ReactNode;
}) {
  const ref = useResolvedId(kind, segment);
  if (ref.id) return render(ref.id);
  if (ref.pending) return <PageFallback />;
  return (
    <div className="container page">
      <ErrorState error={ref.error} onRetry={ref.retry} />
    </div>
  );
}
export function MediaRoute({ segment }: { segment: string }) {
  return <Resolved kind="media" segment={segment} render={(id) => <MediaDetail id={id} />} />;
}
export function BookRoute({ segment }: { segment: string }) {
  return <Resolved kind="books" segment={segment} render={(id) => <BookDetail id={id} />} />;
}
export function BookEditRoute({ segment }: { segment: string }) {
  return <Resolved kind="books" segment={segment} render={(id) => <BookEditPage id={id} />} />;
}
