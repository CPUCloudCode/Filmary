import { Suspense } from 'react';
import { MediaRoute } from '../../../components/catalog/ref-route';
import { PageFallback } from '../../../components/shared/feedback/page-fallback';
/** Older addresses (`/media/<id>`); the page moves the address to `/movies/…` or `/shows/…`. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={<PageFallback />}>
      <MediaRoute segment={id} />
    </Suspense>
  );
}
