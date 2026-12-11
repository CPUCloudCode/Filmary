import { Suspense } from 'react';
import { SearchPage } from '../../../components/catalog/search/search';
import { pageTitle } from '../../../i18n/server';
import { PageFallback } from '../../../components/shared/feedback/page-fallback';
export const generateMetadata = () => pageTitle('searchUi.moviesTitle');
export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <SearchPage scope="movie" />
    </Suspense>
  );
}
