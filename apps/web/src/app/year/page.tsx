import { Suspense } from 'react';
import { YearReviewPage } from '../../components/profile/year-review/year-review';
import { PageFallback } from '../../components/shared/feedback/page-fallback';
import { pageTitle } from '../../i18n/server';

export const generateMetadata = () => pageTitle('year.nav');

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <YearReviewPage />
    </Suspense>
  );
}
