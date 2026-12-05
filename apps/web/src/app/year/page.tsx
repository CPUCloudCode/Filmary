import { Suspense } from 'react';
import { YearReviewPage } from '../../components/year-review';
import { PageFallback } from '../../components/page-fallback';
import { pageTitle } from '../../i18n/server';

export const generateMetadata = () => pageTitle('year.nav');

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <YearReviewPage />
    </Suspense>
  );
}
