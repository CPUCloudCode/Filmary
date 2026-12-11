import { Suspense } from 'react';
import { OpenBook } from '../../../../../components/books/open-book';
import { PageFallback } from '../../../../../components/shared/feedback/page-fallback';

export default async function Page({
  params,
}: {
  params: Promise<{ provider: string; id: string }>;
}) {
  const { provider, id } = await params;
  return (
    <Suspense fallback={<PageFallback />}>
      <OpenBook provider={provider} externalId={decodeURIComponent(id)} />
    </Suspense>
  );
}
