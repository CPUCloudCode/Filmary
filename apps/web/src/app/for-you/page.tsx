import { Suspense } from 'react';
import { ForYouPageView } from '../../components/discovery/for-you';
import { PageFallback } from '../../components/shared/feedback/page-fallback';
import { pageTitle } from '../../i18n/server';

export const generateMetadata = () => pageTitle('fy.title');

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <ForYouPageView />
    </Suspense>
  );
}
