import type { Metadata } from 'next';
import { PageContainer, IdeasPage } from '@taleshelf/portal';
export const metadata: Metadata = { title: 'Ideen' };
export default function Page() {
  return (
    <PageContainer width="medium">
      <IdeasPage />
    </PageContainer>
  );
}
