import type { Metadata } from 'next';
import { AuditPage, RequirePermission } from '@filmary/portal';
export const metadata: Metadata = { title: 'Audit-Protokoll' };
export default function Page() {
  return (
    <>
      <RequirePermission permission={'audit'}>
        <AuditPage />
      </RequirePermission>
    </>
  );
}
