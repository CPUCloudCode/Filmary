import { Suspense } from 'react';
import { MediaDetail } from '../../../components/media-detail';
import { PageFallback } from '../../../components/page-fallback';
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={<PageFallback />}>
      <MediaDetail id={id} />
    </Suspense>
  );
}
