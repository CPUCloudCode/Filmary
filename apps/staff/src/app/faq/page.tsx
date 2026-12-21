import type { Metadata } from 'next';
import { StaffFaqPage, RequirePermission } from '@taleshelf/portal';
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
