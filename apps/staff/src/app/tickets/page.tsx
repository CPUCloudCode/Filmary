import type { Metadata } from 'next';
import { StaffTicketQueue, RequirePermission } from '@filmary/portal';
export const metadata: Metadata = { title: 'Tickets' };
export default function Page() {
  return (
    <>
      <RequirePermission permission={'tickets'}>
        <StaffTicketQueue />
      </RequirePermission>
    </>
  );
}
