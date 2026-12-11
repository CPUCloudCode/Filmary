import { Suspense } from 'react';
import { RankingsView } from '../../components/discovery/analytics';
import { pageTitle } from '../../i18n/server';
import { PageFallback } from '../../components/shared/feedback/page-fallback';
export const generateMetadata = () => pageTitle('meta.rankings');
export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <RankingsView />
    </Suspense>
  );
}
