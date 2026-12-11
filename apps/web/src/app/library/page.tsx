import { Suspense } from 'react';
import { Library } from '../../components/library/library';
import { pageTitle } from '../../i18n/server';
import { PageFallback } from '../../components/shared/feedback/page-fallback';
export const generateMetadata = () => pageTitle('meta.library');
export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <Library />
    </Suspense>
  );
}
