import { Suspense } from 'react';
import { ForumHome } from '../../components/community/forum-discovery';
import { pageTitle } from '../../i18n/server';
import { PageFallback } from '../../components/shared/feedback/page-fallback';
export const generateMetadata = () => pageTitle('forum.title');
export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <ForumHome />
    </Suspense>
  );
}
