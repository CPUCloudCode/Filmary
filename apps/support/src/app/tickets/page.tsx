import type { Metadata } from 'next';
import { PageContainer, MyTicketsPage } from '@filmary/portal';
export const metadata: Metadata = { title: 'Deine Anfragen' };
export default function Page() {
  return (
    <PageContainer width="wide">
      <MyTicketsPage />
    </PageContainer>
  );
}
