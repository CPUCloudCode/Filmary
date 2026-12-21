import type { Metadata } from 'next';
import { PageContainer, IdeaDetailPage } from '@taleshelf/portal';
export const metadata: Metadata = { title: 'Idee' };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <PageContainer width="wide">
      <IdeaDetailPage id={id} />
    </PageContainer>
  );
}
