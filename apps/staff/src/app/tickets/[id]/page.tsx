import type { Metadata } from 'next';
import { TicketDetailPage, RequirePermission } from '@taleshelf/portal';
export const metadata: Metadata = { title: 'Ticket' };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission permission={'tickets'}>
      <TicketDetailPage id={id} staff />
    </RequirePermission>
  );
}
