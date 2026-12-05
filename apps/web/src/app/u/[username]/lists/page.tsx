import { Suspense } from 'react';
import { ProfileLists } from '../../../../components/library';
import { PageFallback } from '../../../../components/page-fallback';
type Props = { params: Promise<{ username: string }> };
export async function generateMetadata({ params }: Props) {
  return { title: '@' + (await params).username };
}
export default async function Page({ params }: Props) {
  const { username } = await params;
  return (
    <Suspense fallback={<PageFallback />}>
      <ProfileLists username={username} />
    </Suspense>
  );
}
