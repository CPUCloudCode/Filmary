import { Suspense } from 'react';
import { PartiesPage } from '../../components/parties/parties';
import { PageFallback } from '../../components/shared/feedback/page-fallback';
import { pageTitle } from '../../i18n/server';

export const generateMetadata = () => pageTitle('party.nav');

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <PartiesPage />
    </Suspense>
  );
}
