import type { Metadata } from 'next';
import { PageContainer, NewIdeaPage } from '@taleshelf/portal';
export const metadata: Metadata = { title: 'Idee einreichen' };
export default function Page() {
  return (
    <PageContainer width="wide">
      <NewIdeaPage />
    </PageContainer>
  );
}
