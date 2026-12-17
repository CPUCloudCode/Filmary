import { Suspense } from 'react';
import { ProfileLists } from '../../../../components/library/library';
import { ProfileTabFallback } from '../../../../components/shared/feedback/page-fallback';
type Props = { params: Promise<{ username: string }> };
export async function generateMetadata({ params }: Props) {
  return { title: '@' + (await params).username };
}
export default async function Page({ params }: Props) {
  const { username } = await params;
  return (
    <Suspense fallback={<ProfileTabFallback />}>
      <ProfileLists username={username} />
    </Suspense>
  );
}
