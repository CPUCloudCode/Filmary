import { Suspense } from 'react';
import { BookContributions } from '../../../components/book-community';
import { PageFallback } from '../../../components/page-fallback';
import { pageTitle } from '../../../i18n/server';

export const generateMetadata = () => pageTitle('books.contrib.title');

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <BookContributions />
    </Suspense>
  );
}
