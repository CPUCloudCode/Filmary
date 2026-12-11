import { Suspense } from 'react';
import { Browse } from '../../components/catalog/browse';
import { pageTitle } from '../../i18n/server';
import { PageFallback } from '../../components/shared/feedback/page-fallback';
export const generateMetadata = () => pageTitle('meta.movies');
export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <Browse type="MOVIE" />
    </Suspense>
  );
}
