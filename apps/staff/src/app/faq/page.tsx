import type { Metadata } from 'next';
import { StaffFaqPage, RequirePermission } from '@filmary/portal';
export const metadata: Metadata = { title: 'FAQ' };
export default function Page() {
  return (
    <>
      <RequirePermission permission={'content'}>
        <StaffFaqPage />
      </RequirePermission>
    </>
  );
}
