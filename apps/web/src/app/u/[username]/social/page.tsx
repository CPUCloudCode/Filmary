import { Suspense } from 'react';
import { ProfileSocial } from '../../../../components/profile/social';
import { PageFallback } from '../../../../components/shared/feedback/page-fallback';
type Props = { params: Promise<{ username: string }> };
export async function generateMetadata({ params }: Props) {
  return { title: '@' + (await params).username };
}
export default async function Page({ params }: Props) {
  const { username } = await params;
  return (
    <Suspense fallback={<PageFallback />}>
      <ProfileSocial username={username} />
    </Suspense>
  );
}
