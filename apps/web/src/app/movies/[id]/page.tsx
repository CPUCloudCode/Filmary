import { Suspense } from 'react';
import { MediaRoute } from '../../../components/ref-route';
import { PageFallback } from '../../../components/page-fallback';
/** Title page under its section; the canonical path moves a film or series to the right one. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={<PageFallback />}>
      <MediaRoute segment={id} />
    </Suspense>
  );
}
