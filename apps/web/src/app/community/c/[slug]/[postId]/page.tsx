import { Suspense } from 'react';
import { ThreadPage } from '../../../../../components/community/forum-thread';
import { PageFallback } from '../../../../../components/shared/feedback/page-fallback';
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  return { title: 'c/' + (await params).slug };
}
export default async function Page({
  params,
}: {
  params: Promise<{ slug: string; postId: string }>;
}) {
  const { slug, postId } = await params;
  return (
    <Suspense fallback={<PageFallback />}>
      <ThreadPage slug={slug} id={postId} />
    </Suspense>
  );
}
