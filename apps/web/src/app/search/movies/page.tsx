import { Suspense } from 'react';
import { SearchPage } from '../../../components/search';
import { pageTitle } from '../../../i18n/server';
import { PageFallback } from '../../../components/page-fallback';
export const generateMetadata = () => pageTitle('searchUi.moviesTitle');
export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <SearchPage scope="movie" />
    </Suspense>
  );
}
