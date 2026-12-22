import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Onboarding } from '../../components/onboarding/onboarding';
import { PageFallback } from '../../components/shared/feedback/page-fallback';
import { pageTitle } from '../../i18n/server';

export const generateMetadata = async (): Promise<Metadata> => ({
  ...(await pageTitle('onb.pageTitle')),
  robots: { index: false },
});

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <Onboarding />
    </Suspense>
  );
}
