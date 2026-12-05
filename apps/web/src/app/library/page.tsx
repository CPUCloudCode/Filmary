import { Suspense } from 'react';
import { Library } from '../../components/library';
import { pageTitle } from '../../i18n/server';
import { PageFallback } from '../../components/page-fallback';
export const generateMetadata = () => pageTitle('meta.library');
export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <Library />
    </Suspense>
  );
}
