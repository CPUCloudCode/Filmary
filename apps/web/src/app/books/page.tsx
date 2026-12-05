import { Suspense } from 'react';
import { BooksHome } from '../../components/books';
import { PageFallback } from '../../components/page-fallback';
import { pageTitle } from '../../i18n/server';

export const generateMetadata = () => pageTitle('books.title');

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <BooksHome />
    </Suspense>
  );
}
