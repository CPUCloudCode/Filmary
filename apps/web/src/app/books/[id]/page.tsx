import { Suspense } from 'react';
import { BookRoute } from '../../../components/ref-route';
import { PageFallback } from '../../../components/page-fallback';
import { pageTitle } from '../../../i18n/server';

export const generateMetadata = () => pageTitle('books.kind');

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={<PageFallback />}>
      <BookRoute segment={id} />
    </Suspense>
  );
}
