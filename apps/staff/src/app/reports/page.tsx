import type { Metadata } from 'next';
import { StaffTicketQueue, RequirePermission } from '@filmary/portal';
export const metadata: Metadata = { title: 'Meldungen' };
export default function Page() {
  return (
    <>
      <RequirePermission permission={['reports', 'community']}>
        <StaffTicketQueue reports />
      </RequirePermission>
    </>
  );
}
