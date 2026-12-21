import type { Metadata } from 'next';
import { PageContainer, RoadmapPage } from '@taleshelf/portal';
export const metadata: Metadata = { title: 'Roadmap' };
export default function Page() {
  return (
    <PageContainer width="wide">
      <RoadmapPage />
    </PageContainer>
  );
}
