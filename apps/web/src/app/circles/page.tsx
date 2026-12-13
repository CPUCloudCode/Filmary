import { Suspense } from 'react';
import { CirclesPage } from '../../components/circles/circles';
import { PageFallback } from '../../components/shared/feedback/page-fallback';
import { pageTitle } from '../../i18n/server';

export const generateMetadata = () => pageTitle('circle.nav');

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <CirclesPage />
    </Suspense>
  );
}
