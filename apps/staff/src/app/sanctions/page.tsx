import type { Metadata } from 'next';
import { RequirePermission, SanctionsPage } from '@filmary/portal';
export const metadata: Metadata = { title: 'Sperren & Timeouts' };
export default function Page() {
  return (
    <RequirePermission permission={['reports', 'community']}>
      <SanctionsPage />
    </RequirePermission>
  );
}
