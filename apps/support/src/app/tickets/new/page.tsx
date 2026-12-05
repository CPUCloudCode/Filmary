import type { Metadata } from 'next';
import { PageContainer, NewTicketPage } from '@filmary/portal';
export const metadata: Metadata = { title: 'Neue Anfrage' };
export default function Page() {
  return (
    <PageContainer width="wide">
      <NewTicketPage />
    </PageContainer>
  );
}
