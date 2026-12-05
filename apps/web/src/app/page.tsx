import { Suspense } from 'react';
import { Home } from '../components/home';
import { PageFallback } from '../components/page-fallback';
export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <Home />
    </Suspense>
  );
}
