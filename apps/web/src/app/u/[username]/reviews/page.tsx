import { Suspense } from 'react';
import { ProfileReviews } from '../../../../components/reviews/reviews';
import { ProfileTabFallback } from '../../../../components/shared/feedback/page-fallback';
type Props = { params: Promise<{ username: string }> };
export default async function Page({ params }: Props) {
  return (
    <Suspense fallback={<ProfileTabFallback />}>
      <ProfileReviews username={(await params).username} />
    </Suspense>
  );
}
