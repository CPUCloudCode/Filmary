import { Suspense } from 'react';
import { BookEditRoute } from '../../../../components/catalog/ref-route';
import { PageFallback } from '../../../../components/shared/feedback/page-fallback';
import { pageTitle } from '../../../../i18n/server';

export const generateMetadata = () => pageTitle('books.edit.title');

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={<PageFallback />}>
      <BookEditRoute segment={id} />
    </Suspense>
  );
}
