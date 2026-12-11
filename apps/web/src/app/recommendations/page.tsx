import { Suspense } from 'react';
import { RecommendationsPage } from '../../components/discovery/recommendations';
import { PageFallback } from '../../components/shared/feedback/page-fallback';
import { pageTitle } from '../../i18n/server';

export const generateMetadata = () => pageTitle('reco.title');

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <RecommendationsPage />
    </Suspense>
  );
}
