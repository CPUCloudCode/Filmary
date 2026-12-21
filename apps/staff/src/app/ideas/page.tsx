import type { Metadata } from 'next';
import { StaffIdeasPage, RequirePermission } from '@taleshelf/portal';
export const metadata: Metadata = { title: 'Ideen' };
export default function Page() {
  return (
    <>
      <RequirePermission permission={'ideas'}>
        <StaffIdeasPage />
      </RequirePermission>
    </>
  );
}
