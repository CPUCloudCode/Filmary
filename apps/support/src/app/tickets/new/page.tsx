import type { Metadata } from 'next';
import { PageContainer, NewTicketPage } from '@taleshelf/portal';
export const metadata: Metadata = { title: 'Neue Anfrage' };
export default function Page() {
  return (
    <PageContainer width="wide">
      <NewTicketPage />
    </PageContainer>
  );
}
