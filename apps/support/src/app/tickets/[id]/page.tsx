import type { Metadata } from 'next';
import { PageContainer, TicketDetailPage } from '@filmary/portal';
export const metadata: Metadata = { title: 'Anfrage' };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <PageContainer width="wide">
      <TicketDetailPage id={id} />
    </PageContainer>
  );
}
