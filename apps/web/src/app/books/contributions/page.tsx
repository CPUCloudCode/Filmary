import { Suspense } from 'react';
import { BookContributions } from '../../../components/books/book-community';
import { PageFallback } from '../../../components/shared/feedback/page-fallback';
import { pageTitle } from '../../../i18n/server';

export const generateMetadata = () => pageTitle('books.contrib.title');

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <BookContributions />
    </Suspense>
  );
}
