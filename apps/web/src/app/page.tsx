import { Suspense } from 'react';
import { Home } from '../components/discovery/home';
import { PageFallback } from '../components/shared/feedback/page-fallback';
export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <Home />
    </Suspense>
  );
}
