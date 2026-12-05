import { Suspense } from 'react';
import { SearchPage } from '../../components/search';
import { pageTitle } from '../../i18n/server';
import { PageFallback } from '../../components/page-fallback';
export const generateMetadata = () => pageTitle('meta.search');
export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <SearchPage />
    </Suspense>
  );
}
