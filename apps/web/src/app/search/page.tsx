import { Suspense } from 'react';
import { SearchPage } from '../../components/catalog/search/search';
import { pageTitle } from '../../i18n/server';
import { PageFallback } from '../../components/shared/feedback/page-fallback';
export const generateMetadata = () => pageTitle('meta.search');
export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <SearchPage />
    </Suspense>
  );
}
