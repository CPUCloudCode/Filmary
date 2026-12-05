import { Suspense } from 'react';
import { BookLibrary } from '../../../components/book-shelf';
import { PageFallback } from '../../../components/page-fallback';
import { pageTitle } from '../../../i18n/server';

export const generateMetadata = () => pageTitle('books.myShelf');

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <BookLibrary />
    </Suspense>
  );
}
