import { Suspense } from 'react';
import { SiteStatsView } from '../../components/analytics';
import { pageTitle } from '../../i18n/server';
import { PageFallback } from '../../components/page-fallback';
export const generateMetadata = () => pageTitle('meta.siteStats');
export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <SiteStatsView />
    </Suspense>
  );
}
