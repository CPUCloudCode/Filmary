import { Suspense } from 'react';
import { SubmitPage } from '../../../components/community/forum-submit';
import { pageTitle } from '../../../i18n/server';
import { PageFallback } from '../../../components/shared/feedback/page-fallback';
export const generateMetadata = () => pageTitle('forum.newPost');
export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <SubmitPage />
    </Suspense>
  );
}
