import { Suspense } from 'react';
import { RoutesPage } from '../../components/routes/routes-page';
import { PageFallback } from '../../components/shared/feedback/page-fallback';
import { pageTitle } from '../../i18n/server';

export const generateMetadata = () => pageTitle('route.title');

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <RoutesPage />
    </Suspense>
  );
}
